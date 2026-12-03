const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function loadConfig() {
  const root = path.resolve(__dirname, '..');
  const src = fs.readFileSync(path.join(root, 'src/config.js'), 'utf8');
  const ctx = vm.createContext({
    window: {},
    chrome: { runtime: { getManifest: () => ({ version: '2.4.0' }) } },
    console,
    Date,
    Math,
    Map,
    Set,
  });
  vm.runInContext(src, ctx, { filename: 'src/config.js' });
  return ctx.window.NX;
}

test('default active chip in content.js is plan (培养方案)', () => {
  const content = fs.readFileSync(path.resolve(__dirname, '../content.js'), 'utf8');
  assert.match(content, /<button class="nx-chip on" data-f="plan">培养方案<\/button>/);
  assert.match(content, /<button class="nx-chip" data-f="all">全部<\/button>/);
  assert.match(content, /<select id="nextthuxk-sem" class="nx-sem-select"/);
});

test('semesterFromDate mirrors OneTHU Tsinghua semester boundaries', () => {
  const NX = loadConfig();
  assert.equal(NX.semesterFromDate(new Date('2026-08-15T00:00:00Z')), '2026-2027-1');
  assert.equal(NX.semesterFromDate(new Date('2026-12-03T00:00:00Z')), '2026-2027-1');
  assert.equal(NX.semesterFromDate(new Date('2027-01-10T00:00:00Z')), '2026-2027-1');
  assert.equal(NX.semesterFromDate(new Date('2027-02-20T00:00:00Z')), '2026-2027-2');
  assert.equal(NX.semesterFromDate(new Date('2027-07-01T00:00:00Z')), '2026-2027-2');
});

test('extractLatestSemester prioritizes p_xnxq and picks the latest valid semester', () => {
  const NX = loadConfig();
  assert.equal(
    NX.extractLatestSemester('href="xkBks.vxkBksXkbBs.do?m=main&p_xnxq=2025-2026-2" href="m=kb&p_xnxq=2026-2027-1"'),
    '2026-2027-1'
  );
  assert.equal(NX.extractLatestSemester('invalid 2025-2029-1 and valid 2026-2027-2'), '2026-2027-2');
  assert.equal(NX.extractLatestSemester('no semester here'), '');
});

test('buildSemesterOptions produces current + next 2 + prev 6 semesters cleanly', () => {
  const NX = loadConfig();
  const opts = NX.buildSemesterOptions('2026-2027-1', '2026-2027-1');
  assert.equal(opts.length, 9);
  assert.equal(opts[0].value, '2026-2027-1');
  assert.equal(opts[1].value, '2026-2027-2');
  assert.equal(opts[2].value, '2026-2027-3');
  assert.equal(opts[3].value, '2025-2026-3');
  assert.equal(opts[4].value, '2025-2026-2');
  assert.equal(opts[5].value, '2025-2026-1');
});
