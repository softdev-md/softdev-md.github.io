// How the parts of plain electricity, the sources and the chips look.
import { quantity } from '../units.js';
import { beside } from '../theme.js';
import { GOLD, METAL, MONO, mix, ohms } from './pen.js';
import { bits, can, chip as body, coil, darker, dip, knob, leg, metal, module, paler, plastic, readout, round, scale, screw, screws, sheen, spikes, usb } from './material.js';

/** A value with the unit that leaves one to three digits before the point. */
const scaled = (value, units) => { let [unit, size] = units[0]; for (const [name, least] of units) if (value >= least * .9999) [unit, size] = [name, least]; return quantity(+(value / size).toPrecision(3), unit); };
const farads = value => scaled(value, [['pF', 1e-12], ['nF', 1e-9], ['µF', 1e-6]]), henries = value => scaled(value, [['µH', 1e-6], ['mH', 1e-3], ['H', 1]]);
const amps = value => Math.abs(value) < 1 ? quantity(Math.round(value * 1000), 'mA') : quantity(value.toFixed(2), 'A'), volts = (value, digits = 2) => quantity(value.toFixed(digits), 'V');
const legs = (pen, d, from, color = METAL) => { for (const { x, y } of d.pins) leg(pen, `M${x} ${from}V${y}`, 2, color); };
/** The smoke of a part that is broken. */
const smoke = (pen, x, y) => { const time = performance.now() / 1400; pen.c.save(); for (let i = 0; i < 4; i++) { const t = (time + i / 4) % 1; pen.c.globalAlpha = (1 - t) * .5; pen.dot(x + Math.sin(t * 5 + i) * 6, y - t * 40, 4 + t * 10, '#8a8f98'); } pen.c.restore(); };

/** A wire through a part that lies. */
const axis = (pen, width) => leg(pen, `M0 10H${width}`, 2.2);
/** A transistor in a flat plastic body with its name. */
const small = name => (pen, d, p, s) => {
    legs(pen, d, 38); const shape = 'M5 38V17Q5 4 20 4Q35 4 35 17V38Z'; pen.path(shape, pen.fade(5, 4, 35, 38, '#4a4d55', '#26282d', '#111215'), '#050506', 1); pen.path('M5.6 29.5H34.4', null, '#00000099', 1); pen.path('M5.6 30.4H34.4', null, '#ffffff2b', .6); pen.path('M8.5 20Q9 8 19 6.6', null, '#ffffff52', 1.2);
    pen.text(name, 20, 20.5, 7, '#dfe3ea', { font: MONO, weight: 600 }); d.pins.forEach(pin => pen.text(pin.name, pin.x, 34.6, 5.5, '#c3c8d0')); pen.glow(20, 20, 24, '#4cf07a', s?.mode ? .35 : 0);
};
const large = name => (pen, d, p, s) => {
    legs(pen, d, 46); pen.shadow(4, 4, 32, 42, 2); pen.box(4, 4, 32, 42, 2, pen.fade(4, 4, 30, 46, '#44474e', '#26282d', '#121316'), '#050506', 1); pen.path('M6.5 5.4H33.5', null, '#ffffff47', .8); round(pen, 20, 14, 6.4, '#b9bec8', '#5b626c'); pen.dot(20, 14, 4, '#0b0c0e', '#6e747e', .7); pen.text(name, 20, 28, 7.5, '#dfe3ea', { font: MONO, weight: 600 });
    pen.path('M5 35H35', null, '#00000080', .8); d.pins.forEach(pin => pen.text(pin.name, pin.x, 40.4, 5.5, '#c3c8d0')); pen.glow(20, 25, 28, '#4cf07a', s?.mode ? .35 : 0);
};

/** A chip in two rows of legs: the names of the legs, the name of the chip, and lights at the outputs while it works. */
const SHORT = { RESET: 'RST', THRES: 'THR', DISCH: 'DIS' };
export const logicChip = (name, isLit = () => null) => (pen, d, p, s) => {
    for (const pin of d.pins) leg(pen, `M${pin.x} ${pin.y ? 50 : 10}V${pin.y}`, 1.8); dip(pen, 2, 9, d.width - 4, 42, d.pins.map(pin => pin.y ? pin.x : -pin.x), '');
    for (const pin of d.pins) { const isOn = isLit(s, pin.name); pen.text(SHORT[pin.name] ?? pin.name, pin.x, pin.y ? 44.5 : 15.5, 3.9, isOn ? '#8dff9e' : '#d3d8df', { weight: 600 }); if (isOn !== null && s) { pen.dot(pin.x, pin.y ? 37.5 : 22.5, 1.6, isOn ? '#4cf07a' : '#3b3d42'); pen.glow(pin.x, pin.y ? 37.5 : 22.5, 6, '#4cf07a', isOn ? .6 : 0); } }
    pen.text(name, d.width / 2 + 2, 30, 7, '#b9bfc9', { font: MONO, weight: 600 });
};
const outputs = (s, pin) => s?.outputs && pin in s.outputs ? Boolean(s.outputs[pin]) : null;
const logic = name => logicChip(name, outputs);

/** The wires of a source on its right edge. */
const poles = (pen, d, from) => { for (const pin of d.pins) { const isPlus = pin.name === '+' || pin.name === 'B+' || pin.name === 'L', { c } = pen; pen.path(`M${from} ${pin.y}H${d.width - 4}`, null, isPlus ? '#8f1f1a' : '#0e0f11', 4); pen.path(`M${from} ${pin.y}H${d.width - 4}`, null, isPlus ? '#e8433a' : '#3d4048', 3); pen.path(`M${from} ${pin.y - .8}H${d.width - 4}`, null, '#ffffff4d', .8); c.fillStyle = '#d9b65a'; c.fillRect(d.width - 4, pin.y - 1, 4, 2); } };
/** A cell that lies, with the light on its shrink film. */
const cell = (pen, x, y, w, h, color, charge, name) => {
    metal(pen, x + w, y + h * .32, 3.6, h * .36, 1); pen.box(x, y, w, h, 2.6, pen.fade(0, y, 0, y + h, darker(color, .25), [.18, paler(color, .5)], [.38, color], [.8, darker(color, .3)], darker(color, .55)), darker(color, .65), .8); pen.box(x, y, w * .16, h, [2.6, 0, 0, 2.6], pen.fade(0, y, 0, y + h, '#26282d', [.2, '#6b707b'], [.5, '#26282d'], '#0b0c0e')); pen.box(x + w - 3, y, 3, h, [0, 2.6, 2.6, 0], sheen(pen, x, y, 3, h));
    if (name) pen.text(name, x + w * .58, y + h / 2, Math.min(9, h * .5), '#fff', { weight: 700 }); pen.text('−', x + w * .08, y + h / 2, Math.min(9, h * .6), '#dfe3ea', { weight: 700 }); pen.box(x + w * .2, y + h - 3.4, w * .74, 1.9, 1, '#0008'); pen.box(x + w * .2, y + h - 3.4, w * .74 * charge / 100, 1.9, 1, charge > 20 ? '#8dff9e' : '#ff7b74');
};
/** The wire from a socket of the supply. */
const cablePole = (pen, pin) => { const color = pin.name === '+' ? '#e2352c' : '#33363d'; pen.path(`M${pin.x} 112V130`, null, darker(color, .5), 4.2); pen.path(`M${pin.x} 112V130`, null, color, 3.2); };
/** The black holder of cells with its springs. */
const tray = (pen, w, h, rows, size, left, right) => { plastic(pen, 0, 0, w, h, 5, '#26282d', '#050506'); for (const y of rows) { pen.box(left - 4, y - .6, right - left + 8, size + 1.2, 2, '#0f1012', '#3b3e45', .5); if (pen.isFine) pen.path(`M${left - 3.4} ${y + size * .25}l3 ${size * .17}l-3 ${size * .17}l3 ${size * .17}`, null, '#c9ced6', 1); } };
const reading = (pen, x, y, s, isOutside = false) => { if (s) pen.text(volts(s.volts), x, y, 8, isOutside ? beside('#8dff9e') : '#8dff9e', { font: MONO, weight: 600 }); };
const converter = (name, color) => (pen, d, p, s) => {
    const { width: w, height: h } = d, middle = w / 2, side = 18; pen.still(`${d.type} ${name}`, d, pen => { module(pen, d, color); for (const isLeft of [true, false]) { const pins = d.pins.filter(pin => (pin.x === 0) === isLeft); pins.length && screws(pen, isLeft ? 0 : w - 15, Math.max(1, pins[0].y - 8), 15, Math.min(h - 2, pins.at(-1).y + 8) - Math.max(1, pins[0].y - 8), pins, isLeft ? 'l' : 'r', '#2f7fd6'); }
    can(pen, side + 10, h / 2, 7, '220'); can(pen, w - side - 10, h / 2, 7, '220'); coil(pen, middle + 1, h / 2 - 9, 18, '33'); body(pen, middle - 15, h / 2 - 6, 11, 12, '', { legs: 'b', pitch: 2.4 }); metal(pen, middle - 15.5, h / 2 - 10, 12, 4, .6); pen.box(middle - 6, 2.5, 15, 7.5, 1, pen.fade(0, 2, 0, 10, '#5c9cf0', '#1f57b0'), '#123c80', .6); screw(pen, middle + 4.6, 6.2, 2.4, 40);
    bits(pen, ['r', middle - 14, 6], ['r', middle + 16, h - 9], ['c', middle + 20, 7]); pen.text(name, middle, h - 13.5, 5.4, '#eef3ff', { weight: 700 });
    for (const pin of d.pins) pen.text(pin.name.replace('IN', '').replace('OUT', ''), pin.x ? w - 20 : 20, pin.y, 8, '#fff', { weight: 700 }); pen.text('IN', side + 10, h / 2 + 11.5, 4.2, '#dbe6ff', { weight: 600 }); pen.text('OUT', w - side - 10, h / 2 + 11.5, 4.2, '#dbe6ff', { weight: 600 });
    pen.box(middle - 15, h - 10, 30, 8.4, 1.4, '#0b0f0c'); }); pen.text(volts(s?.isOn ? s.volts : p.voltage), middle, h - 5.6, 6, s?.isOn ? '#8dff9e' : '#9fb4dc', { weight: 600, font: MONO }); pen.small(middle - 16, h / 2 + 11, s?.isLimited ? '#ff5247' : '#4cf07a', s?.isOn ? .9 : 0); if (s?.isBurnt) smoke(pen, middle, h / 2);
};

export const electric = {
    capacitor(pen, d, p, s) {
        legs(pen, d, 44); pen.shadow(4, 4, 32, 42, 4); pen.box(4, 4, 32, 42, [5, 5, 3, 3], pen.fade(4, 0, 36, 0, '#16233f', [.16, '#4a6db0'], [.34, '#2a4478'], [.75, '#1c2f58'], '#0d172e'), '#0b1328', 1); pen.box(26.5, 5, 7.5, 40.4, [0, 4, 2, 0], pen.fade(26, 0, 34, 0, '#dfe5f0', '#a9b4c9')); for (const y of [13, 23, 33]) pen.path(`M28.4 ${y}H32.2`, null, '#1c2f58', 1.7); pen.box(4, 6.5, 32, 1.6, 0, '#00000059'); pen.box(6, 3.4, 28, 3, [3, 3, 0, 0], sheen(pen, 6, 3, 28, 3));
        pen.text(farads(p.capacitance * 1e-6), 15.5, 26, 7, '#fff', { weight: 700, turn: -90 }); if (s?.charge > .01) pen.box(6, 44 - 35 * s.charge, 2.4, 35 * s.charge, 1, '#8dff9e');
    },
    'capacitor-ceramic'(pen, d, p) { for (const path of ['M14 27L10 37V50', 'M26 27L30 37V50']) leg(pen, path); pen.shadow(6, 4, 28, 28, 14); pen.path('M6 18A14 14 0 1 1 34 18Q34 26 27.5 31L24.5 28.5H15.5L12.5 31Q6 26 6 18Z', pen.ball(20, 18, 15, '#ffd58a', '#e59a35', '#b96d14'), '#7d4a0c', 1); pen.path('M10 15Q12 8 19 7', null, '#ffffff80', 1.6); pen.text(farads(p.capacitance * 1e-9), 20, 18.5, 6.2, '#3d2205', { weight: 700 }); },
    inductor(pen, d, p) { axis(pen, 60); pen.shadow(11, 3, 38, 14, 5); pen.box(10, 3, 40, 14, 5, pen.fade(0, 3, 0, 17, '#8b919b', '#4d525b', '#23262c'), '#0d0e10', .8); for (let i = 0; i < 9; i++) { const x = 13.6 + i * 4; pen.path(`M${x} 3.4Q${x + 2.4} 10 ${x} 16.6`, null, '#7a3f14', 3.4); pen.path(`M${x} 3.4Q${x + 2.4} 10 ${x} 16.6`, null, pen.fade(0, 3, 0, 17, '#f7c493', '#d17f3a', '#8f4c18'), 2.5); } pen.text(henries(p.inductance * 1e-3), 30, -5, 7, beside('#b9bdc6')); },
    transformer(pen, d, p) {
        for (const pin of d.pins) leg(pen, `M${pin.x} ${pin.y}H${pin.x ? 74 : 26}`, 2.4); pen.shadow(20, 4, 60, 72, 3, 2.4); pen.box(20, 4, 60, 72, 3, pen.fade(20, 4, 80, 76, '#9aa0ab', '#6b717c', '#3f444d'), '#23262c', 1.2); if (pen.isFine) for (let y = 6.5; y < 75; y += 2.2) pen.path(`M20.8 ${y}H79.2`, null, '#00000026', .5); pen.box(30, 14, 40, 52, 2, '#131417', '#00000080', 1);
        for (const [x, color, count] of [[34, '#d17f3a', 14], [66, '#e0ab5e', 9]]) { pen.box(x - 9.5, 14, 19, 52, 2, '#26282d', '#0b0c0e', .8); const step = 46 / count; for (let i = 0; i < count; i++) { const y = 17.5 + step * (i + .5); pen.path(`M${x - 8.4} ${y}H${x + 8.4}`, null, pen.fade(x - 9, 0, x + 9, 0, darker(color, .45), paler(color, .35), color, darker(color, .5)), step * .84); } }
        for (const x of [24.6, 75.4]) for (const y of [9, 71]) screw(pen, x, y, 2.6, 30); pen.text(p.turns >= 1 ? `${p.turns}:1` : `1:${+(1 / p.turns).toPrecision(3)}`, 50, -6, 8, beside('#b9bdc6'), { weight: 600 });
    },
    diode(pen, d, p, s) { axis(pen, 60); const isGlass = p.model === '1N4148', color = isGlass ? '#d0702f' : '#26282d'; pen.shadow(14, 3, 32, 14, 2.5); pen.box(14, 3, 32, 14, 2.5, pen.fade(0, 3, 0, 17, darker(color, .1), [.22, paler(color, isGlass ? .6 : .38)], [.5, color], darker(color, .5)), '#050506', .9); pen.box(37.5, 3.4, 4.8, 13.2, 0, isGlass ? '#17181b' : sheen(pen, 37, 3, 5, 14)); pen.text(p.model, 30, -5, 6.5, beside('#b9bdc6')); const mark = s?.current > 1e-4 ? '#8dff9e' : '#c3c8d0'; pen.path('M20 7.4V12.6L26 10ZM27 7.4V12.6', mark, mark, .8); },
    bc547: small('BC547'), bc557: small('BC557'), bd139: large('BD139'), bd140: large('BD140'),
    irlz44n(pen, d, p, s) {
        legs(pen, d, 46); pen.shadow(4, 0, 32, 46, 2); metal(pen, 5, 0, 30, 20, 2); pen.dot(20, 9, 4.4, '#0b0c0e', '#6e747e', .7); pen.box(4, 17, 32, 30, 2, pen.fade(4, 17, 30, 47, '#44474e', '#26282d', '#121316'), '#050506', 1); pen.text('IRLZ44N', 20, 28, 6.6, '#dfe3ea', { font: MONO, weight: 600 });
        d.pins.forEach(pin => pen.text(pin.name, pin.x, 40.4, 5.5, '#c3c8d0')); pen.glow(20, 25, 28, '#4cf07a', s?.mode ? .35 : 0);
    },
    trimmer(pen, d, p) { legs(pen, d, 30); plastic(pen, 2, 4, 36, 30, 1.6, '#2b6bd6'); pen.path('M3 20.6H37', null, '#00000040', .7); pen.dot(10, 13, 7, '#173f87'); const turn = p.value / 100 * 25 * 360; screw(pen, 10, 13, 5.8, 180 + turn); pen.dot(10, 13, 5.8, '#d9b65a66'); pen.text(ohms(p.resistance), 27, 13, 5.2, '#fff', { weight: 700 }); pen.text(`${+p.value.toFixed(1)}%`, 20, 27, 6.5, '#e6efff', { weight: 600 }); },
    rheostat(pen, d, p) {
        for (const pin of d.pins) metal(pen, pin.x - 2.4, 42, 4.8, 18, .8, true); for (const x of [2, 110]) plastic(pen, x, 3, 8, 42, 1.6, '#33363d', '#08090a'); pen.shadow(8, 18, 104, 24, 4); pen.box(8, 18, 104, 24, 3, pen.fade(0, 18, 0, 42, '#a77a4f', '#7a4b28', '#3f2410'), '#2b180a', .8); for (let x = 11.5; x < 110; x += 2.9) pen.path(`M${x} 18.8V41.2`, null, pen.fade(0, 18, 0, 42, '#f3cfa4', '#c98a55', '#6e4220'), 1.9);
        pen.path('M6 10H114', null, '#6e747e', 4.6); pen.path('M6 9.6H114', null, '#eef0f3', 2.2); const x = 14 + p.value / 100 * 92; plastic(pen, x - 8, 3, 16, 15, 2.4, '#3a3d44', '#08090a'); for (const at of [-3, 0, 3]) pen.path(`M${x + at} 5.4V15.4`, null, '#00000080', 1); pen.path(`M${x - 4} 18.4L${x} 25L${x + 4} 18.4Z`, GOLD, '#7d5d10', .6); d.pins.forEach(pin => pen.text(pin.name, pin.x + 8, 52, 6.5, beside('#b9bdc6'), { weight: 700 })); pen.text(ohms(p.resistance), 60, -5, 7, beside('#b9bdc6'));
    },
    'relay-bare'(pen, d, p, s) {
        for (const pin of d.pins) leg(pen, `M${pin.x} ${pin.y}H${pin.x ? 76 : 14}`, 2.4); plastic(pen, 12, 5, 66, 70, 3, '#2f6fd0', '#12306b'); pen.box(14.5, 7.5, 61, 65, 2, null, '#ffffff26', .8); pen.text('SRD-05VDC', 45, 14, 6, '#eef4ff', { weight: 700 }); for (const pin of d.pins) pen.text(pin.name, pin.x ? 74 : 15, pin.y + (pin.x ? 0 : pin.y < 40 ? -5 : 7), 6, '#eef4ff', { align: pin.x ? 'right' : 'left', weight: 600 });
        for (let i = 0; i < 6; i++) pen.path(`M19 ${25 + i * 6}H33`, null, s?.isOn ? '#ffe04a' : '#cfe0ff', 2); pen.path(`M62 40H52L${s?.isOn ? '40 24' : '40 56'}`, null, s?.isOn ? '#ffe04a' : '#eef4ff', 2); for (const y of [20, 60]) pen.dot(40, y + (y < 40 ? 2 : -2), 2, '#eef4ff');
    },
    lamp(pen, d, p, s) {
        legs(pen, d, 66); pen.box(18, 50, 24, 19, [1, 1, 5, 5], sheen(pen, 18, 50, 24, 19, true), '#6e747e', .8); for (const y of [54, 58, 62]) { pen.path(`M18 ${y}L42 ${y + 1.6}`, null, '#6e747e', 1.1); pen.path(`M18 ${y + 1}L42 ${y + 2.6}`, null, '#ffffffb0', .5); } const light = s?.light ?? 0;
        const glass = pen.c.createRadialGradient(24, 20, 2, 30, 28, 25); glass.addColorStop(0, `rgba(255,255,255,${.55 + light * .4})`); glass.addColorStop(.55, `rgba(255,${Math.round(236 - 20 * (1 - light))},${Math.round(200 - 60 * light)},${.16 + light * .7})`); glass.addColorStop(1, `rgba(190,205,225,${.38 + light * .3})`); pen.path('M30 4A24 24 0 0 1 47 45Q43 48 42 51H18Q17 48 13 45A24 24 0 0 1 30 4Z', glass, '#8b93a1', 1);
        leg(pen, 'M25.5 51L24 34', 1); leg(pen, 'M34.5 51L36 34', 1); pen.path('M24 34L26 28L28 33L30 28L32 33L34 28L36 34', null, s?.isBurnt ? '#3b2a1c' : mix('#6b5138', '#fff0b0', light), 1.5); pen.path('M13 26A17.5 17.5 0 0 1 24 11.5', null, '#ffffffb8', 2.4);
        pen.glow(30, 28, 90, '#ffce6b', light * .8); if (s?.isBurnt) { pen.path('M29 29L31 33', null, '#17181b', 3); smoke(pen, 30, 10); } pen.text(`${volts(p.voltage, p.voltage % 1 ? 1 : 0)} ${quantity(p.power, 'W')}`, 30, -4, 7, beside('#b9bdc6'));
    },

    'battery-aa'(pen, d, p, s) { poles(pen, d, 112); const count = +p.cells; tray(pen, 114, d.height, Array.from({ length: count }, (_, i) => 6 + i * 22), 20, 8, 104); for (let i = 0; i < count; i++) cell(pen, 8, 6 + i * 22, 92, 20, '#1f6fc9', p.charge, `AA ${quantity(1.5, 'V')}`); if (count < 4) { pen.box(12, 78, 26, 14, 2, '#0b0c0e', '#4d525b', .8); plastic(pen, p.isOn ? 25 : 14, 80, 11, 10, 1.5, '#d5dae2'); pen.text(p.isOn ? 'ON' : 'OFF', 52, 85, 6, '#c3c8d0', { weight: 600 }); } else if (!p.isOn) pen.text('OFF', 122, 20, 6, beside('#ff7b74')); reading(pen, count < 4 ? 80 : 56, count < 4 ? 85 : -6, s, count >= 4); },
    'battery-18650'(pen, d, p, s) { poles(pen, d, 130); const count = +p.cells, size = Math.min(22, 96 / count), top = 5 + (97 - count * (size + 1)) / 2; tray(pen, 132, d.height, Array.from({ length: count }, (_, i) => top + i * (size + 1)), size, 8, 122); for (let i = 0; i < count; i++) cell(pen, 8, top + i * (size + 1), 110, size, ['#2f9a62', '#2f6fd0'][i % 2], p.charge, size > 14 ? '18650' : ''); pen.text(`${count}S`, 18, 111, 8, '#c3c8d0', { weight: 700 }); reading(pen, 80, 111, s); },
    'battery-9v'(pen, d, p, s) {
        poles(pen, d, 94); pen.shadow(0, 3, 90, 54, 5, 2.4); for (const [y, h] of [[10, 20], [34, 15]]) { pen.box(88, y, 9, h, 1.6, sheen(pen, 88, y, 9, h), '#6e747e', .7); pen.path(`M93 ${y + 2}V${y + h - 2}`, null, '#8a909b', .8); }
        pen.box(0, 3, 90, 54, 4.5, pen.fade(0, 3, 0, 57, '#1b1c20', [.12, '#6b6f79'], [.3, '#33363d'], [.8, '#1d1f23'], '#08090a'), '#050506', 1); pen.box(0, 3, 25, 54, [4.5, 0, 0, 4.5], pen.fade(0, 3, 0, 57, '#9c6e14', [.12, '#ffe9a8'], [.3, '#e3ae37'], [.8, '#b07d17'], '#6e4b08')); pen.box(86, 3, 4, 54, [0, 4.5, 4.5, 0], sheen(pen, 86, 3, 4, 54));
        pen.text(quantity(9, 'V'), 56, 24, 15, '#fff', { weight: 800 }); pen.text('6LR61', 56, 39, 6.5, '#c3c8d0', { weight: 600 }); pen.text('+', 80, 18, 9, '#ff8a82', { weight: 700 }); pen.text('−', 80, 42, 9, '#dfe3ea', { weight: 700 }); pen.box(31, 49, 50, 2.6, 1, '#000a'); pen.box(31, 49, 50 * p.charge / 100, 2.6, 1, p.charge > 20 ? '#8dff9e' : '#ff7b74'); reading(pen, 52, -5, s, true);
    },
    'battery-cr2032'(pen, d, p, s) { poles(pen, d, 52); pen.shadow(1, 2, 56, 56, 28, 2.4); round(pen, 29, 30, 28, '#2b2e34', '#050506'); pen.box(44, 14, 12, 32, 3, pen.fade(44, 0, 56, 0, '#3a3d44', '#17181b'), '#050506', .8); pen.dot(29, 30, 23.5, pen.fade(8, 8, 50, 52, '#ffffff', [.3, '#c9ced6'], [.5, '#eef0f3'], [.75, '#b0b6c0'], '#dfe3e8'), '#6e747e', 1); pen.dot(29, 30, 20.6, null, '#8a909b80', .7); metal(pen, 38, 25, 16, 10, 1.5); pen.text('+', 29, 15, 11, '#4d525b', { weight: 700 }); pen.text('CR2032', 25.5, 29, 6.6, '#4d525b', { weight: 700 }); pen.text(quantity(3, 'V'), 27, 41, 7, '#4d525b', { weight: 600 }); reading(pen, 30, -5, s, true); },
    'bench-supply'(pen, d, p, s) {
        const isOn = s ? s.isOn : p.isOn, V = quantity('', 'V').trim(), A = quantity('', 'A').trim();
        for (const pin of d.pins) cablePole(pen, pin); for (const x of [14, 110]) pen.box(x, 124, 16, 7, [0, 0, 3, 3], '#17181b'); plastic(pen, 0, 0, d.width, 126, 8, '#dfe2e7', '#6e747e'); pen.box(6, 6, 122, 70, 6, pen.fade(6, 6, 6, 76, '#3a3f49', '#1a1d23'), '#0b0c0e', 1);
        for (const [y, value, unit, color, name] of [[12, isOn || !s ? (s ? Math.max(0, s.volts) : p.voltage).toFixed(2) : '0.00', V, '#57e6ff', 'VOLTS'], [43, (s && isOn ? s.current : s ? 0 : p.limit).toFixed(3), A, '#ffd34d', 'AMPERES']]) { pen.box(12, y, 110, 27, 3, '#05080b', '#000', .8); pen.box(13, y + 1, 108, 10, 2.4, '#ffffff0d'); readout(pen, 102, y + 3.6, 20, value, color); pen.text(unit, 113, y + 18, 9, color, { weight: 700 }); pen.glow(70, y + 13, 46, color, isOn ? .16 : 0); }
        scale(pen, 160, 26, 14.8, '#6e747e'); scale(pen, 160, 67, 14.8, '#6e747e'); knob(pen, 160, 26, 13, p.voltage / 30, '#c3c9d3'); knob(pen, 160, 67, 13, p.limit / 5, '#c3c9d3'); pen.text('VOLTAGE', 160, 43.6, 4.6, '#3d424b', { weight: 600 }); pen.text('CURRENT', 160, 84.6, 4.6, '#3d424b', { weight: 600 });
        for (const [x, name, color, power] of [[20, 'CV', '#4cf07a', isOn && !s?.isLimited && s ? .9 : 0], [40, 'CC', '#ff5247', s?.isLimited ? .9 : 0], [60, 'OCP', '#ffb547', s?.isTripped ? .9 : p.hasProtection ? .3 : 0]]) { pen.dot(x, 86, 3.4, pen.ball(x, 86, 3.4, '#ffffff', power ? color : '#a9afb9', power ? darker(color, .3) : '#7d838e'), '#5b626c', .6); pen.glow(x, 86, 13, color, power); pen.text(name, x, 94.5, 5.5, '#3d424b', { weight: 600 }); }
        plastic(pen, 84, 80, 34, 18, 3, isOn ? '#2f9e57' : '#9aa0ab', '#4d525b'); pen.text('OUT', 101, 89.4, 7, '#fff', { weight: 700 }); for (const pin of d.pins) { const color = pin.name === '+' ? '#e2352c' : '#2b2e34'; pen.dot(pin.x + .8, 111.6, 9, '#00000040'); round(pen, pin.x, 110, 8.6, color, darker(color, .6)); pen.dot(pin.x, 110, 4.4, '#0b0c0e', GOLD, 1.2); pen.text(pin.name === '+' ? '+' : '−', pin.x - 13, 110, 9, '#3d424b', { weight: 700 }); }
        pen.text('DC POWER SUPPLY', 44, 110, 6, '#6e747e', { weight: 700 }); if (s?.isTripped) pen.text('OCP', 26, 20, 7, '#ffb547', { weight: 700 });
    },
    'ac-source'(pen, d, p, s) {
        poles(pen, d, 140); plastic(pen, 0, 0, 142, d.height, 7, '#3d475c', '#10141c'); pen.box(8, 8, 86, 56, 4, '#05100b', '#000', 1); pen.box(9, 9, 84, 16, 3, '#ffffff0a'); let net = ''; for (let i = 1; i < 6; i++) net += `M${8 + i * 14.3} 9V63`; for (let i = 1; i < 4; i++) net += `M9 ${8 + i * 14}H93`; pen.path(net, null, '#173a2a', .5); let line = ''; for (let x = 0; x <= 76; x += 2) line += `${x ? 'L' : 'M'}${13 + x} ${(36 - Math.sin(x / 76 * Math.PI * 4 + p.phase * Math.PI / 180) * 20).toFixed(1)}`; pen.path(line, null, '#4cf07a40', 4.4); pen.path(line, null, '#7dffa0', 1.5);
        pen.box(8, 68, 86, 26, 3, '#1b202b', '#0b0e14', .8); pen.text(volts(p.voltage, 1) + ' ~', 51, 76, 9, '#fff', { weight: 700 }); pen.text(quantity(p.frequency, 'Hz'), 51, 87.5, 8, '#b9c6e0', { weight: 600 }); scale(pen, 116, 30, 16.5, '#b9c6e0'); knob(pen, 116, 30, 14, p.voltage / 300, '#c3c9d3'); for (const pin of d.pins) { const color = pin.name === 'L' ? '#c8362e' : '#33363d'; round(pen, 133, pin.y, 6, color); pen.dot(133, pin.y, 2.6, '#0b0c0e', GOLD, .9); pen.text(pin.name, 121, pin.y + (pin.y > 50 ? 1 : 8), 6.4, '#eef3ff', { weight: 700 }); } pen.small(116, 84, '#ff5247', s ? .8 : 0);
    },
    lm2596: converter('LM2596', '#1f57b0'), xl6009: converter('XL6009', '#20499c'),
    xl4015(pen, d, p, s) { converter('XL4015', '#b3282e')(pen, d, p, s); pen.text(amps(s?.isOn ? Math.max(0, s.current) : p.limit), 100, d.height - 6, 6, s?.isLimited ? '#ffe04a' : '#ffe3e3', { font: MONO, weight: 600 }); },
    'li-charger'(pen, d, p, s) {
        pen.still(d.type, d, pen => { module(pen, d, '#1f7a46'); usb(pen, -6, 20, 22, 20, 'C'); }); if (p.isPlugged) { pen.path('M-30 30H-16', null, '#b9bec8', 6.6); pen.path('M-30 30H-16', null, '#f1f3f6', 5.4); plastic(pen, -22, 21, 18, 18, 3, '#eceef2', '#9ba1ab'); }
        body(pen, 24, 21, 17, 18, `${p.cells}S`, { legs: 'lr', pitch: 4, size: 7.5, color: '#dfe3ea' }); coil(pen, 47, 16, 16, '2R2'); bits(pen, ['c', 50, 38], ['c', 50, 44], ['R', 20, 12], ['r', 64, 12], ['t', 62, 50]); pen.text('USB-C', 34, 8, 6, '#dfffe9', { weight: 600 }); for (const pin of d.pins) { pen.box(79, pin.y - 5, 11, 10, 1, pen.fade(79, 0, 90, 0, '#f4dd94', GOLD, '#b08a2a'), '#7d5d10', .6); pen.dot(85, pin.y, 1.8, '#0b0c0e'); pen.text(pin.name, 71, pin.y, 7, '#fff', { weight: 700 }); } pen.small(30, 51, '#ff5247', s?.isOn && s.isCharging ? .9 : 0); pen.small(44, 51, '#4cf07a', s?.isOn && !s.isCharging ? .9 : 0);
    },
    ...Object.fromEntries([2, 4].map(count => [`level-converter-${count}`, (pen, d, p, s) => {
        module(pen, d, '#b3282e', 2); spikes(pen, d.pins.map(pin => ({ x: pin.x, y: pin.y ? 55 : 5 }))); for (const pin of d.pins) pen.text(pin.name.replace('.2', ''), pin.x, pin.y ? 47.5 : 12.5, 4.4, '#fff', { weight: 600 });
        for (let i = 0; i < count; i++) { const x = d.pins.find(pin => pin.name === `LV${i + 1}`).x; bits(pen, ['t', x, 30], ['r', x, 40]); pen.small(x, 20.5, '#4cf07a', s?.levels?.[i] ? .8 : 0); }
    }])),

    '74hc00': logic('74HC00'), '74hc02': logic('74HC02'), '74hc04': logic('74HC04'), '74hc08': logic('74HC08'), '74hc14': logic('74HC14'), '74hc32': logic('74HC32'), '74hc86': logic('74HC86'), '74hc74': logic('74HC74'), cd4017: logic('CD4017'), cd4511: logic('CD4511'),
    ne555: logicChip('NE555', (s, pin) => pin === 'OUT' && s ? s.isHigh : null), lm393: logicChip('LM393', (s, pin) => s?.outputs && pin.startsWith('OUT') ? s.outputs[pin[3] - 1] : null),
};
