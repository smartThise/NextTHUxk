// ═══════════════════════════════════════════════════════════════
// NextTHUxk — Data: 数据抓取与解析（课程目录、志愿、选退课 API）
// ═══════════════════════════════════════════════════════════════
var NX = NX || {};

// ─── Parsing Helpers ──────────────────────────────────────────

// 志愿统一为 0（任选优先）、1/2/3（普通）、null（未知或未选）。
// 教务原始数字 0 可能只是占位，只有看到优先标记才把它解析为优先。
NX.ordinaryRank = function (value) {
  if (typeof value === 'string' && /^[123]$/.test(value)) return Number(value);
  return [1, 2, 3].includes(value) ? value : null;
};

NX.draftRank = function (flag, value) {
  if (flag === 'rx' && (value === 0 || value === '0')) return 0;
  return NX.ordinaryRank(value);
};

NX.officialRank = function (row) {
  return row?.priorityVolunteer === true ? 0 : NX.ordinaryRank(row?.zy);
};

// 本校课学分取课号末位（纯数字课号）；PK/GPK/BW 外校前缀课号用表内解析值
NX.creditsOf = function (code, fallback) {
  return /^\d+$/.test(code || '') ? parseInt(code.slice(-1)) || 0 : (fallback || 0);
};

NX.parsePlan = function (doc) {
  const rows = doc.querySelectorAll('table#kcTable tr');
  const out = [];
  let sem = '', season = '';
  for (const row of rows) {
    const tds = row.querySelectorAll('td');
    if (!tds.length) continue;
    const cells = [...tds].map(td => td.textContent.trim().replace(/\s+/g, ' '));
    for (const td of tds) {
      const t = td.textContent.trim();
      const sm = t.match(/(\d{4}-\d{4}学年)/); if (sm) sem = sm[1];
      const sn = t.match(/^(秋|春|夏)$/);         if (sn) season = sn[1];
    }
    const code = cells.find(c => /^\d{8}$/.test(c));
    if (!code) continue;
    const name = cells.find(c => c.length > 1 && !/^\d+$/.test(c) && !['必修','限选','任选','秋','春','夏'].includes(c) && !c.includes('学年'));
    const attr = cells.find(c => ['必修','限选','任选'].includes(c));
    const credit = cells.find(c => /^\d{1,2}(\.\d)?$/.test(c) && c !== code);
    const group = cells.find(c => c.length > 2 && !['必修','限选','任选'].includes(c) && !/^\d/.test(c) && !c.includes('学年') && c !== name);
    if (name) out.push({ semester: sem + ' ' + season, code, name: name.replace(/\s+/g, ''), attr: attr || '', credits: NX.lastDigitCredits(code) ?? (parseFloat(credit) || 0), group: group || '' });
  }
  return out;
};

NX.parseFullProgram = function (doc) {
  const rows = doc.querySelectorAll('#content_1 table tbody tr.trr2');
  const out = [];
  let grp = '', attr = '';
  for (const row of rows) {
    const cells = [...row.querySelectorAll('td')].map(td => td.textContent.trim());
    if (cells.length >= 9) { grp = cells[0]; attr = cells[1] || attr; }
    const idx = cells.length >= 9 ? 2 : 0;
    const code = cells[idx], name = cells[idx + 1];
    if (code && name && /^\d+$/.test(code))
      out.push({ code, name, credits: NX.lastDigitCredits(code) ?? (parseFloat(cells[idx + 2]) || 0), attr, group: grp, semester: '' });
  }
  return out;
};

NX.tongshiGroupLabels = function (value) {
  if (!value) return [];
  const codes = value.match(/\bTS\d+\b/g) || [];
  return Object.entries(NX.TONGSHI_GROUPS)
    .filter(([code, label]) => codes.includes(code) || value.includes(label))
    .map(([, label]) => label);
};

NX.parseCatalog = function (doc) {
  const out = [];
  // ── 表头列位自适应（用户实锤「特色筛不出 + 神秘 0 学分 + 体育漏判」三连：
  //    2026-2027-1 已选表列序已实锤漂移过，目录表同理一漂 cell(4)/cell(12)/
  //    cell(0) 全指错格——学分 0、特色恒空筛不出、院系错→体育判定丢→
  //    baseFlag 落任选提交被拒漏选）。表头行 tr.trr1 扫列名→索引；首条
  //    数据行课号格码型校验不过就整表回退固定列位（老页面零影响）。
  const headCells = [...(doc.querySelector('tr.trr1')?.querySelectorAll('td,th') || [])]
    .map(x => (x.textContent || '').trim());
  const hIdx = keys => {
    for (const k of keys) {
      const i = headCells.findIndex(c => c.includes(k));
      if (i >= 0) return i;
    }
    return -1;
  };
  const H = {
    department: hIdx(['院系']),
    code: hIdx(['课号']),
    seq: hIdx(['课序号']),
    name: hIdx(['课程名称', '课程名']),
    credits: hIdx(['学分']),
    teacher: hIdx(['教师']),
    capacity: hIdx(['本科生容量', '本科容量']),
    remaining: hIdx(['本科生余量', '本科余量']),
    gradCapacity: hIdx(['研究生容量']),
    gradRemaining: hIdx(['研究生余量']),
    time: hIdx(['上课时间']),
    note: hIdx(['说明', '备注']),
    feature: hIdx(['课程特色', '特色']),
    grade: hIdx(['年级']),
    tongshi: hIdx(['通识课组', '通识课程组', '课组', '通识']),
  };
  // 固定列位（表头认不出时的旧版行为）
  const F = { department: 0, code: 1, seq: 2, name: 3, credits: 4, teacher: 5, capacity: 6, remaining: 7, gradCapacity: 8, gradRemaining: 9, time: 10, note: 11, feature: 12, grade: 13, tongshi: 18 };
  let useHead = H.code >= 0 && H.name >= 0;
  if (useHead) {
    const r0 = doc.querySelector('tr.trr2');
    const c0 = r0 ? ((r0.querySelectorAll('td')[H.code]?.textContent || '').trim()) : '';
    if (!/^[A-Za-z0-9]+$/.test(c0) || !/\d/.test(c0)) useHead = false;   // 表头列名猜错 → 全回退
  }
  const ix = k => (useHead && H[k] >= 0 ? H[k] : F[k]);
  doc.querySelectorAll('tr.trr2').forEach(row => {
    const tds = row.querySelectorAll('td');
    if (tds.length < 11) return;
    const cell = i => (tds[i]?.textContent || '').trim().replace(/\s+/g, ' ');
    const code = cell(ix('code'));
    const name = cell(ix('name'));
    // 外校课程课号带前缀：PK=北大、GPK=北大研、BW=北外（如 BW3w0007 含小写
    // 字母）。OneTHU 同款规则：纯字母数字且至少含一个数字——旧版 /^\d+$/
    // 把 PK/GPK/BW 行全吃了（「北大北外课搜不到」实锤）。
    if (!code || !name || !/^[A-Za-z0-9]+$/.test(code) || !/\d/.test(code)) return;
    const bksCap = parseInt(cell(ix('capacity'))) || 0;
    const bksRem = parseInt(cell(ix('remaining'))) || 0;
    const tIdx = ix('teacher'), nIdx = ix('name');
    const teacherLink = tds[tIdx]?.querySelector('a[href*="showJsDetail"]');
    const teacherHref = teacherLink?.getAttribute('href') || '';
    const teacherIdMatch = teacherHref.match(/p_jsh=([^&]+)/);
    const teacherId = teacherIdMatch ? teacherIdMatch[1] : '';
    const courseLink = tds[nIdx]?.querySelector('a[href*="showToXs"]');
    const detailHref = courseLink?.getAttribute('href') || '';
    // v1.5.0 同款：行内扫课程属性格（kkxxSearch 网格带「课程属性」列，v1.5.0
    // 用 cells.find 扫。重写时被我硬编码 attr:'' 只靠一级课表回填——培养方案
    // 外的课（英文班 90 课序等）attr 恒空 → baseFlag 落 rx → 概率网格只剩
    // 「任选」单行，用户十二报实锤。一级课表仍随后回填/覆盖权威类型。）
    const attrCell = [...tds].map(td => (td.textContent || '').trim()).find(c => c === '必修' || c === '限选' || c === '任选');
    out.push({
      _catalogDetails: true,
      code,
      seq: cell(ix('seq')),
      name,
      credits: NX.creditsOf(code, parseFloat(cell(ix('credits'))) || 0),
      teacher: cell(tIdx),
      teacherId,
      department: cell(ix('department')),
      time: cell(ix('time')),
      capacity: bksCap,
      remaining: bksRem,
      available: bksRem > 0,
      selected: false, zy: null,
      queue: '',
      group: cell(ix('department')),
      attr: attrCell || '',   // v1.5.0 行内扫描（data.js:24 同款）——培养方案外的课不再塌成「任选」
      detailUrl: detailHref,
      note: cell(ix('note')),   // 说明列 = 外校真实时间载体（OneTHU parseXkCatalogPage td(11) 同款；clockRangesOf 读此字段）
      xkTextNote: cell(ix('note')),
      courseFeature: cell(ix('feature')),
      grade: cell(ix('grade')),
      tongshiGroup: cell(ix('tongshi')),
      gradCapacity: parseInt(cell(ix('gradCapacity'))) || 0,
      gradRemaining: parseInt(cell(ix('gradRemaining'))) || 0,
      volRequired: '', volElective: '', volOptional: '', volSports: '',
    });
  });
  return out;
};

NX.parseVolFromHtml = function (html) {
  const map = {};
  // 捕获第4列开课系（错页校验用：拉回来的页里得有本院系的行才算数）
  const regex = /\[\s*"(\d+)"\s*,\s*"([^"]*?)"\s*,\s*"[^"]*?"\s*,\s*"([^"]*?)"\s*,\s*"(\d*)"\s*,\s*"(\d*)"\s*,\s*"(.*?)"\s*,\s*"(.*?)"\s*,\s*"(.*?)"\s*\]/g;
  let m;
  while ((m = regex.exec(html)) !== null) {
    // 墓碑行过滤（用户十七报贴教务原始行实锤：10780102 全零 = 已满课
    // 不在志愿池）——不过滤的话下游会拿 kkxx 容量造「0/100 宽松 + 满屏
    // 假 100%」。报名>0 的 0 容量行保留（超载=真信号）。键同步归一。
    if (!(parseInt(m[4]) || 0) && !(parseInt(m[5]) || 0)) continue;
    const key = m[1] + '_' + NX.normSeq(m[2]);
    map[key] = {
      code: m[1], seq: m[2], department: m[3],
      capacity: parseInt(m[4]) || 0,
      applied: parseInt(m[5]) || 0,
      volRequired: m[6],
      volElective: m[7],
      volOptional: m[8],
    };
  }
  return map;
};

NX.parseVolSportsFromHtml = function (html) {
  const map = {};
  const regex = /\[\s*"(\d+)"\s*,\s*"([^"]*?)"\s*,\s*"[^"]*?"\s*,\s*"(\d*)"\s*,\s*"(\d*)"\s*,\s*"(.*?)"\s*\]/g;
  let m;
  while ((m = regex.exec(html)) !== null) {
    if (!(parseInt(m[3]) || 0) && !(parseInt(m[4]) || 0)) continue;   // 墓碑行同滤 + 键归一
    const key = m[1] + '_' + NX.normSeq(m[2]);
    map[key] = {
      code: m[1], seq: m[2],
      capacity: parseInt(m[3]) || 0,
      applied: parseInt(m[4]) || 0,
      volSports: m[5],
    };
  }
  return map;
};

// ─── Course Type Helpers ──────────────────────────────────────

NX.courseFlag = function (course) {
  const a = (course.attr || '').trim();
  if (a === '限选') return 'xx';
  if (a === '任选') return 'rx';
  if (a === '体育' && !NX.NOT_SPORTS_NAME.test(course.name || '')) return 'ty';   // 排除表课的体育 attr 是分类页混列误标（航空体育→按任选）
  if (a === '必修') return 'bx';
  return 'rx';
};

// 体育课判定（用户二十三报规则重写）：航空体育、书院专项体育、
// 体育学术课（概论/管理/课程与教学论/科技前沿…）都不是体育课——
// 不走体育志愿/体育选课，按任选/必修/限选处理。用户贴 Ty 页实锤
// 这些课混在体育部列表里（容量>0 但三志愿全 0，没人走体育通道）。
// 判定优先级：一级课表/zyMap 属性 > 体育部+非排除名 > 其他一律非体育。
NX.NOT_SPORTS_NAME = /航空体育|书院专项体育|体育(概论|管理|课程与教学论|科技前沿)/;
NX.isSportsCourse = function (course) {
  if (!course) return false;
  // 排除表最优先（用户三十六报「航空体育不算体育！」）：分类页/Ty 页把这些课
  // 标成体育属性混列（二十三报实锤：容量>0 三志愿全 0，没人走体育通道），
  // attr 误标时排除表必须仍然生效
  if (NX.NOT_SPORTS_NAME.test(course.name || '')) return false;
  if ((course.attr || '') === '体育' || course.typeLabel === '体育' || course.typeCode === 'ty') return true;
  const dept = course.department || '';
  if (!dept.includes('体育') && !dept.includes('体武')) return false;   // 名字带体育但院系不是体育部的不算（如「体育社会学」在社科学院）
  return true;   // 体育部常规体育课（体育(N)、游泳、篮球、跆拳道…）
};

NX.baseFlag = function (course) {
  if (NX.isSportsCourse(course)) return 'ty';
  return NX.courseFlag(course);
};

NX.allowedFlags = function (bf) {
  if (bf === 'ty') return ['ty'];
  if (bf === 'bx') return ['bx', 'xx', 'rx'];
  if (bf === 'xx') return ['xx', 'rx'];
  return ['rx'];
};

NX.typeCodeToFlag = function (typeCode) {
  return typeCode === '006' ? 'bx' : typeCode === '008' ? 'xx' : typeCode === '007' ? 'rx' : typeCode === 'ty' ? 'ty' : 'bx';
};

NX.zyTypeOf = function (course) {
  if (course.priorityVolunteer) return 'rx';
  if ((course.typeLabel === '体育' || course.typeCode === 'ty' || (!course.typeCode && !course.typeLabel)) &&
      NX.isSportsCourse(course)) return 'ty';
  return { '006': 'bx', '008': 'xx', '007': 'rx' }[course.typeCode]
    || { '必修': 'bx', '限选': 'xx', '任选': 'rx' }[course.typeLabel || course.attr] || 'bx';
};

// ─── Data Fetching ────────────────────────────────────────────

// 从列表页 HTML 解析分页控件："第 1 页 / 共 304 页（共 6,078 条记录）"
NX.parsePagerInfo = function (html) {
  const pages = /共\s*(\d+)\s*页/.exec(html);
  const total = /共\s*([\d,，]+)\s*条/.exec(html);
  return {
    pages: pages ? parseInt(pages[1]) : 0,
    total: total ? parseInt(total[1].replace(/[,，]/g, '')) : 0,
  };
};

NX.fetchTrainingPlan = async function () {
  const { state, fetchPage, parsePlan, parseFullProgram } = NX;
  const { SEM, BASE, isZhjwxk, isZhjw } = state;
  if (isZhjwxk) {
    const html = await fetchPage(BASE + '/jhBks.vjhBksPyfakcbBs.do?m=showBksZxZdxjxjhXmxqkclist&p_xnxq=' + SEM);
    return parsePlan(new DOMParser().parseFromString(html, 'text/html'));
  }
  if (isZhjw) {
    const listHtml = await fetchPage(BASE + '/jhBks.vjhBksPyfakcbBs.do?m=grPyfabks&theRole=bks&theModule=pyfa');
    if (listHtml.includes('accessDenied')) return [];
    const m = /fajhh=(\d+)/.exec(listHtml);
    if (!m) return [];
    const html = await fetchPage(BASE + '/jhBks.vjhBksPyfakcbBs.do?m=index2&theModule=pyfa&p_fajhh=' + m[1]);
    return parseFullProgram(new DOMParser().parseFromString(html, 'text/html'));
  }
  return [];
};

// 从查询页 HTML 提取 form[name=frm] 全部字段默认值（v1.3.11：完整表单 POST，1:1 模拟 UI）
NX.extractFormFields = function (html) {
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const form = doc.querySelector('form[name="frm"]');
    if (!form) return null;
    const fields = {};
    form.querySelectorAll('input[name]').forEach(el => { fields[el.name] = el.value || ''; });
    form.querySelectorAll('select[name]').forEach(el => {
      const opt = el.querySelector('option[selected]') || el.querySelector('option');
      fields[el.name] = opt ? (opt.value || '') : '';
    });
    return fields;
  } catch (e) { return null; }
};

// catalog 查询的 POST 基础字段：结构字段照抄表单，查询条件一律置空（等价"全部"），
// 分批时仅 p_kkdwnm 填值。pathContent 置空规避 GBK 编码差异。
NX.catalogPostFields = function (formFields, page, dept, token) {
  const f = {
    m: 'kkxxSearch',
    page: String(page),
    token: token || formFields.token || '',
    'p_sort.p1': '', 'p_sort.p2': '',
    'p_sort.asc1': formFields['p_sort.asc1'] || 'true',
    'p_sort.asc2': formFields['p_sort.asc2'] || 'true',
    p_xnxq: NX.state.SEM,
    pathContent: '', showtitle: '',
    p_kch: '', p_kcm: '', p_zjjsxm: '', p_xkwzsm: '',
    p_kkdwnm: dept || '',
    p_kcflm: '', p_skxq: '', p_skjc: '', p_rxklxm: '',
    p_kctsm: '', p_ssnj: '', p_bkskyl_ig: '', p_yjskyl_ig: '',
  };
  return new URLSearchParams(f);
};
NX.parseDeptCodes = function (html) {
  const sel = /<select[^>]*name="p_kkdwnm"[^>]*>([\s\S]*?)<\/select>/i.exec(html);
  if (!sel) return [];
  const out = [];
  const re = /<option[^>]*value=(["'])(.*?)\1/gi;   // 兼容单/双引号属性
  let m;
  while ((m = re.exec(sel[1])) !== null) {
    const v = m[2].trim();
    if (v) out.push(v);
  }
  return out;
};

NX.fetchCourseCatalog = async function () {
  const { state, fetchPage, parseCatalog, pagedFetch, parsePagerInfo } = NX;
  if (!state.isZhjwxk) return [];
  const { SEM, BASE } = state;
  const firstUrl = BASE + '/xkBks.vxkBksJxjhBs.do?m=kkxxSearch&p_xnxq=' + SEM;
  let firstHtml = '';
  try { firstHtml = await fetchPage(firstUrl); }
  catch (e) { console.warn(NX.TAG, 'catalog first page:', e); return []; }
  const pager = parsePagerInfo(firstHtml);
  if (pager.pages > 0) console.log(NX.TAG, 'catalog pager: 共', pager.pages, '页 /', pager.total, '条');

  const parseCat = html => {
    const batch = parseCatalog(new DOMParser().parseFromString(html, 'text/html'));
    return { items: batch, hasData: batch.length > 0 };
  };

  // v1.3.13：并发高速抓取（v1.3.5 同速，30ms 轻节流 ≈ 33 req/s）+ 缺页自动补抓。
  // 实测：教务对单一查询深分页（~294 页后）固定返回空壳页，可达数据收敛 ~5843 门；
  // 6078 为服务器计数口径（含不可分页获取的行），不再强求（fetchWarn 门槛 5800）。
  const all = await pagedFetch({
    firstHtml,
    fetchPage: p => fetchPage(BASE + '/xkBks.vxkBksJxjhBs.do?m=kkxxSearch&p_xnxq=' + SEM + '&page=' + p + '&_t=' + Date.now()),
    parse: parseCat,
    maxPages: 320, concurrency: 5, throttle: 30,
    dedupe: c => c.code + '_' + c.seq,
    expectPages: pager.pages, label: 'catalog',
  });

  if (pager.total > 0) {
    if (all.length < Math.min(5800, pager.total)) {
      console.warn(NX.TAG, 'catalog got', all.length, '/', pager.total, '— below 5800, data may be incomplete');
      NX.state.fetchWarn = '课程数据仅 ' + all.length + ' 门（低于 5800），可能不完整（详见 Console）';
    } else if (all.length < pager.total) {
      console.log(NX.TAG, 'catalog got', all.length, '/', pager.total, '（服务器计数含不可分页行，已达标）');
    } else {
      console.log(NX.TAG, 'catalog COMPLETE:', all.length, '/', pager.total);
    }
  }
  console.log(NX.TAG, 'catalog total:', all.length, 'courses');
  return all;
};

// ─── 志愿统计（池内按需，v1.5.1 重写）──────────────────────────
// 旧版 tbzySearchBR/Ty 全库硬爬 ≤220 页（用户定稿：任何数据不整库预爬）。
// OneTHU dev 的 getXkVolunteer 同为死码（volMap 只清空不填充）。
// 新版：池内课程逐门按课号单查（教务全站检索组件同构，tbzySearch 系
// 表单与 kkxxSearch 同款 p_kch 课号参数；体育课另查 tbzySearchTy）。
// 1 课 1-2 请求、4 并发 30ms 错峰、失败容忍（0 行/HTTP 错 = 该课无数据，
// 概率显示「无数据」，绝不回退硬爬）。非队列阶段（预选/志愿期）才有意义；
// 队列阶段概率走排队/余量模型（queueDataMap），跳过志愿同步。
// ─── 志愿统计（院系定向实时拉取，v1.5.1 三改）──────────────────────
// 数据源 = 教务「按人头统计」页（xkBksZytjb.do）：
//   BR（tbzySearchBR）9 列：课号/序号/课名/院系/容量/已报/必修/限选/任选志愿
//   Ty（tbzySearchTy）6 列：课号/序号/课名/容量/已报/体育志愿
// 关键事实（存档表单 AI选课分析系统/志愿查询_files/xkBks.xkBksZytjb.html）：
//   ① 该页唯一筛选字段是 p_lrdwnm = 院系代码下拉（86 项，值=数字码），
//      没有课号筛选——之前猜的 p_kch 被服务端无视，返回的是未过滤第 1 页，
//      部分无关课数据混进池（课表冒错概率/卡片空白的一堆怪象根因）。
//   ② Ty 页表单无 p_lrdwnm（体育志愿无院系轴）→ 池含体育课时全量拉
//      ≤20 页（v1.5.0 同款 maxPages）。
// 拉取策略 = 实时院系定向：池内课程按院系去重 → 逐院系 GET
//   （v1.5.0 同款：首页无 page 无 token，翻页 &page=N）→ 院系内分页
//   通常 1-3 页。搜索结果行遇到未拉院系按需补拉（防抖、不重拉）。
// 增量回调（opts.onData，已选课概率优先）：逐院系扫描时每拉完一个院系
//   （错页校验通过）即回调一次，传全量累积 map——调用方立即合并 volMap +
//   applyVolunteer 全量重放 + 重渲，已选课卡片不等整轮扫完逐院系点亮
//   （原先全部院系拉完才一次性上屏 10-20s+ → 首院系 1-2s 即现）。Ty 同。
// 阶段门控：仅非队列阶段（预选/志愿期）——队列阶段概率走排队/余量模型。
NX.DEPT_CODES = {
  '建筑学院': '000',
  '城规系': '001',
  '建筑系': '002',
  '土木系': '003',
  '水利系': '004',
  '环境学院': '005',
  '机械系': '012',
  '精仪系': '013',
  '能动系': '014',
  '车辆学院': '015',
  '工业工程系': '016',
  '电机系': '022',
  '电子系': '023',
  '计算机系': '024',
  '自动化系': '025',
  '集成电路学院': '026',
  '航院': '031',
  '工物系': '032',
  '化工系': '034',
  '材料学院': '035',
  '数学系': '042',
  '物理系': '043',
  '化学系': '044',
  '生命学院': '045',
  '地学系': '046',
  '交叉信息院': '047',
  '高研院': '048',
  '经管学院': '051',
  '公管学院': '059',
  '金融学院': '060',
  '中文系': '063',
  '外文系': '064',
  '法学院': '066',
  '新闻学院': '067',
  '马克思主义学院': '068',
  '人文学院': '069',
  '社科学院': '070',
  '体育部': '072',
  '图书馆': '075',
  '艺教中心': '078',
  '美术学院': '080',
  '统计系': '088',
  '建管系': '091',
  '天文系': '092',
  '安全学院': '093',
  '人工智能学院': '094',
  '心理系': '095',
  '卫健学院': '096',
  '苏世民书院': '097',
  '建筑技术': '099',
  '核研院': '101',
  '教育学院': '103',
  '训练中心': '151',
  '电工电子中心': '155',
  '学生部': '207',
  '武装部': '209',
  '教务处': '254',
  '研究生院': '255',
  '校医院': '305',
  '药学院': '402',
  '临床医学院': '405',
  '软件学院': '410',
  '网络研究院': '412',
  '地区研究院': '413',
  '航发院': '415',
  '语言中心': '420',
  '新雅书院': '470',
  '致理书院': '471',
  '日新书院': '472',
  '未央书院': '473',
  '行健书院': '475',
  '求真书院': '476',
  '为先书院': '477',
  '秀钟书院': '478',
  '笃实书院': '479',
  '至善书院': '480',
  '无穹书院': '481',
  '紫荆书院': '482',
  '自强书院': '483',
  '水木书院': '484',
  '数学教学中心': '492',
  '医学院': '500',
  '基础医学院': '501',
  '生医工程学院': '502',
  '医疗管理学院': '503',
  '国际研究生院': '599',
  '清华大学全球创新学院': '601'
};

// 院系名 → 码（精确优先，双向 includes 兜底；外校课无志愿数据自然 miss）
NX.deptCodeOf = function (dept) {
  const d = (dept || '').trim();
  if (!d) return '';
  if (NX.DEPT_CODES[d]) return NX.DEPT_CODES[d];
  const hit = Object.keys(NX.DEPT_CODES).find(k => d.includes(k) || k.includes(d));
  return hit ? NX.DEPT_CODES[hit] : '';
};

// 定向课号志愿查询（用户二十报：070 分院视图不含心智探秘——开课系
// 显示社科学院但分院页就是没有它这行；不分院的完整列表里有）。BR 表
// 单自带 p_kch 课号查询框：POST token+p_kch 即可精确拉该课全部课序的
// 志愿行。只保留请求课号的行，服务器若忽略 p_kch 返回大列表也不污染。
NX.fetchVolCourse = async function (code) {
  const { state, fetchPage } = NX;
  if (!state.isZhjwxk) return {};
  const url = state.BASE + '/xkBks.xkBksZytjb.do?m=tbzySearchBR&p_xnxq=' + state.SEM;
  const fh = await fetchPage(url);
  const token = (fh.match(/name="token"\s+value="([^"]+)"/) || [])[1] || '';
  const html = await fetchPage(state.BASE + '/xkBks.xkBksZytjb.do', {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    // 存档 doQuery 实锤：新查询 page="-1"（重置分页语义），p_sort.asc*
    // 真值是 "true" 不是 "asc"——此前非法表单被服务器整体拒绝（0 行）
    body: 'm=tbzySearchBR&page=-1&token=' + encodeURIComponent(token)
      + '&p_xnxq=' + encodeURIComponent(state.SEM)
      + '&p_sort.p1=&p_sort.p2=&p_sort.asc1=true&p_sort.asc2=true'
      + '&p_kch=' + encodeURIComponent(code) + '&p_kcm=&p_lrdwnm=',
  });
  const all = NX.parseVolFromHtml(html);
  const out = {};
  for (const k of Object.keys(all)) if (all[k].code === String(code)) out[k] = all[k];
  console.log(NX.TAG, 'volunteer 定向课号', code + ':', Object.keys(out).length, '行');
  return out;
};

NX.fetchVolunteer = async function (courses, opts) {
  const { state, fetchPage, pagedFetch } = NX;
  if (!state.isZhjwxk) return {};
  const { SEM, BASE } = state;
  const force = !!(opts && opts.force);
  const onData = (opts && opts.onData) || null;   // 增量回调：每院系落地即通知（传全量累积 map）
  const done = state._volDepts || (state._volDepts = {});   // 本会话已拉院系（refreshSelected 用 force 重拉）
  const pool = (courses || []).filter(c => c && c.code && !c.isCandidate);
  const map = {};
  const deptCodes = new Set();
  pool.forEach(c => {
    const code = NX.deptCodeOf(c.department);
    if (code && (force || !done[code])) deptCodes.add(code);
  });
  const hasSports = pool.some(c => NX.isSportsCourse(c));
  const parseVol = parseFn => html => {
    const b = parseFn(html); const arr = Object.values(b);
    return { items: arr, hasData: arr.length > 0 };
  };
  let reqs = 0;
  const fetched = [];   // 实际拉到数据的院系（日志用）
  // BR：逐院系（已拉的跳过；失败容忍不记 done，下次可重试）。
  // 错页校验（用户十九报：070 被启动池同步标 done 但页里没有心智
  // 探秘——错页/过滤器丢失污染 done 后按需补拉全部空转）：拉回来
  // 的页里至少要有一行真属于该院系，否则不标 done、数据也不进 map。
  for (const code of deptCodes) {
    try {
      const first = BASE + '/xkBks.xkBksZytjb.do?m=tbzySearchBR&p_xnxq=' + SEM + '&p_lrdwnm=' + code;
      const fh = await fetchPage(first);
      reqs++;
      const pg = NX.parsePagerInfo(fh);
      const items = await pagedFetch({
        firstHtml: fh,
        fetchPage: p => p <= 1 ? Promise.resolve(fh) : fetchPage(first + '&page=' + p + '&_t=' + Date.now()),
        parse: parseVol(NX.parseVolFromHtml),
        maxPages: 25, concurrency: 3, throttle: 50,
        dedupe: v => v.code + '_' + v.seq,
        expectPages: pg.pages, label: 'vol-BR-' + code,
      });
      const valid = items.some(v => NX.deptCodeOf(v.department) === code);
      if (!valid) {
        console.warn(NX.TAG, 'volunteer 错页：', code, '返回', items.length, '行但无本院系课程，不标记（会话过期/过滤器丢失？）');
        continue;   // 不进 map、不标 done，下次可重试
      }
      items.forEach(v => { map[v.code + '_' + NX.normSeq(v.seq)] = v; });   // 键归一（前导0课序）
      done[code] = Date.now();
      fetched.push(code);
      if (onData) { try { onData(map); } catch (e) { console.warn(NX.TAG, 'volunteer onData:', e); } }
    } catch (e) { console.warn(NX.TAG, 'volunteer dept ', code, e); }
  }
  // Ty：体育志愿（无院系轴，全量 ≤20 页；force 重拉）
  if (hasSports && (force || !done.ty)) {
    try {
      const first = BASE + '/xkBks.xkBksZytjb.do?m=tbzySearchTy&p_xnxq=' + SEM;
      const fh = await fetchPage(first);
      reqs++;
      const pg = NX.parsePagerInfo(fh);
      const items = await pagedFetch({
        firstHtml: fh,
        fetchPage: p => p <= 1 ? Promise.resolve(fh) : fetchPage(first + '&page=' + p + '&_t=' + Date.now()),
        parse: parseVol(NX.parseVolSportsFromHtml),
        maxPages: 20, concurrency: 3, throttle: 50,
        dedupe: v => v.code + '_' + v.seq,
        expectPages: pg.pages, label: 'vol-Ty',
      });
      items.forEach(v => {
        const k = v.code + '_' + NX.normSeq(v.seq);
        map[k] = Object.assign(
          { capacity: 0, applied: 0, volRequired: '', volElective: '', volOptional: '' }, map[k], v);
      });
      done.ty = Date.now();
      if (onData) { try { onData(map); } catch (e) { console.warn(NX.TAG, 'volunteer onData:', e); } }
    } catch (e) { console.warn(NX.TAG, 'volunteer Ty:', e); }
  }
  console.log(NX.TAG, 'volunteer (dept-sync): ', Object.keys(map).length, 'entries, depts', fetched.join(',') || '(无新院系)');
  return map;
};

// 课序号归一：教务各页前导零不一致（志愿统计 "1" vs 选课页 "01"）
NX.normSeq = function (s) { return String(parseInt(s, 10) || 0); };

// 志愿数据合并进池行（卡片概率/暂存概率网格用）
// 段匹配规则（用户实锤「5/2」张冠李戴事故）：志愿统计页的课序号与选课页
// 前导零不一致（存档 Ty 行 "10720011","1" vs 一级课表/搜索行 "01"）——
// 两个统计解析器都按归一化课序建键。部分响应可能只含同课号的一个班。
NX.applyVolunteer = function (courses, volData) {
  (courses || []).forEach(c => {
    const v = volData?.[c.code + '_' + NX.normSeq(c.seq)];
    if (v) {
      c.volRequired = v.volRequired; c.volElective = v.volElective; c.volOptional = v.volOptional;
      c.volSports = v.volSports || '';
      c.volCapacity = v.capacity; c.volApplied = v.applied || 0;   // 不回退 c.capacity：缺志愿行=无数据，不是 0/N 宽松
    } else {
      c.volRequired = ''; c.volElective = ''; c.volOptional = ''; c.volSports = '';
      delete c.volCapacity; delete c.volApplied;
    }
  });
  return courses;
};

// ─── Course Selection/Drop API ────────────────────────────────

// 通用：fetch GET 搜索页拿 token → fetch POST 表单 → 从响应 HTML 检测结果
NX.courseActionReceipt = function (html, action) {
  // 只接受脚本直接显示的操作回执。页面模板、说明文字也可能含有「成功」。
  const notice = /<script\b[^>]*>\s*(?:(?:window|parent)\.)?(?:showMsg|alert)\(\s*(["'])([^"'\r\n]+)\1\s*\)/gi;
  for (const match of html.matchAll(notice)) {
    const msg = match[2].replace(/<br\s*\/?>/gi, '').trim().replace(/[。！!]+$/, '');
    if (action === 'deleteYxk' || action === 'dlDelete') {
      const success = action === 'deleteYxk' ? /^(?:该课程)?(?:退选|退课|删除|操作)成功$/ :
        /^(?:退出候补队列|退出队列|退队|删除|操作)成功$/;
      if (success.test(msg)) return action === 'deleteYxk' ? '退选成功' : '已退出候补队列';
    } else if (/^save(?:BxKc|XxKc|RxKc|TyKc|BksKcDl)$/.test(action)) {
      if (msg === '加入队列成功') return '已加入候补队列';
      if (msg === '选课成功') return msg;
    }
  }
  return '';
};

// 只有同一份教务表单中的对应记录确实消失，才把含糊的删除响应判为成功。
NX.verifyRemoval = async function (url, beforeHtml, id) {
  const parse = html => new DOMParser().parseFromString(html, 'text/html');
  const [semester, code, seq] = id.split(';');
  const matches = input => {
    const [term, course, section] = input.value.split(';');
    return term === semester && course === code && section != null && NX.normSeq(section) === NX.normSeq(seq);
  };
  const before = parse(beforeHtml);
  const control = [...before.querySelectorAll('input[name="p_del_id"]')].find(matches);
  const form = control?.form;
  const method = form?.elements.namedItem('m')?.value;
  const tableIndex = form ? [...form.querySelectorAll('table')].indexOf(control.closest('table')) : -1;
  if (!method || tableIndex < 0) return false;
  return NX.pollUntil(async () => {
    const html = await NX.fetchPage(url, { cache: 'no-store' });
    if (NX.isXkDeadHtml(html) || NX.parsePagerInfo(html).pages > 1) return false;
    const fresh = [...parse(html).forms].find(f => f.elements.namedItem('m')?.value === method &&
      f.getAttribute('action') === form.getAttribute('action') && f.elements.namedItem('token'));
    if (!fresh?.querySelectorAll('table')[tableIndex]) return false;
    return ![...fresh.querySelectorAll('input[name="p_del_id"]')].some(matches);
  }, 500, 3);
};

NX.fetchFormSubmit = async function (searchUrl, postFields, { isCurrent } = {}) {
  const { state, fetchPage } = NX;
  const BASE = state.BASE;
  const volunteerChange = postFields.m === 'changeZY';
  let postStarted = false;
  try {
    // 1) GET 搜索页，提取 token
    const html = await fetchPage(searchUrl);
    if (isCurrent && !isCurrent()) return { ok: false, msg: '切换学期，志愿调整未提交' };
    const tokenMatch = html.match(/name="token"\s+value="([^"]+)"/);
    if (!tokenMatch) return { ok: false, msg: '无法获取 token' };

    // 2) POST 表单数据
    postFields.token = tokenMatch[1];
    postStarted = true;
    const resp = await fetch(BASE + '/xkBks.vxkBksXkbBs.do', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(postFields),
    });
    if (!resp.ok) return {
      ok: false, msg: 'HTTP ' + resp.status,
      ...(volunteerChange && resp.status >= 500 ? { unknown: true } : {}),
    };

    // 3) 读响应 HTML，检测是否需要排队
    // 按响应头解码：教务默认 GBK，但 WebVPN/代理或维护页可能回 UTF-8。
    const readText = async r => {
      const buf = await r.arrayBuffer();
      const ct = (r.headers.get('content-type') || '').toLowerCase();
      return new TextDecoder(ct.includes('utf-8') || ct.includes('utf8') ? 'utf-8' : 'gbk').decode(buf);
    };
    const respText = await readText(resp);
    if (volunteerChange ? NX.isXkDeadHtml(respText) : respText.includes('accessDenied')) {
      return { ok: false, msg: '操作被拒绝（会话失效）' };
    }

    // 教务结果提示优先于页面模板文案，避免把拒绝当成功，或被通用学分上限提示误伤。
    const notice = /\bshowMsg\s*\(\s*(?:"([^"\r\n]{1,500})"|'([^'\r\n]{1,500})')\s*\)/i.exec(respText);
    const showMsg = (notice?.[1] ?? notice?.[2] ?? '').replace(/<br\s*\/?>/gi, ' ').replace(/\s+/g, ' ').trim();
    const alertMsg = (respText.match(/alert\(["']([^"']{2,160})["']/) || [])[1];
    const REJECT_RE = /时间冲突|上课时间冲突|先修|不符合|不允许|无法选课|选课失败|提交失败|余量不足|课余量不足|人数已满|已选满|请先|验证码|超出|达不到|不满足|存在冲突|已选过|重复选课|操作被拒绝|被拒绝|失败|上限|已选课程学分/;
    const failure = /未(?:能)?(?:选课|加入队列|修改志愿|调整志愿)?成功|不成功|没成功|失败|无法|不能|不允许|拒绝|令牌.{0,20}失效/;
    if (volunteerChange) {
      const message = showMsg || alertMsg || '';
      const denied = failure.test(message) || REJECT_RE.test(message);
      const accepted = /(?:修改|调整)志愿成功|志愿(?:修改|调整)成功|成功(?:修改|调整)志愿|^操作成功[。！!]?$/;
      if (denied) return { ok: false, submitted: false, msg: message };
      if (accepted.test(message)) return { ok: true, submitted: true, msg: message };
      // 选课页面常驻的学分说明和删除提示无法说明志愿提交结果。
      return { ok: false, submitted: false, unknown: true, msg: '教务未返回明确的志愿调整结果' };
    }
    const resultText = showMsg || respText;
    const removal = postFields.m === 'dlDelete' || postFields.m === 'deleteYxk';
    const failedNotice = showMsg && failure.test(showMsg);
    if (!failedNotice) {
      const receipt = NX.courseActionReceipt(respText, postFields.m);
      if (receipt) return { ok: true, submitted: true, confirmed: true, msg: receipt };
      if (!removal && resultText.includes('加入队列成功')) return { ok: true, submitted: true, msg: '已加入候补队列' };
      if (!removal && resultText.includes('选课成功')) return { ok: true, submitted: true, msg: '选课成功' };
    }
    if (failedNotice || REJECT_RE.test(removal ? showMsg || alertMsg || '' : resultText)) {
      const plain = resultText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
      const snippet = (plain.match(/[^ ]{0,20}(?:冲突|先修|不符合|不允许|无法|失败|不足|已满|超出|请先|验证码|拒绝)[^ ]{0,30}/) || [])[0];
      return { ok: false, submitted: false, msg: (showMsg || alertMsg || snippet || '选课被教务拒绝').trim().slice(0, 120) };
    }

    // 4) 检测是否弹出"是否排队"的 confirm
    // 服务器返回 confirm("课程xxx 已满...是否排队？") → 需要再次 POST m=saveBksKcDl
    // 关键：第二次 POST 必须用响应页面里的新 token（第一次的 token 已被消耗）
    const isQueueConfirm = respText.includes('是否排队') && respText.includes('saveBksKcDl');
    if (!removal && isQueueConfirm) {
      await new Promise(r => setTimeout(r, 1500));
      // 从第一次 POST 响应中提取新 token（原 token 已被消耗）
      const newTokenMatch = respText.match(/name="token"\s+value="([^"]+)"/);
      if (!newTokenMatch) {
        // 旧 token 一次性已消耗，复用必失败——显式报错而非静默复用（OneTHU 实证修正）
        return { ok: false, msg: '排队页未返回新 token，请稍后重试' };
      }
      const queueFields = { ...postFields, m: 'saveBksKcDl' };
      queueFields.token = newTokenMatch[1];
      const queueResp = await fetch(BASE + '/xkBks.vxkBksXkbBs.do', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(queueFields),
      });
      if (!queueResp.ok) return { ok: false, msg: '排队提交 HTTP ' + queueResp.status };
      const qText = await readText(queueResp);
      const receipt = NX.courseActionReceipt(qText, queueFields.m);
      if (receipt) return { ok: true, submitted: true, confirmed: true, msg: receipt };
      if (qText.includes('加入队列成功')) return { ok: true, submitted: true, msg: '已加入候补队列' };
      if (qText.includes('选课成功')) return { ok: true, submitted: true, msg: '选课成功' };
      const qAlert = (qText.match(/alert\(["']([^"']{2,160})["']/) || [])[1];
      return { ok: false, unknown: true, msg: qAlert || '排队提交后响应无法识别' };
    }

    if (removal) {
      if (await NX.verifyRemoval(searchUrl, html, postFields.p_del_id)) {
        return { ok: true, submitted: true, msg: postFields.m === 'dlDelete' ? '已退出候补队列' : '退选成功' };
      }
      return { ok: false, unknown: true, msg: '教务未确认删除结果，请核对已选或候补列表' };
    }
    // 未知响应：不再假成功——标记 unknown 交调用方轮询确认（OneTHU xk-1.5.1）
    return {
      ok: false, submitted: false, unknown: true,
      msg: showMsg || alertMsg || ('响应无法识别：' + respText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)),
    };
  } catch (e) {
    console.error('[NextTHUxk] fetchFormSubmit ERROR:', e);
    return { ok: false, msg: e.message, ...(volunteerChange && postStarted ? { unknown: true } : {}) };
  }
};

// 轮询等待：总时长 >= 原固定 sleep，提前满足提前返回（平均省 1s+，最坏不劣于原来）
NX.pollUntil = async function (fn, delay, tries) {
  if (await fn()) return true;
  for (let i = 0; i < tries; i++) {
    await new Promise(r => setTimeout(r, delay));
    if (await fn()) return true;
  }
  return false;
};

// ─── 官方教评（#31：huangkaka666 油猴脚本 thu-course-helper 逆向实录）───
// 教务 AJAX：POST xgpg_xspjyxkt.do（cm=xgpg_qbkcmycdzbShow），GBK JSON，
// 教师粒度 fs1..fs7 分布（fs7 最高）。localStorage 按学期缓存（教评学期内
// 不变）；500ms 间隔由调用方节流（NX.ratingQueue 消费者）。
// 【特性冻结 2026-09-10】官方教评（#31）暂停：xgpg 端点对登录会话全 500（无登录态 curl 正常）。
// // 北大本科课在本系统里就是 0000xxxxx 编码，seq 90 族）打过去必 500，
// // 白白打爆服务端，直接跳过。
// NX.isRatingCovered = function (code) {
//   const c = String(code || '');
//   if (!c) return false;
//   if (NX.originOf && NX.originOf(c)) return false;
//   if (c.startsWith('0000')) return false;   // 北大本科数字编码块（00000042/00030052…）
//   return true;
// };

// // 油猴 thu-course-helper 缓存导入（零网络）：同源 localStorage 的
// // thu_course_ratings_official 形如 { 课号: { 教师名: { courseName, distribution,
// // total, average, highRatio } } }。它的「外挂」显示教评读的就是这份缓存——
// // xgpg 端点对登录会话全 500 的日子里（油猴自己采集同样死），这是唯一的活数据源。
// NX.importUserscriptRatings = function () {
//   const { state } = NX;
//   let data;
//   try { data = JSON.parse(localStorage.getItem('thu_course_ratings_official') || '{}'); } catch (e) { return 0; }
//   if (!data || typeof data !== 'object') return 0;
//   let cache = {};
//   try { cache = JSON.parse(localStorage.getItem('nx_ratings_' + (state.SEM || '')) || '{}'); } catch (e) {}
//   let n = 0;
//   for (const [code, teachers] of Object.entries(data)) {
//     if (!NX.isRatingCovered(code)) continue;
//     if (cache[code] && cache[code].length) continue;   // 自己抓过的数据优先
//     const rows = Object.entries(teachers || {}).map(([teacher, v]) => ({
//       code: String(code), name: String((v && v.courseName) || ''), teacher: String(teacher || ''),
//       department: '',
//       distribution: (v && Array.isArray(v.distribution)) ? v.distribution : [0,0,0,0,0,0,0],
//       total: (v && v.total) || 0, average: (v && v.average) || 0, highRatio: (v && v.highRatio) || 0,
//     })).filter(r => r.total > 0);
//     if (!rows.length) continue;
//     cache[code] = rows;
//     state._ratingCache[code] = rows;
//     n++;
//   }
//   if (n) {
//     try { localStorage.setItem('nx_ratings_' + (state.SEM || ''), JSON.stringify(cache)); } catch (e) {}
//     console.log(NX.TAG, '[NX-rating] 油猴缓存导入:', n, '门');
//     NX.setRatingChip('教评 ' + Object.keys(state._ratingCache).length, '#07c160');
//     try { NX.updateRatingBadges(); } catch (e) {}
//   }
//   return n;
// };

// // 教评可见状态徽章：面板头部小 chip——「教评 N」（已载 N 门）／「教评…」（抓取
// // 中）／「教评×」（熔断）／「教评?」（预热失败）。用户不开 F12 也能看到教评
// // 链路死活；点击在控制台打全量诊断（content.js 绑定）。
// NX.setRatingChip = function (text, color) {
//   try {
//     const el = NX.state && NX.state.$ && NX.state.$('nextthuxk-rating-tag');
//     if (!el) return;
//     el.style.display = 'inline';
//     el.textContent = text;
//     el.style.color = color || '';
//   } catch (e) {}
// };

// // 会话预热（#31 500 根因之一）：AJAX 数据接口 cm=xgpg_qbkcmycdzbData 依赖
// // 评教页面（cm=xgpg_qbkcmycdzbShow）GET 一次初始化的服务端会话状态——
// // 油猴作者 README 的使用流程就是「先打开评教页面再批量采集」。冷会话直
// // POST 实录 500。每会话一次，失败不阻断（仍试一次 AJAX）。
// NX.primeRatingSession = async function () {
//   const { state } = NX;
//   if (state._ratingPrimed) return state._ratingPrimed === 'ok';
//   const sem = state.SEM;
//   if (!sem || !state.BASE) return false;
//   try {
//     const ctl = new AbortController();
//     const timer = setTimeout(() => ctl.abort(), 15000);
//     const resp = await fetch(state.BASE + '/xkBks.xgpg_xspjyxkt.do?cm=xgpg_qbkcmycdzbShow&p_xnxq=' + encodeURIComponent(sem) + '&p_xslb=bks', {
//       credentials: 'include', signal: ctl.signal,
//     });
//     clearTimeout(timer);
//     state._ratingPrimed = resp.ok ? 'ok' : 'fail';
//   } catch (e) {
//     state._ratingPrimed = 'fail';
//   }
//   console.log(NX.TAG, '[NX-rating] 会话预热:', state._ratingPrimed);
//   if (state._ratingPrimed !== 'ok') NX.setRatingChip('教评?', '#ff9f1a');
//   return state._ratingPrimed === 'ok';
// };

// // 解析评教查询页返回的 HTML（油猴 scrapeRatings 双策略移植）：
// // ① EasyUI：tr.datagrid-row + td[field=jsm/kch/kcm/fs1..fs7]
// // ② 普通表：表头含「教师名」「分数1」，列 0序号 1院系 2教师名 3课号 4课名 5-11分数1-7
// // 返回 null=页面没有结果表（服务端未渲染，走 AJAX 兜底）；[]=查到了但无行（真无教评）
// NX.parseRatingTableHtml = function (html) {
//   if (!html) return null;
//   const doc = new DOMParser().parseFromString(html, 'text/html');
//   const easy = [...doc.querySelectorAll('tr.datagrid-row')];
//   if (easy.length) {
//     const out = [];
//     for (const row of easy) {
//       const teacher = row.querySelector('td[field="jsm"]')?.textContent.trim();
//       const code = row.querySelector('td[field="kch"]')?.textContent.trim();
//       if (!teacher || !code) continue;
//       const name = row.querySelector('td[field="kcm"]')?.textContent.trim() || '';
//       const distribution = [1,2,3,4,5,6,7].map(i => parseInt(row.querySelector('td[field="fs' + i + '"]')?.textContent.trim(), 10) || 0);
//       out.push({ code, name, teacher, department: '', distribution });
//     }
//     return out;
//   }
//   for (const table of [...doc.querySelectorAll('table')]) {
//     const headerText = table.querySelector('thead')?.textContent || table.textContent.slice(0, 300);
//     if (!headerText.includes('教师名') || !headerText.includes('分数1')) continue;
//     const out = [];
//     for (const row of table.querySelectorAll('tbody tr')) {
//       const cells = row.querySelectorAll('td');
//       if (cells.length < 12) continue;
//       const teacher = cells[2]?.textContent.trim();
//       const code = cells[3]?.textContent.trim();
//       if (!teacher || !code) continue;
//       const name = cells[4]?.textContent.trim() || '';
//       const distribution = [];
//       for (let i = 5; i <= 11; i++) distribution.push(parseInt(cells[i]?.textContent.trim(), 10) || 0);
//       out.push({ code, name, teacher, department: cells[1]?.textContent.trim() || '', distribution });
//     }
//     return out;
//   }
//   return null;
// };

// NX.ratingRowsOf = function (code, raw) {
//   const out = [];
//   for (const r of raw) {
//     const distribution = r.distribution || [];
//     const total = distribution.reduce((a, b) => a + b, 0);
//     const average = total > 0 ? distribution.reduce((s, v, i) => s + v * (i + 1), 0) / total : 0;
//     out.push({
//       code: String(r.code || code), name: String(r.name || ''), teacher: String(r.teacher || ''),
//       department: String(r.department || ''), distribution, total,
//       average: Math.round(average * 100) / 100,
//       highRatio: total > 0 ? Math.round(((distribution[5] + distribution[6]) / total) * 1000) / 1000 : 0,
//     });
//   }
//   return out;
// };

// NX.fetchRatings = async function (code) {
//   const { state } = NX;
//   const sem = state.SEM;
//   if (!sem) return [];
//   if (state._ratingDead) throw new Error('教评接口本会话不可用（已熔断）');
//   if (!NX.isRatingCovered(code)) return [];
//   state._ratingCache = state._ratingCache || {};
//   // 学期切换：内存缓存失效（localStorage 键本身按学期分）
//   if (state._ratingSem !== sem) { state._ratingCache = {}; state._ratingSem = sem; state._ratingTried = new Set(); }
//   if (code in state._ratingCache) return state._ratingCache[code];
//   const cacheKey = 'nx_ratings_' + sem;
//   let cache = {};
//   try { cache = JSON.parse(localStorage.getItem(cacheKey) || '{}'); } catch (e) {}
//   if (code in cache && Array.isArray(cache[code]) && cache[code].length) { state._ratingCache[code] = cache[code]; console.log(NX.TAG, '[NX-rating]', code, '命中localStorage缓存', cache[code].length, '行'); return cache[code]; }   // 空条目（历史毒化）当 miss 重拉
//   // 主路径（油猴脚本主用法）：cm=Show 查询页——服务端渲染结果表直接解析。
//   // 表单 method 未知 → GET（README 实证页面链接形态，全参数在 URL）和 POST
//   // （表单体携带查询字段）各试一次，谁出结果表谁赢。
//   const commit = (rows, via) => {
//     console.log(NX.TAG, '[NX-rating]', code, via, rows.length, '位教师');
//     NX.setRatingChip('教评 ' + Object.keys(state._ratingCache).length, '#07c160');
//     state._ratingCache[code] = rows;
//     if (rows.length) {
//       cache[code] = rows;
//       try { localStorage.setItem(cacheKey, JSON.stringify(cache)); } catch (e) {}
//     }
//     return rows;
//   };
//   const showUrl = state.BASE + '/xkBks.xgpg_xspjyxkt.do?cm=xgpg_qbkcmycdzbShow&p_xnxq=' + encodeURIComponent(sem)
//     + '&p_xslb=bks&query_kkdwnm=&query_jsm=&query_kch=' + encodeURIComponent(code)
//     + '&query_kcm=&page=1&rows=20';
//   const showBody = 'p_xnxq=' + encodeURIComponent(sem) + '&p_xslb=bks'
//     + '&query_kkdwnm=&query_jsm=&query_kch=' + encodeURIComponent(code) + '&query_kcm=&page=1&rows=20';
//   // ① GET：全参数进 URL（README 的页面链接就是 GET 形态）
//   try {
//     const html = await NX.fetchPage(showUrl);
//     if (!NX.isSsoLoginHtml(html) && !NX.isXkDeadHtml(html)) {
//       const raw = NX.parseRatingTableHtml(html);
//       if (raw !== null) return commit(NX.ratingRowsOf(code, raw), 'GET 查询页');
//       console.log(NX.TAG, '[NX-rating]', code, 'GET 查询页无结果表（前80字）:', html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80));
//     } else {
//       console.warn(NX.TAG, '[NX-rating]', code, 'GET 查询页会话死页 → POST');
//     }
//   } catch (e) {
//     console.warn(NX.TAG, '[NX-rating]', code, 'GET 查询页失败:', e.message);
//   }
//   // ② POST：表单提交重建（method=post 形态）
//   try {
//     const resp = await fetch(showUrl, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
//       body: showBody, credentials: 'include',
//     });
//     if (resp.ok) {
//       const html = new TextDecoder('gbk').decode(await resp.arrayBuffer());
//       const raw = NX.parseRatingTableHtml(html);
//       if (raw !== null) return commit(NX.ratingRowsOf(code, raw), 'POST 查询页');
//       console.log(NX.TAG, '[NX-rating]', code, 'POST 查询页无结果表（前80字）:', html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80));
//     } else {
//       console.warn(NX.TAG, '[NX-rating]', code, 'POST 查询页 HTTP', resp.status);
//     }
//   } catch (e) {
//     console.warn(NX.TAG, '[NX-rating]', code, 'POST 查询页失败:', e.message);
//   }
//   // ③ 兜底（油猴批采用法）：先预热评教页再打 Data AJAX（冷会话直 POST 实录 500）
//   await NX.primeRatingSession();
//   const url = state.BASE + '/xkBks.xgpg_xspjyxkt.do?cm=xgpg_qbkcmycdzbData&p_xnxq=' + encodeURIComponent(sem) + '&p_xslb=bks';
//   const body = 'cm=xgpg_qbkcmycdzbShow&p_xnxq=' + encodeURIComponent(sem) + '&p_xslb=bks'
//     + '&query_kkdwnm=&query_jsm=&query_kch=' + encodeURIComponent(code)
//     + '&query_kcm=&page=1&rows=20';   // 油猴实证值：rows=20
//   const resp = await fetch(url, {
//     method: 'POST',
//     headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest' },
//     body, credentials: 'include',
//   });
//   if (!resp.ok) {
//     console.warn(NX.TAG, '[NX-rating]', code, 'HTTP', resp.status);
//     if (resp.status === 500) {
//       // 熔断：500 = 服务端查询异常（外校课号/会话态）——继续打只会刷爆日志
//       // 和加重服务端负担。本会话不再尝试，下个会话自愈重试。
//       state._ratingDead = true;
//       state._ratingQueue = [];
//       NX.setRatingChip('教评×', '#ee4d4d');
//     }
//     throw new Error('HTTP ' + resp.status);
//   }
//   const text = new TextDecoder('gbk').decode(await resp.arrayBuffer());
//   let data;
//   try { data = JSON.parse(text); } catch (e) {
//     console.warn(NX.TAG, '[NX-rating]', code, '非JSON响应（前120字）:', text.replace(/<[^>]+>/g, ' ').trim().slice(0, 120));
//     throw new Error('教评接口返回非JSON（会话或接口异常）');   // 抛错：批量层记 tried 本会话不重打；绝不把异常页缓存成「无数据」
//   }
//   const out = [];
//   if (data && Array.isArray(data.rows)) {
//     for (const row of data.rows) {
//       const distribution = [1,2,3,4,5,6,7].map(i => parseInt(row['fs' + i], 10) || 0);
//       const total = distribution.reduce((a, b) => a + b, 0);
//       const average = total > 0 ? distribution.reduce((s, v, i) => s + v * (i + 1), 0) / total : 0;
//       out.push({
//         code: String(row.kch || ''), name: String(row.kcm || ''), teacher: String(row.jsm || ''),
//         department: String(row.kkdwmc || ''), distribution, total,
//         average: Math.round(average * 100) / 100,
//         highRatio: total > 0 ? Math.round(((distribution[5] + distribution[6]) / total) * 1000) / 1000 : 0,
//       });
//     }
//   }
//   state._ratingCache[code] = out;
//   if (out.length) {
//     cache[code] = out;
//     try { localStorage.setItem(cacheKey, JSON.stringify(cache)); } catch (e) {}
//   }
//   return out;
// };

// // 批量拉（去重 + 500ms 间隔顺序消费；失败课号会话内不重打）
// NX.fetchRatingsBatch = function (codes) {
//   const state = NX.state;
//   if (state._ratingDead) return;   // 500 熔断后本会话静默
//   if (!state._userscriptImported) {
//     state._userscriptImported = true;
//     try { NX.importUserscriptRatings(); } catch (e) {}
//   }
//   state._ratingCache = state._ratingCache || {};
//   state._ratingTried = state._ratingTried || new Set();
//   state._ratingInflight = state._ratingInflight || new Set();
//   const queue = state._ratingQueue || (state._ratingQueue = []);
//   const need = codes.filter(c => c
//     && NX.isRatingCovered(c)
//     && !(c in state._ratingCache)
//     && !state._ratingTried.has(c)
//     && !queue.includes(c)
//     && !state._ratingInflight.has(c));   // 在飞去重（渲染重入竞态实锤：00040172 连打两次）
//   if (!need.length) return;
//   queue.push(...need);
//   if (state._ratingBusy) return;
//   state._ratingBusy = true;
//   NX.setRatingChip('教评…', '#8e8e93');
//   (async () => {
//     try {
//     for (;;) {
//       const code = queue.shift();
//       if (!code) break;
//       state._ratingInflight.add(code);
//       try {
//         state._ratingCache[code] = await NX.fetchRatings(code);
//         console.log(NX.TAG, '[NX-rating]', code, '→', (state._ratingCache[code] || []).length, '位教师');
//       }
//       catch (e) { state._ratingTried.add(code); console.warn(NX.TAG, '[NX-rating]', code, '失败:', e.message); }
//       state._ratingInflight.delete(code);
//       if (state._ratingDead) { queue.length = 0; break; }   // 500 熔断即收队，不再打爆服务端
//       // 原地更新徽章（不整列表重渲——innerHTML 重建会丢滚动位置，
//       // 且无参 renderCourses() 会把 _lastRendered 打成 [] 制造静默死循环）
//       try { NX.updateRatingBadges(); } catch (e) {}
//       await new Promise(r => setTimeout(r, 500));
//     }
//     } finally {
//       // finally 复位：循环体任何一环抛错（历史实锤：_ratingInflight 未初始化
//       // TypeError）都不能把 _ratingBusy 永久钉死——那是教评整链路静默死亡的开始
//       state._ratingBusy = false;
//     }
//   })();
// };

// NX.ratingOf = function (code, teacher) {
//   const rows = (NX.state._ratingCache || {})[code];
//   if (!rows || !rows.length) return null;
//   const t = String(teacher || '').trim();
//   if (t) {
//     const hit = rows.find(x => x.teacher === t) || rows.find(x => x.teacher.includes(t) || t.includes(x.teacher));
//     if (hit) return hit;
//   }
//   return rows.reduce((best, x) => (x.total > best.total ? x : best), rows[0]);
// };

NX.submitCourse = async function (code, seq, zy, flag) {
  const { state, fetchFormSubmit, fetchSelectedCourses } = NX;
  if (state._applyingPlan) return { ok: false, msg: '请等待志愿调整完成后再选课' };
  const { SEM, BASE } = state;
  if (flag === 'rx' && (zy === 0 || zy === '0')) {
    return { ok: false, msg: '任选优先志愿由教务认定，不能作为普通志愿提交' };
  }
  zy = NX.ordinaryRank(zy);
  if (zy === null) return { ok: false, msg: '请先选择第一、第二或第三志愿' };
  flag = flag || 'bx';
  const mSearch = { bx: 'bxSearch', xx: 'xxSearch', rx: 'rxSearch', ty: 'tySearch' }[flag] || 'bxSearch';
  const mVal = { bx: 'saveBxKc', xx: 'saveXxKc', rx: 'saveRxKc', ty: 'saveTyKc' }[flag] || 'saveBxKc';
  const extra = flag === 'rx' ? '&is_zyrxk=1' : '';
  const searchUrl = BASE + '/xkBks.vxkBksXkbBs.do?m=' + mSearch + '&p_xnxq=' + SEM + '&tokenPriFlag=' + flag + extra;
  const idName = { bx: 'p_bxk_id', xx: 'p_xxk_id', rx: 'p_rx_id', ty: 'p_rxTy_id' }[flag];
  const zyName = { bx: 'p_bxk_xkzy', xx: 'p_xxk_xkzy', rx: 'p_rx_xkzy', ty: 'p_rxTy_xkzy' }[flag];
  const fields = { m: mVal, p_xnxq: SEM, tokenPriFlag: flag, page: '' };
  fields[idName] = SEM + ';' + code + ';' + seq + ';';
  fields[zyName] = String(zy);
  if (flag === 'rx') { fields.is_zyrxk = '1'; fields.p_rxklxm = ''; }
  if (flag === 'ty') { fields.rxTyType = ''; }
  const res = await fetchFormSubmit(searchUrl, fields);
  if (res.confirmed || (!res.submitted && !res.unknown)) return res;
  // 轮询验证：已选列表或候补队列中出现即视为成功（总等待 ≥ 原 2s 固定延时）
  const hitSel = () => fetchSelectedCourses().then(sel =>
    sel.some(s => s.code === code && NX.normSeq(s.seq) === NX.normSeq(seq)));
  if (await NX.pollUntil(hitSel, 700, 3)) return { ok: true, msg: '选课成功' };
  // 已满课提交后可能进入候补队列而非直接选上
  const cand = await NX.fetchCandidateCourses();
  const foundQueue = cand.some(s => s.code === code && NX.normSeq(s.seq) === NX.normSeq(seq));
  return foundQueue ? { ok: true, msg: '已加入候补队列' } : { ok: false, msg: res.unknown ? res.msg : '选课未生效，请确认课程类型是否正确' };
};

NX.dropCourse = async function (code, seq) {
  const { state, fetchFormSubmit, fetchSelectedCourses } = NX;
  if (state._applyingPlan) return { ok: false, msg: '请等待志愿调整完成后再退课' };
  const { SEM, BASE } = state;
  const isSameSection = c => c.code === code && NX.normSeq(c.seq) === NX.normSeq(seq);
  if (state.allCourses.some(c => c.selected && c.withdrawLocked && isSameSection(c))) {
    return { ok: false, msg: '教务标记该课不可退选' };
  }
  // 判断是候补课程还是已选课程
  const cand = state.candidateCourses || [];
  const isQueue = cand.some(c => c.code === code && NX.normSeq(c.seq) === NX.normSeq(seq));   // 归一：格式不齐时误路由退选 API
  if (isQueue) {
    // 候补课程：m=dlDelete，从 dlSearchTab 页面拿 token
    const searchUrl = BASE + '/xkBks.vxkBksXkbBs.do?m=dlSearchTab&p_xnxq=' + SEM;
    return fetchFormSubmit(searchUrl, {
      m: 'dlDelete', p_xnxq: SEM, page: '',
      'p_del_id': SEM + ';' + code + ';' + seq + ';',
    });
  }
  // 已选课程：m=deleteYxk
  const searchUrl = BASE + '/xkBks.vxkBksXkbBs.do?m=yxSearchTab&p_xnxq=' + SEM + '&tokenPriFlag=yx';
  return fetchFormSubmit(searchUrl, {
    m: 'deleteYxk', p_xnxq: SEM, page: '',
    tokenPriFlag: 'yx', tk: '', jhzy_kch: '', jhzy_kxh: '', jhzy_zy: '',
    'p_del_id': SEM + ';' + code + ';' + seq + ';',
  });
};

NX.changeVolunteer = async function (code, seq, targetZy) {
  targetZy = NX.ordinaryRank(targetZy);
  if (targetZy === null) return { ok: false, msg: '只能调整到第一、第二或第三志愿' };
  const { state, fetchFormSubmit } = NX;
  const { SEM, BASE } = state;
  const isCurrent = NX.semesterGuard();
  const expired = { ok: false, msg: '学期已切换，请在原学期核对志愿' };
  const searchUrl = BASE + '/xkBks.vxkBksXkbBs.do?m=yxSearchTab&p_xnxq=' + SEM + '&tokenPriFlag=yx';
  const res = await fetchFormSubmit(searchUrl, {
    m: 'changeZY', p_xnxq: SEM, tokenPriFlag: 'yx', page: '',
    tk: '', jhzy_kch: code, jhzy_kxh: seq, jhzy_zy: String(targetZy),
  }, { isCurrent });
  if (!isCurrent()) return expired;
  if (!res.submitted && !res.unknown) return { ok: false, msg: res.msg || '志愿调整提交失败' };
  let observed = null;
  const confirmed = await NX.pollUntil(async () => {
    if (!isCurrent()) return false;
    const selected = await NX.fetchSelectedCourses({ authoritativeOnly: true });
    if (!isCurrent()) return false;
    const row = selected.find(c => c.code === code && NX.normSeq(c.seq) === NX.normSeq(seq));
    observed = NX.officialRank(row);
    return observed === Number(targetZy);
  }, 500, 3);
  if (!isCurrent()) return expired;
  if (confirmed) return { ok: true, msg: '志愿已调整为第' + targetZy + '志愿' };
  return { ok: false, msg: observed === 0 ? '教务当前显示任选优先志愿' : observed ? '志愿调整未确认，教务当前显示第' + observed + '志愿' : '暂未读到教务志愿结果，请刷新已选课程核对' };
};

NX.fetchSelectedCourses = async function ({ authoritativeOnly = false } = {}) {
  const { state, fetchPage } = NX;
  if (!state.isZhjwxk) return [];
  const { SEM, BASE } = state;
  try {
    const _t = Date.now();
    const html = await fetchPage(BASE + '/xkBks.vxkBksXkbBs.do?m=yxSearchTab&p_xnxq=' + SEM + '&tokenPriFlag=yx&_t=' + _t);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const zyMap = {};
    const zyRe = /\[\s*"(\d+),(\d+)"\s*,\s*"(\d+)"\s*,\s*"(\d+)"\s*,\s*"([^"]*)"\s*,\s*"[^"]*"\s*\]/g;
    let zm;
    while ((zm = zyRe.exec(html)) !== null) {
      const [_, code, seq, zy, typeCode, isSports] = zm;
      const typeLabel = isSports === '是' ? '体育' : ({ '006': '必修', '008': '限选', '007': '任选' }[typeCode] || '');
      zyMap[code + '_' + NX.normSeq(seq)] = { zy: NX.ordinaryRank(zy), typeCode, typeLabel };
    }
    const rows = doc.querySelectorAll('tr.trr2');
    const selected = [];
    rows.forEach(row => {
      const radio = row.querySelector('input[name="p_del_id"]');
      const val = radio?.getAttribute('value') || '';
      const parts = val.split(';');
      const tds = row.querySelectorAll('td');
      const cell = i => (tds[i]?.textContent || '').trim().replace(/\s+/g, ' ');
      const withdrawLocked = /^不可退(?:课|选)?$/.test(cell(0));
      // 教务为不可退课程省略 p_del_id，当前表格仍提供独立课号、课序列。
      const code = parts[1] || (withdrawLocked && /^\d{8}$/.test(cell(3)) ? cell(3) : '');
      const seq = parts[2] || (withdrawLocked && /^\d+$/.test(cell(5)) ? cell(5) : '');
      if (!code || !seq) return;
      const zyInfo = zyMap[code + '_' + NX.normSeq(seq)] || {};
      const cell2 = cell(2) || '';
      const zyFromCell = cell2.match(/第\s*([一二三123])\s*志愿/);
      const cellZy = zyFromCell ? ({ '一': 1, '二': 2, '三': 3 }[zyFromCell[1]] || Number(zyFromCell[1])) : null;
      const isSportsCourse = !cell(1) && zyFromCell;
      const priorityVolunteer = /^(?:任选)?优先志愿$/.test(cell2.replace(/\s/g, '')) && (cell(1) === '任选' || zyInfo.typeCode === '007');
      const zyNum = priorityVolunteer ? 0 : (cellZy ?? zyInfo.zy ?? null);
      const typeLabel = isSportsCourse ? '体育' : (cell(1) || zyInfo.typeLabel || '');
      // 2026-2027-1 起已选表列序变更（OneTHU 样本实证）：课号独立成列 →
      // cell(3)=课号、cell(4)=课名。自适应取第一个非纯数字候选格，新旧列序
      // 通吃——否则预览课表整屏课号（OneTHU 实测事故，同款）。
      const nameCell = [cell(4), cell(3)].find(x => x !== '' && !/^\d+$/.test(x)) || '';
      selected.push({
        code, seq, name: nameCell || cell(1), teacher: cell(7) || cell(2),
        time: cell(6) || cell(3), credits: NX.creditsOf(code, parseFloat(cell(8) || cell(4)) || 0),
        typeLabel,
        zy: zyNum,
        priorityVolunteer, withdrawLocked,
        typeCode: priorityVolunteer ? '007' : isSportsCourse ? 'ty'
          : (zyInfo.typeCode || ({ '必修': '006', '限选': '008', '任选': '007', '体育': 'ty' })[typeLabel] || ''),
      });
    });
    console.log(NX.TAG, 'selected courses:', selected.length);
    if (authoritativeOnly) return selected;
    if (!selected.length) {
      // 兜底（v1.4.9）：已选查询页拿不到行（选课阶段切换/页面变更/WebVPN）时，
      // 改用一级课表重建已选清单（code+seq+类型全集，志愿号留空，本地标注仅用于估算）
      console.warn(NX.TAG, 'yxSearchTab empty → falling back to level table');
      return await NX.overrideFromWholeTT(await NX.fallbackSelectedFromLevelTable());
    }
    // 整体课表正源覆盖（#46）：yxSearchTab 时间列脏数据（错日/教师缺失），
    // 以 ztkbSearch 格子 id 为准刷新 time/teacher
    return await NX.overrideFromWholeTT(selected);
  } catch (e) {
    console.warn(NX.TAG, 'fetch selected:', e);
    if (authoritativeOnly) return [];
    try { return await NX.overrideFromWholeTT(await NX.fallbackSelectedFromLevelTable()); } catch (e2) { return []; }
  }
};

// ─── 已选课程兜底：一级课表（v1.4.9）─────────────────────────
NX.fallbackSelectedFromLevelTable = async function () {
  const map = await NX.fetchLevelTable();
  const out = [];
  for (const key in map) {
    const i = key.indexOf('_');
    const code = key.slice(0, i);
    const seq = key.slice(i + 1) || '0';
    const info = map[key];
    out.push({
      code, seq, name: '', teacher: '', time: '', credits: NX.lastDigitCredits(code) ?? 0,
      typeLabel: info.typeLabel, typeCode: info.typeCode || '',
      zy: null, fromLevelTable: true,
    });
  }
  console.log(NX.TAG, 'selected fallback (level table):', out.length);
  return out;
};

// （此位置曾有 encodeURIComponent 旧版 fetchLevelTable 死副本，已删——真实实现在下方 applyLevelMap 区块）
NX.fetchCourseDetail = async function (teacherId, code) {
  const { state, fetchPage } = NX;
  if (!state.isZhjwxk) return null;
  const url = state.BASE + '/js.vjsKcbBs.do?m=showToXs&p_id=' + encodeURIComponent(teacherId + ';' + code);
  try {
    const html = await fetchPage(url);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const table = doc.querySelector('form table table.table-striped') || doc.querySelector('form table.table-striped') || doc.querySelector('table.table-striped');
    if (!table) return null;
    const rows = table.querySelectorAll('tr');
    const fields = {};
    const skipLabels = new Set(['课程名', '课程号']);
    rows.forEach(tr => {
      const tds = tr.querySelectorAll('td');
      if (tds.length < 2) return;
      const l1 = tds[0]?.textContent?.trim().replace(/：/g, '') || '';
      const v1 = tds[1]?.textContent?.trim() || '';
      if (l1 && v1 && l1.length < 20 && !/^\d+$/.test(l1) && !skipLabels.has(l1)) fields[l1] = v1;
      if (tds.length >= 4) {
        const l2 = tds[2]?.textContent?.trim().replace(/：/g, '') || '';
        const v2 = tds[3]?.textContent?.trim() || '';
        if (l2 && v2 && l2.length < 20 && !/^\d+$/.test(l2) && !skipLabels.has(l2)) fields[l2] = v2;
      }
    });
    return fields;
  } catch (e) { console.warn(NX.TAG, 'detail fetch:', e); return null; }
};

// ─── Queue Data (课余量 + 排队人数) ──────────────────────────

// ─── 课余量/排队（xk-1.5.1 改造：池内按需 API 同步，替代整库 320 页硬爬）──
// 旧版 kylSearch 全量翻页（≤320 页 ≈ 325 请求）已删——任何数据都不整库预爬。
// 新流（传池内课程）：xkqkSearch 首页 1 个请求（阶段探测 + token）→ 池内课程
// 逐门 kylSearch POST（p_kch 精确，1 课 1 请求，5 并发微错峰）→ 排队人数
// selectBksDlCount 批 100（池内 keys，通常 1 个请求）。搜索结果的余量由
// kkxxSearch 行自带（remaining/gradRemaining 列），不经此路。
NX.fetchQueueData = async function (courses = [], { targeted = false } = {}) {
  const { state, fetchPage } = NX;
  if (!state.isZhjwxk) return { map: {}, phase: false };
  const { SEM, BASE } = state;
  try {
    const firstHtml = await fetchPage(BASE + '/xkBks.vxkBksXkbBs.do?m=xkqkSearch&p_xnxq=' + SEM);
    if (!firstHtml.includes('gridData') || firstHtml.includes('accessDenied')) return { map: {}, phase: false };
    const narrow = targeted && state.isQueuePhase;
    const pool = narrow ? courses : (targeted ? state.allCourses : courses).concat(state.stageCart || []);
    const codes = [...new Set(pool.map(c => String(c.code || '').trim()).filter(Boolean))];
    const wanted = narrow ? new Set(codes) : null;
    const gridRegex = /\[\s*"(\d+)"\s*,\s*"([^"]*?)"\s*,\s*"[^"]*?"\s*,\s*"(\d*)"\s*,\s*"(\d*)"\s*,\s*"[^"]*?"\s*,\s*"[^"]*?"\s*\]/g;
    const map = {};
    let gm;
    while ((gm = gridRegex.exec(firstHtml)) !== null) {
      if (wanted && !wanted.has(gm[1])) continue;
      const key = gm[1] + '_' + (NX.normSeq ? NX.normSeq(gm[2]) : gm[2]);   // 段号归一（前导零）
      map[key] = { code: gm[1], seq: gm[2], qCapacity: parseInt(gm[3]) || 0, qRemaining: parseInt(gm[4]) || 0, qQueue: 0 };
    }
    const token = (firstHtml.match(/name="token"\s+value="([^"]+)"/) || [])[1] || '';
    const formAction = BASE + '/xkBks.vxkBksJxjhBs.do';
    if (token) {
      // 池内课程逐门精确查（p_kch）：1 课 1 请求，绝不翻页连发。
      // 查询集并入暂存课（用户实锤「暂存区不显示当前课余量，要点跳转才能
      // 看到」：不在搜索池里的课就永远不进 kyl 查询集，余量徽章恒空）。
      // 草稿课号不并：草稿列表行已不显示课余量，预览课表走池行合成兜底。
      const kylPost = async (code, page) => {
        const body = new URLSearchParams({
          m: 'kylSearch', page: String(page), token,
          'p_sort.p1': '', 'p_sort.p2': '', 'p_sort.asc1': 'true', 'p_sort.asc2': 'true',
          p_xnxq: SEM, pathContent: '',
          p_kch: code, p_kxh: '', p_kcm: '', p_skxq: '', p_skjc: '', bt: '',
        });
        const resp = await fetch(formAction, { method: 'POST', credentials: 'include', body });
        const buf = await resp.arrayBuffer();
        return new TextDecoder('gbk').decode(buf);
      };
      const re = /\[\s*"(\d+)"\s*,\s*"([^"]*?)"\s*,\s*"[^"]*?"\s*,\s*"(\d*)"\s*,\s*"(\d*)"\s*,\s*"[^"]*?"\s*,\s*"[^"]*?"\s*\]/g;
      const mergeGrid = html => {
        let n = 0, pm;
        re.lastIndex = 0;
        while ((pm = re.exec(html)) !== null) {
          if (wanted && !wanted.has(pm[1])) continue;
          const key = pm[1] + '_' + (NX.normSeq ? NX.normSeq(pm[2]) : pm[2]);
          if (!map[key]) { map[key] = { code: pm[1], seq: pm[2], qCapacity: parseInt(pm[3]) || 0, qRemaining: parseInt(pm[4]) || 0, qQueue: 0 }; n++; }
        }
        return n;
      };
      await NX.runPool(codes, 5, async (code, idx) => {
        await new Promise(r => setTimeout(r, 30 * (idx % 5)));   // 微错峰（40/74 教训）
        try {
          // 翻页（OneTHU getXkQueueData 同款，页号从 0 起）：单课号也可能几十
          // 班——形势与政策(10680101) 一班一师全学期 ~40 班，一页装不下，只取
          // 第 1 页会漏后半教师（用户实锤王洪川班查不到余量）。页数按分页器
          // 「共N页」，单课号上限 10 页防失控。
          const firstHtml = await kylPost(code, 0);
          if (!firstHtml.includes('gridData')) return;
          mergeGrid(firstHtml);
          const totalPages = Math.min(parseInt((firstHtml.match(/共\s*(\d+)\s*页/) || [])[1], 10) || 1, 10);
          for (let p = 1; p < totalPages; p++) {
            const html = await kylPost(code, p);
            if (!html.includes('gridData')) break;
            if (mergeGrid(html) === 0) break;
          }
        } catch (e) { console.warn(NX.TAG, 'kyl code', code, e); }
      });
    }
    // 排队人数（selectBksDlCount 批 100；只查池内 keys；连败 3 批熔断）
    const parts = Object.values(map).map(q => SEM + '_' + q.code + '_' + q.seq);
    const batchSize = 100;
    const batches = [];
    for (let i = 0; i < parts.length; i += batchSize) batches.push(parts.slice(i, i + batchSize));
    let qFailStreak = 0; let qFailWarned = false;
    await NX.runPool(batches, 4, async kcMsg => {
      if (qFailStreak >= 3) return;
      try {
        const qResp = await fetch(BASE + '/xkBks.vxkBksXkbBs.do?m=selectBksDlCount&kc_message=' + encodeURIComponent(kcMsg.join(';')), {
          credentials: 'include',
        });
        if (!qResp.ok) { qFailStreak++; return; }
        const qText = new TextDecoder('gbk').decode(await qResp.arrayBuffer());
        const qData = JSON.parse(qText);
        if (Array.isArray(qData)) {
          qData.forEach(obj => {
            const key = obj.kch + '_' + NX.normSeq(obj.kxh);   // 课序号归一（前导零跨页不一致）
            if (map[key]) map[key].qQueue = parseInt(obj.dlrs) || 0;
          });
          qFailStreak = 0;
        }
      } catch (e) {
        qFailStreak++;
        if (!qFailWarned && qFailStreak >= 3) {
          qFailWarned = true;
          console.warn(NX.TAG, 'queue count batches keep failing — session may be invalidated');
          if (!NX.state.fetchWarn) NX.state.fetchWarn = '排队人数获取失败（WebVPN 会话已失效）——请退出 WebVPN 重新登录';
        }
      }
    });
    console.log(NX.TAG, 'queue data (pool-sync):', Object.keys(map).length, 'courses');
    return { map, phase: true };
  } catch (e) {
    console.warn(NX.TAG, 'queue data fetch:', e);
    return { map: {}, phase: false, notice: e.reason ? e.message : '' };
  }
};

// ─── Candidate Courses (候补队列) ─────────────────────────────

NX.fetchCandidateCourses = async function () {
  const { state, fetchPage } = NX;
  if (!state.isZhjwxk) return [];
  const { SEM, BASE } = state;
  try {
    // 双解码抓取（OneTHU reqwest 自动转码等价）：GBK/UTF-8 各解各解析，
    // 按行数选优——站点无论哪种编码，行都在，「吃行」不可能再发生。
    // dlSearch 阶段未开放时服务器直接 500（用户实机日志实锤）——任何失败
    // 都不提前放弃，降级进 kbSearch 课表兜底链
    let dual = null;
    try {
      dual = await NX.fetchPageDual(BASE + '/xkBks.vxkBksXkbBs.do?m=dlSearch&p_xnxq=' + SEM);
    } catch (e) {
      console.warn(NX.TAG, 'dlSearch failed (' + e.message + ') → 课表兜底');
    }
    const parseDl = html => {
      const out = [];
      const rowRe = /<tr[^>]*class="trr[12]"[^>]*>([\s\S]*?)<\/tr>/g;
      let m;
      while ((m = rowRe.exec(html)) !== null) {
        const tds = [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(t => t[1].replace(/<[^>]*>/g, '').trim());
        if (tds.length < 7) continue;
        const td = i => tds[i] || '';
        const typeLabel = td(0);
        const zyStr = td(1);
        const code = td(2);
        const name = td(3);
        const seq = td(4);
        const queueTotal = parseInt(td(5)) || 0;
        const myPos = parseInt(td(6)) || 0;
        const time = td(7) || '';
        const teacher = td(8) || '';
        if (!code || !name) continue;
        // 表头行拦截（用户实锤「候选把 课程名·老师 标题栏当一门课」）：行类
        // 放宽 trr[12] 是为了防新学期改行类，但 trr1=表头（OneTHU 样本同证）
        // ——「课号/课程名称」是中文照样过上面的非空校验。课号必须码型。
        if (!/^[A-Za-z0-9]+$/.test(code) || !/\d/.test(code)) continue;
        const priorityVolunteer = typeLabel === '任选' && /^(?:任选)?优先志愿$/.test(zyStr.replace(/\s/g, ''));
        const zyNum = zyStr.match(/第\s*([一二三1-3])\s*志愿/);   // 一二三/1-3 两种写法都收
        const typeCode = typeLabel === '必修' ? '006' : typeLabel === '限选' ? '008' : typeLabel === '体育' ? 'ty' : '007';
        out.push({
          code, seq: seq || '0', name, teacher, time,
          credits: NX.lastDigitCredits(code) ?? 0, typeLabel, typeCode,
          priorityVolunteer,
          zy: priorityVolunteer ? 0 : zyNum ? ({ '一': 1, '二': 2, '三': 3 }[zyNum[1]] || Number(zyNum[1])) : null,
          queueTotal, myPos,
          isCandidate: true,
          selected: false,
        });
      }
      return out;
    };
    if (dual && dual.gbk.includes('accessDenied') && dual.utf8.includes('accessDenied')) return [];
    const candidates = dual ? NX.pickDecoded(parseDl, dual) : [];
    console.log(NX.TAG, 'candidate courses:', candidates.length);
    // dlSearch 零行 → 一级课表（kbSearch）兜底（OneTHU getQueueStatus 语义：
    // 「队列功能未开放」提示页/任何零行场景——用户语义：官网课表能看到排队课
    // 就从课表爬；课表也没有就安静空着不报错）
    if (!candidates.length) {
      try {
        // kbSearch 双解码：脚本块「候选：」中文标记只在正确解码下能被正则命中
        // （「候选：」→ 错误解码下变乱码 → 0 命中，天然判别器）
        const kbDual = await NX.fetchPageDual(BASE + '/xkBks.vxkBksXkbBs.do?m=kbSearch&p_xnxq=' + SEM);
        const kbCand = NX.pickDecoded(h => NX.parseTimetableCandidates(h), kbDual);
        console.log(NX.TAG, 'dlSearch empty → kbSearch candidates:', kbCand.length);
        if (kbCand.length) return await NX.overrideFromWholeTT(kbCand);
        // 诊断（OneTHU zhjwxkDebug 语义）：0 命中时把页面形态留在控制台
        console.warn(NX.TAG, 'kbSearch 0 candidates: gbk len', kbDual.gbk.length, 'utf8 len', kbDual.utf8.length, 'p_id blocks:', (kbDual.gbk.match(/p_id=/g) || []).length);
      } catch (e) { console.warn(NX.TAG, 'kbSearch fallback:', e); }
    }
    // 候补行同样以整体课表为正源（dlSearch 时间列与 yxSearchTab 同源同病）
    return await NX.overrideFromWholeTT(candidates);
  } catch (e) {
    console.warn(NX.TAG, 'candidate fetch:', e);
    return [];
  }
};

// 候补课元数据回填（OneTHU 同款：每门按课号单查一页，非全目录爬）：
// dlSearch/kbSearch 行天生缺学分/容量——逐门 kch 精确查一页补齐，
// 概率网格/学分统计/余量徽章即刻可用。
// ─── 一级课表（课程类型源：必修/限选/任选/体育）──────────────────
// v1.5.0 fetchLevelTable 移植 + 编码修正：pathContent='一级课表' 必须 GBK
// 百分号编码（OneTHU client.ts:1221 注释——UTF-8 直发教务解乱码取不到页，
// v1.5.0 用的 encodeURIComponent 是 UTF-8 → 一级课表页从来拿不到 →
// 目录行 attr 恒空 → 必修/限选/体育 chip 全空转）。1 请求，launch 拉 1 次。
NX.fetchLevelTable = async function () {
  const { state } = NX;
  if (!state.isZhjwxk) return {};
  const { SEM, BASE } = state;
  try {
    const url = BASE + '/xkBks.vxkBksXkbBs.do?p_xnxq=' + SEM + '&pathContent=' + NX.gbkPercentEncode('一级课表');
    const dual = await NX.fetchPageDual(url).catch(async () => null);
    const html = dual ? (dual.gbk.includes('trr2') || dual.gbk.includes('trr1') ? dual.gbk : dual.utf8) : await NX.fetchPage(url);
    const map = {};
    const rowRe = /<tr[^>]*class="trr[12]"[^>]*>([\s\S]*?)<\/tr>/g;
    let m;
    while ((m = rowRe.exec(html)) !== null) {
      const cells = [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(t => t[1].replace(/<[^>]*>/g, '').trim().replace(/\s+/g, ' '));
      let code = '', seq = '', attr = '';
      for (let i = 0; i < cells.length; i++) {
        if (/^\d{8}$/.test(cells[i]) && !code) {
          code = cells[i]; seq = cells[i + 1] || '0';
          attr = cells[i + 2] || '';
          if (!/^(必修|限选|任选)$/.test(attr)) attr = '';
        }
      }
      if (!code) continue;
      const isSports = !attr;
      const typeLabel = isSports ? '体育' : attr;
      const typeCode = isSports ? 'ty' : attr === '必修' ? '006' : attr === '限选' ? '008' : '007';
      map[code + '_' + NX.normSeq(seq)] = { typeCode, typeLabel, attr };   // 键归一（课序号跨页前导零不一致）
    }
    console.log(NX.TAG, 'level table:', Object.keys(map).length, 'courses');
    return map;
  } catch (e) { console.warn(NX.TAG, 'level table:', e); return {}; }
};

// 行类型补齐：服务器搜索行/池行从 levelMap 拿 attr/typeLabel/typeCode
// （kkxxSearch 行没有类型列——类型只在一级课表；体育课一级课表无 attr 标记）
NX.applyLevelMap = function (rows) {
  const state = NX.state;
  const map = state.levelMap || {};
  // v1.5.0 mergeStaticData 末块同款：培养方案按课号回填 attr。kkxxSearch
  // 网格没有属性列（OneTHU/v1.5.0 解析器都置 attr=''），方案内课（微积分等
  // 必修）的三行网格全靠这条——重写时被我弄丢，用户十三报实锤「除已选外
  // 只剩任选」。方案外课维持任选（本来就该这么选）。
  // planData 晚到/刷新时重建索引（启动竞态：首次调用可能先于 planData 就位，
  // 空索引曾被永久缓存——方案回填整条死链）
  if (!state._planAttrByCode || state._planAttrSrc !== state.planData) {
    const pa = {};
    (state.planData || []).forEach(p => { if (p.code && p.attr) pa[p.code] = p.attr; });
    state._planAttrByCode = pa;
    state._planAttrSrc = state.planData;
  }
  const planAttr = state._planAttrByCode;
  (rows || []).forEach(c => {
    const e = map[c.code + '_' + NX.normSeq(c.seq)];
    if (e) {
      if (e.attr) c.attr = e.attr;
      // 一级课表是课程默认属性，已选课可能按其他允许的属性填报志愿。
      if (c.selected && (c.priorityVolunteer || (c.zy > 0 && c.typeCode))) return;
      c.typeLabel = e.typeLabel;
      c.typeCode = e.typeCode;
    } else if (!c.attr && planAttr[c.code]) {
      c.attr = planAttr[c.code];
    }
  });
  return rows;
};

// ─── 预选分类页属性（用户十三报「这像话吗」终修）──────────────────
// 存档实证（体育_files/xkBks.vxkBksXkbBs.html 等）：预选页分类 tab =
//   bxSearch(必修)/xxSearch(限选)/rxSearch(任选)/tySearch(体育)，
//   首页 GET（…?m=bxSearch&p_xnxq=SEM&tokenPriFlag=bx），翻页 = POST 表单
//   （turn(p): frm.page=p; frm.m=xxSearch; submit，带 token）。
//   行格式 [选择, 课程号, 课序号, 课程名, 选课志愿, 课余量, 时间, 教师, …]。
// 课在哪页就是什么属性——必修/限选 tab 是本生方案级列表（小，全量抓）；
// 任选 tab 全校选修（几十页）不抓：attr 缺省即任选；体育 tab 19 页 361 门
// 不抓：isSportsCourse 名称/院系启发覆盖。两条 tab 合计个位数请求。
NX.fetchCategoryAttrs = async function () {
  const { state, fetchPage } = NX;
  const BASE = state.BASE, SEM = state.SEM;
  const out = {};
  const tabs = [
    { m: 'bxSearch', flag: 'bx', attr: '必修', code: '006' },
    { m: 'xxSearch', flag: 'xx', attr: '限选', code: '008' },
  ];
  const parseRows = html => {
    const rows = [];
    for (const seg of html.match(/gridData\w*\s*=\s*\[[\s\S]*?\];/g) || []) {
      const re = /\[\s*"[^"]*"\s*,\s*"([A-Za-z0-9]+)"\s*,\s*"([^"]*)"\s*,\s*"[^"]*"/g;
      let m;
      while ((m = re.exec(seg)) !== null) {
        if (/\d/.test(m[1])) rows.push({ code: m[1], seq: m[2] });   // 课号须含数字（滤表头/外文行）
      }
    }
    return rows;
  };
  await NX.runPool(tabs, 2, async tab => {
    try {
      const firstUrl = BASE + '/xkBks.vxkBksXkbBs.do?m=' + tab.m + '&p_xnxq=' + SEM + '&tokenPriFlag=' + tab.flag;
      let fh = await fetchPage(firstUrl);
      const token = (fh.match(/name="token"\s+value="([^"]+)"/) || [])[1] || '';
      // GET 首页无网格（会话上下文丢失/重定向）→ 按存档 turn() 原样 POST 重试
      if (!/gridData\w*\s*=/.test(fh)) {
        const resp = await fetch(BASE + '/xkBks.vxkBksXkbBs.do', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ m: tab.m, page: '1', token, p_xnxq: SEM, tokenPriFlag: tab.flag }),
        });
        if (resp.ok) fh = new TextDecoder('gbk').decode(await resp.arrayBuffer());
      }
      if (!/gridData\w*\s*=/.test(fh)) {
        console.warn(NX.TAG, 'category ' + tab.m + ' 无网格，响应首段:', fh.replace(/<[^>]+>/g, ' ').trim().slice(0, 120));
        return;
      }
      const totalPages = Math.min(parseInt((fh.match(/共\s*(\d+)\s*页/) || [])[1], 10) || 1, 10);
      const htmls = [fh];
      for (let p = 2; p <= totalPages; p++) {
        const resp = await fetch(BASE + '/xkBks.vxkBksXkbBs.do', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ m: tab.m, page: String(p), token, p_xnxq: SEM, tokenPriFlag: tab.flag }),
        });
        if (!resp.ok) break;
        htmls.push(new TextDecoder('gbk').decode(await resp.arrayBuffer()));
      }
      let n = 0;
      for (const h of htmls) for (const r of parseRows(h)) {
        out[r.code + '_' + NX.normSeq(r.seq)] = { attr: tab.attr, typeCode: tab.code, typeLabel: tab.attr };
        n++;
      }
      console.log(NX.TAG, 'category ' + tab.attr + ': ' + n + ' 门（' + totalPages + ' 页）');
    } catch (e) { console.warn(NX.TAG, 'category ' + tab.m + ':', e); }
  });
  return out;
};


// ─── 外校课号页签检索兜底（用户四十二报「为什么搜不到」根修）──────
// 根因：kkxxSearch 开课信息索引不命中 PK/GPK/BW 前缀课号（教务 web UI 是在
// 任选页签的检索表单里搜到的——存档 任选_files/xkBks.vxkBksXkbBs.html 表单
// 实锤：p_kch/p_kcm/p_rxklxm 输入 + doQuery() POST m=rxSearch）。本兜底照
// 该表单原样：GET 带 p_kch 直查，无网格则取 token POST 重试；任选→限选→
// 必修逐页签试。行结构（限选_files 存档 gridData 14 列）：
//   [1]attr [3]课名 [4]课号 [5]课序 [6]时间 [7]教师 [8]学分
//   [0]radio value='SEM;课号;课序;'（课序权威源）
NX.parseTabGrid = function (html, attr) {
  const out = [];
  for (const seg of html.match(/gridData\w*\s*=\s*\[[\s\S]*?\];/g) || []) {
    const rows = seg.match(/\[\s*"(?:[^"\\]|\\.)*"(?:\s*,\s*"(?:[^"\\]|\\.)*")+\s*\]/g) || [];
    for (const row of rows) {
      const cells = [];
      const cre = /"((?:[^"\\]|\\.)*)"/g;
      let cm;
      while ((cm = cre.exec(row)) !== null) cells.push(cm[1]);
      if (cells.length < 9) continue;
      const name = (cells[3] || '').replace(/<[^>]+>/g, '').trim();
      const code = (cells[4] || '').trim();
      if (!code || !name || !/\d/.test(code)) continue;
      let seq = (cells[5] || '').trim();
      // radio id 权威课序：'SEM;课号;课序;'
      const rid = (cells[0] || '').match(/value='([^']*);([^']*);([^']*);'/);
      if (rid && rid[2] === code && rid[3]) seq = rid[3];
      out.push({
        code, seq: seq || '0', name,
        attr: (cells[1] || '').replace(/<[^>]+>/g, '').trim() || attr || '',
        time: cells[6] || '', teacher: cells[7] || '',
        credits: NX.creditsOf(code, parseFloat(cells[8]) || 0),
        capacity: 0, remaining: 0, available: true,   // 页签行无余量列——未知≠已满，按需补拉会填
        selected: false, zy: null, queue: '', group: '', note: '', xkTextNote: '',
        partial: true,   // OneTHU 同款标记：元数据未由全量目录补全
      });
    }
  }
  return out;
};

NX.tabSearchByKch = async function (kch, opts = {}) {
  const { state, fetchPage } = NX;
  const { SEM, BASE } = state;
  if (!state.isZhjwxk && !state.isWebvpn) return [];
  const tabs = [
    { m: 'rxSearch', flag: 'rx', attr: '任选' },
    { m: 'xxSearch', flag: 'xx', attr: '限选' },
    { m: 'bxSearch', flag: 'bx', attr: '必修' },
  ];
  for (const tab of tabs) {
    NX.throwIfAborted(opts.signal);
    try {
      let fh = await fetchPage(BASE + '/xkBks.vxkBksXkbBs.do?m=' + tab.m + '&p_xnxq=' + SEM
        + '&tokenPriFlag=' + tab.flag + '&p_kch=' + encodeURIComponent(kch) + '&_t=' + Date.now(), { signal: opts.signal });
      if (NX.isXkDeadHtml(fh)) continue;
      if (!/gridData\w*\s*=/.test(fh)) {
        // GET 无网格（会话上下文/参数被忽略）→ 按存档 doQuery() 原样 POST
        const token = (fh.match(/name="token"\s+value="([^"]+)"/) || [])[1] || '';
        if (!token) continue;
        fh = await fetchPage(BASE + '/xkBks.vxkBksXkbBs.do', {
          method: 'POST', credentials: 'include',
          signal: opts.signal,
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ m: tab.m, page: '', token, p_xnxq: SEM, tokenPriFlag: tab.flag, p_kch: kch, p_kcm: '', p_rxklxm: '' }),
        });
      }
      const rows = NX.parseTabGrid(fh, tab.attr);
      if (rows.length) {
        console.log(NX.TAG, '外校课号页签检索命中:', kch, tab.attr, rows.length + ' 行');
        return rows;
      }
    } catch (e) { NX.throwIfAborted(opts.signal); console.warn(NX.TAG, 'tabSearch ' + tab.m + ':', e); }
  }
  return [];
};

NX.backfillCandidateMeta = async function (candidates) {
  const todo = (candidates || []).filter(c => c && c.code && !c.credits);
  if (!todo.length) return;
  if (NX.waitInitialBrowse) await NX.waitInitialBrowse();
  await NX.runPool(todo, 4, async c => {
    await new Promise(r => setTimeout(r, 30));   // 微错峰
    try {
      const r = await NX.serverSearch({ kch: c.code });
      const rows = r.rows || [];
      // 课序缺失时无法确认教学班，不能用其他班的教师回填后匹配点评。
      const seq = NX.normSeq(c.seq);
      const section = rows.find(x => x.code === c.code && NX.normSeq(x.seq) === seq);
      const hit = section
        || rows.find(x => c.teacher && x.teacher === c.teacher)
        || rows[0];
      if (hit) {
        c.credits = hit.credits || 0;
        c.capacity = hit.capacity || 0;
        c.remaining = hit.remaining || 0;
        c.available = !!hit.available;
        if (seq !== '0' && !c.teacher && section?.teacher) c.teacher = section.teacher;
        if (!c.time && hit.time) c.time = hit.time;
        c.xkTextNote = hit.xkTextNote || '';
      }
    } catch (e) { console.warn(NX.TAG, 'cand meta', c.code, e); }
  });
  console.log(NX.TAG, 'candidate metadata backfilled:', todo.length);
};

// 一级课表 → 候选课兜底（OneTHU parseTimetableCandidates 逐行移植）：
// 逐块扫脚本：p_id=..;课号 …候选：名 …getElementById('a{节}_{天}')——格子 id
// 即真实时间正源（不依赖目录加载顺序）。教师在块内 strHTML1 "；X" 行
// （教师/类型/周次）。同课多格（跨节次）按课号合并时间为逗号串。
NX.parseTimetableCandidates = function (html) {
  const byCode = new Map();
  const re = /p_id=\d+;(\d{6,})[\s\S]{0,600}?候选：([^<&"'\n]{1,60})[\s\S]{0,600}?getElementById\('a([1-6])_([1-7])'\)/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    const code = m[1];
    const name = (m[2] || '').trim();
    // 格子 id 是 a{节}_{天}（a6_4=周四第6节，与 dlSearch「4-6」同位不同序——实测对齐）
    const slot = m[3], day = m[4];
    if (!code || !name || !day || !slot) continue;
    const block = html.slice(m.index, m.index + m[0].length);
    const parts = [...block.matchAll(/strHTML1 \+= "；([^"]*)"/g)].map(x => x[1] || '');
    const slotStr = day + '-' + slot + '(' + (parts[2] || '全周') + ')';
    const prev = byCode.get(code);
    if (prev) {
      if (!prev.time.includes(slotStr)) prev.time += ',' + slotStr;
      continue;
    }
    byCode.set(code, {
      typeLabel: parts[1] || '',
      zyStr: '',
      code, name, seq: '0', queueTotal: 0, myPos: 0,
      time: slotStr, teacher: parts[0] || '',
      credits: NX.lastDigitCredits(code) ?? 0, typeCode: '007', zy: null,
      isCandidate: true, selected: false,
    });
  }
  return [...byCode.values()];
};

// ─── 整体课表（ztkbSearch）：已选/候补时间·教师正源 ──────────────
// 实锤（test/ 双存档比对）：已选列表 yxSearchTab 时间列存在脏数据——
// 10680162「大学生思想文化素养」全周单场次写成 1-3(全周)（周一），整体课表
// 里同一门课在 a3_2（周二第3大节）；同行教师列缺失（cell(2) 回退吃到学分位
// 数字）。10680101 形策分周场次同样错日/缺场。教务按格子排课（真冲突选课时
// 会被拒），故已选/候补行 time/teacher 以整体课表覆盖；暂存且未选的课不在
// 个人课表里（map 命不中），天然保持原数据链（kkxxSearch/池/knote join）。
NX.parseWholeTimetable = function (html) {
  const byCode = new Map();
  // 块结构（存档实证）：p_id=教师号;课号 … <b>课名</b>（候选为 <b>候选：课名</b>）
  // … strHTML1+="；教师/类型/周次/(教室)" … getElementById('a{节}_{天}')
  const re = /p_id=\d+;(\d{6,})[\s\S]{0,900}?getElementById\('a([1-6])_([1-7])'\)/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    const code = m[1], slot = m[2], day = m[3];
    const block = html.slice(m.index, m.index + m[0].length);
    const nm = /<b>([^<&"'\n]{1,60})<\/b>/.exec(block) || /候选：([^<&"'\n]{1,60})/.exec(block);
    const name = nm ? nm[1].trim().replace(/^候选：/, '') : '';
    if (!code || !name) continue;
    const parts = [...block.matchAll(/strHTML1\s*\+=\s*"；([^"]*)"/g)].map(x => (x[1] || '').trim());
    const teacher = parts[0] || '';
    const typeLabel = parts.slice(1).find(p => /^(必修|限选|任选|体育)$/.test(p)) || '';
    const weeks = parts.slice(1).find(p => p === '全周' || (/\d/.test(p) && /周/.test(p))) || '全周';
    const slotStr = day + '-' + slot + '(' + weeks + ')';   // 与 parseTimeSlots 同格式
    let row = byCode.get(code);
    if (!row) { row = { code, name, teacher, typeLabel, time: '' }; byCode.set(code, row); }
    if (!row.time.includes(slotStr)) row.time += (row.time ? ',' : '') + slotStr;   // 同课多格合并
  }
  return [...byCode.values()];
};

// 整体课表抓取（pathContent 必须 gbkPercentEncode，同一级课表）：会话级缓存
// + 8s 竞速超时（页面挂了不拖慢已选首屏）+ 失败 60s 冷却（退课轮询不打转）。
NX.fetchWholeTimetable = async function (force) {
  const st = NX.state;
  if (!st || !st.isZhjwxk) return null;
  if (!force && st._wholeTTP && st._wholeTTSem === st.SEM) {
    try { return await st._wholeTTP; } catch (e) { return null; }
  }
  if (!force && st._wholeTTFail && Date.now() - st._wholeTTFail < 60000) return null;
  st._wholeTTSem = st.SEM;
  st._wholeTTP = (async () => {
    const url = st.BASE + '/syxk.vsyxkKcapb.do?m=ztkbSearch&p_xnxq=' + st.SEM + '&pathContent=' + NX.gbkPercentEncode('整体课表');
    const rows = await Promise.race([
      NX.fetchPageDual(url).then(dual => NX.pickDecoded(h => NX.parseWholeTimetable(h), dual)),
      new Promise((_, rej) => setTimeout(() => rej(new Error('整体课表超时')), 8000)),
    ]);
    if (!rows || !rows.length) return null;
    console.log(NX.TAG, '整体课表:', rows.length, '门（已选/候补时间·教师正源）');
    return new Map(rows.map(r => [r.code, r]));
  })();
  try {
    const map = await st._wholeTTP;
    if (!map) { st._wholeTTFail = Date.now(); st._wholeTTP = null; }
    return map;
  } catch (e) {
    console.warn(NX.TAG, '整体课表获取失败（保持原数据链）:', e && e.message || e);
    st._wholeTTP = null;
    st._wholeTTFail = Date.now();
    return null;
  }
};
NX.invalidateWholeTT = function () {
  const st = NX.state || {};
  st._wholeTTP = null; st._wholeTTFail = 0;   // 选退课/退队后课表必变，refreshSelected 重拉
};

// 已选/候补行以整体课表覆盖 time/teacher/name（格子为排课真值；教师列缺失
// 显示成学分数字的行在此一并修复）。返回原数组引用，全程 fail-soft。
NX.overrideFromWholeTT = async function (rows) {
  if (!rows || !rows.length) return rows;
  const isCurrent = NX.semesterGuard();
  let map = null;
  try { map = await NX.fetchWholeTimetable(); } catch (e) { map = null; }
  if (!isCurrent() || !map) return rows;
  let fixed = 0;
  rows.forEach(r => {
    const g = map.get(r.code);
    if (!g) return;
    if (g.time && NX.parseTimeSlots(g.time).length && r.time !== g.time) {
      r.time = g.time; fixed++;
      try { NX.knoteRemember(r.code, r.seq, r.note || r.xkTextNote || '', r.time); } catch (e) {}
    }
    if (g.teacher && r.teacher !== g.teacher) { r.teacher = g.teacher; fixed++; }
    if (g.name && !r.name) { r.name = g.name; fixed++; }
    if (g.typeLabel && !r.typeLabel) r.typeLabel = g.typeLabel;
  });
  if (fixed) console.log(NX.TAG, '整体课表校正:', fixed, '处（time/teacher/name）');
  return rows;
};

// ─── Merge ────────────────────────────────────────────────────

// WebVPN 票据自愈：重进一次教务入口根换票（wengine_vpn_ticket 过期而主会话
// 活着的实录修法）。60s 冷却——合流窗口内 N 个请求全吃壳页只重进一次。
NX.reenterZhjwxk = async function (signal) {
  NX.throwIfAborted(signal);
  const now = Date.now();
  let request = NX.state._reenterRequest;
  if (!request || request.scope.signal.aborted) {
    if (NX.state._reenterAt && now - NX.state._reenterAt < 60000) return false;
    NX.state._reenterAt = now;
    request = { scope: NX.abortScope(null, 15000), users: 0 };
    request.promise = (async () => {
      try {
        const html = await NX._fetchRaw(NX.state.BASE + '/', { signal: request.scope.signal });
        const ok = !NX.isXkDeadHtml(html);
        console.log(NX.TAG, 'webvpn 重进入口换票:', ok ? '成功，重试原请求' : '入口返回登录或失效页面');
        return ok;
      } catch (e) {
        NX.throwIfAborted(request.scope.signal);
        console.warn(NX.TAG, 'webvpn 重进入口失败:', e);
        return false;
      } finally {
        request.scope.dispose();
        if (NX.state._reenterRequest === request) NX.state._reenterRequest = null;
      }
    })();
    NX.state._reenterRequest = request;
  }
  request.users++;
  try {
    return await NX.abortable(request.promise, signal);
  } finally {
    request.users--;
    if (!request.users && signal?.aborted && NX.state._reenterRequest === request) {
      request.scope.abort(NX.abortReason(signal));
      NX.state._reenterAt = 0;
    }
  }
};

NX.xkPageMarkup = function (html) {
  return String(html || '').replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
};

// WebVPN 会在正常业务页注入认证脚本。只识别实际登录表单和页面标题。
NX.isSsoLoginHtml = function (html) {
  const markup = NX.xkPageMarkup(html);
  return /<form\b[^>]*action\s*=\s*["'][^"']*\/do\/off\/ui\/auth\/login\//i.test(markup)
    || /<(?:input|div|span)\b[^>]*(?:name\s*=\s*["']i_pass["']|id\s*=\s*["'](?:sm2publicKey|passLogin)["'])/i.test(markup)
    || /<title\b[^>]*>[^<]*电子身份服务系统/i.test(markup);
};

NX.isXkDeadHtml = function (html) {
  const markup = NX.xkPageMarkup(html);
  const visible = markup.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  if (NX.isSsoLoginHtml(html)
      || /accessDenied|用户登陆超时或访问内容不存在|\b(?:session (?:has )?expired|session (?:has )?timed out|login timed out|please (?:log|sign) in again|access denied)\b/i.test(visible)) return true;
  const business = /<(?:form|input|textarea|table|iframe|frame|frameset)\b/i.test(markup)
    || /<a\b[^>]*href\s*=\s*["'][^"']*(?:xkBks\.|jhBks\.|js\.vjs)/i.test(markup)
    || /\b(?:var|let|const)\s+gridData\w*\s*=\s*\[/i.test(html);
  if (business) return false;
  if (/<(?:a|meta)\b[^>]*(?:href|content)\s*=\s*["'][^"']*\/do\/off\/ui\/auth\/login\//i.test(markup)) return true;
  return html.length < 4000 && html.includes('__vpn_hostname_data') && html.includes('__vpn_app_hostname_data');
};

NX._serverSearchReset = async function (signal) {
  const { state, fetchPage } = NX;
  return fetchPage(state.BASE + '/xkBks.vxkBksJxjhBs.do?m=kkxxSearch&p_xnxq=' + encodeURIComponent(state.SEM) + '&_t=' + Date.now(), { signal });
};

NX._serverSearchSessionKey = function (opts) {
  const { state } = NX;
  const o = opts || {};
  NX.throwIfAborted(o.signal);
  return JSON.stringify([
    state.SEM, state.BASE,
    (o.kch || '').trim(), (o.kcm || '').trim(), (o.teacher || '').trim(),
    o.department || '', o.weekday || '', o.section || '', o.grade || '',
    o.rxklxm || '', o.kctsm || '', !!o.onlyAvailable, !!o.gradAvail,
  ]);
};

/** 服务端课程搜索（kkxxSearch，OneTHU searchXkCourses 语义移植）。
 *  中文筛选参数（课名/教师）必须 gbkPercentEncode——GBK 页面 UTF-8 直发解出
 *  乱码 LIKE 匹配不到 → 0 行。pageKind：ok=有行；empty=结果页但 0 行（真无匹配）；
 *  unknown=异常页（会话/网络，带 htmlHead 诊断）。 */
NX._serverSearchRaw = async function (opts) {
  const { state, fetchPage, parseCatalog } = NX;
  const { SEM, BASE } = state;
  if (!state.isZhjwxk && !state.isWebvpn) return { rows: [], pageKind: 'unknown', msg: '非教务站点' };
  const o = opts || {};
  const page = Math.max(1, o.page || 1);
  const enc = NX.gbkPercentEncode;
  const parts = ['m=kkxxSearch', 'p_xnxq=' + encodeURIComponent(SEM)];
  parts.push('p_kch=' + encodeURIComponent((o.kch || '').trim()));
  const kw = o.kcm && o.kcm.trim();
  parts.push('p_kcm=' + enc(kw || ''));
  const teacher = o.teacher && o.teacher.trim();
  parts.push('p_zjjsxm=' + enc(teacher || ''));
  parts.push('p_kkdwnm=' + encodeURIComponent(o.department || ''));
  parts.push('p_skxq=' + encodeURIComponent(o.weekday || ''));
  parts.push('p_skjc=' + encodeURIComponent(o.section || ''));
  parts.push('p_ssnj=' + encodeURIComponent(o.grade || ''));
  parts.push('p_rxklxm=' + encodeURIComponent(o.rxklxm || ''));
  parts.push('p_kctsm=' + encodeURIComponent(o.kctsm || ''));
  parts.push('p_bkskyl_ig=' + (o.onlyAvailable ? '0' : ''));
  parts.push('p_yjskyl_ig=' + (o.gradAvail ? '0' : ''));
  const action = BASE + '/xkBks.vxkBksJxjhBs.do';
  let html;
  const sessionKey = NX._serverSearchSessionKey(o);
  const resetSession = state._serverSearchSessionKey !== sessionKey;
  try {
    if (o.department) {
      // 教务原站用表单 POST 筛院系。翻页继续用上一页返回的 token，
      // 并保留已有查询条件的编码，避免把课名和教师名二次编码。
      const form = (!resetSession && state._departmentSearchForm) ||
        NX.extractFormFields(await NX._serverSearchReset(o.signal));
      NX.throwIfAborted(o.signal);
      if (!form?.token) return { rows: [], pageKind: 'unknown', htmlHead: '未读到教务院系查询表单，请重试。' };
      // 原站第 2 页提交 page=2，doQuery() 用 -1 发起新查询。
      const fields = NX.catalogPostFields(form, page > 1 ? page : -1, o.department);
      for (const part of parts) fields.delete(part.slice(0, part.indexOf('=')));
      state._departmentSearchForm = null;
      html = await fetchPage(action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: fields.toString() + '&' + parts.join('&'),
        signal: o.signal,
      });
    } else {
      if (resetSession) await NX._serverSearchReset(o.signal);
      const url = action + '?' + parts.join('&') + (page > 1 ? '&page=' + page : '') + '&_t=' + Date.now();
      html = await fetchPage(url, { signal: o.signal });
    }
    NX.throwIfAborted(o.signal);
  } catch (e) {
    NX.throwIfAborted(o.signal);
    return { rows: [], pageKind: 'unknown', htmlHead: String(e.message || e) };
  }
  if (NX.isSsoLoginHtml(html)) {
    return { rows: [], pageKind: 'unknown', htmlHead: 'WebVPN/统一认证已注销（页面被重定向到登录页）——请重新登录 WebVPN 后刷新；若在校园网内可直连 jwweb 而不经 WebVPN' };
  }
  if (NX.isXkDeadHtml(html)) {
    return { rows: [], pageKind: 'unknown', htmlHead: '会话死页（' + html.replace(/<[^>]+>/g, ' ').trim().slice(0, 80) + '）' };
  }
  if (o.department) {
    const form = NX.extractFormFields(html);
    if (form?.p_kkdwnm !== o.department) {
      return { rows: [], pageKind: 'unknown', htmlHead: '教务未保留开课院系条件，请重试。' };
    }
    state._departmentSearchForm = form;
  }
  if (resetSession) state._serverSearchSessionKey = sessionKey;
  const rows = parseCatalog(new DOMParser().parseFromString(html, 'text/html'));
  const tp = /共\s*(\d+)\s*页/.exec(html);
  const totalPages = tp ? parseInt(tp[1], 10) : undefined;
  const tr = /共\s*[\d,]+\s*页（共\s*([\d,]+)\s*条记录/.exec(html);
  const totalRows = tr ? parseInt(tr[1].replace(/,/g, ''), 10) : undefined;
  if (rows.length > 0) return { rows, page, hasMore: true, totalPages, totalRows, pageKind: 'ok' };
  const isResultPage = html.includes('选课文字说明') || html.includes('trr2');
  return isResultPage
    ? { rows, page, hasMore: false, totalPages, pageKind: 'empty' }
    : { rows, page, hasMore: false, totalPages, totalRows, pageKind: 'unknown', htmlHead: html.slice(0, 600).replace(/\s+/g, ' ') };
};

NX._serverSearchQueue = [];
NX._activeServerSearch = null;
NX.enqueueServerSearch = function (task) {
  const index = task.opts.interactive
    ? NX._serverSearchQueue.findIndex(item => !item.opts.interactive) : -1;
  if (index < 0) NX._serverSearchQueue.push(task);
  else NX._serverSearchQueue.splice(index, 0, task);
};
NX.drainServerSearch = async function () {
  if (NX._activeServerSearch) return;
  const task = NX._serverSearchQueue.shift();
  if (!task) return;
  if (!task.scope.signal.aborted && Date.now() >= task.scope.deadline) {
    task.scope.abort(new DOMException('查询超时，请重试', 'TimeoutError'));
  }
  const attempt = NX.abortScope(task.scope.signal, task.scope.deadline - Date.now());
  const active = { task, attempt, interrupted: false };
  NX._activeServerSearch = active;
  try {
    NX.throwIfAborted(attempt.signal);
    const result = await NX._serverSearchRaw({ ...task.opts, signal: attempt.signal, deadline: task.scope.deadline });
    NX.throwIfAborted(attempt.signal);
    task.resolve(result);
  } catch (error) {
    NX.state._serverSearchSessionKey = null;
    if (active.interrupted && !task.scope.signal.aborted) NX.enqueueServerSearch(task);
    else task.reject(error);
  } finally {
    attempt.dispose();
    NX._activeServerSearch = null;
    void NX.drainServerSearch();
  }
};
NX.serverSearch = async function (opts = {}) {
  const scope = NX.searchScope(opts);
  const request = new Promise((resolve, reject) => {
    NX.enqueueServerSearch({ opts, scope, resolve, reject });
    const active = NX._activeServerSearch;
    // 学校端保存查询条件，需要串行。交互查询先执行，后台任务保留原截止时间续跑。
    if (opts.interactive && active && !active.task.opts.interactive) {
      active.interrupted = true;
      active.attempt.abort(new DOMException('当前搜索优先', 'AbortError'));
    }
    void NX.drainServerSearch();
  });
  try { return await NX.abortable(request, scope.signal); }
  finally { scope.dispose(); }
};

/** 已知页数完整读取，空首页停止分页，课名无匹配时尝试一次教师名。
 *  查询与重试共享截止时间，调用方可随输入变化取消整个请求树。 */
NX.serverSearchStorm = async function (opts) {
  const scope = NX.searchScope(opts);
  try { return await NX._serverSearchStorm({ ...opts, signal: scope.signal, deadline: scope.deadline }); }
  finally { scope.dispose(); }
};
NX._serverSearchStorm = async function (opts) {
  const { runPool, serverSearch } = NX;
  const o = opts || {};
  NX.throwIfAborted(o.signal);
  const exactCode = !o.kcm && !!(o.kch || '').trim();   // OneTHU 语义：kch 非空即精确（含 PK/BW 外校课号）
  const first = await serverSearch({ ...o, page: 1 });
  NX.throwIfAborted(o.signal);
  if (first.pageKind === 'unknown') return first;
  let rows = first.rows || [];
  // 外校课号兜底：kkxxSearch 索引不含 BW/PK/GPK 前缀课号 → 一级课表页签
  // 检索表单（任选→限选→必修）原样重搜（教务 web UI 同款路径，实测可搜）
  if (!rows.length && exactCode && !o.department && !/^\d+$/.test((o.kch || '').trim())) {
    const tabRows = await NX.tabSearchByKch((o.kch || '').trim(), o);
    if (tabRows.length) {
      return { rows: tabRows, page: 1, hasMore: false, totalPages: 1, totalRows: tabRows.length, pageKind: 'ok', viaTab: true };
    }
  }
  const tp = first.totalPages || 0;
  // 保留精确课号的首页查询与显式补齐。已知总页数完整读取，未知页数有界探测。
  // 空首页无后续数据依据，直接进入一次教师名兜底，避免扫描并重试空页。
  const probeTo = !rows.length ? 1 : o.forceAll ? (tp > 0 ? tp : 25) : exactCode ? 1 : (tp > 0 ? tp : 5);
  if (probeTo > 1) {
    const merged = {};
    rows.forEach(r => { merged[r.code + '_' + NX.normSeq(r.seq || '0')] = r; });
    // 页抓取：0 行（serverSearch 内部吞掉网络/死页错误返回 0 行，不抛——
    // 旧版 try/catch 永不触发，失败页直接蒸发）或 0 新键（服务端忽略 page
    // 参数回吐首页内容）都算失败，进重试队列。
    const runPages = async (pages, conc, stag) => {
      const fails = [];
      await runPool(pages, conc, async (p, idx) => {
        await NX.abortableDelay(stag * (idx % conc), o.signal);
        try {
          const r = await serverSearch({ ...o, page: p });
          NX.throwIfAborted(o.signal);
          let added = 0;
          (r.rows || []).forEach(row => {
            // 课号检索深页护栏：教务若忽略筛选返回未过滤行，只收课号前缀命中的
            if (exactCode && !String(row.code || '').startsWith((o.kch || '').trim())) return;
            const k = row.code + '_' + NX.normSeq(row.seq || '0');
            if (!merged[k]) { merged[k] = row; rows.push(row); added++; }
          });
          if (!(r.rows || []).length || added === 0) fails.push(p);   // 空页/回吐页 → 重试
        } catch (e) { NX.throwIfAborted(o.signal); fails.push(p); console.warn(NX.TAG, 'server search page', p, e); }
      }, o.signal);
      return fails;
    };
    const pages = [];
    for (let p = 2; p <= probeTo; p++) pages.push(p);
    // 第一轮 5 并发；失败页降并发降速重试（教务/WebVPN 对连发限流：
    // 用户实锤「加载全部」后 47/427——失败页静默蒸发没有任何重试）。
    // 第三轮单并发慢速——顽固页（用户实锤第 8 页两轮仍死）多半是被
    // 持续限流，隔 700ms 逐个再给一次机会
    let fails = await runPages(pages, 5, 30);
    for (let round = 0; round < 2 && fails.length; round++) {
      NX.throwIfAborted(o.signal);
      console.warn(NX.TAG, '翻页失败重试 第' + (round + 1) + '轮:', fails.join(','));
      fails = await runPages(fails, 2, 250);
    }
    if (fails.length) {
      NX.throwIfAborted(o.signal);
      console.warn(NX.TAG, '翻页失败重试 第3轮(单并发):', fails.join(','));
      fails = await runPages(fails, 1, 700);
    }
    if (fails.length) console.warn(NX.TAG, '翻页仍失败:', fails.join(','), '——部分页教务限流，可再点「加载全部」续补');
  }
  // 教师名兜底：课名 0 行且非纯数字 → 换教师通道重试一次（单页 + 已知页数）
  if (!rows.length && o.kcm && o.kcm.trim() && !/^\d+$/.test(o.kcm.trim()) && !o.teacher) {
    const retry = await NX._serverSearchStorm({ ...o, kcm: '', teacher: o.kcm.trim() });
    if (retry.rows && retry.rows.length) return retry;
  }
  return {
    rows, totalPages: first.totalPages, totalRows: first.totalRows,
    pageKind: rows.length ? 'ok' : (first.pageKind || 'empty'),
    htmlHead: first.htmlHead,
  };
};

/** 服务端搜索结果合并进工作台课程池（会话级，不写 staticData 缓存）：
 *  code_seq 去重后并入 allCourses，卡片渲染/选课按钮即刻可用。返回新增数。
 *  合并时同步补类型（levelMap）+ 社区评价徽章（tbAttach 幂等）——否则搜索行
 *  attr 恒空（必修/限选 chip 空转）、_tbRef 恒空（卡片评价徽章消失，建议栏却有
 *  评分——建议栏单独匹配过，卡片没有）。 */
NX.mergeServerRows = function (rows) {
  const { state } = NX;
  if (!rows || !rows.length) return 0;
  const byKey = new Map(state.allCourses.map(c => [c.code + '_' + NX.normSeq(c.seq || '0'), c]));   // 键归一：池内已选 'code_1' vs 搜索行 'code_01' 不归一会推重复卡片
  const reviewRows = rows.slice();
  let added = 0, filled = 0;
  // 可解析 = 大节或钟点任一通（用于「已有行是垃圾 time（列序兜底抓到课号等），
  // 新行带来真能上轴的 time/note」时安全替换）
  const parses = c => (NX.parseTimeSlots(c.time || '').length > 0)
    || (NX.clockRangesOf(c.note || c.xkTextNote || '', c.time || '').length > 0);
  // 借用候选索引（一次建好，避免风暴页合并 O(行×池) 放大）
  const borrowersByCode = new Map();
  for (const c of state.allCourses) {
    if ((c.selected || c.isCandidate) && !parses(c)) {
      if (!borrowersByCode.has(c.code)) borrowersByCode.set(c.code, []);
      borrowersByCode.get(c.code).push(c);
    }
  }
  for (const r of rows) {
    const k = r.code + '_' + NX.normSeq(r.seq || '0');
    const ex = byKey.get(k);
    if (!ex) { state.allCourses.push(r); byKey.set(k, r); added++; }
    else {
      // 搜索卡片和池内对象分别按各自的课名、教师匹配，不能直接复制 _tbRef。
      if (ex !== r) reviewRows.push(ex);
      const before = ex.note + '|' + ex.time;
      if (!ex.note && r.note) ex.note = r.note;
      if (!ex.time && r.time) ex.time = r.time;
      else if (!parses(ex) && parses(r)) ex.time = r.time || ex.time;   // 垃圾 time（如已选行列序兜底抓到课号）换真能解析的
      // 目录可能换教师或清空教师。部分信息页不能覆盖已有的完整目录行。
      if (r._catalogDetails || !ex._catalogDetails) {
        if (r.name) ex.name = r.name;
        if (r._catalogDetails || r.teacher != null) {
          const teacher = r.teacher || '';
          if (ex.teacher !== teacher) ex.teacherId = '';
          ex.teacher = teacher;
        }
        if (r.teacherId) ex.teacherId = r.teacherId;
      }
      if (!ex.credits && r.credits) ex.credits = r.credits;
      if (!ex.department && r.department) ex.department = r.department;
      if (r.tongshiGroup) ex.tongshiGroup = r.tongshiGroup;
      if (r.courseFeature) ex.courseFeature = r.courseFeature;
      if (!ex.xkTextNote && r.xkTextNote) ex.xkTextNote = r.xkTextNote;
      if (r._catalogDetails) {
        ex._catalogDetails = true;
        if (r.detailUrl) ex.detailUrl = r.detailUrl;
        if (r.grade) ex.grade = r.grade;
        ex.gradCapacity = r.gradCapacity;
        ex.gradRemaining = r.gradRemaining;
      }
      // 容量/余量刷新（用户实锤「形策跳转左边看得见余量、右边暂存不显示」）：
      // 旧版只回填文字字段不刷数字——池内残行（列位漂移时代容量解析成 0/旧
      // 搜索的过期数）永远吃不到新行的真值，暂存徽章合成 ac.capacity>0 就
      // 恒假。kkxxSearch 行自带容量列，r.capacity>0 才动（分类签行 0/0 占位
      // 不覆盖）；余量含 0（「余0=已满」是信息，不是未知）。
      if (r.capacity > 0) {
        if (ex.capacity !== r.capacity || ex.remaining !== r.remaining) filled++;
        ex.capacity = r.capacity;
        ex.remaining = r.remaining;
        ex.available = r.remaining > 0;
      }
      if (before !== ex.note + '|' + ex.time) filled++;
    }
    // 课号借用（OneTHU buildRows catByCode.get(code) 同款）：已选/候补/暂存行
    // 课序号与 kkxx 两套编号对不上（外校课实锤）而解析不出时间 → 按课号把
    // 新行的 note/time 借给它。本校多班次不受影响（已选行自带可解析时间，
    // parses 拦住）。先补 note；仍解析不出才换 time。
    if (parses(r)) {
      NX.knoteRemember(r.code, r.seq, r.note || r.xkTextNote || '', r.time || '');   // 持久缓存：暂存的时候把时间暂存起来
      const borrowers = (borrowersByCode.get(r.code) || []).filter(ex2 => ex2 !== ex && !parses(ex2));
      for (const ex2 of borrowers) {
        if (!ex2.note && r.note) { ex2.note = r.note; filled++; }
        if (!parses(ex2) && r.time) { ex2.time = r.time; filled++; }
        if (!ex2.xkTextNote && (r.note || r.xkTextNote)) ex2.xkTextNote = r.note || r.xkTextNote;
      }
    }
    // 池内容版本（join 预览缓存键用）：新增或回填都让 getPreviewCourses 的
    // join 缓存失效——join 合成的是新对象，不改它原行引用可见性
    if (added || filled) state.poolVersion = (state.poolVersion || 0) + 1;
    // 暂存项同步（加暂存时 note 还没到——搜索/回填后落上，课表预览立即可用）
    for (const st of (state.stageCart || [])) {
      if (st.code === r.code && (NX.normSeq(st.seq || '0') === NX.normSeq(r.seq || '0') || !parses(st))) {
        if (!st.note && (r.note || r.xkTextNote)) { st.note = r.note || r.xkTextNote; }
        if (!st.time && r.time) st.time = r.time;
      }
    }
  }
  // 回填命中已有行 → 课表预览重渲（OneTHU 是 React 派生态自动重渲；插件
  // 命令式渲染，这里必须显式刷——否则 note 到了课表还停在「时间未定」）
  if (filled) {
    NX.invalidatePreview();
    try { NX.renderPreviewTT(NX.getPreviewCourses(), (state.$('nextthuxk-preview-info') || {}).textContent || '当前已选'); } catch (e) {}
    console.log(NX.TAG, '池内行回填 time/note:', filled, '门 → 课表已刷新');
  }
  NX.applyLevelMap(rows);
  // 搜索行属性探针（用户十六报）：每次搜索自动打——几行有属性、逐行命中否，
  // 键错位（课序号两套编号疑点：tab 10430494_1 vs kkxx 7课序）一眼定论
  if (rows.length) {
    const wa = rows.filter(r => r.attr).length;
    console.log(NX.TAG, 'server rows 属性: ' + wa + '/' + rows.length + ' | 样例: ' +
      rows.slice(0, 3).map(r => r.code + '_' + (r.seq || '0') + '→' + (r.attr || '空') +
        ((state.levelMap || {})[r.code + '_' + NX.normSeq(r.seq)] ? '(键命中)' : '(键未命中)')).join(' , '));
  }
  NX.tbAttach?.(reviewRows);
  // 志愿统计：已拉数据立刻应用到本批渲染行（launch 只把数据写进了池内
  // 旧行——搜索/跳转回来的新行对象此前永远拿不到，全卡「无数据」，
  // 用户十一报实锤）；未拉院系防抖补拉，拉完合并 volMap 回刷全池+当前行。
  if (!state.isQueuePhase) {
    if (state.volMap) NX.applyVolunteer(rows, state.volMap);
    if (state._volDepts) {
      const newDepts = [...new Set(rows.map(c => NX.deptCodeOf(c.department)).filter(Boolean))]
        .filter(dc => !state._volDepts[dc]);
      // done 已标但行仍缺（污染页/合法页缺行）也要排程——自愈重拉住在
      // 回调里，newDepts 为空时它才更要跑（用户十九报 3a 场景）
      const retried0 = state._volRetried || (state._volRetried = {});
      const nk0 = r => r.code + '_' + NX.normSeq(r.seq || '0');
      const needRetry = rows.some(r => r && r.code && NX.deptCodeOf(r.department)
        && !(state.volMap || {})[nk0(r)] && !retried0[NX.deptCodeOf(r.department)]);
      if (newDepts.length || needRetry) {
        clearTimeout(state._volDebounce);
        // 搜索是离散动作：立即拉（400ms 防抖用户等不到就截图——心智探秘
        // 行社科学院数据 1-3s 后才到，用户十八报看到的全是补拉前状态）
        clearTimeout(state._volDebounce);
        state._volDebounce = setTimeout(async () => {
          try {
            console.log(NX.TAG, 'volunteer 按需补拉院系:', newDepts.join(','));
            const vol = await NX.fetchVolunteer(rows) || {};
            state.volMap = Object.assign({}, state.volMap, vol);
            // 缺行自愈（用户十九报：070 被启动池的错页标 done，心智探秘
            // 永远无数据）：本批行里 volMap 仍缺的，对其院系定向强制重拉
            // 一次（每院系每会话只试一次，防墓碑行死循环）
            const retried = state._volRetried || (state._volRetried = {});
            const nk = r => r.code + '_' + NX.normSeq(r.seq || '0');
            const missing = (rows || []).filter(r => r && r.code && NX.deptCodeOf(r.department)
              && !state.volMap[nk(r)] && !retried[NX.deptCodeOf(r.department)]);
            let extra = {};
            if (missing.length) {
              const mdeps = Array.from(new Set(missing.map(r => NX.deptCodeOf(r.department))));
              mdeps.forEach(d => { retried[d] = 1; });
              console.log(NX.TAG, 'volunteer 缺行重拉:', mdeps.join(','));
              try {
                extra = await NX.fetchVolunteer(missing, { force: true }) || {};
                state.volMap = Object.assign({}, state.volMap, extra);
              } catch (e2) { console.warn(NX.TAG, 'volunteer 缺行重拉失败', e2); }
              // 分院页都没有（用户二十报：心智探秘在 070 分院视图缺行）
              // → 逐课 p_kch 定向查询（每课每会话一次）
              for (const r of missing) {
                if (state.volMap[nk(r)]) continue;
                if (retried['k:' + r.code]) continue;
                retried['k:' + r.code] = 1;
                try {
                  const m2 = await NX.fetchVolCourse(r.code);
                  if (Object.keys(m2).length) {
                    extra = Object.assign({}, extra, m2);
                    state.volMap = Object.assign({}, state.volMap, m2);
                  }
                } catch (e3) { console.warn(NX.TAG, 'volunteer 定向课号查询失败', r.code, e3); }
              }
            }
            if (!Object.keys(vol).length && !Object.keys(extra).length) return;
            // 全量 volMap 重放：applyVolunteer 的 else 分支无条件清空，
            // 拿增量 delta 去套会把池内已上屏的志愿数据全部抹掉（此前
            // 的暗伤：任何一次搜索都会洗掉大物/马原卡的数据）
            const targets = state.allCourses.concat(state._searchRows || []);
            NX.applyVolunteer(targets, state.volMap);
            NX.filterCourses();
            try { NX.renderStageCart(); } catch (e) {}   // 暂存条概率跟志愿数据一起到（一会有一会没的根因）
            NX.renderPreviewTT(NX.getPreviewCourses(), state.$('nextthuxk-preview-info')?.textContent || '当前已选');
          } catch (e) {
            console.warn(NX.TAG, 'volunteer 按需补拉失败:', newDepts.join(','), e);
          }
        }, 60);
      }
    }
  }
  return added;
};
