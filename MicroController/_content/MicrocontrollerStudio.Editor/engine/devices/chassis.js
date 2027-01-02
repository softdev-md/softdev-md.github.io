// What carries and stops a car: the brake pedal with its master cylinder, the calipers, the hydraulic unit of the ABS, the sensors of the wheels, the automatic gearbox and the steering.
import { openingOf, throughOpening } from '../oil/oil.js';
import { IDS, frameOf, take } from '../vehicle/vw.js';
import { CanEnd } from './can.js';
import { CONTACT } from './basic.js';
import { engineOf } from './vehicle.js';

const MS = 1e6, RAD = Math.PI / 30, clamp = (value, least, most) => Math.max(least, Math.min(most, value)), near = (value, goal, most) => value + clamp(goal - value, -most, most);

/** The pedal with its booster and a tandem master cylinder: each half of it presses the brakes of two wheels, so that a leak leaves the other two. The contact of the brake lights closes first. */
export class BrakePedal {
    #isHeld = false; place = 0;
    constructor(io) {
        this.io = io; this.contact = io.branch('30', '54'); this.isClosed = false; for (const pin of ['MC1', 'MC2']) if (io.isWired(pin)) io.oil.source(io, pin, () => this.pressure, .002);
        io.every(5 * MS, () => { this.place = near(this.place, this.#isHeld ? 70 : io.properties.value, 5 * .8); const isClosed = this.place > 3; if (isClosed !== this.isClosed) { this.isClosed = isClosed; io.set(this.contact, isClosed ? CONTACT : 0); } });
    }
    /** The booster gives the most of it: 120 bar for the whole way. */
    get pressure() { return Math.max(0, this.place - 4) * 1.25; }
    input(name, value) { if (name === 'pressed') this.#isHeld = value; }
    frame() { return { place: this.place / 100, pressure: this.pressure }; }
}

/** A caliper that floats: the piston presses one pad and pulls the other one. The mechanics asks for its torque. */
export class BrakeCaliper {
    constructor(io) { this.io = io; this.room = io.oil.port(io, 'P'); const { piston, discRadius } = io.properties; this.perBar = Math.PI * piston ** 2 / 400 * 10 * 2 * .38 * discRadius / 1000; }
    /** Newton metres; the seal pulls the piston back by half a bar. */
    get torque() { return Math.max(0, this.room.pressure - .5) * this.perBar; }
    frame() { return { pressure: this.room.pressure, torque: this.torque }; }
}

const WHEELS = ['FL', 'FR', 'RL', 'RR'], CIRCUITS = { FL: 1, RR: 1, FR: 2, RL: 2 };
/** Litres of a small accumulator, the pressure of its spring, and what the pump gives in a second. */
const STORE = .003, SPRING = 4, PUMP = .012;
/**
 * The hydraulic unit of an ABS with its power stages: an inlet valve that is open and an outlet valve that is closed at every wheel, two small accumulators and a pump that gives the liquid back to the master cylinder.
 * The sensors of the wheels speak with 7 and 14 mA, and the unit makes levels for a board out of them. Which valve is switched when is the work of a sketch.
 */
export class AbsUnit {
    #on = new Set();
    constructor(io) {
        this.io = io; this.power = io.power('30', '31', 8, 18); this.coils = io.branch('30', '31'); this.motor = io.branch('30', '31'); this.load = 0; const inlet = openingOf(2.6, 50), outlet = openingOf(2, 50), isOn = name => this.#on.has(name);
        this.stores = [1, 2].map(i => io.oil.inner(io, `store${i}`, () => this.stores[i - 1].pressure < SPRING ? STORE / SPRING * 10000 : .05)); this.rooms = WHEELS.map(wheel => io.oil.port(io, wheel));
        for (const wheel of WHEELS) {
            const main = `MC${CIRCUITS[wheel]}`, rear = wheel[0] === 'R' ? .6 : 1, open = (k, from, to) => { const [flow, slope] = throughOpening(k, from - to); return [flow, slope, -slope]; };
            // A ball beside the inlet valve lets the liquid back when the pedal is let go.
            io.oil.way(io, main, wheel, (from, to) => to > from ? open(openingOf(8, 10), from, to) : isOn(`I${wheel}`) ? [0, 0, 0] : open(inlet * rear, from, to)); io.oil.way(io, wheel, `store${CIRCUITS[wheel]}`, (from, to) => isOn(`O${wheel}`) && from > to ? open(outlet * rear, from, to) : [0, 0, 0]);
        }
        for (const i of [1, 2]) io.oil.way(io, `store${i}`, `MC${i}`, from => { const share = isOn('PUMP') ? clamp(from / .5, 0, 1) : 0; return [PUMP * share, share > 0 && share < 1 ? PUMP / .5 : 0, 0]; });
        this.lines = WHEELS.map(wheel => ({ wheel, feed: io.resistor('30', `${wheel}+`, 20), shunt: io.resistor(`${wheel}-`, '31', 50), output: io.output(`S${wheel}`, 'VIO', '31'), isHigh: null })); this.inputs = [...WHEELS.flatMap(wheel => [`I${wheel}`, `O${wheel}`]), 'PUMP']; for (const name of this.inputs) io.resistor(name, '31', 50000);
        for (const line of this.lines) io.watch(`${line.wheel}-`, () => this.#hear(line)); io.oil.before(() => this.#look());
    }
    start() { for (const line of this.lines) this.#hear(line); }
    #hear(line) { const current = (this.io.volts(`${line.wheel}-`) - this.io.volts('31')) / 50, isHigh = line.isHigh ? current > .0095 : current > .0115; if (isHigh !== line.isHigh) { line.isHigh = isHigh; line.output.set(isHigh); } }
    #look() {
        const { io } = this, half = (io.volts('VIO') - io.volts('31')) / 2, on = this.power.isOn && half > 1 ? this.inputs.filter(name => io.volts(name) - io.volts('31') > half) : []; if (on.length === this.#on.size && on.every(name => this.#on.has(name))) return;
        this.#on = new Set(on); const hasPump = this.#on.has('PUMP'), coils = on.length - (hasPump ? 1 : 0); io.set(this.coils, coils / 8); io.set(this.motor, hasPump ? 1 : 0);
    }
    frame() { return { pressures: this.rooms.map(room => room.pressure), on: [...this.#on], hasPump: this.#on.has('PUMP') }; }
}

/** An active sensor of a wheel, as the TLE4941 is: two wires, 7 or 14 mA, and a ring of 48 pairs of poles in the bearing. */
const EDGES = 96, LOW = .007, HIGH = .014, MOST = 24;
export class WheelSensor {
    #degrees = null; #isHigh = false; #angle = 0; #speed = 0; #volts = 0;
    constructor(io) {
        this.io = io; this.branch = io.branch('+', '-'); io.watch('+', () => this.#draw()); io.watch('-', () => this.#draw());
        io.every(2 * MS, () => { if (this.#degrees === null) { this.#speed = io.properties.shaftSpeed; this.#pass(this.#speed * 6 * .002); } });
    }
    start() { this.#draw(); }
    /** The current stays the same while the voltage changes. */
    #draw(isForced = false) { const volts = this.io.volts('+') - this.io.volts('-'); if (!isForced && Math.abs(volts - this.#volts) < .4) return; this.#volts = volts; this.io.set(this.branch, volts > 4 ? (this.#isHigh ? HIGH : LOW) / volts : 1e-4); }
    /** The mechanics turns the wheel; the edges of one step come within the next one. */
    turn(degrees) { const step = degrees - (this.#degrees ?? degrees); this.#degrees = degrees; this.#speed += (Math.abs(step) / 6 / .002 - this.#speed) * .1; this.#pass(step); }
    #pass(step) {
        const size = 360 / EDGES, from = this.#angle, to = this.#angle = from + step, first = Math.floor(from / size), last = Math.floor(to / size), count = Math.min(MOST, Math.abs(last - first)), way = Math.sign(last - first);
        for (let i = 1; i <= count; i++) { const at = ((way > 0 ? first + i : first - i + 1) * size - from) / step; this.io.after(Math.round(clamp(at, 0, .999) * 2 * MS), () => { this.#isHigh = !this.#isHigh; this.#draw(true); }); }
    }
    frame() { return { speed: this.#speed, isHigh: this.#isHigh, angle: this.#angle % 360, isOnWheel: this.#degrees !== null }; }
}

/** The gears of the six-speed automatic of Aisin for cars with the engine across, and its final drive. */
const GEARS = { R: -3.394, 1: 4.148, 2: 2.37, 3: 1.556, 4: 1.155, 5: .859, 6: .686 }, FINAL = 3.502, LOSS = .95;
/** The torque converter: what it takes from the engine at 1000 rpm, how much more it gives at rest, and from where it only couples. */
const TAKES = 24, GIVES = 1.9, COUPLES = .85, LOCK = 3;
const SHIFT = .4, CODES = { P: 5, R: 6, N: 7, D: 8 }, WHEEL = .3;

/** An automatic gearbox: a torque converter with a lock-up clutch, six gears, a differential, and its own unit on the CAN bus, which hears the pedal and tells the gear. */
export class AutoGearbox {
    isOnEngine = true; #engine = 0; #wheels = new Map(); #alone = 0; #gear = 1; #from = 1; #shift = 1; #clutch = 0; #lock = 0; #pedal = 0; #heard = -Infinity; #isBraked = false; #count = 0; #rest = 0; #torque = 0; #held = null;
    constructor(io) {
        this.io = io; this.power = io.power('30', '31', 9, 18); this.bus = new CanEnd(io, ['CANH', 'CANL'], () => this.power.isOn, '31'); this.load = io.resistor('30', '31', 30);
        this.node = io.canNode({ bit: 2000, place: () => this.power.isOn ? this.bus.place : null, tell: (event, frame) => this.#hear(event, frame) }); io.every(10 * MS, () => this.#think(.01)); io.every(2 * MS, () => { if (!this.#wheels.size) this.#roll(.002); });
    }
    start() { this.bus.rest(); }
    change() { this.bus.change(); }

    get lever() { return this.io.properties.lever; }
    /** What the gears make of the speed now: while they change, it goes from one to the other. */
    get #ratio() { if (this.lever === 'R') return GEARS.R * FINAL; return GEARS[this.#from] * (GEARS[this.#gear] / GEARS[this.#from]) ** this.#shift * FINAL; }
    /** The speed of the differential in radians a second. */
    get #out() { if (!this.#wheels.size) return this.#alone; let sum = 0; for (const speed of this.#wheels.values()) sum += speed; return sum / this.#wheels.size; }
    get kmh() { return this.#out * WHEEL * 3.6; }

    /** The torques of the converter and of its clutch at the speeds of both sides in rpm: [what the engine loses, what the turbine gets]. */
    #pass(engine, turbine) {
        let takes, gives; if (turbine <= engine) { const share = engine > 1 ? clamp(turbine / engine, 0, 1) : 0, k = share < COUPLES ? 1 : 1 - ((share - COUPLES) / (1 - COUPLES)) ** 2; takes = TAKES * k * (engine / 1000) ** 2; gives = takes * (share < COUPLES ? GIVES - (GIVES - 1) * share / COUPLES : 1); }
        else { takes = -TAKES * .6 * clamp((1 - engine / turbine) / (1 - COUPLES), 0, 1) * (turbine / 1000) ** 2; gives = takes; }
        const lock = clamp((engine - turbine) * RAD * LOCK, -260, 260) * this.#lock; return [takes + lock, gives + lock];
    }
    #turbine(out) { const own = out / RAD * this.#ratio; return this.#engine + (own - this.#engine) * this.#clutch; }

    /** The engine turns the pump and loses its torque. */
    turn(speed) { this.#engine = speed; const [takes] = this.#pass(speed, this.#turbine(this.#out)); return -takes - Math.min(1.5, speed / 400); }

    /** One of the driven wheels asks for its half; `id` says which one. */
    carry(seconds, id) {
        if (!this.#wheels.has(id)) this.#wheels.set(id, 0); const own = this.#wheels.get(id), share = 1 / Math.max(2, this.#wheels.size); if (this.#held) return { stiffness: 2e4, damping: 400, force: 2e4 * (this.#held.get(id) ?? 0), low: -3000, high: 3000 };
        const out = this.#out, ratio = this.#ratio, torque = this.#give(out), slope = Math.max(0, (torque - this.#give(out + .5 / Math.abs(ratio))) / (.5 / Math.abs(ratio))); this.#torque = torque; return { stiffness: 0, damping: slope * share, force: torque * share + slope * share * own, low: -1e5, high: 1e5 };
    }
    /** The torque at the differential when it turns at this speed. */
    #give(out) { const [, gives] = this.#pass(this.#engine, this.#turbine(out)); return gives * this.#clutch * this.#ratio * LOSS; }
    #angles = new Map();
    feel(angle, speed, torque, seconds, id) { this.#wheels.set(id, speed); this.#angles.set(id, angle); }

    /** A gearbox that is in no car moves its mass on a flat road. */
    #roll(seconds) { const { carMass } = this.io.properties, v = this.#alone * WHEEL, drag = carMass * .118 + .42 * v * v, torque = this.#torque = this.#held ? 0 : this.#give(this.#alone), force = torque / WHEEL; if (this.#held) { this.#alone = 0; return; } this.#alone = Math.abs(v) < .05 && Math.abs(force) < drag ? 0 : this.#alone + (force - Math.sign(v || force) * drag) / carMass / WHEEL * seconds; }

    #hear(event, frame) {
        if (event !== 'received' || frame.isLong) return;
        if (frame.id === IDS.Motor_20) { this.#pedal = Math.min(100, take(frame.data, 12, 8) * .4); this.#heard = this.io.now; } else if (frame.id === IDS.Motor_14) this.#isBraked = take(frame.data, 28, 1) > 0;
    }

    #think(seconds) {
        const { io, lever } = this, isOn = this.power.isOn, out = this.#out, speed = Math.abs(this.kmh); if (isOn !== this.isOn) { this.isOn = isOn; this.bus.rest(); if (isOn) this.node.join(); else this.node.leave(); }
        // The pawl of P falls in only when the car nearly stands.
        if (lever === 'P' && speed < 4) this.#held ??= new Map(this.#angles); else this.#held = null;
        const isDriven = lever === 'D' || lever === 'R', isKnown = io.now - this.#heard < 500 * MS, pedal = isKnown ? this.#pedal : 30, creeps = this.#isBraked && speed < 2 && pedal < 2;
        this.#clutch = near(this.#clutch, isDriven ? creeps ? .25 : 1 : 0, seconds / (isDriven ? .35 : .15)); this.#rest += seconds; this.#shift = Math.min(1, this.#shift + seconds / SHIFT); if (this.#shift === 1) this.#from = this.#gear;
        const turbine = out / RAD * FINAL;
        if (lever !== 'D') { this.#gear = this.#from = 1; this.#shift = 1; }
        // Without its supply or without the pedal on the bus the gearbox only keeps the third gear.
        else if (!isOn || !isKnown) this.#go(3);
        else if (this.#rest > .7) {
            const up = 1750 + 38 * pedal, down = 1080 + 22 * pedal, now = turbine * GEARS[this.#gear];
            if (this.#gear < 6 && now > up && turbine * GEARS[this.#gear + 1] > 1050) this.#go(this.#gear + 1); else if (this.#gear > 1 && now < (this.#gear === 2 ? Math.min(down, 1000 + 20 * pedal) : down) && turbine * GEARS[this.#gear - 1] < 5900) this.#go(this.#gear - 1);
        }
        const now = turbine * GEARS[this.#gear], canLock = isOn && lever === 'D' && this.#gear > 1 && this.#shift === 1 && pedal < 75 && now > (this.#lock > 0 ? 1050 : 1350); this.#lock = near(this.#lock, canLock ? 1 : 0, seconds / (canLock ? .6 : .1));
        if (isOn && ++this.#count % 2 === 0 && !this.node.frame) this.node.send(frameOf(IDS.Getriebe_11, this.#count / 2, [[42, 4, CODES[lever]], [60, 4, lever === 'D' ? this.#gear : lever === 'R' ? 8 : 0]]));
    }
    #go(gear) { if (gear === this.#gear) return; this.#from = this.#gear; this.#gear = gear; this.#shift = 0; this.#rest = 0; }
    frame() { return { lever: this.lever, gear: this.lever === 'D' ? this.#gear : 0, speed: this.kmh, torque: this.#torque, lock: this.#lock, isOn: this.isOn }; }
}

/** The steering: the column with its rack turns the front wheels, an electric motor helps, and the sensor of the angle tells it to the bus. */
export class Steering {
    isHeld = true; middle = 0; angle = 0; #keys = new Set(); #count = 0; #before = 0;
    constructor(io) {
        this.io = io; this.power = io.power('30', '31', 9, 18); this.load = io.resistor('30', '31', 60); this.bus = new CanEnd(io, ['CANH', 'CANL'], () => this.power.isOn, '31');
        this.node = io.canNode({ bit: 2000, place: () => this.power.isOn ? this.bus.place : null, tell() { } }); io.every(10 * MS, () => this.#go(.01));
    }
    start() { this.bus.rest(); }
    change() { this.bus.change(); }
    input(name, value) { if (value) this.#keys.add(name); else this.#keys.delete(name); }
    #go(seconds) {
        const isOn = this.power.isOn, way = (this.#keys.has('left') ? 1 : 0) - (this.#keys.has('right') ? 1 : 0), wanted = way ? way * 360 : this.io.properties.wheelAngle; this.angle = near(this.angle, wanted, (isOn ? way ? 270 : 420 : 90) * seconds);
        if (isOn !== this.isOn) { this.isOn = isOn; this.bus.rest(); if (isOn) this.node.join(); else this.node.leave(); }
        if (++this.#count % 2) return; const speed = Math.abs(this.angle - this.#before) / .02; this.#before = this.angle; if (isOn && !this.node.frame) this.node.send(frameOf(IDS.LWI_01, this.#count / 2, [[16, 13, Math.round(Math.abs(this.angle) * 10)], [29, 1, this.angle < 0 ? 1 : 0], [31, 9, Math.min(511, Math.round(speed / 5))]]));
    }
    frame() { return { angle: this.angle, isOn: this.isOn }; }
}
