// A turning lidar of a robot vacuum cleaner: it tells the distances around itself by packets of 36 bytes, as the Camsense X1 does.
import { SerialLine } from './serial-line.js';

const MS = 1e6, POINTS = 8, PACKETS = 50, FAR = 8000;

/** The packet: 55 AA 03 08, the speed, the first angle, eight distances with their qualities, the last angle and a sum. */
export function packetOf(speed, from, to, points) {
    const bytes = [0x55, 0xaa, 0x03, 0x08], word = value => bytes.push(value & 255, value >> 8 & 255), angle = degrees => Math.round((degrees + 640) * 64);
    word(Math.round(speed * 64)); word(angle(from));
    // The highest bit tells that no light has come back.
    for (const distance of points) { if (distance === null) word(0x8000); else word(Math.round(distance)); bytes.push(distance === null ? 0 : Math.max(8, Math.round(200 - distance / 50))); }
    word(angle(to)); let sum = 0; for (let i = 0; i < bytes.length; i += 2) sum = (sum * 2 + (bytes[i] | bytes[i + 1] << 8)) >>> 0;
    word((sum & 0x7fff) + (sum >>> 15) & 0x7fff); return bytes;
}

export class Lidar {
    #packet = 0; #speed = 0; #angle = 0; #last = [];
    constructor(io) {
        this.io = io; this.power = io.power('VCC', 'GND', 4.5); io.resistor('VCC', 'GND', 25); const output = io.output('TX', 'VCC', 'GND', 3.3); output.set(true); io.watch('VCC', () => output.set(true)); this.line = new SerialLine(io, { output }); this.seen = new Array(POINTS * PACKETS).fill(null);
        io.every(4 * MS, () => this.#turn(.004));
    }

    /** The distance to what is around, in millimetres: on the field, or in a square room with the walls as far as the property says. */
    #look(angle) { const { world, part, properties } = this.io, a = angle * Math.PI / 180, real = world ? world.ray(part.id, angle) * 10 : properties.distance / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))); return real < 80 || real > FAR ? null : real + (this.io.noise() - .5) * (4 + real * .01); }

    #turn(seconds) {
        const goal = this.power.isOn ? this.io.properties.turning : 0; this.#speed += (goal - this.#speed) * (1 - Math.exp(-seconds / .25)); if (this.#speed < 1) this.#speed = 0;
        this.#angle += this.#speed * 6 * seconds; const step = 360 / PACKETS;
        while (this.#angle >= (this.#packet + 1) * step) {
            const from = this.#packet * step, points = Array.from({ length: POINTS }, (_, i) => this.#look(from + i * step / POINTS)); points.forEach((value, i) => { this.seen[this.#packet * POINTS + i] = value; });
            if (this.io.isWired('TX') && this.power.isOn) this.line.send(packetOf(this.#speed, from, from + step * (POINTS - 1) / POINTS, points));
            if (++this.#packet === PACKETS) { this.#packet = 0; this.#angle -= 360; }
        }
    }
    frame() { return { speed: this.#speed, angle: this.#angle, points: this.seen.filter((_, i) => i % 4 === 0) }; }
}
