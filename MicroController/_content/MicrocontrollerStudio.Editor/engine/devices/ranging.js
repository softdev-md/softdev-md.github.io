// The VL53L0X: a laser that measures the time of the light. Its registers are kept by pages, as the libraries of Pololu and ST use them.
import { BusDevice } from './displays.js';

const MS = 1e6, FAR = 2000;
/** What the registers hold after the power comes: the names of the chip, its steps and their times. */
const DEFAULTS = { 0x01: 0xff, 0x44: 0x00, 0x45: 0x20, 0x46: 0x26, 0x50: 0x06, 0x51: 0x00, 0x52: 0x96, 0x70: 0x04, 0x71: 0x01, 0x72: 0xfe, 0x84: 0x01, 0xc0: 0xee, 0xc1: 0xaa, 0xc2: 0x10, 0xf8: 0x03, 0xf9: 0x00 };

export class LaserRangefinder extends BusDevice {
    #turn = 0;
    constructor(io) {
        super(io, 'VCC', 'GND', 2.6); io.resistor('XSHUT', 'VCC', 10000); io.resistor('GPIO1', 'VCC', 10000); this.interrupt = io.branch('GPIO1', 'GND'); this.#reset();
        io.watch('XSHUT', () => { if (!this.#isAwake) this.#reset(); });
    }
    get #isAwake() { return this.io.volts('XSHUT') - this.io.volts('GND') > 1; }
    get isReady() { return this.power.isOn && this.#isAwake; }
    get address() { return this.own; }

    #reset() { this.own = 0x29; this.pages = new Map(); this.pointer = 0; this.#turn++; this.isMeasuring = false; for (const [at, value] of Object.entries(DEFAULTS)) this.#page(0)[at] = value; }
    #page(number) { let page = this.pages.get(number); if (!page) this.pages.set(number, page = new Uint8Array(256)); return page; }
    /** The register 0xFF chooses the page; 0x80 opens the inner registers of the same page. */
    get #now() { return this.page ?? 0; }

    begin(isReading) { this.isFirst = !isReading; }
    write(byte) {
        if (this.isFirst) { this.pointer = byte; this.isFirst = false; return true; }
        const at = this.pointer; this.pointer = at + 1 & 255;
        if (at === 0xff) { this.page = byte; return true; }
        this.#page(this.#now)[at] = byte; if (this.#now) return true;
        if (at === 0x00 && !this.isInner) this.#start(byte); else if (at === 0x80) this.isInner = byte !== 0; else if (at === 0x0b && byte & 1) this.#clear(); else if (at === 0x8a) this.own = byte & 127;
        return true;
    }
    read() {
        const at = this.pointer, page = this.#page(this.#now); this.pointer = at + 1 & 255;
        // The memory of the factory answers at once: the strobe is ready, and there are 16 plain SPADs.
        if (at === 0x83) return 1; if (this.#now && at === 0x92) return 0x10;
        return page[at];
    }

    #start(mode) { const turn = ++this.#turn; if (mode & 0x40) { this.#finish(false); return; } if (!(mode & 7)) return; this.isMeasuring = true; this.isEndless = (mode & 6) !== 0; this.#page(0)[0] = this.isEndless ? mode : mode & ~1; this.#measure(turn); }
    #measure(turn) { this.io.after(33 * MS, () => { if (turn !== this.#turn || !this.isReady) return; this.#finish(true); if (this.isEndless) this.#measure(turn); else this.isMeasuring = false; }); }

    #finish(isRange) {
        const page = this.#page(0), put = (at, value) => { page[at] = value >> 8; page[at + 1] = value & 255; };
        if (isRange) {
            const { io } = this, real = (io.world ? io.world.ray(io.part.id) * 10 : io.properties.distance), isSeen = real <= FAR, distance = isSeen ? Math.max(20, real) + (io.noise() - .5) * (4 + real * .01) : 8190;
            page[0x14] = (isSeen ? 11 : 4) << 3 | 1; put(0x16, 16 << 8); put(0x1a, isSeen ? Math.min(60000, 4e6 / (distance + 20)) : 8); put(0x1c, 20); put(0x1e, Math.round(distance));
        }
        page[0x00] &= ~1; page[0x13] = 4; this.io.set(this.interrupt, 1 / 30);
    }
    #clear() { this.#page(0)[0x13] = 0; this.io.set(this.interrupt, 0); }
    frame() { return { isMeasuring: this.isMeasuring && this.isReady }; }
}
