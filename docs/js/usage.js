// Usage counter: one hit per page load to the Project Dashboard, so it can show who
// other than Mario plays 7 Fichas each week. Protocol v1 of project-dashboard's USAGE.md
// (its "Reference client"). No cookies; the counter keeps no IP address.
//  - ?f=<name>, a personal link, names this browser's visits from then on.
//  - ?me=1 marks one of Mario's own browsers: it never sends again.
//  Both are kept in localStorage and taken out of the address bar (any other query
//  and the hash, e.g. #sync=CODE, stay).
// Play with friends: creating or joining a room loads the page at …/?room=CODE. The
// first time this browser enters a room, that visit's path is …/friends/create (the
// lobby marks the room it just made, in sessionStorage 'usage.created') or
// …/friends/join, so the dashboard's Top pages shows how often it's used. A reload
// or a later return to the same room is an ordinary visit. No extra hit is sent.
// A classic script, loaded before main.js and pre-cached by the service worker, so a
// launch from the Home Screen or the cached app shell counts like any other visit.
// The service worker leaves the beacon alone (it only handles same-origin GETs).
(function () {
  const APP = 'domino-coach';
  const URL_ = 'https://project-dashboard-bonv.onrender.com/usage/hit';
  // index.html reloads the page by itself when a new version takes over or the app
  // failed to start; it marks those reloads here, and they aren't a new visit.
  const RELOAD_KEY = 'usage.reload', RELOAD_MS = 30000;
  const ROOM_RE = /^[A-HJ-NP-Z2-9]{6}$/, ROOMS_KEY = 'usage.rooms', CREATED_KEY = 'usage.created';
  try {
    const q = new URLSearchParams(location.search), ls = localStorage;
    const room = (q.get('room') || '').toUpperCase();
    const created = sessionStorage.getItem(CREATED_KEY);
    if (created) sessionStorage.removeItem(CREATED_KEY);
    if (q.get('me') === '1') ls.setItem('usage.me', '1');
    if (q.has('f')) ls.setItem('usage.who', q.get('f').trim().toLowerCase().slice(0, 40));
    if (q.has('me') || q.has('f')) {
      q.delete('me'); q.delete('f');
      const rest = q.toString();
      history.replaceState(history.state, '', location.pathname + (rest ? '?' + rest : '') + location.hash);
    }
    const reloadAt = Number(sessionStorage.getItem(RELOAD_KEY)) || 0;
    if (reloadAt) sessionStorage.removeItem(RELOAD_KEY);
    if (Date.now() - reloadAt < RELOAD_MS) return;
    if (ls.getItem('usage.me') === '1' || !navigator.sendBeacon) return;
    let visitor = ls.getItem('usage.visitor');
    if (!/^[a-z0-9-]{8,40}$/.test(visitor || '')) {
      visitor = crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36);
      ls.setItem('usage.visitor', visitor);
    }
    let path = location.pathname;
    if (ROOM_RE.test(room)) {
      const seen = (ls.getItem(ROOMS_KEY) || '').split(' ').filter(Boolean);
      if (!seen.includes(room)) {
        path = path.replace(/[^/]*$/, '') + (created === room ? 'friends/create' : 'friends/join');
        ls.setItem(ROOMS_KEY, seen.concat(room).slice(-20).join(' '));
      }
    }
    let ref = '';
    try { ref = document.referrer ? new URL(document.referrer).host : ''; } catch (e) {}
    navigator.sendBeacon(URL_, JSON.stringify({
      app: APP, path, visitor, who: ls.getItem('usage.who') || '', ref }));
  } catch (e) { /* never break the page over a count */ }
})();
