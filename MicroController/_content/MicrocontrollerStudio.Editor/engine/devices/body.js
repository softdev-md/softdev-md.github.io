// The body of a car: the switches at the steering column, the motor of the wipers, the lock of a door, and the switch of the lamps that feels whether they are whole.
import { CONTACT } from './basic.js';

const MS = 1e6, clamp = (value, least, most) => Math.max(least, Math.min(most, value));

const TURNS = { off: [], left: ['L'], right: ['R'] }, LIGHTS = { off: [], sideLights: ['SIDE'], lowBeam: ['SIDE', 'LOW'], highBeam: ['SIDE', 'LOW', 'HIGH'] }, WIPERS = { off: [], slow: ['W1'], fast: ['W1', 'W2'] };
/** The levers at the steering column: each place joins its pins with COM. */
export class ColumnSwitch {
    constructor(io) { this.io = io; this.contacts = Object.fromEntries(['L', 'R', 'HAZ', 'SIDE', 'LOW', 'HIGH', 'W1', 'W2'].map(pin => [pin, io.branch(pin, 'COM')])); this.change(); }
    change() { const { turn, lights, wiper, hazard } = this.io.properties, on = new Set([...TURNS[turn], ...LIGHTS[lights], ...WIPERS[wiper], ...hazard ? ['HAZ'] : []]); for (const [pin, branch] of Object.entries(this.contacts)) this.io.set(branch, on.has(pin) ? CONTACT : 0); }
}

/** Ohms of the brushes, volts for a turn a second of the arm at both speeds, and the inertia and the friction of it all as the winding sees them. */
const OHMS = .9, SLOW = 15, FAST = 10.2, HEAVY = .35, RUB = 1.6, REST = 14;
/**
 * The motor of the wipers with its worm gear. 53 is the slow brush, 53b the fast one; a cam joins 53e with 53a while the arms are on the glass, and with 31 when they lie at its edge.
 * So a relay that lets 53 fall back to 53e brings the arms home and stops them there by a short circuit.
 */
export class WiperMotor {
    #angle = 0; #speed = 0; #isHome = true;
    constructor(io) { this.io = io; this.slow = io.branch('53', '31'); this.fast = io.branch('53b', '31'); this.home = io.branch('53e', '31'); this.away = io.branch('53e', '53a'); io.every(2 * MS, () => this.#go(.002)); }
    start() { const { io } = this; io.set(this.slow, 1 / OHMS); io.set(this.fast, 1 / OHMS); io.set(this.home, CONTACT); }
    #go(seconds) {
        const { io } = this, push = this.slow.current * SLOW + this.fast.current * FAST, before = this.#speed, rub = RUB * 10; this.#speed = before === 0 && Math.abs(push) < rub ? 0 : before + (push - Math.sign(before || push) * rub) / HEAVY / 60 * seconds; if (before && Math.sign(this.#speed) === -Math.sign(before)) this.#speed = 0;
        this.#angle = (this.#angle + this.#speed * 360 * seconds + 360) % 360; if (Math.abs(this.#speed - (this.shown ?? 0)) > .004 || !this.#speed && this.shown) { this.shown = this.#speed; io.set(this.slow, 1 / OHMS, this.#speed * SLOW); io.set(this.fast, 1 / OHMS, this.#speed * FAST); }
        const isHome = this.#angle < REST || this.#angle > 360 - REST; if (isHome !== this.#isHome) { this.#isHome = isHome; io.set(isHome ? this.away : this.home, 0); io.set(isHome ? this.home : this.away, CONTACT); }
    }
    /** What the mechanics turns the arms to. */
    isHeld = true; middle = 0; get angle() { return (1 - Math.cos(this.#angle * Math.PI / 180)) * 50; }
    /** Where the arms are: 0 at the edge of the glass, 1 at the other side. */
    frame() { return { place: (1 - Math.cos(this.#angle * Math.PI / 180)) / 2, speed: this.#speed * 60, isHome: this.#isHome }; }
}

/** The lock of a door: a small motor that locks with plus at A and opens with plus at B, and two contacts: of the lock and of the door. */
export class DoorLock {
    #place = 0;
    constructor(io) { this.io = io; this.#place = io.properties.startsLocked ? 1 : 0; this.motor = io.resistor('A', 'B', 4); this.lock = io.branch('LOCK', 'COM'); this.door = io.branch('DOOR', 'COM'); io.every(5 * MS, () => this.#go(.005)); this.change(); }
    start() { this.change(); }
    #go(seconds) { const volts = this.io.volts('A') - this.io.volts('B'), isDoorOpen = this.io.properties.isOpen; if (Math.abs(volts) < 5 || isDoorOpen && volts > 0) return; const before = this.#place > .5; this.#place = clamp(this.#place + volts / 12 * seconds / .12, 0, 1); if (before !== this.#place > .5) this.change(); }
    change() { this.io.set(this.lock, this.#place > .5 ? CONTACT : 0); this.io.set(this.door, this.io.properties.isOpen ? CONTACT : 0); }
    frame() { return { place: this.#place, isLocked: this.#place > .5, isOpen: this.io.properties.isOpen }; }
}

/** A switch for four loads at the plus, as the BTS724G is: 90 mΩ a channel, it goes off when too much current flows, and a status of every two channels is low when one of them has a fault. */
const OPEN = 90e-3, TRIP = 18, AGAIN = 30;
export class SmartSwitch {
    constructor(io) {
        this.io = io; this.power = io.power('30', '31', 5.5, 40); io.resistor('30', '31', 5000);
        this.channels = [1, 2, 3, 4].map(i => { io.resistor(`IN${i}`, '31', 3500); return { i, main: io.branch('30', `OUT${i}`), isOn: false, hot: 0, sleeps: 0, isBad: false }; }); this.states = ['ST1/2', 'ST3/4'].map(pin => ({ branch: io.branch(pin, '31'), isBad: false })); io.every(MS, () => this.#go());
    }
    #go() {
        const { io } = this, ground = io.volts('31'), supply = io.volts('30');
        for (const channel of this.channels) {
            const isWanted = this.power.isOn && io.volts(`IN${channel.i}`) - ground > 2.5;
            // A cold lamp takes ten times its current for a moment; only what stays is a short circuit.
            if (channel.isOn) channel.hot = clamp(channel.hot + ((channel.main.current / TRIP) ** 2 - 1) * .02, 0, 1); else channel.hot = Math.max(0, channel.hot - 1 / AGAIN); if (channel.hot >= 1) channel.isTripped = true; if (channel.isTripped && channel.hot === 0) channel.isTripped = false; if (!isWanted) channel.isTripped = channel.isTripped && channel.hot > 0;
            const isOn = isWanted && !channel.isTripped; if (isOn !== channel.isOn) { channel.isOn = isOn; channel.sleeps = 3; }
            // A channel that is off gives a little current through a resistor: an output that goes up with it has no load.
            const g = isOn ? 1 / OPEN : this.power.isOn ? 1 / 10000 : 0; if (g !== channel.g) { channel.g = g; io.set(channel.main, g); } if (channel.sleeps) channel.sleeps--; else channel.isBad = channel.isTripped || !isOn && this.power.isOn && io.volts(`OUT${channel.i}`) - ground > Math.min(3.2, supply * .4);
        }
        this.states.forEach((state, i) => { const isBad = this.channels[i * 2].isBad || this.channels[i * 2 + 1].isBad; if (isBad !== state.isBad) { state.isBad = isBad; io.set(state.branch, isBad ? 1 / 50 : 0); } });
    }
    frame() { for (const { isTripped, i } of this.channels) if (isTripped) this.io.warn('lampShort', { value: i }); return { on: this.channels.map(({ isOn }) => isOn), isBad: this.channels.map(({ isBad }) => isBad) }; }
}
