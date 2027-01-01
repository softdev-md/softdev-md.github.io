// The elements of a circuit that are not simple resistances: what keeps energy, what switches, what limits. Seconds, volts, amperes.

/** How long a step is when only the moment itself is counted: the energy has no time to change. */
const MOMENT = 1e-12;

/** A capacitor with its inner resistance. The state is its voltage. */
export class Capacitor {
    state = 0; rate = 0;
    constructor(branch, farads, ohms) { this.branch = branch; this.farads = farads; this.ohms = Math.max(1e-3, ohms); }
    /** Prepares the branch for a step of `h` seconds; 0 is the moment itself, Infinity is the end of everything. */
    use(h) { const { branch } = this; branch.g = h === Infinity ? 1e-12 : 1 / (this.ohms + h / this.farads); branch.v = h === Infinity ? 0 : this.state; }
    /** The state after the step. */
    after(h, volts) { const { a, b, g, v } = this.branch, across = volts[a] - volts[b]; return h === Infinity ? across : this.state + g * (across - v) * h / this.farads; }
    /** How exactly the state should be known. */
    tolerance(scale) { return 2e-4 + 5e-4 * Math.max(scale.volts, Math.abs(this.state)); }
}

/** An inductor with the resistance of its winding. The state is its current. */
export class Inductor {
    state = 0;
    constructor(branch, henries, ohms) { this.branch = branch; this.henries = henries; this.ohms = Math.max(1e-4, ohms); }
    use(h) { const { branch } = this, kick = this.henries / (h || MOMENT); branch.g = 1 / (this.ohms + kick); branch.v = -kick * this.state; }
    after(h, volts) { const { a, b, g, v } = this.branch; return g * (volts[a] - volts[b] - v); }
    tolerance(scale) { return 1e-5 + 4e-3 * Math.max(scale.amps, Math.abs(this.state)); }
}

/** Two windings on one core. The states are the two currents. */
export class Transformer {
    /** @param links Two links: from the voltage of each winding to the current of the other one. */
    constructor(first, second, links, { henries, turns, coupling, ohms }) {
        this.links = links; this.parts = [{ branch: first, state: 0 }, { branch: second, state: 0 }]; this.ohms = ohms;
        const other = henries / turns ** 2; this.own = [henries, other]; this.mutual = coupling * Math.sqrt(henries * other);
    }
    use(h) {
        const k = 1 / (h || MOMENT), [one, two] = this.parts, [r1, r2] = this.ohms, a = r1 + this.own[0] * k, d = r2 + this.own[1] * k, b = this.mutual * k, size = a * d - b * b;
        const kicks = [(this.own[0] * one.state + this.mutual * two.state) * k, (this.mutual * one.state + this.own[1] * two.state) * k], inverse = [d / size, a / size], cross = -b / size;
        this.parts.forEach(({ branch }, i) => { branch.g = inverse[i]; branch.v = 0; branch.j = inverse[i] * kicks[i] + cross * kicks[1 - i]; this.links[i].g = cross; this.links[i].v = 0; });
    }
    after(part, volts) { const i = this.parts.indexOf(part), { a, b, g, j } = part.branch, link = this.links[i]; return g * (volts[a] - volts[b]) + j + link.g * (volts[link.c] - volts[link.d]); }
    tolerance(part, scale) { return 1e-5 + 4e-3 * Math.max(scale.amps, Math.abs(part.state)); }
}

/** A winding of a transformer looks like any other store of energy for the solver. */
export class Winding {
    constructor(transformer, index) { this.transformer = transformer; this.part = transformer.parts[index]; this.branch = this.part.branch; this.isFirst = index === 0; }
    get state() { return this.part.state; } set state(value) { this.part.state = value; }
    use(h) { if (this.isFirst) this.transformer.use(h); }
    after(h, volts) { return this.transformer.after(this.part, volts); }
    tolerance(scale) { return this.transformer.tolerance(this.part, scale); }
}

const CUT = 0, ACTIVE = 1, FULL = 2;

/** A bipolar transistor: a diode between the base and the emitter, and a current through the collector that is `gain` times larger, until the transistor is fully open. */
export class Transistor {
    mode = CUT;
    /** @param gate The diode of the base. @param out The branch between the collector and the emitter, in the direction of its current. @param link From the voltage of the base to the current of `out`. */
    constructor(gate, out, link, gain) { Object.assign(this, { gate, out, link }); this.gain = gain; this.#use(CUT); }
    set gain(value) { this.beta = value; this.link.g = this.mode === ACTIVE ? value * this.gate.g : 0; }
    #use(mode) {
        const { out, link, gate } = this; this.mode = mode;
        out.g = mode === FULL ? 1 / .6 : mode === ACTIVE ? 1e-5 : 1e-9; out.v = mode === FULL ? .04 : 0;
        link.g = mode === ACTIVE ? this.beta * gate.g : 0; link.v = gate.v;
    }
    /** Corrects the guess; true when it was right. */
    agree(volts) {
        const { gate, out, mode } = this, base = gate.isOpen ? gate.g * (volts[gate.a] - volts[gate.b] - gate.v) : 0, across = volts[out.a] - volts[out.b];
        let next = mode;
        if (base <= 1e-10) next = CUT;
        else if (mode === FULL) { const through = (across - .04) / .6; if (through > this.beta * base * 1.0001) next = ACTIVE; else if (through < -1e-9) next = CUT; }
        else if (across < .05) { if (mode === ACTIVE) next = FULL; }
        else if (mode === CUT) next = ACTIVE;
        if (next === mode) return true;
        this.#use(next); return false;
    }
}

const OFF = 0, VOLTS = 1, AMPS = 2;

/** A supply that holds its voltage until the current comes to the limit, and then holds the current. It gives a current, but takes none unless `isTwoWay`. */
export class Supply {
    mode = VOLTS;
    /** @param branch From the minus to the plus, as the current goes inside. */
    constructor(branch, { volts, ohms, limit = Infinity, isTwoWay = false }) { this.branch = branch; this.isTwoWay = isTwoWay; this.set({ volts, ohms, limit }); }
    set({ volts = this.volts, ohms = this.ohms, limit = this.limit }) { Object.assign(this, { volts, ohms: Math.max(1e-3, ohms), limit: Math.max(0, limit) }); this.#use(volts > 0 && limit > 0 ? this.mode === OFF ? VOLTS : this.mode : OFF); }
    #use(mode) { const { branch } = this; this.mode = mode; branch.g = mode === VOLTS ? 1 / this.ohms : 1e-9; branch.v = mode === VOLTS ? -this.volts : 0; branch.j = mode === AMPS ? this.limit : 0; }
    agree(volts) {
        const { branch, mode } = this, across = volts[branch.b] - volts[branch.a], current = branch.g * (-across - branch.v) + branch.j;
        let next = mode;
        if (!(this.volts > 0 && this.limit > 0)) next = OFF;
        else if (mode === VOLTS) { if (current > this.limit * 1.000001) next = AMPS; else if (current < -1e-7 && !this.isTwoWay) next = OFF; }
        else if (mode === AMPS) { if (across > this.volts - this.limit * this.ohms + 1e-9) next = VOLTS; }
        else if (across < this.volts - 1e-7) next = VOLTS;
        if (next === mode) return true;
        this.#use(next); return false;
    }
    get isLimited() { return this.mode === AMPS; }
}
