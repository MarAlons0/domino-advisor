// The usage counter's client (docs/js/usage.js, protocol v1 of project-dashboard's
// USAGE.md), run in a stand-in page: a location, history, both storages and a
// sendBeacon that records instead of sending. Plus the page wiring around it
// (index.html, the service worker) that it depends on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const docs = new URL('../../docs/', import.meta.url);
const SOURCE = readFileSync(new URL('js/usage.js', docs), 'utf8');
const INDEX = readFileSync(new URL('index.html', docs), 'utf8');
const WORKER = readFileSync(new URL('service-worker.js', docs), 'utf8');
const COUNTER = 'https://project-dashboard-bonv.onrender.com/usage/hit';

function storage(initial = {}) {
    const m = new Map(Object.entries(initial));
    return {
        getItem: (k) => (m.has(k) ? m.get(k) : null),
        setItem: (k, v) => m.set(k, String(v)),
        removeItem: (k) => m.delete(k),
        dump: () => Object.fromEntries(m),
    };
}

/**
 * One page load of `url`. Pass the same `local` to later loads to keep the
 * browser's localStorage (and `session` for the tab's sessionStorage).
 */
function load(url, { local = storage(), session = storage(), referrer = '', beacon = true, now = Date.now() } = {}) {
    const loc = new URL(url);
    const beacons = [];
    const replaced = [];
    const page = {
        location: loc,
        history: {
            state: { keep: true },
            replaceState(state, _title, to) {
                replaced.push({ state, to });
                const next = new URL(to, loc);
                loc.search = next.search;
                loc.hash = next.hash;
            },
        },
        localStorage: local,
        sessionStorage: session,
        navigator: beacon ? { sendBeacon: (u, body) => { beacons.push({ url: u, body: JSON.parse(body) }); return true; } } : {},
        document: { referrer },
        crypto: { randomUUID: () => '0b6f6c1e-3c1a-4c55-9a43-7d0a2f6e9b1d' },
        URL, URLSearchParams, JSON,
        Date: { now: () => now },
    };
    vm.runInNewContext(SOURCE, page);
    return { beacons, replaced, href: loc.href, local, session };
}

const SITE = 'https://maralons0.github.io/domino-advisor/';

test('one beacon per load, with the protocol v1 fields', () => {
    const { beacons, replaced, local } = load(SITE, { referrer: 'https://mail.google.com/mail/u/0/' });
    assert.equal(beacons.length, 1);
    assert.equal(beacons[0].url, COUNTER);
    assert.deepEqual(beacons[0].body, {
        app: 'domino-coach',
        path: '/domino-advisor/',
        visitor: '0b6f6c1e-3c1a-4c55-9a43-7d0a2f6e9b1d',
        who: '',
        ref: 'mail.google.com',
    });
    assert.equal(replaced.length, 0, 'a plain address is left alone');
    assert.equal(local.getItem('usage.visitor'), '0b6f6c1e-3c1a-4c55-9a43-7d0a2f6e9b1d');
});

test('the visitor id is kept between loads, and a bad one is replaced', () => {
    const local = storage({ 'usage.visitor': 'abc12345-kept' });
    assert.equal(load(SITE, { local }).beacons[0].body.visitor, 'abc12345-kept');
    assert.equal(load(SITE, { local }).beacons[0].body.visitor, 'abc12345-kept');

    const bad = storage({ 'usage.visitor': 'Not Valid!' });
    assert.equal(load(SITE, { local: bad }).beacons[0].body.visitor, '0b6f6c1e-3c1a-4c55-9a43-7d0a2f6e9b1d');
});

test('?f=Test is stored as "test" and leaves the address bar; the rest of the URL stays', () => {
    const local = storage();
    const first = load(`${SITE}?room=ABCD&f=Test#sync=K7QM-4RTX-9HPB`, { local });
    assert.equal(local.getItem('usage.who'), 'test');
    assert.equal(first.href, `${SITE}?room=ABCD#sync=K7QM-4RTX-9HPB`);
    assert.deepEqual(first.replaced[0].state, { keep: true }, 'history.state is kept');
    assert.equal(first.beacons[0].body.who, 'test');

    // Later visits without the link still carry the name.
    assert.equal(load(SITE, { local }).beacons[0].body.who, 'test');

    // Only ?f= in the query: no stray "?" left behind.
    assert.equal(load(`${SITE}?f=%20Ana%20`, { local }).href, SITE);
    assert.equal(local.getItem('usage.who'), 'ana');
});

test('?me=1 stops all sending in that browser, then and on later loads', () => {
    const local = storage({ 'usage.who': 'ana' });
    const first = load(`${SITE}?me=1#help-about`, { local });
    assert.equal(first.beacons.length, 0);
    assert.equal(first.href, `${SITE}#help-about`);
    assert.equal(local.getItem('usage.me'), '1');
    assert.equal(load(SITE, { local }).beacons.length, 0);
    assert.equal(load(`${SITE}?f=bob`, { local }).beacons.length, 0);

    // ?me= with another value isn't the opt-out, but is still taken out of the address.
    const other = load(`${SITE}?me=yes`);
    assert.equal(other.beacons.length, 1);
    assert.equal(other.href, SITE);
});

test("the app's own reloads (index.html's markReload) aren't a new visit", () => {
    const now = 1_800_000_000_000;
    const session = storage({ 'usage.reload': String(now - 2000) });
    const reloaded = load(SITE, { session, now });
    assert.equal(reloaded.beacons.length, 0);
    assert.equal(session.getItem('usage.reload'), null, 'the mark is used once');
    assert.equal(load(SITE, { session, now }).beacons.length, 1, 'the next load counts');

    // A mark left behind long ago (a reload that never ran the client) doesn't swallow a visit.
    const stale = storage({ 'usage.reload': String(now - 120_000) });
    assert.equal(load(SITE, { session: stale, now }).beacons.length, 1);
    assert.equal(stale.getItem('usage.reload'), null);
});

test('Play with friends: a room\'s first visit is friends/create or friends/join, later ones are ordinary', () => {
    const local = storage();
    const path = (url, opts = {}) => load(url, { local, ...opts }).beacons[0]?.body.path;

    // An invite link, or a code typed in: a join. Back in the same room (a reload): a plain visit.
    assert.equal(path(`${SITE}?room=K7Q2XM`), '/domino-advisor/friends/join');
    assert.equal(path(`${SITE}?room=K7Q2XM`), '/domino-advisor/');
    assert.equal(path(SITE), '/domino-advisor/');

    // The lobby marks the room it just made: a create. The mark is used once.
    const session = storage({ 'usage.created': 'P3RW9A' });
    assert.equal(path(`${SITE}?room=P3RW9A`, { session }), '/domino-advisor/friends/create');
    assert.equal(session.getItem('usage.created'), null);

    // A mark for another room (a create that never loaded) doesn't make this one a create.
    const other = storage({ 'usage.created': 'P3RW9A' });
    assert.equal(path(`${SITE}?room=HJKMN2`, { session: other }), '/domino-advisor/friends/join');
    assert.equal(other.getItem('usage.created'), null);

    // Lowercase in the address is the same room; not a room code, not a room.
    assert.equal(path(`${SITE}?room=hjkmn2`), '/domino-advisor/');
    assert.equal(path(`${SITE}?room=ABCD`), '/domino-advisor/');
    assert.equal(path(`${SITE}?room=AB1CD0`), '/domino-advisor/', 'no 0, 1, I or O in a code');

    // Served as …/index.html: the same friends path.
    assert.equal(path('https://maralons0.github.io/domino-advisor/index.html?room=QRSTUV'), '/domino-advisor/friends/join');

    // A personal link entering a room: the name and the room both count, and the name leaves the address.
    const named = load(`${SITE}?room=WXYZ23&f=Ana`, { local });
    assert.equal(named.beacons[0].body.path, '/domino-advisor/friends/join');
    assert.equal(named.beacons[0].body.who, 'ana');
    assert.equal(named.href, `${SITE}?room=WXYZ23`);
});

test('Play with friends: the last 20 rooms are remembered', () => {
    const local = storage();
    const codes = [...'ABCDEFGHJKLMNPQRSTUVW'].map(c => `AAAAA${c}`);   // 21 rooms
    for (const code of codes) assert.equal(load(`${SITE}?room=${code}`, { local }).beacons[0].body.path, '/domino-advisor/friends/join');
    assert.equal(local.getItem('usage.rooms').split(' ').length, 20);
    assert.equal(load(`${SITE}?room=${codes[20]}`, { local }).beacons[0].body.path, '/domino-advisor/', 'a recent room');
    assert.equal(load(`${SITE}?room=${codes[0]}`, { local }).beacons[0].body.path, '/domino-advisor/friends/join', 'forgotten after 20');
});

test('Play with friends: my own browsers and the app\'s reloads leave no room behind', () => {
    const me = storage({ 'usage.me': '1' });
    assert.equal(load(`${SITE}?room=K7Q2XM`, { local: me }).beacons.length, 0);
    assert.equal(me.getItem('usage.rooms'), null);

    // A room entered by an automatic reload isn't counted yet, so the next load is the join.
    const now = 1_800_000_000_000;
    const local = storage();
    const session = storage({ 'usage.reload': String(now - 2000) });
    assert.equal(load(`${SITE}?room=K7Q2XM`, { local, session, now }).beacons.length, 0);
    assert.equal(load(`${SITE}?room=K7Q2XM`, { local, session, now }).beacons[0].body.path, '/domino-advisor/friends/join');
});

test('Play with friends: the lobby marks the room it creates, with the same key and room code rule', () => {
    const lobby = readFileSync(new URL('js/ui/LobbyUI.js', docs), 'utf8');
    const session = readFileSync(new URL('js/multiplayer/MultiplayerSession.js', docs), 'utf8');
    assert.match(lobby, /createRoom\(\);\s*\n(\s*\/\/.*\n)*\s*try \{ sessionStorage\.setItem\('usage\.created', code\); \}[^\n]*\n\s*location\.href = MultiplayerSession\.roomUrl\(code\);/,
        'set right after the room is made, before going to it');
    assert.match(SOURCE, /CREATED_KEY = 'usage\.created'/);
    const rule = (src, name) => src.match(new RegExp(`${name} = (\\/\\^[^;,]+\\$\\/)`))?.[1];
    assert.ok(rule(session, 'CODE_RE'));
    assert.equal(rule(SOURCE, 'ROOM_RE'), rule(session, 'CODE_RE'), 'usage.js knows a room code the way the app does');
});

test('never breaks the page', () => {
    assert.equal(load(SITE, { beacon: false }).beacons.length, 0);
    assert.equal(load(SITE, { referrer: 'not a url' }).beacons[0].body.ref, '');
    const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() {} };
    assert.doesNotThrow(() => load(SITE, { local: throwing }));
});

test('index.html: the client runs as a classic script before main.js, and nothing sends Origin: null', () => {
    const usage = INDEX.indexOf('<script src="js/usage.js"></script>');
    const main = INDEX.indexOf('<script type="module" src="js/main.js');
    assert.ok(usage > 0 && usage < main, 'usage.js loads before main.js');
    assert.doesNotMatch(INDEX, /<meta[^>]+name=["']referrer["']/i, 'no referrer policy meta tag');
    assert.doesNotMatch(INDEX, /Content-Security-Policy/i, 'a CSP would need connect-src for the counter');
    assert.equal(INDEX.match(/markReload\(\);\s*location\.reload\(\)/g)?.length, 2, 'both automatic reloads are marked');
    assert.match(INDEX, /data-i18n="app\.usageNote">[^<]*random ID kept in your browser/, 'the page says it counts visits, and names the browser ID');
});

test('service worker: pre-caches the client and leaves the beacon (a cross-origin POST) alone', () => {
    assert.match(WORKER, /'\.\/js\/usage\.js'/);
    assert.match(WORKER, /if \(request\.method !== 'GET'\) return;/);
    assert.match(WORKER, /if \(!request\.url\.startsWith\(self\.location\.origin\)\) return;/);
});

test('Settings → "Don\'t count my visits on this device" sets and clears the mark the client reads', async () => {
    const local = storage();
    const box = { checked: false, disabled: false, listeners: {}, addEventListener(type, fn) { this.listeners[type] = fn; } };
    // SettingsUI works on the page's own globals.
    globalThis.localStorage = local;
    globalThis.document = { getElementById: (id) => (id === 'usage-optout' ? box : null) };
    try {
        const { SettingsUI, USAGE_OPT_OUT_KEY } = await import('../../docs/js/ui/SettingsUI.js');
        assert.equal(USAGE_OPT_OUT_KEY, 'usage.me');
        assert.match(SOURCE, /'usage\.me'/, 'the client reads the same key');

        const ui = new SettingsUI();
        ui._initUsageOptOut();
        assert.equal(box.checked, false, 'counted by default');
        assert.equal(load(SITE, { local }).beacons.length, 1);

        box.checked = true;
        box.listeners.change();
        assert.equal(local.getItem('usage.me'), '1');
        assert.equal(load(SITE, { local }).beacons.length, 0, 'ticked: nothing is sent');

        box.checked = false;
        box.listeners.change();
        assert.equal(local.getItem('usage.me'), null);
        assert.equal(load(SITE, { local }).beacons.length, 1, 'unticked: counted again');

        // ?me=1 used since: the box shows it when Settings opens.
        load(`${SITE}?me=1`, { local });
        ui._refreshUsageOptOut();
        assert.equal(box.checked, true);

        // No storage at all: shown as not counted (true: the client can't send), and locked.
        globalThis.localStorage = { getItem() { throw new Error('denied'); } };
        ui._refreshUsageOptOut();
        assert.equal(box.checked, true);
        assert.equal(box.disabled, true);
    } finally {
        delete globalThis.localStorage;
        delete globalThis.document;
    }
});

test('index.html: the switch is in Settings', () => {
    assert.match(INDEX, /<input type="checkbox" id="usage-optout">/);
    assert.match(INDEX, /data-i18n="settings\.usageOptOut"/);
});
