// Numbers with units on the canvas in the language of the editor. The engine knows the international signs, the editor gives the words.
let words = {}, decimal = '.';

/** @param next { 'V': 'В', … } @param sign What stands between the whole and the rest of a number. */
export function useUnits(next, sign) { words = next; decimal = sign; }

/** @param value A number or its text. */
export const quantity = (value, unit) => `${String(value).replace('.', decimal)} ${words[unit] ?? unit}`;
