// Position analyzer (docs/POSITION_ANALYZER.md, coach/PositionAnalyzer.js).
//  1. Same answer as the Debrief: at each of your decisions in seeded self-play,
//     the analyzer — fed only your dealt hand and the moves so far — picks the
//     move Genín's grading search picks at the table, with the same win rates, and
//     gives your play the grade the Debrief gives it (same random seed).
//  2. Any seat: analyzing seat s equals analyzing the same hand relabeled so s
//     is seat 0 (the rotation keeps teams, scores and what each seat knows).
//  3. Move lists that can't happen are refused, with a code and the move's index.
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

const { analyzePosition, PositionError } = await import('../../docs/js/coach/PositionAnalyzer.js');
const { SmartAI } = await import('../../docs/js/ai/SmartAI.js');
const { HandTracker } = await import('../../docs/js/ai/HandTracker.js');
const { PlayerView } = await import('../../docs/js/ai/PlayerView.js');
const { Game } = await import('../../docs/js/engine/Game.js');
const { Rules } = await import('../../docs/js/engine/Rules.js');
const { gradePlay } = await import('../../docs/js/models/MatchHistory.js');

const MATCHES = Number(process.env.POSITION_MATCHES || 1);
const HANDS_PER_MATCH = Number(process.env.POSITION_HANDS || 3);
const ITER = 2000; // the table's grading budget, so the two searches are the same search
const realRandom = Math.random;
const pickRandom = ((r) => () => r())(((a) => () => { a = (a * 16807) % 2147483647; return a / 2147483647; })(Number(process.env.POSITION_SEED || 12345)));
const seeded = (a) => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const withSeed = (seed, fn) => { Math.random = seeded(seed); try { return fn(); } finally { Math.random = realRandom; } };
const key = (t) => t.toKey();
const side = (m) => (m.end ?? null);

/** A single-player table wired as main.js: you at seat 0, Master everywhere. */
function makeTable() {
    const game = new Game();
    const ai = new SmartAI();
    const ht = new HandTracker();
    ai.setHandTracker(ht);
    const views = [0, 1, 2, 3].map(i => new PlayerView(i, ht));
    ai.setPlayerViews(views);
    for (const v of views) v.setHumanSeats([0]);
    let moves = [];
    game.onPlay = (d) => {
        const l = d.openEndsBefore?.left ?? null, r = d.openEndsBefore?.right ?? null;
        ai.recordPlay(d.player, d.tile, d.end, l, r); ht.recordPlay(d.player, d.tile);
        for (const v of views) v.recordPlayObservation(d.player, d.tile, d.end, l, r);
        moves.push([d.player, key(d.tile), l == null ? null : (d.end === 'left' ? 'L' : 'R'), l, r]);
    };
    game.onPass = (d) => {
        const s = game.getState();
        ai.recordPass(d.player, s.chain.leftEnd, s.chain.rightEnd); ht.recordPass(d.player, s.chain.leftEnd, s.chain.rightEnd);
        moves.push([d.player, null, null, s.chain.leftEnd, s.chain.rightEnd]);
    };
    let dealt = null, scores = null;
    const newHand = () => {
        const s = game.getState();
        ai.resetForNewHand(); ht.initHand(s.hands[0]);
        views.forEach((v, i) => { v.resetAffinities(); v.initOwnHand(s.hands[i]); });
        dealt = s.hands.map(h => h.getTiles().map(key));
        scores = [...s.scores.match];
        moves = [];
    };
    return { game, ai, views, newHand, get moves() { return moves; }, get dealt() { return dealt; }, get scores() { return scores; } };
}

/** The same position with seat s relabeled as seat 0. */
function relabel(pos) {
    const s = pos.seat, r = (x) => (x - s + 4) % 4;
    return {
        ...pos, seat: 0,
        moves: pos.moves.map(([p, ...rest]) => [r(p), ...rest]),
        matchScores: s % 2 ? [pos.matchScores[1], pos.matchScores[0]] : pos.matchScores,
        humanSeats: pos.humanSeats.map(r),
    };
}
const strip = (a) => JSON.stringify({ pick: a.pick, moves: a.moves, hand: a.hand, mustPass: a.mustPass,
    lacks: a.players.map(p => [(p.seat - a.seat + 4) % 4, p.tiles, p.lacks, p.likely]).sort((x, y) => x[0] - y[0]) });

test('the analyzer gives the answer and the grade the Debrief gives; any seat analyzes alike', { timeout: 900000 }, () => {
    let parity = 0, graded = 0, rotations = 0, seed = 1000;
    const grades = {};
    for (let m = 0; m < MATCHES; m++) {
        const T = withSeed(77 + m, () => makeTable());
        const { game, ai } = T;
        withSeed(500 + m, () => game.newMatch());
        T.newHand();
        let hands = 1;
        while (true) {
            const s = game.getState();
            if (s.gamePhase === 'handOver') {
                if (++hands > HANDS_PER_MATCH) break;
                withSeed(600 + hands, () => game.newHand());
                T.newHand();
                continue;
            }
            if (s.gamePhase !== 'playing') break;
            const p = s.currentPlayer;
            const valid = Rules.getValidMoves(s.hands[p], s.chain, s.isFirstHand && s.chain.isEmpty());
            const pos = { seat: p, hand: T.dealt[p], moves: T.moves.map(x => [...x]), matchScores: T.scores,
                isFirstHand: s.isFirstHand, humanSeats: [0] };

            if (p === 0 && valid.length >= 2) {
                // Your play: any legal move (so every grade shows up), graded at the table…
                const played = valid[Math.floor(pickRandom() * valid.length)];
                const k = ++seed;
                // Genín's tile probabilities are a sampled estimate cached per position; the
                // analyzer starts without one, so the table's must too for the same draws.
                T.views[0]._mcGeneration = -1;
                const ref = withSeed(k, () => ai.analyzeHumanTurn(s, 0, played, null));
                const grade = gradePlay({ tile: played.tile, end: played.end, aiRecommendation: ref.recommendation, turnAnalysis: ref });
                // …and by the analyzer, from your hand and the moves alone.
                const a = withSeed(k, () => analyzePosition(pos, { iterations: ITER }));
                const at = `match ${m} move ${T.moves.length}`;
                assert.equal(a.pick.tile, key(ref.recommendation.tile), `pick tile, ${at}`);
                if (!s.chain.isEmpty()) assert.equal(a.pick.end, ref.recommendation.end, `pick end, ${at}`);
                const mine = a.moves.find(x => x.tile === key(played.tile) && (s.chain.isEmpty() || x.end === played.end));
                assert.ok(mine, `played move listed, ${at}`);
                assert.equal(mine.grade, grade, `grade, ${at}`);
                if (ref.recWinRate != null) {
                    assert.equal(a.moves.find(x => x.grade === 'optimal').winRate, ref.recWinRate, `pick win rate, ${at}`);
                    assert.equal(mine.winRate, ref.playedWinRate, `played win rate, ${at}`);
                    graded++;
                }
                grades[grade] = (grades[grade] || 0) + 1;
                parity++;
                game.playTurn(played.tile, played.end, {});
                continue;
            }
            if (p !== 0 && valid.length >= 2 && rotations < 12 * MATCHES) {
                const k = ++seed;
                const a = withSeed(k, () => analyzePosition(pos, { iterations: ITER }));
                const b = withSeed(k, () => analyzePosition(relabel(pos), { iterations: ITER }));
                assert.equal(strip(a), strip(b), `seat ${p} vs relabeled, move ${T.moves.length}`);
                rotations++;
            }
            const mv = withSeed(++seed, () => ai.chooseMove(s, p));
            if (mv) game.playTurn(mv.tile, mv.end, {}); else game.pass();
        }
    }
    console.log(`  ${parity} of your decisions matched the Debrief (${graded} with win rates; grades ${JSON.stringify(grades)}); ${rotations} other-seat positions matched relabeled`);
    assert.ok(parity >= 5 && rotations >= 5);
});

const HAND = ['6-5', '5-5', '5-2', '4-1', '3-0', '2-2', '1-0'];
const OPEN = [[0, '6-6', null], [1, '6-3', 'R'], [2, '6-5', 'L'], [3, null, null], [0, '5-4', 'L'], [1, '3-1', 'R']];

test('a position from the Export my games format: board, turn and what each seat lacks', () => {
    const a = analyzePosition({ seat: 2, hand: HAND, moves: OPEN.map(m => [...m, 9, 9]), isFirstHand: true }, { iterations: ITER });
    assert.deepEqual([a.board.leftEnd, a.board.rightEnd], [4, 1]);
    assert.deepEqual(a.hand.sort(), ['1-0', '2-2', '3-0', '4-1', '5-2', '5-5']);
    assert.deepEqual(a.players.map(p => [p.seat, p.tiles, p.lacks]), [[0, 5, []], [1, 5, []], [3, 7, [3, 5]]]);
    // Every legal move is listed once, Genín's pick first, and nothing it can't play.
    assert.equal(a.moves[0].grade, 'optimal');
    assert.deepEqual(a.moves.map(m => `${m.tile}|${m.end}`).sort(), ['1-0|right', '4-1|left', '4-1|right']);
    assert.ok(a.moves.every(m => m.reasoning && m.reasoningI18n?.i18n));
    // Seat 3 can't hold a 5 or a 3 after passing on them.
    assert.ok(a.players.find(p => p.seat === 3).likely.every(l => !/[35]/.test(l.tile)));
});

test('your salida, a forced move and a pass', () => {
    const salida = analyzePosition({ seat: 1, hand: HAND, moves: [] }, { iterations: ITER });
    assert.equal(salida.board.leftEnd, null);
    assert.equal(salida.moves.length, 7);
    assert.ok(salida.moves.every(m => m.end === null));
    const first = analyzePosition({ seat: 0, hand: ['6-6', ...HAND.slice(1)], moves: [], isFirstHand: true }, { iterations: ITER });
    assert.equal(first.forced, true);
    assert.deepEqual(first.moves.map(m => m.tile), ['6-6']);
    // Ends 4 and 3: nothing in this hand fits.
    const pass = analyzePosition({ seat: 0, hand: ['6-6', '6-5', '6-2', '5-5', '2-2', '1-1', '0-0'], moves: [[1, '4-3', null], [2, null, null], [3, null, null]] }, { iterations: ITER });
    assert.equal(pass.mustPass, true);
    assert.deepEqual(pass.moves, []);
    assert.deepEqual(pass.players.filter(p => p.lacks.length).map(p => [p.seat, p.lacks]), [[2, [3, 4]], [3, [3, 4]]]);
});

test('move lists that cannot happen are refused, with the reason and the move', () => {
    const bad = [
        [{ seat: 0, hand: HAND.slice(1) }, 'hand-size', null],
        [{ seat: 0, hand: [...HAND.slice(1), '2-5'] }, 'hand-duplicate', null],
        [{ seat: 4, hand: HAND }, 'bad-seat', null],
        [{ seat: 0, hand: HAND, moves: [[1, '7-1', null]] }, 'bad-tile', 0],
        [{ seat: 0, hand: HAND, moves: [[1, '6-6', null], [3, '6-4', 'L']] }, 'out-of-turn', 1],
        [{ seat: 0, hand: HAND, moves: [[1, '6-6', null], [2, '4-4', 'L']] }, 'does-not-fit', 1],
        [{ seat: 0, hand: HAND, moves: [[1, '6-6', null], [2, '6-6', 'L']] }, 'tile-played', 1],
        [{ seat: 0, hand: HAND, moves: [[1, '6-6', null], [2, '6-5', 'L']] }, 'tile-is-yours', 1],
        [{ seat: 1, hand: HAND, moves: [[0, '6-6', null], [1, '6-4', 'L']] }, 'not-in-hand', 1],
        [{ seat: 1, hand: HAND, moves: [[0, '6-6', null], [1, null, null]] }, 'illegal-pass', 1],
        [{ seat: 0, hand: HAND, moves: [[1, null, null]] }, 'pass-on-salida', 0],
        [{ seat: 0, hand: HAND, moves: [[1, '4-3', null], [2, null, null], [3, null, null], [0, null, null], [1, '4-4', 'L'], [2, '3-3', 'R']] }, 'illegal-pass', 3],
        [{ seat: 2, hand: HAND, moves: [[0, '4-3', null], [1, null, null], [2, null, null]] }, 'illegal-pass', 2],
        [{ seat: 2, hand: HAND, moves: [[3, '4-3', null], [0, null, null], [1, '4-4', 'R'], [2, '4-1', 'R'], [3, '3-3', 'L'], [0, '3-1', 'R']] }, 'contradicts-pass', 5],
        [{ seat: 0, hand: HAND, moves: [[1, '4-3', null], [2, '6-2', null]] }, 'does-not-fit', 1],
        [{ seat: 0, hand: HAND, moves: [[1, '4-3', null], [2, '4-4', 'X']] }, 'bad-side', 1],
        [{ seat: 3, hand: HAND, moves: [[0, '6-1', null], [1, '6-2', 'R'], [2, '2-1', null]] }, 'which-end', 2],
        [{ seat: 0, hand: HAND, moves: [[1, '4-4', null]], isFirstHand: true }, 'first-salida-66', 0],
        [{ seat: 1, hand: HAND, moves: [], isFirstHand: true }, 'first-salida-66', null],
        [{ seat: 0, hand: HAND, moves: [[1, '4-3', null]] }, 'not-your-turn', null],
        [{ seat: 2, hand: HAND, moves: [[3, '4-3', null], [0, null, null], [1, null, null], [2, null, null], [3, null, null]] }, 'illegal-pass', 3],
    ];
    for (const [pos, code, index] of bad) {
        assert.throws(() => analyzePosition(pos, { iterations: ITER }),
            (e) => e instanceof PositionError && e.code === code && e.index === index,
            `${code} @ ${index}: ${JSON.stringify(pos.moves ?? pos.hand)}`);
    }
});

test('a hand that is already over is refused', () => {
    // No 6 in this hand: after the [6|6] everyone passes, and four passes block the hand.
    const hand = ['5-5', '5-4', '4-4', '3-3', '2-2', '1-1', '0-0'];
    const blocked = [[1, '6-6', null], [2, null, null], [3, null, null], [0, null, null], [1, null, null]];
    const refused = (moves, index) => assert.throws(() => analyzePosition({ seat: 2, hand, moves }, { iterations: ITER }),
        (e) => e instanceof PositionError && e.code === 'hand-over' && e.index === index);
    refused(blocked, null);
    refused([...blocked, [2, '5-5', 'L']], 5);
});
