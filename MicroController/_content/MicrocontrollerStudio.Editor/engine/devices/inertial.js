// The ICM-20948: an accelerometer, a gyroscope and, as a second chip inside, the AK09916 compass.
import { BusDevice } from './displays.js';
import { feltBy } from './felt.js';

const MS = 1e6;
const put = (bytes, at, value, isLittle = false) => { const whole = Math.max(-32768, Math.min(32767, Math.round(value))) & 0xffff; bytes[at + (isLittle ? 1 : 0)] = whole >> 8; bytes[at + (isLittle ? 0 : 1)] = whole & 255; };

/** The registers of the compass. The board reads them directly when the chip joins its two buses, or the main chip reads them for the board. */
class Compass {
    address = 0x0c; registers = new Uint8Array(0x40);
    constructor(owner) { this.owner = owner; this.io = owner.io; this.reset(); }
    reset() { this.registers.fill(0); this.registers[0] = 0x48; this.registers[1] = 0x09; this.pointer = 0; }
    get isReady() { return this.owner.isReady && this.owner.isJoined; }
    begin(isReading) { this.isFirst = !isReading; }
    write(byte) { if (this.isFirst) { this.pointer = byte & 0x3f; this.isFirst = false; return true; } this.store(this.pointer++ & 0x3f, byte); return true; }
    read() { return this.load(this.pointer++ & 0x3f); }
    end() { }
    store(at, value) { if (at === 0x32 && value & 1) { this.reset(); return; } if (at < 0x31) return; this.registers[at] = value; if (at === 0x31 && value) this.#measure(); }
    load(at) { if (at === 0x10 && this.registers[0x31] > 1) this.#measure(); const value = this.registers[at]; if (at === 0x18) this.registers[0x10] = 0; return value; }
    /** A step is 0.15 µT. The axes Y and Z of the compass look to the other side than those of the accelerometer. */
    #measure() { const { properties: p } = this.io, { registers } = this; put(registers, 0x11, p.fieldX / .15, true); put(registers, 0x13, -p.fieldY / .15, true); put(registers, 0x15, -p.fieldZ / .15, true); registers[0x10] = 1; if (registers[0x31] === 1) registers[0x31] = 0; }
}

export class NineAxes extends BusDevice {
    constructor(io) {
        super(io, 'VCC', 'GND', 2.9); io.resistor('AD0', 'GND', 10000); io.resistor('NCS', 'VCC', 10000); this.compass = new Compass(this); this.#reset(); io.onBus(this.compass); io.every(10 * MS, () => this.#serve());
    }
    get address() { return 0x68 | (this.io.volts('AD0') - this.io.volts('GND') > 1.5 ? 1 : 0); }
    get isJoined() { return (this.banks[0][0x0f] & 2) !== 0; }
    get #isAsleep() { return (this.banks[0][0x06] & 0x40) !== 0; }

    #reset() { this.banks = Array.from({ length: 4 }, () => new Uint8Array(128)); this.bank = 0; this.pointer = 0; const [zero, , two] = this.banks; zero[0x00] = 0xea; zero[0x05] = 0x40; zero[0x06] = 0x41; two[0x01] = 1; two[0x14] = 1; this.compass.reset(); }

    begin(isReading) { this.isFirst = !isReading; if (isReading) this.#measure(); }
    write(byte) {
        if (this.isFirst) { this.pointer = byte & 127; this.isFirst = false; return true; }
        const at = this.pointer; this.pointer = at + 1 & 127;
        if (at === 0x7f) { this.bank = byte >> 4 & 3; return true; }
        if (this.bank === 0 && at === 0x06 && byte & 128) { this.#reset(); return true; }
        if (this.bank === 0 && (at === 0 || at >= 0x19 && at <= 0x52)) return true;
        this.banks[this.bank][at] = byte; if (this.bank === 3 && at === 0x15 && byte & 128) this.#ask();
        return true;
    }
    read() { const at = this.pointer; this.pointer = at + 1 & 127; if (at === 0x7f) return this.bank << 4; const value = this.banks[this.bank][at]; if (this.bank === 0 && (at === 0x17 || at === 0x1a)) this.banks[0][at] = 0; return value; }

    get #isMaster() { return (this.banks[0][0x03] & 0x20) !== 0; }
    /** The slave 4 makes one exchange and tells that it is over. */
    #ask() { const three = this.banks[3], [address, at, , data] = three.subarray(0x13, 0x17); if (!this.#isMaster) return; if ((address & 127) === 0x0c) { if (address & 128) three[0x17] = this.compass.load(at & 0x3f); else this.compass.store(at & 0x3f, data); this.banks[0][0x17] |= 0x40; } else this.banks[0][0x17] |= 0x50; three[0x15] &= 127; }
    /** The slaves 0 to 3 repeat their exchanges; what they read comes after the temperature. */
    #serve() {
        if (!this.#isMaster || this.#isAsleep || !this.isReady) return; let place = 0x3b;
        for (let slave = 0; slave < 4; slave++) {
            const [address, at, control, data] = this.banks[3].subarray(3 + slave * 4, 7 + slave * 4); if (!(control & 128)) continue; const count = control & 15, isOurs = (address & 127) === 0x0c;
            if (address & 128) for (let i = 0; i < count && place < 0x53; i++) this.banks[0][place++] = isOurs ? this.compass.load(at + i & 0x3f) : 0; else if (isOurs) this.compass.store(at & 0x3f, data);
        }
    }

    #measure() {
        const [zero, , two] = this.banks, { properties, world, walker } = this.io, felt = world?.motion; if (this.#isAsleep) return;
        const p = walker ? { ...properties, ...feltBy(walker, this.io.part.id) } : felt ? { ...properties, accelerationX: properties.accelerationX + felt.forward, accelerationY: properties.accelerationY + felt.left, rotationZ: properties.rotationZ + felt.turn } : properties, force = 16384 >> (two[0x14] >> 1 & 3), turn = 131 / 2 ** (two[0x01] >> 1 & 3);
        ['X', 'Y', 'Z'].forEach((axis, i) => { put(zero, 0x2d + i * 2, p[`acceleration${axis}`] * force); put(zero, 0x33 + i * 2, p[`rotation${axis}`] * turn); });
        put(zero, 0x39, (p.temperature - 21) * 333.87); zero[0x1a] |= 1;
    }
    frame() { return {}; }
}
