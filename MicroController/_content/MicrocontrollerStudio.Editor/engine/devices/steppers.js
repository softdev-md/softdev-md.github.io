// Stepper motors and the A4988 driver.

/**
 * The rotor of a stepper. The field of the coils points somewhere in a circle of four full steps, and the rotor goes to the nearest such place.
 * It cannot go faster than its load allows, so a field that runs away too fast leaves it behind: the motor loses steps, as a real one does.
 */
class Rotor {
    #position = 0; #speed = 0; #from = 0; #phase = null; #field = 0; isLost = false;

    /** @param most The highest speed. @param start The speed that it takes at once, without a ramp. Both are full steps a second. */
    constructor(io, most, start) { this.io = io; this.most = most; this.start = start; }

    /** The place in full steps from the start. */
    get position() { this.#go(); return this.#position; }
    get isHeld() { return this.#phase !== null; }

    #go() {
        const seconds = (this.io.now - this.#from) / 1e9; if (seconds <= 0) return; this.#from = this.io.now;
        const far = this.#phase === null ? 0 : this.#field - this.#position, way = Math.min(Math.abs(far), Math.min(this.most, this.start + this.#speed) * seconds);
        this.#position += Math.sign(far) * way; this.#speed += (way / seconds - this.#speed) * (1 - Math.exp(-seconds / .03));
    }

    /** The currents of the two coils, in parts of the full one. */
    turn(a, b) {
        this.#go(); const strength = Math.hypot(a, b); if (strength < .1) { this.#phase = null; return; }
        const phase = Math.atan2(b, a) * 2 / Math.PI, nearest = phase + 4 * Math.round((this.#position - phase) / 4);
        if (this.#phase !== null) { const step = phase - this.#phase, field = this.#field + step - 4 * Math.round(step / 4); if (Math.abs(field - this.#position) > 2.01) this.isLost = true; }
        this.#phase = phase; this.#field = nearest;
    }
}

/** What both motors tell: the turns for the field and the picture. */
class Stepper {
    #before = 0;
    constructor(io, steps, most, start) { this.io = io; this.steps = steps; this.rotor = new Rotor(io, most, start); }
    /** Turns of the shaft from the start. */
    get turns() { return this.rotor.position / this.steps; }
    frame(seconds) {
        const { turns, rotor, io } = this, speed = seconds > 0 ? (turns - this.#before) / seconds * 60 : 0; this.#before = turns;
        if (rotor.isLost) io.warn('stepsLost', { value: Math.round(rotor.start / this.steps * 60) });
        return { turn: turns % 1, angle: turns * 360, speed: Math.abs(speed) < .005 ? 0 : speed, isHeld: rotor.isHeld };
    }
}

/** A bipolar motor with two coils, such as a NEMA 17. */
export class BipolarStepper extends Stepper {
    constructor(io) {
        const { steps, topSpeed, resistance } = io.properties; super(io, steps, topSpeed / 60 * steps, topSpeed / 60 * steps * .35);
        this.coils = [['A+', 'A-'], ['B+', 'B-']].map(([plus, minus]) => io.resistor(plus, minus, resistance));
        for (const pin of ['A+', 'A-', 'B+', 'B-']) io.watch(pin, () => this.#look());
    }
    start() { this.#look(); }
    #look() { this.rotor.turn(...this.coils.map(coil => coil.current)); }
    frame(seconds) { return { ...super.frame(seconds), current: Math.hypot(...this.coils.map(coil => coil.current)) }; }
}

/** The 28BYJ-48 with its ULN2003 board: four halves of coils from the supply to the ground, and a gear of 1 to 64. */
export class GearedStepper extends Stepper {
    #isOn = [false, false, false, false];
    constructor(io) {
        super(io, 2048, 580, 500); this.power = io.power('V+', 'GND', 4, 13);
        this.coils = ['IN1', 'IN2', 'IN3', 'IN4'].map((pin, i) => {
            io.resistor(pin, 'GND', 3700);
            io.watch(pin, () => { const isOn = io.volts(pin) - io.volts('GND') > 2; if (isOn !== this.#isOn[i]) { this.#isOn[i] = isOn; this.#drive(); } });
            return io.branch('V+', 'GND');
        });
        io.watch('V+', () => this.#drive());
    }
    start() { this.#drive(); }
    #drive() { const isOn = this.#isOn.map(coil => coil && this.power.isOn); isOn.forEach((coil, i) => this.io.set(this.coils[i], coil ? 1 / 50 : 0)); this.rotor.turn(isOn[0] - isOn[2], isOn[1] - isOn[3]); }
    frame(seconds) { return { ...super.frame(seconds), coils: this.#isOn.map(coil => coil && this.power.isOn) }; }
}

/** The parts of a full step by the pins MS1, MS2 and MS3. */
const PARTS = { '000': 1, '100': 2, '010': 4, '110': 8, '111': 16 }, PULLS = { ENABLE: false, MS1: false, MS2: false, MS3: false, RESET: false, SLEEP: true, STEP: false, DIR: false };

/** The A4988 module: a rising edge on STEP moves the currents of two coils along a sine. It holds the current of a coil itself, whatever the supply is. */
export class StepperDriver {
    // The place in the circle of four full steps; after a reset both currents are equal.
    #place = .5; #ohms = [4, 4]; #volts = [0, 0]; #levels = {}; #isStarted = false;
    constructor(io) {
        this.io = io; this.logic = io.power('VDD', 'GND.1', 3, 5.5); this.power = io.power('VMOT', 'GND.1', 8, 35);
        this.coils = ['1', '2'].map(coil => ['A', 'B'].map(end => io.branch(coil + end, 'GND.1')));
        for (const [pin, pull] of Object.entries(PULLS)) {
            // SLEEP is pulled up strongly enough to hold RESET, too, when they are joined.
            this.#levels[pin] = pull; io.resistor(pin, pull ? 'VDD' : 'GND.1', pull ? 100000 : 1e6);
            io.watch(pin, () => this.#hear(pin));
        }
        io.watch('VDD', () => this.#drive()); io.watch('VMOT', () => this.#drive());
    }
    start() { this.#isStarted = true; for (const pin of Object.keys(PULLS)) this.#levels[pin] = this.#isHigh(pin); this.#drive(); }
    #isHigh(pin) { const { io } = this; return io.volts(pin) - io.volts('GND.1') > .5 * this.logic.volts; }
    get #isOn() { const { RESET, SLEEP, ENABLE } = this.#levels; return this.logic.isOn && this.power.isOn && RESET && SLEEP && !ENABLE; }

    #hear(pin) {
        const isHigh = this.#isHigh(pin); if (!this.#isStarted || isHigh === this.#levels[pin]) return;
        const { RESET, SLEEP, DIR } = this.#levels; this.#levels[pin] = isHigh;
        if (pin === 'STEP') { if (!isHigh || !RESET || !SLEEP || !this.logic.isOn) return; const part = 1 / this.parts; this.#place = (Math.round(this.#place / part - (part === 1 ? .5 : 0)) * part + (part === 1 ? .5 : 0) + (DIR ? part : -part) + 4) % 4; }
        else if (pin === 'RESET' && !isHigh) this.#place = .5; else if (pin === 'DIR' || pin.startsWith('MS')) return;
        this.#drive();
    }

    get parts() { const { MS1, MS2, MS3 } = this.#levels; return PARTS[`${+MS1}${+MS2}${+MS3}`] ?? 16; }

    #drive() {
        const { io } = this, isOn = this.#isOn, most = this.power.volts, angle = this.#place * Math.PI / 2;
        this.coils.forEach(([a, b], i) => {
            if (!isOn) { io.set(a, 0); io.set(b, 0); this.#volts[i] = 0; return; }
            // The bridge finds the resistance of the coil by what the current was at the voltage before.
            const before = (a.current - b.current) / 2; if (Math.abs(before) > .05 && this.#volts[i]) this.#ohms[i] = Math.min(200, Math.max(.5, Math.abs(this.#volts[i] / before)));
            const volts = Math.max(-most, Math.min(most, (i ? Math.sin(angle) : Math.cos(angle)) * io.properties.current * this.#ohms[i])); this.#volts[i] = Math.abs(volts) < 1e-6 ? 0 : volts;
            io.set(a, 1 / .3, Math.max(0, volts)); io.set(b, 1 / .3, Math.max(0, -volts));
        });
    }
    frame() { return { isOn: this.#isOn, parts: this.parts, isForward: this.#levels.DIR }; }
}

/** The expansion board with an A4988 in its socket: switches choose the parts of a step, and the board feeds the logic by itself. */
export class DriverBoard extends StepperDriver {
    constructor(io) { super(io); io.resistor('RESET', 'VDD', 1000); this.switches = ['MS1', 'MS2', 'MS3'].map(pin => io.branch(pin, 'VDD')); }
    start() { this.change(); super.start(); }
    change() { const count = { 1: [0, 0, 0], 2: [1, 0, 0], 4: [0, 1, 0], 8: [1, 1, 0], 16: [1, 1, 1] }[this.io.properties.parts]; this.switches.forEach((branch, i) => this.io.set(branch, count[i] ? .1 : 0)); }
}
