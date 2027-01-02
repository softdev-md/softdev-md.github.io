// An ESP32 as a processor of the engine: it runs by nanoseconds, moves its pins and takes the levels of the wires.
import { trustSimulator } from '../internet/certificates.js';
import { labelsOf } from './labels.js';
import { instantiate } from './module.js';

export const PINS = 49;
/** How many cycles an instruction takes on the board. */
export const INSTRUCTION = 2;
/** What a pin does to its wire; the numbers are the same as those of the AVR. */
export const PinMode = Object.freeze({ input: 0, pullUp: 1, low: 2, high: 3, pullDown: 4 });

/** The pins are looked at not more often than this, and always at the end of a slice. */
/** For so long after a change of a pin the chip counts as busy, in nanoseconds. */
const LIVE = 20e6;
const HALTED = 9, LOOK = 100e3, SLICE = 1e6, TABLE = 0x8000, APPLICATION = 0x10000, FLASH_4MB = 2, DESCRIPTION = 0xabcd5432;

/** The steps of the two-wire bus by the numbers of the module. */
const STEPS = ['start', 'byte', 'byte', 'stop'];

/** What the controller of the CAN asks for and what it is told, by the numbers of the module. */
const CAN_ORDERS = ['leave', 'join', 'listen', 'send', 'abort', 'recover'], CAN_EVENTS = ['received', 'sent', 'lost', 'unanswered', 'bitError', 'receiveError', 'aborted', 'recovered'];

/** A frame of the CAN from the registers of its controller: the head, the number from its highest bit, the data. */
function frameOf(bytes) {
    const isLong = (bytes[0] & 128) !== 0, isRemote = (bytes[0] & 64) !== 0, length = Math.min(8, bytes[0] & 15), at = isLong ? 5 : 3;
    return { id: isLong ? bytes[1] * 2 ** 21 + bytes[2] * 2 ** 13 + bytes[3] * 32 + (bytes[4] >> 3) : bytes[1] << 3 | bytes[2] >> 5, isLong, isRemote, length, data: isRemote ? [] : [...bytes.subarray(at, at + length)] };
}
function bytesOf({ id, isLong = false, isRemote = false, length, data }) {
    const high = isLong ? id * 8 : id * 32, number = isLong ? [Math.floor(high / 2 ** 24) & 255, high / 65536 & 255, high / 256 & 255, high & 255] : [high >> 8, high & 255], bytes = new Uint8Array(13);
    bytes[0] = (isLong ? 128 : 0) | (isRemote ? 64 : 0) | length; bytes.set(number, 1); if (!isRemote) bytes.set(data, 1 + number.length); return bytes;
}

/** The table of partitions of Arduino for an application that comes without its own. */
const PARTITIONS = [['nvs', 1, 2, 0x9000, 0x5000], ['otadata', 1, 0, 0xe000, 0x2000], ['app0', 0, 0x10, 0x10000, 0x300000], ['spiffs', 1, 0x82, 0x310000, 0xe0000], ['coredump', 1, 3, 0x3f0000, 0x10000]];
/** The MD5 sum of the lines above: without it the bootloader and the program do not take the table. A test checks it. */
const SUM = '98f492a471b542a1572d58e33e614dc8';

export function partitions() {
    const table = new Uint8Array(PARTITIONS.length * 32 + 32).fill(255), view = new DataView(table.buffer);
    PARTITIONS.forEach(([name, type, subtype, offset, size], i) => { const at = i * 32; table.fill(0, at, at + 32); view.setUint16(at, 0x50aa, true); table[at + 2] = type; table[at + 3] = subtype; view.setUint32(at + 4, offset, true); view.setUint32(at + 8, size, true); table.set(new TextEncoder().encode(name), at + 12); });
    const end = PARTITIONS.length * 32; table.fill(0xeb, end, end + 2); table.set(SUM.match(/../g).map(pair => parseInt(pair, 16)), end + 16);
    return table;
}

/** Finds the piece of a program in `SketchData.Calls` by an address: gives a function that tells where its numbers are. */
export function piecesOf(calls) {
    const pieces = []; for (let at = 0; at < calls.length; at += 5 + calls[at + 4] * 2) pieces.push(at);
    return address => { let low = 0, high = pieces.length; while (low < high) { const middle = low + high >> 1; if (calls[pieces[middle]] <= address) low = middle + 1; else high = middle; } const at = pieces[low - 1]; return at !== undefined && address < calls[at + 1] ? at : undefined; };
}

/** Where the applications of a whole image begin. */
function applicationsOf(image) {
    const view = new DataView(image.buffer, image.byteOffset), places = [];
    for (let at = TABLE; at < TABLE + 0xc00 && view.getUint16(at, true) === 0x50aa; at += 32) if (!image[at + 2] && view.getUint32(at + 4, true) < image.length) places.push(view.getUint32(at + 4, true));
    return places;
}

export class Esp32 {
    #wasm; #at; #table; #kindOf; #goal = 0; #stop = 0; #isInside = false; #origin = 0; #now = 0; #isLooking = true; #looked = -Infinity; #ports = new Uint8Array(PINS); #volts = new Map(); #sent = []; #late = [];
    /** Where the program stands because it should stop there: { address, stack }, or null. */
    halt = null;

    /**
     * @param chip 'esp32', 'esp32s3' or 'esp32c3', a RISC-V
     * @param host { pinChanged(pin, mode), waveChanged(pin, frequency, share), frame(pin, bits), device(index), spi(clock, data, answer, low, sent, received, wave), uart(pins, wave), wire(data, clock, step), can(event, pins, bit, frame, options), radio(packet), log(text) }
     * @param places The pins [data, clock] of every device on the two-wire buses.
     * @param options networks: the access points on the air, [name, password]; own: the access point of the firmware that a guest joins.
     */
    constructor(chip, host, places, { flash = 4, psram = 0, networks = [], own = null } = {}) {
        this.host = host; this.isRiscV = this.keepsStack = chip === 'esp32c3'; this.modes = new Uint8Array(PINS); this.waves = new Array(PINS).fill(null); this.levels = new Int8Array(PINS).fill(-1); this.hasRadio = false; this.fault = null; this.starts = 0;
        const wasm = this.#wasm = instantiate(chip, {
            pin: (cycle, pin, state) => { this.#reach(cycle); this.#isLooking = true; if (state === 2) { wasm.exports.studio_stop(); if (!this.#ports[pin]) this.#change(pin, PinMode.input); } else if (!this.waves[pin] && !this.#ports[pin]) this.#change(pin, state ? PinMode.high : PinMode.low); },
            // The program has chosen what its pins are for.
            look: () => { this.#isLooking = true; wasm.exports.studio_stop(); },
            frame: (cycle, pin, bits) => { this.#reach(cycle); host.frame(pin, bits); },
            wire_start: (cycle, index, address, isReading) => { const device = host.device(index); if (!device || device.address !== address || !device.isReady) return 0; device.end(); device.begin(isReading !== 0); return 1; },
            wire_write: (index, byte) => host.device(index)?.write(byte) ? 1 : 0,
            wire_read: index => host.device(index)?.read(true) ?? 255,
            wire_stop: index => { host.device(index)?.end(); },
            spi: (clock, data, answer, low, sent, received, start, bit, shape) => { this.#reach(start); host.spi?.(clock, data, answer, low, sent, received, { ...this.#wave(start, bit), shape }); },
            uart: (start, pins, bit, byte) => host.uart?.(pins, { ...this.#wave(start, bit), byte }),
            wire: (start, data, clock, kind, byte, bit) => host.wire?.(data, clock, { ...this.#wave(start, bit), kind: STEPS[kind], byte: byte & 255, ack: byte > 255 }),
            can: (cycle, kind, output, input, bit, flags, frame) => { this.#reach(cycle); host.can?.(CAN_ORDERS[kind], { output, input }, bit * 1e9 / this.frequency, kind === 3 ? frameOf(frame) : null, { isOwn: (flags & 1) !== 0, isAlone: (flags & 2) !== 0, isOnce: (flags & 4) !== 0 }); },
            log: text => host.log?.(text),
            radio: packet => host.radio?.(packet),
        });
        this.#at = wasm.give(Uint8Array.from(places.flat()), at => wasm.exports.studio_new(wasm.kind, flash, psram, at, places.length));
        this.#table = wasm.exports.studio_alloc(PINS * 16); this.flash = flash << 20;
        this.frequency = wasm.exports.studio_frequency(this.#at);
        this.#load(0, wasm.rom);
        const tell = (call, [name, password]) => wasm.give(new TextEncoder().encode(name), (at, length) => wasm.give(new TextEncoder().encode(password), (from, count) => call(this.#at, at, length, from, count)));
        for (const network of networks) tell(wasm.exports.studio_wifi, network);
        if (own) tell(wasm.exports.studio_visit, own);
    }

    #load(kind, data) { if (this.#wasm.give(data, (at, length) => this.#wasm.exports.studio_load(this.#at, kind, at, length))) throw new Error('The emulator does not take the image.'); }
    /** Gives the chip its whole flash memory and starts it. */
    begin(image, isDirect = false) { this.#load(5, image); this.#boot(isDirect); }
    #boot(isDirect) { this.#late.length = 0; if (this.#wasm.exports.studio_boot(this.#at, isDirect ? 1 : 0)) throw new Error('The firmware does not start.'); }
    /** Calls a function of the module that only this chip has. */
    tell(name, ...values) { this.#wasm.exports[name](this.#at, ...values); }
    #loadAt(offset, data) { this.#wasm.give(data, (at, length) => this.#wasm.exports.studio_load_at(this.#at, offset, at, length)); }

    /** @param image The whole flash memory with the table of partitions, or an application alone. */
    load(image) {
        const isWhole = image[TABLE] === 0xaa && image[TABLE + 1] === 0x50;
        // The smallest programs have no description; they start at once, without the bootloader.
        const isDirect = !isWhole && new DataView(image.buffer, image.byteOffset).getUint32(32, true) !== DESCRIPTION;
        image = trustSimulator(image, isWhole ? applicationsOf(image) : [0]);
        if (isWhole) this.#load(5, image);
        else {
            const bootloader = this.#wasm.bootloader.slice(); bootloader[3] = bootloader[3] & 15 | FLASH_4MB << 4;
            this.#load(1, bootloader); this.#loadAt(TABLE, partitions()); this.#loadAt(APPLICATION, image);
        }
        const labels = labelsOf(image); if (labels) this.hasRadio = !this.#wasm.give(new TextEncoder().encode(labels), (at, length) => this.#wasm.exports.studio_labels(this.#at, at, length));
        this.#boot(isDirect);
    }

    /** Nanoseconds from the start of the circuit. */
    get time() { return this.#isInside ? this.#now : this.#origin + this.cycles * 1e9 / this.frequency; }
    get cycles() { return this.#wasm.exports.studio_cycles(this.#at); }

    /** Lets the processor do less in the same time: an instruction takes this number of cycles, `INSTRUCTION` as on the board. Clocks and timers do not feel it. */
    setPace(cycles) { this.#wasm.exports.studio_pace(this.#at, cycles); }

    /** When a bit begins on the wires and how long it is, in nanoseconds. */
    #wave(cycle, bit) { return { start: this.#origin + cycle * 1e9 / this.frequency, bit: bit * 1e9 / this.frequency }; }

    #reach(cycle) { if (cycle >= 0) this.#now = Math.max(this.#now, this.#origin + cycle * 1e9 / this.frequency); }

    run(until) {
        while (this.#late.length && this.#late[0][0] < until) { if (this.#late[0][0] > this.time + .5) { this.#go(this.#late[0][0]); if (this.fault || this.halt || this.#late[0][0] > this.time + .5) return; } this.#late.shift()[1](); }
        this.#go(until);
    }
    #go(until) {
        const { exports } = this.#wasm; this.#stop = until; if (this.time < until - .5) this.halt = null;
        while (!this.fault && !this.halt) {
            const from = this.time, goal = this.#goal = Math.min(this.#stop, from + SLICE);
            if (goal - from <= 0.5) break;
            this.#give();
            this.#now = from; this.#isInside = true;
            let code; try { code = exports.studio_run(this.#at, Math.ceil((goal - this.#origin) * this.frequency / 1e9), Date.now()); } finally { this.#isInside = false; }
            if (code === HALTED) this.halt = { address: exports.studio_halted(this.#at, 1), stack: exports.studio_halted(this.#at, 2) };
            else if (code) { this.fault = { reason: 'halted', code }; break; }
            const now = this.time;
            if (this.#isLooking || now - this.#looked >= LOOK) this.#look(now);
        }
    }

    /**
     * Where the program stops, before the instruction.
     * @param always The addresses where it always does.
     * @param steps Those where it does only while the stack pointer is from `low` to `high`; at `starts` it has to be from `least`.
     */
    setHalts(always, steps, starts, { low, high, least }) {
        const words = Uint32Array.from([...always, ...steps, ...starts]);
        this.#wasm.give(new Uint8Array(words.buffer), at => this.#wasm.exports.studio_halts(this.#at, at, always.length, steps.length, starts.length, low, Math.min(high, 0xffffffff), least));
    }
    /** How much more the stack pointer is at the beginning of the next function that the same caller calls: a function that is called by the current one still has its stack pointer. */
    get startGap() { return 1; }

    /** The number of the stack pointer in the debug data. */
    get stackNumber() { return 2; }
    /** Where the stack pointer of the caller is, for a chip whose calls do not move it: `keepsStack`. */
    topOf(isStart, calls = []) { for (const { registers } of this.callers(isStart, calls)) return registers.register(this.stackNumber); return undefined; }

    /** What the debugger reads: a register of the core that has stopped by its number in the debug data, and the memory. The registers of the devices are not read. */
    get registerSize() { return 4; }
    /** A call on an Xtensa moves the window of the registers by 8, and the first instruction of the function finishes that. */
    get startShift() { return this.keepsStack ? 0 : 8; }
    register(number) { const value = this.#wasm.exports.studio_register(this.#at, number); return value < 0 ? null : value; }
    peek(address, length) { const { exports, bytes } = this.#wasm, at = exports.studio_alloc(length); try { return exports.studio_peek(this.#at, address, at, length) === length ? bytes(at, length).slice() : null; } finally { exports.studio_free(at, length); } }
    /**
     * Goes from the function where the core stands to its callers, see `Atmega328p.callers`. Every function has a window of the registers, and the top bits of its return address
     * tell how far it is from the window of the caller. When the registers run out, the oldest windows go to the stack, "Xtensa ISA", 4.7.1.
     */
    *callers(isStart, calls = []) {
        if (this.isRiscV) { yield* this.#framesOf(isStart, calls); return; }
        const ALL = 128, WINDOW = 192, USED = 193, used = this.register(USED), word = address => { const bytes = address > 0 ? this.peek(address, 4) : null; return bytes && new DataView(bytes.buffer).getUint32(0, true); };
        const read = home => home === undefined ? null : home < 0 ? word(-home) : this.register(home), windowOf = (base, count) => Array.from({ length: count }, (_, i) => ALL + (base * 4 + i) % 64);
        // The handler of the interrupts, xtensa_vectors.S of ESP-IDF, looks as if the function that has been interrupted had called it with `call4`. The registers of that function are
        // in its stack: { exit, pc, ps, a0, a1, …, a15, … }.
        const interrupted = (pc, stack) => { for (let at = stack - 80; at > stack - 512; at -= 16) if (word(at + 16) === stack && (word(at + 4) & 0x3fffffff) === pc) return Array.from({ length: 16 }, (_, i) => -(at + 12 + i * 4)); return null; };
        let base = this.register(WINDOW), homes = windowOf(base, 16), isLive = true, before = 0; if (used === null || base === null) return;
        while (true) {
            // Before its first instruction a function still has the window of the caller.
            const size = isStart ? [2, 1, 3].find(count => read(homes[count * 4]) >>> 30 === count) : read(homes[0]) >>> 30, back = size && read(homes[isStart ? size * 4 : 0]), stack = read(homes[1]); if (!size) return; let isInterrupted = false;
            if (!isStart) {
                base = base - size & 15; isLive &&= (used >> base & 1) === 1;
                if (isLive) homes = windowOf(base, size * 4); else { homes = [16, 12, 8, 4].map(offset => offset - stack); const older = word(read(homes[1]) - 12); if (older) for (let i = 4; i < size * 4; i++) homes.push(size * 16 - (i - 4) * 4 - older); }
                const saved = size === 1 && before === 1 ? interrupted(back & 0x3fffffff, read(homes[1])) : null; if (saved) { homes = saved; isInterrupted = true; } else if (!(read(homes[1]) > stack)) return;
            }
            const own = isStart ? homes.slice(0, size * 4) : homes; isStart = false; before = isInterrupted ? 0 : size;
            yield { address: ((back & 0x3fffffff) | 0x40000000) - (isInterrupted ? 0 : 1), isInterrupted, registers: { registerSize: 4, register: number => read(own[number]), setRegister: (number, value) => { const home = own[number]; return home !== undefined && (home < 0 ? this.poke(-home, Uint8Array.from({ length: 4 }, (_, i) => value >>> i * 8)) : this.setRegister(home, value)); }, peek: (from, length) => this.peek(from, length) } };
        }
    }

    /** The same on a RISC-V: the compiler tells how far the frame of a function is from its stack pointer, and what it keeps there, see `SketchData.Calls`. */
    *#framesOf(isStart, calls) {
        const RETURN = 1, STACK = 2, INTERRUPTED = 64, FRAME = 128, pieceAt = piecesOf(calls);
        let { address, stack } = this.halt, homes = Array.from({ length: 32 }, (_, number) => ({ number }));
        for (let isLive = false; ;) {
            // What an interrupt has stopped may be a function that calls nothing and has no frame: the table does not tell about it, and the way back is still in its register.
            const at = isStart ? undefined : pieceAt(address); if (at === undefined && !isStart && !isLive) return;
            const known = homes, below = stack, word = place => { const bytes = this.peek(place, 4); return bytes && new DataView(bytes.buffer).getUint32(0, true); }, read = (number, from = known) => number === STACK ? below : from[number].number === undefined ? word(from[number].address) : this.register(from[number].number);
            const [register, offset, count] = at === undefined ? [STACK, 0, 0] : calls.slice(at + 2, at + 5);
            let isInterrupted = register === INTERRUPTED, top, back; homes = [...homes];
            // The handler of the interrupts keeps all the registers and where the program was, portasm.S of ESP-IDF. The frame of a second interrupt is on the same stack, that of the first one is where the task has it.
            if (isInterrupted) { const frame = word(stack + STACK * 4) === stack + FRAME ? stack : word(word(offset)); if (word(frame + STACK * 4) !== frame + FRAME) return; homes = homes.map((_, number) => ({ address: frame + number * 4 })); top = frame + FRAME; back = word(frame); }
            else {
                top = read(register) + offset; if (!(top >= stack)) return;
                for (let i = 0; i < count; i++) homes[calls[at + 5 + i * 2]] = { address: top + calls[at + 6 + i * 2] };
                back = read(RETURN, homes); if (!back || top === stack && back - 1 === address) return;
            }
            const own = homes, sp = top; isLive = isInterrupted; [address, stack, isStart] = [isInterrupted ? back : back - 1, top, false];
            const valueOf = number => number === STACK ? sp : number > 31 ? null : own[number].number === undefined ? word(own[number].address) : this.register(number);
            yield { address, isInterrupted, registers: { registerSize: 4, register: valueOf, setRegister: (number, value) => number !== STACK && number < 32 && (own[number].number === undefined ? this.poke(own[number].address, Uint8Array.from({ length: 4 }, (_, i) => value >>> i * 8)) : this.setRegister(number, value)), peek: (from, length) => this.peek(from, length) } };
        }
    }

    /** What the debugger changes, while the chip stands. Gives whether it could. */
    setRegister(number, value) { return this.#wasm.exports.studio_set_register(this.#at, number, value) === 1; }
    poke(address, data) { return this.#wasm.give(data, (at, length) => this.#wasm.exports.studio_poke(this.#at, address, at, length)) === data.length; }

    stopBefore(at) { if (at < this.#stop) this.#stop = at; if (this.#isInside && at < this.#goal) this.#wasm.exports.studio_stop(); }

    /** What the page could not tell while the chip was busy. */
    #give() {
        const { exports } = this.#wasm;
        if (this.#volts.size) { for (const [pin, volts] of this.#volts) exports.studio_analog(this.#at, pin, volts); this.#volts.clear(); }
        for (const [isUsb, bytes] of this.#sent.splice(0)) this.#wasm.give(bytes, (at, length) => exports.studio_send(this.#at, isUsb, at, length));
    }

    /** The pulls and the PWM of the pins have no calls of their own. */
    #look(now) {
        this.#isLooking = false; this.#looked = now;
        this.#wasm.exports.studio_state(this.#at, this.#table);
        const table = new Float64Array(this.#wasm.exports.memory.buffer, this.#table, PINS * 2).slice();
        for (let pin = 0; pin < PINS; pin++) {
            const flags = table[pin * 2], share = Math.floor(flags / 256) - 1, frequency = table[pin * 2 + 1], isOutput = flags & 1, wave = this.waves[pin];
            if (share >= 0 && isOutput) { if (!wave || wave.share !== share || wave.frequency !== frequency) { this.waves[pin] = { frequency, share }; this.host.waveChanged(pin, frequency, share / 65535); } continue; }
            this.#ports[pin] = flags >> 4 & 1;
            if (wave) { this.waves[pin] = null; this.host.waveChanged(pin, 0, 0); this.modes[pin] = 255; }
            // The register of a pin says nothing about a serial port on it; between the bytes the port holds it high.
            this.#change(pin, this.#ports[pin] ? PinMode.high : isOutput ? flags & 2 ? PinMode.high : PinMode.low : flags & 4 ? PinMode.pullUp : flags & 8 ? PinMode.pullDown : PinMode.input);
        }
    }

    #change(pin, mode) { if (this.modes[pin] !== mode) { this.liveUntil = this.time + LIVE; this.modes[pin] = mode; this.host.pinChanged(pin, mode); } }

    mode(pin) { return this.modes[pin]; }

    /** The level of the wire at a pin; null means that it hangs in the air, so the pin feels only its own pull. The chip reads the queue itself when it looks at its pins. */
    setLevel(pin, isHigh) { const level = isHigh === null ? 2 : isHigh ? 1 : 0; if (this.levels[pin] !== level) { this.levels[pin] = level; this.#when(() => this.#wasm.exports.studio_input(pin, level)); } }

    /** A chip may stay a little behind the circuit, see `Simulation.run`: what comes to it then waits until the chip gets to that moment. */
    #when(apply) { const at = this.host.now?.() ?? 0; if (this.#isInside || !this.#late.length && at <= this.time + .5) apply(); else this.#late.push([at, apply]); }
    /** Until when a chip that changes its pins has to go together with the circuit. */
    liveUntil = 0; canLag = true;

    /** The speed of the serial port that listens to a pin; 0 when there is none. */
    baudOf(pin) { return this.#wasm.exports.studio_baud(this.#at, pin); }
    /** A byte has come over a wire to a pin. */
    hear(pin, baud, byte) { this.#when(() => this.#wasm.exports.studio_hear(pin, baud, byte)); }

    /** What the CAN bus tells its controller, see `CanNode`. */
    tellCan(event, frame = null) { const bytes = frame ? bytesOf(frame) : new Uint8Array(13); this.#when(() => this.#wasm.give(bytes, at => this.#wasm.exports.studio_can(CAN_EVENTS.indexOf(event), at))); }

    setVolts(pin, volts) { this.#volts.set(pin, volts); if (this.#isInside) this.#wasm.exports.studio_stop(); }

    /** Starts the chip again: a reset by the button EN. */
    reset() { this.#wasm.exports.studio_reset(this.#at); this.fault = this.halt = null; this.starts++; this.#isLooking = true; }

    /** The clock of the chip goes on from this moment: it stood while the button was held. */
    resume(now) { this.#origin = Math.max(this.#origin, now - this.cycles * 1e9 / this.frequency); }

    /** A packet of the Bluetooth controller for the firmware; it may come at any moment. */
    tellRadio(packet) { this.#wasm.give(packet, (at, length) => this.#wasm.exports.studio_radio(at, length)); }

    /** Bytes for the first serial port, or for the USB of the chip itself. */
    send(bytes, isUsb = false) { this.#sent.push([isUsb ? 1 : 0, Uint8Array.from(bytes)]); }

    /** What has been true since the last question: 1 the board is on the network, 2 the guest is on the network of the board. */
    get joined() { return this.#wasm.exports.studio_joined(this.#at); }

    /** The next connection that the firmware begins, { line, name, port }, or null. It waits for `answer`. */
    dial() {
        const { exports, bytes } = this.#wasm, length = exports.studio_dial(this.#at); if (length < 0) return null;
        const [line, port, name] = new TextDecoder().decode(bytes(exports.studio_text(this.#at), length)).split(' ');
        return { line: Number(line), port: Number(port), name };
    }
    answer(line, isOpen) { this.#wasm.exports.studio_answer(this.#at, line, isOpen ? 1 : 0); }

    /** Connections to the servers of the firmware. The chip must not be running at this moment. */
    open(port, isOwn) { return this.#wasm.exports.studio_open(this.#at, port, isOwn ? 1 : 0); }
    /** Returns how many bytes were taken. */
    write(line, bytes) { return this.#wasm.give(bytes, (at, length) => this.#wasm.exports.studio_write(this.#at, line, at, length)); }
    /** What the board has said, or null when it will not say more. */
    read(line) { const { exports, bytes } = this.#wasm, length = exports.studio_read(this.#at, line); return length < 0 ? null : bytes(exports.studio_text(this.#at), length).slice(); }
    close(line) { this.#wasm.exports.studio_close(this.#at, line); }

    /** What the chip has sent through its first serial port, or through the USB when that port is silent. */
    receive() {
        const { exports, bytes } = this.#wasm, take = isUsb => { const length = exports.studio_receive(this.#at, isUsb); return length ? bytes(exports.studio_text(this.#at), length).slice() : null; };
        const port = take(0), usb = take(1);
        return port ?? usb ?? new Uint8Array();
    }
}
