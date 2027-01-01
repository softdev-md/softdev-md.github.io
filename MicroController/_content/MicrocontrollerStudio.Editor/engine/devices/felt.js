/** What a motion sensor in the body of a walking robot feels, by the names of its properties. */
export function feltBy({ motion: { rotation, acceleration } }) { return Object.fromEntries(['X', 'Y', 'Z'].flatMap((axis, i) => [[`rotation${axis}`, rotation[i]], [`acceleration${axis}`, acceleration[i]]])); }
