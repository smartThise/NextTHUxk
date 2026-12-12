const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const code = '30240042';
const snapshot = seq => ({ code, seq, name: '人工智能导论', teacher: seq === '1' ? '王宏宁' : '艾清遥', credits: 2, attr: '必修' });
const catalogRow = (seq, remaining) => ({
  ...snapshot(seq), seq: seq.padStart(2, '0'), capacity: 140, remaining,
  available: remaining > 0, teacherId: 'teacher' + seq, _catalogDetails: true,
});

async function openFavorites() {
  const records = Object.fromEntries(['1', '2'].map(seq => ['nextthuxk_favorite:term:' + code + '_' + seq, snapshot(seq)]));
  const ctx = vm.createContext({ window: {}, chrome: { storage: { local: { get: async () => records } } },
    console, AbortController, setTimeout, clearTimeout });
  for (const name of ['config', 'data', 'probability', 'state', 'render']) {
    vm.runInContext(readFileSync(join(__dirname, '../src', name + '.js'), 'utf8'), ctx);
  }
  const { NX } = ctx;
  NX.state.SEM = 'term';
  await NX.loadFavorites('term');
  NX.filterCourses = () => {};
  return NX;
}

const html = (NX, c) => NX.courseCardHtml(c, { stageSet: new Set(), candMap: new Map() });

test('restored favorites use the ordinary card and match each teaching section exactly', async () => {
  const NX = await openFavorites();
  const first = catalogRow('1', 140);
  const second = catalogRow('2', 3);
  first.attr = '';
  first._tbRef = { avg: 4, count: 1 };
  NX.state.volMap = { [code + '_1']: { capacity: 140, applied: 61, volRequired: '1,2,49' } };
  const calls = [];
  NX.serverSearchStorm = async opts => {
    calls.push(opts.kch);
    return { rows: [second, catalogRow('3', 10), first] };
  };
  const pending = NX.loadFavoriteDetails(NX.favoriteCourses());
  assert.match(html(NX, NX.favoriteCourses()[0]), /正在读取教学班信息/);
  await NX.loadFavoriteDetails(NX.favoriteCourses());
  await pending;
  const [a, b] = NX.favoriteCourses();
  assert.equal(a, first);
  assert.equal(b, second);
  assert.equal(NX.getCourse(code, '3'), undefined);
  for (const text of ['王宏宁', '余 140/140', '可选', '简介', '★4.0', '61/140', '100%', '1志愿', '暂存', '>选课<', '已收藏', '必修']) {
    assert.ok(html(NX, a).includes(text), text);
  }
  assert.match(html(NX, b), /余 3\/140/);
  assert.doesNotMatch(html(NX, b), /王宏宁|★4.0|61\/140/);
  await NX.loadFavoriteDetails(NX.favoriteCourses());
  assert.deepEqual(calls, [code]);
});

test('a missing section stays saved and can be retried without opening search', async () => {
  const NX = await openFavorites();
  let attempts = 0;
  NX.serverSearchStorm = async () => ({ rows: [++attempts === 1 ? catalogRow('2', 0) : catalogRow('1', 8)] });
  await NX.loadFavoriteDetails(NX.favoriteCourses());
  const [missing, full] = NX.favoriteCourses();
  assert.match(html(NX, missing), /重新加载/);
  assert.doesNotMatch(html(NX, missing), /已满|nx-select-btn/);
  assert.match(html(NX, full), /余 0\/140/);
  await NX.loadFavoriteDetails(NX.favoriteCourses());
  assert.equal(attempts, 1);
  await NX.loadFavoriteDetails([missing], NX.favoriteKey(missing));
  assert.match(html(NX, NX.favoriteCourses()[0]), /余 8\/140/);
  assert.equal(NX.state.favorites.size, 2);
});

test('late responses after leaving favorites or removing a favorite do not restore stale rows', async () => {
  for (const leave of [true, false]) {
    const NX = await openFavorites();
    let finish;
    NX.serverSearchStorm = () => new Promise(resolve => { finish = resolve; });
    const pending = NX.loadFavoriteDetails(NX.favoriteCourses());
    if (leave) NX.clearFavoriteDetails();
    else NX.state.favorites.delete(code + '_1');
    finish({ rows: [catalogRow('1', 10), catalogRow('2', 20)] });
    await pending;
    assert.equal(NX.getCourse(code, '1'), undefined);
    assert.equal(NX.state.allCourses.length, leave ? 0 : 1);
  }
});

test('a partially loaded selected section keeps its selection and gains the catalog details', async () => {
  const NX = await openFavorites();
  const selected = { ...snapshot('1'), selected: true, typeCode: '006', zy: 2, capacity: 140, remaining: 0 };
  NX.state.allCourses.push(selected);
  NX.rebuildCourseMap();
  assert.match(html(NX, NX.favoriteCourses()[0]), /已选·2志愿/);
  NX.state.volMap = { [code + '_1']: { capacity: 140, applied: 61, volRequired: '1,2,49' } };
  NX.serverSearchStorm = async () => ({ rows: [catalogRow('1', 140)] });
  await NX.loadFavoriteDetails(NX.favoriteCourses());
  assert.equal(NX.favoriteCourses()[0], selected);
  const rendered = html(NX, selected);
  for (const text of ['已选·2志愿', '余 140/140', '61/140', 'teacher1', '退选']) assert.ok(rendered.includes(text), text);
});

test('late favorite details cannot merge after switching away and back to the same semester', async () => {
  const NX = await openFavorites();
  let finish, lookupSignal;
  NX.serverSearchStorm = ({ signal }) => {
    lookupSignal = signal;
    return new Promise(resolve => { finish = resolve; });
  };
  const pending = NX.loadFavoriteDetails(NX.favoriteCourses());
  NX.setSemester('other');
  NX.setSemester('term');
  assert.equal(lookupSignal.aborted, true);
  finish({ rows: [catalogRow('1', 10)] });
  await pending;
  assert.equal(NX.getCourse(code, '1'), undefined);
});

test('a partial tab lookup leaves the favorite available for retry', async () => {
  const NX = await openFavorites();
  NX.serverSearchStorm = async () => ({ rows: [{ ...catalogRow('1', 0), partial: true, _catalogDetails: false }] });
  await NX.loadFavoriteDetails(NX.favoriteCourses());
  assert.match(html(NX, NX.favoriteCourses()[0]), /重新加载/);
  assert.equal(NX.state.favorites.size, 2);
  assert.equal(NX.getCourse(code, '1'), undefined);
});
