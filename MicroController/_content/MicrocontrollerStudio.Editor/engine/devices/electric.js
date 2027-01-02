// Parts of plain electricity: what keeps energy, transistors, a bare relay and a lamp with a filament.
import { CONTACT, Resistor } from './basic.js';

const MS = 1e6;

/** An electrolytic capacitor: it has a plus, and a real one bursts when it is turned around. */
export class Electrolytic {
    constructor(io) { const { capacitance } = io.properties; this.io = io; this.store = io.capacitor('+', '-', capacitance * 1e-6, Math.min(5, 20 / capacitance)); }
    frame() {
        const { io } = this, volts = io.volts('+') - io.volts('-'), most = io.properties.maxVoltage;
        if (volts < -1) io.warn('reversed'); if (volts > most * 1.05) io.warn('overVoltage', { value: Math.round(volts * 10) / 10 });
        return { volts, charge: Math.max(0, Math.min(1, volts / most)) };
    }
}

export class CeramicCapacitor {
    constructor(io) { this.io = io; this.store = io.capacitor('1', '2', io.properties.capacitance * 1e-9, .02); }
    frame() { return { volts: this.io.volts('1') - this.io.volts('2') }; }
}

/** Above this voltage a winding tells that its current was cut off: a real transistor or a pin would be broken by it. */
const KICK = 60;

export class Coil {
    #worst = 0;
    constructor(io, pins = ['1', '2'], henries = io.properties.inductance * 1e-3, ohms = io.properties.resistance) {
        this.io = io; this.pins = pins; this.store = io.inductor(...pins, henries, ohms); this.side = io.resistor(...pins, Math.max(2000, ohms * 200));
        for (const pin of pins) io.watch(pin, () => { this.#worst = Math.max(this.#worst, Math.abs(io.volts(pins[0]) - io.volts(pins[1]))); });
    }
    get current() { return this.store.state; }
    /** The highest voltage since the last call; a jump above the supply is the kick of a cut current. */
    kick() { const value = this.#worst; this.#worst = 0; if (value > KICK) this.io.warn('kick', { value: Math.round(value) }); return value; }
    frame() { this.kick(); return { current: this.current }; }
}

export class TransformerPart {
    constructor(io) { const { inductance, turns, coupling, resistance, secondResistance } = io.properties; this.io = io; this.core = io.transformer('P1', 'P2', 'S1', 'S2', { henries: inductance, turns, coupling: coupling / 100, ohms: [resistance, secondResistance] }); }
    frame() { return { currents: this.core.parts.map(part => part.state) }; }
}

const DIODES = { '1N4001': [.72, .08, 1], '1N4148': [.66, .9, .2], '1N5819': [.3, .1, 1] };
export class Diode {
    constructor(io) { const [forward, ohms, limit] = DIODES[io.properties.model]; this.io = io; this.limit = limit; this.branch = io.diode('A', 'C', forward, ohms); }
    frame() { const { current } = this.io.take(this.branch); if (current > this.limit * 1.5) this.io.warn('partCurrent', { value: Math.round(current * 1000), most: this.limit * 1000 }); return { current }; }
}

const TRANSISTORS = { bc547: [false, .1], bc557: [true, .1], bd139: [false, 1.5], bd140: [true, 1.5] };
export class TransistorPart {
    constructor(io) { const [isPnp, limit] = TRANSISTORS[io.part.type]; this.io = io; this.limit = limit; this.inside = io.transistor('B', 'C', 'E', { gain: io.properties.gain, isPnp, ohms: limit > 1 ? .5 : 5 }); }
    change() { this.io.alter(this.inside, item => { item.gain = this.io.properties.gain; }); }
    frame() {
        const current = Math.abs(this.io.take(this.inside.out).current), base = Math.abs(this.inside.gate.current);
        if (current > this.limit * 1.2) this.io.warn('partCurrent', { value: Math.round(current * 1000), most: this.limit * 1000 });
        return { current, base, mode: this.inside.mode };
    }
}

/** The power transistor IRLZ44N: its channel opens with the voltage between G and S, without a current. Volts and ohms by its maker; 3.3 V open it well enough for a few amperes. */
const CHANNEL = [[1.5, 1e6], [2, 2], [2.5, .3], [3, .07], [3.3, .05], [4, .035], [5, .025], [10, .022]], BREAKS = 55;
export class PowerTransistor {
    #ohms = 1e6; #kicks = false;
    constructor(io) {
        this.io = io; this.channel = io.branch('D', 'S'); this.body = io.diode('S', 'D', .8, .01);
        // Above 55 volts the crystal itself lets the current of a cut winding go.
        this.wall = io.diode('D', 'S', BREAKS, .05); for (const pin of ['G', 'S']) io.watch(pin, () => this.#look()); io.watch('D', () => { if (io.volts('D') - io.volts('S') > BREAKS) this.#kicks = true; });
    }
    start() { this.#look(); }
    #look() {
        const volts = this.io.volts('G') - this.io.volts('S'), last = CHANNEL.length - 1; let ohms = volts >= CHANNEL[last][0] ? CHANNEL[last][1] : 1e6;
        for (let i = 1; i <= last; i++) { const [from, more] = CHANNEL[i - 1], [to, less] = CHANNEL[i]; if (volts >= from && volts < to) ohms = Math.exp(Math.log(more) + (Math.log(less) - Math.log(more)) * (volts - from) / (to - from)); }
        if (Math.abs(ohms / this.#ohms - 1) > .02) { this.#ohms = ohms; this.io.set(this.channel, ohms >= 1e6 ? 0 : 1 / ohms); }
    }
    frame() {
        const { current } = this.io.take(this.channel); if (Math.abs(current) > 47) this.io.warn('partCurrent', { value: Math.round(Math.abs(current) * 1000), most: 47000 }); if (this.#kicks) { this.#kicks = false; this.io.warn('kick', { value: BREAKS }); }
        return { current, mode: this.#ohms < 1 ? 1 : 0 };
    }
}

/** A potentiometer without names of a supply: a trimmer and a rheostat. */
export class Trimmer {
    constructor(io, [low, middle, high] = ['1', '2', '3']) { this.io = io; this.low = io.resistor(low, middle, 1); this.high = io.resistor(middle, high, 1); this.change(); }
    change() { const { value, resistance } = this.io.properties, least = Math.min(1, resistance / 500); this.io.set(this.low, 1 / Math.max(least, resistance * value / 100)); this.io.set(this.high, 1 / Math.max(least, resistance * (1 - value / 100))); }
}

export class Rheostat extends Trimmer {
    constructor(io) { super(io, ['A', 'W', 'B']); }
    frame() { const worst = Math.max(Math.abs(this.low.current), Math.abs(this.high.current)); if (worst > 1.6) this.io.warn('partCurrent', { value: Math.round(worst * 1000), most: 1500 }); return { current: worst }; }
}

/** A 5 V relay without a board: a coil of 83 Ω and one contact that changes its side. */
export class BareRelay {
    #isOn = false; #wanted = false; #turn = 0;
    constructor(io) {
        this.io = io; this.coil = new Coil(io, ['A1', 'A2'], .06, 83.3); this.closed = io.branch('COM', 'NC'); this.open = io.branch('COM', 'NO');
        io.every(.5 * MS, () => this.#look());
    }
    start() { this.io.set(this.closed, CONTACT); }
    #look() {
        const force = Math.abs(this.coil.current) * 83.3, isWanted = force > (this.#wanted ? .5 : 3.8); if (isWanted === this.#wanted) return;
        const turn = ++this.#turn, { io } = this; this.#wanted = isWanted;
        io.after((isWanted ? 5 : 2) * MS, () => { if (turn === this.#turn) io.set(isWanted ? this.closed : this.open, 0); });
        io.after((isWanted ? 9 : 4.5) * MS, () => { if (turn === this.#turn) { this.#isOn = isWanted; io.set(isWanted ? this.open : this.closed, CONTACT); } });
    }
    frame() { this.coil.kick(); const volts = Math.abs(this.io.volts('A1') - this.io.volts('A2')); if (Math.abs(this.coil.current) > .11) this.io.warn('overVoltage', { value: Math.round(volts * 10) / 10 }); return { isOn: this.#isOn, current: this.coil.current }; }
}

/** An incandescent lamp: a cold filament has a tenth of the resistance of a hot one, so the lamp takes a large current at first. */
export class FilamentLamp extends Resistor {
    #heat = 0; #isBurnt = false;
    constructor(io) { super(io); io.every(2 * MS, () => this.#warm(.002)); }
    get #hot() { const { voltage, power } = this.io.properties; return voltage ** 2 / power; }
    get ohms() { return (this.io.properties.voltage ** 2 / this.io.properties.power) * .1; }
    #warm(seconds) {
        if (this.#isBurnt) return;
        const { io } = this, { power } = io.properties, volts = io.volts('1') - io.volts('2'), share = volts * volts * this.branch.g / power;
        this.#heat = Math.max(0, this.#heat + (share - this.#heat ** 1.6) * seconds / .06);
        if (this.#heat > 1.9) { this.#isBurnt = true; io.set(this.branch, 0); io.warn('burnt'); return; }
        const next = 1 / (this.#hot * (.1 + .9 * this.#heat)); if (Math.abs(next / this.branch.g - 1) > .005) io.set(this.branch, next);
    }
    change() { }
    frame() { return { light: this.#isBurnt ? 0 : Math.min(1, this.#heat ** 2.4), isBurnt: this.#isBurnt }; }
}
