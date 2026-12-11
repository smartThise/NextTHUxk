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

function button() {
  return {
    dataset: { code: '10431295', seq: '1', currentZy: '3', targetZy: '2' },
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
  await NX.handleVolunteerAdjustment(button());
  assert.equal(writes, 1);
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
