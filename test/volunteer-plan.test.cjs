const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function loadNX(confirm = () => false) {
  const ctx = vm.createContext({
    window: { confirm },
    chrome: { runtime: { getManifest: () => ({ version: 'test' }) }, storage: { local: { get: async () => ({}) } } },
    console,
    setTimeout,
    clearTimeout,
    AbortController,
    DOMException,
    URLSearchParams,
  });
  for (const name of ['config', 'data', 'probability', 'state', 'render']) {
    vm.runInContext(readFileSync(join(__dirname, '../src', name + '.js'), 'utf8'), ctx);
  }
  return ctx.NX;
}

function makeCourse(overrides) {
  return {
    code: '00000001',
    seq: '01',
    name: '测试课程',
    teacher: '张老师',
    department: '社科学院',
    credits: 2,
    capacity: 100,
    remaining: 100,
    available: true,
    volCapacity: 100,
    volApplied: 0,
    volRequired: '0,0,0',
    volElective: '0,0,0',
    volOptional: '0,0,0',
    volSports: '',
    ...overrides,
  };
}

function fullTiers() {
  return ['4,6,20', '9,10,20', '5,5,20'].map((volRequired, i) => makeCourse({
    code: String(101 + i), selected: true, typeCode: '006', zy: i ? 2 : 1, volCapacity: 10, volRequired,
  }));
}

test('a partial statistics response cannot supply odds from another section', () => {
  const NX = loadNX();
  const [a] = fullTiers();
  const b = { ...a, seq: '02' };
  NX.applyVolunteer([a, b], {
    '101_1': { code: '101', seq: '1', capacity: 10, volRequired: '20,0,0' },
  });
  assert.equal(NX.volunteerPlan([a]).current, 0.5);
  const plan = NX.volunteerPlan([a, b]);
  assert.equal(plan.current, null);
  assert.deepEqual(Array.from(plan.missing, r => r.seq), ['02']);
  assert.equal(plan.changes.length, 0);
});

test('a confirmed selection retains its actual track when the catalog has another default', () => {
  const NX = loadNX();
  const c = makeCourse({ code: '1001', selected: true, zy: 2, typeCode: '007', typeLabel: '任选', volOptional: '50,100,0' });
  NX.state.levelMap = { '1001_1': { attr: '必修', typeCode: '006', typeLabel: '必修' } };
  NX.applyLevelMap([c]);
  assert.equal(c.attr, '必修');
  assert.equal(NX.zyTypeOf(c), 'rx');
  assert.equal(NX.volunteerPlan([c]).current, 0.5);
  assert.equal(NX.volunteerPlan([c, { ...c, code: '1002' }, { ...c, code: '1003' }]).overLimit, 'rx');
});

test('joint probabilities use raw odds, hold priority fixed and optimize full tiers together', () => {
  const NX = loadNX();
  const courses = fullTiers();
  courses.push(makeCourse({ code: '201', priorityVolunteer: true, zy: 0, volOptional: '(150)1,2,3' }));
  const plan = NX.volunteerPlan(courses);
  assert.ok(Math.abs(plan.current - 1 / 15) < 1e-12);
  assert.ok(Math.abs(plan.best - 2 / 3) < 1e-12);
  assert.deepEqual(Array.from(plan.changes, c => [c.code, c.to]), [['101', 2], ['102', 1]]);
  assert.deepEqual(Array.from(NX.volunteerSteps(plan), c => [c.code, c.from, c.to]), [
    ['101', 1, 3], ['102', 2, 1], ['101', 3, 2],
  ]);
  assert.deepEqual(courses.map(c => c.zy), [1, 2, 2, 0]);
  assert.equal(NX.formatJointProb(plan.current), '6.67%');
  assert.equal(NX.formatJointProb(0.000001), '<0.01%');
  assert.equal(NX.formatJointProb(0.999999), '>99.99%');
});

test('locked choices keep their slots and odds without preventing other improvements', () => {
  const NX = loadNX();
  const courses = fullTiers();
  NX.state.volunteerLocks.add(NX.favoriteKey(courses[0]));
  const fixed = NX.volunteerPlan(courses);
  assert.equal(fixed.current, 0.1);
  assert.equal(fixed.best, fixed.current);
  assert.equal(fixed.changes.length, 0);
  NX.state.volunteerLocks.clear();
  NX.state.volunteerLocks.add(NX.favoriteKey(courses[2]));
  courses[2].volRequired = '5,10,20';
  const plan = NX.volunteerPlan(courses);
  assert.equal(plan.current, 0.05);
  assert.equal(plan.best, 0.5);
  assert.deepEqual(Array.from(plan.changes, c => c.code), ['101', '102']);
  assert.ok(NX.volunteerSteps(plan).every(s => s.code !== '103'));
  courses[2].volRequired = '10,10,20';
  assert.equal(NX.volunteerPlan(courses).best, 0);
  courses[2].volRequired = '';
  assert.equal(NX.volunteerPlan(courses).current, null);
});

test('volunteer locks persist by semester and normalized section, including unlock and cross-tab changes', async () => {
  const NX = loadNX();
  const records = {};
  NX.browser.storage.local = {
    get: async () => records,
    set: async data => Object.assign(records, data),
    remove: async key => { delete records[key]; },
  };
  const [c] = fullTiers();
  NX.state.SEM = 'spring';
  await NX.setVolunteerLock(c, true);
  assert.equal(NX.isVolunteerLocked({ ...c, seq: '1' }), true);
  assert.equal(NX.isVolunteerLocked({ ...c, seq: '02' }), false);
  assert.equal(NX.isVolunteerLocked({ ...c, zy: 3 }), true);
  NX.setSemester('fall');
  await NX.loadVolunteerLocks();
  assert.equal(NX.isVolunteerLocked(c), false);
  NX.setSemester('spring');
  NX.browser.storage.local.getKeys = async () => Object.keys(records);
  await NX.loadVolunteerLocks();
  NX.state.semesterLoading = false;
  assert.equal(NX.isVolunteerLocked(c), true);
  const key = Object.keys(records)[0];
  await NX.setVolunteerLock(c, false);
  await NX.loadVolunteerLocks();
  assert.equal(NX.isVolunteerLocked(c), false);
  NX.volunteerLocksChanged({ [key]: { newValue: true } }, 'local');
  assert.equal(NX.isVolunteerLocked(c), true);
  NX.volunteerLocksChanged({ [key]: { oldValue: true } }, 'local');
  assert.equal(NX.isVolunteerLocked(c), false);
});

test('stale plans never submit a locked course, including temporary moves', async () => {
  for (const mode of ['preview', 'storage', 'midway']) {
    const NX = loadNX(() => true);
    NX.state.SEM = 'spring';
    const courses = NX.state.allCourses = fullTiers();
    const plan = NX.volunteerPlan(courses);
    const writes = [];
    NX.showXkResult = res => assert.equal(res.ok, false);
    NX.fetchSelectedCourses = async () => courses;
    NX.refreshSelected = async () => {};
    if (mode === 'preview') NX.state.volunteerLocks.add(NX.favoriteKey(courses[0]));
    if (mode === 'storage') NX.browser.storage.local.get = async () => ({ 'nextthuxk_volunteerLock:spring:101_1': true });
    NX.changeVolunteer = async code => {
      writes.push(code);
      NX.state.volunteerLocks.add(NX.favoriteKey(courses[1]));
      return { ok: true };
    };
    await NX.applyVolunteerPlan(plan, NX.semesterGuard());
    assert.deepEqual(writes, mode === 'midway' ? ['101'] : []);
  }
});

test('unknown ranks and absent data never become 100%, closed tiers and ties stay put', () => {
  const NX = loadNX();
  const partial = NX.volunteerPlan([makeCourse({ zy: 0 }), makeCourse({ zy: 3, volRequired: '' })]);
  assert.equal(partial.current, null);
  assert.equal(partial.best, null);
  assert.equal(partial.missing.length, 2);
  assert.doesNotMatch(NX.volunteerPlanHtml(partial), /nx-mix-apply/);
  const limited = NX.volunteerPlan([makeCourse({ zy: 3, volRequired: '200' })]);
  assert.equal(limited.best, 0.5);
  assert.equal(limited.changes.length, 0);
  assert.equal(NX.volunteerPlan([makeCourse({ zy: 3 })]).changes.length, 0);
  const needFirst = [1, 2].map(zy => makeCourse({ code: String(zy), zy, volRequired: '110,10,0' }));
  assert.ok(NX.volunteerPlan([needFirst[1]]).best > 0);
  const blocked = NX.volunteerPlan(needFirst);
  assert.equal(blocked.best, 0);
  assert.equal(blocked.changes.length, 0);
});

test('best allocation agrees with exhaustive enumeration for each category including sports', () => {
  const NX = loadNX();
  for (const [flag, typeCode, field] of [
    ['bx', '006', 'volRequired'], ['xx', '008', 'volElective'],
    ['rx', '007', 'volOptional'], ['ty', 'ty', 'volSports'],
  ]) {
    const courses = ['3,5,12', '8,2,15', '5,5,4', '4,2,20'].map((votes, i) => makeCourse({
      code: String(i), typeCode, zy: Math.min(i + 1, 3), volCapacity: 10, [field]: votes,
    }));
    let max = 0;
    function visit(i, first, second, prob) {
      if (i === courses.length) { max = Math.max(max, prob); return; }
      const c = courses[i];
      for (const to of [1, 2, 3]) {
        if ((to === 1 && first) || (to === 2 && second >= (flag === 'ty' ? 1 : 2))) continue;
        visit(i + 1, first + (to === 1), second + (to === 2), prob * NX.calcProb(c, flag, to, c.zy).prob);
      }
    }
    visit(0, 0, 0, 1);
    const plan = NX.volunteerPlan(courses);
    assert.ok(Math.abs(max - plan.best) < 1e-12);
    const levels = courses.map(c => c.zy);
    for (const s of NX.volunteerSteps(plan)) {
      assert.equal(levels[s.code], s.from);
      levels[s.code] = s.to;
      assert.ok(levels.filter(z => z === 1).length <= 1);
      assert.ok(levels.filter(z => z === 2).length <= (flag === 'ty' ? 1 : 2));
    }
  }
});

test('plan submission checks live ranks, stops on failure or semester switch, and releases the lock', async () => {
  for (const mode of ['cancel', 'stale', 'reject', 'switch', 'ok']) {
    const NX = loadNX(() => mode !== 'cancel');
    const courses = NX.state.allCourses = fullTiers();
    const plan = NX.volunteerPlan(courses);
    const seen = [];
    let result, refreshed = false;
    NX.fetchSelectedCourses = async () => mode === 'stale' ? courses.slice(1) : courses;
    NX.showXkResult = res => { result = res; };
    NX.refreshSelected = async () => { refreshed = true; };
    NX.changeVolunteer = async (code, seq, to) => {
      assert.equal(NX.state._adjustingVolunteer, true);
      seen.push([code, to]);
      if (mode === 'switch') NX.state.semesterRevision++;
      return { ok: mode !== 'reject' || seen.length !== 2, msg: '失败' };
    };
    await NX.applyVolunteerPlan(plan, NX.semesterGuard());
    assert.equal(seen.length, { cancel: 0, stale: 0, reject: 2, switch: 1, ok: 3 }[mode]);
    assert.equal(!!NX.state._adjustingVolunteer, false);
    assert.equal(refreshed, !['cancel', 'switch'].includes(mode));
    if (refreshed) assert.equal(result.ok, mode === 'ok');
    if (mode === 'reject') assert.match(NX.state._volunteerError.msg, /临时调至三志愿/);
  }
});

test('the board keeps PE alternatives out of joint odds and shows unknown ranks separately', () => {
  const NX = loadNX();
  const el = { dataset: {}, addEventListener() {}, innerHTML: '', querySelector: () => null, querySelectorAll: () => [] };
  const ordinary = fullTiers()[0];
  const sports = [1, 2].map(zy => makeCourse({ selected: true, code: 'pe' + zy, typeCode: 'ty', zy, volSports: '300,400,0' }));
  Object.assign(NX.state, { rightTab: 'volunteer', allCourses: [ordinary, ...sports], volunteerLocks: new Set(),
    $: id => id === 'nx-volunteer-list' ? el : null });
  const original = NX.volunteerPlan;
  let result;
  NX.volunteerPlan = courses => (result = original(courses));
  NX.renderVolunteerList();
  assert.equal(result.rows.length, 1);
  assert.equal(result.current, 1);
  ordinary.zy = null;
  NX.renderVolunteerList();
  assert.equal(result.current, null);
  assert.equal(result.missing[0].from, null);
  assert.match(el.innerHTML, /志愿待确认/);
});

test('a margin counts additional same-rank applicants before the first lottery', () => {
  const NX = loadNX();
  for (let slots = 1; slots <= 30; slots++) {
    for (let voters = 0; voters <= slots; voters++) {
      const { safetyMargin } = NX.probResult(slots, voters);
      assert.equal(safetyMargin, slots - voters);
      assert.equal(NX.probResult(slots, voters + safetyMargin).prob, 1);
      const next = NX.probResult(slots, voters + safetyMargin + 1);
      assert.ok(next.prob < 1);
      assert.equal(next.safetyMargin, null);
    }
  }
  assert.match(NX.marginHtml(3), /再增加 4 人就要抽签.*可增3人/);
  assert.match(NX.marginHtml(0), /再增加 1 人就要抽签.*临界/);
  assert.equal(NX.marginHtml(null), '');
  assert.equal(NX.probResult(0, 0).safetyMargin, null);
  assert.equal(NX.probResult(-5, 6).safetyMargin, null);
  assert.equal(NX.probResult(199, 200).percentLabel, '99.5%');
  assert.equal(NX.probResult(4999, 5000).percentLabel, '>99.9%');
});

test('margins use the correct cascade and do not subtract unrelated PE choices', () => {
  const NX = loadNX();
  const c = makeCourse({ volCapacity: 80, volRequired: '20,10,5', volElective: '8,7,5',
    volOptional: '(5)6,4,10', volSports: '50,27,3' });
  const expected = { bx: [60, 50, 45], xx: [37, 30, 25], rx: [14, 10, 0], ty: [30, 3, 0] };
  for (const [flag, margins] of Object.entries(expected)) {
    assert.deepEqual([1, 2, 3].map(rank => NX.calcProb(c, flag, rank).safetyMargin), margins);
  }
  assert.equal(NX.calcProb(c, 'rx', 0).safetyMargin, 20);
  assert.equal(NX.calcProb(c, 'ty', 2).ratioLabel, '27/30');
  assert.match(NX.fullProbGrid(c, 'rx', 0), /任选优先志愿：.*可增20人/);
});

test('a simulated move counts the student once and never mutates published counts', () => {
  const NX = loadNX();
  const c = makeCourse({ volCapacity: 20, volRequired: '10,8,5', volOptional: '(2)1,1,1' });
  assert.equal(NX.calcProb(c, 'bx', 2, 2).safetyMargin, 2);
  assert.equal(NX.calcProb(c, 'bx', 2, 1).safetyMargin, 2);
  assert.equal(NX.calcProb(c, 'bx', 2, 3).safetyMargin, 1);
  assert.equal(c.volRequired, '10,8,5');
  c.volRequired = '0,0,0';
  assert.equal(NX.calcProb(c, 'rx', 1, 0).safetyMargin, 17);
  assert.equal(NX.calcProb(c, 'rx', 0, 3).safetyMargin, 17);
  assert.equal(c.volOptional, '(2)1,1,1');
});

test('unreported levels, missing capacity and unknown ranks never show a safety margin', () => {
  const NX = loadNX();
  const c = makeCourse({ volRequired: '13', volSports: '10,9', volOptional: '(4)', volElective: '' });
  for (const [flag, rank] of [['bx', 1], ['bx', 2], ['ty', 1], ['rx', 3], ['xx', 2], ['bx', null]]) {
    for (const from of [undefined, null, 3]) {
      const p = NX.calcProb(c, flag, rank, from);
      assert.equal(p.prob, -1);
      assert.equal(p.safetyMargin, null);
    }
  }
  assert.equal(NX.calcProb(c, 'bx', 3).safetyMargin, 87);
  assert.equal(NX.calcProb(c, 'ty', 2).safetyMargin, 90);
  assert.equal(NX.calcProb({ ...c, capacity: 0, volCapacity: 0 }, 'bx', 3).safetyMargin, null);
});

test('preview, board, card and draft show the same margin and hide it in the queue phase', () => {
  const NX = loadNX();
  const c = makeCourse({ selected: true, typeCode: 'ty', attr: '体育', time: '1-1(全周)',
    flag: 'ty', zy: 2, volCapacity: 80, volSports: '50,27,3' });
  const tt = { querySelector: () => null, querySelectorAll: () => [] };
  const board = { dataset: {}, addEventListener() {}, querySelector: () => null };
  Object.assign(NX.state, { allCourses: [c], rightTab: 'volunteer',
    $: id => ({ 'nx-volunteer-list': board, 'nextthuxk-preview-tt': tt })[id] });
  const card = () => NX.courseCardHtml(c, { stageSet: new Set(), candMap: new Map() });
  NX.renderPreviewTT([c], '当前已选');
  for (const html of [tt.innerHTML, board.innerHTML, card(), NX.stageProbHtml(c)]) {
    assert.match(html, /再增加 4 人就要抽签/);
    assert.match(html, /可增3人/);
  }
  assert.match(board.innerHTML, /is-current[^>]+再增加 4 人就要抽签/);
  assert.match(card(), /nx-card-inline-prob.*可增3人/);
  c.volSports = '50,30,3';
  NX.renderPreviewTT([c], '当前已选');
  assert.match(tt.innerHTML, /100%<small[^>]*is-tight.*临界/);
  c.volSports = '50,31,3';
  NX.renderPreviewTT([c], '当前已选');
  assert.doesNotMatch(tt.innerHTML, /nx-safety-margin/);
  NX.state.isQueuePhase = true;
  c.volSports = '50,27,3';
  NX.renderPreviewTT([c], '当前已选');
  for (const html of [tt.innerHTML, board.innerHTML, card(), NX.stageProbHtml(c)]) {
    assert.doesNotMatch(html, /nx-safety-margin|再增加/);
  }
});

test('switching the course card rank replaces the previous margin', () => {
  const NX = loadNX();
  const c = makeCourse({ volCapacity: 20, volRequired: '17,3,1', attr: '必修' });
  NX.state.allCourses = [c];
  const inline = { style: {} };
  const rank = { value: '1' };
  const handlers = {};
  NX.bindCardDelegation({ dataset: {}, addEventListener: (event, fn) => { handlers[event] = fn; } });
  const card = { dataset: { code: c.code },
    querySelector: sel => ({ '.nx-zy-select': rank, '.nx-card-inline-prob': inline })[sel] };
  const change = () => handlers.change({ target: { dataset: { seq: c.seq }, closest: () => card,
    classList: { contains: cls => cls === 'nx-zy-select' } } });
  change();
  assert.match(inline.innerHTML, /100%.*可增3人/);
  rank.value = '2';
  change();
  assert.match(inline.innerHTML, /100%.*临界/);
  rank.value = '3';
  change();
  assert.equal(inline.innerHTML, '0%');
});
