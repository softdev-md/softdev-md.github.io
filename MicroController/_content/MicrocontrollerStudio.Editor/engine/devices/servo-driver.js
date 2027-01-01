// The board with a PCA9685: sixteen outputs with PWM of 12 bits, made for servos and driven over I²C.
import { BusDevice } from './displays.js';

const CHANNELS = 16, STEPS = 4096, LAST = 0x45, ALL = 0xfa, SCALE = 0xfe;
/** The bits of MODE1 and MODE2, and the one in the high bytes of a channel that turns it on or off for good. */
const RESTART = 0x80, GOES_ON = 0x20, SLEEP = 0x10, INVERTED = 0x10, FULL = 0x10;

export class ServoDriver extends BusDevice {
    #run = 0; #isOff = false; isRunning = false; isPaused = false;

    constructor(io) {
        super(io, 'VCC', 'GND', 2.3); io.resistor('OE', 'GND', 10000);
        this.channels = Array.from({ length: CHANNELS }, (_, i) => i).filter(i => io.isWired(`PWM${i}`)).map(i => ({ at: 6 + i * 4, output: io.output(`PWM${i}`, 'VCC', 'GND', null, 220), isHigh: false, level: null }));
        this.#reset();
        io.watch('VCC', () => { if (!this.power.isOn && !this.#isOff) { this.#isOff = true; this.#reset(); this.#stop(); } else if (this.power.isOn && this.#isOff) { this.#isOff = false; this.#show(); } });
        io.watch('OE', () => this.#show());
    }

    start() { this.#show(); }

    #reset() { this.registers = new Uint8Array(256); this.registers.set([0x11, 0x04, 0xe2, 0xe4, 0xe8, 0xe0]); for (let i = 0; i < CHANNELS; i++) this.registers[9 + i * 4] = FULL; this.registers[SCALE] = 0x1e; this.pointer = 0; this.isPaused = false; }

    get #isAsleep() { return (this.registers[0] & SLEEP) !== 0; }
    /** One turn of the counter, in nanoseconds: the chip has its own clock of 25 MHz. */
    get period() { return STEPS * (this.registers[SCALE] + 1) * 40; }

    begin(isReading) { this.isFirst = !isReading; }
    write(byte) { if (this.isFirst) { this.pointer = byte; this.isFirst = false; return true; } this.#store(this.pointer, byte); this.#next(); return true; }
    read() { const { pointer } = this, value = pointer === 0 && this.isPaused ? this.registers[0] | RESTART : pointer >= ALL && pointer < SCALE ? 0 : this.registers[pointer]; this.#next(); return value; }
    #next() { if (this.registers[0] & GOES_ON) this.pointer = this.pointer === LAST ? 0 : this.pointer + 1 & 255; }

    #store(at, value) {
        const { registers } = this;
        if (at === 0) {
            const wasAsleep = this.#isAsleep; registers[0] = value & 0x7f;
            if (!wasAsleep && this.#isAsleep) { this.isPaused = this.channels.some(({ at: place }) => !(registers[place + 3] & FULL)); this.#stop(); }
            // After a sleep the outputs wait for the bit RESTART, or for a new value of any channel.
            else if (!this.#isAsleep) { if (value & RESTART) this.isPaused = false; if (wasAsleep || value & RESTART) this.#go(); }
        } else if (at >= ALL && at < SCALE) { for (let i = 0; i < CHANNELS; i++) registers[6 + i * 4 + at - ALL] = value; this.#wake(); }
        else if (at === SCALE) { if (this.#isAsleep) registers[SCALE] = Math.max(3, value); }
        else if (at <= LAST) { registers[at] = value; if (at >= 6) this.#wake(); else if (at === 1) this.#show(); }
    }

    #wake() { if (this.isPaused) { this.isPaused = false; if (!this.#isAsleep) this.#go(); } }
    #stop() { this.#run++; this.isRunning = false; for (const channel of this.channels) channel.isHigh = false; this.#show(); }
    #go() { if (this.isRunning || this.isPaused) return; this.isRunning = true; const run = ++this.#run; this.io.after(5e5, () => this.#turn(run)); }

    /** One turn of the counter. The channels take their new values at its beginning, so a pulse is never cut in the middle. */
    #turn(run) {
        if (run !== this.#run) return;
        const { registers, period } = this, edges = new Map(), edge = (step, channel, isHigh) => { let list = edges.get(step); if (!list) edges.set(step, list = []); list.push([channel, isHigh]); };
        for (const channel of this.channels) {
            const { at } = channel, on = registers[at] | (registers[at + 1] & 15) << 8, off = registers[at + 2] | (registers[at + 3] & 15) << 8, isOff = (registers[at + 3] & FULL) !== 0 || on === off && !(registers[at + 1] & FULL);
            if (isOff || registers[at + 1] & FULL) { edge(0, channel, !isOff); continue; }
            edge(0, channel, on === 0 || off < on && off > 0); edge(on, channel, true); edge(off, channel, off === 0 && on === 0);
        }
        for (const [step, list] of edges) { const change = () => { if (run !== this.#run) return; for (const [channel, isHigh] of list) channel.isHigh = isHigh; this.#show(); }; if (step) this.io.after(step / STEPS * period, change); else change(); }
        this.io.after(period, () => this.#turn(run));
    }

    /** OE that is high turns all the outputs off. */
    #show() {
        const { io, registers } = this, isOn = this.power.isOn, isOpen = io.volts('OE') - io.volts('GND') < 1.5, isInverted = (registers[1] & INVERTED) !== 0;
        for (const channel of this.channels) { const level = !isOn ? null : isOpen && channel.isHigh !== isInverted; if (level !== channel.level) { channel.level = level; channel.output.set(level); } }
    }

    frame() { return { isRunning: this.isRunning, frequency: 1e9 / this.period }; }
}
