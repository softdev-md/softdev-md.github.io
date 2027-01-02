// Reads the bytes of the serial buses from the traces of their wires, as a logic analyser does. It knows only the levels, so programs that move the pins
// themselves are read as well as the interfaces of the chips.

const MARKS = 60000, MESSAGES = 400, KEPT = 256;
/** The usual speeds of a serial port. */
export const SPEEDS = [300, 600, 1200, 2400, 4800, 9600, 14400, 19200, 28800, 31250, 38400, 57600, 74880, 115200, 230400, 250000, 460800, 500000, 921600, 1000000, 2000000];
/** The usual speeds of a CAN. */
const CAN_SPEEDS = [50e3, 100e3, 125e3, 250e3, 500e3, 800e3, 1e6];
const LINES = { uart: ['data'], can: ['data'], i2c: ['clock', 'data'], spi: ['select', 'clock', 'data', 'answer'] };

/** A byte as the person wants to see it: 'hex', 'number' or 'text'. */
export const byteText = (value, format) => format === 'number' ? `${value}` : format === 'text' ? value > 32 && value < 127 || value > 160 ? String.fromCharCode(value) : { 10: '\\n', 13: '\\r', 9: '\\t', 32: '␣' }[value] ?? `\\x${byteText(value, 'hex')}` : value.toString(16).toUpperCase().padStart(2, '0');

/** The bus of a project as the engine takes it: { kind: 'uart' | 'i2c' | 'spi' | 'can', data, clock, answer, select, speed, mode, isLowFirst, format }; the lines are pins or null. */
export class Decoder {
    #traces; #places; #levels; #reader; #first = 0;
    /** What stands under the signals: rows of { from, to, kind, value }, from the oldest. The kind is 'byte', 'address', 'start', 'stop', 'ack', 'nack' or 'error'. */
    rows = [];
    /** { id, from, to, kind, address, isRead, isRefused, isBroken, bytes, answers, count, isOver }, from the oldest. */
    messages = [];

    /** @param traceOf (pin) => Trace or undefined */
    constructor(bus, traceOf) { this.bus = bus; this.traceOf = traceOf; this.reset(); }

    reset() {
        this.#traces = LINES[this.bus.kind].map(line => this.bus[line] ? this.traceOf(this.bus[line]) : undefined); this.#places = this.#traces.map(trace => trace?.start ?? 0); this.#levels = this.#traces.map(() => null);
        this.rows = this.bus.kind === 'spi' ? [[], []] : [[]]; this.messages = [];
        this.#reader = this.bus.kind === 'uart' ? new Serial(this) : this.bus.kind === 'i2c' ? new TwoWire(this) : this.bus.kind === 'can' ? new Frames(this) : new Synchronous(this, this.#traces[0] !== undefined);
    }

    /** The speed of a serial port or of a CAN in bits per second as it has been found, 0 when it is not known yet. */
    get speed() { return this.#reader.speed ?? 0; }

    /** Reads what has come since the last time. */
    advance(now) {
        const lines = LINES[this.bus.kind];
        // Another run of the circuit has other traces.
        if (lines.some((line, i) => (this.bus[line] ? this.traceOf(this.bus[line]) : undefined) !== this.#traces[i])) this.reset();
        const traces = this.#traces, places = this.#places;
        for (;;) {
            // The oldest change goes first. When some wires change together, a device sees the select first, then the clock, and the data as they were.
            let next = -1, time = Infinity;
            for (let i = 0; i < traces.length; i++) { const trace = traces[i]; if (!trace) continue; if (places[i] < trace.start) places[i] = trace.start; const at = trace.times[places[i] - trace.start]; if (at < time) { time = at; next = i; } }
            if (next < 0) break;
            const trace = traces[next], volts = trace.volts[places[next]++ - trace.start], level = volts > 1.9 ? 1 : volts < 1.1 ? 0 : this.#levels[next] ?? 0;
            if (level === this.#levels[next]) continue;
            const isFirst = this.#levels[next] === null; this.#levels[next] = level;
            this.#reader.change(next, level, time, this.#levels, isFirst);
        }
        this.#reader.wait?.(now);
    }

    mark(row, from, to, kind, value = 0) { const marks = this.rows[row]; marks.push({ from, to, kind, value }); if (marks.length > MARKS) marks.splice(0, MARKS >> 2); }
    /** Begins a message. */
    message(from, kind, values = {}) { const message = { id: this.#first++, from, to: from, kind, bytes: [], answers: [], count: 0, isOver: false, ...values }; this.messages.push(message); if (this.messages.length > MESSAGES) this.messages.shift(); return message; }
}

/** Puts a byte into a message; a long one keeps its beginning. */
function gather(message, to, byte, answer = null) { message.to = to; message.count++; if (message.bytes.length < KEPT) { message.bytes.push(byte); if (answer !== null) message.answers.push(answer); } }

/** The I²C: a start, an address with the direction, bytes with their acknowledgements and a stop. */
class TwoWire {
    #isOn = false; #bits = 0; #value = 0; #from = 0; #began = 0; #message = null; #isAddress = false;
    constructor(decoder) { this.decoder = decoder; }

    change(line, level, time, [clock, data], isFirst) {
        const { decoder } = this; if (isFirst || clock === null || data === null) return;
        if (line === 1) {
            if (!clock) return;
            if (this.#message) { this.#message.isOver = true; if (level) this.#message.to = time; }
            if (level) { if (this.#isOn) decoder.mark(0, time, time, 'stop'); this.#isOn = false; this.#message = null; return; }
            decoder.mark(0, time, time, 'start'); this.#isOn = this.#isAddress = true; this.#bits = -1; this.#from = this.#began = time; this.#message = null; return;
        }
        if (!this.#isOn) return;
        if (level) { if (this.#bits < 0) this.#bits = 0; if (this.#bits < 8) this.#value = this.#value << 1 & 255 | data; else this.#acknowledge(!data, time); this.#bits++; return; }
        if (this.#bits <= 0) { this.#bits = 0; this.#from = time; }
        else if (this.#bits === 8) { decoder.mark(0, this.#from, time, this.#isAddress ? 'address' : 'byte', this.#value); this.#from = time; }
        else if (this.#bits === 9) { decoder.mark(0, this.#from, time, this.#isTaken ? 'ack' : 'nack'); this.#from = time; this.#bits = 0; this.#isAddress = false; }
    }

    #isTaken = false;
    #acknowledge(isTaken, time) {
        this.#isTaken = isTaken;
        if (this.#isAddress) this.#message = this.decoder.message(this.#began, 'i2c', { address: this.#value >> 1, isRead: (this.#value & 1) === 1, isRefused: !isTaken });
        // The reader refuses the last byte that it wants; a refused byte of a writer is a trouble.
        else if (this.#message) { gather(this.#message, time, this.#value); if (!isTaken && !this.#message.isRead) this.#message.isRefused = true; }
        if (this.#message) this.#message.to = time;
    }
}

/** The CAN: frames with a number, up to eight bytes and an answer of the others. It reads the output of a transceiver or the wire CANL, which are low in a dominant bit. */
class Frames {
    #edges = []; #least = Infinity; #bit;
    constructor(decoder) { this.decoder = decoder; this.isFixed = decoder.bus.speed > 0; this.#bit = this.isFixed ? 1e9 / decoder.bus.speed : 0; }
    get speed() { return this.#bit ? Math.round(1e9 / this.#bit) : 0; }

    change(line, level, time, levels, isFirst) {
        if (isFirst) return; let last = this.#edges.at(-1);
        // After the answer of the others the wire is at rest for eleven bits or more, and there are never so many equal ones inside of a frame.
        if (last && last[1] && time - last[0] > this.#pause) { this.#read(last[0]); last = null; }
        if (!last && level) return; if (last) this.#least = Math.min(this.#least, time - last[0]); this.#edges.push([time, level]);
    }
    wait(now) { const last = this.#edges.at(-1); if (last && last[1] && now - last[0] > this.#pause * 1.1) this.#read(last[0]); }
    get #pause() { return (this.isFixed ? this.#bit : this.#edges.length > 2 ? this.#least : 2e4) * 9.5; }

    #read(until) {
        const edges = this.#edges, { decoder } = this; this.#edges = []; const from = edges[0][0];
        if (!this.isFixed) { const speed = 1e9 / this.#least, usual = CAN_SPEEDS.reduce((a, b) => Math.abs(b - speed) < Math.abs(a - speed) ? b : a); if (Number.isFinite(speed)) this.#bit = Math.abs(usual / speed - 1) < .08 ? 1e9 / usual : this.#least; } this.#least = Infinity; if (!this.#bit) return;
        // The bits with their places, without those that were put in after five equal ones.
        const bits = []; let count = 0, before = -1, isBroken = false;
        edges.forEach(([time, level], i) => {
            const end = edges[i + 1]?.[0] ?? until + this.#bit * 11, length = Math.round((end - time) / this.#bit);
            for (let n = 0; n < length; n++) bits.push({ level: level ? 1 : 0, at: time + n * this.#bit });
        });
        let at = 0; const next = () => { const bit = bits[at++]; if (!bit) { isBroken = true; return 0; } count = bit.level === before ? count + 1 : 1; before = bit.level; if (count > 5) isBroken = true; if (count === 5) { const put = bits[at]; if (put && put.level !== before) { at++; before = put.level; count = 1; } } return bit.level; };
        const take = size => { let value = 0; for (let i = 0; i < size && !isBroken; i++) value = value * 2 + next(); return value; }, place = () => bits[at]?.at ?? until;
        next(); let address = take(11), isRemote = take(1) === 1; const isLong = take(1) === 1; if (isLong) { address = address * 2 ** 18 + take(18); isRemote = take(1) === 1; take(2); } else take(1);
        const length = Math.min(8, take(4)), marks = [{ from, to: place(), kind: 'number', value: address }], bytes = [];
        for (let i = 0; i < length && !isRemote && !isBroken; i++) { const start = place(), value = take(8); if (!isBroken) { bytes.push(value); marks.push({ from: start, to: place(), kind: 'byte', value }); } }
        const sum = place(); take(15); const end = place() + this.#bit, isTaken = !isBroken && bits[at + 1]?.level === 0;
        if (isBroken) marks.push({ from: marks.at(-1).to, to: Math.max(until, marks.at(-1).to + this.#bit), kind: 'error', value: 0 }); else marks.push({ from: end, to: end + this.#bit, kind: isTaken ? 'ack' : 'nack', value: 0 });
        for (const mark of marks) decoder.mark(0, mark.from, mark.to, mark.kind, mark.value);
        const message = decoder.message(from, 'can', { address, isLong, isRemote, isRefused: !isTaken && !isBroken, isBroken }); for (const byte of bytes) gather(message, sum, byte); message.to = isBroken ? until : end + this.#bit; message.isOver = true;
    }
}

/** The SPI and the shift registers: a bit with every period of the clock while the device is selected. */
class Synchronous {
    #isSelected; #bits = 0; #sent = 0; #got = 0; #first = 0; #last = 0; #step = 0; #isLed = false; #message = null;
    constructor(decoder, hasSelect) {
        const { mode = 0, isLowFirst = false } = decoder.bus; Object.assign(this, { decoder, hasSelect, isLowFirst, isLate: (mode & 1) === 1, lead: mode & 2 ? 0 : 1 });
        this.#isSelected = !hasSelect;
    }

    change(line, level, time, [select, clock, data, answer], isFirst) {
        if (line === 0) { this.#isSelected = level === 0; this.#bits = 0; this.#isLed = false; this.#end(time, !isFirst); return; }
        if (line !== 1 || isFirst || !this.#isSelected) return;
        if (level === this.lead) { this.#isLed = true; if (this.isLate) return; } else if (!this.isLate || !this.#isLed) return;
        // Without a select wire a long pause begins a new byte.
        if (!this.hasSelect && this.#step && time - this.#last > this.#step * 16 && this.#bits) this.#bits = 0;
        if (!this.hasSelect && this.#message && time - this.#last > this.#step * 64) this.#end(this.#last);
        if (!this.#bits) { this.#sent = this.#got = 0; this.#first = time; } else this.#step = Math.max(this.#step, time - this.#last);
        const place = this.isLowFirst ? this.#bits : 7 - this.#bits;
        this.#sent |= (data ?? 0) << place; this.#got |= (answer ?? 0) << place; this.#last = time;
        if (++this.#bits < 8) return;
        const half = (time - this.#first) / 14, { decoder } = this; this.#bits = 0; this.#step = half * 2;
        this.#message ??= decoder.message(this.#first - half, 'spi');
        gather(this.#message, time + half, this.#sent, this.#got);
        if (data !== null) decoder.mark(0, this.#first - half, time + half, 'byte', this.#sent); if (answer !== null) decoder.mark(1, this.#first - half, time + half, 'byte', this.#got);
    }

    wait(now) { if (!this.hasSelect && this.#message && now - this.#last > Math.max(1e6, this.#step * 64)) this.#end(this.#last); }
    #end(time, isExact = false) { if (!this.#message) return; if (isExact) this.#message.to = time; this.#message.isOver = true; this.#message = null; }
}

/** A serial port with eight bits of data, no parity and one stop bit. Its speed is found from the shortest pulses when the person has not chosen it. */
class Serial {
    #edges = []; #least = Infinity; #bit; #message = null; #free = 0;
    constructor(decoder) { this.decoder = decoder; this.isFixed = decoder.bus.speed > 0; this.#bit = this.isFixed ? 1e9 / decoder.bus.speed : 0; }
    get speed() { return this.#bit ? Math.round(1e9 / this.#bit) : 0; }

    change(line, level, time, levels, isFirst) {
        if (isFirst) return;
        const last = this.#edges.at(-1);
        // A high level longer than any byte is a pause: what is before it can be read to the end.
        if (last && last[1] && time - last[0] > this.#pause) this.#read(time);
        if (last) this.#least = Math.min(this.#least, time - last[0]);
        this.#edges.push([time, level]);
        if (this.#edges.length >= (this.isFixed ? 40 : 240)) this.#read(time);
    }

    wait(now) { const last = this.#edges.at(-1); if (last && last[1] && now - last[0] > this.#pause) this.#read(now); if (this.#message && now - this.#message.to > this.#quiet) this.#end(); }

    get #quiet() { return Math.max(3e6, this.#bit * 40); }
    get #pause() { return this.isFixed ? this.#bit * 11 : this.#edges.length > 1 ? Math.max(this.#least * 20, 2e4) : 2e4; }

    /** The bytes that are whole by a moment: [{ from, value, isBroken }] and the number of the edges they take. */
    #split(bit, until) {
        const edges = this.#edges, bytes = []; let i = 0, free = this.#free, used = 0;
        for (;;) {
            while (i < edges.length && (edges[i][1] || edges[i][0] < free)) i++;
            if (i >= edges.length) { used = i; break; }
            const from = edges[i][0]; if (from + bit * 9.6 > until) { used = i; break; }
            let at = i, value = 0; const level = time => { while (at + 1 < edges.length && edges[at + 1][0] <= time) at++; return edges[at][1]; };
            // A pulse shorter than a bit begins nothing: a program that sets up the pin may pull it down for a moment.
            const isNoise = i + 1 < edges.length && edges[i + 1][0] - from < bit * .8;
            for (let n = 0; n < 8; n++) value |= level(from + bit * (n + 1.5)) << n;
            const isBroken = !level(from + bit * 9.5);
            if (isNoise) { free = from + bit * .5; used = i = i + 1; continue; }
            bytes.push({ from, value, isBroken }); free = from + bit * 9.5; i++;
            // After a broken byte the line has to come back to its rest.
            if (isBroken) while (i < edges.length && !(edges[i][1] && edges[i][0] >= free)) i++;
            used = i;
        }
        return { bytes, used, free, errors: bytes.filter(byte => byte.isBroken).length };
    }

    /** The lengths of a bit that the pulses may have: a short pulse is one bit, or some more when the text is short. The usual speeds go first. */
    #guess() {
        // A high level at the beginning is the rest of the line, not a bit.
        const edges = this.#edges, widths = edges.slice(1).map(([time], i) => time - edges[i][0]).slice(edges[0]?.[1] ? 1 : 0).sort((a, b) => a - b), kinds = [];
        for (const width of widths) if (!kinds.length || width > kinds.at(-1) * 1.15) { kinds.push(width); if (kinds.length === 4) break; }
        const speeds = kinds.flatMap(width => [1, 2, 3].map(count => { const speed = 1e9 * count / width, usual = SPEEDS.reduce((a, b) => Math.abs(b - speed) < Math.abs(a - speed) ? b : a); return Math.abs(usual / speed - 1) < .06 ? { speed: usual, isUsual: true } : { speed, isUsual: false }; }));
        return [...speeds.filter(item => item.isUsual), ...speeds.filter(item => !item.isUsual)].map(({ speed }) => 1e9 / speed);
    }

    #read(until) {
        let best = this.#bit ? this.#split(this.#bit, until) : null;
        if (!this.isFixed && (!best || best.errors)) for (const bit of this.#guess()) { const other = this.#split(bit, until); if (!best || other.errors < best.errors) { best = other; this.#bit = bit; } if (!best.errors) break; }
        if (!best) { if (this.#edges.length > 1) this.#keep(this.#edges.length - 1); return; }
        const { decoder } = this;
        for (const { from, value, isBroken } of best.bytes) {
            const to = from + this.#bit * 10; decoder.mark(0, from, to, isBroken ? 'error' : 'byte', value);
            if (this.#message && from - this.#message.to > this.#quiet) this.#end();
            this.#message ??= decoder.message(from, 'uart'); gather(this.#message, to, value); if (isBroken) this.#message.isBroken = true;
            if (value === 10 || this.#message.count >= 128) this.#end();
        }
        this.#free = best.free; this.#keep(best.used);
    }

    #keep(from) { this.#edges.splice(0, from); this.#least = Infinity; for (let i = 1; i < this.#edges.length; i++) this.#least = Math.min(this.#least, this.#edges[i][0] - this.#edges[i - 1][0]); }

    #end() { if (this.#message) this.#message.isOver = true; this.#message = null; }
}
