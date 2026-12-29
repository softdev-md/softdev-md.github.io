// The plane of the plan: metres, x to the east, y to the south, angles clockwise.
export const TAU = Math.PI * 2;
export const NEAR = .02;
export const clamp = (value, low, high) => Math.min(Math.max(value, low), high);
export const round = (value, step = .001) => Math.round(Math.round(value / step) * step * 1e6) / 1e6;
export const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const same = (a, b) => distance(a, b) < NEAR;
export const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });

/** The nearest point of a segment: its place, its share of the length and the distance. */
export function project(point, a, b) {
    const x = b.x - a.x, y = b.y - a.y, length = x * x + y * y, share = length ? clamp(((point.x - a.x) * x + (point.y - a.y) * y) / length, 0, 1) : 0;
    const place = { x: a.x + x * share, y: a.y + y * share };
    return { ...place, share, distance: distance(point, place) };
}

export function contains(points, point) {
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const a = points[i], b = points[j];
        if (a.y > point.y !== b.y > point.y && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
}

export const areaOf = points => Math.abs(points.reduce((sum, a, i) => { const b = points[(i + 1) % points.length]; return sum + a.x * b.y - b.x * a.y; }, 0)) / 2;
export const lengthOf = points => points.reduce((sum, point, i) => i ? sum + distance(points[i - 1], point) : 0, 0);

/** The place farthest from the edges: a name put there does not leave a room of any form. */
const middles = new WeakMap();
export function middleOf(points) {
    if (middles.has(points)) return middles.get(points);
    const box = boundsOfPoints(points), edge = point => Math.min(...points.map((a, i) => project(point, a, points[(i + 1) % points.length]).distance));
    let best = { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 }, score = contains(points, best) ? edge(best) + .05 : -1;
    if (points.length !== 4 || score < 0) for (let i = 1; i < 12; i++) for (let j = 1; j < 12; j++) {
        const point = { x: box.left + (box.right - box.left) * i / 12, y: box.top + (box.bottom - box.top) * j / 12 }, value = contains(points, point) ? edge(point) : -1;
        if (value > score) [best, score] = [point, value];
    }
    middles.set(points, best);
    return best;
}

export const boundsOfPoints = points => ({ left: Math.min(...points.map(p => p.x)), top: Math.min(...points.map(p => p.y)), right: Math.max(...points.map(p => p.x)), bottom: Math.max(...points.map(p => p.y)) });
export const join = boxes => ({ left: Math.min(...boxes.map(b => b.left)), top: Math.min(...boxes.map(b => b.top)), right: Math.max(...boxes.map(b => b.right)), bottom: Math.max(...boxes.map(b => b.bottom)) });
export const overlap = (a, b) => a.left <= b.right && b.left <= a.right && a.top <= b.bottom && b.top <= a.bottom;

export const turned = (point, degrees) => { const angle = degrees * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle); return { x: point.x * cos - point.y * sin, y: point.x * sin + point.y * cos }; };
export const toLocal = (point, item) => turned({ x: point.x - item.x, y: point.y - item.y }, -item.rotation);
export const toPlan = (point, item) => add(turned(point, item.rotation), item);
export const cornersOf = item => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => toPlan({ x: x * item.width / 2, y: y * item.depth / 2 }, item));
export const boundsOfItem = item => boundsOfPoints(cornersOf(item));

/** The box of the walls of a building, or of the whole plot. */
export const footprintOf = space => space.walls.length ? boundsOfPoints(space.walls.flatMap(wall => [wall.a, wall.b])) : { left: 0, top: 0, right: space.width, bottom: space.depth };

export const along = (wall, offset) => { const length = distance(wall.a, wall.b) || 1; return { x: wall.a.x + (wall.b.x - wall.a.x) * offset / length, y: wall.a.y + (wall.b.y - wall.a.y) * offset / length }; };
export const directionOf = wall => { const length = distance(wall.a, wall.b) || 1; return { x: (wall.b.x - wall.a.x) / length, y: (wall.b.y - wall.a.y) / length }; };

/** Whether a wall has a room on one side only; the normal shows to the outside. */
export function outsideOf(space, wall) {
    const u = directionOf(wall), middle = along(wall, distance(wall.a, wall.b) / 2), rooms = space.areas.filter(area => area.kind === 'room');
    if (!rooms.length) {
        const box = footprintOf(space), out = { x: middle.x - (box.left + box.right) / 2, y: middle.y - (box.top + box.bottom) / 2 }, normal = { x: -u.y, y: u.x };
        return normal.x * out.x + normal.y * out.y >= 0 ? normal : { x: u.y, y: -u.x };
    }
    const side = sign => rooms.some(room => contains(room.points, { x: middle.x - u.y * .3 * sign, y: middle.y + u.x * .3 * sign })), one = side(1), other = side(-1);
    return one === other ? null : one ? { x: u.y, y: -u.x } : { x: -u.y, y: u.x };
}

/** Where a sprinkler waters: the first angle and the width of its sector. A thing that is not turned looks to the south. */
export function sectorOf(app, item) { const wide = clamp(app.valueOf(item, 'sector') || 360, 5, 360) * Math.PI / 180; return [(item.rotation + 90) * Math.PI / 180 - wide / 2, wide]; }
