// 4×4 matrices in the order of columns, as WebGL takes them. The space of a composition: pixels, y down, z away from the viewer.

export const identity = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export function multiply(a, b) {
    const out = new Array(16);
    for (let column = 0; column < 4; column++) {
        for (let row = 0; row < 4; row++) {
            out[column * 4 + row] = a[row] * b[column * 4] + a[4 + row] * b[column * 4 + 1] + a[8 + row] * b[column * 4 + 2] + a[12 + row] * b[column * 4 + 3];
        }
    }
    return out;
}

export const translation = (x, y, z = 0) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
export const scaling = (x, y, z = 1) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];

const RADIANS = Math.PI / 180;
export function rotationX(degrees) { const c = Math.cos(degrees * RADIANS), s = Math.sin(degrees * RADIANS); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; }
export function rotationY(degrees) { const c = Math.cos(degrees * RADIANS), s = Math.sin(degrees * RADIANS); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; }
export function rotationZ(degrees) { const c = Math.cos(degrees * RADIANS), s = Math.sin(degrees * RADIANS); return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; }

/** Applies a matrix to a point and divides by the depth. */
export function transformPoint(m, x, y, z = 0) {
    const w = m[3] * x + m[7] * y + m[11] * z + m[15] || 1e-9;
    return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, (m[2] * x + m[6] * y + m[10] * z + m[14]) / w, w];
}

/** Turns a direction of the composition back into the space of a layer or a parent; the depth is left out. */
export function unprojectVector(m, x, y) {
    const determinant = m[0] * m[5] - m[4] * m[1];
    return Math.abs(determinant) < 1e-9 ? [x, y] : [(m[5] * x - m[4] * y) / determinant, (m[0] * y - m[1] * x) / determinant];
}
