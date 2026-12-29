// The things on the field that the robot pushes. Boxes and cans slide and stop at once: at the speed of such robots the friction holds them in less than a millimetre.
// So a push is counted without speeds: the robot goes on, and whatever it has entered moves out of its way, together with what stands behind it. Only balls have a speed and roll on.
import { RADIAN, cornersOf } from './shapes.js';

/** How strongly touching things drag each other along, how fast a rolling ball loses its speed (cm/s²), and what part of it is left after a blow. */
const GRIP = .3, ROLLING = 12, BOUNCE = .5;
/** A push is solved in rounds until nothing is deeper in another thing than this, in centimetres. */
const ROUNDS = 30, SLACK = .01, STUCK = .03;
/** A ball gives way this many times easier than a box of the same mass. */
const EASY = 20;
/** After so many rounds a thing that was reached earlier becomes so many times firmer for the next one: else a long row takes hundreds of rounds. */
const CALM = 6, FIRM = 6;
/** The corners of a round thing for the rays and for the robot that cannot push it. */
const CIRCLE = Array.from({ length: 24 }, (_, i) => [Math.cos(i / 12 * Math.PI) * 1.004, Math.sin(i / 12 * Math.PI) * 1.004]);

const isRound = ({ kind }) => kind === 'can' || kind === 'ball';

/** What takes part in a push. A body without `ease` does not move: a wall, or the robot, whose way is decided before. */
function bodyFrom({ x, y, angle = 0, width, height, kind = 'box', mass = 0 }) {
    const round = isRound({ kind }), ease = mass ? (kind === 'ball' ? EASY : 1) / mass : 0;
    // The friction of the floor holds a thing against a turn like a weight that is so far from the middle.
    const arm = round ? width * width / 9 : (width * width + height * height) / 13;
    return { x, y, angle, width, height, kind, mass, ease, spin: ease / arm, radius: round ? width / 2 : 0, reach: round ? width / 2 : Math.hypot(width, height) / 2, vx: 0, vy: 0, before: { x, y, angle }, corners: null, grip: null };
}

/** Puts a body somewhere at once. */
const put = (body, { x, y, angle }) => { body.x = x; body.y = y; body.angle = angle; body.corners = null; };
const shapeOf = body => body.corners ??= cornersOf(body);

/** The corners of a thing; a round one has many. */
export function outlineOf(body) { const { x, y, width } = body; return isRound(body) ? CIRCLE.map(([a, b]) => [x + a * width / 2, y + b * width / 2]) : cornersOf(body); }

const near = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 < (a.reach + b.reach) ** 2;

/** The face of a shape that another one is least behind: how far it is behind it, and the normal. */
function faceOf(a, b) {
    let best = { gap: -Infinity };
    for (let i = 0; i < a.length; i++) {
        const [x, y] = a[i], [ex, ey] = a[(i + 1) % a.length], length = Math.hypot(ex - x, ey - y), nx = (ey - y) / length, ny = (x - ex) / length; let gap = Infinity;
        for (const [px, py] of b) gap = Math.min(gap, (px - x) * nx + (py - y) * ny);
        if (gap > best.gap) best = { gap, nx, ny, from: a[i], to: a[(i + 1) % a.length] };
    }
    return best;
}

/** Where two bodies touch: the direction from the first to the second, and the points with their depths [x, y, depth]; null when they do not. */
export function touch(a, b) {
    if (!near(a, b)) return null;
    if (a.radius && b.radius) { const dx = b.x - a.x, dy = b.y - a.y, far = Math.hypot(dx, dy), depth = a.radius + b.radius - far, nx = far ? dx / far : 1, ny = far ? dy / far : 0; return depth > 0 ? { nx, ny, points: [[a.x + nx * a.radius, a.y + ny * a.radius, depth]] } : null; }
    if (a.radius) { const found = touch(b, a); return found && { nx: -found.nx, ny: -found.ny, points: found.points }; }
    const shape = shapeOf(a);
    if (b.radius) {
        const { gap, nx, ny, from, to } = faceOf(shape, [[b.x, b.y]]); if (gap >= b.radius) return null;
        // Beside a corner the shortest way goes from the corner, not from the side.
        const along = ((b.x - from[0]) * (to[0] - from[0]) + (b.y - from[1]) * (to[1] - from[1])) / ((to[0] - from[0]) ** 2 + (to[1] - from[1]) ** 2), corner = gap > 0 && along < 0 ? from : gap > 0 && along > 1 ? to : null;
        if (!corner) return { nx, ny, points: [[b.x - nx * gap, b.y - ny * gap, b.radius - gap]] };
        const dx = b.x - corner[0], dy = b.y - corner[1], far = Math.hypot(dx, dy); return far < b.radius ? { nx: dx / far, ny: dy / far, points: [[...corner, b.radius - far]] } : null;
    }
    const other = shapeOf(b), first = faceOf(shape, other); if (first.gap >= 0) return null;
    const second = faceOf(other, shape); if (second.gap >= 0) return null;
    const isSecond = second.gap > first.gap + 1e-3, { nx, ny, from, to } = isSecond ? second : first, corners = isSecond ? shape : other, tx = -ny, ty = nx;
    // The side of the other shape that looks at this face, cut to the width of the face.
    let side = 0, least = Infinity; for (let i = 0; i < corners.length; i++) { const [x, y] = corners[i], [ex, ey] = corners[(i + 1) % corners.length], turn = ((ey - y) * nx + (x - ex) * ny) / Math.hypot(ex - x, ey - y); if (turn < least) { least = turn; side = i; } }
    const p = corners[side], q = corners[(side + 1) % corners.length], place = ([x, y]) => x * tx + y * ty, [low, high] = [place(from), place(to)].sort((x, y) => x - y), pp = place(p), qq = place(q);
    const at = wanted => { const t = qq === pp ? 0 : Math.min(1, Math.max(0, (Math.min(high, Math.max(low, wanted)) - pp) / (qq - pp))); return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; };
    const points = [at(pp), at(qq)].map(([x, y]) => [x, y, (from[0] - x) * nx + (from[1] - y) * ny]).filter(([, , depth]) => depth > 0);
    return points.length ? { nx: isSecond ? -nx : nx, ny: isSecond ? -ny : ny, points } : null;
}

function shift(body, x, y, px, py) { const turn = (px - body.x) * y - (py - body.y) * x; body.x += x * body.ease; body.y += y * body.ease; body.angle += turn * body.spin / RADIAN; body.corners = null; }

/** How far the matter of a body at a point has gone since the beginning of the step. */
function gone({ x, y, angle, before }, px, py) { const turn = (angle - before.angle) * RADIAN; return [x - before.x - turn * (py - y), y - before.y + turn * (px - x)]; }

/** Moves two bodies apart, the easier one more; tells how deep they were in each other. */
function part(a, b, firm = 1) {
    const found = touch(a, b); if (!found || !a.ease && !b.ease) return 0;
    if (firm !== 1) { const { ease, spin } = a; a.ease /= firm; a.spin /= firm; const depth = part(a, b); a.ease = ease; a.spin = spin; return depth; }
    const { nx, ny } = found, ease = a.ease + b.ease; let { points } = found; const arms = points.map(([x, y]) => [(x - a.x) * ny - (y - a.y) * nx, (x - b.x) * ny - (y - b.y) * nx]);
    const stiff = (i, j) => ease + arms[i][0] * arms[j][0] * a.spin + arms[i][1] * arms[j][1] * b.spin;
    let forces = null;
    if (points.length === 2) { const p = stiff(0, 0), q = stiff(1, 1), r = stiff(0, 1), whole = p * q - r * r; if (whole > 1e-9 * p * q) { forces = [(q * points[0][2] - r * points[1][2]) / whole, (p * points[1][2] - r * points[0][2]) / whole]; if (forces.some(force => force < 0)) forces = null; } }
    // One of two points holds nothing: the deeper one does all.
    if (!forces) { const i = points.length === 2 && points[1][2] > points[0][2] ? 1 : 0; points = [points[i]]; forces = [points[0][2] / stiff(i, i)]; }
    for (const [i, [x, y]] of points.entries()) { shift(a, -nx * forces[i], -ny * forces[i], x, y); shift(b, nx * forces[i], ny * forces[i], x, y); }
    for (const [i, [x, y]] of points.entries()) {
        const [ax, ay] = gone(a, x, y), [bx, by] = gone(b, x, y), slip = (by - ay) * nx - (bx - ax) * ny, one = ((x - a.x) * nx + (y - a.y) * ny) ** 2 * a.spin, two = ((x - b.x) * nx + (y - b.y) * ny) ** 2 * b.spin, most = GRIP * forces[i], force = Math.max(-most, Math.min(most, -slip / (ease + one + two)));
        shift(a, ny * force, -nx * force, x, y); shift(b, -ny * force, nx * force, x, y);
    }
    return Math.max(...found.points.map(point => point[2]));
}

export class Things {
    /** All the things, and those that no gripper holds. A body with `grip` 'low' or 'high' goes with the robot; a high one passes over everything but the walls. */
    #list = []; #loose = []; #solids = []; #made = []; #stuck = null;

    /** Takes the things of the field. Those that are the same stay where they were pushed; those that a hand has changed go to their new places. */
    use(things, walls, { width, height }) {
        this.#stuck = null;
        const old = this.#made.map((text, i) => ({ text, body: this.#list[i] })), made = things.map(thing => JSON.stringify(thing));
        this.#list = things.map((thing, i) => {
            const same = old.findIndex(item => item?.text === made[i]); if (same >= 0) { const { body } = old[same]; old[same] = null; return body; }
            const body = bodyFrom(thing), last = things.length === this.#made.length ? this.#list[i] : null, was = last && JSON.parse(this.#made[i]);
            // Another size or mass does not move it.
            if (was && was.x === thing.x && was.y === thing.y && was.angle === thing.angle) put(body, last);
            return body;
        });
        const edge = 100, beyond = [[width / 2, -edge / 2, width + 2 * edge, edge], [width / 2, height + edge / 2, width + 2 * edge, edge], [-edge / 2, height / 2, edge, height + 2 * edge], [width + edge / 2, height / 2, edge, height + 2 * edge]];
        this.#made = made; this.#sort(); this.#solids = [...walls, ...beyond.map(([x, y, width, height]) => ({ x, y, width, height }))].map(bodyFrom);
    }

    #sort() { this.#loose = this.#list.filter(body => !body.grip); this.#stuck = null; }

    /** Where the things are: [x, y, angle]. */
    get places() { return this.#list.map(({ x, y, angle }) => [x, y, angle]); }

    /** Their shapes for the rays of the sensors: what is lifted is above them. */
    get shapes() { return this.#list.filter(body => body.grip !== 'high').map(outlineOf); }
    /** The shapes of what the robot cannot push. */
    get obstacles() { return this.#loose.map(outlineOf); }

    /** The robot, given by the shapes of all its pieces, goes from one place to another and pushes what is in its way. When that is too heavy or stands against a wall, nothing moves and the answer is false. */
    push(from, to, mass, seconds) {
        const robot = this.#robot(from, to); if (!this.#loose.some(body => robot.some(piece => near(piece, body)))) return true;
        // The wheels go on turning at a thing that has not given way: the same push again ends the same.
        if (this.#stuck && [from, to].every((pieces, i) => pieces.length === this.#stuck[i].length && pieces.every((piece, j) => ['x', 'y', 'angle'].every(name => Math.abs(piece[name] - this.#stuck[i][j][name]) < 1e-3)))) return false;
        this.#stuck = null;
        for (const body of this.#loose) body.before = { x: body.x, y: body.y, angle: body.angle };
        const moved = new Set(), deep = this.#solve(robot, moved, ROUNDS); let load = 0;
        for (const body of moved) if (body.kind !== 'ball' && Math.hypot(body.x - body.before.x, body.y - body.before.y) + Math.abs(body.angle - body.before.angle) * RADIAN * body.reach > 1e-3) load += body.mass;
        if (deep > STUCK || load > mass) { for (const body of moved) put(body, body.before); this.#stuck = [from, to]; return false; }
        for (const body of moved) if (body.kind === 'ball') { body.vx += (body.x - body.before.x) / seconds; body.vy += (body.y - body.before.y) / seconds; }
        return true;
    }

    /** A hand has changed something: all that stands in another thing moves out of it. */
    settle(robot) { this.#stuck = null; for (const body of this.#loose) body.before = { x: body.x, y: body.y, angle: body.angle }; this.#solve(this.#robot(robot, robot), new Set(this.#loose), 4 * ROUNDS); }

    /** A hand puts a thing to another place, also out of a gripper. */
    place(index, { x, y, angle }) { const body = this.#list[index]; if (!body) return; put(body, { x, y, angle }); body.vx = body.vy = 0; body.grip = null; this.#sort(); }

    /** The thing that touches both jaws, when it is not heavier than `mass`. */
    between(jaws, mass) { const [one, two] = jaws.map(bodyFrom); return this.#loose.find(body => body.mass <= mass && touch(one, body) && touch(two, body)) ?? null; }
    /** A gripper takes a thing, lifts it or puts it down. */
    hold(body, grip) { body.grip = grip; body.vx = body.vy = 0; this.#sort(); }
    /** A gripper lets a thing go; a ball keeps the speed of the robot. */
    free(body, x = 0, y = 0) { body.grip = null; if (body.kind === 'ball') { body.vx = x; body.vy = y; } this.#sort(); }
    /** What is held goes with the robot. */
    carry(body, pose) { put(body, pose); }
    isHeld(body) { return Boolean(body.grip) && this.#list.includes(body); }
    indexOf(body) { return this.#list.indexOf(body); }

    #robot(from, to) { return to.map((piece, i) => ({ ...bodyFrom({ ...piece, mass: 0 }), before: from[i] })); }

    /** @returns how deep the deepest thing still is in another one */
    #solve(robot, moved, rounds) {
        let deep = 0;
        for (let round = 0; round < rounds; round++) {
            deep = 0; const did = (depth, ...bodies) => { if (!depth) return; deep = Math.max(deep, depth); for (const body of bodies) moved.add(body); };
            for (const body of this.#loose) for (const piece of robot) if (near(piece, body)) did(part(piece, body), body);
            // The set grows while it is gone through: what has been pushed pushes others.
            const done = new Set(); for (const body of moved) { done.add(body); for (const other of this.#loose) if (!done.has(other) && near(body, other)) did(part(body, other, round < CALM ? 1 : FIRM), body, other); }
            for (const body of moved) for (const solid of this.#solids) if (near(solid, body)) did(part(solid, body), body);
            if (deep < SLACK) break;
        }
        return deep;
    }

    /** The balls roll, lose their speed and jump off what they meet. A ball is light: it does not move a box or the robot. @param motion the speed of the robot { x, y, turn } in cm/s and radians a second */
    roll(seconds, place, motion) {
        let robot = null; if (this.#loose.some(body => body.vx || body.vy)) this.#stuck = null;
        for (const ball of this.#loose) {
            const speed = Math.hypot(ball.vx, ball.vy); if (!speed) continue;
            const rest = Math.max(0, speed - ROLLING * seconds) / speed, from = { x: ball.x, y: ball.y }; ball.vx *= rest; ball.vy *= rest; ball.x += ball.vx * seconds; ball.y += ball.vy * seconds; robot ??= this.#robot(place, place);
            let deep = 0;
            for (let round = 0; round < 4; round++) {
                deep = 0;
                for (const other of [...robot, ...this.#loose, ...this.#solids]) {
                    const found = other !== ball && touch(other, ball); if (!found) continue;
                    const { nx, ny, points: [[x, y, depth]] } = found, isBall = other.kind === 'ball', share = isBall ? other.mass / (ball.mass + other.mass) : 1, isRobot = robot.includes(other), vx = isRobot ? motion.x - motion.turn * (y - robot[0].y) : other.vx, vy = isRobot ? motion.y + motion.turn * (x - robot[0].x) : other.vy;
                    deep = Math.max(deep, depth); ball.x += nx * depth; ball.y += ny * depth;
                    const into = (ball.vx - vx) * nx + (ball.vy - vy) * ny; if (into >= 0) continue;
                    const blow = -(1 + BOUNCE) * into; ball.vx += nx * blow * share; ball.vy += ny * blow * share; if (isBall) { other.vx -= nx * blow * (1 - share); other.vy -= ny * blow * (1 - share); }
                }
                if (deep < SLACK) break;
            }
            if (deep > STUCK) Object.assign(ball, from, { vx: 0, vy: 0 });
        }
    }
}
