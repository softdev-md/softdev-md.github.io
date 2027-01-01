// Finds the ways of the wires around the parts: the cheapest way over the grid, where bends, crossings and
// running along another wire cost more than the length.
import { GRID, boundsOf, simplify, snap, toCanvas, toPart } from './geometry.js';

const MARGIN = 14, LIMIT = 90000, BODY = 60, NEAR = 1.2, BEND = 4, ALONG = 14, SAME = .4, CROSS = 1.5, HOLE = 2.4, TAKEN = 12, BOARD = 1.05;
const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];

/** A heap of numbers ordered by their keys. */
class Heap {
    #items = []; #keys = [];
    get size() { return this.#items.length; }
    push(item, key) {
        const items = this.#items, keys = this.#keys; let i = items.length;
        while (i > 0) { const up = i - 1 >> 1; if (keys[up] <= key) break; items[i] = items[up]; keys[i] = keys[up]; i = up; }
        items[i] = item; keys[i] = key;
    }
    pop() {
        const items = this.#items, keys = this.#keys, top = items[0], item = items.pop(), key = keys.pop(), size = items.length;
        for (let i = 0; size;) { let next = 2 * i + 1; if (next >= size) { items[i] = item; keys[i] = key; break; } if (next + 1 < size && keys[next + 1] < keys[next]) next++; if (keys[next] >= key) { items[i] = item; keys[i] = key; break; } items[i] = items[next]; keys[i] = keys[next]; i = next; }
        return top;
    }
}

/** A plain way with one or two corners, for a wire that is being moved. */
export function quickRoute([ax, ay], [adx, ady], [bx, by], [bdx, bdy]) {
    const a = [ax + adx * 20, ay + ady * 20], b = [bx + bdx * 20, by + bdy * 20];
    const middle = adx !== 0 ? bdx !== 0 ? [[snap((a[0] + b[0]) / 2), a[1]], [snap((a[0] + b[0]) / 2), b[1]]] : [[b[0], a[1]]] : bdx !== 0 ? [[a[0], b[1]]] : [[a[0], snap((a[1] + b[1]) / 2)], [b[0], snap((a[1] + b[1]) / 2)]];
    return simplify([[ax, ay], a, ...middle, b, [bx, by]]);
}

/**
 * Finds the ways of all wires.
 * @param wires [{ id, net, from: { point, exit }, to: { point, exit }, fixed: points or null }]
 * @param parts [{ part, descriptor }]
 * @returns Map of the identifier and the points
 */
export function routeAll(wires, parts) {
    const ways = new Map(), boxes = parts.map(({ part, descriptor }) => boundsOf(part, descriptor));
    if (!wires.length) return ways;
    const ends = wires.flatMap(wire => [wire.from.point, wire.to.point]);
    const left = Math.floor(Math.min(...boxes.map(box => box.left), ...ends.map(end => end[0])) / GRID) - MARGIN, top = Math.floor(Math.min(...boxes.map(box => box.top), ...ends.map(end => end[1])) / GRID) - MARGIN;
    const width = Math.ceil(Math.max(...boxes.map(box => box.right), ...ends.map(end => end[0])) / GRID) + MARGIN - left + 1, height = Math.ceil(Math.max(...boxes.map(box => box.bottom), ...ends.map(end => end[1])) / GRID) + MARGIN - top + 1, size = width * height;
    if (size > LIMIT) { for (const wire of wires) ways.set(wire.id, wire.fixed ?? quickRoute(wire.from.point, wire.from.exit, wire.to.point, wire.to.exit)); return ways; }

    const price = new Float32Array(size).fill(1), isBody = new Uint8Array(size), across = new Int32Array(size), down = new Int32Array(size);
    // A wire goes over a breadboard, rather between the rows of its holes than along them.
    for (const { part, descriptor } of parts) if (descriptor.isBreadboard) {
        const box = boundsOf(part, descriptor); for (let y = Math.ceil(box.top / GRID) - top; y <= Math.floor(box.bottom / GRID) - top; y++) for (let x = Math.ceil(box.left / GRID) - left; x <= Math.floor(box.right / GRID) - left; x++) price[y * width + x] = BOARD;
        for (const pin of descriptor.pins) { const [x, y] = toCanvas(part, descriptor, pin.x, pin.y); price[(Math.round(y / GRID) - top) * width + Math.round(x / GRID) - left] = HOLE; }
    }
    for (const [i, box] of boxes.entries()) {
        const { part, descriptor } = parts[i], isAslant = part.rotation % 90 !== 0; if (descriptor.isBreadboard) continue;
        const isIn = (x, y) => { const [px, py] = toPart(part, descriptor, (x + left) * GRID, (y + top) * GRID); return px >= 0 && py >= 0 && px <= descriptor.width && py <= descriptor.height; };
        const x0 = Math.ceil(box.left / GRID) - left, x1 = Math.floor(box.right / GRID) - left, y0 = Math.ceil(box.top / GRID) - top, y1 = Math.floor(box.bottom / GRID) - top;
        for (let y = y0 - 1; y <= y1 + 1; y++) for (let x = x0 - 1; x <= x1 + 1; x++) { const at = y * width + x, isInside = isAslant ? isIn(x, y) : x >= x0 && x <= x1 && y >= y0 && y <= y1; price[at] = Math.max(price[at], isInside ? BODY : 1 + NEAR); if (isInside) isBody[at] = 1; }
    }
    const cell = ([x, y]) => (Math.round(y / GRID) - top) * width + Math.round(x / GRID) - left;
    const pointOf = at => [(at % width + left) * GRID, (Math.floor(at / width) + top) * GRID];

    /** Marks the cells of a way as taken by its net. */
    const take = (points, net) => {
        for (let i = 0; i < points.length - 1; i++) {
            const [ax, ay] = points[i], [bx, by] = points[i + 1], steps = Math.round(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) / GRID), lanes = Math.abs(bx - ax) >= Math.abs(by - ay) ? across : down;
            for (let step = 0; step <= steps; step++) { const at = cell([ax + (bx - ax) * step / (steps || 1), ay + (by - ay) * step / (steps || 1)]); if (at >= 0 && at < size) lanes[at] = lanes[at] && lanes[at] !== net ? -1 : net; }
        }
    };

    /** Goes straight out of the part from a pin. */
    const leave = ({ point, exit }) => { let at = cell(point); for (let i = 0; i < 6; i++) { at += exit[0] + exit[1] * width; if (!isBody[at]) break; } return at; };

    const cost = new Float32Array(size * 4), from = new Int32Array(size * 4);
    const find = wire => {
        const start = leave(wire.from), goal = leave(wire.to), goalX = goal % width, goalY = Math.floor(goal / width);
        const first = DX.findIndex((dx, i) => dx === wire.from.exit[0] && DY[i] === wire.from.exit[1]), last = DX.findIndex((dx, i) => dx === -wire.to.exit[0] && DY[i] === -wire.to.exit[1]);
        cost.fill(Infinity);
        const heap = new Heap();
        for (let way = 0; way < 4; way++) if (first < 0 || way === first) { cost[start * 4 + way] = 0; from[start * 4 + way] = -1; heap.push(start * 4 + way, 0); }
        while (heap.size) {
            const state = heap.pop(), at = state >> 2, way = state & 3, paid = cost[state], x = at % width, y = Math.floor(at / width);
            if (at === goal) {
                const points = [wire.to.point];
                for (let step = state; step >= 0; step = from[step]) points.push(pointOf(step >> 2));
                return simplify([...points, wire.from.point].reverse());
            }
            for (let next = 0; next < 4; next++) {
                if ((next + 2 & 3) === way) continue;
                const nx = x + DX[next], ny = y + DY[next];
                if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
                const to = ny * width + nx, lane = next & 1 ? down : across, other = next & 1 ? across : down;
                let sum = paid + price[to] + (next === way ? 0 : BEND);
                if (lane[to]) sum += lane[to] === wire.net ? SAME : ALONG;
                if (other[to] && other[to] !== wire.net) sum += CROSS;
                if (to === goal && last >= 0 && next !== last) sum += BEND;
                const key = to * 4 + next;
                if (sum < cost[key]) { cost[key] = sum; from[key] = state; heap.push(key, sum + Math.abs(nx - goalX) + Math.abs(ny - goalY)); }
            }
        }
        return quickRoute(wire.from.point, wire.from.exit, wire.to.point, wire.to.exit);
    };

    // The wires the user has laid come first, then the short ones: a long one has more ways to go around.
    const length = ({ from: a, to: b }) => Math.abs(a.point[0] - b.point[0]) + Math.abs(a.point[1] - b.point[1]);
    for (const wire of wires.filter(item => item.fixed)) { ways.set(wire.id, wire.fixed); take(wire.fixed, wire.net); }
    for (const wire of wires) for (const end of [wire.from, wire.to]) { const at = leave(end); price[at] = Math.max(price[at], end.exit[0] || end.exit[1] ? 3 : TAKEN); }
    for (const wire of wires.filter(item => !item.fixed).sort((a, b) => length(a) - length(b))) { const points = find(wire); ways.set(wire.id, points); take(points, wire.net); }
    return ways;
}

/** The way of a wire through the corners the user has chosen; an end that was moved gets one more corner. */
export function through(from, corners, to) {
    const points = [from.point]; let way = from.exit;
    for (const next of [...corners, to.point]) {
        const [x, y] = points.at(-1), exit = next === to.point ? to.exit : null;
        // The last piece comes to the pin from the outside of its part, not along the row of the pins.
        if (exit?.[1] && x !== next[0]) { const level = y === next[1] ? y + exit[1] * 2 * GRID : y; if (level !== y) points.push([x, level]); points.push([next[0], level]); }
        else if (exit?.[0] && y !== next[1]) { const level = x === next[0] ? x + exit[0] * 2 * GRID : x; if (level !== x) points.push([level, y]); points.push([level, next[1]]); }
        else if (x !== next[0] && y !== next[1]) points.push(way?.[0] ? [next[0], y] : [x, next[1]]);
        points.push(next); const before = points.at(-2); way = [Math.sign(next[0] - before[0]), Math.sign(next[1] - before[1])];
    }
    return simplify(points);
}
