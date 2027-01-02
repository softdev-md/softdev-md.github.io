// The picture of a robot that a person has put together: a shape for every link, and a motor where a joint has one.
import { ball, drum, roundBox, turned } from '../shapes.js';
import { placed, times, turnedBy } from '../space.js';
import { beltOf, cleatsOf, rimOf } from './belt.js';
import { AXES, baseOf, beltsOf, halfOf, mainOf, middleOf, ordered, ramOf, restOf, tiesOf } from './links.js';

/** The robot of the project as the picture needs it; `size` is how far it goes from its middle. @param cylinders Map of the parts that are cylinders and their properties. */
export function builtOf(links, cylinders = new Map()) {
    const all = ordered(links), rest = restOf(all), middle = [0, 1, 2].map(i => { const at = all.map(link => middleOf(link, rest[link.id])[12 + i]); return (Math.min(...at) + Math.max(...at)) / 2; });
    const size = Math.max(6, ...all.map(link => { const at = middleOf(link, rest[link.id]); return Math.hypot(...[0, 1, 2].map(i => at[12 + i] - middle[i])) + Math.hypot(...halfOf(link)); }));
    const rams = all.filter(link => link.ram && baseOf(all, link)).map(link => ({ link, base: baseOf(all, link), ...ramOf(cylinders.get(link.ram.part)) }));
    return { kind: 'built', all, rest, rams, ties: tiesOf(all), belts: beltsOf(all).map(beltOf), main: mainOf(all), middle, size };
}

/** Turns what stands along z to another axis. */
const along = { x: turnedBy(1, 90), y: turnedBy(0, -90), z: turnedBy(2, 0) };
/** A rod with round ends; its middle is at zero, as that of every shape. */
function rod(radius, length) {
    const half = Math.max(0, length / 2 - radius), arc = (z, from) => Array.from({ length: 9 }, (_, i) => { const turn = (from - i * 11.25) * Math.PI / 180; return [radius * Math.cos(turn), z + radius * Math.sin(turn)]; });
    return turned([[...arc(half, 90), ...arc(-half, 0)]]);
}
const short = value => +value.toFixed(2);
/** What a link looks like: the name of its shape, which is the same for the same sizes, and the way to make it. */
function shapeOf({ shape, length, width, height }) {
    if (shape === 'box') return [`box ${short(length)} ${short(width)} ${short(height)}`, () => roundBox(length, width, height, Math.min(.6, Math.min(length, width, height) * .22))];
    if (shape === 'ball') return [`ball ${short(width)}`, () => ball(width / 2)];
    return shape === 'cylinder' ? [`drum ${short(width)} ${short(length)}`, () => drum(width / 2, length)] : [`rod ${short(width)} ${short(length)}`, () => rod(width / 2, length)];
}

/** The motor of a joint: a drum around its axis that looks out of the link a little. */
function motorOf(link) {
    const axis = AXES.indexOf(link.axis), half = halfOf(link), across = Math.min(...half.filter((_, i) => i !== axis)), radius = Math.max(.35, Math.min(2.2, across * (link.shape === 'box' ? 1.15 : .7))), length = half[axis] * 2 + Math.min(1, radius * .8);
    return [`drum ${short(radius * 2)} ${short(length)}`, () => drum(radius, length)];
}

/** Where a link is now. */
const placeOf = ({ rest }, { id }, live) => { const now = live?.links?.[id]; return now ? placed(now[0], now[1], now[2], now.slice(3)) : rest[id]; };
const pointAt = (place, x, y, z) => times(place, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]).slice(12, 15);
/** The eyes of a cylinder in the room, and how far they are from each other in centimetres. */
export function eyesOf(robot, { link, base }, live = null, rod = link.ram) {
    const from = pointAt(placeOf(robot, base, live), rod.baseX, rod.baseY, rod.baseZ), to = pointAt(placeOf(robot, link, live), rod.x, rod.y, rod.z); return { from, to, length: Math.hypot(...to.map((value, i) => value - from[i])) };
}
/** What stands along z is put along a line; `far` is how far its middle is from the beginning. */
function onLine(from, to, far) {
    const long = Math.hypot(...to.map((value, i) => value - from[i])) || 1, z = to.map((value, i) => (value - from[i]) / long), side = Math.abs(z[2]) < .9 ? [0, 0, 1] : [1, 0, 0], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], raw = cross(side, z), size = Math.hypot(...raw), x = raw.map(value => value / size), y = cross(z, x);
    return [...x, 0, ...y, 0, ...z, 0, ...from.map((value, i) => value + z[i] * far), 1];
}
/** A cylinder: its barrel, the nut at the end of it, the bright rod, and the two eyes. */
function ramParts(robot, ram, live) {
    const { from, to, length } = eyesOf(robot, ram, live), { link: { id }, bore, rod, closed } = ram, wide = bore / 10 * 1.22, thin = rod / 10, barrel = Math.max(1, closed / 10 - wide * .9), out = Math.max(.5, length - barrel * .5), nut = wide * .5, piece = (width, long, far, paint) => ({ id, name: `drum ${short(width)} ${short(long)}`, make: () => drum(width / 2, long), place: onLine(from, to, far), paint });
    return [piece(wide, barrel, barrel / 2, '#3a3f48'), piece(wide * 1.14, nut, barrel - nut / 2, '#2a2e35'), { ...piece(thin, short(Math.round(out * 2) / 2), length - out / 2, 'metal') }, ...[from, to].map((eye, i) => ({ id, name: `ball ${short(wide * (i ? .8 : 1))}`, make: () => ball(wide * (i ? .4 : .5)), place: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...eye, 1], paint: 'motor' }))];
}

/** A tie: a bar with an eye at each end. */
function tieParts(robot, tie, live) {
    const { from, to, length } = eyesOf(robot, tie, live, tie.link.tie), { link: { id, color } } = tie, wide = Math.max(.4, Math.min(4, length * .16));
    return [{ id, name: `drum ${short(wide * .8)} ${short(length)}`, make: () => drum(wide * .4, short(length)), place: onLine(from, to, length / 2), paint: color }, ...[from, to].map(eye => ({ id, name: `ball ${short(wide * 1.5)}`, make: () => ball(wide * .75), place: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...eye, 1], paint: 'motor' }))];
}
/** A belt and the cleats on it, which go with its wheels. */
function beltParts(robot, belt, live) {
    const { wheels: [first] } = belt, place = times(placeOf(robot, robot.all.find(({ id }) => id === first.parent), live), along[first.axis]), angle = live?.joints?.[first.id]?.angle ?? 0;
    return [{ id: first.id, name: belt.name, make: belt.make, place, paint: 'foot' }, ...cleatsOf(belt, angle * Math.PI / 180 * first.width / 2).map(at => ({ id: first.id, name: belt.cleat.map(short).join(' ') + ' cleat', make: () => roundBox(...belt.cleat, belt.cleat[0] * .2), place: times(place, at), paint: 'foot' }))];
}

/** Everything that is drawn: { id, name, make, place, paint }; a paint is a colour or a name of one. */
export function partsOf(robot, live = null) {
    const { all, rest } = robot, out = [...robot.rams.flatMap(ram => ramParts(robot, ram, live)), ...robot.ties.flatMap(tie => tieParts(robot, tie, live)), ...robot.belts.flatMap(belt => beltParts(robot, belt, live))], rims = new Map(robot.belts.flatMap(belt => belt.wheels.map(wheel => [wheel, rimOf(belt, wheel)])));
    for (const link of all) {
        const { id, color, joint, axis, motor } = link, now = live?.links?.[id], place = now ? placed(now[0], now[1], now[2], now.slice(3)) : rest[id], middle = middleOf(link, place), isRound = link.shape === 'cylinder' || link.shape === 'capsule';
        const [name, make] = shapeOf(rims.has(link) ? { ...link, width: rims.get(link) } : link); out.push({ id, name, make, place: isRound ? times(middle, along[link.along]) : middle, paint: color, glow: live?.lights?.[id] ?? 0 });
        if (joint === 'wheel') {
            // A hub with a bar shows how the wheel turns.
            const { length, width } = link, hub = width * .3, bar = [length + .3, width * .5, width * .09]; if (link.shape !== 'cylinder') continue; const at = times(middle, along[link.along]);
            out.push({ id, name: `drum ${short(hub * 2)} ${short(length + .2)}`, make: () => drum(hub, length + .2), place: at, paint: 'metal' }, { id, name: `box ${bar.map(short).join(' ')}`, make: () => roundBox(...bar, bar[2] * .3), place: times(at, turnedBy(1, 90)), paint: 'eye' });
        } else if (joint === 'hinge' && motor !== null) { const [name, make] = motorOf(link); out.push({ id, name, make, place: times(place, along[axis]), paint: 'motor' }); }
    }
    return out;
}

/** The link under a ray, or null: every link is taken for the box around it. */
export function hit({ all, rest }, live, from, way) {
    let best = null, near = Infinity;
    for (const link of all) {
        const now = live?.links?.[link.id], place = middleOf(link, now ? placed(now[0], now[1], now[2], now.slice(3)) : rest[link.id]), half = halfOf(link), away = [0, 1, 2].map(i => from[i] - place[12 + i]); let enter = 0, leave = Infinity;
        for (let axis = 0; axis < 3; axis++) {
            const row = [0, 1, 2].map(i => place[axis * 4 + i]), at = row.reduce((sum, value, i) => sum + value * away[i], 0), speed = row.reduce((sum, value, i) => sum + value * way[i], 0) || 1e-9, a = (-half[axis] - at) / speed, b = (half[axis] - at) / speed;
            enter = Math.max(enter, Math.min(a, b)); leave = Math.min(leave, Math.max(a, b));
        }
        if (enter <= leave && enter < near) { near = enter; best = link.id; }
    }
    return best;
}
