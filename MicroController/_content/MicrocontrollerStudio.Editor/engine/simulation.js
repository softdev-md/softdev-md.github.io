// One run of a circuit: the clock, the electricity, the processors and the devices around them. All time is in nanoseconds.
import { CanNode, CanWires } from './can.js';
import { devices } from './devices/index.js';
import { INSTRUCTION } from './esp32/chip.js';
import { EventQueue } from './events.js';
import { World } from './field/world.js';
import { Internet } from './internet/internet.js';
import { Network } from './network.js';
import { Oil } from './oil/oil.js';
import { Air } from './radio/air.js';
import { Phone } from './radio/phone.js';
import { robotOf } from './walker/walker.js';

/**
 * Several processors go forward by turns, so that they can talk to each other: short ones when a pin of one is wired to a pin of another, longer ones when they meet only on a bus.
 * A busy chip may stay behind by APART, so that the small steps of the circuit do not wake it each time, and one whose pins have been quiet by LAG; what comes to it keeps its moment, and only its first own word may be late by so much.
 */
const TURN = 2000, APART = 20e3, LAG = 200e3;
/** How many numbers a trace gathers between two frames: about 15 ms of an SPI at 8 MHz. */
const TRACE_LIMIT = 300000;

/** The changes of the voltage of a net since the last frame, for the analyser: moments and volts in turns. */
class Record {
    points = []; isOn = true; #last = NaN; #end = 0;
    constructor(net) { this.net = net; }
    add(time, volts) { if (volts === this.#last || this.points.length >= TRACE_LIMIT) return; this.#last = volts; this.#end = Math.max(this.#end, time); this.points.push(this.#end, volts); }
    take() { const points = Float64Array.from(this.points); this.points = []; return points; }
}

/** What a device sees of its circuit. Pins are given by their names. */
class Terminal {
    #nets = new Map();

    constructor(simulation, part) { this.simulation = simulation; this.part = part; this.properties = part.properties; this.firmware = part.firmware ?? null; this.powers = []; this.branches = []; }

    get now() { return this.simulation.now; }
    /** The field, when this part is on the robot. */
    get world() { const { world } = this.simulation; return world?.has(this.part.id) ? world : null; }
    /** The walking robot, when this part is the sensor in its body or the port of its motors. */
    get walker() { const { walker } = this.simulation; return walker?.has(this.part.id) ? walker : null; }
    net(pin) { let net = this.#nets.get(pin); if (net === undefined) this.#nets.set(pin, net = this.simulation.netOf(this.part.id, pin)); return net; }
    hasPin(pin) { return this.part.pins.includes(pin); }
    isWired(pin) { return this.simulation.isWired(this.part.id, pin); }
    volts(pin) { return this.simulation.network.read(this.net(pin)); }
    isFloating(pin) { return this.simulation.network.isFloating(this.net(pin)); }

    /** Remembers which pins an element is between, so that the currents of the wires can be shown. */
    #keep(element, ...branches) { for (const [branch, a, b] of branches) this.branches.push({ branch, a, b }); return element; }
    branch(a, b) { return this.resistor(a, b, Infinity); }
    resistor(a, b, ohms) { const branch = this.simulation.network.branch(this.net(a), this.net(b), 1 / ohms); return this.#keep(branch, [branch, a, b]); }
    diode(a, b, volts, ohms) { const diode = this.simulation.network.diode(this.net(a), this.net(b), volts, ohms); return this.#keep(diode, [diode, a, b]); }
    capacitor(a, b, farads, ohms, volts) { const item = this.simulation.network.capacitor(this.net(a), this.net(b), farads, ohms, volts); return this.#keep(item, [item.branch, a, b]); }
    inductor(a, b, henries, ohms) { const item = this.simulation.network.inductor(this.net(a), this.net(b), henries, ohms); return this.#keep(item, [item.branch, a, b]); }
    transformer(a, b, c, d, options) { const item = this.simulation.network.transformer(this.net(a), this.net(b), this.net(c), this.net(d), options); return this.#keep(item, [item.parts[0].branch, a, b], [item.parts[1].branch, c, d]); }
    transistor(base, collector, emitter, options) {
        const item = this.simulation.network.transistor(this.net(base), this.net(collector), this.net(emitter), options);
        return this.#keep(item, ...(options.isPnp ? [[item.gate, emitter, base], [item.out, emitter, collector]] : [[item.gate, base, emitter], [item.out, collector, emitter]]));
    }
    supply(minus, plus, options) { const item = this.simulation.network.supply(this.net(minus), this.net(plus), options); return this.#keep(item, [item.branch, minus, plus]); }
    wave(minus, plus, ohms, shape, period) { const item = this.simulation.network.wave(this.net(minus), this.net(plus), ohms, shape, period); return this.#keep(item, [item.branch, minus, plus]); }
    /** Changes an element that is more than a resistance. */
    alter(element, change) { this.simulation.network.alter(element, change); this.simulation.settle(); }
    /** The moment when this measure of the voltages passes zero is found exactly; `pins` are what it reads through `volts`. */
    cross(pins, measure) { const nets = pins.map(pin => this.net(pin)); this.simulation.network.cross(nets, volts => measure(...nets.map(net => volts[net]))); }
    set(branch, conductance, volts) { this.simulation.network.set(branch, conductance, volts); this.simulation.settle(); }
    take(branch) { return this.simulation.network.take(branch, this.now); }

    watch(pin, callback) { this.simulation.network.watch(this.net(pin), callback); }

    /** Tells about the logic level of an input: high above `share` of the supply, low below 0.3 of it. */
    watchLevel(pin, vcc, ground, callback, share = 0.6) {
        let isHigh = false;
        for (const part of [share, 0.3]) this.cross([pin, vcc, ground], (volts, supply, base) => volts - base - (supply - base) * part);
        this.watch(pin, () => {
            const base = this.volts(ground), supply = this.volts(vcc) - base, volts = this.volts(pin) - base, next = volts > supply * share ? true : volts < supply * 0.3 ? false : isHigh;
            if (next !== isHigh && supply > 1) callback(isHigh = next);
        });
    }

    /** The supply of the device; it works from `least` volts and is broken above `most`. */
    power(vcc, ground, least = 3, most = 6) {
        const { network } = this.simulation, high = this.net(vcc), low = this.net(ground), power = { get volts() { return network.read(high) - network.read(low); }, get isOn() { return this.volts >= least; }, most };
        this.powers.push(power);
        return power;
    }

    /** A logic output: `set(true)`, `set(false)`, or `set(null)` to let the wire go. */
    output(pin, vcc, ground, volts = null, ohms = 50) {
        const branch = this.branch(pin, ground);
        return { branch, set: level => { const supply = this.volts(vcc) - this.volts(ground); this.set(branch, level === null || supply < 2 ? 0 : 1 / ohms, level ? volts ?? supply : 0); } };
    }

    after(time, run) { this.simulation.plan(this.now + time, run); }
    every(time, run) { const step = at => { run(); this.simulation.plan(at + time, step); }; this.simulation.plan(time, step); }

    onBus(device) { this.simulation.busDevices.push({ device, data: this.net('SDA'), clock: this.net('SCL') }); }
    onSpi(device, { select, clock, data, answer }) { this.simulation.spiDevices.push({ device, select: this.net(select), clock: this.net(clock), data: this.net(data), answer: this.net(answer) }); }
    /** The devices of the SPI on these pins of a board; `hears` and `answers` tell which of their data wires are there. */
    spiNeighbours(clock, data, answer) { return this.simulation.spiDevices.filter(item => item.clock === clock && !item.device.isChained).map(item => ({ device: item.device, select: item.select, hears: item.data === data, answers: item.answer === answer })); }
    busNeighbours(data, clock) { return this.simulation.busDevices.filter(item => item.data === this.net(data) && item.clock === this.net(clock)).map(item => item.device); }

    /** The hoses of the machine, see `Oil`. */
    get oil() { return this.simulation.oil; }

    /** A node of the CAN bus, see `CanNode`; the owner has { bit, place(), tell(event, frame) }. */
    canNode(owner) { owner.part = this.part.id; return new CanNode(this.simulation.can, owner); }

    serial(byte) { this.simulation.write(this.part.id, byte); }
    warn(code, values = {}) { this.simulation.warn(code, this.part.id, values); }
    noise() { return this.simulation.noise(); }
}

export class Simulation {
    #time = 0; #active = null; #queue = new EventQueue(); #nets = new Map(); #wired = new Set(); #told = new Set(); #seed = 12345; #traces = new Map(); #probed = new Map(); #isStarted = false; #frameTime = 0; #sources = []; #passed = new Map();

    #areApart = null; #halted = []; halted = null; network = new Network(() => this.now); internet = new Internet(() => this.#time); air = new Air((time, run) => this.plan(this.now + time, run)); phone = new Phone(this.air, () => this.#time); can = new CanWires(this); oil = new Oil(this); transceivers = []; busDevices = []; spiDevices = []; items = []; boards = [];
    /** What has come from the serial ports and the warnings since the last frame. */
    serial = new Map(); warnings = []; words = []; #callers = new Map();

    /** @param circuit { parts: [{ id, type, properties, pins, firmware }], nets: [['part.pin', …], …], field } The firmware is an array of bytes; the field is what World takes, or null. */
    constructor({ parts, nets, field = null, walker = null }) {
        this.world = field && new World(field, this); this.walker = walker && robotOf(walker, parts);
        const holes = new Set(parts.filter(part => part.type.startsWith('breadboard') || part.type.includes('-shield')).map(part => part.id)), isHole = pin => holes.has(pin.slice(0, pin.indexOf('.')));
        for (const pins of nets) { const net = this.network.addNet(), isWired = pins.length > 1 && (!holes.size || pins.filter(pin => !isHole(pin)).length > 1); for (const pin of pins) { this.#nets.set(pin, net); if (isWired) this.#wired.add(pin); } }
        this.routers = parts.filter(part => part.type === 'wifi-router').map(({ properties }) => ({ name: properties.network?.trim() ?? '', password: properties.password ?? '' })).filter(({ name }) => name);
        const supplies = this.#supply(parts);
        for (const part of parts) {
            const Device = devices[part.type];
            if (!Device) throw new Error(`There is no device for ${part.type}.`);
            const io = new Terminal(this, part), item = { id: part.id, part, io, device: new Device(io) };
            this.items.push(item);
            if (item.device.chip) this.boards.push(item.device);
        }
        for (const id of supplies) this.warn('shortCircuit', id);
        this.network.onDue = (at, run) => this.plan(at, run);
        this.network.build().settle(0);
        for (const { device } of this.items) device.start?.();
        this.oil.start(); this.world?.start(); if (this.walker) this.#walk();
        this.network.settle(0);
        this.#isStarted = true;
    }

    /** The mechanics of the walking robot goes beside the circuit by its own steps. */
    #walk() {
        const { walker } = this, devices = new Map(this.items.map(({ id, device }) => [id, device])), deviceOf = id => devices.get(id) ?? null, angleOf = id => { const servo = deviceOf(id); return servo?.isHeld ? servo.angle : null; };
        const step = at => { walker.go(angleOf, deviceOf); this.plan(at + walker.step, step); }; this.plan(walker.step, step);
    }
    dispose() { this.walker?.dispose(); this.walker = null; }

    /** The moment of what happens now. */
    get now() { return this.#active ? Math.max(this.#time, this.#active.chip.time) : this.#time; }
    get time() { return this.#time; }

    netOf(id, pin) { const key = `${id}.${pin}`; let net = this.#nets.get(key); if (net === undefined) this.#nets.set(key, net = this.network.addNet()); return net; }
    isWired(id, pin) { return this.#wired.has(`${id}.${pin}`); }

    settle() { if (this.#isStarted) this.network.settle(this.now); }

    /** Gives known voltages to the nets of the supplies. Returns the parts whose supplies are shorted. */
    #supply(parts) {
        const sources = [], broken = new Set(), { network } = this;
        for (const { id, type, supply, properties } of parts) {
            if (supply) { const ground = this.netOf(id, supply.ground); network.fix(ground, 0); for (const [pin, volts] of Object.entries(supply.outputs)) sources.push({ id, plus: this.netOf(id, pin), minus: ground, volts, pins: [`${id}.${pin}`, `${id}.${supply.ground}`] }); }
            if (type === 'battery') sources.push({ id, plus: this.netOf(id, '+'), minus: this.netOf(id, '-'), volts: properties.voltage, pins: [`${id}.+`, `${id}.-`] });
        }
        this.#sources = sources;
        for (let left = sources; left.length;) {
            const rest = [];
            for (const source of left) {
                const { plus, minus, volts, id } = source;
                if (plus === minus) broken.add(id);
                else if (network.isFixed(minus) && network.isFixed(plus)) { if (Math.abs(network.volts[plus] - network.volts[minus] - volts) > 0.4) broken.add(id); }
                else if (network.isFixed(minus)) network.fix(plus, network.volts[minus] + volts);
                else if (network.isFixed(plus)) network.fix(minus, network.volts[plus] - volts);
                else rest.push(source);
            }
            // A group of parts without a common ground gets its own zero.
            if (rest.length === left.length) network.fix(rest[0].minus, 0);
            left = rest;
        }
        return broken;
    }

    every(time, run) { const step = at => { run(); this.plan(at + time, step); }; this.plan(time, step); }
    plan(at, run) { this.#queue.add(at, run); this.#active?.chip.stopBefore(at); }

    /** Whether the circuit has processors that can do less in the same time. */
    get canYield() { return this.boards.some(board => board.isRunning && board.chip.setPace); }
    /** Lets these processors work as if their frequency were a share of the real one. The time of the circuit, the timers and the pins stay exact. */
    set frequency(share) { for (const board of this.boards) board.chip?.setPace?.(Math.round(INSTRUCTION / share)); }

    /** Goes forward to a moment, or to a place where a board should stop: `halted` is its part then. */
    run(until) {
        // Two boards may stop at the same moment: the second one is told after the first has gone on.
        const { boards, network } = this, areApart = boards.length > 1 && (this.#areApart ??= this.#lookApart()); this.halted = this.#halted.shift() ?? null;
        while (this.#time < until && this.halted === null) {
            let end = Math.min(until, Math.max(this.#time, this.#queue.next));
            if (boards.length > 1) end = Math.min(end, this.#time + (!areApart ? TURN : boards.filter(({ chip, isRunning }) => isRunning && chip.liveUntil > this.#time).length > 1 ? APART : LAG));
            let reached = end;
            for (const board of boards) {
                if (!board.isRunning || areApart && end < until && end - board.chip.time < (board.chip.liveUntil < this.#time ? LAG : APART)) continue;
                const { halt } = board.chip; this.#active = board; board.chip.run(end); this.#active = null;
                if (board.chip.halt && board.chip.halt !== halt) this.#halted.push(board.io.part.id);
                // The time of the chip is counted in cycles, so it may miss the end by a rounding error.
                if (boards.length === 1 && board.isRunning && end - board.chip.time > 0.5) reached = board.chip.time;
            }
            this.#time = Math.max(this.#time, Math.min(reached, this.#queue.next));
            this.#queue.run(this.#time);
            network.settle(this.#time);
            this.halted = this.#halted.shift() ?? null;
        }
    }

    /** Whether no wire goes from one processor to another. */
    #lookApart() { const seen = new Map(); for (const board of this.boards) { if (!board.chip.canLag) return false; for (const pin of board.io.part.pins) if (/^\d+$/.test(pin) && this.isWired(board.io.part.id, pin)) { const net = this.netOf(board.io.part.id, pin); if ((seen.get(net) ?? board) !== board) return false; seen.set(net, board); } } return true; }

    /** A hand on a part: a button is pressed, a board is reset. */
    input(id, name, value) { this.#find(id)?.device.input?.(name, value); this.settle(); }

    /** The field has changed while the robot is on it, or a hand has moved the robot. */
    useField(field) { this.world?.use(field); this.settle(); }
    placeRobot(pose) { this.world?.place(pose); this.settle(); }
    placeThing(index, pose) { this.world?.placeThing(index, pose); this.settle(); }

    moveWalker(action, [x, y]) { if (action === 'push') this.walker?.kick(x, y); else this.walker?.place(); }

    /** A live property has changed. */
    change(id, name, value) { const item = this.#find(id); if (!item) return; item.part.properties[name] = value; item.device.change?.(name); this.settle(); }

    send(id, bytes) { this.#find(id)?.device.receive?.(bytes); }

    /** A connection from the page to a server on a board; `words` gathers what the boards answer: [line, bytes or null when it is over]. */
    connect(id, line, port, isOwn = false) { const board = this.#find(id)?.device; if (board?.connect) { board.connect(line, port, isOwn); this.#callers.set(line, board); } else this.say(line, null); }
    transmit(line, bytes) { this.#callers.get(line)?.transmit(line, bytes); }
    hangUp(line) { this.#callers.get(line)?.hangUp(line); this.#callers.delete(line); }
    say(line, bytes) { this.words.push([line, bytes]); if (!bytes) this.#callers.delete(line); }
    /** Carries the bytes of all the connections and returns what the boards have said. */
    exchange() { for (const board of this.boards) board.exchange?.(); return this.words.splice(0); }

    /** The files that are on a memory card now: [{ name, bytes }]. */
    files(id) { return this.#find(id)?.device.files ?? []; }

    details(id) { return this.#find(id)?.device.details ?? null; }

    #find(id) { return this.items.find(item => item.id === id); }

    write(id, byte) { let bytes = this.serial.get(id); if (!bytes) this.serial.set(id, bytes = []); bytes.push(byte); }

    /** Tells about a trouble once in a run. */
    warn(code, part, values = {}) { const key = `${code}.${part}.${values.pin ?? ''}`; if (this.#told.has(key)) return; this.#told.add(key); this.warnings.push({ code, part, values, time: this.#time }); }

    noise() { this.#seed = Math.imul(this.#seed, 1103515245) + 12345 & 0x7fffffff; return this.#seed / 0x7fffffff; }

    /** Records the voltages of these pins: 'part.pin'. */
    probe(pins) {
        const wanted = new Set(pins);
        for (const [pin, trace] of this.#traces) { const isOn = wanted.has(pin); trace.isOn = isOn; if (isOn) trace.add(this.#time, this.network.volts[trace.net] ?? 0); }
        for (const pin of wanted) {
            if (this.#traces.has(pin)) continue;
            const place = pin.lastIndexOf('.'), id = this.items.filter(item => pin.startsWith(`${item.id}.`)).map(item => item.id).sort((a, b) => b.length - a.length)[0];
            if (!id || place < 0) continue;
            const name = pin.slice(id.length + 1), net = this.netOf(id, name);
            const trace = new Record(net); trace.add(this.#time, this.network.volts[net] ?? 0);
            this.#traces.set(pin, trace);
            this.network.watch(net, (volts, now) => { if (trace.isOn) trace.add(now, volts); });
        }
        this.#probed = Map.groupBy([...this.#traces.values()].filter(trace => trace.isOn), trace => trace.net);
    }

    /** Whether an analyser looks at a net. */
    isProbed(net) { return this.#probed.has(net); }
    /** Draws what the serial interfaces do on their wires: the points of every net. The devices do not feel it, they have taken the bytes already. */
    draw(lines) {
        const pairs = [...lines].flatMap(([net, points]) => (this.#probed.get(net) ?? []).map(trace => [trace, points]));
        // The wires of a byte are drawn together or not at all: clocks without data would make a false byte.
        if (pairs.some(([trace, points]) => trace.points.length + points.length > TRACE_LIMIT)) return;
        for (const [trace, points] of pairs) for (let i = 0; i < points.length; i += 2) trace.add(points[i], points[i + 1]);
    }

    /** Which parts of the I²C the probed pins lead to: { pin: { address: part } }. */
    get #addresses() {
        const found = {};
        for (const [pin, { net, isOn }] of this.#traces) for (const { device, data } of this.busDevices) if (isOn && data === net && device.isReady) (found[pin] ??= {})[device.address] = device.io.part.id;
        return found;
    }

    /** The mean current since the last frame out of the nets into every pin, in amperes; what is under a microampere is left out. */
    #currents(time) {
        const pins = {}, sums = new Map(), add = (pin, net, current) => { pins[pin] = (pins[pin] ?? 0) + current; sums.set(net, (sums.get(net) ?? 0) + current); };
        for (const { id, io } of this.items) for (const { branch, a, b } of io.branches) {
            const total = this.network.passed(branch, this.#time), before = this.#passed.get(branch) ?? 0; this.#passed.set(branch, total);
            const current = time > 0 ? (total - before) / time : branch.current; if (Math.abs(current) > 1e-9) { add(`${id}.${a}`, branch.a, current); add(`${id}.${b}`, branch.b, -current); }
        }
        // A battery gives what the parts take from its net, and takes it back at its minus. The highest one goes first: the next ones carry its current, too.
        for (const source of this.#sources.toSorted((x, y) => this.network.volts[y.plus] - this.network.volts[x.plus])) {
            if (source.plus === source.minus) continue;
            const given = (sums.get(source.plus) ?? 0) / (this.#sources.filter(item => item.plus === source.plus && !item.isCounted).length || 1); source.isCounted = true;
            add(source.pins[0], source.plus, -given); add(source.pins[1], source.minus, given);
        }
        for (const source of this.#sources) source.isCounted = false;
        for (const pin of Object.keys(pins)) if (Math.abs(pins[pin]) < 1e-6) delete pins[pin];
        return pins;
    }

    /** What has happened since the last frame, ready to be sent to the page. */
    frame() {
        const seconds = (this.#time - this.#frameTime) / 1e9, parts = {}, volts = {}, traces = {}, currents = this.#currents(this.#time - this.#frameTime);
        this.#frameTime = this.#time;
        for (const { id, io, device } of this.items) {
            const state = device.frame?.(seconds) ?? {};
            if (io.powers.length) { state.isPowered = io.powers.every(power => power.isOn); const over = io.powers.find(power => power.volts > power.most); if (over) this.warn('overVoltage', id, { value: Math.round(over.volts * 10) / 10 }); }
            parts[id] = state;
        }
        for (const [pin, net] of this.#nets) volts[pin] = this.network.volts[net];
        for (const [pin, trace] of this.#traces) if (trace.isOn) traces[pin] = trace.take();
        if (this.oil.isHere) this.oil.show(volts, currents);
        const serial = [...this.serial].map(([id, bytes]) => ({ id, bytes: Uint8Array.from(bytes) })), { warnings } = this;
        this.serial.clear(); this.warnings = [];
        return { time: this.#time, parts, volts, currents, traces, addresses: this.#addresses, serial, warnings, calls: this.internet.take(), radio: this.phone.view(), field: this.world?.frame() ?? null, walker: this.walker?.frame(parts) ?? null };
    }
}
