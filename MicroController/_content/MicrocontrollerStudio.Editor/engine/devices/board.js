// Boards of Arduino: the processor, its pins and what is soldered around it.
import { Atmega328p, PinMode, B, C, D } from '../avr/atmega328p.js';
import { WireLines, drawIdle, drawSpi } from '../wires.js';

const PIN_LIMIT = 0.042, OUTPUT = 1 / 25, PULL_UP = 1 / 35000;
/** The names of the pins of the board in the order of the pins of the processor. */
const NAMES = new Map([...Array.from({ length: 8 }, (_, i) => [D + i, `${i}`]), ...Array.from({ length: 6 }, (_, i) => [B + i, `${i + 8}`]), ...Array.from({ length: 6 }, (_, i) => [C + i, `A${i}`])]);
/** What a pin gives to its net in every mode: a conductance and a voltage. */
const MODES = { [PinMode.input]: [0, 0], [PinMode.pullUp]: [PULL_UP, 5], [PinMode.low]: [OUTPUT, 0], [PinMode.high]: [OUTPUT, 5] };

/** Joins the two-wire interface of a processor with the devices on its nets. */
class Bus {
    #device = null; #missing = new Map();
    constructor(board) { this.board = board; }
    start() { }
    address(address, isReading) {
        this.#device?.end();
        this.#device = this.board.neighbours.find(device => device.address === address && device.isReady) ?? null;
        this.#device?.begin(isReading);
        if (!this.#device) {
            // A sketch that looks for devices tries every address, so only a repeated one is an error.
            const count = (this.#missing.get(address) ?? 0) + 1; this.#missing.set(address, count);
            if (count === 3 && this.#missing.size < 4) this.board.io.warn('busSilence', { value: `0x${address.toString(16).toUpperCase()}` });
        }
        return this.#device !== null;
    }
    write(byte) { return this.#device?.write(byte) ?? false; }
    read(isMore) { return this.#device?.read(isMore) ?? 0xff; }
    stop() { this.#device?.end(); this.#device = null; }
}

export class Board {
    #isReady = false; #received = 0; #sent = 0; #led = { isOn: false, since: 0, time: 0, taken: 0 }; #isHeld = false; #isFaultTold = false;

    constructor(io) {
        this.io = io; this.neighbours = [];
        this.pins = [...NAMES].map(([pin, name]) => ({ pin, name, branch: io.branch(name, 'GND.1'), mode: PinMode.input }));
        this.byPin = new Map(this.pins.map(item => [item.pin, item]));
        // The USB converter keeps the receiving pin high through its resistor.
        io.resistor('0', '5V', 1000); io.resistor('RESET', '5V', 10000);
        const chip = this.chip = new Atmega328p({
            pinChanged: (pin, mode) => { if (this.#isReady) this.#drive(pin, mode); },
            voltage: channel => this.#measure(channel < 6 ? `A${channel}` : `A${channel}`),
            reference: () => io.isWired('AREF') && !io.isFloating('AREF') ? io.volts('AREF') : 5,
            watchdogReset: () => this.chip.reset(8),
        });
        this.program = io.firmware;
        if (this.program) chip.load(this.program);
        chip.usart.onByte = byte => { this.#sent++; io.serial(byte); };
        chip.twi.bus = new Bus(this);
        for (const { pin, name } of this.pins) { io.watch(name, volts => this.#sense(pin, volts)); for (const level of [1.5, 3]) io.cross([name, 'GND.1'], (volts, ground) => volts - ground - level); }
        io.watch('RESET', volts => { if (this.#isReady) this.#hold(volts < 1.5); });
    }

    start() {
        this.neighbours = this.io.busNeighbours('A4', 'A5');
        const nets = { clock: this.io.net('13'), data: this.io.net('11'), answer: this.io.net('12') }, others = this.io.spiNeighbours(nets.clock, nets.data, nets.answer);
        this.#showWires(nets);
        if (others.length) this.chip.spi.onTransfer = byte => { let answer = 0xff; for (const { device, hears, answers } of others) if (device.isSelected) { const word = device.transfer(hears ? byte : 0xff); if (answers) answer &= word; } return answer; };
        for (const { pin, name } of this.pins) { this.#sense(pin, this.io.volts(name)); this.#drive(pin, this.chip.mode(pin)); }
        this.#isReady = true;
        this.#hold(this.io.volts('RESET') < 1.5);
    }

    /** The exchange of the SPI and of the I²C goes by whole bytes; an analyser sees their bits. */
    #showWires(nets) {
        const { io: { simulation }, chip } = this, tick = 1e9 / chip.frequency, lines = new WireLines(simulation, this.io.net('A4'), this.io.net('A5'), 5);
        chip.spi.onWave = ({ from, to, shape }, sent, answer) => { if (to > from) drawSpi(simulation, nets, 5, { start: from * tick, bit: (to - from) / 8 * tick, shape }, [sent], [answer]); else drawIdle(simulation, nets.clock, 5, from * tick, shape); };
        chip.twi.onStep = ({ from, bit, ...step }) => lines.draw({ start: from * tick, bit: bit * tick, ...step });
    }

    /** Whether the processor counts time. */
    get isRunning() { return this.program !== null && !this.#isHeld && !this.chip.cpu.fault; }

    #measure(name) {
        const { io } = this;
        if (!io.hasPin(name)) return 0;
        // An input that is not connected picks up noise.
        return io.isFloating(name) ? 1.2 + io.noise() * 1.4 : io.volts(name);
    }

    #sense(pin, volts) { if (volts > 3) this.chip.setLevel(pin, true); else if (volts < 1.5) this.chip.setLevel(pin, false); }

    #drive(pin, mode) {
        const item = this.byPin.get(pin);
        if (!item) return;
        item.mode = mode;
        const [conductance, volts] = MODES[mode];
        this.io.set(item.branch, conductance, volts);
        if (pin === B + 5) this.#light(mode === PinMode.high);
    }

    #light(isOn) { const led = this.#led, { now } = this.io; if (led.isOn) led.time += now - led.since; led.isOn = isOn; led.since = now; }

    #hold(isHeld) {
        if (isHeld === this.#isHeld) return;
        this.#isHeld = isHeld;
        this.chip.reset(2);
        this.#isFaultTold = false;
        // The clock of the processor goes on from the time of the circuit.
        if (!isHeld) this.chip.cpu.cycles = Math.max(this.chip.cpu.cycles, this.io.now * this.chip.frequency / 1e9);
    }

    input(name, value) { if (name === 'reset') this.#hold(value); }

    /** Bytes from the serial monitor. */
    receive(bytes) { this.#received += bytes.length; this.chip.usart.receive(bytes); }

    frame() {
        const { io, chip } = this, { fault } = chip.cpu, led = this.#led;
        this.#light(led.isOn);
        const time = io.now - led.taken, share = time > 0 ? led.time / time : led.isOn ? 1 : 0;
        led.time = 0; led.taken = io.now;
        for (const { name, branch, mode } of this.pins) if (mode >= PinMode.low && Math.abs(branch.current) > PIN_LIMIT) io.warn('pinCurrent', { pin: name, value: Math.round(Math.abs(branch.current) * 1000) });
        if (fault && !this.#isFaultTold) { this.#isFaultTold = true; io.warn(fault.reason === 'stack' ? 'stackOverflow' : 'wrongInstruction', { value: `0x${(fault.address * 2).toString(16).toUpperCase()}` }); }
        const state = { led: share ** 0.45, isSending: this.#sent > 0, isReceiving: this.#received > 0, hasProgram: this.program !== null, isStopped: fault !== null, isHeld: this.#isHeld };
        this.#sent = this.#received = 0;
        return state;
    }

    /** The insides of the processor for its panel. */
    get details() { return { ...this.chip.state, fault: this.chip.cpu.fault, pins: this.pins.map(({ name, mode, branch }) => ({ name, mode, volts: this.io.volts(name), current: branch.current })) }; }
}
