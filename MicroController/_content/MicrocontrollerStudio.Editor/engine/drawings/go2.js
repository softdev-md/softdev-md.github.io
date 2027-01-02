// The drawing of the Unitree Go2 from its left side, with the legs as they are now.
import { LIGHTS, MONO } from './pen.js';

const BLACK = '#24272d', GRAY = '#a3aabb', WHITE = '#eef1f5', EDGE = '#0d0e10', RADIAN = Math.PI / 180;
/** Points of the drawing in a centimetre; the hips of the front and the rear legs; the length of a thigh. */
const SIZE = 1.95, FRONT = 176, REAR = 176 - 38.68 * SIZE, HIP = 50, BONE = 21.3 * SIZE;

/** A leg from its hip: the angles of the thigh and of the knee, in degrees. */
function leg(pen, x, thigh, knee, isNear) {
    const upper = thigh * RADIAN, lower = (thigh + knee) * RADIAN, kneeX = x - Math.sin(upper) * BONE, kneeY = HIP + Math.cos(upper) * BONE, footX = kneeX - Math.sin(lower) * BONE, footY = kneeY + Math.cos(lower) * BONE, color = isNear ? GRAY : '#6d7482';
    pen.path(`M${kneeX} ${kneeY}L${footX} ${footY}`, null, EDGE, 7); pen.path(`M${kneeX} ${kneeY}L${footX} ${footY}`, null, color, 5.4); pen.path(`M${x} ${HIP}L${kneeX} ${kneeY}`, null, EDGE, 13); pen.path(`M${x} ${HIP}L${kneeX} ${kneeY}`, null, color, 11); pen.dot(footX, footY, 4.4, BLACK, EDGE, .6);
    if (isNear) { pen.dot(x, HIP, 10.5, pen.ball(x, HIP, 10.5, '#dfe3e8', '#8a909b'), EDGE, .8); pen.dot(x, HIP, 5, BLACK, '#000', .6); }
}

export const go2 = {
    go2(pen, d, p, s) {
        const angle = (name, usual) => s?.joints?.[name] ?? usual, legs = (front, rear, isNear) => { leg(pen, REAR, angle(`${rear}_thigh`, 51.6), angle(`${rear}_knee`, -103.1), isNear); leg(pen, FRONT, angle(`${front}_thigh`, 51.6), angle(`${front}_knee`, -103.1), isNear); };
        legs('FR', 'RR', false);
        pen.shadow(REAR - 16, 26, 124, 32, 10); pen.box(REAR - 16, 26, 124, 32, [12, 8, 8, 14], pen.fade(0, 26, 0, 58, '#ffffff', WHITE, '#b9c0ca'), EDGE, .9); pen.box(REAR + 6, 22, 70, 10, 3, BLACK, EDGE, .6); pen.box(REAR - 2, 46, 96, 12, 3, BLACK, EDGE, .6);
        pen.path('M206 30H220Q232 32 231 44Q230 56 216 56H206Z', BLACK, EDGE, .9); pen.dot(222, 42, 5.4, pen.ball(222, 42, 5.4, '#6b707b', '#17181b'), '#000', .6); pen.path('M214 30Q220 24 226 32', null, s?.isDriven ? LIGHTS.blue : '#4d525b', 2.2);
        legs('FL', 'RL', true); pen.text('Go2', (FRONT + REAR) / 2, 39, 11, '#4d525b', { weight: 800 }); pen.text('UNITREE', (FRONT + REAR) / 2, 52, 5.4, '#c3c8d0', { weight: 700 });
        pen.shadow(10, 32, 38, 46, 2); pen.box(10, 32, 38, 46, 2, '#1f4fa0', '#122f61', .8); for (const pin of d.pins) { pen.path(`M0 ${pin.y}H13`, null, '#d9b65a', 2.2); pen.text(pin.name, 17, pin.y, 6, '#dbe6ff', { align: 'left', font: MONO, weight: 600 }); }
        pen.path('M48 55H72Q82 55 84 48', null, EDGE, 4); pen.path('M48 55H72Q82 55 84 48', null, '#4d525b', 2.6); pen.small(42, 74, LIGHTS.green, s?.isOn ? .9 : 0);
    },
};
