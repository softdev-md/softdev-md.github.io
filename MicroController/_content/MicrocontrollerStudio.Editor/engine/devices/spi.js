// Devices on the SPI: a colour screen and a memory card. A byte goes both ways at once; the bits are not drawn on the wires.
import { format, list } from './fat.js';
import { filesOf } from './files.js';

/** The common part: a device hears the bus while its pin CS is low. */
export class SpiDevice {
    #isChosen = false;
    constructor(io, { select = 'CS', clock = 'SCK', data = 'MOSI', answer = 'MISO', least = 3, most } = {}) {
        this.io = io; this.select = select; this.power = io.power('VCC', 'GND', least, most);
        io.onSpi(this, { select, clock, data, answer });
        io.watch(select, () => { const isChosen = this.isSelected; if (isChosen !== this.#isChosen) { this.#isChosen = isChosen; if (!isChosen) this.end(); } });
    }
    /** A level of a logic pin: the modules work with 3.3 volts whatever their supply is. */
    isHigh(pin, usual = false) { return this.io.isFloating(pin) ? usual : this.io.volts(pin) - this.io.volts('GND') > 1.65; }
    get isSelected() { return !this.isHigh(this.select, true); }
    /** Takes a byte and gives the answer that goes at the same time. */
    transfer() { return 0xff; }
    end() { }
}

const WIDTH = 240, HEIGHT = 320, PIXELS = WIDTH * HEIGHT, MIRROR_Y = 0x80, MIRROR_X = 0x40, SWAP = 0x20, BGR = 0x08;
/** What the ILI9341 answers to the commands that read. */
const ANSWERS = { 0x04: [0, 0, 0, 0], 0x0a: 'mode', 0x0b: 'order', 0x0c: 'format', 0xd3: [0, 0, 0x93, 0x41], 0xda: [0], 0xdb: [0], 0xdc: [0] };

/** The ILI9341 controller of a colour screen of 240×320 points. */
export class ColorScreen extends SpiDevice {
    #changed = true; #light = { since: 0, isOn: true, time: 0, taken: 0 }; #command = 0; #count = 0; #data = []; #answers = []; #place = 0; #half = -1;

    constructor(io) {
        super(io); this.memory = new Uint16Array(PIXELS); this.#reset();
        io.watch('RST', () => { if (!this.isHigh('RST', true)) this.#reset(); });
        io.watch('LED', () => this.#lit());
    }

    #reset() { this.isAsleep = true; this.isOn = this.isInverted = false; this.order = 0; this.format = 0x66; this.columns = [0, WIDTH - 1]; this.rows = [0, HEIGHT - 1]; this.x = this.y = 0; this.scroll = { top: 0, height: HEIGHT, start: 0 }; this.#command = 0; this.#half = -1; this.wasPowered = true; this.#changed = true; }

    transfer(byte) {
        if (!this.power.isOn) return 0xff;
        if (!this.isHigh('DC', true)) { this.#begin(byte); return 0xff; }
        const answer = this.#answers.shift() ?? 0xff;
        if (this.#command === 0x2c || this.#command === 0x3c) this.#paint(byte); else { this.#data[this.#count++] = byte; this.#take(); }
        return answer;
    }

    get mode() { return (this.isAsleep ? 0x08 : 0x98) | (this.isOn ? 0x04 : 0); }

    #begin(command) {
        this.#command = command; this.#count = 0; this.#data = []; this.#half = -1; this.#changed ||= command !== 0x2c && command !== 0x2a && command !== 0x2b;
        const answer = ANSWERS[command]; this.#answers = Array.isArray(answer) ? answer.slice(this.#place) : answer ? [this[answer]] : []; this.#place = 0;
        if (command === 0x01) this.#reset();
        else if (command === 0x10 || command === 0x11) this.isAsleep = command === 0x10;
        else if (command === 0x20 || command === 0x21) this.isInverted = command === 0x21;
        else if (command === 0x28 || command === 0x29) this.isOn = command === 0x29;
        else if (command === 0x2c) { this.x = this.columns[0]; this.y = this.rows[0]; }
        else if (command === 0x13) this.scroll = { top: 0, height: HEIGHT, start: 0 };
    }

    #take() {
        const data = this.#data, word = i => data[i] << 8 | data[i + 1];
        if (this.#command === 0x2a && this.#count === 4) { this.columns = [word(0), word(2)]; this.x = this.columns[0]; }
        else if (this.#command === 0x2b && this.#count === 4) { this.rows = [word(0), word(2)]; this.y = this.rows[0]; }
        else if (this.#command === 0x36 && this.#count === 1) this.order = data[0];
        else if (this.#command === 0x3a && this.#count === 1) this.format = data[0];
        // The command 0xD9 is not in the documents; the libraries tell with it which byte of the next answer they want.
        else if (this.#command === 0xd9 && this.#count === 1) this.#place = data[0] & 0x10 ? data[0] & 15 : 0;
        else if (this.#command === 0x33 && this.#count === 6) this.scroll = { ...this.scroll, top: word(0), height: word(2) };
        else if (this.#command === 0x37 && this.#count === 2) { this.scroll = { ...this.scroll, start: word(0) }; this.#changed = true; }
    }

    #paint(byte) {
        if ((this.format & 7) === 6) { this.#data[this.#count++] = byte; if (this.#count < 3) return; this.#count = 0; const [red, green, blue] = this.#data; this.#put((red & 0xf8) << 8 | (green & 0xfc) << 3 | blue >> 3); return; }
        if (this.#half < 0) { this.#half = byte; return; }
        this.#put(this.#half << 8 | byte); this.#half = -1;
    }

    #put(color) {
        const { order } = this; let column = this.x, row = this.y;
        if (order & SWAP) [column, row] = [row, column];
        if (order & MIRROR_X) column = WIDTH - 1 - column; if (order & MIRROR_Y) row = HEIGHT - 1 - row;
        if (column >= 0 && column < WIDTH && row >= 0 && row < HEIGHT) { this.memory[row * WIDTH + column] = color; this.#changed = true; }
        if (++this.x > this.columns[1]) { this.x = this.columns[0]; if (++this.y > this.rows[1]) this.y = this.rows[0]; }
    }

    #lit() { const light = this.#light, { now } = this.io; if (light.isOn) light.time += now - light.since; light.isOn = this.isHigh('LED', true); light.since = now; }

    /** The picture as it is seen, in colours of 16 bits; it comes only when it has changed. */
    frame() {
        const { power, memory, io } = this;
        if (!power.isOn && this.wasPowered) { this.#reset(); memory.fill(0); this.wasPowered = false; } else if (power.isOn) this.wasPowered = true;
        this.#lit(); const light = this.#light, time = io.now - light.taken, share = time > 0 ? light.time / time : light.isOn ? 1 : 0; light.time = 0; light.taken = io.now;
        const state = { light: power.isOn ? share ** 0.45 : 0, isOn: power.isOn && this.isOn && !this.isAsleep };
        if (!this.#changed) return { ...state, isSame: true };
        this.#changed = false;
        const pixels = new Uint16Array(PIXELS), { top, height, start } = this.scroll, isSwapped = !(this.order & BGR);
        for (let y = 0; y < HEIGHT; y++) {
            const row = y < top || y >= top + height || !height ? y : top + (y - top + start - top + height * 2) % height;
            // The first column of the memory is at the right edge of the glass.
            for (let x = 0, at = Math.min(row, HEIGHT - 1) * WIDTH + WIDTH - 1; x < WIDTH; x++, at--) { let color = memory[at]; if (isSwapped) color = color >> 11 | color & 0x7e0 | (color & 31) << 11; pixels[y * WIDTH + x] = this.isInverted ? ~color : color; }
        }
        return { ...state, pixels };
    }
}

const crc7 = bytes => { let sum = 0; for (const byte of bytes) for (let bit = 7; bit >= 0; bit--) { const top = sum >> 6 & 1; sum = sum << 1 & 127; if (top ^ byte >> bit & 1) sum ^= 9; } return sum << 1 | 1; };
const crc16 = bytes => { let sum = 0; for (const byte of bytes) { sum = (sum >> 8 | sum << 8) & 0xffff; sum ^= byte; sum ^= (sum & 255) >> 4; sum ^= sum << 12 & 0xffff; sum ^= (sum & 255) << 5; } return sum; };
const IDLE = 1, READY = 0, ILLEGAL = 4, RANGE = 0x40, BLOCK = 512;

/** A memory card in the mode of SPI. Its files come with the circuit. */
export class MemoryCard extends SpiDevice {
    #out = []; #at = 0; #frame = []; #state = IDLE; #isAware = false; #isApplication = false; #reading = -1; #writing = null; #busy = 0; #isActive = 0; #isWarned = false;

    constructor(io) {
        super(io);
        try { this.card = format(filesOf(io.firmware)); } catch { this.card = format([]); this.#isWarned = true; }
    }

    /** The files as they are on the card now. */
    get files() { return list(this.card) ?? []; }

    end() { this.#frame = []; this.#reading = -1; this.#out = []; this.#at = 0; }

    transfer(byte) {
        if (!this.power.isOn) { this.#state = IDLE; return 0xff; }
        this.#isActive = this.io.now;
        const answer = this.#at < this.#out.length ? this.#out[this.#at++] : this.#busy > 0 ? (this.#busy--, 0) : 0xff;
        if (this.#at && this.#at >= this.#out.length) { this.#out = []; this.#at = 0; if (this.#reading >= 0) this.#block(this.card.read(this.#reading++)); }
        if (this.#writing) this.#store(byte);
        else if (this.#frame.length || (byte & 0xc0) === 0x40) { this.#frame.push(byte); if (this.#frame.length === 6) { const [command, a, b, c, d] = this.#frame; this.#frame = []; this.#run(command & 63, (a << 24 | b << 16 | c << 8 | d) >>> 0); } }
        return answer;
    }

    #say(...bytes) { this.#out.push(0xff, ...bytes); }
    #block(bytes) { const sum = crc16(bytes); this.#out.push(0xff, 0xfe, ...bytes, sum >> 8, sum & 255); }

    #run(command, value) {
        const isApplication = this.#isApplication; this.#isApplication = false;
        if (command === 12) { this.#reading = -1; this.#out = []; this.#at = 0; this.#say(0xff, this.#state); return; }
        this.#out = []; this.#at = 0; this.#reading = -1;
        if (command === 0) { this.#state = IDLE; this.#isAware = false; this.#say(IDLE); }
        else if (command === 8) { this.#isAware = true; this.#say(this.#state, 0, 0, value >> 8 & 15, value & 255); }
        else if (command === 55) { this.#isApplication = true; this.#say(this.#state); }
        else if (command === 58) this.#say(this.#state, this.#state === READY ? 0xc0 : 0, 0xff, 0x80, 0);
        else if (command === 59 || command === 16) this.#say(this.#state);
        else if (isApplication && command === 41) { if (this.#isAware) this.#state = READY; this.#say(this.#state); }
        else if (this.#state === IDLE) this.#say(ILLEGAL | IDLE);
        else if (isApplication && command === 13) { this.#say(READY, 0); this.#block(new Uint8Array(64)); }
        else if (isApplication && command === 51) { this.#say(READY); this.#block(Uint8Array.of(2, 0x35, 0x80, 0, 0, 0, 0, 0)); }
        else if (isApplication && command === 22) { this.#say(READY); this.#block(new Uint8Array(4)); }
        else if (isApplication && [23, 42].includes(command) || [32, 33, 38].includes(command)) this.#say(READY);
        else if (command === 9) { const size = this.card.count / 1024 - 1, bytes = [0x40, 0x0e, 0, 0x32, 0x5b, 0x59, 0, size >> 16 & 63, size >> 8 & 255, size & 255, 0x7f, 0x80, 0x0a, 0x40, 0]; this.#say(READY); this.#block(Uint8Array.of(...bytes, crc7(bytes))); }
        else if (command === 10) { const bytes = [3, 0x4d, 0x53, 0x53, 0x54, 0x55, 0x44, 0x49, 0x10, 0, 0, 0, 1, 1, 0xa1]; this.#say(READY); this.#block(Uint8Array.of(...bytes, crc7(bytes))); }
        else if (command === 13) this.#say(READY, 0);
        else if ([17, 18, 24, 25].includes(command)) {
            if (value >= this.card.count) { this.#say(RANGE); return; }
            this.#say(READY);
            if (command === 17) this.#block(this.card.read(value)); else if (command === 18) { this.#block(this.card.read(value)); this.#reading = value + 1; } else this.#writing = { at: value, isMany: command === 25, bytes: null };
        }
        else this.#say(ILLEGAL);
    }

    #store(byte) {
        const writing = this.#writing;
        if (!writing.bytes) { if (byte === (writing.isMany ? 0xfc : 0xfe)) writing.bytes = []; else if (writing.isMany && byte === 0xfd) { this.#writing = null; this.#out = [0xff]; this.#at = 0; this.#busy = 2; } return; }
        writing.bytes.push(byte); if (writing.bytes.length < BLOCK + 2) return;
        this.card.write(writing.at++, Uint8Array.from(writing.bytes.slice(0, BLOCK))); writing.bytes = null; this.#out = [0xe5]; this.#at = 0; this.#busy = 2;
        if (!writing.isMany) this.#writing = null;
    }

    frame() { if (this.#isWarned) { this.#isWarned = false; this.io.warn('cardFull'); } return { isActive: this.io.now - this.#isActive < 60e6 && this.#isActive > 0 }; }
}
