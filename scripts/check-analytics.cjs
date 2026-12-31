#!/usr/bin/env node
'use strict';

// Zero-dependency CI regression test for Ian-Wood/metrics.js and Ian-Wood/cinema.js
// analytics classification, path-to-slug normalization, same-page hash link skips,
// classic/homepage audio attribution, homepage iw-answer topic dispatch, and privacy controls.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const siteDir = path.join(root, 'Ian-Wood');
const metricsSrc = fs.readFileSync(path.join(siteDir, 'metrics.js'), 'utf8');
const cinemaSrc = fs.readFileSync(path.join(siteDir, 'cinema.js'), 'utf8');

const ORIGIN = 'https://eyaliamlw1146.github.io';

function makeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

function makeElement(tag, { id = '', href = null, dataset = {}, classes = [], parent = null, duration = 0, currentTime = 0 } = {}, baseUrl = ORIGIN + '/portfolio/Ian-Wood/index.html') {
  const tagUpper = tag.toUpperCase();
  const classSet = new Set(classes);
  let parsed = null;
  if (href !== null) {
    try { parsed = new URL(href, baseUrl); } catch {}
  }
  const el = {
    tagName: tagUpper,
    id,
    dataset: { ...dataset },
    duration,
    currentTime,
    parentElement: parent,
    href: parsed ? parsed.href : (href || ''),
    origin: parsed ? parsed.origin : undefined,
    pathname: parsed ? parsed.pathname : undefined,
    search: parsed ? parsed.search : undefined,
    hash: parsed ? parsed.hash : undefined,
    getAttribute(name) {
      if (name === 'href') return href;
      if (name === 'id') return id || null;
      return null;
    },
    matches(sel) {
      return sel.split(',').map((s) => s.trim()).some((part) => {
        if (part === 'a') return tagUpper === 'A';
        if (part === 'button') return tagUpper === 'BUTTON';
        if (part === 'a[href]') return tagUpper === 'A' && href !== null;
        if (part === 'audio') return tagUpper === 'AUDIO';
        if (part === 'video') return tagUpper === 'VIDEO';
        if (part === '.library') return classSet.has('library');
        if (part.startsWith('#')) return id === part.slice(1);
        return false;
      });
    },
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
  };
  return el;
}

async function createMetricsHarness({
  pathname = '/portfolio/Ian-Wood/index.html',
  search = '',
  origin = ORIGIN,
  gpc = false,
  dnt = '0',
  choice = 'on',
  region = 'US',
} = {}) {
  const payloads = [];
  const docListeners = new Map();
  const winListeners = new Map();
  const localStore = makeStorage(choice ? { 'iw-analytics-choice': choice } : {});
  const sessionStore = makeStorage();

  const fullUrl = origin + pathname + search;

  function addListener(map, type, fn) {
    if (!map.has(type)) map.set(type, []);
    map.get(type).push(fn);
  }

  function dispatch(map, type, event) {
    for (const fn of map.get(type) || []) fn(event);
  }

  const sandbox = {
    console,
    URL,
    URLSearchParams,
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
    location: { origin, pathname, search, href: fullUrl },
    navigator: { globalPrivacyControl: gpc, doNotTrack: dnt },
    localStorage: localStore,
    sessionStorage: sessionStore,
    innerWidth: 1440,
    innerHeight: 900,
    scrollY: 0,
    performance: { getEntriesByType: () => [] },
    setTimeout: (fn) => globalThis.setTimeout(fn, 0),
    clearTimeout: (id) => globalThis.clearTimeout(id),
    setInterval: () => 1,
    clearInterval: () => {},
    addEventListener: (type, fn) => addListener(winListeners, type, fn),
    dispatchEvent: (ev) => { dispatch(winListeners, ev.type, ev); return true; },
    document: {
      referrer: '',
      hidden: false,
      readyState: 'complete',
      documentElement: { scrollHeight: 900 },
      hasFocus: () => true,
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: (type, fn) => addListener(docListeners, type, fn),
    },
    fetch: async (url, opts) => {
      if (String(url).endsWith('/region')) {
        return { ok: true, text: async () => region };
      }
      if (String(url).endsWith('/count')) {
        payloads.push(JSON.parse(opts.body));
        return { ok: true, text: async () => 'ok' };
      }
      throw new Error('Unexpected fetch: ' + url);
    },
  };
  sandbox.window = sandbox;

  vm.runInNewContext(metricsSrc, sandbox, { filename: 'metrics.js' });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));

  function allEvents() {
    return payloads.flatMap((p) => p.events);
  }

  function clickLink(opts) {
    const el = makeElement('a', opts, fullUrl);
    dispatch(docListeners, 'click', { target: el, isTrusted: true, detail: 1, clientX: 100, clientY: 100, timeStamp: 100 });
  }

  function fireMedia(type, el) {
    dispatch(docListeners, type, { target: el });
  }

  function flush() {
    dispatch(winListeners, 'pagehide', {});
  }

  return {
    sandbox,
    payloads,
    allEvents,
    clickLink,
    fireMedia,
    flush,
    fullUrl,
    dispatchWindow: (ev) => sandbox.dispatchEvent(ev),
  };
}

async function run() {
  let passed = 0;

  // 1. Path-aware page slug derivation
  const slugCases = [
    ['/portfolio/Ian-Wood/index.html', 'index'],
    ['/portfolio/Ian-Wood/', 'index'],
    ['/portfolio/', 'index'],
    ['/', 'index'],
    ['/index.html', 'index'],
    ['/portfolio/galleries/greeting-cards/index.html', 'gallery-greeting-cards'],
    ['/portfolio/galleries/greeting-cards/', 'gallery-greeting-cards'],
    ['/portfolio/galleries/dei-ecosystem/index.html', 'gallery-dei-ecosystem'],
    ['/portfolio/galleries/iw-homesource/index.html', 'gallery-iw-homesource'],
    ['/portfolio/galleries/iw-community/index.html', 'gallery-iw-community'],
    ['/portfolio/galleries/st-andre/index.html', 'gallery-st-andre'],
    ['/portfolio/Ian-Wood/transcripts/2017-12-11.html', 'transcript-2017-12-11'],
    ['/portfolio/Ian-Wood/work.html', 'work'],
    ['/portfolio/Ian-Wood/classic.html', 'classic'],
  ];
  for (const [pathname, expected] of slugCases) {
    const h = await createMetricsHarness({ pathname });
    assert.ok(h.payloads.length >= 1, `Expected initial beacon for ${pathname}`);
    assert.equal(h.payloads[0].page, expected, `Slug mismatch for ${pathname}`);
    assert.match(h.payloads[0].page, /^[a-z0-9-]{2,35}$/, `Slug format mismatch for ${pathname}`);
    passed++;
  }

  // 2. Same-page #hash links must emit zero nav and zero destination events
  {
    const h = await createMetricsHarness({ pathname: '/portfolio/Ian-Wood/classic.html' });
    h.payloads.length = 0;
    h.clickLink({ href: '#top' });
    h.clickLink({ href: '#selected-work' });
    h.clickLink({ href: 'classic.html#meet-ian' });
    const events = h.allEvents();
    assert.equal(events.filter(([name]) => name === 'nav' || name === 'destination').length, 0,
      `Expected zero nav/destination events for same-page hash links, got ${JSON.stringify(events)}`);
    passed++;
  }
  {
    const h = await createMetricsHarness({ pathname: '/portfolio/Ian-Wood/index.html' });
    h.payloads.length = 0;
    h.clickLink({ href: './#portrait' });
    h.clickLink({ href: '#sphere' });
    const events = h.allEvents();
    assert.equal(events.filter(([name]) => name === 'nav' || name === 'destination').length, 0,
      `Expected zero nav/destination events for index.html self-hash links, got ${JSON.stringify(events)}`);
    passed++;
  }

  // 3. Outbound gallery directory link and transcript link destinations
  {
    const h = await createMetricsHarness({ pathname: '/portfolio/Ian-Wood/greeting-cards.html' });
    h.payloads.length = 0;
    h.clickLink({ href: '../galleries/greeting-cards/' });
    const events = h.allEvents();
    assert.ok(events.some(([n, b]) => n === 'nav' && b === ''), 'Expected nav event for gallery link');
    assert.ok(events.some(([n, b]) => n === 'destination' && b === 'gallery-greeting-cards'),
      `Expected destination=gallery-greeting-cards, got ${JSON.stringify(events)}`);
    passed++;
  }
  {
    const h = await createMetricsHarness({ pathname: '/portfolio/Ian-Wood/broadcast.html' });
    h.payloads.length = 0;
    h.clickLink({ href: 'transcripts/2017-12-11.html' });
    const events = h.allEvents();
    assert.ok(events.some(([n, b]) => n === 'destination' && b === 'transcript-2017-12-11'),
      `Expected destination=transcript-2017-12-11, got ${JSON.stringify(events)}`);
    passed++;
  }
  {
    const h = await createMetricsHarness({ pathname: '/portfolio/Ian-Wood/work.html' });
    h.payloads.length = 0;
    h.clickLink({ href: './#portrait' });
    const events = h.allEvents();
    assert.ok(events.some(([n, b]) => n === 'destination' && b === 'index'),
      `Expected cross-page ./#portrait from work.html to log destination=index, got ${JSON.stringify(events)}`);
    passed++;
  }

  // 4. Classic & homepage audio attribution
  {
    const h = await createMetricsHarness({ pathname: '/portfolio/Ian-Wood/classic.html' });
    h.payloads.length = 0;
    const bg = makeElement('audio', { id: 'landing-background', duration: 60, currentTime: 30 }, h.fullUrl);
    h.fireMedia('play', bg);
    h.fireMedia('timeupdate', bg);
    h.fireMedia('ended', bg);
    h.flush();
    assert.equal(h.allEvents().length, 0,
      `Expected zero media events for #landing-background, got ${JSON.stringify(h.allEvents())}`);

    const bg2 = makeElement('audio', { id: 'background-music', duration: 60, currentTime: 30 }, h.fullUrl);
    h.fireMedia('play', bg2);
    h.flush();
    assert.equal(h.allEvents().length, 0, 'Expected zero media events for #background-music');

    const welcome = makeElement('audio', {
      id: 'landing-welcome',
      dataset: { metricMedia: 'welcome' },
      duration: 40,
      currentTime: 20,
    }, h.fullUrl);
    h.fireMedia('play', welcome);
    h.fireMedia('timeupdate', welcome);
    h.fireMedia('ended', welcome);
    h.flush();
    const events = h.allEvents();
    assert.ok(events.some(([n, b]) => n === 'intro' && b === ''), `Expected intro play event, got ${JSON.stringify(events)}`);
    assert.ok(events.some(([n, b]) => n === 'media' && b === 'intro-25'), `Expected media intro-25 event, got ${JSON.stringify(events)}`);
    assert.ok(events.some(([n, b]) => n === 'media' && b === 'intro-50'), `Expected media intro-50 event, got ${JSON.stringify(events)}`);
    assert.ok(events.some(([n, b]) => n === 'complete' && b === 'intro'), `Expected complete intro event, got ${JSON.stringify(events)}`);
    assert.ok(!events.some(([n]) => n === 'audio'), `Expected no generic audio event for #landing-welcome, got ${JSON.stringify(events)}`);
    passed++;
  }
  {
    // data-metric-media="welcome" without id="landing-welcome" also maps to intro
    const h = await createMetricsHarness({ pathname: '/portfolio/Ian-Wood/classic.html' });
    h.payloads.length = 0;
    const altWelcome = makeElement('audio', { id: 'custom-welcome', dataset: { metricMedia: 'welcome' } }, h.fullUrl);
    h.fireMedia('play', altWelcome);
    h.flush();
    assert.ok(h.allEvents().some(([n, b]) => n === 'intro' && b === ''), 'Expected data-metric-media=welcome to log intro');
    passed++;
  }

  // 5. Homepage cinema.js -> iw-answer -> metrics.js integration
  {
    const h = await createMetricsHarness({ pathname: '/portfolio/Ian-Wood/index.html' });
    h.payloads.length = 0;

    function makeDomNode(tag) {
      const el = {
        tagName: tag.toUpperCase(),
        children: [],
        dataset: {},
        style: {},
        classList: {
          _set: new Set(['still']),
          contains(c) { return this._set.has(c); },
          add(c) { this._set.add(c); },
          remove(c) { this._set.delete(c); },
        },
        _text: '',
        get textContent() { return this._text; },
        set textContent(v) { this._text = String(v); this.children = []; },
        setAttribute() {},
        getAttribute() { return null; },
        append(...nodes) { for (const n of nodes) if (n && typeof n === 'object') this.children.push(n); },
        querySelector(sel) {
          if (sel === 'img') return this.children.find((c) => c.tagName === 'IMG') || null;
          if (sel === 'input') return this._input || null;
          return null;
        },
        addEventListener() {},
        scrollIntoView() {},
        pause() {},
        click() {},
        matches() { return false; },
        contains() { return false; },
        getBoundingClientRect() { return { width: 400, height: 400 }; },
        clientWidth: 400,
      };
      return el;
    }

    const ids = {};
    for (const id of ['orbit', 'pick', 'serial', 'freeze', 'prevWork', 'nextWork', 'motion', 'sphere', 'quick', 'response', 'ideas', 'original', 'voice']) {
      ids[id] = makeDomNode('div');
    }
    const inputEl = makeDomNode('input');
    inputEl.value = '';
    ids.quick._input = inputEl;

    let nextResult = { items: [], text: '' };
    const cinemaSandbox = {
      console,
      window: {
        sphereItems: Array.from({ length: 48 }, (_, i) => ({ title: `Item ${i}`, url: `item-${i}.html`, src: `item-${i}.jpg` })),
        dispatchEvent: (ev) => h.dispatchWindow(ev),
      },
      CustomEvent: h.sandbox.CustomEvent,
      document: {
        documentElement: makeDomNode('html'),
        getElementById: (id) => ids[id],
        createElement: (tag) => makeDomNode(tag),
      },
      Image: function Image() { return makeDomNode('img'); },
      MutationObserver: class { observe() {} },
      IntersectionObserver: class { observe() {} },
      ResizeObserver: class { observe() {} },
      requestAnimationFrame: () => 0,
      cancelAnimationFrame: () => {},
      addEventListener: () => {},
      setTimeout,
      clearTimeout,
      IanSearch: { byId: { contact: { id: 'contact', title: 'Contact', url: 'contact.html' } } },
      IanDialogue: { create: () => ({ compose: () => nextResult }) },
    };

    vm.runInNewContext(cinemaSrc, cinemaSandbox, { filename: 'cinema.js' });

    const qaCases = [
      [{ items: [{ id: 'school', title: 'Education', url: 'research.html' }], text: 'UNM.' }, 'education'],
      [{ items: [{ id: 'dei', title: 'DEI', url: 'community.html' }], text: 'DEI.' }, 'community'],
      [{ items: [{ id: 'unmapped-fact', title: 'Other', url: 'about.html' }], text: 'Other.' }, 'matched'],
      [{ items: [], text: 'No match.' }, 'other'],
    ];

    for (const [mockResult, expectedTopic] of qaCases) {
      h.payloads.length = 0;
      nextResult = mockResult;
      inputEl.value = 'Test question';
      ids.quick.onsubmit({ preventDefault() {} });
      await new Promise((r) => setImmediate(r));
      await new Promise((r) => setImmediate(r));
      h.flush();
      const events = h.allEvents();
      assert.ok(events.some(([n, b]) => n === 'answer' && b === expectedTopic),
        `Expected answer=${expectedTopic} from cinema.js, got ${JSON.stringify(events)}`);
      passed++;
    }
  }

  // 6. Privacy controls remain enforced
  for (const [label, opts] of [
    ['GPC enabled', { gpc: true, choice: 'on' }],
    ['DNT enabled', { dnt: '1', choice: 'on' }],
    ['User opt-out', { choice: 'off' }],
    ['Non-US default', { choice: 'default', region: 'EU' }],
  ]) {
    const h = await createMetricsHarness(opts);
    h.clickLink({ href: 'work.html' });
    assert.equal(h.payloads.length, 0, `Expected zero count requests when ${label}`);
    passed++;
  }

  console.log(`PASS: ${passed} analytics classification, slug, audio, Q&A and privacy assertions succeeded.`);
}

run().catch((err) => {
  console.error('FAIL:', err);
  process.exitCode = 1;
});
