// Simple parts: resistances, buttons, lights and sound.

const LIGHTS = { red: 1.9, orange: 2, yellow: 2.05, green: 2.2, blue: 2.95, white: 3 };
const LED_RESISTANCE = 8, LED_LIMIT = 0.035;

/** How bright an eye sees a current: 20 mA is the full light. */
export const brightness = current => Math.min(1, (Math.max(0, current) / 0.02) ** 0.45);

export class Resistor {
    constructor(io) { this.io = io; this.branch = io.resistor('1', '2', this.ohms); }
    get ohms() { return this.io.properties.resistance; }
    change() { this.io.set(this.branch, 1 / this.ohms); }
}

/** A GL5528 photoresistor: 10 kΩ at 10 lx, less in the light. */
export class Photoresistor extends Resistor { get ohms() { return Math.min(1e6, 10000 * (Math.max(0.01, this.io.properties.light) / 10) ** -0.7); } }

/** An NTC thermistor of 10 kΩ at 25 °C with beta 3950. */
export class Thermistor extends Resistor { get ohms() { return 10000 * Math.exp(3950 * (1 / (this.io.properties.temperature + 273.15) - 1 / 298.15)); } }

export class Potentiometer {
    constructor(io) { this.io = io; this.low = io.resistor('GND', 'SIG', 1); this.high = io.resistor('SIG', 'VCC', 1); this.change(); }
    change() { const { value, resistance } = this.io.properties; this.io.set(this.low, 1 / Math.max(1, resistance * value / 100)); this.io.set(this.high, 1 / Math.max(1, resistance * (1 - value / 100))); }
}

/** The conductance of a closed contact. */
export const CONTACT = 20;

/** Closes or opens a contact that bounces for two milliseconds, as a real one does. The state keeps the number of the last turn. */
export function bounce(io, state, isClosed, set) {
    const turn = state.turn = (state.turn ?? 0) + 1; set(isClosed);
    if (io.properties.bounce) [0.12, 0.3, 0.55, 0.9, 1.4, 2.1].forEach((ms, i) => io.after(ms * 1e6, () => { if (turn === state.turn) set(i % 2 ? isClosed : !isClosed); }));
}

/** A button. */
export class Button {
    #isPressed = false; #state = {};
    constructor(io) { this.io = io; this.branch = io.branch('1.l', '2.l'); }
    input(name, value) {
        if (name !== 'pressed' || value === this.#isPressed) return;
        this.#isPressed = value; bounce(this.io, this.#state, value, isClosed => this.io.set(this.branch, isClosed ? CONTACT : 0));
    }
    frame() { return { isPressed: this.#isPressed }; }
}

export class SlideSwitch {
    constructor(io) { this.io = io; this.left = io.branch('1', '2'); this.right = io.branch('2', '3'); this.change(); }
    change() { const { isRight } = this.io.properties; this.io.set(this.left, isRight ? 0 : CONTACT); this.io.set(this.right, isRight ? CONTACT : 0); }
}

/** The KY-023 joystick: two potentiometers of 10 kΩ and a button to the ground. */
export class Joystick {
    #isPressed = false;
    constructor(io) {
        this.io = io;
        this.axes = [['HORZ', 'horizontal'], ['VERT', 'vertical']].map(([pin, name]) => ({ name, low: io.resistor('GND', pin, 1), high: io.resistor(pin, 'VCC', 1) }));
        this.button = io.branch('SEL', 'GND');
        this.change();
    }
    change() { for (const { name, low, high } of this.axes) { const share = (this.io.properties[name] + 100) / 200; this.io.set(low, 1 / Math.max(10, 10000 * share)); this.io.set(high, 1 / Math.max(10, 10000 * (1 - share))); } }
    input(name, value) { if (name === 'pressed') { this.#isPressed = value; this.io.set(this.button, value ? CONTACT : 0); } }
    frame() { return { isPressed: this.#isPressed }; }
}

/** Diodes of one part with the light of each. */
class Lights {
    constructor(io, pairs) { this.io = io; this.diodes = pairs.map(([anode, cathode, color]) => io.diode(anode, cathode, LIGHTS[color], LED_RESISTANCE)); }
    frame() {
        const { io } = this, worst = Math.max(...this.diodes.map(diode => diode.current));
        if (worst > LED_LIMIT) io.warn('ledCurrent', { value: Math.round(worst * 1000) });
        const currents = this.diodes.map(diode => io.take(diode).current);
        return { lights: currents.map(brightness), current: currents.reduce((sum, value) => sum + value, 0) };
    }
}

export class Led extends Lights { constructor(io) { super(io, [['A', 'C', io.properties.color]]); } }

/** A red and a green light in one bulb, looking to different sides: the way of the current chooses the colour. */
export class TwoColorLed extends Lights { constructor(io) { super(io, [['1', '2', 'red'], ['2', '1', 'green']]); } }

const common = (io, pins, colors) => pins.map((pin, i) => io.properties.common === 'anode' ? ['COM', pin, colors[i]] : [pin, 'COM', colors[i]]);

export class RgbLed extends Lights { constructor(io) { super(io, common(io, ['R', 'G', 'B'], ['red', 'green', 'blue'])); } }

export class SevenSegment extends Lights {
    constructor(io) { const color = io.properties.color; super(io, common(io, ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'DP'], Array(8).fill(color)).map(([a, c, tone]) => [a === 'COM' ? 'COM.1' : a, c === 'COM' ? 'COM.1' : c, tone])); }
}

/** A buzzer: the active one sounds by itself, the passive one repeats the frequency of its signal. */
export class Buzzer {
    #isHigh = false; #first = 0; #last = 0; #rises = 0; #before = 0;
    constructor(io) {
        this.io = io; this.branch = io.resistor('1', '2', 150);
        const look = () => { const isHigh = Math.abs(io.volts('1') - io.volts('2')) > 2; if (isHigh && !this.#isHigh) { if (!this.#rises++) this.#first = io.now; this.#last = io.now; } this.#isHigh = isHigh; };
        io.watch('1', look); io.watch('2', look);
    }
    frame() {
        const { io } = this, { share } = io.take(this.branch), volume = io.properties.volume / 100, isActive = io.properties.mode === 'active';
        // The first rise after the last one of the frame before counts a whole period, too.
        const from = this.#before && this.#first - this.#before < 60e6 ? this.#before : this.#first, count = from === this.#before ? this.#rises : this.#rises - 1;
        const frequency = isActive ? share > 0.01 ? 2300 : 0 : count > 0 && this.#last > from ? count * 1e9 / (this.#last - from) : 0;
        if (this.#rises) this.#before = this.#last;
        this.#rises = 0;
        const isHeard = frequency >= 20 && frequency <= 20000;
        return { frequency: isHeard ? Math.round(frequency) : 0, volume: isHeard ? volume : 0 };
    }
}
