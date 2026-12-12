const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function load({ manifest = { version: '2.4.4' }, latest = '' } = {}) {
  const context = vm.createContext({
    window: {},
    chrome: { runtime: { getManifest: () => manifest } },
    fetch: async () => ({ ok: true, json: async () => ({ tag_name: latest }) }),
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
