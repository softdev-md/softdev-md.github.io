// Sources and converters of voltage.
const MS = 1e6;
const clamp = (value, least, most) => Math.max(least, Math.min(most, value));

/** A source with the pins + and -; the heirs tell its voltage, its inner resistance and the largest current. */
class Source {
    constructor(io, { ohms, limit = Infinity, isTwoWay = true }) { this.io = io; this.inside = io.supply('-', '+', { volts: this.volts, ohms, limit, isTwoWay }); }
    get volts() { return this.io.properties.voltage; }
    change() { this.io.alter(this.inside, item => item.set({ volts: this.volts })); }
    frame() { const { current } = this.io.take(this.inside.branch); return { volts: this.io.volts('+') - this.io.volts('-'), current }; }
}

/** What a cell gives for its charge, from empty to full: a steep end, a long flat part and a rise. */
const curve = (points, share) => { const place = clamp(share, 0, 1) * (points.length - 1), i = Math.min(points.length - 2, Math.floor(place)); return points[i] + (points[i + 1] - points[i]) * (place - i); };
const ALKALINE = [.8, 1.08, 1.17, 1.22, 1.26, 1.3, 1.34, 1.39, 1.44, 1.5, 1.58], LITHIUM = [3, 3.45, 3.58, 3.65, 3.7, 3.76, 3.84, 3.93, 4.02, 4.1, 4.2];
const CELLS = {
    'battery-aa': { curve: ALKALINE, ohms: .15, most: 3 }, 'battery-18650': { curve: LITHIUM, ohms: .045, most: 10 },
    'battery-9v': { curve: ALKALINE, ohms: .35, most: .6, cells: 6 }, 'battery-cr2032': { curve: ALKALINE.map(volts => volts * 1.94), ohms: 20, most: .02, cells: 1 },
};

/** Cells in a row: the voltage falls with the charge and with the current. */
export class Cells extends Source {
    constructor(io) { const kind = CELLS[io.part.type]; super(io, { ohms: kind.ohms * (kind.cells ?? +io.properties.cells), isTwoWay: true }); this.kind = kind; }
    get count() { return CELLS[this.io.part.type].cells ?? +this.io.properties.cells; }
    get isOn() { return this.io.properties.isOn ?? true; }
    get volts() { return this.isOn ? this.count * curve(CELLS[this.io.part.type].curve, this.io.properties.charge / 100) : 0; }
    frame() { const state = super.frame(); if (Math.abs(state.current) > this.kind.most * 1.5) this.io.warn('partCurrent', { value: Math.round(Math.abs(state.current) * 1000), most: this.kind.most * 1000 }); return { ...state, isOn: this.isOn, full: this.volts }; }
}

/** A bench supply: it holds the voltage, and with a large load the current; its protection can switch the output off instead. */
export class BenchSupply extends Source {
    isTripped = false;
    constructor(io) { super(io, { ohms: .01, limit: io.properties.limit, isTwoWay: false }); this.change(); io.every(MS, () => { if (io.properties.hasProtection && this.inside.isLimited && !this.isTripped) { this.isTripped = true; this.change(); } }); }
    get volts() { return this.io.properties.isOn && !this.isTripped ? this.io.properties.voltage : 0; }
    change(name) { if (name === 'isOn' || name === 'hasProtection') this.isTripped = false; this.io.alter(this.inside, item => item.set({ volts: this.volts, limit: this.io.properties.limit })); }
    input(name, value) { if (name === 'pressed' && value) { this.isTripped = false; this.change(); } }
    frame() { return { ...super.frame(), isOn: this.volts > 0, isLimited: this.inside.isLimited, isTripped: this.isTripped }; }
}

/** An alternating voltage of any frequency from 0.1 Hz to 1 kHz. */
export class AlternatingSource {
    constructor(io) { this.io = io; this.inside = io.wave('N', 'L', io.properties.resistance, seconds => this.at(seconds), 1 / io.properties.frequency); }
    at(seconds) { const { voltage, frequency, phase } = this.io.properties; return voltage * Math.SQRT2 * Math.sin(2 * Math.PI * (frequency * seconds + phase / 360)); }
    change() { this.io.alter(this.inside, item => { item.period = 1 / this.io.properties.frequency; }); }
    frame() { return { volts: this.io.volts('L') - this.io.volts('N'), current: this.inside.branch.current }; }
}

/** The converters: the range of the input, where a real one breaks, the largest current and the share of the energy that comes through. */
const CONVERTERS = { lm2596: { least: 4.5, most: 40, limit: 3, yield: .85 }, xl6009: { least: 5, most: 32, limit: 2, yield: .88, isBoost: true }, xl4015: { least: 8, most: 38, limit: 5, yield: .92 } };

/** A converter with a coil inside: it takes as much power as it gives, and a little more. */
export class Converter {
    #isBurnt = false; #volts = 0;
    constructor(io) {
        this.io = io; this.kind = CONVERTERS[io.part.type]; this.input = io.branch('IN+', 'IN-'); this.output = io.supply('OUT-', 'OUT+', { volts: 0, ohms: .03, limit: this.limit });
        io.watch('IN+', () => this.#look()); io.every(MS, () => this.#look());
    }
    get limit() { return Math.min(this.kind.limit, this.io.properties.limit ?? Infinity); }
    start() { this.#look(); }
    change() { this.#look(); }
    #look() {
        const { io, kind, output } = this, { voltage } = io.properties, input = io.volts('IN+') - io.volts('IN-');
        if (input > kind.most * 1.4 && !this.#isBurnt) { this.#isBurnt = true; io.warn('burnt'); }
        const isOn = !this.#isBurnt && input >= kind.least * (this.#volts ? .9 : 1), volts = !isOn ? 0 : kind.isBoost ? Math.max(voltage, input - .5) : Math.min(voltage, input - 1);
        if (Math.abs(volts - this.#volts) > .002 || output.limit !== this.limit) { this.#volts = volts; io.alter(output, item => item.set({ volts, limit: this.limit })); }
        const power = Math.max(0, output.branch.current) * Math.max(0, io.volts('OUT+') - io.volts('OUT-')), need = isOn ? .006 * input + power / kind.yield : 0, g = input > 1 ? need / input ** 2 : 0;
        if (Math.abs(g - this.input.g) > this.input.g * .01) io.set(this.input, g);
    }
    frame() {
        const { io, kind, output } = this, input = io.volts('IN+') - io.volts('IN-');
        if (input < -1) io.warn('reversed'); else if (input > kind.most) io.warn('overVoltage', { value: Math.round(input * 10) / 10 });
        return { isOn: this.#volts > 0, isLimited: output.isLimited, isBurnt: this.#isBurnt, volts: io.volts('OUT+') - io.volts('OUT-'), current: output.branch.current };
    }
}

/** A charger of lithium cells from a USB-C plug: a constant current first, then a constant voltage of 4.2 V a cell. */
export class Charger {
    constructor(io) { this.io = io; this.inside = io.supply('B-', 'B+', { volts: this.volts, ohms: .05, limit: io.properties.limit }); }
    get volts() { return this.io.properties.isPlugged ? 4.2 * +this.io.properties.cells : 0; }
    change() { this.io.alter(this.inside, item => item.set({ volts: this.volts, limit: this.io.properties.limit })); }
    frame() { const { current } = this.io.take(this.inside.branch); return { isOn: this.volts > 0, isCharging: current > this.io.properties.limit * .05, volts: this.io.volts('B+') - this.io.volts('B-'), current }; }
}
