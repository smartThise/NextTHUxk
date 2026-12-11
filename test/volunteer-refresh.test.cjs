const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

function loadRender() {
  const NX = { state: { allCourses: [] }, TAG: '[test]' };
  const context = vm.createContext({ NX, console, window: {}, setTimeout, clearTimeout, Date, Math });
  vm.runInContext(fs.readFileSync(path.join(root, 'src/render.js'), 'utf8'), context, { filename: 'src/render.js' });
  return NX;
}

async function clickVolunteer(changeVolunteer) {
  const NX = loadRender();
  let click;
  const el = {
    dataset: {},
    addEventListener(type, handler) { if (type === 'click') click = handler; },
  };
  let refreshes = 0;
  Object.assign(NX, {
    showCourseModal() {},
    submitCourse: async () => ({ ok: true }),
    dropCourse: async () => ({ ok: true }),
    addToStage() {},
    changeVolunteer,
    refreshSelected: async () => { refreshes++; },
    showXkResult() {},
    baseFlag: () => 'bx',
  });
  NX.bindCardDelegation(el);
  const btn = {
    classList: { contains: name => name === 'nx-vol-btn' },
    dataset: { code: '10431295', seq: '0', dir: 'up', zy: '3' },
    disabled: false,
  };
  click({ target: { closest: selector => selector === 'button' ? btn : null } });
  await new Promise(resolve => setTimeout(resolve, 20));
  return { refreshes, btn };
}

test('a successful volunteer change refreshes selected data once', async () => {
  const out = await clickVolunteer(async () => ({ ok: true, msg: '志愿已调整' }));
  assert.equal(out.refreshes, 1);
  assert.equal(out.btn.disabled, false);
});

test('a rejected volunteer change still refreshes selected data once', async () => {
  const out = await clickVolunteer(async () => ({ ok: false, msg: '志愿调整失败' }));
  assert.equal(out.refreshes, 1);
  assert.equal(out.btn.disabled, false);
});

test('a thrown volunteer change still refreshes selected data once', async () => {
  const out = await clickVolunteer(async () => { throw new Error('network down'); });
  assert.equal(out.refreshes, 1);
  assert.equal(out.btn.disabled, false);
});
