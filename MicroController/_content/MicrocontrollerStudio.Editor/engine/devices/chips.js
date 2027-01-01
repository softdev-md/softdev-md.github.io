// Chips without a program: gates, counters, a timer, comparators and converters of levels.
const PAUSE = 20;

/** The inputs and the output of every gate of a chip with 14 legs, and what it counts. */
const four = [['1A', '1B', '1Y'], ['2A', '2B', '2Y'], ['3A', '3B', '3Y'], ['4A', '4B', '4Y']], six = [1, 2, 3, 4, 5, 6].map(i => [`${i}A`, `${i}Y`]);
const GATES = { '74hc08': [four, (a, b) => a && b], '74hc32': [four, (a, b) => a || b], '74hc00': [four, (a, b) => !(a && b)], '74hc02': [four, (a, b) => !(a || b)], '74hc86': [four, (a, b) => a !== b], '74hc04': [six, a => !a], '74hc14': [six, a => !a] };

/** A chip that hears the levels of its inputs and answers a little later. */
class Chip {
    levels = {}; #isPlanned = false;
    constructor(io, inputs, outputs, { vcc = 'VCC', ground = 'GND', ohms = 50, least = 2, most = 6, isFast = true } = {}) {
        this.io = io; this.power = io.power(vcc, ground, least, most); this.outputs = Object.fromEntries(outputs.map(pin => [pin, io.output(pin, vcc, ground, null, ohms)])); this.pause = isFast ? PAUSE : 150; this.legs = { inputs, ground };
        for (const pin of inputs) { this.levels[pin] = false; io.watchLevel(pin, vcc, ground, isHigh => { this.levels[pin] = isHigh; this.hear(pin, isHigh); this.#plan(); }); }
        io.watch(vcc, () => this.#plan());
    }
    hear() { }
    /** A leg right on a supply never changes its voltage, so the levels are read once at the start. */
    start() { const { io, legs: { inputs, ground } } = this, base = io.volts(ground); for (const pin of inputs) this.levels[pin] = io.volts(pin) - base > .6 * this.power.volts && this.power.volts > 1; this.#show(); }
    #plan() { if (this.#isPlanned) return; this.#isPlanned = true; this.io.after(this.pause, () => { this.#isPlanned = false; this.#show(); }); }
    #show() { const { isOn } = this.power, wanted = isOn ? this.answer(this.levels) : {}; for (const [pin, output] of Object.entries(this.outputs)) output.set(isOn ? wanted[pin] ?? null : null); this.shown = wanted; }
    frame() { return { outputs: { ...this.shown } }; }
}

export class Gates extends Chip {
    constructor(io) { const [gates, count] = GATES[io.part.type]; super(io, gates.flatMap(gate => gate.slice(0, -1)), gates.map(gate => gate.at(-1))); this.gates = gates; this.count = count; }
    answer(levels) { return Object.fromEntries(this.gates.map(gate => [gate.at(-1), Boolean(this.count(...gate.slice(0, -1).map(pin => levels[pin])))])); }
}

/** The 74HC74: two flip-flops that take D at the rise of the clock. */
export class FlipFlops extends Chip {
    states = { 1: false, 2: false };
    constructor(io) { super(io, [1, 2].flatMap(i => [`${i}D`, `${i}CLK`, `${i}PRE`, `${i}CLR`]), ['1Q', '1QN', '2Q', '2QN']); }
    hear(pin, isHigh) { const i = pin[0], { levels } = this; if (pin.endsWith('CLK') && isHigh && levels[`${i}PRE`] && levels[`${i}CLR`]) this.states[i] = levels[`${i}D`]; }
    answer(levels) {
        return Object.fromEntries([1, 2].flatMap(i => { const isSet = !levels[`${i}PRE`], isClear = !levels[`${i}CLR`]; if (isSet !== isClear) this.states[i] = isSet; return [[`${i}Q`, isSet || this.states[i]], [`${i}QN`, isClear || !this.states[i]]]; }));
    }
}

/** The CD4017: one of ten outputs is high, every clock moves it on. */
export class DecadeCounter extends Chip {
    count = 0;
    constructor(io) { super(io, ['CLK', 'EN', 'RST'], [...Array.from({ length: 10 }, (_, i) => `Q${i}`), 'CO'], { vcc: 'VDD', ground: 'VSS', ohms: 400, least: 3, most: 18, isFast: false }); }
    hear(pin, isHigh) { const { levels } = this; if (levels.RST) this.count = 0; else if ((pin === 'CLK' && isHigh && !levels.EN) || (pin === 'EN' && !isHigh && levels.CLK)) this.count = (this.count + 1) % 10; }
    answer() { return { ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`Q${i}`, i === this.count])), CO: this.count < 5 }; }
    frame() { return { ...super.frame(), count: this.count }; }
}

const DIGITS = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7c, 0x07, 0x7f, 0x67];
/** The CD4511: a binary digit becomes the seven segments of an indicator with a common cathode. */
export class DigitDecoder extends Chip {
    digit = 0;
    constructor(io) { super(io, ['A', 'B', 'C', 'D', 'LT', 'BL', 'LE'], [...'abcdefg'].map(name => `Q${name}`), { vcc: 'VDD', ground: 'VSS', ohms: 60, least: 3, most: 18, isFast: false }); }
    answer(levels) {
        if (!levels.LE) this.digit = [...'ABCD'].reduce((sum, pin, i) => sum + (levels[pin] ? 1 << i : 0), 0);
        const bits = !levels.LT ? 0x7f : !levels.BL ? 0 : DIGITS[this.digit] ?? 0; return Object.fromEntries([...'abcdefg'].map((name, i) => [`Q${name}`, Boolean(bits >> i & 1)]));
    }
    frame() { return { ...super.frame(), count: this.digit }; }
}

/** The NE555: two comparators on a divider of three equal resistors, a trigger and a transistor that empties the capacitor. */
export class Timer555 {
    #isHigh = false; #isPlanned = false;
    constructor(io) {
        this.io = io; this.power = io.power('VCC', 'GND', 4.5, 16); io.resistor('VCC', 'CTRL', 5000); io.resistor('CTRL', 'GND', 10000); io.resistor('RESET', 'VCC', 200000); io.resistor('VCC', 'GND', 2000);
        this.output = io.branch('OUT', 'GND'); this.empty = io.branch('DISCH', 'GND');
        io.cross(['THRES', 'CTRL'], (volts, level) => volts - level); io.cross(['TRIG', 'CTRL', 'GND'], (volts, level, ground) => volts - ground - (level - ground) / 2);
        for (const pin of ['THRES', 'TRIG', 'CTRL', 'RESET', 'VCC']) io.watch(pin, () => this.#plan());
    }
    start() { this.#look(); }
    get #next() { const { io } = this, ground = io.volts('GND'), level = io.volts('CTRL') - ground; return io.volts('RESET') - ground < .7 ? false : io.volts('TRIG') - ground < level / 2 ? true : io.volts('THRES') - ground > level ? false : this.#isHigh; }
    /** While the answer stays the same nothing is planned: a slow charge of the capacitor must not be cut into small steps. */
    #plan() { if (this.#isPlanned || (this.#next === this.#isHigh && Math.abs(this.power.volts - this.volts) < .02)) return; this.#isPlanned = true; this.io.after(100, () => { this.#isPlanned = false; this.#look(); }); }
    #look() {
        const { io } = this; this.#isHigh = this.#next; this.volts = this.power.volts;
        const { isOn, volts } = this.power; io.set(this.output, isOn ? .1 : 0, this.#isHigh ? Math.max(0, volts - 1.3) : .05); io.set(this.empty, isOn && !this.#isHigh ? .1 : 0, .02);
    }
    frame() { return { isHigh: this.#isHigh && this.power.isOn }; }
}

/** The LM393: two comparators whose outputs only pull down, so they need a resistor to the supply. */
export class Comparators {
    #levels = [false, false];
    constructor(io) {
        this.io = io; this.power = io.power('VCC', 'GND', 2, 36); this.outputs = [1, 2].map(i => io.branch(`OUT${i}`, 'GND'));
        [1, 2].forEach((name, i) => { io.cross([`IN${name}+`, `IN${name}-`], (plus, minus) => plus - minus); let isPlanned = false; for (const pin of [`IN${name}+`, `IN${name}-`, 'VCC']) io.watch(pin, () => { if (isPlanned || this.#next(i) === this.#levels[i] && this.power.isOn === this.wasOn) return; isPlanned = true; io.after(300, () => { isPlanned = false; this.#look(i); }); }); });
    }
    start() { this.#look(0); this.#look(1); }
    #next(i) { const { io } = this, over = io.volts(`IN${i + 1}+`) - io.volts(`IN${i + 1}-`); return Math.abs(over) > 1e-4 ? over > 0 : this.#levels[i]; }
    #look(i) { const { io } = this; this.#levels[i] = this.#next(i); this.wasOn = this.power.isOn; io.set(this.outputs[i], this.power.isOn && !this.#levels[i] ? 1 / 25 : 0, .05); }
    frame() { return { outputs: this.#levels.map(isHigh => this.power.isOn && !isHigh) }; }
}

/** A converter of levels for both ways: a transistor in every channel joins the sides while one of them is low. */
export class LevelConverter {
    constructor(io) {
        this.io = io; const count = io.part.type.endsWith('4') ? 4 : 2;
        this.channels = Array.from({ length: count }, (_, i) => {
            const low = `LV${i + 1}`, high = `HV${i + 1}`, gate = io.branch(low, high); io.resistor(low, 'LV', 10000); io.resistor(high, 'HV', 10000); io.diode(low, high, .6, 2);
            const look = () => { const isOpen = io.volts('LV') - io.volts(low) > 1; if (isOpen !== gate.g > 0) io.set(gate, isOpen ? .2 : 0); };
            io.cross(['LV', low], (supply, volts) => supply - volts - 1); io.watch(low, look); io.watch('LV', look); return { low, look };
        });
    }
    start() { for (const { look } of this.channels) look(); }
    frame() { const { io } = this, least = io.volts('LV') - io.volts('GND'), most = io.volts('HV') - io.volts('GND'); if (least > most + .3) io.warn('sidesSwapped'); return { levels: this.channels.map(({ low }) => io.volts(low) - io.volts('GND') > least / 2) }; }
}
