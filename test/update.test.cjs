const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function load({ manifest = { version: '2.4.4' }, latest = '', body = '' } = {}) {
  const context = vm.createContext({
    window: {},
    chrome: { runtime: { getManifest: () => manifest } },
    fetch: async () => ({ ok: true, json: async () => ({ tag_name: latest, body }) }),
    setInterval: () => 1,
  });
  for (const name of ['config', 'update']) {
    const file = join(__dirname, '..', 'src', name + '.js');
    vm.runInContext(readFileSync(file, 'utf8'), context);
  }
  const { NX } = context;
  const notices = [];
  NX.store = { get: async () => 0, set: async () => {} };
  NX.showUpdateBanner = version => notices.push(version);
  return { NX, notices };
}

test('release ordering supports a date suffix while retaining ordinary numeric ordering', () => {
  const { NX } = load();
  assert.equal(NX.cmpVer('v2.4.4+20261212', '2.4.4'), 1);
  assert.equal(NX.cmpVer('2.4.4+20261212', '2.4.4+20261213'), -1);
  assert.equal(NX.cmpVer('2.4.5', '2.4.4+20261212'), 1);
  assert.equal(NX.cmpVer('2.4.4.3', '2.4.4.2'), 1);
  assert.equal(NX.cmpVer('v2.4.4+20261212', '2.4.4+20261212'), 0);
  assert.equal(NX.cmpVer('2.4.4+wrong', '2.4.3'), 0);
});

test('the update banner recognizes a dated tag and suppresses it on the same installed build', async () => {
  const next = 'v2.4.4+20261212';
  const plain = load({ latest: next });
  await plain.NX.checkUpdate();
  assert.deepEqual(plain.notices, ['2.4.4+20261212']);

  const manifest = { version: '2.4.4.1', version_name: '2.4.4+20261212' };
  const same = load({ manifest, latest: next });
  await same.NX.checkUpdate();
  assert.equal(same.NX.CUR_VER, '2.4.4.1');
  assert.equal(same.NX.BUILD, next);
  assert.deepEqual(same.notices, []);

  const tomorrow = load({ manifest, latest: 'v2.4.4+20261213' });
  await tomorrow.NX.checkUpdate();
  assert.deepEqual(tomorrow.notices, ['2.4.4+20261213']);
});

test('the display version cannot override a different manifest version', () => {
  const { NX } = load({ manifest: { version: '2.4.5', version_name: '2.4.4+20261212' } });
  assert.equal(NX.RELEASE_VER, '2.4.5');
});

test('important release notices work for current installations, with per-message dismissal', async () => {
  const body = '> [!IMPORTANT]\r\n> 升级前先导出。\r\n> 核对志愿。\r\n\r\n# 更新';
  const { NX } = load({ latest: 'v2.4.4', body });
  const shown = [];
  NX.showReleaseNotice = (text, key) => shown.push({ text, key });
  await NX.checkUpdate();
  assert.equal(shown[0].text, '升级前先导出。 核对志愿。');
  NX.store.get = async k => k === 'dismissedReleaseNotice' ? shown[0].key : 0;
  await NX.checkUpdate();
  assert.equal(shown.length, 1);
  assert.equal(NX.releaseNotice('normal release'), '');
  assert.equal(NX.releaseNotice('> [!IMPORTANT]\n> ' + 'x'.repeat(500)).length, 360);
});

test('an older release does not show an obsolete notice', async () => {
  const { NX } = load({ latest: 'v2.4.3', body: '> [!IMPORTANT]\n> older' });
  let shown = false;
  NX.showReleaseNotice = () => { shown = true; };
  await NX.checkUpdate();
  assert.equal(shown, false);
});
