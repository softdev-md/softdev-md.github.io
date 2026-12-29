// The shapes of the field: a plane in centimetres, x to the right, y down, angles in degrees clockwise. A robot at 0 degrees looks to the right.
export const RADIAN = Math.PI / 180, WALL = 2;

/** The corners of a rectangle around its middle. */
export function cornersOf({ x, y, width, height, angle = 0 }) {
    const c = Math.cos(angle * RADIAN), s = Math.sin(angle * RADIAN), w = width / 2, h = height / 2;
    return [[-w, -h], [w, -h], [w, h], [-w, h]].map(([a, b]) => [x + a * c - b * s, y + a * s + b * c]);
}

/** A wall is a long box: its ends are a little beyond its points, so that walls meet without a gap. */
export function wallBox({ x1, y1, x2, y2 }) { return { x: (x1 + x2) / 2, y: (y1 + y2) / 2, width: Math.hypot(x2 - x1, y2 - y1) + WALL, height: WALL, angle: Math.atan2(y2 - y1, x2 - x1) / RADIAN }; }

export const bodyOf = (robot, pose = robot) => ({ x: pose.x, y: pose.y, width: robot.length, height: robot.width, angle: pose.angle });

/** Where a thing on the robot is in the field. */
export function placeOf(pose, mount, turn = 0) {
    const c = Math.cos(pose.angle * RADIAN), s = Math.sin(pose.angle * RADIAN);
    return { x: pose.x + mount.x * c - mount.y * s, y: pose.y + mount.x * s + mount.y * c, angle: pose.angle + mount.angle + turn };
}

/** The smooth way of a line through its points. */
export function curveOf({ points, isClosed }, steps = 8) {
    const count = points.length; if (count < 3) return points.map(({ x, y }) => [x, y]);
    const at = i => isClosed ? points[(i % count + count) % count] : points[Math.max(0, Math.min(count - 1, i))], curve = [];
    for (let i = 0; i < (isClosed ? count : count - 1); i++) {
        const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
        for (let step = 0; step < steps; step++) { const t = step / steps, of = name => (2 * b[name] + (c[name] - a[name]) * t + (2 * a[name] - 5 * b[name] + 4 * c[name] - d[name]) * t * t + (3 * b[name] - a[name] - 3 * c[name] + d[name]) * t ** 3) / 2; curve.push([of('x'), of('y')]); }
    }
    const last = isClosed ? points[0] : points[count - 1]; curve.push([last.x, last.y]);
    return curve;
}

/** How far a point is from a way of points. */
export function awayFrom(curve, x, y) {
    let least = Infinity;
    for (let i = 0; i < Math.max(1, curve.length - 1); i++) {
        const [ax, ay] = curve[i], [bx, by] = curve[i + 1] ?? curve[i], dx = bx - ax, dy = by - ay, length = dx * dx + dy * dy, t = length ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length)) : 0, away = (ax + dx * t - x) ** 2 + (ay + dy * t - y) ** 2;
        if (away < least) least = away;
    }
    return Math.sqrt(least);
}

/** Leaves out the points of a drawn line that do not change its shape by more than `most` centimetres. */
export function simplified(points, most) {
    if (points.length < 3) return points;
    let far = 0, place = 0; const ends = [points[0], points.at(-1)];
    for (let i = 1; i < points.length - 1; i++) { const away = awayFrom(ends, ...points[i]); if (away > far) { far = away; place = i; } }
    return far <= most ? ends : [...simplified(points.slice(0, place + 1), most), ...simplified(points.slice(place), most).slice(1)];
}

/** How a convex shape has to move to leave another one: [x, y], or null when they do not touch. */
export function wayOut(shape, other) {
    let least = Infinity, way = null;
    for (const corners of [shape, other]) for (let i = 0; i < corners.length; i++) {
        const [ax, ay] = corners[i], [bx, by] = corners[(i + 1) % corners.length], length = Math.hypot(bx - ax, by - ay); if (!length) continue;
        const nx = (by - ay) / length, ny = (ax - bx) / length, along = points => { let from = Infinity, to = -Infinity; for (const [x, y] of points) { const at = x * nx + y * ny; from = Math.min(from, at); to = Math.max(to, at); } return [from, to]; };
        const [a, b] = along(shape), [c, d] = along(other), back = b - c, on = d - a;
        if (back <= 0 || on <= 0) return null;
        if (Math.min(back, on) < least) { least = Math.min(back, on); way = back < on ? [-nx * back, -ny * back] : [nx * on, ny * on]; }
    }
    return way;
}

/** How far a ray goes before it meets one of the shapes. */
export function rayTo(shapes, x, y, angle) {
    const dx = Math.cos(angle * RADIAN), dy = Math.sin(angle * RADIAN); let least = Infinity;
    for (const corners of shapes) for (let i = 0; i < corners.length; i++) {
        const [ax, ay] = corners[i], [bx, by] = corners[(i + 1) % corners.length], ex = bx - ax, ey = by - ay, cross = dx * ey - dy * ex; if (Math.abs(cross) < 1e-9) continue;
        const along = ((ax - x) * ey - (ay - y) * ex) / cross, side = ((ax - x) * dy - (ay - y) * dx) / cross;
        if (along >= 0 && side >= 0 && side <= 1 && along < least) least = along;
    }
    return least;
}
