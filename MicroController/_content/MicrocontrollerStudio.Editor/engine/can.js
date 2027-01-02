// The CAN bus: the nodes that hang on the same two wires, who of them may speak, and who has heard it. A frame goes as a whole; its bits are only drawn for the analyser.
import { drawCan } from './wires.js';

/** What a pair of wires has by itself and what every node adds, in farads. Without resistors at the ends it holds the level of the last bit for too long. */
const CABLE = 150e-12, NODE = 100e-12;
/** A transmitter gives three volts through so many ohms; less than the least volts is not taken for a bit. */
const DRIVE = 3, INNER = 30, LEAST = .9;
/** The silence between the frames, the flag of an error with its end, and the longer silence of a node with many errors, in bits. */
const PAUSE = 3, FLAG = 14, REST = 8, RECOVERY = 128 * 11, EARLY = 20;
const CHECK = 5e7, PATIENCE = 200;

/** Who wins when several nodes begin together: the one with the lower number. */
const rankOf = ({ id, isLong, isRemote }) => isLong ? Math.floor(id / 2 ** 18) * 2 ** 21 + 3 * 2 ** 19 + id % 2 ** 18 * 2 + (isRemote ? 1 : 0) : id * 2 ** 21 + (isRemote ? 2 ** 20 : 0);
const isSame = (a, b) => a.length === b.length && a.data.every((byte, i) => byte === b.data[i]);

const warn = (simulation, code, node, values) => simulation.warn(code, node.owner.part, values);

/** The bits of a frame as they go over the wires, with those that are put in after five equal ones. `ack` is the place of the bit with which the others answer. */
export function bitsOf({ id, isLong = false, isRemote = false, length, data }) {
    const raw = [0], put = (value, count) => { for (let i = count - 1; i >= 0; i--) raw.push(Math.floor(value / 2 ** i) % 2); };
    if (isLong) { put(Math.floor(id / 2 ** 18), 11); raw.push(1, 1); put(id % 2 ** 18, 18); raw.push(isRemote ? 1 : 0, 0, 0); } else { put(id, 11); raw.push(isRemote ? 1 : 0, 0, 0); }
    put(length, 4); if (!isRemote) for (const byte of data) put(byte, 8);
    let sum = 0; for (const bit of raw) { const isOdd = bit ^ sum >> 14 & 1; sum = sum << 1 & 0x7fff; if (isOdd) sum ^= 0x4599; } put(sum, 15);
    const bits = []; let last = -1, count = 0; for (const bit of raw) { bits.push(bit); count = bit === last ? count + 1 : 1; last = bit; if (count === 5) { last = 1 - bit; bits.push(last); count = 1; } }
    const ack = bits.length + 1; bits.push(1, 1, 1, 1, 1, 1, 1, 1, 1, 1); return { bits, ack };
}

/** A node of the bus. Its owner says where it is and hears what happens. */
export class CanNode {
    /** 0 it is not on the bus, 1 it takes part, 2 it only listens. */
    mode = 0; frame = null; options = null; ready = 0; faults = 0; silence = 0;

    /**
     * @param owner { part, bit, place(), tell(event, frame) }: a bit in nanoseconds; the place is { key, high, low, sends, hears } with the nets, or null when there is no way to the bus.
     * The events are 'received', 'sent', 'lost', 'unanswered', 'bitError', 'receiveError', 'aborted', 'recovered' and, for a node that only listens, 'noise': a frame that has failed.
     */
    constructor(wires, owner) { this.wires = wires; this.owner = owner; }
    get isPassive() { return this.faults > 127; }

    join(isListening = false) { this.mode = isListening ? 2 : 1; this.wires.nodes.add(this); }
    leave() { this.mode = 0; this.frame = null; this.faults = 0; this.wires.nodes.delete(this); }

    /** @param options { isOwn: it hears itself, too; isAlone: nobody has to answer; isOnce: it is not repeated } */
    send(frame, options = {}) { if (this.mode !== 1) return; this.frame = frame; this.options = options; this.wires.request(this); }
    /** Takes back a frame that has not begun. */
    abort() { if (!this.frame) return; if (this.wires.isSpeaking(this)) this.options = { ...this.options, isOnce: true }; else { this.frame = null; this.owner.tell('aborted'); } }
    /** A node that has gone off after many errors comes back when the bus has been quiet. */
    recover() { this.wires.after(RECOVERY * this.owner.bit, () => this.owner.tell('recovered')); }
}

export class CanWires {
    nodes = new Set(); #buses = new Map();
    constructor(simulation) { this.simulation = simulation; }

    after(time, run) { this.simulation.plan(this.simulation.now + time, run); }
    #busOf(key) { let bus = this.#buses.get(key); if (!bus) this.#buses.set(key, bus = { free: 0, planned: Infinity, speaker: null, checked: -Infinity, isGood: true }); return bus; }
    isSpeaking(node) { return [...this.#buses.values()].some(bus => bus.speaker === node); }

    request(node) {
        const { simulation } = this, place = node.owner.place(), bus = this.#busOf(place?.key ?? node.owner.part), at = Math.max(simulation.now, bus.free, node.ready);
        if (bus.speaker || bus.planned <= at) return; bus.planned = at; simulation.plan(at, () => { if (bus.planned === at) { bus.planned = Infinity; this.#begin(bus, place?.key ?? node.owner.part); } });
    }

    #begin(bus, key) {
        if (bus.speaker) return;
        const { simulation: { now } } = this, all = [...this.nodes].map(node => ({ node, place: node.owner.place() })).filter(({ node, place }) => (place?.key ?? node.owner.part) === key);
        const waiting = all.filter(({ node }) => node.frame && node.ready <= now).sort((a, b) => rankOf(a.node.frame) - rankOf(b.node.frame)), first = waiting[0];
        if (!first) { for (const { node } of all) if (node.frame) { this.request(node); break; } return; }
        const { node: speaker, place } = first, { frame, options } = speaker, { bit } = speaker.owner, others = all.filter(({ node }) => node !== speaker), same = others.filter(({ node }) => Math.abs(node.owner.bit / bit - 1) < .015), strange = others.filter(item => !same.includes(item));
        // Two nodes that speak with one number cannot hear who has won, and they spoil the data of each other.
        const twins = waiting.slice(1).filter(({ node }) => same.some(item => item.node === node) && rankOf(node.frame) === rankOf(frame) && !isSame(node.frame, frame)), noise = strange.filter(({ node }) => node.mode === 1 && !node.isPassive);
        for (const { node } of waiting.slice(1)) if (same.some(item => item.node === node) && !twins.some(item => item.node === node)) node.owner.tell('lost');
        const isWired = place !== null && this.#check(bus, place, bit, all.length, speaker), isHeard = options.isAlone || same.some(({ node }) => node.mode === 1);
        const fault = !isWired || twins.length ? 'bitError' : noise.length ? 'bitError' : isHeard ? null : 'unanswered', { bits, ack } = bitsOf(frame), count = fault === 'bitError' ? EARLY : fault ? ack + 1 : bits.length;
        if (noise.length) warn(this.simulation, 'canSpeed', noise[0].node, { value: Math.round(1e6 / noise[0].node.owner.bit), most: Math.round(1e6 / bit) });
        // Every transceiver shows its board what is on the wires, even when the board does not listen.
        if (place) drawCan(this.simulation, place, this.simulation.transceivers.filter(item => item.isReady && item.place.key === key && item.sends !== place.sends).map(item => ({ ...item.place, answers: same.some(other => other.node.mode === 1 && other.place?.sends === item.sends) })), { start: now, bit, bits: bits.slice(0, count), ack: fault ? -1 : ack, isBroken: fault !== null });
        bus.speaker = speaker; this.after(count * bit, () => this.#end(bus, key, { speaker, twins, others, same, strange, frame, fault, bit }));
    }

    #end(bus, key, { speaker, twins, same, strange, frame, fault, bit }) {
        const { simulation: { now } } = this, { options } = speaker, isHere = speaker.mode === 1 && speaker.frame === frame; bus.speaker = null; bus.free = now + (fault ? FLAG + PAUSE : PAUSE) * bit;
        for (const { node } of strange) if (node.mode) { node.faults = Math.min(136, node.faults + 1); node.owner.tell('receiveError'); }
        if (fault || !isHere) {
            for (const { node } of same) if (node.mode === 2) node.owner.tell('noise');
            for (const { node } of [{ node: speaker }, ...twins]) if (node.mode === 1 && node.frame) {
                node.silence++; const isOnce = node.options.isOnce, rest = node.silence > 16 ? REST * bit : 0; if (isOnce) node.frame = null; node.ready = bus.free + rest; node.owner.tell(fault ?? 'unanswered');
                if (node.silence === PATIENCE && fault === 'unanswered') warn(this.simulation, 'canSilence', node);
            }
        } else {
            speaker.frame = null; speaker.silence = 0; speaker.ready = 0;
            // The nodes take the frame first; what they answer waits for the end of the pause, and the lowest number goes then.
            for (const { node } of same) if (node.mode) { node.faults = Math.max(0, node.faults - 1); node.owner.tell('received', frame); }
            if (options.isOwn) speaker.owner.tell('received', frame); speaker.owner.tell('sent');
        }
        for (const node of this.nodes) if (node.frame && (node.owner.place()?.key ?? node.owner.part) === key) this.request(node);
    }

    /** Whether the wires can carry bits of this length: the resistors at the ends take the charge off them. */
    #check(bus, { high, low, isDirect }, bit, count, node) {
        const { simulation } = this; if (isDirect) return true; if (simulation.now - bus.checked < CHECK) return bus.isGood; bus.checked = simulation.now;
        if (high === low) { warn(simulation, 'canWeak', node, { value: 0 }); return bus.isGood = false; }
        let sum = 0; for (const { io } of simulation.items) for (const { branch, a, b } of io.branches) { const one = io.net(a), two = io.net(b); if (one === high && two === low || one === low && two === high) sum += branch.g; }
        const ohms = sum > 0 ? 1 / sum : Infinity, isSlow = !(ohms * (CABLE + NODE * count) * 1e9 < bit / 4), isWeak = DRIVE * ohms / (ohms + INNER) < LEAST; bus.isGood = !isSlow && !isWeak;
        if (isSlow) warn(simulation, 'canEnds', node); else if (isWeak) warn(simulation, 'canWeak', node, { value: Math.round(ohms) }); return bus.isGood;
    }
}
