// Position analyzer (backlog item 3, docs/POSITION_ANALYZER.md).
//
// Given one seat's dealt hand and the hand's moves so far, Genín analyzes the
// seat's turn: every legal move with its simulated win rate, the Debrief's grade
// and a reason, plus what that seat can read about the other three hands.
//
// The engine is the table's own. The moves are replayed into a HandTracker,
// PlayerViews and SmartAI exactly as main.js feeds them during play (the order of
// plays and passes is what the hand-reading works from: voids, suit signals,
// withheld doubles), then the Master grading search runs from that seat.
//
// Seats are rotated so the analyzed seat sits at 0: the trackers are built around
// seat 0 (the person at the table), as in Play with friends, where you are always
// local seat 0. The other three hands are HiddenHands — tile counts only — so the
// search can't see them: it resamples them every iteration from what the seat
// knows. Results come back in the caller's seat numbers.
//
// No DOM: the harness and tests call it as well as the app.

import { SmartAI } from '../ai/SmartAI.js';
import { HandTracker } from '../ai/HandTracker.js';
import { PlayerView } from '../ai/PlayerView.js';
import { GameState } from '../models/GameState.js';
import { Hand } from '../models/Hand.js';
import { Tile } from '../models/Tile.js';
import { Rules } from '../engine/Rules.js';
import { HiddenHand } from '../multiplayer/RemoteGame.js';
import { gradePlay } from '../models/MatchHistory.js';
import { say } from '../i18n/phrase.js';

/** Search budget for one analysis. The grading search at the table uses 2,000; one
 *  answer the user waits for can afford more (steadier win rates). Never below 2,000. */
export const ANALYZER_ITERATIONS = 10000;

/** How many likely tiles to list per hidden seat. */
const LIKELY_TILES = 3;

/** A move list or hand that can't be replayed. `code` says why (for the UI to
 *  translate); `index` is the offending move's position in `moves`, if any. */
export class PositionError extends Error {
    constructor(code, index = null, detail = '') {
        super(`${code}${index != null ? ` at move ${index}` : ''}${detail ? `: ${detail}` : ''}`);
        this.name = 'PositionError';
        this.code = code;
        this.index = index;
    }
}

const SIDES = { L: 'left', R: 'right', left: 'left', right: 'right' };

function parseTile(key, index) {
    if (typeof key !== 'string' || !/^[0-6]-[0-6]$/.test(key)) throw new PositionError('bad-tile', index, String(key));
    const t = Tile.fromKey(key);
    return new Tile(t.high, t.low); // normalizes "4-6" to 6-4
}

/**
 * Replay a position without searching: the engine as main.js wires it, fed the
 * moves in order, every move checked (a bad one throws a PositionError). The seat
 * to analyze sits at local seat 0. Used by analyzePosition and by the human-data
 * tools (docs/HUMAN_DATA.md), which read the same state the search would.
 *
 * @param {object} position - as analyzePosition
 * @returns {{seat, toLocal, toSeat, ai: SmartAI, tracker: HandTracker, views: PlayerView[], state: GameState, dealt: Hand}}
 */
export function replayPosition(position) {
    const { seat, hand: handKeys, moves = [], matchScores = [0, 0], isFirstHand = false,
        humanSeats = [0, 1, 2, 3] } = position;
    if (![0, 1, 2, 3].includes(seat)) throw new PositionError('bad-seat', null, String(seat));
    const toLocal = (s) => (s - seat + 4) % 4;
    const toSeat = (l) => (l + seat) % 4;

    // --- Your hand ---
    if (!Array.isArray(handKeys) || handKeys.length !== 7) throw new PositionError('hand-size');
    const dealt = new Hand();
    for (const k of handKeys) {
        const t = parseTile(k, null);
        if (dealt.has(t)) throw new PositionError('hand-duplicate', null, k);
        dealt.add(t);
    }

    // --- Engine, wired as main.js wires it ---
    const ai = new SmartAI();
    const tracker = new HandTracker();
    ai.setHandTracker(tracker);
    const views = [0, 1, 2, 3].map(i => new PlayerView(i, tracker));
    ai.setPlayerViews(views);
    ai.setDifficulty(0, 'master');
    for (const v of views) v.setHumanSeats(humanSeats.map(toLocal));
    ai.resetForNewHand();
    tracker.initHand(dealt);
    views.forEach((v, i) => { v.resetAffinities(); v.initOwnHand(i === 0 ? dealt : new HiddenHand(7)); });

    const state = new GameState();
    state.hands = [dealt.clone(), new HiddenHand(7), new HiddenHand(7), new HiddenHand(7)];
    state.isFirstHand = !!isFirstHand;
    state.gamePhase = 'playing';
    // Team scores follow the rotation: an odd seat moves to an even local seat.
    state.scores.match = seat % 2 ? [matchScores[1], matchScores[0]] : [matchScores[0], matchScores[1]];
    const played = new Set();

    // --- Replay ---
    moves.forEach((m, i) => {
        if (!Array.isArray(m)) throw new PositionError('bad-move', i);
        const [mSeat, tileKey, side] = m;
        if (![0, 1, 2, 3].includes(mSeat)) throw new PositionError('bad-seat', i, String(mSeat));
        const p = toLocal(mSeat);
        if (i === 0) {
            state.currentPlayer = p;
            // Who opens a later hand is who won the last one (or their partner's
            // team): the search only uses it for the team of a tied hand's opener.
            if (!isFirstHand) state.lastHandWinner = p;
        } else if (p !== state.currentPlayer) {
            throw new PositionError('out-of-turn', i);
        }
        if (Rules.checkHandOver(state.hands, state.consecutivePasses, state.chain).isOver) {
            throw new PositionError('hand-over', i);
        }
        const chain = state.chain;
        const leftEnd = chain.isEmpty() ? null : chain.leftEnd;
        const rightEnd = chain.isEmpty() ? null : chain.rightEnd;

        if (tileKey == null) {
            // A pass: needs a board, and is only legal with nothing to play.
            if (chain.isEmpty()) throw new PositionError('pass-on-salida', i);
            if (p === 0 && Rules.getValidMoves(state.hands[0], chain).length > 0) {
                throw new PositionError('illegal-pass', i);
            }
            ai.recordPass(p, leftEnd, rightEnd);
            tracker.recordPass(p, leftEnd, rightEnd);
            state.passHistory[p].add(leftEnd).add(rightEnd);
            state.consecutivePasses++;
        } else {
            const tile = parseTile(tileKey, i);
            const key = tile.toKey();
            if (played.has(key)) throw new PositionError('tile-played', i, key);
            const mine = dealt.has(tile);
            if (p === 0 && !mine) throw new PositionError('not-in-hand', i, key);
            if (p !== 0 && mine) throw new PositionError('tile-is-yours', i, key);
            if (state.hands[p].size() === 0) throw new PositionError('no-tiles', i);
            let end;
            if (chain.isEmpty()) {
                if (isFirstHand && !tile.isDoubleSix()) throw new PositionError('first-salida-66', i);
                end = 'left';
            } else {
                // The side given is kept even on equal ends: later moves' L/R refer to it.
                if (side != null && !SIDES[side]) throw new PositionError('bad-side', i, String(side));
                end = SIDES[side];
                const fits = ['left', 'right'].filter(e => tile.hasValue(e === 'left' ? chain.leftEnd : chain.rightEnd));
                if (!fits.length) throw new PositionError('does-not-fit', i, key);
                if (!end) {
                    if (fits.length === 1 || chain.leftEnd === chain.rightEnd) end = fits[0];
                    else throw new PositionError('which-end', i, key);
                }
                if (!fits.includes(end)) throw new PositionError('does-not-fit', i, key);
            }
            // A play the seat's own passes rule out (it showed it lacks a number on this tile).
            if (p !== 0 && (tracker.deadSuits[p].has(tile.high) || tracker.deadSuits[p].has(tile.low))) {
                throw new PositionError('contradicts-pass', i, key);
            }
            ai.recordPlay(p, tile, end, leftEnd, rightEnd);
            tracker.recordPlay(p, tile);
            for (const v of views) v.recordPlayObservation(p, tile, end, leftEnd, rightEnd);
            chain.play(tile, end, p);
            if (p === 0) state.hands[0].remove(tile);
            else state.hands[p] = new HiddenHand(state.hands[p].size() - 1);
            played.add(key);
            state.consecutivePasses = 0;
        }
        state.currentPlayer = GameState.getNextPlayer(p);
    });

    if (moves.length === 0) {
        // Your salida.
        state.currentPlayer = 0;
        if (isFirstHand && !dealt.findDoubleSix()) throw new PositionError('first-salida-66', null);
    } else if (state.currentPlayer !== 0) {
        throw new PositionError('not-your-turn', null);
    }
    if (Rules.checkHandOver(state.hands, state.consecutivePasses, state.chain).isOver) {
        throw new PositionError('hand-over', null);
    }

    return { seat, toLocal, toSeat, ai, tracker, views, state, dealt };
}

/**
 * Analyze one seat's turn.
 *
 * @param {object} position
 * @param {number} position.seat - the seat to move and be analyzed (0-3; teams 0+2, 1+3)
 * @param {string[]} position.hand - that seat's 7 dealt tiles, as keys ('6-4')
 * @param {Array} [position.moves] - the hand so far, in order: [seat, tileKey|null, end]
 *        (tileKey null = a pass; end 'L'/'R'/'left'/'right', ignored on the salida).
 *        Further entries (the board ends of an Export my games move) are ignored.
 * @param {number[]} [position.matchScores] - [team 0+2, team 1+3] before this hand
 * @param {boolean} [position.isFirstHand] - first hand of the match: the salida is [6|6]
 * @param {number[]} [position.humanSeats] - seats that are people, read with the
 *        human table for withheld doubles (PlayerView.setHumanSeats). Default all four.
 * @param {object} [options]
 * @param {number} [options.iterations] - search budget (default ANALYZER_ITERATIONS)
 * @returns {object} see the end of the function
 */
export function analyzePosition(position, { iterations = ANALYZER_ITERATIONS } = {}) {
    const { seat, toSeat, ai, tracker, views, state } = replayPosition(position);

    // --- Search ---
    const hand = state.hands[0];
    const chain = state.chain;
    const valid = Rules.getValidMoves(hand, chain, state.isFirstHand && chain.isEmpty());
    const view = views[0];
    const result = {
        seat,
        board: {
            tiles: chain.getPlacedTiles().map(pt => ({ tile: pt.tile.toKey(), left: pt.leftValue, right: pt.rightValue, seat: toSeat(pt.playedBy) })),
            leftEnd: chain.isEmpty() ? null : chain.leftEnd,
            rightEnd: chain.isEmpty() ? null : chain.rightEnd,
        },
        hand: hand.getTiles().map(t => t.toKey()),
        mustPass: valid.length === 0,
        forced: valid.length === 1,
        iterations: 0,
        pick: null,
        moves: [],
        players: null,
    };
    if (valid.length === 0) {
        result.players = readHands(view, tracker, toSeat);
        return result;
    }

    const saved = ai.ismctsIterations;
    ai.ismctsIterations = Math.max(saved, iterations);
    let pick;
    try {
        pick = ai._chooseMoveForGrading(state, 0);
    } finally {
        ai.ismctsIterations = saved;
    }
    const stats = pick?.ismctsStats || null;
    result.iterations = stats ? (pick.ismctsIterations ?? 0) : 0;
    const keyOf = (m) => `${m.tile.toKey()}|${m.end}`;
    const statFor = (m) => stats?.find(e => e.move === keyOf(m)) || null;

    const pickScore = pick.score || ai.scoreMove(pick, state, 0, view);
    const recommendation = { tile: pick.tile, end: pick.end, score: pickScore.total };
    const pickStat = statFor(pick);
    result.pick = { tile: pick.tile.toKey(), end: chain.isEmpty() ? null : pick.end,
        reasoning: pick.reasoning ?? null, reasoningI18n: pick.reasoningI18n ?? null };

    for (const m of valid) {
        const score = ai.scoreMove(m, state, 0, view);
        const st = statFor(m);
        const isPick = m.tile.equals(pick.tile) && m.end === pick.end;
        // Graded exactly as the Debrief grades a play (MatchHistory.gradePlay).
        const grade = gradePlay({
            tile: m.tile, end: m.end, aiRecommendation: recommendation,
            turnAnalysis: {
                recWinRate: pickStat?.visits ? pickStat.winRate : null,
                playedWinRate: st?.visits ? st.winRate : null,
                playedVisits: st?.visits || 0,
                playedScore: score.total,
            },
        });
        const brief = ai.explainer.briefPhrase(m, score, state, 0, ai);
        result.moves.push({
            tile: m.tile.toKey(),
            end: chain.isEmpty() ? null : m.end,
            winRate: st?.visits ? st.winRate : null,
            visits: st?.visits || 0,
            score: score.total,
            grade,
            // The reason as a phrase ({i18n, args}) and in the current language.
            reasoningI18n: brief,
            reasoning: say(brief),
            // The dimension where Genín's pick beats this move (for "Why?").
            contrastFactor: isPick ? null : ai.explainer.contrastFactor(pickScore.factors, score.factors),
            contrast: isPick ? null : ai.explainer.explainContrast(pickScore.factors, score.factors),
            cerrar: ai._willCerrar(m, chain),
        });
    }
    // Best first: the pick, then by win rate (or static score without one).
    const rank = (mv) => (mv.grade === 'optimal' ? 2 : 0) + (mv.winRate ?? mv.score / 1e4);
    result.moves.sort((a, b) => rank(b) - rank(a));
    // After the search, as at the table (the probabilities are a sampled, cached estimate).
    result.players = readHands(view, tracker, toSeat);
    return result;
}

/** What the analyzed seat can read about each other seat. @private */
function readHands(view, tracker, toSeat) {
    const players = [];
    for (let l = 1; l < 4; l++) {
        const facts = tracker.getKnownFacts(l);
        players.push({
            seat: toSeat(l),
            tiles: facts.tileCount,
            lacks: [...facts.deadSuits].sort((a, b) => a - b),
            likely: facts.tileCount > 0
                ? view.getMostLikely(l, LIKELY_TILES).map(e => ({ tile: e.key, probability: e.probability }))
                : [],
        });
    }
    return players.sort((a, b) => a.seat - b.seat);
}
