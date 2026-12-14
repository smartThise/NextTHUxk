// ═══════════════════════════════════════════════════════════════
// NextTHUxk — Probability: 中签概率计算、志愿格式化
// ═══════════════════════════════════════════════════════════════
var NX = NX || {};

NX.fmtVol = function (v) {
  if (!v) return '';
  const priMatch = v.match(/^\((\d+)\)/);
  const pri = priMatch ? parseInt(priMatch[1]) : 0;
  const cleaned = v.replace(/^\(\d+\)/, '');
  const parts = cleaned.split(',').map(n => parseInt(n) || 0);
  if (parts.every(n => n === 0) && !pri) return '';
  let s = parts.join('/');
  if (pri) s = '优先' + pri + '/' + s;
  return s;
};

// 占用对（已报/容量）：课余量行最优先（容量-余量 = 实时已选，与卡片
// 「已满/余0」标签永远一致——用户实锤「已满却显示 0/80 竞争宽松」）；
// 无余量数据才退志愿统计（volApplied/volCapacity），最后退裸容量。
NX.occupancyOf = function (c) {
  const cap = Number(c.capacity) || 0;
  const rem = c.remaining;
  // 预选：报名人数/容量才是竞争信号（课余量在预选没人正式选上 → 恒
  // 0/N「宽松」假象，用户实锤「必 51 却显示 0/100 竞争宽松」）；
  // 补选/排队阶段（isQueuePhase）：课余量=实时已选，与「已满/余0」
  // 标签一致，优先（大学物理 80/80 修法维持）。
  if (!NX.state || !NX.state.isQueuePhase) {
    if (Number(c.volCapacity) > 0 && c.volApplied != null) {
      return { applied: Number(c.volApplied) || 0, cap: Number(c.volCapacity) };
    }
  }
  if (cap > 0 && rem !== undefined && rem !== null && rem !== '' && Number(rem) >= 0) {
    return { applied: Math.max(0, cap - Number(rem)), cap };
  }
  return { applied: Number(c.volApplied) || 0, cap: Number(c.volCapacity) || cap || 0 };
};

NX.volColor = function (course) {
  const occ = NX.occupancyOf(course);
  const cap = occ.cap;
  const applied = occ.applied;
  if (!cap || cap === 0) return { level: 'unknown', color: '#8c8c86', bg: 'rgba(140,140,134,.09)', pct: 0 };
  const ratio = applied / cap;
  if (ratio <= 0.8) return { level: 'easy', color: '#137347', bg: 'rgba(22,163,74,.095)', pct: Math.min(ratio * 100, 100) };
  if (ratio <= 1.2) return { level: 'medium', color: '#9a5b08', bg: 'rgba(217,119,6,.105)', pct: Math.min(ratio * 100, 100) };
  return { level: 'hard', color: '#b42332', bg: 'rgba(220,38,38,.09)', pct: Math.min(ratio * 100, 100) };
};

NX.parseVolArr = function (s) {
  if (!s) return null;
  const str = String(s);
  const priMatch = str.match(/^\((\d+)\)/);
  const pri = priMatch ? parseInt(priMatch[1]) : 0;
  const cleaned = str.replace(/^\(\d+\)/, '').trim();
  const nums = cleaned ? cleaned.match(/\d+/g) : null;
  if (!nums || !nums.length) {
    // 纯优先志愿「(N)」：无分级数据，仅优先人数
    return pri > 0 ? Object.assign([0, 0, 0], { priority: pri, firstReportedLevel: 4 }) : null;
  }
  // 志愿串 = 当前阶段开放志愿级的密集列表（从高到低）：
  //   3 个 = 一/二/三志愿（旧全阶段「(1)2，4，5」）
  //   1 个 = 仅第三志愿（新生预选：只开放第三志愿+优先志愿「(1)2」/「2」）
  // 缺的高志愿位补 0（该阶段没人能填）。绝不再因数量 <3 整串判 null
  // （旧版就是这里把新生预选的志愿数据全吃了）。
  const vals = nums.map(n => parseInt(n, 10) || 0);
  const arr = [0, 0, 0];
  const base = 3 - Math.min(3, vals.length);
  for (let i = 0; i < Math.min(3, vals.length); i++) arr[base + i] = vals[i];
  arr.priority = pri;
  arr.firstReportedLevel = base + 1;
  return arr;
};

NX.calcProb = function (course, flag, zy, currentZy) {
  const cap = parseInt(course.volCapacity || course.capacity || 0, 10) || 0;
  const rxV = NX.parseVolArr(course.volOptional);
  const unavailable = { prob: -1, label: '无数据', color: '#8c8c86', safetyMargin: null };
  if (!cap || ![0, 1, 2, 3].includes(zy) || (zy === 0 && (flag !== 'rx' || !rxV?.priority))) return unavailable;

  // Published counts include the present choice. A move transfers one applicant
  // from the current rank to the target rank in the same track.
  const votesForTarget = vols => {
    // 缺档补零只用于级联扣减，不能把未公布的档次标成 100%。
    if (zy > 0 && zy < vols.firstReportedLevel) return null;
    if (currentZy === undefined) return vols;
    if (currentZy !== zy && (currentZy === 0 ? flag === 'rx' : [1, 2, 3].includes(currentZy))) {
      if (currentZy === 0) vols.priority = Math.max(0, vols.priority - 1);
      else vols[currentZy - 1] = Math.max(0, vols[currentZy - 1] - 1);
      if (zy === 0) vols.priority++;
      else vols[zy - 1]++;
    }
    return vols;
  };

  const zyIdx = zy - 1;

  // 体育：独立级联，只看体育志愿
  if (flag === 'ty') {
    const sports = NX.parseVolArr(course.volSports);
    const vols = sports && votesForTarget(sports);
    if (!vols) return unavailable;
    let rem = cap;
    for (let i = 0; i < zyIdx; i++) rem -= vols[i];
    return NX.probResult(rem, vols[zyIdx]);
  }

  // 必修/限选/任选：全局级联
  const required = NX.parseVolArr(course.volRequired);
  const elective = NX.parseVolArr(course.volElective);
  const bxV = flag === 'bx' && required ? votesForTarget(required) : required;
  const xxV = flag === 'xx' && elective ? votesForTarget(elective) : elective;

  let rem = cap;

  // 必修级联
  if (bxV) {
    if (flag === 'bx') {
      for (let i = 0; i < zyIdx; i++) rem -= bxV[i];
      return NX.probResult(rem, bxV[zyIdx]);
    }
    for (let i = 0; i < 3; i++) rem -= bxV[i];
  }

  // 限选级联
  if (xxV) {
    if (flag === 'xx') {
      for (let i = 0; i < zyIdx; i++) rem -= xxV[i];
      return NX.probResult(rem, xxV[zyIdx]);
    }
    for (let i = 0; i < 3; i++) rem -= xxV[i];
  }

  // 任选级联（优先志愿为最高优先级，相当于第0志愿）
  if (flag === 'rx' && rxV) {
    const vols = votesForTarget(rxV);
    if (!vols) return unavailable;
    const pri = vols.priority || 0;
    if (zy === 0) return NX.probResult(rem, pri);
    rem -= pri;
    for (let i = 0; i < zyIdx; i++) rem -= vols[i];
    return NX.probResult(rem, vols[zyIdx]);
  }

  return unavailable;
};

NX.probResult = function (rem, applicants) {
  if (!Number.isSafeInteger(rem) || !Number.isSafeInteger(applicants) || applicants < 0) {
    return { prob: -1, label: '无数据', percentLabel: '无数据', ratioLabel: '无数据', color: '#8c8c86', safetyMargin: null };
  }
  // 比例标签 = 人数/名额（「2/5」=2人抢5位；用户实锤：与占用条 已选/容量
  // 同向。旧版 剩余/人数「5/2」在卡片上和上面的 2/5 并排，读起来像搞反了）
  const prob = rem <= 0 ? 0 : applicants === 0 ? 1 : Math.min(1, rem / applicants);
  let color;
  if (prob >= 0.8) color = '#137347';
  else if (prob >= 0.5) color = '#9a5b08';
  else color = '#b42332';
  // 高档人数不变时，恰好满额也仍为 100%，下一位同档报名者才会触发抽签。
  const safetyMargin = prob === 1 ? rem - applicants : null;
  // 199/200 等已超额的档次不能因整数四舍五入变成 100%。
  const rounded = Math.round(prob * 100);
  const percentLabel = prob < 1 && rounded === 100
    ? (prob >= 0.9995 ? '>99.9%' : (prob * 100).toFixed(1) + '%')
    : rounded + '%';
  const ratioLabel = applicants + '/' + Math.max(0, rem);   // 人数/名额，见上
  return { prob, label: percentLabel, percentLabel, ratioLabel, color, safetyMargin };
};

NX.marginHint = function (margin) {
  if (!Number.isSafeInteger(margin) || margin < 0 || NX.state.isQueuePhase) return '';
  return '容量和更高优先级人数不变时，同档再增加 ' + (margin + 1) + ' 人就要抽签。未计入统计的本人也算新增。';
};

NX.marginHtml = function (margin) {
  const hint = NX.marginHint(margin);
  if (!hint) return '';
  const label = margin === 0 ? '临界' : '可增' + margin + '人';
  return '<small class="nx-safety-margin' + (margin === 0 ? ' is-tight' : '') +
    '" title="' + NX.esc(hint) + '">' + label + '</small>';
};

NX.flagName = function (flag) {
  return flag === 'bx' ? '必修' : flag === 'xx' ? '限选' : flag === 'rx' ? '任选' : '体育';
};

NX.volunteerLevel = NX.officialRank;

NX.formatJointProb = function (p) {
  if (p == null) return '—';
  if (p > 0 && p < 0.0001) return '<0.01%';
  if (p < 1 && p > 0.9999) return '>99.99%';
  return Number((p * 100).toFixed(2)) + '%';
};

// 同类课程只共享一、二志愿名额。每种已用名额组合只保留概率乘积最大、
// 同分时改动最少的排法。用对数累加，排除无统计和零概率的目标。
function bestVolunteerGroup(rows, limits) {
  const better = (a, b) => !b || (Math.abs(a.score - b.score) <= 1e-12
    ? a.changes.length < b.changes.length : a.score > b.score);
  let states = [{ first: 0, second: 0, score: 0, changes: [] }];
  for (const row of rows) {
    const next = new Map();
    for (const prev of states) {
      for (const to of row.ranks) {
        const p = row.probs[to];
        if (!(p > 0)) continue;
        const first = prev.first + (to === 1);
        const second = prev.second + (to === 2);
        if (first > limits[0][1] || second > limits[1][1]) continue;
        const key = first + ',' + second;
        const score = prev.score + Math.log(p);
        const changes = to === row.from ? prev.changes : [...prev.changes, { ...row, to }];
        const candidate = { first, second, score, changes };
        if (better(candidate, next.get(key))) next.set(key, candidate);
      }
    }
    states = Array.from(next.values());
  }
  return states.reduce((best, s) => better(s, best) ? s : best, null);
}

NX.volunteerPlan = function (courses) {
  const rows = courses.map(c => {
    const flag = NX.zyTypeOf(c);
    const from = NX.volunteerLevel(c);
    const locked = NX.isVolunteerLocked(c);
    // 锁定课仍占用本档名额，当前中签率也参与全中概率。
    const ranks = from === null ? [] : from === 0 || locked ? [from] : [1, 2, 3];
    const probs = {};
    for (const rank of ranks) {
      probs[rank] = NX.calcProb(c, flag, rank, from).prob;
    }
    return { code: c.code, seq: c.seq || '0', name: c.name || c.code, flag, from, locked, ranks, probs };
  });
  const missing = rows.filter(r => !(r.probs[r.from] >= 0));
  if (!rows.length || missing.length) return { rows, missing, current: null, best: null, changes: [] };
  const current = rows.reduce((p, r) => p * r.probs[r.from], 1);
  if (!NX.state.volunteerLocks) return { rows, missing, current, best: null, changes: [], lockUnavailable: true };
  const changes = [];
  let score = 0;
  for (const [flag, limits] of Object.entries(NX.ZY_LIMITS)) {
    const group = rows.filter(r => r.flag === flag);
    if (limits.some(([rank, max]) => group.filter(r => r.from === rank).length > max)) {
      return { rows, missing, current, best: null, changes: [], overLimit: flag };
    }
    const best = bestVolunteerGroup(group, limits);
    // 任一组无法全中时，全局乘积必为零，不为同分方案改动志愿。
    if (!best) return { rows, missing, current, best: 0, changes: [], blocked: flag };
    score += best.score;
    changes.push(...best.changes);
  }
  return { rows, missing, current, best: changes.length ? Math.exp(score) : current, changes };
};

NX.probBg = function (color) {
  if (color === '#137347') return 'rgba(22,163,74,.10)';
  if (color === '#9a5b08') return 'rgba(217,119,6,.11)';
  if (color === '#b42332') return 'rgba(220,38,38,.095)';
  return 'rgba(140,140,134,.10)';
};

NX.currentProbMeta = function (course, flag, zy) {
  const p = NX.calcProb(course, flag, zy);
  return {
    ...p,
    flag,
    zy,
    flagLabel: NX.flagName(flag),
    bg: NX.probBg(p.color),
  };
};

NX.selectedProbMeta = function (course) {
  const selected = NX.getCourse(course.code, course.seq) || course;
  const priority = selected.priorityVolunteer === true;
  const flag = priority ? 'rx' : NX.typeCodeToFlag(selected.typeCode || course.typeCode);
  const zy = NX.officialRank(selected);
  const meta = NX.currentProbMeta(selected, flag, zy);
  return meta.prob >= 0 || selected === course ? meta : NX.currentProbMeta(course, flag, zy);
};

NX.currentProbLine = function (course, flag, zy) {
  const { esc } = NX;
  const p = NX.currentProbMeta(course, flag, zy);
  const pillClass = p.prob >= 0 ? '' : ' nx-prob-pill-muted';
  const pillStyle = p.prob >= 0 ? 'style="background:' + p.bg + ';color:' + p.color + '"' : '';
  const detail = p.ratioLabel && p.ratioLabel !== '无数据' ? ' · ' + p.ratioLabel : '';
  return '<div class="nx-prob-line nx-current-prob" data-code="' + esc(course.code) + '" data-seq="' + esc(course.seq || '0') + '" data-flag="' + esc(flag) + '" data-zy="' + esc(zy) + '"><span class="nx-prob-label">当前选法</span><span class="nx-prob-pill' + pillClass + '" ' + pillStyle + '>' + esc(p.flagLabel) + ' · ' + p.zy + '志愿 · ' + NX.esc(p.percentLabel || p.label) + detail + NX.marginHtml(p.safetyMargin) + '</span></div>';
};

NX.fullProbGrid = function (courseOrAc, flag, zy) {
  // 显示侧全开（用户十六报拍板）：志愿统计本就是全校公开数据（教务志愿
  // 查询页人人可看）——必修/限选/任选 三行永远全显，非池内课也能看别
  // 人的竞争；体育课走体育志愿单行。采用 OneTHU 整齐对齐的 3×3 概率矩阵。
  const aFlags = NX.isSportsCourse(courseOrAc) ? ['ty'] : ['bx', 'xx', 'rx'];
  const mark = '<small class="nx-pm-marker">当前</small>';
  const cellsHtml = [
    '<span class="nx-pm-h">属性</span>',
    '<span class="nx-pm-h">1志愿</span>',
    '<span class="nx-pm-h">2志愿</span>',
    '<span class="nx-pm-h">3志愿</span>',
  ];
  let priNote = '';
  for (const f of aFlags) {
    if (f === 'rx') {
      const rxV = NX.parseVolArr(courseOrAc.volOptional);
      const pri = rxV && rxV.priority;
      const current = flag === 'rx' && zy === 0;
      if (pri > 0 || current) {
        const p = NX.calcProb(courseOrAc, 'rx', 0);
        const priCls = p.prob < 0 ? ' is-muted' : p.prob >= 0.8 ? ' is-hi' : p.prob >= 0.5 ? ' is-mid' : ' is-low';
        priNote = '<div class="nx-pm-pri" title="按普通志愿提交后，符合条件的任选课由教务系统自动调整为优先志愿">任选优先志愿：<strong class="nx-pm-val' + priCls + '"' + (current ? ' aria-current="true"' : '') + '>' + p.label + (current ? mark : '') + NX.marginHtml(p.safetyMargin) + '</strong>' + (p.ratioLabel && p.ratioLabel !== '无数据' ? ' <span>(' + p.ratioLabel + ')</span>' : '') + '</div>';
      }
    }
    cellsHtml.push('<span class="nx-pm-flag">' + NX.flagName(f) + '</span>');
    for (let z = 1; z <= 3; z++) {
      const p = NX.calcProb(courseOrAc, f, z);
      const toneCls = p.prob < 0 ? ' is-muted' : p.prob >= 0.8 ? ' is-hi' : p.prob >= 0.5 ? ' is-mid' : ' is-low';
      const title = p.prob >= 0 && p.ratioLabel ? (p.label + ' · ' + p.ratioLabel) : p.label;
      const current = f === flag && z === zy;
      const hint = current ? '当前 · ' + NX.flagName(f) + ' · 第' + z + '志愿 · ' + title : title;
      cellsHtml.push('<span class="nx-pm-val' + toneCls + '" title="' + NX.esc(hint) + '"' + (current ? ' aria-current="true"' : '') + '>' + (p.prob >= 0 ? p.label : '—') + (current ? mark : '') + NX.marginHtml(p.safetyMargin) + '</span>');
    }
  }
  return '<div class="nx-prob-matrix">' + cellsHtml.join('') + '</div>' + priNote;
};
