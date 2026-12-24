// Ends pomodoro sessions: shows a notification and selects the next mode.
// The new tab page starts/pauses the timer; only this script finishes it, so a
// session is never counted twice when the alarm and an open tab both notice it.
var api = typeof browser !== 'undefined' ? browser : chrome;
var chain = Promise.resolve();

api.alarms.onAlarm.addListener(function(alarm) {
  if (alarm.name === 'pomodoro') check();
});
api.runtime.onMessage.addListener(function(msg) {
  if (msg && msg.type === 'pomodoro-check') check();
});
// Alarms can be lost when Chrome restarts or the extension updates.
api.runtime.onStartup.addListener(check);
api.runtime.onInstalled.addListener(check);

// Run one check at a time.
function check() {
  chain = chain.then(finishIfDue).catch(function(err) { console.error(err); });
  return chain;
}

function finishIfDue() {
  return api.storage.local.get('pomodoro').then(function(item) {
    var s = item.pomodoro;
    if (!s || !s.endsAt) return;

    if (s.endsAt > Date.now() + 1000) {
      // Not due yet: make sure an alarm is still set for it.
      api.alarms.create('pomodoro', { when: s.endsAt });
      return;
    }

    var completed = s.completed || 0;
    var next, title, message;
    if (s.mode === 'pomodoro') {
      completed++;
      next = completed % 4 === 0 ? 'long' : 'break';
      title = 'Pomodoro done';
      message = next === 'long' ? 'Time for a long break.' : 'Time for a break.';
    } else {
      next = 'pomodoro';
      title = 'Break is over';
      message = 'Time to focus.';
    }

    return api.storage.local.set({
      pomodoro: { mode: next, endsAt: null, remaining: null, completed: completed }
    }).then(function() {
      // Optional permission: the API is missing until the user allows it.
      if (!api.notifications) return;
      return api.notifications.create('pomodoro', {
        type: 'basic',
        iconUrl: 'icons/icon128.png',
        title: title,
        message: message
      });
    });
  });
}
