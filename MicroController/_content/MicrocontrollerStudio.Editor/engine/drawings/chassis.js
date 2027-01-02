// The drawings of what carries, stops and lights a car.
import { beside } from '../theme.js';
import { quantity } from '../units.js';
import { union } from './hydraulics.js';
import { cable, chip, darker, metal, module, paler, plastic, round, screw, sheen } from './material.js';
import { LIGHTS, MONO } from './pen.js';

const INK = '#dfe3ea', CAST = '#8f96a1', PLUS = '#e2352c', GROUND = '#33363d', HIGH = '#f0c23b', LOW = '#42b45c', SIGNAL = '#3f7ee8';
const note = (pen, x, y, text) => pen.text(text, x, y, 6.6, beside('#c3c8d0'), { weight: 600 }), around = (x, y, radius, degrees) => { const at = (degrees - 90) * Math.PI / 180; return [x + Math.cos(at) * radius, y + Math.sin(at) * radius]; };
const turned = (pen, x, y, degrees, draw) => { const { c } = pen; c.save(); c.translate(x, y); c.rotate(degrees * Math.PI / 180); draw(); c.restore(); };
const pinsOf = (d, names) => names.map(name => d.pins.find(pin => pin.name === name));
/** Wires at the left edge that go into a black plug, with the names of the pins on it. */
const plugged = (pen, pins, x, width, colors) => { const top = pins[0].y - 8, height = pins.at(-1).y - top + 8; pins.forEach((pin, i) => cable(pen, `M0 ${pin.y}H${x + 2}`, colors[i], 2.4)); plastic(pen, x, top, width, height, 2, '#26282d'); for (const pin of pins) pen.text(pin.name, x + width / 2, pin.y, 5.4, INK, { weight: 700 }); };
const speed = value => `${Math.round(Math.abs(value))} ${quantity('', 'km/h').trim()}`;

export const chassis = {
    'brake-pedal'(pen, d, p, s) {
        const place = s?.place ?? p.value / 100;
        pen.still(d.type, d, pen => {
            for (const pin of pinsOf(d, ['MC1', 'MC2'])) union(pen, pin, 'r', 14); plugged(pen, pinsOf(d, ['30', '54']), 8, 16, [PLUS, SIGNAL]); pen.shadow(46, 19, 72, 72, 36, 4);
            // The booster is a drum, and the master cylinder with its reservoir stands before it.
            pen.dot(82, 55, 36, pen.ball(82, 55, 36, '#4a4d55', '#24262b', '#0c0d0f'), '#050506', 1.2); pen.dot(82, 55, 26, null, '#3f434b', 1.4); pen.box(104, 32, 34, 46, 4, pen.fade(0, 32, 0, 78, '#e3e6eb', '#aab0ba', '#6d737e'), '#33383f', 1); plastic(pen, 100, 8, 40, 24, 5, '#e9ecf0', '#8a909b'); pen.box(104, 18, 32, 11, 2, '#e0b63e88'); round(pen, 110, 10, 5, '#26282d');
        });
        turned(pen, 50, 22, -place * 16, () => { pen.path('M0 0L-8 74', null, '#08090a', 9); pen.path('M0 0L-8 74', null, '#5b616c', 7); plastic(pen, -28, 72, 38, 24, 4, '#26282d', '#050506'); for (let x = -23; x < 8; x += 6) pen.box(x, 75, 3, 18, 1, '#4d525b'); }); round(pen, 50, 22, 6, '#c9ced6'); note(pen, 106, 122, `${Math.round(place * 100)} % · ${quantity(Math.round(s?.pressure ?? 0), 'bar')}`);
    },
    'brake-caliper'(pen, d, p, s) {
        pen.still(`${d.type} ${p.piston}`, d, pen => {
            union(pen, d.pins[0], 'b', 20); pen.shadow(8, 4, 92, 92, 46, 4); pen.dot(54, 50, 46, pen.ball(54, 50, 46, '#eef0f3', '#b6bcc6', '#7d838e'), '#4d535d', 1.2); pen.dot(54, 50, 24, pen.ball(54, 50, 24, '#8a909b', '#5b616c', '#33383f'), '#26282d', 1); for (let i = 0; i < 5; i++) { const [x, y] = around(54, 50, 15, i * 72); pen.dot(x, y, 2.8, '#17181b', '#08090a', .5); } pen.dot(54, 50, 7, '#33383f', '#17181b', .8);
            if (pen.isFine) for (let i = 0; i < 30; i++) { const [x, y] = around(54, 50, 28 + i % 3 * 6, i * 12 + 4); pen.dot(x, y, 1.3, '#4d535d'); }
            pen.path('M58 98Q100 92 102 52Q102 40 96 30L80 38Q86 64 62 78L52 84Z', pen.fade(50, 30, 104, 98, '#e85a50', '#b3242a', '#7d151a'), '#3f0a0d', 1.2); pen.text(`⌀${p.piston}`, 82, 72, 7, '#fff', { weight: 800 });
        });
        const torque = s?.torque ?? 0; if (torque > 5) pen.glow(54, 50, 50, '#ff5a2e', Math.min(.6, torque / 3000)); note(pen, 26, 112, s ? quantity(Math.round(torque), 'Nm') : '— Nm');
    },
    'abs-unit'(pen, d, p, s) {
        const WHEELS = ['FL', 'FR', 'RL', 'RR'];
        pen.still(d.type, d, pen => {
            for (const pin of d.pins.filter(({ x }) => x === 0)) cable(pen, `M0 ${pin.y}H14`, pin.name === '30' ? PLUS : pin.name === '31' ? GROUND : pin.name === 'VIO' ? '#f08a2b' : SIGNAL, 2); for (const pin of d.pins.filter(({ x }) => x === 260)) cable(pen, `M246 ${pin.y}H260`, pin.name[0] === 'S' ? SIGNAL : pin.name.endsWith('+') ? '#e9ecf0' : '#8a5a33', 2);
            for (const pin of d.pins.filter(({ y }) => y === 0)) union(pen, pin, 't', 22); for (const pin of d.pins.filter(({ y }) => y === d.height)) union(pen, pin, 'b', 20); plastic(pen, 10, 8, 240, 242, 7, '#26282d'); pen.shadow(54, 18, 152, 222, 5, 3); pen.box(54, 18, 152, 222, 5, pen.fade(54, 18, 206, 240, '#e3e6eb', '#aab0ba', '#767c87'), '#33383f', 1.2);
            for (const pin of d.pins.filter(({ x }) => x === 0)) pen.text(pin.name, 15, pin.y, 6, INK, { align: 'left', weight: 700 }); for (const pin of d.pins.filter(({ x }) => x === 260)) pen.text(pin.name, 245, pin.y, 6, INK, { align: 'right', weight: 700 });
            pen.text('ABS', 130, 50, 16, '#24272d', { weight: 800 }); for (const [x, y] of [[62, 26], [198, 26], [62, 232], [198, 232]]) screw(pen, x, y, 4, x + y); for (const pin of d.pins.filter(({ y }) => y === 0)) pen.text(pin.name, pin.x + (pin.x < 130 ? 16 : -16), 34, 7, '#24272d', { weight: 800 }); WHEELS.forEach((name, i) => pen.text(name, 76 + i * 36, 220, 9, '#24272d', { weight: 800 }));
        });
        // The valves: the upper one is open at rest, the lower one is closed.
        const on = new Set(s?.on ?? []); WHEELS.forEach((wheel, i) => { const x = 76 + i * 36; for (const [y, name, isOpen] of [[92, `I${wheel}`, !on.has(`I${wheel}`)], [130, `O${wheel}`, on.has(`O${wheel}`)]]) { round(pen, x, y, 11, on.has(name) ? '#f0a43a' : '#4a4d55'); pen.path(isOpen ? `M${x} ${y - 6}V${y + 6}` : `M${x - 6} ${y}H${x + 6}`, null, '#fff', 2.4); } pen.text(Math.round(s?.pressures[i] ?? 0), x, 166, 11, '#17181b', { weight: 800 }); pen.text('bar', x, 177, 6, '#33383f', { weight: 600 }); });
        pen.dot(130, 200, 6, s?.hasPump ? LIGHTS.green : '#4a4d55', '#17181b', .8);
    },
    'wheel-sensor'(pen, d, p, s) {
        const angle = (s?.angle ?? 0) * 6;
        pen.still(d.type, d, pen => { cable(pen, 'M0 20H8Q16 20 16 30H26', '#e9ecf0', 2.4); cable(pen, 'M0 40H8Q16 40 16 31H26', '#8a5a33', 2.4); plastic(pen, 22, 20, 22, 20, 4, '#26282d'); plastic(pen, 40, 24, 14, 12, 2, '#33363d'); round(pen, 32, 30, 4, '#c9ced6'); pen.text('+', 6, 13, 7, beside('#c3c8d0'), { weight: 700 }); pen.text('−', 6, 48, 7, beside('#c3c8d0'), { weight: 700 }); });
        // The ring with its magnetic poles in front of the sensor.
        pen.c.save(); pen.c.beginPath(); pen.c.rect(54, 2, 36, 56); pen.c.clip(); for (let i = 0; i < 24; i++) { const from = angle + i * 15, [x1, y1] = around(84, 30, 28, from), [x2, y2] = around(84, 30, 28, from + 15), [x3, y3] = around(84, 30, 18, from + 15), [x4, y4] = around(84, 30, 18, from); pen.path(`M${x1} ${y1}L${x2} ${y2}L${x3} ${y3}L${x4} ${y4}Z`, i % 2 ? '#d8453c' : '#3f7ee8', '#17181b', .4); } pen.c.restore(); pen.small(46, 15, LIGHTS.green, s?.isHigh ? .9 : 0); note(pen, 32, 56, `${Math.round(s?.speed ?? p.shaftSpeed)}`);
    },
    'auto-gearbox'(pen, d, p, s) {
        const lever = s?.lever ?? p.lever;
        pen.still(d.type, d, pen => {
            plugged(pen, d.pins, 10, 26, [PLUS, GROUND, HIGH, LOW]); pen.shadow(48, 20, 100, 132, 10, 4); pen.shadow(150, 46, 96, 92, 20, 4); pen.path('M58 20H140Q150 20 156 28L172 46H226Q246 46 246 66V118Q246 138 226 138H176L160 152H66Q48 152 48 134V38Q48 20 58 20Z', pen.fade(0, 18, 0, 154, '#c9ced6', CAST, '#565c66'), '#33383f', 1.4); for (let y = 36; y < 142; y += 13) pen.path(`M56 ${y}H150`, null, '#4d535d88', 1.6); for (const [x, y] of [[62, 28], [140, 28], [62, 144], [146, 144], [232, 56], [232, 128]]) screw(pen, x, y, 4, x);
            pen.dot(206, 92, 30, pen.ball(206, 92, 30, '#aab0ba', '#7d838e', '#4d535d'), '#26282d', 1.2); pen.dot(206, 92, 11, '#26282d', '#08090a', 1); pen.box(72, 54, 82, 74, 6, '#0b0c0e', '#3a3d44', 1.2);
        });
        ['P', 'R', 'N', 'D'].forEach((name, i) => pen.text(name, 84 + i * 19, 66, 11, name === lever ? '#ffb547' : '#5b616c', { weight: 800 })); pen.text(lever === 'D' ? s?.gear ?? '—' : lever, 102, 93, 24, s?.isOn === false ? '#5b616c' : '#8dff9e', { weight: 800, font: MONO }); if (s?.lock > .5) pen.text('LOCK', 134, 88, 7, '#8dff9e', { weight: 700 });
        pen.text(s ? speed(s.speed) : '—', 113, 118, 9, '#c3c8d0', { weight: 600 }); turned(pen, 206, 92, (s?.speed ?? 0) ? (s.angle ?? 0) : 0, () => { for (let i = 0; i < 3; i++) { const [x, y] = around(0, 0, 20, i * 120); pen.dot(x, y, 4, '#33383f', '#17181b', .6); } });
    },
    steering(pen, d, p, s) {
        pen.still(d.type, d, pen => { d.pins.forEach((pin, i) => { cable(pen, `M${pin.x} 148V170`, [PLUS, GROUND, HIGH, LOW][i], 2.4); pen.text(pin.name, pin.x + 9, 163, 5, beside('#c3c8d0'), { weight: 700 }); }); plastic(pen, 20, 132, 110, 20, 4, '#26282d'); });
        turned(pen, 75, 68, -(s?.angle ?? p.wheelAngle), () => {
            pen.dot(0, 0, 57, null, '#08090a', 13); pen.dot(0, 0, 57, null, '#33363d', 10); if (pen.isFine) pen.dot(0, 0, 59, null, '#5b616c', 1.4); for (const path of ['M-52 -4L-20 -12V14L-50 10Z', 'M52 -4L20 -12V14L50 10Z', 'M-12 16H12L9 54H-9Z']) pen.path(path, pen.fade(0, -12, 0, 54, '#4a4d55', '#1b1c20'), '#050506', 1); pen.dot(0, 2, 24, pen.ball(0, 2, 24, '#4a4d55', '#26282d', '#131417'), '#050506', 1); pen.box(-3, -64, 6, 12, 2, '#e2352c'); pen.text('◆', 0, 2, 12, '#c9ced6');
        });
        note(pen, 75, 142, `${Math.round(s?.angle ?? p.wheelAngle)}°`); pen.text(`${Math.round(s?.angle ?? p.wheelAngle)}°`, 75, 142, 9, INK, { weight: 800 });
    },
    'column-switch'(pen, d, p) {
        pen.still(d.type, d, pen => { d.pins.forEach((pin, i) => cable(pen, `M${pin.x} 88V110`, i ? SIGNAL : GROUND, 2)); plastic(pen, 10, 72, 180, 22, 4, '#26282d'); for (const pin of d.pins) pen.text(pin.name, pin.x, 84, 5.4, INK, { weight: 700 }); pen.shadow(70, 6, 60, 60, 30, 3); pen.dot(100, 36, 30, pen.ball(100, 36, 30, '#4a4d55', '#26282d', '#131417'), '#050506', 1); });
        const up = { off: 0, left: 16, right: -16 }[p.turn], down = { off: 14, slow: -2, fast: -16 }[p.wiper];
        turned(pen, 74, 36, -up, () => { plastic(pen, -66, -7, 62, 14, 6, '#1f2126', '#050506'); pen.text({ off: '○', sideLights: '·D', lowBeam: '≡D', highBeam: '≣D' }[p.lights], -50, 0, 8, p.lights === 'off' ? '#8a909b' : p.lights === 'highBeam' ? '#5b9dff' : '#8dff9e', { weight: 800 }); pen.text('◁▷', -26, 0, 8, p.turn === 'off' ? '#8a909b' : '#8dff9e', { weight: 800 }); });
        turned(pen, 126, 36, -down + 14, () => { plastic(pen, 4, -7, 62, 14, 6, '#1f2126', '#050506'); pen.text({ off: '0', slow: '1', fast: '2' }[p.wiper], 50, 0, 8, p.wiper === 'off' ? '#8a909b' : '#8dff9e', { weight: 800 }); });
        pen.box(88, 26, 24, 20, 4, p.hazard ? '#e2352c' : '#7d1f1a', '#050506', 1); pen.path('M100 30L107 42H93Z', null, '#fff', 1.6);
    },
    'wiper-motor'(pen, d, p, s) {
        const at = s?.place ?? 0;
        pen.still(d.type, d, pen => { plugged(pen, d.pins, 10, 20, [GROUND, LOW, HIGH, PLUS, '#8a5a33']); pen.shadow(36, 64, 72, 46, 10, 3); pen.shadow(94, 60, 56, 56, 28, 3); pen.box(36, 64, 72, 46, 10, sheen(pen, 36, 64, 72, 46), '#4d535d', 1.1); pen.dot(122, 88, 28, pen.ball(122, 88, 28, '#c9ced6', CAST, '#565c66'), '#33383f', 1.2); for (const angle of [30, 150, 270]) { const [x, y] = around(122, 88, 21, angle); screw(pen, x, y, 3.4, angle); } pen.path('M66 52A62 62 0 0 1 180 52', null, beside('#8a909b'), 1); });
        turned(pen, 122, 88, -62 + at * 124, () => { pen.path('M0 0V-52', null, '#08090a', 5); pen.path('M0 0V-52', null, '#33363d', 3.4); pen.box(-2.6, -82, 5.2, 46, 2, '#17181b', '#050506', .8); }); round(pen, 122, 88, 7, '#26282d'); note(pen, 72, 122, `${Math.round(s?.speed ?? 0)} ${quantity('', 'rpm').trim()}`);
    },
    'door-lock'(pen, d, p, s) {
        const isLocked = s?.isLocked ?? p.startsLocked, isOpen = s?.isOpen ?? p.isOpen;
        pen.still(d.type, d, pen => { plugged(pen, d.pins, 10, 24, [SIGNAL, LOW, GROUND, HIGH, '#e9ecf0']); pen.shadow(36, 8, 84, 84, 6, 3); pen.box(36, 8, 84, 84, 6, pen.fade(36, 8, 120, 92, '#e3e6eb', '#aab0ba', '#6d737e'), '#33383f', 1.2); for (const [x, y] of [[45, 17], [111, 17], [45, 83], [111, 83]]) screw(pen, x, y, 4, x + y); pen.path('M120 40H96Q88 50 96 60H120Z', '#17181b', '#08090a', 1); });
        // The claw holds the striker of the body while the door is shut.
        turned(pen, 92, 50, isOpen ? -70 : 0, () => { pen.path('M-16 -14A21 21 0 0 1 16 -14L8 -6A11 11 0 1 0 8 6L16 14A21 21 0 1 1 -16 -14Z', '#5b616c', '#17181b', 1); }); if (!isOpen) round(pen, 100, 50, 5, '#e3e6eb'); const color = isLocked ? LIGHTS.red : LIGHTS.green; pen.box(50, 48, 18, 15, 2, color, darker(color, .6), 1); pen.path(isLocked ? 'M53 48V43A6 6 0 0 1 65 43V48' : 'M53 48V41A6 6 0 0 1 64 38', null, color, 2.6);
    },
    'smart-switch'(pen, d, p, s) {
        pen.still(d.type, d, pen => { module(pen, d, '#14508a'); pen.header(d.pins.filter(({ x }) => x === 0).map(({ y }) => ({ x: 7, y }))); pen.header(d.pins.filter(({ x }) => x === 140).map(({ y }) => ({ x: 133, y }))); for (const { name, x, y } of d.pins) pen.text(name, x ? 124 : 16, y, 5.6, '#fff', { align: x ? 'right' : 'left', weight: 700 }); chip(pen, 50, 38, 38, 54, 'BTS724', { pitch: 5 }); });
        for (let i = 0; i < 4; i++) pen.small(96, 30 + i * 20, s?.isBad[i] ? LIGHTS.red : LIGHTS.green, s?.isBad[i] || s?.on[i] ? .95 : 0);
    },
};
