const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function load(rows = []) {
  const target = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] };
  const ctx = vm.createContext({
    window: {},
    chrome: { runtime: { getManifest: () => ({ version: 'test' }) } },
    DOMParser: class { parseFromString() { return { querySelectorAll: () => rows }; } },
    console: { log() {} },
  });
  for (const file of ['config', 'data', 'probability', 'state', 'render']) {
    vm.runInContext(readFileSync(join(__dirname, '../src', file + '.js'), 'utf8'), ctx);
  }
  ctx.NX.state.$ = id => id === 'nextthuxk-preview-tt' ? target : null;
  return { NX: ctx.NX, target };
}

function course(code, day, votes) {
  return {
    code, seq: '01', name: '课程' + code, teacher: '很长的教师姓名', time: ('一二三四五六日'.indexOf(day) + 1) + '-1(全周)',
    flag: 'bx', typeCode: '006', zy: 3, volCapacity: 100, volRequired: votes,
  };
}

test('preview shows a dedicated probability even on compact blocks and labels unavailable data', () => {
  const { NX, target } = load();
  const entries = [
    course('A', '一', '0,0,100'),
    { ...course('B', '二', '0,0,160'), time: '', note: '周二 08:00-08:20' },
    course('C', '三', '0,0,400'),
    course('D', '四', ''),
  ];
  NX.state.allCourses = entries;
  NX.renderPreviewTT(entries, '当前已选');
  assert.deepEqual([...target.innerHTML.matchAll(/data-tone="(\w+)"/g)].map(m => m[1]), ['success', 'warning', 'error', 'warning']);
  assert.deepEqual([...target.innerHTML.matchAll(/nx-pv-block-status">([^<]+)</g)].map(m => m[1]), ['100%', '63%', '25%', '无数据']);
  assert.match(target.innerHTML, /is-compact[^>]*data-code="B"[^>]*>.+?nx-pv-block-status">63%/);
  assert.doesNotMatch(target.innerHTML, /nx-pv-block-sub">[^<]*%/);
});

test('formal enrollment distinguishes selected, queued, remaining, full and unknown', () => {
  const { NX, target } = load();
  const entries = ['A', 'B', 'C', 'D', 'E'].map((code, i) => course(code, '一二三四五'[i], ''));
  NX.state.allCourses = entries.map((c, i) => ({ ...c, selected: i === 0 }));
  NX.state.candidateCourses = [{ ...entries[1], myPos: 2 }];
  NX.state.isQueuePhase = true;
  NX.state.queueDataMap = { C_1: { qRemaining: 6, qQueue: 0 }, D_1: { qRemaining: 0, qQueue: 0 } };
  NX.renderPreviewTT(entries, '暂存区预览');
  assert.deepEqual([...target.innerHTML.matchAll(/data-tone="(\w+)"/g)].map(m => m[1]), ['success', 'warning', 'success', 'error', 'warning']);
  assert.deepEqual([...target.innerHTML.matchAll(/nx-pv-block-status">([^<]+)</g)].map(m => m[1]), ['已选', '排队#2', '余6', '已满', '无数据']);
  assert.match(target.innerHTML, /nx-pv-vol-controls[^>]*>.*?data-code="A" data-seq="01" data-current-zy="3" data-target-zy="2"/);
  assert.equal([...target.innerHTML.matchAll(/data-target-zy=/g)].length, 1);
});

test('confirmed optional priority uses the same calculation in the card and selected preview', () => {
  const { NX, target } = load();
  const c = {
    ...course('A', '一', '10,0,0'), selected: true, priorityVolunteer: true,
    typeCode: '007', zy: 0, volCapacity: 60, volElective: '10,0,0', volOptional: '(80)0,0,1',
  };
  NX.state.allCourses = [c];
  assert.equal(NX.calcProb(c, 'rx', 0).percentLabel, '50%');
  assert.equal(NX.calcProb(c, 'rx', 3).percentLabel, '0%');
  assert.equal(NX.selectedProbMeta({ ...c, priorityVolunteer: false }).percentLabel, '50%');
  assert.match(NX.fullProbGrid(c, 'rx'), /任选优先志愿：<strong[^>]*>50%/);
  NX.renderPreviewTT([c], '当前已选');
  assert.match(target.innerHTML, /nx-pv-block-status">50%/);
});

test('refreshing after an adjustment retains stats for sections omitted from the new response', async () => {
  const { NX, target } = load();
  const a = { ...course('A', '一', '0,0,100'), selected: true };
  const b = { ...course('B', '二', '0,0,160'), selected: true };
  const searchRow = { ...b };
  const state = NX.state;
  state.allCourses = [a, b];
  state._searchRows = [searchRow];
  state.volMap = { B_1: { code: 'B', seq: '1', capacity: 100, volRequired: '0,0,160' } };
  NX.store = { get: async () => false, set: async () => {} };
  NX.fetchSelectedCourses = async ({ authoritativeOnly }) => {
    assert.equal(authoritativeOnly, true);
    return [{ ...a, seq: '1', zy: 2 }];
  };
  NX.fetchLevelTable = async () => ({});
  NX.fetchCandidateCourses = async () => [];
  NX.syncStageWithWholeTT = async () => {};
  NX.fetchQueueData = async () => ({ phase: false, map: {} });
  NX.fetchVolunteer = async () => ({ A_1: { code: 'A', seq: '1', capacity: 100, volRequired: '0,125,0' } });
  NX.filterCourses = () => {};
  await NX.refreshSelected({ authoritativeOnly: true, preservePreview: true });
  assert.equal(a.zy, 2);
  assert.equal(b.selected, true);
  assert.equal(searchRow.volRequired, '0,0,160');
  assert.match(target.innerHTML, /data-code="B".*?nx-pv-block-status">63%/);
  assert.equal(NX.selectedProbMeta({ ...b, volRequired: '' }).percentLabel, '63%');
});

test('only the official priority label marks an optional selection as priority', async () => {
  const makeRow = (code, preference) => ({
    querySelector: () => ({ getAttribute: () => 'fixture;' + code + ';1;' }),
    querySelectorAll: () => ['', '任选', preference, code, '示例课程', '1', '1-1(全周)', '教师', '3']
      .map(textContent => ({ textContent })),
  });
  const rows = [makeRow('40000100', '优先志愿'), makeRow('40000200', '第2志愿')];
  const { NX } = load(rows);
  NX.state.isZhjwxk = true;
  NX.fetchPage = async () => '<script>const grid = [["40000200,1","3","007","否",""]];</script>';
  NX.overrideFromWholeTT = async selected => selected;
  const selected = await NX.fetchSelectedCourses();
  assert.equal(selected[0].priorityVolunteer, true);
  assert.equal(selected[0].typeCode, '007');
  assert.equal(selected[1].priorityVolunteer, false);
  assert.equal(selected[1].zy, 2);
  assert.equal(selected[1].typeCode, '007');
});

test('a locked class without a withdrawal control stays selected and out of draft removals', async () => {
  const lockedRow = (status, code) => ({
    querySelector: () => null,
    querySelectorAll: () => [status, '必修', '第三志愿', code, '示例课程', '0', '2-6(全周)', '教师', '2']
      .map(textContent => ({ textContent })),
  });
  const { NX, target } = load([lockedRow('不可退', '10000001'), lockedRow('', '10000002')]);
  NX.state.isZhjwxk = true;
  NX.fetchPage = async () => '<div id="content_1"></div>';
  const selected = await NX.fetchSelectedCourses({ authoritativeOnly: true });
  assert.equal(selected.length, 1);
  const [entry] = selected;
  assert.equal(entry.seq, '0');
  assert.equal(entry.zy, 3);
  assert.equal(entry.withdrawLocked, true);
  NX.state.allCourses = [{ ...entry, selected: true, volCapacity: 25, volRequired: '0,0,25' }];
  NX.renderPreviewTT(NX.state.allCourses, '当前已选');
  assert.match(target.innerHTML, /示例课程/);
  assert.match(target.innerHTML, /100% · 不可退选/);
  assert.doesNotMatch(target.innerHTML, /class="nx-tta-x"/);
  const diff = NX.diffDraftCourses(selected, [], []);
  assert.equal(diff.toDropSel.length, 0);
  assert.equal(diff.lockedSelected[0], entry);
  NX.fetchFormSubmit = () => { throw new Error('locked course must never be submitted'); };
  assert.equal((await NX.dropCourse(entry.code, '00')).ok, false);
});

test('custom occupancy conflicts with overlapping courses on the same weekday', () => {
  const { NX } = load();
  const monday = course('A', '一', '');
  const event = { id: 1, manual: true, name: '例会', day: 1, begin: '09:00', end: '10:30', time: '' };
  NX.state.manualEvents = [event];
  assert.equal(NX.findPreviewConflicts(monday)[0].name, '例会');
  assert.equal(NX.findPreviewConflicts(course('B', '二', '')).length, 0);
  assert.equal(NX.findPreviewConflicts({ time: '周一10:30-11:30' }).length, 0);
  assert.equal(NX.detectConflicts([monday]).length, 1);
  NX.state.manualEvents = [];
  assert.equal(NX.findPreviewConflicts(monday).length, 0);
});

test('weekday preview hides weekend columns and courses and restores both', () => {
  const { NX, target } = load();
  const toggle = { checked: true };
  const lookup = NX.state.$;
  NX.state.$ = id => id === 'nx-pv-hide-weekends' ? toggle : lookup(id);
  NX.renderPreviewTT([course('F', '五', ''), course('S', '六', '')], '当前已选');
  assert.equal(target.innerHTML.match(/class="nx-pv-day-cell/g).length, 5);
  assert.match(target.innerHTML, /课程F/);
  assert.doesNotMatch(target.innerHTML, /课程S|周六|周日/);
  toggle.checked = false;
  toggle.onchange();
  assert.equal(target.innerHTML.match(/class="nx-pv-day-cell/g).length, 7);
  assert.match(target.innerHTML, /课程S/);
});

test('saved favorites survive reload and stay scoped to a semester and section', async () => {
  const { NX } = load();
  const records = {};
  NX.browser.storage = { local: {
    getKeys: async () => Object.keys(records),
    get: async keys => Object.fromEntries(keys.map(k => [k, records[k]])),
    set: async patch => Object.assign(records, patch),
    remove: async key => { delete records[key]; },
  } };
  const openSemester = sem => NX.loadFavorites(NX.state.SEM = sem);
  const first = course('A', '一', '');
  const second = { ...first, seq: '02' };
  await openSemester('2026-2027-1');
  await NX.setFavorite(second, true);
  await openSemester('2026-2027-2');
  assert.equal(NX.favoriteCourses().length, 0);
  await openSemester('2026-2027-1');
  assert.equal(NX.favoriteCourses()[0].seq, '02');
  assert.equal(NX.state.favorites.has(NX.favoriteKey(first)), false);
  await NX.setFavorite(second, false);
  await openSemester('2026-2027-1');
  assert.equal(NX.favoriteCourses().length, 0);
});

test('priority ranks round-trip through import, stage, preview and drafts', () => {
  const { NX } = load();
  const el = () => ({ innerHTML: '', querySelectorAll: () => [], querySelector: () => null });
  const stage = el(), drafts = el();
  const rows = ['30240573', '40240513'].map((code, i) => ({
    ...course(code, '一', '0,0,0'), seq: String(2 - i), typeCode: '007', flag: 'rx', baseFlag: 'rx',
    selected: true, priorityVolunteer: true, zy: 0, volElective: '0,0,0', volOptional: '(20)0,0,200',
  }));
  Object.assign(NX.state, { allCourses: rows, stageCart: [], expandedDraft: 0,
    $: id => ({ 'nextthuxk-stage-list': stage, 'nextthuxk-drafts': drafts })[id] || null });
  Object.assign(NX, { store: { set() {} }, scheduleProbBackfill() {}, showXkResult(r) { assert.ok(r.ok, r.msg); } });
  NX.importToStage(JSON.stringify({ courses: rows.map((r, i) =>
    ({ code: r.code, name: r.name, seq: '0' + r.seq, flag: 'rx', baseFlag: 'rx', zy: i ? '0' : 0 })) }));
  assert.deepEqual(Array.from(NX.state.stageCart, c => c.zy), [0, 0]);
  NX.state.savedDrafts = [{ name: 'C', createdAt: 0, courses: NX.state.stageCart }];
  NX.renderDrafts();
  for (const block of [stage, drafts]) {
    assert.equal(block.innerHTML.match(/value="0" selected>优先志愿/g)?.length, 2);
    assert.equal(block.innerHTML.match(/nx-zy-select" disabled/g)?.length, 4);
    assert.match(block.innerHTML, /100%/);
  }
  assert.equal(NX.draftChoice({ ...rows[0], zy: 3 }).zy, 0);
  assert.equal(NX.draftChoice({ ...rows[0], seq: '99', zy: 3 }).zy, 3);
});

test('only explicit optional priority is rank zero in a draft', () => {
  const { NX } = load();
  for (const zy of [0, '0']) assert.equal(NX.draftRank('rx', zy), 0);
  for (const zy of [null, undefined, '', false]) assert.equal(NX.draftRank('rx', zy), null);
  for (const flag of ['bx', 'xx', 'ty']) assert.equal(NX.draftRank(flag, 0), null);
  for (const zy of [1, 2, 3]) assert.equal(NX.draftRank('rx', String(zy)), zy);
});

test('an imported priority cannot fall through to an ordinary third-rank submission', async () => {
  const { NX } = load();
  NX.fetchFormSubmit = () => assert.fail('priority must not send a form');
  for (const rank of [0, '0']) {
    const result = await NX.submitCourse('40240513', '1', rank, 'rx');
    assert.equal(result.ok, false);
    assert.match(result.msg, /任选优先/);
  }
});

test('raw zero without a priority label remains unknown, including probability and export', async () => {
  const { NX } = load([{
    querySelector: () => ({ getAttribute: () => 'fixture;40000100;1;' }),
    querySelectorAll: () => ['', '任选', '', '40000100', '示例课程', '1', '1-1(全周)', '教师', '3']
      .map(textContent => ({ textContent })),
  }]);
  NX.state.isZhjwxk = true;
  NX.fetchPage = async () => '<script>const grid = [["40000100,1","0","007","否",""]];</script>';
  const [c] = await NX.fetchSelectedCourses({ authoritativeOnly: true });
  assert.equal(c.zy, null);
  assert.equal(c.priorityVolunteer, false);
  Object.assign(c, { flag: 'rx', selected: true, volOptional: '(5)10,10,10', volCapacity: 10 });
  NX.state.allCourses = [c];
  assert.equal(NX.selectedProbMeta(c).prob, -1);
  assert.equal(NX.draftChoice(c).zy, null);
  assert.match(NX.draftSelectOptions(c, ['rx']).zyOpts, /志愿未知/);
  assert.doesNotMatch(NX.volunteerControlsHtml(c), /nx-vol-btn/);
  assert.equal(NX.calcProb(c, 'rx', 0).prob, 1);
});

test('draft migration keeps optional priority zero and serializes unknown as null', () => {
  const { NX } = load();
  const courses = [{ flag: 'rx', zy: '0' }, { flag: 'ty', zy: 0 }, { flag: 'rx' },
    { flag: 'bx', zy: '2' }, { flag: 'rx', zy: null }];
  assert.equal(NX.normalizeDraftRanks(courses), true);
  assert.deepEqual(JSON.parse(JSON.stringify(courses)).map(c => c.zy), [0, null, null, 2, null]);
  assert.equal(NX.normalizeDraftRanks(courses), false);
});

test('queue fallback never fabricates third choice or promotes unconfirmed cached zero', async () => {
  const { NX } = load();
  NX.state.isQueuePhase = true;
  NX.fetchLevelTable = async () => ({});
  const cache = { x_1: { zy: 3, confirmed: false }, y_1: { zy: 0, typeCode: '007', confirmed: false } };
  const rows = ['x', 'y', 'z', 'unselected'].map(code => ({ code, seq: '1' }));
  await NX.resolveCourseZy(rows, { x_1: { zy: null }, y_1: { zy: null },
    z_1: { zy: 0, typeCode: '007', priorityVolunteer: true } }, cache);
  assert.deepEqual(rows.map(c => c.zy), [null, null, 0, null]);
  assert.deepEqual([cache.x_1.zy, cache.y_1.zy, cache.z_1.zy], [null, null, 0]);
});

test('unknown and priority never send an adjustment or a new registration', async () => {
  const { NX } = load();
  NX.fetchFormSubmit = () => assert.fail('must not submit a form');
  for (const rank of [0, '0', null, undefined, '']) {
    assert.equal((await NX.changeVolunteer('a', '1', rank)).ok, false);
    assert.equal((await NX.submitCourse('a', '1', rank, 'rx')).ok, false);
  }
});
