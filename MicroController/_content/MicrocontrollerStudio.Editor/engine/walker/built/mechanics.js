// The links of a robot as a model for MuJoCo. Every joint that moves has two drives: one goes to a place, as a servo does, and the other one gives a force, as a motor does.
import { beltsOf, moves, restOf, tiesOf } from './links.js';

const metres = (...values) => values.map(value => +(value / 100).toFixed(5)).join(' '), number = value => +value.toFixed(6), AXIS = { x: '1 0 0', y: '0 1 0', z: '0 0 1' };
/** The quaternion that turns the axis z, along which MuJoCo builds its shapes, to another axis. */
const ALONG = { x: '0.707107 0 0.707107 0', y: '0.707107 -0.707107 0 0', z: '1 0 0 0' };
/** A servo gives its whole force when it is so far from its place: radians or metres. Its speed is damped for so many seconds of the same stiffness. */
export const DAMPING = .025, GIVE = { hinge: .05, wheel: .05, slide: .002 };

function shapeOf({ shape, along, length, width, height, shiftX, shiftY, shiftZ, mass, grip }) {
    const size = { box: () => metres(length / 2, width / 2, height / 2), ball: () => metres(width / 2), cylinder: () => metres(width / 2, length / 2), capsule: () => metres(width / 2, Math.max(.01, (length - width) / 2)) }[shape]();
    return `<geom type="${shape === 'ball' ? 'sphere' : shape}" size="${size}" pos="${metres(shiftX, shiftY, shiftZ)}"${shape === 'box' || shape === 'ball' ? '' : ` quat="${ALONG[along]}"`} mass="${number(mass / 1000)}"${grip > 0 ? ` friction="${number(grip)} 0.005 0.0001" priority="1"` : ''}/>`;
}

/** A brushless motor with a low gearbox: the rotor behind the gearbox in kg·m² and the friction, for a newton metre of its greatest torque. */
export const INERTIA = .01 / 23.7, FRICTION = .01;

/** What the gearbox of a motor adds to its joint. A joint without a motor turns almost by itself. */
function jointOf(link, name, kind, most) {
    const { joint, axis, least, most: end, force, motor } = link, isSlide = joint === 'slide', limits = joint === 'wheel' ? '' : ` range="${isSlide ? metres(least, end) : `${least} ${end}`}"`, share = isSlide ? .01 : 1;
    const [damping, inertia, friction] = motor === null ? [.0005, .00002, .0005] : { force: [.0001, .0004, force * .05 * share], steps: [.002, .0002, force * .03 * share], place: [.01, .002, force * .03 * share], drive: [most * .002, most * INERTIA * link.gear ** 2, most * FRICTION * link.gear] }[kind];
    // A spring of a slide is in newtons for a centimetre, that of a hinge in newton metres for a degree; the load is how hard it pushes the link to its lower end at the drawn place, so it carries what stands over a wheel.
    const { spring, damper, load } = link, per = isSlide ? 100 : 180 / Math.PI, held = spring > 0 ? ` stiffness="${number(spring * per)}" springref="${number(-load / spring / (isSlide ? 100 : 1))}"` : '';
    return `<joint name="${name}" type="${isSlide ? 'slide' : 'hinge'}" axis="${AXIS[axis]}"${limits}${held} damping="${number((isSlide ? 1 : damping) + damper * per)}" armature="${isSlide ? .02 : inertia}" frictionloss="${number(friction)}"/>`;
}

/** The seals of a cylinder hold with so many newtons for a square centimetre of the piston. Its ends are of steel: the full pressure of the pump bends them by less than a millimetre. */
const RUB = 30, END = 'solreflimit="0.005 1" solimplimit="0.99 0.999 0.001"';

/** The wheels that roll on tyres, in the order of their sensors. */
export const tyresOf = all => all.filter(({ joint, grip }) => joint === 'wheel' && grip > 0);

/** The text of the model in MJCF; the bodies, the joints and the sensors go in the order of the links, the speeds of the tyres come after the motion sensors, and the drives of the cylinders come after those of the joints. @param kindOf What the motor of a link is: 'place' for a servo, 'steps' for a stepper, 'force' for a motor, 'drive' for a brushless one. @param mostOf The greatest torque of a brushless motor. @param rams The cylinders: [{ link, base, bore, rod, stroke, closed }]. @param isSplit Whether the motor of a link has a differential, so that its wheels turn each at its own speed. */
export function mechanicsOf(all, kindOf, mostOf = () => 0, rams = [], isSplit = () => false) {
    const rest = restOf(all), ties = tiesOf(all), belts = beltsOf(all), beltOf = new Map(belts.flatMap(wheels => wheels.map(wheel => [wheel, wheels]))), name = link => `l${all.indexOf(link)}`, joints = all.filter(moves), group = {}; for (const { id, parent, joint } of all) group[id] = parent !== null && joint === 'fixed' ? group[parent] : id;
    const body = link => {
        const { id, parent, joint, x, y, z, turnX, turnY, turnZ, sensor } = link, at = parent === null ? rest[id].slice(12, 15) : [x, y, z];
        return `<body name="${name(link)}" pos="${metres(...at)}" euler="${turnX} ${turnY} ${turnZ}">
${joint === 'free' ? '<freejoint/>' : moves(link) ? jointOf(link, name(link), kindOf(link), mostOf(link)) : ''}${shapeOf(link)}${sensor === null ? '' : `<site name="${name(link)}" pos="${metres(link.shiftX, link.shiftY, link.shiftZ)}"/>`}
${rams.map((ram, i) => `${ram.link === link ? `<site name="rod${i}" pos="${metres(link.ram.x, link.ram.y, link.ram.z)}"/>` : ''}${ram.base === link ? `<site name="barrel${i}" pos="${metres(ram.link.ram.baseX, ram.link.ram.baseY, ram.link.ram.baseZ)}"/>` : ''}`).join('')}${ties.map(({ link: tied, base, link: { tie } }, i) => `${tied === link ? `<site name="tie${i}" pos="${metres(tie.x, tie.y, tie.z)}"/>` : ''}${base === link ? `<site name="hold${i}" pos="${metres(tie.baseX, tie.baseY, tie.baseZ)}"/>` : ''}`).join('')}
${all.filter(next => next.parent === id).map(body).join('\n')}</body>`;
    };
    // The links of a joint go into each other there, so they do not touch; the same goes for what a tie or a belt holds together.
    const isHeld = (a, b) => ties.some(({ link, base }) => [[a, b], [b, a]].some(([one, two]) => group[link.id] === group[one.id] && group[base.id] === group[two.id])) || beltOf.has(a) && beltOf.get(a) === beltOf.get(b);
    const apart = all.flatMap(a => all.filter(b => all.indexOf(b) > all.indexOf(a) && (group[a.id] === group[b.id] || isHeld(a, b) || [a, b].some((link, i) => { const own = all.find(({ id }) => id === group[link.id]); return own.parent !== null && group[own.parent] === group[[b, a][i].id]; }))).map(b => `<exclude body1="${name(a)}" body2="${name(b)}"/>`));
    const drive = link => {
        // The law of a brushless motor comes with every step; the mechanics counts its damping ahead, so a strong one does not shake.
        if (link.motor !== null && kindOf(link) === 'drive') return `<general joint="${name(link)}" biastype="affine" gainprm="1" biasprm="0 0 0" forcerange="-1 1"/><motor joint="${name(link)}"/>`;
        const { joint, force } = link, strength = force / GIVE[joint], most = joint === 'slide' ? `inheritrange="1"` : joint === 'hinge' ? `inheritrange="1"` : '';
        return `<position joint="${name(link)}" kp="${number(strength)}" kv="${number(strength * DAMPING)}" forcerange="${-force} ${force}" ${most}/><motor joint="${name(link)}"/>`;
    };
    // One motor that moves several joints, as the jaws of a gripper, holds them together: they are on one shaft.
    const shaft = link => { const way = link.isReversed ? -1 : 1, size = link.joint === 'slide' ? (link.most - link.least) / 100 : 1 / link.gear; return { slope: way * size, start: link.joint === 'slide' ? (way > 0 ? link.least : link.most) / 100 : 0 }; };
    const pairs = joints.filter(link => link.motor !== null && !isSplit(link)).flatMap(link => { const first = joints.find(({ motor, joint }) => motor === link.motor && joint === link.joint); if (first === link || beltOf.has(link) && beltOf.get(link) === beltOf.get(first)) return []; const a = shaft(first), b = shaft(link), ratio = b.slope / a.slope; return [`<joint joint1="${name(link)}" joint2="${name(first)}" polycoef="${number(b.start - ratio * a.start)} ${number(ratio)} 0 0 0"/>`]; });
    // A belt gives all its wheels the same speed at their rims.
    const rims = belts.flatMap(([first, ...others]) => others.map(link => `<joint joint1="${name(link)}" joint2="${name(first)}" polycoef="0 ${number(first.width / link.width)} 0 0 0"/>`));
    return `<mujoco model="built">
  <compiler angle="degree" autolimits="true" boundmass="0.0005" boundinertia="0.00000001"/>
  <option timestep="0.002" integrator="implicitfast" cone="elliptic" impratio="10"/>
  <default><geom friction="1 0.005 0.0001" condim="4"/></default>
  <worldbody>
    <geom name="floor" type="plane" size="0 0 1" friction="0.8 0.005 0.0001"/>
    ${all.filter(link => link.parent === null).map(body).join('\n')}
  </worldbody>
  <contact>${apart.join('')}</contact>
  <equality>${pairs.join('')}${rims.join('')}${ties.map((_, i) => `<tendon tendon1="tied${i}" solref="0.005 1"/>`).join('')}</equality>
  <tendon>${rams.map(({ bore, stroke, closed }, i) => `<spatial name="ram${i}" range="${metres(closed / 10, (closed + stroke) / 10)}" frictionloss="${number(bore ** 2 * Math.PI / 400 * RUB)}" ${END}><site site="barrel${i}"/><site site="rod${i}"/></spatial>`).join('')}${ties.map((_, i) => `<spatial name="tied${i}"><site site="hold${i}"/><site site="tie${i}"/></spatial>`).join('')}</tendon>
  <actuator>${joints.map(drive).join('\n')}${rams.map((_, i) => `<general tendon="ram${i}" biastype="affine" gainprm="1" biasprm="0 0 0"/>`).join('')}</actuator>
  <sensor>${all.filter(link => link.sensor !== null).map(link => `<gyro site="${name(link)}"/><accelerometer site="${name(link)}"/>`).join('')}${tyresOf(all).map(link => `<framelinvel objtype="xbody" objname="${name(link)}"/>`).join('')}</sensor>
</mujoco>
`;
}

