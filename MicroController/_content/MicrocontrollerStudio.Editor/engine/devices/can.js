// The transceiver of a CAN bus: two wires of a board become the two wires of the bus.
const REST = 2.3, BIAS = 1 / 15000;

/** What every node puts on the wires: the middle voltage at rest, and a resistor of 120 ohms when it stands at an end of the bus. */
export class CanEnd {
    constructor(io, [high, low] = ['CANH', 'CANL'], isOn = () => true, ground = 'GND') {
        Object.assign(this, { io, isOn }); this.nets = [io.net(high), io.net(low)]; this.sides = [high, low].map(pin => io.branch(pin, ground)); io.resistor(high, low, 40000); this.end = io.branch(high, low); this.change();
    }
    change() { this.io.set(this.end, this.io.properties.hasEnd ? 1 / 120 : 0); }
    /** The supply trembles all the time, and only its coming and going matters. */
    rest() { const isOn = this.isOn(); if (isOn === this.wasOn) return; this.wasOn = isOn; for (const side of this.sides) this.io.set(side, isOn ? BIAS : 0, isOn ? REST : 0); }
    get place() { const [high, low] = this.nets; return { key: `${high} ${low}`, high, low, sends: null, hears: null }; }
}

/** The SN65HVD230 on its board. A board with a CAN controller finds it by the wires of CTX and CRX. */
export class CanTransceiver {
    constructor(io) {
        this.io = io; this.power = io.power('3V3', 'GND', 2.9, 3.7); io.resistor('CTX', '3V3', 50000); this.output = io.output('CRX', '3V3', 'GND');
        this.bus = new CanEnd(io, undefined, () => this.power.isOn); this.sends = io.net('CTX'); this.hears = io.net('CRX'); io.simulation.transceivers.push(this); io.watch('3V3', () => this.start());
    }
    start() { this.bus.rest(); this.output.set(true); }
    get isReady() { return this.power.isOn; }
    get place() { return { ...this.bus.place, sends: this.sends, hears: this.hears }; }
    change() { this.bus.change(); }
    /** The boards tell when a frame goes through. */
    pass() { this.count = (this.count ?? 0) + 1; }
    frame() { const isBusy = (this.count ?? 0) > 0; this.count = 0; return { isBusy }; }
}
