// The belt of a track: an outline around wheels that stand in one line, and the cleats that go along it.
/** The directions in which the outline is looked for. */
const STEPS = 96;
/** The two axes across the axis of the wheels, as `along` of the picture turns them. */
const SIDES = { x: [['z', -1], ['y', 1]], y: [['x', 1], ['z', -1]], z: [['x', 1], ['y', 1]] };
const short = value => +value.toFixed(2);

/** Makes the belt of these wheels in the plane across their axis. @returns { wheels, path, long, pitch, count, cleat, name, make } */
export function beltOf(wheels) {
    const [{ axis }] = wheels, most = Math.max(...wheels.map(({ width }) => width / 2)), thick = Math.max(.1, Math.min(2.4, most * .12)), tall = thick * .8, wide = Math.min(...wheels.map(({ length }) => length)) * 1.04, side = wheels[0][axis] + wheels[0][`shift${axis.toUpperCase()}`];
    const discs = wheels.map(link => ({ at: SIDES[axis].map(([name, way]) => way * link[name]), radius: link.width / 2 - tall })), path = []; let held = null;
    // In every direction the belt lies on the wheel that stands out the most.
    for (let step = 0; step <= STEPS; step++) {
        const turn = step / STEPS * 2 * Math.PI, out = [Math.cos(turn), Math.sin(turn)], far = ({ at, radius }) => at[0] * out[0] + at[1] * out[1] + radius, disc = held && far(held) >= Math.max(...discs.map(far)) - 1e-6 ? held : discs.reduce((best, next) => far(next) > far(best) + 1e-6 ? next : best);
        for (const { at, radius } of held && held !== disc ? [held, disc] : [disc]) path.push({ out, at: at.map((value, i) => value + out[i] * radius) }); held = disc;
    }
    let long = 0; path.forEach((point, i) => { if (i) long += Math.hypot(...point.at.map((value, k) => value - path[i - 1].at[k])); point.far = long; });
    const count = Math.max(8, Math.min(60, Math.round(long / Math.max(.5, most * .5)))), pitch = long / count;
    return { wheels, path, long, pitch, count, side, tall, cleat: [pitch * .42, wide, tall * 1.5], thick: thick + tall, name: `belt ${short(wide)} ${short(side)} ${discs.map(({ at, radius }) => [...at, radius].map(short).join(' ')).join(' ')}`, make: () => band(path, wide, thick, side) };
}

/** The wheel under the belt is drawn without the belt. */
export const rimOf = ({ thick }, { width }) => Math.max(.1, width - thick * 2);

/** A band along the outline: its outer side, its inner side, and its two edges. */
function band(path, wide, thick, side) {
    const data = [], index = [], low = side - wide / 2, high = side + wide / 2, inner = ({ at, out }) => at.map((value, i) => value - out[i] * thick);
    const strip = (one, two, normal) => { const first = data.length / 6; for (const point of path) { const n = normal(point); data.push(...one(point), ...n, ...two(point), ...n); } for (let i = 0; i + 1 < path.length; i++) { const at = first + i * 2; index.push(at, at + 1, at + 2, at + 1, at + 3, at + 2); } };
    strip(({ at }) => [...at, low], ({ at }) => [...at, high], ({ out }) => [...out, 0]); strip(point => [...inner(point), low], point => [...inner(point), high], ({ out }) => [-out[0], -out[1], 0]);
    for (const [z, way] of [[low, -1], [high, 1]]) strip(({ at }) => [...at, z], point => [...inner(point), z], () => [0, 0, way]);
    return { data: new Float32Array(data), index: new Uint16Array(index) };
}

/** Where the cleats are when the belt has gone so many centimetres. */
export function cleatsOf({ path, long, pitch, count, side, tall }, gone) {
    const start = (gone % pitch + pitch) % pitch, out = []; let i = 1;
    for (let k = 0; k < count; k++) {
        const far = start + k * pitch; while (i < path.length - 1 && path[i].far < far) i++; const a = path[i - 1], b = path[i], share = Math.max(0, Math.min(1, (far - a.far) / (b.far - a.far || 1))), x = a.at[0] + (b.at[0] - a.at[0]) * share, y = a.at[1] + (b.at[1] - a.at[1]) * share, turn = Math.atan2(a.out[1] + (b.out[1] - a.out[1]) * share, a.out[0] + (b.out[0] - a.out[0]) * share);
        // The box of a cleat lies along the belt, across it, and out of it; its outer side is the rim of the wheel.
        const c = Math.cos(turn), s = Math.sin(turn), rise = tall * .25; out.push([-s, c, 0, 0, 0, 0, 1, 0, c, s, 0, 0, x + c * rise, y + s * rise, side, 1]);
    }
    return out;
}
