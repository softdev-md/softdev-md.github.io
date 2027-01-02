// The port of the motors of a Unitree Go2. The robot itself speaks DDS over Ethernet; here the same orders and the same answers, motor by motor, go over a UART, so that a microcontroller can lead it.
import { names } from '../walker/body.js';
import { SerialLine } from './serial-line.js';

const MS = 1e6, COUNT = 12;
/** The motors go in the order of Unitree: front right, front left, rear right, rear left. Inside the legs go as FL, FR, RL, RR. */
const ORDER = [3, 4, 5, 0, 1, 2, 9, 10, 11, 6, 7, 8], FEET = [1, 0, 3, 2];
/** How many parts of a radian, a radian a second, a newton metre and of the gains a whole number holds. */
const ANGLE = 5000, SPEED = 500, TORQUE = 500, STIFFNESS = 100, DAMPING = 1000, TURN = 30000, PUSH = 300, LOAD = 10;
export const HEAD = [0xfe, 0xee], ANSWER = [0xfe, 0xef], ORDER_SIZE = 2 + COUNT * 10 + 2, STATE_SIZE = 2 + 8 + 6 + 6 + COUNT * 6 + 8 + 2;

/** CRC-16/CCITT: the polynomial 0x1021 from 0xFFFF. */
export function sumOf(bytes) { let sum = 0xffff; for (const byte of bytes) { sum ^= byte << 8; for (let i = 0; i < 8; i++) sum = (sum & 0x8000 ? sum << 1 ^ 0x1021 : sum << 1) & 0xffff; } return sum; }

/** The packet with the orders, as a sketch makes it: [{ angle, speed, torque, stiffness, damping }] in the order of Unitree. */
export function orderPacket(orders) { const bytes = [...HEAD], put = value => bytes.push(value & 255, value >> 8 & 255); for (const { angle = 0, speed = 0, torque = 0, stiffness = 0, damping = 0 } of orders) { put(whole(angle * ANGLE)); put(whole(speed * SPEED)); put(whole(torque * TORQUE)); put(Math.round(stiffness * STIFFNESS)); put(Math.round(damping * DAMPING)); } put(sumOf(bytes)); return bytes; }

const whole = value => Math.max(-32768, Math.min(32767, Math.round(value))), signed = (bytes, at) => (bytes[at] | bytes[at + 1] << 8) << 16 >> 16, word = (bytes, at) => bytes[at] | bytes[at + 1] << 8;

/** What the robot tells about itself after every order. */
export function statePacket({ turn, rotation, acceleration, joints, loads }) {
    const bytes = [...ANSWER], put = value => bytes.push(value & 255, value >> 8 & 255);
    for (const value of turn) put(whole(value * TURN)); for (const value of rotation) put(whole(value * SPEED)); for (const value of acceleration) put(whole(value * PUSH));
    for (const at of ORDER) { const { angle, speed, torque } = joints[at]; put(whole(angle * ANGLE)); put(whole(speed * SPEED)); put(whole(torque * TORQUE)); }
    for (const foot of FEET) put(Math.min(65535, Math.round(loads[foot] * LOAD))); put(sumOf(bytes)); return bytes;
}

export class Go2Port {
    #buffer = []; #last = 0; #heard = -Infinity; #count = 0;

    constructor(io) {
        this.io = io; this.power = io.power('VIO', 'GND', 2.7, 5.5); io.resistor('VIO', 'GND', 3300); io.resistor('RX', 'VIO', 47000); const output = io.output('TX', 'VIO', 'GND', 3.3); output.set(true); io.watch('VIO', () => output.set(true));
        this.line = new SerialLine(io, { listens: 'RX', baud: Number(io.properties.baud), output, isDuplex: true }, byte => this.#hear(byte));
    }

    #hear(byte) {
        const { io } = this, buffer = this.#buffer; if (!this.power.isOn) { buffer.length = 0; return; }
        // A silence ends a packet that was cut.
        if (io.now - this.#last > 2 * MS) buffer.length = 0; this.#last = io.now; buffer.push(byte);
        while (buffer.length && (buffer[0] !== HEAD[0] || buffer.length > 1 && buffer[1] !== HEAD[1])) buffer.shift();
        if (buffer.length < ORDER_SIZE) return;
        const packet = buffer.splice(0, ORDER_SIZE), { walker } = io; if (sumOf(packet.slice(0, -2)) !== word(packet, ORDER_SIZE - 2) || !walker?.order) return;
        const orders = []; ORDER.forEach((at, i) => { const from = 2 + i * 10; orders[at] = { angle: signed(packet, from) / ANGLE, speed: signed(packet, from + 2) / SPEED, torque: signed(packet, from + 4) / TORQUE, stiffness: word(packet, from + 6) / STIFFNESS, damping: word(packet, from + 8) / DAMPING }; });
        walker.order(orders); this.#heard = io.now; this.#count++; if (!this.line.isSending) this.line.send(statePacket(walker.state), { delay: 2e4 });
    }

    /** Whether the robot obeys this port now, how many orders have come, and the joints in degrees for the drawing. */
    frame() { const joints = this.io.walker?.state?.joints; return { joints: joints && Object.fromEntries(joints.map(({ angle }, i) => [names[i], Math.round(angle * 1800 / Math.PI) / 10])), isOn: this.power.isOn, isDriven: this.io.now - this.#heard < 100 * MS, count: this.#count }; }
}
