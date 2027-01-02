// The drawings of the units of a machine: the battery, the engine with its starter and alternator, the sensors, and what stands on a dashboard.
import { beside } from '../theme.js';
import { MODELS } from '../vehicle/diesel.js';
import { quantity } from '../units.js';
import { bits, cable, chip, darker, leg, metal, module, paler, plastic, round, screw, sheen } from './material.js';
import { LIGHTS, MONO, mix } from './pen.js';

const INK = '#dfe3ea', DARK = '#17181b', IRON = '#5f6b63', CAST = '#8f96a1';
const WIRES = { plus: '#e2352c', ground: '#33363d', high: '#f0c23b', low: '#3f8a4f' }, turned = (pen, x, y, degrees, draw) => { const { c } = pen; c.save(); c.translate(x, y); c.rotate(degrees * Math.PI / 180); draw(); c.restore(); };
const around = (x, y, radius, degrees) => { const at = (degrees - 90) * Math.PI / 180; return [x + Math.cos(at) * radius, y + Math.sin(at) * radius]; };
const note = (pen, x, y, text) => pen.text(text, x, y, 6.6, beside('#c3c8d0'), { weight: 600 });
/** Names beside the pins at the left or at the right edge. */
const names = (pen, pins, x, align, color = INK, size = 6) => { for (const pin of pins) pen.text(pin.name, x, pin.y, size, color, { align, weight: 700 }); };
const bolt = (pen, x, y, color) => { round(pen, x, y, 7, color); pen.dot(x, y, 4, pen.ball(x, y, 4, '#fff6d0', '#d9b65a', '#8f6f22'), '#5d4711', .6); };
/** The plug of a car: a black body with a latch, and the coloured wires that come out of it. */
const plug = (pen, pins, x, colors) => { const top = pins[0].y - 7, height = pins.at(-1).y - top + 7; pins.forEach((pin, i) => cable(pen, `M0 ${pin.y}H${x + 2}`, colors[i], 2.4)); plastic(pen, x, top, 16, height, 2, '#26282d'); pen.box(x + 5, top - 2.5, 6, 3, 1, '#3a3d44', '#08090a', .5); };
/** A hexagon of brass or steel, from the side. */
const hex = (pen, x, y, w, h, color) => { pen.box(x, y, w, h, 1, pen.fade(x, y, x, y + h, darker(color, .2), [.3, paler(color, .5)], [.5, color], darker(color, .4)), darker(color, .55), .7); for (const at of [.3, .7]) pen.path(`M${x} ${y + h * at}H${x + w}`, null, darker(color, .3), .6); };
const thread = (pen, x, y, w, h, color) => { pen.box(x, y, w, h, .8, pen.fade(x, y, x, y + h, darker(color, .2), paler(color, .4), darker(color, .35)), darker(color, .5), .6); if (pen.isFine) for (let at = x + 2; at < x + w; at += 2.2) pen.path(`M${at} ${y}L${at - 1} ${y + h}`, null, darker(color, .45), .5); };

/** The pictures of the warning lamps, as ISO 2575 has them, in a square of 24 points. */
const SYMBOLS = {
    oil: 'M3 11H6L8 9H13L15 11L21 8.5L22 10L15 16H6V13L3 12.5ZM10 9V7M8 7H12M22 13.5V15', battery: 'M3 8H21V18H3ZM6 8V6H9V8M15 8V6H18V8M6 12H10M14 12H18M16 10V14', coolant: 'M12 4V14M12 7H15M12 10H15M10 15A2.5 2.5 0 1 0 14 15M3 18Q5 16 7 18T11 18M13 18Q15 16 17 18T21 18',
    engine: 'M4 10H7V8H10V6H15V8H17L19 10V12H21V17H19V18H9L7 16H4ZM8.5 4.5H16', stop: 'M8 3H16L21 8V16L16 21H8L3 16V8ZM12 7V13M12 16V17', glow: 'M3 12H6C6 7 10 7 10 12S14 17 14 12S18 7 18 12H21', warning: 'M12 4L21 19H3ZM12 10V14M12 16V17',
};
const TONES = { oil: LIGHTS.red, battery: LIGHTS.red, coolant: LIGHTS.red, stop: LIGHTS.red, engine: LIGHTS.orange, glow: LIGHTS.orange, warning: LIGHTS.yellow };
const symbol = (pen, name, x, y, size, color, width = 1.5) => { const { c } = pen; c.save(); c.translate(x, y); c.scale(size / 24, size / 24); pen.path(SYMBOLS[name], null, color, width); c.restore(); };

/** What is written on the gauges: the marks, the unit, the picture, and where the red part begins and ends. */
const SCALES = {
    pressure: { marks: [0, 2, 4, 6, 8, 10], unit: 'bar', icon: 'oil', red: [0, .1] }, temperature: { marks: [40, 60, 80, 100, 120], unit: '°C', icon: 'coolant', red: [.8, 1] },
    fuel: { marks: ['E', '', '½', '', 'F'], unit: 'FUEL', icon: null, red: [0, .1] }, voltage: { marks: [8, 10, 12, 14, 16], unit: 'V', icon: 'battery', red: [0, .35] },
};
const dial = (pen, x, y, radius) => { pen.shadow(x - radius, y - radius, radius * 2, radius * 2, radius, 3); pen.dot(x, y, radius, pen.fade(x - radius, y - radius, x + radius, y + radius, '#f4f6f8', [.3, '#8a909b'], [.6, '#dfe3e8'], '#5b616c'), '#2b2e34', 1); pen.dot(x, y, radius - 4, pen.ball(x, y, radius, '#23262c', '#121316', '#08090a'), '#000', 1); };
const needle = (pen, x, y, long, angle, color = '#ff5a2e') => { const [tx, ty] = around(x, y, long, angle), [bx, by] = around(x, y, -long * .22, angle); pen.path(`M${bx + 1} ${by + 2}L${tx + 1} ${ty + 2}`, null, '#00000066', 2.6); pen.path(`M${bx} ${by}L${tx} ${ty}`, null, color, 2.2); pen.dot(x, y, long * .17, pen.ball(x, y, long * .17, '#5b616c', '#26282d', '#0b0c0e'), '#000', .8); };

const screenOf = (pen, s) => {
    const green = '#9dffb0', line = (text, row, color = green, align = 'left') => pen.text(text, align === 'left' ? 66 : 166, 40 + row * 11, 7, color, { align, font: MONO, weight: 600 }), pair = (name, value, row) => { line(name, row, '#7fb58a'); line(value ?? '—', row, green, 'right'); };
    if (!s || s.state === 'off') return; if (s.state === 'search') { line('SEARCHING...', 1); line('ISO 15765-4', 2, '#7fb58a'); return; }
    const number = (code, unit, digits = 0) => s.values[code] == null ? null : `${s.values[code].toFixed(digits)} ${unit}`;
    if (s.page === 0) { pair('RPM', number(0x0c, ''), 0); pair('SPEED', number(0x0d, 'km/h'), 1); pair('COOLANT', number(0x05, '°C'), 2); pair('LOAD', number(0x04, '%'), 3); pair('BATTERY', number(0x42, 'V', 1), 4); }
    else if (s.page === 1) { line(s.codes === null ? 'READING...' : s.codes.length ? `CODES: ${s.codes.length}` : 'NO CODES', 0, s.codes?.length ? '#ffb547' : green); (s.codes ?? []).slice(0, 8).forEach((code, i) => pen.text(code, 66 + (i % 2) * 50, 51 + (i >> 1) * 11, 8, '#ffb547', { align: 'left', font: MONO, weight: 700 })); }
    else { line('VIN', 0, '#7fb58a'); pen.text(s.vin || '—', 66, 51, 6.6, green, { align: 'left', font: MONO, weight: 600 }); pair('BUS', `${s.speed / 1000}k`, 2); pair('SUPPLY', `${s.volts} V`, 3); }
};

export const vehicle = {
    'car-battery'(pen, d, p, s) {
        pen.still(`${d.type} ${p.system}`, d, pen => {
            for (const [pin, color] of [[d.pins[0], '#e2352c'], [d.pins[1], '#33363d']]) cable(pen, `M${pin.x} 0V18`, color, 5); plastic(pen, 0, 12, 200, 118, 5, '#26282d', '#050506'); pen.box(4, 16, 192, 30, 3, pen.fade(0, 16, 0, 46, '#4a4d55', '#2b2e35'), '#0b0c0e', .8);
            for (let i = 0; i < 6; i++) round(pen, 62 + i * 15, 31, 5, '#3a3d44'); for (const [x, color] of [[40, '#e2352c'], [160, '#454952']]) { pen.box(x - 13, 18, 26, 22, 3, color, darker(color, .5), .8); bolt(pen, x, 28, '#c9ced6'); }
            pen.box(14, 56, 172, 62, 3, pen.fade(14, 56, 186, 118, '#f6f8fa', '#d5dae1'), '#8a909b', .8); pen.box(14, 56, 172, 12, [3, 3, 0, 0], '#d0251c'); pen.text('STARTER BATTERY', 100, 62.5, 7, '#fff', { weight: 800 }); pen.text('+', 24, 28, 12, '#ff8a82', { weight: 800 }); pen.text('−', 176, 28, 12, INK, { weight: 800 });
        });
        pen.text(`${p.system} V`, 62, 92, 24, '#1b1c20', { weight: 800 }); pen.text(`${p.capacity} Ah`, 138, 84, 11, '#33363d', { weight: 700 }); const charge = s?.charge ?? p.charge; pen.box(110, 96, 58, 12, 2, '#1b1c20'); pen.box(112, 98, 54 * charge / 100, 8, 1, charge > 40 ? '#2fb45a' : charge > 15 ? '#f0a93a' : '#e2352c');
        if (s) note(pen, 100, 139, `${s.volts.toFixed(2)} V · ${quantity(+s.current.toFixed(Math.abs(s.current) < 10 ? 1 : 0), 'A')}`);
    },
    fuse(pen, d, p, s) {
        const color = { 5: '#c98a52', 7.5: '#8a5a33', 10: '#e2352c', 15: '#3f8fe8', 20: '#f0c23b', 25: '#e9ecf0', 30: '#3dae5c', 40: '#f08a3b' }[p.rating] ?? '#e9ecf0'; for (const pin of d.pins) leg(pen, `M${pin.x} 26V50`, 5);
        pen.shadow(8, 4, 44, 26, 4); pen.box(8, 4, 44, 26, [5, 5, 2, 2], pen.fade(8, 4, 8, 30, paler(color, .35) + 'e6', color + 'cc'), darker(color, .4), .9); pen.path(s?.isBlown ? 'M20 26V20Q20 15 25 14M40 26V20Q40 15 35 14' : 'M20 26V20Q20 12 30 12T40 20V26', null, '#dfe3e8', 2.4); if (s?.isBlown) pen.dot(30, 15, 5, '#1b1c20b0'); pen.text(p.rating, 30, 23, 8, color === '#e9ecf0' || color === '#f0c23b' ? DARK : '#fff', { weight: 800 });
    },
    'ignition-switch'(pen, d, p, s) {
        pen.still(d.type, d, pen => {
            for (const [i, color] of ['#e2352c', '#f0c23b', '#3f7ee8'].entries()) cable(pen, `M${d.pins[i].x} 84V110`, color, 3); for (const pin of d.pins) pen.text(pin.name, pin.x, 104, 6, beside('#c3c8d0'), { weight: 700 }); plastic(pen, 14, 74, 52, 20, 3, '#26282d'); round(pen, 40, 46, 38, '#3a3d44'); pen.dot(40, 46, 31, pen.fade(12, 18, 68, 74, '#f6f8fa', [.5, '#aab0ba'], '#e3e6eb'), '#5b616c', 1); pen.dot(40, 46, 20, '#1b1c20', '#000', 1);
            [['OFF', -50], ['ON', 0], ['START', 50]].forEach(([name, angle]) => { const [x, y] = around(40, 46, 25.6, angle); pen.text(name, x, y, 4.6, '#1b1c20', { weight: 800 }); });
        });
        const { c } = pen, angle = { off: -50, on: 0, start: 50 }[s?.key ?? p.ignition] ?? 0; c.save(); c.translate(40, 46); c.rotate(angle * Math.PI / 180); pen.box(-15, -5, 30, 10, 4, '#26282d', '#000', .8); pen.box(-3, -17, 6, 34, 2, pen.fade(-3, 0, 3, 0, '#f6f8fa', '#9aa0ab'), '#5b616c', .6); pen.dot(0, -11, 1.6, '#e2352c'); c.restore();
    },
    'car-relay'(pen, d, p, s) {
        pen.still(`${d.type} ${p.system}`, d, pen => {
            for (const pin of d.pins) leg(pen, `M${pin.x} 72V90`, 5); plastic(pen, 2, 0, 96, 76, 5, '#1f2126', '#050506'); pen.box(8, 6, 84, 48, 2, pen.fade(8, 6, 92, 54, '#3a3d45', '#26282d'), '#0b0c0e', .6); pen.text(`${p.system} V  40 A`, 50, 15, 7.5, '#fff', { weight: 800 }); for (const pin of d.pins) pen.text(pin.name, pin.x, 67, 7, INK, { weight: 700 });
            pen.box(16, 30, 14, 12, 1, null, INK, 1); pen.path('M16 42L30 30M16 36H10V54M30 36H36V54M36 54H34M50 54V46M70 54V34H64M90 54V28H78', null, INK, 1);
        });
        pen.path(s?.isOn ? 'M50 46L64 33' : 'M50 46L77 29', null, s?.isOn ? LIGHTS.green : INK, 1.8); if (s?.isOn) pen.glow(23, 36, 16, LIGHTS.green, .5);
    },
    'diesel-engine'(pen, d, p, s) {
        const { cylinders, litres } = MODELS[p.model] ?? MODELS['4H50TIC'], every = 176 / cylinders, middle = i => 50 + every * (i + .5);
        pen.still(`${d.type} ${p.model}`, d, pen => {
            cable(pen, `M262 60H300`, '#e2352c', 3); cable(pen, `M262 80H300`, '#33363d', 3); pen.shadow(46, 50, 192, 128, 5, 4);
            // The block, the head with its cover, the sump and the pipes of the exhaust.
            pen.path('M52 178H226L214 206H66Z', pen.fade(0, 178, 0, 206, '#4a5249', '#23271f'), '#14160f', 1); pen.box(44, 84, 196, 96, 5, pen.fade(0, 84, 0, 180, paler(IRON, .25), IRON, darker(IRON, .35)), '#20251f', 1.2); pen.box(50, 50, 184, 38, 4, pen.fade(0, 50, 0, 88, '#a7afb9', CAST, '#5b626c'), '#33383f', 1); pen.box(60, 30, 164, 24, 7, pen.fade(0, 30, 0, 54, '#3f434b', '#1b1c20'), '#050506', 1); pen.text(`${p.model}  ${litres} L`, 142, 42, 10, '#f0f2f5', { weight: 800 });
            for (let i = 0; i < cylinders; i++) { const x = middle(i); pen.box(x - 7, 56, 14, 20, 2, '#33383f', '#14161a', .8); hex(pen, x - 5, 46, 10, 12, '#c9a04a'); pen.box(x - 14, 96, 28, 56, 4, pen.fade(0, 96, 0, 152, darker(IRON, .1), darker(IRON, .38)), '#20251f', .8); for (const y of [90, 160]) screw(pen, x - 18, y, 3, i * 33); }
            pen.path('M58 24H226', null, '#a9afb9', 5); pen.path('M58 24H226', null, '#f0f2f5', 1.2); for (let i = 0; i < cylinders; i++) pen.path(`M${middle(i)} 24V48`, null, '#a9afb9', 2.2); pen.box(236, 92, 20, 84, 3, pen.fade(236, 0, 256, 0, '#3f434b', '#1b1c20'), '#050506', 1); pen.box(238, 46, 32, 46, 4, pen.fade(238, 46, 270, 92, '#4a4d55', '#1f2126'), '#050506', 1); pen.text('ACT', 254, 54, 6.5, INK, { weight: 800 }); names(pen, d.pins, 283, 'center', beside('#c3c8d0'), 5.4);
        });
        // The flywheel turns; at a high speed the eye sees only a slow shadow of it.
        const { c } = pen, turn = (s?.turned ?? 0) > .4 ? (s.turn * .13) : s?.turn ?? 0; round(pen, 26, 134, 25, '#4a4d55'); c.save(); c.translate(26, 134); c.rotate(turn * Math.PI * 2); for (let i = 0; i < 4; i++) { c.rotate(Math.PI / 2); pen.box(-3.4, -20, 6.8, 11, 3, '#17181b'); } pen.dot(0, -16, 2.2, '#ffd34d'); c.restore(); round(pen, 26, 134, 5, '#c9ced6');
        c.save(); c.translate(254, 74); c.rotate((-38 + (s?.rack ?? 0) * 76) * Math.PI / 180); pen.box(-2.2, -14, 4.4, 17, 2, '#c9ced6', '#5b616c', .6); c.restore(); pen.dot(254, 74, 3.4, '#8a909b', '#33383f', .6);
        pen.box(88, 110, 108, 36, 3, '#0b0c0e', '#3a3d44', 1); pen.text(s ? `${Math.round(s.speed)} rpm` : '— rpm', 142, 122, 13, s?.isRunning ? '#8dff9e' : '#9aa0ab', { font: MONO, weight: 700 }); pen.text(s ? `${Math.round(s.coolant)} °C  ${s.oil.toFixed(1)} bar  ${s.fuel.toFixed(1)} L/h` : '— °C  — bar', 142, 137, 6.6, '#c3c8d0', { font: MONO });
        if (s?.coolant > 105) pen.glow(142, 66, 90, '#ff4a2e', Math.min(.7, (s.coolant - 105) / 20));
    },
    'glow-plugs'(pen, d, p, s) {
        const every = 104 / p.plugs, at = i => 20 + every * (i + .5), heat = Math.min(1, Math.max(0, ((s?.glow ?? 20) - 450) / 450));
        pen.still(`${d.type} ${p.plugs}`, d, pen => {
            cable(pen, 'M0 20H18', '#e2352c', 3); cable(pen, 'M0 70H14', '#33363d', 3); names(pen, d.pins.map(pin => ({ ...pin, y: pin.y - 8 })), 4, 'left', beside('#c3c8d0'));
            pen.box(14, 46, 112, 30, 3, pen.fade(0, 46, 0, 76, '#a7afb9', CAST, '#5b626c'), '#33383f', 1); pen.box(16, 16, 108, 7, 2, pen.fade(0, 16, 0, 23, '#f6d98a', '#c9a04a', '#8f6f22'), '#5d4711', .7);
            for (let i = 0; i < p.plugs; i++) { const x = at(i); pen.box(x - 1.6, 22, 3.2, 10, .6, '#c9ced6'); pen.box(x - 3.2, 30, 6.4, 5, 1, '#eceef2', '#9ba1ab', .5); hex(pen, x - 5.5, 35, 11, 8, '#c9ced6'); pen.box(x - 3.5, 42, 7, 7, 0, '#8a909b', '#5b616c', .5); pen.box(x - 4.5, 49, 9, 24, 4, '#26282d', '#0b0c0e', .7); pen.box(x - 1.5, 49, 3, 19, 1.5, '#6b6f79'); }
        });
        for (let i = 0; i < p.plugs && heat; i++) { pen.box(at(i) - 1.5, 52, 3, 16, 1.5, mix('#b3261e', '#ffd9a0', heat)); pen.glow(at(i), 61, 16, '#ff6a2e', heat * .8); }
        note(pen, 70, 84, s ? `${Math.round(s.glow)} °C   ${Math.round(s.current)} A` : '— °C');
    },
    'can-joystick'(pen, d, p, s) {
        pen.still(d.type, d, pen => {
            d.pins.forEach((pin, i) => cable(pen, `M${pin.x} 146V160`, [WIRES.plus, WIRES.ground, WIRES.high, WIRES.low][i], 2.6)); plastic(pen, 34, 142, 52, 11, 2, '#26282d'); plastic(pen, 2, 2, 116, 142, 12, '#33363d'); for (const [x, y] of [[12, 12], [108, 12], [12, 134], [108, 134]]) screw(pen, x, y, 3.4, x + y);
            pen.dot(60, 58, 43, '#17181b', '#08090a', 1); for (let i = 0; i < 4; i++) pen.dot(60, 58, 40 - i * 5, null, '#3a3d44', 2); pen.text('J1939', 60, 108, 6, INK, { weight: 700 });
        });
        const x = 60 + (s?.x ?? p.horizontal / 100) * 20, y = 58 - (s?.y ?? -p.vertical / 100) * 20; pen.path(`M60 58L${x} ${y}`, null, '#08090a', 18); pen.dot(x + 2, y + 4, 19, '#00000059'); round(pen, x, y, 18, '#26282d', '#050506', 1.2); pen.dot(x, y, 13, pen.fade(x - 12, y - 12, x + 12, y + 12, '#4d525b', '#17181b'), '#08090a', .8); pen.dot(x, y, 5.5, s?.buttons?.[0] ? '#ff8a82' : '#c03d36', '#4a0d0a', .8);
        for (const i of [2, 3, 4]) { const isDown = s?.buttons?.[i - 1]; round(pen, i * 30 - 30, 126, 9, isDown ? '#8ab8ff' : '#4a4f59', '#08090a', .9); pen.text(String(i), i * 30 - 30, 126.5, 8, isDown ? '#0b0c0e' : INK, { weight: 700 }); }
        pen.small(104, 108, s?.isLost ? '#ff5247' : '#4cf07a', s?.isOn ? s.isBusy ? .9 : .4 : 0);
    },
    'can-tilt'(pen, d, p, s) {
        pen.still(`${d.type} ${p.slopeRange}`, d, pen => {
            d.pins.forEach((pin, i) => cable(pen, `M${pin.x} 66V80`, [WIRES.plus, WIRES.ground, WIRES.high, WIRES.low][i], 2.6)); metal(pen, 34, 60, 42, 10, 3); pen.shadow(4, 4, 102, 58, 5, 3); pen.box(4, 4, 102, 58, 5, pen.fade(0, 4, 0, 62, '#c9ced6', '#9aa0ab', '#6f7580'), '#3f434b', 1); for (const [x, y] of [[12, 12], [98, 12], [12, 54], [98, 54]]) screw(pen, x, y, 3.2, x * y);
            pen.dot(38, 33, 21, '#0b0c0e', '#3f434b', 1); pen.text('SLOPE', 80, 16, 6, '#17181b', { weight: 800 }); pen.text(`${p.slopeRange}°`, 80, 54, 6, '#17181b', { weight: 700 });
        });
        const pitch = s?.pitch ?? p.pitch; turned(pen, 38, 33, -pitch, () => { pen.box(-17, -1.4, 34, 2.8, 1.4, '#ffd34d'); pen.path('M17 0L10 -4V4Z', '#ffd34d'); }); pen.path('M19 33H23M53 33H57', null, '#8a909b', 1.2); pen.text(`${pitch.toFixed(1)}°`, 80, 35, 10, '#17181b', { font: MONO, weight: 700 });
        pen.small(64, 54, s?.isLost ? '#ff5247' : '#4cf07a', s?.isOn ? s.isBusy ? .9 : .4 : 0);
    },
    'petrol-engine'(pen, d, p, s) {
        pen.still(d.type, d, pen => {
            cable(pen, 'M236 180H300', '#33363d', 4); pen.text('31', 290, 173, 6, beside('#c3c8d0'), { weight: 700 }); pen.shadow(46, 50, 192, 128, 5, 4); pen.path('M56 176H226L216 206H70Z', pen.fade(0, 176, 0, 206, '#565c66', '#24272d'), '#14160f', 1); pen.box(44, 88, 192, 92, 4, pen.fade(0, 88, 0, 180, '#b6bcc6', CAST, '#565c66'), '#33383f', 1.2); pen.box(50, 54, 180, 36, 3, pen.fade(0, 54, 0, 90, '#dfe3e8', '#9aa0ab'), '#4d535d', 1); pen.box(58, 26, 164, 30, 9, pen.fade(0, 26, 0, 56, '#3f434b', '#17181b'), '#050506', 1);
            pen.text('1.6  16V', 140, 34, 8.5, '#f0f2f5', { weight: 800 }); for (let i = 0; i < 4; i++) { const x = 74 + i * 44; round(pen, x, 47, 5.5, '#26282d'); pen.text(i + 1, x, 47, 6, INK, { weight: 800 }); pen.box(x - 14, 98, 28, 54, 4, pen.fade(0, 98, 0, 152, '#a3a9b4', '#6d737e'), '#4d535d', .8); for (const y of [94, 162]) screw(pen, x - 19, y, 2.6, i * 40); }
            // The intake pipes go to a black manifold in front of the head.
            for (let i = 0; i < 4; i++) pen.path(`M${74 + i * 44} 88V74Q${74 + i * 44} 66 ${84 + i * 44} 66H246`, null, '#08090a', 7); for (let i = 0; i < 4; i++) pen.path(`M${74 + i * 44} 88V74Q${74 + i * 44} 66 ${84 + i * 44} 66H246`, null, '#33363d', 5); pen.box(238, 52, 34, 92, 9, pen.fade(238, 0, 272, 0, '#4a4d55', '#17181b'), '#050506', 1); pen.dot(255, 64, 8, '#0b0c0e', '#4d525b', 1.4);
        });
        const { c } = pen, turn = (s?.turned ?? 0) > .4 ? s.turn * .13 : s?.turn ?? 0; round(pen, 26, 134, 25, '#4a4d55'); c.save(); c.translate(26, 134); c.rotate(turn * Math.PI * 2); for (let i = 0; i < 5; i++) { c.rotate(Math.PI * .4); pen.box(-3, -20, 6, 11, 3, '#17181b'); } pen.dot(0, -16, 2.2, '#ffd34d'); c.restore(); round(pen, 26, 134, 5, '#c9ced6');
        pen.box(80, 106, 120, 44, 3, '#0b0c0e', '#3a3d44', 1); const tell = (text, y, size, color) => pen.text(text, 140, y, size, color, { font: MONO, weight: size > 8 ? 700 : 500 }); tell(s ? `${Math.round(s.speed)} rpm` : '— rpm', 116, 13, s?.isRunning ? '#8dff9e' : '#9aa0ab');
        tell(s ? `${Math.round(s.coolant)} °C  ${s.oil.toFixed(1)} bar  ${s.fuel.toFixed(1)} L/h` : '— °C  — bar', 130, 6.4, '#c3c8d0'); tell(s ? `λ ${s.lambda > 2 ? '—' : s.lambda.toFixed(2)}  ${Math.round(s.torque)} N·m  ${Math.round(s.manifold * 100)} kPa` : 'λ —', 141, 6.4, '#c3c8d0'); if (s?.coolant > 105) pen.glow(142, 66, 90, '#ff4a2e', Math.min(.7, (s.coolant - 105) / 20));
    },
    throttle(pen, d, p, s) {
        pen.still(d.type, d, pen => {
            plastic(pen, 108, 13, 16, 64, 2, '#26282d'); d.pins.forEach((pin, i) => cable(pen, `M122 ${pin.y}H140`, ['#33363d', '#8a5a33', '#e2352c', '#f0c23b', '#3f7ee8', '#42b45c'][i], 2.4)); pen.shadow(6, 8, 96, 100, 8, 3); pen.box(6, 8, 96, 100, 8, pen.fade(6, 8, 102, 108, '#e3e6eb', '#aab0ba', '#6d737e'), '#33383f', 1.2); for (const [x, y] of [[15, 17], [93, 17], [15, 99], [93, 99]]) screw(pen, x, y, 4.5, x + y); pen.box(78, 24, 32, 62, 4, '#26282d', '#08090a', 1); pen.dot(46, 58, 36, '#8a909b', '#33383f', 1.4); pen.dot(46, 58, 32, '#08090a', '#17181b', 1);
        });
        // The plate is seen along the pipe: when it opens, it gets narrow.
        const angle = s?.angle ?? 10; pen.c.save(); pen.c.translate(46, 58); pen.c.scale(1, Math.max(.06, Math.cos(angle * Math.PI / 180))); pen.dot(0, 0, 31, pen.fade(-31, -31, 31, 31, '#f0cf7e', '#c9a04a', '#8f6f22'), '#5d4711', .8); pen.c.restore(); pen.box(13, 56, 66, 4, 2, '#c9ced6', '#5b616c', .5); note(pen, 54, 116, `${Math.round(angle)}°  ⌀${p.throttleBore}`);
    },
    injector(pen, d, p, s) {
        pen.still(`${d.type} ${p.cylinder}`, d, pen => { d.pins.forEach((pin, i) => cable(pen, `M${pin.x} 0V14`, ['#e2352c', '#3f7ee8'][i], 2.4)); plastic(pen, 12, 10, 26, 16, 3, '#26282d'); pen.dot(25, 32, 9, '#26282d', '#08090a', 1); pen.box(15, 32, 20, 26, 3, pen.fade(15, 0, 35, 0, '#3f434b', '#17181b'), '#050506', .8); metal(pen, 19, 58, 12, 12, 1, true); pen.box(17, 69, 16, 4, 2, '#3f9c5a', '#1f5a30', .5); pen.text(p.cylinder, 25, 45, 11, INK, { weight: 800 }); });
        const share = s?.share ?? 0; if (share > 0) { const size = 6 + Math.sqrt(share) * 10; pen.path(`M23 74L${25 - size / 2} ${74 + size}H${25 + size / 2}L27 74Z`, '#ffd34d88'); pen.small(40, 16, LIGHTS.green, .9); } note(pen, 25, 97, `${+(share * 100).toFixed(1)} %`);
    },
    'ignition-coil'(pen, d, p, s) {
        pen.still(`${d.type} ${p.cylinder}`, d, pen => { d.pins.forEach((pin, i) => cable(pen, `M${pin.x} 0V14`, ['#42b45c', '#8a5a33', '#e2352c'][i], 2.4)); plastic(pen, 8, 10, 44, 30, 5, '#26282d'); round(pen, 47, 46, 6, '#c9ced6'); pen.text(p.cylinder, 30, 27, 13, INK, { weight: 800 }); pen.box(20, 40, 20, 46, 3, pen.fade(20, 0, 40, 0, '#4a4d55', '#1b1c20'), '#050506', .8); pen.box(22, 86, 16, 22, 3, pen.fade(22, 0, 38, 0, '#6d2f22', '#a34a36', '#4d1f16'), '#2f120c', .8); metal(pen, 27, 108, 6, 8, 1, true); });
        if (s?.isSparking) { pen.path('M30 115L27 119L33 121L29 126', null, '#bfe0ff', 1.8); pen.glow(30, 121, 18, '#8ec5ff', .9); } note(pen, 30, 137, s?.advance == null ? '— °' : `${Math.round(s.advance)}°`);
    },
    'fuel-pump'(pen, d, p, s) {
        pen.still(d.type, d, pen => { d.pins.forEach((pin, i) => cable(pen, `M${pin.x} 0V18`, ['#e2352c', '#33363d'][i], 3)); pen.box(36, 4, 8, 14, 1, '#c9ced6', '#5b616c', .6); plastic(pen, 10, 14, 60, 18, 4, '#26282d'); pen.box(18, 32, 44, 58, 3, sheen(pen, 18, 32, 44, 58), '#767c87', .9); pen.box(14, 88, 52, 14, 4, '#e9ecf0', '#8a909b', .9); for (let x = 18; x < 64; x += 5) pen.path(`M${x} 90V100`, null, '#aab0ba', .8); });
        if (s?.isOn) pen.small(62, 23, LIGHTS.green, .9); pen.text(`${(s?.pressure ?? 0).toFixed(1)} bar`, 40, 61, 9, DARK, { weight: 800 }); note(pen, 40, 109, s ? quantity(+s.current.toFixed(1), 'A') : '— A');
    },
    'cam-sensor'(pen, d, p, s) {
        pen.still(d.type, d, pen => { plug(pen, d.pins, 12, ['#e2352c', '#42b45c', '#33363d']); pen.box(28, 9, 24, 22, 2, pen.fade(0, 9, 0, 31, '#4a4d55', '#1b1c20'), '#050506', .8); pen.box(34, 2, 12, 8, 2, '#33363d', '#050506', .7); round(pen, 40, 6, 2.4, '#c9ced6'); pen.box(52, 14, 16, 12, [0, 3, 3, 0], pen.fade(0, 14, 0, 26, '#4a4d55', '#17181b'), '#050506', .8); });
        // The ring of the camshaft has a half that the sensor feels.
        pen.dot(80, 20, 9, '#4d535d', '#26282d', .8); pen.path(s?.isOn ? 'M80 11A9 9 0 0 0 80 29Z' : 'M80 11A9 9 0 0 1 80 29Z', s?.isOn ? '#8dff9e' : '#a9afb9'); pen.dot(80, 20, 3, '#17181b');
    },
    'manifold-sensor'(pen, d, p, s) {
        pen.still(d.type, d, pen => { plug(pen, d.pins, 10, ['#33363d', '#3f7ee8', '#e2352c', '#f0c23b']); plastic(pen, 26, 4, 40, 38, 4, '#26282d'); pen.box(66, 16, 16, 14, [0, 3, 3, 0], pen.fade(0, 16, 0, 30, '#4a4d55', '#17181b'), '#050506', .8); pen.box(70, 15, 3, 16, 1, '#3f9c5a'); round(pen, 57, 12, 3.4, '#c9ced6'); });
        pen.text(Math.round((s?.pressure ?? p.airPressure / 100) * 100), 43, 23, 10, INK, { weight: 800 }); pen.text('kPa', 43, 33, 5.6, INK, { weight: 600 }); note(pen, 45, 48, `${Math.round(s?.temperature ?? p.temperature)} °C`);
    },
    'lambda-sensor'(pen, d, p, s) {
        pen.still(d.type, d, pen => { const colors = ['#e9ecf0', '#e9ecf0', '#8a909b', '#33363d']; plug(pen, d.pins, 10, colors); pen.path('M26 25Q46 14 70 25', null, '#08090a', 7); pen.path('M26 25Q46 14 70 25', null, '#33363d', 5); metal(pen, 68, 17, 24, 16, 3); hex(pen, 92, 12, 12, 26, '#c9ced6'); thread(pen, 104, 16, 12, 18, '#aab0ba'); metal(pen, 116, 18, 24, 14, 4); if (pen.isFine) for (const x of [122, 128, 134]) pen.dot(x, 25, 1.6, '#17181b'); });
        if (s) { const share = Math.min(1, Math.max(0, (s.heat - 300) / 500)); if (share) pen.glow(130, 25, 20, '#ff5a2e', share * .7); note(pen, 100, 46, `${s.isHot ? s.volts.toFixed(2) : '—'} V · ${Math.round(s.heat)} °C`); } else note(pen, 100, 46, '— V');
    },
    starter(pen, d, p, s) {
        pen.still(`${d.type} ${p.system}`, d, pen => {
            [['#e2352c', 5], ['#3f7ee8', 2.6], ['#33363d', 5]].forEach(([color, width], i) => cable(pen, `M0 ${d.pins[i].y}H30`, color, width)); pen.shadow(28, 40, 104, 52, 8, 3); pen.box(40, 10, 74, 28, 6, pen.fade(0, 10, 0, 38, '#8a909b', [.3, '#e3e6eb'], '#4d535d'), '#2b2e34', 1); pen.box(28, 40, 104, 52, 9, pen.fade(0, 40, 0, 92, '#4a4d55', [.3, '#7d838e'], [.6, '#33363d'], '#17181b'), '#08090a', 1.2); metal(pen, 128, 46, 16, 40, 4);
            bolt(pen, 34, 30, '#e2352c'); bolt(pen, 34, 50, '#3f7ee8'); bolt(pen, 34, 70, '#454952'); names(pen, d.pins, 48, 'left', '#fff', 7); pen.text(`${p.system} V  2 kW`, 88, 70, 8, '#f0f2f5', { weight: 700 });
        });
        const out = s?.isOn ? 10 : 0; pen.box(142 + out, 54, 12, 24, 2, pen.fade(0, 54, 0, 78, '#f6f8fa', '#9aa0ab', '#5b616c'), '#3a3d44', .8); for (let y = 57; y < 77; y += 4) pen.path(`M${142 + out} ${y}h12`, null, '#4d535d', .9); if (s?.isOn) pen.glow(78, 24, 34, LIGHTS.orange, .6); if (s) note(pen, 84, 104, quantity(Math.round(s.current), 'A'));
    },
    alternator(pen, d, p, s) {
        pen.still(`${d.type} ${p.system}`, d, pen => {
            ['#e2352c', '#3f7ee8', '#42b45c', '#33363d'].forEach((color, i) => cable(pen, `M108 ${d.pins[i].y}H140`, color, i % 3 ? 2.6 : 5)); pen.shadow(8, 8, 104, 104, 52, 3); pen.dot(60, 60, 52, pen.fade(8, 8, 112, 112, '#eef0f3', [.4, '#aab0ba'], '#5b616c'), '#33383f', 1.2);
            for (let i = 0; i < 20; i++) { const [x1, y1] = around(60, 60, 33, i * 18), [x2, y2] = around(60, 60, 46, i * 18); pen.path(`M${x1} ${y1}L${x2} ${y2}`, null, '#26282d', 4); } pen.dot(60, 60, 27, pen.ball(60, 60, 27, '#c9ced6', '#8a909b', '#4d535d'), '#33383f', 1);
            names(pen, d.pins, 124, 'center', beside('#c3c8d0'), 0); for (const pin of d.pins) pen.text(pin.name, 126, pin.y - 7, 6, beside('#c3c8d0'), { weight: 700 });
        });
        pen.text(`${p.system} V`, 60, 55, 10, DARK, { weight: 800 }); pen.text(+p.system === 12 ? '110 A' : '60 A', 60, 67, 8, DARK, { weight: 700 }); if (s?.isCharging) pen.small(60, 78, LIGHTS.green, .9); if (s) note(pen, 60, 122, `${s.volts.toFixed(1)} V · ${quantity(Math.round(s.current), 'A')}`);
    },
    'speed-sensor'(pen, d, p, s) {
        pen.still(d.type, d, pen => { plug(pen, d.pins, 12, ['#e2352c', '#f0c23b', '#33363d']); pen.box(28, 9, 24, 22, 2, pen.fade(0, 9, 0, 31, '#4a4d55', '#1b1c20'), '#050506', .8); pen.box(34, 2, 12, 8, 2, '#33363d', '#050506', .7); round(pen, 40, 6, 2.4, '#c9ced6'); pen.box(52, 12, 22, 16, [0, 4, 4, 0], pen.fade(0, 12, 0, 28, '#4a4d55', '#17181b'), '#050506', .8); });
        // The teeth of the wheel go past the end of the sensor.
        for (let i = 0; i < 4; i++) pen.box(78, 1 + i * 10, 10, 6, 1, s?.isOn && i === 1 ? '#8dff9e' : '#a9afb9', '#5b616c', .6);
    },
    'coolant-sensor'(pen, d, p, s) {
        pen.still(d.type, d, pen => { plug(pen, d.pins, 10, ['#3f7ee8', '#8a5a33']); hex(pen, 26, 13, 14, 24, '#c9a04a'); thread(pen, 40, 17, 14, 16, '#c9a04a'); pen.box(54, 19, 20, 12, [1, 5, 5, 1], pen.fade(0, 19, 0, 31, '#f0cf7e', '#a67c28'), '#6e5313', .7); });
        note(pen, 40, 46, `${Math.round(s?.value ?? p.temperature)} °C`);
    },
    'oil-sender'(pen, d, p, s) {
        pen.still(d.type, d, pen => { ['#f0c23b', '#3f7ee8', '#33363d'].forEach((color, i) => cable(pen, `M0 ${d.pins[i].y}H20`, color, 2.4)); pen.box(16, 8, 34, 44, 5, sheen(pen, 16, 8, 34, 44), '#767c87', .9); pen.box(12, 14, 8, 32, 2, '#26282d', '#050506', .7); hex(pen, 50, 18, 10, 24, '#c9a04a'); thread(pen, 60, 23, 15, 14, '#c9a04a'); names(pen, d.pins, 24, 'left', '#26282d', 6); });
        note(pen, 40, 58, `${(s?.value ?? p.pressure).toFixed(1)} bar`);
    },
    'fuel-sender'(pen, d, p, s) {
        pen.still(d.type, d, pen => { cable(pen, `M${d.pins[0].x} 0V16`, '#f0c23b', 2.4); cable(pen, `M${d.pins[1].x} 0V16`, '#33363d', 2.4); pen.box(6, 12, 50, 8, 2, sheen(pen, 6, 12, 50, 8), '#767c87', .8); metal(pen, 27, 20, 7, 54, 1, true); plastic(pen, 20, 56, 22, 26, 2, '#26282d'); });
        const level = s?.value ?? p.fuelLevel, angle = 145 - level * .9, [x, y] = around(31, 69, 54, angle); pen.box(56, 20, 50, 100, 3, '#7fb4e81a', beside('#8a909b'), .8); pen.box(57, 119 - level * .94, 48, level * .94, 1, '#d9a53c55'); pen.path(`M31 69L${x} ${y}`, null, '#a9afb9', 2); round(pen, 31, 69, 3.4, '#c9ced6'); plastic(pen, x - 7, y - 10, 14, 20, 4, '#3a3d44'); note(pen, 81, 127, `${Math.round(level)} %`);
    },
    pedal(pen, d, p) {
        pen.still(d.type, d, pen => { d.pins.forEach((pin, i) => cable(pen, `M${pin.x} 128V150`, ['#e2352c', '#f0c23b', '#33363d', '#e2352c', '#42b45c', '#33363d'][i], 2.4)); plastic(pen, 18, 108, 76, 26, 4, '#26282d'); plastic(pen, 12, 60, 34, 54, 5, '#33363d'); pen.text('APP', 29, 88, 8, INK, { weight: 800 }); d.pins.forEach(pin => pen.text(pin.name.replace('VCC', '+').replace('SIG', 'S').replace('GND', '−'), pin.x, 121, 4.8, INK, { weight: 700 })); });
        const { c } = pen; c.save(); c.translate(40, 70); c.rotate(p.value * .17 * Math.PI / 180); pen.path('M0 0L42 -34', null, '#08090a', 10); pen.path('M0 0L42 -34', null, '#4a4d55', 8); c.translate(50, -36); c.rotate(.5); plastic(pen, -14, -26, 28, 58, 5, '#26282d', '#050506'); for (let y = -20; y < 28; y += 8) pen.box(-9, y, 18, 3.4, 1.2, '#4d525b'); c.restore(); round(pen, 40, 70, 7, '#8a909b'); note(pen, 24, 48, `${Math.round(p.value)} %`);
    },
    gauge(pen, d, p, s) {
        const scale = SCALES[p.scale], from = -120, sweep = 240, at = share => from + sweep * share;
        pen.still(`${d.type} ${p.scale} ${p.system}`, d, pen => {
            for (const pin of d.pins) leg(pen, `M${pin.x} 112V130`, 2.4); dial(pen, 60, 60, 58); const arc = (a, b, radius) => { const [x1, y1] = around(60, 60, radius, at(a)), [x2, y2] = around(60, 60, radius, at(b)); return `M${x1} ${y1}A${radius} ${radius} 0 0 1 ${x2} ${y2}`; }; pen.path(arc(...scale.red, 48), null, '#e2352c', 4);
            const count = scale.marks.length - 1; for (let i = 0; i <= count * 4; i++) { const isMain = i % 4 === 0, [x1, y1] = around(60, 60, 50, at(i / count / 4)), [x2, y2] = around(60, 60, isMain ? 42 : 46, at(i / count / 4)); pen.path(`M${x1} ${y1}L${x2} ${y2}`, null, '#f4f7ff', isMain ? 1.6 : .8); }
            scale.marks.forEach((mark, i) => { const [x, y] = around(60, 60, 33, at(i / count)); if (mark !== '') pen.text(typeof mark === 'number' && p.scale === 'voltage' ? mark * p.system / 12 : mark, x, y, 9, '#f4f7ff', { weight: 700 }); }); pen.text(scale.unit, 60, 92, 7, '#c3c8d0', { weight: 600 }); if (scale.icon) symbol(pen, scale.icon, 51, 70, 18, '#c3c8d0'); for (const pin of d.pins) pen.text(pin.name, pin.x + 6, 124, 6, beside('#c3c8d0'), { weight: 700 });
        });
        if (s?.light) pen.glow(60, 60, 54, '#ffd9a0', s.light * .35); needle(pen, 60, 60, 44, at(s?.share ?? -.06));
    },
    x27(pen, d, p, s) {
        const at = share => -157.5 + 315 * share;
        pen.still(d.type, d, pen => { for (const pin of d.pins) leg(pen, `M${pin.x} 112V130`, 2.4); dial(pen, 60, 60, 58); for (let i = 0; i <= 35; i++) { const isMain = i % 5 === 0, [x1, y1] = around(60, 60, 51, at(i / 35)), [x2, y2] = around(60, 60, isMain ? 42 : 47, at(i / 35)); pen.path(`M${x1} ${y1}L${x2} ${y2}`, null, i > 27 ? '#ff6a5e' : '#f4f7ff', isMain ? 1.8 : .9); if (isMain) { const [x, y] = around(60, 60, 33, at(i / 35)); pen.text(i / 5, x, y, 9.5, i > 27 ? '#ff6a5e' : '#f4f7ff', { weight: 700 }); } } pen.text('X27.168', 60, 84, 5.6, '#8a909b', { font: MONO }); for (const pin of d.pins) pen.text(pin.name, pin.x, 109, 0, INK); });
        needle(pen, 60, 60, 46, at(s?.share ?? 0));
    },
    'warning-lamp'(pen, d, p, s) {
        const color = TONES[p.symbol], light = s?.light ?? 0; for (const pin of d.pins) leg(pen, `M${pin.x} 46V60`); round(pen, 25, 24, 23, '#3a3d44'); pen.dot(25, 24, 18, light ? pen.ball(25, 24, 18, paler(color, .5 * light), darker(color, .75 - light * .75), darker(color, .85 - light * .5)) : darker(color, .78), '#08090a', .8); symbol(pen, p.symbol, 12.5, 11.5, 25, light > .1 ? '#fff' : paler(color, .05) + '99', 1.7); if (light) pen.glow(25, 24, 44, color, light * .9);
        if (s?.isBurnt) pen.path('M12 11L38 37', null, '#08090a', 2);
    },
    'can-bridge'(pen, d, p, s) {
        const mode = s?.mode ?? 'live', color = mode === 'bad' ? LIGHTS.red : mode === 'record' ? LIGHTS.blue : LIGHTS.green;
        pen.still(d.type, d, pen => {
            pen.shadow(6, 6, 124, 78, 7, 3); plastic(pen, 6, 6, 124, 78, 7, '#2c313b', '#0b0d12'); plastic(pen, 126, 20, 16, 60, 2, '#1f7a46');
            for (const pin of d.pins) { leg(pen, `M142 ${pin.y}H150`, 2.4); screw(pen, 134, pin.y, 4); } names(pen, d.pins, 120, 'right'); pen.box(14, 14, 68, 40, 3, '#0c1017', '#05070a', .8);
            // The excavator on the label: the machine at the other end.
            pen.path('M22 46H44M25 42H41L39 35H30V29H36L39 35M39 36L52 22L62 32L59 39H67L66 33', null, '#f0b429', 1.8); pen.text('CAN · RX ONLY', 48, 64, 6.6, '#cfd6e2', { weight: 700 });
        });
        pen.small(18, 75, color, s ? s.isBusy ? 1 : .4 : 0); pen.box(28, 73, 84, 4, 2, '#11141a'); if (s?.mode === 'record') pen.box(28, 73, Math.max(4, 84 * s.part), 4, 2, LIGHTS.blue); pen.box(88, 20, 12, 6, 1, '#11141a'); pen.box(p.hasEnd ? 94 : 88, 20, 6, 6, 1, '#fff'); pen.text('120Ω', 94, 32, 4.4, '#cfd6e2');
    },
    'obd-socket'(pen, d, p, s) {
        pen.still(`${d.type} ${p.hasScanner}`, d, pen => {
            for (const pin of d.pins) { const isTop = pin.y === 0, used = { 4: '#33363d', 5: '#5b616c', 6: '#f0c23b', 14: '#42b45c', 16: '#e2352c' }[pin.name] ?? '#8a909b'; cable(pen, isTop ? `M${pin.x} 0V16` : `M${pin.x} 130V114`, used, used === '#8a909b' ? 1.4 : 2.6); pen.text(pin.name, pin.x + 5.4, isTop ? 7 : 123, 5.4, beside('#c3c8d0'), { weight: 700 }); }
            pen.shadow(8, 14, 184, 102, 6, 3); pen.path('M14 14H186Q192 14 191 20L181 110Q180 116 174 116H26Q20 116 19 110L9 20Q8 14 14 14Z', pen.fade(0, 14, 0, 116, '#3f434b', '#1b1c20'), '#050506', 1.2);
            if (p.hasScanner) { plastic(pen, 30, 22, 140, 86, 8, '#2f6fd0', '#173f87'); pen.box(58, 29, 114 - 2, 62, 3, '#08110a', '#0b0c0e', 1); pen.text('OBD II', 43, 34, 6.4, '#fff', { weight: 800 }); for (const [y, name, color] of [[52, 'NEXT', '#26282d'], [78, 'CLR', '#c0392b']]) { plastic(pen, 33, y - 9, 20, 18, 4, color); pen.text(name, 43, y, 5.6, '#fff', { weight: 800 }); } }
            else { pen.path('M26 30H174L167 100H33Z', '#0b0c0e', '#3a3d44', 1); for (let i = 0; i < 16; i++) pen.box(37 + (i % 8) * 17, i < 8 ? 42 : 76, 7, 12, 1, '#c9a04a', '#6e5313', .5); pen.text('J1962', 100, 65, 8, '#8a909b', { weight: 700 }); }
        });
        if (p.hasScanner) { screenOf(pen, s); pen.small(64, 99, LIGHTS.green, s?.isBusy ? .9 : 0); pen.text('CAN', 72, 99.5, 4.6, '#dbe6ff', { align: 'left' }); }
    },
};
