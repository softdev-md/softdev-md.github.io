// The names of the messages and the values of the vehicles in the language of the editor.
let words = {};

/** @param next { 'Spn.190': 'Обороты двигателя', … } */
export function useWords(next) { words = next; }

/** A text with values in the places {0}, {1}…; without words the last piece of the key stands for it. */
export const say = (key, ...values) => (words[key] ?? key.slice(key.lastIndexOf('.') + 1)).replace(/\{(\d)\}/g, (_, i) => values[i] ?? '');
export const knows = key => key in words;
