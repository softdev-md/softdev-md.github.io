// The robot on its field: the wheels move it, the walls stop it, it pushes the things in its way or carries them in a gripper, and the sensors on it look at the field instead of their sliders.
import { RADIAN, awayFrom, bodyOf, cornersOf, curveOf, placeOf, rayTo, wallBox, wayOut } from './shapes.js';
import { Things, outlineOf } from './things.js';

/** The robot moves by steps of this time, in nanoseconds. */
const STEP = 5e6, GRAVITY = 981;
/** An ultrasonic rangefinder hears what is in a cone, the nearest first. */
const CONE = [-12, -6, 0, 6, 12];
/** What the floor and a black line reflect, in percent, and the radius of the spot that a line sensor sees, in centimetres. */
/** The gripper: the length of its jaws, their thickness, the size of its frame, and the angle of the lifting servo above which it is up. */
export const GRIPPER = { jaw: 8, thick: .8, base: [2, 4] };
const LIFTED = 120;
const FLOOR = 85, INK = 5, SPOT = .4;

export class World {
    #simulation; #field; #mounts; #solids; #edge; #lines; #seen = new Map(); #turns = new Map(); #turn = 0; #speed = 0; #push = 0; #isStarted = false; #things = new Things(); #grips = new Map(); #motion = { x: 0, y: 0, turn: 0 }; pose; isTouching = false;

    /** @param field { width, height, robot: { x, y, angle, length, width, wheel, mass }, walls, boxes, things: [{ x, y, kind, width, height, angle, mass }], lines, mounts: [{ part, x, y, angle, isReversed, servo }] } */
    constructor(field, simulation) { this.#simulation = simulation; this.pose = { x: field.robot.x, y: field.robot.y, angle: field.robot.angle }; this.use(field); }

    /** Takes another field; the robot stays where it is, and so do the things that were pushed. */
    use(field) {
        // A gripper that has gone from the robot, or stands elsewhere on it, leaves what it held.
        for (const [part, grip] of this.#grips) { const was = this.#mounts.get(part), now = field.mounts.find(mount => mount.part === part); if (grip.held && !(now && ['x', 'y', 'angle'].every(name => now[name] === was[name]))) { this.#things.free(grip.held); grip.held = null; } if (!now) this.#grips.delete(part); }
        this.#field = field; this.#mounts = new Map(field.mounts.map(mount => [mount.part, mount])); if (this.#isStarted) this.#equip();
        const { width, height } = field; this.#edge = [[0, 0], [width, 0], [width, height], [0, height]];
        const solids = [...field.walls.map(wallBox), ...field.boxes]; this.#things.use(field.things ?? [], solids, field); this.#things.settle(this.#pieces(this.pose, true));
        this.#solids = solids.map(cornersOf); this.#lines = field.lines.map(line => ({ curve: curveOf(line), half: line.width / 2 }));
    }

    start() { this.#isStarted = true; this.#equip(); this.#things.settle(this.#pieces(this.pose, true)); const step = at => { this.#step(STEP / 1e9); this.#simulation.plan(at + STEP, step); }; this.#simulation.plan(STEP, step); this.#look(); }

    // ───────── Grippers

    #deviceOf(part) { return this.#simulation.items.find(item => item.id === part)?.device ?? null; }
    #equip() { for (const { id, part, device } of this.#simulation.items) if (part.type === 'gripper' && this.has(id) && !this.#grips.has(id)) this.#grips.set(id, { gap: device.opening, isLifted: this.#isLifted(id), held: null, place: null }); }
    #isLifted(part) { const { servo } = this.#mounts.get(part), device = servo && this.#deviceOf(servo); return Boolean(device) && device.angle >= LIFTED; }

    /** The jaws, as far inwards as `more` says. */
    #jaws(pose, part, { gap }, more = 0) { const mount = this.#mounts.get(part), { jaw, thick, base } = GRIPPER, at = placeOf(pose, mount); return [-1, 1].map(side => ({ ...placeOf(at, { x: (base[0] + jaw) / 2, y: side * (gap + thick - more) / 2, angle: 0 }), width: jaw, height: thick + more })); }

    /** The shapes of the robot with its grippers and what they hold; the low ones are those that things on the floor can meet. */
    #pieces(pose, isLow) {
        const pieces = [bodyOf(this.#field.robot, pose)];
        for (const [part, grip] of this.#grips) {
            if (isLow && grip.isLifted) continue;
            const [width, height] = GRIPPER.base; pieces.push({ ...placeOf(pose, this.#mounts.get(part)), width, height }, ...this.#jaws(pose, part, grip));
            if (grip.held) pieces.push({ kind: grip.held.kind, width: grip.held.width, height: grip.held.height, ...placeOf(pose, grip.place) });
        }
        return pieces;
    }

    /** The jaws follow their servos. What stands between them is squeezed, and when it cannot give way any more, the gripper holds it. */
    #grip(seconds) {
        for (const [part, grip] of this.#grips) {
            if (grip.held && !this.#things.isHeld(grip.held)) grip.held = null;
            const isLifted = this.#isLifted(part), { opening } = this.#deviceOf(part);
            if (isLifted !== grip.isLifted) { grip.isLifted = isLifted; if (grip.held) this.#things.hold(grip.held, isLifted ? 'high' : 'low'); if (!isLifted) this.#things.settle(this.#pieces(this.pose, true)); }
            if (Math.abs(opening - grip.gap) < 1e-3) continue;
            if (grip.held) {
                if (opening < grip.gap + .05) continue;
                const { held } = grip, { x, y, turn } = this.#motion; grip.held = null; this.#things.free(held, x - turn * (held.y - this.pose.y), y + turn * (held.x - this.pose.x)); if (isLifted) this.#things.settle(this.#pieces(this.pose, true));
            }
            if (this.#squeeze(grip, opening, seconds) || opening > grip.gap || isLifted) continue;
            const held = this.#things.between(this.#jaws(this.pose, part, grip, .1), this.#field.robot.mass ?? 500); if (!held) continue;
            const { pose } = this, dx = held.x - pose.x, dy = held.y - pose.y, c = Math.cos(pose.angle * RADIAN), s = Math.sin(pose.angle * RADIAN);
            grip.held = held; grip.place = { x: dx * c + dy * s, y: dy * c - dx * s, angle: held.angle - pose.angle }; this.#things.hold(held, 'low');
        }
    }

    /** Moves the jaws as near to the wanted gap as the walls and the things allow; tells whether they are there. */
    #squeeze(grip, wanted, seconds) {
        const { isTouching } = this; let step = wanted - grip.gap, isThere = true;
        for (let i = 0; i < 6 && Math.abs(step) > .01; i++) {
            const from = this.#pieces(this.pose, true), before = grip.gap; grip.gap += step; const free = this.#freed(this.pose);
            if (free && free.x === this.pose.x && free.y === this.pose.y && this.#things.push(from, this.#pieces(this.pose, true), Infinity, seconds)) { if (isThere) break; } else { grip.gap = before; isThere = false; }
            step /= 2;
        }
        this.isTouching = isTouching; return isThere;
    }

    /** What is held goes with the robot. */
    #carry() { for (const { held, place } of this.#grips.values()) if (held) this.#things.carry(held, placeOf(this.pose, place)); }

    /** How far the jaws of a gripper are from each other, and whether it holds something. */
    gripOf(part) { const { gap, held } = this.#grips.get(part) ?? {}; return gap === undefined ? null : { gap, isHolding: Boolean(held) }; }

    // ───────── Robot

    has(part) { return this.#mounts.has(part); }

    /** A hand puts the robot to another place. */
    place({ x, y, angle }) { this.pose = this.#freed({ x, y, angle }) ?? this.pose; this.#speed = this.#turn = this.#push = 0; this.#motion = { x: 0, y: 0, turn: 0 }; this.#carry(); this.#things.settle(this.#pieces(this.pose, true)); this.#look(); }

    /** A hand puts a thing to another place. */
    placeThing(index, pose) { this.#things.place(index, pose); for (const grip of this.#grips.values()) if (grip.held && !this.#things.isHeld(grip.held)) grip.held = null; this.#things.settle(this.#pieces(this.pose, true)); }

    #step(seconds) {
        const { robot } = this.#field, wheels = []; this.#grip(seconds); this.#things.roll(seconds, this.#pieces(this.pose, true), this.#motion);
        for (const { id, device } of this.#simulation.items) { const mount = this.#mounts.get(id); if (mount && (device.speed ?? device.turns) !== undefined) wheels.push({ x: mount.x, y: mount.y, speed: this.#speedOf(id, device, seconds) / 60 * Math.PI * robot.wheel * (mount.isReversed ? -1 : 1) }); }
        if (!wheels.length || !this.#speed && !this.#turn && wheels.every(wheel => !wheel.speed)) { this.#push = 0; this.#motion = { x: 0, y: 0, turn: 0 }; return; }
        // The wheels do not slip sideways, so the robot turns around the middle of its axles.
        const mean = of => wheels.reduce((sum, wheel) => sum + of(wheel), 0) / wheels.length, x = mean(wheel => wheel.x), y = mean(wheel => wheel.y), forward = mean(wheel => wheel.speed);
        const spread = mean(wheel => (wheel.y - y) ** 2), turn = spread > .01 ? -mean(wheel => (wheel.y - y) * (wheel.speed - forward)) / spread : 0, ahead = forward + turn * y;
        const { pose } = this, middle = pose.angle * RADIAN + turn * seconds / 2, c = Math.cos(middle), s = Math.sin(middle), side = -turn * x;
        let next = this.#freed({ x: pose.x + (ahead * c - side * s) * seconds, y: pose.y + (ahead * s + side * c) * seconds, angle: pose.angle + turn * seconds / RADIAN }) ?? pose;
        // What cannot be pushed stops the robot as a wall does. What it drags in a gripper takes a part of its force.
        let force = robot.mass ?? 500; for (const { held, isLifted } of this.#grips.values()) if (held && !isLifted) force -= held.mass;
        if (!this.#things.push(this.#pieces(pose, true), this.#pieces(next, true), force, seconds)) next = this.#freed(next, this.#things.obstacles) ?? pose;
        const real = ((next.x - pose.x) * c + (next.y - pose.y) * s) / seconds;
        this.#push = (real - this.#speed) / seconds; this.#speed = real; this.#turn = (next.angle - pose.angle) / seconds; this.#motion = { x: (next.x - pose.x) / seconds, y: (next.y - pose.y) / seconds, turn: this.#turn * RADIAN }; this.pose = next; this.#carry(); this.#look();
    }

    /** The turns a minute of a wheel. A stepper goes by jerks, so its way is counted, not its speed. */
    #speedOf(id, device, seconds) { if (device.turns === undefined) return device.speed; const { turns } = device, before = this.#turns.get(id) ?? turns; this.#turns.set(id, turns); return (turns - before) / seconds * 60; }

    /** Moves the robot out of the walls and the boxes, and out of the things that do not give way; null when there is no place for it. */
    #freed(pose, things = []) {
        const { width, height } = this.#field, next = { ...pose }; this.isTouching = false;
        for (let i = 0; i < 6; i++) {
            const all = this.#pieces(next, false).map(outlineOf), xs = all.flat().map(point => point[0]), ys = all.flat().map(point => point[1]);
            let x = Math.max(0, -Math.min(...xs)) - Math.max(0, Math.max(...xs) - width), y = Math.max(0, -Math.min(...ys)) - Math.max(0, Math.max(...ys) - height);
            const out = (body, solids) => { for (const solid of solids) { const way = wayOut(body, solid); if (way) { x += way[0]; y += way[1]; } } };
            for (const body of all) out(body, this.#solids); if (things.length) for (const piece of this.#pieces(next, true)) out(outlineOf(piece), things);
            if (Math.abs(x) + Math.abs(y) < 1e-6) return next;
            this.isTouching = true; next.x += x; next.y += y;
        }
        return null;
    }

    /** The shaft of a servo turns against the clock when the pulse grows; at 90 degrees it looks ahead. */
    #turnOf({ servo }) { const device = servo ? this.#simulation.items.find(item => item.id === servo)?.device : null; return device ? 90 - device.angle : 0; }
    #placeOf(part) { const mount = this.#mounts.get(part); return placeOf(this.pose, mount, this.#turnOf(mount)); }

    /** What a rangefinder measures, in centimetres; it does not hear what is farther than 4 metres. */
    distance(part) { const { x, y, angle } = this.#placeOf(part), shapes = [this.#edge, ...this.#solids, ...this.#things.shapes]; return Math.min(...CONE.map(turn => rayTo(shapes, x, y, angle + turn))); }

    /** The way of a narrow beam from a part, turned by an angle with the clock, in centimetres. */
    ray(part, turn = 0) { const { x, y, angle } = this.#placeOf(part), shapes = [this.#edge, ...this.#solids, ...this.#things.shapes]; return rayTo(shapes, x, y, angle + turn); }

    /** What the floor under a line sensor reflects, in percent. */
    reflection(part) {
        const { x, y } = this.#placeOf(part); let ink = 0;
        for (const { curve, half } of this.#lines) ink = Math.max(ink, Math.min(1, Math.max(0, (half + SPOT - awayFrom(curve, x, y)) / (2 * SPOT))));
        return FLOOR + (INK - FLOOR) * ink;
    }

    /** What a gyroscope and an accelerometer feel: degrees a second against the clock, and parts of the gravity forward and to the left. */
    get motion() { return { turn: -this.#turn, forward: this.#push / GRAVITY, left: -this.#turn * RADIAN * this.#speed / GRAVITY }; }

    /** The line sensors change their outputs when the robot has moved. */
    #look() {
        for (const { id, part, device } of this.#simulation.items) {
            if (part.type !== 'line-sensor' || !this.has(id)) continue;
            const value = this.reflection(id); if (Math.abs(value - (this.#seen.get(id) ?? -1)) < .5) continue;
            this.#seen.set(id, value); device.change();
        }
    }

    /** What the page draws: where the robot and the things are, what its sensors read and where the servos have turned them. */
    frame() {
        const readings = {}, turns = {}, grips = {}; for (const [part, { gap, isLifted, held }] of this.#grips) grips[part] = { gap, isLifted, held: held ? this.#things.indexOf(held) : -1 };
        for (const { id, part } of this.#simulation.items) if (this.has(id)) { if (part.type === 'hc-sr04') { readings[id] = this.distance(id); turns[id] = this.#turnOf(this.#mounts.get(id)); } else if (part.type === 'vl53l0x') { readings[id] = this.ray(id); turns[id] = this.#turnOf(this.#mounts.get(id)); } else if (part.type === 'line-sensor') readings[id] = this.reflection(id); }
        return { ...this.pose, speed: this.#speed, isTouching: this.isTouching, readings, turns, grips, things: this.#things.places };
    }
}
