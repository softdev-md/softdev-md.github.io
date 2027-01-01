// The currents of the wires. The solver knows what flows into every pin; here it is shared among the wires, which are all alike.
import { plugsOf } from './breadboard.js';

/** The resistance of a wire is 1; what is joined inside a breadboard or by a plug is much shorter. */
const WIRE = 1, INSIDE = 100;
/** Larger knots of wires than this are not counted exactly: it would take longer than a frame. */
const MOST = 160;

export class WireCurrents {
    #nodes = []; #edges = []; #places = new Map();

    /** @param circuit { parts, wires } @param catalog Map of the types and the descriptors. */
    constructor(circuit, catalog) {
        const nodeOf = key => { let node = this.#places.get(key); if (node === undefined) { this.#places.set(key, node = this.#nodes.length); this.#nodes.push([]); } return node; };
        const join = (a, b, g, wire = null) => { const edge = { a: nodeOf(a), b: nodeOf(b), g, wire, current: 0 }; if (edge.a === edge.b) return; this.#nodes[edge.a].push(edge); this.#nodes[edge.b].push(edge); this.#edges.push(edge); };
        for (const { id, from, to } of circuit.wires) join(from, to, WIRE, id);
        for (const { part, pin, board, hole } of plugsOf(circuit.parts, catalog)) join(`${part}.${pin}`, `${board}.${hole}`, INSIDE);
        for (const part of circuit.parts) {
            const { joined = [], jumpers = [], properties = [] } = catalog.get(part.type), rowOf = pin => { const i = joined.findIndex(row => row.includes(pin)); return i < 0 ? `${part.id}.${pin}` : `${part.id}/${i}`; };
            joined.forEach((row, i) => { for (const pin of row) if (this.#places.has(`${part.id}.${pin}`)) join(`${part.id}.${pin}`, `${part.id}/${i}`, INSIDE); });
            for (const { property, value, pins } of jumpers) if ((part.properties[property] ?? properties.find(item => item.name === property)?.default) === value) join(rowOf(pins[0]), rowOf(pins[1]), INSIDE);
        }
    }

    /**
     * Shares the currents.
     * @param pins What goes out of the net into every pin, in amperes: { 'part.pin': current }.
     * @returns Map of the wires and their currents from the first pin to the second one.
     */
    share(pins) {
        const nodes = this.#nodes, left = nodes.map(edges => edges.length), rest = new Float64Array(nodes.length), isOver = new Set();
        for (const [pin, current] of Object.entries(pins)) { const node = this.#places.get(pin); if (node !== undefined) rest[node] -= current; }
        // A wire that leads to an end carries all that comes from there; what is left are the rings.
        const ends = left.flatMap((count, node) => count === 1 ? [node] : []);
        while (ends.length) {
            const node = ends.pop(), edge = nodes[node].find(item => !isOver.has(item)); if (!edge) continue;
            const other = edge.a === node ? edge.b : edge.a; edge.current = edge.a === node ? rest[node] : -rest[node]; rest[other] += rest[node]; rest[node] = 0; isOver.add(edge);
            left[node] = 0; if (--left[other] === 1) ends.push(other);
        }
        const seen = new Set();
        for (let start = 0; start < nodes.length; start++) {
            if (left[start] < 2 || seen.has(start)) continue;
            const ring = [start]; seen.add(start); for (const node of ring) for (const edge of nodes[node]) { if (isOver.has(edge)) continue; const other = edge.a === node ? edge.b : edge.a; if (!seen.has(other)) { seen.add(other); ring.push(other); } }
            this.#solve(ring, rest, isOver);
        }
        return new Map(this.#edges.filter(edge => edge.wire !== null).map(edge => [edge.wire, edge.current]));
    }

    /** Finds how a current divides in a ring: as in resistors. The first node is the zero. */
    #solve(ring, rest, isOver) {
        const n = ring.length - 1, places = new Map(ring.slice(1).map((node, i) => [node, i])), edges = new Set(ring.flatMap(node => this.#nodes[node].filter(edge => !isOver.has(edge))));
        if (n > MOST) { for (const edge of edges) edge.current = 0; return; }
        const matrix = Array.from({ length: n }, () => new Float64Array(n + 1)); ring.slice(1).forEach((node, i) => { matrix[i][n] = rest[node]; });
        for (const { a, b, g } of edges) { const i = places.get(a), j = places.get(b); if (i !== undefined) matrix[i][i] += g; if (j !== undefined) matrix[j][j] += g; if (i !== undefined && j !== undefined) { matrix[i][j] -= g; matrix[j][i] -= g; } }
        for (let k = 0; k < n; k++) for (let i = k + 1; i < n; i++) { const factor = matrix[i][k] / matrix[k][k]; if (factor) for (let j = k; j <= n; j++) matrix[i][j] -= factor * matrix[k][j]; }
        const volts = new Float64Array(n); for (let i = n - 1; i >= 0; i--) { let sum = matrix[i][n]; for (let j = i + 1; j < n; j++) sum -= matrix[i][j] * volts[j]; volts[i] = sum / matrix[i][i]; }
        const at = node => places.has(node) ? volts[places.get(node)] : 0;
        for (const edge of edges) edge.current = edge.g * (at(edge.a) - at(edge.b));
    }
}
