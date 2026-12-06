// Chat at a multiplayer table: free text between the people in the room.
//  - Two places to type: the bottom of the 😀 menu at the table, and under the seats
//    in the Room window (while you wait to start, or any time).
//  - A line said now pops up by the sender's seat and goes in the game log (main.js
//    _showChat); the Room window lists the room's last 20 lines, also after a reload.
//  - The room server cleans each line (max 100 characters) and takes one every 0.7 s
//    per player; the app waits 1 s between sends.
// See docs/MULTIPLAYER.md.

import { t, i18n } from '../i18n/i18n.js';

const SEND_GAP_MS = 1000;

// Names and lines come from other people: always escape before inserting as HTML.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class ChatUI {
    /**
     * @param {object} app - the DominoApp (shows live lines by the seats and in the log)
     * @param {MultiplayerSession} session
     */
    constructor(app, session) {
        this.app = app;
        this.session = session;
        this.box = document.getElementById('mp-chat');
        this.list = document.getElementById('mp-chat-list');
        this.forms = [...document.querySelectorAll('form.chat-form')];
        this.lastSent = 0;
        for (const form of this.forms) form.addEventListener('submit', (e) => this._submit(e, form));
        i18n.onLanguageChange(() => this.renderList());
        this.renderList();
    }

    /** New lines from the room. Ones from a (re)connect's log are listed, not popped up again. */
    receive(lines, { fromLog = false } = {}) {
        this.renderList();
        if (!fromLog) for (const line of lines) this.app._showChat(line);
    }

    /** The Room window shows the chat once you're in the room under a name. */
    setVisible(on) {
        if (this.box) this.box.hidden = !on;
        if (on) this._scrollDown();
    }

    renderList() {
        if (!this.list) return;
        const lines = this.session.chatLines || [];   // (an older cached session file has none)
        const mine = this.session.mySeat();
        this.list.innerHTML = lines.length
            ? lines.map(l => `<div class="mp-chat-line${l.seat !== null && l.seat === mine ? ' mine' : ''}"><span class="mp-chat-name">${esc(l.name)}</span> ${esc(l.text)}</div>`).join('')
            : `<div class="mp-chat-empty">${t('mp.chat.empty')}</div>`;
        this._scrollDown();
    }

    _scrollDown() { if (this.list) this.list.scrollTop = this.list.scrollHeight; }

    _submit(e, form) {
        e.preventDefault();
        const input = form.querySelector('.chat-input');
        const text = (input?.value || '').trim();
        if (!text || Date.now() - this.lastSent < SEND_GAP_MS) return;
        if (!this.session.chat(text)) return;          // not connected right now: keep the text
        this.lastSent = Date.now();
        input.value = '';
        for (const btn of this.forms.map(f => f.querySelector('.chat-send'))) btn.disabled = true;
        setTimeout(() => { for (const f of this.forms) f.querySelector('.chat-send').disabled = false; }, SEND_GAP_MS);
        // At the table: close the menu and the phone keyboard, so the table shows again.
        if (form.closest('#react-palette')) {
            input.blur();
            this.app._toggleReactionPalette(false);
        }
    }
}
