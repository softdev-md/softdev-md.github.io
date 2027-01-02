// How the Go2 looks: the shapes of its open model, made small by tools/go2.mjs.
import { LEGS } from '../leg.js';
import { moved, times, turnedBy } from '../space.js';

let loaded = null;
/** The shapes as WebGL takes them; the file is asked for once, when a circuit with a Go2 is opened. */
export function load(read = async () => { const answer = await fetch(new URL('./shape.bin', import.meta.url)); if (!answer.ok) throw new Error(`shape.bin: ${answer.status}`); return answer.arrayBuffer(); }) {
    return loaded ??= Promise.resolve(read()).then(unpack).catch(error => { loaded = null; throw error; });
}

/** { name: { data, index, scale } }: twelve bytes for a point, three short numbers of its place and three bytes of its normal. */
export function unpack(buffer) {
    const length = new DataView(buffer).getUint32(0, true), { parts, list } = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length))), from = 4 + length;
    return Object.fromEntries(list.map(({ name, points, data, count, index }) => [name, { data: new Int16Array(buffer, from + data, points * 6), index: new Uint16Array(buffer, from + index, count), isPacked: true, scale: 1 / (parts * 10) }]));
}

/** The hips of the other corners are the same piece turned over. */
const TURNED = { FL: null, FR: turnedBy(0, 180), RL: turnedBy(1, 180), RR: turnedBy(2, 180) };

/** The pieces on the body that stands at `base`: [shape, place, paint]. `angleOf` gives the angle of a joint. */
export function piecesOn(base, { body, leg }, angleOf) {
    const pieces = ['black', 'white', 'gray'].map(color => [`base-${color}`, base, color]), add = (name, place, ...colors) => { for (const color of colors) pieces.push([`${name}-${color}`, place, color]); };
    for (const { name, ahead, side } of LEGS) {
        const hip = times(times(base, moved(ahead * body.length / 2, side * body.width / 2, 0)), turnedBy(0, angleOf(name, 0))), thigh = times(times(hip, moved(0, side * leg.hip, 0)), turnedBy(1, angleOf(name, 1))), calf = times(times(thigh, moved(0, 0, -leg.thigh)), turnedBy(1, angleOf(name, 2))), right = side < 0 ? '-right' : '';
        add('hip', TURNED[name] ? times(hip, TURNED[name]) : hip, 'metal', 'gray'); add(`thigh${right}`, thigh, 'metal', 'gray'); add(`calf${right}`, calf, 'gray', 'black'); add('foot', times(calf, moved(0, 0, -leg.calf)), 'black');
    }
    return pieces;
}
