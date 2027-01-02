// A brushless motor with a planetary gearbox and its driver. The driver stands behind the motor, reads a magnet on its shaft and holds an angle, a speed and a torque at once:
// torque = stiffness · (angle − now) + damping · (speed − now) + torque. The orders are those of the drives for robots, such as Damiao and the Mini Cheetah: a frame of eight bytes.
import { FRICTION, INERTIA } from '../walker/built/mechanics.js';
import { CanEnd } from './can.js';

const MS = 1e6, US = 1e3, STEP = 2, PARTS = 8, TURN = 2 * Math.PI, ROOM = 25;
/** The greatest torque takes so much of the nominal voltage in the winding; a third of it can be held for long, and the winding is warmer by so many degrees then, in so many seconds. */
const DROP = .6, WARMER = 60, SLOW = 90;

/** What the orders and the answers hold: an angle in 16 bits, the others in 12. */
export const ANGLES = 12.5, STIFFEST = 500, DAMPEST = 5, ANSWER = 16;
const packed = (value, least, most, bits) => Math.round((Math.max(least, Math.min(most, value)) - least) / (most - least) * (2 ** bits - 1)), unpacked = (value, least, most, bits) => value / (2 ** bits - 1) * (most - least) + least;

/** The eight bytes of an order, as a sketch makes them; the ranges are those of the driver. */
export function orderOf({ angle = 0, speed = 0, stiffness = 0, damping = 0, torque = 0 }, { speedRange, torqueRange }) {
    const p = packed(angle, -ANGLES, ANGLES, 16), v = packed(speed, -speedRange, speedRange, 12), k = packed(stiffness, 0, STIFFEST, 12), d = packed(damping, 0, DAMPEST, 12), t = packed(torque, -torqueRange, torqueRange, 12);
    return [p >> 8, p & 255, v >> 4, (v & 15) << 4 | k >> 8, k & 255, d >> 4, (d & 15) << 4 | t >> 8, t & 255];
}
/** The commands: seven bytes 0xFF and one of these. */
export const COMMANDS = { clear: 0xfb, enable: 0xfc, disable: 0xfd, zero: 0xfe }, commandOf = name => [255, 255, 255, 255, 255, 255, 255, COMMANDS[name]];
/** What the driver tells: { id, state, angle, speed, torque, board, winding }. */
export function answerOf(bytes, { speedRange, torqueRange }) {
    return { id: bytes[0] & 15, state: bytes[0] >> 4, angle: unpacked(bytes[1] << 8 | bytes[2], -ANGLES, ANGLES, 16), speed: unpacked(bytes[3] << 4 | bytes[4] >> 4, -speedRange, speedRange, 12), torque: unpacked((bytes[4] & 15) << 8 | bytes[5], -torqueRange, torqueRange, 12), board: bytes[6], winding: bytes[7] };
}
const STATES = { off: 0, on: 1, highVoltage: 8, lowVoltage: 9, hotBoard: 11, hotWinding: 12, silence: 13, noMotor: 14 }, STATE_NAMES = Object.fromEntries(Object.entries(STATES).map(([name, code]) => [code, name]));

const WARNINGS = { [STATES.highVoltage]: 'driveHighVoltage', [STATES.hotBoard]: 'driveHotBoard', [STATES.hotWinding]: 'driveHotWinding', [STATES.silence]: 'driveSilence', [STATES.noMotor]: 'driveNoMotor' };
const FREE = { stiffness: 0, damping: 0, force: 0, low: 0, high: 0 };

/** The motor. Alone it turns only itself and what brakes it; in a mechanism that turns its shaft the mechanics counts the movement. */
export class BrushlessMotor {
    driver = null; way = 1; angle = 0; speed = 0; torque = 0; warmth = ROOM; #isCarried = false; #taken = 0;
    constructor(io) {
        const { nominal, speed, torque } = io.properties; this.io = io; this.nets = ['U', 'V', 'W'].map(pin => io.net(pin));
        // Everything is counted behind the gearbox. The voltage of a turning motor is `back` for a radian a second, and an ampere gives `perAmpere`.
        this.back = nominal / (speed * TURN / 60); this.perAmpere = this.back; this.most = torque; this.peak = torque / this.perAmpere; this.ohms = DROP * nominal / this.peak; this.inertia = torque * INERTIA;
        const lasting = (this.peak / 3) ** 2 * this.ohms; this.toRoom = WARMER / lasting; io.every(STEP * MS, () => { if (!this.#isCarried) this.#turn(STEP / 1000); });
    }

    /** What the driver does with the shaft now: torque = force − stiffness · angle − damping · speed, from `low` to `high`. */
    law() {
        const { driver, way } = this; if (!driver) return FREE; const law = driver.law(this); if (!law) return FREE;
        // At a speed the turning motor takes a part of the voltage, so less is left for the current.
        const { volts } = driver, back = this.back * this.speed, scale = this.perAmpere / this.ohms, high = Math.max(-this.most, Math.min(this.most, (volts - back) * scale)), low = Math.min(high, Math.max(-this.most, (-volts - back) * scale));
        return { stiffness: law.stiffness, damping: law.damping, force: way * law.force, low, high };
    }

    #turn(seconds) {
        const { isLocked = false, load = 0 } = this.io.properties, law = this.law(), part = seconds / PARTS, drag = (load + this.most * FRICTION) * part / this.inertia; let sum = 0;
        for (let i = 0; i < PARTS; i++) {
            const torque = Math.max(law.low, Math.min(law.high, law.force - law.stiffness * this.angle - law.damping * this.speed)); sum += torque; if (isLocked) { this.speed = 0; continue; }
            const next = this.speed + torque * part / this.inertia; this.speed = Math.abs(next) <= drag ? 0 : next - Math.sign(next) * drag; this.angle += this.speed * part;
        }
        this.#feel(sum / PARTS, seconds);
    }

    /** The mechanics takes the shaft; `feel` tells how it has gone. */
    carry() { this.#isCarried = true; return this.law(); }
    feel(angle, speed, torque, seconds) { this.angle = angle; this.speed = speed; this.#feel(torque, seconds); }

    #feel(torque, seconds) {
        this.torque = torque; this.#taken = this.io.now; const amperes = this.amperes = torque / this.perAmpere, heat = amperes * amperes * this.ohms;
        this.warmth += ((ROOM + heat * this.toRoom) - this.warmth) * (1 - Math.exp(-seconds / SLOW)); this.driver?.feel(heat + Math.max(-heat, torque * this.speed), seconds);
    }
    /** The driver reads the magnet more often than the mechanics goes. */
    get here() { return this.angle + this.speed * Math.min(STEP * MS, this.io.now - this.#taken) / 1e9; }

    change() { }
    frame() { const { angle, speed, torque, warmth, driver } = this; return { angle: angle * 360 / TURN, speed: speed * 60 / TURN, torque, amperes: Math.abs(this.amperes ?? 0), warmth, isDriven: driver?.state === STATES.on }; }
}

/** The driver: three half bridges, a sensor of the magnet and a CAN transceiver on one board. */
export class BrushlessDriver {
    state = STATES.off; #order = null; #heard = 0; #zero = 0; #warmth = ROOM; #count = 0; #answers = [];
    constructor(io) {
        this.io = io; this.power = io.power('V+', 'GND', 12, 60); this.winding = io.branch('V+', 'GND'); this.bus = new CanEnd(io, undefined, () => this.power.isOn);
        const driver = this; this.node = io.canNode({ get bit() { return 1e9 / Number(io.properties.baud); }, place: () => this.power.isOn ? this.bus.place : null, tell: (event, frame) => driver.#hear(event, frame) });
        io.watch('V+', () => this.#wake()); io.every(5 * MS, () => this.#watch());
    }
    get volts() { return this.power.volts; }

    start() {
        const nets = ['U', 'V', 'W'].map(pin => this.io.net(pin)); this.motor = this.io.simulation.items.map(({ device }) => device).find(device => device instanceof BrushlessMotor && nets.every(net => device.nets.includes(net)) && new Set(nets).size === 3) ?? null;
        // Two wires of the three changed for each other turn the motor the other way.
        if (this.motor) { const first = this.motor.nets.indexOf(nets[0]); this.motor.driver = this; this.motor.way = this.motor.nets.indexOf(nets[1]) === (first + 1) % 3 ? 1 : -1; }
        this.#wake();
    }
    #wake() { const { isOn } = this.power, { node } = this; this.bus.rest(); if (isOn && !node.mode) { this.state = STATES.off; node.join(); } else if (!isOn && node.mode) { node.leave(); this.state = STATES.off; this.#order = null; this.#answers = []; } }

    change(name) { if (name === 'hasEnd') this.bus.change(); }

    /** Trouble turns the motor off until it is enabled again. */
    #watch() {
        if (!this.power.isOn) return; const { io, motor, volts } = this, { timeout } = io.properties, fail = state => { if (this.state !== STATES.on) return; this.state = state; io.warn(WARNINGS[state]); };
        if (!motor) fail(STATES.noMotor); else if (motor.warmth > 110) fail(STATES.hotWinding); else if (this.#warmth > 95) fail(STATES.hotBoard); else if (volts > 58) fail(STATES.highVoltage); else if (timeout > 0 && io.now - this.#heard > timeout * MS) fail(STATES.silence);
    }

    #hear(event, frame) {
        if (event === 'recovered') { this.node.join(); return; } if (event === 'sent' || event === 'aborted') { this.#answers.shift(); this.#say(); return; }
        const { io, motor } = this, { id, speedRange, torqueRange } = io.properties; if (event !== 'received' || frame.isLong || frame.isRemote || frame.id !== id || frame.length !== 8) return;
        const { data } = frame; this.#count++; this.#heard = io.now;
        if (data.slice(0, 7).every(byte => byte === 255) && data[7] >= COMMANDS.clear) {
            if (data[7] === COMMANDS.enable) { if (this.state < STATES.highVoltage) { this.state = STATES.on; this.#order = null; } }
            else if (data[7] === COMMANDS.zero) { if (motor) this.#zero = motor.way * motor.here; this.#order = null; } else if (data[7] === COMMANDS.disable || data[7] === COMMANDS.clear) { this.state = STATES.off; this.#order = null; }
        } else this.#order = {
            angle: unpacked(data[0] << 8 | data[1], -ANGLES, ANGLES, 16), speed: unpacked(data[2] << 4 | data[3] >> 4, -speedRange, speedRange, 12), stiffness: unpacked((data[3] & 15) << 8 | data[4], 0, STIFFEST, 12),
            damping: unpacked(data[5] << 4 | data[6] >> 4, 0, DAMPEST, 12), torque: unpacked((data[6] & 15) << 8 | data[7], -torqueRange, torqueRange, 12),
        };
        io.after(20 * US, () => { if (!this.node.mode) return; this.#answers.push(this.#answer); if (this.#answers.length > 4) this.#answers.splice(1, 1); this.#say(); });
    }
    #say() { if (this.#answers.length && !this.node.frame) this.node.send({ id: this.io.properties.id + ANSWER, length: 8, data: this.#answers[0]() }); }

    /** The numbers go to the frame when it begins. */
    #answer = () => {
        const { io, motor } = this, { id, speedRange, torqueRange } = io.properties, way = motor?.way ?? 1, p = packed(motor ? way * motor.here - this.#zero : 0, -ANGLES, ANGLES, 16), v = packed(way * (motor?.speed ?? 0), -speedRange, speedRange, 12), t = packed(way * (motor?.torque ?? 0), -torqueRange, torqueRange, 12);
        return [this.state << 4 | id, p >> 8, p & 255, v >> 4, (v & 15) << 4 | t >> 8, t & 255, Math.round(this.#warmth), Math.min(255, Math.round(motor?.warmth ?? ROOM))];
    };

    /** The order as a law for the motor, in the direction of the driver. */
    law({ way }) { const order = this.#order; if (this.state !== STATES.on || !order || !this.power.isOn) return null; const { angle, speed, stiffness, damping, torque } = order; return { stiffness, damping, force: stiffness * (angle + this.#zero) + damping * speed + torque }; }

    /** The motor has taken so many watts. */
    feel(watts, seconds) {
        const { io, motor, winding } = this, volts = Math.max(1, this.volts), amperes = this.power.isOn ? .03 + Math.max(0, watts) / volts : 0, share = (motor.amperes ?? 0) / motor.peak;
        this.#warmth += (ROOM + share * share * 60 - this.#warmth) * (1 - Math.exp(-seconds / 20)); if (Math.abs(winding.g * volts - amperes) > Math.max(.02, amperes * .03)) io.set(winding, amperes / volts);
    }

    frame() { const isBusy = this.#count > 0; this.#count = 0; return { state: this.power.isOn ? STATE_NAMES[this.state] : null, isBusy, warmth: this.#warmth }; }
}
