// A robot that a person has put together, in a run of a circuit: the motors of the circuit drive its joints, and its motion sensors feel how their links go.
import { LOST, Mechanics, RADIAN, motionAt } from '../body.js';
import { baseOf, halfOf, mainOf, middleOf, moves, ordered, ramOf, restOf } from './links.js';
import { DAMPING, GIVE, mechanicsOf, tyresOf } from './mechanics.js';

/** A hobby servo turns so many degrees a second with a load. */
const SPEED = 350;
/** How many numbers MuJoCo keeps for the law of an actuator. */
const BIASES = 10;
/** A hand pushes with so many newtons for a kilogram. */
const KICK = 3;
/** The best grip of a tyre comes while it slips by so much of its speed; a wheel that stands still has only a part of it. */
const BEST = .12, SLIDING = .72;
/** A tyre takes so much of its load to roll, and the air presses on so much of the front of a car. */
const ROLL = .012, AIR = .6 * .33;
const KINDS = { 'dc-motor': 'force', 'encoder-motor': 'force', 'tt-motor': 'force', 'n20-encoder': 'force', nema17: 'steps', '28byj-48': 'steps', 'bldc-motor': 'drive', 'oil-motor': 'drive', 'auto-gearbox': 'drive' };
/** How far from the ways of their rods the eyes of a cylinder may stand, in centimetres and in shares of its length: a hard stop gives a little. */
const SLACK = .5, GIVES = .01;

export class Built extends Mechanics {
    kind = 'built'; #links; #joints; #sensors; #targets; #before; #speeds; #rams; #meters; #brakes; #tyres; #front = 0;

    /** @param setup { links } @param parts The parts of the circuit: a motor gives a force, a servo and a stepper go to a place. */
    constructor({ links }, parts = []) {
        const all = ordered(links), types = new Map(parts.map(({ id, type }) => [id, type])), strengths = new Map(parts.map(({ id, type, properties }) => [id, type === 'oil-motor' ? properties.displacement * 210 / (20 * Math.PI) : properties?.torque])), kindOf = ({ motor }) => KINDS[types.get(motor)] ?? 'place', main = mainOf(all);
        const sizes = new Map(parts.filter(({ type }) => type === 'cylinder').map(({ id, properties }) => [id, properties])), rams = all.filter(link => link.ram && sizes.has(link.ram.part) && baseOf(all, link)).map(link => ({ link, base: baseOf(all, link), part: link.ram.part, ...ramOf(sizes.get(link.ram.part)) }));
        super(mechanicsOf(all, kindOf, ({ motor }) => strengths.get(motor) ?? 0, rams, ({ motor }) => types.get(motor) === 'auto-gearbox'), all.indexOf(main) + 1); this.#rams = rams; this.isFresh = rams.length > 0; this.#meters = new Set(all.map(link => link.meter).filter(meter => meter !== null));
        this.#links = all; this.#sensors = all.map(link => link.sensor).filter(sensor => sensor !== null); this.isFree = main?.joint === 'free';
        this.#joints = all.filter(moves).map(link => { const body = all.indexOf(link) + 1, joint = this.model.body_jntadr[body]; return { link, at: this.model.jnt_qposadr[joint], speed: this.model.jnt_dofadr[joint], way: link.isReversed ? -1 : 1, isDirect: kindOf(link) === 'force', isDrive: link.motor !== null && kindOf(link) === 'drive', unit: link.joint === 'slide' ? .01 : RADIAN }; });
        this.mass = this.model.body_subtreemass[this.main]; const speeds = this.#sensors.length * 6, tyres = tyresOf(all), rolls = new Map(tyres.map((link, i) => [link, { at: speeds + i * 3, radius: link.width / 200, loss: this.mass / tyres.length * 9.81 * ROLL * link.width / 200 }]));
        this.#brakes = this.#joints.filter(({ link }) => link.joint !== 'slide' && (link.brake !== null || rolls.has(link))).map(({ link, speed }) => ({ brake: link.brake, speed, base: this.model.dof_frictionloss[speed] + (rolls.get(link)?.loss ?? 0) }));
        this.#tyres = this.#joints.filter(({ link }) => rolls.has(link)).map(({ link, speed }) => { const body = all.indexOf(link) + 1; return { ...rolls.get(link), speed, grip: link.grip, body, axis: 'xyz'.indexOf(link.axis), geom: this.model.body_geomadr[body] }; });
        if (tyres.length && main) { const rest = restOf(all), own = all.filter(link => link.joint !== 'free' || link === main), size = k => { const ends = own.flatMap(link => { const middle = middleOf(link, rest[link.id])[12 + k], half = halfOf(link)[k]; return [middle - half, middle + half]; }); return Math.max(...ends) - Math.min(...ends); }; this.#front = size(1) * size(2) / 1e4 * .8 * AIR; } this.place();
    }

    /** Puts everything where it is drawn, or the free things `height` centimetres over it. */
    place(height = 0) {
        this.begin(qpos => { if (height) for (const [i, link] of this.#links.entries()) if (link.joint === 'free') qpos[this.model.jnt_qposadr[this.model.body_jntadr[i + 1]] + 2] += height / 100; });
        this.#targets = this.#joints.map(({ at }) => this.data.qpos[at]); this.#before = this.#joints.map(() => null); this.#speeds = this.#joints.map(() => 0);
    }

    get isLost() { const { xpos } = this.data; return this.#links.some((_, i) => !(xpos[i * 3 + 5] >= LOST)); }
    kick(x, y) { if (this.isFree) super.kick(x * this.mass * KICK, y * this.mass * KICK); }

    has(part) { return this.#sensors.includes(part); }
    /** What a motion sensor feels on its link. */
    motionOf(part) { return motionAt(this.data.sensordata, this.#sensors.indexOf(part) * 6); }

    /** How a link leans, whatever shakes it: the pitch is positive when its axis x looks up, and goes round to 180 degrees when the link lies on its back; the roll is positive when its left side is up. */
    slopeOf(part) { const at = (this.#links.findIndex(link => link.sensor === part) + 1) * 9, { xmat } = this.data, [x, y, z] = [xmat[at + 6], xmat[at + 7], xmat[at + 8]]; return [Math.atan2(x, z < 0 ? -Math.hypot(y, z) : Math.hypot(y, z)) / RADIAN, Math.asin(Math.max(-1, Math.min(1, y))) / RADIAN]; }

    /** One step of the mechanics; `deviceOf` gives the motor of a part. */
    go(_, deviceOf) { this.#joints.forEach((joint, i) => this.#drive(joint, i, joint.link.motor === null ? null : deviceOf(joint.link.motor))); this.#press(deviceOf); this.#brake(deviceOf); this.#roll(); this.advance(); this.#follow(deviceOf); this.#joints.forEach((joint, i) => { if (joint.isDrive) this.#tell(joint, i, deviceOf(joint.link.motor)); }); }

    /** The brakes hold their wheels as a dry friction does: a wheel that stands is held by no more than what turns it. */
    #brake(deviceOf) { const { dof_frictionloss: loss } = this.model; for (const { brake, speed, base } of this.#brakes) loss[speed] = base + (brake === null ? 0 : deviceOf(brake)?.torque ?? 0); }
    /** A tyre that slides holds worse than one that rolls, and the air presses on the front. */
    #roll() {
        if (!this.#tyres.length) return; const { data: { sensordata, qvel, xmat, xfrc_applied: push }, model: { geom_friction: friction } } = this;
        for (const { at, radius, speed, grip, body, axis, geom } of this.#tyres) {
            const vx = sensordata[at], vy = sensordata[at + 1], ax = xmat[body * 9 + axis], ay = xmat[body * 9 + 3 + axis], rim = qvel[speed] * radius, along = ay * vx - ax * vy, aside = ax * vx + ay * vy, slip = Math.hypot(along - rim, aside) / Math.max(1, Math.abs(along), Math.abs(rim));
            friction[geom * 3] = grip * (1 - (1 - SLIDING) * Math.max(0, Math.min(1, (slip - BEST) / (.7 - BEST))));
        }
        if (this.#front) { const at = this.#tyres[0].at, vx = sensordata[at], vy = sensordata[at + 1], drag = this.#front * Math.hypot(vx, vy); push[this.main * 6] = this.#hand[0] - drag * vx; push[this.main * 6 + 1] = this.#hand[1] - drag * vy; }
    }
    #hand = [0, 0];
    push(x, y, z) { this.#hand = [x, y]; super.push(x, y, z); }

    /**
     * The oil pushes the rods, and its stiffness is counted ahead as a damping: by the speed at the end of the step. That speed is the one now and what the step adds to it,
     * so the damping acts as an inertia of the rod. The ties see the inertia, and with a plain damping they would shake near a dead point of the levers.
     */
    #press(deviceOf) {
        const { data: { ctrl, ten_length: lengths, ten_velocity: speeds }, model: { tendon_armature: inertia } } = this; this.#rams.forEach(({ part, closed, stroke }, i) => {
            const at = this.#joints.length * 2 + i, device = deviceOf(part), seconds = this.step / 1e9, { damping, force } = device.carry(seconds); ctrl[at] = force - damping * speeds[i]; inertia[i] = damping * seconds; this.#laws[i] = { damping, force };
            const length = lengths[i] * 100, least = closed / 10, most = (closed + stroke) / 10; if (length < least - SLACK - most * GIVES || length > most + SLACK + most * GIVES) device.io.warn('ramReach', { value: Math.round(length), most: Math.round(length < least ? least : most) });
        });
    }
    /** Tells the cylinders how far their rods are out, and the sensors of the angles how their joints stand. */
    #laws = [];
    #follow(deviceOf) {
        const { ten_length: lengths, ten_velocity: speeds, qpos } = this.data; this.#rams.forEach(({ part, closed }, i) => deviceOf(part).feel(lengths[i] - closed / 1000, speeds[i], this.#laws[i].force - this.#laws[i].damping * speeds[i]));
        if (this.#meters.size) for (const { link, at, unit } of this.#joints) if (link.meter !== null && link.joint !== 'slide') deviceOf(link.meter)?.turn?.(qpos[at] / unit);
    }

    /** A brushless motor says how hard it holds its angle and its speed, and between which torques it can. */
    #hold({ link: { gear, id }, way }, i, device) {
        const { data: { ctrl }, model: { actuator_forcerange: range, actuator_biasprm: bias } } = this, { stiffness, damping, force, low, high } = device?.carry(this.step / 1e9, id) ?? { stiffness: 0, damping: 0, force: 0, low: 0, high: 0 }, ends = [way * gear * low, way * gear * high], at = i * 2 * BIASES;
        ctrl[i * 2] = way * gear * force; ctrl[i * 2 + 1] = 0; bias[at + 1] = -stiffness * gear * gear; bias[at + 2] = -damping * gear * gear; range[i * 4] = Math.min(...ends); range[i * 4 + 1] = Math.max(...ends);
    }
    #tell({ at, speed, link: { gear, id }, way }, i, device) { const { qpos, qvel, actuator_force: force } = this.data; device?.feel(way * gear * qpos[at], way * gear * qvel[speed], way * force[i * 2] / gear, this.step / 1e9, id); }

    #drive(joint, i, device) {
        if (joint.isDrive) { this.#hold(joint, i, device); return; }
        const { data: { ctrl, qpos, qvel }, model: { actuator_forcerange: range } } = this, { link, way, unit } = joint, { force, gear, travel } = link, isSlide = link.joint === 'slide', here = qpos[joint.at] / unit;
        if (joint.isDirect) {
            // A turn of the motor is so many degrees of the joint, or centimetres of a slide.
            const turn = isSlide ? travel : 360 / gear, speed = qvel[joint.speed] / unit / turn * 60; range[i * 4] = range[i * 4 + 1] = 0; ctrl[i * 2 + 1] = device ? way * force * device.carry(way * speed) : 0; return;
        }
        const isHeld = Boolean(device?.isHeld), most = isHeld ? force : 0; range[i * 4] = -most; range[i * 4 + 1] = most; ctrl[i * 2 + 1] = 0;
        if (!isHeld) { this.#targets[i] = qpos[joint.at]; this.#before[i] = null; return; }
        let wanted = this.#targets[i] / unit, ahead = 0;
        if (device.turns !== undefined) {
            // A stepper whose whole force is not enough loses its steps. Its field pulls the shaft along, so the speed itself is not braked.
            const { turns } = device, slip = GIVE[link.joint] / unit, step = way * (turns - (this.#before[i] ?? turns)) * (isSlide ? travel : 360 / gear), seconds = this.step / 1e9; this.#before[i] = turns; wanted = Math.max(here - slip, Math.min(here + slip, wanted + step));
            this.#speeds[i] += ((wanted - this.#targets[i] / unit) / seconds - this.#speeds[i]) * .1; ahead = this.#speeds[i] * DAMPING;
        } else {
            const { angle } = device, step = SPEED * this.step / 1e9;
            if (link.joint === 'wheel') { const more = angle - (this.#before[i] ?? angle); wanted += way * (more - 360 * Math.round(more / 360)) / gear; this.#before[i] = angle; }
            else {
                const share = device.opening !== undefined ? Math.min(1, angle / 90) : angle / 180, goal = isSlide ? link.least + (way > 0 ? share : 1 - share) * (link.most - link.least) : way * (angle - (device.middle ?? 90)) / gear, pace = isSlide ? step / 180 * (link.most - link.least) : step / gear;
                wanted += Math.max(-pace, Math.min(pace, goal - wanted));
            }
        }
        this.#targets[i] = wanted * unit; ctrl[i * 2] = this.#targets[i] + ahead * unit;
    }

    /** How bright the lamps on the links are. */
    #lights(parts) { const lights = {}; for (const { id, light } of this.#links) if (light !== null) lights[id] = parts[light]?.light ?? 0; return lights; }

    /** What the page draws: the places of the links in centimetres and their quaternions, and for every joint where it is and what force it has: newton metres, or newtons of a slide or of a cylinder. */
    frame(parts = {}) {
        this.look(); const { xpos, xquat, qpos, actuator_force: force } = this.data, links = {}, joints = {};
        this.#links.forEach(({ id }, i) => { const at = i + 1; links[id] = [xpos[at * 3] * 100, xpos[at * 3 + 1] * 100, xpos[at * 3 + 2] * 100, xquat[at * 4], xquat[at * 4 + 1], xquat[at * 4 + 2], xquat[at * 4 + 3]]; });
        this.#joints.forEach(({ link, at, unit }, i) => { joints[link.id] = { angle: qpos[at] / unit, force: force[i * 2] + force[i * 2 + 1], isSlide: link.joint === 'slide' }; });
        this.#rams.forEach(({ link }, i) => { const joint = joints[link.id]; if (joint) { joint.force = force[this.#joints.length * 2 + i]; joint.isPushed = true; } });
        const [x, y, height, , i, j] = links[this.#links[this.main - 1]?.id] ?? [0, 0, 0, 1, 0, 0, 0]; return { kind: this.kind, x, y, height, tilt: Math.acos(Math.max(-1, Math.min(1, 1 - 2 * (i * i + j * j)))) / RADIAN, links, joints, lights: this.#lights(parts) };
    }
}
