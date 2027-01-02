// The oil of a machine: hoses that join the ports of pumps, valves and cylinders. Every net of ports is one room with one pressure. Bars, litres and seconds.
// A step is implicit: the pressures at its end are found by the method of Newton, so a stiff room does not shake.

/** How many bars press the oil with its hoses together by the whole of its volume, and the litres of a hose between two ports. */
export const BULK = 10000, HOSE = .15;
/** The oil does not hold a pressure below this: a void comes instead. */
const VOID = -.95, SUCK = .5;
/** Above the first pressure the parts are overloaded, and above the second one the seals let the oil out. */
const MOST = 350, GIVE = 420;
const STEP = 2e6, TURNS = 25, CLOSE = 1e-4, JUMP = 120;

/** The flow through an opening that passes `k` litres a second at one bar; near zero it goes in proportion to the pressure, so that its slope has an end. Gives [flow, slope]. */
export function throughOpening(k, drop) { const soft = drop * drop + .25, root = Math.sqrt(Math.sqrt(soft)); return [k * drop / root, k * (1 - drop * drop / soft / 2) / root]; }
/** What an opening passes at one bar when so many litres a minute go through it at some bars. */
export const openingOf = (litres, bars) => litres / 60 / Math.sqrt(bars);

/** The ports that are joined by hoses. */
class Room {
    pressure = 0; /** Bars a second in the last step. */ rate = 0; empty = 0; isTank = false; chambers = []; signals = []; hoses = 0; at = -1;
    get volume() { if (this.inside) return this.inside(); let sum = HOSE * Math.max(1, this.hoses); for (const volume of this.chambers) sum += volume(); return sum; }
}

export class Oil {
    #rooms = new Map(); #ways = []; #works = []; #ports = new Map(); #time = 0;

    constructor(simulation) { this.simulation = simulation; }
    get isHere() { return this.#rooms.size > 0; }
    /** The seconds of a step. */
    get step() { return STEP / 1e9; }

    /** The room that a port of a part opens into. */
    port(io, pin) {
        const inner = this.#ports.get(`${io.part.id}.${pin}`); if (inner?.isInner) return inner.room; const net = io.net(pin); let room = this.#rooms.get(net); if (!room) this.#rooms.set(net, room = new Room()); room.hoses++; const key = `${io.part.id}.${pin}`; if (!this.#ports.has(key)) this.#ports.set(key, { room, flow: 0, part: io.part.id }); return room;
    }

    /**
     * A way of the oil from one port to another one.
     * @param law (from, to) => [litres a second, its slope by the pressure before it, its slope by the pressure after it]; the second slope is not above zero.
     */
    way(io, a, b, law) { const way = { from: this.port(io, a), to: this.port(io, b), ports: [a, b].map(pin => this.#ports.get(`${io.part.id}.${pin}`)), law, flow: 0 }; this.#ways.push(way); return way; }
    /** A chamber that grows: `volume()` in litres, `growth()` in litres a second. */
    chamber(io, pin, volume, growth) { const room = this.port(io, pin); room.chambers.push(volume); const way = { from: room, to: null, ports: [this.#ports.get(`${io.part.id}.${pin}`)], law: () => [growth(), 0, 0], flow: 0 }; this.#ways.push(way); return room; }
    /** A port that a piston keeps at a pressure, as the pedal does with the master cylinder: `wanted()` in bars, `ease` in litres a second for a bar. */
    source(io, pin, wanted, ease) { const room = this.port(io, pin), way = { from: room, to: null, ports: [this.#ports.get(`${io.part.id}.${pin}`)], law: from => [ease * (from - wanted()), ease, 0], flow: 0 }; this.#ways.push(way); return way; }
    /** A room inside a part, without a port: `name` joins the ways of the part to it. @param volume Its volume in litres, as it is pressed like oil. */
    inner(io, name, volume) { const room = new Room(), key = `${io.part.id}.${name}`; room.inside = volume; this.#rooms.set(key, room); this.#ports.set(key, { room, flow: 0, part: io.part.id, isInner: true }); return room; }
    /** A thin line that only tells a pressure, as the load sensing line: the highest one of those that speak wins. */
    signal(io, pin, tell) { const room = this.port(io, pin); room.signals.push(tell); return room; }
    /** How many litres have gone out of a tank: below zero when more has come back. */
    levelOf(tank) { let sum = 0; for (const room of new Set(this.#rooms.values())) if (room.tank === tank) sum += room.gone ?? 0; return sum; }
    /** Something that is counted before every step: `work(seconds)`. */
    before(work) { this.#works.push(work); }

    start() { if (this.isHere) this.simulation.every(STEP, () => this.#go(STEP / 1e9)); }

    #go(seconds) {
        for (const work of this.#works) work(seconds);
        const rooms = [...new Set(this.#rooms.values())], open = rooms.filter(room => !room.isTank && !room.signals.length), count = open.length; for (const room of rooms) room.at = -1; open.forEach((room, i) => { room.at = i; room.was = room.pressure; room.give = room.volume / BULK / seconds; });
        for (const room of rooms) if (room.signals.length) room.pressure = room.isTank ? 0 : Math.max(0, ...room.signals.map(tell => tell()));
        const slopes = Array.from({ length: count }, () => new Float64Array(count)), rest = new Float64Array(count);
        for (let turn = 0; turn < TURNS && count; turn++) {
            for (const row of slopes) row.fill(0);
            open.forEach((room, i) => {
                const { pressure, was, give } = room; let out = give * (pressure - was), slope = give; if (pressure > GIVE) { out += (pressure - GIVE) * .05; slope += .05; }
                // A void opens when the oil is pulled, and is filled before the pressure comes back.
                const pull = Math.max(-room.empty / seconds, SUCK * (VOID - pressure)); out -= pull; if (pull > -room.empty / seconds) slope += SUCK; rest[i] = out; slopes[i][i] = slope;
            });
            for (const way of this.#ways) {
                const { from, to } = way, i = from.at, k = to ? to.at : -1, [flow, first, second] = way.law(from.pressure, to?.pressure ?? 0); way.flow = flow;
                if (i >= 0) { rest[i] += flow; slopes[i][i] += first; if (k >= 0) slopes[i][k] += second; } if (k >= 0) { rest[k] -= flow; slopes[k][k] -= second; if (i >= 0) slopes[k][i] -= first; }
            }
            solve(slopes, rest); let most = 0; open.forEach((room, i) => { const change = Math.max(-JUMP, Math.min(JUMP, rest[i])); room.pressure -= change; most = Math.max(most, Math.abs(change)); }); if (most < CLOSE) break;
        }
        for (const room of open) { room.rate = (room.pressure - room.was) / seconds; room.empty = Math.max(0, room.empty + Math.max(-room.empty / seconds, SUCK * (VOID - room.pressure)) * seconds); if (room.pressure > MOST) { room.isOver = true; room.worst = Math.max(room.worst ?? 0, room.pressure); } }
        for (const { flow, ports: [a, b] } of this.#ways) { a.flow += flow * seconds; if (b) b.flow -= flow * seconds; }
        for (const { from, to, flow } of this.#ways) { if (from.isTank) from.gone = (from.gone ?? 0) + flow * seconds; if (to?.isTank) to.gone = (to.gone ?? 0) - flow * seconds; }
        this.#time += seconds;
    }

    /** What the page shows: the pressures of the ports in bars instead of volts, and the flows into them in litres a minute instead of amperes. */
    show(volts, currents) {
        const told = new Set();
        for (const [key, port] of this.#ports) {
            if (port.isInner) continue;
            volts[key] = port.room.pressure; if (this.#time > 0 && Math.abs(port.flow) / this.#time > 1e-5) currents[key] = port.flow / this.#time * 60; port.flow = 0;
            if (port.room.isOver && !told.has(port.room)) { told.add(port.room); this.simulation.warn('oilPressure', port.part, { value: Math.round(port.room.worst) }); }
        }
        for (const room of told) { room.isOver = false; room.worst = 0; } this.#time = 0;
    }
}

/** Solves a small system in place; the answer comes in `rest`. */
function solve(rows, rest) {
    const count = rest.length;
    for (let i = 0; i < count; i++) {
        const row = rows[i], middle = row[i];
        for (let k = i + 1; k < count; k++) { const share = rows[k][i] / middle; if (!share) continue; const other = rows[k]; for (let j = i; j < count; j++) other[j] -= share * row[j]; rest[k] -= share * rest[i]; }
    }
    for (let i = count - 1; i >= 0; i--) { let sum = rest[i]; const row = rows[i]; for (let j = i + 1; j < count; j++) sum -= row[j] * rest[j]; rest[i] = sum / row[i]; }
}
