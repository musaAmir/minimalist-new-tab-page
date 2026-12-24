'use strict';
const assert = require('node:assert/strict');
const { afterEach, beforeEach, test } = require('node:test');
const { openBrowser, sleep, until, xdotool } = require('./harness');

let context;
let page;
let worker;

beforeEach(async () => {
  ({ context, page, worker } = await openBrowser(() => null));
  await openNewTab(page);
});
afterEach(() => context?.close());

async function openNewTab(target) {
  await target.goto('chrome://newtab/');
  await until(() => target.textContent('#time'), 'the clock');
  await sleep(200);
}
const allowed = () =>
  worker.evaluate(() => chrome.permissions.contains({ permissions: ['notifications'] }));
const timer = (target = page) => target.textContent('#pomodoro-time');
const activeMode = () => page.textContent('.pomodoro .mode.active');

async function turnTimerOn() {
  await page.click('#edit-button');
  await page.selectOption('#pomodoro-enabled', 'on');
  await page.click('#edit-button');
}

test('a new tab shows this page, and nothing asks for notifications', async () => {
  assert.equal(await page.title(), 'New Tab');
  assert.match(await page.textContent('#time'), /^\d\d:\d\d$/);
  assert.match(await page.textContent('.list'), /Click "edit" to add links/);
  assert.equal(await allowed(), false);
});

test('links are saved, also for addresses on this computer', async () => {
  await page.click('#edit-button');
  await page.fill('#textarea', 'work\nexample.com My site\nlocalhost:3000 dev');
  await page.click('#edit-button');
  await until(async () => (await page.locator('.list a').count()) === 2, 'the links');
  await openNewTab(page);
  assert.deepEqual(
    await page.locator('.list a').evaluateAll((links) => links.map((a) => [a.href, a.textContent])),
    [['https://example.com/', 'My site'], ['http://localhost:3000/', 'dev']]
  );
});

test('the 24-hour clock works, is remembered and reaches other tabs', async () => {
  const other = await context.newPage();
  await openNewTab(other);
  await page.bringToFront();
  // An afternoon, whatever time the test runs
  for (const target of [page, other]) {
    await target.evaluate(() => { Date.prototype.getHours = () => 15; });
  }
  await until(async () => /^03:/.test(await page.textContent('#time')), 'the 12-hour clock');
  await page.click('#edit-button');
  await page.selectOption('#clock', '24');
  await until(async () => /^15:/.test(await page.textContent('#time')), 'the 24-hour clock');
  await until(async () => /^15:/.test(await other.textContent('#time')), 'the other tab');
  await openNewTab(page);
  assert.equal(await page.inputValue('#clock'), '24');
});

test('all of the edit panel can be reached in a low window', async () => {
  await turnTimerOn();
  await page.setViewportSize({ width: 1000, height: 450 });
  await page.click('#edit-button');
  await page.click('#textarea');
  assert.ok(await page.evaluate(() => document.getElementById('edit').getBoundingClientRect().top) >= 0);
  await page.selectOption('#pomodoro-focus', 'on');
});

test('the timer runs when the notification question is turned down, and asks only once', async () => {
  await turnTimerOn();
  await page.click('#pomodoro-start');
  await until(async () => /^24:/.test(await timer()), 'the timer to run');
  await sleep(700);
  xdotool('key', 'Escape');
  await sleep(500);
  assert.equal(await allowed(), false);
  const before = await timer();
  await until(async () => (await timer()) !== before, 'the timer to keep running');

  await page.click('#pomodoro-start');
  assert.equal(await page.textContent('#pomodoro-start'), 'start');
  await page.click('#pomodoro-start');
  await sleep(500);
  assert.equal(await page.evaluate(() => localStorage.getItem('notificationsAsked')), 'yes');
  assert.equal(await page.textContent('#pomodoro-start'), 'pause');
});

test('a finished pomodoro goes on to a break, counted once with two tabs open', async () => {
  await turnTimerOn();
  const other = await context.newPage();
  await openNewTab(other);
  await page.bringToFront();
  await page.evaluate(() => chrome.storage.local.set({
    pomodoro: { mode: 'pomodoro', endsAt: Date.now() + 1500, remaining: null, completed: 0 }
  }));
  await until(async () => (await activeMode()) === 'break', 'the break');
  await sleep(500);
  assert.equal(await timer(), '05:00');
  assert.equal(await timer(other), '05:00');
  const { pomodoro } = await page.evaluate(() => chrome.storage.local.get('pomodoro'));
  assert.equal(pomodoro.completed, 1);
});

test('turning the timer off in one tab stops it in the other', async () => {
  await turnTimerOn();
  const other = await context.newPage();
  await openNewTab(other);
  await page.bringToFront();
  await page.evaluate(() => { localStorage.setItem('notificationsAsked', 'yes'); });
  await page.click('#pomodoro-start');
  await until(async () => (await other.textContent('#pomodoro-start')) === 'pause', 'the other tab');
  await page.click('#edit-button');
  await page.selectOption('#pomodoro-enabled', 'off');
  await until(() => other.isHidden('#pomodoro'), 'the timer to disappear');
  assert.equal(await worker.evaluate(() => chrome.alarms.get('pomodoro')), undefined);
});
