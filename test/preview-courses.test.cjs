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

test('only the official priority label marks an optional selection as priority', async () => {
  const makeRow = (code, preference) => ({
    querySelector: () => ({ getAttribute: () => 'fixture;' + code + ';1;' }),
    querySelectorAll: () => ['', '任选', preference, code, '示例课程', '1', '1-1(全周)', '教师', '3']
      .map(textContent => ({ textContent })),
  });
  const rows = [makeRow('40000100', '优先志愿'), makeRow('40000200', '')];
  const { NX } = load(rows);
  NX.state.isZhjwxk = true;
  NX.fetchPage = async () => '';
  NX.overrideFromWholeTT = async selected => selected;
  const selected = await NX.fetchSelectedCourses();
  assert.equal(selected[0].priorityVolunteer, true);
  assert.equal(selected[0].typeCode, '007');
  assert.equal(selected[1].priorityVolunteer, false);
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
