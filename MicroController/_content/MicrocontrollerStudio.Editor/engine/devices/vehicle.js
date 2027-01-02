// The units of a machine: its battery, the engine with what turns it and what it turns, the sensors on it, and the dashboard. The terminals have their numbers of DIN 72552.
import { along } from '../vehicle/block.js';
import { Diesel } from '../vehicle/diesel.js';
import { CONTACT } from './basic.js';
import { Coil, FilamentLamp } from './electric.js';

const MS = 1e6, clamp = (value, least, most) => Math.max(least, Math.min(most, value));
/** How many times 12 volts a part is made for. */
const timesOf = io => +io.properties.system / 12;
/** The engine of the circuit: what is screwed to an engine looks for it when the circuit runs. */
export const ENGINES = ['diesel-engine', 'petrol-engine'], engineOf = io => io.simulation.items.find(item => ENGINES.includes(item.part.type))?.device ?? null;

/** What a lead-acid battery of six cells gives at rest, from empty to full. */
const LEAD = [[0, 11.5], [10, 11.8], [30, 12], [50, 12.2], [70, 12.4], [90, 12.6], [100, 12.72]];
/** A battery of a machine: hundreds of amperes for the starter; while it is charged, its voltage goes up to that of the alternator and it takes less. */
export class CarBattery {
    #extra = 0; #shown = 0; #used = 0;
    constructor(io) { this.io = io; this.times = timesOf(io); this.inside = io.supply('-', '+', { volts: this.volts, ohms: .005 * this.times, limit: Infinity, isTwoWay: true }); io.every(5 * MS, () => this.#rest(.005)); }
    get charge() { return clamp(this.io.properties.charge + this.#used, 0, 100); }
    get volts() { return along(LEAD, this.charge) * this.times + this.#extra; }
    #rest(seconds) {
        const { current } = this.inside.branch, goal = current < 0 ? Math.min(2.2, -current * .035) * this.times : -Math.min(1.5, current * .002) * this.times;
        this.#extra += (goal - this.#extra) * (1 - Math.exp(-seconds / .3)); this.#used -= current * seconds / 36 / this.io.properties.capacity;
        if (Math.abs(this.volts - this.#shown) > .004) { this.#shown = this.volts; this.io.alter(this.inside, item => item.set({ volts: this.volts })); }
    }
    change(name) { if (name === 'charge') this.#used = 0; this.#shown = this.volts; this.io.alter(this.inside, item => item.set({ volts: this.volts })); }
    frame() { const { current } = this.io.take(this.inside.branch); if (Math.abs(current) > 1500) this.io.warn('shortCircuit'); return { volts: this.io.volts('+') - this.io.volts('-'), current, charge: this.charge }; }
}

/** A blade fuse of ISO 8820: it holds its own current for ever, twice as much for a second, six times for a tenth of a second. */
export class Fuse {
    #heat = 0; isBlown = false;
    constructor(io) { this.io = io; this.branch = io.resistor('1', '2', this.ohms); io.every(2 * MS, () => this.#warm(.002)); }
    get rating() { return +this.io.properties.rating; }
    get ohms() { return .08 / this.rating; }
    #warm(seconds) {
        if (this.isBlown) return; const share = (this.branch.current / this.rating) ** 2; this.#heat += (share - this.#heat) * (1 - Math.exp(-seconds / 2.4));
        if (this.#heat > 1.44) { this.isBlown = true; this.io.set(this.branch, 0); this.io.warn('fuse', { value: this.rating }); }
    }
    /** A click puts a new one in. */
    input(name, value) { if (name === 'pressed' && value && this.isBlown) { this.isBlown = false; this.#heat = 0; this.io.set(this.branch, 1 / this.ohms); } }
    frame() { return { isBlown: this.isBlown, current: this.branch.current }; }
}

/** The lock of the ignition: 15 has the voltage while the engine works, 50 only while the key is held in the last place. */
export class IgnitionSwitch {
    #isHeld = false;
    constructor(io) { this.io = io; this.run = io.branch('30', '15'); this.crank = io.branch('30', '50'); this.change(); }
    get key() { return this.#isHeld ? 'start' : this.io.properties.ignition; }
    input(name, value) { if (name === 'pressed') { this.#isHeld = value; this.change(); } }
    change() { const { key } = this; this.io.set(this.run, key === 'off' ? 0 : CONTACT * 5); this.io.set(this.crank, key === 'start' ? CONTACT * 5 : 0); }
    frame() { return { key: this.key }; }
}

/** A relay of ISO 7588: a coil between 85 and 86, a contact for 40 A that goes from 87a to 87. */
export class CarRelay {
    #isOn = false; #turn = 0;
    constructor(io) { this.io = io; this.times = timesOf(io); this.coil = new Coil(io, ['86', '85'], .3 * this.times ** 2, 85 * this.times ** 2); this.rest = io.branch('30', '87a'); this.work = io.branch('30', '87'); io.every(MS, () => this.#look()); }
    start() { this.io.set(this.rest, 200); }
    #look() {
        const volts = Math.abs(this.coil.current) * 85 * this.times, isOn = volts > (this.#isOn ? 2 : 7.2); if (isOn === this.#isOn) return; this.#isOn = isOn;
        const turn = ++this.#turn, { io } = this; io.set(isOn ? this.rest : this.work, 0); io.after(3 * MS, () => { if (turn === this.#turn) io.set(isOn ? this.work : this.rest, 200); });
    }
    frame() { this.coil.kick(); const current = Math.abs(this.work.current) + Math.abs(this.rest.current); if (current > 60) this.io.warn('partCurrent', { value: Math.round(current * 1000), most: 40000 }); return { isOn: this.#isOn, current }; }
}

/** The engine. Its fuel rack is moved by an electric actuator: the more current, the more fuel, and without a current a spring stops the engine. */
export class DieselEngine {
    #units = []; #before = 0;
    constructor(io) { this.io = io; this.times = timesOf(io); this.model = new Diesel(io.properties.model); this.ohms = this.times === 1 ? 3.3 : 7.25; this.coil = new Coil(io, ['ACT+', 'ACT-'], .01 * this.times, this.ohms); io.every(MS, () => this.#go(.001)); }
    start() {
        if (engineOf(this.io) !== this) this.io.warn('oneEngine');
        this.#units = this.io.simulation.items.map(item => item.device).filter(device => device.isOnEngine);
    }
    #go(seconds) {
        const { io, model } = this, { load, hasOilLeak, isClogged } = io.properties, full = 12 * this.times / this.ohms, before = model.turns; let others = 0, glow = 0;
        for (const unit of this.#units) { others += unit.turn?.(model.speed, seconds) ?? 0; glow = Math.max(glow, unit.glow ?? 0); }
        // The spring holds until a fifth of the current; at nine tenths the rack is at its end.
        model.go(seconds, { rack: (Math.abs(this.coil.current) / full - .2) / .7, load: load / 100, others, glow, hasLeak: hasOilLeak, isClogged });
        for (const unit of this.#units) unit.passed?.(before, model.turns, seconds);
    }
    frame() {
        const { io, model } = this, { speed, coolant, oil, fuel, torque, rack } = model; this.coil.kick(); if (speed > 700 && oil < .4 && model.level < .2) io.warn('noOil'); if (coolant > 112) io.warn('hotEngine', { value: Math.round(coolant) }); if (speed > 3300) io.warn('fastEngine', { value: Math.round(speed) });
        const turned = model.turns - this.#before; this.#before = model.turns; return { speed, coolant, oil, fuel, torque, rack, turn: model.turns % 1, turned, isRunning: model.isRunning };
    }
}

/** Quick glow plugs in the swirl chambers of a diesel, one for a cylinder. They take most of their current cold, and the metal around them is their other pole. */
export class GlowPlugs {
    isOnEngine = true; glow = 20; #told = 0;
    constructor(io) { this.io = io; this.plugs = io.branch('+', '31'); io.every(10 * MS, () => this.#go(.01)); }
    start() { this.#set(); }
    /** A plug has 0.9 ohms cold and 1.4 red-hot. */
    #set() { this.#told = this.glow; this.io.set(this.plugs, this.io.properties.plugs / (.9 + this.glow / 900 * .5)); }
    #go(seconds) {
        const { io } = this, watts = Math.abs((io.volts('+') - io.volts('31')) * this.plugs.current) / io.properties.plugs; this.glow = Math.min(1300, this.glow + (watts / 9 * 82 - (this.glow - 20)) / 3.5 * seconds);
        if (Math.abs(this.glow - this.#told) > 12) this.#set(); if (this.glow > 1150) io.warn('glowHot', { value: Math.round(this.glow) });
    }
    frame() { const { current } = this.io.take(this.plugs); return { glow: this.glow, current: Math.abs(current) }; }
}

/** A starter with its solenoid: 50 pulls the gear into the flywheel and joins 30 with the motor. It turns the engine until the engine runs away from it. */
export class Starter {
    isOnEngine = true; #isIn = false; #free = 0; #over = 0;
    constructor(io) { this.io = io; this.times = timesOf(io); this.solenoid = io.resistor('50', '31', 1.1 * this.times ** 2); this.motor = io.branch('30', '31'); this.ohms = .012 * this.times ** 2; this.force = .4 * this.times; }
    start() { if (!engineOf(this.io)) this.io.every(MS, () => { this.#free = Math.max(0, this.#free + ((this.turn(this.#free * 30 / Math.PI) ?? 0) - 4 - this.#free * .3) / .2 * .001); }); }
    /** Gives the torque at the crankshaft, in N·m. */
    turn(speed) {
        const { io, times } = this, pull = (io.volts('50') - io.volts('31')) / times, isIn = pull > (this.#isIn ? 3 : 7), behind = Math.round(Math.max(0, speed * Math.PI / 30 * this.force) * 50) / 50, isOver = behind > io.volts('30') - io.volts('31');
        this.#over = isIn && isOver ? this.#over + .001 : 0; if (this.#over > 2) io.warn('starterHeld');
        if (isIn !== this.#isIn || isIn && (isOver ? this.motor.g : this.motor.g === 0 || behind !== this.motor.e)) { this.#isIn = isIn; this.motor.e = behind; io.set(this.motor, isIn && !isOver ? 1 / this.ohms : 0, isIn && !isOver ? behind : 0); }
        return isIn && !isOver ? Math.max(0, this.motor.current) * this.force : 0;
    }
    frame() { const { current } = this.io.take(this.motor); return { isOn: this.#isIn, current }; }
}

/** The teeth of the wheel on the crankshaft: sixty places, and the last two are empty, so that the board knows where the shaft is. */
const TEETH = 60, GAP = 2;
/** Plans what happens when a shaft passes the marks at whole numbers between two places. */
export const between = (io, from, to, seconds, happens) => { for (let mark = Math.floor(from) + 1, count = 0; mark <= to && count < 2000; mark++, count++) io.after((mark - from) / (to - from) * seconds * 1e9, () => happens(mark)); };

/** An alternator with its regulator. The lamp at D+ gives it the first current; when it charges, D+ has the voltage of B+ and the lamp goes out. W gives the frequency of one winding. */
export class Alternator {
    isOnEngine = true; #isCharging = false; #limit = 0; #phase = 0;
    constructor(io) {
        this.io = io; this.times = timesOf(io); this.volts = 14.2 * this.times; this.top = this.times === 1 ? 110 : 60; this.output = io.supply('B-', 'B+', { volts: 0, ohms: .01 * this.times, limit: 1, isTwoWay: false });
        this.lamp = io.resistor('D+', 'B-', 9 * this.times ** 2); this.wave = io.branch('W', 'B-'); this.hasWave = io.isWired('W');
    }
    start() { if (!engineOf(this.io)) this.io.every(MS, () => this.turn(0)); }
    turn(speed) {
        const { io, output } = this, isOn = this.#isCharging ? speed > 450 : speed > 600 && io.volts('D+') - io.volts('B-') > .8 * this.times || speed > 2400, limit = isOn ? this.top * (1 - Math.exp(-(speed - 400) / 650)) : 0;
        if (isOn !== this.#isCharging) { this.#isCharging = isOn; io.set(this.lamp, isOn ? 2 : 1 / (9 * this.times ** 2), isOn ? this.volts : 0); }
        if (Math.abs(limit - this.#limit) > .5 || !isOn && this.#limit) { this.#limit = limit; io.alter(output, item => item.set({ volts: isOn ? this.volts : 0, limit: Math.max(.01, limit) })); }
        const power = isOn ? Math.max(0, output.branch.current) * this.volts : 0; return -power / .62 / Math.max(40, speed * Math.PI / 30);
    }
    /** Six pairs of poles, and a belt that turns it 2.6 times as fast as the engine. */
    passed(from, to, seconds) { if (this.hasWave && to > from) between(this.io, from * 31.2, to * 31.2, seconds, mark => this.io.set(this.wave, 1 / 20, mark % 2 ? this.volts * .9 : 0)); }
    frame() { const { current } = this.io.take(this.output.branch); return { isCharging: this.#isCharging, current, volts: this.io.volts('B+') - this.io.volts('B-') }; }
}

/** The Hall sensor Bosch Mini-HA-P at a wheel with 60-2 teeth: its output is an open collector, low over a tooth. */
export class SpeedSensor {
    isOnEngine = true; #turns = 0; #isLow = false;
    constructor(io) { this.io = io; this.power = io.power('US', 'GND', 4.5, 18); this.output = io.branch('SIG', 'GND'); }
    start() { if (!engineOf(this.io)) this.io.every(MS, () => { const from = this.#turns; this.#turns += this.io.properties.shaftSpeed / 60000; this.passed(from, this.#turns, .001); }); }
    passed(from, to, seconds) { if (to > from) between(this.io, from * TEETH * 2, to * TEETH * 2, seconds, mark => { const place = (mark % (TEETH * 2) + TEETH * 2) % (TEETH * 2), isLow = this.power.isOn && place % 2 === 0 && place < (TEETH - GAP) * 2; if (isLow !== this.#isLow) { this.#isLow = isLow; this.io.set(this.output, isLow ? 1 / 40 : 0); } }); }
    frame() { return { isOn: this.#isLow }; }
}

/** The sensor Bosch 0 280 130 026 in the coolant, by the table of its maker: degrees and ohms. */
export const COOLANT = [[-40, 45313], [-30, 26114], [-20, 15462], [-10, 9397], [0, 5896], [10, 3792], [20, 2500], [30, 1707], [40, 1175], [50, 834], [60, 596], [70, 436], [80, 323], [90, 243], [100, 187], [110, 144], [120, 113], [130, 89]];
/** The sender VDO for 0–10 bar: bar and ohms, as its owners have measured them. */
export const PRESSURE = [[0, 10], [2, 52], [4, 90], [6, 124], [8, 156], [10, 184]];
/** The senders of VDO with two known ends: 40–120 °C and an empty and a full tank. */
const DEGREES = [[40, 287.4], [60, 134], [80, 69.1], [100, 38.6], [120, 22.7]], TANK = [[0, 3], [100, 180]];
export const logarithmic = (table, x) => Math.exp(along(table.map(([at, ohms]) => [at, Math.log(ohms)]), x));

/** A resistance that follows the engine, or its own property when there is no engine. */
class Sender {
    #shown = 0;
    constructor(io, pins) { this.io = io; this.branch = io.resistor(...pins, this.ohms); this.#shown = this.ohms; io.every(20 * MS, () => this.change()); }
    change() { const { ohms } = this; if (this.isBroken !== this.wasBroken || Math.abs(ohms / this.#shown - 1) > .002) { this.wasBroken = this.isBroken; this.#shown = ohms; this.io.set(this.branch, this.isBroken ? 0 : 1 / ohms); } }
    get isBroken() { return this.io.properties.isBroken ?? false; }
    frame() { return { value: this.value, ohms: this.ohms, isBroken: this.isBroken }; }
}

export class CoolantSensor extends Sender {
    constructor(io) { super(io, ['1', '2']); }
    get value() { return engineOf(this.io)?.model.coolant ?? this.io.properties.temperature; }
    get ohms() { return logarithmic(COOLANT, this.value); }
}

/** The oil sender VDO 360-081-030-009C: G is a resistance to the body, WK a contact to the body that is closed below half a bar. */
export class OilSender extends Sender {
    #isLow = null;
    constructor(io) { super(io, ['G', 'M']); this.contact = io.branch('WK', 'M'); }
    get value() { return engineOf(this.io)?.model.oil ?? this.io.properties.pressure; }
    get ohms() { return along(PRESSURE, this.value); }
    change() { super.change(); const isLow = this.value < (this.#isLow ? .55 : .5); if (this.contact && isLow !== this.#isLow) { this.#isLow = isLow; this.io.set(this.contact, isLow ? CONTACT : 0); } }
    start() { this.change(); }
}

export class FuelSender extends Sender {
    constructor(io) { super(io, ['G', 'M']); }
    get value() { return this.io.properties.fuelLevel; }
    get ohms() { return along(TANK, this.value); }
}

/** The pedal of a modern machine: two potentiometers with their own wires. The second one always gives half of the first, so a board sees when one of them is broken. */
export class Pedal {
    constructor(io) { this.io = io; this.tracks = [['VCC1', 'SIG1', 'GND1', 1200], ['VCC2', 'SIG2', 'GND2', 1700]].map(([high, middle, low, ohms]) => ({ ohms, low: io.resistor(low, middle, ohms), high: io.resistor(middle, high, ohms) })); this.place = io.properties.value; this.#draw(); io.every(10 * MS, () => this.#press()); }
    input(name, value) { if (name === 'pressed') this.#isHeld = value; }
    change() { this.place = this.io.properties.value; this.#draw(); }
    /** A key presses it softly, as a foot does. */
    #press() { const goal = this.#isHeld ? 100 : this.io.properties.value; if (this.place === goal) return; this.place += clamp(goal - this.place, -5, 1.6); this.#draw(); }
    #isHeld = false;
    frame() { return { place: this.place / 100 }; }
    #draw() { const share = .15 + this.place / 100 * .7; this.tracks.forEach(({ ohms, low, high }, i) => { const at = i ? share / 2 : share; this.io.set(low, 1 / (ohms * at)); this.io.set(high, 1 / (ohms * (1 - at))); }); }
}

/** What the dials show: the two ends of the scale and the resistance of the sender at a value; null is a voltmeter. */
export const DIALS = { pressure: [0, 10, value => along(PRESSURE, value)], temperature: [40, 120, value => logarithmic(DEGREES, value)], fuel: [0, 100, value => along(TANK, value)], voltage: [8, 16, null] };
/** A gauge with a needle for the senders of VDO: it measures the resistance between G and the minus through its own coil. */
export class SenderGauge {
    #share = 0;
    constructor(io) { this.io = io; this.times = timesOf(io); this.ohms = 120 * this.times; this.coil = io.resistor('+', 'G', this.ohms); io.resistor('+', '-', 300 * this.times); this.light = io.resistor('L', '-', 120 * this.times ** 2); io.every(10 * MS, () => this.#move(.01)); }
    #move(seconds) {
        const { io, times } = this, supply = io.volts('+') - io.volts('-'), [least, most, ohms] = DIALS[io.properties.scale]; let goal = -.06;
        if (supply > 6 * times) {
            if (!ohms) goal = (supply / times - least) / (most - least);
            else { const volts = io.volts('G') - io.volts('-'), found = volts >= supply * .98 ? Infinity : this.ohms * volts / (supply - volts); let low = 0, high = 1; const isRising = ohms(most) > ohms(least); for (let i = 0; i < 12; i++) { const middle = (low + high) / 2; if (ohms(least + (most - least) * middle) < found === isRising) low = middle; else high = middle; } goal = (low + high) / 2; if (found === Infinity) goal = isRising ? 1.06 : -.06; else if (isRising ? found < ohms(least) * .5 : found < ohms(most) * .5) goal = isRising ? -.06 : 1.06; }
        }
        this.#share += (clamp(goal, -.06, 1.06) - this.#share) * (1 - Math.exp(-seconds / .35));
    }
    frame() { return { share: this.#share, light: clamp((this.io.volts('L') - this.io.volts('-')) / (12 * this.times), 0, 1) }; }
}

/** The stepper of a dashboard, X27.168: two coils at sixty degrees, and a gear of 180 to 1. A turn of the field is two degrees of the needle, so six states of four pins make steps of a third of a degree. */
const SIDE = Math.sqrt(3) / 2, SWEEP = 315;
export class NeedleStepper {
    #angle = 0; #goal = 0; #from = 0; #phase = null; #isLost = false;
    constructor(io) { this.io = io; this.coils = [['1', '2'], ['3', '4']].map(pins => io.resistor(...pins, 280)); for (const pin of ['1', '2', '3', '4']) io.watch(pin, () => this.#look()); }
    start() { this.#look(); }
    #go() { const seconds = (this.io.now - this.#from) / 1e9; this.#from = this.io.now; const far = this.#goal - this.#angle; this.#angle += Math.sign(far) * Math.min(Math.abs(far), 600 * seconds); }
    #look() {
        this.#go(); const [a, b] = this.coils.map(coil => coil.current * 280 / 5), x = a + b / 2, y = b * SIDE; if (Math.hypot(x, y) < .25) { this.#phase = null; return; }
        // The needle goes to the nearest place where the field holds it. At the ends of the scale it stands against a stop, and the steps are lost there on purpose.
        const phase = Math.atan2(y, x) / Math.PI, near = phase + 2 * Math.round((this.#angle - phase) / 2); if (this.#phase !== null && Math.abs(this.#goal - this.#angle) > 1) this.#isLost = true; this.#phase = phase; this.#goal = clamp(near, 0, SWEEP);
    }
    frame() { this.#go(); if (this.#isLost) this.io.warn('stepsLost', { value: 100 }); return { angle: this.#angle, share: this.#angle / SWEEP }; }
}

/** A warning lamp of a dashboard, with a picture of ISO 2575 on it: a bulb of 1.2 W, as in the lamp of the alternator, which gets its first current through it. */
export class WarningLamp extends FilamentLamp { }
