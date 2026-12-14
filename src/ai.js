// ═══════════════════════════════════════════════════════════════
// NextTHUxk — AI: 协议适配 (Completions / Responses / Anthropic Messages)
//               + 智能/完整 URL 补全模式 + AI 搜索 + 智能排课
// ═══════════════════════════════════════════════════════════════
var NX = NX || {};

// ─── AI 协议定义与 URL 解析（纯函数，可直接单测） ──────────────────

NX.AI_FORMATS = {
  chat_completions: {
    id: 'chat_completions',
    label: 'OpenAI Chat Completions',
    suffix: '/chat/completions',
    originSuffix: '/v1/chat/completions',
    defaultModel: 'gpt-4o-mini',
    placeholderAuto: 'API Base URL（如 https://api.openai.com/v1 或 https://api.deepseek.com）',
    placeholderExact: '完整接口 URL（如 https://.../v1/chat/completions?api-version=...）',
  },
  responses: {
    id: 'responses',
    label: 'OpenAI Responses API',
    suffix: '/responses',
    originSuffix: '/v1/responses',
    defaultModel: 'gpt-4o-mini',
    placeholderAuto: 'API Base URL（如 https://api.openai.com/v1）',
    placeholderExact: '完整接口 URL（如 https://.../v1/responses?api-version=...）',
  },
  anthropic_messages: {
    id: 'anthropic_messages',
    label: 'Anthropic Messages API',
    suffix: '/messages',
    originSuffix: '/v1/messages',
    defaultModel: 'claude-3-7-sonnet-latest',
    placeholderAuto: 'API Base URL（如 https://api.anthropic.com 或反代地址）',
    placeholderExact: '完整接口 URL（如 https://api.anthropic.com/v1/messages）',
  },
};

NX.normAiFormat = function (fmt) {
  const f = String(fmt || '').trim().toLowerCase();
  if (f === 'responses' || f === 'response') return 'responses';
  if (f === 'anthropic_messages' || f === 'anthropic' || f === 'messages') return 'anthropic_messages';
  return 'chat_completions';
};

NX.normAiUrlMode = function (mode) {
  return String(mode || '').trim().toLowerCase() === 'exact' ? 'exact' : 'auto';
};

/**
 * 解析最终请求 URL：
 * - urlMode === 'exact'：原样保留用户输入的完整 URL（含自定义路径与查询参数），不做任何拼接；
 * - urlMode === 'auto' ：按协议智能补全常规后缀（避免重复 /v1 或重复尾段）。
 */
NX.resolveAiEndpoint = function (rawUrl, format, urlMode) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  const fmt = NX.normAiFormat(format);
  const mode = NX.normAiUrlMode(urlMode);
  if (mode === 'exact') return trimmed;

  const base = trimmed.replace(/\/+$/, '');
  let pathname = '';
  let hasQueryOrHash = false;
  try {
    const u = new URL(base);
    pathname = u.pathname.replace(/\/+$/, '');
    hasQueryOrHash = Boolean(u.search || u.hash);
  } catch (e) {
    // 非标准 URL（例如用户正在输入中）按字符串路径保守处理
    const stripped = base.replace(/^[a-z]+:\/\/[^/]+/i, '');
    pathname = stripped.split(/[?#]/)[0].replace(/\/+$/, '');
    hasQueryOrHash = /[?#]/.test(base);
  }
  if (hasQueryOrHash) return trimmed;

  if (fmt === 'chat_completions') {
    if (/\/chat\/completions$/i.test(pathname)) return base;
    if (!pathname) return base + '/v1/chat/completions';
    return base + '/chat/completions';
  }
  if (fmt === 'responses') {
    if (/\/responses$/i.test(pathname)) return base;
    if (!pathname) return base + '/v1/responses';
    return base + '/responses';
  }
  // anthropic_messages
  if (/\/messages$/i.test(pathname)) return base;
  if (!pathname) return base + '/v1/messages';
  if (/\/v\d+(?:alpha|beta)?$/i.test(pathname)) return base + '/messages';
  return base + '/v1/messages';
};

/** 构造三协议通用 fetch 请求参数 */
NX.buildAiRequest = function (opts) {
  const fmt = NX.normAiFormat(opts.format);
  const mode = NX.normAiUrlMode(opts.urlMode);
  const url = NX.resolveAiEndpoint(opts.api, fmt, mode);
  const meta = NX.AI_FORMATS[fmt];
  const model = String(opts.model || '').trim() || meta.defaultModel;
  const token = String(opts.token || '').trim();
  const systemPrompt = String(opts.systemPrompt || '你是选课助手，只返回JSON。');
  const userPrompt = String(opts.userPrompt || '');
  const temperature = typeof opts.temperature === 'number' ? opts.temperature : 0.3;

  if (fmt === 'responses') {
    return {
      url,
      init: {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + token,
        },
        body: JSON.stringify({
          model,
          instructions: systemPrompt,
          input: userPrompt,
          temperature,
        }),
      },
    };
  }

  if (fmt === 'anthropic_messages') {
    return {
      url,
      init: {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': token,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify({
          model,
          max_tokens: 4096,
          temperature,
          system: systemPrompt,
          messages: [{ role: 'user', content: userPrompt }],
        }),
      },
    };
  }

  // chat_completions (default)
  return {
    url,
    init: {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + token,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        temperature,
      }),
    },
  };
};

/** 从三种协议响应中提取文本（含跨代理兜底） */
NX.extractAiText = function (data, format) {
  if (!data || typeof data !== 'object') return '';
  const fmt = NX.normAiFormat(format);

  const fromChat = () => {
    const content = data.choices?.[0]?.message?.content;
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) {
      return content.map(p => (typeof p === 'string' ? p : (p && typeof p.text === 'string' ? p.text : ''))).join('');
    }
    return '';
  };

  const fromResponses = () => {
    if (typeof data.output_text === 'string' && data.output_text.trim()) return data.output_text;
    if (Array.isArray(data.output)) {
      const parts = [];
      for (const item of data.output) {
        if (!item) continue;
        if (typeof item.text === 'string') { parts.push(item.text); continue; }
        if (Array.isArray(item.content)) {
          for (const c of item.content) {
            if (c && typeof c.text === 'string') parts.push(c.text);
          }
        }
      }
      if (parts.length) return parts.join('\n');
    }
    return '';
  };

  const fromAnthropic = () => {
    if (Array.isArray(data.content)) {
      const parts = data.content
        .filter(b => b && (b.type === 'text' || typeof b.text === 'string'))
        .map(b => b.text || '');
      if (parts.length) return parts.join('\n');
    }
    if (typeof data.completion === 'string') return data.completion;
    return '';
  };

  const order = fmt === 'responses'
    ? [fromResponses, fromChat, fromAnthropic]
    : fmt === 'anthropic_messages'
      ? [fromAnthropic, fromChat, fromResponses]
      : [fromChat, fromResponses, fromAnthropic];

  for (const fn of order) {
    const out = fn();
    if (out && out.trim()) return out;
  }
  return '';
};

/** 容错提取模型返回的 JSON 对象（支持 markdown fence 与前后解释文字） */
NX.parseAiJson = function (rawText) {
  const cleaned = String(rawText || '')
    .replace(/```json?\s*/gi, '')
    .replace(/```/g, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch (e) {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error('AI 返回内容不是有效 JSON');
  }
};

/** 从面板控件读取当前 AI 配置 */
NX.readAiConfig = function () {
  const $ = NX.state.$;
  const apiFormat = NX.normAiFormat($('nextthuxk-ai-format')?.value);
  const apiUrlMode = NX.normAiUrlMode($('nextthuxk-ai-url-mode')?.value);
  const meta = NX.AI_FORMATS[apiFormat];
  return {
    api: ($('nextthuxk-api')?.value || '').trim(),
    apiFormat,
    apiUrlMode,
    model: ($('nextthuxk-model')?.value || '').trim() || meta.defaultModel,
    rawModel: ($('nextthuxk-model')?.value || '').trim(),
    token: ($('nextthuxk-token')?.value || '').trim(),
    pref: ($('nextthuxk-pref')?.value || '').trim(),
  };
};

/** 更新 URL 占位提示、模型默认提示与实时最终请求地址预览 */
NX.syncAiConfigUi = function () {
  const $ = NX.state?.$;
  if (!$) return;
  const apiEl = $('nextthuxk-api');
  const fmtEl = $('nextthuxk-ai-format');
  const modeEl = $('nextthuxk-ai-url-mode');
  const modelEl = $('nextthuxk-model');
  const prevEl = $('nextthuxk-ai-url-preview');
  const fmt = NX.normAiFormat(fmtEl?.value);
  const mode = NX.normAiUrlMode(modeEl?.value);
  const meta = NX.AI_FORMATS[fmt];

  if (apiEl) {
    apiEl.placeholder = mode === 'exact' ? meta.placeholderExact : meta.placeholderAuto;
  }
  if (modelEl) {
    modelEl.placeholder = fmt === 'anthropic_messages'
      ? '模型名称（如 claude-3-7-sonnet-latest、claude-sonnet-4-5）'
      : '模型名称（如 gpt-4o-mini、deepseek-chat、gpt-5-mini）';
  }
  if (prevEl) {
    const raw = (apiEl?.value || '').trim();
    if (!raw) {
      prevEl.textContent = mode === 'exact'
        ? '完整地址模式：将按你输入的 URL 原样发送，不自动追加任何路径后缀'
        : '自动补全模式：将按所选协议自动补齐 ' + meta.suffix + '（裸域名自动加 /v1）';
    } else {
      const resolved = NX.resolveAiEndpoint(raw, fmt, mode);
      prevEl.textContent = (mode === 'exact' ? '原样请求：' : '实际请求：') + resolved;
    }
  }
};

/** 统一保存 AI 配置（支持静默自动持久化） */
NX.saveAiConfig = function () {
  if (!NX.store || !NX.state?.$) return;
  const c = NX.readAiConfig();
  NX.store.set('config', {
    api: c.api,
    apiFormat: c.apiFormat,
    apiUrlMode: c.apiUrlMode,
    model: c.rawModel,
    token: c.token,
    pref: c.pref,
  });
};

/** 统一执行三协议 JSON 请求 */
NX.requestAiJson = async function ({ api, apiFormat, apiUrlMode, model, token, systemPrompt, userPrompt, temperature = 0.3 }) {
  const { url, init } = NX.buildAiRequest({
    api,
    format: apiFormat,
    urlMode: apiUrlMode,
    model,
    token,
    systemPrompt,
    userPrompt,
    temperature,
  });
  if (!url) throw new Error('API 地址无效');
  const resp = await fetch(url, init);
  const rawBody = await resp.text();
  if (!resp.ok) {
    let errDetail = '';
    try {
      const errObj = JSON.parse(rawBody);
      errDetail = errObj?.error?.message || errObj?.message || errObj?.detail || '';
    } catch (e) {
      errDetail = rawBody.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    }
    throw new Error('API HTTP ' + resp.status + (errDetail ? '：' + errDetail.slice(0, 160) : ''));
  }
  let data;
  try {
    data = JSON.parse(rawBody);
  } catch (e) {
    throw new Error('API 响应不是合法 JSON（请检查协议格式与接口路径）');
  }
  const content = NX.extractAiText(data, apiFormat);
  if (!content) throw new Error('API 返回内容为空（请检查协议格式是否与接口匹配）');
  return NX.parseAiJson(content);
};

// ─── AI 数据接口（xk-1.5.1 随时查询模式适配）──────────────────
// 统一课程 JSON：带全量新字段（志愿统计/余量/类型/候补/暂存/外校说明列），
// aiSearch 与 callAI 共用——「选课 json 提供」的单一真相。
NX.aiCourseJson = function (c) {
  const staged = (NX.state.stageCart || []).some(s => s.code === c.code && NX.normSeq(s.seq || '0') === NX.normSeq(c.seq || '0'));
  return {
    name: c.name, code: c.code, seq: c.seq || '0', credits: c.credits,
    teacher: c.teacher || '', department: c.department || '',
    time: c.time || '', attr: c.attr || '', typeLabel: c.typeLabel || '',
    remaining: c.remaining, capacity: c.capacity, available: !!c.available,
    selected: !!c.selected, isCandidate: !!c.isCandidate, staged,
    zy: NX.officialRank(c),
    tongshiGroup: c.tongshiGroup || undefined, courseFeature: c.courseFeature || undefined, grade: c.grade || undefined,
    note: c.xkTextNote || c.note || '',
    vol: (c.volCapacity !== undefined || c.volApplied !== undefined) ? {
      capacity: c.volCapacity, applied: c.volApplied,
      required: c.volRequired || '', elective: c.volElective || '', optional: c.volOptional || '', sports: c.volSports || '',
    } : undefined,
    reviewAvg: (c._tbRef && c._tbRef.count) ? c._tbRef.avg : undefined,
    reviewCount: (c._tbRef && c._tbRef.count) || undefined,
    latestReview: c._tbSnip ? String(c._tbSnip).slice(0, 60) : undefined,
  };
};

// 预览占用：大节 + 钟点（外校课说明列 join 借用）+ 自定义占用
NX.aiOccupied = function (previewCourses) {
  const out = [];
  let curName = '';
  const push = (day, slot, name) => {
    const k = day + ' ' + slot;
    if (!out.find(s => s.key === k)) out.push({ key: k, day, slot, name: name || curName });
  };
  (previewCourses || []).forEach(c => {
    curName = c.name || c.code;
    NX.parseTimeSlots(c.time || '').forEach(({ day, slot }) => push(day, slot, c.name));
    const wd = '一二三四五六日';
    const hhmm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
    NX.clockRangesOf(c.note || c.xkTextNote || '', c.time || '').forEach(cr =>
      push('周' + (wd[cr.day - 1] || cr.day), hhmm(cr.begin) + '-' + hhmm(cr.end), c.name));
  });
  (NX.state.manualEvents || []).forEach(e => {
    curName = e.name;
    const dayN = Number(e.day) || 1;
    const day = '周' + '一二三四五六日'[dayN - 1];
    NX.parseTimeSlots(e.time || '').forEach(({ day: d2, slot }) => push(d2 || day, slot, e.name));
    if (e.begin && e.end) push(day, e.begin + '-' + e.end, e.name);
  });
  return out;
};

NX.aiSearch = async function () {
  const { esc, state, baseFlag, findPreviewConflicts, addToStage } = NX;
  const $ = state.$;
  const cfg = NX.readAiConfig();
  const prompt = $('nextthuxk-ai-search-prompt')?.value?.trim() || '';
  const st = $('nextthuxk-ai-search-st');
  const results = $('nextthuxk-ai-search-results');
  const btn = $('nextthuxk-ai-search');

  if (!cfg.api || !cfg.token) { st.className = 'nx-st err'; st.textContent = '请先填写 API URL 和 Token'; return; }
  if (!prompt) { st.className = 'nx-st err'; st.textContent = '请输入搜索描述'; return; }

  NX.saveAiConfig();
  st.className = 'nx-st';
  st.innerHTML = '<span class="nx-spin"></span> AI 正在搜索（' + esc(NX.AI_FORMATS[cfg.apiFormat].label) + '）…';
  btn.disabled = true;
  results.innerHTML = '';

  try {
    const { allCourses, stageCart, savedDrafts, previewMode, previewDraftIdx } = state;
    const q = $('nextthuxk-search').value.toLowerCase();
    const f = state.shadow.querySelector('.nx-chip.on')?.dataset.f || 'all';
    const so = NX.buildSearchOpts();
    const searchMode = !!(so.kch || so.kcm || so.weekday || so.section || so.grade || so.rxklxm || so.kctsm || so.onlyAvailable || so.gradAvail);
    let filtered = (searchMode && state._searchRows && state._searchRows.length) ? [...state._searchRows] : [...allCourses];
    if (q) filtered = filtered.filter(c => c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q) || (c.teacher || '').toLowerCase().includes(q));
    if (f === 'available') filtered = filtered.filter(c => c.available);
    else if (f === 'required') filtered = filtered.filter(c => c.attr === '必修');
    else if (f === 'elective') filtered = filtered.filter(c => c.attr === '限选');
    else if (f === 'sports') filtered = filtered.filter(c => NX.isSportsCourse(c));
    {
      const seen = new Set();
      filtered = filtered.filter(c => {
        const k = c.code + '_' + NX.normSeq(c.seq || '0');
        if (seen.has(k)) return false;
        seen.add(k); return true;
      });
    }

    let previewCourses = [];
    let previewLabel = '无';
    if (previewMode === 'selected') {
      previewCourses = NX.getPreviewCourses();
      previewLabel = '当前已选';
    } else if (previewMode === 'stage') {
      previewCourses = NX.previewJoinRows(stageCart); previewLabel = '暂存区';
    } else if (previewMode === 'draft' && previewDraftIdx >= 0 && savedDrafts[previewDraftIdx]) {
      previewCourses = savedDrafts[previewDraftIdx].courses; previewLabel = '草稿「' + savedDrafts[previewDraftIdx].name + '」';
    }

    const occupiedSlots = NX.aiOccupied(previewCourses);

    const courseList = filtered.map(c => {
      const conflicts = findPreviewConflicts(c);
      return Object.assign(NX.aiCourseJson(c), {
        conflict: conflicts.length > 0,
        conflictWith: conflicts.map(cf => cf.name).join(', '),
      });
    });

    const apiPrompt = '你是清华大学选课AI助手。学生想在已筛选的课程中找课。\n\n' +
      '## 当前预览课表：' + previewLabel + '（' + previewCourses.length + '门）\n' +
      '已占用时间：' + (occupiedSlots.length ? occupiedSlots.map(s => s.key + '(' + s.name + ')').join('、') : '无') + '\n\n' +
      '## 候选课程（共' + courseList.length + '门，已按用户条件筛选）\n' +
      JSON.stringify(courseList.slice(0, 200)) + '\n\n' +
      '## 社区评价参考（THU选课社区）\n' +
      'reviewAvg=社区均分(1-5)，reviewCount=点评数，latestReview=最新点评节选（含考核方式/给分）。点评多且分高的课通常授课体验与给分更好，同等匹配度下优先推荐；评分明显偏低的课需在 reason 中提示。\n\n' +
      '## 学生需求\n' + prompt + '\n\n' +
      '## 学生偏好\n' + (cfg.pref || '无特殊偏好') + '\n\n' +
      '请从候选课程中推荐最匹配学生需求的课程。优先推荐不与预览课表冲突的课。如需推荐冲突课程请明确说明。\n\n' +
      '返回纯JSON（不要markdown代码块），格式：\n' +
      '{"recommendations":[{"code":"课程号","seq":"课序号","name":"课名","reason":"推荐理由（一句话）","conflict":false,"conflictWith":""}],"summary":"总体建议"}\n\n' +
      'conflict为true表示该课与预览课表时间冲突。最多推荐10门。';

    const result = await NX.requestAiJson({
      api: cfg.api,
      apiFormat: cfg.apiFormat,
      apiUrlMode: cfg.apiUrlMode,
      model: cfg.model,
      token: cfg.token,
      systemPrompt: '你是选课助手，只返回JSON。',
      userPrompt: apiPrompt,
      temperature: 0.3,
    });

    const recs = result.recommendations || [];
    if (!recs.length) {
      results.innerHTML = '<div class="nx-st">未找到匹配课程</div>';
    } else {
      results.innerHTML = (result.summary ? '<div class="nx-st ok" style="margin-bottom:8px">' + esc(result.summary) + '</div>' : '')
        + recs.map(r => {
          const course = allCourses.find(c => c.code === r.code && NX.normSeq(c.seq || '0') === NX.normSeq(r.seq || '0'));
          const isConflict = r.conflict || (course && findPreviewConflicts(course).length > 0);
          const statusCls = isConflict ? 'is-conflict' : 'is-safe';
          const conflictHtml = isConflict ? '<div class="nx-ai-rec-warn">与' + esc(r.conflictWith || '预览课表') + '时间冲突</div>' : '';
          const addBtn = course && !course.selected ? '<button class="nx-stage-btn" data-code="' + esc(r.code) + '" data-seq="' + esc(r.seq || '0') + '" style="margin-top:6px;font-size:11px">＋ 加入暂存</button>' : '';
          return '<div class="nx-ai-rec ' + statusCls + '">' +
            '<div class="nx-ai-rec-head"><strong>' + esc(r.name) + '</strong><span>' + esc(r.code) + '</span></div>' +
            (course ? '<div class="nx-ai-rec-meta">' + esc(course.teacher || '') + ' · ' + esc(course.time || '') + '</div>' : '') +
            '<div class="nx-ai-rec-reason">' + esc(r.reason) + '</div>' +
            conflictHtml + addBtn + '</div>';
        }).join('');
      results.querySelectorAll('.nx-stage-btn').forEach(b => {
        b.onclick = () => {
          const ac = allCourses.find(c => c.code === b.dataset.code && NX.normSeq(c.seq || '0') === NX.normSeq(b.dataset.seq || '0'));
          if (ac) addToStage(ac.code, ac.seq, baseFlag(ac), 3);
        };
      });
    }
    st.className = 'nx-st ok';
    st.textContent = '找到 ' + recs.length + ' 门推荐课程';
  } catch (e) {
    st.className = 'nx-st err'; st.textContent = '' + e.message;
  } finally { btn.disabled = false; }
};

NX.callAI = async function () {
  const { esc, state, store, baseFlag, detectConflicts } = NX;
  const $ = state.$;
  const cfg = NX.readAiConfig();
  const st = $('nextthuxk-ai-st');
  const btn = $('nextthuxk-ai');
  if (!cfg.api || !cfg.token) { st.className = 'nx-st err'; st.textContent = '请填写 API URL 和 Token'; return; }

  NX.saveAiConfig();
  st.className = 'nx-st';
  st.innerHTML = '<span class="nx-spin"></span> AI 正在分析课程数据（' + esc(NX.AI_FORMATS[cfg.apiFormat].label) + '）…';
  btn.disabled = true;

  try {
    const { allCourses, savedDrafts, SEM, GRADE } = state;
    const so = NX.buildSearchOpts();
    const searchMode = !!(so.kch || so.kcm || so.weekday || so.section || so.grade || so.rxklxm || so.kctsm || so.onlyAvailable || so.gradAvail);
    const candPool = (searchMode && state._searchRows && state._searchRows.length)
      ? state._searchRows.slice() : [];
    allCourses.forEach(c => {
      if ((c.attr === '必修' || NX.isSportsCourse(c)) && !candPool.some(x => x.code === c.code && NX.normSeq(x.seq || '0') === NX.normSeq(c.seq || '0'))) candPool.push(c);
    });
    const bxTyCourses = candPool.filter(c => c.attr === '必修' || NX.isSportsCourse(c)).map(c => NX.aiCourseJson(c));
    const selectedInfo = allCourses.filter(c => c.selected).map(c => NX.aiCourseJson(c));
    const selectedCredits = selectedInfo.reduce((s, c) => s + (c.credits || 0), 0);
    const draftsInfo = savedDrafts.map(d => ({ name: d.name, courses: d.courses.map(c => ({ name: c.name, code: c.code, seq: c.seq, time: c.time, ...NX.draftChoice(c), credits: c.credits })) }));
    const occupied = NX.aiOccupied(NX.getPreviewCourses());

    const prompt = '你是清华大学选课AI助手。请根据以下信息推荐最优选课方案，确保无时间冲突。\n\n' +
      '## 用户信息\n- 当前年级：' + ('大一大二大三大四'[GRADE - 1] || '未知') + '（第' + GRADE + '年本科）\n- 当前学期：' + SEM + '\n\n' +
      '## 本学期候选的必修课和体育课（' + bxTyCourses.length + '门' + (searchMode ? '，来自当前搜索结果+池内' : '，仅池内已加载——可用 keyword 搜索更多后重试') + '；时间格式：星期-大节(周次) 或说明列钟点（note 字段，外校课为星期+钟点文本）；vol=志愿统计(容量/已报/必修限选任选各志愿数)；reviewAvg 为 THU选课社区均分，同分位优先高分教师）\n' +
      JSON.stringify(bxTyCourses.slice(0, 300), null, 1) + '\n\n' +
      '## 当前已选课表（' + selectedInfo.length + '门 · ' + selectedCredits + '学分）\n' +
      (selectedInfo.length ? JSON.stringify(selectedInfo, null, 1) : '无') + '\n\n' +
      '## 当前课表已占用时段\n' + (occupied.length ? occupied.map(o => o.key + '(' + o.name + ')').join('、') : '无') + '\n\n' +
      '## 已保存的暂存课表\n' +
      (draftsInfo.length ? JSON.stringify(draftsInfo, null, 1) : '无') + '\n\n' +
      '## 用户偏好\n' + (cfg.pref || '无特殊偏好，请合理推荐') + '\n\n' +
      '重要约束：\n1. 只推荐与用户年级匹配的课程。例如大三学生不应选大一大二的体育课(如体育(1)、体育(2))，应选体育(3)或以上。\n' +
      '2. 课程名中的数字通常表示年级段：体育(1)=大一体育，体育(2)=大二体育，体育(3)=大三体育。\n' +
      '3. 请根据已有课表的时间空隙，从必修课和体育课中选择合适的课程组合。\n' +
      '4. 对于任选课和通识课，不需要逐门搜索，只需根据已有课表的空闲时段给出选课方向建议即可。\n\n' +
      '返回纯JSON（不要markdown代码块），格式：\n' +
      '{"courses":[{"code":"课号","seq":"课序","name":"课名","credits":3,"time":"3-2(全周)","teacher":"教师","flag":"bx","zy":3,"reason":"推荐理由"}],"total_credits":30,"summary":"整体分析","suggestions":["对任选/通识课的建议"]}\n\n' +
      'flag: bx=必修 xx=限选 rx=任选 ty=体育。zy: 志愿号1-3，已选的任选优先志愿保留 rx 和 0。结果将直接存入暂存草稿。';

    const schedule = await NX.requestAiJson({
      api: cfg.api,
      apiFormat: cfg.apiFormat,
      apiUrlMode: cfg.apiUrlMode,
      model: cfg.model,
      token: cfg.token,
      systemPrompt: '你是选课助手，只返回JSON。',
      userPrompt: prompt,
      temperature: 0.3,
    });

    const { renderStageCart, renderPreviewTT, askReplaceDraft } = NX;
    state.stageCart = (schedule.courses || []).map(c => {
      const ac = allCourses.find(x => x.code === c.code);
      return {
        code: c.code, seq: c.seq || '0', name: c.name || '', teacher: c.teacher || '',
        time: c.time || '', credits: c.credits || 0, ...NX.draftChoice({ ...c, flag: c.flag || 'bx' }),
        baseFlag: c.baseFlag || (ac ? baseFlag(ac) : 'rx'),
      };
    });
    renderStageCart();
    renderPreviewTT(state.stageCart, 'AI 推荐方案');
    store.set('stageCart', state.stageCart);

    const aiName = 'AI推荐';
    const saved = askReplaceDraft(aiName, state.stageCart);
    if (saved) {
      state.stageCart = [];
      renderStageCart();
      store.set('stageCart', state.stageCart);
    }

    const conflicts = detectConflicts(state.stageCart.length ? state.stageCart : (state.savedDrafts[state.savedDrafts.length - 1]?.courses || []));
    st.className = conflicts.length ? 'nx-st err' : 'nx-st ok';
    let msg = conflicts.length
      ? 'AI方案有 ' + conflicts.length + ' 处时间冲突，请手动调整'
      : 'AI方案已生成！' + (schedule.courses?.length || 0) + '门课 · ' + (schedule.total_credits || '?') + '学分';
    if (saved) msg += ' — 已保存为「' + aiName + '」';
    else msg += ' — 仅保留在暂存区';
    if (schedule.summary) msg += '\n' + schedule.summary;
    if (schedule.suggestions?.length) msg += '\n建议: ' + schedule.suggestions.join('; ');
    st.textContent = msg;
  } catch (e) {
    st.className = 'nx-st err'; st.textContent = '' + e.message;
  } finally { btn.disabled = false; }
};
