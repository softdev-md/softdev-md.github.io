// The drawings of the hydraulics: the tank, the pumps, the valves, the cylinder, the motor and the sensors of pressure and angle.
import { beside } from '../theme.js';
import { quantity } from '../units.js';
import { cable, darker, metal, paler, plastic, round, screw, sheen } from './material.js';
import { LIGHTS, MONO } from './pen.js';

const INK = '#dfe3ea', DARK = '#17181b', CAST = '#77808c', BLOCK = '#4d5560', BRASS = '#c9a04a', HONEY = '#d9963c', WIRES = { plus: '#e2352c', ground: '#33363d', signal: '#f0c23b', high: '#f0c23b', low: '#42b45c' };
const around = (x, y, radius, degrees) => { const at = (degrees - 90) * Math.PI / 180; return [x + Math.cos(at) * radius, y + Math.sin(at) * radius]; };
const note = (pen, x, y, text) => pen.text(text, x, y, 6.6, beside('#c3c8d0'), { weight: 600 });
const turned = (pen, x, y, degrees, draw) => { const { c } = pen; c.save(); c.translate(x, y); c.rotate(degrees * Math.PI / 180); draw(); c.restore(); };
/** The union of a hose: a neck with a hexagon from the edge of the part to its body. @param side Where the hose goes: l, r, t or b. */
export function union(pen, { x, y }, side, long = 14) {
    const isAcross = side === 'l' || side === 'r', from = side === 'r' ? x - long : side === 'b' ? y - long : isAcross ? x : y, fade = isAcross ? [x, y - 7, x, y + 7] : [x - 7, y, x + 7, y], steel = pen.fade(...fade, '#8a909b', [.3, '#f2f4f6'], [.55, '#b0b6c0'], '#5b616c');
    const put = (at, size, half) => isAcross ? pen.box(at, y - half, size, half * 2, .8, steel, '#4d535d', .6) : pen.box(x - half, at, half * 2, size, .8, steel, '#4d535d', .6); put(from, long, 4.4); put(side === 'l' || side === 't' ? from + long * .3 : from + long * .25, long * .45, 7);
}
/** The names of the ports, pressed into the metal beside them. */
const names = (pen, pins, far = 22, color = '#f2f4f6', low = far) => { for (const pin of pins) pen.text(pin.name, pin.x < 40 ? pin.x + (pin === pins.at(2) ? low : far) : pin.x - far, pin.y, 8, color, { weight: 800 }); };
/** A machined block of a valve. */
function block(pen, x, y, w, h, color = BLOCK, holes = true) { pen.shadow(x, y, w, h, 3, 3.5); pen.box(x, y, w, h, 3, pen.fade(x, y, x + w * .2, y + h, paler(color, .35), [.2, paler(color, .12)], [.75, color], darker(color, .3)), darker(color, .6), 1.1); pen.path(`M${x + 4} ${y + 1.4}H${x + w - 4}`, null, '#ffffff55', .9); if (holes) for (const [sx, sy] of [[x + 7, y + 7], [x + w - 7, y + 7], [x + 7, y + h - 7], [x + w - 7, y + h - 7]]) screw(pen, sx, sy, 3.2, sx * 7); }
const wires = (pen, pins, colors, from) => pins.forEach((pin, i) => { cable(pen, `M${pin.x} ${pin.y}V${from}`, colors[i], 2.4); });
/** The sign of the valve: three squares with the ways of the oil; the one that works is lit. */
function ways(pen, x, y, size, place, center = 'closed') {
    const at = place > .02 ? 0 : place < -.02 ? 2 : 1, arrow = (x1, y1, x2, y2, color) => { const long = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / long, uy = (y2 - y1) / long; pen.path(`M${x1} ${y1}L${x2} ${y2}M${x2 - ux * 4 - uy * 2.4} ${y2 - uy * 4 + ux * 2.4}L${x2} ${y2}L${x2 - ux * 4 + uy * 2.4} ${y2 - uy * 4 - ux * 2.4}`, null, color, 1.2); };
    for (let i = 0; i < 3; i++) {
        const left = x + i * size, isOn = i === at, color = isOn ? '#ffcf5a' : '#8a909b', l = left + size * .3, r = left + size * .7, t = y + 3, b = y + size - 3; pen.box(left, y, size, size, 0, isOn ? '#2b2e35' : '#1b1d21', '#8a909b', .8);
        if (i === 0) { arrow(l, b, l, t, color); arrow(r, t, r, b, color); } else if (i === 2) { arrow(l, b, r, t, color); arrow(l, t, r, b, color); } else { pen.path(`M${l - 3} ${t + 3}H${l + 3}M${l} ${t}V${t + 3}M${r - 3} ${t + 3}H${r + 3}M${r} ${t}V${t + 3}`, null, color, 1); pen.path(center === 'tandem' ? `M${l} ${b}V${b - 5}H${r}V${b}` : `M${l - 3} ${b - 3}H${l + 3}M${l} ${b}V${b - 3}M${r - 3} ${b - 3}H${r + 3}M${r} ${b}V${b - 3}`, null, color, 1); }
    }
}
/** How far the spool is, from −1 to 1. */
const spool = (pen, x, y, w, place) => { pen.box(x, y, w, 7, 3.5, '#0b0c0e', '#3a3d44', .7); pen.path(`M${x + w / 2} ${y}V${y + 7}`, null, '#5b616c', .8); const long = place * (w / 2 - 4); if (Math.abs(long) > .4) pen.box(x + w / 2 + Math.min(0, long), y + 1.6, Math.abs(long), 3.8, 1.9, '#ffcf5a'); };
/** A wheel with teeth. */
const gearOf = (teeth, inner, outer) => Array.from({ length: teeth * 4 }, (_, i) => { const [x, y] = around(0, 0, i % 4 < 2 ? outer : inner, (i + .5) * 90 / teeth); return `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`; }).join('') + 'Z', COG = gearOf(11, 11.2, 15.6);
const blurred = (pen, x, y, radius) => pen.dot(x, y, radius, '#aab0ba66');
/** A number with one digit after the point, and no minus before a nought. */
const tenths = value => (Math.abs(value) < .05 ? 0 : value).toFixed(1);
const pumped = (pen, d, s) => { if (s) note(pen, d.width / 2, d.height - 1, `${quantity(tenths(s.flow), 'L/min')} · ${quantity(Math.round(s.pressure), 'bar')} · ${quantity(Math.round(s.torque), 'Nm')}`); };
const lights = (pen, x, y, light) => { pen.small(x, y, LIGHTS[light] ?? LIGHTS.green, light && light !== 'off' ? 1 : 0); };

export const hydraulics = {
    'oil-tank'(pen, d, p, s) {
        pen.still(`${d.type} ${p.tankVolume}`, d, pen => {
            for (const pin of d.pins) union(pen, pin, 'r', 18); pen.shadow(4, 14, 140, 104, 5, 4); pen.box(4, 14, 140, 104, 5, pen.fade(4, 14, 40, 118, '#7d8794', [.2, '#5b6470'], '#39404a'), '#1c2026', 1.2); pen.path('M10 18H138', null, '#ffffff55', 1); for (const x of [12, 136]) for (const y of [24, 108]) screw(pen, x, y, 3, x + y);
            pen.box(24, 4, 30, 12, 3, pen.fade(24, 4, 24, 16, '#3a3d44', '#17181b'), '#050506', .9); for (let x = 28; x < 52; x += 4) pen.path(`M${x} 5V15`, null, '#5b616c', .8); pen.text('OIL', 39, 24, 6.5, INK, { weight: 800 }); names(pen, d.pins, 26); pen.box(52, 34, 20, 72, 4, '#0b0c0e', '#c9ced6', 1.6); for (const y of [36, 104]) pen.dot(62, y, 2.4, '#8a909b', '#33383f', .6);
        });
        const level = (s?.level ?? .8) * 62; pen.box(55, 101 - level, 14, level, 2, pen.fade(55, 0, 69, 0, '#f3c171', HONEY, '#a9661c')); for (const y of [50, 70, 90]) pen.path(`M74 ${y}h5`, null, INK, .9); pen.text(quantity(p.tankVolume, 'L'), 100, 66, 13, '#f2f4f6', { weight: 800 }); pen.text(`${Math.round((s?.level ?? .8) * 100)} %`, 100, 82, 8, INK, { weight: 600 });
    },
    'gear-pump'(pen, d, p, s) {
        pen.still(`${d.type} ${p.displacement} ${p.drive}`, d, pen => {
            for (const [i, pin] of d.pins.entries()) union(pen, pin, i ? 'r' : 'l', 18); pen.shadow(16, 8, 88, 84, 16, 4); pen.box(16, 8, 88, 84, 16, pen.fade(16, 8, 50, 92, paler(CAST, .4), [.3, CAST], darker(CAST, .4)), darker(CAST, .65), 1.2); for (const [x, y] of [[27, 19], [93, 19], [27, 81], [93, 81]]) screw(pen, x, y, 4, x * 3);
            pen.path('M60 18A17 17 0 0 1 72 48A17 17 0 1 1 48 48A17 17 0 0 1 60 18Z', '#121316', '#33383f', 1.2); names(pen, d.pins, 27); pen.text(`${p.displacement} ${quantity('', 'cm³').trim()}`, 60, 87, 7, '#f2f4f6', { weight: 800 });
        });
        const turn = (s?.turn ?? 0) * 360; for (const [y, way] of [[34, 1], [61, -1]]) { turned(pen, 60, y, turn * way + (way < 0 ? 16.4 : 0), () => pen.path(COG, pen.ball(0, 0, 15, '#fff', '#c3c9d2', '#7d838e'), '#4d535d', .6)); if (Math.abs(s?.speed ?? 0) > 400) blurred(pen, 60, y, 15); pen.dot(60, y, 4.4, '#33383f', '#0b0c0e', .7); } pumped(pen, d, s);
    },
    'load-pump'(pen, d, p, s) {
        pen.still(`${d.type} ${p.displacement} ${p.maxPressure}`, d, pen => {
            union(pen, d.pins[0], 'l', 18); union(pen, d.pins[1], 'r', 30); union(pen, d.pins[2], 'r', 30); pen.shadow(16, 20, 96, 74, 10, 4); pen.box(16, 20, 96, 74, 10, pen.fade(16, 20, 50, 94, paler(CAST, .4), [.3, CAST], darker(CAST, .4)), darker(CAST, .65), 1.2); for (const [x, y] of [[25, 29], [103, 56], [25, 85]]) screw(pen, x, y, 3.6, x * 3);
            // The regulator with its two springs stands on the pump.
            pen.box(40, 4, 66, 20, 3, pen.fade(40, 4, 40, 24, '#8a93a0', '#4d5560'), '#1c2026', 1); for (const y of [9, 18]) { metal(pen, 104, y - 3, 12, 6, 1); pen.box(114, y - 2, 5, 4, 1, BRASS, '#6e5313', .5); } pen.text(`LS  ${quantity(p.maxPressure, 'bar')}`, 72, 14, 7.5, '#f2f4f6', { weight: 800 }); pen.dot(64, 58, 27, '#121316', '#33383f', 1.2); names(pen, [d.pins[0]], 26); for (const pin of d.pins.slice(1)) pen.text(pin.name, pin.x - 37, pin.y, 7, '#f2f4f6', { weight: 800 }); pen.text(`${p.displacement} ${quantity('', 'cm³').trim()}`, 64, 89.5, 6.4, '#f2f4f6', { weight: 800 });
        });
        turned(pen, 64, 58, (s?.turn ?? 0) * 360, () => { pen.dot(0, 0, 23, pen.ball(0, 0, 23, '#c9a04a', '#9a7428', '#5d4711'), '#3d2e0a', .8); for (let i = 0; i < 9; i++) { const [x, y] = around(0, 0, 15.5, i * 40); pen.dot(x, y, 3.6, pen.ball(x, y, 3.6, '#fff', '#b0b6c0', '#5b616c'), '#33383f', .6); } pen.dot(0, 0, 5, '#33383f', '#0b0c0e', .8); }); if (Math.abs(s?.speed ?? 0) > 400) blurred(pen, 64, 58, 21); pumped(pen, d, s);
    },
    'relief-valve'(pen, d, p, s) {
        pen.still(`${d.type} ${p.setting}`, d, pen => { for (const pin of d.pins) union(pen, pin, 'l', 16); block(pen, 14, 6, 46, 58, BLOCK, false); names(pen, d.pins, 24); metal(pen, 60, 24, 14, 22, 1); pen.box(74, 29, 14, 12, 1, BRASS, '#6e5313', .8); for (let x = 76; x < 88; x += 2.4) pen.path(`M${x} 29V41`, null, '#8f6f22', .6); pen.text(quantity(p.setting, 'bar'), 45, 74, 7, beside('#c3c8d0'), { weight: 700 }); });
        const lift = s?.isOpen ? 5 : 0; pen.box(36, 22, 20, 26, 2, '#121316', '#0b0c0e', .8); pen.path(`M${42 + lift} 27L${37 + lift} 35L${42 + lift} 43Z`, '#e3e6eb', '#5b616c', .6); pen.path(`M${43 + lift} 29L${45 + lift * .8} 41L${47 + lift * .6} 29L${49 + lift * .4} 41L${51 + lift * .2} 29L53 41L55 29`, null, '#c9ced6', 1); if (s?.isOpen) pen.glow(40, 35, 16, LIGHTS.orange, .7);
    },
    'valve-inlet'(pen, d, p, s) {
        pen.still(`${d.type} ${p.setting} ${p.center}`, d, pen => { for (const pin of d.pins) union(pen, pin, 'l', 16); block(pen, 14, 8, 76, 114); names(pen, d.pins, 26); pen.text('PVP', 60, 20, 8, '#f2f4f6', { weight: 800 }); metal(pen, 52, 92, 20, 12, 1); pen.box(56, 102, 12, 9, 1, BRASS, '#6e5313', .7); pen.text(quantity(p.setting, 'bar'), 62, 84, 7.5, '#ffcf5a', { weight: 800 }); });
        pen.box(54, 32, 20, 40, 2, '#121316', '#0b0c0e', .8); const lift = s?.isOpen || p.center === 'open' && (s?.flow ?? 0) > 1 ? 8 : 0; pen.box(56, 50 - lift, 16, 20, 1, pen.fade(56, 0, 72, 0, '#8a909b', '#f2f4f6', '#7d838e'), '#33383f', .6); if (s?.isOpen) pen.glow(64, 52, 20, LIGHTS.orange, .7); if (s) note(pen, 52, 130, quantity(tenths(s.flow), 'L/min'));
    },
    'solenoid-valve'(pen, d, p, s) {
        pen.still(`${d.type} ${p.system} ${p.flow}`, d, pen => {
            for (const [i, pin] of d.pins.slice(0, 4).entries()) union(pen, pin, i < 2 ? 'l' : 'r', 18); wires(pen, d.pins.slice(4), [WIRES.plus, WIRES.ground, WIRES.plus, WIRES.ground], 88); block(pen, 16, 8, 168, 78); names(pen, d.pins.slice(0, 4), 26);
            for (const [x, name] of [[16, 'SA'], [136, 'SB']]) { plastic(pen, x, 54, 48, 38, 4, '#26282d'); metal(pen, x + 15, 48, 18, 8, 1); pen.text(name, x + 24, 68, 9, '#fff', { weight: 800 }); pen.text(`${p.system} V`, x + 24, 80, 6.4, INK, { weight: 600 }); } for (const pin of d.pins.slice(4)) pen.text(pin.name.slice(2), pin.x + 6, 97, 7, beside('#c3c8d0'), { weight: 800 }); pen.text(quantity(p.flow, 'L/min'), 100, 79, 7, '#f2f4f6', { weight: 700 });
        });
        const place = s?.place ?? 0; ways(pen, 64, 24, 24, place, p.center); spool(pen, 70, 56, 60, place); if (place > .02) pen.small(56, 60, LIGHTS.green, place); if (place < -.02) pen.small(144, 60, LIGHTS.green, -place);
    },
    'pvg-valve'(pen, d, p, s) { valve(pen, d, p, s, p.actuator, [WIRES.plus, WIRES.signal, WIRES.ground]); },
    'pvg-can'(pen, d, p, s) { valve(pen, d, p, s, `PVED-CC  ${p.valveNumber}`, [WIRES.plus, WIRES.ground, WIRES.high, WIRES.low]); },
    'holding-valve'(pen, d, p, s) {
        pen.still(`${d.type} ${p.setting} ${p.pilotRatio}`, d, pen => { for (const pin of d.pins) union(pen, pin, pin.name === 'C' ? 'r' : 'l', 16); block(pen, 14, 8, 72, 64, '#5b6470'); names(pen, [d.pins[0], d.pins[2]], 24); names(pen, [d.pins[1]], 34); pen.box(34, 20, 32, 22, 2, '#121316', '#0b0c0e', .8); pen.path('M38 30H48M52 30H62', null, HONEY, 4); pen.text(quantity(p.setting, 'bar'), 56, 54, 7, '#ffcf5a', { weight: 800 }); pen.text(`${p.pilotRatio}:1`, 58, 64, 6, INK, { weight: 700 }); });
        const open = s?.open ?? 0; pen.path(`M${49 + open * 6} 23V37`, null, '#c9ced6', 1.6); round(pen, 53 + open * 6, 30, 5, '#dfe3e8');
    },
    cylinder(pen, d, p, s) {
        const share = Math.max(0, Math.min(1, (s?.extension ?? Math.min(p.extension, p.stroke)) / p.stroke)), end = 192 + share * 88, thin = Math.max(8, Math.min(26, 44 * p.rod / p.bore));
        pen.box(166, 30 - thin / 2, end - 166, thin, 1, sheen(pen, 166, 30 - thin / 2, end - 166, thin), '#767c87', .8); pen.shadow(end - 3, 18, 22, 24, 10, 2.5); pen.dot(end + 6, 30, 12, pen.ball(end + 6, 30, 12, '#f5c25a', '#e09a1f', '#8a5c0c'), '#4d3205', 1); pen.dot(end + 6, 30, 5.4, '#26282d', '#0b0c0e', .8);
        pen.still(`${d.type} ${p.bore} ${p.rod} ${p.stroke}`, d, pen => {
            union(pen, d.pins[0], 'b', 28); union(pen, d.pins[1], 'b', 28); pen.shadow(4, 18, 20, 24, 10, 2.5); pen.dot(12, 30, 12, pen.ball(12, 30, 12, '#f5c25a', '#e09a1f', '#8a5c0c'), '#4d3205', 1); pen.dot(12, 30, 5.4, '#26282d', '#0b0c0e', .8);
            pen.shadow(20, 6, 148, 48, 4, 4); pen.box(20, 6, 142, 48, 3, pen.fade(0, 6, 0, 54, '#c77f12', [.18, '#ffd584'], [.45, '#f0a52a'], '#8a5508'), '#4d3205', 1.1); pen.box(154, 3, 16, 54, 2, pen.fade(0, 3, 0, 57, '#5b616c', [.2, '#dfe3e8'], [.5, '#9aa0ab'], '#3a3d44'), '#1c2026', 1); for (const pin of d.pins) pen.text(pin.name, pin.x + 13, 66, 8, beside('#c3c8d0'), { weight: 800 }); pen.text(`${p.bore}/${p.rod} × ${p.stroke}`, 92, 47, 8, '#4d3205', { weight: 800 });
        });
        // A window in the barrel shows the piston and the oil at both sides of it.
        const at = 28 + share * 112; pen.box(26, 16, 124, 22, 2, '#2b1a04', '#4d3205', .9); pen.box(27, 17, at - 27, 20, 1, HONEY); pen.box(at + 8, 17, 149 - at - 8, 20, 1, '#8a5c22'); pen.box(at + 8, 27 - 5, 149 - at - 8, 10, 0, '#c9ced6'); pen.box(at, 16.5, 8, 21, 1, pen.fade(0, 16, 0, 38, '#f2f4f6', '#8a909b'), '#33383f', .8);
        if (s) { note(pen, 232, 58, `${Math.round(s.extension)} ${quantity('', 'mm').trim()} · ${quantity(tenths(s.force), 'kN')}`); note(pen, 90, 76, `${Math.round(s.pressures[0])} | ${quantity(Math.round(s.pressures[1]), 'bar')}`); }
    },
    'oil-motor'(pen, d, p, s) {
        pen.still(`${d.type} ${p.displacement}`, d, pen => { for (const pin of d.pins) union(pen, pin, 'l', 20); pen.shadow(18, 8, 88, 84, 42, 4); pen.box(18, 16, 50, 68, 5, pen.fade(18, 16, 18, 84, '#6d7784', '#39404a'), '#1c2026', 1.1); pen.dot(68, 50, 42, pen.ball(68, 50, 42, paler(CAST, .45), CAST, darker(CAST, .4)), darker(CAST, .65), 1.2); for (const angle of [45, 135, 225, 315]) { const [x, y] = around(68, 50, 34, angle); screw(pen, x, y, 4, angle); } names(pen, d.pins, 28); note(pen, 66, 99, `${p.displacement} ${quantity('', 'cm³').trim()}`); });
        turned(pen, 68, 50, (s?.angle ?? 0) % 360, () => { pen.dot(0, 0, 22, pen.ball(0, 0, 22, '#f6f8fa', '#aab0ba', '#5b616c'), '#33383f', 1); for (let i = 0; i < 5; i++) { const [x, y] = around(0, 0, 15, i * 72); pen.dot(x, y, 2.8, i ? '#33383f' : '#e2352c', '#0b0c0e', .5); } pen.dot(0, 0, 7.5, '#7d838e', '#33383f', .8); pen.box(-1.8, -8, 3.6, 7, .6, '#26282d'); });
        if (s) note(pen, 66, 99, `${Math.round(s.speed)} ${quantity('', 'rpm').trim()} · ${quantity(Math.round(s.torque), 'Nm')}`);
    },
    'oil-gauge'(pen, d, p, s) {
        const most = Number(p.scaleBar), at = share => -135 + 270 * share;
        pen.still(`${d.type} ${p.scaleBar}`, d, pen => {
            union(pen, d.pins[0], 'b', 24); pen.shadow(2, 2, 76, 76, 38, 3); pen.dot(40, 40, 38, pen.fade(2, 2, 78, 78, '#f4f6f8', [.4, '#9aa0ab'], '#4d535d'), '#2b2e34', 1); pen.dot(40, 40, 33, '#f7f8fa', '#5b616c', .8);
            for (let i = 0; i <= 20; i++) { const isMain = i % 4 === 0, [x1, y1] = around(40, 40, 31, at(i / 20)), [x2, y2] = around(40, 40, isMain ? 25.5 : 28, at(i / 20)); pen.path(`M${x1} ${y1}L${x2} ${y2}`, null, i > 16 ? '#d0251c' : DARK, isMain ? 1.3 : .7); if (isMain) { const [x, y] = around(40, 40, 19.5, at(i / 20)); pen.text(Math.round(most * i / 20), x, y, 5.6, DARK, { weight: 700 }); } } pen.text(quantity('', 'bar').trim(), 40, 58, 6, DARK, { weight: 700 });
        });
        const angle = at(Math.max(-.02, Math.min(1.06, (s?.pressure ?? 0) / most))), [tx, ty] = around(40, 40, 27, angle), [bx, by] = around(40, 40, -7, angle); pen.path(`M${bx} ${by}L${tx} ${ty}`, null, '#1b1c20', 1.7); pen.dot(40, 40, 3.4, '#33383f', '#0b0c0e', .6);
    },
    'pressure-sensor'(pen, d, p, s) {
        pen.still(`${d.type} ${p.scaleBar}`, d, pen => { union(pen, d.pins[3], 'b', 26); d.pins.slice(0, 3).forEach((pin, i) => { cable(pen, `M${pin.x} 0V16`, [WIRES.plus, WIRES.signal, WIRES.ground][i], 2.4); }); plastic(pen, 4, 12, 52, 20, 3, '#26282d'); d.pins.slice(0, 3).forEach(pin => pen.text(pin.name, pin.x, 22, 5.6, INK, { weight: 700 })); metal(pen, 12, 32, 36, 34, 2, true); pen.box(8, 66, 44, 14, 1, pen.fade(8, 0, 52, 0, '#8a909b', [.3, '#f2f4f6'], [.6, '#b0b6c0'], '#5b616c'), '#4d535d', .8); for (const x of [22, 38]) pen.path(`M${x} 66V80`, null, '#767c87', .7); pen.text(`0–${p.scaleBar}`, 30, 44, 7, DARK, { weight: 800 }); pen.text(quantity('', 'bar').trim(), 30, 53, 6, DARK, { weight: 600 }); });
        note(pen, 52, 95, quantity(Math.round(s?.pressure ?? p.pressure), 'bar'));
    },
    'angle-sensor'(pen, d, p, s) {
        pen.still(`${d.type} ${p.angleRange}`, d, pen => { d.pins.forEach((pin, i) => cable(pen, `M90 ${pin.y}H64`, [WIRES.plus, WIRES.signal, WIRES.ground][i], 2.4)); plastic(pen, 56, 13, 14, 34, 2, '#26282d'); pen.shadow(4, 4, 56, 56, 28, 3); pen.dot(32, 32, 28, pen.ball(32, 32, 28, '#5b616c', '#33363d', '#17181b'), '#08090a', 1.1); for (const x of [9, 55]) screw(pen, x, 32, 3, x); pen.text(`${p.angleRange}°`, 32, 53, 6, INK, { weight: 700 }); });
        const angle = s?.angle ?? p.jointAngle; turned(pen, 32, 32, angle, () => { pen.box(-3.6, -25, 7.2, 29, 3, pen.fade(-4, 0, 4, 0, '#f6f8fa', '#9aa0ab'), '#4d535d', .7); pen.dot(0, -20, 2, '#26282d'); }); round(pen, 32, 32, 7, BRASS); note(pen, 32, 69, `${Math.round(angle)}°`);
    },
};

/** A section of a proportional valve: the block with the spool, and the box that moves it. */
function valve(pen, d, p, s, name, colors) {
    const oil = d.pins.filter(pin => pin.isOil), low = d.pins.filter(pin => !pin.isOil);
    pen.still(`${d.type} ${name} ${p.flow} ${p.hasEnd}`, d, pen => {
        for (const pin of oil) union(pen, pin, pin.x ? 'r' : 'l', 18); wires(pen, low, colors, 118); block(pen, 16, 10, 168, 82); names(pen, oil, 27, '#f2f4f6', 36); plastic(pen, 48, 82, 104, 38, 4, '#26282d'); pen.text(name, 104, 92, 7.6, '#fff', { weight: 800 }); low.forEach(pin => pen.text(pin.name.replace('CAN', ''), pin.x, 114, 5.6, INK, { weight: 700 })); pen.text(quantity(p.flow, 'L/min'), 100, 20, 7.5, '#f2f4f6', { weight: 800 });
    });
    const place = s?.place ?? 0; ways(pen, 64, 28, 24, place); spool(pen, 64, 60, 72, place); lights(pen, 58, 92, s?.light); if (s?.isBusy) pen.small(142, 103, LIGHTS.yellow, .9); if (s) pen.text(Math.abs(s.flow).toFixed(1), 100, 75, 7, '#ffcf5a', { font: MONO, weight: 700 });
}
