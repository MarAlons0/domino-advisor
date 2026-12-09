// Human play data (docs/HUMAN_DATA.md, tools/human-data/): Export my games files
// → one row per decision of the person, replayed with the app's engine.
// The games here are seeded self-play written in the export format, so no real
// player's data is in the repo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';

globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

const { Game } = await import('../../docs/js/engine/Game.js');
const { SmartAI } = await import('../../docs/js/ai/SmartAI.js');
const { HandTracker } = await import('../../docs/js/ai/HandTracker.js');
const { PlayerView } = await import('../../docs/js/ai/PlayerView.js');
const { Rules } = await import('../../docs/js/engine/Rules.js');
const { serializeMatch } = await import('../../docs/js/stats/GameLogStore.js');
const { listFiles, loadMatches, decisionsFromMatch, habitStrength, summarize, matchId } = await import('../../tools/human-data/lib.js');

const realRandom = Math.random;
const seeded = (a) => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

/** A seeded match of HANDS hands in the export format: seat 0 plays a random legal move,
 *  with Genín's pick recorded and graded as at the table. */
function playMatch(seed, HANDS = 3) {
    Math.random = seeded(seed);
    try {
        const game = new Game();
        const ai = new SmartAI();
        const ht = new HandTracker();
        ai.setHandTracker(ht);
        const views = [0, 1, 2, 3].map(i => new PlayerView(i, ht));
        ai.setPlayerViews(views);
        for (let p = 0; p < 4; p++) ai.setDifficulty(p, 'experienced'); // fast; the format is what's tested
        for (const v of views) v.setHumanSeats([0]);
        game.onPlay = (d) => {
            const l = d.openEndsBefore?.left ?? null, r = d.openEndsBefore?.right ?? null;
            ai.recordPlay(d.player, d.tile, d.end, l, r); ht.recordPlay(d.player, d.tile);
            for (const v of views) v.recordPlayObservation(d.player, d.tile, d.end, l, r);
        };
        game.onPass = (d) => {
            const s = game.getState();
            ai.recordPass(d.player, s.chain.leftEnd, s.chain.rightEnd); ht.recordPass(d.player, s.chain.leftEnd, s.chain.rightEnd);
        };
        const newHand = () => {
            const s = game.getState();
            ai.resetForNewHand(); ht.initHand(s.hands[0]);
            views.forEach((v, i) => { v.resetAffinities(); v.initOwnHand(s.hands[i]); });
        };
        game.newMatch(); newHand();
        let hands = 1;
        for (let guard = 0; guard < 2000; guard++) {
            const s = game.getState();
            if (s.gamePhase === 'handOver') {
                if (++hands > HANDS) break;
                game.newHand(); newHand();
                continue;
            }
            if (s.gamePhase !== 'playing') break;
            const p = s.currentPlayer;
            const valid = Rules.getValidMoves(s.hands[p], s.chain, s.isFirstHand && s.chain.isEmpty());
            if (!valid.length) { game.pass(); continue; }
            if (p === 0) {
                const rec = ai.chooseMove(s, 0);
                const mv = valid[Math.floor(Math.random() * valid.length)];
                game.playTurn(mv.tile, mv.end, { aiRecommendation: { tile: rec.tile, end: rec.end, score: rec.score?.total ?? 0 } });
                continue;
            }
            const mv = ai.chooseMove(s, p);
            game.playTurn(mv.tile, mv.end, {});
        }
        const sc = game.getState().scores.match;
        return serializeMatch(game.getMatchHistory(), {
            levels: ['human', 'master', 'master', 'master'], finalScore: [...sc], winner: sc[0] >= sc[1] ? 0 : 1,
            target: 100, version: '9.9.9', date: new Date(Date.UTC(2026, 0, 1, 0, 0, seed)),
        });
    } finally {
        Math.random = realRandom;
    }
}

const asExport = (matches) => ({ app: '7 Fichas', kind: 'game-logs', format: 1, exportedAt: '2026-01-02T00:00:00.000Z', version: '9.9.9',
    moveFields: ['seat', 'tile', 'end', 'leftEnd', 'rightEnd', 'coach'], matches });

const A = playMatch(11), B = playMatch(12), C = playMatch(13);

function folder() {
    const dir = mkdtempSync(join(tmpdir(), 'human-data-'));
    mkdirSync(join(dir, 'mario')); mkdirSync(join(dir, 'friends'));
    writeFileSync(join(dir, 'mario', 'a.json'), JSON.stringify(asExport([A, B])));
    writeFileSync(join(dir, 'mario', 'b.json'), JSON.stringify(asExport([B])));          // B again: counted once
    writeFileSync(join(dir, 'friends', 'friend-01.json'), JSON.stringify(asExport([C])));
    writeFileSync(join(dir, 'friends', 'notes.json'), '{}');                              // not friend-NN: ignored
    return dir;
}

test('files by person, a match in two files counted once, the same match for two people refused', () => {
    const dir = folder();
    try {
        const files = listFiles(dir);
        assert.deepEqual(files.map(f => f.person), ['mario', 'mario', 'friend-01']);
        const { matches, duplicates } = loadMatches(files);
        assert.equal(duplicates, 1);
        assert.deepEqual(matches.map(m => m.person).sort(), ['friend-01', 'mario', 'mario']);
        writeFileSync(join(dir, 'friends', 'friend-02.json'), JSON.stringify(asExport([A])));
        assert.throws(() => loadMatches(listFiles(dir)), /is in a\.json \(mario\) and friend-02\.json/);
    } finally { rmSync(dir, { recursive: true }); }
});

test('one row per decision of the person, matching the export move for move', () => {
    for (const match of [A, B, C]) {
        const { rows, problems } = decisionsFromMatch({ id: matchId(match), person: 'mario', file: 'x.json', match });
        assert.deepEqual(problems, []);
        let k = 0;
        for (const hand of match.hands) {
            const mine = hand.moves.map((m, i) => [m, i]).filter(([m]) => m[0] === 0 && m[1] != null);
            const played = [];
            for (const [m, i] of mine) {
                const r = rows[k++];
                const at = `hand ${hand.n} move ${i}`;
                assert.equal(r.hand, hand.n, at); assert.equal(r.move, i, at);
                // The board and the person's tiles at that turn.
                assert.deepEqual(r.ends, m[3] == null ? null : [m[3], m[4]], at);
                assert.deepEqual([...r.tiles].sort(), hand.start[0].filter(t => !played.includes(t)).sort(), at);
                assert.equal(r.counts[0], r.tiles.length, at);
                // The move made and Genín's pick are legal moves; forced means only one.
                const has = (mv) => r.legal.some(l => l.tile === mv.tile && (l.end === mv.end || r.ends?.[0] === r.ends?.[1]));
                assert.equal(r.played.tile, m[1], at); assert.ok(has(r.played), at);
                if (r.genin) assert.ok(has(r.genin), at);
                assert.equal(r.forced, r.legal.length === 1, at);
                assert.equal(r.grade, m[5]?.grade ?? null, at);
                assert.equal(r.salida, m[3] == null, at);
                // Habits: heavyFirst is the heaviest tile, doublesEarly a double.
                const max = Math.max(...r.legal.map(l => l.pips));
                const pipsOf = (t) => t.split('-').map(Number).reduce((a, b) => a + b);
                if (r.habits.heavyFirst) assert.equal(r.habits.heavyFirst.x, pipsOf(r.played.tile) === max, at);
                if (r.habits.doublesEarly) assert.equal(r.habits.doublesEarly.x, r.played.tile[0] === r.played.tile[2], at);
                // The outcome is the hand's, for the person's team.
                assert.equal(r.outcome.won, hand.result.winner === 0 ? true : hand.result.winner === 1 ? false : null, at);
                played.push(m[1]);
            }
        }
        assert.equal(k, rows.length);
        assert.ok(rows.some(r => !r.forced) && rows.some(r => r.genin));
    }
});

test('habit strength from the rates: more than Genín → positive, less → negative', () => {
    assert.ok(Math.abs(habitStrength(0.8, 0.5) - 0.6) < 1e-12);
    assert.ok(Math.abs(habitStrength(0.25, 0.5) + 0.5) < 1e-12);
    assert.equal(habitStrength(0.5, 0.5), 0);
    assert.equal(habitStrength(1, 1), 0);
    assert.equal(habitStrength(0, 0), 0);
});

test('summary: decisions by person, habit rates with intervals, the same numbers every run', () => {
    const rows = [A, B, C].flatMap((m, i) => decisionsFromMatch({ id: matchId(m), person: i === 2 ? 'friend-01' : 'mario', file: 'x', match: m }).rows);
    const s1 = summarize(rows, { sims: 200 }), s2 = summarize(rows, { sims: 200 });
    assert.deepEqual(s1, s2);
    assert.equal(s1.decisions, rows.filter(r => !r.forced).length);
    assert.deepEqual(Object.keys(s1.byPerson), ['friend-01', 'mario']);
    const h = s1.habits.heavyFirst;
    assert.ok(h.n > 0 && h.pxLo <= h.px && h.px <= h.pxHi);
});

test('build.js writes the dataset and the report from a data folder', () => {
    const dir = folder();
    try {
        const out = execFileSync(process.execPath, [new URL('../../tools/human-data/build.js', import.meta.url).pathname, dir, '--sims', '100'], { encoding: 'utf8' });
        assert.match(out, /3 file\(s\), 3 matches \(1 duplicate\(s\) skipped\), 3 against 3 Master used/);
        assert.match(out, /By person/); assert.match(out, /heavyFirst/);
        const lines = readFileSync(join(dir, 'derived', 'decisions.jsonl'), 'utf8').trim().split('\n');
        const summary = JSON.parse(readFileSync(join(dir, 'derived', 'summary.json'), 'utf8'));
        assert.equal(lines.length, summary.rows);
        assert.equal(JSON.parse(lines[0]).v, 1);
        assert.deepEqual(summary.problems, []);
    } finally { rmSync(dir, { recursive: true }); }
});
