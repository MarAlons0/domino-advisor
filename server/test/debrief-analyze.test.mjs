// Debrief → Analyze (docs/POSITION_ANALYZER.md phase 2).
//  1. Every tile played in a real match opens in the analyzer from the seat that
//     played it: the position replays without an error, it's that seat's turn,
//     its tiles are the ones it held then, and the move it played is listed.
//  2. A seat's dealt hand is rebuilt from its plays and the hands shown at the end
//     when the deal wasn't kept (Play with friends), and matches the deal.
//  3. The page: the window's elements, and every analyzer text in both languages.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

const { analyzePosition } = await import('../../docs/js/coach/PositionAnalyzer.js');
const { positionBefore, dealtHand } = await import('../../docs/js/coach/DebriefPosition.js');
const { SmartAI } = await import('../../docs/js/ai/SmartAI.js');
const { HandTracker } = await import('../../docs/js/ai/HandTracker.js');
const { PlayerView } = await import('../../docs/js/ai/PlayerView.js');
const { Game } = await import('../../docs/js/engine/Game.js');
const { translations } = await import('../../docs/js/i18n/translations.js');

const realRandom = Math.random;
const seeded = (a) => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

/** A match of Master AIs, as the harness plays it; returns its MatchHistory. */
function playMatch(seed, maxHands) {
    Math.random = seeded(seed);
    try {
        const game = new Game();
        const ai = new SmartAI();
        ai.ismctsIterations = 200; // the play itself doesn't matter here
        const ht = new HandTracker(); ai.setHandTracker(ht);
        const views = [0, 1, 2, 3].map(i => new PlayerView(i, ht)); ai.setPlayerViews(views);
        game.onPlay = (d) => {
            const l = d.openEndsBefore?.left ?? null, r = d.openEndsBefore?.right ?? null;
            ai.recordPlay(d.player, d.tile, d.end, l, r); ht.recordPlay(d.player, d.tile);
            for (const v of views) v.recordPlayObservation(d.player, d.tile, d.end, l, r);
        };
        game.onPass = (d) => { const s = game.getState(); ai.recordPass(d.player, s.chain.leftEnd, s.chain.rightEnd); ht.recordPass(d.player, s.chain.leftEnd, s.chain.rightEnd); };
        const newHand = () => { const s = game.getState(); ai.resetForNewHand(); ht.initHand(s.hands[0]); views.forEach((v, i) => { v.resetAffinities(); v.initOwnHand(s.hands[i]); }); };
        game.newMatch(); newHand();
        let hands = 1;
        for (let tick = 0; tick < 5000; tick++) {
            const s = game.getState();
            if (s.gamePhase === 'handOver') { if (++hands > maxHands) break; game.newHand(); newHand(); continue; }
            if (s.gamePhase !== 'playing') break;
            const mv = ai.chooseMove(s, s.currentPlayer);
            if (mv) game.playTurn(mv.tile, mv.end, {}); else game.pass();
        }
        return game.getMatchHistory();
    } finally {
        Math.random = realRandom;
    }
}

test('every tile played in a match opens in the analyzer from the seat that played it', { timeout: 600000 }, () => {
    const history = playMatch(4242, 3);
    let analyzed = 0, passes = 0;
    for (const hand of history.hands) {
        hand.plays.forEach((play, i) => {
            const req = positionBefore(hand, i);
            if (!play.tile) { assert.equal(req, null, 'a pass is not analyzed'); passes++; return; }
            assert.ok(req, `hand ${hand.handNumber} play ${i}`);
            assert.equal(req.position.seat, play.player);
            assert.equal(req.position.moves.length, i);
            assert.equal(req.position.isFirstHand, hand.handNumber === 1);
            const r = analyzePosition(req.position, { iterations: 2000 });
            // What the seat held just then: dealt minus what it had played.
            const playedBefore = hand.plays.slice(0, i).filter(p => p.player === play.player && p.tile).map(p => p.tile.toKey());
            assert.deepEqual([...r.hand].sort(), req.position.hand.filter(k => !playedBefore.includes(k)).sort());
            const listed = r.moves.find(m => m.tile === req.played.tile && (m.end ?? null) === (req.played.end ?? null));
            assert.ok(listed, `the played move is listed: hand ${hand.handNumber} play ${i}`);
            assert.equal(r.board.leftEnd, play.stateSnapshot.chainSize ? play.stateSnapshot.leftEnd : null);
            analyzed++;
        });
    }
    console.log(`  ${analyzed} plays analyzed, ${passes} passes skipped, over ${history.hands.length} hands`);
    assert.ok(analyzed > 40);
});

test('a dealt hand is rebuilt from the plays and the hands shown at the end', () => {
    const history = playMatch(99, 2);
    for (const hand of history.hands.filter(h => h.result)) {
        for (let seat = 0; seat < 4; seat++) {
            const kept = hand.startingHands[seat];
            const rebuilt = dealtHand({ ...hand, startingHands: null }, seat);
            assert.deepEqual([...rebuilt].sort(), [...kept].sort(), `hand ${hand.handNumber} seat ${seat}`);
        }
    }
    // An unfinished hand without the deal can't be analyzed.
    const open = { ...history.hands[0], startingHands: null, result: null };
    assert.equal(dealtHand(open, 1), null);
    assert.equal(positionBefore(open, 1), null);
});

test('the analyzer window is on the page and its texts are in both languages', () => {
    const html = readFileSync(new URL('../../docs/index.html', import.meta.url), 'utf8');
    for (const id of ['analyzer-modal', 'analyzer-overlay', 'analyzer-body', 'analyzer-sub', 'analyzer-close', 'analyzer-title']) {
        assert.ok(html.includes(`id="${id}"`), id);
    }
    const ui = readFileSync(new URL('../../docs/js/ui/AnalyzerUI.js', import.meta.url), 'utf8')
        + readFileSync(new URL('../../docs/js/ui/DebriefUI.js', import.meta.url), 'utf8');
    const used = new Set([...ui.matchAll(/'(analyzer\.[A-Za-z0-9]+)'/g)].map(m => m[1]));
    used.add('analyzer.title');
    assert.ok(used.size >= 20);
    for (const lang of ['en', 'es']) {
        for (const k of used) assert.ok(translations[lang][k], `${lang} ${k}`);
    }
    // Every grade the analyzer can show has its label.
    for (const g of ['optimal', 'good', 'questionable', 'mistake']) assert.ok(translations.es[`debrief.stat.${g}`]);
});
