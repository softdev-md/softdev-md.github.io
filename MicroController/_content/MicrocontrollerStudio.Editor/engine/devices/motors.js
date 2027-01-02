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
    get isHeld() { return this.power.isOn && this.io.now - this.#last < 100 * MS; }
    #move() { const { now } = this.io, step = 500 * (now - this.#moved) / 1e9; this.#moved = now; if (this.isHeld) this.#angle += Math.max(-step, Math.min(step, this.#target - this.#angle)); }
    get angle() { this.#move(); return this.#angle; }
    frame() { return { angle: this.angle, isHeld: this.isHeld }; }
}

/** A claw with a servo inside: at 0 degrees its jaws are together, from 90 on they are open. On the robot a thing between them stops them earlier. */
export class Gripper extends Servo {
    get opening() { return this.io.properties.opening * Math.min(1, this.angle / 90); }
    frame() { const { gap = this.opening, isHolding = false } = this.io.world?.gripOf(this.io.part.id) ?? {}; return { ...super.frame(), gap, isHolding }; }
}

/** A motor with a permanent magnet. The winding keeps the current while a driver is off, so the speed follows the mean voltage. */
export class Motor {
    #position = 0; #speed = 0; #current = 0; #steps = 0; #shaft = null; #share = 0;
    constructor(io, pins = ['1', '2']) {
        this.io = io; this.ohms = 4 + io.properties.nominal * 0.6; this.top = Number(io.properties.speed);
        this.branch = io.resistor(pins[0], pins[1], this.ohms);
        if (io.isWired('A') || io.isWired('B')) { this.power = io.power('VCC', 'GND', 3); this.outputs = ['A', 'B'].map(pin => io.output(pin, 'VCC', 'GND')); }
        io.every(2 * MS, () => this.#turn(0.002));
    }

    #turn(seconds) {
        const { io, branch, ohms } = this, { nominal, pulses, load = 0, isLocked = false, hand = 0 } = io.properties, speed = this.top;
        const { current, share } = io.take(branch), behind = this.#speed / speed * nominal * 0.8, volts = current * ohms + share * behind;
        this.#current = current;
        // A load takes a part of the force; a hand turns the shaft whatever the motor does, and the motor becomes a generator.
        const share0 = Math.abs(volts) / nominal - load / 100, target = hand || (Math.abs(volts) < 0.05 * nominal || share0 <= 0 ? 0 : Math.sign(volts) * share0 * speed);
        if (this.#shaft !== null) { this.#speed = isLocked ? 0 : this.#shaft; this.#share = (volts - (share > .01 ? behind : 0)) / nominal - (this.#speed / speed) * .2; }
        else if (isLocked) this.#speed = 0; else this.#speed += (target - this.#speed) * (1 - Math.exp(-seconds / (hand ? 0.02 : 0.12)));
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

    /** The shaft is in a mechanism that turns it so fast, in turns a minute; the answer is the part of the stall torque that the motor gives there. */
    carry(speed) { this.#shaft = speed; return this.#share; }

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
        this.io.set(this.regulator, volts > 6.5 && (this.io.properties.hasRegulator ?? true) ? 10 : 0, 5);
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

/** What a driver of two small motors has in common: two bridges, and for each one a level of its two outputs. A level is true, false, or null when the output is let go. */
class TwinDriver {
    constructor(io, { supply, ground, outputs, inputs, ohms, limit }) {
        Object.assign(this, { io, supply, ground, ohms, limit }); this.levels = {}; this.halves = outputs.map(pin => ({ branch: io.branch(pin, ground), level: null }));
        for (const pin of inputs) { this.levels[pin] = false; io.resistor(pin, ground, 100000); io.cross([pin, ground], (volts, base) => volts - base - 1.5); io.watch(pin, () => { const isHigh = io.volts(pin) - io.volts(ground) > 1.5; if (isHigh !== this.levels[pin]) { this.levels[pin] = isHigh; this.drive(); } }); }
        io.watch(supply, () => this.drive());
    }
    start() { for (const pin of Object.keys(this.levels)) this.levels[pin] = this.io.volts(pin) - this.io.volts(this.ground) > 1.5; this.drive(); }
    drive() { const volts = this.power.volts, levels = this.power.isOn ? this.decide() : this.halves.map(() => null); this.halves.forEach((half, i) => { half.level = levels[i]; this.io.set(half.branch, levels[i] === null ? 0 : 1 / this.ohms, levels[i] ? volts : 0); }); }
    frame() {
        const worst = Math.max(...this.halves.map(({ branch }) => Math.abs(branch.current))); if (worst > this.limit) this.io.warn('partCurrent', { value: Math.round(worst * 1000), most: this.limit * 1000 });
        return { isOn: this.power.isOn, outputs: this.halves.map(({ level }) => level === null ? 0 : level ? 1 : -1) };
    }
}

/** The TB6612FNG: the pins IN1 and IN2 choose the way, PWM the speed, and STBY turns everything on. */
export class SmallDriver extends TwinDriver {
    constructor(io) { super(io, { supply: 'VM', ground: 'GND.1', outputs: ['AO1', 'AO2', 'BO1', 'BO2'], inputs: ['AIN1', 'AIN2', 'PWMA', 'BIN1', 'BIN2', 'PWMB', 'STBY'], ohms: .25, limit: 3.2 }); this.logic = io.power('VCC', 'GND.1', 2.7, 6); this.power = io.power('VM', 'GND.1', 2.5, 15); io.watch('VCC', () => this.drive()); }
    decide() { const { levels } = this, isOn = levels.STBY && this.logic.isOn; return ['A', 'B'].flatMap(side => { const one = levels[`${side}IN1`], two = levels[`${side}IN2`]; return !isOn || !one && !two ? [null, null] : one && two || !levels[`PWM${side}`] ? [false, false] : [one, two]; }); }
}

/** The ZK-5AD: two inputs for a motor and no pin for the speed, so the inputs themselves take PWM. */
export class PairDriver extends TwinDriver {
    constructor(io) { super(io, { supply: 'IN+', ground: 'IN-', outputs: ['M1A', 'M1B', 'M2A', 'M2B'], inputs: ['D0', 'D1', 'D2', 'D3'], ohms: .12, limit: 7 }); this.power = io.power('IN+', 'IN-', 3, 14); this.regulator = io.branch('3V3', 'IN-'); }
    drive() { this.io.set(this.regulator, this.power.volts > 3.6 ? 5 : 0, 3.3); super.drive(); }
    decide() { const { D0, D1, D2, D3 } = this.levels; return [[D0, D1], [D2, D3]].flatMap(([a, b]) => a || b ? a && b ? [false, false] : [a, b] : [null, null]); }
}

/** The BTS7960 module (IBT-2): a half of a bridge for each wire of one large motor. A half follows its input while its enable is high; the pins IS give a small copy of the current of the upper transistors, 1/8500, on a resistor of 1 k. */
export class PowerDriver extends TwinDriver {
    constructor(io) {
        super(io, { supply: 'B+', ground: 'GND', outputs: ['M+', 'M-'], inputs: ['RPWM', 'LPWM', 'R_EN', 'L_EN'], ohms: .03, limit: 30 }); this.power = io.power('B+', 'GND', 5.5, 27.5); this.logic = io.power('VCC', 'GND', 3, 5.5);
        this.copies = ['R_IS', 'L_IS'].map(pin => ({ branch: io.resistor(pin, 'GND', 1000), shown: 0 })); if (io.isWired('R_IS') || io.isWired('L_IS')) io.every(1e6, () => this.#copy());
    }
    #copy() { this.halves.forEach((half, i) => { const volts = half.level ? Math.min(4.5, Math.round(Math.max(0, -half.branch.current) / 8.5 * 200) / 200) : 0, copy = this.copies[i]; if (volts !== copy.shown) { copy.shown = volts; this.io.set(copy.branch, 1 / 1000, volts); } }); }
    decide() { const { RPWM, LPWM, R_EN, L_EN } = this.levels, isOn = this.logic.isOn; return [isOn && R_EN ? RPWM : null, isOn && L_EN ? LPWM : null]; }
}

export class Battery {
    constructor(io) { this.io = io; }
}
