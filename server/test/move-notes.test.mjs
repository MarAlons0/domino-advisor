// Genín's move notes ("Partner support", "La salida (doble 4)") are saved with each
// play as a phrase too (docs/js/i18n/phrase.js), so the Debrief shows them in the
// language picked when it's opened, not the one in use when the move was made.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SmartAI } from '../../docs/js/ai/SmartAI.js';
import { HandTracker } from '../../docs/js/ai/HandTracker.js';
import { PlayerView } from '../../docs/js/ai/PlayerView.js';
import { Game } from '../../docs/js/engine/Game.js';
import { i18n } from '../../docs/js/i18n/i18n.js';
import { translations } from '../../docs/js/i18n/translations.js';
import { phrase, say } from '../../docs/js/i18n/phrase.js';

test('a phrase reads in the language of the moment; plain text passes through', () => {
    const was = i18n.currentLanguage;
    try {
        const p = phrase('brief.salidaDouble', 4);
        i18n.currentLanguage = 'en';
        assert.equal(say(p), translations.en['brief.salidaDouble'].replace('{0}', 4));
        i18n.currentLanguage = 'es';
        assert.equal(say(p), translations.es['brief.salidaDouble'].replace('{0}', 4));
        assert.equal(say(phrase('debrief.geninAgrees', phrase('brief.partnerSupport'))),
            translations.es['debrief.geninAgrees'].replace('{0}', translations.es['brief.partnerSupport']));
        assert.equal(say('Only legal move'), 'Only legal move');
        assert.equal(say(null), null);
        // Saved and read back (a multiplayer record, a stored match), it still works.
        assert.equal(say(JSON.parse(JSON.stringify(p))), say(p));
    } finally {
        i18n.currentLanguage = was;
    }
});

/** Plays a hand AI against AI, wired like main.js: seat 0 gets Genín's advice. */
function playHands(hands, level) {
    const ai = new SmartAI();
    const tracker = new HandTracker();
    ai.setHandTracker(tracker);
    const views = [0, 1, 2, 3].map(i => new PlayerView(i, tracker));
    ai.setPlayerViews(views);
    for (let seat = 0; seat < 4; seat++) ai.setDifficulty(seat, level);
    const game = new Game();
    const newHand = () => {
        const s = game.getState();
        ai.resetForNewHand(); tracker.initHand(s.hands[0]);
        views.forEach((v, i) => { v.resetAffinities(); v.initOwnHand(s.hands[i]); });
    };
    game.onPlay = ({ player, tile, end, openEndsBefore }) => {
        const l = openEndsBefore?.left ?? null, r = openEndsBefore?.right ?? null;
        ai.recordPlay(player, tile, end, l, r); tracker.recordPlay(player, tile);
        for (const v of views) v.recordPlayObservation(player, tile, end, l, r);
    };
    game.onPass = ({ player }) => {
        const { leftEnd, rightEnd } = game.getState().chain;
        ai.recordPass(player, leftEnd, rightEnd); tracker.recordPass(player, leftEnd, rightEnd);
    };
    const plays = [];
    game.onHandEnd = () => plays.push(...game.getMatchHistory().currentHand.plays);
    game.newMatch(); newHand();
    let played = 0;
    for (let step = 0; step < 400 && played < hands; step++) {
        const s = game.getState();
        if (s.gamePhase === 'handOver') { played++; if (played < hands) { game.newHand(); newHand(); } continue; }
        if (s.gamePhase !== 'playing') break;
        const move = ai.chooseMove(s, s.currentPlayer);
        if (!move) { game.pass(); continue; }
        if (s.currentPlayer === 0) {
            const analysis = ai.analyzeHumanTurn(s, 0, move);
            game.playTurn(move.tile, move.end, { aiRecommendation: analysis?.recommendation ?? null, turnAnalysis: analysis });
        } else {
            game.playTurn(move.tile, move.end, { reasoning: move.reasoning, reasoningI18n: move.reasoningI18n });
        }
    }
    return plays;
}

for (const level of ['master', 'beginner']) {
    test(`every saved note (${level}) is a phrase that matches its text, and reads in Spanish too`, { timeout: 120000 }, () => {
        const was = i18n.currentLanguage;
        i18n.currentLanguage = 'en';
        try {
            const plays = playHands(2, level);
            const notes = [];
            for (const p of plays) {
                if (p.tile && p.actualReasoning) notes.push([p.actualReasoning, p.actualReasoningI18n]);
                if (p.aiRecommendation?.reasoning) notes.push([p.aiRecommendation.reasoning, p.aiRecommendation.reasoningI18n]);
            }
            assert.ok(notes.length > 10, `${notes.length} notes`);
            for (const [text, saved] of notes) {
                assert.ok(saved?.i18n, `"${text}" was saved with its key`);
                assert.equal(say(saved), text, `${saved.i18n} reads as it did`);
            }
            i18n.currentLanguage = 'es';
            for (const [, saved] of notes) {
                assert.ok(translations.es[saved.i18n], `es: ${saved.i18n}`);
                assert.ok(!/\{\d\}/.test(say(saved)), `es: ${saved.i18n} has all its values`);
            }
        } finally {
            i18n.currentLanguage = was;
        }
    });
}
