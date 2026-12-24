const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const tick = () => new Promise((resolve) => setImmediate(resolve));

function createStorageArea(name, data, listeners) {
  return {
    data,
    writes: [],
    get(key, callback) {
      const item = key in data ? { [key]: structuredClone(data[key]) } : {};
      if (callback) callback(item);
      return Promise.resolve(item);
    },
    set(values) {
      this.writes.push(structuredClone(values));
      const changes = {};
      for (const key of Object.keys(values)) {
        changes[key] = { oldValue: data[key], newValue: structuredClone(values[key]) };
        data[key] = structuredClone(values[key]);
      }
      listeners.forEach((listener) => listener(changes, name));
      return Promise.resolve();
    }
  };
}

function createApi({ sync = {}, local = {} } = {}) {
  const listeners = [];
  const event = () => ({ addListener() {} });
  const api = {
    alarms: { created: [], cleared: 0, create(name, info) { this.created.push(info); }, clear() { this.cleared++; }, onAlarm: event() },
    permissions: { requests: [], request(wanted) { this.requests.push(wanted); return Promise.resolve(false); } },
    runtime: { sendMessage: () => Promise.resolve(), onMessage: event(), onStartup: event(), onInstalled: event() },
    storage: { onChanged: { addListener: (listener) => listeners.push(listener) } }
  };
  api.storage.sync = createStorageArea('sync', sync, listeners);
  api.storage.local = createStorageArea('local', local, listeners);
  return api;
}

async function openTab({ time = '2026-12-24T15:05:00', cached = {}, ...stored } = {}) {
  const html = read('index.html').replace(/<script.*?<\/script>/, '').replace(/<link .*?>/, '');
  const dom = new JSDOM(html, {
    url: 'https://newtab.example/', runScripts: 'outside-only', pretendToBeVisual: true
  });
  const { window } = dom;
  const RealDate = window.Date;
  const offset = new RealDate(time) - RealDate.now();
  window.Date = class extends RealDate {
    constructor(...args) { super(...(args.length ? args : [RealDate.now() + offset])); }
    static now() { return RealDate.now() + offset; }
  };
  for (const [key, value] of Object.entries(cached)) window.localStorage.setItem(key, value);
  const api = createApi(stored);
  window.chrome = api;
  const loaded = new Promise((resolve) => window.addEventListener('load', resolve));
  window.eval(read('js/main.js'));
  await loaded;
  const $ = (selector) => window.document.querySelector(selector);
  return {
    window, api, $,
    choose(selector, value) {
      $(selector).value = value;
      $(selector).dispatchEvent(new window.Event('change'));
    },
    visible: (selector) => !$(selector).classList.contains('hidden')
  };
}

test('the clock shows 12-hour time, or 24-hour time when chosen', async () => {
  const tab = await openTab();
  assert.equal(tab.$('#time').textContent, '03:05');
  tab.choose('#clock', '24');
  assert.equal(tab.$('#time').textContent, '15:05');
  assert.equal(tab.api.storage.sync.data.options.clock, '24');
  assert.equal(tab.window.localStorage.getItem('clock'), '24');
  tab.window.close();
});

test('midnight reads 12 or 00', async () => {
  const time = '2026-12-24T00:07:00';
  const twelve = await openTab({ time });
  assert.equal(twelve.$('#time').textContent, '12:07');
  const full = await openTab({ time, sync: { options: { clock: '24' } } });
  assert.equal(full.$('#time').textContent, '00:07');
  twelve.window.close();
  full.window.close();
});

test('options from an older version keep working', async () => {
  const tab = await openTab({ sync: { options: { theme: 'dark', font: 'serif' } }, cached: { clock: '24' } });
  assert.equal(tab.window.document.body.className, 'dark serif');
  assert.equal(tab.$('#clock').value, '12');
  assert.equal(tab.api.storage.sync.writes.length, 0);
  tab.window.close();
});

test('links: titles, headers, columns and localhost', async () => {
  const tab = await openTab({
    sync: { links: 'work\ngithub.com my code\nlocalhost:3000/app dev\n---\nhttp://a.example/x\nlocalhost' }
  });
  const links = [...tab.window.document.querySelectorAll('.list a')].map((a) => [a.getAttribute('href'), a.textContent]);
  assert.deepEqual(links, [
    ['https://github.com', 'my code'],
    ['http://localhost:3000/app', 'dev'],
    ['http://a.example/x', 'http://a.example/x']
  ]);
  assert.equal(tab.window.document.querySelectorAll('.list ul').length, 2);
  assert.deepEqual([...tab.window.document.querySelectorAll('.header')].map((li) => li.textContent), ['work', 'localhost']);
  tab.window.close();
});

test('the edit panel saves changed links and reports whether it is open', async () => {
  const tab = await openTab();
  const button = tab.$('#edit-button');
  button.click();
  assert.equal(tab.visible('#edit'), true);
  assert.equal(button.getAttribute('aria-expanded'), 'true');
  tab.$('#textarea').value = 'kth.se kth';
  button.click();
  assert.equal(tab.visible('#edit'), false);
  assert.equal(button.getAttribute('aria-expanded'), 'false');
  assert.equal(tab.api.storage.sync.data.links, 'kth.se kth');
  assert.equal(tab.$('.list a').textContent, 'kth');
  tab.window.close();
});

test('notifications are asked for once, on the first start, and are not needed', async () => {
  const tab = await openTab();
  assert.equal(tab.api.permissions.requests.length, 0);
  tab.choose('#pomodoro-enabled', 'on');
  assert.equal(tab.api.permissions.requests.length, 0);

  const start = tab.$('#pomodoro-start');
  start.click();
  assert.deepEqual([...tab.api.permissions.requests[0].permissions], ['notifications']);
  assert.equal(start.textContent, 'pause');
  assert.equal(tab.api.alarms.created.length, 1);
  start.click();
  start.click();
  assert.equal(tab.api.permissions.requests.length, 1);
  tab.window.close();
});

test('turning the timer off on another device stops it here', async () => {
  const tab = await openTab({ sync: { options: { pomodoro: true, focus: true } } });
  tab.$('#pomodoro-start').click();
  assert.equal(tab.visible('.list'), false);
  await tab.api.storage.sync.set({ options: { pomodoro: false, focus: true } });
  assert.equal(tab.api.storage.local.data.pomodoro.endsAt, null);
  assert.equal(tab.api.alarms.cleared, 1);
  assert.equal(tab.visible('#pomodoro'), false);
  assert.equal(tab.visible('.list'), true);
  tab.window.close();
});

async function finishTimer({ allowed, state }) {
  const api = createApi({ local: { pomodoro: state } });
  const shown = [];
  if (allowed) api.notifications = { create: (id, options) => { shown.push(options.title); return Promise.resolve(); } };
  const errors = [];
  const context = vm.createContext({ chrome: api, console: { error: (error) => errors.push(error) } });
  vm.runInContext(read('background.js'), context);
  await vm.runInContext('check()', context);
  await tick();
  return { shown, errors, state: api.storage.local.data.pomodoro };
}

test('a finished session moves on, with or without permission to notify', async () => {
  const state = { mode: 'pomodoro', endsAt: Date.now() - 1000, remaining: null, completed: 3 };
  const expected = { mode: 'long', endsAt: null, remaining: null, completed: 4 };
  const allowed = await finishTimer({ allowed: true, state });
  assert.deepEqual(allowed.state, expected);
  assert.deepEqual(allowed.shown, ['Pomodoro done']);
  const refused = await finishTimer({ allowed: false, state });
  assert.deepEqual(refused.state, expected);
  assert.deepEqual(refused.errors, []);
});

test('installing asks for nothing that Chrome warns about', () => {
  const manifest = JSON.parse(read('manifest.json'));
  assert.deepEqual(manifest.permissions, ['storage', 'alarms']);
  assert.deepEqual(manifest.optional_permissions, ['notifications']);
});
