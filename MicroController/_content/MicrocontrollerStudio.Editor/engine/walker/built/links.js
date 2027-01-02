// A robot that a person has put together: links that stand on each other. Every link has a shape, a mass and a joint to the link under it. Centimetres, grams and degrees; x looks forward, y to the left, z up.
import { moved, times, turnedBy } from '../space.js';

const USUAL = {
    parent: null, shape: 'box', along: 'z', length: 4, width: 4, height: 4, x: 0, y: 0, z: 0, turnX: 0, turnY: 0, turnZ: 0, shiftX: 0, shiftY: 0, shiftZ: 0, mass: 50, color: '#8794ab',
    joint: 'fixed', axis: 'y', least: -90, most: 90, motor: null, isReversed: false, force: 1, gear: 1, travel: 1, sensor: null, meter: null, ram: null, tie: null, isTracked: false,
    brake: null, light: null, spring: 0, damper: 0, load: 0, grip: 0,
};
/** A cylinder between two links: the eye of its rod is on the link that it pushes, and the eye of its barrel on another one, the base. */
const EYES = { part: null, x: 0, y: 0, z: 0, base: null, baseX: 0, baseY: 0, baseZ: 0 };
export const AXES = ['x', 'y', 'z'];
/** What turns or slides; the rest of the links hold fast, or are free when nothing is under them. */
export const moves = ({ joint }) => joint === 'hinge' || joint === 'wheel' || joint === 'slide';

/** The links with all their numbers, each one after the link that it stands on. A link whose parent is not there stands by itself. */
export function ordered(links) {
    const all = links.map(link => ({ ...USUAL, ...link, ram: link.ram ? { ...EYES, ...link.ram } : null, tie: link.tie ? { ...EYES, ...link.tie } : null })), known = new Map(all.map(link => [link.id, link])), out = [], seen = new Set();
    const add = (link, level) => { if (seen.has(link.id)) return; seen.add(link.id); out.push(Object.assign(link, { level })); for (const next of all) if (next.parent === link.id) add(next, level + 1); };
    for (const link of all) if (!known.has(link.parent)) add(Object.assign(link, { parent: null, joint: link.joint === 'free' ? 'free' : 'fixed' }), 0);
    for (const link of out) if (link.parent !== null && link.joint === 'free') link.joint = 'fixed';
    return out;
}

/** The half sizes of a link along its axes. */
export function halfOf({ shape, along, length, width, height }) {
    if (shape === 'box') return [length / 2, width / 2, height / 2]; if (shape === 'ball') return [width / 2, width / 2, width / 2];
    return AXES.map(axis => (axis === along ? length : width) / 2);
}

/** Where a link stands on its parent while its joint is at zero. */
const seatOf = ({ x, y, z, turnX, turnY, turnZ }) => times(moved(x, y, z), times(turnedBy(0, turnX), times(turnedBy(1, turnY), turnedBy(2, turnZ))));

/** The link that holds the barrel of a cylinder, or the other end of a tie: the one that is named, or the one under the pushed link; null when there is none. */
export const baseOf = (all, { id, parent, ram }, rod = ram) => rod === null ? null : all.find(link => link.id !== id && link.id === rod.base) ?? all.find(link => link.id === parent) ?? null;
/** The ties: rods of one length that hold two links together, as in the linkage of a bucket. */
export const tiesOf = all => all.filter(link => link.tie && baseOf(all, link, link.tie)).map(link => ({ link, base: baseOf(all, link, link.tie) }));
/** The tracks: wheels that stand in one line on one link and have a belt around them. All of them go with the speed of the belt. */
export function beltsOf(all) {
    const lines = new Map(); for (const link of all) if (link.isTracked && link.joint === 'wheel' && link.parent !== null) { const key = `${link.parent} ${link.axis} ${Math.round(link[link.axis] + link[`shift${link.axis.toUpperCase()}`])}`; lines.set(key, [...lines.get(key) ?? [], link]); }
    return [...lines.values()].filter(wheels => wheels.length > 1);
}
/** The sizes of a cylinder in millimetres, by the properties of its part. */
export const ramOf = ({ bore = 75, rod = 40, stroke = 445, closed = 700 } = {}) => ({ bore, rod, stroke, closed });

/** The places of the links as they are drawn: a robot does not stand in the floor, so one that is free rises to it. `isLow` tells to put it down as well. */
export function restOf(all, values = {}) {
    const places = {}, lowest = {}, root = {};
    for (const link of all) {
        const { id, parent, joint, axis } = link, value = moves(link) ? values[id] ?? 0 : 0, along = AXES.indexOf(axis), own = joint === 'slide' ? moved(...[0, 1, 2].map(i => i === along ? value : 0)) : turnedBy(along, value);
        const place = times(parent === null ? seatOf(link) : times(places[parent], seatOf(link)), own); places[id] = place; root[id] = parent === null ? id : root[parent];
        lowest[root[id]] = Math.min(lowest[root[id]] ?? Infinity, lowestOf(link, place));
    }
    for (const { id } of all) { const top = all.find(link => link.id === root[id]), lift = top.joint === 'free' ? Math.max(0, -lowest[top.id]) : 0; if (lift) places[id] = times(moved(0, 0, lift), places[id]); }
    return places;
}

/** The middle of the shape of a link. */
export const middleOf = ({ shiftX, shiftY, shiftZ }, place) => times(place, moved(shiftX, shiftY, shiftZ));

function lowestOf(link, place) {
    const { shape, along, length, width } = link, middle = middleOf(link, place), half = halfOf(link), up = [0, 1, 2].map(i => middle[i * 4 + 2]), z = middle[14];
    if (shape === 'ball') return z - width / 2; const part = Math.abs(up[AXES.indexOf(along)]);
    if (shape === 'capsule') return z - Math.max(0, length - width) / 2 * part - width / 2;
    if (shape === 'cylinder') return z - length / 2 * part - width / 2 * Math.sqrt(Math.max(0, 1 - part * part));
    return z - half.reduce((sum, size, i) => sum + size * Math.abs(up[i]), 0);
}

/** The link that the robot is known by: one that carries other links, first of all a free one. The same is in Walker.Main. */
export function mainOf(all) { const carries = link => link.parent === null && all.some(next => next.parent === link.id), isFree = ({ joint }) => joint === 'free'; return all.find(link => isFree(link) && carries(link)) ?? all.find(carries) ?? all.find(isFree) ?? all[0] ?? null; }
