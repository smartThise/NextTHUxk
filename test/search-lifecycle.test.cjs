const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const tick = () => new Promise(resolve => setImmediate(resolve));
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}
const page = (code = '', pages = 1) => '<form action="/xkBks.vxkBksJxjhBs.do">选课文字说明'
  + (code ? `<tr class="trr2" data-code="${code}"></tr>` : '')
  + `共 ${pages} 页（共 ${pages} 条记录</form>`;
const response = text => new Response(text, { headers: { 'content-type': 'text/html; charset=utf-8' } });

function load(fetch) {
  const elements = new Map();
  const element = name => {
    if (!elements.has(name)) elements.set(name, { value: '', classList: { toggle() {} }, focus() {}, addEventListener() {} });
    return elements.get(name);
  };
  const context = vm.createContext({
    window: {}, chrome: { runtime: { getManifest: () => ({ version: 'test' }) } },
    console: { log() {}, warn() {} }, AbortController, DOMException, TextDecoder, URLSearchParams,
    setTimeout, clearTimeout, fetch,
    DOMParser: class { parseFromString(html) { return { html }; } },
  });
  for (const name of ['src/config.js', 'src/data.js', 'src/state.js', 'src/render.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, name), 'utf8'), context, { filename: name });
  }
  const { NX } = context;
  Object.assign(NX.state, {
    BASE: 'https://zhjwxk.cic.tsinghua.edu.cn', SEM: 'fixture', isZhjwxk: true,
    $: element, shadow: { querySelector: () => ({ dataset: { f: 'all' } }) },
  });
  NX.gbkPercentEncode = encodeURIComponent;
  NX.normSeq = value => String(value);
  NX.parseCatalog = document => [...document.html.matchAll(/data-code="([^"]+)"/g)]
    .map(match => ({ code: match[1], seq: '1', name: match[1] }));
  NX.mergeServerRows = () => 0;
  NX.renderStageCart = () => {};
  NX.highlightJumpTarget = () => {};
  const filterCourses = NX.filterCourses;
  NX.filterCourses = () => {};
  const query = value => {
    element('nextthuxk-search').value = value;
    NX.state._serverSig = NX.serverSigOf();
  };
  return { NX, context, query, element, filterCourses };
}

test('returning to the catalog from a local tab loads the catalog with the same filter signature', () => {
  const { NX, element, filterCourses } = load();
  let chip = 'selected';
  let searches = 0;
  NX.state.shadow.querySelector = () => ({ dataset: { f: chip } });
  NX.renderCourses = () => {};
  NX.updateSearchClear = () => {};
  NX.scheduleServerSearch = () => { searches++; };
  element('nx-filter-weekdays').querySelectorAll = () => [{ value: '1' }, { value: '3' }];
  filterCourses();
  assert.equal(searches, 0);
  chip = 'all';
  filterCourses();
  assert.equal(searches, 1);
});

test('weekday combinations stay local while a single included day uses the catalog filter', async () => {
  const requests = [];
  const { NX, element, query } = load(async url => { requests.push(new URL(url)); return response(page('course', 100)); });
  const filter = element('nx-filter-weekdays');
  filter.querySelectorAll = () => [{ value: '1' }];
  assert.equal(NX.buildSearchOpts().weekday, '1');
  filter.querySelectorAll = () => [{ value: '1' }, { value: '3' }];
  assert.equal(NX.buildSearchOpts().weekday, '');
  element('nx-filter-day-mode').value = 'exclude';
  filter.querySelectorAll = () => [{ value: '1' }];
  assert.equal(NX.buildSearchOpts().weekday, '');
  query('');
  await NX.runServerSearch();
  const catalog = requests.filter(url => url.searchParams.has('p_skxq'));
  assert.equal(catalog.length, 1);
  assert.equal(catalog[0].searchParams.get('p_skxq'), '');
});

test('the department filter uses the official form and retains combined conditions on later pages', async () => {
  const submissions = [];
  let resets = 0;
  const { NX, element, query } = load(async (_url, options) => {
    if (options.method !== 'POST') {
      resets++;
      return response(page() + '<div data-token="prior" data-dept=""></div>');
    }
    const fields = new URLSearchParams(options.body);
    submissions.push(Object.fromEntries(fields));
    const second = fields.get('page') === '2';
    return response(page(second ? '00000002' : '00000001', 2) +
      '<div data-token="updated" data-dept="' + fields.get('p_kkdwnm') + '"></div>');
  });
  NX.extractFormFields = html => ({
    token: html.match(/data-token="([^"]*)"/)[1],
    p_kkdwnm: html.match(/data-dept="([^"]*)"/)[1],
  });
  element('nx-filter-dept').value = '024';
  assert.equal(NX.hasSearchCriteria(NX.buildSearchOpts()), true);
  element('nx-filter-weekdays').querySelectorAll = () => [{ value: '3' }];
  query('系统');
  await NX.runServerSearch();
  assert.equal(resets, 1);
  assert.deepEqual(submissions.map(({ page, token, p_kkdwnm, p_skxq, p_kcm }) =>
    [page, token, p_kkdwnm, p_skxq, p_kcm]), [['-1', 'prior', '024', '3', '系统'], ['2', 'updated', '024', '3', '系统']]);
  assert.deepEqual(Array.from(NX.state._searchRows, row => row.code), ['00000001', '00000002']);

  const sig = NX.serverSigOf();
  element('nx-filter-dept').value = '042';
  assert.notEqual(NX.serverSigOf(), sig);
  query('');
  await NX.runServerSearch();
  assert.equal(resets, 2);
  assert.equal(submissions[2].p_kkdwnm, '042');
  assert.equal(submissions[2].token, 'prior');
});

test('a catalog response that drops the department is reported without displaying unrelated rows', async () => {
  const { NX } = load(async () => response(page('unrelated')));
  NX.extractFormFields = () => ({ token: 'fixture', p_kkdwnm: '' });
  const result = await NX.serverSearch({ department: '024' });
  assert.equal(result.pageKind, 'unknown');
  assert.equal(result.rows.length, 0);
  assert.match(result.htmlHead, /未保留开课院系/);
});

test('weekday inclusion matches any selected day and exclusion rejects every class that meets on a blocked day', () => {
  const { NX } = load();
  const match = (time, days, exclude, period = 0) => NX.matchesScheduleFilter({ time }, { days, exclude }, period);
  assert.equal(match('1-2(全周),3-4(全周)', [1, 4], false), true);
  assert.equal(match('1-2(全周),3-4(全周)', [1, 4], false, 4), false);
  assert.equal(match('1-2(全周),3-4(全周)', [1, 4], true, 4), false);
  assert.equal(match('1-2(全周),3-4(全周)', [2, 4], true, 4), true);
  assert.equal(match('', [2, 4], true), false);
  assert.equal(NX.matchesScheduleFilter({ xkTextNote: '星期日 09:00–10:35' }, { days: [7], exclude: false }, 0), true);
});

test('a nonexistent course stops after the empty result and one teacher fallback', async () => {
  const requests = [];
  const { NX } = load(async url => { requests.push(new URL(url)); return response(page()); });
  const result = await NX.serverSearchStorm({ kcm: '不存在的课程' });
  assert.equal(result.rows.length, 0);
  assert.equal(result.pageKind, 'empty');
  assert.equal(requests.length, 4);
  assert(!requests.some(url => Number(url.searchParams.get('page')) > 1));
});

test('known 27-page results remain complete', async () => {
  const { NX } = load(async url => {
    const u = new URL(url);
    return response(page('course-' + (u.searchParams.get('page') || 1), 27));
  });
  const result = await NX.serverSearchStorm({ kcm: '课程' });
  assert.equal(result.rows.length, 27);
  assert.equal(result.totalPages, 27);
});

test('clearing or replacing an active search aborts it and blocks its late result', async () => {
  const old = deferred(), next = deferred();
  let oldSignal;
  const { NX, query } = load(async (url, options) => {
    const value = new URL(url).searchParams.get('p_kcm');
    if (value === 'old') { oldSignal = options.signal; await old.promise; return response(page('old')); }
    if (value === 'next') { await next.promise; return response(page('next')); }
    return response(page('browse'));
  });
  query('old');
  const first = NX.runServerSearch();
  while (!oldSignal) await tick();
  NX.cancelServerSearch();
  assert.equal(oldSignal.aborted, true);
  query('next');
  const second = NX.runServerSearch();
  await first;
  assert.equal(NX.state._ssBusy, true, 'the cancelled run cannot clear the new loading state');
  old.resolve();
  await tick();
  assert.notEqual(NX.state._searchRows?.[0]?.code, 'old');
  next.resolve();
  await second;
  assert.equal(NX.state._searchRows[0].code, 'next');
  assert.equal(NX.state._ssBusy, false);

  NX.cancelServerSearch();
  query('');
  await NX.runServerSearch();
  assert.equal(NX.state._searchRows[0].code, 'browse');
});

test('queued cancellation returns promptly and never starts its request', async () => {
  const gate = deferred();
  const requests = [];
  const { NX } = load(async url => { requests.push(url); await gate.promise; return response(page('first')); });
  const first = NX.serverSearch({ kcm: 'first' });
  await tick();
  const controller = new AbortController();
  const second = NX.serverSearch({ kcm: 'cancelled', signal: controller.signal });
  controller.abort();
  await assert.rejects(second, error => error.name === 'AbortError');
  gate.resolve();
  await first;
  await tick();
  assert(!requests.some(url => url.includes('cancelled')));
});

test('interactive search interrupts background lookup and resumes it serially afterwards', async () => {
  const { NX } = load();
  const stalled = deferred();
  const calls = [];
  let backgroundSignal, active = 0, maxActive = 0, backgroundAttempts = 0;
  NX.state._serverSearchSessionKey = 'old-session';
  NX._serverSearchRaw = async options => {
    calls.push(options.kcm);
    active++;
    maxActive = Math.max(maxActive, active);
    try {
      if (options.kcm === 'background' && ++backgroundAttempts === 1) {
        backgroundSignal = options.signal;
        await NX.abortable(stalled.promise, options.signal);
      }
      if (options.interactive) assert.equal(NX.state._serverSearchSessionKey, null);
      return { rows: [{ name: options.kcm }], pageKind: 'ok' };
    } finally { active--; }
  };
  const background = NX.serverSearch({ kcm: 'background' });
  const otherBackground = NX.serverSearch({ kcm: 'other-background' });
  await tick();
  const foreground = await NX.serverSearch({ kcm: 'typed-query', interactive: true });
  assert.equal(backgroundSignal.aborted, true);
  assert.equal(foreground.rows[0].name, 'typed-query');
  assert.equal((await background).rows[0].name, 'background');
  await otherBackground;
  assert.equal(calls[1], 'typed-query');
  assert.equal(backgroundAttempts, 2);
  assert.equal(maxActive, 1);
});

test('a search whose deadline already passed never starts an upstream request', async () => {
  let requests = 0;
  const { NX } = load(async () => { requests++; return response(page()); });
  await assert.rejects(NX.serverSearch({ deadline: Date.now() - 1 }), error => error.name === 'TimeoutError');
  assert.equal(requests, 0);
  assert.equal(NX._activeServerSearch, null);
});

test('an already-cancelled search issues no request and removes its deadline timer', async () => {
  let requests = 0;
  const { NX } = load(async () => { requests++; return response(page()); });
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(NX.serverSearch({ signal: controller.signal }), error => error.name === 'AbortError');
  await tick();
  assert.equal(requests, 0);
});

test('an overall deadline interrupts a pending request and releases the serial queue', async () => {
  let signal;
  const { NX } = load(async (url, options) => {
    if (new URL(url).searchParams.get('p_kcm') === 'slow') {
      signal = options.signal;
      return new Promise(() => {});
    }
    return response(page('ready'));
  });
  await assert.rejects(NX.serverSearchStorm({ kcm: 'slow', deadline: Date.now() + 30 }), error => error.name === 'TimeoutError');
  assert.equal(signal.aborted, true);
  const result = await NX.serverSearch({ kcm: 'ready' });
  assert.equal(result.rows[0].code, 'ready');
});

test('cancellation interrupts page retries without starting another fallback', async () => {
  const controller = new AbortController();
  const attempts = [];
  const { NX } = load();
  NX.serverSearch = async options => {
    NX.throwIfAborted(options.signal);
    attempts.push(options.page);
    if (options.page === 1) return { rows: [{ code: 'first', seq: '1' }], pageKind: 'ok', totalPages: 2 };
    controller.abort();
    return { rows: [], pageKind: 'unknown' };
  };
  await assert.rejects(NX.serverSearchStorm({ kcm: 'query', signal: controller.signal }), error => error.name === 'AbortError');
  assert.deepEqual(attempts, [1, 2]);
});

test('cancelling while reading the response body releases request timers and parent listeners', async () => {
  const controller = new AbortController();
  let additions = 0, removals = 0;
  const add = controller.signal.addEventListener.bind(controller.signal);
  const remove = controller.signal.removeEventListener.bind(controller.signal);
  controller.signal.addEventListener = (...args) => { additions++; return add(...args); };
  controller.signal.removeEventListener = (...args) => { removals++; return remove(...args); };
  const bodyRead = deferred();
  const { NX } = load(async () => ({
    ok: true, status: 200, headers: new Headers(),
    arrayBuffer() { bodyRead.resolve(); return new Promise(() => {}); },
  }));
  const pending = NX.fetchPage('https://zhjwxk.cic.tsinghua.edu.cn/fixture', { signal: controller.signal });
  await bodyRead.promise;
  controller.abort();
  await assert.rejects(pending, error => error.name === 'AbortError');
  assert.equal(additions, removals);
});

test('the actual clear button cancels immediately and schedules a single-page browse', async () => {
  const { NX, context, query, element } = load();
  let cancelled = false, scheduled = 0;
  query('old');
  const run = NX.beginSearchRun();
  run.scope.signal.addEventListener('abort', () => { cancelled = true; });
  NX.scheduleServerSearch = immediate => { assert.equal(immediate, true); scheduled++; };
  const source = fs.readFileSync(path.join(root, 'content.js'), 'utf8');
  const handler = source.slice(source.indexOf('const updateSearchInput ='), source.indexOf("$('nx-filter-credits').onchange"));
  context.$ = element;
  context.state = NX.state;
  context.filterCourses = NX.filterCourses;
  vm.runInContext(handler, context);
  element('nextthuxk-search-clear').onclick();
  assert.equal(cancelled, true);
  assert.equal(element('nextthuxk-search').value, '');
  assert.equal(NX.state._browsePage, 1);
  assert.equal(scheduled, 1);
});

test('late full-result pagination cannot overwrite a newer query', async () => {
  const delayed = deferred();
  const { NX, query } = load();
  query('old');
  NX.serverSearchStorm = async () => delayed.promise;
  const first = NX.loadAllSearch();
  await tick();
  NX.cancelServerSearch();
  query('new');
  NX.state._searchRows = [{ code: 'new' }];
  delayed.resolve({ rows: [{ code: 'old' }], pageKind: 'ok', totalPages: 1 });
  await first;
  assert.equal(NX.state._searchRows[0].code, 'new');
  assert.equal(NX.state._loadingAll, false);
});

test('an invalid browse page restores and renders the previous page instead of leaving its spinner', async () => {
  const { NX, query } = load();
  const previous = [{ code: 'previous', seq: '1', name: 'Previous course' }];
  Object.assign(NX.state, { _browsePage: 1, _searchRows: previous, _searchTotalPages: 2, _searchTotalRows: 30 });
  NX.browseGoto(2);
  query('');
  let requests = 0, renders = 0;
  NX.serverSearch = async () => {
    requests++;
    return { pageKind: 'ok', rows: [], totalPages: 1 };
  };
  NX.filterCourses = () => { renders++; };
  await NX.runServerSearch();
  assert.equal(requests, 2);
  assert.equal(NX.state._browsePage, 1);
  assert.equal(NX.state._searchRows[0].code, 'previous');
  assert.equal(NX.state._serverSig, NX.serverSigOf());
  assert.equal(NX.state._ssBusy, false);
  assert.equal(renders, 1);
});

test('review browsing skips pages until both count and score match', async () => {
  const { NX, element, query, filterCourses } = load();
  const row = (code, count, avg) => ({ code, seq: '1', _tbRef: { count, avg } });
  const pages = [[row('few', 1, 5)], [row('low', 8, 3)], [row('match', 5, 4.5)]];
  const requested = [];
  NX.serverSearch = async ({ page }) => {
    requested.push(page);
    return { rows: pages[page - 1], totalPages: 4, pageKind: 'ok' };
  };
  NX.tbState = { ready: true };
  NX.filterCourses = filterCourses;
  NX.renderListFooter = () => {};
  let shown;
  NX.renderCourses = rows => { shown = Array.from(rows, c => c.code); };
  element('nx-filter-review-count').value = '5';
  element('nx-filter-review-rating').value = '4.5';
  element('nextthuxk-dashboard').classList.contains = () => true;
  query('');
  let scan;
  const loadMore = NX.loadMoreReviewPages;
  NX.loadMoreReviewPages = () => (scan = loadMore());
  await NX.runServerSearch();
  await scan;
  assert.deepEqual(requested, [1, 2, 3]);
  assert.deepEqual(shown, ['match']);
});

test('a rare review filter resumes manually after one bounded scan', async () => {
  const { NX, element, query, filterCourses } = load();
  const requested = [];
  NX.serverSearch = async ({ page }) => {
    requested.push(page);
    return { rows: [{ code: String(page), seq: '1', _tbRef: { count: 1, avg: 5 } }], totalPages: 40, pageKind: 'ok' };
  };
  NX.tbState = { ready: true };
  NX.filterCourses = filterCourses;
  NX.renderListFooter = () => {};
  NX.renderCourses = () => {};
  element('nx-filter-review-count').value = '5';
  element('nextthuxk-dashboard').classList.contains = () => true;
  query('');
  let scan;
  const loadMore = NX.loadMoreReviewPages;
  NX.loadMoreReviewPages = () => (scan = loadMore());
  await NX.runServerSearch();
  await scan;
  assert.deepEqual(requested, [1, 2, 3, 4]);
  assert.equal(NX.state._browseHasMore, true);
  await NX.loadMoreReviewPages();
  assert.deepEqual(requested, [1, 2, 3, 4, 5, 6, 7]);
});
