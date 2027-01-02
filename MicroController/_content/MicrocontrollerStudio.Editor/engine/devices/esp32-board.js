// Boards with a large chip, an ESP32 or an RP2350: the chip, its pins of 3.3 volts and what is soldered around it.
import { Esp32, PinMode, PINS } from '../esp32/chip.js';
import { usesRadio } from '../esp32/labels.js';
import { Controller } from '../radio/controller.js';
import { byteOf } from './serial-line.js';
import { Rp2350, WAITING } from '../rp2350/chip.js';
import { WireLines, drawSerial, drawSpi } from '../wires.js';

const PIN_LIMIT = 0.04, SUPPLY = 3.3, OUTPUT = 1 / 30, PULL = 1 / 45000, US = 1e3;
/** What a pin gives to its net in every mode: a conductance and a voltage. */
const MODES = { [PinMode.input]: [0, 0], [PinMode.pullUp]: [PULL, SUPPLY], [PinMode.low]: [OUTPUT, 0], [PinMode.high]: [OUTPUT, SUPPLY], [PinMode.pullDown]: [PULL, 0] };
/** PWM faster than this is shown by slower pulses with the same share. */
const FASTEST = 20000;

/** Whether a mask of pins has a pin: there are more of them than the bits of a number. */
const hasPin = (mask, pin) => Math.floor(mask / 2 ** pin) % 2 === 1;

/** An open access point that is always on the air: many ready sketches look for it. */
const GUEST = 'Wokwi-GUEST', JOINED = 2e9;

/** The pins with a converter, the light of the board and the pins that feel a finger. */
const CHIPS = {
    esp32: { analog: [32, 33, 34, 35, 36, 39, 25, 26, 27, 14, 12, 13, 15, 2, 4, 0], led: 2, flash: 4, psram: 0 },
    // The camera itself is not here; its light is on the pin 4.
    cam: { analog: [13, 15, 14, 2, 4, 12, 0], led: 4, flash: 4, psram: 4 },
    esp32s3: { analog: Array.from({ length: 20 }, (_, i) => i + 1), strip: 48, flash: 8, psram: 8, listens: 44 },
    // The DevKitM-1: the button is on the pin 9.
    esp32c3: { analog: [0, 1, 2, 3, 4], strip: 8, flash: 4, psram: 0, listens: 20, boot: 9, frequency: 160e6 },
    // Its only USB is the one of the chip, and the light is on while the pin is low.
    c3mini: { analog: [0, 1, 2, 3, 4], led: 8, isLowLit: true, flash: 4, psram: 0, listens: null, boot: 9, isUsb: true, frequency: 160e6 },
    // The Raspberry Pi Pico 2: its light and the sense of its supply have no pins of their own, and BOOTSEL is on a wire of the flash memory.
    pico2: { make: Rp2350, analog: [26, 27, 28], led: 25, flash: 4, psram: 0, listens: null, boot: null, reset: 'RUN', hasButton: true, isUsb: true, frequency: 150e6 },
};
/** The first address of every kind of chip: the beginning and the last byte. */
const ADDRESSES = { esp32: ['24:6F:28:00:11', 0x24], esp32s3: ['44:1B:F6:75:DC', 0xe2], esp32c3: ['34:85:18:00:22', 0x32] };

/** The address of the Bluetooth of a board; the first board has the one that its own firmware reads. */
const addressFor = (kind, index) => { const [start, last] = ADDRESSES[kind]; return `${start}:${(last + index * 4 & 255).toString(16).padStart(2, '0').toUpperCase()}`; };

class Esp32Board {
    #isReady = false; #sent = 0; #received = 0; #isHeld = false; #isFaultTold = false; #led = { isOn: false, since: 0, time: 0, taken: 0 }; #rgb = 0; #noisy = 0; #frames = new Map(); #routes = new Map(); #wires = new Map(); #lines = new Map(); #calls = new Map(); #hearing = new Map(); #spoken = new Map(); #joined = [-Infinity, -Infinity];

    constructor(io, kind, chip = kind) {
        this.io = io; this.kind = kind; this.chipOf = CHIPS[chip]; this.program = io.firmware; this.devices = [];
        this.pins = []; for (let pin = 0; pin < PINS; pin++) if (io.hasPin(`${pin}`)) this.pins.push({ pin, name: `${pin}`, branch: io.branch(`${pin}`, 'GND.1'), mode: PinMode.input, wave: null });
        this.byPin = new Map(this.pins.map(item => [item.pin, item]));
        // The resistors of the board: EN is pulled up, the button BOOT pulls its pin down.
        const { boot = 0, listens = 3, reset = 'EN' } = this.chipOf; this.reset = reset; io.resistor(reset, '3V3', io.hasPin(reset) ? 10000 : 1); if (this.byPin.has(boot)) { io.resistor(`${boot}`, '3V3', 10000); this.boot = io.branch(`${boot}`, 'GND.1'); }
        // The USB converter keeps the receiving pin high.
        if (listens !== null) io.resistor(`${listens}`, '3V3', 10000);
        /** The engine reads the time of a board from its chip; without firmware there is nothing to run. */
        this.chip = { time: 0, run() { }, stopBefore() { } };
        for (const { pin, name } of this.pins) { io.watch(name, volts => this.#sense(pin, volts)); for (const share of [.25, .75]) io.cross([name, 'GND.1'], (volts, ground) => volts - ground - SUPPLY * share); }
        io.watch(reset, volts => { if (this.#isReady) this.#hold(volts < 1); });
    }

    start() {
        const { io, chipOf } = this, places = [];
        for (const { device, data, clock } of io.simulation.busDevices) {
            const at = net => this.pins.find(item => io.net(item.name) === net)?.pin, pair = [at(data), at(clock)];
            if (pair.every(pin => pin !== undefined)) { places.push(pair); this.devices.push(device); }
        }
        if (this.program) {
            this.chip = new (chipOf.make ?? Esp32)(this.kind, {
                now: () => io.now, pinChanged: (pin, mode) => this.#drive(pin, mode),
                waveChanged: (pin, frequency, share) => this.#wave(pin, frequency, share),
                frame: (pin, bits) => this.#frame(pin, bits),
                device: index => this.devices[index],
                spi: (...exchange) => this.#exchangeSpi(...exchange),
                uart: (pins, wave) => { for (const item of this.pins) if (hasPin(pins, item.pin)) { if (io.isWired(item.name)) this.#speak(item, wave); else drawSerial(io.simulation, io.net(item.name), SUPPLY, wave); } },
                wire: (data, clock, step) => this.#wireOf(data, clock)?.draw(step),
                can: (...order) => this.#useCan(...order),
                radio: packet => { if (packet.length) this.radio?.send(packet); else this.radio?.reset(); },
                log: text => { this.last = text; },
            }, places, chipOf.make ? chipOf : { ...chipOf, ...this.#air });
            this.chip.load(this.program);
            // Every board of the circuit has an address of its own.
            if (!chipOf.make && !this.chip.hasRadio && usesRadio(this.program)) io.warn('noLabels');
            if (this.chip.hasRadio) this.radio = new Controller(io.simulation.air, this.kind, addressFor(this.kind, io.simulation.boards.indexOf(this)), packet => this.chip.tellRadio(packet));
        }
        this.#isReady = true;
        for (const { pin, name } of this.pins) this.#sense(pin, io.volts(name));
        this.#hold(io.volts(this.reset) < 1);
    }

    /** The access points that stand in the circuit as parts. */
    get #routers() { return this.io.simulation.routers.filter(({ name }) => name !== this.io.properties.network?.trim() && name !== GUEST).map(({ name, password }) => [name, password]); }
    get #air() { const { network, password, ownNetwork, ownPassword } = this.io.properties, name = network?.trim(), own = ownNetwork?.trim(); return { networks: [...(name && name !== GUEST ? [[name, password ?? '']] : []), ...this.#routers, [GUEST, '']], own: own ? [own, ownPassword ?? ''] : null }; }

    /** A connection from the page to a server of the firmware: bytes to say wait until the chip takes them. */
    connect(line, port, isOwn) { if (this.program) this.#lines.set(line, { at: this.chip.open(port, isOwn), words: [], isLast: false }); else this.io.simulation.say(line, null); }
    transmit(line, bytes) { this.#lines.get(line)?.words.push(bytes); }
    hangUp(line) { const item = this.#lines.get(line); if (item) item.isLast = true; }

    /** Carries the bytes both ways; the engine calls it between the turns of the chip. */
    exchange() {
        if (!this.program) return;
        this.#callOut();
        for (const [line, item] of this.#lines) {
            while (item.words.length) { const taken = this.chip.write(item.at, item.words[0]); if (taken < item.words[0].length) { item.words[0] = item.words[0].subarray(taken); break; } item.words.shift(); }
            if (item.isLast && !item.words.length) { this.chip.close(item.at); this.#lines.delete(line); continue; }
            const bytes = this.chip.read(item.at);
            if (bytes === null) { this.chip.close(item.at); this.#lines.delete(line); }
            if (bytes === null || bytes.length) this.io.simulation.say(line, bytes);
        }
    }

    /** The connections that the firmware begins go to the internet of the circuit. */
    #callOut() {
        const { chip } = this;
        for (let dial; dial = chip.dial();) {
            const call = { words: [], isLast: false, service: null };
            call.service = this.io.simulation.internet.dial(dial.name, dial.port, { write: bytes => { if (bytes.length) call.words.push(bytes); }, end: () => { call.isLast = true; } });
            chip.answer(dial.line, call.service !== null); if (call.service) this.#calls.set(dial.line, call);
        }
        for (const [line, call] of this.#calls) {
            const bytes = chip.read(line); if (bytes === null) call.service.over(); else if (bytes.length) call.service.take(bytes);
            while (call.words.length) { const taken = chip.write(line, call.words[0]); if (taken < call.words[0].length) { call.words[0] = call.words[0].subarray(taken); break; } call.words.shift(); }
            if (bytes === null || call.isLast && !call.words.length) { chip.close(line); this.#calls.delete(line); }
        }
    }

    /**
     * The SPI has sent some bytes. The clock, the data and the low outputs are masks of pins, because the chip leads its signals to any pins.
     * An answer comes together with the bytes, as the library of Arduino asks for it; a longer one comes after them.
     * The library writes with the length of the answer left at one bit, so a shorter answer never means more clocks.
     */
    #exchangeSpi(clock, data, answer, low, sent, received, wave) {
        const key = `${clock} ${data} ${answer}`, has = hasPin; let route = this.#routes.get(key);
        if (!route) {
            const netsOf = mask => new Set(this.pins.filter(({ pin }) => has(mask, pin)).map(({ name }) => this.io.net(name))), clocks = netsOf(clock), datas = netsOf(data), input = this.byPin.has(answer) ? this.io.net(`${answer}`) : null;
            route = this.io.simulation.spiDevices.filter(item => clocks.has(item.clock) && !item.device.isChained).map(item => ({ device: item.device, hears: datas.has(item.data), answers: item.answer === input, selects: this.pins.filter(({ name }) => this.io.net(name) === item.select).map(({ pin }) => pin) }));
            // The chip leads a signal to one pin, as a rule: that one is drawn.
            route.nets = { clock: [...clocks][0] ?? null, data: [...datas][0] ?? null, answer: input };
            this.#routes.set(key, route);
        }
        const isTogether = received.length <= sent.length, count = isTogether ? sent.length : sent.length + received.length;
        for (const { device, hears, answers, selects } of route) {
            const isHigh = !device.isSelected; if (isHigh && !selects.some(pin => has(low, pin))) continue;
            for (let i = 0; i < count; i++) { const word = device.transfer(hears && i < sent.length ? sent[i] : 0xff), at = isTogether ? i : i - sent.length; if (answers && at >= 0 && at < received.length) received[at] &= word; }
            // The chip itself has chosen the device for these bytes only.
            if (isHigh) device.end();
        }
        drawSpi(this.io.simulation, route.nets, SUPPLY, wave, sent, isTogether ? received : [...new Uint8Array(sent.length).fill(0xff), ...received]);
    }

    /** The controller of the CAN asks for something: `pins` are those that it is led to. */
    #useCan(order, { output, input }, bit, frame, options) {
        const { io } = this, netsOf = pins => pins.map(({ name }) => io.net(name));
        if (!this.can) this.can = io.canNode({ bit, nets: null, place() { const { nets } = this; return !nets ? null : nets.through?.isReady ? nets.through.place : nets.own; }, tell: (event, heard) => { this.canThrough?.pass(); this.chip.tellCan(event, heard); } });
        const { can } = this; can.owner.bit = bit;
        if (order === 'leave') can.leave(); else if (order === 'abort') can.abort(); else if (order === 'recover') can.recover();
        else {
            // The wires of the chip lead to a transceiver; a wire from its output to its input is a bus where it is alone.
            const sends = netsOf(this.pins.filter(({ pin }) => hasPin(output, pin))), [hears = null] = netsOf(this.byPin.has(input) ? [this.byPin.get(input)] : []), through = this.canThrough = io.simulation.transceivers.find(item => sends.includes(item.sends) && item.hears === hears) ?? null;
            can.owner.nets = { through, own: !through && sends.includes(hears) ? { key: `loop ${hears}`, high: hears, low: hears, isDirect: true, sends: hears, hears: null } : null };
            if (order === 'send') can.send(frame, options); else can.join(order === 'listen');
        }
    }

    /** The lines of a two-wire bus by its pins. */
    #wireOf(data, clock) {
        const key = `${data} ${clock}`; if (!this.byPin.has(data) || !this.byPin.has(clock)) return null;
        let lines = this.#wires.get(key); if (!lines) this.#wires.set(key, lines = new WireLines(this.io.simulation, this.io.net(`${data}`), this.io.net(`${clock}`), SUPPLY));
        return lines;
    }

    get isRunning() { return this.program !== null && !this.#isHeld && !this.chip.fault; }

    #sense(pin, volts) {
        if (!this.#isReady || !this.program) return;
        this.#hearing.get(pin)?.push(this.io.now, volts > SUPPLY / 2);
        if (this.io.isFloating(`${pin}`)) this.chip.setLevel(pin, null); else if (volts > SUPPLY * 0.75) this.chip.setLevel(pin, true); else if (volts < SUPPLY * 0.25) { const wasHigh = this.chip.levels[pin] === 1; this.chip.setLevel(pin, false); if (wasHigh) this.#hear(pin); }
        if (this.chipOf.analog.includes(pin)) this.chip.setVolts(pin, Math.max(0, volts));
        if (volts > 3.9) this.io.warn('pinVoltage', { pin: `${pin}`, value: Math.round(volts * 10) / 10 });
    }

    /** A byte of a serial port goes over a wire bit by bit, so that the other end reads it as it is. */
    #speak(item, { start, bit, byte }) {
        const { io } = this, from = Math.max(start, io.now, this.#spoken.get(item.pin) ?? 0), put = (at, isHigh) => io.after(Math.max(0, at - io.now), () => { if (item.mode === PinMode.high) this.#give(item, isHigh ? PinMode.high : PinMode.low); });
        this.#spoken.set(item.pin, from + bit * 10); put(from, false); let last = 0;
        for (let i = 0; i < 9; i++) { const level = i < 8 ? byte >> i & 1 : 1; if (level !== last) put(from + bit * (i + 1), level === 1); last = level; }
    }

    /** A falling edge on the pin of a receiver begins a byte: the changes of the wire are kept, and its bits are read when it has ended. */
    #hear(pin) {
        if (this.#hearing.get(pin)) return;
        const baud = this.chip.baudOf(pin); if (!baud) return;
        const { io } = this, bit = 1e9 / baud, start = io.now, edges = []; this.#hearing.set(pin, edges);
        io.after(bit * 9.5, () => {
            if (this.#hearing.get(pin) !== edges) return;
            this.#hearing.delete(pin); const byte = byteOf(edges, start, bit); if (byte !== null && this.isRunning) this.chip.hear(pin, baud, byte);
        });
    }

    #drive(pin, mode) {
        const item = this.byPin.get(pin); if (pin === this.chipOf.led) this.#light(mode === (this.chipOf.isLowLit ? PinMode.low : PinMode.high));
        if (!item) return;
        item.mode = mode; item.wave = null;
        this.#give(item, mode);
        if (mode === PinMode.input) this.#sense(pin, this.io.volts(item.name));
    }

    #give(item, mode) { const [conductance, volts] = MODES[mode]; this.io.set(item.branch, conductance, volts); }

    /** The pulses of PWM: the chip tells only their frequency and share. */
    #wave(pin, frequency, share) {
        const item = this.byPin.get(pin) ?? { pin, isInner: true }, set = isHigh => { if (pin === this.chipOf.led) this.#light(isHigh !== !!this.chipOf.isLowLit); if (!item.isInner) { item.mode = isHigh ? PinMode.high : PinMode.low; this.#give(item, item.mode); } };
        if (!frequency) { if (item.wave) item.wave.isOver = true; item.wave = null; return; }
        const period = 1e9 / Math.min(frequency, FASTEST);
        if (item.isInner) { if (pin === this.chipOf.led) { this.#light(false); this.dimmed = share; } return; }
        if (item.wave && !item.wave.isOver) { Object.assign(item.wave, { period, share }); if (item.wave.isStill) this.#pulse(item, set); return; }
        item.wave = { period, share, isStill: true, isOver: false };
        this.#pulse(item, set);
    }

    #pulse(item, set) {
        const { wave } = item; wave.isStill = false;
        const rise = () => {
            if (wave.isOver || item.wave !== wave) return;
            const high = wave.period * wave.share;
            if (wave.share <= 0 || wave.share >= 1) { wave.isStill = true; set(wave.share >= 1); return; }
            set(true);
            this.io.after(high, () => { if (!wave.isOver && item.wave === wave) set(false); });
            this.io.after(wave.period, rise);
        };
        rise();
    }

    /** A frame of the RMT for lights such as WS2812: a long pulse is one, a short pulse is zero. */
    #frame(pin, bits) {
        if (pin === this.chipOf.strip && bits.length >= 24) { let value = 0; for (let i = 0; i < 24; i++) value = value << 1 | bits[i]; this.#rgb = (value >> 8 & 255) << 16 | (value >> 16 & 255) << 8 | value & 255; }
        const item = this.byPin.get(pin); if (!item || !this.io.isWired(item.name)) return;
        const queue = this.#frames.get(pin); if (queue) { queue.push(bits); return; }
        const frames = [bits]; this.#frames.set(pin, frames);
        const send = index => {
            if (index >= frames[0].length) { frames.shift(); if (frames.length) this.io.after(300 * US, () => send(0)); else this.#frames.delete(pin); return; }
            this.#give(item, PinMode.high);
            this.io.after(frames[0][index] ? 800 : 350, () => this.#give(item, PinMode.low));
            this.io.after(1250, () => send(index + 1));
        };
        send(0);
    }

    #light(isOn) { const led = this.#led, { now } = this.io; if (led.isOn) led.time += now - led.since; led.isOn = isOn; led.since = now; }

    #hold(isHeld) {
        if (isHeld === this.#isHeld || !this.program) return;
        this.#isHeld = isHeld; this.#isFaultTold = false;
        if (isHeld) { this.can?.leave(); this.#hearing.clear(); this.chip.reset(); for (const { pin } of this.pins) this.#drive(pin, PinMode.input); } else this.chip.resume(this.io.now);
    }

    input(name, value) {
        if (name === 'boot') this.isBoot = value;
        if (name === 'reset') this.#hold(value);
        else if (name === 'boot' && this.chipOf.hasButton) { if (this.program) this.chip.press(value); }
        else if (name === 'boot' && this.boot) this.io.set(this.boot, value ? 1 : 0, 0);
    }

    /** Bytes from the serial monitor. */
    receive(bytes) { this.#received += bytes.length; if (this.program) this.chip.send(bytes, this.chipOf.isUsb); }

    frame() {
        const { io, chip, program } = this, led = this.#led;
        if (program) {
            for (const byte of chip.receive()) { this.#sent++; io.serial(byte); }
            // An input that is not connected picks up noise.
            for (const { pin, name, mode } of this.pins) if (mode === PinMode.input && this.chipOf.analog.includes(pin) && io.isFloating(name)) chip.setVolts(pin, 0.6 + io.noise() * 1.2);
            if (chip.fault && !this.#isFaultTold) { this.#isFaultTold = true; if (chip.fault.code === WAITING) io.warn('waitsForProgram'); else io.warn('chipHalted', { value: this.last ?? '' }); }
        }
        if (program) { const { joined } = chip; for (const i of [0, 1]) if (joined >> i & 1) this.#joined[i] = io.now; }
        this.#light(led.isOn);
        const time = io.now - led.taken, share = this.dimmed ?? (time > 0 ? led.time / time : led.isOn ? 1 : 0);
        led.time = 0; led.taken = io.now; this.dimmed = undefined;
        for (const { name, branch, mode } of this.pins) if ((mode === PinMode.low || mode === PinMode.high) && Math.abs(branch.current) > PIN_LIMIT) io.warn('pinCurrent', { pin: name, value: Math.round(Math.abs(branch.current) * 1000) });
        const state = { led: share ** 0.45, rgb: this.#rgb, isSending: this.#sent > 0, isReceiving: this.#received > 0, hasProgram: program !== null, isStopped: !!chip.fault, isHeld: this.#isHeld, isBoot: this.isBoot === true, isJoined: io.now - this.#joined[0] < JOINED, isVisited: io.now - this.#joined[1] < JOINED };
        this.#sent = this.#received = 0;
        return state;
    }

    get details() { return { kind: this.kind, cycles: this.program ? this.chip.cycles : 0, frequency: this.chip.frequency ?? this.chipOf.frequency ?? 240e6, fault: null, pins: this.pins.map(({ name, mode, wave, branch }) => ({ name, mode, wave: wave && { frequency: wave.period ? 1e9 / wave.period : 0, share: wave.share }, volts: this.io.volts(name), current: branch.current })) }; }
}

export class Esp32DevKit extends Esp32Board { constructor(io) { super(io, 'esp32'); } }
export class Esp32Cam extends Esp32Board { constructor(io) { super(io, 'esp32', 'cam'); } }
export class Esp32S3DevKit extends Esp32Board { constructor(io) { super(io, 'esp32s3'); } }
export class Esp32C3DevKit extends Esp32Board { constructor(io) { super(io, 'esp32c3'); } }
export class Esp32C3Mini extends Esp32Board { constructor(io) { super(io, 'esp32c3', 'c3mini'); } }
/** The USB gives its 5 volts to VSYS through a diode, so a battery may be there as well; the supply of the converter goes through 200 ohms. */
export class Pico2 extends Esp32Board { constructor(io) { super(io, 'rp2350', 'pico2'); io.supply('GND.1', 'VSYS', { volts: 4.7, ohms: 0.2, limit: 1 }); io.resistor('ADC_VREF', '3V3', 200); } }
