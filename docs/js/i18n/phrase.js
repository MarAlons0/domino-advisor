/**
 * A phrase kept as its translation key and values — { i18n, args } — and turned
 * into text only when it's shown, so it reads in the language picked then, not
 * the one in use when it was made (Genín's move notes in the Debrief, the
 * hand-end card). Values may be phrases themselves. Plain JSON, so it survives
 * saving a match.
 */
import { t } from './i18n.js';

/** @returns {{i18n: string, args: Array}} */
export const phrase = (key, ...args) => ({ i18n: key, args });

/** The text of a phrase in the current language; anything else passes through. */
export function say(p) {
    if (p && typeof p === 'object' && p.i18n) return t(p.i18n, ...(p.args || []).map(say));
    return p;
}
