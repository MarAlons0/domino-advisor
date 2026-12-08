// Glossary tooltips: the table's own words (salida, cuadrar, firme…) get a dotted
// underline the first time they show in a window. Tap one (or hover it on a
// computer) for a one-line definition and a link to Help → Glossary.
//  - Only game text is marked: Genín's advice, the end-of-hand card, the table
//    moments, the Debrief and Stats. Never buttons, links or form fields, and
//    not Help itself (it has the full list).
//  - The terms are found in the text already on the page, so no translation has
//    to carry markup: a MutationObserver re-checks after a window redraws.
//  - The words are Spanish in both languages, so one set of patterns serves both;
//    the definitions follow the language picked.

import { t, i18n } from '../i18n/i18n.js';

/**
 * Each term: id (its text is glossary.name.<id> and glossary.def.<id>) and the
 * forms it takes in the text, as a regex source. In the order Help lists them.
 */
export const TERMS = [
    { id: 'salida', forms: 'salidas?' },
    { id: 'puntas', forms: 'puntas?' },
    { id: 'cuadrar', forms: 'cuadr(?:ar|ars|ando|ado|ada|aste|ó|a|as|e|es)' },
    { id: 'darlePase', forms: 'darle pase|dar pase' },
    { id: 'firme', forms: 'firmes?' },
    { id: 'ahorcado', forms: 'ahorcad[oa]s?' },
    { id: 'tranque', forms: 'tranque|tranca|trancad[oa]s?' },
    { id: 'cerrado', forms: 'cerrad[oa]s?|cerr[oó]|cerrar|cerraste|cerrando' },
    { id: 'capicu', forms: 'capic[uú]' },
    { id: 'zapato', forms: 'zapatos?' },
];

// Whole words only, accents included ("cerró", not "cerradura"); case doesn't matter.
// No lookbehind (older Safari would reject the whole module): the character before
// the word is matched by the first group instead.
const TERM_RE = new RegExp(
    `(^|[^\\p{L}\\p{N}])(?:${TERMS.map(term => `(?<${term.id}>${term.forms})`).join('|')})(?![\\p{L}\\p{N}])`,
    'giu');

/**
 * Every term found in a piece of text, in order.
 * @returns {Array<{id: string, index: number, length: number}>}
 */
export function findTerms(text) {
    const found = [];
    TERM_RE.lastIndex = 0;
    for (const m of String(text).matchAll(TERM_RE)) {
        const id = TERMS.find(term => m.groups[term.id] !== undefined)?.id;
        const word = m.groups[id];
        found.push({ id, index: m.index + m[1].length, length: word.length });
    }
    return found;
}

/** Where terms are marked: each is a window (or a Debrief tab) of its own. */
const ROOTS = [
    '#genin-speech-bubble .speech-text',
    '#message-box',
    '#moment-banner',
    '#debrief-summary',
    '#debrief-modal .tab-content',
    '#stats-body-content',
    '#analyzer-body',
];
/** Never inside these: controls, and anything already marked. */
const SKIP = 'button, a, input, select, textarea, label, option, .term, [data-no-glossary]';

const isRendered = (el) => !!el && el.isConnected && el.getClientRects().length > 0;

export class GlossaryUI {
    /** @param {object} app - the DominoApp (for Help) */
    constructor(app) {
        this.app = app;
        this.current = null;   // the term the bubble points at
        this.pinned = false;   // opened by a tap or a key (stays until closed), not a hover
        this._queued = false;
        this._roots = new Set();

        this._buildBubble();
        this._renderHelpList();

        // Capture: a term inside a clickable row should open its definition, not the row.
        document.addEventListener('click', (e) => this._onClick(e), true);
        document.addEventListener('keydown', (e) => this._onKey(e));
        if (window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) this._listenHover();
        window.addEventListener('resize', () => this._place());
        document.addEventListener('scroll', () => this._place(), { capture: true, passive: true });
        i18n.onLanguageChange(() => { this.close(); this._renderHelpList(); });

        this.observer = new MutationObserver((records) => {
            const targets = records.map(r => r.target).filter(n => !this.bubble.contains(n));
            if (targets.length) this._queue(targets);
        });
        this.observer.observe(document.body, {
            subtree: true, childList: true, characterData: true, attributes: true,
            attributeFilter: ['class', 'style', 'hidden'],
        });
        this._queue([document.body]);
    }

    // ---------------------------------------------------------------- marking
    /** Re-check the windows these changes touched, once per frame. */
    _queue(targets) {
        for (const root of document.querySelectorAll(ROOTS.join(','))) {
            if (targets.some(n => root.contains(n) || n.contains(root))) this._roots.add(root);
        }
        if (this.current && !isRendered(this.current)) this.close();
        if (this._queued || !this._roots.size) return;
        this._queued = true;
        requestAnimationFrame(() => {
            this._queued = false;
            const roots = [...this._roots];
            this._roots.clear();
            for (const root of roots) this.mark(root);
        });
    }

    /** Underline the first shown occurrence of each term in this window. */
    mark(root) {
        const pending = new Set(TERMS.map(term => term.id)
            .filter(id => !root.querySelector(`.term[data-term="${id}"]`)));
        if (!pending.size) return;

        const hits = [];   // [textNode, {id, index, length}], at most one per term
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node && pending.size; node = walker.nextNode()) {
            const parent = node.parentElement;
            const skip = parent?.closest(SKIP);
            if (!parent || (skip && root.contains(skip))) continue;
            let shown = null;
            for (const found of findTerms(node.data)) {
                if (!pending.has(found.id)) continue;
                if (shown === null) shown = isRendered(parent);
                if (!shown) break;
                pending.delete(found.id);
                hits.push([node, found]);
            }
        }
        // Wrap from the end, so earlier offsets in the same text node stay right.
        for (const [node, { id, index, length }] of hits.reverse()) {
            const word = node.splitText(index);
            word.splitText(length);
            const term = document.createElement('span');
            term.className = 'term';
            term.dataset.term = id;
            term.tabIndex = 0;
            term.setAttribute('role', 'button');
            term.setAttribute('aria-expanded', 'false');
            term.setAttribute('aria-controls', 'term-bubble');
            word.replaceWith(term);
            term.append(word);
        }
    }

    // ---------------------------------------------------------------- bubble
    _buildBubble() {
        this.bubble = document.createElement('div');
        this.bubble.className = 'term-bubble';
        this.bubble.id = 'term-bubble';
        this.bubble.setAttribute('role', 'tooltip');
        this.bubble.hidden = true;
        this.bubble.innerHTML = `
            <span class="term-arrow" aria-hidden="true"></span>
            <p><strong class="term-name"></strong> <span class="term-def"></span></p>
            <button type="button" class="term-more"></button>`;
        // Clicks in the bubble stay in it: they mustn't close the window behind (Genín's advice).
        this.bubble.addEventListener('click', (e) => {
            e.stopPropagation();
            if (e.target.closest('.term-more')) {
                this.close();
                this.app.helpUI?.open('help-glossary');
            }
        });
        document.body.append(this.bubble);
    }

    open(term, { pin = true } = {}) {
        if (this.current && this.current !== term) this.current.setAttribute('aria-expanded', 'false');
        this.current = term;
        this.pinned = pin;
        const id = term.dataset.term;
        this.bubble.querySelector('.term-name').textContent = t(`glossary.name.${id}`);
        this.bubble.querySelector('.term-def').textContent = t(`glossary.def.${id}`);
        this.bubble.querySelector('.term-more').textContent = t('glossary.more');
        this.bubble.hidden = false;
        term.setAttribute('aria-expanded', 'true');
        this._place();
    }

    close() {
        clearTimeout(this._hoverTimer);
        this.current?.setAttribute('aria-expanded', 'false');
        this.current = null;
        this.pinned = false;
        this.bubble.hidden = true;
    }

    _onClick(e) {
        if (!(e.target instanceof Element)) return;
        const term = e.target.closest('.term');
        if (term) {
            e.preventDefault();
            e.stopPropagation();
            if (this.current === term && this.pinned) this.close();
            else this.open(term);
            return;
        }
        if (this.current && !this.bubble.contains(e.target)) this.close();
    }

    _onKey(e) {
        if (e.key === 'Escape' && this.current) {
            const term = this.current;
            this.close();
            term.focus();
            return;
        }
        const term = e.target instanceof Element && e.target.closest('.term');
        if (term && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            if (this.current === term && this.pinned) this.close();
            else this.open(term);
        }
    }

    /** On a computer, hovering a term shows it too; leaving closes it unless it was clicked. */
    _listenHover() {
        const later = (fn, ms) => { clearTimeout(this._hoverTimer); this._hoverTimer = setTimeout(fn, ms); };
        document.addEventListener('mouseover', (e) => {
            if (!(e.target instanceof Element)) return;
            const term = e.target.closest('.term');
            if (term && term !== this.current && !this.pinned) later(() => this.open(term, { pin: false }), 250);
            else if (term === this.current || this.bubble.contains(e.target)) clearTimeout(this._hoverTimer);
        });
        document.addEventListener('mouseout', (e) => {
            if (!(e.target instanceof Element) || this.pinned) return;
            if (e.target.closest('.term') || this.bubble.contains(e.target)) {
                later(() => { if (!this.pinned) this.close(); }, 250);
            }
        });
    }

    /** Below the word, or above when there's more room; closed once the word scrolls away. */
    _place() {
        if (!this.current) return;
        const r = this.current.getBoundingClientRect();
        const vw = document.documentElement.clientWidth;
        const vh = window.innerHeight;
        if (!r.width || r.bottom < 0 || r.top > vh) return this.close();
        const w = Math.min(280, vw - 16);
        this.bubble.style.width = `${w}px`;
        const h = this.bubble.offsetHeight;
        const placeBelow = vh - r.bottom >= h + 14 || vh - r.bottom >= r.top;
        const left = Math.min(vw - w - 8, Math.max(8, r.left + r.width / 2 - w / 2));
        this.bubble.style.left = `${Math.round(left)}px`;
        this.bubble.style.top = `${Math.round(placeBelow ? r.bottom + 10 : r.top - 10 - h)}px`;
        this.bubble.classList.toggle('above', !placeBelow);
        const arrowX = Math.min(w - 18, Math.max(12, r.left + r.width / 2 - left - 6));
        this.bubble.querySelector('.term-arrow').style.left = `${Math.round(arrowX)}px`;
    }

    // ---------------------------------------------------------------- Help
    /** Help → Glossary: every term with its definition, in the language picked. */
    _renderHelpList() {
        const list = document.getElementById('help-glossary-list');
        if (!list) return;
        list.replaceChildren(...TERMS.map(({ id }) => {
            const li = document.createElement('li');
            const name = document.createElement('strong');
            name.textContent = t(`glossary.name.${id}`);
            li.append(name, ` - ${t(`glossary.def.${id}`)}`);
            return li;
        }));
    }
}
