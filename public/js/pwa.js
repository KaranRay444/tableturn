/* Register the TableTurn service worker (static shell cache only —
   API/socket are never cached; see public/sw.js). Safe no-op where
   service workers are unavailable. */
'use strict';
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* PWA is progressive enhancement — the app works without it. */
    });
  });
}
