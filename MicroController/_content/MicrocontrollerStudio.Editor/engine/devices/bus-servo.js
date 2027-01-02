// The Feetech STS3215: a servo with an address. Many of them hang on one wire and answer one after another.
import { SerialLine, watchOver } from './serial-line.js';

const MS = 1e6, US = 1e3, COUNT = 4096, TOP = 3400, BAUDS = [1e6, 5e5, 25e4, 128e3, 115200, 76800, 57600, 38400], EVERYONE = 254;
/** What the memory holds from the factory: [address, value, …]. Two bytes go from the lower one. */
const FACTORY = { 0: 3, 1: 6, 3: 9, 4: 3, 5: 1, 6: 0, 7: 0, 8: 1, 9: 0, 10: 0, 11: 0xff, 12: 0x0f, 13: 70, 14: 80, 15: 40, 16: 0xe8, 17: 3, 18: 12, 19: 44, 20: 47, 21: 32, 22: 32, 24: 16, 26: 1, 27: 1, 28: 0xf4, 29: 1, 30: 1, 34: 20, 35: 200, 36: 80, 37: 10, 38: 200, 39: 10, 48: 0xe8, 49: 3, 55: 1 };

const signed = (value, bit = 15) => value >> bit & 1 ? -(value & (1 << bit) - 1) : value, packed = (value, bit = 15) => value < 0 ? -value | 1 << bit : value;
const sumOf = bytes => ~bytes.reduce((sum, byte) => sum + byte, 0) & 255;

export class BusServo {
    #place = 2048; #turned = 0; #speed = 0; #buffer = []; #last = 0; #late = null; #load = 0;
    constructor(io) {
        const { id, baud } = io.properties; this.io = io; this.power = io.power('V+', 'GND', 4, 8.4); this.memory = new Uint8Array(128); for (const [at, value] of Object.entries(FACTORY)) this.memory[at] = value;
        this.memory[5] = id; this.memory[6] = Math.max(0, BAUDS.indexOf(Number(baud))); this.#put(42, this.#place); this.#put(67, this.#place);
        io.resistor('DATA', 'GND', 1e6); const output = io.output('DATA', 'V+', 'GND', 5); this.line = new SerialLine(io, { listens: 'DATA', baud: BAUDS[this.memory[6]], output }, byte => this.#hear(byte)); this.winding = io.branch('V+', 'GND');
        io.every(5 * MS, () => this.#move(.005));
    }
    #get(at) { return this.memory[at] | this.memory[at + 1] << 8; }
    #put(at, value) { this.memory[at] = value & 255; this.memory[at + 1] = value >> 8 & 255; }

    #hear(byte) {
        const { io } = this; if (!this.power.isOn) { this.#buffer = []; return; }
        // A long silence ends a packet that was cut.
        if (io.now - this.#last > 20 * MS) this.#buffer = []; this.#last = io.now; const buffer = this.#buffer; buffer.push(byte);
        while (buffer.length && (buffer[0] !== 255 || buffer.length > 1 && buffer[1] !== 255)) buffer.shift();
        while (buffer.length > 2 && buffer[2] === 255) buffer.shift();
        if (buffer.length < 4 || buffer.length < buffer[3] + 4) return;
        const packet = buffer.splice(0, buffer[3] + 4); if (sumOf(packet.slice(2, -1)) === packet.at(-1)) this.#obey(packet[2], packet[4], packet.slice(5, -1));
    }

    get #trouble() { const volts = this.power.volts * 10; return volts > this.memory[14] + 4 || volts < this.memory[15] ? 1 : 0; }
    #answer(data = [], order = 0) { const body = [this.memory[5], data.length + 2, this.#trouble, ...data]; this.line.send([255, 255, ...body, sumOf(body)], { delay: 20 * US + this.memory[7] * 2 * US + order * (data.length + 6) * 11 * this.line.bit, isShared: true }); }
    #show(at, count) { this.#refresh(); return [...this.memory.slice(at, at + count)]; }

    #obey(id, code, data) {
        const own = this.memory[5], isOurs = id === own, isHeard = isOurs || id === EVERYONE;
        if (code === 1 && isHeard) this.#answer();
        else if (code === 2 && isOurs) this.#answer(this.#show(data[0], data[1]));
        else if (code === 3 && isHeard) { this.#store(data[0], data.slice(1)); if (isOurs && this.memory[8]) this.#answer(); }
        else if (code === 4 && isHeard) { this.#late = data; this.memory[64] = 1; if (isOurs && this.memory[8]) this.#answer(); }
        else if (code === 5 && isHeard) { if (this.#late) this.#store(this.#late[0], this.#late.slice(1)); this.#late = null; this.memory[64] = 0; }
        else if (code === 0x82) { const order = data.indexOf(own, 2); if (order > 1) this.#answer(this.#show(data[0], data[1]), order - 2); }
        else if (code === 0x83) for (let at = 2; at < data.length; at += data[1] + 1) if (data[at] === own) this.#store(data[0], data.slice(at + 1, at + 1 + data[1]));
    }

    #store(at, values) {
        values.forEach((value, i) => { const place = at + i; if (place > 4 && place < 56) this.memory[place] = value; });
        const has = place => at <= place && at + values.length > place;
        if (has(40) && this.memory[40] === 128) { this.#place = 2048; this.#turned = 0; this.memory[40] = 1; this.#put(42, 2048); }
        if (has(42)) { this.memory[40] ||= 1; if (this.memory[33] === 3) this.#goal = this.#place + signed(this.#get(42)); }
        if (has(6)) this.io.after(5 * MS, () => { this.line.baud = BAUDS[this.memory[6] & 7]; });
    }
    #goal = 2048;

    #move(seconds) {
        const { memory, io } = this, mode = memory[33], isHeld = this.power.isOn && memory[40] === 1, load = (io.properties.load ?? 0) / 100, most = TOP * Math.min(1.1, this.power.volts / 7.4) * Math.max(0, 1 - load), ramp = (memory[41] || 254) * 100 * seconds; let wanted = 0;
        if (isHeld && load < this.#get(48) / 1000) {
            const limit = Math.min(most, Math.abs(signed(this.#get(46))) || most);
            if (mode === 1) wanted = Math.sign(signed(this.#get(46))) * Math.min(most, Math.abs(signed(this.#get(46))));
            else if (mode === 2) wanted = signed(this.#get(44), 10) / 1000 * most;
            else { const low = this.#get(9), high = this.#get(11), goal = mode === 3 ? this.#goal : high ? Math.max(low, Math.min(high, signed(this.#get(42)))) : signed(this.#get(42)), far = goal - this.#place, brake = Math.sqrt(2 * (memory[41] || 254) * 100 * Math.abs(far)); wanted = Math.abs(far) < 1 ? 0 : Math.sign(far) * Math.min(limit, brake, Math.abs(far) / seconds); }
        }
        const isLess = Math.abs(wanted) < Math.abs(this.#speed) && mode !== 1; this.#speed = isLess ? wanted : this.#speed + Math.max(-ramp, Math.min(ramp, wanted - this.#speed)); this.#place += this.#speed * seconds;
        if (mode === 1 || mode === 2) { const turns = Math.floor(this.#place / COUNT); if (turns) { this.#place -= turns * COUNT; this.#turned += turns; } }
        this.#load = isHeld ? Math.min(1, load + Math.abs(this.#speed) / TOP * .15) : 0; const amperes = this.power.isOn ? .02 + this.#load * 2.4 : 0, volts = Math.max(1, this.power.volts); if (Math.abs(this.winding.g - amperes / volts) > .002) io.set(this.winding, amperes / volts);
        this.#amperes = amperes;
    }
    #amperes = 0;

    #refresh() {
        const { memory } = this; this.#put(56, packed(Math.round(this.#place))); this.#put(58, packed(Math.round(this.#speed))); this.#put(60, packed(Math.round(this.#load * 1000) * (Math.sign(this.#speed) || 1), 10)); memory[62] = Math.round(this.power.volts * 10); memory[63] = Math.round(25 + this.#load * 30); memory[65] = this.#trouble; memory[66] = Math.abs(this.#speed) > 1 ? 1 : 0; this.#put(67, this.#get(42)); this.#put(69, Math.round(this.#amperes / .0065));
    }
    change() { }
    get speed() { return this.memory[33] === 1 ? this.#speed / COUNT * 60 : 0; }
    get angle() { return this.#place * 360 / COUNT; }
    /** The angle in the middle of its way, where a hobby servo has 90 degrees. */
    get middle() { return 180; }
    get isHeld() { return this.power.isOn && this.memory[40] === 1; }
    frame() { return { angle: this.angle, id: this.memory[5], isHeld: this.power.isOn && this.memory[40] === 1, speed: this.#speed / COUNT * 60 }; }
}

/** The URT-2 adapter: two wires of a board become the one wire of the servos. What the board says does not come back to it. */
export class BusAdapter {
    #isSpeaking = false; #turn = 0;
    constructor(io) {
        this.io = io; this.power = io.power('VCC', 'GND', 2.9); io.resistor('V+', 'VM', .02); io.resistor('RXD', 'VCC', 20000); io.resistor('DATA', 'VCC', 4700);
        this.bus = io.output('DATA', 'VCC', 'GND', null, 100); this.back = io.output('TXD', 'VCC', 'GND');
        watchOver(io, 'RXD', 'GND', 1.5, isHigh => this.#speak(isHigh)); watchOver(io, 'DATA', 'GND', 1.5, isHigh => { if (!this.#isSpeaking) this.back.set(isHigh); });
    }
    start() { this.back.set(true); }
    #speak(isHigh) { if (!this.power.isOn) return; const turn = ++this.#turn; this.#isSpeaking = true; this.bus.set(isHigh); if (isHigh) this.io.after(12 * US, () => { if (turn === this.#turn) { this.bus.set(null); this.io.after(US, () => { if (turn === this.#turn) this.#isSpeaking = false; }); } }); this.count = (this.count ?? 0) + 1; }
    frame() { const isBusy = (this.count ?? 0) > 0; this.count = 0; return { isBusy }; }
}
