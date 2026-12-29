// Where the parts and their pins are on the canvas. Ten units are 2.54 mm, the step of the pins.
export const GRID = 10;
export const snap = value => Math.round(value / GRID) * GRID;

/** The point a part turns around: it is on the grid, so the pins stay on it. */
export const centerOf = descriptor => [snap(descriptor.width / 2), snap(descriptor.height / 2)];

const turn = (x, y, rotation) => rotation === 90 ? [-y, x] : rotation === 180 ? [-x, -y] : rotation === 270 ? [y, -x] : [x, y];

/** From the place inside a part to the place on the canvas. */
export function toCanvas(part, descriptor, x, y) { const [cx, cy] = centerOf(descriptor), [dx, dy] = turn(x - cx, y - cy, part.rotation); return [part.x + cx + dx, part.y + cy + dy]; }

/** From the place on the canvas to the place inside a part. */
export function toPart(part, descriptor, x, y) { const [cx, cy] = centerOf(descriptor), [dx, dy] = turn(x - part.x - cx, y - part.y - cy, (360 - part.rotation) % 360); return [cx + dx, cy + dy]; }

export function boundsOf(part, descriptor) {
    const [ax, ay] = toCanvas(part, descriptor, 0, 0), [bx, by] = toCanvas(part, descriptor, descriptor.width, descriptor.height);
    return { left: Math.min(ax, bx), top: Math.min(ay, by), right: Math.max(ax, bx), bottom: Math.max(ay, by) };
}

/** The way a wire leaves a pin: to the nearest edge of the part; [0, 0] for a hole of a breadboard, which it leaves to any side. */
export function exitOf(part, descriptor, pin) {
    if (descriptor.isBreadboard) return [0, 0];
    const { width, height } = descriptor, ways = [[pin.y, 0, -1], [height - pin.y, 0, 1], [pin.x, -1, 0], [width - pin.x, 1, 0]];
    const [, dx, dy] = ways.reduce((best, way) => way[0] < best[0] ? way : best);
    return turn(dx, dy, part.rotation);
}

/** Where the name of a part is written, so that the wires do not cross it: under the part, over it when the pins look down, at the left corner when they look both ways. */
export function labelOf(part, descriptor) {
    if (descriptor.isBreadboard) { const { left, top } = boundsOf(part, descriptor); return { x: left, y: top - 14, align: 'left' }; }
    const box = boundsOf(part, descriptor), ways = descriptor.pins.map(pin => exitOf(part, descriptor, pin)[1]), isDown = ways.includes(1), isUp = ways.includes(-1);
    if (isDown && isUp) return { x: box.left, y: box.bottom + 7, align: 'left' };
    // The rangefinder shows the distance over itself.
    return { x: (box.left + box.right) / 2, y: isDown ? box.top - (descriptor.type === 'hc-sr04' ? 28 : 15) : box.bottom + 7, align: 'center' };
}

/** The distance from a point to a line of points, and the number of its nearest segment. */
export function distanceTo(points, x, y) {
    let best = Infinity, index = -1;
    for (let i = 0; i < points.length - 1; i++) {
        const [ax, ay] = points[i], [bx, by] = points[i + 1], length = (bx - ax) ** 2 + (by - ay) ** 2, t = length ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / length)) : 0;
        const distance = Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay));
        if (distance < best) { best = distance; index = i; }
    }
    return { distance: best, index };
}

/** Takes away the points that lie on a straight line between their neighbours. */
export const simplify = points => points.filter(([x, y], i) => { const a = points[i - 1], b = points[i + 1]; return !a || !b || !((a[0] === x && x === b[0]) || (a[1] === y && y === b[1])); }).filter(([x, y], i, all) => !i || x !== all[i - 1][0] || y !== all[i - 1][1]);
