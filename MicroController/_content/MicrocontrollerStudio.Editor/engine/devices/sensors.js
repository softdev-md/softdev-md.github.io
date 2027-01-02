// Sensors. What they measure is set by the live properties of the part, or by the field when the sensor is on the robot.
import { BusDevice } from './displays.js';
import { feltBy } from './felt.js';

const US = 1e3, MS = 1e6;
/** Farther than this the rangefinder hears nothing, and its echo ends after 38 ms. */
const FAR = 400, SILENCE = 38 * MS;

/** The HC-SR04 ultrasonic rangefinder: the length of the echo is the way of the sound there and back. */
export class Rangefinder {
    #rise = 0; #isBusy = false; #echo = false;
    constructor(io) {
        this.io = io; this.power = io.power('VCC', 'GND', 4.5); this.echo = io.output('ECHO', 'VCC', 'GND');
        this.echo.set(false);
        io.watchLevel('TRIG', 'VCC', 'GND', isHigh => { if (isHigh) this.#rise = io.now; else if (io.now - this.#rise >= 9.5 * US && !this.#isBusy && this.power.isOn) this.#measure(); }, 0.4);
    }
    #measure() {
        const { io } = this, distance = io.world ? io.world.distance(io.part.id) : io.properties.distance;
        this.#isBusy = true;
        const turn = isHigh => { this.#echo = isHigh; this.echo.set(isHigh); };
        // Eight periods of 40 kHz are sent first; 343 m/s is the sound at 20 °C.
        io.after(460 * US, () => { turn(true); io.after(distance > FAR ? SILENCE : Math.max(2, distance) * 2 / 0.0343 * US, () => { turn(false); this.#isBusy = false; }); });
    }
    frame() { return { isMeasuring: this.#isBusy || this.#echo }; }
}

/** The HC-SR501 motion sensor: the output stays high for a while after the motion has ended. */
export class MotionSensor {
    #turn = 0; #isHigh = false;
    constructor(io) { this.io = io; this.power = io.power('VCC', 'GND', 4.5); this.output = io.output('OUT', 'VCC', 'GND', 3.3); this.output.set(false); }
    start() { this.change(); }
    change() {
        const { io } = this, turn = ++this.#turn;
        if (io.properties.hasMotion) this.#tell(true); else if (this.#isHigh) io.after(io.properties.hold * 1e9, () => { if (turn === this.#turn) this.#tell(false); });
    }
    #tell(isHigh) { this.#isHigh = isHigh && this.power.isOn; this.output.set(this.#isHigh); }
    frame() { return { isActive: this.#isHigh }; }
}

/** The DHT22: one wire, forty bits; a long high level is one. */
export class ClimateSensor {
    #fall = 0; #isBusy = false;
    constructor(io) {
        this.io = io; this.power = io.power('VCC', 'GND', 3); this.wire = io.output('SDA', 'VCC', 'GND'); io.resistor('SDA', 'VCC', 10000);
        io.watchLevel('SDA', 'VCC', 'GND', isHigh => { if (this.#isBusy) return; if (!isHigh) this.#fall = io.now; else if (io.now - this.#fall >= 0.8 * MS && this.power.isOn) this.#answer(); });
    }
    #answer() {
        const { io } = this, { temperature, humidity } = io.properties, wet = Math.round(humidity * 10), warm = Math.round(Math.abs(temperature) * 10) | (temperature < 0 ? 0x8000 : 0);
        const bytes = [wet >> 8, wet & 255, warm >> 8, warm & 255]; bytes.push(bytes.reduce((a, b) => a + b) & 255);
        this.#isBusy = true;
        let at = 30 * US;
        const hold = (isLow, time) => { io.after(at, () => this.wire.set(isLow ? false : null)); at += time * US; };
        hold(true, 80); hold(false, 80);
        for (const byte of bytes) for (let bit = 7; bit >= 0; bit--) { hold(true, 50); hold(false, byte >> bit & 1 ? 70 : 26); }
        hold(true, 50); hold(false, 0);
        io.after(at + 10 * US, () => { this.#isBusy = false; });
    }
    frame() { return { isBusy: this.#isBusy }; }
}

/** The MPU-6050: an accelerometer and a gyroscope on the I2C bus. */
export class MotionTracker extends BusDevice {
    constructor(io) { super(io); this.registers = new Uint8Array(128); this.registers[0x6b] = 0x40; this.registers[0x75] = 0x68; io.resistor('AD0', 'GND', 10000); }
    get address() { return 0x68 | (this.io.volts('AD0') - this.io.volts('GND') > 2 ? 1 : 0); }
    begin(isReading) { this.isFirst = !isReading; if (isReading) this.#measure(); }
    write(byte) {
        if (this.isFirst) { this.pointer = byte & 127; this.isFirst = false; return true; }
        if (this.pointer === 0x6b && byte & 128) { this.registers.fill(0); this.registers[0x6b] = 0x40; this.registers[0x75] = 0x68; }
        else if (this.pointer !== 0x75) this.registers[this.pointer] = byte;
        this.pointer = this.pointer + 1 & 127;
        return true;
    }
    read() { const value = this.registers[this.pointer ?? 0]; this.pointer = (this.pointer ?? 0) + 1 & 127; return value; }
    #measure() {
        const { registers } = this, { properties, world, walker } = this.io, felt = world?.motion;
        if (registers[0x6b] & 64) return;
        const p = walker ? { ...properties, ...feltBy(walker, this.io.part.id) } : felt ? { ...properties, accelerationX: properties.accelerationX + felt.forward, accelerationY: properties.accelerationY + felt.left, rotationZ: properties.rotationZ + felt.turn } : properties;
        const put = (at, value) => { const whole = Math.max(-32768, Math.min(32767, Math.round(value))); registers[at] = whole >> 8 & 255; registers[at + 1] = whole & 255; };
        const force = 16384 >> (registers[0x1c] >> 3 & 3), turn = 131 / 2 ** (registers[0x1b] >> 3 & 3);
        ['X', 'Y', 'Z'].forEach((axis, i) => { put(0x3b + i * 2, p[`acceleration${axis}`] * force); put(0x43 + i * 2, p[`rotation${axis}`] * turn); });
        put(0x41, (p.temperature - 36.53) * 340);
        registers[0x3a] |= 1;
    }
    frame() { return {}; }
}

/** The TCRT5000 line sensor: a white floor reflects, a black line does not. */
export class LineSensor {
    constructor(io) { this.io = io; this.power = io.power('VCC', 'GND', 3); this.analog = io.branch('AO', 'GND'); this.digital = io.output('DO', 'VCC', 'GND'); }
    start() { this.change(); }
    get #reflection() { const { world, part, properties } = this.io; return world ? world.reflection(part.id) : properties.reflection; }
    get #isWhite() { return this.#reflection >= this.io.properties.threshold; }
    change() {
        const { io } = this, volts = io.volts('VCC') - io.volts('GND');
        if (!this.power.isOn) { this.digital.set(null); io.set(this.analog, 0); return; }
        io.set(this.analog, 1 / 1000, volts * (0.94 - 0.9 * this.#reflection / 100)); this.digital.set(!this.#isWhite);
    }
    frame() { return { isWhite: this.power.isOn && this.#isWhite }; }
}

/** A fork in the soil: wet soil leads the current, so the analog output goes down. */
export class SoilSensor {
    constructor(io) { this.io = io; this.power = io.power('VCC', 'GND', 3); this.analog = io.branch('AO', 'GND'); this.digital = io.output('DO', 'VCC', 'GND'); io.watch('VCC', () => this.change()); }
    start() { this.change(); }
    change() {
        const { io } = this, { moisture, threshold } = io.properties, volts = io.volts('VCC') - io.volts('GND');
        if (!this.power.isOn) { this.digital.set(null); io.set(this.analog, 0); return; }
        io.set(this.analog, 1 / 1000, volts * (.98 - .68 * (moisture / 100) ** .7)); this.digital.set(moisture < threshold);
    }
    frame() { return { isWet: this.power.isOn && this.io.properties.moisture >= this.io.properties.threshold }; }
}

/** A magnet comes near: closer than the first distance the sensor turns on, farther than the second one it turns off. */
class Nearness {
    isOn = false;
    constructor(near, far) { this.near = near; this.far = far; }
    look(distance) { if (distance <= this.near) this.isOn = true; else if (distance >= this.far) this.isOn = false; return this.isOn; }
}

/** A reed switch: a magnet of any side closes it. */
export class ReedSwitch {
    #magnet = new Nearness(10, 15);
    constructor(io) { this.io = io; this.branch = io.branch('1', '2'); this.change(); }
    change() { this.io.set(this.branch, this.#magnet.look(this.io.properties.distance) ? 10 : 0); }
    frame() { return { isClosed: this.#magnet.isOn }; }
}

/** The A3144: the south side of a magnet opens its transistor, which pulls the output to the ground. */
export class HallSwitch {
    #magnet = new Nearness(8, 12);
    constructor(io) { this.io = io; this.power = io.power('VCC', 'GND', 4.2, 26); this.branch = io.branch('OUT', 'GND'); io.watch('VCC', () => this.change()); }
    start() { this.change(); }
    change() { const { distance, pole } = this.io.properties, isOn = this.#magnet.look(pole === 'south' ? distance : Infinity) && this.power.isOn; this.io.set(this.branch, isOn ? 1 / 20 : 0); }
    frame() { const { isOn } = this.#magnet; if (isOn && this.branch.current > .03) this.io.warn('partCurrent', { value: Math.round(this.branch.current * 1000), most: 25 }); return { isActive: isOn && this.power.isOn }; }
}

/** The field of a small magnet of neodymium at a distance in millimetres, in gausses. */
const fieldAt = distance => 3000 / (1 + distance / 5) ** 3;

/** The A1302: half of the supply without a field, 1.3 mV more for every gauss of the south side, less for the north one. */
export class HallSensor {
    constructor(io) { this.io = io; this.power = io.power('VCC', 'GND', 4.5); this.branch = io.branch('OUT', 'GND'); io.watch('VCC', () => this.change()); }
    start() { this.change(); }
    get #volts() { const supply = this.io.volts('VCC') - this.io.volts('GND'), { distance, pole } = this.io.properties; return Math.max(.2, Math.min(supply - .2, supply / 2 + (pole === 'south' ? 1 : -1) * fieldAt(distance) * .0013 * supply / 5)); }
    change() { this.io.set(this.branch, this.power.isOn ? 1 / 50 : 0, this.power.isOn ? this.#volts : 0); }
    frame() { return { field: this.power.isOn ? Math.round(fieldAt(this.io.properties.distance)) : 0 }; }
}
