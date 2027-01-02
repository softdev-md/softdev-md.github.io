// A petrol engine and what is screwed to it: the throttle, the injectors, the coils, the pump, and the sensors that its control unit needs. The parts of a cylinder know its number.
import { along } from '../vehicle/block.js';
import { Petrol, TOP } from '../vehicle/petrol.js';
import { COOLANT, between, engineOf, logarithmic } from './vehicle.js';

const MS = 1e6, clamp = (value, least, most) => Math.max(least, Math.min(most, value)), find = (io, type) => io.simulation.items.find(item => item.part.type === type)?.device ?? null;
/** N·m of the brake of a test bench at a hundred percent. */
const BRAKE = 155;

/** The engine itself. Its pin is the earth strap. */
export class PetrolEngine {
    #units = []; #before = 0; #at = 0; #knocks = 0;
    constructor(io) { this.io = io; this.model = new Petrol(); io.every(MS, () => this.#go(.001)); }
    start() {
        const { io } = this; if (engineOf(io) !== this) io.warn('oneEngine'); this.#units = io.simulation.items.map(item => item.device).filter(device => device.isOnEngine);
        this.throttle = find(io, 'throttle'); this.pump = find(io, 'fuel-pump');
    }
    /** The pressure at the injectors in bar. A circuit without a pump gets it from nowhere, so that a bench stays simple. */
    get fuelPressure() { return this.pump ? this.pump.pressure : 3; }
    #go(seconds) {
        const { io, model } = this, { load, hasOilLeak, isClogged } = io.properties, before = model.turns; let others = 0; for (const unit of this.#units) others += unit.turn?.(model.speed, seconds) ?? 0;
        this.#at = io.now; model.go(seconds, { area: this.throttle?.area ?? 3e-5, others, load: load / 100 * BRAKE, hasLeak: hasOilLeak, isClogged }); for (const unit of this.#units) unit.passed?.(before, model.turns, seconds);
    }
    inject(cylinder, grams) { this.model.inject(cylinder, grams); }
    spark(cylinder, energy) { return this.model.spark(cylinder, energy, (this.io.now - this.#at) / MS); }
    frame() {
        const { io, model } = this, { speed, coolant, oil, fuel, torque, manifold } = model; if (speed > 700 && oil < .4 && model.level < .2) io.warn('noOil'); if (coolant > 112) io.warn('hotEngine', { value: Math.round(coolant) });
        if (model.knocks - this.#knocks > 2) io.warn('knock'); this.#knocks = model.knocks; const turned = model.turns - this.#before; this.#before = model.turns; return { speed, coolant, oil, fuel, torque, manifold, lambda: model.lambda, turn: model.turns % 1, turned, isRunning: model.isRunning };
    }
}

/** The throttle body Bosch DV-E5: a motor of direct current turns the plate against a spring, and two sensors go against each other. Without a current the spring keeps the plate a little open, so that the car can still crawl. */
const REST = 10, END = 90, GAIN = 260, RUB = .12;
export class Throttle {
    angle = REST;
    constructor(io) {
        this.io = io; this.motor = io.inductor('M+', 'M-', 1e-3, 1.8).branch; this.power = io.power('P+', 'P-', 2.5, 5.5); this.ways = [io.branch('S1', 'P-'), io.branch('S2', 'P-')]; io.resistor('P+', 'P-', 1200); this.size = io.properties.throttleBore / 1000; this.shown = null; io.every(MS, () => this.#go(.001));
    }
    get area() { return Math.PI * this.size ** 2 / 4 * (1 - Math.cos(this.angle * Math.PI / 180)) + 5e-6; }
    #go(seconds) {
        const { io, angle } = this, { current } = io.take(this.motor); if (!io.properties.isStuck) {
            // The spring pulls to its rest from both sides, and the plate goes only when it is pushed by more than the friction of its gear.
            const spring = Math.abs(angle - REST) < .3 ? (angle - REST) : Math.sign(angle - REST) * (.3 + Math.abs(angle - REST) / END * .8), push = current - spring, free = Math.sign(push) * Math.max(0, Math.abs(push) - RUB); this.angle = clamp(angle + clamp(free * GAIN, -1100, 1100) * seconds, 0, END);
        }
        const supply = this.power.isOn ? io.volts('P+') - io.volts('P-') : 0, level = Math.round(this.angle * 20) / 20, key = `${level} ${supply.toFixed(2)}`; if (key === this.shown) return; this.shown = key;
        const share = .1 + level / END * .8; this.ways.forEach((way, i) => io.set(way, supply ? 1 / 500 : 0, supply * (i ? 1 - share : share)));
    }
    frame() { const { current } = this.motor; if (Math.abs(current) > 10) this.io.warn('partCurrent', { value: Math.round(Math.abs(current) * 1000), most: 10000 }); return { angle: this.angle, current }; }
}

/** How long the needle of an injector needs until it opens, in milliseconds by the voltage. Bosch tells only that there is such a delay; the numbers are usual ones. */
const DELAY = [[6, 3.2], [8, 1.75], [10, 1.15], [12, .8], [14, .6], [16, .48]];
/** An injector Bosch EV 14 with 12 ohms: its flow is told for a pressure of 3 bar. */
export class Injector {
    isOnEngine = true; #since = null; #volts = 0; #open = 0;
    constructor(io) { this.io = io; this.branch = io.resistor('1', '2', 12); for (const pin of ['1', '2']) io.watch(pin, () => this.#look()); }
    start() { this.engine = engineOf(this.io); this.#look(); }
    #look() {
        const { io } = this, volts = Math.abs(io.volts('1') - io.volts('2')), isOn = volts > (this.#since === null ? 5 : 2.5); if (isOn === (this.#since !== null)) { if (isOn) this.#volts = volts; return; }
        if (isOn) { this.#since = io.now; this.#volts = volts; return; }
        const time = (io.now - this.#since) / MS, net = Math.max(0, time - along(DELAY, this.#volts)), { staticFlow: flow, cylinder, isDirty } = io.properties; this.#since = null; this.#open += time;
        if (net && this.engine?.inject) this.engine.inject(+cylinder, +flow / 60000 * net * Math.sqrt(Math.max(0, this.engine.fuelPressure) / 3) * (isDirty ? .55 : 1));
    }
    frame(seconds) { const open = this.#open; this.#open = 0; if (this.#since !== null && this.io.now - this.#since > 400 * MS) this.io.warn('injectorOpen'); return { share: this.#since !== null && !open ? 1 : clamp(open / 1000 / (seconds || .016), 0, 1) }; }
}

/** The coil Bosch P65-T with its transistor: amperes and the energy of the spark in joules, by the table of its maker. */
const ENERGY = [[0, 0], [3, .01], [5, .0337], [5.5, .042], [6, .0489], [6.5, .0559], [7, .0636], [7.5, .0719]], OHMS = 1.24, GROWS = 3.2;
export class IgnitionCoil {
    isOnEngine = true; #since = null; #sparks = 0; #told = 0;
    constructor(io) { this.io = io; this.input = io.resistor('S', 'GND', 270); this.coil = io.branch('UB', 'GND'); io.watch('S', () => this.#look()); }
    start() { this.engine = engineOf(this.io); this.#look(); }
    #look() {
        const { io } = this, volts = io.volts('S') - io.volts('GND'), isOn = volts > (this.#since === null ? 2 : 1); if (isOn === (this.#since !== null)) return;
        if (isOn) { this.supply = io.volts('UB') - io.volts('GND'); this.#since = io.now; const turn = ++this.#told; io.set(this.coil, this.supply > 5 ? 1 / 4 : 0); io.after(25 * MS, () => { if (this.#told === turn && this.#since !== null) { io.warn('coilLong'); io.set(this.coil, 1 / OHMS); } }); return; }
        const time = (io.now - this.#since) / MS, amperes = this.supply / OHMS * (1 - Math.exp(-time / GROWS)), energy = io.properties.isDead ? 0 : along(ENERGY, amperes); this.#since = null; this.#told++; io.set(this.coil, 0);
        if (energy > .012) { this.#sparks++; this.advance = this.engine?.spark?.(+io.properties.cylinder, energy) ?? null; }
    }
    frame() { const count = this.#sparks; this.#sparks = 0; return { isSparking: count > 0, advance: this.advance }; }
}

/** The pump in the tank with its pressure regulator. It fills the rail in a quarter of a second. */
export class FuelPump {
    pressure = 0;
    constructor(io) { this.io = io; this.motor = io.resistor('+', '-', 2.6); io.every(5 * MS, () => this.#go(.005)); }
    #go(seconds) { const { io } = this, volts = io.volts('+') - io.volts('-'), goal = volts > 5 ? +io.properties.railPressure * clamp((volts - 4) / 5, 0, 1) : 0; this.pressure += (goal - this.pressure) * (1 - Math.exp(-seconds / (goal > this.pressure ? .08 : 6))); }
    frame() { return { pressure: this.pressure, isOn: Math.abs(this.motor.current) > 1, current: this.motor.current }; }
}

/** The Hall sensor at the camshaft: low for the turn of the crankshaft in the middle of which the first cylinder fires. With the gap of the crank wheel it tells which cylinder comes next. */
export class CamSensor {
    isOnEngine = true; #turns = 0; #isLow = false;
    constructor(io) { this.io = io; this.power = io.power('US', 'GND', 4.5, 18); this.output = io.branch('SIG', 'GND'); }
    start() { if (!engineOf(this.io)) this.io.every(MS, () => { const from = this.#turns; this.#turns += this.io.properties.shaftSpeed / 60000; this.passed(from, this.#turns, .001); }); this.#show(Math.floor(this.#place(engineOf(this.io)?.model.turns ?? 0))); }
    #place(turns) { return turns - TOP + .5; }
    #show(mark) { const isLow = this.power.isOn && (mark % 2 + 2) % 2 === 0; if (isLow !== this.#isLow) { this.#isLow = isLow; this.io.set(this.output, isLow ? 1 / 40 : 0); } }
    passed(from, to, seconds) { if (to > from) between(this.io, this.#place(from), this.#place(to), seconds, mark => this.#show(mark)); else this.#show(Math.floor(this.#place(to))); }
    frame() { return { isOn: this.#isLow }; }
}

/** The sensor Bosch PST 1 in the manifold: 4.048 V for a bar with a supply of 5 V, and a thermistor in the air. */
export class ManifoldSensor {
    #shown = null;
    constructor(io) { this.io = io; this.power = io.power('5V', 'GND', 4, 5.6); io.resistor('5V', 'GND', 560); this.output = io.branch('P', 'GND'); this.heat = io.resistor('T', 'GND', this.ohms); io.every(MS, () => this.#look()); }
    start() { this.engine = engineOf(this.io); this.#look(); }
    get model() { return this.engine?.model.manifold === undefined ? null : this.engine.model; }
    get pressure() { return this.model?.manifold ?? this.io.properties.airPressure / 100; }
    get temperature() { return this.model?.intake ?? this.io.properties.temperature; }
    get ohms() { return logarithmic(COOLANT, this.temperature); }
    #look() {
        const { io } = this, supply = this.power.isOn ? io.volts('5V') - io.volts('GND') : 0, volts = supply ? clamp((this.pressure * 4.048 - .00476) / 5, .08, .93) * supply : 0, steps = Math.round(volts * 400); if (steps === this.#shown) return;
        this.#shown = steps; io.set(this.output, supply ? 1 / 100 : 0, steps / 400); io.set(this.heat, 1 / this.ohms);
    }
    frame() { return { pressure: this.pressure, temperature: this.temperature }; }
}

/** A lambda sensor that jumps: 0.9 V when there is too much fuel, 0.1 V when there is too much air. It works only when it is hot, so it has a heater. */
export class LambdaSensor {
    heat = 20; #share = 0; #shown = null; #late = [];
    constructor(io) { this.io = io; this.heater = io.resistor('H+', 'H-', 9); this.cell = io.supply('GND', 'SIG', { volts: 0, ohms: 5e6, limit: Infinity, isTwoWay: true }); io.every(5 * MS, () => this.#go(.005)); }
    start() { this.engine = engineOf(this.io); }
    get isHot() { return this.heat > 350; }
    #go(seconds) {
        const { io } = this, model = this.engine?.model, hasFire = model?.lambda !== undefined, volts = Math.abs(io.volts('H+') - io.volts('H-')), exhaust = hasFire && model.isRunning ? 1 : 0; this.heat += (volts ** 2 / 9 * 32 + exhaust * 180 + 20 - this.heat) * (1 - Math.exp(-seconds / 5));
        // The gas needs a tenth of a second to come here. A cylinder without a fire sends only air.
        this.#late.push(hasFire ? 1 / Math.max(.5, model.lambda) : 1 / io.properties.lambda); if (this.#late.length > 20) this.#share += (this.#late.shift() - this.#share) * (1 - Math.exp(-seconds / .05));
        const open = .5 + .5 * Math.tanh((this.#share - 1) * 60), shown = this.isHot ? Math.round((.1 + .8 * open) * 200) / 200 : -1; if (shown === this.#shown) return; this.#shown = shown; io.alter(this.cell, item => item.set(shown < 0 ? { volts: 0, ohms: 5e6 } : { volts: shown, ohms: 800 }));
    }
    get volts() { return Math.max(0, this.#shown ?? 0); }
    frame() { return { heat: this.heat, isHot: this.isHot, volts: this.volts }; }
}
