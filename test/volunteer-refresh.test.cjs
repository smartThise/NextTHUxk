const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

function load() {
  const context = vm.createContext({
    console, window: {}, chrome: { runtime: { getManifest: () => ({ version: 'test' }) } }, setTimeout, clearTimeout,
  });
  for (const file of ['config', 'data', 'probability', 'state', 'render']) {
    const filename = 'src/' + file + '.js';
    vm.runInContext(fs.readFileSync(path.join(root, filename), 'utf8'), context, { filename });
  }
  context.NX.state.allCourses = [{ code: '10431295', seq: '01', name: '示例课', selected: true, zy: 3, typeCode: '006' }];
  return context.NX;
}

function button(revision = 0) {
  return {
    dataset: { code: '10431295', seq: '1', currentZy: '3', targetZy: '2', semesterRevision: String(revision) },
    disabled: false,
  };
}

for (const outcome of ['success', 'rejection', 'network failure']) {
  test(`an official adjustment refreshes every view after ${outcome}`, async () => {
    const NX = load();
    const btn = button();
    const calls = [];
    NX.changeVolunteer = async (...args) => {
      calls.push(args);
      if (outcome === 'network failure') throw new Error('network down');
      return { ok: outcome === 'success' };
    };
    NX.refreshSelected = async ({ preservePreview }) => calls.push(['refresh', preservePreview]);
    NX.showXkResult = ({ ok }) => calls.push(['notice', ok]);
    await NX.handleVolunteerAdjustment(btn);
    clearTimeout(NX.state._lastAdjustedTimer);
    assert.deepEqual(calls, [['10431295', '01', 2], ['notice', outcome === 'success'], ['refresh', true]]);
    assert.equal(btn.disabled, false);
  });
}

test('a second view cannot submit a concurrent or stale adjustment', async () => {
  const NX = load();
  let finish;
  let writes = 0;
  NX.changeVolunteer = () => {
    writes++;
    return new Promise(resolve => { finish = resolve; });
  };
  NX.refreshSelected = async () => { NX.state.allCourses[0].zy = 2; };
  NX.showXkResult = () => {};
  const first = NX.handleVolunteerAdjustment(button());
  await NX.handleVolunteerAdjustment(button());
  assert.equal(writes, 1);
  finish({ ok: true });
  await first;
  clearTimeout(NX.state._lastAdjustedTimer);
  await NX.handleVolunteerAdjustment(button());
  assert.equal(writes, 1);
});

test('switching away and back hides the pending adjustment and discards its late receipt', async () => {
  const NX = load();
  const state = NX.state;
  const list = { dataset: {}, addEventListener() {}, querySelector() { return null; } };
  const hint = {};
  state.SEM = 'first';
  state.rightTab = 'volunteer';
  state.$ = id => ({ 'nx-volunteer-list': list, 'nx-volunteer-hint': hint })[id];
  const notices = [];
  let finish;
  let writes = 0;
  NX.changeVolunteer = () => {
    writes++;
    return new Promise(resolve => { finish = resolve; });
  };
  NX.showXkResult = res => notices.push(res);
  NX.refreshSelected = async () => { throw new Error('a stale adjustment must not refresh the current view'); };
  const oldButton = button();
  const pending = NX.handleVolunteerAdjustment(oldButton);
  assert.match(hint.className, /is-busy/);
  assert.match(list.innerHTML, /data-semester-revision="0"/);

  NX.setSemester('second');
  NX.renderVolunteerList();
  assert.match(list.innerHTML, /正在读取本学期志愿/);
  assert.equal(hint.className, 'nx-volunteer-hint');
  NX.setSemester('first');
  state.semesterLoading = false;
  NX.renderVolunteerList();
  assert.doesNotMatch(list.innerHTML, /is-submitting|data-semester-revision="0"/);
  finish({ ok: true });
  await pending;
  assert.equal(notices.length, 0);
  assert.equal(state._lastAdjusted, null);
  assert.equal(hint.className, 'nx-volunteer-hint');
  assert.equal(oldButton.disabled, false);

  await NX.handleVolunteerAdjustment(oldButton);
  assert.equal(writes, 1);
  NX.changeVolunteer = async () => ({ ok: true });
  NX.refreshSelected = async () => { state.allCourses[0].zy = 2; };
  await NX.handleVolunteerAdjustment(button(2));
  clearTimeout(state._lastAdjustedTimer);
  assert.match(hint.textContent, /教务已确认/);
  assert.match(list.innerHTML, /已调入/);
});

test('a selected-list refresh from an old semester cannot replace current candidates', async () => {
  const NX = load();
  const state = NX.state;
  state.SEM = 'first';
  NX.store = { get: async () => ({}) };
  NX.fetchLevelTable = async () => ({});
  let finishCandidates, started;
  const readStarted = new Promise(resolve => { started = resolve; });
  NX.fetchSelectedCourses = async () => [];
  NX.fetchCandidateCourses = () => {
    started();
    return new Promise(resolve => { finishCandidates = resolve; });
  };
  NX.filterCourses = () => { throw new Error('a stale refresh must not render'); };
  const pending = NX.refreshSelected({ authoritativeOnly: true });
  await readStarted;
  assert.equal(typeof finishCandidates, 'function');
  NX.setSemester('second');
  const currentCandidates = [{ code: 'current' }];
  state.candidateCourses = currentCandidates;
  finishCandidates([{ code: 'old' }]);
  await pending;
  assert.equal(state.candidateCourses, currentCandidates);
});

test('a search card uses the enrolled section and official preference even when the search result has neither flag nor preference', () => {
  const NX = load();
  NX.findPreviewConflicts = () => [];
  const row = { code: '10431295', seq: '1', name: '示例课', credits: 3 };
  const ctx = { stageSet: new Set(), candMap: new Map() };
  const card = () => NX.courseCardHtml(row, ctx);
  assert.match(card(), /已选·3志愿/);
  assert.match(card(), /class="nx-vol-btn" data-code="10431295" data-seq="01" data-current-zy="3" data-target-zy="2"/);
  NX.state.allCourses[0].zy = 2;
  assert.match(card(), /已选·2志愿/);
  assert.match(card(), /data-current-zy="2" data-target-zy="1"/);
  row.seq = '2';
  assert.doesNotMatch(card(), /data-target-zy=/);
});

test('priority selections are read-only and filled slots remain disabled', () => {
  const NX = load();
  const c = NX.state.allCourses[0];
  c.zy = 2;
  NX.state.allCourses.push({ ...c, code: 'other', zy: 1 });
  assert.match(NX.volunteerControlsHtml(c), /data-target-zy="1"[^>]* disabled>/);
  assert.doesNotMatch(NX.volunteerControlsHtml(c), /data-target-zy="3"[^>]* disabled>/);
  c.priorityVolunteer = true;
  assert.match(NX.volunteerControlsHtml(c), /优先志愿/);
  assert.doesNotMatch(NX.volunteerControlsHtml(c), /data-target-zy=/);
  assert.equal(NX.canAdjustZy(c.code, c.seq, 3), false);
});

test('the volunteer board displays each rank with one applicant moved within the official track', () => {
  const NX = load();
  const state = NX.state;
  const list = { dataset: {}, addEventListener() {}, querySelector() { return null; } };
  state.rightTab = 'volunteer';
  state.$ = id => id === 'nx-volunteer-list' ? list : null;
  const course = state.allCourses[0];
  Object.assign(course, { zy: 1, volCapacity: 26, volRequired: '26,4,6', volElective: '0,0,0' });
  state.allCourses.push(
    { ...course, code: 'other-1', zy: 2 },
    { ...course, code: 'other-2', zy: 2 },
    { ...course, code: 'sports', name: '体育示例', zy: 3, typeCode: 'ty', volSports: '40' },
    { ...course, code: 'priority', name: '优先示例', priorityVolunteer: true, volRequired: '0,0,0', volOptional: '(30)3,4,5' },
  );
  const row = name => (list.innerHTML.match(/<li class="nx-vol-row[^>]*>[\s\S]*?<\/li>/g) || [])
    .find(html => html.includes('<strong>' + name + '</strong>'));
  const chances = html => [...html.matchAll(/class="nx-vol-chance[^"]*">([^<]+)/g)].map(match => match[1]);

  NX.renderVolunteerList();
  assert.deepEqual(chances(row('示例课')), ['100%', '20%', '0%']);
  assert.match(row('示例课'), /is-full[^>]* aria-disabled="true"[^>]*预计选上 20%/);
  assert.deepEqual(chances(row('体育示例')), ['—', '—', '65%']);
  assert.match(row('优先示例'), /当前优先志愿 · 87%/);
  assert.equal(chances(row('优先示例')).length, 3);
  assert.doesNotMatch(row('优先示例'), /data-target-zy/);

  course.zy = 2;
  course.volRequired = '25,5,6';
  NX.renderVolunteerList();
  assert.match(row('示例课'), /is-current[^>]*当前为第2志愿 · 预计选上 20%/);
  assert.deepEqual(chances(row('示例课')), ['100%', '20%', '0%']);
  state.isQueuePhase = true;
  NX.renderVolunteerList();
  assert.deepEqual(chances(row('示例课')), ['—', '—', '—']);
});

test('the probability matrix marks the current section preference and leaves unsubmitted choices unmarked', () => {
  const NX = load();
  NX.findPreviewConflicts = () => [];
  const course = NX.state.allCourses[0];
  const row = { ...course, seq: '1', available: true, typeCode: '007', zy: 2 };
  const card = () => NX.courseCardHtml(row, { stageSet: new Set(), candMap: new Map() });
  assert.match(card(), /title="当前 · 必修 · 第3志愿[^"]*" aria-current="true"/);
  assert.equal((card().match(/aria-current="true"/g) || []).length, 1);
  course.priorityVolunteer = true;
  assert.match(card(), /任选优先志愿：<strong[^>]+aria-current="true"/);
  course.selected = false;
  assert.doesNotMatch(card(), /aria-current="true"|nx-pm-marker/);
});
