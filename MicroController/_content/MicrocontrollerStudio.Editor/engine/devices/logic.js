// A relay, a keypad and a shift register.
import { bounce, CONTACT } from './basic.js';

const MS = 1e6;

/** A relay module: a small signal joins COM with NO, without it COM is joined with NC. */
export class Relay {
    #isOn = false; #wanted = false;
    constructor(io) {
        this.io = io; this.power = io.power('VCC', 'GND', 4, 6); this.coil = io.branch('VCC', 'GND'); this.closed = io.branch('COM', 'NC'); this.open = io.branch('COM', 'NO');
        this.isLow = io.properties.trigger === 'low'; io.resistor('IN', this.isLow ? 'VCC' : 'GND', 10000);
        io.watch('IN', () => this.#look()); io.watch('VCC', () => this.#look());
    }
    start() { this.io.set(this.closed, CONTACT); this.#look(); }
    #look() {
        const { io } = this, isWanted = this.power.isOn && (this.isLow ? io.volts('VCC') - io.volts('IN') > 2.5 : io.volts('IN') - io.volts('GND') > 2); if (isWanted === this.#wanted) return;
        this.#wanted = isWanted; io.set(this.coil, isWanted ? 1 / 70 : 0);
        // The contact leaves one side at once and comes to the other a little later.
        io.after(isWanted ? 3 * MS : 2 * MS, () => { if (this.#wanted === isWanted) io.set(isWanted ? this.closed : this.open, 0); });
        io.after(isWanted ? 7 * MS : 4 * MS, () => { if (this.#wanted === isWanted) { this.#isOn = isWanted; io.set(isWanted ? this.open : this.closed, CONTACT); } });
    }
    frame() { return { isOn: this.#isOn }; }
}

/** A keypad of four rows and four columns: a key joins its row with its column. */
export class Keypad {
    #keys = new Map();
    constructor(io) { this.io = io; this.contacts = Array.from({ length: 16 }, (_, key) => io.branch(`R${(key >> 2) + 1}`, `C${(key & 3) + 1}`)); }
    input(name, value) {
        const key = name.startsWith('key:') ? +name.slice(4) : -1, contact = this.contacts[key]; if (!contact || value === (this.#keys.get(key)?.isPressed ?? false)) return;
        const state = this.#keys.get(key) ?? {}; this.#keys.set(key, state); state.isPressed = value; bounce(this.io, state, value, isClosed => this.io.set(contact, isClosed ? CONTACT : 0));
    }
    frame() { return { pressed: [...this.#keys].filter(([, state]) => state.isPressed).map(([key]) => key) }; }
}

/** The 74HC595: bits come one after another by SHCP and go to the eight outputs together by STCP. */
export class ShiftRegister {
    #bits = 0; #shown = 0; #next;
    constructor(io) {
        this.io = io; this.power = io.power('VCC', 'GND', 2, 6);
        this.outputs = Array.from({ length: 8 }, (_, i) => io.output(`Q${i}`, 'VCC', 'GND')); this.last = io.output('Q7S', 'VCC', 'GND');
        const on = (pin, run) => io.watchLevel(pin, 'VCC', 'GND', run, .55);
        on('SHCP', isHigh => { if (isHigh && this.isHigh('MR')) this.#shift(this.isHigh('DS') ? 1 : 0); });
        on('STCP', isHigh => { if (isHigh) { this.#shown = this.#bits; this.#show(); } });
        on('MR', isHigh => { if (!isHigh) { this.#bits = 0; this.last.set(false); } });
        on('OE', () => this.#show()); io.watch('VCC', () => this.#show());
        // The hardware SPI of a board gives whole bytes.
        io.onSpi(this, { select: 'STCP', clock: 'SHCP', data: 'DS', answer: 'Q7S' });
    }
    start() { this.last.set(false); this.#show(); }
    isHigh(pin) { const { io } = this; return io.volts(pin) - io.volts('GND') > .5 * this.power.volts; }
    #shift(bit) { this.#bits = (this.#bits << 1 | bit) & 0xff; this.last.set(this.#bits > 127); }
    #show() { const isOff = !this.power.isOn || this.isHigh('OE'); this.outputs.forEach((output, i) => output.set(isOff ? null : (this.#shown >> i & 1) === 1)); }

    /** The registers whose data come from this one; the board gives nothing to them itself. */
    get #followers() { return this.#next ??= this.io.simulation.spiDevices.filter(({ device, data }) => device !== this && device instanceof ShiftRegister && data === this.io.net('Q7S')).map(item => item.device); }
    get isChained() { return this.io.simulation.spiDevices.some(({ device, answer }) => device !== this && device instanceof ShiftRegister && answer === this.io.net('DS')); }
    /** The clock moves the bits always. */
    get isSelected() { return true; }
    transfer(byte) { if (!this.power.isOn || !this.isHigh('MR')) return 0xff; const before = this.#bits; this.#bits = byte; this.last.set(byte > 127); for (const next of this.#followers) next.transfer(before); return before; }
    end() { }
    frame() { return { outputs: this.power.isOn && !this.isHigh('OE') ? this.#shown : 0 }; }
}
