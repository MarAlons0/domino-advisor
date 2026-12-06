// Step-by-step tips: an amber numbered badge on the next thing to tap, with a
// short tip beside it and "Got it". Modeled on Domino Tracker's coach marks
// (its v1.17.0; Got it only, as in its v1.20.1).
//  - One tip at a time: the first in TIPS whose moment has come, on the window
//    in front. A tip is learned for good once you tap "Got it" or do what it
//    points at (tap its button, play a tile…).
//  - The 💡 in the header turns all tips off or back on (the bubble has no
//    "turn off" of its own); turning them on shows every tip again. Kept per device. New players start with tips on; a device that
//    has already played starts with them off.
//  - The tips read the page (which window is open, which buttons show), so no
//    other module has to call in: a MutationObserver re-checks after changes.

import { t, i18n } from '../i18n/i18n.js';

const KEY = '7fichas_tips';

/**
 * Each tip: id (its text is tips.<id>), the window it belongs to, its step
 * number there, the element it points at, an optional extra condition, tips
 * that must be learned first (after), and what counts as doing it (done, a
 * selector; default: the anchor).
 */
export const TIPS = [
    { id: 'table.newGame', screen: 'table', step: 1, anchor: '#new-game-btn',
        when: (app) => !app.multiplayer && !['playing', 'handOver'].includes(app.game.getState().gamePhase) },
    { id: 'turn.play', screen: 'table', step: 1, anchor: '.hand-area', done: '#hand .domino.playable',
        when: () => !!document.querySelector('#hand .domino.playable') },
    { id: 'turn.pass', screen: 'table', step: 1, anchor: '#pass-btn',
        when: () => !document.getElementById('pass-btn')?.disabled },
    { id: 'turn.genin', screen: 'table', step: 2, anchor: '#genin-advice-btn', after: ['turn.play'] },
    // Where the full guide is: the ? at the top, then the ? on the first window that has one
    // (same id on each window, so it shows once, wherever it's met first).
    { id: 'table.help', screen: 'table', step: 1, anchor: '#help-btn', after: ['turn.genin'] },
    { id: 'table.aids', screen: 'table', step: 1, anchor: '.attribution-toggle', after: ['table.help'],
        when: (app) => app.game.getState().gamePhase === 'playing' },
    { id: 'table.quiz', screen: 'table', step: 1, anchor: '#quiz-btn', after: ['table.aids'],
        when: (app) => !document.getElementById('quiz-btn')?.disabled && !app.game.isHumanTurn() },
    { id: 'hand.why', screen: 'handEnd', step: 1, anchor: '#feedback-why' },
    { id: 'window.help', screen: 'handEnd', step: 2, anchor: '#message-box .message-help', done: '.help-ctx' },
    { id: 'hand.continue', screen: 'handEnd', step: 3, anchor: '#continue-btn' },
    { id: 'match.review', screen: 'matchEnd', step: 1, anchor: '#review-btn' },
    { id: 'debrief.tabs', screen: 'debrief', step: 1, anchor: '.debrief-tabs', done: '.debrief-tabs .tab-btn' },
    { id: 'window.help', screen: 'debrief', step: 2, anchor: '#debrief-modal .help-ctx', done: '.help-ctx' },
    { id: 'friends.entry', screen: 'friends', step: 1, anchor: '#mp-body [data-act="create"]',
        done: '#mp-body [data-act="create"], #mp-body [data-act="join"]' },
    { id: 'friends.invite', screen: 'friends', step: 1, anchor: '#mp-body .mp-invite',
        done: '#mp-body [data-act="copy"], #mp-body [data-act="share"]' },
    { id: 'friends.seats', screen: 'friends', step: 2, anchor: '#mp-body .mp-table', done: '#mp-body .mp-table [data-act]' },
    { id: 'friends.start', screen: 'friends', step: 3, anchor: '#mp-body .mp-footer [data-act="start"]' },
];

/**
 * The saved state, or the starting one: tips on for a new player, off on a
 * device whose stats show it has already played.
 */
export function initialTipsState(saved, totals) {
    if (saved && typeof saved === 'object') {
        return { enabled: saved.enabled !== false, done: { ...(saved.done || {}) } };
    }
    const played = (totals?.matches?.played || 0) + (totals?.hands?.played || 0);
    return { enabled: played === 0, done: {} };
}

/**
 * The tip to show: the first one for this window that isn't learned, whose
 * prerequisites are, and that `ready` accepts (its condition and its element).
 */
export function chooseTip(tips, screen, done, ready) {
    if (!screen) return null;
    return tips.find(tip => tip.screen === screen && !done[tip.id]
        && (tip.after || []).every(id => done[id]) && ready(tip)) || null;
}

const isOpen = (id) => !!document.getElementById(id)?.classList.contains('visible');
const isShown = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';

export class TipsUI {
    /** @param {object} app - the DominoApp */
    constructor(app) {
        this.app = app;
        this.state = initialTipsState(this._read(), app.playerStats?.get?.());
        this._write();
        this.current = null;     // the tip on screen
        this.target = null;      // the element it points at
        this._queued = false;

        this.button = document.getElementById('tips-btn');
        this.button?.addEventListener('click', () => this.setEnabled(!this.state.enabled));
        this._buildLayer();

        // Doing what a tip says learns it, even before it shows (capture: the
        // tile you tap is re-rendered by the time a bubbling listener runs).
        document.addEventListener('click', (e) => this._onClick(e), true);
        this.observer = new MutationObserver((records) => {
            if (records.every(r => this.badge.contains(r.target) || this.bubble.contains(r.target))) return;
            this.refresh();
        });
        const place = () => { if (this.current) this._place(); };
        window.addEventListener('resize', place);
        document.addEventListener('scroll', place, { capture: true, passive: true });
        i18n.onLanguageChange(() => { this._renderButton(); this._render(); });

        this._renderButton();
        this._observe();
        this.refresh();
    }

    // ---------------------------------------------------------------- state
    _read() {
        try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; }
    }

    _write() {
        try { localStorage.setItem(KEY, JSON.stringify(this.state)); } catch { /* per device only */ }
    }

    /** Tips on (every tip shows again) or off. */
    setEnabled(on) {
        this.state = { enabled: !!on, done: {} };
        this._write();
        this._renderButton();
        this._observe();
        this.refresh();
    }

    learn(id) {
        if (this.state.done[id]) return;
        this.state.done[id] = true;
        this._write();
        this.refresh();
    }

    _onClick(e) {
        if (!this.state.enabled || !(e.target instanceof Element)) return;
        for (const tip of TIPS) {
            if (!this.state.done[tip.id] && e.target.closest(tip.done || tip.anchor)) this.learn(tip.id);
        }
    }

    _observe() {
        this.observer.disconnect();
        clearInterval(this._timer);
        if (!this.state.enabled) return;
        this.observer.observe(document.body, {
            subtree: true, childList: true, attributes: true,
            attributeFilter: ['class', 'style', 'hidden', 'disabled'],
        });
        // A window sliding in moves its buttons without a mutation: re-place now and then.
        this._timer = setInterval(() => { if (this.current) this._place(); }, 400);
    }

    // ---------------------------------------------------------------- choosing
    /** The window in front. Tips show only on these; none over Help or Settings. */
    _screen() {
        for (const id of ['help-modal', 'suggest-modal', 'inbox-modal', 'settings-modal', 'stats-modal', 'quiz-modal', 'end-selection']) {
            if (isOpen(id)) return null;
        }
        if (isOpen('mp-modal')) return 'friends';
        if (isOpen('debrief-modal')) return 'debrief';
        if (isOpen('message-box')) return this.app.game.getState().gamePhase === 'matchOver' ? 'matchEnd' : 'handEnd';
        return 'table';
    }

    /** Re-check which tip to show, once per frame however many changes come in. */
    refresh() {
        if (this._queued) return;
        this._queued = true;
        requestAnimationFrame(() => {
            this._queued = false;
            this._update();
        });
    }

    _update() {
        let tip = null, target = null;
        if (this.state.enabled) {
            tip = chooseTip(TIPS, this._screen(), this.state.done, (candidate) => {
                const el = document.querySelector(candidate.anchor);
                if (!isShown(el) || (candidate.when && !candidate.when(this.app))) return false;
                target = el;
                return true;
            });
        }
        if (!tip) target = null;
        if (tip === this.current && target === this.target) {
            if (tip) this._place();
            return;
        }
        this.target?.classList.remove('tip-target');
        this.current = tip;
        this.target = target;
        this._render();
    }

    // ---------------------------------------------------------------- drawing
    _buildLayer() {
        this.badge = document.createElement('span');
        this.badge.className = 'tip-badge';
        this.badge.setAttribute('aria-hidden', 'true');
        this.badge.hidden = true;

        this.bubble = document.createElement('div');
        this.bubble.className = 'tip-bubble';
        this.bubble.setAttribute('role', 'note');
        this.bubble.setAttribute('aria-live', 'polite');
        this.bubble.hidden = true;
        this.bubble.innerHTML = `
            <span class="tip-arrow" aria-hidden="true"></span>
            <p><span class="tip-step"></span><span class="tip-text"></span></p>
            <div class="tip-actions">
                <button type="button" class="tip-ok"></button>
            </div>`;
        this.bubble.querySelector('.tip-ok').addEventListener('click', () => this.current && this.learn(this.current.id));
        document.body.append(this.badge, this.bubble);
    }

    _render() {
        const tip = this.current;
        this.badge.hidden = this.bubble.hidden = !tip;
        if (!tip) return;
        this.target.classList.add('tip-target');
        this.badge.textContent = tip.step;
        this.bubble.querySelector('.tip-step').textContent = `${tip.step}. `;
        this.bubble.querySelector('.tip-text').textContent = t(`tips.${tip.id}`);
        this.bubble.querySelector('.tip-ok').textContent = t('tips.gotIt');
        this._place();
    }

    /** Badge on the element's top-left corner; the bubble below it, or above when there's more room. */
    _place() {
        const r = this.target?.getBoundingClientRect();
        if (!r || (!r.width && !r.height)) return;
        const vw = document.documentElement.clientWidth;
        const vh = window.innerHeight;
        this.badge.style.left = `${Math.round(Math.min(vw - 26, Math.max(2, r.left - 11)))}px`;
        this.badge.style.top = `${Math.round(Math.max(2, r.top - 11))}px`;

        const w = Math.min(300, vw - 16);
        this.bubble.style.width = `${w}px`;
        const h = this.bubble.offsetHeight;
        const below = vh - r.bottom;
        const above = r.top;
        const placeBelow = below >= h + 16 || below >= above;
        const left = Math.min(vw - w - 8, Math.max(8, r.left + r.width / 2 - w / 2));
        const top = placeBelow ? r.bottom + 12 : r.top - 12 - h;
        this.bubble.style.left = `${Math.round(left)}px`;
        this.bubble.style.top = `${Math.round(top)}px`;
        this.bubble.classList.toggle('above', !placeBelow);
        const arrowX = Math.min(w - 18, Math.max(12, r.left + r.width / 2 - left - 6));
        this.bubble.querySelector('.tip-arrow').style.left = `${Math.round(arrowX)}px`;
    }

    _renderButton() {
        if (!this.button) return;
        const on = this.state.enabled;
        this.button.classList.toggle('off', !on);
        this.button.setAttribute('aria-pressed', String(on));
        const label = t(on ? 'tips.switchOn' : 'tips.switchOff');
        this.button.title = label;
        this.button.setAttribute('aria-label', label);
    }
}
