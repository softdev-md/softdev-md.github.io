// The solid shapes of the walking robot: lists of points with their normals. Centimetres, z looks up.

/** A box with round edges; its middle is at zero. */
export function roundBox(length, width, height, radius) {
    const half = [length / 2, width / 2, height / 2], data = [], index = [], marks = [0, .25, .5, .75, 1], along = size => [...marks.map(mark => -size + radius * mark), ...marks.map(mark => size - radius + radius * mark)];
    for (let axis = 0; axis < 3; axis++) for (const sign of [-1, 1]) {
        const u = (axis + 1) % 3, v = (axis + 2) % 3, us = along(half[u]), vs = along(half[v]), first = data.length / 6;
        for (const a of us) for (const b of vs) {
            const point = []; point[axis] = sign * half[axis]; point[u] = a; point[v] = b;
            const inner = point.map((value, i) => Math.max(radius - half[i], Math.min(half[i] - radius, value))), out = point.map((value, i) => value - inner[i]), size = Math.hypot(...out), normal = out.map(value => value / size);
            data.push(...inner.map((value, i) => value + normal[i] * radius), ...normal);
        }
        for (let i = 0; i + 1 < us.length; i++) for (let j = 0; j + 1 < vs.length; j++) { const at = first + i * vs.length + j; index.push(at, at + 1, at + vs.length, at + 1, at + vs.length + 1, at + vs.length); }
    }
    return { data: new Float32Array(data), index: new Uint16Array(index) };
}

/** What a profile makes when it goes around the axis z. The profile is a list of smooth lines, each one of [radius, z]. */
export function turned(lines, sides = 28) {
    const data = [], index = [];
    for (const line of lines) {
        const first = data.length / 6;
        line.forEach(([radius, z], i) => {
            const [r0, z0] = line[Math.max(0, i - 1)], [r1, z1] = line[Math.min(line.length - 1, i + 1)], size = Math.hypot(r1 - r0, z1 - z0) || 1, out = (z0 - z1) / size, up = (r1 - r0) / size;
            for (let side = 0; side <= sides; side++) { const turn = side / sides * 2 * Math.PI, c = Math.cos(turn), s = Math.sin(turn); data.push(radius * c, radius * s, z, out * c, out * s, up); }
        });
        for (let i = 0; i + 1 < line.length; i++) for (let side = 0; side < sides; side++) { const at = first + i * (sides + 1) + side; index.push(at, at + 1, at + sides + 1, at + 1, at + sides + 2, at + sides + 1); }
    }
    return { data: new Float32Array(data), index: new Uint16Array(index) };
}

const arc = (radius, z, from, to) => Array.from({ length: 9 }, (_, i) => { const turn = (from + (to - from) * i / 8) * Math.PI / 180; return [radius * Math.cos(turn), z + radius * Math.sin(turn)]; });
/** A limb that hangs from zero down and becomes thinner; its ends are round. */
export const limb = (length, top, bottom) => turned([[...arc(top, 0, 90, 0), ...arc(bottom, -length, 0, -90)]]);
/** A motor: a cylinder with flat ends and a small edge; its middle is at zero. */
export const drum = (radius, height) => { const z = height / 2, edge = Math.min(.25, radius / 5); return turned([[[0, z], [radius - edge, z]], [[radius - edge, z], [radius, z - edge]], [[radius, z - edge], [radius, edge - z]], [[radius, edge - z], [radius - edge, -z]], [[radius - edge, -z], [0, -z]]]); };
export const ball = radius => turned([arc(radius, 0, 90, -90)]);
