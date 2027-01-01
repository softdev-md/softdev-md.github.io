// Switches with more contacts than a button, and the encoders that are turned by a hand.
import { CONTACT, bounce } from './basic.js';

const MS = 1e6;

/** A contact that goes from one side to the other. For a moment neither side is closed, as in a real switch. */
class Changeover {
    #turn = 0; #state = {};
    constructor(io, common, closed, open) { this.io = io; this.closed = io.branch(common, closed); this.open = io.branch(common, open); }
    start(isOn) { this.io.set(this.closed, isOn ? 0 : CONTACT); this.io.set(this.open, isOn ? CONTACT : 0); }
    turn(isOn) {
        const turn = ++this.#turn, { io } = this, [from, to] = isOn ? [this.closed, this.open] : [this.open, this.closed];
        io.set(from, 0); io.after(1.5 * MS, () => { if (turn === this.#turn) bounce(io, this.#state, true, isClosed => { if (turn === this.#turn) io.set(to, isClosed ? CONTACT : 0); }); });
    }
}

/** The red mushroom button: it stays pressed until it is turned. */
export class EmergencyStop {
    constructor(io) { this.io = io; this.contact = new Changeover(io, 'COM', 'NC', 'NO'); this.isPressed = io.properties.isPressed; }
    start() { this.contact.start(this.isPressed); }
    change() { const { isPressed } = this.io.properties; if (isPressed !== this.isPressed) this.contact.turn(this.isPressed = isPressed); }
    frame() { return { isPressed: this.isPressed }; }
}

/** A limit switch with a lever: it is pressed by a hand or, for a longer time, by its property. */
export class Microswitch {
    #isHeld = false;
    constructor(io) { this.io = io; this.contact = new Changeover(io, 'COM', 'NC', 'NO'); this.isPressed = io.properties.isPressed; }
    start() { this.contact.start(this.isPressed); }
    #look() { const isPressed = this.#isHeld || this.io.properties.isPressed; if (isPressed !== this.isPressed) this.contact.turn(this.isPressed = isPressed); }
    input(name, value) { if (name === 'pressed') { this.#isHeld = value; this.#look(); } }
    change() { this.#look(); }
    frame() { return { isPressed: this.isPressed }; }
}

/** A rocker with three places: the left contact, nothing, the right contact. */
export class RockerSwitch {
    constructor(io) { this.io = io; this.left = io.branch('C', 'L'); this.right = io.branch('C', 'R'); this.change(); }
    change() { const { position } = this.io.properties; this.io.set(this.left, position === 'left' ? CONTACT : 0); this.io.set(this.right, position === 'right' ? CONTACT : 0); }
}

/** A quarter of a click takes at least this time, so that a program can follow a fast hand. */
const QUARTER = 1.2 * MS;
/** The two contacts in the four quarters of a click; at rest both are open. Turned with the clock, A closes first. */
const QUARTERS = [[false, false], [true, false], [true, true], [false, true]];

/** The EC11 encoder: two contacts to a common pin, and a button. The property `position` counts its clicks. */
export class Encoder {
    #quarter = 0; #goal = 0; #isMoving = false; #isPressed = false; #state = {};
    constructor(io, pins = { a: 'A', b: 'B', common: 'C', button: ['SW1', 'SW2'] }) {
        this.io = io; this.contacts = [io.branch(pins.a, pins.common), io.branch(pins.b, pins.common)]; this.button = io.branch(...pins.button); this.#quarter = this.#goal = Math.round(io.properties.position) * 4;
    }
    change(name) { if (name !== 'position') return; this.#goal = Math.round(this.io.properties.position) * 4; if (!this.#isMoving) this.#step(); }
    #step() {
        const way = Math.sign(this.#goal - this.#quarter); this.#isMoving = way !== 0; if (!way) return;
        this.#quarter += way; QUARTERS[(this.#quarter % 4 + 4) % 4].forEach((isClosed, i) => this.io.set(this.contacts[i], isClosed ? CONTACT : 0));
        this.io.after(QUARTER, () => this.#step());
    }
    input(name, value) { if (name !== 'pressed' || value === this.#isPressed) return; this.#isPressed = value; bounce(this.io, this.#state, value, isClosed => this.io.set(this.button, isClosed ? CONTACT : 0)); }
    frame() { return { isPressed: this.#isPressed, turn: this.#quarter / 4 / this.io.properties.steps }; }
}

/** The round module with an encoder: its contacts are pulled up. */
export class EncoderModule extends Encoder {
    constructor(io) { super(io, { a: 'S1', b: 'S2', common: 'GND', button: ['KEY', 'GND'] }); this.power = io.power('5V', 'GND', 2.7); for (const pin of ['S1', 'S2', 'KEY']) io.resistor(pin, '5V', 10000); }
}
