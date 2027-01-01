// The 1-Wire bus: the board sends short and long low pulses, and the device holds the wire low to say zero.

const US = 1e3, MS = 1e6;

const crc = bytes => bytes.reduce((sum, byte) => { for (let i = 0; i < 8; i++) { const mix = (sum ^ byte) & 1; sum >>= 1; if (mix) sum ^= 0x8c; byte >>= 1; } return sum; }, 0);

/** How long the DS18B20 measures with 9, 10, 11 and 12 bits. */
const TIMES = [93.75, 187.5, 375, 750];

/** The waterproof DS18B20 thermometer. Several of them can share a wire: each one has a number of its own. */
export class DallasThermometer {
    #fall = 0; #bits = []; #answer = null; #state = 'idle'; #isHolding = false; #busyUntil = 0; #search = null; #isReading = false;
    constructor(io) {
        this.io = io; this.power = io.power('VCC', 'GND', 3); this.wire = io.output('DQ', 'VCC', 'GND', null, 15);
        // The number is made of the name of the part, so it stays the same from run to run.
        let hash = 2166136261; for (const letter of io.part.id) hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619) >>> 0;
        const body = [0x28, hash & 255, hash >> 8 & 255, hash >> 16 & 255, hash >>> 24, 0, 0]; this.code = [...body, crc(body)];
        this.memory = [0x50, 0x05, 0x4b, 0x46, 0x7f, 0xff, 0x0c, 0x10];
        io.watchLevel('DQ', 'VCC', 'GND', isHigh => isHigh ? this.#rise() : this.#low(), .45);
    }

    #hold(delay, time) { const { io } = this; this.#isHolding = true; io.after(delay, () => { this.wire.set(false); io.after(time, () => { this.wire.set(null); io.after(5 * US, () => { this.#isHolding = false; }); }); }); }

    /** The board has pulled the wire down: when the device has something to say, this is a place for its bit. */
    #low() {
        if (this.#isHolding) return; this.#fall = this.io.now; this.#isReading = false; if (!this.power.isOn) return;
        const bit = this.#nextBit(); if (bit === null) return; this.#isReading = true;
        if (!bit) { this.#isHolding = true; this.wire.set(false); this.io.after(30 * US, () => { this.wire.set(null); this.io.after(2 * US, () => { this.#isHolding = false; }); }); }
    }

    #nextBit() {
        if (this.#search) { const { place, step } = this.#search, bit = this.code[place >> 3] >> (place & 7) & 1; if (step === 2) return null; this.#search.step++; return step ? 1 - bit : bit; }
        if (this.#state === 'busy') return this.io.now >= this.#busyUntil ? 1 : 0;
        if (!this.#answer) return null;
        const bit = this.#answer.shift(); if (!this.#answer.length) this.#answer = null; return bit;
    }

    #rise() {
        if (this.#isHolding) return; const time = this.io.now - this.#fall; if (!this.power.isOn || !this.#fall) return;
        if (time > 400 * US) { this.#bits = []; this.#answer = this.#search = null; this.#state = 'rom'; this.#isReading = false; this.#hold(30 * US, 110 * US); return; }
        if (this.#isReading) { this.#isReading = false; return; }
        if (this.#state === 'idle' || this.#state === 'busy') return;
        const bit = time < 15 * US ? 1 : 0;
        if (this.#search) { const { place } = this.#search; if ((this.code[place >> 3] >> (place & 7) & 1) !== bit) { this.#search = null; this.#state = 'idle'; } else if (place === 63) { this.#search = null; this.#state = 'function'; } else this.#search = { place: place + 1, step: 0 }; return; }
        this.#bits.push(bit); const size = { rom: 8, match: 64, function: 8, write: 24 }[this.#state]; if (this.#bits.length < size) return;
        const bytes = Array.from({ length: size / 8 }, (_, n) => this.#bits.slice(n * 8, n * 8 + 8).reduce((sum, value, i) => sum | value << i, 0)); this.#bits = []; this.#obey(bytes);
    }

    #say(bytes) { this.#answer = bytes.flatMap(byte => Array.from({ length: 8 }, (_, i) => byte >> i & 1)); }

    #obey(bytes) {
        const [code] = bytes;
        if (this.#state === 'match') { this.#state = bytes.every((byte, i) => byte === this.code[i]) ? 'function' : 'idle'; return; }
        if (this.#state === 'write') { this.memory.splice(2, 3, bytes[0], bytes[1], bytes[2] & 0x60 | 0x1f); this.#state = 'idle'; return; }
        if (this.#state === 'rom') {
            this.#state = 'function';
            if (code === 0x55) this.#state = 'match'; else if (code === 0xf0) this.#search = { place: 0, step: 0 }; else if (code === 0xec) this.#state = 'idle'; else if (code === 0x33) this.#say(this.code); else if (code !== 0xcc) this.#state = 'idle';
            return;
        }
        if (code === 0x44) this.#measure(); else if (code === 0xbe) { this.#say([...this.memory, crc(this.memory)]); this.#state = 'idle'; } else if (code === 0x4e) this.#state = 'write'; else if (code === 0xb4) { this.#say([1, 1]); this.#state = 'idle'; } else this.#state = 'idle';
    }

    #measure() {
        const { io } = this, bits = this.memory[4] >> 5 & 3, time = TIMES[bits] * .8 * MS; this.#state = 'busy'; this.#busyUntil = io.now + time;
        io.after(time, () => { const value = Math.round(Math.max(-55, Math.min(125, io.properties.temperature)) * 16) & ~((1 << 3 - bits) - 1); this.memory[0] = value & 255; this.memory[1] = value >> 8 & 255; });
    }
    frame() { return { isBusy: this.#state === 'busy' && this.io.now < this.#busyUntil, code: this.code.map(byte => byte.toString(16).padStart(2, '0')).join(' ').toUpperCase() }; }
}
