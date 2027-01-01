// Instruments: what they show is measured on the wires, and they load the circuit as real ones do.

const MS = 1e6;

/** Gathers the mean and the effective value of something between two frames. */
class Mean {
    #sum = 0; #squares = 0; #count = 0;
    add(value) { this.#sum += value; this.#squares += value * value; this.#count++; }
    take() { const count = this.#count || 1, mean = this.#sum / count, all = Math.sqrt(this.#squares / count), wave = Math.sqrt(Math.max(0, this.#squares / count - mean * mean)); this.#sum = this.#squares = this.#count = 0; return { mean, wave, all }; }
}

/** The places of the switch: what is measured, the largest value, and how many digits come after the point. */
export const PLACES = {
    off: null, volts: { kind: 'volts', most: 1000 }, waves: { kind: 'waves', most: 750 }, amperes: { kind: 'amperes', most: 10 }, milliamperes: { kind: 'milliamperes', most: .4 }, ohms: { kind: 'ohms', most: 4e7 }, diode: { kind: 'diode', most: 2 }, sound: { kind: 'sound', most: 200 },
    'ACV 750': { kind: 'waves', most: 750, unit: 1, digits: 0 }, 'ACV 200': { kind: 'waves', most: 200, unit: 1, digits: 1 },
    'DCV 1000': { kind: 'volts', most: 1000, unit: 1, digits: 0 }, 'DCV 200': { kind: 'volts', most: 200, unit: 1, digits: 1 }, 'DCV 20': { kind: 'volts', most: 20, unit: 1, digits: 2 }, 'DCV 2000m': { kind: 'volts', most: 2, unit: .001, digits: 0 }, 'DCV 200m': { kind: 'volts', most: .2, unit: .001, digits: 1 },
    'DCA 200µ': { kind: 'milliamperes', most: 2e-4, unit: 1e-6, digits: 1, shunt: 1000 }, 'DCA 2000µ': { kind: 'milliamperes', most: 2e-3, unit: 1e-6, digits: 0, shunt: 100 }, 'DCA 20m': { kind: 'milliamperes', most: .02, unit: .001, digits: 2, shunt: 10 }, 'DCA 200m': { kind: 'milliamperes', most: .2, unit: .001, digits: 1, shunt: 1 }, 'DCA 10': { kind: 'amperes', most: 10, unit: 1, digits: 2 },
    'Ω 200': { kind: 'ohms', most: 200, unit: 1, digits: 1 }, 'Ω 2000': { kind: 'ohms', most: 2000, unit: 1, digits: 0 }, 'Ω 20k': { kind: 'ohms', most: 2e4, unit: 1000, digits: 2 }, 'Ω 200k': { kind: 'ohms', most: 2e5, unit: 1000, digits: 1 }, 'Ω 2000k': { kind: 'ohms', most: 2e6, unit: 1000, digits: 0 },
    hFE: { kind: 'gain', most: 2000, unit: 1, digits: 0 },
};

/** A multimeter. The inputs are VΩ, COM and 10 A; the one with a round switch has a socket for transistors, too. */
export class Multimeter {
    #mean = new Mean();
    constructor(io) {
        this.io = io; this.input = io.branch('V', 'COM'); this.thick = io.branch('10A', 'COM');
        if (io.part.type === 'multimeter-rotary') this.socket = { supply: io.branch('hC', 'hE'), base: io.branch('hB', 'hE') };
        this.change(); io.every(.5 * MS, () => { if (this.place) this.#mean.add(this.#look()); });
    }
    get place() { return PLACES[this.io.properties.dial]; }

    change() {
        const { io, place, socket } = this, kind = place?.kind; this.#mean.take();
        const [conductance, volts] = { volts: [1e-7, 0], waves: [1e-7, 0], milliamperes: [1 / (place?.shunt ?? 1), 0], ohms: [1e-4, 1], sound: [1e-3, 1], diode: [1 / 2000, 2.8] }[kind] ?? [0, 0];
        io.set(this.input, conductance, volts); io.set(this.thick, 100, 0);
        // The socket turns its voltages around for a PNP transistor.
        if (socket) { const side = io.properties.kind === 'PNP' ? -1 : 1, isOn = kind === 'gain'; io.set(socket.supply, isOn ? .1 : 0, 3 * side); io.set(socket.base, isOn ? 1 / 220000 : 0, 3 * side); }
    }

    #look() { const { kind } = this.place; return kind === 'amperes' ? this.thick.current : kind === 'gain' ? Math.abs(this.socket.supply.current) / Math.max(1e-9, Math.abs(this.socket.base.current)) : kind === 'milliamperes' ? this.input.current : this.io.volts('V') - this.io.volts('COM'); }

    frame() {
        const { io, place } = this, { mean, wave } = this.#mean.take(); if (!place) return { text: '', unit: '' };
        if (Math.abs(this.thick.current) > 11) io.warn('partCurrent', { value: Math.round(Math.abs(this.thick.current) * 1000), most: 10000 }); if (place.kind === 'milliamperes' && Math.abs(this.input.current) > .5) io.warn('partCurrent', { value: Math.round(Math.abs(this.input.current) * 1000), most: 400 });
        let value = place.kind === 'waves' ? wave : mean; const { conductance, source } = { ohms: { conductance: 1e-4, source: 1 }, sound: { conductance: 1e-3, source: 1 } }[place.kind] ?? {};
        // A foreign voltage spoils the measuring of a resistance, as it does on the bench.
        if (source) { const current = (source - mean) * conductance; value = current < source * conductance * 1e-4 ? Infinity : Math.max(0, mean / current); if (mean < -.02 || mean > source * 1.02) value = Infinity; }
        if (place.kind === 'diode' && mean > 2) value = Infinity;
        const isSounding = place.kind === 'sound' && value < 50, sound = { frequency: isSounding ? 2000 : 0, volume: isSounding ? .25 : 0 };
        return { ...shown(value, place), ...sound };
    }
}

const UNITS = { volts: 'V', waves: 'V~', amperes: 'A', milliamperes: 'A', ohms: 'Ω', sound: 'Ω', diode: 'V', gain: '' };
/** The digits of the screen: with a chosen range as they are, otherwise with the unit that fits. */
export function shown(value, { kind, most, unit, digits }) {
    if (Math.abs(value) >= most * (unit ? 1 : 1.01)) return { text: unit ? '1' : 'OL', unit: UNITS[kind] };
    if (unit) return { text: (value / unit).toFixed(digits).replace(/^-(0\.?0*)$/, '$1'), unit: '' };
    const size = Math.abs(value), [scale, prefix] = kind === 'ohms' ? size >= 1e6 ? [1e6, 'M'] : size >= 1000 ? [1000, 'k'] : [1, ''] : kind === 'milliamperes' || kind === 'amperes' && size < 1 ? size < .001 && kind === 'milliamperes' ? [1e-6, 'µ'] : [.001, 'm'] : kind === 'volts' && size < .4 ? [.001, 'm'] : [1, ''], part = Math.abs(value / scale);
    return { text: (value / scale).toFixed(part >= 100 ? 1 : part >= 10 ? 2 : 3).slice(0, 6).replace(/\.$/, '').replace(/^-(0\.?0*)$/, '$1'), unit: prefix + UNITS[kind] };
}

/** The small voltmeter with red digits that takes its supply from what it measures. */
export class PanelVoltmeter {
    #mean = new Mean();
    constructor(io) { this.io = io; this.branch = io.resistor('+', '-', 1500); io.every(MS, () => this.#mean.add(io.volts('+') - io.volts('-'))); }
    frame() { const { mean } = this.#mean.take(); if (mean < -1) this.io.warn('reversed'); if (mean > 31) this.io.warn('overVoltage', { value: Math.round(mean * 10) / 10 }); return { text: mean < 2.5 ? '' : mean >= 10 ? mean.toFixed(1) : mean.toFixed(2) }; }
}

/** An instrument with an arrow: a little time goes by until the arrow comes to its place. */
class Arrow {
    #mean = new Mean(); #share = 0;
    constructor(io, ohms) { this.io = io; this.branch = io.resistor('+', '-', ohms); io.every(MS, () => this.#mean.add(this.value)); }
    frame(seconds) { const goal = Math.max(-.06, Math.min(1.08, this.#mean.take().mean / this.most)); this.#share += (goal - this.#share) * (1 - Math.exp(-seconds / .12)); if (goal >= 1.08) this.io.warn('offScale'); else if (goal <= -.06) this.io.warn('reversed'); return { share: this.#share }; }
}
const AMPERES = { '100 mA': .1, '500 mA': .5, '1 A': 1, '3 A': 3, '5 A': 5, '10 A': 10 }, VOLTS = { '300 mV': .3, '3 V': 3, '5 V': 5, '10 V': 10, '15 V': 15, '30 V': 30, '100 V': 100 };
/** At the end of its scale the ammeter takes a tenth of a volt. */
export class Ammeter extends Arrow { constructor(io) { const most = AMPERES[io.properties.range]; super(io, .1 / most); this.most = most; } get value() { return this.branch.current; } }
/** The voltmeter has a thousand ohms for every volt of its scale. */
export class Voltmeter extends Arrow { constructor(io) { const most = VOLTS[io.properties.range]; super(io, most * 1000); this.most = most; } get value() { return this.io.volts('+') - this.io.volts('-'); } }

/** What a pin did: moments and volts. An edge is kept as a step, a slow change as a line of points. */
class Track {
    times = []; values = [];
    constructor(read) { this.read = read; }
    add(time) { const value = this.read(), last = this.times.length - 1; if (last >= 0 && time <= this.times[last]) { this.values[last] = value; return; } if (last >= 0 && this.values[last] === value && this.values[last - 1] === value) { this.times[last] = time; return; } this.times.push(time); this.values.push(value); }
    /** Forgets what is older than a moment, but not the last value before it. */
    drop(before) { let count = 0; while (count + 1 < this.times.length && this.times[count + 1] < before) count++; if (count > 2000 || count > this.times.length / 2) { this.times.splice(0, count); this.values.splice(0, count); } }
    /** The place of the last point that is not later than a moment. */
    find(time) { let low = 0, high = this.times.length - 1; while (low < high) { const middle = low + high + 1 >> 1; if (this.times[middle] <= time) low = middle; else high = middle - 1; } return low; }
    /** The lowest and the highest value in every one of `count` columns. */
    columns(from, width, count) {
        const lows = new Float32Array(count), highs = new Float32Array(count); let at = this.find(from);
        for (let i = 0; i < count; i++) { const end = from + width * (i + 1); let low = this.values[at] ?? 0, high = low; while (at + 1 < this.times.length && this.times[at + 1] <= end) { at++; low = Math.min(low, this.values[at]); high = Math.max(high, this.values[at]); } lows[i] = low; highs[i] = high; }
        return { lows, highs };
    }
}

export const TIMES = { '1 µs': 1e3, '2 µs': 2e3, '5 µs': 5e3, '10 µs': 1e4, '20 µs': 2e4, '50 µs': 5e4, '100 µs': 1e5, '200 µs': 2e5, '500 µs': 5e5, '1 ms': 1e6, '2 ms': 2e6, '5 ms': 5e6, '10 ms': 1e7, '20 ms': 2e7, '50 ms': 5e7, '100 ms': 1e8, '200 ms': 2e8, '500 ms': 5e8, '1 s': 1e9 };
const DIVISIONS = 10, COLUMNS = 250;

/** What an oscilloscope and a logic analyser share: tracks of some pins, and a picture that begins at the event they wait for. */
class Recorder {
    picture = null; #shownAt = 0;
    constructor(io, pins, ground) {
        this.io = io; this.tracks = pins.map(pin => new Track(() => io.volts(pin) - io.volts(ground)));
        // Edges come by themselves; between them slow changes are looked at from time to time.
        pins.forEach((pin, i) => io.watch(pin, () => this.tracks[i].add(io.now))); io.watch(ground, () => this.tracks.forEach(track => track.add(io.now))); this.#sample();
    }
    get window() { return TIMES[this.io.properties.time] * DIVISIONS; }
    #sample() { const { io } = this; this.tracks.forEach(track => track.add(io.now)); io.after(Math.max(50e3, this.window / 400), () => this.#sample()); }

    /** Finds the last whole window after an event; `isEvent(track, place)` tells whether a point is one. */
    look(track, isEvent, mode) {
        const { io, window } = this, now = io.now; for (const item of this.tracks) item.drop(now - window * 2.2 - 1e8);
        if (mode === 'once' && this.isCaught) return; let start = null;
        if (track && isEvent) for (let at = track.find(now - window * .8); at > 0 && track.times[at] > Math.max(now - window * 2 - 1e8, this.#shownAt); at--) if (isEvent(track, at)) { start = track.times[at] - window * .2; break; }
        this.hasEvent = start !== null; if (start === null) { if (mode !== 'auto') return; start = now - window; } else this.isCaught = true;
        this.#shownAt = mode === 'once' ? now : 0; this.picture = this.tracks.map(item => item.columns(start, window / COLUMNS, COLUMNS));
    }
}

/** Volts of a division of the screen. */
export const SCALES = { '10 mV': .01, '20 mV': .02, '50 mV': .05, '100 mV': .1, '200 mV': .2, '500 mV': .5, '1 V': 1, '2 V': 2, '5 V': 5, '10 V': 10, '20 V': 20 };

/** An oscilloscope with two channels. */
export class Oscilloscope extends Recorder {
    constructor(io) { super(io, ['CH1', 'CH2'], 'GND'); for (const pin of ['CH1', 'CH2']) io.resistor(pin, 'GND', 1e6); }
    change(name) { if (['isRunning', 'time', 'sweep', 'source', 'level', 'edge'].includes(name)) this.isCaught = false; }
    frame() {
        const { properties } = this.io, { source, level, edge, sweep: mode, isRunning } = properties, track = this.tracks[source === 'CH2' ? 1 : 0], isRise = edge === 'rising';
        if (isRunning) this.look(track, ({ values }, at) => isRise ? values[at] >= level && values[at - 1] < level : values[at] <= level && values[at - 1] > level, mode);
        const channels = (this.picture ?? []).map(({ lows, highs }, i) => { const isCoupled = properties[`coupling${i + 1}`]; let low = Infinity, high = -Infinity, sum = 0; for (let x = 0; x < lows.length; x++) { low = Math.min(low, lows[x]); high = Math.max(high, highs[x]); sum += (lows[x] + highs[x]) / 2; } const mean = sum / lows.length; return { lows, highs, low, high, mean, shift: isCoupled === 'AC' ? mean : 0, isGrounded: isCoupled === 'GND' }; });
        return { channels, frequency: this.#frequency(track), hasEvent: this.hasEvent, isRunning: isRunning && !(mode === 'once' && this.isCaught) };
    }
    /** The frequency by the rises through the middle of the signal. */
    #frequency(track) {
        const from = track.find(this.io.now - Math.max(this.window, 1e8)), { times, values } = track; let low = Infinity, high = -Infinity; for (let i = from; i < values.length; i++) { low = Math.min(low, values[i]); high = Math.max(high, values[i]); } if (!(high - low > .02)) return 0;
        const middle = (low + high) / 2, gap = (high - low) * .1; let isHigh = values[from] > middle, first = null, last = 0, count = 0; for (let i = from + 1; i < values.length; i++) { if (!isHigh && values[i] > middle + gap) { isHigh = true; if (first === null) first = times[i]; else count++; last = times[i]; } else if (isHigh && values[i] < middle - gap) isHigh = false; }
        return count ? count * 1e9 / (last - first) : 0;
    }
}

/** A logic analyser with eight inputs and a screen. */
export class LogicAnalyser extends Recorder {
    constructor(io) { super(io, Array.from({ length: 8 }, (_, i) => `D${i}`), 'GND'); for (let i = 0; i < 8; i++) io.resistor(`D${i}`, 'GND', 1e6); }
    change() { this.isCaught = false; }
    frame() {
        const { source, edge, sweep: mode, isRunning } = this.io.properties, index = source === 'none' ? -1 : Number(source.slice(1)), isRise = edge === 'rising';
        if (isRunning) this.look(this.tracks[index] ?? null, ({ values }, at) => isRise ? values[at] > 1.5 && values[at - 1] <= 1.5 : values[at] <= 1.5 && values[at - 1] > 1.5, mode);
        // Two bits for every column: whether the wire was low and whether it was high in its time.
        return { rows: (this.picture ?? []).map(({ lows, highs }) => Uint8Array.from(lows, (low, x) => (low <= 1.5 ? 1 : 0) | (highs[x] > 1.5 ? 2 : 0))), levels: this.tracks.map(track => track.values.at(-1) > 1.5), hasEvent: this.hasEvent, isRunning: isRunning && !(mode === 'once' && this.isCaught) };
    }
}
