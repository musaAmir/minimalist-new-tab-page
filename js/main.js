// Use `browser` when available (Firefox), otherwise fall back to `chrome` (Chrome).
var api = typeof browser !== 'undefined' ? browser : chrome;
var _links;
var body;
var timeElem;
var editSection;
var listParent;
var textarea;
var themeSelect;
var fontSelect;
var clockSelect;
var editButton;
var pomodoroSection;
var pomodoroTime;
var startButton;
var modeButtons;
var pomodoroEnabledSelect;
var pomodoroFocusSelect;
var pomodoroSettings;
var defaultDurations = { pomodoro: 25, break: 5, long: 15 };
var options = {
  theme: 'light',
  font: 'monospace',
  clock: '12',
  pomodoro: false,
  focus: false,
  durations: { pomodoro: 25, break: 5, long: 15 }
};
// Timer state lives in local storage (per device). endsAt is set while running,
// remaining while paused. background.js ends sessions and picks the next mode.
var pomo = { mode: 'pomodoro', endsAt: null, remaining: null, completed: 0 };
var checkSent = false;

// chrome.storage is async, so apply this device's last theme and clock now to avoid painting the wrong one first.
try {
  options.clock = localStorage.getItem('clock') || options.clock;
  document.body.setAttribute('class', localStorage.getItem('bodyClass') || options.theme + ' ' + options.font);
} catch (e) {}

window.addEventListener('load', init, false);

function init() {
  textarea = document.getElementById('textarea');
  body = document.getElementById('body');
  listParent = document.querySelector('.list');
  themeSelect = document.getElementById('theme');
  themeSelect.addEventListener('change', changeTheme, false);
  fontSelect = document.getElementById('font');
  fontSelect.addEventListener('change', changeFont, false);
  clockSelect = document.getElementById('clock');
  clockSelect.addEventListener('change', changeClock, false);
  editButton = document.getElementById('edit-button');
  editButton.addEventListener('click', editLinks);

  pomodoroSection = document.getElementById('pomodoro');
  pomodoroTime = document.getElementById('pomodoro-time');
  startButton = document.getElementById('pomodoro-start');
  startButton.addEventListener('click', startPause);
  document.getElementById('pomodoro-reset').addEventListener('click', function() {
    stopPomodoro(pomo.mode);
  });
  modeButtons = document.querySelectorAll('.pomodoro .mode');
  for (var i = 0; i < modeButtons.length; i++) {
    modeButtons[i].addEventListener('click', function(e) {
      stopPomodoro(e.target.dataset.mode);
    });
  }
  pomodoroEnabledSelect = document.getElementById('pomodoro-enabled');
  pomodoroEnabledSelect.addEventListener('change', changePomodoroEnabled, false);
  pomodoroFocusSelect = document.getElementById('pomodoro-focus');
  pomodoroFocusSelect.addEventListener('change', changeFocus, false);
  pomodoroSettings = document.getElementById('pomodoro-settings');
  for (var mode in defaultDurations) {
    document.getElementById('minutes-' + mode).addEventListener('change', changeDuration, false);
  }

  timeElem = document.getElementById('time');
  editSection = document.getElementById('edit');
  load();
  api.storage.onChanged.addListener(onStorageChanged);

  time();
  setInterval(time, 1000);
  setInterval(renderPomodoro, 250);
}

function load() {
  api.storage.sync.get('links', function(item) {
    if (item.links) {
      textarea.value = item.links.trim();
    }
    renderLinks(item.links);
  });
  api.storage.sync.get('options', function(item) {
    options = withDefaults(item.options);
    loadTheme(options.theme);
    loadFont(options.font);
    loadClock(options.clock);
    loadPomodoroOptions();
  });
  api.storage.local.get('pomodoro', function(item) {
    if (item.pomodoro) pomo = item.pomodoro;
    renderPomodoro();
  });
}

// Options saved by older versions don't have the pomodoro keys.
function withDefaults(saved) {
  var result = Object.assign({}, options, { clock: '12' }, saved);
  result.durations = Object.assign({}, defaultDurations, saved && saved.durations);
  return result;
}

// Fires for saves in this tab, other open tabs and other devices.
function onStorageChanged(changes, area) {
  if (area === 'local' && changes.pomodoro) {
    pomo = changes.pomodoro.newValue || { mode: 'pomodoro', endsAt: null, remaining: null, completed: 0 };
    checkSent = false;
    renderPomodoro();
  }
  if (area !== 'sync') return;

  if (changes.links) {
    var links = changes.links.newValue;
    // Don't overwrite text the user is still editing.
    if (editSection.classList.contains('hidden') || textarea.value.trim() === (_links || '')) {
      textarea.value = links ? links.trim() : '';
    }
    renderLinks(links);
  }

  if (changes.options && changes.options.newValue) {
    options = withDefaults(changes.options.newValue);
    // Turned off on another device: don't leave a hidden timer that will notify later.
    if (!options.pomodoro && pomo.endsAt) stopPomodoro(pomo.mode);
    loadTheme(options.theme);
    loadFont(options.font);
    loadClock(options.clock);
    loadPomodoroOptions();
  }
}

function renderLinks(links) {
  while (listParent.firstChild) listParent.removeChild(listParent.firstChild);
  parseLinks(links);
  _links = links;
}

function parseLinks(links) {
  var linksArr;
  if (links) {
    linksArr = links.split('\n');
  }
  createLinks(linksArr);
}

function createLinks(linksArr) {
  var httpRegex = /^https?:\/\//i;
  var urlRegex = /^\S+\.\S+/;
  var localhostRegex = /^localhost(:\d+|\/)/i;
  var lastRowWasHeader = false;

  var list = document.createElement('ul');

  if (!linksArr || !linksArr[0]) {
    var li = document.createElement('li');
    li.innerHTML = 'Click "edit" to add links!<br><br>Use the format: example.com example<br>URL, a space, and then the title.<br><br>Use "---" to add a new column.<br>Add text without a URL to create a header.';
    list.appendChild(li);
    listParent.appendChild(list);
    return;
  }

  for (var i = 0; i < linksArr.length; i++) {
    var row = linksArr[i].trim();
    var li = document.createElement('li');

    if (row === '') {
      lastRowWasHeader = false;
      continue;
    }

    if (row === '---' || row === '===') {
      lastRowWasHeader = false;
      listParent.appendChild(list);
      list = document.createElement('ul');
      continue;
    }

    var firstWord = row.split(/\s/)[0];
    if (httpRegex.test(firstWord) || urlRegex.test(firstWord) || localhostRegex.test(firstWord)) {
      var a = document.createElement('a');
      var link = firstWord;
      if (!httpRegex.test(link)) {
        link = (localhostRegex.test(link) ? 'http://' : 'https://') + link;
      }
      a.setAttribute('href', link);
      var spaceIndex = row.search(/\s/);
      a.textContent = spaceIndex === -1 ? firstWord : row.slice(spaceIndex + 1);
      a.classList.add('button');
      li.appendChild(a);
      lastRowWasHeader = false;
    } else {
      li.textContent = row;
      if (lastRowWasHeader) {
        li.classList.add('text');
      } else {
        li.classList.add('header');
      }
      lastRowWasHeader = true;
    }
    list.appendChild(li);
  }

  listParent.appendChild(list);
}

function setEditorOpen(open) {
  editSection.classList.toggle('hidden', !open);
  editButton.setAttribute('aria-expanded', String(open));
}

function editLinks() {
  if (editSection.classList.contains('hidden')) {
    setEditorOpen(true);
    return;
  }
  setEditorOpen(false);

  var links = textarea.value.trim();
  if (links != _links) {
    api.storage.sync.set({ links: links }).catch(function(err) {
      // Keep the editor open so the typed text isn't lost (sync allows about 8 KB per item).
      setEditorOpen(true);
      alert('Your links were not saved: ' + err.message + '\n\nChrome sync allows about 8 KB of links. Your text is still in the editor.');
    });
  }
}

function changeTheme(e) {
  loadTheme(e.target.value);
  api.storage.sync.set({ options: options });
}

function loadTheme(theme) {
  options.theme = theme;
  themeSelect.value = theme;
  setBodyClass();
}

function changeFont(e) {
  loadFont(e.target.value);
  api.storage.sync.set({ options: options });
}

function loadFont(font) {
  options.font = font;
  fontSelect.value = font;
  setBodyClass();
}

function changeClock(e) {
  loadClock(e.target.value);
  api.storage.sync.set({ options: options });
}

function loadClock(clock) {
  options.clock = clock;
  clockSelect.value = clock;
  time();
  try {
    localStorage.setItem('clock', clock);
  } catch (e) {}
}

function setBodyClass() {
  body.setAttribute('class', options.theme + ' ' + options.font);
  try {
    localStorage.setItem('bodyClass', body.getAttribute('class'));
  } catch (e) {}
}

function time() {
  var d = new Date();
  var hr = d.getHours();
  var min = d.getMinutes();

  if (options.clock !== '24') {
    hr = hr % 12;
    if (hr === 0) { hr = 12; }
  }
  if (hr < 10) { hr = '0' + hr; }
  if (min < 10) { min = '0' + min; }

  setText(timeElem, hr + ':' + min);
}

// Leave the page alone when nothing changed: this runs several times a second in every open tab.
function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

// pomodoro

function loadPomodoroOptions() {
  pomodoroEnabledSelect.value = options.pomodoro ? 'on' : 'off';
  pomodoroFocusSelect.value = options.focus ? 'on' : 'off';
  for (var mode in defaultDurations) {
    document.getElementById('minutes-' + mode).value = options.durations[mode];
  }
  pomodoroSettings.classList.toggle('hidden', !options.pomodoro);
  pomodoroSection.classList.toggle('hidden', !options.pomodoro);
  renderPomodoro();
}

function changePomodoroEnabled(e) {
  options.pomodoro = e.target.value === 'on';
  // Turning it on again is a fresh chance to allow notifications.
  if (options.pomodoro) setNotificationsAsked(false);
  // Don't leave a hidden timer running that will notify later.
  if (!options.pomodoro) stopPomodoro(pomo.mode);
  loadPomodoroOptions();
  api.storage.sync.set({ options: options });
}

function changeFocus(e) {
  options.focus = e.target.value === 'on';
  renderPomodoro();
  api.storage.sync.set({ options: options });
}

function changeDuration(e) {
  var mode = e.target.id.replace('minutes-', '');
  var minutes = parseInt(e.target.value, 10);
  if (isNaN(minutes)) minutes = options.durations[mode];
  minutes = Math.min(180, Math.max(1, minutes));
  e.target.value = minutes;
  options.durations[mode] = minutes;
  renderPomodoro();
  api.storage.sync.set({ options: options });
}

function setPomodoro(changes) {
  pomo = Object.assign({}, pomo, changes);
  renderPomodoro();
  api.storage.local.set({ pomodoro: pomo });
}

function startPause() {
  if (pomo.endsAt) {
    api.alarms.clear('pomodoro');
    setPomodoro({ endsAt: null, remaining: Math.max(0, pomo.endsAt - Date.now()) });
  } else {
    askForNotifications();
    var endsAt = Date.now() + (pomo.remaining || options.durations[pomo.mode] * 60000);
    api.alarms.create('pomodoro', { when: endsAt });
    setPomodoro({ endsAt: endsAt, remaining: null });
  }
}

// Only people who use the timer are asked, the first time they press start (Chrome wants a click).
// The timer works without notifications too, so the answer doesn't matter here.
function askForNotifications() {
  if (wereNotificationsAsked()) return;
  setNotificationsAsked(true);
  api.permissions.request({ permissions: ['notifications'] }).catch(function() {});
}

function wereNotificationsAsked() {
  try {
    return localStorage.getItem('notificationsAsked') === 'yes';
  } catch (e) {
    return false;
  }
}

function setNotificationsAsked(asked) {
  try {
    localStorage.setItem('notificationsAsked', asked ? 'yes' : 'no');
  } catch (e) {}
}

function stopPomodoro(mode) {
  api.alarms.clear('pomodoro');
  setPomodoro({ mode: mode, endsAt: null, remaining: null });
}

function renderPomodoro() {
  if (!pomodoroSection) return;
  if (!options.pomodoro) {
    listParent.classList.remove('hidden');
    return;
  }
  var running = !!pomo.endsAt;
  var ms;
  if (running) {
    ms = pomo.endsAt - Date.now();
  } else if (pomo.remaining) {
    ms = pomo.remaining;
  } else {
    ms = options.durations[pomo.mode] * 60000;
  }

  if (ms <= 0) {
    ms = 0;
    // Alarms can fire up to 30s late, so ask background.js to end it now.
    if (running && !checkSent) {
      checkSent = true;
      api.runtime.sendMessage({ type: 'pomodoro-check' }).catch(function() {});
    }
  }

  var secs = Math.ceil(ms / 1000);
  var min = Math.floor(secs / 60);
  var sec = secs % 60;
  setText(pomodoroTime, (min < 10 ? '0' + min : min) + ':' + (sec < 10 ? '0' + sec : sec));
  setText(startButton, running ? 'pause' : 'start');

  for (var i = 0; i < modeButtons.length; i++) {
    var active = modeButtons[i].dataset.mode === pomo.mode;
    modeButtons[i].classList.toggle('active', active);
    modeButtons[i].setAttribute('aria-pressed', String(active));
  }
  listParent.classList.toggle('hidden', options.focus && running && pomo.mode === 'pomodoro');
}
