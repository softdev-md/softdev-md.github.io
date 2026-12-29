// The ATmega328P: the processor of Arduino Uno and Nano. The addresses and the vectors are from the datasheet (DS40002061).
import { Cpu } from './cpu.js';
import { Timer } from './timer.js';
import { Usart, Spi, Twi } from './serial.js';

/** The ports in the order of the pins: pin 0–7 is port B, 8–15 port C, 16–23 port D. */
const PORTS = [{ name: 'B', pin: 0x23 }, { name: 'C', pin: 0x26 }, { name: 'D', pin: 0x29 }];
export const B = 0, C = 8, D = 16;

const DIVIDERS = [0, 1, 8, 64, 256, 1024, 0, 0];
const TIMERS = [
    { is16: false, dividers: DIVIDERS, outputs: [D + 6, D + 5], vectors: { compare: [14, 15], overflow: 16 }, registers: { flags: 0x35, controlA: 0x44, controlB: 0x45, count: 0x46, compare: [0x47, 0x48], mask: 0x6e } },
    { is16: true, dividers: DIVIDERS, outputs: [B + 1, B + 2], vectors: { capture: 10, compare: [11, 12], overflow: 13 }, registers: { flags: 0x36, controlA: 0x80, controlB: 0x81, count: 0x84, capture: 0x86, compare: [0x88, 0x8a], mask: 0x6f } },
    { is16: false, dividers: [0, 1, 8, 32, 64, 128, 256, 1024], outputs: [B + 3, D + 3], vectors: { compare: [7, 8], overflow: 9 }, registers: { flags: 0x37, controlA: 0xb0, controlB: 0xb1, count: 0xb2, compare: [0xb3, 0xb4], mask: 0x70 } },
];

/** What a pin does to its wire. */
export const PinMode = Object.freeze({ input: 0, pullUp: 1, low: 2, high: 3 });

export class Atmega328p {
    #forced = new Array(24).fill(null); #modes = new Uint8Array(24); #levels = new Uint8Array(3); #conversion; #writing; #watchdog; #isFirstConversion = true; #unlocked = 0; #enabled = 0;

    /** @param host { pinChanged(pin, mode), voltage(channel) => volts, reference() => volts, watchdogReset() } */
    constructor(host, frequency = 16e6) {
        this.host = host;
        const cpu = this.cpu = new Cpu({ flashWords: 16384, ramStart: 0x100, ramEnd: 0x8ff });
        cpu.frequency = this.frequency = frequency;
        this.eeprom = new Uint8Array(1024).fill(0xff);
        this.#addPorts();
        this.#addExternalInterrupts();
        const drive = (pin, level) => { if (this.#forced[pin] !== level) { this.#forced[pin] = level; this.#update(pin >> 3); } };
        this.timers = TIMERS.map(config => new Timer(cpu, config, drive));
        this.usart = new Usart(cpu, { registers: { status: 0xc0, control: 0xc1, frame: 0xc2, rateLow: 0xc4, rateHigh: 0xc5, data: 0xc6 }, vectors: { received: 18, empty: 19, sent: 20 }, pins: { rx: D, tx: D + 1 } }, { drive, level: pin => this.level(pin) });
        this.spi = new Spi(cpu, { registers: { control: 0x4c, status: 0x4d, data: 0x4e }, vector: 17 });
        this.twi = new Twi(cpu, { registers: { rate: 0xb8, status: 0xb9, data: 0xbb, control: 0xbc }, vector: 24 });
        this.#addConverter();
        this.#addEeprom();
        this.#addWatchdog();
        this.reset(1);
    }

    /** Nanoseconds from the start. */
    get time() { return this.cpu.cycles * 1e9 / this.frequency; }

    load(bytes) { this.cpu.load(bytes); this.reset(1); }

    /** @param cause The bit of MCUSR: 1 the power, 2 the button, 8 the watchdog. */
    reset(cause = 2) {
        const { cpu } = this;
        cpu.reset(); cpu.data[0x54] = cause;
        this.#forced.fill(null); this.#isFirstConversion = true; this.#unlocked = this.#enabled = 0;
        for (const part of [...this.timers, this.usart, this.spi, this.twi]) part.reset();
        for (let port = 0; port < 3; port++) this.#update(port);
    }

    /** Runs until a moment in nanoseconds. */
    run(until) { this.cpu.run(until * this.frequency / 1e9); }

    /** Where the program stops, in bytes of its memory; see `Cpu.setHalts`. */
    setHalts(always, steps, starts, range) { const words = addresses => addresses.map(address => address >> 1); this.cpu.setHalts(words(always), words(steps), words(starts), range); }
    get halt() { return this.cpu.halt; }
    /** How much more the stack pointer is at the beginning of the next function that the same caller calls: a call puts its address on the stack at once. */
    get startGap() { return 0; }

    stopBefore(time) { this.cpu.stopBefore(time * this.frequency / 1e9); }

    level(pin) { return (this.#levels[pin >> 3] >> (pin & 7) & 1) === 1; }

    mode(pin) { return this.#modes[pin]; }

    /** Tells the processor the level of a pin. */
    setLevel(pin, isHigh) {
        const port = pin >> 3, bit = 1 << (pin & 7), before = this.#levels[port];
        if (((before & bit) !== 0) === isHigh) return;
        this.#levels[port] = isHigh ? before | bit : before & ~bit;
        const { cpu } = this, { data } = cpu;
        if (data[0x6b + port] & bit) { data[0x3b] |= 1 << port; this.#tellChanges(); }
        if (pin === D + 2 || pin === D + 3) {
            const index = pin - D - 2, sense = data[0x69] >> index * 2 & 3;
            if (sense === 1 || sense === (isHigh ? 3 : 2)) data[0x3c] |= 1 << index;
            this.#tellExternal();
        }
        if (pin === D) this.usart.changed(isHigh);
        if (pin === B) this.timers[1].captured(isHigh);
    }

    /** What the debugger reads: a register by its number in the debug data (32 is the stack pointer), and the data memory, where an address of a variable has the bit 23. A look changes nothing. */
    get registerSize() { return 1; }
    register(number) { return number < 32 ? this.cpu.data[number] : number === 32 ? this.cpu.sp : null; }
    peek(address, length) { const { data } = this.cpu, from = address >= 0x800000 ? address - 0x800000 : address; return from + length <= data.length ? data.slice(from, from + length) : null; }
    /** What the debugger changes, while the chip stands. Gives whether it could: the registers of the devices are left alone. */
    setRegister(number, value) { if (number > 31) return false; this.cpu.data[number] = value; return true; }
    poke(address, bytes) { const { data } = this.cpu, from = address >= 0x800000 ? address - 0x800000 : address; if (from < 0x100 || from + bytes.length > data.length) return false; data.set(bytes, from); return true; }

    /**
     * Goes from the function where the program stands to its callers.
     * @param isStart Whether it stands at the beginning of the function. @param calls The table `SketchData.Calls`.
     * @returns For every caller the place of the call, or where an interrupt has come, and its registers as they were: { address, isInterrupted, registers }.
     */
    *callers(isStart, calls = []) {
        const { data, ramEnd } = this.cpu, pieces = []; for (let at = 0; at < calls.length; at += 5 + calls[at + 4] * 2) pieces.push(at);
        let { address } = this.halt, { sp } = this.cpu, homes = Array.from({ length: 32 }, (_, number) => number);
        while (true) {
            const at = pieces.find(piece => address >= calls[piece] && address < calls[piece + 1]); if (at === undefined && !isStart) return;
            const [register, offset, count] = isStart ? [32, 2, 0] : calls.slice(at + 2, at + 5), top = (register === 32 ? sp : data[homes[register]] | data[homes[register + 1]] << 8) + offset; if (!(top > sp && top <= ramEnd)) return;
            const back = (data[top - 1] << 8 | data[top]) * 2, word = place => this.cpu.flash[place >> 1], isCall = (word(back - 4) & 0xfe0e) === 0x940e || (word(back - 2) & 0xf000) === 0xd000 || word(back - 2) === 0x9509;
            homes = [...homes]; for (let i = 0; i < count; i++) homes[calls[at + 5 + i * 2]] = top + calls[at + 6 + i * 2];
            const own = homes, stack = top; [address, sp, isStart] = [isCall ? back - 1 : back, top, false];
            yield { address, isInterrupted: !isCall, registers: { registerSize: 1, register: number => number < 32 ? data[own[number]] : number === 32 ? stack : null, setRegister: (number, value) => { if (number > 31) return false; data[own[number]] = value; return true; }, peek: (from, length) => this.peek(from, length) } };
        }
    }

    /** The registers for the panel of the processor. */
    get state() {
        const { cpu } = this, { data } = cpu;
        return {
            pc: cpu.pc * 2, sp: cpu.sp, sreg: data[95], cycles: cpu.cycles, isSleeping: cpu.isSleeping, registers: [...data.subarray(0, 32)], lowestStack: cpu.lowestStack, ramEnd: cpu.ramEnd, ramStart: cpu.ramStart,
            ports: PORTS.map(({ name, pin }, index) => ({ name, direction: data[pin + 1], output: data[pin + 2], input: this.#levels[index] })), timers: this.timers.map(timer => timer.state), baud: data[0xc1] & 24 ? Math.round(this.usart.baud) : 0,
        };
    }

    #addPorts() {
        const { cpu } = this;
        PORTS.forEach(({ pin }, port) => {
            cpu.isActing[pin] = 1;
            cpu.reads[pin] = () => this.#levels[port];
            cpu.writes[pin] = value => { cpu.data[pin + 2] ^= value; this.#update(port); };
            cpu.writes[pin + 1] = cpu.writes[pin + 2] = (value, address) => { cpu.data[address] = value; this.#update(port); };
        });
    }

    #update(port) {
        const { data } = this.cpu, { pin } = PORTS[port], direction = data[pin + 1], output = data[pin + 2];
        for (let bit = 0; bit < 8; bit++) {
            const place = port * 8 + bit, forced = this.#forced[place], isOutput = direction >> bit & 1, isHigh = output >> bit & 1;
            // The transmitter of the serial port takes its pin over; a timer drives it only when it is an output.
            const mode = forced !== null && (isOutput || place === D + 1) ? PinMode.low + forced : isOutput ? PinMode.low + isHigh : isHigh ? PinMode.pullUp : PinMode.input;
            if (mode !== this.#modes[place]) { this.#modes[place] = mode; this.host.pinChanged(place, mode); }
        }
    }

    #tellExternal() {
        const { cpu } = this, { data } = cpu;
        for (const index of [0, 1]) {
            const isLow = (data[0x69] >> index * 2 & 3) === 0 && !this.level(D + 2 + index);
            cpu.interrupt(1 + index, (data[0x3d] >> index & 1) === 1 && ((data[0x3c] >> index & 1) === 1 || isLow));
        }
    }

    #tellChanges() { const { cpu } = this, { data } = cpu; for (const port of [0, 1, 2]) cpu.interrupt(3 + port, (data[0x3b] & data[0x68] & 1 << port) !== 0); }

    #addExternalInterrupts() {
        const { cpu } = this, { data } = cpu;
        cpu.isActing[0x3c] = cpu.isActing[0x3b] = 1;
        cpu.writes[0x3c] = value => { data[0x3c] &= ~value; this.#tellExternal(); };
        cpu.writes[0x3b] = value => { data[0x3b] &= ~value; this.#tellChanges(); };
        cpu.writes[0x69] = cpu.writes[0x3d] = (value, address) => { data[address] = value; this.#tellExternal(); };
        cpu.writes[0x68] = value => { data[0x68] = value; this.#tellChanges(); };
        for (const index of [0, 1]) cpu.served[1 + index] = () => { data[0x3c] &= ~(1 << index); this.#tellExternal(); };
        for (const port of [0, 1, 2]) cpu.served[3 + port] = () => { data[0x3b] &= ~(1 << port); };
    }

    #addConverter() {
        const { cpu } = this, { data } = cpu, tell = () => cpu.interrupt(21, (data[0x7a] & 0x18) === 0x18);
        const start = () => {
            const divider = Math.max(2, 1 << (data[0x7a] & 7)), mux = data[0x7c];
            cpu.plan(this.#conversion, cpu.cycles + (this.#isFirstConversion ? 25 : 13) * divider);
            this.#isFirstConversion = false;
            this.#conversion.mux = mux;
        };
        this.#conversion = { at: 0, mux: 0, run: () => {
            const { mux } = this.#conversion, channel = mux & 15, reference = [this.host.reference(), 5, 5, 1.1][mux >> 6];
            const volts = channel < 8 ? this.host.voltage(channel) : channel === 8 ? 0.314 : channel === 14 ? 1.1 : 0;
            const value = Math.max(0, Math.min(1023, Math.floor(volts * 1024 / reference))), result = mux & 32 ? value << 6 : value;
            data[0x78] = result; data[0x79] = result >> 8; data[0x7a] = data[0x7a] & ~64 | 16;
            if ((data[0x7a] & 0xa0) === 0xa0 && (data[0x7b] & 7) === 0) { data[0x7a] |= 64; start(); }
            tell();
        } };
        cpu.writes[0x7a] = value => {
            const was = data[0x7a];
            data[0x7a] = value & 0xaf | (value & 16 ? 0 : was & 16) | was & 64;
            if (!(value & 128)) { cpu.events.cancel(this.#conversion); data[0x7a] &= ~64; this.#isFirstConversion = true; }
            else if ((value & 64) && !(was & 64)) { data[0x7a] |= 64; start(); }
            tell();
        };
        cpu.served[21] = () => { data[0x7a] &= ~16; };
    }

    #addEeprom() {
        const { cpu } = this, { data } = cpu, place = () => (data[0x42] << 8 | data[0x41]) & 1023, tell = () => cpu.interrupt(22, (data[0x3f] & 10) === 8);
        this.#writing = { at: 0, run: () => { data[0x3f] &= ~2; tell(); } };
        cpu.writes[0x3f] = value => {
            const was = data[0x3f];
            data[0x3f] = value & 0x38 | was & 2;
            if (value & 4) { data[0x3f] |= 4; this.#enabled = cpu.cycles + 4; }
            if ((value & 2) && (was & 4) && cpu.cycles <= this.#enabled + 2 && !(was & 2)) {
                const mode = value >> 4 & 3;
                if (mode !== 2) this.eeprom[place()] = 0xff;
                if (mode !== 1) this.eeprom[place()] &= data[0x40];
                data[0x3f] = data[0x3f] & ~4 | 2;
                cpu.plan(this.#writing, cpu.cycles + (mode ? 0.0018 : 0.0034) * this.frequency);
            } else if ((value & 1) && !(was & 2)) data[0x40] = this.eeprom[place()];
            tell();
        };
    }

    #addWatchdog() {
        const { cpu } = this, { data } = cpu;
        const plan = cycles => {
            const control = data[0x60];
            if (control & 0x48) cpu.plan(this.#watchdog, cycles + 0.016 * 2 ** (control & 7 | control >> 2 & 8) * this.frequency); else cpu.events.cancel(this.#watchdog);
        };
        this.#watchdog = { at: 0, run: at => {
            if (data[0x60] & 64) { data[0x60] |= 128; if (data[0x60] & 8) data[0x60] &= ~64; cpu.interrupt(6, true); plan(at); }
            else this.host.watchdogReset();
        } };
        cpu.writes[0x60] = value => {
            const isUnlocked = cpu.cycles <= this.#unlocked;
            if ((value & 24) === 24) this.#unlocked = cpu.cycles + 6;
            // Without the unlocking sequence the period and the reset cannot be changed.
            data[0x60] = isUnlocked ? value & 0x6f | data[0x60] & 128 : data[0x60] & 0xaf & ~(value & 128) | value & 64 | data[0x60] & 8;
            plan(cpu.cycles);
        };
        cpu.served[6] = () => { data[0x60] &= ~128; };
        cpu.onWatchdogReset = plan;
    }
}
