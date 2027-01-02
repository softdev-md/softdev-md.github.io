// The electricity of a circuit: voltages of its nets by the method of nodes. Nets of the supply have a known voltage,
// so the rest falls into small islands that are solved apart, only when something in them has changed.
// An island with capacitors, inductors or an alternating voltage also goes forward in time, by steps that follow how fast it changes.
import { Capacitor, Inductor, Supply, Transformer, Transistor, Winding } from './elements.js';

const LEAK = 1e-10, OFF = 1e-12, DRIVEN = 1e-4;
/** The steps of an island in nanoseconds: the shortest one, the first one after a jump, and the longest one. */
const SHORTEST = 1, FIRST = 100, LONGEST = 5e7;
/** The largest part of the voltages of an island that may change in one step, so that those who watch a net see it in time. */
const SHARE = .04;

/** One element between two nets: the current from a to b is g * (Va - Vb - v) + j. A diode conducts only in this direction. */
class Branch {
    constructor(a, b, g, v, isDiode) { Object.assign(this, { a, b, g, v, j: 0, isDiode, isOpen: !isDiode, current: 0, charge: 0, total: 0, driven: 0, since: 0, taken: 0, island: null, ia: -1, ib: -1 }); }
}

/** A current from a to b that another voltage makes: g * (Vc - Vd - v). */
class Link { constructor(a, b, c, d) { Object.assign(this, { a, b, c, d, g: 0, v: 0, ia: -1, ib: -1, ic: -1, id: -1 }); } }

export class Network {
    #branches = []; #links = []; #switches = []; #stores = []; #waves = []; #crossings = []; #dirty = []; #isSettling = false; #watchers = []; #isBuilt = false; #clock; #islands = []; #last = 0;

    /** The voltages of the nets. */
    volts = []; #fixed = [];
    /** Asks for a call at a moment: (at, run) => void. Without it the network goes forward only when it is asked. */
    onDue = null;

    /** @param clock Tells the moment of what happens now, in nanoseconds. */
    constructor(clock = () => this.#last) { this.#clock = clock; }

    /** Adds a net and returns its number. */
    addNet() { this.volts.push(0); this.#fixed.push(false); this.#watchers.push(null); this.#islands.push(null); return this.volts.length - 1; }

    /** Gives a net the voltage of a supply. */
    fix(net, volts) { this.volts[net] = volts; this.#fixed[net] = true; }

    isFixed(net) { return this.#fixed[net]; }

    /** Adds an element: a resistance of 1 / g with a source of v volts in series. */
    branch(a, b, g = 0, v = 0) { const branch = new Branch(a, b, g, v, false); this.#branches.push(branch); return branch; }

    /** Adds a diode with its forward voltage and its resistance when it is open. */
    diode(a, b, forward, resistance) { const branch = new Branch(a, b, 1 / resistance, forward, true); this.#branches.push(branch); return branch; }

    #link(a, b, c, d) { const link = new Link(a, b, c, d); this.#links.push(link); return link; }

    /** Adds a capacitor; it is empty at the start. */
    capacitor(a, b, farads, ohms = .05, volts = 0) { const store = new Capacitor(this.branch(a, b), farads, ohms); store.state = volts; this.#stores.push(store); return store; }

    /** Adds an inductor. A little goes past the winding, as in a real one, so that its current is never torn at once. */
    inductor(a, b, henries, ohms) { const store = new Inductor(this.branch(a, b), henries, ohms); this.#stores.push(store); return store; }

    /** Adds a transformer: `henries` is the inductance of the first winding, `turns` is how many times more turns it has than the second one. */
    transformer(a, b, c, d, options) {
        const transformer = new Transformer(this.branch(a, b), this.branch(c, d), [this.#link(a, b, c, d), this.#link(c, d, a, b)], options);
        this.#stores.push(new Winding(transformer, 0), new Winding(transformer, 1)); return transformer;
    }

    /** Adds a bipolar transistor. */
    transistor(base, collector, emitter, { gain, isPnp = false, forward = .65, ohms = 2 }) {
        const gate = isPnp ? this.diode(emitter, base, forward, ohms) : this.diode(base, emitter, forward, ohms), out = isPnp ? this.branch(emitter, collector) : this.branch(collector, emitter);
        const transistor = new Transistor(gate, out, this.#link(out.a, out.b, gate.a, gate.b), gain); this.#switches.push(transistor); return transistor;
    }

    /** Adds a supply with an inner resistance and a limit of its current: { volts, ohms, limit, isTwoWay }. */
    supply(minus, plus, options) { const supply = new Supply(this.branch(minus, plus), options); this.#switches.push(supply); return supply; }

    /** Adds an alternating voltage between two nets: `shape` gives the volts at a moment in seconds; `period` is how long a step may not be longer than a part of. */
    wave(minus, plus, ohms, shape, period) { const wave = { branch: this.branch(minus, plus, 1 / ohms), shape, period }; this.#waves.push(wave); return wave; }

    /** Tells about the voltage of a net after every change: (volts, now) => void. */
    watch(net, callback) { (this.#watchers[net] ??= []).push(callback); }

    /** The moment when `measure` of the voltages changes its sign is found exactly: a comparator and the input of a logic need it. */
    cross(nets, measure) { this.#crossings.push({ nets, measure }); }

    /** A group of elements without a fixed voltage gets its own zero at the minus of its first source, so that its voltages are the ones a person expects. */
    #ground() {
        const parent = this.volts.map((_, net) => net), root = net => { while (parent[net] !== net) net = parent[net] = parent[parent[net]]; return net; };
        for (const { a, b } of this.#branches) parent[root(a)] = root(b);
        const known = new Set(this.#fixed.flatMap((isFixed, net) => isFixed ? [root(net)] : []));
        const sources = [...this.#switches.filter(item => item instanceof Supply).map(item => item.branch.a), ...this.#waves.map(wave => wave.branch.a), ...this.#stores.filter(store => store instanceof Winding).map(store => store.branch.b)];
        for (const net of sources) if (!known.has(root(net))) { known.add(root(net)); this.fix(net, 0); }
    }

    /** Finds the islands. It is called once, when all elements are added. */
    build() {
        this.#ground();
        const parent = this.volts.map((_, net) => net), root = net => { while (parent[net] !== net) net = parent[net] = parent[parent[net]]; return net; }, isFree = net => !this.#fixed[net];
        const join = nets => { const free = nets.filter(isFree); for (const net of free.slice(1)) parent[root(free[0])] = root(net); };
        for (const { a, b } of this.#branches) join([a, b]);
        for (const { a, b, c, d } of this.#links) join([a, b, c, d]);
        const islands = new Map(), make = () => ({ nets: [], places: new Map(), branches: [], links: [], switches: [], stores: [], waves: [], crossings: [], isDirty: false, isMoving: false, isAwake: false, time: 0, step: FIRST, planned: Infinity, checked: NaN, pause: 0, wait: 1 });
        const islandOf = net => { const key = root(net); let island = islands.get(key); if (!island) islands.set(key, island = make()); return island; };
        const placeIn = (island, net) => { if (this.#fixed[net]) return -1; if (!island.places.has(net)) { island.places.set(net, island.nets.length); island.nets.push(net); this.#islands[net] = island; } return island.places.get(net); };
        for (const branch of this.#branches) {
            const free = isFree(branch.a) ? branch.a : isFree(branch.b) ? branch.b : -1, island = branch.island = free < 0 ? make() : islandOf(free);
            branch.ia = placeIn(island, branch.a); branch.ib = placeIn(island, branch.b);
            island.branches.push(branch); this.#mark(island);
        }
        for (const link of this.#links) {
            const free = [link.a, link.b, link.c, link.d].find(isFree); if (free === undefined) continue;
            const island = islandOf(free); island.links.push(link); for (const end of ['a', 'b', 'c', 'd']) link['i' + end] = placeIn(island, link[end]);
        }
        for (const item of this.#switches) { const { island } = item.branch ?? item.gate; island.switches.push(item); if (item.out && item.out.island !== island && !island.nets.length) item.out.island.switches.push(item); }
        // A capacitor right on a supply is always full and changes nothing.
        for (const store of this.#stores) { const { a, b, island } = store.branch; if (this.#fixed[a] && this.#fixed[b] && store instanceof Capacitor) { store.state = this.volts[a] - this.volts[b]; store.use(0); } else island.stores.push(store); }
        for (const wave of this.#waves) wave.branch.island.waves.push(wave);
        for (const crossing of this.#crossings) for (const island of new Set(crossing.nets.map(net => this.#islands[net]).filter(Boolean))) island.crossings.push(crossing);
        for (const island of new Set(this.#branches.map(branch => branch.island))) {
            const n = island.nets.length; island.answer = new Float64Array(n); if (island.links.length) island.matrix = new Float64Array(n * n); else island.plan = planOf(island);
            island.isMoving = island.isAwake = island.stores.length + island.waves.length > 0;
        }
        this.#isBuilt = true;
        return this;
    }

    /** Changes an element; the voltages follow at the next `settle`. */
    set(branch, g, v = branch.v) {
        if (branch.g === g && branch.v === v) return;
        if (this.#isBuilt) this.#reach(branch.island);
        branch.g = g; branch.v = v;
        if (this.#isBuilt) this.#mark(branch.island);
    }

    /** Changes the values of an element that is not a simple one: `change` does it. */
    alter(element, change) {
        const { island } = element.branch ?? element.gate ?? element.parts[0].branch;
        if (this.#isBuilt) this.#reach(island);
        change(element);
        if (this.#isBuilt) this.#mark(island);
    }

    #mark(island) { if (!island.isDirty) { island.isDirty = true; this.#dirty.push(island); } }

    /** The voltage of a net at this very moment. */
    read(net) { const island = this.#islands[net]; if (island?.isAwake) this.#reach(island); return this.volts[net]; }

    /** Counts the changed islands and tells the watchers; what they change is counted in the same moment. */
    settle(now) {
        this.#last = Math.max(this.#last, now);
        if (this.#isSettling) return;
        this.#isSettling = true;
        for (let turns = 0; this.#dirty.length && turns < 1000; turns++) this.#refresh(this.#dirty.shift(), now);
        this.#isSettling = false;
    }

    /** Counts an island again at the same moment, after something has changed in it. */
    #refresh(island, now) {
        island.isDirty = false;
        if (island.isMoving) { if (!island.isAwake) { island.isAwake = true; island.time = now; } island.step = Math.max(FIRST, island.step / 16); now = island.time; }
        for (const branch of island.branches) this.#count(branch, now);
        const before = island.nets.map(net => this.volts[net]);
        this.#count0(island);
        for (const branch of island.branches) branch.current = this.#currentOf(branch);
        for (const { out, link } of island.switches) if (link) out.current = this.#currentOf(out) + this.#through(link);
        this.#tell(island, before, now); this.#plan(island);
    }

    /** Solves an island for the moment itself. */
    #count0(island) { if (island.isMoving) this.#prepare(island, 0, island.time); this.#solve(island); }

    #tell(island, before, now) {
        for (let i = 0; i < before.length; i++) {
            const net = island.nets[i], volts = this.volts[net];
            if (Math.abs(volts - before[i]) > 1e-7 && this.#watchers[net]) for (const tell of this.#watchers[net]) tell(volts, now);
        }
    }

    #prepare(island, h, time) { for (const store of island.stores) store.use(h / 1e9); for (const { branch, shape } of island.waves) branch.v = -shape(time / 1e9); }

    /** Asks for the next step of a moving island. */
    #plan(island) {
        if (!island.isAwake || !this.onDue) return;
        if (!island.crossings.length) { if (island.planned <= island.time + island.step && island.planned > island.time) return; } else this.#lookAhead(island);
        const at = island.time + island.step;
        island.planned = at;
        this.onDue(at, () => { if (island.planned !== at) return; island.planned = Infinity; this.#reach(island, at); if (island.isAwake) this.#plan(island); });
    }

    /** Brings an island to a moment: the present one, when it is not given. */
    #reach(island, now = this.#clock()) {
        if (!island.isAwake || island.isGoing || island.time >= now) return;
        island.isGoing = true; const isInside = this.#isSettling; this.#isSettling = true;
        while (island.isAwake && now - island.time > 1e-3) {
            this.#step(island, now);
            // The devices have answered to the new voltages.
            for (let turns = 0; island.isDirty && turns < 100; turns++) { this.#dirty.splice(this.#dirty.indexOf(island), 1); this.#refresh(island, island.time); }
        }
        island.time = Math.max(island.time, now); island.isGoing = false; this.#isSettling = isInside;
        if (!isInside) this.settle(now);
    }

    /** Finds how long the next step is when something in the island waits for a level. The step must end right at the crossing: later the clock would already have gone past it, and a chip would answer too late. */
    #lookAhead(island) {
        const { stores, nets, time } = island, states = stores.map(store => store.state), volts = nets.map(net => this.volts[net]);
        island.step = this.#try(island, time + Math.min(LONGEST, island.step)).h; island.checked = time + island.step;
        stores.forEach((store, i) => { store.state = states[i]; }); nets.forEach((net, i) => { this.volts[net] = volts[i]; }); this.#count0(island);
    }

    /** Tries a step of an island, not past `now`, and leaves the voltages of its end. The same way is gone by one step and by two halves: the difference tells how exact it is, and makes it more exact. */
    #try(island, now) {
        const { stores, waves, nets, crossings, time } = island, before = nets.map(net => this.volts[net]), states = stores.map(store => store.state), signs = crossings.map(({ measure }) => measure(this.volts));
        const scale = { volts: Math.max(.5, ...before.map(Math.abs)), amps: Math.max(0, ...stores.map(store => store instanceof Capacitor ? 0 : Math.abs(store.state))) };
        const go = (h, at) => { this.#prepare(island, h, at); this.#solve(island); return stores.map(store => store.after(h / 1e9, this.volts)); }, put = values => stores.forEach((store, i) => { store.state = values[i]; });
        let most = now - time; for (const { period } of waves) most = Math.min(most, period * 1e9 / 64);
        let h = Math.min(most, Math.max(SHORTEST, island.step)), worst = 0, change = 0;
        const run = h => {
            put(states); const whole = go(h, time + h); put(go(h / 2, time + h / 2)); const halves = go(h / 2, time + h);
            worst = 0; stores.forEach((store, i) => { worst = Math.max(worst, Math.abs(whole[i] - halves[i]) / store.tolerance(scale)); });
            put(halves.map((value, i) => 2 * value - whole[i])); this.#prepare(island, 0, time + h); this.#solve(island);
            change = 0; nets.forEach((net, i) => { change = Math.max(change, Math.abs(this.volts[net] - before[i])); }); change /= scale.volts * SHARE;
        };
        for (run(h); h > SHORTEST && (worst > 1 || (change > 1 && h > FIRST)); run(h)) h = Math.max(SHORTEST, h * Math.max(.1, Math.min(.5, .8 / Math.max(Math.sqrt(worst), change))));
        const isCrossed = () => crossings.some(({ measure }, i) => signs[i] !== 0 && measure(this.volts) * signs[i] < 0);
        if (crossings.length && island.checked !== time + h && isCrossed()) {
            let low = 0, high = h;
            for (let i = 0; i < 24 && high - low > Math.max(2, high * 1e-4); i++) { const middle = (low + high) / 2; run(middle); if (isCrossed()) high = middle; else low = middle; }
            run(h = high);
        }
        return { h, worst, change, before };
    }

    /** Makes one step of an island. */
    #step(island, now) {
        const { waves, branches, time } = island, { h, worst, change, before } = this.#try(island, now);
        const ease = Math.min(4, .8 / Math.max(.05, Math.sqrt(worst), change));
        island.step = Math.min(LONGEST, Math.max(SHORTEST, h * Math.max(.2, ease))); island.time = time + h;
        for (const branch of branches) { const old = branch.current; branch.current = this.#currentOf(branch); this.#pass(branch, (old + branch.current) / 2, island.time); }
        for (const { out, link } of island.switches) if (link) out.current += this.#through(link);
        // An island that could not sleep is not asked at every step: one in which a motor runs never does.
        if (!waves.length && worst < .2 && change < .05 && --island.pause <= 0) { this.#rest(island); island.pause = island.isAwake ? island.wait = Math.min(16, island.wait * 2) : island.wait = 1; }
        this.#tell(island, before, island.time);
    }

    /** An island that has come to its end sleeps until something changes. */
    #rest(island) {
        const { stores, nets } = island, states = stores.map(store => store.state), volts = nets.map(net => this.volts[net]), scale = { volts: Math.max(.5, ...volts.map(Math.abs)), amps: 0 };
        this.#prepare(island, Infinity, 0); this.#solve(island);
        const ends = stores.map(store => store.after(Infinity, this.volts)), isOver = stores.every((store, i) => Math.abs(ends[i] - states[i]) < store.tolerance(scale));
        if (isOver) { stores.forEach((store, i) => { store.state = ends[i]; }); island.isAwake = false; island.step = FIRST; }
        this.#prepare(island, 0, island.time); nets.forEach((net, i) => { this.volts[net] = volts[i]; }); this.#solve(island);
        if (!isOver) return;
        for (const branch of island.branches) branch.current = this.#currentOf(branch);
        for (const { out, link } of island.switches) if (link) out.current += this.#through(link);
    }

    /** The mean current since the last call, and the share of time when the element was under current. */
    take(branch, now) {
        if (branch.island?.isAwake) this.#reach(branch.island, now);
        this.#count(branch, now);
        const time = now - branch.taken, result = time > 0 ? { current: branch.charge / time, share: branch.driven / time } : { current: branch.current, share: Math.abs(branch.current) > DRIVEN ? 1 : 0 };
        branch.charge = branch.driven = 0; branch.taken = now;
        return result;
    }

    /** The charge in ampere-nanoseconds that has gone through an element since the start. */
    passed(branch, now) { if (branch.island?.isAwake) this.#reach(branch.island, now); this.#count(branch, now); return branch.total; }

    /** Whether nothing gives the net a voltage, as with a pin that is not connected. */
    isFloating(net) {
        if (this.#fixed[net]) return false;
        let sum = 0;
        for (const branch of this.#islands[net]?.branches ?? []) if ((branch.a === net || branch.b === net) && branch.isOpen) sum += branch.g;
        return sum < 1e-8;
    }

    #count(branch, now) { this.#pass(branch, branch.current, now); }

    #pass(branch, current, now) {
        const time = now - branch.since;
        if (time <= 0) return;
        branch.charge += current * time; branch.total += current * time; if (Math.abs(current) > DRIVEN) branch.driven += time;
        branch.since = now;
    }

    #currentOf(branch) { return branch.isOpen ? branch.g * (this.volts[branch.a] - this.volts[branch.b] - branch.v) + branch.j : 0; }
    #through(link) { return link.g ? link.g * (this.volts[link.c] - this.volts[link.d] - link.v) : 0; }

    #solve(island) {
        const { branches, nets, switches } = island;
        // A diode is open or closed, a transistor is closed, half open or open; the guess is corrected until every one agrees with its voltage.
        for (let turn = 0; turn < 60; turn++) {
            if (nets.length) island.links.length ? this.#pivot(island) : this.#eliminate(island);
            let isRight = true;
            for (const branch of branches) if (branch.isDiode) {
                const over = this.volts[branch.a] - this.volts[branch.b] - branch.v, isOpen = branch.isOpen ? over > -1e-9 : over > 1e-9;
                if (isOpen !== branch.isOpen) { branch.isOpen = isOpen; isRight = false; if (turn > 20) break; }
            }
            for (const item of switches) { if (!isRight && turn > 20) break; if (!item.agree(this.volts)) isRight = false; }
            if (isRight) return;
        }
    }

    #fill({ nets, branches, links, matrix, answer }) {
        const n = nets.length, { volts } = this;
        matrix.fill(0); answer.fill(0);
        for (let i = 0; i < n; i++) matrix[i * n + i] = LEAK;
        for (const { a, b, ia, ib, g, v, j, isOpen } of branches) {
            const conductance = isOpen ? g : OFF, source = isOpen ? g * v - j : 0;
            if (ia >= 0) { matrix[ia * n + ia] += conductance; answer[ia] += source; if (ib < 0) answer[ia] += conductance * volts[b]; }
            if (ib >= 0) { matrix[ib * n + ib] += conductance; answer[ib] -= source; if (ia < 0) answer[ib] += conductance * volts[a]; }
            if (ia >= 0 && ib >= 0) { matrix[ia * n + ib] -= conductance; matrix[ib * n + ia] -= conductance; }
        }
        for (const { c, d, ia, ib, ic, id, g, v } of links) {
            if (!g) continue;
            const known = g * ((ic < 0 ? volts[c] : 0) - (id < 0 ? volts[d] : 0) - v);
            for (const [row, sign] of [[ia, 1], [ib, -1]]) if (row >= 0) { if (ic >= 0) matrix[row * n + ic] += sign * g; if (id >= 0) matrix[row * n + id] -= sign * g; answer[row] -= sign * known; }
        }
    }

    /** Without links the matrix is even, and nearly all of it is empty: only the places of the plan are counted. */
    #eliminate({ nets, branches, answer, plan: { own, shared, places, steps, starts } }) {
        const { volts } = this, n = nets.length; own.fill(LEAK); shared.fill(0); answer.fill(0);
        for (let i = 0; i < branches.length; i++) {
            const branch = branches[i], { ia, ib, isOpen } = branch; if (ia === ib) continue; const conductance = isOpen ? branch.g : OFF, source = isOpen ? branch.g * branch.v - branch.j : 0;
            if (ia >= 0) { own[ia] += conductance; answer[ia] += source; if (ib < 0) answer[ia] += conductance * volts[branch.b]; }
            if (ib >= 0) { own[ib] += conductance; answer[ib] -= source; if (ia < 0) answer[ib] += conductance * volts[branch.a]; else if (ia >= 0) shared[places[i]] -= conductance; }
        }
        for (let at = 0; at < steps.length;) {
            const k = steps[at++], count = steps[at++], first = at, whole = own[k], value = answer[k]; at += count * 2; let pair = at; at += count * (count - 1) / 2;
            for (let a = 0; a < count; a++) {
                const i = steps[first + a * 2], share = shared[steps[first + a * 2 + 1]], factor = share / whole; if (factor === 0) { pair += count - 1 - a; continue; }
                own[i] -= factor * share; answer[i] -= factor * value; for (let b = a + 1; b < count; b++) shared[steps[pair++]] -= factor * shared[steps[first + b * 2 + 1]];
            }
        }
        for (let s = n - 1; s >= 0; s--) { let at = starts[s]; const k = steps[at++], count = steps[at++]; let sum = answer[k]; for (let a = 0; a < count; a++, at += 2) sum -= shared[steps[at + 1]] * volts[nets[steps[at]]]; volts[nets[k]] = sum / own[k]; }
    }

    /** The same with a change of rows: links make the matrix uneven. */
    #pivot(island) {
        const { nets, matrix, answer } = island, n = nets.length, { volts } = this;
        this.#fill(island);
        for (let k = 0; k < n - 1; k++) {
            let best = k; for (let i = k + 1; i < n; i++) if (Math.abs(matrix[i * n + k]) > Math.abs(matrix[best * n + k])) best = i;
            if (best !== k) { for (let j = k; j < n; j++) { const keep = matrix[k * n + j]; matrix[k * n + j] = matrix[best * n + j]; matrix[best * n + j] = keep; } const keep = answer[k]; answer[k] = answer[best]; answer[best] = keep; }
            for (let i = k + 1; i < n; i++) {
                const factor = matrix[i * n + k] / matrix[k * n + k]; if (factor === 0) continue;
                for (let j = k + 1; j < n; j++) matrix[i * n + j] -= factor * matrix[k * n + j];
                answer[i] -= factor * answer[k];
            }
        }
        this.#back(nets, matrix, answer, volts);
    }

    #back(nets, matrix, answer, volts) {
        const n = nets.length;
        for (let i = n - 1; i >= 0; i--) {
            let sum = answer[i];
            for (let j = i + 1; j < n; j++) sum -= matrix[i * n + j] * volts[nets[j]];
            volts[nets[i]] = sum / matrix[i * n + i];
        }
    }
}

/**
 * The order in which the nets of an island are taken out of its equations: first those with the fewest neighbours, so that few new places of the matrix fill up.
 * A step is a net, the number of its neighbours, the pairs of a neighbour and the place that they share, and the places of every two neighbours.
 */
function planOf({ nets, branches }) {
    const n = nets.length, near = nets.map(() => new Map()), steps = [], starts = []; let count = 0;
    const placeOf = (a, b) => { let place = near[a].get(b); if (place === undefined) { place = count++; near[a].set(b, place); near[b].set(a, place); } return place; };
    const places = Int32Array.from(branches, ({ ia, ib }) => ia >= 0 && ib >= 0 && ia !== ib ? placeOf(ia, ib) : -1), left = new Set(nets.keys());
    while (left.size) {
        let next = -1; for (const net of left) if (next < 0 || near[net].size < near[next].size) next = net; left.delete(next); starts.push(steps.length);
        const around = [...near[next]]; steps.push(next, around.length, ...around.flat()); for (let a = 0; a < around.length; a++) { near[around[a][0]].delete(next); for (let b = a + 1; b < around.length; b++) steps.push(placeOf(around[a][0], around[b][0])); }
    }
    return { own: new Float64Array(n), shared: new Float64Array(count + 1), places, steps: Int32Array.from(steps), starts };
}
