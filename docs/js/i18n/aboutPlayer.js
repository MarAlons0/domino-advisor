/**
 * Lines about one player ("{0} plays 6|6") put the player's name first. For you
 * that name is "You" / "Tú", and the verb has to agree: "You play", "Juegas",
 * not "You plays", "Tú juega". So each such line has its own version for you,
 * without the name.
 */
import { t } from './i18n.js';
import { GameState } from '../models/GameState.js';

/** Line about a player → the same line about you (its args without the name). */
export const YOU_KEYS = {
    'log.starterHasDouble': 'log.youHaveDouble',
    'log.plays': 'log.youPlay',
    'log.playsOpen': 'log.youPlayOpen',
    'log.playsEnds': 'log.youPlayEnds',
    'log.passes': 'log.youPass',
    'result.domino': 'result.youDomino',
    'result.closed': 'result.youClosed',
};

/**
 * @param {string} key - the line, with the player's name as {0}
 * @param {number} player - local seat; 0 is you (in a room too)
 * @param {...*} args - the rest of the line's values ({1}, {2}…)
 */
export function aboutPlayer(key, player, ...args) {
    if (player === 0 && YOU_KEYS[key]) return t(YOU_KEYS[key], ...args);
    return t(key, GameState.getPlayerName(player), ...args);
}
