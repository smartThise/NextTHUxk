const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function load(reply = '') {
  const requests = [];
  const ctx = vm.createContext({
    window: {}, chrome: { runtime: { getManifest: () => ({ version: 'test' }) } },
    console, setTimeout, clearTimeout, AbortController, DOMException, TextDecoder, URLSearchParams,
    fetch: async (url, options = {}) => {
      requests.push({ url, options });
      return new Response(options.method === 'POST' ? reply : '<input name="token" value="test">',
        { headers: { 'content-type': 'text/html; charset=utf-8' } });
    },
  });
  for (const file of ['config', 'data', 'probability', 'state', 'render']) {
    vm.runInContext(readFileSync(join(__dirname, '../src', file + '.js'), 'utf8'), ctx);
  }
  Object.assign(ctx.NX.state, { BASE: 'https://example.invalid', SEM: 'test', isZhjwxk: true });
  return { NX: ctx.NX, requests };
}

for (const [action, notice, message] of [
  ['select', '选课成功', '选课成功'], ['select', '加入队列成功', '已加入候补队列'],
  ['drop', '退选成功', '退选成功'], ['leave', '删除成功', '已退出候补队列'],
]) {
  test(action + ' returns on the official receipt: ' + notice, async () => {
    const { NX, requests } = load('<script>showMsg("' + notice + '");</script>');
    if (action === 'leave') NX.state.candidateCourses = [{ code: '1001', seq: '01' }];
    NX.fetchSelectedCourses = NX.fetchCandidateCourses = () => assert.fail('redundant readback');
    const result = action === 'select' ? await NX.submitCourse('1001', '1', 3, 'bx') : await NX.dropCourse('1001', '1');
    assert.equal(result.ok, true);
    assert.equal(result.msg, message);
    assert.equal(requests.length, 2);
    assert.equal(requests[1].options.body.get('m'), { select: 'saveBxKc', drop: 'deleteYxk', leave: 'dlDelete' }[action]);
  });
}

test('template hints require readback and an explicit rejection ends the submission', async () => {
  const { NX, requests } = load('<div>选课成功后请核对课表</div>');
  let reads = 0;
  NX.fetchSelectedCourses = async () => { reads++; return [{ code: '1001', seq: '01' }]; };
  assert.equal((await NX.submitCourse('1001', '1', 3, 'bx')).ok, true);
  assert.equal(reads, 1);
  assert.equal(requests.length, 2);
  const reject = load('<script>showMsg("选课失败");</script><div>选课成功</div>');
  assert.equal((await reject.NX.submitCourse('1001', '1', 3, 'bx')).ok, false);
  assert.equal(reject.requests.length, 2);
});

test('a single-course queue refresh requests only that course even with a large search pool', async () => {
  const { NX, requests } = load();
  Object.assign(NX.state, { isQueuePhase: true, allCourses: Array.from({ length: 100 }, (_, i) => ({ code: String(i) })),
    stageCart: [{ code: '8888' }] });
  NX.fetchPage = async () => '<input name="token" value="test"> var gridData=[["1001","1","A","40","3","",""],["8888","1","B","20","2","",""]]';
  const result = await NX.fetchQueueData([{ code: '1001' }], { targeted: true });
  assert.deepEqual(Object.keys(result.map), ['1001_1']);
  assert.deepEqual(requests.filter(r => r.options.method === 'POST').map(r => r.options.body.get('p_kch')), ['1001']);
});

test('two overlapping selection refreshes reconcile in order', async () => {
  const { NX } = load();
  let finish;
  const started = [];
  NX.readSelectionAfterChange = async id => {
    started.push(id);
    if (id === 1) await new Promise(resolve => { finish = resolve; });
  };
  const first = NX.refreshSelected(1);
  const second = NX.refreshSelected(2);
  assert.deepEqual(started, [1]);
  finish();
  await Promise.all([first, second]);
  assert.deepEqual(started, [1, 2]);
});

test('a delayed enrollment appears before statistics finish and keeps other sections’ probabilities', async () => {
  const { NX } = load();
  const a = { code: '1001', seq: '01', name: 'A', time: '1-1(全周)', selected: true, zy: 3, typeCode: '006' };
  const b = { ...a, code: '1002', name: 'B', time: '2-1(全周)', selected: false };
  const tt = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] };
  Object.assign(NX.state, { allCourses: [a, b], $: id => id === 'nextthuxk-preview-tt' ? tt : null,
    volMap: { '1001_1': { code: a.code, seq: '1', capacity: 100, volRequired: '0,0,160' } } });
  NX.applyVolunteer([a], NX.state.volMap);
  let selectedReads = 0, queueReads = 0;
  NX.fetchSelectedCourses = async () => ++selectedReads === 1 ? [a] : [a, { ...b, seq: '1', selected: true }];
  NX.fetchCandidateCourses = async () => { queueReads++; return []; };
  NX.fetchLevelTable = async () => ({});
  NX.store = { get: async () => ({}), set: async () => {} };
  NX.filterCourses = NX.renderStageCart = NX.renderDrafts = NX.refreshCourseModalVolunteer = () => {};
  NX.fetchQueueData = async () => ({ map: {}, phase: false });
  let previewBeforeStats;
  NX.fetchVolCourse = async code => {
    previewBeforeStats = tt.innerHTML;
    return { [code + '_1']: { code, seq: '1', capacity: 100, volRequired: '0,0,400' } };
  };
  await NX.refreshSelected({ changedCourse: b, expected: 'selected' });
  assert.equal(selectedReads, 2);
  assert.equal(queueReads, 1);
  assert.match(previewBeforeStats, /nx-pv-block-title">B</);
  assert.deepEqual([...tt.innerHTML.matchAll(/nx-pv-block-status">([^<]+)</g)].map(m => m[1]), ['63%', '25%']);
});
