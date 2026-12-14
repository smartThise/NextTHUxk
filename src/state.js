// ═══════════════════════════════════════════════════════════════
// NextTHUxk — State: 课表解析、冲突检测、暂存/草稿管理、选课状态
// ═══════════════════════════════════════════════════════════════
var NX = NX || {};

// 每个学期的每个教学班单独存储，多标签页收藏不同课程时互不覆盖。
NX.favoriteKey = c => c.code + '_' + NX.normSeq(c.seq);
const favoritePrefix = sem => NX.SP + 'favorite:' + sem + ':';
NX.favoriteCourses = () => Array.from(NX.state.favorites.values(), saved => {
  const course = NX.getCourse(saved.code, saved.seq);
  return !NX.state.semesterLoading && course?._catalogDetails ? course : saved;
});

let favoriteLoad;
let favoriteDetails;

NX.clearFavoriteDetails = function () {
  favoriteDetails?.controller.abort();
  favoriteDetails = null;
};

NX.loadFavoriteDetails = async function (courses, retryKey) {
  const { state } = NX;
  if (!state.SEM || state.semesterLoading || state.favoritesSemester !== state.SEM) return;
  if (!favoriteDetails?.sameSemester() || favoriteDetails.pool !== state.allCourses) {
    NX.clearFavoriteDetails();
    favoriteDetails = { sameSemester: NX.semesterGuard(), pool: state.allCourses, controller: new AbortController(), status: new Map() };
  }
  const run = favoriteDetails;
  const current = () => run === favoriteDetails && run.sameSemester() && run.pool === state.allCourses;
  if (retryKey && run.status.get(retryKey) !== 'loading') run.status.delete(retryKey);
  const keys = new Set();
  const codes = new Set();
  for (const course of courses) {
    const key = NX.favoriteKey(course);
    if (run.status.has(key) || !state.favorites.has(key)) continue;
    if (NX.getCourse(course.code, course.seq)?._catalogDetails) continue;
    run.status.set(key, 'loading');
    keys.add(key);
    codes.add(course.code);
  }
  if (!keys.size) return;
  const found = [];
  try {
    for (const code of codes) {
      if (!current()) return;
      try {
        const result = await NX.serverSearchStorm({ kch: code, forceAll: true, signal: run.controller.signal });
        for (const row of result.rows || []) {
          if (row._catalogDetails && row.code === code && keys.has(NX.favoriteKey(row))) found.push(row);
        }
      } catch (err) {
        if (current()) console.warn(NX.TAG, '收藏教学班查询失败', code, err);
      }
    }
    if (!current()) return;
    const rows = found.filter(row => state.favorites.has(NX.favoriteKey(row)));
    if (rows.length) {
      for (const row of rows) {
        const saved = state.favorites.get(NX.favoriteKey(row));
        if (!row.attr) row.attr = saved.attr;
        if (!row.teacherId && row.teacher && row.teacher === saved.teacher) row.teacherId = saved.teacherId;
      }
      if (NX.mergeServerRows(rows)) NX.rebuildCourseMap();
      for (const row of rows) {
        const course = NX.getCourse(row.code, row.seq);
        if (course && course !== row) {
          if (!course.attr) course.attr = row.attr;
          if (!state.isQueuePhase && state.volMap?.[NX.favoriteKey(row)]) NX.applyVolunteer([course], state.volMap);
        }
        run.status.set(NX.favoriteKey(row), 'ready');
      }
    }
  } catch (err) {
    console.warn(NX.TAG, '收藏教学班信息加载失败', err);
  } finally {
    if (current()) {
      for (const key of keys) if (run.status.get(key) === 'loading') run.status.set(key, 'missing');
      NX.filterCourses();
    }
  }
};

NX.favoriteDetailStatus = key => favoriteDetails?.status.get(key);

NX.loadFavorites = async function (sem) {
  const { state } = NX;
  const sameSemester = NX.semesterGuard();
  NX.clearFavoriteDetails();
  state.favoritesSemester = '';
  state.favorites.clear();
  const load = favoriteLoad = { sem, changed: new Set() };
  const local = NX.browser.storage.local, prefix = favoritePrefix(sem);
  const keys = local.getKeys ? (await local.getKeys()).filter(k => k.startsWith(prefix)) : null;
  const records = await local.get(keys);
  if (favoriteLoad !== load || !sameSemester() || state.SEM !== sem) return;
  for (const [key, course] of Object.entries(records)) {
    if (key.startsWith(prefix) && !load.changed.has(key) && course?.code) state.favorites.set(NX.favoriteKey(course), course);
  }
  favoriteLoad = null;
  state.favoritesSemester = sem;
};

NX.favoriteStorageChanged = function (changes, area) {
  const { state } = NX;
  if (area !== 'local' || !state.SEM) return;
  const prefix = favoritePrefix(state.SEM);
  let changed = false;
  for (const [key, change] of Object.entries(changes)) {
    if (!key.startsWith(prefix)) continue;
    if (favoriteLoad?.sem === state.SEM) favoriteLoad.changed.add(key);
    const id = key.slice(prefix.length);
    if (change.newValue?.code) state.favorites.set(id, change.newValue);
    else state.favorites.delete(id);
    changed = true;
  }
  if (changed && state.$ && !favoriteLoad) NX.refreshFavoriteControls();
};

NX.setFavorite = async function (course, save) {
  const { state } = NX;
  const sem = state.SEM;
  if (!sem || sem !== state.favoritesSemester) throw new Error('收藏尚未加载，请重新打开工作台');
  const id = NX.favoriteKey(course), key = favoritePrefix(sem) + id;
  const local = NX.browser.storage.local;
  if (save) {
    const snapshot = {};
    for (const field of ['code', 'seq', 'name', 'teacher', 'teacherId', 'credits', 'department', 'attr',
      'typeLabel', 'group', 'time', 'note', 'xkTextNote', 'courseFeature', 'tongshiGroup', 'grade']) {
      if (course[field] != null) snapshot[field] = course[field];
    }
    await local.set({ [key]: snapshot });
    if (state.SEM === sem) state.favorites.set(id, snapshot);
  } else {
    await local.remove(key);
    if (state.SEM === sem) state.favorites.delete(id);
  }
};

// ─── Timetable Parsing ────────────────────────────────────────

NX.parseTimeSlots = function (timeStr) {
  if (!timeStr) return [];
  // 缓存：全校时间串种类有限（几百个），避免每次筛选/渲染重复正则解析
  if (!NX._slotsCache) NX._slotsCache = new Map();
  const hit = NX._slotsCache.get(timeStr);
  if (hit) return hit;
  const slots = [];
  const dayLabels = ['周一','周二','周三','周四','周五','周六','周日'];
  const slotLabels = ['1-2节','3-4节','5-6节','7-8节','9-10节','11-12节'];
  const re = /(\d+)\s*[-–—]\s*(\d+)\s*\([^)]*\)/g;
  let m;
  while ((m = re.exec(timeStr)) !== null) {
    const dayNum = parseInt(m[1]);
    const dajie = parseInt(m[2]);
    if (dayNum >= 1 && dayNum <= 7 && dajie >= 1 && dajie <= 6) {
      // 教务常把同一 day-大节按周次拆多段（如「1-1(2-16周),1-1(1周)」）→
      // 同格多行。格子级语义只占一格，必须去重：否则课表预览分道把重复行
      // 当两个重叠块，lanes=2 劈半宽，且同 key 互相覆盖 lane 数据
      const s = { day: dayLabels[dayNum - 1], slot: slotLabels[dajie - 1] };
      if (!slots.some(x => x.day === s.day && x.slot === s.slot)) slots.push(s);
    }
  }
  NX._slotsCache.set(timeStr, slots);
  return slots;
};

// ── 外校课（北大/北外）时间与来源（OneTHU Courses.tsx 移植，xk-1.5.1）──
/** 外校钟点解析 v2（北大/北外官方时间描述全格式实证）：
 *  支持周X/星期X、复合日「周二、四」「星期二/星期日」、多段「、;；」分隔、
 *  破折号—–-通吃、全角括号、课级/段级「单周」「双周」、周段「(1-16周)」。
 *  返回钟点块 [{day,begin,end,tag}]（begin/end 为分钟）。 */
NX.clockRangesOf = function (note, time) {
  const raw = (note || '') + ' ' + (time || '');
  if (!raw.trim()) return [];
  // 归一化：星期→周、全角括号→半角、破折号→-、分号→;
  const s = raw.replace(/星期/g, '周').replace(/（/g, '(').replace(/）/g, ')')
    .replace(/[—–]/g, '-').replace(/；/g, ';').replace(/[{}]/g, '(').replace(/」/g, ')');
  const dayChar = '一二三四五六日天';
  const dayIdx = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '日': 7, '天': 7 };
  const parityOf = t => (/单周/.test(t) ? '单周' : /双周/.test(t) ? '双周' : '');
  const out = [];
  let globalParity = '';
  for (const seg of s.split(';')) {
    const re = /((?:周?[一二三四五六日天][、\/,]?)+)\s*(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/g;
    let m;
    let segHit = false;
    while ((m = re.exec(seg)) !== null) {
      const days = [...m[1]].filter(ch => dayChar.includes(ch)).map(ch => dayIdx[ch]);
      const begin = Number(m[2]) * 60 + Number(m[3]);
      const end = Number(m[4]) * 60 + Number(m[5]);
      // 周段：时间后紧邻的 (N-M周)
      const after = seg.slice(m.index + m[0].length, m.index + m[0].length + 12);
      const wk = /\((\d+-\d+周?)\)/.exec(after)?.[1] ?? '';
      const parity = parityOf(seg.slice(m.index));
      for (const day of days) {
        if (day >= 1 && end > begin) {
          const bits = [parity, wk].filter(Boolean);
          out.push({ day, begin, end, tag: bits.join('·') });
          segHit = true;
        }
      }
    }
    if (!segHit) {
      const p = parityOf(seg);
      if (p) globalParity = p; // 「;单周」独立尾段 → 管全部段
    }
  }
  if (globalParity) for (const r of out) {
    if (!r.tag.includes('周') || /\d+-\d+/.test(r.tag)) {
      r.tag = [globalParity, ...r.tag.split('·').filter(t => !/^(单周|双周)$/.test(t))].filter(Boolean).join('·');
    }
  }
  return out;
};

/** 外校课程标注：课号前缀 PK=北大本科、GPK=北大研究生（2026 秋 38 门）、
 *  BW=北外（形如 BW3w0007，含小写 w——HAR 实证，19 列与本校对齐） */
NX.originOf = function (code) {
  code = String(code || '');
  return code.startsWith('GPK') ? '北大研' : code.startsWith('PK') ? '北大' : code.startsWith('BW') ? '北外' : '';
};
NX.ORIGIN_COLORS = { '北大': '#c0392b', '北大研': '#c0392b', '北外': '#1f4e79' };

// 课表绘制和冲突检测共用同一组星期、起止分钟。旧版按大节保存的占用也走这里。
NX.scheduleRanges = function (c) {
  const slots = NX.parseTimeSlots(c.time);
  if (slots.length) return slots.map(({ day, slot }) => {
    const period = (parseInt(slot, 10) + 1) / 2;
    const [begin, end] = NX.SLOT_RANGE[period - 1];
    return { day: '一二三四五六日'.indexOf(day[1]) + 1, begin, end, slot };
  });
  if (c.manual && c.begin && c.end) {
    const day = Number(c.day), begin = NX.pvToMin(c.begin), end = NX.pvToMin(c.end);
    if (Number.isInteger(day) && day >= 1 && day <= 7 && begin < end) return [{ day, begin, end }];
  }
  return NX.clockRangesOf(c.note || c.xkTextNote, c.time);
};
NX.formatClock = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
NX.rangeLabel = r => r.slot || NX.formatClock(r.begin) + '-' + NX.formatClock(r.end);
NX.rangesOverlap = (a, b) => a.day === b.day && a.begin < b.end && b.begin < a.end;

NX.detectConflicts = function (courses) {
  const spans = [];
  const conflicts = [];
  for (const c of courses.concat(NX.state.manualEvents || [])) {
    for (const r of NX.scheduleRanges(c)) {
      for (const prev of spans) {
        if (prev.course !== c && NX.rangesOverlap(prev, r)) {
          conflicts.push({ day: '周' + '一二三四五六日'[r.day - 1], slot: NX.rangeLabel(r), a: prev.course.name, b: c.name });
        }
      }
      spans.push({ ...r, course: c });
    }
  }
  return conflicts;
};

// 候选队列右栏区块（OneTHU「排队第X/共Y·候选中」语义）：每行课名(教师)·
// 时间·排队位次·退队（dropCourse 走 m=dlDelete）；kbSearch 兜底候选无位次
// 数据（课表只有格子），显示「候选中」。
NX.renderQueueSection = function () {
  const { state, esc, dropCourse, showXkResult, renderPreviewTT } = NX;
  const sec = state.$('nextthuxk-queue-sec');
  const list = state.$('nextthuxk-queue-list');
  const countEl = state.$('nextthuxk-queue-count');
  if (!sec || !list) return;
  const cands = state.candidateCourses || [];
  sec.style.display = cands.length ? '' : 'none';
  if (!cands.length) { list.innerHTML = ''; return; }
  if (countEl) countEl.textContent = cands.length + ' 门';
  // 暂存区同款玻璃卡样式（nx-stage-item）——右栏视觉一致
  list.innerHTML = cands.map(c => {
    const pos = c.myPos
      ? '排队第' + c.myPos + ' / 共' + (c.queueTotal || '?') + '人'
      : '候选中';
    const meta = [c.time, c.teacher, c.typeLabel].filter(Boolean).map(x => esc(x)).join(' · ');
    return '<div class="nx-stage-item" style="flex-direction:column;align-items:stretch;gap:2px">' +
      '<div style="display:flex;align-items:center;gap:6px">' +
        '<span class="nx-stage-name nx-jumpable" data-code="' + esc(c.code) + '" data-seq="' + esc(c.seq || '0') + '" data-teacher="' + esc(c.teacher || '') + '" data-time="' + esc(c.time || '') + '" title="点击按课号搜索此课程" style="min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer">' + esc(c.name) +
          ' <span style="color:#8c8c86;font-weight:400;font-size:11px">' + esc(c.code) + '</span></span>' +
        '<span style="font-size:11px;color:#9a5b08;font-weight:600;white-space:nowrap">' + pos + '</span>' +
        '<button class="nx-queue-drop" data-code="' + esc(c.code) + '" data-seq="' + esc(c.seq || '0') + '" title="退出候补队列" style="width:auto;height:22px;padding:0 10px;border:none;border-radius:var(--nx-radius-s,8px);background:rgba(220,38,38,.09);color:var(--nx-red,#b42332);font-size:11px;font-family:inherit;cursor:pointer;white-space:nowrap;flex:none">退队</button>' +
      '</div>' +
      '<div style="font-size:11px;color:var(--nx-ink-soft);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + (meta || '—') + '</div>' +
    '</div>';
  }).join('');
  list.querySelectorAll('.nx-jumpable').forEach(item => {
    item.onclick = ev => { ev.stopPropagation(); NX.jumpToCourse(item.dataset.code, item.dataset.seq, item.dataset.teacher, item.dataset.time); };
  });
  list.querySelectorAll('.nx-queue-drop').forEach(btn => {
    btn.onclick = async () => {
      btn.disabled = true;
      const r = await dropCourse(btn.dataset.code, btn.dataset.seq);
      if (!r || !r.ok) { btn.disabled = false; showXkResult(r || { ok: false, msg: '退队失败' }); return; }
      // 退队成功：从候选池移除并回刷（getPreviewCourses 候选数版本号自动失效）
      state.candidateCourses = state.candidateCourses.filter(c => !(c.code === btn.dataset.code && NX.normSeq(c.seq || '0') === NX.normSeq(btn.dataset.seq)));
      state.allCourses = state.allCourses.filter(c => !(c.isCandidate && c.code === btn.dataset.code && NX.normSeq(c.seq || '0') === NX.normSeq(btn.dataset.seq)));
      NX.rebuildCourseMap();
      NX.renderQueueSection();
      NX.filterCourses();
      renderPreviewTT(NX.getPreviewCourses(), (state.$('nextthuxk-preview-info') || {}).textContent || '当前已选');
    };
  });
};

// 当前预览课表（selected/stage/draft 三态），多处复用
// 已选课时间回填（OneTHU data.ts backfillSelTimes 同款）：时间列解析
// 失败且说明列也解不出钟点的已选课（外校课典型——时间在说明列），
// 逐门 p_kch 精查 kkxxSearch（1 课 1 请求，5 个一批 60ms 间隔），
// 结果经 mergeServerRows 回填 note/time 到池行，课表预览即恢复。
NX.backfillSelTimes = async function () {
  const { state } = NX;
  if (!state.isZhjwxk && !state.isWebvpn) return;
  if (NX.waitInitialBrowse) await NX.waitInitialBrowse();
  const tried = state._selTried || (state._selTried = new Map());   // code_seq → 已试次数
  const sel = state.allCourses.filter(c => c.selected && !c.isCandidate);
  const unparsed = sel.filter(r =>
    (NX.parseTimeSlots(r.time || '') || []).length === 0 &&
    (NX.clockRangesOf(r.note || r.xkTextNote || '', r.time || '') || []).length === 0);
  const need = unparsed.filter(r => (tried.get(r.code + '_' + (r.seq || '0')) || 0) < 2);
  if (!need.length) {
    if (unparsed.length && !state._selBfLogged) {
      state._selBfLogged = true;
      console.log(NX.TAG, '已选时间回填: 无可查——' + unparsed.length + ' 门解析不出（' +
        unparsed.map(r => r.code + '_' + (r.seq || '0') + ' time=[' + (r.time || '') + '] note=[' + ((r.note || r.xkTextNote) || '') + ']').join(' ; ') +
        '），已试 ' + [...tried.entries()].filter(e => e[1] > 0).map(e => e[0]).join(','));
    }
    return;
  }
  need.forEach(r => { const k = r.code + '_' + (r.seq || '0'); tried.set(k, (tried.get(k) || 0) + 1); });
  const bfStatus = state._bfStatus || (state._bfStatus = {});
  need.forEach(r => { bfStatus[r.code] = '查询中'; });
  try { NX.invalidatePreview(); if (state.previewMode === 'selected') NX.renderPreviewTT(NX.getPreviewCourses(), (state.$('nextthuxk-preview-info') || {}).textContent || '当前已选'); } catch (e) {}
  console.log(NX.TAG, '已选时间回填: 查 ' + need.map(r => r.code + '_' + (r.seq || '0')).join(','));
  const outcome = [];
  for (let i = 0; i < need.length; i += 5) {
    await Promise.all(need.slice(i, i + 5).map(async r => {
      try {
        let res = await NX.serverSearch({ kch: r.code });
        let rows = res.rows || [];
        if (!rows.length && r.name) {
          // 外校课号 p_kch 不命中兜底：课名搜（GBK 走 gbkPercentEncode）
          const byName = await NX.serverSearch({ kcm: r.name });
          rows = byName.rows || [];
        }
        if (!rows.length) {
          // 双索引全缺兜底：浏览页扫描。外校课号 000/BW/GPK 前缀字典序排最前，
          // 前 10 页（200 行）必含；共享一次扫描（Promise 去重防并发双扫），
          // 会话缓存。p_kch 不含外校课号（用户实锤）且 p_kcm 全名也可能搜不到。
          if (!state._bfScanP) {
            state._bfScanP = (async () => {
              const scanned = [];
              for (let p = 1; p <= 10; p++) {
                try {
                  const res3 = await NX.serverSearch({ page: p });
                  const rs = res3.rows || [];
                  if (!rs.length) break;
                  scanned.push(...rs);
                } catch (e) { break; }
              }
              console.log(NX.TAG, '回填浏览扫描: ' + scanned.length + ' 行（外校课号排序靠前）');
              return scanned;
            })();
          }
          rows = (await state._bfScanP).filter(c => c.code === r.code);
        }
        // 班次匹配三段（前导零两套编号实锤）：归一精确 → 同课同师 → 课号唯一行。
        // 旧版 String 直比 "1"≠"01" 直接掉进课号兜底 → 借到别的班的时间。
        let hit = rows.find(c => c.code === r.code && NX.normSeq(c.seq) === NX.normSeq(r.seq));
        if (!hit && r.teacher) hit = rows.find(c => c.code === r.code && c.teacher === r.teacher);
        if (!hit) hit = rows.find(c => c.code === r.code);   // 课序号对不上（两套编号）也认课号唯一行
        if (hit) { NX.mergeServerRows([hit]); outcome.push(r.code + '✓'); bfStatus[r.code] = '✓已上轴'; }
        else { outcome.push(r.code + '×(搜到' + rows.length + '行无匹配)'); bfStatus[r.code] = '×搜到' + rows.length + '行无匹配'; }
      } catch (e) { outcome.push(r.code + '×(' + (e && e.message || e) + ')'); bfStatus[r.code] = '×' + ((e && e.message || e) + '').slice(0, 30); }
    }));
    if (i + 5 < need.length) await new Promise(res => setTimeout(res, 60));
  }
  console.log(NX.TAG, '已选时间回填结果:', outcome.join(' , ') || '无');
  // 无论成败结尾必重渲（用户三十报实锤：状态行只在重渲时显示，失败时不重渲
  // = 状态永远憋在内存里，「点重试啥也没看见」）
  NX.invalidatePreview();
  try {
    if (NX.state.previewMode === 'selected') NX.renderPreviewTT(NX.getPreviewCourses(), (NX.state.$('nextthuxk-preview-info') || {}).textContent || '当前已选');
  } catch (e) { console.warn(NX.TAG, '回填后预览重渲:', e); }
};

// ─── 课表时间持久缓存（knote：用户三十二报「暂存的时候把时间暂存起来不行吗」）───
// 凡见过能解析的时间/说明列就记下（chrome.storage.local，跨会话），预览 join 时
// 池里没有就用缓存兜底。外校课时间只在 kkxxSearch 说明列出现过一次也能永远用。
NX.knoteLoad = async function () {
  try {
    const v = await NX.store.get('knote');
    NX.state.knote = (v && typeof v === 'object') ? v : {};
  } catch (e) { NX.state.knote = {}; }
  return NX.state.knote;
};
let _knoteSaveT = null;
NX.knoteRemember = function (code, seq, note, time) {
  const parses = (NX.parseTimeSlots(time || '').length > 0)
    || (NX.clockRangesOf(note || '', time || '').length > 0);
  if (!code || !parses) return;
  const kn = NX.state.knote || (NX.state.knote = {});
  const k = code + '_' + (seq || '0');
  const ex = kn[k];
  if (ex && (ex.note || '') === (note || '') && (ex.time || '') === (time || '')) return;
  kn[k] = { note: note || '', time: time || '' };
  if (_knoteSaveT) clearTimeout(_knoteSaveT);
  _knoteSaveT = setTimeout(() => { _knoteSaveT = null; try { NX.store.set('knote', kn); } catch (e) {} }, 400);
};

// OneTHU buildRows join（xklogic.ts catByCode.get(s.code) 移植 + 修班次张冠李戴）：
// 已选/候补/暂存行时间解析不出 → 借池行（目录/搜索带回的）note/time 合成预览行。
// 优先级（用户报「课余量模式同课号不同时间的课全挤一格」根因：旧版无脑按课号
// 借首行——同课号多班全部借成同一条时间）：① 精确同班 code_seq0（前导零归一）
// ② 同课同师（外校课两套编号 seq 对不上时靠教师消歧）③ 同课号任意班次（最后
// 手段，仅剩一门才轮到）。每次渲染现算，不依赖回填时序。
NX.previewJoinRows = function (rows) {
  const ns = NX.normSeq;
  const bySeq = new Map();          // code_seq0 → 有可解析时间的池行
  const byCodeTeacher = new Map();  // code|teacher → 池行
  const catByCode = new Map();      // 课号 → 池行（任意班次）
  const fallbackByCode = new Map();
  for (const c of NX.state.allCourses) {
    if (NX.parseTimeSlots(c.time || '').length > 0 || NX.clockRangesOf(c.note || c.xkTextNote || '', c.time || '').length > 0) {
      const k = c.code + '_' + ns(c.seq);
      if (!bySeq.has(k)) bySeq.set(k, c);
      if (c.teacher && !byCodeTeacher.has(c.code + '|' + c.teacher)) byCodeTeacher.set(c.code + '|' + c.teacher, c);
      if (!catByCode.has(c.code)) catByCode.set(c.code, c);
    } else if ((c.note || c.xkTextNote) && !fallbackByCode.has(c.code)) {
      fallbackByCode.set(c.code, c);
    }
  }
  // knote 键前导零归一索引（写入用原始 seq，可能 "01" vs 借用方 "1"）
  const kn = NX.state.knote || {};
  const knBySeq = new Map();
  for (const k of Object.keys(kn)) {
    const i = k.indexOf('_');
    if (i < 0) continue;
    const nk = k.slice(0, i + 1) + ns(k.slice(i + 1));
    if (!knBySeq.has(nk)) knBySeq.set(nk, kn[k]);
  }
  return rows.map(s => {
    if (NX.parseTimeSlots(s.time || '').length > 0 || NX.clockRangesOf(s.note || s.xkTextNote || '', s.time || '').length > 0) return s;
    const sKey = s.code + '_' + ns(s.seq);
    const c0 = bySeq.get(sKey) || knBySeq.get(sKey)
      || (s.teacher && byCodeTeacher.get(s.code + '|' + s.teacher))
      || catByCode.get(s.code) || fallbackByCode.get(s.code);
    const knoteHit = c0
      || Object.keys(kn).map(k => kn[k] && k.indexOf(s.code + '_') === 0 ? kn[k] : null).filter(Boolean)[0];
    if (!knoteHit) return s;
    return Object.assign({}, s, {
      time: NX.parseTimeSlots(s.time || '').length ? s.time : (knoteHit.time || s.time || ''),
      note: knoteHit.note || s.note || '',
      xkTextNote: knoteHit.xkTextNote || knoteHit.note || s.xkTextNote || '',
      // 学分回填（用户实锤「部分神秘 0 学分」）：候补阶段已选行可能来自一级
      // 课表/候补兜底（credits 恒 0），池行/knote 有真值就补上——暂存学分
      // 合计与预览都吃这个字段
      credits: s.credits || knoteHit.credits || 0,
      teacher: s.teacher || knoteHit.teacher || '',
      name: s.name || knoteHit.name || '',
    });
  });
};

NX.getPreviewCourses = function () {
  const { allCourses, stageCart, savedDrafts, previewMode, previewDraftIdx } = NX.state;
  if (previewMode === 'selected') {
    // OneTHU Courses.tsx 语义：已选视图含候补课（琥珀块 lane 分道共处）——
    // 候选只属于已选视图；版本号带上候选数（队列同步回刷不再吃掉候选块）。
    // 行经 previewJoinRows 与目录行 join（外校课时间在目录行说明列）
    const v = (NX.state.selVersion || 0) + '|' + (NX.state.candidateCourses || []).length + '|' + (NX.state.poolVersion || 0);
    if (NX._selCacheV !== v) {
      const selected = allCourses.filter(c => c.selected);
      const key = c => c.code + '_' + NX.normSeq(c.seq);
      const keys = new Set(selected.map(key));
      const waiting = (NX.state.candidateCourses || []).filter(c => !keys.has(key(c)));
      NX._selCache = NX.previewJoinRows(selected.concat(waiting));
      NX._selCacheV = v;
    }
    return NX._selCache;
  }
  if (previewMode === 'stage') return NX.previewJoinRows(stageCart);
  if (previewMode === 'draft' && previewDraftIdx >= 0 && savedDrafts[previewDraftIdx]) return savedDrafts[previewDraftIdx].courses;
  return [];
};

// 按星期索引当前预览中的所有占用区间。
NX._pvRef = null; NX._pvLen = -1; NX._pvIdx = null;
NX.invalidatePreview = function () { NX._pvRef = null; NX._pvLen = -1; NX._pvIdx = null; };
NX.previewSlotIndex = function () {
  const previewCourses = NX.getPreviewCourses();
  const manualEvents = NX.state.manualEvents || [];
  const version = previewCourses.length + '|' + manualEvents.map(e => [e.id, e.day, e.begin, e.end, e.time].join(':')).join(',');
  if (NX._pvRef !== previewCourses || NX._pvLen !== version) {
    const idx = new Map();
    previewCourses.concat(manualEvents).forEach(pc => {
      NX.scheduleRanges(pc).forEach(r => {
        if (!idx.has(r.day)) idx.set(r.day, []);
        idx.get(r.day).push({ ...r, course: pc });
      });
    });
    NX._pvRef = previewCourses;
    NX._pvLen = version;
    NX._pvIdx = idx;
  }
  return NX._pvIdx;
};

NX.showManualEventModal = function () {
  const { state } = NX;
  const $ = state.$;
  const mask = $('nextthuxk-modal');
  const title = $('nextthuxk-modal-title');
  const body = $('nextthuxk-modal-body');
  if (!mask || !title || !body) return;
  title.textContent = '添加自定义时间占用';
  body.innerHTML = '<div class="nx-manual-form">' +
    '<label>活动名称<input id="nx-manual-name" class="nx-inp" placeholder="例如：社团例会"></label>' +
    '<label>星期<select id="nx-manual-day" class="nx-inp"><option value="1">周一</option><option value="2">周二</option><option value="3">周三</option><option value="4">周四</option><option value="5">周五</option><option value="6">周六</option><option value="7">周日</option></select></label>' +
    '<div style="display:flex;gap:8px"><label style="flex:1">开始时间<input id="nx-manual-begin" type="time" class="nx-inp" value="18:00"></label>' +
    '<label style="flex:1">结束时间<input id="nx-manual-end" type="time" class="nx-inp" value="19:30"></label></div>' +
    '<div class="nx-manual-hint">自由时间轴：任意起止钟点（不限于大节），保存在本地并参与冲突检测。</div>' +
    '<button id="nx-manual-save" class="nx-ai-btn">添加到课表</button></div>';
  mask.classList.add('show');
  const nameInput = $('nx-manual-name');
  nameInput.focus();
  $('nx-manual-save').onclick = async () => {
    const name = nameInput.value.trim();
    if (!name) { NX.showXkResult({ ok: false, msg: '请输入活动名称' }); return; }
    const day = parseInt($('nx-manual-day').value, 10);
    const begin = ($('nx-manual-begin').value || '').trim();
    const end = ($('nx-manual-end').value || '').trim();
    if (!/^\d{1,2}:\d{2}$/.test(begin) || !/^\d{1,2}:\d{2}$/.test(end) || NX.pvToMin(begin) >= NX.pvToMin(end)) {
      NX.showXkResult({ ok: false, msg: '起止时间无效：需 HH:MM 且开始早于结束' });
      return;
    }
    const now = Date.now();
    state.manualEvents.push({ id: now, name, code: 'manual-' + now, seq: '0', day, begin, end, time: '', manual: true, credits: 0 });
    await NX.store.set('manualEvents', state.manualEvents);
    NX.invalidatePreview();
    NX.renderPreviewTT(NX.getPreviewCourses(), $('nextthuxk-preview-info')?.textContent || '当前已选');
    NX.renderStageCart();
    NX.filterCourses();
    mask.classList.remove('show');
    NX.showXkResult({ ok: true, msg: '已添加「' + name + '」（周' + '一二三四五六日'[day - 1] + ' ' + begin + '-' + end + '）' });
  };
};

NX.removeManualEvent = async function (id) {
  const { state } = NX;
  const idx = state.manualEvents.findIndex(e => String(e.id) === String(id));
  if (idx < 0) return;
  const name = state.manualEvents[idx].name;
  state.manualEvents.splice(idx, 1);
  await NX.store.set('manualEvents', state.manualEvents);
  NX.invalidatePreview();
  NX.renderPreviewTT(NX.getPreviewCourses(), state.$('nextthuxk-preview-info')?.textContent || '当前已选');
  NX.renderStageCart();
  NX.filterCourses();
  NX.showXkResult({ ok: true, msg: '已删除「' + name + '」' });
};

NX.findPreviewConflicts = function (course) {
  const idx = NX.previewSlotIndex();
  if (!idx.size) return [];
  const selfSeq = NX.normSeq(course.seq);
  const conflicts = [];
  const seen = new Set();
  for (const r of NX.scheduleRanges(course)) {
    for (const h of idx.get(r.day) || []) {
      if (!NX.rangesOverlap(r, h)) continue;
      const other = h.course;
      if (other === course || (!other.manual && other.code && other.code === course.code && NX.normSeq(other.seq) === selfSeq)) continue;
      const name = other.name || other.code;
      const day = '周' + '一二三四五六日'[r.day - 1];
      const slot = NX.rangeLabel(other.manual ? h : r);
      const k = name + '|' + day + '|' + slot;
      if (seen.has(k)) continue;
      seen.add(k);
      conflicts.push({ name, day, slot });
    }
  }
  return conflicts;
};

// ─── Toast ────────────────────────────────────────────────────

let toastTimeout;
NX.hideXkResult = function () {
  clearTimeout(toastTimeout);
  const toast = NX.state.$('nextthuxk-toast');
  if (toast) toast.style.display = 'none';
};

NX.showXkResult = function (res) {
  const $ = NX.state.$;
  let toast = $('nextthuxk-toast');
  if (!toast) return;
  toast.className = res.ok ? 'nx-toast nx-toast-ok' : 'nx-toast nx-toast-err';
  toast.textContent = (res.ok ? '✓ ' : '✗ ') + (res.msg || (res.ok ? '操作成功' : '操作失败'));
  toast.style.display = 'block';
  toast.style.opacity = '1';
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => {
    toast.style.opacity = '0';
    toastTimeout = setTimeout(NX.hideXkResult, 300);
  }, 2500);
};

// ─── Volunteer Confirmation Modal ─────────────────────────────

NX.showZyModal = function (missingZy) {
  const { esc, state, courseFlag } = NX;
  const $ = state.$;
  return new Promise(resolve => {
    const mask = $('nextthuxk-zy-modal');
    const body = $('nextthuxk-zy-modal-body');
    if (!mask || !body) { resolve(missingZy.map(() => null)); return; }
    body.innerHTML = '<div class="nx-zy-hint">以下课程未能自动获取志愿信息，请手动确认：</div>' + missingZy.map((c, i) => {
      const flag = courseFlag(c) === 'ty' ? '体育' : c.typeLabel || '?';
      const curZy = NX.ordinaryRank(c.zy);
      return '<div class="nx-zy-row">' +
        '<span class="nx-zy-name">' + esc(c.name) + '</span>' +
        '<span class="nx-zy-type">' + esc(flag) + '</span>' +
        '<select class="nx-zy-select nx-zy-modal-sel" data-idx="' + i + '">' +
        '<option value=""' + (curZy === null ? ' selected' : '') + '>志愿未知</option>' +
        '<option value="1"' + (curZy === 1 ? ' selected' : '') + '>第1志愿</option>' +
        '<option value="2"' + (curZy === 2 ? ' selected' : '') + '>第2志愿</option>' +
        '<option value="3"' + (curZy === 3 ? ' selected' : '') + '>第3志愿</option>' +
        '</select></div>';
    }).join('');
    mask.classList.add('show');
    const finish = () => {
      mask.classList.remove('show');
      const values = [];
      body.querySelectorAll('.nx-zy-modal-sel').forEach(sel => values.push(NX.ordinaryRank(sel.value)));
      resolve(values);
    };
    $('nextthuxk-zy-modal-ok').onclick = finish;
    $('nextthuxk-zy-modal-close').onclick = () => {
      mask.classList.remove('show');
      resolve(missingZy.map(() => null));
    };
  });
};

// ─── Resolve Course ZY (志愿信息) ─────────────────────────────

NX.resolveCourseZy = async function (courses, selMap, zyCache) {
  const { state, store, fetchLevelTable, showZyModal } = NX;
  const { isQueuePhase } = state;
  let cacheUpdated = false;
  // 旧缓存未确认的第三志愿来自排队阶段的默认值，不能视为实际填报。
  for (const entry of Object.values(zyCache)) {
    if (!entry || typeof entry !== 'object') continue;
    const rank = entry.confirmed && entry.typeCode === '007' && entry.zy === 0
      ? 0 : entry.confirmed ? NX.ordinaryRank(entry.zy) : null;
    if (entry.zy !== rank) { entry.zy = rank; cacheUpdated = true; }
  }
  const missingZy = [];
  let levelMap = null;
  let selectedChanged = false;
  for (const c of courses) {
    const key = c.code + '_' + (c.seq || '0');
    const s = selMap[key] || selMap[c.code + '_' + NX.normSeq(c.seq)];
    if (c.selected !== !!s || c.zy !== NX.officialRank(s)) selectedChanged = true;
    c.selected = !!s;
    c.priorityVolunteer = s?.priorityVolunteer === true;
    c.withdrawLocked = s?.withdrawLocked === true;
    if (s) {
      const rank = NX.officialRank(s);
      if (rank !== null) {
        c.zy = rank; c.typeCode = s.typeCode; c.typeLabel = s.typeLabel;
        zyCache[key] = { zy: rank, typeCode: s.typeCode, typeLabel: s.typeLabel, confirmed: true };
        cacheUpdated = true;
      } else {
        const cached = zyCache[key];
        if (cached && cached.zy > 0 && cached.confirmed) {
          c.zy = cached.zy; c.typeCode = cached.typeCode; c.typeLabel = cached.typeLabel;
        } else {
          if (!levelMap) levelMap = await fetchLevelTable();
          const lt = levelMap[key];
          if (lt) { c.typeCode = lt.typeCode; c.typeLabel = lt.typeLabel; }
          else { c.typeCode = s.typeCode; c.typeLabel = s.typeLabel; }
          c.zy = null;
          missingZy.push(c);
        }
      }
    } else {
      c.zy = null; c.typeCode = ''; c.typeLabel = '';
    }
  }
  if (missingZy.length) {
    if (isQueuePhase) {
      missingZy.forEach(c => {
        c.zy = null;
        zyCache[c.code + '_' + (c.seq || '0')] = { zy: null, typeCode: c.typeCode, typeLabel: c.typeLabel, confirmed: false };
      });
      cacheUpdated = true;
      if (selectedChanged) NX.state.selVersion = (NX.state.selVersion || 0) + 1;
      return cacheUpdated;
    }
    const values = await showZyModal(missingZy);
    missingZy.forEach((c, i) => {
      if (values[i] > 0) {
        c.zy = values[i];
        // #36-4：用户在弹窗里亲手选过 = 本课号志愿已确认，永不再问
        //（旧版 confirmed:false → 每次 refreshSelected 都重新弹，操作一次弹一次）
        zyCache[c.code + '_' + (c.seq || '0')] = { zy: c.zy, typeCode: c.typeCode, typeLabel: c.typeLabel, confirmed: true, confirmedAt: Date.now() };
        cacheUpdated = true;
      }
    });
  }
  if (selectedChanged) NX.state.selVersion = (NX.state.selVersion || 0) + 1;
  return cacheUpdated;
};

// 连续选退时按成功回执的顺序核对，防止较慢的旧列表覆盖新状态。
NX.refreshSelected = function (options) {
  const guard = NX.semesterGuard();
  const run = () => guard() && NX.readSelectionAfterChange(options);
  const pending = NX._selectionRefresh;
  const next = pending ? pending.then(run, run) : Promise.resolve(run());
  NX._selectionRefresh = next;
  const clear = () => { if (NX._selectionRefresh === next) NX._selectionRefresh = null; };
  next.then(clear, clear);
  return next;
};

NX.readSelectionAfterChange = async function ({ preservePreview = false, authoritativeOnly = false, changedCourse, expected } = {}) {
  const { state, store, fetchSelectedCourses, fetchCandidateCourses, resolveCourseZy, filterCourses, renderPreviewTT } = NX;
  const { allCourses, SEM } = state;
  const guard = NX.semesterGuard();
  const isCurrent = () => guard() && allCourses === state.allCourses;
  // 选退课/退队后整体课表必变，弃缓存重拉正源（#46）
  if (!authoritativeOnly && NX.invalidateWholeTT) NX.invalidateWholeTT();
  // 重新获取已选课程
  let [selected, candidates, levelMap, cachedZy] = await Promise.all([
    fetchSelectedCourses({ authoritativeOnly }),
    fetchCandidateCourses().catch(() => state.candidateCourses),
    NX.fetchLevelTable ? NX.fetchLevelTable().catch(() => state.levelMap || {}) : state.levelMap,
    store.get('zyCache'),
  ]);
  // 少数回执先于教务名单生效；仅在对应班次尚未同步时才重读。
  if (expected && changedCourse) {
    const matches = c => c.code === changedCourse.code && NX.normSeq(c.seq) === NX.normSeq(changedCourse.seq);
    for (const delay of [350, 700, 1050]) {
      if (!isCurrent()) return;
      const needsSelected = expected === 'selected' ? !selected.some(matches) : expected === 'removed' && selected.some(matches);
      const needsQueue = expected === 'candidate' ? !candidates.some(matches) && !selected.some(matches) : expected === 'removed' && candidates.some(matches);
      if (!needsSelected && !needsQueue) break;
      await new Promise(resolve => setTimeout(resolve, delay));
      if (!isCurrent()) return;
      [selected, candidates] = await Promise.all([
        needsSelected || expected === 'candidate' ? fetchSelectedCourses() : selected,
        needsQueue ? fetchCandidateCourses() : candidates,
      ]);
    }
  }
  if (!isCurrent()) return;
  const selMap = {};
  if (authoritativeOnly) {
    allCourses.filter(c => c.selected).forEach(c => { selMap[c.code + '_' + NX.normSeq(c.seq)] = c; });
  }
  selected.forEach(s => { selMap[s.code + '_' + NX.normSeq(s.seq)] = s; });
  // 类型源失效重拉（学期内教务可能调整类型标记；1 请求）
  state.levelMap = levelMap;
  NX.applyLevelMap(allCourses);
  const zyCache = cachedZy || {};
  const cacheUpdated = await resolveCourseZy(allCourses, selMap, zyCache);
  if (!isCurrent()) return;
  if (cacheUpdated) await store.set('zyCache', zyCache);
  // 重新获取候补队列（排队选课后状态会变化）
  if (!isCurrent()) return;
  state.candidateCourses = candidates;
  state.selVersion = (state.selVersion || 0) + 1;
  // 同步 isCandidate 标记
  const candidateMap = new Map(state.candidateCourses.map(c => [c.code + '_' + NX.normSeq(c.seq), c]));
  allCourses.forEach(c => {
    const candidate = candidateMap.get(c.code + '_' + NX.normSeq(c.seq));
    c.isCandidate = !!candidate;
    if (candidate && !c.selected) {
      c.zy = NX.officialRank(candidate);
      c.priorityVolunteer = candidate.priorityVolunteer === true;
      c.typeCode = candidate.typeCode;
      c.typeLabel = candidate.typeLabel;
    }
  });
  // 选课名单一到就更新课表和按钮，余量和概率随后回填。
  filterCourses();
  NX.renderQueueSection();
  if (preservePreview && state.previewMode !== 'selected') NX.refreshPreviewTT();
  else {
    state.previewMode = 'selected';
    renderPreviewTT(NX.getPreviewCourses(), '当前已选');
  }
  // 暂存区中已是已选/候补的课刷新为课表正源时间（有改动才重渲）
  try { await NX.syncStageWithWholeTT(); } catch (e) { console.warn(NX.TAG, 'stage sync:', e); }
  if (!isCurrent()) return;
  // 课余量/排队同步（池内按需，提交选课后余量必变）；非队列阶段走志愿统计
  try {
    const changed = changedCourse && (NX.getCourse(changedCourse.code, changedCourse.seq) || changedCourse);
    const qResult = await NX.fetchQueueData(changed ? [changed] : allCourses, { targeted: !!changed });
    if (!isCurrent()) return;
    state.queueDataMap = changed && qResult.phase && state.isQueuePhase
      ? Object.assign({}, state.queueDataMap, qResult.map) : qResult.map;
    const phaseChanged = state.isQueuePhase !== qResult.phase;
    state.isQueuePhase = qResult.phase;   // 同 content.js：纯 xkqkSearch 探针
    if (state.isQueuePhase) {
      allCourses.forEach(c => {
        const q = state.queueDataMap[c.code + '_' + NX.normSeq(c.seq)];
        if (q) { c.available = q.qRemaining > 0; c.remaining = q.qRemaining; c.capacity = q.qCapacity; }
      });
    } else {
      const target = phaseChanged ? null : changed;
      let vol;
      if (target && !NX.isSportsCourse(target)) {
        vol = await NX.fetchVolCourse(target.code).catch(() => ({}));
        if (!vol[target.code + '_' + NX.normSeq(target.seq)] && NX.deptCodeOf(target.department) && state.SEM === SEM) {
          Object.assign(vol, await NX.fetchVolunteer([target], { force: true }));
        }
      } else {
        vol = await NX.fetchVolunteer(target ? [target] : allCourses, { force: true });
      }
      if (!isCurrent()) return;
      state.volMap = Object.assign({}, state.volMap, vol);
      NX.applyVolunteer(allCourses.concat(state._searchRows || []), state.volMap);
    }
  } catch (e) { /* 保持现有余量数据 */ }
  if (!isCurrent()) return;
  filterCourses();
  try { NX.renderStageCart(); } catch (e) {}   // 暂存余量徽章随刷新点亮（提交选课后余量必变）
  try { NX.renderDrafts(); } catch (e) {}      // 草稿行已选/排队徽章同步（选课/退队后状态必变）
  NX.refreshCourseModalVolunteer();
  NX.refreshPreviewTT();
};

// ─── Stage Cart & Drafts ──────────────────────────────────────

// 学分规则迁移（启动全量重算，用户决策）：本校课（课号纯数字）的暂存/草稿
// 快照学分按「课号最后一位」重算（NX.lastDigitCredits）；外校课（返回 null）
// 保留旧快照。返回是否有改动，调用方决定是否写盘。
NX.migrateStageCredits = function (stageCart, savedDrafts) {
  let changed = false;
  const fix = it => {
    if (!it || !it.code) return;
    const cr = NX.lastDigitCredits(it.code);
    if (cr !== null && (it.credits || 0) !== cr) { it.credits = cr; changed = true; }
  };
  (stageCart || []).forEach(fix);
  (savedDrafts || []).forEach(d => (d.courses || []).forEach(fix));
  return changed;
};

// 暂存区与整体课表同步：暂存项若已是已选/候补课（会出现在个人整体课表里），
// time/teacher 快照以课表正源刷新（旧快照可能带着 yxSearchTab 脏时间——假
// 冲突「周一 5-6节 思想文化素养 × 工程表达」即此来）；暂存且未选的课课表
// 里没有，map 命不中，保持原快照。有改动才写盘 + 重渲。
NX.syncStageWithWholeTT = async function () {
  const { state, store, renderStageCart, renderPreviewTT, invalidatePreview } = NX;
  const { stageCart } = state;
  if (!stageCart || !stageCart.length) return;
  const sig = c => [c.code, c.time || '', c.teacher || '', c.name || ''].join('|');
  const before = stageCart.map(sig).join(';');
  await NX.overrideFromWholeTT(stageCart);
  if (stageCart.map(sig).join(';') === before) return;
  store.set('stageCart', stageCart);
  invalidatePreview();
  try { renderStageCart(); } catch (e) {}
  try {
    if (state.previewMode === 'stage') renderPreviewTT(stageCart, (state.$('nextthuxk-preview-info') || {}).textContent || '暂存课表');
  } catch (e) {}
};

NX.normalizeDraftRanks = function (courses) {
  let changed = false;
  for (const c of courses) {
    const rank = NX.draftRank(c.flag, c.zy);
    if (rank !== c.zy) { c.zy = rank; changed = true; }
  }
  return changed;
};

NX.draftChoice = function (c) {
  const official = NX.getCourse?.(c.code, c.seq);
  if (official?.selected && official.priorityVolunteer) return { flag: 'rx', zy: 0 };
  return { flag: c.flag, zy: NX.draftRank(c.flag, c.zy) };
};

// #36-2：把课程加入当前正在预览的草稿（此前草稿「编辑」只能删不能加）
NX.addToCurrentDraft = function (code, seq, flag, zy) {
  const { state, store, showXkResult, baseFlag, renderDrafts, renderPreviewTT } = NX;
  const { allCourses, savedDrafts, previewDraftIdx } = state;
  const $ = state.$;
  const d = savedDrafts[previewDraftIdx];
  if (!d) { showXkResult({ ok: false, msg: '先在草稿列表点「预览 & 修改」选中一个草稿' }); return; }
  const c = allCourses.find(x => x.code === code && NX.normSeq(x.seq || '0') === NX.normSeq(seq || '0'));
  if (!c) return;
  if (d.courses.some(s => s.code === code && NX.normSeq(s.seq || '0') === NX.normSeq(seq || '0'))) {
    showXkResult({ ok: false, msg: '该课程已在草稿「' + d.name + '」中' }); return;
  }
  d.courses.push({
    code: c.code, seq: c.seq || '0', name: c.name, teacher: c.teacher || '',
    time: c.time || '', credits: c.credits || 0,
    ...NX.draftChoice({ code, seq, flag: flag || baseFlag(c), zy }),
    baseFlag: baseFlag(c),
  });
  store.set('drafts', savedDrafts);
  renderDrafts();
  NX.invalidatePreview();
  renderPreviewTT(d.courses, '草稿「' + d.name + '」预览');
  showXkResult({ ok: true, msg: '已加入草稿「' + d.name + '」（现有 ' + d.courses.length + ' 门）' });
};

NX.addToStage = function (code, seq, flag, zy) {
  const { state, store, showXkResult, baseFlag, renderStageCart, filterCourses } = NX;
  const { allCourses, stageCart } = state;
  const c = allCourses.find(x => x.code === code && NX.normSeq(x.seq || '0') === NX.normSeq(seq || '0'));
  if (!c) return;
  NX.knoteRemember(c.code, c.seq, c.note || c.xkTextNote || '', c.time || '');   // 暂存的时候把时间暂存起来
  if (stageCart.some(s => s.code === code && NX.normSeq(s.seq) === NX.normSeq(seq || '0'))) {
    showXkResult({ ok: false, msg: '该课程已在暂存区' }); return;
  }
  stageCart.push({
    code: c.code, seq: c.seq || '0', name: c.name, teacher: c.teacher || '',
    time: c.time || '', credits: c.credits || 0, ...NX.draftChoice({ code, seq, flag, zy }),
    baseFlag: baseFlag(c),
    note: (c.note || c.xkTextNote || ''),   // 外校真实时间载体（课表预览 clockRangesOf 用）
  });
  renderStageCart();
  store.set('stageCart', stageCart);
  showXkResult({ ok: true, msg: '已暂存「' + c.name + '」' });
};

NX.removeFromStage = function (idx) {
  const { state, store, renderStageCart, filterCourses, invalidatePreview } = NX;
  state.stageCart.splice(idx, 1);
  NX.invalidatePreview();
  renderStageCart();
  store.set('stageCart', state.stageCart);
  filterCourses();
};

NX.askReplaceDraft = function (name, courses) {
  const { state, store, showXkResult, renderDrafts } = NX;
  const { savedDrafts } = state;
  if (savedDrafts.length < 5) {
    savedDrafts.push({ id: Date.now(), name, courses: [...courses], createdAt: Date.now() });
    renderDrafts(); store.set('drafts', savedDrafts);
    return true;
  }
  const list = savedDrafts.map((d, i) => (i + 1) + '. ' + d.name + ' (' + d.courses.length + '门·' + d.courses.reduce((s, c) => s + (c.credits || 0), 0) + '学分)').join('\n');
  const choice = prompt('草稿已满(5/5)，输入要替换的编号(1-5)，取消则不保存：\n' + list);
  if (!choice) return false;
  const idx = parseInt(choice) - 1;
  if (isNaN(idx) || idx < 0 || idx >= 5) { showXkResult({ ok: false, msg: '已取消' }); return false; }
  savedDrafts[idx] = { id: Date.now(), name, courses: [...courses], createdAt: Date.now() };
  renderDrafts(); store.set('drafts', savedDrafts);
  return true;
};

NX.saveDraft = function () {
  const { state, store, showXkResult, askReplaceDraft, renderStageCart, filterCourses } = NX;
  const $ = state.$;
  const nameInput = $('nextthuxk-draft-name');
  const name = (nameInput?.value || '').trim() || '草稿' + (state.savedDrafts.length + 1);
  if (!state.stageCart.length) { showXkResult({ ok: false, msg: '暂存区没有课程' }); return; }
  if (askReplaceDraft(name, state.stageCart)) {
    state.stageCart = [];
    if (nameInput) nameInput.value = '';
    renderStageCart(); store.set('stageCart', state.stageCart);
    filterCourses();
    showXkResult({ ok: true, msg: '草稿「' + name + '」已保存' });
  }
};

NX.saveSelectedAsDraft = function () {
  const { state, showXkResult, askReplaceDraft } = NX;
  const { allCourses, candidateCourses } = state;
  const selected = allCourses.filter(c => c.selected);
  const selKeys = new Set(selected.map(c => c.code + '_' + NX.normSeq(c.seq || '0')));
  const queued = (candidateCourses || []).filter(c => !selKeys.has(c.code + '_' + NX.normSeq(c.seq || '0')));
  if (!selected.length && !queued.length) { showXkResult({ ok: false, msg: '没有已选或候补课程' }); return; }
  const snap = c => ({
    code: c.code, seq: c.seq || '0', name: c.name, teacher: c.teacher || '',
    time: c.time || '', credits: c.credits || 0,
    flag: c.priorityVolunteer ? 'rx' : NX.typeCodeToFlag(c.typeCode),
    zy: NX.officialRank(c), baseFlag: NX.baseFlag(c),
  });
  const courses = selected.map(snap).concat(queued.map(snap));
  const d = new Date();
  const name = '已选+候补 ' + (d.getMonth() + 1) + '/' + d.getDate();
  if (askReplaceDraft(name, courses)) {
    showXkResult({ ok: true, msg: '已保存「' + name + '」（已选 ' + selected.length + ' 门 + 候补 ' + queued.length + ' 门）' });
  }
};

NX.deleteDraft = function (idx) {
  const { state, store, renderDrafts } = NX;
  state.savedDrafts.splice(idx, 1);
  renderDrafts();
  store.set('drafts', state.savedDrafts);
};

NX.exportDraft = function (draft) {
  const { showXkResult } = NX;
  const data = {
    v: 1, name: draft.name,
    courses: draft.courses.map(c => ({
      code: c.code, seq: c.seq, name: c.name, teacher: c.teacher, time: c.time,
      credits: c.credits, ...NX.draftChoice(c), baseFlag: c.baseFlag,
    })),
  };
  const json = JSON.stringify(data);
  // #36-1：content script 无 clipboardWrite 权限时 navigator.clipboard 是
  // undefined（Firefox/部分 Chromium）→ 直接抛 TypeError 且无人接住 = 按钮
  // 「单击无反应」实锤。修：可用性探测 + 两条降级（execCommand → 直接弹
  // textarea 让用户手动 Ctrl+C），任何路径都有可见反馈。
  const fallbackCopy = () => {
    const ta = document.createElement('textarea');
    ta.value = json;
    ta.style.cssText = 'position:fixed;top:50%;left:50%;width:520px;max-width:86vw;height:160px;transform:translate(-50%,-50%);z-index:99999;font:12px/1.5 monospace;padding:10px;border-radius:10px;border:1px solid rgba(28,39,64,.2);box-shadow:0 12px 48px rgba(28,39,64,.28)';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    if (ok) {
      ta.remove();
      showXkResult({ ok: true, msg: '「' + draft.name + '」已复制到剪贴板' });
    } else {
      showXkResult({ ok: false, msg: '自动复制失败：文本框已弹出，请全选后 Ctrl+C 手动复制' });
    }
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(json).then(
      () => showXkResult({ ok: true, msg: '「' + draft.name + '」已复制到剪贴板，可分享给他人' }),
      fallbackCopy
    );
  } else {
    fallbackCopy();
  }
};

NX.exportStageCart = function () {
  const { state, exportDraft, showXkResult } = NX;
  if (!state.stageCart.length) { showXkResult({ ok: false, msg: '暂存区没有课程' }); return; }
  exportDraft({ name: '暂存课表', courses: state.stageCart });
};

NX.importToStage = function (jsonStr) {
  const { state, store, baseFlag, renderStageCart, showXkResult } = NX;
  const { allCourses, stageCart } = state;
  try {
    const data = JSON.parse(jsonStr.trim());
    if (!data.courses || !Array.isArray(data.courses)) throw new Error('数据格式错误');
    let added = 0;
    data.courses.forEach(c => {
      if (!stageCart.some(s => s.code === c.code && NX.normSeq(s.seq) === NX.normSeq(c.seq))) {
        // flag 兜底同 promoteDraft：导入行缺 flag 查池按 baseFlag（体育判定链），
        // 不得默认必修（体育/任选会被教务拒 = 漏选）
        const ac = allCourses.find(x => x.code === c.code && NX.normSeq(x.seq || '0') === NX.normSeq(c.seq || '0'));
        const bf = c.baseFlag || (ac ? baseFlag(ac) : 'rx');
        stageCart.push({
          code: c.code, seq: c.seq || '0', name: c.name || '', teacher: c.teacher || '',
          time: c.time || '', credits: c.credits || 0, ...NX.draftChoice({ ...c, flag: c.flag || bf }),
          baseFlag: bf,
        });
        added++;
      }
    });
    NX.invalidatePreview();
    renderStageCart();
    store.set('stageCart', stageCart);
    showXkResult({ ok: true, msg: '已导入 ' + added + ' 门课程到暂存区' });
  } catch (e) { showXkResult({ ok: false, msg: '导入失败: ' + e.message }); }
};

// ─── 草稿差量比对 ─────────────────────────────────────────────
// 已选课：同 code_seq 但志愿不同 → toAdjustSel（走 changeVolunteer，不退选重选）；
// 候补课：本轮只按 code_seq 判断，不比较志愿（避免退队重排重置排队位次）。
// 当前志愿未知（null，一级课表兜底）不参与比较，防止误改真实志愿。
NX.diffDraftCourses = function (current, cand, draftCourses) {
  const keyOf = c => c.code + '_' + NX.normSeq(c.seq || '0');
  const curZy = NX.officialRank;
  const draftZy = c => NX.draftRank(c.flag, c.zy);
  const draftByKey = new Map((draftCourses || []).map(c => [keyOf(c), c]));
  const curByKey = new Map((current || []).map(c => [keyOf(c), c]));
  const candKeys = new Set((cand || []).map(keyOf));
  const absentSelected = (current || []).filter(c => !draftByKey.has(keyOf(c)));
  const toDropSel = absentSelected.filter(c => !c.withdrawLocked);
  const lockedSelected = absentSelected.filter(c => c.withdrawLocked);
  const dropSelKeys = new Set(absentSelected.map(keyOf));
  const toDropQueue = (cand || []).filter(c => !draftByKey.has(keyOf(c)) && !dropSelKeys.has(keyOf(c)));
  const toAdjustSel = [];
  const toSubmit = [];
  (draftCourses || []).forEach(d => {
    const k = keyOf(d);
    const sel = curByKey.get(k);
    if (sel) {
      const from = curZy(sel), to = draftZy(d);
      if (!sel.priorityVolunteer && from > 0 && to > 0 && from !== to) toAdjustSel.push({ course: d, current: sel, from, to });
      return;
    }
    if (candKeys.has(k)) return;   // 候补志愿差异本轮不处理
    toSubmit.push(d);
  });
  return { toDropSel, toDropQueue, toAdjustSel, toSubmit, lockedSelected };
};

NX.promoteDraft = async function (draft) {
  const { state, showXkResult, fetchSelectedCourses, fetchCandidateCourses, dropCourse, submitCourse, changeVolunteer, refreshSelected, renderPreviewTT } = NX;
  if (state._adjustingVolunteer || state._promotingDraft) return showXkResult({ ok: false, msg: '正在调整志愿或提交草稿，请稍候' });
  state._promotingDraft = true;
  const $ = state.$;
  const toast = $('nextthuxk-toast');
  const prog = (msg) => { if (toast) { toast.className = 'nx-toast'; toast.style.cssText = 'display:block;opacity:1;background:rgba(29,31,36,.82);backdrop-filter:blur(20px) saturate(180%);-webkit-backdrop-filter:blur(20px) saturate(180%);color:#fff'; toast.textContent = msg; } };
  try {
    prog('正在获取已选与候补课程…');
    const [current, cand] = await Promise.all([fetchSelectedCourses(), fetchCandidateCourses()]);
    state.candidateCourses = cand;   // dropCourse 靠此列表路由退队(dlDelete)/退选(deleteYxk)路径
    // 差量比对（课号+课序号，前导零归一）：相同保留不动，多余已选退选、多余候补退队，
    // 已选课志愿不同走 changeVolunteer，缺失草稿课才选入。候补志愿差异本轮不处理。
    const { toDropSel, toDropQueue, toAdjustSel, toSubmit, lockedSelected } = NX.diffDraftCourses(current, cand, draft.courses);
    const keyOf = c => c.code + '_' + NX.normSeq(c.seq || '0');
    // 优先资格由教务认定。先确认所有优先行，再进行任何退选、退队或调档。
    const incomplete = toSubmit.filter(c => NX.draftRank(c.flag, c.zy) === null);
    if (incomplete.length) {
      showXkResult({ ok: false, msg: '请先填写以下新增课程的志愿：' +
        incomplete.map(c => c.name || c.code).join('、') + '。本次未提交。' });
      return;
    }
    const priorityKeys = new Set(current.filter(c => c.priorityVolunteer).map(keyOf));
    const unmatched = draft.courses.filter(c => NX.draftRank(c.flag, c.zy) === 0 && !priorityKeys.has(keyOf(c)));
    if (unmatched.length) {
      showXkResult({ ok: false, msg: '教务未确认以下课程的任选优先志愿：' +
        unmatched.map(c => c.name || c.code).join('、') + '。请刷新已选或改用普通志愿，本次未提交。' });
      return;
    }
    const draftKeys = new Set(draft.courses.map(keyOf));
    const merged = current.concat(cand);
    if (!toDropSel.length && !toDropQueue.length && !toAdjustSel.length && !toSubmit.length) {
      await refreshSelected();
      showXkResult({ ok: true, msg: lockedSelected.length
        ? '保留 ' + lockedSelected.length + ' 门不可退选课程，无需提交'
        : '草稿「' + draft.name + '」与当前课表一致，无需提交' });
      return;
    }
    const nameOf = c => (c.name || c.code) + ' (' + c.code + '_' + (c.seq || '0') + ')';
    const section = (title, arr) => ['· ' + title + ' ' + arr.length + ' 门：'].concat(arr.map((c, i) => '  ' + (i + 1) + '. ' + nameOf(c)));
    const adjustKeys = new Set(toAdjustSel.map(it => keyOf(it.current)));
    const keptCount = new Set(merged.filter(c => draftKeys.has(keyOf(c)) && !adjustKeys.has(keyOf(c))).map(keyOf)).size;
    const lines = ['草稿「' + draft.name + '」与当前选课状态比对：', '· 保留（已选/候补已有）' + keptCount + ' 门'];
    if (lockedSelected.length) lines.push(...section('不可退选，将保留', lockedSelected));
    if (toDropSel.length) lines.push(...section('将退选', toDropSel));
    if (toDropQueue.length) lines.push(...section('将退出候补', toDropQueue));
    if (toAdjustSel.length) {
      lines.push('· 将调整志愿 ' + toAdjustSel.length + ' 门：');
      toAdjustSel.forEach((it, i) => lines.push('  ' + (i + 1) + '. ' + nameOf(it.course) + ' 第' + it.from + '志愿 → 第' + it.to + '志愿'));
    }
    if (toSubmit.length) lines.push(...section('将选入', toSubmit));
    lines.push('确认提交？');
    if (!confirm(lines.join('\n'))) return;
    const acts = [];
    if (toDropSel.length) acts.push('退选 ' + toDropSel.length + ' 门');
    if (toDropQueue.length) acts.push('退出候补 ' + toDropQueue.length + ' 门');
    if (toAdjustSel.length) acts.push('调整志愿 ' + toAdjustSel.length + ' 门');
    if (toSubmit.length) acts.push('选入 ' + toSubmit.length + ' 门');
    if (!confirm('二次确认：即将' + acts.join('、') + '。\n执行过程中请勿关闭或刷新页面。确认开始执行？')) return;
    const failures = [];
    const changes = [...toDropSel, ...toDropQueue, ...toAdjustSel.map(it => it.current), ...toSubmit];
    let writesLeft = changes.length;
    const paceNext = async ms => {
      if (--writesLeft && ms) await new Promise(resolve => setTimeout(resolve, ms));
    };
    for (let i = 0; i < toDropSel.length; i++) {
      prog('退选 ' + (i + 1) + '/' + toDropSel.length + ': ' + (toDropSel[i].name || toDropSel[i].code));
      const res = await dropCourse(toDropSel[i].code, toDropSel[i].seq);
      if (!res.ok) failures.push(nameOf(toDropSel[i]) + '：' + res.msg);
      await paceNext(1000);
    }
    for (let i = 0; i < toDropQueue.length; i++) {
      prog('退队 ' + (i + 1) + '/' + toDropQueue.length + ': ' + (toDropQueue[i].name || toDropQueue[i].code));
      const res = await dropCourse(toDropQueue[i].code, toDropQueue[i].seq);
      if (!res.ok) failures.push(nameOf(toDropQueue[i]) + '：' + res.msg);
      await paceNext(1000);
    }
    // 调整志愿放在选入之前；先降后升（目标 3→1），先释放高优先级名额，
    // 避免交换志愿时被「第1志愿最多1门」等上限拦截。
    const adjustOrder = toAdjustSel.slice().sort((a, b) => b.to - a.to);
    for (let i = 0; i < adjustOrder.length; i++) {
      const it = adjustOrder[i];
      const label = it.course.name || it.course.code;
      prog('调整志愿 ' + (i + 1) + '/' + adjustOrder.length + ': ' + label + ' → 第' + it.to + '志愿');
      let res;
      try { res = await changeVolunteer(it.current.code, it.current.seq || it.course.seq, it.to); }
      catch (e) { res = { ok: false, msg: e.message }; }
      if (!res || !res.ok) failures.push(label + '：' + ((res && res.msg) || '调整失败'));
      await paceNext(0);
    }
    for (let i = 0; i < toSubmit.length; i++) {
      const c = toSubmit[i];
      prog('选课 ' + (i + 1) + '/' + toSubmit.length + ': ' + (c.name || c.code));
      // flag 兜底链（用户实锤「体育课经常漏选」）：草稿行缺 flag 不得默认
      // 必修——体育/任选走 bx 通道会被教务拒。查池行按 baseFlag（含体育
      // 判定链）取身份，池里也没有才落 bx。
      let flag = c.flag;
      if (!flag) {
        const ac = NX.state.allCourses.find(x => x.code === c.code && NX.normSeq(x.seq || '0') === NX.normSeq(c.seq || '0'));
        flag = ac ? NX.baseFlag(ac) : 'bx';
      }
      const res = await submitCourse(c.code, c.seq, NX.draftRank(flag, c.zy), flag);
      if (!res.ok) failures.push(nameOf(c) + '：' + res.msg);
      await paceNext(2000);
    }
    await refreshSelected({ changedCourse: changes.length === 1 ? changes[0] : undefined });
    if (failures.length) {
      showXkResult({ ok: false, msg: '以下操作未确认成功：' + failures.join('；') });
      return;
    }
    const done = [];
    if (toDropSel.length) done.push('退选' + toDropSel.length);
    if (toDropQueue.length) done.push('退队' + toDropQueue.length);
    if (toAdjustSel.length) done.push('调整志愿' + toAdjustSel.length);
    if (toSubmit.length) done.push('选入' + toSubmit.length);
    showXkResult({ ok: true, msg: '课表「' + draft.name + '」已提交（' + done.join('·') + '）！' });
  } catch (e) { showXkResult({ ok: false, msg: '提交出错（已执行部分不回滚）: ' + e.message }); }
  finally { state._promotingDraft = false; }
};

// ─── 退选玻璃警告弹窗（用户令：每退一门课，大弹窗警告「xxx课即将退选，请确认！」
//     材质与课程简介弹窗 nx-modal 同款玻璃）──────────────────────
NX.confirmDrop = function (name, keyText) {
  const { esc, state } = NX;
  const $ = state.$;
  return new Promise(resolve => {
    const mask = $('nextthuxk-drop-modal');
    const titleEl = $('nextthuxk-drop-title');
    const subEl = $('nextthuxk-drop-sub');
    if (!mask || !titleEl || !subEl) { resolve(window.confirm('确定退选「' + name + '」？此操作将真实退课！')); return; }
    titleEl.textContent = '⚠️ ' + name + ' 即将退选';
    subEl.textContent = keyText + ' · 退选是真实退课操作，立即生效；补退选阶段退掉的名额可能立刻被抢走。如非本意请点「取消」。';
    mask.classList.add('show');
    const done = ok => { mask.classList.remove('show'); cleanup(); resolve(ok); };
    const onOk = () => done(true);
    const onNo = () => done(false);
    const onMask = ev => { if (ev.target === mask) done(false); };
    const okBtn = $('nextthuxk-drop-ok');
    const noBtns = [$('nextthuxk-drop-no'), $('nextthuxk-drop-no2')].filter(Boolean);
    okBtn.onclick = onOk; noBtns.forEach(b => { b.onclick = onNo; }); mask.onclick = onMask;
    function cleanup() { okBtn.onclick = null; noBtns.forEach(b => { b.onclick = null; }); mask.onclick = null; }
  });
};

// 按学期和教学班保存配比锁。只固定优化器的选项，仍允许用户手动改志愿。
const lockPrefix = sem => NX.SP + 'volunteerLock:' + sem + ':';
NX.isVolunteerLocked = c => !!NX.state.volunteerLocks?.has(NX.favoriteKey(c));

NX.loadVolunteerLocks = async function () {
  const { state } = NX;
  const isCurrent = NX.semesterGuard();
  const prefix = lockPrefix(state.SEM);
  const local = NX.browser.storage.local;
  try {
    const keys = local.getKeys ? await local.getKeys() : Object.keys(await local.get(null));
    if (isCurrent()) state.volunteerLocks = new Set(keys.filter(k => k.startsWith(prefix)).map(k => k.slice(prefix.length)));
  } catch (err) {
    if (isCurrent()) state.volunteerLocks = null;
    console.warn(NX.TAG, '志愿锁定状态读取失败', err);
  }
};

NX.volunteerLocksChanged = function (changes, area) {
  const { state } = NX;
  if (area !== 'local' || !state.SEM || !state.volunteerLocks) return;
  const prefix = lockPrefix(state.SEM);
  let changed = false;
  for (const [key, change] of Object.entries(changes)) {
    if (!key.startsWith(prefix)) continue;
    const id = key.slice(prefix.length);
    if (state.volunteerLocks.has(id) === !!change.newValue) continue;
    if (change.newValue) state.volunteerLocks.add(id);
    else state.volunteerLocks.delete(id);
    changed = true;
  }
  if (changed) NX.renderVolunteerList();
};

NX.setVolunteerLock = async function (course, locked) {
  const { state } = NX;
  if (!state.SEM || state.semesterLoading || !state.volunteerLocks || state._adjustingVolunteer ||
      !course?.selected || ![1, 2, 3].includes(NX.volunteerLevel(course))) return;
  const isCurrent = NX.semesterGuard();
  const key = lockPrefix(state.SEM) + NX.favoriteKey(course);
  const local = NX.browser.storage.local;
  if (locked) await local.set({ [key]: true });
  else await local.remove(key);
  if (isCurrent()) NX.volunteerLocksChanged({ [key]: { newValue: locked } }, 'local');
};

NX.canAdjustZy = function (code, seq, targetZy) {
  const { state, zyTypeOf, ZY_LIMITS } = NX;
  const { allCourses } = state;
  const course = NX.getCourse(code, seq);
  if (state.semesterLoading || !course?.selected || course.priorityVolunteer || ![1, 2, 3].includes(Number(course.zy)) ||
      ![1, 2, 3].includes(targetZy) || Number(course.zy) === targetZy) return false;
  const zt = zyTypeOf(course);
  let count = 0;
  allCourses.forEach(c => {
    if (!c.selected) return;
    if (c.code === code && NX.normSeq(c.seq || '0') === NX.normSeq(seq || '0')) return;
    if (zyTypeOf(c) !== zt) return;
    if (!c.priorityVolunteer && Number(c.zy) === targetZy) count++;
  });
  const limits = ZY_LIMITS[zt] || ZY_LIMITS.bx;
  return count < (limits[targetZy - 1]?.[1] || 0);
};

// 先填空位。若一、二志愿互换且均已满，先借用不限额的三志愿。
NX.volunteerSteps = function (plan) {
  const used = {};
  for (const { flag, from } of plan.rows) {
    used[flag] ||= [0, 0, 0, 0];
    used[flag][from]++;
  }
  const pending = plan.changes.map(c => ({ ...c }));
  const steps = [];
  while (pending.length) {
    const i = pending.findIndex(c => used[c.flag][c.to] < NX.ZY_LIMITS[c.flag][c.to - 1][1]);
    const move = i < 0 ? pending.find(c => c.from !== 3) : pending.splice(i, 1)[0];
    const to = i < 0 ? 3 : move.to;
    steps.push({ ...move, to, temporary: i < 0 });
    used[move.flag][move.from]--;
    used[move.flag][to]++;
    move.from = to;
  }
  return steps;
};

NX.applyVolunteerPlan = async function (plan, isCurrent) {
  const { state, showXkResult } = NX;
  if (!plan.changes.length || !isCurrent() || state.semesterLoading || state.isQueuePhase || state._adjustingVolunteer) return;
  const lockWarning = '志愿锁定状态已变化，请核对最新配比';
  if (!state.volunteerLocks || plan.changes.some(NX.isVolunteerLocked)) {
    return showXkResult({ ok: false, msg: lockWarning });
  }
  if (state._promotingDraft) {
    return showXkResult({ ok: false, msg: '请等待课程同步完成后再应用配比' });
  }
  const steps = NX.volunteerSteps(plan);
  const lines = steps.map(s => NX.flagName(s.flag) + ' · ' + s.name + '（' + s.code + '-' + s.seq + '） ' +
    s.from + ' → ' + s.to + ' 志愿' + (s.temporary ? '（临时腾位）' : ''));
  if (!window.confirm('将向教务提交 ' + plan.changes.length + ' 门课的志愿调整，共 ' + steps.length + ' 步。\n\n' +
    lines.join('\n') + '\n\n任何一步未获确认即停止，已提交的改动不会自动撤销。确认提交？')) return;

  let done = 0;
  let result;
  state._adjustingVolunteer = true;
  state._volunteerError = null;
  state._lastAdjusted = null;
  state._applyingPlan = '正在核对教务志愿…';
  try {
    NX.renderVolunteerList();
    const keys = plan.changes.map(c => lockPrefix(state.SEM) + NX.favoriteKey(c));
    const [selected, locks] = await Promise.all([
      NX.fetchSelectedCourses({ authoritativeOnly: true }),
      NX.browser.storage.local.get(keys),
    ]);
    if (!isCurrent()) return;
    if (keys.some(k => locks[k])) throw new Error(lockWarning);
    const byKey = new Map(selected.filter(c => NX.zyTypeOf(c) !== 'ty').map(c => [NX.favoriteKey(c), c]));
    if (byKey.size !== plan.rows.length || plan.rows.some(row => {
      const c = byKey.get(NX.favoriteKey(row));
      return !c || NX.zyTypeOf(c) !== row.flag || NX.volunteerLevel(c) !== row.from;
    })) throw new Error('无法核对原志愿或教务数据已变化，请刷新后重新查看配比');
    for (const step of steps) {
      if (!isCurrent()) return;
      if (!state.volunteerLocks || NX.isVolunteerLocked(step)) throw new Error(lockWarning);
      if (state.isQueuePhase || state.semesterLoading) throw new Error('选课阶段已变化');
      state._applyingPlan = '正在提交 ' + (done + 1) + '/' + steps.length + ' · ' + step.name + ' → ' + step.to + ' 志愿';
      NX.renderVolunteerList();
      const res = await NX.changeVolunteer(step.code, step.seq, step.to);
      if (!res.ok) throw new Error(step.name + '：' + res.msg);
      done++;
    }
    result = { ok: true, msg: '教务已确认 ' + plan.changes.length + ' 门课的志愿调整' };
  } catch (e) {
    const interim = steps.slice(0, done).find(s => s.temporary &&
      !steps.slice(0, done).some(t => !t.temporary && NX.favoriteKey(t) === NX.favoriteKey(s)));
    const warning = interim ? '。请核对「' + interim.name + '」，该课曾临时调至三志愿。' : '';
    result = { ok: false, msg: '调整已停止，教务已确认 ' + done + '/' + steps.length + ' 步。' + e.message + warning };
  } finally {
    try {
      if (isCurrent()) {
        state._applyingPlan = '正在刷新已选志愿…';
        NX.renderVolunteerList();
        await NX.refreshSelected({ preservePreview: true, authoritativeOnly: true });
      }
    } catch (e) {
      result = { ok: false, msg: '教务已确认 ' + done + '/' + steps.length + ' 步，刷新失败，请核对志愿' };
    } finally {
      state._applyingPlan = null;
      state._adjustingVolunteer = false;
      if (isCurrent() && result && !result.ok) state._volunteerError = { isCurrent, msg: result.msg };
      NX.renderVolunteerList();
      if (isCurrent() && result) showXkResult(result);
    }
  }
};

NX.handleVolunteerAdjustment = async function (button) {
  const { state, getCourse, canAdjustZy, showXkResult, changeVolunteer, refreshSelected } = NX;
  const { code, seq, currentZy, targetZy, semesterRevision } = button.dataset;
  if (button.disabled || state._adjustingVolunteer || state._promotingDraft || state.semesterLoading ||
      semesterRevision !== String(state.semesterRevision)) return;
  const course = getCourse(code, seq);
  const isCurrent = NX.semesterGuard();
  const target = Number(targetZy);
  const fromZy = Number(currentZy);
  if (Number(course?.zy) !== fromZy || !canAdjustZy(code, seq, target)) {
    showXkResult({ ok: false, msg: '当前无法调整到该志愿，请查看最新的已选状态和名额' });
    return;
  }
  const normSeq = NX.normSeq(course.seq || seq || '0');
  const flag = NX.zyTypeOf(course);
  state._adjustingVolunteer = true;
  state._volunteerError = null;
  const adjustment = state._adjustingTarget = { code: course.code, seq: normSeq, targetZy: target, name: course.name || course.code, flag, isCurrent };
  state._lastAdjusted = null;
  if (state._lastAdjustedTimer) { clearTimeout(state._lastAdjustedTimer); state._lastAdjustedTimer = null; }
  button.disabled = true;
  let res = null;
  try {
    NX.renderVolunteerList?.();
    res = await changeVolunteer(course.code, course.seq || '0', target);
    if (isCurrent()) showXkResult(res);
  } catch (err) {
    if (isCurrent()) showXkResult({ ok: false, msg: err.message });
  } finally {
    // 提交异常时也回读教务，避免另一个视图继续使用旧志愿。
    try {
      if (isCurrent()) await refreshSelected({ preservePreview: true, authoritativeOnly: true });
    }
    catch (err) { console.warn(NX.TAG, 'refresh after volunteer change:', err); }
    finally {
      state._adjustingVolunteer = false;
      state._adjustingTarget = null;
      if (res?.ok && isCurrent()) {
        state._lastAdjusted = { ...adjustment, fromZy, toZy: target };
        state._lastAdjustedTimer = setTimeout(() => {
          state._lastAdjusted = null;
          state._lastAdjustedTimer = null;
          if (NX.renderVolunteerList) NX.renderVolunteerList();
        }, 2800);
      }
      button.disabled = false;
      if (NX.renderVolunteerList) NX.renderVolunteerList();
    }
  }
};

// ─── Preview Remove Handler ───────────────────────────────────

NX.handlePreviewRemove = async function (code, seq) {
  const { state, dropCourse, showXkResult, removeFromStage, renderPreviewTT, renderDrafts } = NX;
  const { allCourses, stageCart, savedDrafts, previewMode, previewDraftIdx } = state;
  const $ = state.$;
  if (previewMode === 'selected') {
    const c = allCourses.find(x => x.code === code && NX.normSeq(x.seq || '0') === NX.normSeq(seq));
    if (c?.withdrawLocked) { showXkResult({ ok: false, msg: '教务标记该课不可退选' }); return; }
    const name = c?.name || code;
    // 课表块上的退选同样是真实退课：走玻璃警告弹窗（用户令）
    const go = await NX.confirmDrop(name, code + '_' + String(seq || '0'));
    if (!go) return;
    const res = await dropCourse(code, seq);
    showXkResult(res);
    // 增量刷新（原实现 NX.launch() 全量重启：重新拉目录/队列/渲染整个面板）
    if (res.ok) {
      await NX.refreshSelected({ changedCourse: { code, seq }, expected: 'removed' });
      NX.renderPlan(state.planData);
    }
  } else if (previewMode === 'stage') {
    const idx = stageCart.findIndex(s => s.code === code && NX.normSeq(s.seq) === NX.normSeq(seq));
    const name = idx >= 0 ? stageCart[idx].name : code;
    if (!confirm('从暂存区移除「' + name + '」？')) return;
    removeFromStage(idx);
    renderPreviewTT(stageCart, $('nextthuxk-preview-info')?.textContent || '');
  } else if (previewMode === 'draft') {
    const draft = savedDrafts[previewDraftIdx];
    if (!draft) return;
    const idx = draft.courses.findIndex(s => s.code === code && NX.normSeq(s.seq) === NX.normSeq(seq));
    const name = idx >= 0 ? draft.courses[idx].name : code;
    if (!confirm('从草稿移除「' + name + '」？')) return;
    draft.courses.splice(idx, 1);
    NX.invalidatePreview();
    await NX.store.set('drafts', savedDrafts);
    renderDrafts();
    renderPreviewTT(draft.courses, '草稿「' + draft.name + '」预览');
  }
};
