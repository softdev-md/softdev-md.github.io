// The electricity of a circuit: voltages of its nets by the method of nodes. Nets of the supply have a known voltage,
// so the rest falls into small islands that are solved apart, only when something in them has changed.
const LEAK = 1e-10, OFF = 1e-12, DRIVEN = 1e-4;

/** One element between two nets: the current from a to b is g * (Va - Vb - v). A diode conducts only in this direction. */
class Branch {
    constructor(a, b, g, v, isDiode) { Object.assign(this, { a, b, g, v, isDiode, isOpen: !isDiode, current: 0, charge: 0, driven: 0, since: 0, taken: 0, island: null, ia: -1, ib: -1 }); }
}

export class Network {
    #branches = []; #dirty = []; #isSettling = false; #watchers = []; #isBuilt = false;

    /** The voltages of the nets. */
    volts = []; #fixed = [];

    /** Adds a net and returns its number. */
    addNet() { this.volts.push(0); this.#fixed.push(false); this.#watchers.push(null); return this.volts.length - 1; }

    /** Gives a net the voltage of a supply. */
    fix(net, volts) { this.volts[net] = volts; this.#fixed[net] = true; }

    isFixed(net) { return this.#fixed[net]; }

    /** Adds an element: a resistance of 1 / g with a source of v volts in series. */
    branch(a, b, g = 0, v = 0) { const branch = new Branch(a, b, g, v, false); this.#branches.push(branch); return branch; }

    /** Adds a diode with its forward voltage and its resistance when it is open. */
    diode(a, b, forward, resistance) { const branch = new Branch(a, b, 1 / resistance, forward, true); this.#branches.push(branch); return branch; }

    /** Tells about the voltage of a net after every change: (volts, now) => void. */
    watch(net, callback) { (this.#watchers[net] ??= []).push(callback); }

    /** Finds the islands. It is called once, when all elements are added. */
    build() {
        const parent = this.volts.map((_, net) => net), root = net => { while (parent[net] !== net) net = parent[net] = parent[parent[net]]; return net; };
        for (const { a, b } of this.#branches) if (!this.#fixed[a] && !this.#fixed[b]) parent[root(a)] = root(b);
        const islands = new Map();
        const islandOf = net => { const key = root(net); let island = islands.get(key); if (!island) islands.set(key, island = { nets: [], places: new Map(), branches: [], isDirty: false, matrix: null, answer: null, conductance: null }); return island; };
        for (const branch of this.#branches) {
            const free = this.#fixed[branch.a] ? this.#fixed[branch.b] ? -1 : branch.b : branch.a;
            const island = branch.island = free < 0 ? { nets: [], places: new Map(), branches: [], isDirty: false } : islandOf(free);
            const place = net => { if (this.#fixed[net]) return -1; if (!island.places.has(net)) { island.places.set(net, island.nets.length); island.nets.push(net); } return island.places.get(net); };
            branch.ia = place(branch.a); branch.ib = place(branch.b);
            island.branches.push(branch); this.#mark(island);
        }
        for (const island of islands.values()) { const n = island.nets.length; island.matrix = new Float64Array(n * n); island.answer = new Float64Array(n); }
        this.#isBuilt = true;
        return this;
    }

    /** Changes an element; the voltages follow at the next `settle`. */
    set(branch, g, v = branch.v) {
        if (branch.g === g && branch.v === v) return;
        branch.g = g; branch.v = v;
        if (this.#isBuilt) this.#mark(branch.island);
    }

    #mark(island) { if (!island.isDirty) { island.isDirty = true; this.#dirty.push(island); } }

    /** Counts the changed islands and tells the watchers; what they change is counted in the same moment. */
    settle(now) {
        if (this.#isSettling) return;
        this.#isSettling = true;
        for (let turns = 0; this.#dirty.length && turns < 1000; turns++) {
            const island = this.#dirty.shift();
            island.isDirty = false;
            for (const branch of island.branches) this.#count(branch, now);
            const before = island.nets.map(net => this.volts[net]);
            this.#solve(island);
            for (const branch of island.branches) branch.current = this.#currentOf(branch);
            for (let i = 0; i < before.length; i++) {
                const net = island.nets[i], volts = this.volts[net];
                if (Math.abs(volts - before[i]) > 1e-7 && this.#watchers[net]) for (const tell of this.#watchers[net]) tell(volts, now);
            }
        }
        this.#isSettling = false;
    }

    /** The mean current since the last call, and the share of time when the element was under current. */
    take(branch, now) {
        this.#count(branch, now);
        const time = now - branch.taken, result = time > 0 ? { current: branch.charge / time, share: branch.driven / time } : { current: branch.current, share: Math.abs(branch.current) > DRIVEN ? 1 : 0 };
        branch.charge = branch.driven = 0; branch.taken = now;
        return result;
    }

    /** Whether nothing gives the net a voltage, as with a pin that is not connected. */
    isFloating(net) {
        if (this.#fixed[net]) return false;
        let sum = 0;
        for (const branch of this.#branches) if ((branch.a === net || branch.b === net) && branch.isOpen) sum += branch.g;
        return sum < 1e-8;
    }

    #count(branch, now) {
        const time = now - branch.since;
        if (time <= 0) return;
        branch.charge += branch.current * time; if (Math.abs(branch.current) > DRIVEN) branch.driven += time;
        branch.since = now;
    }

    #currentOf(branch) { return branch.isOpen ? branch.g * (this.volts[branch.a] - this.volts[branch.b] - branch.v) : 0; }

    #solve(island) {
        const { branches, nets } = island;
        // A diode is open or closed; the guess is corrected until every diode agrees with its voltage.
        for (let turn = 0; turn < 40; turn++) {
            if (nets.length) this.#eliminate(island);
            let isRight = true;
            for (const branch of branches) if (branch.isDiode) {
                const over = this.volts[branch.a] - this.volts[branch.b] - branch.v, isOpen = branch.isOpen ? over > -1e-9 : over > 1e-9;
                if (isOpen !== branch.isOpen) { branch.isOpen = isOpen; isRight = false; if (turn > 20) break; }
            }
            if (isRight) return;
        }
    }

    #eliminate({ nets, branches, matrix, answer }) {
        const n = nets.length, { volts } = this;
        matrix.fill(0); answer.fill(0);
        for (let i = 0; i < n; i++) matrix[i * n + i] = LEAK;
        for (const { a, b, ia, ib, g, v, isOpen } of branches) {
            const conductance = isOpen ? g : OFF, source = isOpen ? g * v : 0;
            if (ia >= 0) { matrix[ia * n + ia] += conductance; answer[ia] += source; if (ib < 0) answer[ia] += conductance * volts[b]; }
            if (ib >= 0) { matrix[ib * n + ib] += conductance; answer[ib] -= source; if (ia < 0) answer[ib] += conductance * volts[a]; }
            if (ia >= 0 && ib >= 0) { matrix[ia * n + ib] -= conductance; matrix[ib * n + ia] -= conductance; }
        }
        for (let k = 0; k < n - 1; k++) for (let i = k + 1; i < n; i++) {
            const factor = matrix[i * n + k] / matrix[k * n + k];
            if (factor === 0) continue;
            for (let j = k + 1; j < n; j++) matrix[i * n + j] -= factor * matrix[k * n + j];
            answer[i] -= factor * answer[k];
        }
        for (let i = n - 1; i >= 0; i--) {
            let sum = answer[i];
            for (let j = i + 1; j < n; j++) sum -= matrix[i * n + j] * volts[nets[j]];
            volts[nets[i]] = sum / matrix[i * n + i];
        }
    }
}
