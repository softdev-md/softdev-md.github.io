// The plan: drawing walls and rooms, laying pipes, placing and moving things. A drag is drawn here; .NET gets only its result.
import { Surface } from './surface.js';
import { colour } from './theme.js';
import { paintSpace, paintItem, paintRoute, trace, hasSign, fade, scaleOf, heatOf, drawIcon, drawWalker, knows } from './paint.js';
import { TAU, NEAR, clamp, round, distance, same, add, project, contains, areaOf, middleOf, boundsOfPoints, join, overlap, turned, toLocal, toPlan, cornersOf, boundsOfItem, footprintOf, along, directionOf, lengthOf, sectorOf } from './geometry.js';

const LINES = new Set(['wall', 'water', 'cable', 'duct', 'fence', 'path']);
const HOLES = new Set(['door', 'window', 'gate']);
const HOLE_WIDTH = { door: .9, window: 1.4, gate: 3 };
const HUGS = new Set(['radiator', 'heater', 'panel', 'conditioner', 'sensor', 'tv', 'cabinet', 'kitchen', 'sofa', 'sink', 'toilet', 'desk', 'shelf', 'washer', 'sleep', 'curtain', 'fan', 'camera', 'shutter', 'rack']);
const flat = points => points.flatMap(point => [round(point.x), round(point.y)]);

export class Plan extends Surface {
    #places = new Map(); #shown = null; #drag = null; #hover = null; #guides = []; #points = []; #start = null; #end = null; #turn = 0; #ghost = null; #tape = null; #marquee = null; #over = null; #labels = new WeakMap();

    constructor(app) { super(app, 1.2, 1500); }

    get isAnimated() { return this.app.isRunning; }
    get tool() { return this.app.tool; }
    get space() { return this.app.space; }
    get pixel() { return 1 / this.scale; }

    // ── What is seen

    open(space) {
        if (this.#shown && this.width && !this.isFitted) this.#places.set(this.#shown, [this.scale, this.left, this.top]);
        this.#shown = space.id;
        this.reset();
        const place = this.#places.get(space.id);
        if (place) { this.isFitted = false; [this.scale, this.left, this.top] = place; this.zoomed(); this.invalidate(); } else this.fitAll();
    }

    forget() { this.#places.clear(); this.#shown = null; }

    /** The plan as a picture of its own, without the marks of the selection. */
    picture(space, width, height, ratio, isWhole) {
        const canvas = Object.assign(document.createElement('canvas'), { width: width * ratio, height: height * ratio }), context = canvas.getContext('2d'), { app } = this;
        const kept = [this.scale, this.left, this.top, this.width, this.height, app.selection, app.view, app.space], box = space.kind === 'site' ? { left: 0, top: 0, right: space.width, bottom: space.depth } : footprintOf(space), margin = isWhole ? 70 : 8;
        try {
            [this.width, this.height, app.selection, app.space] = [width, height, new Set(), space];
            if (!isWhole) app.view = { ...app.view, grid: false, dimensions: false, names: false, devices: false, routes: false, heat: 'none' };
            this.scale = Math.min((width - margin * 2) / (box.right - box.left), (height - margin * 2) / (box.bottom - box.top));
            this.left = width / 2 - (box.left + box.right) / 2 * this.scale; this.top = height / 2 - (box.top + box.bottom) / 2 * this.scale;
            context.scale(ratio, ratio);
            this.draw(context, 0, !isWhole);
        } finally { [this.scale, this.left, this.top, this.width, this.height, app.selection, app.view, app.space] = kept; }
        return canvas;
    }

    resized(isFirst) { if (isFirst && this.space && !this.#places.has(this.space.id)) this.fitAll(); }
    zoomed() { this.app.zoomed(this.scale); }
    fitAll() { if (this.space) this.isFitted = this.fit(this.bounds(), this.app.view.dimensions ? Math.min(62, 36 + this.width * .03) : Math.min(34, 12 + this.width * .03)); }
    refit() { this.fitAll(); }
    /** Keeps the whole plan in sight while something else than the hand of the user changes it. */
    follow() { if (this.isFitted) this.fitAll(); }
    bounds() {
        const space = this.space;
        if (space.kind === 'site') return { left: 0, top: 0, right: space.width, bottom: space.depth };
        const box = footprintOf(space), half = Math.max(0, ...space.walls.map(wall => wall.thickness)) / 2;
        return { left: box.left - half, top: box.top - half, right: box.right + half, bottom: box.bottom + half };
    }
    boundsOf(element) {
        if (element.points) return boundsOfPoints(element.points);
        if (element.a) return boundsOfPoints([element.a, element.b]);
        if (element.wallId) { const wall = this.app.find(element.wallId); return boundsOfPoints([along(wall, element.offset - element.width / 2), along(wall, element.offset + element.width / 2)]); }
        return element.width ? boundsOfItem(element) : null;
    }
    fitSelection() { const boxes = this.selected().map(element => this.boundsOf(element)).filter(Boolean); if (boxes.length) { this.isFitted = false; this.fit(join(boxes), 90, 160); } }
    reveal(id) { const element = this.app.find(id), box = element && this.boundsOf(element.itemId ? this.app.find(element.itemId) ?? {} : element); if (box) this.show(box); }
    get(element) { return this.app.drafts.get(element.id) ?? element; }
    selected() { return [...this.app.selection].map(id => this.app.find(id)).filter(element => element && !element.from).map(element => this.get(element)); }

    // ── The tools

    reset() { this.#points = []; this.#start = this.#end = this.#ghost = this.#hover = this.#marquee = null; this.#guides = []; this.invalidate(); }
    useTool() { this.reset(); this.#turn = 0; if (this.tool !== 'measure') this.#tape = null; this.use(this.tool === 'select' ? 'default' : this.tool === 'hand' ? 'grab' : 'crosshair'); }
    pans() { return this.tool === 'hand'; }

    /** Keys the plan needs itself while something is being drawn. */
    key(keys) {
        if (this.tool === 'place' && (keys === 'Q' || keys === 'E')) { this.#turn = (this.#turn + (keys === 'E' ? 90 : 270)) % 360; if (this.#ghost) this.#ghost.rotation = this.#turn; this.invalidate(); return true; }
        if (this.#drag && keys === 'Escape') { this.cancel(); return true; }
        if (!this.#points.length) return false;
        if (keys === 'Enter') { this.#finish(); return true; }
        if (keys === 'Escape') { this.#points.length > 1 && LINES.has(this.tool) ? this.#finish() : this.reset(); return true; }
        if (keys === 'Backspace' || keys === 'Ctrl+Z') { this.#points.pop(); this.invalidate(); return true; }
        return false;
    }

    #finish() {
        const points = this.#points.filter((point, i, all) => !i || !same(point, all[i - 1]));
        const [tool, start, end] = [this.tool, this.#start, this.#end];
        this.reset();
        if (points.length >= (tool === 'area' ? 3 : 2)) this.app.send('Drawn', tool, flat(points), start, end);
    }

    // ── Snapping

    get #reach() { return 8 / this.scale; }
    get #step() { return this.scale >= 55 ? .05 : this.scale >= 22 ? .1 : .5; }

    /** Puts a point to the end of a wall, onto a wall, in line with other points, or onto the grid. */
    #snapPoint(point, event, from = null, isRoute = false) {
        this.#guides = [];
        if (!this.app.view.snap || event?.altKey) return { x: round(point.x), y: round(point.y) };
        const reach = this.#reach, space = this.space, ends = [...space.walls.flatMap(wall => [wall.a, wall.b]), ...space.areas.flatMap(area => area.points), ...this.#points];
        if (isRoute) ends.push(...space.routes.flatMap(route => route.points));
        const near = ends.filter(end => distance(end, point) < reach).sort((a, b) => distance(a, point) - distance(b, point))[0];
        if (near) return { x: near.x, y: near.y };
        let { x, y } = point;
        // Inside a wall the point belongs to its middle: walls and rooms meet there.
        const hold = wall => isRoute ? reach : Math.max(reach, wall.thickness / 2 + reach / 2);
        if (from) {
            // A line from the last point is straight or at half a right angle.
            const angle = Math.atan2(y - from.y, x - from.x), step = Math.PI / 4, best = Math.round(angle / step) * step, length = Math.hypot(x - from.x, y - from.y);
            if (event?.shiftKey || Math.abs(angle - best) < .1) {
                const real = length * Math.cos(angle - best);
                [x, y] = [from.x + Math.cos(best) * real, from.y + Math.sin(best) * real];
                const isAcross = Math.abs(Math.sin(best)) < .01, isDown = Math.abs(Math.cos(best)) < .01;
                for (const wall of isRoute ? [] : space.walls) {
                    const met = project({ x, y }, wall.a, wall.b), turn = Math.cos(best) * (wall.b.y - wall.a.y) - Math.sin(best) * (wall.b.x - wall.a.x);
                    if (met.distance > hold(wall) || Math.abs(turn) < .05) continue;
                    const far = ((wall.a.x - from.x) * (wall.b.y - wall.a.y) - (wall.a.y - from.y) * (wall.b.x - wall.a.x)) / turn;
                    if (far > reach) return { x: isDown ? from.x : round(from.x + Math.cos(best) * far), y: isAcross ? from.y : round(from.y + Math.sin(best) * far) };
                }
                if (isAcross) { x = this.#inLine(x, ends, 'x', y); return { x: round(x), y: from.y }; }
                if (isDown) { y = this.#inLine(y, ends, 'y', x); return { x: from.x, y: round(y) }; }
                return { x: round(x), y: round(y) };
            }
        }
        const wall = space.walls.map(wall => ({ ...project(point, wall.a, wall.b), hold: hold(wall) })).filter(place => place.distance < place.hold).sort((a, b) => a.distance - b.distance)[0];
        if (wall) return { x: round(wall.x, .01), y: round(wall.y, .01) };
        return { x: round(this.#inLine(x, ends, 'x', y)), y: round(this.#inLine(y, ends, 'y', x)) };
    }

    #inLine(value, points, axis, across) {
        let best = null;
        for (const point of points) { const gap = Math.abs(point[axis] - value); if (gap < this.#reach && (!best || gap < best.gap)) best = { gap, point }; }
        if (!best) return round(value, this.#step);
        const place = best.point[axis], other = axis === 'x' ? 'y' : 'x';
        this.#guides.push(axis === 'x' ? [{ x: place, y: best.point[other] }, { x: place, y: across }] : [{ x: best.point[other], y: place }, { x: across, y: place }]);
        return place;
    }

    /** The lines a moved thing can stand at: the faces of the walls, the edges and the middles of other things, the border. */
    #linesFor(moved) {
        const space = this.space, xs = [], ys = [];
        for (const wall of space.walls) if (!moved.has(wall.id)) {
            const box = boundsOfPoints([wall.a, wall.b]), half = wall.thickness / 2;
            if (box.right - box.left < NEAR) for (const side of [-half, half]) xs.push({ value: wall.a.x + side, from: box.top, to: box.bottom });
            if (box.bottom - box.top < NEAR) for (const side of [-half, half]) ys.push({ value: wall.a.y + side, from: box.left, to: box.right });
        }
        const seen = { left: -this.left / this.scale, top: -this.top / this.scale, right: (this.width - this.left) / this.scale, bottom: (this.height - this.top) / this.scale };
        for (const item of space.items) if (!moved.has(item.id)) {
            const box = boundsOfItem(item);
            if (!overlap(box, seen)) continue;
            for (const value of [box.left, box.right]) xs.push({ value, from: box.top, to: box.bottom });
            for (const value of [box.top, box.bottom]) ys.push({ value, from: box.left, to: box.right });
            xs.push({ value: item.x, from: box.top, to: box.bottom, isMiddle: true });
            ys.push({ value: item.y, from: box.left, to: box.right, isMiddle: true });
        }
        if (space.kind === 'site') { xs.push({ value: 0, from: 0, to: space.depth }, { value: space.width, from: 0, to: space.depth }); ys.push({ value: 0, from: 0, to: space.width }, { value: space.depth, from: 0, to: space.width }); }
        return { xs, ys };
    }

    #snapBox(box, lines, delta) {
        const place = (low, high, list) => {
            let best = null;
            for (const line of list) for (const [value, isMiddle] of [[low, false], [high, false], [(low + high) / 2, true]]) {
                if (!!line.isMiddle !== isMiddle) continue;
                const gap = Math.abs(line.value - value);
                if (gap < this.#reach && (!best || gap < best.gap - 1e-6)) best = { gap, shift: line.value - value, line };
            }
            return best;
        };
        const moved = { left: box.left + delta.x, right: box.right + delta.x, top: box.top + delta.y, bottom: box.bottom + delta.y }, x = place(moved.left, moved.right, lines.xs), y = place(moved.top, moved.bottom, lines.ys);
        this.#guides = [];
        const middle = { x: (moved.left + moved.right) / 2, y: (moved.top + moved.bottom) / 2 };
        const result = { x: x ? delta.x + x.shift : delta.x + round(middle.x, this.#step) - middle.x, y: y ? delta.y + y.shift : delta.y + round(middle.y, this.#step) - middle.y };
        if (x) this.#guides.push([{ x: x.line.value, y: Math.min(x.line.from, moved.top) }, { x: x.line.value, y: Math.max(x.line.to, moved.bottom) }]);
        if (y) this.#guides.push([{ x: Math.min(y.line.from, moved.left), y: y.line.value }, { x: Math.max(y.line.to, moved.right), y: y.line.value }]);
        return result;
    }

    // ── What lies under the pointer

    #signs() {
        if (!this.app.view.devices) return [];
        return this.space.items.map(item => this.get(item)).filter(item => hasSign(this.app.itemOf(item.type)));
    }
    get #signSize() { return clamp(5.2 + this.scale * .13, 7, 12); }

    hit(point) {
        const space = this.space, size = this.#signSize / this.scale, reach = 5 / this.scale;
        const sign = this.#signs().filter(item => distance(item, point) < size + reach / 2).sort((a, b) => distance(a, point) - distance(b, point))[0];
        if (sign) return { kind: 'item', element: sign, isSign: true };
        const items = space.items.map(item => this.get(item)).filter(item => { const local = toLocal(point, item); return Math.abs(local.x) <= Math.max(item.width / 2, reach) && Math.abs(local.y) <= Math.max(item.depth / 2, reach); });
        items.sort((a, b) => a.width * a.depth - b.width * b.depth);
        if (items.length && !items[0].spaceId) return { kind: 'item', element: items[0] };
        for (const opening of space.openings) { const now = this.get(opening), wall = this.app.find(now.wallId); if (!wall) continue; const u = this.get(wall), at = project(point, along(u, now.offset - now.width / 2), along(u, now.offset + now.width / 2)); if (at.distance < u.thickness / 2 + reach) return { kind: 'opening', element: now }; }
        const wall = space.walls.map(wall => this.get(wall)).map(wall => ({ wall, gap: project(point, wall.a, wall.b).distance - wall.thickness / 2 })).filter(found => found.gap < reach).sort((a, b) => a.gap - b.gap)[0];
        if (wall) return { kind: 'wall', element: wall.wall };
        if (items.length) return { kind: 'item', element: items[0] };
        for (const route of space.routes) { if (!this.app.view.routes && ['water', 'cable', 'duct'].includes(route.kind)) continue; const { points } = this.get(route); if (points.some((b, i) => i && project(point, points[i - 1], b).distance < reach + (route.kind === 'path' ? .5 : 0))) return { kind: 'route', element: this.get(route) }; }
        const area = space.areas.map(area => this.get(area)).findLast(area => contains(area.points, point));
        return area ? { kind: 'area', element: area } : null;
    }

    /** The points of the selected element that can be pulled. */
    #handles() {
        const all = this.selected();
        if (all.length !== 1 || this.tool !== 'select') return [];
        const [element] = all;
        if (element.a) return [{ kind: 'end', side: 'a', ...element.a, round: true }, { kind: 'end', side: 'b', ...element.b, round: true }];
        if (element.wallId) { const wall = this.get(this.app.find(element.wallId)); return [-1, 1].map(side => ({ kind: 'hole', side, ...along(wall, element.offset + side * element.width / 2) })); }
        if (element.points) {
            const count = element.points.length, isRing = !!element.name;
            return [...element.points.map((point, index) => ({ kind: 'corner', index, ...point })), ...element.points.flatMap((point, index) => { const next = element.points[(index + 1) % count]; return !isRing && index === count - 1 || distance(point, next) * this.scale < 40 ? [] : [{ kind: 'middle', index, x: (point.x + next.x) / 2, y: (point.y + next.y) / 2, small: true }]; })];
        }
        if (!element.width) return [];
        const sizes = element.spaceId || Math.max(element.width, element.depth) * this.scale < 26 ? [] : [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]].map(([sx, sy]) => ({ kind: 'size', sx, sy, ...toPlan({ x: sx * element.width / 2, y: sy * element.depth / 2 }, element) }));
        return [...sizes, { kind: 'turn', round: true, ...toPlan({ x: 0, y: element.depth / 2 + 24 / this.scale }, element) }];
    }
    #handleAt(point) { return this.#handles().filter(handle => distance(handle, point) * this.scale < 9).sort((a, b) => !!a.small - !!b.small)[0]; }

    // ── The pointer

    hover(point, event) {
        this.#over = point;
        const { tool } = this;
        if (tool === 'select') {
            const handle = this.#handleAt(point), found = handle ? null : this.hit(point);
            this.use(handle ? handle.kind === 'turn' ? 'grab' : 'nwse-resize' : found ? found.kind === 'area' ? 'default' : 'move' : 'default');
            const id = found && found.kind !== 'area' ? found.element.id : null;
            if (id !== this.#hover) { this.#hover = id; this.invalidate(); }
            return;
        }
        if (HOLES.has(tool)) this.#ghost = this.#holeAt(point, tool);
        else if (tool === 'place') this.#ghost = this.#thingAt(point, this.app.placed, event);
        else if (tool !== 'hand') this.#hover = LINES.has(tool) && tool !== 'wall' ? this.#routePoint(point, event) : this.#snapPoint(point, event, this.#points.at(-1));
        this.invalidate();
    }

    leave() { this.#over = null; this.#ghost = null; if (!this.#points.length) this.#hover = null; this.#guides = []; this.invalidate(); }

    #routePoint(point, event) {
        // A pipe begins and ends at things: it takes their middle.
        const found = this.tool === 'path' || this.tool === 'fence' ? null : this.hit(point);
        if (found?.kind === 'item') { this.#guides = []; return { x: round(found.element.x), y: round(found.element.y), id: found.element.id }; }
        return this.#snapPoint(point, event, this.#points.at(-1), true);
    }

    #holeAt(point, kind) {
        const found = this.space.walls.map(wall => ({ wall, ...project(point, wall.a, wall.b) })).filter(place => place.distance * this.scale < 26 || place.distance < place.wall.thickness).sort((a, b) => a.distance - b.distance)[0];
        if (!found) return null;
        const length = distance(found.wall.a, found.wall.b), width = Math.min(HOLE_WIDTH[kind], length), offset = clamp(round(found.share * length, this.#step), width / 2, length - width / 2);
        return { wall: found.wall, offset: Math.abs(offset - length / 2) < this.#reach ? length / 2 : offset, width, kind };
    }

    #thingAt(point, type, event) {
        const descriptor = this.app.itemOf(type);
        if (!descriptor) return null;
        const item = { id: 'ghost', type, x: point.x, y: point.y, rotation: this.#turn, width: descriptor.width, depth: descriptor.depth, height: descriptor.height, elevation: descriptor.elevation, values: {} };
        this.#guides = [];
        if (!this.app.view.snap || event?.altKey) return item;
        if (HUGS.has(descriptor.shape)) {
            // Its back goes to the nearest wall.
            const near = this.space.walls.map(wall => ({ wall, ...project(point, wall.a, wall.b) })).sort((a, b) => a.distance - b.distance)[0];
            if (near && near.distance < Math.max(descriptor.depth + near.wall.thickness, 18 / this.scale) && near.distance > 1e-6) {
                const x = (point.x - near.x) / near.distance, y = (point.y - near.y) / near.distance, gap = near.wall.thickness / 2 + descriptor.depth / 2;
                return { ...item, x: round(near.x + x * gap), y: round(near.y + y * gap), rotation: round(Math.atan2(-x, y) * 180 / Math.PI + 360, 1) % 360 };
            }
        }
        const delta = this.#snapBox(boundsOfItem(item), this.#linesFor(new Set()), { x: 0, y: 0 });
        return { ...item, x: round(item.x + delta.x), y: round(item.y + delta.y) };
    }

    dragOver(point, dragged) {
        if (!dragged?.item) return false;
        this.#ghost = this.#thingAt(point, dragged.item, null);
        this.invalidate();
        return true;
    }
    drop(point, dragged) {
        if (!dragged?.item) return;
        const thing = this.#thingAt(point, dragged.item, null);
        this.#ghost = null; this.#guides = [];
        this.app.send('ItemPlaced', dragged.item, thing.x, thing.y, thing.rotation);
        this.invalidate();
    }

    press(point, event) {
        const { tool } = this;
        this.hover(point, event);
        if (tool === 'select') { this.#pressSelect(point, event); return; }
        if (tool === 'measure') { this.#tape = [this.#hover, this.#hover]; return; }
        if (HOLES.has(tool)) { if (this.#ghost) { this.app.send('OpeningPlaced', this.#ghost.wall.id, tool, this.#ghost.offset); if (!event.shiftKey) this.app.send('ToolFinished'); } return; }
        if (tool === 'place') { const thing = this.#ghost; if (thing) { this.app.send('ItemPlaced', thing.type, thing.x, thing.y, thing.rotation); if (!event.shiftKey) this.app.send('ToolFinished'); } return; }
        if (tool === 'room') { this.#points = [this.#hover]; return; }
        const next = this.#hover;
        if (!this.#points.length) { this.#points = [next]; this.#start = next.id ?? null; this.#end = null; }
        else if (tool === 'area' && this.#points.length > 2 && same(next, this.#points[0])) this.#finish();
        else if (tool === 'wall' && this.#points.length > 2 && same(next, this.#points[0])) { this.#points.push(this.#points[0]); this.#finish(); }
        else if (!same(next, this.#points.at(-1))) { this.#points.push(next); if (next.id && next.id !== this.#start) { this.#end = next.id; this.#finish(); } }
        this.invalidate();
    }

    drag(point, start, event) {
        this.#over = point;
        const { tool } = this;
        if (this.#drag) { this.#dragTo(point, start, event); return; }
        if (tool === 'measure' && this.#tape) { this.#tape[1] = this.#snapPoint(point, event, this.#tape[0]); this.invalidate(); }
        else if (tool === 'room' || tool === 'area' && this.#points.length === 1 && Math.hypot(point.sx - start.sx, point.sy - start.sy) > 8) { this.#hover = this.#snapPoint(point, event); this.#marquee = tool; this.invalidate(); }
        else if (tool === 'place' || HOLES.has(tool)) return;
        else this.hover(point, event);
    }

    release(point, start, event) {
        const { tool } = this;
        if (this.#drag) { this.#drop(event); return; }
        if ((tool === 'room' || tool === 'area') && this.#marquee === tool) {
            const [a, b] = [this.#points[0], this.#hover], isRoom = Math.abs(a.x - b.x) > .3 && Math.abs(a.y - b.y) > .3, box = boundsOfPoints([a, b]);
            this.reset();
            if (isRoom) { this.app.send('Drawn', tool, flat([{ x: box.left, y: box.top }, { x: box.right, y: box.top }, { x: box.right, y: box.bottom }, { x: box.left, y: box.bottom }]), null, null); if (!event.shiftKey) this.app.send('ToolFinished'); }
        } else if (tool === 'room') this.reset();
    }

    double(point) {
        if (this.#points.length) { this.#finish(); return; }
        if (this.tool !== 'select') return;
        const found = this.hit(point);
        if (found?.element.spaceId) this.app.send('SpaceOpened', found.element.spaceId);
        else if (found?.isSign) this.app.send('Pressed', found.element.id);
    }

    cancel() { this.app.drafts.clear(); this.#drag = null; this.#marquee = null; this.#guides = []; this.app.redraw(); }

    #pressSelect(point, event) {
        const handle = this.#handleAt(point);
        if (handle) { this.#drag = { kind: handle.kind, handle, element: this.selected()[0], moved: false, lines: this.#linesFor(this.app.selection) }; return; }
        const found = this.hit(point), isAdding = event.shiftKey || event.ctrlKey || event.metaKey;
        if (!found) { this.#drag = { kind: 'marquee', isAdding }; if (!isAdding) this.app.select([]); return; }
        const id = found.element.id, isSelected = this.app.selection.has(id);
        if (!isSelected || isAdding) this.app.select([id], isAdding);
        // The floor of a room is where a marquee begins; a selected piece of ground is moved.
        if (found.kind === 'area' && (!isSelected || found.element.kind === 'room')) { this.#drag = { kind: 'marquee', isAdding, isQuiet: true }; return; }
        const elements = [...this.app.selection].map(id => this.app.find(id)).filter(element => element && !element.from && !element.itemId);
        this.#drag = { kind: 'move', found, wasSelected: isSelected, isAdding, elements, moved: false, lines: this.#linesFor(new Set(elements.map(element => element.id))) };
    }

    #dragTo(point, start, event) {
        const drag = this.#drag;
        if (!drag.moved && Math.hypot(point.sx - start.sx, point.sy - start.sy) < 4) return;
        drag.moved = true;
        const { drafts } = this.app, delta = { x: point.x - start.x, y: point.y - start.y };
        if (drag.kind === 'marquee') { this.#marquee = [start, point]; this.invalidate(); return; }
        drafts.clear();
        this.#guides = [];
        const isFree = !this.app.view.snap || event.altKey;
        if (drag.kind === 'move') this.#move(drag, delta, isFree, point);
        else if (drag.kind === 'turn') {
            const angle = Math.atan2(point.y - drag.element.y, point.x - drag.element.x) * 180 / Math.PI - 90 + 720, step = event.shiftKey ? 45 : isFree ? 1 : 5, near = Math.round(angle / 90) * 90;
            drafts.set(drag.element.id, { ...drag.element, rotation: Math.abs(angle - near) < 6 && !isFree ? near % 360 : round(angle, step) % 360 });
        } else if (drag.kind === 'size') this.#resize(drag, point, isFree);
        else if (drag.kind === 'end') { const other = drag.handle.side === 'a' ? drag.element.b : drag.element.a, now = this.#snapPoint(point, event, other); this.#shift([drag.element[drag.handle.side]], { x: now.x - drag.element[drag.handle.side].x, y: now.y - drag.element[drag.handle.side].y }); }
        else if (drag.kind === 'hole') {
            const { element } = drag, wall = this.app.find(element.wallId), length = distance(wall.a, wall.b), fixed = element.offset - drag.handle.side * element.width / 2, now = clamp(round(project(point, wall.a, wall.b).share * length, isFree ? .001 : .05), 0, length), width = Math.max(.2, (now - fixed) * drag.handle.side);
            drafts.set(element.id, { ...element, width: round(width), offset: round(fixed + drag.handle.side * width / 2) });
        } else if (drag.kind === 'corner' || drag.kind === 'middle') {
            const { element, handle } = drag, now = this.#snapPoint(point, event);
            if (handle.kind === 'corner' && element.kind === 'room') this.#shift([element.points[handle.index]], { x: now.x - handle.x, y: now.y - handle.y });
            else { const points = [...element.points]; handle.kind === 'corner' ? points[handle.index] = now : points.splice(handle.index + 1, 0, now); drafts.set(element.id, { ...element, points }); }
        }
        this.app.redraw();
    }

    #move(drag, delta, isFree, point) {
        const { drafts } = this.app, { elements } = drag, only = elements.length === 1 ? elements[0] : null;
        if (only?.wallId) {
            const wall = this.space.walls.map(wall => ({ wall, ...project(point, wall.a, wall.b) })).sort((a, b) => a.distance - b.distance)[0], length = distance(wall.wall.a, wall.wall.b), half = Math.min(only.width, length) / 2;
            drafts.set(only.id, { ...only, wallId: wall.wall.id, offset: clamp(round(wall.share * length, isFree ? .001 : .05), half, length - half) });
            return;
        }
        if (only?.a) {
            // A wall goes sideways and pulls the walls and the rooms that stand at it.
            const u = directionOf(only), n = { x: -u.y, y: u.x }, along = delta.x * n.x + delta.y * n.y, place = only.a.x * n.x + only.a.y * n.y + along;
            const lines = this.space.walls.filter(wall => wall.id !== only.id && Math.abs(directionOf(wall).x * n.x + directionOf(wall).y * n.y) < .01).map(wall => wall.a.x * n.x + wall.a.y * n.y), near = lines.find(line => Math.abs(line - place) < this.#reach);
            const goal = isFree ? place : near ?? round(place, this.#step), shift = goal - (only.a.x * n.x + only.a.y * n.y);
            this.#shift([only.a, only.b], { x: n.x * shift, y: n.y * shift }, only);
            return;
        }
        const boxes = elements.map(element => this.boundsOf(element)).filter(Boolean), moved = isFree || !boxes.length ? delta : this.#snapBox(join(boxes), drag.lines, delta), ids = new Set(elements.map(element => element.id)), step = point => ({ x: round(point.x + moved.x), y: round(point.y + moved.y) });
        for (const element of elements) {
            if (element.wallId) continue;
            if (element.a) drafts.set(element.id, { ...element, a: step(element.a), b: step(element.b) });
            else if (element.points) drafts.set(element.id, { ...element, points: element.points.map(step) });
            else drafts.set(element.id, { ...element, ...step(element) });
        }
        // The pipes stay at the things they lead to.
        for (const route of this.space.routes) if (!ids.has(route.id) && (ids.has(route.fromId) || ids.has(route.toId))) drafts.set(route.id, { ...route, points: route.points.map((point, i, all) => i === 0 && ids.has(route.fromId) || i === all.length - 1 && ids.has(route.toId) ? step(point) : point) });
    }

    /** Moves corners together with all the walls and the rooms that meet there. */
    #shift(points, delta, segment = null) {
        const { drafts } = this.app, space = this.space, hits = point => points.some(other => same(other, point)) || segment && project(point, segment.a, segment.b).distance < NEAR, moved = point => hits(point) ? { x: round(point.x + delta.x), y: round(point.y + delta.y) } : point;
        for (const wall of space.walls) {
            const a = moved(wall.a), b = moved(wall.b);
            if (a === wall.a && b === wall.b) continue;
            const now = { ...wall, a, b }, length = distance(a, b);
            drafts.set(wall.id, now);
            if (a !== wall.a && b === wall.b || a === wall.a) for (const opening of space.openings) if (opening.wallId === wall.id) {
                const place = project(along(wall, opening.offset), a, b).share * length, half = Math.min(opening.width, length) / 2, offset = round(clamp(place, half, length - half));
                if (Math.abs(offset - opening.offset) > 1e-3) drafts.set(opening.id, { ...opening, offset });
            }
        }
        for (const area of space.areas) if (area.points.some(hits)) drafts.set(area.id, { ...area, points: area.points.map(moved) });
    }

    #resize({ element, handle, lines }, point, isFree) {
        const { sx, sy } = handle, isStraight = element.rotation % 90 === 0;
        let at = point;
        if (!isFree && isStraight) { const box = { left: point.x, right: point.x, top: point.y, bottom: point.y }, delta = this.#snapBox(box, { xs: lines.xs.filter(line => !line.isMiddle), ys: lines.ys.filter(line => !line.isMiddle) }, { x: 0, y: 0 }); at = add(point, delta); }
        const local = toLocal(at, element), size = (side, half, value) => side ? Math.max(.03, side * value + half) : half * 2;
        const width = round(size(sx, element.width / 2, local.x), .01), depth = round(size(sy, element.depth / 2, local.y), .01), shift = turned({ x: sx * (width - element.width) / 2, y: sy * (depth - element.depth) / 2 }, element.rotation);
        this.app.drafts.set(element.id, { ...element, width, depth, x: round(element.x + shift.x), y: round(element.y + shift.y) });
    }

    #drop(event) {
        const drag = this.#drag;
        this.#drag = null; this.#guides = [];
        if (drag.kind === 'marquee') {
            if (Array.isArray(this.#marquee)) {
                const box = boundsOfPoints(this.#marquee), inside = this.space.items.filter(item => overlap(boundsOfItem(item), box)), walls = this.space.walls.filter(wall => { const own = boundsOfPoints([wall.a, wall.b]); return own.left >= box.left && own.right <= box.right && own.top >= box.top && own.bottom <= box.bottom; }), routes = this.space.routes.filter(route => { const own = boundsOfPoints(route.points); return own.left >= box.left && own.right <= box.right && own.top >= box.top && own.bottom <= box.bottom; });
                this.app.select([...inside, ...walls, ...routes].map(element => element.id), drag.isAdding);
            }
            this.#marquee = null; this.invalidate(); return;
        }
        if (!drag.moved) {
            if (drag.kind === 'move' && drag.wasSelected && !drag.isAdding && this.app.selection.size > 1) this.app.select([drag.found.element.id]);
            // While the time goes, a click on a device presses it like a real one.
            if (drag.kind === 'move' && this.app.isRunning && drag.found.isSign && !event.shiftKey && !event.ctrlKey) this.app.send('Pressed', drag.found.element.id);
            return;
        }
        this.app.commit({ move: 'move', turn: 'rotate', size: 'resize', hole: 'resize' }[drag.kind] ?? 'shape');
    }

    // ── Drawing

    draw(context, now, isSmall = false) {
        const { app, space, pixel } = this, { view } = app, time = now / 1000;
        context.fillStyle = colour('plan-paper');
        context.fillRect(0, 0, this.width, this.height);
        if (!space) return;
        const enter = () => { context.save(); context.translate(this.left, this.top); context.scale(this.scale, this.scale); };
        if (view.grid) this.#grid(context, 0);
        enter();
        paintSpace(context, app, space, pixel, { view, time, selected: app.selection });
        context.restore();
        if (isSmall) return;
        if (view.grid && space.kind === 'site') this.#grid(context, 1);
        this.#lights(context, time);
        if (view.dimensions) this.#dimensions(context);
        this.#drawSigns(context, time);
        if (view.names) this.#names(context);
        enter();
        this.#marks(context);
        this.#drafting(context);
        context.restore();
        if (app.walker?.space === space) drawWalker(context, this.x(app.walker.x), this.y(app.walker.y), app.walker.heading, 1.2);
        this.#overlay(context);
        this.#corner(context, view);
    }

    #grid(context, over) {
        const small = [.1, .5, 1, 5, 10, 50].find(step => step * this.scale >= 9) ?? 100, large = small === .1 ? .5 : small === .5 ? 1 : small * 5;
        for (const [step, color] of [[small, 'plan-grid'], [large, 'plan-grid-2']]) {
            context.beginPath();
            const box = over ? [Math.max(0, this.x(0)), Math.max(0, this.y(0)), Math.min(this.width, this.x(this.space.width)), Math.min(this.height, this.y(this.space.depth))] : [0, 0, this.width, this.height], size = step * this.scale;
            for (let x = this.left + Math.ceil((box[0] - this.left) / size) * size; x <= box[2]; x += size) { context.moveTo(Math.round(x) + .5, box[1]); context.lineTo(Math.round(x) + .5, box[3]); }
            for (let y = this.top + Math.ceil((box[1] - this.top) / size) * size; y <= box[3]; y += size) { context.moveTo(box[0], Math.round(y) + .5); context.lineTo(box[2], Math.round(y) + .5); }
            context.strokeStyle = over ? fade(colour('plan-symbol'), step === small ? .05 : .1) : colour(color); context.lineWidth = 1; context.stroke();
        }
    }

    text(context, text, x, y, { size = 11, color = colour('plan-text'), align = 'center', weight = 500, halo = colour('plan-room') } = {}) {
        context.font = `${weight} ${size}px ${colour('font')}`;
        context.textAlign = align; context.textBaseline = 'middle';
        if (halo) { context.strokeStyle = fade(halo, .85); context.lineWidth = 3; context.lineJoin = 'round'; context.strokeText(text, x, y); }
        context.fillStyle = color; context.fillText(text, x, y);
    }

    #names(context) {
        const { app, space } = this, zones = new Map((app.frame?.zones ?? []).map(zone => [zone.id, zone])), spaces = new Map((app.frame?.spaces ?? []).map(item => [item.id, item]));
        const block = (place, title, lines, room) => {
            if (room.width * this.scale < 46 || room.height * this.scale < 24) return;
            context.font = `600 12px ${colour('font')}`;
            const most = room.width * this.scale - 8;
            let name = title;
            while (name.length > 3 && context.measureText(name).width > most) name = name.slice(0, -2).trimEnd() + '…';
            const shown = lines.filter(Boolean).slice(0, room.height * this.scale > 62 ? 2 : room.height * this.scale > 42 ? 1 : 0), top = this.y(place.y) - shown.length * 7.5;
            this.text(context, name, this.x(place.x), top, { size: 12, weight: 600 });
            shown.forEach((line, i) => this.text(context, line, this.x(place.x), top + 15 * (i + 1), { color: colour('plan-text-2'), weight: 400 }));
        };
        for (const area of space.areas.map(area => this.get(area))) {
            if (area.kind !== 'room' && !area.name) continue;
            const box = boundsOfPoints(area.points), zone = zones.get(area.id), climate = zone && space.kind !== 'site' ? [knows(zone, 'temperature') && `${app.number(zone.temperature, 1)} °C`, knows(zone, 'humidity') && `${app.number(zone.humidity, 0)}%`].filter(Boolean).join(' · ') : null;
            block(this.#labelOf(area, box), area.name, [`${app.number(areaOf(area.points), 1)} ${app.text('Units.m2')}`, climate], { width: box.right - box.left, height: box.bottom - box.top });
        }
        for (const item of space.items.map(item => this.get(item))) if (item.spaceId) {
            const box = boundsOfItem(item), state = spaces.get(item.spaceId), label = state?.temperature !== undefined ? `${app.number(state.temperature, 1)} °C` : '';
            if ((box.right - box.left) * this.scale < 40) continue;
            context.font = `600 12px ${colour('font')}`;
            const width = Math.max(context.measureText(item.name).width, 40) + 18, x = this.x(item.x), y = this.y(item.y);
            context.fillStyle = fade(colour('popup'), .88); context.beginPath(); context.roundRect(x - width / 2, y - 17, width, 34, 6); context.fill();
            this.text(context, item.name, x, y - 7, { size: 12, weight: 600, halo: null, color: colour('text') });
            this.text(context, label, x, y + 8, { color: colour('text-2'), weight: 400, halo: null });
        }
    }

    /** The place for the name of a room: in the middle, or beside it when the signs of the devices stand there. */
    #labelOf(area, box) {
        const { space } = this, known = this.#labels.get(area.points);
        if (known && known.space === space && Math.abs(known.scale / this.scale - 1) < .25 && !this.app.drafts.size) return known.place;
        const middle = middleOf(area.points), signs = this.#signs(), wide = 46 / this.scale, tall = 26 / this.scale;
        const isFree = point => [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([x, y]) => contains(area.points, { x: point.x + x * wide, y: point.y + y * tall })) && !signs.some(sign => Math.abs(sign.x - point.x) < wide + 12 / this.scale && Math.abs(sign.y - point.y) < tall + 10 / this.scale);
        let place = middle, best = Infinity;
        if (!isFree(middle)) for (let i = 1; i < 16; i++) for (let j = 1; j < 16; j++) {
            const point = { x: box.left + (box.right - box.left) * i / 16, y: box.top + (box.bottom - box.top) * j / 16 }, away = distance(point, middle);
            if (away < best && isFree(point)) [place, best] = [point, away];
        }
        this.#labels.set(area.points, { space, scale: this.scale, place });
        return place;
    }

    /** A line with the length between two points; the points are in pixels. */
    #measure(context, a, b, text, color = colour('plan-dimension'), isStrong = false) {
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        if (length < 4) return;
        context.strokeStyle = color; context.lineWidth = isStrong ? 1.5 : 1; context.setLineDash([]);
        const x = (b.x - a.x) / length, y = (b.y - a.y) / length;
        context.beginPath(); context.moveTo(a.x, a.y); context.lineTo(b.x, b.y);
        for (const end of [a, b]) { context.moveTo(end.x - (x + y) * 3.5, end.y - (y - x) * 3.5); context.lineTo(end.x + (x + y) * 3.5, end.y + (y - x) * 3.5); }
        context.stroke();
        context.font = `500 11px ${colour('font')}`;
        if (length < context.measureText(text).width + 6 && !isStrong) return;
        context.save();
        context.translate((a.x + b.x) / 2, (a.y + b.y) / 2);
        let angle = Math.atan2(y, x);
        if (angle > Math.PI / 2 - .01 || angle <= -Math.PI / 2 - .01) angle += Math.PI;
        context.rotate(angle);
        this.text(context, text, 0, -8, { color, halo: colour('plan-paper') });
        context.restore();
    }

    #dimensions(context) {
        const { app, space } = this, metres = value => app.number(value, 2), chain = (values, line, isAcross) => {
            for (let i = 1; i < values.length; i++) { const [a, b] = [values[i - 1], values[i]]; this.#measure(context, isAcross ? { x: this.x(a), y: line } : { x: line, y: this.y(a) }, isAcross ? { x: this.x(b), y: line } : { x: line, y: this.y(b) }, metres(b - a)); }
        };
        if (space.kind === 'site') { chain([0, space.width], this.y(0) - 16, true); chain([0, space.depth], this.x(0) - 16, false); return; }
        if (!space.walls.length) return;
        const walls = space.walls.map(wall => this.get(wall)), box = boundsOfPoints(walls.flatMap(wall => [wall.a, wall.b])), half = Math.max(...walls.map(wall => wall.thickness)) / 2, unique = values => [...new Set(values.map(value => round(value, .01)))].sort((a, b) => a - b);
        const xs = unique(walls.filter(wall => Math.abs(wall.a.x - wall.b.x) < NEAR && Math.min(wall.a.y, wall.b.y) < box.top + NEAR).map(wall => wall.a.x)), ys = unique(walls.filter(wall => Math.abs(wall.a.y - wall.b.y) < NEAR && Math.min(wall.a.x, wall.b.x) < box.left + NEAR).map(wall => wall.a.y)), top = this.y(box.top - half), left = this.x(box.left - half);
        if (xs.length > 2) chain(xs, top - 14, true);
        if (ys.length > 2) chain(ys, left - 14, false);
        chain([box.left - half, box.right + half], top - (xs.length > 2 ? 34 : 16), true);
        chain([box.top - half, box.bottom + half], left - (ys.length > 2 ? 34 : 16), false);
    }

    /** The light of the lamps, the warmth of the heaters and the rain of the sprinklers. */
    #lights(context, time) {
        const { app, space } = this, levels = app.frame?.levels ?? {};
        const glow = (item, radius, color, alpha) => { const x = this.x(item.x), y = this.y(item.y), size = radius * this.scale, paint = context.createRadialGradient(x, y, 0, x, y, size); paint.addColorStop(0, fade(color, alpha)); paint.addColorStop(1, fade(color, 0)); context.fillStyle = paint; context.fillRect(x - size, y - size, size * 2, size * 2); };
        context.save();
        // The light of a room stays behind its walls.
        if (space.kind !== 'site' && space.walls.length) { const box = this.bounds(); context.beginPath(); context.rect(this.x(box.left), this.y(box.top), (box.right - box.left) * this.scale, (box.bottom - box.top) * this.scale); context.clip(); }
        for (const item of space.items.map(item => this.get(item))) {
            const level = levels[item.id] ?? 0, descriptor = app.itemOf(item.type);
            if (level < .03 || !descriptor) continue;
            if (descriptor.properties.some(property => property.key === 'lumens')) glow(item, clamp(Math.sqrt(app.valueOf(item, 'lumens')) / 16, 1.2, 9), item.type === 'growLamp' ? '#e27bff' : '#ffd36b', (item.type === 'growLamp' ? .2 : .42) * level);
            else if (['electricHeater', 'radiator', 'heatGun', 'floorHeating'].includes(item.type)) glow(item, Math.max(item.width, item.depth, 1) * .9, '#ff5a30', .4 * level);
            else if (item.type === 'airConditioner') glow(item, 1.8, '#4db8ff', .4 * level);
            else if (item.type === 'sprinkler' || item.type === 'fogger') {
                const radius = item.type === 'sprinkler' ? app.valueOf(item, 'radius') : Math.max(item.width, 1.2) * .7;
                context.strokeStyle = fade('#3f93f0', .55); context.fillStyle = fade('#3f93f0', .1); context.lineWidth = 1;
                const [from, wide] = item.type === 'sprinkler' ? sectorOf(app, item) : [0, TAU];
                context.beginPath(); if (wide < TAU - .01) context.moveTo(this.x(item.x), this.y(item.y)); context.arc(this.x(item.x), this.y(item.y), radius * this.scale, from, from + wide); context.closePath(); context.fill(); context.stroke();
                if (app.isRunning) for (let i = 0; i < 40; i++) { const share = (time * .8 + i * .137) % 1, angle = from + (i * 2.4 + time * .7) % wide; context.beginPath(); context.arc(this.x(item.x) + Math.cos(angle) * share * radius * this.scale, this.y(item.y) + Math.sin(angle) * share * radius * this.scale, 1.6, 0, TAU); context.fillStyle = fade('#5aa7ff', 1 - share); context.fill(); }
            }
        }
        context.restore();
    }

    #drawSigns(context, time) {
        const { app } = this, size = this.#signSize, levels = app.frame?.levels ?? {}, signals = app.frame?.signals ?? {};
        for (const item of this.#signs()) {
            const descriptor = app.itemOf(item.type), x = this.x(item.x), y = this.y(item.y);
            if (x < -40 || y < -40 || x > this.width + 40 || y > this.height + 40) continue;
            const isUnknown = app.unknown.has(item.id), level = levels[item.id] ?? 0, isOn = level > .03 && item.type !== 'tank' && !isUnknown, isMarked = app.isMarked(item.id), isHovered = this.#hover === item.id;
            context.beginPath(); context.arc(x, y, size, 0, TAU);
            context.fillStyle = isOn ? colour('live') : colour('popup'); context.fill();
            context.lineWidth = isMarked ? 2.5 : 1.2; context.strokeStyle = isMarked || isHovered ? colour('accent') : isOn ? colour('live') : colour('edge-strong'); if (isUnknown) context.setLineDash([3, 3]); context.stroke(); context.setLineDash([]);
            const isSpinning = isOn && app.isRunning && descriptor.icon === 'fan';
            drawIcon(context, descriptor.icon, x, y, size * 1.25, isOn ? '#ffffff' : colour(isUnknown ? 'text-3' : 'text-2'), isSpinning ? time * 6 : 0);
            // The ring shows how far a drive is open or how full a tank is.
            if (level > .03 && (level < .97 || item.type === 'tank')) { context.beginPath(); context.arc(x, y, size + 3, -Math.PI / 2, -Math.PI / 2 + TAU * level); context.lineWidth = 2; context.strokeStyle = item.type === 'tank' ? '#3f93f0' : colour('live'); context.stroke(); }
        }
        if (this.scale <= 30) return;
        // The values come after all the signs: beside their sign, or under it when another sign stands there.
        const signs = this.#signs(), names = app.view.names ? this.space.areas.map(area => this.#labelOf(area, boundsOfPoints(area.points))).map(point => [this.x(point.x), this.y(point.y)]) : [];
        for (const item of signs) {
            const port = app.itemOf(item.type).outputs[0], value = signals[item.id]?.[0];
            if (!port || value === undefined || app.unknown.has(item.id) || port.kind === 'level' || port.kind === 'switch' && !value) continue;
            const x = this.x(item.x), y = this.y(item.y), text = port.kind === 'switch' ? app.text('Ports.' + port.key) : app.value(port, value), wide = text.length * 6.5;
            const isFree = (left, middle) => !signs.some(other => other.id !== item.id && Math.abs(this.y(other.y) - middle) < size + 5 && this.x(other.x) + size > left && this.x(other.x) - size < left + wide) && !names.some(([right, top]) => Math.abs(top - middle) < 32 && right + 46 > left && right - 46 < left + wide);
            if (isFree(x + size + 5, y)) this.text(context, text, x + size + 5, y, { align: 'left', color: colour('plan-text'), size: 11, weight: 600 });
            else if (isFree(x - wide / 2, y + size + 9)) this.text(context, text, x, y + size + 9, { color: colour('plan-text'), size: 11, weight: 600 });
        }
    }

    #marks(context) {
        const { app, pixel } = this;
        context.setLineDash([]);
        for (const element of this.selected()) if (element.width && !element.wallId) { trace(context, cornersOf(element)); context.strokeStyle = colour('accent'); context.lineWidth = pixel * 1.6; context.stroke(); }
        // What a chosen sprinkler reaches is seen also while it does not water.
        for (const element of this.selected()) if (element.type === 'sprinkler') {
            const [from, wide] = sectorOf(app, element), radius = app.valueOf(element, 'radius');
            context.beginPath(); if (wide < TAU - .01) context.moveTo(element.x, element.y); context.arc(element.x, element.y, radius, from, from + wide); context.closePath();
            context.fillStyle = fade('#3f93f0', .12); context.fill(); context.strokeStyle = fade('#3f93f0', .8); context.lineWidth = pixel; context.stroke();
        }
        const hovered = typeof this.#hover === 'string' && !app.selection.has(this.#hover) ? app.find(this.#hover) : null;
        if (hovered && this.tool === 'select') {
            context.strokeStyle = fade(colour('accent'), .7); context.lineWidth = pixel * 1.4;
            if (hovered.a) { context.lineWidth = hovered.thickness; context.strokeStyle = fade(colour('accent'), .35); context.beginPath(); context.moveTo(hovered.a.x, hovered.a.y); context.lineTo(hovered.b.x, hovered.b.y); context.stroke(); }
            else if (hovered.points) { trace(context, hovered.points, false); context.stroke(); }
            else if (hovered.wallId) { const wall = app.find(hovered.wallId), a = along(wall, hovered.offset - hovered.width / 2), b = along(wall, hovered.offset + hovered.width / 2); context.lineWidth = wall.thickness; context.strokeStyle = fade(colour('accent'), .35); context.beginPath(); context.moveTo(a.x, a.y); context.lineTo(b.x, b.y); context.stroke(); }
            else { trace(context, cornersOf(hovered)); context.stroke(); }
        }
        if (this.#guides.length) { context.strokeStyle = colour('guide'); context.lineWidth = pixel; context.beginPath(); for (const [a, b] of this.#guides) { context.moveTo(a.x, a.y); context.lineTo(b.x, b.y); } context.stroke(); }
        for (const handle of this.#handles()) {
            const size = (handle.small ? 2.6 : 4) * pixel;
            context.beginPath();
            handle.round || handle.small ? context.arc(handle.x, handle.y, size * 1.15, 0, TAU) : context.rect(handle.x - size, handle.y - size, size * 2, size * 2);
            context.fillStyle = handle.small ? colour('accent') : '#ffffff'; context.fill();
            context.strokeStyle = colour('accent'); context.lineWidth = pixel * 1.5; context.stroke();
        }
    }

    #drafting(context) {
        const { app, pixel, tool } = this, next = this.#hover;
        if (this.#ghost && tool !== 'select' || this.#ghost?.type) {
            const ghost = this.#ghost;
            if (ghost.wall) { const a = along(ghost.wall, ghost.offset - ghost.width / 2), b = along(ghost.wall, ghost.offset + ghost.width / 2); context.strokeStyle = colour('accent'); context.lineWidth = ghost.wall.thickness * 1.1; context.beginPath(); context.moveTo(a.x, a.y); context.lineTo(b.x, b.y); context.stroke(); }
            else { paintItem(context, ghost, app.itemOf(ghost.type), pixel, { alpha: .8 }); trace(context, cornersOf(ghost)); context.strokeStyle = colour('accent'); context.lineWidth = pixel; context.setLineDash([pixel * 4, pixel * 3]); context.stroke(); context.setLineDash([]); }
        }
        if (Array.isArray(this.#marquee)) { const box = boundsOfPoints(this.#marquee); context.fillStyle = fade(colour('accent'), .12); context.strokeStyle = colour('accent'); context.lineWidth = pixel; context.fillRect(box.left, box.top, box.right - box.left, box.bottom - box.top); context.strokeRect(box.left, box.top, box.right - box.left, box.bottom - box.top); }
        if (!next?.x && next?.x !== 0) return;
        context.strokeStyle = colour('accent'); context.fillStyle = fade(colour('accent'), .14); context.lineWidth = pixel * 1.6;
        if ((tool === 'room' || this.#marquee === 'area') && this.#points.length) { const box = boundsOfPoints([this.#points[0], next]); context.fillRect(box.left, box.top, box.right - box.left, box.bottom - box.top); context.strokeRect(box.left, box.top, box.right - box.left, box.bottom - box.top); }
        else if (this.#points.length) {
            const points = [...this.#points, next];
            if (tool === 'wall') { context.lineWidth = .12; context.strokeStyle = fade(colour('accent'), .6); context.lineCap = 'square'; trace(context, points, false); context.stroke(); context.lineCap = 'butt'; }
            else if (tool === 'area') { trace(context, points); context.fill(); context.stroke(); }
            else paintRoute(context, { kind: tool, points }, pixel, { isMarked: true });
        }
        if (tool !== 'select' && tool !== 'hand') { context.beginPath(); context.arc(next.x, next.y, pixel * 4, 0, TAU); context.fillStyle = next.id ? colour('live') : colour('accent'); context.fill(); }
    }

    /** The sizes of what is being drawn or dragged, in pixels. */
    #overlay(context) {
        const { app, tool } = this, metres = value => `${app.number(value, 2)} ${app.text('Units.m')}`, screen = point => ({ x: this.x(point.x), y: this.y(point.y) }), accent = colour('accent');
        if (this.#tape && !same(...this.#tape)) this.#measure(context, screen(this.#tape[0]), screen(this.#tape[1]), metres(distance(...this.#tape)), accent, true);
        const next = this.#hover;
        if (this.#points.length && next?.x !== undefined) {
            if (tool === 'room' || this.#marquee === 'area') { const box = boundsOfPoints([this.#points[0], next]); this.#measure(context, { x: this.x(box.left), y: this.y(box.top) - 8 }, { x: this.x(box.right), y: this.y(box.top) - 8 }, metres(box.right - box.left), accent, true); this.#measure(context, { x: this.x(box.left) - 8, y: this.y(box.top) }, { x: this.x(box.left) - 8, y: this.y(box.bottom) }, metres(box.bottom - box.top), accent, true); }
            else { const last = this.#points.at(-1), length = distance(last, next); if (length > .01) { this.text(context, metres(length) + (this.#points.length > 1 && tool !== 'wall' && tool !== 'area' ? ` · ${metres(lengthOf([...this.#points, next]))}` : ''), (this.x(last.x) + this.x(next.x)) / 2, (this.y(last.y) + this.y(next.y)) / 2 - 12, { color: accent, weight: 600, halo: colour('plan-paper') }); } }
        }
        const drag = this.#drag;
        if (!drag?.moved || drag.kind === 'marquee') return;
        for (const wall of [...app.drafts.values()].filter(element => element.a)) { const a = screen(wall.a), b = screen(wall.b); this.text(context, metres(distance(wall.a, wall.b)), (a.x + b.x) / 2, (a.y + b.y) / 2, { color: accent, weight: 600 }); }
        const now = drag.element && app.drafts.get(drag.element.id);
        if (drag.kind === 'turn' && now) this.text(context, `${app.number(now.rotation, 0)}°`, this.x(now.x), this.y(now.y), { color: accent, weight: 600, size: 13 });
        else if (drag.kind === 'size' && now) this.text(context, `${app.number(now.width, 2)} × ${metres(now.depth)}`, this.x(now.x), this.y(now.y), { color: accent, weight: 600, size: 13 });
        else if (drag.kind === 'hole' && now) { const place = along(app.find(now.wallId), now.offset); this.text(context, metres(now.width), this.x(place.x), this.y(place.y) - 16, { color: accent, weight: 600, size: 13 }); }
        else if (drag.kind === 'move') {
            const items = [...app.drafts.values()].filter(element => element.width && !element.wallId);
            if (items.length) this.#gaps(context, join(items.map(boundsOfItem)), metres);
        }
    }

    /** How far the walls are from a thing that is being moved. */
    #gaps(context, box, metres) {
        const x = (box.left + box.right) / 2, y = (box.top + box.bottom) / 2, found = { left: null, right: null, top: null, bottom: null }, take = (side, value, isNearer) => { if (found[side] === null || isNearer(value, found[side])) found[side] = value; }, less = (a, b) => a < b, more = (a, b) => a > b;
        for (const wall of this.space.walls) {
            const own = boundsOfPoints([wall.a, wall.b]), half = wall.thickness / 2;
            if (own.right - own.left < NEAR && own.top <= y && own.bottom >= y) { if (own.left + half <= box.left + NEAR) take('left', own.left + half, more); if (own.left - half >= box.right - NEAR) take('right', own.left - half, less); }
            if (own.bottom - own.top < NEAR && own.left <= x && own.right >= x) { if (own.top + half <= box.top + NEAR) take('top', own.top + half, more); if (own.top - half >= box.bottom - NEAR) take('bottom', own.top - half, less); }
        }
        if (this.space.kind === 'site') { found.left ??= 0; found.top ??= 0; found.right ??= this.space.width; found.bottom ??= this.space.depth; }
        const line = (a, b) => { const length = Math.abs(b.x - a.x) + Math.abs(b.y - a.y); if (length > .02) this.#measure(context, { x: this.x(a.x), y: this.y(a.y) }, { x: this.x(b.x), y: this.y(b.y) }, metres(length), colour('guide'), true); };
        if (found.left !== null) line({ x: found.left, y }, { x: box.left, y });
        if (found.right !== null) line({ x: box.right, y }, { x: found.right, y });
        if (found.top !== null) line({ x, y: found.top }, { x, y: box.top });
        if (found.bottom !== null) line({ x, y: box.bottom }, { x, y: found.bottom });
    }

    #corner(context, view) {
        // The scale and the north; the values of the colours when the zones are coloured.
        const step = [.1, .2, .5, 1, 2, 5, 10, 20, 50, 100].find(value => value * this.scale >= 50) ?? 200, x = 14, y = this.height - 14, width = step * this.scale, ink = colour('plan-text-2');
        context.strokeStyle = ink; context.lineWidth = 1.5; context.setLineDash([]);
        context.beginPath(); context.moveTo(x, y - 5); context.lineTo(x, y); context.lineTo(x + width, y); context.lineTo(x + width, y - 5); context.stroke();
        this.text(context, `${this.app.number(step, 1)} ${this.app.text('Units.m')}`, x + width / 2, y - 9, { color: ink, halo: colour('plan-paper') });
        const nx = this.width - 22, ny = 26;
        context.beginPath(); context.moveTo(nx, ny - 13); context.lineTo(nx + 6, ny + 7); context.lineTo(nx, ny + 3); context.lineTo(nx - 6, ny + 7); context.closePath(); context.fillStyle = ink; context.fill();
        this.text(context, this.app.text('Canvas.north'), nx, ny + 15, { color: ink, size: 10, halo: colour('plan-paper') });
        const heat = scaleOf(view.heat, this.app.space, this.app.frame);
        if (!heat) return;
        const left = this.width - 172, top = this.height - 20, unit = this.app.text('Units.' + heat.unit);
        context.fillStyle = fade(colour('popup'), .92); context.beginPath(); context.roundRect(left - 10, top - 20, 172, 32, 6); context.fill();
        for (let i = 0; i < 38; i++) { context.fillStyle = heatOf(heat, heat.low + (heat.high - heat.low) * (i / 37) ** (1 / (heat.bend ?? 1))); context.fillRect(left + i * 4, top + 1, 4, 5); }
        this.text(context, `${this.app.number(heat.low, 0)}`, left, top - 9, { align: 'left', color: colour('text-2'), halo: null });
        this.text(context, `${this.app.number(heat.high, 0)} ${unit}`, left + 152, top - 9, { align: 'right', color: colour('text-2'), halo: null });
    }
}
