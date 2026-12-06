// Lines about one player, said of you: "You play 6|6", not "You plays 6|6"
// (docs/js/i18n/aboutPlayer.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { YOU_KEYS, aboutPlayer } from '../../docs/js/i18n/aboutPlayer.js';
import { i18n } from '../../docs/js/i18n/i18n.js';
import { translations } from '../../docs/js/i18n/translations.js';

const places = (s) => new Set([...s.matchAll(/\{(\d+)\}/g)].map(m => Number(m[1])));

test('every line about a player has a version for you, in both languages, without the name', () => {
    for (const [key, youKey] of Object.entries(YOU_KEYS)) {
        for (const lang of ['en', 'es']) {
            const line = translations[lang][key], yours = translations[lang][youKey];
            assert.ok(line && yours, `${lang}: ${key} / ${youKey}`);
            // The name is {0} in the line; the version for you takes the rest, one place down.
            const rest = [...places(line)].filter(n => n > 0).map(n => n - 1).sort();
            assert.deepEqual([...places(yours)].sort(), rest, `${lang}: ${youKey}`);
        }
    }
});

test('the log and the end cards say "you" with the verb agreeing, in English and Spanish', () => {
    const was = i18n.currentLanguage;
    try {
        i18n.currentLanguage = 'en';
        assert.equal(aboutPlayer('log.starterHasDouble', 0), 'You have the double-six and start');
        assert.equal(aboutPlayer('log.plays', 0, '6|6'), 'You play 6|6');
        assert.equal(aboutPlayer('log.playsEnds', 0, '5|3', 5, 2), 'You play 5|3 (L:5 R:2)');
        assert.equal(aboutPlayer('log.passes', 0, 4, 1), 'You pass (L:4 R:1)');
        // Everyone else keeps their name.
        assert.equal(aboutPlayer('log.passes', 1, 4, 1), 'Opponent 1 passes (L:4 R:1)');
        assert.equal(aboutPlayer('log.starterHasDouble', 2), 'Partner has the double-six and starts');

        i18n.currentLanguage = 'es';
        assert.equal(aboutPlayer('log.starterHasDouble', 0), 'Tienes el doble seis y comienzas');
        assert.equal(aboutPlayer('log.playsOpen', 0, '6|6', 6), 'Juegas 6|6 (abierto: 6)');
        assert.equal(aboutPlayer('log.passes', 0, 4, 1), 'Pasas (I:4 D:1)');
        assert.equal(aboutPlayer('result.closed', 0), 'Cerraste el juego.');
        assert.equal(aboutPlayer('log.plays', 3, '2|1'), 'Oponente 2 juega 2|1');
    } finally {
        i18n.currentLanguage = was;
    }
});
