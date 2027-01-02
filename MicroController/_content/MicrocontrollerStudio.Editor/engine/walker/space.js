// Matrices of 4×4 by columns, as WebGL takes them.
export const identity = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
export const times = (a, b) => { const out = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return out; };
export const moved = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
/** Turns around an axis of the coordinates, in degrees: 0 is x, 1 is y, 2 is z. */
export function turnedBy(axis, degrees) { const c = Math.cos(degrees * Math.PI / 180), s = Math.sin(degrees * Math.PI / 180), out = identity(), u = (axis + 1) % 3, v = (axis + 2) % 3; out[u * 4 + u] = out[v * 4 + v] = c; out[u * 4 + v] = s; out[v * 4 + u] = -s; return out; }
/** The place of a body: where it is, and its quaternion w, x, y, z. */
export const placed = (x, y, z, [w, i, j, k]) => [1 - 2 * (j * j + k * k), 2 * (i * j + w * k), 2 * (i * k - w * j), 0, 2 * (i * j - w * k), 1 - 2 * (i * i + k * k), 2 * (j * k + w * i), 0, 2 * (i * k + w * j), 2 * (j * k - w * i), 1 - 2 * (i * i + j * j), 0, x, y, z, 1];
export const pointOf = matrix => matrix.slice(12, 15);

/** What a camera sees that looks at a point from a distance; `yaw` and `pitch` are in degrees. */
export function camera(target, yaw, pitch, distance, aspect) {
    const a = yaw * Math.PI / 180, b = pitch * Math.PI / 180, back = [Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), Math.sin(b)], right = [-Math.sin(a), Math.cos(a), 0], up = [-Math.cos(a) * Math.sin(b), -Math.sin(a) * Math.sin(b), Math.cos(b)], eye = target.map((value, i) => value + back[i] * distance);
    const dot = axis => -(axis[0] * eye[0] + axis[1] * eye[1] + axis[2] * eye[2]), view = [right[0], up[0], back[0], 0, right[1], up[1], back[1], 0, right[2], up[2], back[2], 0, dot(right), dot(up), dot(back), 1];
    // A tall narrow panel sees as much from side to side as a wide one sees from top to bottom.
    const focus = 2.4 * Math.min(1, aspect), near = 2, far = 6000; return { eye, back, focus, matrix: times([focus / aspect, 0, 0, 0, 0, focus, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0], view) };
}
