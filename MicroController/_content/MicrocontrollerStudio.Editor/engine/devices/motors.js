// Motors and their driver.
const MS = 1e6;

/** A hobby servo: the width of the pulse sets the angle, the shaft goes there at 500 degrees a second. */
export class Servo {
    #rise = 0; #isHigh = false; #target = 90; #last = -Infinity; #moved = 0; #angle = 90;
    constructor(io) {
        this.io = io; this.power = io.power('V+', 'GND', 4, 7.5);
        io.resistor('PWM', 'GND', 100000);
        io.watch('PWM', () => {
            const isHigh = io.volts('PWM') - io.volts('GND') > 2, { minPulse, maxPulse } = io.properties;
            if (isHigh === this.#isHigh) return;
            this.#isHigh = isHigh;
            if (isHigh) { this.#rise = io.now; return; }
            const width = (io.now - this.#rise) / 1000;
            if (width < 300 || width > 3000) return;
            this.#move(); this.#last = io.now; this.#target = Math.max(0, Math.min(180, (width - minPulse) / (maxPulse - minPulse) * 180));
        });
    }
    /** Without pulses the servo lets its shaft go. */
    get #isHeld() { return this.power.isOn && this.io.now - this.#last < 100 * MS; }
    #move() { const { now } = this.io, step = 500 * (now - this.#moved) / 1e9; this.#moved = now; if (this.#isHeld) this.#angle += Math.max(-step, Math.min(step, this.#target - this.#angle)); }
    get angle() { this.#move(); return this.#angle; }
    frame() { return { angle: this.angle, isHeld: this.#isHeld }; }
}

/** A claw with a servo inside: at 0 degrees its jaws are together, from 90 on they are open. On the robot a thing between them stops them earlier. */
export class Gripper extends Servo {
    get opening() { return this.io.properties.opening * Math.min(1, this.angle / 90); }
    frame() { const { gap = this.opening, isHolding = false } = this.io.world?.gripOf(this.io.part.id) ?? {}; return { ...super.frame(), gap, isHolding }; }
}

/** A motor with a permanent magnet. The winding keeps the current while a driver is off, so the speed follows the mean voltage. */
export class Motor {
    #position = 0; #speed = 0; #current = 0; #steps = 0;
    constructor(io, pins = ['1', '2']) {
        this.io = io; this.ohms = 4 + io.properties.nominal * 0.6;
        this.branch = io.resistor(pins[0], pins[1], this.ohms);
        if (io.isWired('A') || io.isWired('B')) { this.power = io.power('VCC', 'GND', 3); this.outputs = ['A', 'B'].map(pin => io.output(pin, 'VCC', 'GND')); }
        io.every(2 * MS, () => this.#turn(0.002));
    }

    #turn(seconds) {
        const { io, branch, ohms } = this, { nominal, speed, pulses } = io.properties;
        const { current, share } = io.take(branch), behind = this.#speed / speed * nominal * 0.8, volts = current * ohms + share * behind;
        this.#current = current;
        const target = Math.abs(volts) < 0.05 * nominal ? 0 : volts / nominal * speed;
        this.#speed += (target - this.#speed) * (1 - Math.exp(-seconds / 0.12));
        if (Math.abs(this.#speed) < speed * 1e-3) this.#speed = 0;
        io.set(branch, 1 / ohms, Math.round(this.#speed / speed * nominal * 0.8 * 50) / 50);
        const from = this.#position; this.#position += this.#speed / 60 * seconds;
        if (this.outputs) this.#tell(from * pulses * 4, this.#position * pulses * 4, seconds);
    }

    /** The encoder: four edges a pulse, A before B when the motor turns forward. */
    #tell(from, to, seconds) {
        const way = Math.sign(to - from), first = way > 0 ? Math.floor(from) + 1 : Math.ceil(from) - 1;
        for (let step = first, count = 0; way && (to - step) * way >= 0 && count < 400; step += way, count++) this.io.after((step - from) / (to - from) * seconds * 1e9, () => this.#edge(way > 0 ? step : step - 1));
    }

    #edge(step) { const phase = (step % 4 + 4) % 4, isOn = this.power.isOn; this.outputs[0].set(isOn ? phase === 1 || phase === 2 : null); this.outputs[1].set(isOn ? phase === 2 || phase === 3 : null); this.#steps = step; }

    start() { if (this.outputs) this.#edge(0); }

    /** Turns a minute. */
    get speed() { return this.#speed; }

    frame() { return { speed: this.#speed, turn: this.#position % 1, current: this.#current, steps: this.#steps }; }
}

export class EncoderMotor extends Motor { constructor(io) { super(io, ['M1', 'M2']); } }

/** The L298N module: two bridges. ENA and ENB are pulled up, as with the jumpers of the module in their places. */
export class MotorDriver {
    constructor(io) {
        this.io = io; this.power = io.power('12V', 'GND', 5, 35);
        this.regulator = io.branch('5V', 'GND');
        this.halves = [['OUT1', 'IN1', 'ENA'], ['OUT2', 'IN2', 'ENA'], ['OUT3', 'IN3', 'ENB'], ['OUT4', 'IN4', 'ENB']].map(([out, input, enable]) => ({ input, enable, branch: io.branch(out, 'GND') }));
        this.levels = { ENA: !io.isWired('ENA'), ENB: !io.isWired('ENB') };
        for (const pin of ['ENA', 'ENB', 'IN1', 'IN2', 'IN3', 'IN4']) {
            this.levels[pin] ??= false;
            io.resistor(pin, 'GND', 20000);
            if (io.isWired(pin)) io.watch(pin, () => { const isHigh = io.volts(pin) - io.volts('GND') > 2; if (isHigh !== this.levels[pin]) { this.levels[pin] = isHigh; this.#drive(); } });
        }
        io.watch('12V', () => this.start());
    }
    start() {
        for (const pin of Object.keys(this.levels)) if (this.io.isWired(pin)) this.levels[pin] = this.io.volts(pin) - this.io.volts('GND') > 2;
        const volts = this.power.volts;
        this.io.set(this.regulator, volts > 6.5 ? 10 : 0, 5);
        this.#drive();
    }
    get #isOn() { return this.power.isOn && (this.power.volts > 6.5 || this.io.volts('5V') - this.io.volts('GND') > 4.3); }
    #drive() { const isOn = this.#isOn, volts = this.power.volts; for (const { input, enable, branch } of this.halves) { if (isOn && this.levels[enable]) this.io.set(branch, 1 / 0.8, this.levels[input] ? volts - 1.4 : 0); else this.io.set(branch, 0); } }
    frame() {
        const worst = Math.max(...this.halves.map(({ branch }) => Math.abs(branch.current)));
        if (worst > 2.2) this.io.warn('driverCurrent', { value: Math.round(worst * 1000) });
        return { isOn: this.#isOn, outputs: this.halves.map(({ input, enable }) => this.#isOn && this.levels[enable] ? this.levels[input] ? 1 : -1 : 0) };
    }
}

export class Battery {
    constructor(io) { this.io = io; }
}
