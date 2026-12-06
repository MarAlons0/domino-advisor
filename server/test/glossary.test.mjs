// Glossary tooltips (docs/js/ui/GlossaryUI.js): which words count as a term, and
// that every term has its text. The marking and the bubble are tried in the browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TERMS, findTerms } from '../../docs/js/ui/GlossaryUI.js';
import { translations } from '../../docs/js/i18n/translations.js';

const ids = (text) => findTerms(text).map(f => f.id);

test('every term has a name and a definition in English and Spanish, and so does Help', () => {
    for (const lang of ['en', 'es']) {
        const tr = translations[lang];
        for (const { id } of TERMS) {
            assert.ok(tr[`glossary.name.${id}`], `${lang}: glossary.name.${id}`);
            assert.ok(tr[`glossary.def.${id}`], `${lang}: glossary.def.${id}`);
        }
        for (const key of ['glossary.more', 'help.glossary.title', 'help.glossary.intro', 'help.index.q.glossary']) {
            assert.ok(tr[key], `${lang}: ${key}`);
        }
    }
});

test('the forms each term takes in the text, accents and capitals included', () => {
    assert.deepEqual(ids('Cerrado! You closed the game (cerró).'), ['cerrado', 'cerrado']);
    assert.deepEqual(ids('Cerraste en 4. Revisa los pases antes de cerrar.'), ['cerrado', 'cerrado']);
    assert.deepEqual(ids('Game blocked (tranque). Trancado.'), ['tranque', 'tranque']);
    assert.deepEqual(ids('Cuadrar (5) · cuadrando en 3'), ['cuadrar', 'cuadrar']);
    assert.deepEqual(ids('Darle pase (blocking)'), ['darlePase']);
    assert.deepEqual(ids('Preserving firme · Ahorcado (risky double)'), ['firme', 'ahorcado']);
    assert.deepEqual(ids('¡Capicú! … Capicu'), ['capicu', 'capicu']);
    assert.deepEqual(ids('Zapatos Given · ¡Zapato! 100–0'), ['zapato', 'zapato']);
    assert.deepEqual(ids('the salida · en la punta del 4 · las puntas'), ['salida', 'puntas', 'puntas']);
});

test('whole words only', () => {
    assert.deepEqual(ids('cerradura, firmeza, puntual, zapatones, salidero, encerrado'), []);
    assert.deepEqual(ids('pases'), []);   // passes: only "darle pase" is the term
});

test('where each term starts and ends, after punctuation and accents', () => {
    const text = 'Game blocked (tranque). ¿Cerró él?';
    const found = findTerms(text);
    assert.deepEqual(found.map(f => text.slice(f.index, f.index + f.length)), ['tranque', 'Cerró']);
    // Back to back, each found.
    assert.deepEqual(findTerms('firme firme').map(f => f.index), [0, 6]);
});

test('every term shows up in the app\'s own text outside Help', () => {
    for (const { id } of TERMS) {
        const inText = ['en', 'es'].some(lang => Object.entries(translations[lang])
            .some(([key, value]) => !key.startsWith('help.') && !key.startsWith('glossary.')
                && !key.startsWith('tips.') && findTerms(value).some(f => f.id === id)));
        assert.ok(inText, `${id} appears in game text`);
    }
});
