const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

function loadState() {
  const confirmations = [];
  const NX = {
    normSeq: value => String(parseInt(value, 10) || 0),
    TAG: '[test]',
    state: {},
  };
  const context = vm.createContext({
    NX,
    console,
    window: {},
    confirm: msg => { confirmations.push(msg); return true; },
    setTimeout,
    clearTimeout,
    Date,
    Math,
    Map,
    Set,
    Promise,
  });
  vm.runInContext(fs.readFileSync(path.join(root, 'src/data.js'), 'utf8'), context, { filename: 'src/data.js' });
  vm.runInContext(fs.readFileSync(path.join(root, 'src/state.js'), 'utf8'), context, { filename: 'src/state.js' });
  return { NX, confirmations };
}

function diff(current, cand, draftCourses) {
  const { NX } = loadState();
  return NX.diffDraftCourses(current, cand, draftCourses);
}

async function promote(current, cand, draftCourses, changeVolunteer) {
  const { NX, confirmations } = loadState();
  const calls = { change: [], refresh: 0, results: [], drops: [], submits: [] };
  const toast = { className: '', style: {}, textContent: '' };
  Object.assign(NX, {
    state: {
      $: id => (id === 'nextthuxk-toast' ? toast : null),
      allCourses: [],
      candidateCourses: [],
    },
    fetchSelectedCourses: async () => current,
    fetchCandidateCourses: async () => cand,
    dropCourse: async (code, seq) => { calls.drops.push([code, seq]); return { ok: true }; },
    submitCourse: async (code, seq, zy, flag) => { calls.submits.push([code, seq, zy, flag]); return { ok: true }; },
    changeVolunteer: async (code, seq, zy) => {
      calls.change.push([code, seq, zy]);
      return changeVolunteer ? changeVolunteer(code, seq, zy) : { ok: true };
    },
    refreshSelected: async () => { calls.refresh++; },
    renderPreviewTT: () => {},
    showXkResult: res => { calls.results.push(res); },
  });
  await NX.promoteDraft({ name: '测试草稿', courses: draftCourses });
  return { calls, confirmations };
}

test('a changed volunteer on a selected course becomes an adjustment, not a submit', () => {
  const out = diff(
    [{ code: '10431295', seq: '0', zy: 3 }],
    [],
    [{ code: '10431295', seq: '0', zy: 1 }]
  );
  assert.equal(out.toDropSel.length, 0);
  assert.equal(out.toSubmit.length, 0);
  assert.equal(out.toAdjustSel.length, 1);
  assert.equal(out.toAdjustSel[0].from, 3);
  assert.equal(out.toAdjustSel[0].to, 1);
});

test('identical selected courses produce no actions', () => {
  const out = diff(
    [{ code: '10431295', seq: '0', zy: 3 }],
    [],
    [{ code: '10431295', seq: '0', zy: 3 }]
  );
  assert.equal(out.toDropSel.length, 0);
  assert.equal(out.toDropQueue.length, 0);
  assert.equal(out.toAdjustSel.length, 0);
  assert.equal(out.toSubmit.length, 0);
});

test('unknown current volunteer (null) is never adjusted blindly', () => {
  const out = diff(
    [{ code: '10431295', seq: '0', zy: null }],
    [],
    [{ code: '10431295', seq: '0', zy: 1 }]
  );
  assert.equal(out.toAdjustSel.length, 0);
  assert.equal(out.toSubmit.length, 0);
});

test('leading-zero course sequence differences do not look like changes', () => {
  const out = diff(
    [{ code: '10431295', seq: '01', zy: 3 }],
    [],
    [{ code: '10431295', seq: '1', zy: 1 }]
  );
  assert.equal(out.toDropSel.length, 0);
  assert.equal(out.toSubmit.length, 0);
  assert.equal(out.toAdjustSel.length, 1);
});

test('candidate queue volunteer differences stay untouched for now', () => {
  const out = diff(
    [],
    [{ code: '20740164', seq: '0', zy: 3 }],
    [{ code: '20740164', seq: '0', zy: 1 }]
  );
  assert.equal(out.toDropQueue.length, 0);
  assert.equal(out.toAdjustSel.length, 0);
  assert.equal(out.toSubmit.length, 0);
});

test('draft-only courses are submitted', () => {
  const out = diff([], [], [{ code: '10680131', seq: '0', zy: 2 }]);
  assert.equal(out.toSubmit.length, 1);
  assert.equal(out.toSubmit[0].code, '10680131');
});

test('selected and queued courses missing from the draft are dropped', () => {
  const out = diff(
    [{ code: '10431295', seq: '0', zy: 3 }],
    [{ code: '20740164', seq: '0', zy: 3 }],
    []
  );
  assert.deepEqual(out.toDropSel.map(c => c.code), ['10431295']);
  assert.deepEqual(out.toDropQueue.map(c => c.code), ['20740164']);
});

test('promoteDraft applies the volunteer change instead of declaring identical', async () => {
  const { calls, confirmations } = await promote(
    [{ code: '10431295', seq: '0', zy: 3, name: '大学物理（水木）' }],
    [],
    [{ code: '10431295', seq: '0', zy: 1, name: '大学物理（水木）' }],
    async () => ({ ok: true, msg: '志愿已调整为第1志愿' })
  );
  assert.deepEqual(calls.change, [['10431295', '0', 1]]);
  assert.equal(calls.refresh, 1);
  const last = calls.results[calls.results.length - 1];
  assert.equal(last.ok, true);
  assert.match(last.msg, /已提交/);
  assert.ok(!calls.results.some(r => /一致/.test(r.msg || '')));
  assert.ok(confirmations.some(text => /调整志愿/.test(text)));
});

test('promoteDraft surfaces a volunteer adjustment rejection and still refreshes', async () => {
  const { calls } = await promote(
    [{ code: '10431295', seq: '0', zy: 3, name: '大学物理（水木）' }],
    [],
    [{ code: '10431295', seq: '0', zy: 1, name: '大学物理（水木）' }],
    async () => ({ ok: false, msg: '超出必修课第一志愿选课门数限制' })
  );
  assert.equal(calls.refresh, 1);
  const last = calls.results[calls.results.length - 1];
  assert.equal(last.ok, false);
  assert.match(last.msg, /超出必修课第一志愿选课门数限制/);
});

test('volunteer adjustments move higher-numbered targets first to free priority slots', async () => {
  const { calls } = await promote(
    [
      { code: 'A', seq: '0', zy: 1, name: 'A' },
      { code: 'B', seq: '0', zy: 3, name: 'B' },
    ],
    [],
    [
      { code: 'A', seq: '0', zy: 3, name: 'A' },
      { code: 'B', seq: '0', zy: 1, name: 'B' },
    ],
    async () => ({ ok: true })
  );
  assert.deepEqual(calls.change.map(call => call[2]), [3, 1]);
});

test('a candidate queue course with a changed volunteer still reports identical', async () => {
  const { calls } = await promote(
    [],
    [{ code: '20740164', seq: '0', zy: 3, name: '程序设计与计算思维' }],
    [{ code: '20740164', seq: '0', zy: 1, name: '程序设计与计算思维' }]
  );
  assert.equal(calls.change.length, 0);
  assert.equal(calls.refresh, 1);
  const last = calls.results[calls.results.length - 1];
  assert.equal(last.ok, true);
  assert.match(last.msg, /一致/);
});

test('official priority survives draft promotion without changing or resubmitting its rank', async () => {
  const current = [{ code: '30240573', seq: '02', zy: 0, priorityVolunteer: true }];
  for (const zy of [0, '0', 3]) {
    const { calls } = await promote(current, [], [{ code: '30240573', seq: '2', flag: 'rx', zy }]);
    assert.equal(calls.results.at(-1).ok, true);
    assert.deepEqual([calls.drops, calls.submits, calls.change], [[], [], []]);
  }
});

test('unconfirmed priority stops before any draft changes, including unrelated drops', async () => {
  const draft = [{ code: '40240513', seq: '1', flag: 'rx', zy: 0 }];
  for (const prev of [[], [{ ...draft[0], zy: 2 }], [{ ...draft[0], zy: 0 }]]) {
    const { calls, confirmations } = await promote([...prev, { code: 'keep', seq: '1', zy: 1 }], [], draft);
    assert.match(calls.results.at(-1).msg, /任选优先/);
    assert.deepEqual([calls.drops, calls.submits, calls.change, confirmations], [[], [], [], []]);
  }
});

test('an unknown new rank blocks changes before any withdrawal, an unknown retained rank is untouched', async () => {
  const current = [{ code: 'a', seq: '1', zy: 2 }];
  const unknown = { code: 'b', seq: '1', flag: 'rx', zy: null };
  const { calls, confirmations } = await promote(current, [], [unknown]);
  assert.match(calls.results.at(-1).msg, /填写/);
  assert.deepEqual([calls.drops, calls.submits, calls.change, confirmations], [[], [], [], []]);
  assert.equal(diff(current, [], [{ ...unknown, code: 'a' }]).toAdjustSel.length, 0);
});
