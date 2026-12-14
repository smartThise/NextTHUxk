// ═══════════════════════════════════════════════════════════════
// NextTHUxk — Render: 所有渲染函数 + 筛选逻辑
// ═══════════════════════════════════════════════════════════════
var NX = NX || {};

// ─── 课表预览时间轴常量（OneTHU Courses.tsx 同款，xk-1.5.1）────────
// 大节→钟点映射（清华第1-14节标准时段）；预览轴 08:00-21:45，0.72px/分钟。
const PV_BEGIN = ['', '08:00', '08:50', '09:50', '10:40', '11:30', '13:30', '14:20', '15:20', '16:10', '17:05', '17:55', '19:20', '20:10', '21:00'];
const PV_END = ['', '08:45', '09:35', '10:35', '11:25', '12:15', '14:15', '15:05', '16:05', '16:55', '17:50', '18:40', '20:05', '20:55', '21:45'];
NX.pvToMin = hm => { const p = String(hm).split(':'); return Number(p[0]) * 60 + Number(p[1] || 0); };
NX.SLOT_RANGE = [
  [NX.pvToMin(PV_BEGIN[1]), NX.pvToMin(PV_END[2])],
  [NX.pvToMin(PV_BEGIN[3]), NX.pvToMin(PV_END[5])],
  [NX.pvToMin(PV_BEGIN[6]), NX.pvToMin(PV_END[7])],
  [NX.pvToMin(PV_BEGIN[8]), NX.pvToMin(PV_END[9])],
  [NX.pvToMin(PV_BEGIN[10]), NX.pvToMin(PV_END[11])],
  [NX.pvToMin(PV_BEGIN[12]), NX.pvToMin(PV_END[14])],
];
NX.PV_PX_PER_MIN = 0.72;
NX.PV_AXIS_BEGIN = 8 * 60;
NX.PV_AXIS_END = NX.pvToMin(PV_END[14]);
// ─── THUbook 评分徽章（有数据才出现；按分数段分色便于扫读）──
// ≥4.5 神课绿 · 4.0~4.4 优质靛蓝 · 3.0~3.9 一般琥珀 · <3.0 避课红
NX.tbBadgeHtml = function (c) {
  const e = c._tbRef;
  if (!e || !e.count || !e.avg) return '';
  const a = Number(e.avg) || 0;
  const lv = a >= 4.5 ? 'lv-hi' : a >= 4 ? 'lv-good' : a >= 3 ? 'lv-mid' : 'lv-bad';
  return '<button type="button" class="nx-tb-badge ' + lv + '" data-code="' + NX.esc(c.code) + '" data-seq="' + NX.esc(c.seq || '0') + '" title="THU选课社区评分 · 点击查看全部点评">★' + a.toFixed(1) + '<i>' + e.count + '评</i></button>';
};

// 【特性冻结 2026-09-10】官方教评（#31）暂停：xgpg 端点对登录会话全 500（无登录态 curl 正常）。
// // ─── 官方教评徽章（#31：教务 xgpg 学生评教，1-7 分制；教师匹配择优）───
// // ≥6 绿 · 5~5.9 琥珀 · <5 红；title 带完整分布摘要
// NX.xkBadgeHtml = function (c) {
//   const m = NX.ratingOf(c.code, c.teacher);
//   if (!m || !m.total) return '';
//   const a = m.average;
//   const lv = a >= 6 ? 'lv-hi' : a >= 5 ? 'lv-mid' : 'lv-bad';
//   const dist = m.distribution.map((v, i) => (i + 1) + '分:' + v).join(' ');
//   const title = NX.esc('官方教评 · ' + m.teacher + '：均分 ' + a.toFixed(2) + ' / 7 · ' + m.total + ' 人评分 · 高分率 ' + (m.highRatio * 100).toFixed(0) + '%\n' + dist);
//   return '<button type="button" class="nx-tb-badge ' + lv + ' nx-jp-badge" data-code="' + NX.esc(c.code) + '" data-seq="' + NX.esc(c.seq || '0') + '" title="' + title + '">教' + a.toFixed(1) + '<i>' + m.total + '评</i></button>';
// };

// // ─── Course Card Rendering ────────────────────────────────────
// 渐进渲染：只渲染视口内+预载距离的卡片（原实现一次 innerHTML 全量 6000+ 卡，
// 数十万 DOM 节点 + 每按钮闭包，是内存占用巨大/卡顿的主因）
NX.RENDER_CHUNK = 80;

NX.volunteerControlsHtml = function (course, label = '教务', compact = false) {
  if (!course?.selected) return '';
  const zy = NX.officialRank(course);
  const mark = NX.localVolunteerRank(course);
  if (mark !== null) {
    return compact ? '' : '<span class="nx-vol-info">本地标注 · ' + (mark === 0 ? '任选优先' : '第' + mark + '志愿') + '</span>';
  }
  const current = zy === 0 ? '优先志愿' : zy === null ? '志愿未知' : '第' + zy + '志愿';
  const { esc, canAdjustZy } = NX;
  const description = label + ' · ' + current;
  const buttons = !zy ? '' : [zy - 1, zy + 1].filter(target => target >= 1 && target <= 3).map(target => {
    const allowed = canAdjustZy(course.code, course.seq, target);
    const title = '教务 ' + course.name + '：' + current + ' → 第' + target + '志愿' + (allowed ? '' : '（名额已满）');
    return '<button type="button" class="nx-vol-btn" data-code="' + esc(course.code) + '" data-seq="' + esc(course.seq || '0') +
      '" data-current-zy="' + zy + '" data-target-zy="' + target + '" data-semester-revision="' + NX.state.semesterRevision +
      '" title="' + esc(title) + '" aria-label="' + esc(title) + '"' +
      (allowed ? '' : ' disabled') + '>' + (target < zy ? '▲' : '▼') + '</button>';
  }).join('');
  if (compact && !buttons) return '';
  return '<span class="nx-vol-controls' + (compact ? ' nx-pv-vol-controls' : '') + '" title="' + esc(description) + '">' +
    (compact ? '' : '<span class="nx-vol-info">' + esc(description) + '</span>') + buttons + '</span>';
};

NX.courseCardHtml = function (c, ctx) {
  const { esc, state, volColor, fmtVol, baseFlag, allowedFlags, currentProbMeta, fullProbGrid, typeCodeToFlag, findPreviewConflicts } = NX;
  const { queueDataMap, isQueuePhase } = state;
  const stageSet = ctx.stageSet;
  const qKey = c.code + '_' + NX.normSeq(c.seq);
  let qd = queueDataMap[qKey];
  if (!qd && isQueuePhase && c.capacity > 0 && c.remaining !== undefined) {
    qd = { qRemaining: c.remaining, qCapacity: c.capacity, qQueue: 0 };
  }
  const cand = ctx.candMap.get(qKey);
  const official = NX.getCourse(c.code, c.seq);
  const favorite = state.favorites.get(qKey);
  const snapshot = favorite === c;
  const favoriteButton = '<button type="button" class="nx-stage-btn nx-favorite" aria-label="收藏此教学班" aria-pressed="' +
    !!favorite + '"' + (state.favoritesSemester !== state.SEM || !state.SEM ? ' disabled' : '') + '>' +
    (favorite ? '★ 已收藏' : '☆ 收藏') + '</button>';
  const selected = official?.selected ? official : null;
  const _org = NX.originOf(c.code);
  const defFlag = baseFlag(c);
  const selectedProb = selected && NX.selectedProbMeta(c);
  const occ = NX.occupancyOf(c);
  const volApplied = occ.applied;
  const volCap = occ.cap;
  const vc = volColor(c);

  // ① 顶栏右侧：余量/容量胶囊 + 状态胶囊（OneTHU PickCard 同款）
  const capShown = isQueuePhase && qd ? qd.qCapacity : (c.capacity || volCap || 0);
  const remShown = isQueuePhase && qd ? qd.qRemaining : c.remaining;
  let remPillHtml = '';
  if (capShown > 0 && remShown !== undefined && remShown !== null && remShown !== '') {
    const remTone = isQueuePhase && qd
      ? (qd.qRemaining > 0 ? 'nx-tag-ok' : qd.qQueue > 0 ? 'nx-tag-opt' : 'nx-tag-no')
      : (vc.level === 'hard' ? 'nx-tag-no' : vc.level === 'medium' ? 'nx-tag-opt' : vc.level === 'easy' ? 'nx-tag-ok' : 'nx-tag-muted');
    remPillHtml = '<span class="nx-tag ' + remTone + '">余 ' + esc(String(remShown)) + '/' + esc(String(capShown)) + '</span>';
  }
  const statusPillHtml = selected
    ? '<span class="nx-tag nx-tag-sel">已选' + (selected.priorityVolunteer ? '·优先志愿' : selected.zy ? '·' + selected.zy + '志愿' : '') + '</span>'
    : (c.isCandidate || cand)
      ? '<span class="nx-tag nx-tag-opt">' + (cand && cand.myPos ? '排队第' + cand.myPos : '候选中') + '</span>'
      : c.available
        ? '<span class="nx-tag nx-tag-ok">可选</span>'
        : '<span class="nx-tag nx-tag-no">已满</span>';

  // ② 核心事实行（教师 → 时间胶囊 → 院系 → 属性 → 课程特色）
  const factParts = [];
  if (c.teacher) factParts.push('<span class="nx-fact-teacher">' + esc(c.teacher) + '</span>');
  if (c.time) factParts.push('<span class="nx-fact-time">' + esc(c.time) + '</span>');
  if (c.department) factParts.push('<span class="nx-fact-dept">' + esc(c.department) + '</span>');
  if (c.attr === '必修') factParts.push('<span class="nx-tag nx-tag-req">必修</span>');
  else if (c.attr === '限选') factParts.push('<span class="nx-tag nx-tag-ele">限选</span>');
  else if (c.attr === '任选') factParts.push('<span class="nx-tag nx-tag-opt">任选</span>');
  const groups = NX.tongshiGroupLabels(c.tongshiGroup);
  for (const group of groups) factParts.push('<span class="nx-tag nx-tag-feat">' + esc(group) + '</span>');
  let feat = (c.courseFeature || '').replace(/[;；,，]/g, ' ').trim();
  if (groups.length) feat = feat.split(/[、\s]+/).filter(f => f !== '通识选修课' && !groups.includes(f)).join(' ').trim();
  if (feat) factParts.push('<span class="nx-tag nx-tag-feat">' + esc(feat) + '</span>');

  // 冲突警示带
  const pConflicts = findPreviewConflicts(c);
  const conflictHtml = pConflicts.length
    ? '<div class="nx-conflict-strip">冲突：' + pConflicts.slice(0, 3).map(cf => '<span class="nx-conflict-chip">' + esc(cf.day + ' ' + cf.slot + ' ' + cf.name) + '</span>').join('') + '</div>'
    : '';

  const noteHtml = c.xkTextNote ? '<div class="nx-course-note"><b>说明：</b>' + esc(c.xkTextNote) + '</div>' : '';
  const header = '<div class="nx-card' + (selected ? ' nx-selected' : '') + '" data-code="' + esc(c.code) + '" data-seq="' + esc(c.seq || '0') + '" data-tid="' + esc(c.teacherId || '') + '" data-teacher="' + esc(c.teacher || '') + '">' +
    '<div class="nx-card-shell">' +
      '<div class="nx-card-top">' +
        '<div class="nx-card-title-group">' +
          (_org ? '<span class="nx-tag" style="color:#fff;background:' + (NX.ORIGIN_COLORS[_org] || '#666') + ';border:none">' + _org + '</span>' : '') +
          '<span class="nx-card-name">' + esc(c.name) + '</span>' +
          '<span class="nx-card-credit">' + c.credits + '学分</span>' +
          '<span class="nx-card-code">' + esc(c.code) + (c.seq && c.seq !== '0' ? '-' + esc(c.seq) : '') + '</span>' +
        '</div>' +
      '<div class="nx-card-status">' + (snapshot ? (selected || cand ? statusPillHtml : '') : remPillHtml + statusPillHtml) + favoriteButton + '</div>' +
      '</div>' +
      '<div class="nx-card-facts">' + factParts.join('') + '</div>' +
      conflictHtml;
  if (snapshot) {
    const loading = NX.favoriteDetailStatus(qKey) === 'loading';
    const status = loading ? '正在读取教学班信息…' : '暂未查到该教学班的最新信息';
    return header + noteHtml + '<div class="nx-card-actions"><span class="nx-stage-sub" role="status">' + status + '</span>' +
      (loading ? '' : '<button type="button" class="nx-detail-btn nx-favorite-lookup">重新加载</button>') + '</div></div></div>';
  }

  // ③ 中部右栏：精炼容量条 + 志愿摘要 + 整齐 3×3 概率矩阵
  const volParts = [];
  const isTy = c.attr === '体育' || c.department?.includes('体育') || c.name?.includes('体育') || c.typeLabel === '体育';
  if (isTy && c.volSports && c.volSports !== '0,0,0') {
    const s = fmtVol(c.volSports); if (s) volParts.push('体 ' + s);
  } else {
    if (c.volRequired && c.volRequired !== '0,0,0') { const s = fmtVol(c.volRequired); if (s) volParts.push('必 ' + s); }
    if (c.volElective && c.volElective !== '0,0,0') { const s = fmtVol(c.volElective); if (s) volParts.push('限 ' + s); }
    if (c.volOptional && c.volOptional !== '0,0,0') { const s = fmtVol(c.volOptional); if (s) volParts.push('任 ' + s); }
  }
  const volHtml = volParts.length ? '<div class="nx-vol-line">' + volParts.join(' · ') + '</div>' : '';

  let statsHtml = '';
  if (isQueuePhase && (qd || cand)) {
    if (qd && qd.qCapacity > 0) {
      const used = Math.max(0, qd.qCapacity - qd.qRemaining);
      const pct = Math.min(100, Math.round((used / qd.qCapacity) * 100));
      const barColor = qd.qRemaining > 0 ? 'var(--nx-green)' : qd.qQueue > 0 ? 'var(--nx-amber)' : 'var(--nx-red)';
      statsHtml += '<div class="nx-occ-row"><div class="nx-occ-track"><div class="nx-occ-fill" style="width:' + pct + '%;background:' + barColor + '"></div></div>' +
        '<span class="nx-occ-txt" style="color:' + barColor + '">余 ' + qd.qRemaining + '/' + qd.qCapacity + (qd.qQueue > 0 ? ' · 队' + qd.qQueue + '人' : '') + '</span></div>';
    }
    if (cand) {
      statsHtml += '<div class="nx-queue-meta"><span class="nx-tag nx-tag-opt">排队第 ' + cand.myPos + ' / ' + cand.queueTotal + ' 人</span>' +
        '<span class="nx-vol-line">' + esc(cand.typeLabel || '') + ' · ' + (cand.priorityVolunteer ? '优先志愿' : cand.zy ? '第' + cand.zy + '志愿' : '志愿未知') + '</span></div>';
    } else if (qd) {
      const hope = qd.qRemaining > 0 ? '排入希望：高' : qd.qQueue > 0 ? '排入希望：低（队 ' + qd.qQueue + ' 人）' : '暂无排队';
      const hc = qd.qRemaining > 0 ? 'var(--nx-green)' : qd.qQueue > 0 ? 'var(--nx-amber)' : 'var(--nx-faint)';
      statsHtml += '<div class="nx-vol-line" style="color:' + hc + ';font-weight:600">' + hope + '</div>';
    }
  } else {
    const compLabel = vc.level === 'easy' ? '宽松' : vc.level === 'medium' ? '适中' : vc.level === 'hard' ? '激烈' : '';
    const occColor = vc.level === 'easy' ? 'var(--nx-green)' : vc.level === 'medium' ? 'var(--nx-amber)' : vc.level === 'hard' ? 'var(--nx-red)' : 'var(--nx-faint)';
    if (volCap > 0) {
      statsHtml += '<div class="nx-occ-row"><div class="nx-occ-track"><div class="nx-occ-fill" style="width:' + Math.round(vc.pct) + '%;background:' + occColor + '"></div></div>' +
        '<span class="nx-occ-txt" style="color:' + occColor + '">' + volApplied + '/' + volCap + (compLabel ? ' · ' + compLabel : '') + '</span></div>';
    }
    const choice = selected || cand;
    const flag = selectedProb ? selectedProb.flag : cand ? typeCodeToFlag(cand.typeCode) : undefined;
    const zy = selectedProb ? selectedProb.zy : NX.officialRank(choice);
    statsHtml += volHtml + fullProbGrid(c, flag, zy, selectedProb?.local);
  }

  // ③ 中部左栏：简介按钮 + 选课社区评分 + 选课说明
  const tbHtml = NX.tbBadgeHtml(c);
  const detail = [c.capacity ? '容量 ' + c.capacity : '', c.remaining !== undefined ? '余 ' + c.remaining : ''].filter(Boolean).join(' · ');

  const probCssColor = p => p.prob < 0 ? 'var(--nx-faint)' : p.prob >= 0.8 ? 'var(--nx-green)' : p.prob >= 0.5 ? 'var(--nx-amber)' : 'var(--nx-red)';
  // ④ 底部专用操作栏：左志愿配置 ｜ 右暂存与选退操作
  const currentFlag = defFlag;
  const currentZy = 3;
  let leftControls = '';
  let rightControls = '';
  if (selected) {
    const p = selectedProb;
    const probInline = isQueuePhase && (qd || cand)
      ? '<span class="nx-inline-prob" style="color:' + (cand ? 'var(--nx-amber)' : qd.qRemaining > 0 ? 'var(--nx-green)' : 'var(--nx-red)') + '">' + (cand ? '排队第' + cand.myPos : qd.qRemaining > 0 ? '余' + qd.qRemaining : '已满') + '</span>'
      : '<span class="nx-inline-prob nx-card-inline-prob" data-code="' + esc(c.code) + '" data-seq="' + esc(c.seq || '0') + '" style="color:' + probCssColor(p) + '">' + (p.percentLabel || p.label) + '</span>';
    const sFlag = typeCodeToFlag(selected.typeCode);
    const inStage = stageSet.has(c.code + '_' + String(c.seq || '0'));
    leftControls = NX.volunteerControlsHtml(selected, selected.typeLabel || p.flagLabel) + probInline;
    rightControls = '<button class="nx-stage-btn nx-add-stage-sel" data-code="' + esc(c.code) + '" data-seq="' + esc(c.seq || '0') + '" data-flag="' + sFlag + '" data-zy="' + (NX.officialRank(selected) ?? '') + '"' + (inStage ? ' disabled' : '') + '>' + (inStage ? '已暂存' : '暂存') + '</button>' +
      (selected.withdrawLocked ? '<button class="nx-stage-btn" disabled>不可退选</button>'
        : '<button class="nx-drop-btn" data-code="' + esc(c.code) + '" data-seq="' + esc(c.seq || '0') + '">退选</button>');
  } else if (c.available) {
    const inStage = stageSet.has(c.code + '_' + String(c.seq || '0'));
    const aFlags = allowedFlags(defFlag);
    const flagOpts = aFlags.map(f => '<option value="' + f + '"' + (defFlag === f ? ' selected' : '') + '>' + (f === 'bx' ? '必修' : f === 'xx' ? '限选' : f === 'rx' ? '任选' : '体育') + '</option>').join('');
    const p = currentProbMeta(c, currentFlag, currentZy);
    const probInline = isQueuePhase && (qd || cand)
      ? '<span class="nx-inline-prob" style="color:' + (cand ? 'var(--nx-amber)' : qd.qRemaining > 0 ? 'var(--nx-green)' : 'var(--nx-red)') + '">' + (cand ? '排队第' + cand.myPos : qd.qRemaining > 0 ? '余' + qd.qRemaining : '已满') + '</span>'
      : '<span class="nx-inline-prob nx-card-inline-prob" data-code="' + esc(c.code) + '" data-seq="' + esc(c.seq || '0') + '" style="color:' + probCssColor(p) + '">' + (p.percentLabel || p.label) + '</span>';
    const addToDraftBtn = state.previewMode === 'draft' && state.savedDrafts[state.previewDraftIdx]
      ? '<button class="nx-stage-btn nx-add-draft" data-code="' + esc(c.code) + '" data-seq="' + esc(c.seq || '0') + '" title="加入正在编辑的草稿">+草稿</button>'
      : '';
    leftControls = '<select class="nx-type-select" data-code="' + esc(c.code) + '" data-seq="' + esc(c.seq || '0') + '">' + flagOpts + '</select>' +
      '<select class="nx-zy-select" data-code="' + esc(c.code) + '" data-seq="' + esc(c.seq || '0') + '"><option value="3">3志愿</option><option value="2">2志愿</option><option value="1">1志愿</option></select>' +
      probInline;
    rightControls = addToDraftBtn +
      '<button class="nx-stage-btn nx-add-stage" data-code="' + esc(c.code) + '" data-seq="' + esc(c.seq || '0') + '"' + (inStage ? ' disabled' : '') + '>' + (inStage ? '已暂存' : '暂存') + '</button>' +
      '<button class="nx-select-btn" data-code="' + esc(c.code) + '" data-seq="' + esc(c.seq || '0') + '">选课</button>';
  } else if (c.isCandidate && cand) {
    const inStage = stageSet.has(c.code + '_' + String(c.seq || '0'));
    leftControls = '<span class="nx-vol-info" style="color:var(--nx-amber)">排队第 ' + cand.myPos + ' 名 / 共 ' + cand.queueTotal + ' 人</span>';
    rightControls = '<button class="nx-stage-btn nx-add-stage-sel" data-code="' + esc(c.code) + '" data-seq="' + esc(c.seq || '0') + '" data-flag="' + typeCodeToFlag(cand.typeCode) + '" data-zy="' + (NX.officialRank(cand) ?? '') + '"' + (inStage ? ' disabled' : '') + '>' + (inStage ? '已暂存' : '暂存') + '</button>' +
      '<button class="nx-drop-btn" data-code="' + esc(c.code) + '" data-seq="' + esc(c.seq || '0') + '">删除</button>';
  } else {
    const inStage = stageSet.has(c.code + '_' + String(c.seq || '0'));
    const aFlags = allowedFlags(defFlag);
    const flagOpts = aFlags.map(f => '<option value="' + f + '"' + (defFlag === f ? ' selected' : '') + '>' + (f === 'bx' ? '必修' : f === 'xx' ? '限选' : f === 'rx' ? '任选' : '体育') + '</option>').join('');
    const p = currentProbMeta(c, currentFlag, currentZy);
    const probInline = isQueuePhase && (qd || cand)
      ? '<span class="nx-inline-prob" style="color:' + (cand ? 'var(--nx-amber)' : qd.qRemaining > 0 ? 'var(--nx-green)' : 'var(--nx-red)') + '">' + (cand ? '排队第' + cand.myPos : qd.qRemaining > 0 ? '余' + qd.qRemaining : '已满') + '</span>'
      : '<span class="nx-inline-prob nx-card-inline-prob" data-code="' + esc(c.code) + '" data-seq="' + esc(c.seq || '0') + '" style="color:' + probCssColor(p) + '">' + (p.percentLabel || p.label) + '</span>';
    leftControls = '<select class="nx-type-select" data-code="' + esc(c.code) + '" data-seq="' + esc(c.seq || '0') + '">' + flagOpts + '</select>' +
      '<select class="nx-zy-select" data-code="' + esc(c.code) + '" data-seq="' + esc(c.seq || '0') + '"><option value="3">3志愿</option><option value="2">2志愿</option><option value="1">1志愿</option></select>' +
      probInline;
    rightControls = '<button class="nx-stage-btn nx-add-stage" data-code="' + esc(c.code) + '" data-seq="' + esc(c.seq || '0') + '"' + (inStage ? ' disabled' : '') + '>' + (inStage ? '已暂存' : '暂存') + '</button>' +
      '<button class="nx-select-btn nx-queue-btn" data-code="' + esc(c.code) + '" data-seq="' + esc(c.seq || '0') + '">排队选课</button>';
  }

  return header +
      '<div class="nx-card-mid">' +
        '<div class="nx-card-desc">' +
          '<div class="nx-card-desc-acts"><button class="nx-detail-btn" data-code="' + esc(c.code) + '" data-seq="' + esc(c.seq || '0') + '" data-tid="' + esc(c.teacherId || '') + '">简介</button>' + tbHtml + '</div>' +
          noteHtml +
          '<div class="nx-card-detail"><div class="nx-card-detail-inner">' + detail + '</div></div>' +
        '</div>' +
        (statsHtml ? '<div class="nx-card-stats">' + statsHtml + '</div>' : '') +
      '</div>' +
      '<div class="nx-card-actions">' +
        '<div class="nx-controls-left">' + leftControls + '</div>' +
        '<div class="nx-controls-right">' + rightControls + '</div>' +
      '</div>' +
    '</div></div>';
};

// ─── 渐进渲染 + 事件委托 ─────────────────────────────────────

// 通用课程查找（优先 Map 索引，回退线性扫）
NX.getCourse = function (code, seq) {
  const { courseMap, allCourses } = NX.state;
  const k = code + '_' + NX.normSeq(seq || '0');   // 键归一（与 rebuildCourseMap 同域）
  if (courseMap) { const hit = courseMap.get(k); if (hit) return hit; }
  return allCourses.find(x => x.code === code && NX.normSeq(x.seq || '0') === k.split('_')[1]);
};

// 暂存/草稿行 → 池内数据源（Issue #33 定案）：课序精确优先；兜底必须「教师一致」
// 或「该课号池内唯一」——绝不吃同名第一门（数据不完整池里第一门常是别的老师的课，
// 概率/余量错标误导极强：用户实测王洪川 100% 被错标成刘烨 9%）。
NX.courseForStage = function (c, pool) {
  const r = NX._courseForStageCore(c, pool);
  try {
    const src2 = pool || NX.state.allCourses;
    console.log(NX.TAG, '[NX-33] 决策', c.code + '_' + (c.seq || '0'),
      '师=[' + (c.teacher || '') + '] 时=[' + String(c.time || '').slice(0, 16) + ']',
      '→', r ? ('第' + (r.seq || '?') + '课序 师=[' + (r.teacher || '') + ']') : '缺省',
      '| 池内同号 ' + src2.filter(x => x.code === c.code).length + ' 行');
  } catch (e) {}
  return r;
};
NX._courseForStageCore = function (c, pool) {
  const src = pool || NX.state.allCourses;
  const same = src.filter(x => x.code === c.code);
  if (!same.length) return undefined;
  const t = String(c.teacher || '').trim();
  const seq = String(c.seq || '0');
  const tm2 = s => String(s || '').replace(/\s+/g, '');
  const time = tm2(c.time || '');
  // 空时间不否证（回填前 time 可能还没解析出来）
  const tOk = x => !t || (!!x.teacher &&
    (x.teacher === t || x.teacher.includes(t) || t.includes(x.teacher)));
  const seqOk = x => NX.normSeq(x.seq) === NX.normSeq(seq);
  const timeOk = x => !time || !tm2(x.time) ||
    tm2(x.time).includes(time) || time.includes(tm2(x.time));
  // ① 全信号一致：课序+教师（+时间不矛盾）
  const full = same.find(x => seqOk(x) && tOk(x) && timeOk(x));
  if (full) return full;
  // ② 教师唯一 → 直接认（课序两套编号对不上是本系统老毛病，教师才是真身份）
  const tHits = t ? same.filter(tOk) : [];
  if (tHits.length === 1) return tHits[0];
  // ③ 同师多课（同课号两三门，用户问的就是这个）→ 时间消歧 → 课序仲裁；
  //    都分不出 → 诚实缺省，绝不冒认（宁可没概率，不显示别人的）
  if (tHits.length > 1) {
    return tHits.find(timeOk) || tHits.find(seqOk) || undefined;
  }
  // ④ 无教师信息：裸信课序。有教师但没命中 → 诚实缺省。
  //    「池内唯一才兜」已废——唯一性是残缺池假象（stage 行补拉每课只合 1 行，
  //    实测 10680101 池内同号 1 行=补拉拉回的刘烨行，王洪川 100% 错标 9%；
  //    且假唯一会关闭自动回填门槛，全量爬取永远不触发）
  if (!t) { const exact = same.find(seqOk); if (exact) return exact; }
  return undefined;
};

// 暂存/草稿行 → 已选/候补状态：快照行是 storage 静态字段（addToStage /
// addToCurrentDraft 只拷 code/seq/name/teacher/time/credits/flag/zy/note），
// 不带 selected/isCandidate——须回池仲裁：courseForStage 定位池行判已选，
// candidateCourses 判候补（键双层：快照键 → 池行键，两套课序号互通，
// stageProbHtml 排队键同款）。返回 {type:'sel'} / {type:'cand',myPos,queueTotal} / null。
NX.stageStatusOf = function (c) {
  if (!c || !c.code) return null;
  const cands = NX.state.candidateCourses || [];
  const byKey = (code, seq) => cands.find(cc => cc.code === code && NX.normSeq(cc.seq || '0') === NX.normSeq(seq || '0'));
  const ac = NX.courseForStage(c);
  if (ac && ac.selected) return { type: 'sel' };   // 已选优先（队列里的陈旧候选行不作数）
  const cand = byKey(c.code, c.seq) || (ac ? byKey(ac.code, ac.seq) : null);
  if (cand) return { type: 'cand', myPos: cand.myPos || 0, queueTotal: cand.queueTotal || 0 };
  return null;
};

// 状态徽章 HTML（暂存区/草稿行内用；配色与卡片 nx-tag-sel、预览课块一致）
NX.stageStatusBadgeHtml = function (st) {
  if (!st) return '';
  if (st.type === 'sel') return '<span style="background:rgba(22,163,74,.095);color:#137347;padding:1px 8px;border-radius:8px;font-size:10px;font-weight:600;white-space:nowrap;flex:none">已选</span>';
  return '<span style="background:rgba(217,119,6,.105);color:#9a5b08;padding:1px 8px;border-radius:8px;font-size:10px;font-weight:600;white-space:nowrap;flex:none">' + (st.myPos ? '排队第' + st.myPos + '/' + (st.queueTotal || '?') : '候选中') + '</span>';
};

NX.rebuildCourseMap = function () {
  const m = new Map();
  for (const c of NX.state.allCourses) m.set(c.code + '_' + NX.normSeq(c.seq || '0'), c);   // 键归一：两套前导零编号互通
  NX.state.courseMap = m;
};

NX.renderCourses = function (list) {
  const { state } = NX;
  const $ = state.$;
  const el = $('nextthuxk-list');
  if (!el) return;
  // state._lastRendered = list || [];   // 【教评#31冻结】唯一用途是教评批量拉号，已停
  if (state.renderObserver) { state.renderObserver.disconnect(); state.renderObserver = null; }
  state.renderList = list;
  state.renderCursor = 0;
  if (!list.length) { el.innerHTML = '<div class="nx-empty">暂无匹配课程</div>'; return; }
  state.renderCtx = {
    candMap: new Map(state.candidateCourses.map(cc => [cc.code + '_' + String(cc.seq || '0'), cc])),
    stageSet: new Set(state.stageCart.map(s => s.code + '_' + String(s.seq || '0'))),
  };
  NX.bindCardDelegation(el);
  el.innerHTML = '';
  const sentinel = document.createElement('div');
  sentinel.className = 'nx-render-sentinel';
  el.appendChild(sentinel);
  state.renderSentinel = sentinel;
  NX.renderMoreCourses();
  const io = new IntersectionObserver(entries => {
    if (entries.some(en => en.isIntersecting)) NX.renderMoreCourses();
  }, { root: el, rootMargin: '800px' });
  io.observe(sentinel);
  state.renderObserver = io;
  // 【教评#31冻结】renderCourses 触发批量抓取
  // try { if (typeof NX.fetchRatingsBatch === 'function') NX.fetchRatingsBatch(list.slice(0, 60).map(x => x.code)); } catch (e) {}
};

// 【特性冻结 2026-09-10】官方教评（#31）暂停：xgpg 端点对登录会话全 500（无登录态 curl 正常）。
// // 教评徽章原地更新：评分逐门到位后只改徽章节点，不重建列表（保滚动位置）。
// NX.updateRatingBadges = function () {
//   const state = NX.state;
//   const el = state.$ && state.$('nextthuxk-list');
//   if (!el) return;
//   const src = state.allCourses || [];
//   const renderList = state.renderList || [];
//   el.querySelectorAll('.nx-card[data-code]').forEach(card => {
//     const code = card.dataset.code;
//     const seq = String(card.dataset.seq || '0');
//     const c = src.find(x => x.code === code && String(x.seq || '0') === seq)
//       || renderList.find(x => x.code === code && String(x.seq || '0') === seq);
//     if (!c) return;
//     const head = card.querySelector('.nx-card-head');
//     if (!head) return;
//     const html = NX.xkBadgeHtml(c);
//     const old = head.querySelector('.nx-jp-badge');
//     if (!html) { if (old) old.remove(); return; }
//     const tmp = document.createElement('div');
//     tmp.innerHTML = html;
//     const fresh = tmp.firstElementChild;
//     if (!fresh) return;
//     if (old) old.replaceWith(fresh);
//     else {
//       const credit = head.querySelector('.nx-card-credit');
//       head.insertBefore(fresh, credit || null);
//     }
//   });
// };


NX.renderMoreCourses = function () {
  const { state, courseCardHtml } = NX;
  const { renderList, renderCursor, renderSentinel, renderCtx, renderObserver } = state;
  if (!renderList || !renderSentinel) return;
  if (renderCursor >= renderList.length) { if (renderObserver) renderObserver.disconnect(); return; }
  const end = Math.min(renderCursor + NX.RENDER_CHUNK, renderList.length);
  const parts = [];
  for (let i = renderCursor; i < end; i++) parts.push(courseCardHtml(renderList[i], renderCtx));
  renderSentinel.insertAdjacentHTML('beforebegin', parts.join(''));
  // 【教评#31冻结】滚动渐进渲染进队
  // try { if (typeof NX.fetchRatingsBatch === 'function') NX.fetchRatingsBatch(renderList.slice(renderCursor, end).map(x => x.code)); } catch (e) {}
  state.renderCursor = end;
  if (end >= renderList.length && renderObserver) renderObserver.disconnect();
};

// 事件委托：容器级 click/change 两个监听器，替代每批 8 次 querySelectorAll + 每按钮闭包
NX.bindCardDelegation = function (el) {
  if (el.dataset.nxDelegated) return;
  el.dataset.nxDelegated = '1';
  const { showCourseModal, submitCourse, dropCourse, addToStage, refreshSelected, showXkResult, baseFlag } = NX;
  const { showReviewsModal } = NX;
  const syncCardProb = node => {
    const card = node.closest('.nx-card');
    if (!card) return;
    const course = NX.getCourse(card.dataset.code, node.dataset.seq);
    if (!course || course.selected) return;
    const flag = card.querySelector('.nx-type-select')?.value || baseFlag(course);
    const zy = NX.ordinaryRank(card.querySelector('.nx-zy-select')?.value);
    if (zy === null) return;
    const meta = NX.currentProbMeta(course, flag, zy);
    const line = card.querySelector('.nx-current-prob');
    if (line) {
      line.dataset.flag = flag;
      line.dataset.zy = String(zy);
      const pill = line.querySelector('.nx-prob-pill');
      if (pill) {
        const detail = meta.ratioLabel && meta.ratioLabel !== '无数据' ? ' · ' + meta.ratioLabel : '';
        pill.textContent = meta.flagLabel + ' · ' + meta.zy + '志愿 · ' + (meta.percentLabel || meta.label) + detail;
        pill.style.background = meta.bg;
        pill.style.color = meta.color;
        pill.classList.toggle('nx-prob-pill-muted', meta.prob < 0);
      }
    }
    const inline = card.querySelector('.nx-card-inline-prob');
    if (inline) {
      inline.textContent = meta.percentLabel || meta.label;
      inline.style.color = meta.prob < 0 ? 'var(--nx-faint)' : meta.prob >= 0.8 ? 'var(--nx-green)' : meta.prob >= 0.5 ? 'var(--nx-amber)' : 'var(--nx-red)';
    }
  };
  el.addEventListener('click', e => {
    if (e.target.closest('select, input, a')) return;
    const btn = e.target.closest('button');
    if (!btn) {
      const card = e.target.closest('.nx-card');
      if (card) card.classList.toggle('open');
      return;
    }
    const cls = btn.classList;
    if (cls.contains('nx-favorite') || cls.contains('nx-favorite-lookup')) {
      const card = btn.closest('.nx-card');
      const c = NX.state.renderList.find(row => NX.favoriteKey(row) === NX.favoriteKey(card.dataset));
      if (!c) return;
      if (cls.contains('nx-favorite-lookup')) {
        NX.loadFavoriteDetails([c], NX.favoriteKey(c));
        NX.filterCourses();
        return;
      }
      const save = btn.getAttribute('aria-pressed') !== 'true';
      btn.disabled = true;
      NX.setFavorite(c, save).then(NX.refreshFavoriteControls)
        .catch(() => showXkResult({ ok: false, msg: '收藏保存失败，请重试' })).finally(() => { btn.disabled = false; });
    } else if (cls.contains('nx-detail-btn')) {
      showCourseModal(btn.dataset.code, btn.dataset.tid, btn.dataset.seq);
    } else if (cls.contains('nx-tb-badge')) {
      if (showReviewsModal) showReviewsModal(btn.dataset.code, btn.dataset.seq);
      return;
    } else if (cls.contains('nx-select-btn')) {
      const actions = btn.closest('.nx-card-actions') || btn.parentElement;
      const flag = actions.querySelector('.nx-type-select')?.value || 'bx';
      const zy = NX.ordinaryRank(actions.querySelector('.nx-zy-select')?.value);
      const origText = btn.textContent;
      btn.disabled = true; btn.textContent = '提交中…';
      submitCourse(btn.dataset.code, btn.dataset.seq, zy, flag)
        .then(res => {
          showXkResult(res);
          if (res.ok) return refreshSelected({ changedCourse: btn.dataset, expected: res.msg === '已加入候补队列' ? 'candidate' : 'selected' });
        })
        .catch(err => showXkResult({ ok: false, msg: err.message }))
        .finally(() => { btn.disabled = false; btn.textContent = origText; });
    } else if (cls.contains('nx-drop-btn')) {
      // 真实退课必须先过玻璃警告弹窗（用户令：有人没意识到退选是真的退了）
      const origText = btn.textContent;
      const code = btn.dataset.code, seq = btn.dataset.seq;
      const row = NX.state.allCourses.find(x => x.code === code && NX.normSeq(x.seq || '0') === NX.normSeq(seq || '0'));
      const nm = row ? row.name : code;
      NX.confirmDrop(nm, code + '_' + String(seq || '0')).then(go => {
        if (!go) return;
        btn.disabled = true; btn.textContent = origText.includes('删除') ? '退出中…' : '退选中…';
        dropCourse(code, seq)
          .then(res => {
            showXkResult(res);
            // #36-5：成功即本地摘牌（不等 refreshSelected 网络往返——期间旧行
            // 仍在屏上，退选按钮可再点，二连击会弹「选中表示删除」惊吓窗）
            if (res.ok) {
              NX.state.allCourses.forEach(x => {
                if (x.code === code && NX.normSeq(x.seq || '0') === NX.normSeq(seq || '0')) { x.selected = false; x.isCandidate = false; x.zy = null; x.priorityVolunteer = false; }
              });
              if (NX.state.candidateCourses) NX.state.candidateCourses = NX.state.candidateCourses.filter(x => !(x.code === code && NX.normSeq(x.seq || '0') === NX.normSeq(seq || '0')));
              try { NX.filterCourses(); } catch (e) { console.warn(NX.TAG, 're-render after drop:', e); }
            }
            return res.ok ? refreshSelected({ changedCourse: { code, seq }, expected: 'removed' }) : null;
          })
          .catch(err => showXkResult({ ok: false, msg: err.message }))
          .finally(() => { btn.disabled = false; btn.textContent = origText; });
      });
    } else if (cls.contains('nx-add-draft')) {
      const actions = btn.closest('.nx-card-actions') || btn.parentElement;
      const flag = actions.querySelector('.nx-type-select')?.value || 'bx';
      const zy = NX.ordinaryRank(actions.querySelector('.nx-zy-select')?.value);
      NX.addToCurrentDraft(btn.dataset.code, btn.dataset.seq, flag, zy);
    } else if (cls.contains('nx-add-stage')) {
      const actions = btn.closest('.nx-card-actions') || btn.parentElement;
      const flag = actions.querySelector('.nx-type-select')?.value || 'bx';
      const zy = NX.ordinaryRank(actions.querySelector('.nx-zy-select')?.value);
      addToStage(btn.dataset.code, btn.dataset.seq, flag, zy);
      btn.textContent = '已暂存';
      btn.disabled = true;
    } else if (cls.contains('nx-add-stage-sel')) {
      addToStage(btn.dataset.code, btn.dataset.seq, btn.dataset.flag || 'bx', NX.draftRank(btn.dataset.flag, btn.dataset.zy));
      btn.textContent = '已暂存';
      btn.disabled = true;
    }
  });
  el.addEventListener('change', e => {
    const t = e.target;
    if (t.classList && (t.classList.contains('nx-type-select') || t.classList.contains('nx-zy-select'))) {
      syncCardProb(t);
    }
  });
};

// 教务隐藏志愿后，标注与真实调档共用概率算法，但使用独立的控件和存储。
NX.updateMarkButton = function (id, courses) {
  const button = NX.state.$(id);
  if (!button) return;
  const rows = courses.filter(NX.canMarkVolunteer);
  button.style.display = rows.length ? '' : 'none';
  button.textContent = '本地标注志愿 ' + rows.filter(c => NX.localVolunteerRank(c) !== null).length + '/' + rows.length;
};

NX.volunteerMarkRow = function (course, i) {
  const { esc } = NX;
  const flag = NX.zyTypeOf(course);
  const marked = NX.localVolunteerRank(course);
  const ranks = flag === 'rx' ? [0, 1, 2, 3] : [1, 2, 3];
  const name = course.name || course.code;
  const info = [NX.flagName(flag), course.teacher, course.code + '-' + (course.seq || '0')].filter(Boolean).join(' · ');
  const buttons = ranks.map(rank => {
    const p = NX.calcProb(course, flag, rank, rank);
    const label = rank === 0 ? '优先' : rank + '志愿';
    const odds = p.prob >= 0 ? p.percentLabel : '—';
    return '<button type="button" class="nx-vol-seg nx-mark-rank" data-index="' + i + '" data-rank="' + rank +
      '" aria-pressed="' + (rank === marked) + '" title="' + esc(label + ' · ' + (p.ratioLabel || '暂无统计')) + '">' +
      '<span>' + label + '</span><strong class="nx-vol-chance">' + odds + '</strong></button>';
  }).join('');
  return '<div class="nx-zy-row"><div class="nx-zy-name">' + esc(name) + '<small>' + esc(info) + '</small></div>' +
    '<div class="nx-vol-seg-track" role="group" aria-label="' + esc(name + ' · ' + info) + '">' + buttons + '</div></div>';
};

NX.showVolunteerMarks = function () {
  const { state, localVolunteerRank } = NX;
  const rows = state.allCourses.filter(NX.canMarkVolunteer);
  if (!rows.length) return;
  const isCurrent = NX.semesterGuard();
  const flags = rows.map(NX.zyTypeOf);
  const initial = rows.map(localVolunteerRank);
  const ranks = initial.slice();
  const mask = state.$('nextthuxk-zy-modal');
  const body = state.$('nextthuxk-zy-modal-body');
  const save = state.$('nextthuxk-zy-modal-ok');
  const cancel = state.$('nextthuxk-zy-modal-close');
  const status = state.$('nx-mark-status');
  const opener = state.shadow?.activeElement;
  const update = () => {
    status.textContent = '已标注 ' + ranks.filter(r => r !== null).length + ' / ' + rows.length + ' 门';
    save.disabled = ranks.every((rank, i) => rank === initial[i]);
  };
  const close = () => {
    mask.classList.remove('show');
    body.innerHTML = '';
    body.onclick = mask.onkeydown = save.onclick = cancel.onclick = null;
    opener?.focus();
  };
  body.innerHTML = '<div class="nx-zy-hint">按实际填报的志愿点选，再点同一档可清除。只列出教务未显示志愿的课。概率按最近公布的人数估算，缺少统计时显示 —。标注仅存本机，不会提交教务。</div>' +
    rows.map(NX.volunteerMarkRow).join('');
  body.onclick = ev => {
    const button = ev.target.closest('.nx-mark-rank');
    if (!button || cancel.disabled) return;
    const i = Number(button.dataset.index);
    const rank = Number(button.dataset.rank);
    ranks[i] = ranks[i] === rank ? null : rank;
    for (const b of button.parentElement.children) b.setAttribute('aria-pressed', String(Number(b.dataset.rank) === ranks[i]));
    update();
  };
  cancel.onclick = close;
  mask.onkeydown = ev => {
    if (ev.key === 'Escape' && !cancel.disabled) { ev.stopPropagation(); close(); }
    if (ev.key !== 'Tab') return;
    const last = save.disabled ? body.querySelector('.nx-zy-row:last-child .nx-mark-rank:last-child') : save;
    if ((ev.shiftKey && ev.target === cancel) || (!ev.shiftKey && ev.target === last)) {
      ev.preventDefault();
      (ev.shiftKey ? last : cancel).focus();
    }
  };
  save.onclick = async () => {
    if (save.disabled) return;
    if (!isCurrent()) return close();
    if (rows.some((c, i) => !NX.canMarkVolunteer(c) || NX.zyTypeOf(c) !== flags[i])) {
      status.textContent = '课程信息已变化，请关闭后重新标注';
      return;
    }
    const edits = rows.map((course, i) => ({ course, rank: ranks[i] })).filter((edit, i) => edit.rank !== initial[i]);
    save.disabled = cancel.disabled = true;
    try {
      await NX.saveVolunteerMarks(edits);
    } catch (err) {
      status.textContent = '标注未保存，请关闭后重试';
      console.warn(NX.TAG, '保存本地标注失败', err);
      return;
    } finally {
      save.disabled = cancel.disabled = false;
    }
    close();
    if (!isCurrent()) return;
    NX.refreshPreviewTT();
    NX.filterCourses();
  };
  update();
  mask.classList.add('show');
  body.scrollTop = 0;
  body.querySelector('.nx-mark-rank')?.focus();
};

// ─── Volunteer Board ──────────────────────────────────────────

NX.volunteerPlanHtml = function (plan, open) {
  const { esc, formatJointProb: percent } = NX;
  const { current, best, changes, missing, blocked } = plan;
  const summary = '<span>非体育课全中概率 <strong>' + esc(percent(current)) + '</strong></span>';
  let detail;
  if (missing.length) {
    detail = '以下课程缺少志愿或统计数据，暂时无法估算全部课程。请刷新后重试。<br>' +
      missing.map(r => esc(r.name + '（' + r.code + '-' + r.seq + '）')).join('、');
  } else if (plan.lockUnavailable) {
    detail = '无法读取本地锁定状态，已暂停最优配比。请重新打开工作台。';
  } else if (plan.overLimit) {
    detail = NX.flagName(plan.overLimit) + '志愿数量超过当前名额限制，无法生成配比。请刷新并核对已选志愿。';
  } else if (blocked) {
    detail = esc(NX.flagName(blocked)) + '课程在可估算的志愿组合下都无法全部中签，建议保留当前排法。';
  } else if (!changes.length) {
    detail = plan.rows.some(r => r.locked)
      ? '保持已锁定志愿不变时，当前排法已最优。'
      : '当前排法已达到最高全中概率，无需调整。';
  } else {
    detail = changes.map(r =>
      '<div class="nx-mix-row"><span>' + NX.flagName(r.flag) + ' · ' + esc(r.name) +
      ' <small>' + esc(r.code + '-' + r.seq) + '</small></span>' +
      '<span>' + r.from + ' 志愿 → ' + r.to + ' 志愿</span>' +
      '<b>' + esc(percent(r.probs[r.from])) + ' → ' + esc(percent(r.probs[r.to])) + '</b></div>'
    ).join('') +
      '<div class="nx-mix-actions"><span>仅调整志愿，保留全部课程和课程属性。</span>' +
      '<button type="button" class="nx-mix-apply"' + (NX.state._adjustingVolunteer ? ' disabled' : '') +
      '>应用配比（' + changes.length + ' 门）</button></div>';
  }
  return '<details class="nx-mix"' + (open ? ' open' : '') + '>' +
    '<summary>' + summary + '<span class="nx-mix-best">最优配比 <strong>' + esc(percent(best)) + '</strong></span>' +
      '<span class="nx-mix-toggle">' + (missing.length ? missing.length + ' 门待确认' : changes.length ? '查看调整' : '查看详情') + '</span></summary>' +
    '<div class="nx-mix-detail">' + detail +
    '<div class="nx-mix-note">体育课单独填报，不参与配比。假设其余各门课独立抽签，按当前统计将各课中签率相乘。最优配比保留优先志愿和已锁定志愿，实际结果以教务为准。</div></div></details>';
};

NX.renderVolunteerList = function () {
  const { state, esc } = NX;
  if (state.rightTab !== 'volunteer') return;
  const courses = state.semesterLoading ? [] : state.allCourses.filter(c => c.selected);
  const list = state.$('nx-volunteer-list');
  if (!list) return;
  NX.updateMarkButton('nx-vol-mark', courses);
  const cntEl = state.$('nx-volunteer-count');
  const lockedCount = state.isQueuePhase ? 0 : courses.filter(c => NX.zyTypeOf(c) !== 'ty' && NX.isVolunteerLocked(c)).length;
  if (cntEl) cntEl.textContent = state.semesterLoading ? '' : '共 ' + courses.length + ' 门' +
    (lockedCount ? ' · 已锁定 ' + lockedCount + ' 门' : '');

  const TIER_LABEL = { 1: '一志愿', 2: '二志愿', 3: '三志愿' };
  const busy = state._adjustingTarget?.isCurrent() ? state._adjustingTarget : null;
  const lastAdj = state._lastAdjusted?.isCurrent() ? state._lastAdjusted : null;

  const hint = state.$('nx-volunteer-hint');
  if (hint) {
    if (state._applyingPlan) {
      hint.className = 'nx-volunteer-hint is-busy';
      hint.innerHTML = '<span class="nx-vol-spin"></span><span>' + esc(state._applyingPlan) + '</span>';
    } else if (busy) {
      hint.className = 'nx-volunteer-hint is-busy';
      hint.innerHTML = '<span class="nx-vol-spin"></span><span>正在提交教务：「' + esc(busy.name) + '」→ ' +
        esc(NX.flagName(busy.flag)) + TIER_LABEL[busy.targetZy] + '…</span>';
    } else if (state._volunteerError?.isCurrent()) {
      hint.className = 'nx-volunteer-hint is-error';
      hint.textContent = state._volunteerError.msg;
    } else if (lastAdj) {
      hint.className = 'nx-volunteer-hint is-ok';
      hint.textContent = '✓ 教务已确认：「' + lastAdj.name + '」已调至 ' + NX.flagName(lastAdj.flag) + TIER_LABEL[lastAdj.toZy];
    } else {
      hint.className = 'nx-volunteer-hint';
      hint.textContent = '';
    }
  }

  if (!courses.length) {
    list.innerHTML = '<div class="nx-vol-empty-all">' +
      (state.semesterLoading ? '正在读取本学期志愿…' : '暂无已选课程。') + '</div>';
    return;
  }

  if (!list.dataset.volBound) {
    list.dataset.volBound = '1';
    const setHighlight = (el, on) => {
      const btn = el?.closest?.('.nx-vol-seg.is-full[data-hover-cat]');
      if (!btn) return;
      const tierEl = state.$('nx-vol-tier-' + btn.dataset.hoverCat + '-' + btn.dataset.hoverTier);
      if (tierEl) tierEl.classList.toggle('is-occupant-highlight', on);
    };
    list.addEventListener('click', async ev => {
      const lock = ev.target.closest('.nx-vol-lock');
      if (lock) {
        const c = NX.getCourse(lock.dataset.code, lock.dataset.seq);
        if (lock.disabled || !c?.selected) return;
        lock.disabled = true;
        try {
          await NX.setVolunteerLock(c, lock.getAttribute('aria-pressed') !== 'true');
        } catch (err) {
          NX.showXkResult({ ok: false, msg: '志愿锁定状态保存失败，请重试' });
        } finally {
          lock.disabled = false;
        }
        return;
      }
      const chip = ev.target.closest('.nx-vol-chip[data-vol-cat]');
      if (chip) {
        const target = state.$('nx-vol-cat-' + chip.dataset.volCat);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        return;
      }
      const courseBtn = ev.target.closest('.nx-vol-course[data-jump-code]');
      if (courseBtn) {
        NX.jumpToCourse(
          courseBtn.dataset.jumpCode,
          courseBtn.dataset.jumpSeq,
          courseBtn.dataset.jumpTeacher,
          courseBtn.dataset.jumpTime
        );
      }
    });
    list.addEventListener('mouseover', ev => setHighlight(ev.target, true));
    list.addEventListener('mouseout', ev => setHighlight(ev.target, false));
    list.addEventListener('focusin', ev => setHighlight(ev.target, true));
    list.addEventListener('focusout', ev => setHighlight(ev.target, false));
  }

  const order = ['bx', 'xx', 'rx', 'ty'];
  const groups = new Map(order.map(type => [type, []]));
  for (const course of courses) {
    const zt = NX.zyTypeOf(course);
    if (!groups.has(zt)) groups.set(zt, []);
    groups.get(zt).push(course);
  }

  const levelOf = NX.volunteerLevel;
  const visibleCats = order.filter(flag => {
    const rows = groups.get(flag) || [];
    return rows.length > 0 || flag !== 'ty';
  });

  const stripHtml = '<div class="nx-vol-strip" style="grid-template-columns:repeat(' + visibleCats.length + ',minmax(0,1fr))">' +
    visibleCats.map(flag => {
      const rows = groups.get(flag) || [];
      const limits = NX.ZY_LIMITS[flag] || NX.ZY_LIMITS.bx;
      const t1Max = limits[0][1];
      const t2Max = limits[1][1];
      const t1Used = rows.filter(c => levelOf(c) === 1).length;
      const t2Used = rows.filter(c => levelOf(c) === 2).length;
      const hasOpen = t1Used < t1Max || t2Used < t2Max;
      const pending = rows.filter(NX.canMarkVolunteer);
      if (pending.length) {
        const marked = pending.filter(c => NX.localVolunteerRank(c) !== null).length;
        return '<button type="button" class="nx-vol-chip" data-vol-cat="' + flag + '">' +
          '<div class="nx-vol-chip-top">' + esc(NX.flagName(flag)) + '</div>' +
          '<div class="nx-vol-chip-dots">已标 ' + marked + '/' + pending.length + '</div></button>';
      }
      if (!rows.length) {
        return '<button type="button" class="nx-vol-chip is-empty" data-vol-cat="' + flag + '">' +
          '<div class="nx-vol-chip-top"><span>' + esc(NX.flagName(flag)) + '</span><small>0 门</small></div>' +
          '<div class="nx-vol-chip-dots"><span>暂无已选</span></div></button>';
      }
      const dots = (used, max) => Array.from({ length: max }, (_, i) =>
        '<i class="nx-vol-dot ' + (i < used ? 'is-filled' : 'is-empty') + '"></i>'
      ).join('');
      return '<button type="button" class="nx-vol-chip" data-vol-cat="' + flag + '">' +
        '<div class="nx-vol-chip-top"><span>' + esc(NX.flagName(flag)) + '</span>' +
        '<small class="' + (hasOpen ? 'is-open' : 'is-full') + '">' + (hasOpen ? '有空位' : '一二已满') + '</small></div>' +
        '<div class="nx-vol-chip-dots"><span>1:' + dots(t1Used, t1Max) + '</span><span>2:' + dots(t2Used, t2Max) + '</span></div></button>';
    }).join('') + '</div>';

  const sections = [];

  for (const flag of visibleCats) {
    const rows = groups.get(flag) || [];
    const type = NX.flagName(flag);
    const limits = NX.ZY_LIMITS[flag] || NX.ZY_LIMITS.bx;

    if (!rows.length) {
      sections.push(
        '<section class="nx-vol-cat" id="nx-vol-cat-' + flag + '">' +
          '<div class="nx-vol-cat-head"><h3>' + esc(type) + '</h3><span class="nx-vol-cat-cnt">0 门</span></div>' +
          '<div class="nx-vol-cat-empty">暂无该类已选课程</div>' +
        '</section>'
      );
      continue;
    }

    const renderCourseRow = (c, level) => {
      const seqNorm = NX.normSeq(c.seq || '0');
      const isBusyRow = !!(busy && busy.code === c.code && busy.seq === seqNorm);
      const isAdjRow = !!(lastAdj && lastAdj.code === c.code && lastAdj.seq === seqNorm && lastAdj.toZy === level);
      const info = [c.teacher, c.code + '-' + (c.seq || '0')].filter(Boolean).map(esc).join(' · ');

      const mark = NX.localVolunteerRank(c);
      const estimate = rank => state.isQueuePhase ? null : NX.calcProb(c, flag, rank, level);
      const segs = limits.map(([target, max]) => {
        const chance = estimate(target);
        const hasChance = chance?.prob >= 0;
        const value = hasChance ? chance.percentLabel : '—';
        const describeChance = label => label + ' · ' + (hasChance ? '预计选上 ' + value : '暂无估算');
        const content = (prefix = '', suffix = '') => '<span class="nx-vol-seg-label">' + prefix +
          target + '志愿' + suffix + '</span><strong class="nx-vol-chance' + (hasChance ? '' : ' is-unknown') + '">' + value + '</strong>';
        if (level === 0 || level === null) {
          const label = describeChance(type + TIER_LABEL[target]);
          const marked = mark === target;
          return '<span class="nx-vol-seg is-readonly' + (marked ? ' is-current' : '') + '" title="' +
            esc((marked ? '本地标注 · ' : '') + label) + '">' + content() + '</span>';
        }
        const isCurrent = target === level;
        const isBusyTarget = isBusyRow && busy.targetZy === target;
        if (isBusyTarget) {
          const label = describeChance('提交第' + target + '志愿中');
          return '<button type="button" class="nx-vol-seg is-busy" disabled aria-label="' + esc(label) + '">' +
            content('<i class="nx-vol-spin"></i>') + '</button>';
        }
        if (isCurrent) {
          const label = describeChance(c.name + '：当前为第' + target + '志愿');
          return '<button type="button" class="nx-vol-seg is-current" aria-pressed="true" title="' + esc(label) + '" aria-label="' + esc(label) + '" disabled>' + content() + '</button>';
        }
        const allowed = NX.canAdjustZy(c.code, c.seq, target);
        if (!allowed) {
          const occNames = rows.filter(x => levelOf(x) === target).map(x => '「' + (x.name || x.code) + '」').join('、');
          const title = describeChance(type + TIER_LABEL[target] + '已满' + (occNames ? '，当前占位：' + occNames : ''));
          return '<button type="button" class="nx-vol-seg is-full" aria-disabled="true" data-hover-cat="' + flag + '" data-hover-tier="' + target + '" title="' + esc(title) + '" aria-label="' + esc(title) + '">' + content('', '<small>满</small>') + '</button>';
        }
        const showDot = Number.isFinite(max);
        const label = describeChance(c.name + '：调至' + type + '第' + target + '志愿');
        return '<button type="button" class="nx-vol-btn nx-vol-seg is-open" data-code="' + esc(c.code) +
          '" data-seq="' + esc(c.seq || '0') + '" data-current-zy="' + level + '" data-target-zy="' + target +
          '" data-semester-revision="' + state.semesterRevision +
          '" title="' + esc(label) + '" aria-label="' + esc(label) + '"' +
          (state._adjustingVolunteer ? ' disabled' : '') + '>' +
          content(showDot ? '<i class="nx-vol-open-dot"></i>' : '') + '</button>';
      }).join('');
      const priority = level === 0 ? estimate(0) : null;
      const locked = NX.isVolunteerLocked(c);
      const lockTitle = locked ? '解锁后，最优配比可调整此课' : '锁定后，最优配比将保留此课的志愿，仍可手动调整';
      const lockHtml = state.isQueuePhase || flag === 'ty' || level === 0 || level === null ? '' :
        '<button type="button" class="nx-vol-lock" data-code="' + esc(c.code) + '" data-seq="' + esc(c.seq || '0') +
        '" aria-pressed="' + locked + '" aria-label="锁定「' + esc(c.name || c.code) + '」的志愿" title="' +
        (state.volunteerLocks ? lockTitle : '锁定状态读取失败，请重新打开工作台') + '"' +
        (state._adjustingVolunteer || !state.volunteerLocks ? ' disabled' : '') + '>' +
        '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">' +
        '<rect x="2.75" y="7" width="10.5" height="7.5" rx="1.8"/><path d="M5 7V4.5a3 3 0 0 1 6 0' +
        (locked ? 'V7' : '') + 'M8 10v1.5"/></svg>' + (locked ? '已锁定' : '锁定') + '</button>';
      const rightHtml = '<div class="nx-vol-seg-track" role="group" aria-label="' + esc((c.name || c.code) + ' · ' + type + ' · 三档估算') + '">' + segs + '</div>';

      return '<li class="nx-vol-row' + (isBusyRow ? ' is-submitting' : '') + (isAdjRow ? ' is-adjusted' : '') + '">' +
        '<button type="button" class="nx-vol-course" data-jump-code="' + esc(c.code) +
          '" data-jump-seq="' + esc(c.seq || '0') +
          '" data-jump-teacher="' + esc(c.teacher || '') +
          '" data-jump-time="' + esc(c.time || '') +
          '" title="点击定位到「' + esc(c.name || c.code) + '」">' +
          '<div class="nx-vol-name-line"><strong>' + esc(c.name || c.code) + '</strong>' +
            (isAdjRow ? '<span class="nx-vol-adj-tag">✓ 已调入</span>' : '') +
          '</div>' +
          '<small>' + info + '</small>' +
          (mark !== null ? '<small>本地标注 · ' + (mark === 0 ? '优先志愿' : TIER_LABEL[mark]) +
            ' · ' + (NX.selectedProbMeta(c).percentLabel || '—') + '</small>' : '') +
          (level === 0 ? '<small>当前优先志愿 · ' + (priority?.prob >= 0 ? priority.percentLabel : '—') + '</small>' : '') +
        '</button>' + lockHtml + rightHtml +
      '</li>';
    };

    const bands = [];
    const priorityRows = rows.filter(c => levelOf(c) === 0);
    if (priorityRows.length) {
      bands.push(
        '<div class="nx-vol-tier" data-tier="0" title="按普通志愿提交后，符合条件的任选课由教务自动认定优先">' +
          '<div class="nx-vol-tier-head"><span>优先志愿</span><span class="nx-vol-q is-unlimited">' + priorityRows.length + ' 门</span></div>' +
          '<ul>' + priorityRows.map(c => renderCourseRow(c, 0)).join('') + '</ul>' +
        '</div>'
      );
    }

    const pendingRows = rows.filter(c => levelOf(c) === null);
    for (const [tier, max] of limits) {
      const tierRows = rows.filter(c => levelOf(c) === tier);
      if (!tierRows.length && pendingRows.length) continue;
      const used = tierRows.length;
      const finite = Number.isFinite(max);
      const openCount = finite ? Math.max(0, max - used) : 0;
      const qHtml = !finite
        ? '<span class="nx-vol-q is-unlimited">' + used + ' 门 · 不限</span>'
        : openCount === 0
          ? '<span class="nx-vol-q is-full">' + used + '/' + max + ' 已满</span>'
          : '<span class="nx-vol-q is-open">' + used + '/' + max + ' · 余 ' + openCount + '</span>';
      const isNewSlot = !!(lastAdj && lastAdj.flag === flag && lastAdj.fromZy === tier && openCount > 0);
      const emptySlotHtml = openCount > 0
        ? '<div class="nx-vol-empty-slot' + (isNewSlot ? ' is-new' : '') + '"><span>+ 空位（可放入 ' + openCount + ' 门）</span><small>点击其他课的「' + tier + '志愿」即调入</small></div>'
        : '';
      bands.push(
        '<div class="nx-vol-tier" id="nx-vol-tier-' + flag + '-' + tier + '" data-tier="' + tier + '">' +
          '<div class="nx-vol-tier-head"><span>' + TIER_LABEL[tier] + '</span>' + qHtml + '</div>' +
          (tierRows.length ? '<ul>' + tierRows.map(c => renderCourseRow(c, tier)).join('') + '</ul>' : '') +
          emptySlotHtml +
        '</div>'
      );
    }

    if (pendingRows.length) {
      bands.push(
        '<div class="nx-vol-tier" data-tier="4">' +
          '<div class="nx-vol-tier-head"><span>志愿待确认</span><span class="nx-vol-q is-unlimited">' + pendingRows.length + ' 门</span></div>' +
          '<ul>' + pendingRows.map(c => renderCourseRow(c, null)).join('') + '</ul>' +
        '</div>'
      );
    }

    sections.push(
      '<section class="nx-vol-cat" id="nx-vol-cat-' + flag + '">' +
        '<div class="nx-vol-cat-head"><h3>' + esc(type) + '</h3><span class="nx-vol-cat-cnt">' + rows.length + ' 门</span></div>' +
        bands.join('') +
      '</section>'
    );
  }

  const academic = courses.filter(c => NX.zyTypeOf(c) !== 'ty');
  const showPlan = academic.length && !state.isQueuePhase && !state._applyingPlan;
  let overview = '', plan = null;
  if (showPlan && academic.some(NX.canMarkVolunteer)) {
    // 只展示本地全中估算，不向配比优化器或真实调档传递标注。
    const odds = academic.map(c => NX.selectedProbMeta(c).prob);
    const joint = odds.every(p => p >= 0) ? NX.formatJointProb(odds.reduce((a, p) => a * p, 1)) : '—';
    overview = '<div class="nx-mix-note">非体育课全中估算（含本地标注） <strong>' + esc(joint) +
      '</strong> · 假设独立抽签，缺少档位或统计时不计算。标注不会提交教务。</div>';
  } else if (showPlan) {
    plan = NX.volunteerPlan(academic);
    overview = NX.volunteerPlanHtml(plan, list.querySelector('.nx-mix')?.open);
  }
  list.innerHTML = overview + stripHtml + sections.join('');
  const apply = list.querySelector('.nx-mix-apply');
  if (apply && plan) {
    const isCurrent = NX.semesterGuard();
    apply.addEventListener('click', () => NX.applyVolunteerPlan(plan, isCurrent));
  }
};

NX.refreshPreviewTT = function () {
  const label = NX.state.$('nextthuxk-preview-info')?.textContent || '当前已选';
  NX.renderPreviewTT(NX.getPreviewCourses(), label);
};

NX.renderPreviewTT = function (courses, label) {
  NX.renderVolunteerList();
  const { esc, state, calcProb, parseTimeSlots, handlePreviewRemove } = NX;
  void NX.confirmDrop;
  const { queueDataMap, isQueuePhase, candidateCourses } = state;
  const $ = state.$;
  const el = $('nextthuxk-preview-tt');
  const info = $('nextthuxk-preview-info');
  const sumEl = $('nx-pv-summary');
  const confPill = $('nx-pv-conflict-pill');
  const resetBtn = $('nextthuxk-preview-reset');
  if (!el) return;
  const weekendOption = $('nx-pv-hide-weekends');
  if (weekendOption) weekendOption.onchange = () => NX.renderPreviewTT(courses, label);
  const hideWeekends = !!weekendOption?.checked;
  if (info) {
    info.textContent = label || '当前已选';
    info.style.display = (label && label.startsWith('草稿「')) ? 'inline-flex' : 'none';
  }
  if (resetBtn) resetBtn.style.display = (label && label !== '当前已选') ? 'inline-flex' : 'none';
  state.previewMode = (label === '当前已选') ? 'selected' : 'stage';
  if (label && label.startsWith('草稿「')) state.previewMode = 'draft';
  ['selected', 'stage', 'draft'].forEach(m => {
    const b = $('nx-pv-mode-' + m);
    if (b) b.classList.toggle('active', state.previewMode === m);
  });
  NX.updateMarkButton('nx-pv-mark', state.previewMode === 'selected' ? courses : []);
  const manualEvents = state.manualEvents || [];
  const cr = courses.reduce((s, c) => s + (c.credits || 0), 0);
  if (sumEl) sumEl.textContent = courses.length + ' 门 · ' + cr + ' 学分';
  if (NX.updateStudioStats) NX.updateStudioStats();

  if (!courses.length && !manualEvents.length) {
    if (confPill) {
      confPill.textContent = '无时间冲突';
      confPill.className = 'nx-conflict-pill is-ok';
      confPill.style.display = 'none';
    }
    el.innerHTML = '<div class="nx-pv-empty">当前视图暂无课程，点击左侧课程卡片的「选课」或「暂存」即可实时预览周课表</div>';
    return;
  }
  const raw = [];
  const undet = [];
  courses.concat(manualEvents).forEach((c, ci) => {
    const lbl = c.teacher ? c.name + '(' + c.teacher + ')' : c.name;
    const selectedView = state.previewMode === 'selected';
    const ac = c.manual || (selectedView && !isQueuePhase) ? undefined : NX.courseForStage(c);
    const cand = candidateCourses.find(cc => cc.code === c.code && NX.normSeq(cc.seq) === NX.normSeq(c.seq));
    const st = state.previewMode === 'selected' ? null : NX.stageStatusOf(c);
    const isCand = !!c.isCandidate || st?.type === 'cand';
    let tone = 'warning', statusLabel = '无数据';
    if (c.manual) {
      tone = '';
      statusLabel = '自定义';
    } else if (isCand) {
      const pos = st?.myPos || cand?.myPos;
      statusLabel = pos ? '排队#' + pos : '候选中';
    } else if (isQueuePhase) {
      if (selectedView || st?.type === 'sel') {
        tone = 'success';
        statusLabel = '已选';
      } else {
        const qd = queueDataMap[c.code + '_' + NX.normSeq(c.seq)] ?? (ac && queueDataMap[ac.code + '_' + NX.normSeq(ac.seq)]);
        const remaining = qd?.qRemaining ?? (ac?.capacity > 0 ? ac.remaining : undefined);
        if (Number.isFinite(remaining) && remaining > 0) {
          tone = 'success';
          statusLabel = '余' + remaining;
        } else if (qd?.qQueue > 0) {
          statusLabel = '队' + qd.qQueue + '人';
        } else if (remaining === 0) {
          tone = 'error';
          statusLabel = '已满';
        }
      }
    } else if (selectedView || c.zy || c.flag === 'rx') {
      const choice = selectedView ? null : NX.draftChoice(c);
      const p = selectedView ? NX.selectedProbMeta(c)
        : choice.flag && ac ? calcProb(ac, choice.flag, choice.zy) : null;
      if (p?.prob >= 0) {
        tone = p.prob >= 0.8 ? 'success' : p.prob >= 0.5 ? 'warning' : 'error';
        statusLabel = p.percentLabel || p.label;
      }
      if (p?.local) statusLabel += ' · 本地' + (p.zy === 0 ? '优先' : p.zy);
      else if (selectedView && NX.canMarkVolunteer(c)) statusLabel = '待标注志愿';
    }
    const mk = ({ day, begin, end, slot, tag }) => ({
      key: (c.manual ? 'manual_' + c.id : c.code + '_' + (c.seq || '0')) + '_' + day + '_' + begin + '_' + end,
      day, begin, end,
      courseName: c.name || '',
      label: lbl,
      tone,
      statusLabel,
      cand: isCand,
      manual: !!c.manual,
      withdrawLocked: selectedView && c.withdrawLocked === true,
      isClock: !slot,
      id: c.id,
      code: c.code,
      seq: c.seq || '0',
      teacher: c.teacher || '',
      time: c.time || '',
      origin: NX.originOf(c.code),
      tag,
    });
    const ranges = NX.scheduleRanges(c);
    for (const range of ranges) raw.push(mk(range));
    if (!ranges.length) {
      undet.push({ lbl, ci, odds: selectedView && NX.localVolunteerRank(c) !== null ? statusLabel : '', code: c.code, seq: c.seq || '0', credits: c.credits || 0, zy: c.zy ?? null,
        priority: selectedView ? c.priorityVolunteer : !c.manual && NX.draftChoice(c).zy === 0,
        manual: !!c.manual, withdrawLocked: selectedView && c.withdrawLocked === true, id: c.id });
    }
    if (undet.some(u => !u.manual) && NX.backfillSelTimes && !NX._undetBfT) {
      NX._undetBfT = setTimeout(() => { NX._undetBfT = null; NX.backfillSelTimes().catch(e => console.warn(NX.TAG, '已选时间回填失败:', e)); }, 800);
    }
  });

  // 同日重叠分道 + 冲突计数（OneTHU Courses.tsx 同款重叠簇算法）
  const lanesOf = new Map();
  let overlaps = 0;
  for (let day = 1; day <= 7; day++) {
    const list = raw.filter(b => b.day === day).sort((a, b) => a.begin - b.begin || a.end - b.end);
    let cluster = [];
    let clusterEnd = -1;
    const flush = () => {
      const ends = [];
      for (const b of cluster) {
        let lane = ends.findIndex(le => le <= b.begin);
        if (lane === -1) { lane = ends.length; ends.push(b.end); }
        else ends[lane] = b.end;
        lanesOf.set(b.key, { lane, lanes: ends.length });
      }
      if (ends.length > 1) overlaps += ends.length - 1;
      for (const b of cluster) {
        const e = lanesOf.get(b.key);
        if (e) lanesOf.set(b.key, { lane: e.lane, lanes: ends.length });
      }
      cluster = [];
      clusterEnd = -1;
    };
    for (const b of list) {
      if (cluster.length && b.begin >= clusterEnd) flush();
      cluster.push(b);
      clusterEnd = Math.max(clusterEnd, b.end);
    }
    flush();
  }

  if (confPill) {
    confPill.style.display = 'inline-flex';
    if (overlaps > 0) {
      confPill.textContent = (hideWeekends ? '全周 ' : '') + overlaps + ' 处时间冲突';
      confPill.className = 'nx-conflict-pill is-err';
    } else {
      confPill.textContent = '无时间冲突';
      confPill.className = 'nx-conflict-pill is-ok';
    }
  }

  const days = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'].slice(0, hideWeekends ? 5 : 7);
  const dayCols = days.length;
  const visibleBlocks = hideWeekends ? raw.filter(b => b.day <= dayCols) : raw;
  const PX = NX.PV_PX_PER_MIN;
  let A0 = NX.PV_AXIS_BEGIN, A1 = NX.PV_AXIS_END;
  for (const b of visibleBlocks) { A0 = Math.min(A0, b.begin); A1 = Math.max(A1, b.end); }
  A0 = Math.floor(A0 / 60) * 60;
  A1 = Math.ceil(A1 / 60) * 60;
  const H = Math.round((A1 - A0) * PX) + 8;
  const hm = NX.formatClock;
  const todayIdx = (() => { const d = new Date().getDay(); return d === 0 ? 6 : d - 1; })();

  let gutterLabels = '';
  let hLines = '';
  for (let m = A0; m <= A1; m += 60) {
    const y = Math.round((m - A0) * PX);
    gutterLabels += '<span class="nx-pv-gutter-label" style="top:' + Math.max(2, y - 6) + 'px">' + hm(m) + '</span>';
    hLines += '<div class="nx-pv-hline" style="top:' + y + 'px"></div>';
  }
  const dayHeaderCells = days.map((dn, i) => '<div class="nx-pv-day-cell' + (i === todayIdx ? ' is-today' : '') + '">' + dn + '</div>').join('');
  const colBgs = days.map((_, i) => '<div class="nx-pv-col' + (i === todayIdx ? ' is-today' : '') + '" style="left:' + ((i * 100) / dayCols).toFixed(4) + '%;width:' + (100 / dayCols).toFixed(4) + '%"></div>').join('');

  const blocksHtml = visibleBlocks.map(b => {
    const ln = lanesOf.get(b.key) || { lane: 0, lanes: 1 };
    const laneW = 100 / ln.lanes;
    const leftPct = (((b.day - 1) * 100) + ln.lane * laneW) / dayCols;
    const widthPct = laneW / dayCols;
    const top = Math.round((b.begin - A0) * PX) + 1;
    const hgt = Math.max(24, Math.round((b.end - b.begin) * PX) - 3);
    const compact = hgt < 42;
    const originHtml = b.origin ? '<span class="nx-tta-origin" style="background:' + (NX.ORIGIN_COLORS[b.origin] || '#444') + '">' + b.origin + '</span>' : '';
    const subParts = (b.isClock || b.manual)
      ? [hm(b.begin) + '–' + hm(b.end), b.tag && b.tag !== 'clock' ? b.tag : ''].filter(Boolean)
      : [b.teacher].filter(Boolean);
    const subText = subParts.join(' · ');
    const cls = 'nx-tta-b'
      + (compact ? ' is-compact' : '')
      + (b.cand ? ' is-cand' : '')
      + (b.manual ? ' nx-tt-manual is-manual' : ' nx-tt-jump')
      + (ln.lanes > 1 ? ' is-conflict' : '');
    const titleAttr = b.label + '（' + hm(b.begin) + '–' + hm(b.end) + '） · ' + b.statusLabel + (b.withdrawLocked ? ' · 不可退选' : '');
    const volunteer = b.manual ? '' : NX.volunteerControlsHtml(NX.getCourse(b.code, b.seq), '教务', true);
    return '<div class="' + cls + '" style="top:' + top + 'px;height:' + hgt + 'px;left:calc(' + leftPct.toFixed(4) + '% + 2px);width:calc(' + widthPct.toFixed(4) + '% - 4px);"' +
      (b.tone ? ' data-tone="' + b.tone + '"' : '') +
      (b.manual ? ' data-manual-id="' + esc(b.id) + '"' : ' data-code="' + esc(b.code) + '" data-seq="' + esc(b.seq) + '" data-teacher="' + esc(b.teacher || '') + '" data-time="' + esc(b.time || '') + '"') +
      ' title="' + esc(titleAttr) + '">' +
      '<div class="nx-pv-block-title">' + originHtml + (b.cand ? '[候补] ' : '') + esc(b.courseName || b.label) + '</div>' +
      (!b.manual ? '<div class="nx-pv-block-status">' + esc(b.statusLabel) + '</div>' : '') +
      (!compact && subText ? '<div class="nx-pv-block-sub">' + esc(subText) + '</div>' : '') +
      volunteer +
      (b.withdrawLocked ? '' : '<span class="nx-tta-x" title="移除">✕</span>') + '</div>';
  }).join('');

  let h = '<div class="nx-pv-board">' +
    '<div class="nx-pv-weekdays"><div class="nx-pv-head-gutter"></div><div class="nx-pv-day-strip">' + dayHeaderCells + '</div></div>' +
    '<div class="nx-pv-body"><div class="nx-pv-gutter" style="height:' + H + 'px">' + gutterLabels + '</div>' +
    '<div class="nx-pv-canvas" style="height:' + H + 'px">' + colBgs + hLines + blocksHtml + '</div></div></div>';

  if (undet.length) {
    const bf = (NX.state && NX.state._bfStatus) || {};
    const bfLine = undet.filter(u => !u.manual).map(u => bf[u.code] || '').filter(Boolean).join('，');
    h += '<div class="nx-pv-strip">' +
      '<span class="nx-pv-strip-lbl">时间未定（' + undet.length + ' 门）</span>' +
      '<button type="button" id="nx-undet-retry" class="nx-stage-btn" style="padding:2px 8px;font-size:10.5px">重试解析</button>' +
      (bfLine ? '<span style="font-size:11px;color:var(--nx-ink-soft)">' + esc(bfLine) + '</span>' : '') +
      undet.map(u => '<span class="nx-pv-undet-row"><span class="nx-tt-undet" data-code="' + esc(u.code) + '" data-seq="' + esc(u.seq) + '"' +
        (u.withdrawLocked ? ' data-locked="true" title="不可退选">' : ' title="点击移除">') +
        esc(u.lbl) + ' · ' + u.credits + '学分' + (u.odds ? ' · ' + esc(u.odds) : '') + (u.priority ? ' · 优先志愿' : u.zy ? ' · 第' + u.zy + '志愿' : '') +
        (u.withdrawLocked ? ' · 不可退选' : ' <i>✕</i>') + '</span>' +
        (u.manual ? '' : NX.volunteerControlsHtml(NX.getCourse(u.code, u.seq))) + '</span>').join('') +
      '</div>';
  }
  if (manualEvents.length) {
    h += '<div class="nx-pv-strip"><span class="nx-pv-strip-lbl">自定义占用</span>' +
      manualEvents.map(e => {
        const slots = parseTimeSlots(e.time || '');
        const when = (e.begin && e.end)
          ? '周' + '一二三四五六日'[(Number(e.day) || 1) - 1] + ' ' + e.begin + '–' + e.end
          : slots.map(s => s.day + ' ' + s.slot).join('、');
        return '<button type="button" class="nx-manual-chip" data-id="' + esc(e.id) + '" title="删除此占用">' + esc(e.name) + (when ? ' · ' + esc(when) : '') + ' ✕</button>';
      }).join('') + '</div>';
  }
  el.innerHTML = h;
  el.querySelectorAll('.nx-tta-x').forEach(x => {
    x.onclick = ev => {
      ev.stopPropagation();
      const b = x.closest('.nx-tta-b');
      if (!b) return;
      if (b.dataset.manualId) NX.removeManualEvent(b.dataset.manualId);
      else handlePreviewRemove(b.dataset.code, b.dataset.seq);
    };
  });
  el.querySelectorAll('.nx-tta-b.nx-tt-jump').forEach(bEl => {
    bEl.onclick = () => NX.jumpToCourse(bEl.dataset.code, bEl.dataset.seq, bEl.dataset.teacher, bEl.dataset.time);
  });
  const retryBtn = el.querySelector('#nx-undet-retry');
  if (retryBtn) retryBtn.onclick = () => {
    retryBtn.textContent = '查询中…';
    const st = NX.state;
    const tried = st._selTried || (st._selTried = new Map());
    undet.filter(u => !u.manual).forEach(u => tried.set(u.code + '_' + (u.seq || '0'), 0));
    st._bfScanP = null;
    st._selBfLogged = false;
    if (NX.backfillSelTimes) NX.backfillSelTimes().catch(e => console.warn(NX.TAG, '已选时间回填失败:', e));
  };
  el.querySelectorAll('.nx-tt-undet').forEach(chip => {
    if (!chip.dataset.locked) chip.onclick = () => handlePreviewRemove(chip.dataset.code, chip.dataset.seq);
  });
  el.querySelectorAll('.nx-manual-chip').forEach(chip => {
    chip.onclick = () => NX.removeManualEvent(chip.dataset.id);
  });
};

// 从课表预览定位到左侧课程列表。重置会隐藏目标课程的筛选条件，
// 用课程号搜索后精确滚动到对应课序号。
// 跳转语义（OneTHU jumpTo 定稿）：课号注入搜索栏并保持（无自动清词），
// 重置筛选 → 服务端按课号精确搜索 → 结果渲染后高亮目标卡片 1.8s。
// 随时查询版：不再依赖本地 courseMap（核心池只有已选/候补）。
NX.jumpToCourse = function (code, seq, teacher, time) {
  const { state } = NX;
  const $ = state.$;
  const search = $('nextthuxk-search');
  const list = $('nextthuxk-list');
  if (!search || !list || !code) return;
  if (NX.cancelSearchInput) NX.cancelSearchInput();

  state.activeGroup = null;
  state.shadow.querySelectorAll('.nx-chip').forEach(chip => {
    chip.classList.toggle('on', chip.dataset.f === 'all');
  });
  [
    'nx-filter-credits', 'nx-filter-period',
    'nx-filter-conflict', 'nx-filter-review-count', 'nx-filter-review-rating', 'nx-sort-by',
    'nx-filter-tongshi', 'nx-filter-feature', 'nx-filter-grade-filter',
    'nx-filter-bksrem', 'nx-filter-yjsrem'
  ].forEach(id => { const node = $(id); if (node) node.value = ''; });
  $('nx-filter-weekdays')?.querySelectorAll('input:checked').forEach(input => { input.checked = false; });
  if ($('nx-filter-day-clear')) $('nx-filter-day-clear').disabled = true;
  const note = $('nx-filter-xknote');
  if (note) note.value = '';
  NX.updateFilterBadge?.();

  search.value = code;
  state._jumpCode = code;
  state._jumpSeq = seq || '0';
  state._jumpTeacher = String(teacher || '').trim();
  state._jumpTime = String(time || '').trim();
  state._jumpPoolTried = false;   // 池渲染一次性保险丝（jumpToCourse 重置）
  state._jumpAutoAll = true;   // 目标缺失且数据不完整时，允许自动补齐一轮（#33）
  state._serverSig = null;   // 强制发新服务端查询（课号 → kch 精确）
  NX.filterCourses();
  NX.scheduleServerSearch(true);   // 跳转立即查（不等防抖）
  list.scrollTop = 0;
};

// ─── Stage Cart Rendering ─────────────────────────────────────

NX.draftSelectOptions = function (c, aFlags) {
  const official = NX.getCourse(c.code, c.seq);
  const locked = official?.selected && official.priorityVolunteer ? ' disabled' : '';
  const { flag, zy } = NX.draftChoice(c);
  const flOpts = aFlags.map(f => '<option value="' + f + '"' + (flag === f ? ' selected' : '') + '>' + NX.flagName(f) + '</option>').join('');
  const priority = zy === 0 ? '<option value="0" selected>' + (locked ? '优先志愿' : '优先志愿（待核实）') + '</option>' : '';
  const unknown = zy === null ? '<option value="" selected disabled>志愿未知</option>' : '';
  const zyOpts = priority + unknown + [1, 2, 3].map(z => '<option value="' + z + '"' + (zy === z ? ' selected' : '') + '>' + z + '志愿</option>').join('');
  return { locked, flOpts, zyOpts };
};

NX.stageProbHtml = function (c) {
  const { state, calcProb } = NX;
  const { isQueuePhase, queueDataMap } = state;
  const ac = NX.courseForStage(c);
  if (isQueuePhase) {
    const qKey = c.code + '_' + NX.normSeq(c.seq);
    let qd = queueDataMap[qKey];
    if (!qd && ac) qd = queueDataMap[ac.code + '_' + NX.normSeq(ac.seq)];
    if (!qd && ac && ac.capacity > 0 && ac.remaining !== undefined) {
      qd = { qRemaining: ac.remaining, qCapacity: ac.capacity, qQueue: 0 };
    }
    if (qd) {
      const cls = qd.qRemaining > 0 ? 'nx-tag-ok' : 'nx-tag-no';
      return '<span class="nx-tag ' + cls + '">余 ' + qd.qRemaining + '/' + qd.qCapacity + '</span>' +
        (qd.qQueue > 0 ? '<span class="nx-tag nx-tag-opt">队' + qd.qQueue + '人</span>' : '');
    }
    return '';
  }
  if (!ac) return '';
  const choice = NX.draftChoice(c);
  const p = calcProb(ac, choice.flag || NX.baseFlag(ac), choice.zy);
  if (p.prob < 0) return '<span class="nx-stage-prob is-muted">—</span>';
  const cls = p.prob >= 0.8 ? 'is-hi' : p.prob >= 0.5 ? 'is-mid' : 'is-low';
  return '<span class="nx-stage-prob ' + cls + '" title="' + NX.esc(p.ratioLabel || '') + '">' + (p.percentLabel || p.label) + '</span>';
};

NX.renderStageCart = function () {
  const { esc, state, store, baseFlag, allowedFlags, detectConflicts, renderPreviewTT } = NX;
  const { stageCart } = state;
  const $ = state.$;
  const el = $('nextthuxk-stage-list');
  const cntBadge = $('nx-stage-tab-cnt');
  const sumEl = $('nx-stage-summary');
  if (cntBadge) {
    cntBadge.textContent = String(stageCart.length);
    cntBadge.classList.toggle('has-count', stageCart.length > 0);
  }
  if (NX.updateStudioStats) NX.updateStudioStats();
  if (!el) return;
  if (!stageCart.length) {
    if (sumEl) sumEl.textContent = '0 门课程 · 0 个班次';
    el.innerHTML = '<div class="nx-st">暂无暂存课程，点击课程卡片上的「暂存」加入对比</div>';
    if ($('nextthuxk-stage-conflict')) $('nextthuxk-stage-conflict').innerHTML = '';
    return;
  }

  // 按课号分组暂存箱（OneTHU StageSection 同款：同课多班次归为一组，清晰不杂乱）
  const groupMap = new Map();
  stageCart.forEach((c, i) => {
    const bf = c.baseFlag || (() => { const ac = NX.courseForStage(c); return ac ? baseFlag(ac) : 'rx'; })();
    const aFlags = allowedFlags(bf);
    if (!aFlags.includes(c.flag)) { c.flag = aFlags[0]; c.zy = NX.draftRank(c.flag, c.zy); store.set('stageCart', stageCart); }
    const g = groupMap.get(c.code) || { code: c.code, name: c.name, credits: c.credits || 0, entries: [] };
    g.entries.push({ c, i, aFlags });
    if (!g.credits && c.credits) g.credits = c.credits;
    groupMap.set(c.code, g);
  });
  const groups = [...groupMap.values()];
  if (sumEl) sumEl.textContent = groups.length + ' 门课程 · ' + stageCart.length + ' 个班次';

  el.innerHTML = groups.map(g => {
    const multi = g.entries.length > 1;
    const rowsHtml = g.entries.map(({ c, i, aFlags }) => {
      const { locked, flOpts, zyOpts } = NX.draftSelectOptions(c, aFlags);
      const prob = NX.stageProbHtml(c);
      const stBadge = NX.stageStatusBadgeHtml(NX.stageStatusOf(c));
      return '<div class="nx-stage-sec">' +
        '<div class="nx-stage-sec-top">' +
          '<div class="nx-stage-sec-info nx-jumpable" data-code="' + esc(c.code) + '" data-seq="' + esc(c.seq || '0') + '" data-teacher="' + esc(c.teacher || '') + '" data-time="' + esc(c.time || '') + '" title="点击按课号搜索此课程">' +
            '<span class="nx-tag nx-tag-muted">' + esc(c.seq || '0') + '</span>' +
            (c.teacher ? '<span class="nx-stage-teacher">' + esc(c.teacher) + '</span>' : '') +
            (c.time ? '<span class="nx-fact-time">' + esc(c.time) + '</span>' : '') +
            prob + stBadge +
          '</div>' +
          '<button class="nx-stage-rm" data-idx="' + i + '" title="移出暂存箱">✕</button>' +
        '</div>' +
        '<div class="nx-stage-sec-controls">' +
          '<select class="nx-stage-flag-sel nx-zy-select"' + locked + ' data-idx="' + i + '">' + flOpts + '</select>' +
          '<select class="nx-stage-zy-sel nx-zy-select"' + locked + ' data-idx="' + i + '" title="暂存方案志愿" aria-label="暂存方案志愿">' + zyOpts + '</select>' +
          NX.volunteerControlsHtml(NX.getCourse(c.code, c.seq)) +
        '</div>' +
      '</div>';
    }).join('');

    return '<div class="nx-stage-group">' +
      '<div class="nx-stage-group-head">' +
        '<div class="nx-stage-group-title nx-jumpable" data-code="' + esc(g.code) + '" data-seq="0" title="点击搜索全部班次">' +
          '<span class="nx-stage-group-name">' + esc(g.name) + '</span>' +
          '<span class="nx-card-code">' + esc(g.code) + '</span>' +
          (g.credits ? '<span class="nx-stage-info">' + g.credits + '学分</span>' : '') +
          (multi ? '<span class="nx-tag nx-tag-ele">' + g.entries.length + ' 个班次</span>' : '') +
        '</div>' +
      '</div>' +
      rowsHtml +
    '</div>';
  }).join('');

  el.querySelectorAll('.nx-jumpable').forEach(item => {
    item.onclick = ev => { ev.stopPropagation(); NX.jumpToCourse(item.dataset.code, item.dataset.seq, item.dataset.teacher, item.dataset.time); };
  });
  el.querySelectorAll('.nx-stage-flag-sel').forEach(sel => {
    sel.onchange = () => {
      const i = parseInt(sel.dataset.idx);
      stageCart[i].flag = sel.value;
      stageCart[i].zy = NX.draftRank(sel.value, stageCart[i].zy);
      store.set('stageCart', stageCart);
      NX.renderStageCart();
      if (state.previewMode === 'stage') renderPreviewTT(stageCart, $('nextthuxk-preview-info')?.textContent || '暂存区预览');
    };
  });
  el.querySelectorAll('.nx-stage-zy-sel').forEach(sel => {
    sel.onchange = () => {
      const i = parseInt(sel.dataset.idx);
      stageCart[i].zy = NX.ordinaryRank(sel.value);
      store.set('stageCart', stageCart);
      NX.renderStageCart();
      if (state.previewMode === 'stage') renderPreviewTT(stageCart, $('nextthuxk-preview-info')?.textContent || '暂存区预览');
    };
  });
  el.querySelectorAll('.nx-stage-rm').forEach(btn => {
    btn.onclick = () => NX.removeFromStage(parseInt(btn.dataset.idx));
  });
  const cf = $('nextthuxk-stage-conflict');
  if (cf) {
    const conflicts = detectConflicts(stageCart);
    if (conflicts.length) {
      cf.innerHTML = conflicts.map(c =>
        '<div class="nx-conflict-strip" style="margin-top:4px">时间冲突：' + esc(c.day) + ' ' + esc(c.slot) + ' — ' + esc(c.a) + ' 与 ' + esc(c.b) + '</div>'
      ).join('');
    } else cf.innerHTML = '<div class="nx-conflict-pill is-ok">✓ 暂存箱内无时间冲突</div>';
  }
  NX.scheduleProbBackfill();
};

// ─── 暂存/草稿概率自动回填（#33 跟进：概率不再要用户点一下才出现）──────────
// 池里查不到的暂存/草稿课 → 按课号静默爬全量合并进池（同课号页数少，压力小，
// 用户定案）；每课号每会话 2 次封顶；与查询管线互斥（跑动中延后，防把全量盖回去）。
NX.scheduleProbBackfill = function () {
  clearTimeout(NX._probBfTimer);
  NX._probBfTimer = setTimeout(() => { NX._probBfTimer = null; NX.backfillStageProbs().catch(e => console.warn(NX.TAG, 'prob backfill:', e)); }, 700);
};
NX.backfillStageProbs = async function () {
  const state = NX.state;
  if (NX.waitInitialBrowse) await NX.waitInitialBrowse();
  if (state.isQueuePhase) return;   // 排队阶段概率来自 queueDataMap，不吃池
  if (state._loadingAll || state._ssBusy) {
    state._probBfDeferred = (state._probBfDeferred || 0) + 1;
    if (state._probBfDeferred < 20) NX.scheduleProbBackfill();
    return;
  }
  state._probBfDeferred = 0;
  const tried = state._probBfTried || (state._probBfTried = new Map());
  const items = [];
  // #36-6「概率开盲盒」：已选课也纳入回填——池内已选行若无志愿统计
  // （只搜过其他课号的页，volMap 不覆盖），概率恒「无数据」，直到用户
  // 点开详情才顺带拉到。挂载后静默补齐，与暂存/草稿同一套封顶节奏。
  (state.allCourses || []).forEach(c => { if (c.selected && !c.manual) items.push(c); });
  (state.stageCart || []).forEach(c => { if (!c.manual) items.push(c); });
  (state.savedDrafts || []).forEach(d => (d.courses || []).forEach(c => { if (!c.manual) items.push(c); }));
  const seen = new Set();
  const need = [];
  const hasVolData = x => {
    const r = NX.courseForStage(x);
    if (!r) return false;
    return !!(r.volRequired || r.volElective || r.volOptional || r.volSports);
  };
  for (const c of items) {
    if (seen.has(c.code)) continue;
    if (hasVolData(c)) continue;
    if ((tried.get(c.code) || 0) >= 2) continue;  // 两次封顶（失败多为会话问题，不刷屏）
    seen.add(c.code);
    need.push(c.code);
  }
  if (!need.length) return;
  need.forEach(cd => tried.set(cd, (tried.get(cd) || 0) + 1));
  for (const cd of need) {
    try {
      const res = await NX.serverSearchStorm({ kch: cd, forceAll: true });
      const rows = res.rows || [];
      if (rows.length && NX.mergeServerRows(rows)) NX.rebuildCourseMap();
    } catch (e) { console.warn(NX.TAG, 'prob backfill crawl', cd, e); }
  }
  NX.renderStageCart();
  NX.renderDrafts();
  NX.invalidatePreview();
  NX.renderPreviewTT(NX.getPreviewCourses(), state.$('nextthuxk-preview-info')?.textContent || '当前已选');
  // 仍有缺口（多个课号分轮补）→ 续跑
  if (items.some(c => !c.manual && !NX.courseForStage(c) && (tried.get(c.code) || 0) < 2)) NX.scheduleProbBackfill();
};

// ─── Drafts Rendering ─────────────────────────────────────────

// 草稿列表行不显示课余量（用户定案）：队列阶段返回空；预选阶段仍与暂存行同源
// 委托 stageProbHtml——快照键 → 池行键（courseForStage 教师仲裁）→ 池行合成，
// 三层兜底一处维护。
NX.draftCourseProbHtml = function (c) {
  if (NX.state.isQueuePhase) return '';
  return NX.stageProbHtml(c);
};

NX.renderDrafts = function () {
  const { esc, state, store, baseFlag, allowedFlags, renderPreviewTT, promoteDraft, deleteDraft, exportDraft } = NX;
  const { savedDrafts } = state;
  const $ = state.$;
  const el = $('nextthuxk-drafts');
  const cntBadge = $('nx-draft-tab-cnt');
  if (cntBadge) {
    cntBadge.textContent = String(savedDrafts.length);
    cntBadge.classList.toggle('has-count', savedDrafts.length > 0);
  }
  if (NX.updateStudioStats) NX.updateStudioStats();
  if (!el) return;
  if (!savedDrafts.length) {
    el.innerHTML = '<div class="nx-st">暂无已保存草稿，可在「暂存箱」中保存方案或点击右上角保存当前已选课表</div>';
    return;
  }
  const { expandedDraft } = state;
  el.innerHTML = savedDrafts.map((d, di) => {
    const cr = d.courses.reduce((s, c) => s + (c.credits || 0), 0);
    const dt = new Date(d.createdAt);
    const exp = expandedDraft === di;
    let courseList = '';
    if (exp && d.courses.length) {
      courseList = '<div class="nx-draft-courses">';
      d.courses.forEach((c, ci) => {
        const bf = c.baseFlag || (() => { const ac = NX.courseForStage(c); return ac ? baseFlag(ac) : 'rx'; })();
        const aFlags = allowedFlags(bf);
        if (!aFlags.includes(c.flag)) { c.flag = aFlags[0]; c.zy = NX.draftRank(c.flag, c.zy); store.set('drafts', savedDrafts); }
        const { locked, flOpts, zyOpts } = NX.draftSelectOptions(c, aFlags);
        const prob = NX.draftCourseProbHtml(c);
        courseList += '<div class="nx-draft-row">' +
          '<span class="nx-jumpable nx-draft-cname" data-code="' + esc(c.code) + '" data-seq="' + esc(c.seq || '0') + '" data-teacher="' + esc(c.teacher || '') + '" data-time="' + esc(c.time || '') + '" title="点击按课号搜索此课程">' + esc(c.name) + '</span>' +
          '<span class="nx-stage-info">' + c.credits + '学分</span>' +
          NX.stageStatusBadgeHtml(NX.stageStatusOf(c)) +
          prob +
          '<select class="nx-draft-flag nx-zy-select"' + locked + ' data-di="' + di + '" data-ci="' + ci + '">' + flOpts + '</select>' +
          '<select class="nx-draft-zy nx-zy-select"' + locked + ' data-di="' + di + '" data-ci="' + ci + '" title="草稿方案志愿" aria-label="草稿方案志愿">' + zyOpts + '</select>' +
          '<button class="nx-draft-crm nx-stage-rm" data-di="' + di + '" data-ci="' + ci + '" title="从草稿移除">✕</button>' +
          NX.volunteerControlsHtml(NX.getCourse(c.code, c.seq)) + '</div>';
      });
      courseList += '</div>';
    }
    const expIcon = exp ? '▾' : '▸';
    return '<div class="nx-draft-card"><div class="nx-draft-head"><span class="nx-draft-name" style="cursor:pointer" data-toggle="' + di + '">' + expIcon + ' ' + esc(d.name) + '</span><span class="nx-draft-info">' + d.courses.length + ' 门 · ' + cr + ' 学分 · ' + (dt.getMonth() + 1) + '/' + dt.getDate() + '</span></div><div class="nx-draft-acts"><button class="nx-draft-view" data-idx="' + di + '">预览 &amp; 修改</button><button class="nx-draft-go" data-idx="' + di + '">提交选课</button><button class="nx-draft-export" data-idx="' + di + '">导出 JSON</button><button class="nx-draft-del" data-idx="' + di + '">删除</button></div>' + courseList + '</div>';
  }).join('');
  el.querySelectorAll('[data-toggle]').forEach(span => {
    span.onclick = () => {
      const idx = parseInt(span.dataset.toggle);
      state.expandedDraft = expandedDraft === idx ? -1 : idx;
      NX.renderDrafts();
    };
  });
  // 草稿课名点击 → 课号注入搜索栏并按课号精确搜索（OneTHU jumpTo 语义）
  el.querySelectorAll('.nx-jumpable').forEach(item => {
    item.onclick = ev => { ev.stopPropagation(); NX.jumpToCourse(item.dataset.code, item.dataset.seq, item.dataset.teacher, item.dataset.time); };
  });
  el.querySelectorAll('.nx-draft-flag').forEach(sel => {
    sel.onchange = () => {
      const di = parseInt(sel.dataset.di), ci = parseInt(sel.dataset.ci);
      const item = savedDrafts[di].courses[ci];
      item.flag = sel.value;
      item.zy = NX.draftRank(sel.value, item.zy);
      store.set('drafts', savedDrafts);
      NX.renderDrafts();
      if (state.previewMode === 'draft' && state.previewDraftIdx === di) renderPreviewTT(savedDrafts[di].courses, '草稿「' + savedDrafts[di].name + '」预览');
    };
  });
  el.querySelectorAll('.nx-draft-zy').forEach(sel => {
    sel.onchange = () => {
      const di = parseInt(sel.dataset.di), ci = parseInt(sel.dataset.ci);
      savedDrafts[di].courses[ci].zy = NX.ordinaryRank(sel.value);
      store.set('drafts', savedDrafts);
      NX.renderDrafts();
      if (state.previewMode === 'draft' && state.previewDraftIdx === di) renderPreviewTT(savedDrafts[di].courses, '草稿「' + savedDrafts[di].name + '」预览');
    };
  });
  el.querySelectorAll('.nx-draft-crm').forEach(btn => {
    btn.onclick = () => {
      const di = parseInt(btn.dataset.di), ci = parseInt(btn.dataset.ci);
      const name = savedDrafts[di].courses[ci].name;
      if (!confirm('从草稿移除「' + name + '」？')) return;
      savedDrafts[di].courses.splice(ci, 1);
      NX.invalidatePreview();
      store.set('drafts', savedDrafts);
      NX.renderDrafts();
      if (state.previewMode === 'draft' && state.previewDraftIdx === di) renderPreviewTT(savedDrafts[di].courses, '草稿「' + savedDrafts[di].name + '」预览');
    };
  });
  el.querySelectorAll('.nx-draft-view').forEach(btn => {
    btn.onclick = () => {
      const idx = parseInt(btn.dataset.idx);
      const d = savedDrafts[idx];
      if (!d) return;
      const stageCart = state.stageCart;
      const same = stageCart.length === d.courses.length && stageCart.every(s => d.courses.some(c => c.code === s.code && NX.normSeq(c.seq || '0') === NX.normSeq(s.seq || '0')));   // 归一：前导零两套编号（tt-fix2 同族）
      if (stageCart.length && !same && !confirm('暂存区已有 ' + stageCart.length + ' 门课程，载入草稿「' + d.name + '」将替换它们，继续？')) {
        renderPreviewTT(d.courses, '草稿「' + d.name + '」预览');
        NX.switchRightTab && NX.switchRightTab('preview');
        return;
      }
      state.stageCart = d.courses.map(c => ({ ...c, seq: c.seq || '0', ...NX.draftChoice({ ...c, flag: c.flag || 'bx' }) }));
      store.set('stageCart', state.stageCart);
      NX.invalidatePreview();
      state.previewDraftIdx = -1;
      NX.renderStageCart();
      NX.filterCourses();
      renderPreviewTT(state.stageCart, '暂存区预览');
      NX.switchRightTab && NX.switchRightTab('preview');
      NX.showXkResult({ ok: true, msg: '草稿「' + d.name + '」已载入暂存区，可直接修改' });
    };
  });
  el.querySelectorAll('.nx-draft-go').forEach(btn => {
    btn.onclick = () => {
      const d = savedDrafts[parseInt(btn.dataset.idx)];
      if (!d) return;
      promoteDraft(d);   // 确认由 promoteDraft 内差量明细+终确认两级弹窗承担
    };
  });
  el.querySelectorAll('.nx-draft-del').forEach(btn => {
    btn.onclick = () => deleteDraft(parseInt(btn.dataset.idx));
  });
  el.querySelectorAll('.nx-draft-export').forEach(btn => {
    btn.onclick = () => {
      const d = savedDrafts[parseInt(btn.dataset.idx)];
      if (d) exportDraft(d);
    };
  });
  NX.scheduleProbBackfill();
  };

// ─── Course Detail Modal ──────────────────────────────────────

NX.refreshCourseModalVolunteer = function () {
  const el = NX.state.$('nextthuxk-modal-volunteer');
  if (el?.dataset.code) el.innerHTML = NX.volunteerControlsHtml(NX.getCourse(el.dataset.code, el.dataset.seq));
};

NX.showCourseModal = async function (code, teacherId, seq) {
  const { esc, state, fetchCourseDetail } = NX;
  const $ = state.$;
  const mask = $('nextthuxk-modal');
  const title = $('nextthuxk-modal-title');
  const body = $('nextthuxk-modal-body');
  const volunteer = $('nextthuxk-modal-volunteer');
  const c = state.allCourses.find(x => x.code === code);
  volunteer.dataset.code = code;
  volunteer.dataset.seq = seq || '0';
  NX.refreshCourseModalVolunteer();
  title.textContent = c ? c.name + '（' + code + '）' : code;
  body.innerHTML = '<div class="nx-modal-loading"><span class="nx-spin"></span> 正在加载课程简介…</div>';
  mask.classList.add('show');
  // 【教评#31冻结】弹窗教师分布条整块（保留 ratingHtml 变量声明——下方模板引用它）
  let ratingHtml = '';
//   // try {
//     const rows = await NX.fetchRatings(code).catch(() => null);
//     if (rows === null) {
//       ratingHtml = '<div style="font-size:11px;color:#b42332;padding:0 0 8px">官方教评获取失败（教务会话或网络），稍后重试</div>';
//     } else if (rows.length === 0) {
//       const uncovered = !NX.isRatingCovered(code);
//       ratingHtml = '<div style="font-size:11px;color:var(--nx-ink-soft);padding:0 0 8px">' + (uncovered ? '外校课程不在本校教评范围' : '该课暂无官方教评数据') + '</div>';
//     } else {
//       ratingHtml = '<div style="border-bottom:1px solid var(--nx-line);padding:0 0 12px;margin-bottom:4px">'
//         + '<div style="font-size:13px;font-weight:600;margin:0 0 8px">官方教评 · 选课学生推荐度（1-7 分）</div>'
//         + rows.map(r => {
//           const color = r.average >= 6 ? '#137347' : r.average >= 5 ? '#9a5b08' : '#b42332';
//           const bar = r.distribution.map((v, i) => v > 0
//             ? '<div title="' + (i + 1) + '分：' + v + '人" style="width:' + (v / Math.max(1, r.total) * 100).toFixed(2) + '%;height:8px;background:' + (i >= 5 ? '#137347' : i >= 3 ? '#9a5b08' : '#b42332') + ';opacity:' + (i >= 5 ? '.85' : i >= 3 ? '.75' : '.65') + '"></div>'
//             : '').join('');
//           return '<div style="margin-bottom:8px">'
//             + '<div style="display:flex;align-items:baseline;gap:8px;font-size:12px">'
//             + '<span style="font-weight:600">' + NX.esc(r.teacher || '（未署名教师）') + '</span>'
//             + '<span style="color:' + color + ';font-weight:700">' + r.average.toFixed(2) + ' / 7</span>'
//             + '<span style="color:var(--nx-ink-soft)">' + r.total + ' 人评分 · 高分率 ' + (r.highRatio * 100).toFixed(0) + '%</span></div>'
//             + '<div style="display:flex;height:8px;border-radius:4px;overflow:hidden;margin-top:4px;background:var(--nx-line)">' + bar + '</div></div>';
//         }).join('')
//         + '<div style="font-size:11px;color:var(--nx-ink-soft);margin-top:4px">数据来自教务 xgpg 学生评教；绿=6/7 分，黄=4/5 分，红=1-3 分</div></div>';
//     }
//   } catch (e) {}
  const fields = await fetchCourseDetail(teacherId, code);
  if (!fields || !Object.keys(fields).length) {
    body.innerHTML = ratingHtml + '<div class="nx-modal-loading">暂无课程简介信息</div>';
    return;
  }
  const order = ['课程编号','课程名称','总学时数','总学分','课程内容简介','Course Description','考核安排','联系人','教材及参考书','上课教师','选课指导语','先修要求','教师教学特色','Office Hour','成绩评定标准','参考书'];
  let html = ratingHtml;
  for (const key of order) {
    if (fields[key] && fields[key].length > 0) {
      html += '<div class="nx-modal-row"><div class="nx-modal-label">' + esc(key) + '</div><div class="nx-modal-val">' + esc(fields[key]) + '</div></div>';
    }
  }
  for (const [k, v] of Object.entries(fields)) {
    if (!order.includes(k) && v && v.length > 0) {
      html += '<div class="nx-modal-row"><div class="nx-modal-label">' + esc(k) + '</div><div class="nx-modal-val">' + esc(v) + '</div></div>';
    }
  }
  body.innerHTML = html || '<div class="nx-modal-loading">暂无信息</div>';
};

// ─── Plan Coverage ────────────────────────────────────────────

NX.checkPlanCoverage = function () {
  const { state } = NX;
  const { allCourses, stageCart, savedDrafts, planData } = state;
  const codes = new Set();
  const detail = {};
  const collect = (list) => list.forEach(c => {
    codes.add(c.code);
    if (!detail[c.code]) detail[c.code] = c;
  });
  collect(allCourses.filter(c => c.selected));
  collect(stageCart);
  savedDrafts.forEach(d => collect(d.courses));
  // 行解析：池内行优先，暂存/草稿自带行兜底（暂存项可能不在 allCourses）。
  // 此前本地弱判据只查 department/attr——学生已选体育课但搜索行属性稀疏
  // （attr/department 空）时 hasSports 恒 false → 体育必修 0/1，而左栏旧渲染
  // 还是 1/1（左旧右新同时上屏，用户实录）。统一走 NX.isSportsCourse 判据
  // （排除表+attr/typeLabel/typeCode+院系），暂存/草稿自带 flag=ty 也认。
  const rowOf = (code) => allCourses.find(x => x.code === code) || detail[code] || null;
  const isSports = (code) => {
    const c = rowOf(code);
    if (!c) return false;
    if ((c.flag || '') === 'ty') return true;
    return NX.isSportsCourse(c);
  };
  const hasSports = [...codes].some(isSports) || stageCart.some(c => isSports(c.code));
  const isSecondLang = (code) => { const c = rowOf(code); return !!c && ((c.name || '').includes('第二外国语') || (c.name || '').includes('二外')); };
  const hasSecondLang = [...codes].some(isSecondLang) || stageCart.some(c => isSecondLang(c.code));
  const isAdvEnglish = (code) => { const c = rowOf(code); return !!c && ((c.name || '').includes('进阶读写') || (c.name || '').includes('进阶')); };
  const hasAdvEnglish = [...codes].some(isAdvEnglish) || stageCart.some(c => isAdvEnglish(c.code));
  const isBasicEnglish = (code) => { const c = rowOf(code); return !!c && ((c.name || '').includes('阅读写作') || (c.name || '').includes('听说交流')); };

  return planData.map(p => {
    let covered = codes.has(p.code);
    let coveredBy = covered && detail[p.code] ? (detail[p.code].teacher || detail[p.code].name) : '';
    if (!covered && (p.attr === '体育' || p.name.includes('体育') || (p.group || '').includes('体育'))) {
      if (hasSports) { covered = true; coveredBy = '(已有体育课)'; }
    }
    if (!covered && /英语\(3\)/.test(p.name)) {
      if (hasAdvEnglish) { covered = true; coveredBy = '(英语进阶读写)'; }
      else if (hasSecondLang) { covered = true; coveredBy = '(第二外国语替代)'; }
    }
    if (!covered && /英语\([12]\)/.test(p.name)) {
      if ([...codes].some(code => isBasicEnglish(code)) || stageCart.some(c => isBasicEnglish(c.code))) { covered = true; coveredBy = '(英语阅读写作/听说交流)'; }
    }
    return { ...p, covered, coveredBy };
  });
};

NX.renderPlanView = function (searchQuery) {
  const { esc, state } = NX;
  const $ = state.$;
  const el = $('nextthuxk-list');
  const { planData } = state;
  if (!planData.length) { el.innerHTML = '<div class="nx-empty">暂无培养方案数据</div>'; return; }
  const coverage = NX.checkPlanCoverage();
  const pf = state._planFilter || 'all';
  const todoCnt = coverage.filter(p => !p.covered).length;
  const reqCnt = coverage.filter(p => (p.attr || '').includes('必') || (p.group || '').includes('必')).length;
  const covCnt = coverage.filter(p => p.covered).length;

  let filtered = coverage;
  if (pf === 'todo') filtered = filtered.filter(p => !p.covered);
  else if (pf === 'req') filtered = filtered.filter(p => (p.attr || '').includes('必') || (p.group || '').includes('必'));
  else if (pf === 'covered') filtered = filtered.filter(p => p.covered);
  if (searchQuery) {
    filtered = filtered.filter(p => p.name.toLowerCase().includes(searchQuery) || p.code.includes(searchQuery) || (p.attr || '').includes(searchQuery));
  }
  const groups = {};
  filtered.forEach(p => { const g = p.group || p.attr || '其他'; if (!groups[g]) groups[g] = []; groups[g].push(p); });
  const totalCr = coverage.reduce((s, c) => s + c.credits, 0);
  const coveredCr = coverage.filter(c => c.covered).reduce((s, c) => s + c.credits, 0);
  const pct = totalCr ? Math.min(100, Math.round((coveredCr / totalCr) * 100)) : 0;

  let html = '<div class="nx-plan-hero">' +
    '<div class="nx-plan-hero-head"><strong>培养方案进度：' + covCnt + '/' + coverage.length + '门 · ' + coveredCr + '/' + totalCr + '学分</strong><span class="nx-plan-hero-pct">' + pct + '%</span></div>' +
    '<div class="nx-plan-bar"><div class="nx-plan-bar-fill" style="width:' + pct + '%"></div></div>' +
    '<div class="nx-plan-filters">' +
      '<button type="button" class="nx-plan-fchip' + (pf === 'all' ? ' on' : '') + '" data-pf="all">全部 · ' + coverage.length + '</button>' +
      '<button type="button" class="nx-plan-fchip' + (pf === 'todo' ? ' on' : '') + '" data-pf="todo">待选 · ' + todoCnt + '</button>' +
      '<button type="button" class="nx-plan-fchip' + (pf === 'req' ? ' on' : '') + '" data-pf="req">仅必修 · ' + reqCnt + '</button>' +
      '<button type="button" class="nx-plan-fchip' + (pf === 'covered' ? ' on' : '') + '" data-pf="covered">已覆盖 · ' + covCnt + '</button>' +
    '</div></div>';

  const stagedByCode = new Map();
  (state.stageCart || []).forEach(s => stagedByCode.set(s.code, (stagedByCode.get(s.code) || 0) + 1));
  const selectedByCode = new Map();
  for (const c of state.allCourses) {
    if (!c.selected) continue;
    const sections = selectedByCode.get(c.code) || [];
    sections.push(c);
    selectedByCode.set(c.code, sections);
  }

  for (const [groupName, courses] of Object.entries(groups)) {
    const gTotal = courses.reduce((s, c) => s + c.credits, 0);
    const gCovered = courses.filter(c => c.covered).reduce((s, c) => s + c.credits, 0);
    html += '<div class="nx-plan-group">' +
      '<div class="nx-plan-group-hd"><span>' + esc(groupName) + '</span><span class="nx-plan-group-cr' + (gCovered >= gTotal ? ' is-done' : '') + '">' + gCovered + '/' + gTotal + '学分</span></div>' +
      '<div class="nx-plan-group-list">';
    courses.forEach(p => {
      const stCnt = stagedByCode.get(p.code) || 0;
      const ac = (state.allCourses || []).find(x => x.code === p.code);
      const tb = ac && ac._tbRef && ac._tbRef.count ? '<span class="nx-plan-rate">★ ' + Number(ac._tbRef.avg).toFixed(1) + '(' + ac._tbRef.count + ')</span>' : '';
      const selectedSections = selectedByCode.get(p.code) || [];
      const volunteer = selectedSections.map(c => NX.volunteerControlsHtml(c,
        selectedSections.length > 1 ? '教务 ' + c.seq + '班' + (c.teacher ? ' ' + c.teacher : '') : '教务')).join('');
      html += '<div class="nx-plan-item nx-jumpable" data-code="' + esc(p.code) + '" title="点击按课号查询班次">' +
        '<span class="nx-plan-mark' + (p.covered ? ' is-ok' : ' is-todo') + '">' + (p.covered ? '✓' : '○') + '</span>' +
        '<div class="nx-plan-item-info">' +
          '<div class="nx-plan-item-name">' + esc(p.name) + '</div>' +
          '<div class="nx-plan-item-meta">' +
            '<span class="nx-card-code">' + esc(p.code) + '</span>' +
            (p.attr ? '<span class="nx-tag nx-tag-req">' + esc(p.attr) + '</span>' : '') +
            '<span class="nx-stage-info">' + p.credits + '学分</span>' +
            (p.covered ? '<span class="nx-tag nx-tag-ok">' + esc(p.coveredBy || '已覆盖') + '</span>' : '') +
            (stCnt ? '<span class="nx-tag nx-tag-ele">已暂存 ' + stCnt + ' 班</span>' : '') +
          '</div>' +
          (volunteer ? '<div class="nx-plan-item-meta nx-plan-volunteers">' + volunteer + '</div>' : '') +
        '</div>' +
        '<div class="nx-plan-item-ops">' + tb + '<button type="button" class="nx-stage-btn nx-plan-go-btn">查班次</button></div>' +
      '</div>';
    });
    html += '</div></div>';
  }
  if (!Object.keys(groups).length) {
    html += '<div class="nx-empty">当前筛选下暂无培养方案课程</div>';
  }
  el.innerHTML = html;
  try { NX.renderPlan(state.planData); } catch (e) {}
  el.querySelectorAll('.nx-plan-fchip').forEach(btn => {
    btn.onclick = () => { state._planFilter = btn.dataset.pf; NX.renderPlanView(searchQuery); };
  });
  el.querySelectorAll('.nx-jumpable').forEach(item => {
    item.onclick = () => NX.jumpToCourse(item.dataset.code, '0');
  });
};

NX.renderPlan = function (plan) {
  const { esc, state, checkPlanCoverage } = NX;
  const $ = state.$;
  const el = $('nextthuxk-plan');
  const coverage = checkPlanCoverage();
  const groups = {};
  coverage.forEach(c => { const g = c.group || c.attr || '其他'; if (!groups[g]) groups[g] = []; groups[g].push(c); });
  if (el) {
    el.innerHTML = Object.entries(groups).map(([name, items]) => {
      const cr = items.reduce((s, c) => s + c.credits, 0);
      const cov = items.filter(c => c.covered).reduce((s, c) => s + c.credits, 0);
      return '<div class="nx-plan-card" data-g="' + esc(name) + '" title="点击在培养方案视图查看本组"><div class="nx-plan-num">' + cov + '<small>/' + cr + '学分</small></div><div class="nx-plan-lbl">' + esc(name) + ' (' + items.length + '门)</div></div>';
    }).join('');
    el.querySelectorAll('.nx-plan-card').forEach(card => {
      card.onclick = () => {
        const planChip = state.shadow.querySelector('.nx-chip[data-f="plan"]');
        if (planChip) planChip.click();
      };
    });
  }
  const detail = $('nextthuxk-plan-detail');
  const total = coverage.reduce((s, c) => s + c.credits, 0);
  const totalCov = coverage.filter(c => c.covered).reduce((s, c) => s + c.credits, 0);
  if (detail) detail.textContent = '共 ' + coverage.length + ' 门 · ' + totalCov + '/' + total + ' 学分已覆盖';
  if (NX.updateStudioStats) NX.updateStudioStats();
};

// ─── Filters ──────────────────────────────────────────────────

NX.weekdayFilter = function () {
  const $ = NX.state.$;
  const days = Array.from($('nx-filter-weekdays')?.querySelectorAll?.('input:checked') || [], input => Number(input.value));
  const exclude = $('nx-filter-day-mode')?.value === 'exclude';
  // 教务查询字段只传单个星期，多天或排除条件在返回的课程时间上判定。
  const serverDay = !exclude && days.length === 1 ? String(days[0]) : '';
  return { days, exclude, serverDay };
};

NX.matchesScheduleFilter = function (course, { days, exclude }, period) {
  const slots = NX.parseTimeSlots(course.time).map(({ day, slot }) => ({
    day: '一二三四五六日'.indexOf(day.slice(-1)) + 1,
    period: (Number(slot.split('-')[0]) + 1) / 2,
  }));
  if (!slots.length && days.length) slots.push(...NX.clockRangesOf(course.xkTextNote || course.note, course.time));
  if (!slots.length) return false;
  if (exclude && days.some(day => slots.some(slot => slot.day === day))) return false;
  return slots.some(slot => (!period || slot.period === period) && (exclude || !days.length || days.includes(slot.day)));
};

// ─── 列表过滤 v2（xk-1.5.1 随时查询，OneTHU dev 同款架构）──────────
// 启动绝不整库预爬（原版 320 页目录 + 220 页志愿 ≈ 500+ 请求已删）：
// 搜索一律服务器 kkxxSearch 随时查（GBK+风暴护栏）；已选/我的队列走本地
// 核心池；浏览模式（空关键词）一页一请求翻页，绝不连发。
/** 服务器查询条件指纹（filterCourses 与全量守卫共用——同指纹才允许互相
 *  覆盖搜索结果；#33 实锤：loadAll 112 行全量被同查询的首页搜索降级回 20 行） */
NX.hasSearchCriteria = opts => !!(opts.kch || opts.kcm || opts.department || opts.weekday || opts.section || opts.grade
  || opts.rxklxm || opts.kctsm || opts.onlyAvailable || opts.gradAvail);

NX.isReviewBrowse = function () {
  const { $, shadow } = NX.state;
  return shadow.querySelector('.nx-chip.on')?.dataset.f === 'all'
    && !!($('nx-filter-review-count')?.value || $('nx-filter-review-rating')?.value)
    && !NX.hasSearchCriteria(NX.buildSearchOpts());
};

NX.serverSigOf = function () {
  const state = NX.state, $ = state.$;
  return JSON.stringify([
    ($('nextthuxk-search')?.value || '').trim(), state.SEM, state._browsePage || 1,
    $('nx-filter-tongshi')?.value || '', $('nx-filter-feature')?.value || '',
    $('nx-filter-grade-filter')?.value || '', $('nx-filter-bksrem')?.value || '',
    $('nx-filter-yjsrem')?.value || '', NX.weekdayFilter().serverDay,
    $('nx-filter-period')?.value || '', $('nx-filter-dept')?.value || '', NX.isReviewBrowse(),
  ]);
};

NX.cancelServerSearch = function (invalidate = true) {
  clearTimeout(NX._ssTimer);
  NX._ssTimer = null;
  const state = NX.state;
  const run = state._searchRun;
  state._searchRun = null;
  if (run) {
    run.scope.abort(new DOMException('搜索已取消', 'AbortError'));
    run.scope.dispose();
  }
  state._ssBusy = false;
  state._loadingAll = false;
  state._ssPending = false;
  state._loadAllPending = false;
  state._searchDeferred = false;
  state._jumpCrawling = false;
  if (invalidate) state._serverSig = null;
};
NX.beginSearchRun = function (forceAll = false) {
  NX.cancelServerSearch(false);
  const run = { scope: NX.searchScope({ forceAll }), sig: NX.serverSigOf() };
  NX.state._searchRun = run;
  return run;
};
NX.currentSearchRun = run => NX.state._searchRun === run && NX.serverSigOf() === run.sig;
NX.checkSearchRun = function (run) {
  if (!NX.currentSearchRun(run)) throw new DOMException('搜索已取消', 'AbortError');
  NX.throwIfAborted(run.scope.signal);
};
NX.finishSearchRun = function (run) {
  run.scope.dispose();
  const current = NX.currentSearchRun(run);
  if (NX.state._searchRun !== run) return false;
  NX.state._searchRun = null;
  NX.state._ssBusy = false;
  NX.state._loadingAll = false;
  return current;
};
NX.filterCourses = function () {
  const { state, renderCourses, renderPlanView, lc, esc } = NX;
  const $ = state.$;
  const { allCourses, candidateCourses, activeGroup } = state;
  const rawQ = $('nextthuxk-search').value;
  const q = rawQ.toLowerCase();   // 用户输入不入缓存（中间态多），课程字段才走 lc
  NX.updateSearchClear();
  if (state._searchComposing) return;
  const f = state.shadow.querySelector('.nx-chip.on')?.dataset.f || 'all';
  if (f !== 'favorites') NX.clearFavoriteDetails?.();
  if (f === 'plan') { NX.cancelServerSearch(false); renderPlanView(q); return; }

  // —— 服务端条件指纹：这些变化 = 换一次服务器查询（OneTHU newSearch 语义）。
  //    注意 f（chip）不入指纹：必修/限选/体育/可选/已选/队列全是本地过滤
  //    （教务无对应参数），chip 切换即时生效不重查（v1.5.0 语义）。
  //    conflict/credits/reviews/sort/xknote 同样只本地细化。
  // 换词/换筛选时浏览页码归位（#46 审阅 fast-follow）：只比较除页码外的条件
  // 部分——纯翻页（browseGoto 只动 _browsePage）不触发重置，否则翻页被自己
  // 吃掉；必须在下方 sig 计算前执行，否则存储的 sig 带旧页码会多一次重查
  const _qsig = sg => { try { const a = JSON.parse(sg); a[2] = 1; return JSON.stringify(a); } catch (e) { return sg; } };
  if (state._serverSig && _qsig(NX.serverSigOf()) !== _qsig(state._serverSig)) state._browsePage = 1;
  const serverSig = NX.serverSigOf();
  const sigChanged = serverSig !== state._serverSig;
  if (sigChanged) {
    NX.cancelServerSearch(false);
    state._searchError = '';
    state._searchTotalPages = 0;
    state._searchTotalRows = 0;
    state._searchRows = null;
    state._searchRowsFull = false;
    state._reviewLastPage = 0;
    state._uiPage = 1;
  }
  state._serverSig = serverSig;
  // 必修/限选/体育也是本地池过滤（用户二十二报：v1.5.0 语义——chip 过滤
  // 课程池而非当前搜索行；搜索行是浏览快照，attr 覆盖稀疏，滤完必空）
  const localChip = f === 'favorites' || f === 'selected' || f === 'queue' || f === 'required' || f === 'elective' || f === 'sports';

  let list;
  if (localChip) {
    list = allCourses;
    if (f === 'favorites') {
      list = NX.favoriteCourses();
      NX.loadFavoriteDetails(list);
      if (NX.tbState?.ready) NX.tbAttach(list);
      if (!list.length) {
        renderCourses([]);
        $('nextthuxk-list').innerHTML = state.SEM && state.favoritesSemester === state.SEM
          ? '<div class="nx-empty">本学期还没有收藏。点击课程卡片上的「☆ 收藏」即可添加。</div>'
          : '<div class="nx-empty">收藏尚未加载，请稍候或重新打开工作台。</div>';
        return;
      }
    } else if (f === 'selected') {
      const seen = new Set();
      const candKeys = new Set(candidateCourses.map(c => c.code + '_' + NX.normSeq(c.seq || '0')));
      list = list.filter(c => {
        if (!c.selected && !c.isCandidate && !candKeys.has(c.code + '_' + NX.normSeq(c.seq || '0'))) return false;
        const k = c.code + '_' + (c.seq || '0');
        if (seen.has(k)) return false;
        seen.add(k); return true;
      });
    } else if (f === 'queue') {
      const qKeys = new Set(candidateCourses.map(c => c.code + '_' + (c.seq || '0')));
      list = list.filter(c => qKeys.has(c.code + '_' + (c.seq || '0')));
    }
    // required/elective/sports：list 已是全池，走下面统一 chip 过滤
  } else {
    // 从本地栏目切回来时，查询条件可能相同，但目录还没加载。
    if (!state._searchRows && !state._searchError) {
      if (!state._searchRun && !NX._ssTimer) NX.scheduleServerSearch();
      const listEl = $('nextthuxk-list');
      if (listEl) {
        listEl.innerHTML = '<div class="nx-empty"><span class="nx-spin"></span>&ensp;正在查询教务（服务器精确匹配 · 随时查询模式）…</div>';
        return;
      }
    }
    list = state._searchRows || [];
    // 查询异常显式上屏（不再静默空白）：unknown 页 / 网络失败带原因 + 重试
    if (!list.length && state._searchError) {
      const listEl2 = $('nextthuxk-list');
      if (listEl2) {
        listEl2.innerHTML = '<div class="nx-empty nx-st err">' + esc(state._searchError) + '</div>' +
          '<div style="text-align:center;padding:6px 0 2px"><button type="button" class="nx-stage-btn" id="nx-retry-search">重试</button></div>';
        const rb = listEl2.querySelector('#nx-retry-search');
        if (rb) rb.onclick = () => { state._serverSig = null; NX.filterCourses(); NX.scheduleServerSearch(true); };
        return;
      }
    }
  }
  // 恒全量的只有已选/队列（OneTHU listRows 语义：跳转残留的课号/关键词
  // 绝不能把队列视图清空）；必修/限选/体育池内 q 过滤照常（v1.5.0 同款）
  const noQChip = f === 'selected' || f === 'queue';
  if (q && !noQChip) list = list.filter(c => lc(c.name).includes(q) || c.code.toLowerCase().includes(q) || lc(c.teacher).includes(q));
  if (f === 'available') list = list.filter(c => c.available);
  else if (f === 'required') list = list.filter(c => c.attr === '必修' || c.typeLabel === '必修');
  else if (f === 'elective') list = list.filter(c => c.attr === '限选' || c.typeLabel === '限选');
  else if (f === 'sports') list = list.filter(c => NX.isSportsCourse(c));
  if (activeGroup) list = list.filter(c => (c.group || c.attr) === activeGroup);
  const department = $('nx-filter-dept')?.value;
  if (department && localChip) list = list.filter(c => NX.DEPT_CODES[c.department] === department);
  const cf = $('nx-filter-credits')?.value;
  if (cf) {
    if (cf === '5+') list = list.filter(c => c.credits >= 5);
    else list = list.filter(c => c.credits === parseInt(cf));
  }
  const weekdays = NX.weekdayFilter();
  const period = Number($('nx-filter-period')?.value || 0);
  if (weekdays.days.length || period) list = list.filter(c => NX.matchesScheduleFilter(c, weekdays, period));
  const cf2 = $('nx-filter-conflict')?.value;
  if (cf2) {
    list = list.filter(c => {
      const conflicts = NX.findPreviewConflicts(c);
      return cf2 === 'noconflict' ? conflicts.length === 0 : conflicts.length > 0;
    });
  }
  const tsVal = $('nx-filter-tongshi')?.value;
  if (tsVal) {
    list = list.filter(c => NX.tongshiGroupLabels(c.tongshiGroup).includes(NX.TONGSHI_GROUPS[tsVal]));
  }
  const featVal = $('nx-filter-feature')?.value;
  if (featVal) list = list.filter(c => (c.courseFeature || '').includes(featVal));
  const gradeVal = $('nx-filter-grade-filter')?.value;
  if (gradeVal) list = list.filter(c => (c.grade || '').includes(gradeVal));
  const bksVal = $('nx-filter-bksrem')?.value;
  if (bksVal === '>0') list = list.filter(c => (c.remaining || 0) > 0);
  const yjsVal = $('nx-filter-yjsrem')?.value;
  if (yjsVal === '>0') list = list.filter(c => (c.gradRemaining || 0) > 0);
  const xkNote = ($('nx-filter-xknote')?.value || '').trim().toLowerCase();
  if (xkNote) list = list.filter(c => lc(c.xkTextNote).includes(xkNote));
  // ─── 社区评价筛选（thubook）───
  const minReviews = Number($('nx-filter-review-count')?.value || 0);
  const rating = $('nx-filter-review-rating')?.value;
  if (minReviews || rating) {
    if (!NX.tbState.ready) {
      const el = $('nextthuxk-list');
      if (NX.tbState.failed) {
        el.innerHTML = '<div class="nx-empty">社区点评数据加载失败 <button type="button" class="nx-stage-btn">重试</button></div>';
        el.querySelector('button').onclick = () => { NX.tbEnsureIndex(); NX.filterCourses(); };
      } else {
        el.innerHTML = '<div class="nx-empty">正在加载社区点评…</div>';
        NX.tbEnsureIndex();
      }
      return;
    }
    list = list.filter(({ _tbRef: review }) => {
      if (!review || !(review.count >= Math.max(1, minReviews))) return false;
      if (!rating) return true;
      if (!Number.isFinite(review.avg) || review.avg <= 0) return false;
      return rating === 'low' ? review.avg <= 3 : review.avg >= Number(rating);
    });
  }
  // ─── 排序（复制数组，绝不动 allCourses 本体顺序）───
  const sortBy = $('nx-sort-by')?.value;
  if (sortBy && list.length > 1) {
    list = list.slice().sort((a, b) => {
      const ta = a._tbRef && a._tbRef.count ? a._tbRef : null;
      const tb = b._tbRef && b._tbRef.count ? b._tbRef : null;
      const av = ta ? ta.avg : null, bv = tb ? tb.avg : null;   // 无点评恒排末尾
      const ca = ta ? ta.count : -1, cb = tb ? tb.count : -1;
      if (sortBy === 'rate_desc') return bv == null ? -1 : av == null ? 1 : (bv - av) || (cb - ca);
      if (sortBy === 'rate_asc') return bv == null ? 1 : av == null ? -1 : (av - bv) || (ca - cb);
      if (sortBy === 'cnt_desc') return cb - ca;
      return 0;
    });
  }
  // —— 分页（OneTHU 教务同款）：浏览模式 = 服务端翻页（一页一请求）；
  //    搜索模式 = 本地翻页（已加载池在手，翻页零请求），总页数/总数用
  //    服务端真值，未加载尾部页有不完整提示条 + 加载全部入口。
  const so = NX.buildSearchOpts();
  const reviewBrowse = NX.isReviewBrowse();
  const searchMode = !localChip && (reviewBrowse || NX.hasSearchCriteria(so));
  let show = list;
  if (searchMode) {
    // 页码钳到筛选后实际页数（本地筛掉行后第N页可能越界出空页）
    const totalPages = state._searchTotalPages || Math.max(1, Math.ceil(list.length / NX.PAGE_SIZE));
    const page = Math.min(Math.max(1, state._uiPage || 1), Math.max(1, Math.ceil(list.length / NX.PAGE_SIZE)));
    state._uiPage = page;
    show = list.slice((page - 1) * NX.PAGE_SIZE, page * NX.PAGE_SIZE);
  }
  renderCourses(show);
  if (reviewBrowse) state._reviewMatchCount = list.length;
  const filteredLocally = weekdays.days.length > 0 || Boolean(minReviews || rating);
  NX.renderListFooter({ localChip, searchMode, list, show, filteredLocally, reviewBrowse });
  if (reviewBrowse && state._reviewLastPage === 1 && !list.length && state._browseHasMore && !state._searchError && !state._loadingAll && !state._ssBusy
      && $('nextthuxk-dashboard').classList.contains('active')) {
    void NX.loadMoreReviewPages();
  }
};

NX.PAGE_SIZE = 20;   // OneTHU 同款每页条数

// 空关键词的点评筛选按目录顺序读取，找到下一批匹配后停下，供用户继续浏览。
NX.loadMoreReviewPages = async function () {
  const { state } = NX;
  if (!NX.isReviewBrowse() || !state._reviewLastPage || !state._browseHasMore || state._loadingAll || state._ssBusy) return;
  const run = NX.beginSearchRun(true);
  state._loadingAll = true;
  state._searchError = '';
  const key = c => c.code + '_' + NX.normSeq(c.seq || '0');
  const seen = new Set(state._searchRows.map(key));
  try {
    NX.filterCourses();
    const lastPage = state._reviewLastPage + 3;
    while (state._browseHasMore && state._reviewLastPage < lastPage) {
      const page = state._reviewLastPage + 1;
      const res = await NX.serverSearch({ ...NX.buildSearchOpts(), page, signal: run.scope.signal, deadline: run.scope.deadline });
      NX.checkSearchRun(run);
      if (res.pageKind === 'unknown') throw new Error(res.htmlHead || '教务未返回课程');
      const rows = (res.rows || []).filter(c => {
        const k = key(c);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      if (!rows.length && (res.rows?.length || page <= (res.totalPages || state._searchTotalPages))) {
        throw new Error('教务未返回新的目录页，请重试');
      }
      const selected = new Set(state.allCourses.filter(c => c.selected).map(key));
      const candidates = new Set(state.candidateCourses.map(key));
      for (const c of rows) {
        const k = key(c);
        c.selected = selected.has(k);
        c.isCandidate = candidates.has(k);
      }
      if (NX.mergeServerRows(rows)) NX.rebuildCourseMap();
      state._searchRows.push(...rows);
      state._reviewLastPage = page;
      state._searchTotalPages = res.totalPages || state._searchTotalPages;
      state._browseHasMore = rows.length > 0 && (!state._searchTotalPages || page < state._searchTotalPages);
      const before = state._reviewMatchCount;
      NX.filterCourses();
      if (state._reviewMatchCount > before) {
        state._uiPage = Math.floor(before / NX.PAGE_SIZE) + 1;
        break;
      }
    }
  } catch (e) {
    if (NX.currentSearchRun(run) && e.name !== 'AbortError') state._searchError = '查找点评课程失败：' + e.message;
  } finally {
    if (NX.finishSearchRun(run)) NX.filterCourses();
  }
};

// 底部分页条 + 搜索结果捕捉（OneTHU 同款）：第N页/共M页（共K条记录）、
// 上一页/下一页、跳至 GO、数据不完整提示 + 「加载当前关键词全部」。
NX.renderListFooter = function (o) {
  const { state } = NX;
  const $ = state.$;
  const listEl = $('nextthuxk-list');
  if (!listEl || o.localChip || (!o.list.length && !(o.filteredLocally && state._searchRows?.length))) return;
  // 搜索模式翻到未加载的尾部页（OneTHU 同款提示；服务端总页数 > 本地已加载）
  if (o.searchMode && !o.show.length) {
    listEl.innerHTML = o.filteredLocally ? '<div class="nx-empty">已加载的课程中暂无匹配结果</div>'
      : '<div class="nx-empty">此页未加载——点下方「加载当前关键词全部」后可查看</div>';
  }
  if (o.reviewBrowse && state._browseHasMore) {
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'nx-stage-btn';
    more.disabled = !!state._loadingAll;
    more.textContent = state._loadingAll ? '正在查找目录第 ' + (state._reviewLastPage + 1) + ' 页…'
      : state._searchError ? '重试查找后续课程' : '继续查找有点评的课程';
    more.onclick = NX.loadMoreReviewPages;
    listEl.appendChild(more);
  }
  const mkBtn = (label, dis, onclick) => {
    const b = document.createElement('button');
    b.className = 'nx-stage-btn';
    b.textContent = label;
    b.disabled = !!dis;
    b.onclick = onclick;
    return b;
  };
  // 数据不完整提示（OneTHU 同款）：宽泛词只探测了前几页 → 显式补齐入口
  if (!o.reviewBrowse && o.searchMode && state._searchIncomplete && !state._jumpCrawling) {
    const html = '<div class="nx-st" style="display:flex;gap:8px;align-items:center;justify-content:center;flex-wrap:wrap;padding:8px 0 2px;font-size:11px;color:#b8860b">' +
      '数据不完整：已加载 ' + (state._searchRows || []).length + ' 门' +
      (state._searchTotalPages > 0 ? '，教务共 ' + state._searchTotalPages + ' 页' : '') +
      (state._searchTotalRows > 0 ? '（共 ' + state._searchTotalRows + ' 门）' : '') +
      '<button type="button" class="nx-stage-btn nx-loadall" style="margin-left:6px"' + (state._loadingAll ? ' disabled' : '') + '>' +
      (state._loadingAll ? '加载中…' : '加载当前关键词全部') + '</button></div>';
    listEl.insertAdjacentHTML('afterbegin', html);
    const lb = listEl.querySelector('.nx-loadall');
    if (lb) lb.onclick = () => NX.loadAllSearch();
  }
  if (state._searchError) {
    const warn = document.createElement('div');
    warn.className = 'nx-st err';
    warn.style.cssText = 'text-align:center;padding:8px 0 2px;font-size:11px';
    warn.textContent = state._searchError;
    listEl.prepend(warn);
  }
  const pager = document.createElement('div');
  pager.style.cssText = 'display:flex;gap:8px;justify-content:center;align-items:center;padding:10px 0 4px;flex-wrap:wrap';
  const cur = document.createElement('span');
  cur.style.cssText = 'align-self:center;font-size:11px;color:var(--nx-faint)';
  const goInput = document.createElement('input');
  goInput.className = 'nx-inp';
  goInput.style.cssText = 'width:52px;padding:2px 4px;font-size:11px;text-align:center';
  goInput.placeholder = '页码';
  let gotoPage, totalPages, curPage, nextDis;
  if (o.searchMode) {
    // 本地筛选（冲突/学分/文字说明/可选 chip/课组）生效时：显示满足全部
    // 条件的已加载页数+条数（用户三十六报：不再挂关键词 alone 的教务总数）
    const fNow = state.shadow.querySelector('.nx-chip.on')?.dataset.f || 'all';
    const clientFiltered = fNow === 'available' || $('nx-filter-conflict')?.value
      || $('nx-filter-credits')?.value || ($('nx-filter-xknote')?.value || '').trim()
      || state.activeGroup || o.filteredLocally;
    if (clientFiltered) {
      totalPages = Math.max(1, Math.ceil(o.list.length / NX.PAGE_SIZE));
      curPage = Math.min(Math.max(1, state._uiPage || 1), totalPages);
      gotoPage = n => { state._uiPage = Math.min(n, totalPages); NX.filterCourses(); };
      nextDis = curPage >= totalPages;
      cur.textContent = '第 ' + curPage + ' 页 / 共 ' + totalPages + ' 页（当前条件 ' + o.list.length + ' 条）';
      if (o.reviewBrowse) cur.textContent += ' · 已查目录 ' + state._reviewLastPage
        + (state._searchTotalPages ? '/' + state._searchTotalPages : '') + ' 页';
    } else {
      totalPages = state._searchTotalPages || Math.max(1, Math.ceil(o.list.length / NX.PAGE_SIZE));
      curPage = Math.min(Math.max(1, state._uiPage || 1), totalPages);
      gotoPage = n => { state._uiPage = n; NX.loadSearchPageTo(n); NX.filterCourses(); };
      nextDis = curPage >= totalPages;
      cur.textContent = '第 ' + curPage + ' 页 / 共 ' + totalPages + ' 页' +
        (!state._searchIncomplete ? '（' + (state._searchTotalRows > 0 ? state._searchTotalRows + ' 条记录' : o.list.length + ' 门') + '）' : '');
    }
  } else {
    curPage = state._browsePage || 1;
    totalPages = state._searchTotalPages || 0;
    gotoPage = n => NX.browseGoto(n);
    nextDis = !state._browseHasMore && !(totalPages > curPage);
    cur.textContent = '第 ' + curPage + ' 页' +
      (totalPages > 0 ? ' / 共 ' + totalPages + ' 页' : '') +
      (o.filteredLocally ? '（本页 ' + o.list.length + ' 条符合）'
        : state._searchTotalRows > 0 ? '（共 ' + state._searchTotalRows + ' 条记录）' : ' · 随时查询');
  }
  const doJump = () => {
    const n = parseInt(goInput.value, 10);
    goInput.value = '';
    if (!Number.isFinite(n) || n < 1) return;
    gotoPage(n);
  };
  goInput.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); doJump(); } };
  pager.appendChild(mkBtn('‹ 上一页', curPage <= 1, () => gotoPage(curPage - 1)));
  pager.appendChild(cur);
  pager.appendChild(mkBtn('下一页 ›', nextDis, () => gotoPage(curPage + 1)));
  pager.appendChild(goInput);
  pager.appendChild(mkBtn('GO', false, doJump));
  listEl.appendChild(pager);
};

// 搜索模式跳页补载（用户实录：课号查询共 2 页只探第 1 页——storm
// exactCode probeTo=1——下一页把 _uiPage 置 2 后 filterCourses 又钳回已装载
// 页 1，按钮永远「点了没反应」，页码却显示服务端总页数=「显示有误」）。
// 目标页 > 已装载页 → 逐页补拉（单页 serverSearch，code_seq 去重并入），
// 拉完回置目标页再渲染；GO 超界由钳制兜底，forceAll 仍走 loadAllSearch。
NX.loadSearchPageTo = async function (target) {
  const state = NX.state;
  if (state._loadingAll || state._ssBusy) return;
  const loaded = Math.ceil((state._searchRows || []).length / NX.PAGE_SIZE);
  if (!target || target <= loaded) return;
  const cap = state._searchTotalPages || 0;
  const to = cap > 0 ? Math.min(target, cap) : target;
  if (to <= loaded) return;
  const run = NX.beginSearchRun(true);
  state._loadingAll = true;
  let finished = false;
  try {
    const selKeys = new Set(state.allCourses.filter(c => c.selected).map(c => c.code + '_' + NX.normSeq(c.seq || '0')));
    const candKeys = new Set(state.candidateCourses.map(c => c.code + '_' + NX.normSeq(c.seq || '0')));
    for (let p = loaded + 1; p <= to; p++) {
      const res = await NX.serverSearch({ ...NX.buildSearchOpts(), page: p, signal: run.scope.signal, deadline: run.scope.deadline });
      NX.checkSearchRun(run);
      const rows = res.rows || [];
      if (!rows.length) break;
      const seen = new Set((state._searchRows || []).map(c => c.code + '_' + NX.normSeq(c.seq || '0')));
      rows.forEach(r => {
        const k = r.code + '_' + NX.normSeq(r.seq || '0');
        r.selected = selKeys.has(k);
        r.isCandidate = candKeys.has(k);
        if (!seen.has(k)) { seen.add(k); (state._searchRows = state._searchRows || []).push(r); }
      });
      if (NX.mergeServerRows(rows)) NX.rebuildCourseMap();
    }
  } catch (e) {
    if (NX.currentSearchRun(run) && e.name !== 'AbortError') state._searchError = '查询失败：' + e.message;
  } finally { finished = NX.finishSearchRun(run); }
  if (!finished) return;
  state._uiPage = Math.min(to, Math.max(1, Math.ceil((state._searchRows || []).length / NX.PAGE_SIZE)));
  NX.filterCourses();
};

// 「加载全部」（OneTHU loadAllSearch 同款）：forceAll 全量补齐探测页，
// 结果沿用当前关键词的服务端真值，页码/条数刷新。
NX.loadAllSearch = async function () {
  const state = NX.state;
  if (state._loadingAll) return;
  if (state._ssBusy) { state._loadAllPending = true; return; }   // 管线跑动中：排队而非静默丢弃（#32）
  const run = NX.beginSearchRun(true);
  state._loadingAll = true;
  let finished = false;
  state._searchRowsFull = false;
  NX.filterCourses();   // 提示条立即变「加载中…」
  try {
    const opts = NX.buildSearchOpts();
    opts.forceAll = true;
    opts.signal = run.scope.signal;
    opts.deadline = run.scope.deadline;
    const res = await NX.serverSearchStorm(opts);
    NX.checkSearchRun(run);
    const selKeys = new Set(state.allCourses.filter(c => c.selected).map(c => c.code + '_' + NX.normSeq(c.seq || '0')));   // 键归一：已选 '1' vs 搜索行 '01' → #43 标记丢失
    const candKeys = new Set(state.candidateCourses.map(c => c.code + '_' + NX.normSeq(c.seq || '0')));
    (res.rows || []).forEach(r => {
      const k = r.code + '_' + NX.normSeq(r.seq || '0');
      r.selected = selKeys.has(k);
      r.isCandidate = candKeys.has(k);
    });
    state._searchRows = res.rows || [];
    state._searchRowsFull = true;                       // 全量标记（同签名浅层搜索不得降级回写）
    state._searchRowsFullTag = NX.serverSigOf();
    // 同上：补齐页合并进会话池（暂存/详情/选课按钮一致可用）
    if ((res.rows || []).length && NX.mergeServerRows(res.rows)) NX.rebuildCourseMap();
    try { NX.renderStageCart(); } catch (e) {}   // 搜索落池后暂存余量徽章回刷（池行容量/余量刚被新行刷新）
    // #32 定案：补齐后仍 < 服务端总数（翻页请求静默失败等）→ 保留提示可重试，
    // 绝不假装补齐成功（旧版无条件清 flag = 「点了没效果」的误导来源之一）
    const stillIncomplete = !!(res.totalRows && (res.rows || []).length < res.totalRows);
    state._searchIncomplete = stillIncomplete;
    if (stillIncomplete) {
      console.warn(NX.TAG, 'load all: 仍不完整', (res.rows || []).length, '/', res.totalRows,
        '——部分页请求失败，可重试「加载当前关键词全部」');
    }
    if (res.totalPages) state._searchTotalPages = res.totalPages;
    if (res.totalRows) state._searchTotalRows = res.totalRows;
    state._searchError = res.pageKind === 'unknown' ? String(res.htmlHead || '教务暂未返回可识别的课程结果，请重试。') : '';
  } catch (e) {
    if (NX.currentSearchRun(run) && e.name !== 'AbortError') state._searchError = '查询失败：' + e.message;
  } finally { finished = NX.finishSearchRun(run); }
  if (!finished) return;
  state._jumpCrawling = false;
  if (state._searchDeferred) {
    state._searchDeferred = false;
    // 查询未变：全量行就是答案 → 直接渲染+高亮。旧逻辑无条件重跑首页搜索，
    // 把刚补齐的 112 行降级回 20 行，跳转高亮永远丢目标（#33 实锤主路径）
    if (!(state._searchRowsFull && NX.serverSigOf() === state._searchRowsFullTag)) {
      NX.scheduleServerSearch(true);
      return;
    }
  }
  NX.filterCourses();
  NX.highlightJumpTarget();   // 跳转自动补齐路径：补齐后重入高亮（#33）
};

// 浏览模式跳页：置页码 → 作废指纹 → 重新走查询管线（一次一页）
NX.beginInitialBrowse = function () {
  const state = NX.state;
  if (state._initialBrowsePending || state._initialBrowseDone) return;
  state._initialBrowsePending = true;
  state._initialBrowsePromise = new Promise(resolve => { state._initialBrowseResolve = resolve; });
};

NX.finishInitialBrowse = function (ok) {
  const state = NX.state;
  if (!state._initialBrowsePending) return;
  state._initialBrowsePending = false;
  state._initialBrowseDone = !!ok;
  const resolve = state._initialBrowseResolve;
  state._initialBrowseResolve = null;
  if (resolve) resolve(!!ok);
};

NX.waitInitialBrowse = function () {
  const state = NX.state;
  return state._initialBrowsePending ? state._initialBrowsePromise : Promise.resolve(true);
};

NX.browseGoto = function (page) {
  const state = NX.state;
  const totalPages = state._searchTotalPages || 0;
  state._browseRestore = state._browseRestore || {
    page: state._browsePage || 1,
    rows: (state._searchRows || []).slice(),
    totalPages: state._searchTotalPages || 0,
    totalRows: state._searchTotalRows || 0,
    hasMore: state._browseHasMore,
  };
  state._browsePage = Math.max(1, totalPages > 0 ? Math.min(page, totalPages) : page);
  state._serverSig = null;
  NX.filterCourses();
};

// ─── 服务器随时查询调度（OneTHU 同款：输入 500ms 防抖，回车立即查）────
// 查询模式（关键词/服务端筛选非空）→ 风暴护栏版多页探测；浏览模式（全空）
// → 只取当前页 1 个请求。条件改变立即中止旧运行，回填以本次签名为准。
// 课号路由（OneTHU Courses.tsx codeLike 规则，支持 PK/GPK/BW 外校课号）：
// ≥5 位、无中文、含数字、字母数字连字符 → 课号（截「-」前段）；否则课名。
NX.isCodeLike = function (kw) {
  kw = String(kw || '').trim();
  return kw.length >= 5 && !/[\u4e00-\u9fff]/.test(kw) && /\d/.test(kw) && /^[A-Za-z0-9][-A-Za-z0-9]*$/.test(kw);
};
NX.buildSearchOpts = function () {
  const state = NX.state;
  const $ = state.$;
  const rawQ = ($('nextthuxk-search').value || '').trim();
  const f = state.shadow.querySelector('.nx-chip.on')?.dataset.f || 'all';
  const codeLike = NX.isCodeLike(rawQ);
  return {
    interactive: true,
    // 课号注入搜索栏（OneTHU 定稿：课号保持，无自动清词）
    kch: codeLike ? rawQ.split(/[-–]/)[0].trim() : '',
    kcm: codeLike ? '' : rawQ,
    department: $('nx-filter-dept')?.value || '',
    weekday: NX.weekdayFilter().serverDay,
    section: $('nx-filter-period')?.value || '',
    grade: $('nx-filter-grade-filter')?.value || '',
    rxklxm: $('nx-filter-tongshi')?.value || '',
    kctsm: $('nx-filter-feature')?.value || '',
    onlyAvailable: $('nx-filter-bksrem')?.value === '>0' || f === 'available',
    gradAvail: $('nx-filter-yjsrem')?.value === '>0',
  };
};
NX.runServerSearch = async function () {
  const state = NX.state;
  if (state._searchComposing) return;
  if (state._ssBusy) { state._ssPending = true; return; }
  if (state._loadingAll) { state._searchDeferred = true; return; }   // 补齐中：延后重跑，别把全量结果盖回去
  const run = NX.beginSearchRun();
  state._ssBusy = true;
  let finished = false;
  try {
    {
      const opts = NX.buildSearchOpts();
      opts.signal = run.scope.signal;
      opts.deadline = run.scope.deadline;
      const queryMode = NX.hasSearchCriteria(opts);
      const reviewBrowse = NX.isReviewBrowse();
      if (!queryMode) opts.page = reviewBrowse ? 1 : state._browsePage || 1;
      try {
        let res = queryMode ? await NX.serverSearchStorm(opts) : await NX.serverSearch(opts);
        NX.checkSearchRun(run);
        const requestedPage = opts.page || 1;
        const browsePageMismatch = result => !queryMode
          && requestedPage > 1
          && (result.totalPages || 0) > 0
          && requestedPage > result.totalPages;
        state._browseMismatch = false;
        if (browsePageMismatch(res)) {
          console.warn(NX.TAG, 'browse page mismatch:', requestedPage, '/', res.totalPages, 'retry once');
          res = await NX.serverSearch({ ...opts, page: requestedPage });
          NX.checkSearchRun(run);
          if (browsePageMismatch(res)) {
            state._browseMismatch = true;
            throw new Error('browse pagination mismatch: page ' + requestedPage + ' > total ' + res.totalPages);
          }
        }
        if (!queryMode) state._browseRestore = null;
        if (!queryMode && state._initialBrowsePending && res.pageKind !== 'unknown') {
          NX.finishInitialBrowse(res.pageKind === 'ok');
        }
        // 外校课号 p_kch 搜不到（教务课号索引不含 PK/GPK/BW 前缀课号，用户实测：
        // 跳转/搜索框输入 BW3w0008 显示无结果）→ 池里有这门课（已选/暂存/跳转
        // 来源都带课名）→ 自动换课名重搜，卡片/回填链路全恢复
        if (queryMode && opts.kch && !(res.rows || []).length) {
          const poolHit = state.allCourses.find(c => c.name && (c.code === opts.kch || c.code.startsWith(opts.kch)));
          if (poolHit) {
            console.log(NX.TAG, '课号 0 行 → 课名重搜:', opts.kch, '→', poolHit.name);
            const res2 = await NX.serverSearchStorm(Object.assign({}, opts, { kch: '', kcm: poolHit.name }));
            NX.checkSearchRun(run);
            if ((res2.rows || []).length) { res = res2; opts.kcm = poolHit.name; }
          }
        }
        // 搜索结果带核心池标记渲染（选中/候补徽章与按钮状态一致）
        // 键归一：已选 '1' vs 搜索行 '01' → #43 标记丢失（PR #44 合并时回归，再修）
        const selKeys = new Set(state.allCourses.filter(c => c.selected).map(c => c.code + '_' + NX.normSeq(c.seq || '0')));
        const candKeys = new Set(state.candidateCourses.map(c => c.code + '_' + NX.normSeq(c.seq || '0')));
        (res.rows || []).forEach(r => {
          const k = r.code + '_' + NX.normSeq(r.seq || '0');
          r.selected = selKeys.has(k);
          r.isCandidate = candKeys.has(k);
        });
        // 同查询全量已在手（loadAllSearch 刚补齐 112 行）→ 浅层结果不回写：
        // 回写会把全量列表降级回首页 20 行，跳转高亮随之丢目标（#33 实锤）。
        // 全量行是同查询首页结果的超集，池也已含全部行，此处只需保持状态
        const fullAlready = state._searchRowsFull &&
          NX.serverSigOf() === state._searchRowsFullTag;
        if (fullAlready) {
          state._searchIncomplete = false;
          state._searchError = '';
        } else {
          state._searchRows = res.rows || [];
          state._browseHasMore = res.pageKind === 'ok' && (res.rows || []).length > 0;
          if (reviewBrowse) {
            state._reviewLastPage = 1;
            if (res.totalPages === 1) state._browseHasMore = false;
          }
          // 搜索结果合并进会话池（暂存/简介/选课按钮即刻可用——否则 addToStage
          // 的 allCourses.find 落空，搜索卡片点暂存静默无效；code_seq 去重，
          // 池内已有行跳过，已选/队列 chip 按 selected/isCandidate 过滤不受污染）
          if ((res.rows || []).length && NX.mergeServerRows(res.rows)) NX.rebuildCourseMap();
          try { NX.renderStageCart(); } catch (e) {}   // 搜索落池后暂存余量徽章回刷（形策实锤：旧池行容量坏、新行真值被丢）
          state._searchTotalPages = res.totalPages || 0;
          state._searchTotalRows = res.totalRows || 0;
          // 捕捉不完整（OneTHU 同款）：已加载 < 服务端总数 → 尾部页未探测，
          // 分页条出「加载全部」补齐入口
          state._searchIncomplete = queryMode && !!(res.totalRows && (res.rows || []).length < res.totalRows);
          state._searchError = res.pageKind === 'unknown'
            ? String(res.htmlHead || '教务暂未返回可识别的课程结果，请重试。')
            : (res.pageKind === 'empty' ? '' : '');
        }
      } catch (e) {
        if (!NX.currentSearchRun(run) || e.name === 'AbortError') return;
        console.warn(NX.TAG, 'server search scheduled:', e);
        state._searchRows = state._searchRows || [];
        state._browseHasMore = false;
        state._searchError = '查询失败：' + (e && e.message ? e.message : e);
      }
    }
    if (state._browseMismatch && state._browseRestore) {
      const restore = state._browseRestore;
      state._browsePage = restore.page;
      state._searchRows = restore.rows;
      state._searchTotalPages = restore.totalPages;
      state._searchTotalRows = restore.totalRows;
      state._browseHasMore = restore.hasMore;
      state._browseRestore = null;
      state._searchError = '\u6559\u52a1\u8fd4\u56de\u5206\u9875\u5f02\u5e38\uff0c\u5df2\u4fdd\u7559\u539f\u9875\u7801';
      run.sig = NX.serverSigOf();
      state._serverSig = run.sig;
    }
    state._browseMismatch = false;
  } finally {
    finished = NX.finishSearchRun(run);
    if (finished) NX.finishInitialBrowse(false);
  }
  if (!finished) return;
  if (state._ssPending) { state._ssPending = false; NX.runServerSearch(); return; }
  if (state._loadAllPending) { state._loadAllPending = false; NX.loadAllSearch(); return; }   // #32：排队的补齐
  NX.filterCourses();   // sig 未变 → 直接渲染新结果（不再触发查询）
  NX.highlightJumpTarget();
};
// 防抖入口（filterCourses 用）；immediate=true 时跳过防抖立即查（回车/跳转用）
NX.scheduleServerSearch = function (immediate) {
  if (NX.state.shadow.querySelector('.nx-chip.on')?.dataset.f === 'favorites') return;
  clearTimeout(NX._ssTimer);
  if (NX.state._searchComposing) { NX._ssTimer = null; return; }
  NX._ssTimer = setTimeout(() => { NX._ssTimer = null; NX.runServerSearch(); }, immediate ? 0 : 500);
};

/** 跳转目标高亮（OneTHU jumpTo 定稿语义：课号注入搜索栏并保持，
 *  高亮 1.8s 瞬时清除；无自动清词） */
NX.highlightJumpTarget = function () {
  const state = NX.state;
  if (!state._jumpCode) return;
  const $ = state.$;
  const code = state._jumpCode, seq = state._jumpSeq || '0';
  // 目标不在当前结果 → 不消费跳转意图：数据不完整时自动补齐一轮重试（#33）；
  // 补齐后仍无 → 明确提示。绝不高亮同名第一门充数（正是本 bug 的误导根源）。
  // 数据定位（渐进渲染：DOM 只渲到 renderCursor，按索引强制渲到目标条再滚）；
  // 教师仲裁：同课号同课序多教师（课序骗人实锤）→ 定位到对的人
  const list = state.renderList || [];
  const jt = state._jumpTeacher || '';
  const codeSeq = c => String(c.code || '') === String(code) &&
    NX.normSeq(c.seq || '0') === NX.normSeq(seq);   // 键归一：课表块 seq '1' vs 搜索行 '01' → #33 跳转落空
  const tOk = c => !jt || (!!c.teacher &&
    (c.teacher === jt || c.teacher.includes(jt) || jt.includes(c.teacher)));
  const time = state._jumpTime || '';
  const tm2 = s2 => String(s2 || '').replace(/\s+/g, '');
  const timeOk = c => !time || !tm2(c.time) ||
    tm2(c.time).includes(time) || time.includes(tm2(c.time));
  let idx = list.findIndex(c => codeSeq(c) && tOk(c) && timeOk(c));
  if (idx === -1) idx = list.findIndex(c => codeSeq(c) && tOk(c));
  if (idx === -1) idx = list.findIndex(codeSeq);
  try {
    console.log(NX.TAG, '[NX-33] 跳转', code + '_' + seq,
      '师=[' + (state._jumpTeacher || '') + '] 时=[' + (state._jumpTime || '').slice(0, 16) + ']',
      '→', idx >= 0
        ? ('第' + (list[idx].seq || '?') + '课序 师=[' + (list[idx].teacher || '') + '] 时=[' + String(list[idx].time || '').slice(0, 16) + ']')
        : '未命中(列表 ' + list.length + ' 行)');
  } catch (e) {}
  if (idx === -1) {
    // 占位课序（培养方案等课号粒度入口 seq='0'）：列表已是该课全部课序 = 任务
    // 完成，静默收尾（0 课序行多半不存在，别白爬全量+挂 30s 意图）
    if (seq === '0' && list.some(c => String(c.code || '') === String(code))) {
      state._jumpCode = null;
      return;
    }
    // 池里已有该课号多行（概率回填等已爬全量进池）→ 直接用池数据渲染该课号
    // 列表并重入高亮，绕开搜索管道全部竞态（deferred 重跑降级/浅层回写/
    // 中途吞意图——#33 三层实锤全在这条管道上）。搜索栏已是该课号，sig 一致
    // 不会触发重搜；用户之后改词 → sigChanged 正常作废
    const poolRows = (state.allCourses || []).filter(x => x.code === code);
    const poolHit = poolRows.find(x => NX.normSeq(x.seq || '0') === NX.normSeq(seq) && tOk(x)) ||
      poolRows.find(x => NX.normSeq(x.seq || '0') === NX.normSeq(seq));
    if (poolHit && poolRows.length > 1 && !state._jumpPoolTried) {
      state._jumpPoolTried = true;   // 只试一次：重入再 miss 走放弃路径，绝不递归
      try {
        const PS = NX.PAGE_SIZE || 20;
        const poolIdx = poolRows.indexOf(poolHit);
        console.log(NX.TAG, '[NX-33] 跳转 → 池渲染', poolRows.length, '行, 目标在第',
          Math.floor(poolIdx / PS) + 1, '页（本地翻页定位）');
        state._searchRows = poolRows.slice();
        state._searchRowsFull = true;
        state._searchRowsFullTag = NX.serverSigOf();
        state._searchIncomplete = false;
        state._searchError = '';
        state._uiPage = Math.floor(poolIdx / PS) + 1;   // 目标所在页——切片后必含目标
        NX.filterCourses();
        NX.highlightJumpTarget();
      } catch (e) { console.warn(NX.TAG, 'jump pool render:', e); }
      return;
    }
    // 池也没有 → 静默爬全量一轮（用户定案：课号检索页数少，压力小），
    // 不弹提示不闪 banner；爬完仍无（课序真不在教务）才静默放弃
    if (state._searchIncomplete && !state._loadingAll && state._jumpAutoAll) {
      state._jumpAutoAll = false;
      state._jumpCrawling = true;   // 爬取期间压住「数据不完整」banner（静默）
      state._jumpAt = Date.now();
      void NX.loadAllSearch();      // 补齐后 filterCourses → 本函数重入（_jumpCode 仍在）
      return;
    }
    // 爬取中中途重入（volunteer 同步等触发的重渲染）：保留跳转意图等补齐，
    // 30s 过期防陈旧意图串场（实测中途重入曾把 _jumpCode 吃掉，112 行
    // 到位后反而没人高亮——两次「未命中」探针实锤）
    if (state._jumpCrawling && Date.now() - (state._jumpAt || 0) < 30000) return;
    state._jumpCode = null;
    return;
  }
  state._jumpCode = null;
  let guard = 0;
  while (state.renderList === list && state.renderCursor <= idx && guard++ < 300) NX.renderMoreCourses();
  requestAnimationFrame(() => {
    const cards = [...($('nextthuxk-list')?.querySelectorAll('.nx-card') || [])];
    const card = cards.find(c => c.dataset.code === String(code) &&
      NX.normSeq(c.dataset.seq || '0') === NX.normSeq(seq) && tOk({ teacher: c.dataset.teacher || '' })) ||
      cards.find(c => c.dataset.code === String(code) && NX.normSeq(c.dataset.seq || '0') === NX.normSeq(seq));
    if (!card) return;
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.classList.add('nx-jump-target');
    setTimeout(() => card.classList.remove('nx-jump-target'), 1800);
  });
};

NX.updateSearchClear = function () {
  const $ = NX.state.$;
  const btn = $('nextthuxk-search-clear');
  const hasValue = !!$('nextthuxk-search').value.trim();
  btn.classList.toggle('show', hasValue);
};

NX.filterByGroup = function (g) {
  NX.state.activeGroup = g;
  NX.filterCourses();
};
