const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

async function loadReviews() {
  const courses = [
    ['电路', '张三', 1], ['电路', '李四', 50], ['电路', '待定', 2],
    ['数学(1)', '王五', 2], ['英语', 'SMITH JOHN', 3],
    ['Matlab', '赵六', 4], ['实验', '张三、李四', 5],
    ['重名(英)', '王五', 1], ['重名（英）', '王五', 50],
  ].map(([kcm, jsm, count], sqid) => ({ kcm, jsm, count, sqid, avg: 4 }));
  const ctx = vm.createContext({
    window: {}, chrome: {}, console, AbortSignal, setTimeout,
    fetch: async () => ({ ok: true, json: async () => ({ courses }) }),
  });
  for (const name of ['config', 'data', 'state', 'reviews']) {
    vm.runInContext(readFileSync(join(__dirname, '../src', name + '.js'), 'utf8'), ctx);
  }
  const { NX } = ctx;
  NX.store = { get: async () => null, set: async () => {} };
  assert.ok(await NX.tbEnsureIndex());
  return NX;
}

test('reviews require a unique full course and teacher match', async () => {
  const NX = await loadReviews();
  const match = (name, teacher) => NX.tbMatch({ name, teacher });
  assert.equal(match('数 学（1）', ' 王五 ').sqid, 3);
  assert.equal(match('电路', '张三').sqid, 0);
  for (const teacher of ['', ' ', undefined, '待定', '张三、李四']) {
    assert.equal(match('电路', teacher), null);
  }
  for (const name of ['电路（英）', '电路(中文)', '荣誉电路', '电路(1)']) {
    assert.equal(match(name, '张三'), null);
  }
  assert.equal(match('英语', 'BROWN JOHN'), null);
  assert.equal(match('实验', '张三'), null);
  assert.equal(match('MATLAB', '赵六'), null);
  assert.equal(match('重名(英)', '王五'), null);
});

test('catalog refresh replaces or clears stale reviews on both rows', async () => {
  const NX = await loadReviews();
  const course = { code: '12345678', seq: '1', name: '电路', teacher: '张三' };
  NX.state.allCourses = [course];
  NX.tbAttach([course]);
  course._tbSnip = 'old';
  const row = { ...course, seq: '01', teacher: '李四', _catalogDetails: true };
  NX.mergeServerRows([row]);
  assert.equal(course._tbRef.sqid, 1);
  assert.equal(row._tbRef, course._tbRef);
  assert.equal(course._tbSnip, undefined);
  row.teacher = '';
  NX.mergeServerRows([row]);
  assert.equal(course._tbRef, undefined);
  assert.equal(row._tbRef, undefined);
});

test('candidate backfill cannot borrow a teacher from a different section', async () => {
  const NX = await loadReviews();
  const candidate = { code: '12345678', seq: '2', name: '电路', teacher: '' };
  NX.serverSearch = async () => ({ rows: [{ ...candidate, seq: '01', teacher: '李四' }] });
  await NX.backfillCandidateMeta([candidate]);
  assert.equal(candidate.teacher, '');
});
