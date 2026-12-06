// Chat in the app (docs/js/multiplayer/MultiplayerSession.js and docs/js/ui/ChatUI.js):
// lines from the room are kept in order, a reconnect's log adds only what's new, and
// the app's limits and texts match the room server's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MultiplayerSession, CHAT_KEEP } from '../../docs/js/multiplayer/MultiplayerSession.js';
import { CHAT_KEEP as ROOM_KEEP, MAX_CHAT } from '../src/RoomEngine.js';
import { translations } from '../../docs/js/i18n/translations.js';

const docs = new URL('../../docs/', import.meta.url);
const INDEX = readFileSync(new URL('index.html', docs), 'utf8');
const CHAT_UI = readFileSync(new URL('js/ui/ChatUI.js', docs), 'utf8');

function session() {
    const s = new MultiplayerSession('K7Q2XM', { receive() {} });
    s.heard = [];
    s.onChat = (lines, opts) => s.heard.push({ lines: lines.map(l => l.n), ...opts });
    return s;
}
const line = (n, extra = {}) => ({ n, seat: 0, name: 'Ana', text: `line ${n}`, ...extra });

test('chat lines said now, then a reconnect\'s log: only the new ones are added', () => {
    const s = session();
    s._handle({ type: 'chat', ...line(1) });
    s._handle({ type: 'chat', ...line(2, { seat: null, name: 'Eve' }) });
    assert.deepEqual(s.heard, [{ lines: [1], fromLog: false }, { lines: [2], fromLog: false }]);
    assert.deepEqual(s.chatLines[1], { n: 2, seat: null, name: 'Eve', text: 'line 2' });

    // Back after a dropped connection: the room sends its last lines; 1 and 2 are here already.
    s._handle({ type: 'chatLog', lines: [line(1), line(2), line(3), line(4)] });
    assert.deepEqual(s.heard.at(-1), { lines: [3, 4], fromLog: true });
    s._handle({ type: 'chatLog', lines: [line(3), line(4)] });
    assert.equal(s.heard.length, 3, 'nothing new: no call');
    assert.deepEqual(s.chatLines.map(l => l.n), [1, 2, 3, 4]);
});

test('chat keeps the room\'s last 20 lines and drops malformed ones', () => {
    const s = session();
    s._handle({ type: 'chatLog', lines: Array.from({ length: 25 }, (_, i) => line(i + 1)) });
    assert.equal(s.chatLines.length, CHAT_KEEP);
    assert.equal(s.chatLines[0].n, 6);
    s._handle({ type: 'chat', n: 'x', text: 'no number' });
    s._handle({ type: 'chat', n: 30, text: 42 });
    s._handle({ type: 'chatLog' });
    assert.equal(s.chatLines.at(-1).n, 25);
    assert.equal(CHAT_KEEP, ROOM_KEEP, 'as many as the room keeps');
});

test('sending: only while connected, so a message typed while reconnecting is kept', () => {
    const s = session();
    assert.equal(s.chat('hola'), false, 'no socket yet');
    const sent = [];
    s.ws = { readyState: 1, send: (m) => sent.push(JSON.parse(m)) };   // WebSocket.OPEN
    globalThis.WebSocket ??= { OPEN: 1 };
    assert.equal(s.chat('hola'), true);
    assert.deepEqual(sent, [{ type: 'chat', text: 'hola' }]);
    s.ws.readyState = 0;                                               // CONNECTING
    assert.equal(s.chat('otra'), false);
});

test('the page: a message field in the 😀 menu and in the Room window, as long as the room allows', () => {
    const fields = INDEX.match(/<input class="chat-input"[^>]*>/g) || [];
    assert.equal(fields.length, 2);
    for (const f of fields) assert.match(f, new RegExp(`maxlength="${MAX_CHAT}"`));
    assert.match(INDEX, /id="react-palette"[^>]*>\s*<div class="react-choices" id="react-choices"[^>]*><\/div>\s*<form class="chat-form react-chat"/);
    assert.match(INDEX, /<div class="mp-body" id="mp-body"><\/div>\s*<!--[^>]*-->\s*<div class="mp-chat" id="mp-chat" hidden>/,
        'the Room window\'s chat is outside the part that redraws');
    assert.match(CHAT_UI, /const SEND_GAP_MS = 1000;/, 'the app waits longer than the room requires (0.7 s)');
    assert.match(CHAT_UI, /esc\(l\.name\)[^\n]*esc\(l\.text\)/, 'names and lines are escaped in the list');
});

test('chat texts exist in English and Spanish', () => {
    for (const key of ['mp.chat.placeholder', 'mp.chat.label', 'mp.chat.send', 'mp.chat.empty', 'mp.react']) {
        assert.ok(translations.en[key] && translations.es[key], key);
        assert.notEqual(translations.en[key], translations.es[key], `${key} is translated`);
    }
    for (const lang of ['en', 'es']) assert.match(translations[lang]['help.multiplayer.extras'], /100/);
});
