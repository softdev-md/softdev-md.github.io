// The hydraulics of a machine: the tank, the pumps, the valves, the cylinder and the motor, and the sensors of pressure and angle. The oil itself is counted in oil/oil.js.
import { BULK, openingOf, throughOpening } from '../oil/oil.js';
import { CanEnd } from './can.js';
import { Coil } from './electric.js';
import { engineOf } from './vehicle.js';

const MS = 1e6, TAU = 2 * Math.PI;
/** Litres of a cubic centimetre, and newton metres of a cubic centimetre a turn at one bar. */
const CC = 1e-3, TORQUE = .1 / TAU;
const clamp = (value, least, most) => Math.max(least, Math.min(most, value));
const closed = [0, 0, 0];
/** An opening between two rooms, as a law of a way. */
const opening = k => k > 0 ? (from, to) => { const [flow, slope] = throughOpening(k, from - to); return [flow, slope, -slope]; } : () => closed;

export class OilTank {
    constructor(io) { this.io = io; for (const pin of ['S', 'R']) { const room = io.oil.port(io, pin); room.isTank = true; room.tank = this; } }
    frame() { return { level: clamp(1 - this.io.oil.levelOf(this) / this.io.properties.tankVolume, 0, 1) }; }
}

/** What both pumps have: a shaft that the engine of the machine or a motor of its own turns, and a small leak inside. */
class Pump {
    isOnEngine = true; speed = 0; torque = 0;
    constructor(io) {
        this.io = io; this.leak = io.properties.displacement * CC * 25 / 250 * .05; this.inlet = io.oil.port(io, 'S'); this.outlet = io.oil.port(io, 'P');
        this.way = io.oil.way(io, 'S', 'P', (from, to) => { const [share, slope] = this.fill(to), full = Math.max(0, this.speed) / 60 * this.io.properties.displacement * CC, wet = clamp((from + .8) / .3, 0, 1), flow = full * share * wet; return [flow - this.leak * Math.max(0, to - from), (wet > 0 && wet < 1 ? full * share / .3 : 0) + (to > from ? this.leak : 0), full * wet * slope - (to > from ? this.leak : 0)]; });
        io.oil.before(seconds => this.#go(seconds));
    }
    start() { this.isAlone = !engineOf(this.io) || this.io.properties.drive === 'motor'; }
    /** What part of its whole volume the pump gives against this pressure, and the slope of it. */
    fill() { return [1, 0]; }
    #go(seconds) {
        if (this.isAlone) { const wanted = this.io.properties.shaftSpeed; this.speed += clamp(wanted - this.speed, -3000 * seconds, 3000 * seconds); }
        // A gear pump gives about nine tenths of its work to the oil.
        const share = this.fill(this.outlet.pressure)[0]; this.torque = this.speed > 1 ? this.io.properties.displacement * TORQUE * share * Math.max(0, this.outlet.pressure - this.inlet.pressure) / .9 + .4 : 0;
        if (this.speed > 300 && this.inlet.pressure < -.7) this.io.warn('dryPump');
    }
    /** The engine turns the pump and gets its torque back. */
    turn(speed) { if (this.isAlone) return 0; this.speed = speed; return -this.torque; }
    frame(seconds) { return { speed: this.speed, turn: (this.turned = ((this.turned ?? 0) + this.speed / 60 * seconds) % 1), flow: this.way.flow * 60, pressure: this.outlet.pressure, torque: this.torque }; }
}
export class GearPump extends Pump { }

/** A pump with a swash plate: it gives just so much oil that the pressure is a margin above that of the heaviest load. */
export class LoadPump extends Pump {
    #sense = 0; #most = 1;
    constructor(io) {
        super(io); this.line = io.oil.port(io, 'LS');
        io.oil.before(seconds => {
            const { margin, maxPressure, torqueLimit, displacement } = io.properties; this.#sense += (clamp(this.line.pressure, 0, 1000) - this.#sense) * Math.min(1, seconds / .02); this.goal = Math.min(maxPressure, this.#sense + margin);
            // The regulator of the torque turns the plate back, so that the engine is not stopped.
            const most = torqueLimit > 0 ? clamp(torqueLimit * .9 / (displacement * TORQUE * Math.max(1, this.outlet.pressure)), 0, 1) : 1; this.#most += clamp(most - this.#most, -seconds / .05, seconds / .1);
        });
    }
    fill(pressure) { const share = (this.goal ?? 0) - pressure, part = share / 4 + .5; return part >= this.#most ? [this.#most, 0] : part <= 0 ? [0, 0] : [part, -1 / 4]; }
}

/** Opens when the pressure before it is above its setting. With the line of the load it is the inlet of a valve block: it lets the oil that nobody needs back to the tank. */
export class ReliefValve {
    constructor(io) {
        this.io = io; const hasLine = io.hasPin('LS'); this.line = hasLine ? io.oil.port(io, 'LS') : null;
        this.way = io.oil.way(io, 'P', 'T', (from, to) => { const limit = this.limit, over = from - limit; if (over <= 0) return closed; const slope = .12; return [slope * over, slope, 0]; });
    }
    get limit() { const { setting, center = 'closed' } = this.io.properties; return this.line && center === 'open' ? Math.min(setting, Math.max(0, this.line.pressure) + 10) : setting; }
    frame() { return { isOpen: this.way.from.pressure > this.io.properties.setting - 1 && this.way.flow > .005, flow: this.way.flow * 60, pressure: this.way.from.pressure }; }
}

/** What every directional valve has: a spool that joins P with A and B with T, or the other way round. `place` is −1…1. */
class Spool {
    place = 0;
    /** @param k { inlet, outlet, center } the openings when the spool is at its end, and that from P to T in the middle */
    constructor(io, { inlet, outlet, center = 0 }) {
        this.io = io; const leak = 3.3e-6, back = way => (from, to) => { const k = outlet * clamp(way * this.place, 0, 1), [flow, slope] = k > 0 ? throughOpening(k, from - to) : [0, 0]; return [flow + leak * (from - to), slope + leak, -slope - leak]; };
        this.ways = { PA: io.oil.way(io, 'P', 'A', (from, to) => inlet(clamp(this.place, 0, 1), from, to)), PB: io.oil.way(io, 'P', 'B', (from, to) => inlet(clamp(-this.place, 0, 1), from, to)), AT: io.oil.way(io, 'A', 'T', back(-1)), BT: io.oil.way(io, 'B', 'T', back(1)) };
        if (center) this.ways.PT = io.oil.way(io, 'P', 'T', (from, to) => opening(center * clamp(1 - Math.abs(this.place) * 5, 0, 1))(from, to));
    }
    get flow() { const { PA, PB } = this.ways; return (PA.flow - PB.flow) * 60; }
}

/** A direct valve with two coils: the current pushes the spool against a spring. */
export class SolenoidValve {
    #held = 0;
    constructor(io) {
        const { system, flow, center } = io.properties, times = system === '24' ? 2 : 1; this.io = io; this.most = 1.8 / times; this.least = .2 / times;
        this.coils = [['SA+', 'SA-'], ['SB+', 'SB-']].map(pins => new Coil(io, pins, .03 * times ** 2, 6.3 * times ** 2)); const k = openingOf(flow, 5);
        this.spool = new Spool(io, { inlet: (x, from, to) => opening(k * x)(from, to), outlet: k, center: center === 'tandem' ? openingOf(flow, 6) : 0 }); io.oil.before(seconds => this.#go(seconds)); this.mean = [0, 0];
    }
    #go(seconds) {
        this.coils.forEach((coil, i) => { this.mean[i] += (Math.abs(coil.current) - this.mean[i]) * Math.min(1, seconds / .006); });
        const pushes = this.mean.map(current => clamp((current - this.least) / (this.most - this.least), 0, 1)), wanted = pushes[0] - pushes[1];
        // The spool sticks a little: it goes only when it is pushed by more than its friction.
        if (wanted === 0) this.#held = 0; else if (Math.abs(wanted - this.#held) > .03) this.#held = wanted - Math.sign(wanted - this.#held) * .03; this.spool.place += (this.#held - this.spool.place) * Math.min(1, seconds / .03); if (Math.abs(this.spool.place) < 1e-4) this.spool.place = 0;
    }
    frame() { for (const coil of this.coils) coil.kick(); return { place: this.spool.place, flow: this.spool.flow, current: this.mean }; }
}

/** A section of a PVG 32: a compensator before the spool keeps the flow when the load changes, and the section tells its load to the pump. */
class Section {
    #travel = 0; wanted = 0;
    constructor(io, seconds) {
        const full = Number(io.properties.flow); this.io = io;
        this.spool = new Spool(io, { outlet: openingOf(full, 10), inlet: (x, from, to) => {
            const most = full / 60 * x, drop = from - to; if (!(most > 0) || drop <= 0) return closed; if (drop >= 7) return [most, 0, 0]; const [flow, slope] = throughOpening(most / Math.sqrt(7), drop), share = flow / most; return share >= 1 ? [most, 0, 0] : [flow, slope, -slope];
        } });
        // The shock valves PVLP let the oil out of a port when the load pushes too hard, and let it in from the tank when the load runs away.
        const { shock = 0 } = io.properties; if (shock > 0) for (const port of ['A', 'B']) io.oil.way(io, port, 'T', (from, to) => from > shock ? [.12 * (from - shock), .12, 0] : to > from ? [.1 * (from - to), .1, -.1] : closed);
        io.oil.signal(io, 'LS', () => this.spool.place > 0 ? this.spool.ways.PA.to.pressure : this.spool.place < 0 ? this.spool.ways.PB.to.pressure : 0);
        // The spool goes 7 mm to each side, and the first 1.5 mm are its dead band, which the electronics jumps over.
        io.oil.before(step => { const most = step / seconds; this.#travel += clamp(clamp(this.wanted, -1, 1) - this.#travel, -most, most); if (Math.abs(this.#travel) < 1e-4) this.#travel = 0; this.spool.place = this.#travel; });
    }
    frame() { return { place: this.spool.place, flow: this.spool.flow }; }
}

/** PVEA and PVEH: the voltage of the signal is a share of the supply, a half of it is the middle, a quarter and three quarters are the ends. */
export class VoltageValve {
    #bad = 0;
    constructor(io) { this.io = io; this.section = new Section(io, io.properties.actuator === 'PVEH' ? .12 : .25); this.power = io.power('UDC', 'GND', 11, 33); io.resistor('UDC', 'US', 24000); io.resistor('US', 'GND', 24000); this.load = io.branch('UDC', 'GND'); io.oil.before(seconds => this.#go(seconds)); }
    start() { this.io.set(this.load, 1 / (this.io.properties.actuator === 'PVEH' ? 42 : 86)); }
    #go(seconds) {
        const { io, power } = this, { volts } = power, share = volts > 1 ? (io.volts('US') - io.volts('GND')) / volts : .5, isBad = power.isOn && (share < .15 || share > .85); this.#bad = isBad ? this.#bad + seconds : 0; this.isFaulty = this.#bad > .5; if (this.isFaulty) io.warn('valveSignal');
        // The first volts only jump over the dead band.
        const way = (.5 - share) / .25, size = clamp((Math.abs(way) - .03) / .97, 0, 1); this.section.wanted = power.isOn && !isBad ? Math.sign(way) * size : 0;
    }
    frame() { return { ...this.section.frame(), light: !this.power.isOn ? 'off' : this.isFaulty ? 'red' : 'green' }; }
}

const FAULTS = { silence: 298985, data: 520676 }, NO_COMMAND = 19, PATIENCE = 300, EVERY = 100, EXTEND = 1, RETRACT = 2, FAULTY = 14;
/** PVED-CC: the valve listens to the messages of ISO 11783, tells its flow, and goes to the middle when nobody speaks to it for 0.3 s. */
export class CanValve {
    #last = 0; #isAwake = false; #state = 0; #share = 0; #fault = null; #count = 0; #queue = []; #told = 0;
    constructor(io) {
        this.io = io; this.section = new Section(io, .12); this.power = io.power('UBAT', 'GND', 9, 36); this.bus = new CanEnd(io, ['CANH', 'CANL'], () => this.power.isOn); this.load = io.resistor('UBAT', 'GND', 150);
        this.node = io.canNode({ bit: 1e6 / io.properties.bitRate, place: () => this.power.isOn ? this.bus.place : null, tell: (event, frame) => this.#hear(event, frame) }); io.every(EVERY * MS / 10, () => this.#go()); io.watch('UBAT', () => this.start());
    }
    start() { this.bus.rest(); if (this.power.isOn !== this.isOn) { this.isOn = this.power.isOn; if (this.isOn) this.node.join(); else { this.node.leave(); this.#queue = []; this.#isAwake = false; this.#fault = null; this.section.wanted = 0; } } }
    change() { this.bus.change(); }
    get number() { return this.io.properties.valveNumber - 1; }
    get source() { return 0x80 + this.number; }

    #put(frame) { if (this.#queue.length < 4) this.#queue.push(frame); if (!this.node.frame) this.#next(); }
    #next() { const frame = this.#queue.shift(); if (frame) this.node.send(frame); }

    #hear(event, frame) {
        if (event === 'sent' || event === 'aborted') { this.#next(); return; }
        if (event !== 'received' || !frame.isLong || frame.isRemote || Math.floor(frame.id / 256) !== 0x0cfe30 + this.number) return;
        const { now } = this.io, [flow, , third] = frame.data, state = third & 15; this.#last = now; this.#isAwake = true; this.#count++;
        if (frame.length !== 3 && frame.length !== 8 || state !== 0 && flow > 250 || ![0, EXTEND, RETRACT].includes(state)) { this.#fail('data'); return; }
        if (this.#fault) { if (state !== 0 && flow > 0) return; this.#fault = null; }
        this.#state = flow > 0 ? state : 0; this.#share = this.#state ? flow / 250 : 0; this.section.wanted = this.#state === EXTEND ? this.#share : this.#state === RETRACT ? -this.#share : 0;
    }
    #fail(name) { this.#fault = name; this.#state = 0; this.#share = 0; this.section.wanted = 0; if (name === 'silence') this.io.warn('valveSilence'); }

    #go() {
        if (!this.isOn) return; const { now } = this.io; if (this.#isAwake && !this.#fault && now - this.#last > PATIENCE * MS) this.#fail('silence');
        this.#told += EVERY / 10; if (!this.#isAwake || this.#told < EVERY) return; this.#told = 0; const { place } = this.section.spool, share = value => 125 + Math.round(clamp(value, 0, 1) * 100), state = this.#fault ? FAULTY : place > 0 ? EXTEND : place < 0 ? RETRACT : 0;
        this.#put({ id: (0x0cfe10 + this.number) * 256 + this.source, isLong: true, length: 8, data: [share(place), share(-place), 0x30 | state, 255, 255, 255, 255, 255] });
        if (this.#fault && (this.turn = ((this.turn ?? -1) + 1) % 10) === 0) { const number = FAULTS[this.#fault]; this.#put({ id: 0x18feca00 + this.source, isLong: true, length: 8, data: [4, 255, number & 255, number >> 8 & 255, number >> 16 << 5 | NO_COMMAND, 1, 255, 255] }); }
    }
    frame() { const isBusy = this.#count > 0; this.#count = 0; return { ...this.section.frame(), isBusy, light: !this.power.isOn ? 'off' : this.#fault ? 'red' : 'green' }; }
}

/** Holds the load of a cylinder: the oil goes in freely, and comes out only when the other side is under pressure, or when the load is above the setting. */
export class HoldingValve {
    #open = 0;
    constructor(io) {
        this.io = io; this.pilot = io.oil.port(io, 'X'); const wide = openingOf(60, 4);
        this.way = io.oil.way(io, 'V', 'C', (from, to) => { if (from > to) { const [flow, slope] = throughOpening(wide, from - to); return [flow, slope, -slope]; } const k = openingOf(40, 15) * this.#open; if (k <= 0) return closed; const [flow, slope] = throughOpening(k, from - to); return [flow, slope, -slope]; });
        io.oil.before(seconds => { const { setting, pilotRatio } = io.properties, over = this.way.to.pressure + Number(pilotRatio) * Math.max(0, this.pilot.pressure) - setting, wanted = clamp(over / (setting * .5), 0, 1); this.#open += (wanted - this.#open) * Math.min(1, seconds / .03); if (this.#open < 1e-3) this.#open = 0; });
    }
    frame() { return { open: this.#open, flow: this.way.flow * 60 }; }
}

/**
 * The force of the oil at the end of the next step: what it is now, what the valves add to it, and what the way of the rod takes from it. The last part is counted with the speed that comes, as a damping.
 * So the oil and the mechanics do not shake each other, though each of them makes its step alone. The stiffness is that of oil that is shut in; where it can flow, the valves give back as much as the way has taken.
 */
const ahead = (push, rate, stiffness, speed, seconds) => ({ damping: stiffness * seconds, force: push + (rate + stiffness * speed) * seconds });

export class Cylinder {
    #isCarried = false; #at; #speed = 0; #force = 0;
    constructor(io) {
        const { bore, rod, stroke, extension } = io.properties; this.io = io; this.areas = [bore ** 2, bore ** 2 - rod ** 2].map(square => square * Math.PI / 400); this.#at = clamp(extension, 0, stroke);
        // The areas are in square centimetres and the way in millimetres.
        this.rooms = ['A', 'B'].map((pin, i) => io.oil.chamber(io, pin, () => this.areas[i] * ((i ? stroke - this.#at : this.#at) + 8) * 1e-4, () => this.areas[i] * this.#speed * (i ? -.1 : .1))); io.oil.before(seconds => { if (!this.#isCarried) this.#move(seconds); });
    }
    /** The pressure of the oil on the rod, in newtons: what pushes it out is above zero. */
    get push() { return this.#sum('pressure'); }
    #sum(name) { const [a, b] = this.rooms; return (a[name] * this.areas[0] - b[name] * this.areas[1]) * 10; }
    #law(seconds) { const stiffness = this.rooms.reduce((sum, room, i) => sum + BULK * 1e5 * (this.areas[i] * 1e-4) ** 2 / (room.volume * 1e-3), 0); return ahead(this.push, this.#sum('rate'), stiffness, this.#speed, seconds); }
    /** A cylinder that is in no mechanism pushes a mass and a load. */
    #move(seconds) {
        const { pushedMass: mass, pushLoad: load, stroke } = this.io.properties, { damping, force } = this.#law(seconds), rub = this.areas[0] * 30, pull = force - load * 1000; let speed = (mass * this.#speed / seconds + pull) / (mass / seconds + damping); const loss = rub / (mass / seconds + damping);
        speed = Math.abs(speed) <= loss ? 0 : speed - Math.sign(speed) * loss; let at = this.#at + speed * seconds * 1000; if (at <= 0 || at >= stroke) { at = clamp(at, 0, stroke); speed = 0; } this.#speed = speed; this.#at = at; this.#force = this.push;
    }

    /** The mechanics takes the rod; `feel` tells how far it is out, in metres, how fast it goes, and with what force. */
    carry(seconds) { this.#isCarried = true; return this.#law(seconds); }
    feel(out, speed, force) { this.#at = clamp(out * 1000, 0, this.io.properties.stroke); this.#speed = speed; this.#force = force; }
    get extension() { return this.#at; }
    frame() { return { extension: this.#at, speed: this.#speed * 1000, force: this.#force / 1000, pressures: this.rooms.map(room => room.pressure) }; }
}

/** A motor of the tracks or of the slewing ring: the same gear or pistons as in a pump, only the oil turns them. */
export class OilMotor {
    #isCarried = false; #speed = 0; #angle = 0; #torque = 0;
    constructor(io) {
        this.io = io; const litres = io.properties.displacement * CC / TAU, leak = io.properties.displacement * CC * 10 / 60 / 250; this.perBar = io.properties.displacement * TORQUE; this.litres = litres;
        this.rooms = ['A', 'B'].map(pin => io.oil.port(io, pin)); io.oil.way(io, 'A', 'B', (from, to) => [litres * this.#speed + leak * (from - to), leak, -leak]); io.oil.before(seconds => { if (!this.#isCarried) this.#move(seconds); });
    }
    get push() { const [a, b] = this.rooms; return (a.pressure - b.pressure) * this.perBar; }
    #law(seconds) { const stiffness = this.rooms.reduce((sum, { volume }) => sum + BULK * 1e5 * (this.litres * 1e-3) ** 2 / (volume * 1e-3), 0), [a, b] = this.rooms; return { stiffness: 0, ...ahead(this.push, (a.rate - b.rate) * this.perBar, stiffness, this.#speed, seconds), low: -1e6, high: 1e6 }; }
    #move(seconds) {
        const { brakeTorque: load } = this.io.properties, inertia = .02 + this.perBar * .02, { damping, force } = this.#law(seconds), under = inertia / seconds + damping, speed = (inertia * this.#speed / seconds + force) / under, loss = (load + this.perBar * 5) / under;
        this.#speed = Math.abs(speed) <= loss ? 0 : speed - Math.sign(speed) * loss; this.#angle += this.#speed * seconds; this.#torque = this.push;
    }
    carry(seconds) { this.#isCarried = true; return this.#law(seconds); }
    feel(angle, speed, torque) { this.#angle = angle; this.#speed = speed; this.#torque = torque; }
    frame() { return { angle: this.#angle, speed: this.#speed * 60 / TAU, torque: this.#torque }; }
}

export class OilGauge {
    constructor(io) { this.io = io; this.room = io.oil.port(io, 'P'); this.shown = 0; io.oil.before(seconds => { this.shown += (this.room.pressure - this.shown) * Math.min(1, seconds / .05); }); }
    frame() { const range = Number(this.io.properties.scaleBar); if (this.shown > range * 1.1) this.io.warn('gaugeOver', { value: Math.round(this.shown), most: range }); return { pressure: this.shown }; }
}

/** An output that gives a tenth of the supply at the beginning of its range and nine tenths at the end. */
class Ratio {
    constructor(io, isOn) { this.io = io; this.isOn = isOn; this.branch = io.branch('OUT', 'GND'); this.before = -1; }
    set(share) { const supply = this.io.volts('5V') - this.io.volts('GND'), volts = this.isOn() ? Math.round(supply * clamp(.1 + .8 * share, .05, .95) * 1000) / 1000 : -1; if (volts !== this.before) { this.before = volts; this.io.set(this.branch, volts < 0 ? 0 : 1 / 100, Math.max(0, volts)); } }
}
/** A transmitter of the pressure for mobile machines, as the DST P92S is. */
export class PressureSensor {
    constructor(io) { this.io = io; this.power = io.power('5V', 'GND', 4.5, 5.5); this.load = io.resistor('5V', 'GND', 1000); this.output = new Ratio(io, () => this.power.isOn); this.room = io.isWired('P') ? io.oil.port(io, 'P') : null; io.every(MS, () => this.output.set(this.pressure / this.io.properties.scaleBar)); }
    get pressure() { return this.room ? this.room.pressure : this.io.properties.pressure; }
    frame() { if (this.pressure > this.io.properties.scaleBar * 1.5) this.io.warn('gaugeOver', { value: Math.round(this.pressure), most: Number(this.io.properties.scaleBar) }); return { pressure: this.pressure, isOnHose: this.room !== null }; }
}
/** A contactless sensor of the angle on a pivot; the middle of its range is where the joint stands at zero. */
export class AngleSensor {
    #turned = null;
    constructor(io) { this.io = io; this.power = io.power('5V', 'GND', 4.5, 5.5); this.load = io.resistor('5V', 'GND', 500); this.output = new Ratio(io, () => this.power.isOn); io.every(MS, () => this.output.set(.5 + this.angle / this.io.properties.angleRange)); }
    get angle() { return this.#turned ?? this.io.properties.jointAngle; }
    /** The mechanics turns the joint. */
    turn(angle) { this.#turned = this.io.properties.isReversed ? -angle : angle; }
    frame() { return { angle: this.angle, isOnJoint: this.#turned !== null }; }
}
