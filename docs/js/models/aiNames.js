/**
 * Named AI players (backlog UX-B). The names are a memory aid:
 *  - the letter follows the order of play: A plays right after you (Opp 1),
 *    B is your partner, C plays right before you (Opp 2);
 *  - the form gives the level: a kid's name for Beginner (Abelito), the plain
 *    name for Experienced (Abel), Don/Doña for Master (Don Abel).
 * The index is the seat (single player: 1–3 = A, B, C). In a room it is the
 * room's seat, so everyone sees the same name; seat 0 is D (Dalia), and the
 * letters still run in the order of play around the table (…D → A → B → C…).
 * Names are the same in English and Spanish.
 */
export const AI_NAMES = {
    //            seat 0 (rooms)   1 (A)        2 (B)       3 (C)
    beginner:    ['Dalita',        'Abelito',   'Betito',   'Carlita'],
    experienced: ['Dalia',         'Abel',      'Beto',     'Carla'],
    master:      ['Doña Dalia',    'Don Abel',  'Don Beto', 'Doña Carla'],
};

/** @param {string} level - beginner | experienced | master @param {number} seat - 0–3 */
export function aiName(level, seat) {
    const list = AI_NAMES[level] || AI_NAMES.master;
    return list[((seat % 4) + 4) % 4];
}
