// The ground of a tour: what stands in the way of a walker, the names of the places, and the ways between them. Nothing is drawn here.
import { boundsOfPoints, clamp, contains, directionOf, distance, footprintOf, middleOf, outsideOf, toLocal, toPlan, along, project } from './geometry.js';

/** The width of a walker: half of the shoulders. A way is planned a bit wider, so that nobody brushes the walls. */
export const BODY = .2;
const WAY = .25, NEAR = .5, AROUND = 3, CELLS = 260000;
const FREE = 0, TIGHT = 1, SHUT = 2;
/** What one passes although it is as high as a man: it opens, hangs or lies. */
const OPEN = new Set(['gate', 'shutter', 'curtain', 'mat', 'drip', 'sprinkler', 'screen', 'vent']);
/** Things of the yard worth a stop of their own. */
const SIGHTS = new Set(['pool', 'gazebo']);

/** A way from the plane of a building to the plane of the open space. */
function stageOf(item, inner) {
    const box = footprintOf(inner), middle = { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
    return { turn: item.rotation, out: point => toPlan({ x: point.x - middle.x, y: point.y - middle.y }, item), into: point => { const own = toLocal(point, item); return { x: own.x + middle.x, y: own.y + middle.y }; } };
}
const HERE = { turn: 0, out: point => point, into: point => point };

/** The parts of a thing one bumps into, in its own plane: x, y, width, depth. */
function bodiesOf(item, shape) {
    const { width: w, depth: d } = item;
    if (OPEN.has(shape) || item.elevation >= 1.5 || item.elevation + item.height < .3 && shape !== 'pool' || Math.max(w, d) < .25) return [];
    if (shape === 'tree') return [[0, 0, .5, .5]];
    if (shape === 'conifer') return [[0, 0, w * .5, d * .5]];
    if (shape === 'gazebo') return [-1, 1].flatMap(x => [-1, 1].map(y => [x * w * .46, y * d * .46, .14, .14]));
    return [[0, 0, w, d]];
}

export class Ground {
    /** What blocks the way: turned boxes. */
    boxes = [];
    /** Rooms, grounds of the plot and whole buildings; the last that holds a point is the place one is in. */
    places = [];
    /** Gates that open before the walker. */
    gates = [];
    /** All things one can touch, by their id. */
    things = new Map();
    /** Where a tour of everything stops. */
    stops = [];
    #grid = null; #parts = [];

    constructor(app, space) {
        this.app = app; this.space = space; this.isPlot = space.kind === 'site';
        const box = this.isPlot ? { left: 0, top: 0, right: space.width, bottom: space.depth } : footprintOf(space), around = this.isPlot ? 0 : AROUND;
        this.box = { left: box.left - around, top: box.top - around, right: box.right + around, bottom: box.bottom + around };
        this.#add(space, HERE, 0);
    }

    /** Whether the project is still the one this ground was made of. */
    isOf(space) { return this.#parts[0] === space && this.#parts.every(part => this.app.spaceOf(part.id) === part); }

    #add(space, stage, depth) {
        this.#parts.push(space);
        const passes = space.items.filter(item => ['gate', 'shutter'].includes(this.app.itemOf(item.type)?.shape)), points = area => area.points.map(stage.out), rooms = space.areas.filter(area => area.kind === 'room');
        if (space.kind !== 'site') {
            const box = footprintOf(space), corners = [[box.left, box.top], [box.right, box.top], [box.right, box.bottom], [box.left, box.bottom]].map(([x, y]) => stage.out({ x, y }));
            this.places.push({ id: space.id, spaceId: space.id, name: space.name, group: space.name, points: corners, stage, isWhole: true });
            if (!rooms.length) this.stops.push({ id: space.id, spaceId: space.id, name: space.name, group: space.name, points: corners, at: stage.out({ x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 }), isRoom: true });
        }
        for (const area of space.areas) {
            const place = { id: area.id, spaceId: space.id, name: area.name, group: space.name, points: points(area), stage };
            this.places.push(place);
            if (area.kind === 'room' || space.kind === 'site') this.stops.push({ ...place, at: stage.out(middleOf(area.points)), isRoom: area.kind === 'room' });
            if (area.kind === 'water') place.points.forEach((point, i) => this.#bar(point, place.points[(i + 1) % place.points.length], .2));
        }
        for (const wall of space.walls) {
            const length = distance(wall.a, wall.b), half = wall.thickness / 2, doors = space.openings.filter(opening => opening.wallId === wall.id && opening.kind !== 'window').sort((a, b) => a.offset - b.offset), piece = (from, to) => { if (to - from > .01) this.#bar(stage.out(along(wall, from)), stage.out(along(wall, to)), wall.thickness); };
            let at = -half;
            for (const door of doors) {
                piece(at, door.offset - door.width / 2); at = Math.max(at, door.offset + door.width / 2);
                if (door.kind === 'gate') this.gates.push({ id: door.id, ...stage.out(along(wall, door.offset)), reach: door.width / 2 + 1.8, level: 0 });
            }
            piece(at, length + half);
        }
        for (const route of space.routes) if (route.kind === 'fence') for (let i = 1; i < route.points.length; i++) this.#fence(route.points[i - 1], route.points[i], passes, stage);
        for (const item of space.items) {
            const inner = item.spaceId && depth < 3 ? this.app.spaceOf(item.spaceId) : null, shape = this.app.itemOf(item.type)?.shape;
            if (inner) { const next = stageOf(item, inner); this.#add(inner, depth ? { turn: stage.turn + next.turn, out: point => stage.out(next.out(point)), into: point => next.into(stage.into(point)) } : next, depth + 1); continue; }
            const place = stage.out(item);
            this.things.set(item.id, item);
            if (passes.includes(item)) this.gates.push({ id: item.id, ...place, reach: item.width / 2 + 1.8, level: 0 });
            for (const [x, y, w, d] of bodiesOf(item, shape)) this.#box(stage.out(toPlan({ x, y }, item)), item.rotation + stage.turn, w, d);
            if (space.kind === 'site' && SIGHTS.has(shape)) this.stops.push({ id: item.id, spaceId: space.id, name: item.name, group: space.name, points: null, at: place, isRoom: false });
        }
    }

    #box(at, turn, w, d) { const angle = turn * Math.PI / 180; this.boxes.push({ x: at.x, y: at.y, cos: Math.cos(angle), sin: Math.sin(angle), w: w / 2, d: d / 2 }); }
    #bar(a, b, thickness) { this.#box({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI, distance(a, b), thickness); }

    /** A fence lets one through where a gate stands in it. */
    #fence(a, b, gates, stage) {
        const length = distance(a, b), gaps = gates.map(gate => ({ gate, ...project(gate, a, b) })).filter(gap => gap.distance < .5 && gap.share > 0 && gap.share < 1).map(({ gate, share }) => [share * length - gate.width / 2, share * length + gate.width / 2]).sort((one, other) => one[0] - other[0]), at = offset => stage.out({ x: a.x + (b.x - a.x) * offset / length, y: a.y + (b.y - a.y) * offset / length });
        let from = 0;
        for (const [low, high] of [...gaps, [length, length]]) { if (low - from > .01) this.#bar(at(from), at(low), .1); from = Math.max(from, high); }
    }

    // ── Walking

    /** The point a walker really comes to: walls and things push him out. */
    settle(point, radius = BODY) {
        let { x, y } = point;
        for (let turn = 0; turn < 4; turn++) {
            let isMoved = false;
            for (const box of this.boxes) {
                const dx = x - box.x, dy = y - box.y, reach = box.w + box.d + radius;
                if (Math.abs(dx) > reach || Math.abs(dy) > reach) continue;
                const u = dx * box.cos + dy * box.sin, v = dy * box.cos - dx * box.sin, nearU = clamp(u, -box.w, box.w), nearV = clamp(v, -box.d, box.d), away = Math.hypot(u - nearU, v - nearV);
                if (away >= radius - 1e-6) continue;
                let pushU = 0, pushV = 0;
                if (away > 1e-6) { pushU = (u - nearU) / away * (radius - away); pushV = (v - nearV) / away * (radius - away); }
                else if (box.w - Math.abs(u) < box.d - Math.abs(v)) pushU = (u < 0 ? -1 : 1) * (box.w - Math.abs(u) + radius);
                else pushV = (v < 0 ? -1 : 1) * (box.d - Math.abs(v) + radius);
                x += pushU * box.cos - pushV * box.sin; y += pushU * box.sin + pushV * box.cos; isMoved = true;
            }
            if (!isMoved) break;
        }
        return { x: clamp(x, this.box.left + radius, this.box.right - radius), y: clamp(y, this.box.top + radius, this.box.bottom - radius) };
    }

    /** The place a point is in: the room, else the building, else the ground of the plot. */
    placeAt(point) { return this.places.findLast(place => contains(place.points, point)) ?? null; }

    // ── Ways

    /** The plane in small squares: free, tight beside a wall, or shut. */
    get grid() {
        if (this.#grid) return this.#grid;
        const { left, top, right, bottom } = this.box, size = Math.max(.1, Math.sqrt((right - left) * (bottom - top) / CELLS)), columns = Math.ceil((right - left) / size), rows = Math.ceil((bottom - top) / size), cells = new Uint8Array(columns * rows);
        for (const box of this.boxes) {
            const wide = Math.abs(box.cos) * box.w + Math.abs(box.sin) * box.d + NEAR, deep = Math.abs(box.sin) * box.w + Math.abs(box.cos) * box.d + NEAR;
            for (let row = Math.max(0, Math.floor((box.y - deep - top) / size)); row <= Math.min(rows - 1, (box.y + deep - top) / size); row++) for (let column = Math.max(0, Math.floor((box.x - wide - left) / size)); column <= Math.min(columns - 1, (box.x + wide - left) / size); column++) {
                const dx = left + (column + .5) * size - box.x, dy = top + (row + .5) * size - box.y, away = Math.hypot(Math.max(0, Math.abs(dx * box.cos + dy * box.sin) - box.w), Math.max(0, Math.abs(dy * box.cos - dx * box.sin) - box.d)), at = row * columns + column;
                if (away < WAY) cells[at] = SHUT; else if (away < NEAR && cells[at] === FREE) cells[at] = TIGHT;
            }
        }
        return this.#grid = { size, columns, rows, cells };
    }
    #cell(point) { const { size, columns, rows } = this.grid; return clamp(Math.floor((point.y - this.box.top) / size), 0, rows - 1) * columns + clamp(Math.floor((point.x - this.box.left) / size), 0, columns - 1); }
    #point(cell) { const { size, columns } = this.grid; return { x: this.box.left + (cell % columns + .5) * size, y: this.box.top + (Math.floor(cell / columns) + .5) * size }; }

    /** The nearest square one can stand on, by a test of one's own. */
    #nearest(point, test, reach = Infinity) {
        const { cells } = this.grid;
        let best = -1, score = reach;
        for (let cell = 0; cell < cells.length; cell++) {
            if (cells[cell] === SHUT) continue;
            const place = this.#point(cell), away = distance(place, point) + (cells[cell] === TIGHT ? .4 : 0);
            if (away < score && test(cell, place)) [best, score] = [cell, away];
        }
        return best;
    }

    /** How far everything is on foot from a point. */
    reach(from) {
        const { cells, columns, rows, size } = this.grid, far = new Float64Array(cells.length).fill(Infinity), back = new Int32Array(cells.length).fill(-1), heap = [], start = cells[this.#cell(from)] === SHUT ? this.#nearest(from, () => true) : this.#cell(from);
        if (start < 0) return { far, back };
        const push = (value, cell) => { let i = heap.length; heap.push(null); while (i) { const parent = i - 1 >> 1; if (heap[parent][0] <= value) break; heap[i] = heap[parent]; i = parent; } heap[i] = [value, cell]; };
        const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { let i = 0; for (;;) { let child = i * 2 + 1; if (child >= heap.length) break; if (child + 1 < heap.length && heap[child + 1][0] < heap[child][0]) child++; if (heap[child][0] >= last[0]) break; heap[i] = heap[child]; i = child; } heap[i] = last; } return top; };
        far[start] = 0; push(0, start);
        while (heap.length) {
            const [value, cell] = pop();
            if (value > far[cell]) continue;
            const column = cell % columns, row = (cell - column) / columns;
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
                const x = column + dx, y = row + dy, next = y * columns + x;
                if (!dx && !dy || x < 0 || y < 0 || x >= columns || y >= rows || cells[next] === SHUT) continue;
                // No short cuts through the corner of a wall.
                if (dx && dy && (cells[row * columns + x] === SHUT || cells[y * columns + column] === SHUT)) continue;
                const sum = value + size * (dx && dy ? Math.SQRT2 : 1) * (cells[next] === TIGHT ? 2.2 : 1);
                if (sum < far[next] - 1e-5) { far[next] = sum; back[next] = cell; push(sum, next); }
            }
        }
        return { far, back };
    }

    /** The way to a point, or as near to it as one comes. */
    wayTo(from, to, known = this.reach(from)) {
        const own = this.#cell(to), goal = known.far[own] < Infinity ? own : this.#nearest(to, cell => known.far[cell] < Infinity);
        return goal < 0 ? [] : this.#wayBack(known, goal);
    }

    #wayBack({ back }, goal) {
        const cells = [];
        for (let cell = goal; cell >= 0; cell = back[cell]) cells.push(cell);
        cells.reverse();
        // Straight where one sees the next corner, so that the walk does not follow the squares.
        const way = [this.#point(cells[0])];
        for (let i = 0; i < cells.length - 1;) {
            let next = Math.min(cells.length - 1, i + 400);
            while (next > i + 1 && !this.#sees(cells, i, next)) next = next - i > 24 ? i + Math.floor((next - i) * .8) : next - 1;
            way.push(this.#point(cells[next])); i = next;
        }
        return way;
    }
    #sees(way, from, to) {
        const { cells, size } = this.grid, a = this.#point(way[from]), b = this.#point(way[to]), count = Math.ceil(distance(a, b) / size * 2);
        let limit = FREE;
        for (let i = from; i <= to && limit < TIGHT; i++) limit = Math.max(limit, cells[way[i]]);
        for (let i = 1; i < count; i++) if (cells[this.#cell({ x: a.x + (b.x - a.x) * i / count, y: a.y + (b.y - a.y) * i / count })] > limit) return false;
        return true;
    }

    /** Where one stands to see a stop: in the room, or before the thing. */
    standAt(stop, known = null) {
        const isIn = place => !stop.isRoom || contains(stop.points, place), cell = this.#nearest(stop.at, (cell, place) => (!known || known.far[cell] < Infinity) && isIn(place), stop.isRoom ? Infinity : 6);
        return cell < 0 ? null : { cell, ...this.#point(cell) };
    }

    /** The next stop of a tour of everything: the nearest on foot, and the rooms of one building one after another. */
    nextStop(from, seen, here) {
        const known = this.reach(from), left = this.stops.filter(stop => !seen.has(stop.id));
        let best = null;
        for (const stop of left) {
            const stand = this.standAt(stop, known);
            if (!stand) continue;
            const cost = known.far[stand.cell] + (here && stop.spaceId !== here ? 25 : 0);
            if (!best || cost < best.cost) best = { stop, cost, stand, way: this.#wayBack(known, stand.cell) };
        }
        if (best) return best;
        // A room without a door is still shown: one is set down in it.
        const [stop] = left;
        return stop ? { stop, stand: this.standAt(stop) ?? stop.at, way: null } : null;
    }

    /** Where a tour begins: at the gate of the plot, or behind the front door of a building. */
    entrance(spaceId = this.space.id) {
        const space = this.app.spaceOf(spaceId), stage = this.places.find(place => place.id === spaceId)?.stage ?? HERE;
        if (space.kind === 'site') {
            const gate = space.items.find(item => this.app.itemOf(item.type)?.shape === 'gate'), at = gate ?? { x: space.width / 2, y: space.depth - 1.2 }, middle = { x: space.width / 2, y: space.depth / 2 }, away = distance(at, middle) || 1;
            const stand = gate ? { x: at.x + (middle.x - at.x) / away * 1.4, y: at.y + (middle.y - at.y) / away * 1.4 } : at;
            return { ...this.settle(stand), heading: Math.atan2(middle.y - at.y, middle.x - at.x) };
        }
        const doors = space.openings.filter(opening => opening.kind !== 'window').map(opening => { const wall = space.walls.find(wall => wall.id === opening.wallId), out = wall && outsideOf(space, wall); return out && { opening, wall, out }; }).filter(Boolean).sort((a, b) => (a.opening.kind === 'gate') - (b.opening.kind === 'gate'));
        if (!doors.length) { const [stop] = this.stops.filter(stop => stop.spaceId === spaceId), stand = this.standAt(stop) ?? stop.at; return { x: stand.x, y: stand.y, heading: -Math.PI / 2 }; }
        const [{ opening, wall, out }] = doors, at = along(wall, opening.offset);
        return { ...this.settle(stage.out({ x: at.x - out.x * .8, y: at.y - out.y * .8 })), heading: Math.atan2(-out.y, -out.x) + stage.turn * Math.PI / 180 };
    }

    /** Where one looks at first in a room: to its far side. */
    facing(stop, stand) {
        if (!stop.points) return Math.atan2(stop.at.y - stand.y, stop.at.x - stand.x);
        const box = boundsOfPoints(stop.points), corners = stop.points.map(point => ({ point, away: distance(point, stand) })).sort((a, b) => b.away - a.away), aim = corners[0]?.point ?? { x: box.left, y: box.top };
        return Math.atan2(aim.y - stand.y, aim.x - stand.x);
    }
}
