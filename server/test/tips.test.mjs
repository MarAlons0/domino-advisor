// Step-by-step tips (docs/js/ui/TipsUI.js): who starts with tips on, and which
// tip shows. The drawing and the page checks are tried in the browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TIPS, initialTipsState, chooseTip } from '../../docs/js/ui/TipsUI.js';
import { translations } from '../../docs/js/i18n/translations.js';

test('a new player starts with tips on; a device that has played starts with them off', () => {
    assert.deepEqual(initialTipsState(null, undefined), { enabled: true, done: {} });
    assert.deepEqual(initialTipsState(null, { matches: { played: 0 }, hands: { played: 0 } }), { enabled: true, done: {} });
    assert.equal(initialTipsState(null, { matches: { played: 0 }, hands: { played: 3 } }).enabled, false);
    assert.equal(initialTipsState(null, { matches: { played: 2 }, hands: { played: 9 } }).enabled, false);
});

test('a saved choice wins over the stats', () => {
    assert.deepEqual(initialTipsState({ enabled: true, done: { 'turn.play': true } }, { matches: { played: 50 } }),
        { enabled: true, done: { 'turn.play': true } });
    assert.equal(initialTipsState({ enabled: false }, null).enabled, false);
});

test('the first ready tip of the window in front shows; learned ones and their followers wait', () => {
    const all = () => true;
    const ids = (screen, done, ready = all) => chooseTip(TIPS, screen, done, ready)?.id ?? null;
    assert.equal(ids('table', {}), 'table.newGame');
    assert.equal(ids('table', { 'table.newGame': true }), 'turn.play');
    // Genín's tip comes only once playing a tile is learned.
    assert.equal(ids('table', { 'table.newGame': true }, (t) => t.id !== 'turn.play' && t.id !== 'turn.pass'), null);
    assert.equal(ids('table', { 'table.newGame': true, 'turn.play': true }, (t) => t.id !== 'turn.pass'), 'turn.genin');
    // Then where Help is: the ? at the top, before Quiz Me.
    assert.equal(ids('table', { 'table.newGame': true, 'turn.play': true, 'turn.genin': true }, (t) => t.id !== 'turn.pass'), 'table.help');
    // …then the memory aids switch, then Quiz Me.
    assert.equal(ids('table', { 'table.newGame': true, 'turn.play': true, 'turn.genin': true, 'table.help': true },
        (t) => t.id === 'table.aids' || t.id === 'table.quiz'), 'table.aids');
    assert.equal(ids('table', { 'table.newGame': true, 'turn.play': true, 'turn.genin': true, 'table.help': true },
        (t) => t.id === 'table.quiz'), null);
    assert.equal(ids('table', { 'table.newGame': true, 'turn.play': true, 'turn.genin': true, 'table.help': true, 'table.aids': true },
        (t) => t.id === 'table.quiz'), 'table.quiz');
    assert.equal(ids('handEnd', {}), 'hand.why');
    assert.equal(ids('handEnd', {}, (t) => t.id !== 'hand.why'), 'window.help');
    assert.equal(ids('handEnd', { 'window.help': true }, (t) => t.id !== 'hand.why'), 'hand.continue');
    // The window ? tip shows once: on the debrief if it wasn't met on a hand-end card, never again once learned.
    assert.equal(ids('debrief', { 'debrief.tabs': true }), 'window.help');
    assert.equal(ids('matchEnd', {}), 'match.review');
    assert.equal(ids('friends', { 'friends.entry': true }), 'friends.invite');
    assert.equal(ids(null, {}), null);
    assert.equal(ids('debrief', { 'debrief.tabs': true, 'window.help': true }), null);
});

test('every tip has its text in English and Spanish, and steps count from 1 on each window', () => {
    for (const tip of TIPS) {
        for (const lang of ['en', 'es']) assert.ok(translations[lang][`tips.${tip.id}`], `${lang}: tips.${tip.id}`);
        assert.ok(tip.step >= 1);
    }
    for (const screen of new Set(TIPS.map(t => t.screen))) {
        assert.ok(TIPS.some(t => t.screen === screen && t.step === 1), `${screen} has a step 1`);
    }
});

test('no translation key is written twice in a language (the later one would silently win)', async () => {
    const { readFile } = await import('node:fs/promises');
    const src = await readFile(new URL('../../docs/js/i18n/translations.js', import.meta.url), 'utf8');
    const esAt = src.indexOf('\n    es: {');
    for (const [lang, block] of [['en', src.slice(0, esAt)], ['es', src.slice(esAt)]]) {
        const keys = [...block.matchAll(/^\s+'([^']+)':/gm)].map(m => m[1]);
        const twice = keys.filter((k, i) => keys.indexOf(k) !== i);
        assert.deepEqual(twice, [], `${lang}: ${twice.join(', ')}`);
    }
});
