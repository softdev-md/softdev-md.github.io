// The units of SAE J1939 that stand in the cab and on the links of a machine: a joystick and a slope sensor. Each of them has its own address on the bus, claims it, and then tells its values.
import { clamp } from '../vehicle/block.js';
import { CanEnd } from './can.js';

const MS = 1e6, CLAIM = 0xee, REQUEST = 0xea, NOBODY = 254, EVERYBODY = 255;

/** A node of J1939. It claims its address; when two units want the same one, that with the smaller name has it, and the other one is silent. */
class Unit {
    #queue = []; #waits = false; count = 0;
    /** @param maker The number of the maker, of 11 bits. @param role What the unit does, of 8 bits. @param io The terminals; the address is in the properties. */
    constructor(io, maker, role) {
        this.io = io; this.power = io.power('UBAT', 'GND', 9, 36); this.bus = new CanEnd(io, ['CANH', 'CANL'], () => this.power.isOn); io.resistor('UBAT', 'GND', 240);
        this.node = io.canNode({ bit: 1e6 / io.properties.bitRate, place: () => this.power.isOn ? this.bus.place : null, tell: (event, frame) => this.#hear(event, frame) });
        // The name: 21 bits of the number of the unit, the maker, the role, and in the last byte the industry of building machines.
        this.number = io.simulation.items.length + 1; this.name = [this.number & 255, this.number >> 8 & 255, (this.number >> 16 & 31) | (maker & 7) << 5, maker >> 3, 0, role, 0, 3 << 4]; io.watch('UBAT', () => this.start());
    }
    get address() { return this.io.properties.unitAddress; }
    get isReady() { return this.isOn && this.hasAddress; }
    start() {
        this.bus.rest(); if (this.power.isOn === this.isOn) return; this.isOn = this.power.isOn; this.hasAddress = false; this.#queue = [];
        if (this.isOn) { this.node.join(); this.isLost = false; this.since = this.io.now; this.io.after((20 + this.number * 7 % 60) * MS, () => this.#claim()); } else this.node.leave();
    }
    change() { this.bus.change(); }
    /** Goes on with the address: another unit may have it already. */
    #claim(from = this.address) {
        if (!this.isOn || this.#waits) return; this.#waits = true; this.put(CLAIM * 256 + EVERYBODY, this.name, 6, from); this.io.after(5 * MS, () => { this.#waits = false; });
        if (from !== NOBODY) this.io.after(250 * MS, () => { this.hasAddress = this.isOn && !this.isLost; });
    }
    #hear(event, frame) {
        if (event === 'sent' || event === 'aborted') { this.#next(); return; } if (event !== 'received' || !frame.isLong || frame.isRemote || this.isLost) return;
        const format = Math.floor(frame.id / 65536) % 256, to = Math.floor(frame.id / 256) % 256;
        if (format === REQUEST && (to === EVERYBODY || to === this.address) && frame.data[1] === CLAIM) { this.#claim(); return; }
        if (format !== CLAIM || frame.id % 256 !== this.address) return;
        const at = [7, 6, 5, 4, 3, 2, 1, 0].find(i => frame.data[i] !== this.name[i]); if (at === undefined) return;
        if (frame.data[at] < this.name[at]) { this.isLost = true; this.hasAddress = false; this.#queue = []; this.io.warn('addressLost', { value: this.address }); this.#claim(NOBODY); } else this.#claim();
    }
    /** Sends a group: the number of the group for everybody, or its first byte with the receiver in the second one. */
    put(group, data, priority = 3, from = this.address) { if (this.#queue.length < 4) this.#queue.push({ id: (priority * 2 ** 18 + group) * 256 + from, isLong: true, length: 8, data: [...data] }); this.count++; if (!this.node.frame) this.#next(); }
    #next() { const frame = this.#queue.shift(); if (frame) this.node.send(frame); }
    get look() { const isBusy = this.count > 0; this.count = 0; return { isOn: this.isOn, isBusy, isLost: this.isLost }; }
}

/** The ways of the keys: the axis and the side. */
const KEYS = { left: ['x', -1], right: ['x', 1], up: ['y', 1], down: ['y', -1] }, DEAD = .03, near = (from, to, step) => from + clamp(to - from, -step, step);

/** A joystick with Hall sensors and four buttons, as a Grayhill 3J: the message BJM1 goes every 100 ms, and at once when something changes, but not oftener than every 20 ms. */
export class CanJoystick extends Unit {
    x = 0; y = 0; #held = new Set(); #buttons = new Set(); #before = ''; #rest = 0;
    constructor(io) { super(io, 294, 135); io.every(20 * MS, () => this.#go()); }
    input(name, value) { const set = KEYS[name] ? this.#held : this.#buttons, key = name === 'pressed' ? 'key:1' : name; if (value) set.add(key); else set.delete(key); }
    #go() {
        const { horizontal, vertical } = this.io.properties, wants = { x: horizontal / 100, y: -vertical / 100 }; for (const key of this.#held) { const [axis, side] = KEYS[key]; wants[axis] = side; }
        // A hand moves the lever, and a spring takes it back to the middle.
        for (const axis of ['x', 'y']) this[axis] = this.#held.size || !wants[axis] ? near(this[axis], wants[axis], .12) : wants[axis];
        if (!this.isReady) return; const data = this.#message(), text = data.join(); this.#rest += 20; if (text === this.#before && this.#rest < 100) return; this.#rest = 0; this.#before = text; this.put(64982, data);
    }
    /** An axis takes two bytes: is it in the middle, is it on the negative side, is it on the positive side, and how far, from 0 to 1000. */
    #message() {
        const axis = value => { const isIn = Math.abs(value) < DEAD, far = isIn ? 0 : Math.round(Math.abs(value) * 1000); return [(isIn ? 1 : 0) | (!isIn && value < 0 ? 4 : 0) | (!isIn && value > 0 ? 16 : 0) | (far & 3) << 6, far >> 2]; };
        const isDown = i => this.#buttons.has(`key:${i}`) ? 1 : 0; return [...axis(this.x), ...axis(this.y), 255, isDown(4) | isDown(3) << 2 | isDown(2) << 4 | isDown(1) << 6, 255, 255];
    }
    frame() { return { ...this.look, x: this.x, y: this.y, buttons: [1, 2, 3, 4].map(i => this.#buttons.has(`key:${i}`)) }; }
}

const SLOPE = 32768, LOW = 250;
/** A slope sensor on a link, as a Posital TILTIX of the series AKS: an accelerometer with a gyroscope, which the jerks of the machine do not mislead. It tells the group 61481. */
export class CanTilt extends Unit {
    pitch = 0; roll = 0;
    constructor(io) { super(io, 0, 255); io.every(io.properties.cycle * MS, () => this.#go()); }
    #go() {
        const { io } = this, { walker, properties } = io, isOnLink = walker?.has?.(io.part.id) ?? false; this.isOnLink = isOnLink; [this.pitch, this.roll] = isOnLink ? walker.slopeOf(io.part.id) : [properties.pitch, properties.roll];
        const isSingle = properties.slopeRange === '360'; if (!isSingle) { this.pitch = clamp(this.pitch, -90, 90); this.roll = clamp(this.roll, -90, 90); }
        // The sensor wakes up for more than a second.
        if (!this.isReady || io.now - this.since < 1200 * MS) return; const angle = value => { const raw = Math.round((value + LOW) * SLOPE); return [raw & 255, raw >> 8 & 255, raw >> 16 & 255]; };
        this.put(61481, [...angle(this.pitch), ...isSingle ? [255, 255, 255] : angle(this.roll), 0, 20]);
    }
    frame() { return { ...this.look, pitch: this.pitch, roll: this.roll, isOnLink: this.isOnLink }; }
}
