// The position analyzer's window (docs/POSITION_ANALYZER.md §5): the board, the
// moving seat's tiles, every legal move with Genín's simulated win rate, grade and
// reason, and what that seat can read about the other hands. Opened from the
// Debrief's Analyze buttons; it sits over the Debrief.

import { analyzePosition, ANALYZER_ITERATIONS, PositionError } from '../coach/PositionAnalyzer.js';
import { GameState } from '../models/GameState.js';
import { createDominoElement, createDominoHalf } from './dominoRender.js';
import { t, i18n } from '../i18n/i18n.js';
import { say } from '../i18n/phrase.js';

/** Win rates closer than this (points) to Genín's pick are shown as about equal:
 *  at 10,000 simulations the search can't reliably order them. */
export const ABOUT_EQUAL_PTS = 2;
/** "Run again" doubles the simulations, up to this. */
const MAX_ITERATIONS = 40000;

const tileText = (key) => { const [h, l] = key.split('-'); return `[${h}|${l}]`; };
const pct = (x) => Math.round(x * 100);

export class AnalyzerUI {
    constructor() {
        this.modal = document.getElementById('analyzer-modal');
        this.overlay = document.getElementById('analyzer-overlay');
        this.body = document.getElementById('analyzer-body');
        this.sub = document.getElementById('analyzer-sub');
        this.request = null;   // { position, played, handNumber }
        this.result = null;
        this.iterations = ANALYZER_ITERATIONS;
        this._run = 0;         // so a closed or replaced analysis doesn't draw late
        if (!this.modal || !this.body) return;

        document.getElementById('analyzer-close')?.addEventListener('click', () => this.close());
        this.overlay?.addEventListener('click', () => this.close());
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && this.isOpen() && !document.getElementById('help-modal')?.classList.contains('visible')) {
                e.stopPropagation();
                this.close();
            }
        }, true);
        this.body.addEventListener('click', (e) => {
            if (e.target.closest('#analyzer-again')) { this._analyze(Math.min(this.iterations * 2, MAX_ITERATIONS)); return; }
            const row = e.target.closest('.an-move');
            if (row && !e.target.closest('.term')) row.classList.toggle('expanded');
        });
        i18n.onLanguageChange(() => { if (this.isOpen()) this._render(); });
    }

    isOpen() { return !!this.modal?.classList.contains('visible'); }

    /**
     * @param {object} req
     * @param {object} req.position - for analyzePosition
     * @param {{tile: string, end: string|null}} [req.played] - the move that was played
     * @param {number} [req.handNumber]
     */
    open(req) {
        if (!this.modal) return;
        this.request = req;
        this.result = null;
        this.modal.classList.add('visible');
        this.overlay?.classList.add('visible');
        this.modal.querySelector('.analyzer-scroll')?.scrollTo?.(0, 0);
        this._analyze(ANALYZER_ITERATIONS);
    }

    close() {
        this._run++;
        this.modal?.classList.remove('visible');
        this.overlay?.classList.remove('visible');
    }

    /** Draw "thinking", then search on the next frame so the note shows first. @private */
    _analyze(iterations) {
        const run = ++this._run;
        this.iterations = iterations;
        this.result = null;
        this.error = null;
        this._render();
        setTimeout(() => {
            if (run !== this._run) return;
            try {
                this.result = analyzePosition(this.request.position, { iterations });
            } catch (e) {
                if (!(e instanceof PositionError)) console.error('Position analyzer:', e);
                this.error = e;
            }
            if (run === this._run) this._render();
        }, 30);
    }

    /** @private */
    _render() {
        const req = this.request;
        if (!req) return;
        const seat = req.position.seat;
        const name = GameState.getPlayerName(seat);
        if (this.sub) {
            this.sub.textContent = req.handNumber
                ? t('analyzer.sub', req.handNumber, name) : t('analyzer.subNoHand', name);
        }
        const note = `<p class="an-note">${seat === 0 ? t('analyzer.noteYou') : t('analyzer.note', name)}</p>`;
        if (this.error) {
            this.body.innerHTML = `${note}<p class="an-error">${t('analyzer.error')}</p>`;
            return;
        }
        if (!this.result) {
            this.body.innerHTML = `${note}<p class="an-thinking" role="status"><span class="an-spinner" aria-hidden="true"></span>${t('analyzer.thinking')}</p>`;
            return;
        }
        const r = this.result;
        this.body.innerHTML = note + this._boardHtml(r, req.played) + this._movesHtml(r, req.played) + this._readHtml(r);
    }

    /** The open ends and the seat's tiles, with the played tile and Genín's pick marked. @private */
    _boardHtml(r, played) {
        const ends = r.board.leftEnd != null
            ? `<span class="mini-label">${t('debrief.board.ends')}</span>
               <span class="end-face">${createDominoHalf(r.board.leftEnd)}</span>
               <span class="end-sep">…</span>
               <span class="end-face">${createDominoHalf(r.board.rightEnd)}</span>`
            : `<span class="mini-label">${t('debrief.board.opening')}</span>`;
        const hand = r.hand.map(key => {
            const [h, l] = key.split('-').map(Number);
            const el = createDominoElement(h, l, 'vertical', h === l);
            if (played?.tile === key) el.classList.add('mini-played');
            if (r.pick?.tile === key) el.classList.add('mini-pick');
            return el.outerHTML;
        }).join('');
        const seat = this.request.position.seat;
        const playedLabel = seat === 0 ? t('debrief.board.played') : t('analyzer.legendPlayed', GameState.getPlayerName(seat));
        const legend = played
            ? `<div class="mini-legend"><span class="legend-played">${playedLabel}</span><span class="legend-pick">${t('debrief.board.pick')}</span></div>`
            : '';
        return `
            <div class="mini-board an-board">
                <div class="mini-row">${ends}</div>
                <div class="mini-row">
                    <span class="mini-label">${t('analyzer.tiles')}</span>
                    <div class="mini-hand">${hand}</div>
                </div>
                ${legend}
            </div>`;
    }

    /** Every legal move, Genín's pick first. @private */
    _movesHtml(r, played) {
        if (r.mustPass) return `<p class="an-only">${t('analyzer.mustPass')}</p>`;
        const head = `<h3 class="an-h">${t('analyzer.moves')}</h3>`;
        const sims = r.iterations ? `<p class="an-sims">${t('analyzer.winNote', r.iterations.toLocaleString(i18n.getLanguage()))}</p>` : '';
        if (r.forced) {
            return `${head}${this._moveRow(r.moves[0], r, played, null)}<p class="an-only">${t('analyzer.forced')}</p>`;
        }
        const best = r.moves.find(m => m.grade === 'optimal')?.winRate ?? null;
        const rows = r.moves.map(m => this._moveRow(m, r, played, best)).join('');
        // The Debrief graded your play during the game with a smaller search; a
        // borderline play can come out one grade apart here. Say so rather than hide it.
        const mine = played && r.moves.find(m => m.tile === played.tile && (m.end ?? null) === (played.end ?? null));
        const dg = this.request.debriefGrade;
        const differs = dg && mine?.grade && mine.grade !== dg
            ? `<p class="an-sims">${t('analyzer.gradeDiffers', t(`debrief.stat.${dg}`))}</p>` : '';
        const again = this.iterations < MAX_ITERATIONS
            ? `<button type="button" class="mp-secondary an-again" id="analyzer-again">${t('analyzer.again')}</button>` : '';
        return `${head}${sims}<div class="an-moves">${rows}</div>${differs}${again}`;
    }

    /** @private */
    _moveRow(m, r, played, best) {
        const isPick = m.grade === 'optimal';
        const isPlayed = played && played.tile === m.tile && (played.end ?? null) === (m.end ?? null);
        const where = m.end ? t(`debrief.endShort.${m.end}`) : t('debrief.timeline.salida');
        const rate = m.winRate != null ? `<span class="an-rate">${pct(m.winRate)}%</span>` : '';
        const equal = !isPick && best != null && m.winRate != null && Math.abs(best - m.winRate) * 100 < ABOUT_EQUAL_PTS;
        const grade = isPick
            ? `<span class="play-badge optimal">${t('analyzer.pick')}</span>`
            : (equal ? `<span class="play-badge good" title="${t('analyzer.equalTitle')}">${t('analyzer.equal')}</span>`
                : (m.grade ? `<span class="play-badge ${m.grade}">${t(`debrief.stat.${m.grade}`)}</span>` : ''));
        const tags = [
            isPlayed ? `<span class="an-tag played">${t('analyzer.played')}</span>` : '',
            m.cerrar ? `<span class="an-tag">${t('analyzer.closes')}</span>` : '',
        ].join('');
        const reason = m.reasoningI18n ? say(m.reasoningI18n) : (m.reasoning || '');
        const why = !isPick && m.contrastFactor
            ? `<span class="an-why">${t('analyzer.pickBetter', t(`explain.contrast.${m.contrastFactor}`))}</span>` : '';
        return `
            <div class="an-move${isPick ? ' pick' : ''}${isPlayed ? ' was-played' : ''}">
                <span class="an-tile">${tileText(m.tile)}</span>
                <span class="tl-end">${where}</span>
                ${rate}${tags}${grade}
                <span class="an-reason">${reason}</span>
                ${why}
            </div>`;
    }

    /** What the seat can read about each other seat. @private */
    _readHtml(r) {
        const rows = r.players.map(p => {
            const count = t(p.tiles === 1 ? 'analyzer.tileCount1' : 'analyzer.tileCount', p.tiles);
            const lacks = p.lacks.length ? `<span class="an-lacks">${t('analyzer.lacks', p.lacks.join(', '))}</span>` : '';
            const likely = p.likely.length
                ? `<span class="an-likely">${t('analyzer.likely')} ${p.likely.map(l => `${tileText(l.tile)} ${pct(l.probability)}%`).join(' · ')}</span>`
                : '';
            return `
                <div class="an-seat seat-${p.seat}">
                    <span class="tl-player">${GameState.getPlayerName(p.seat)}</span>
                    <span class="an-count">${count}</span>
                    ${lacks}${likely}
                </div>`;
        }).join('');
        return `<h3 class="an-h">${t('analyzer.read')}</h3><div class="an-read">${rows}</div>`;
    }
}
