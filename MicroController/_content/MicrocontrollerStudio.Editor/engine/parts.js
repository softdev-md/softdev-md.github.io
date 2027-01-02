// How the parts look. A drawing gets the canvas in the units of the part, its properties and what the simulation says about it.
import { boards } from './drawings/boards.js';
import { brushless } from './drawings/brushless.js';
import { controls, drivers, pixel } from './drawings/controls.js';
import { electric, logicChip } from './drawings/electric.js';
import { DIALS, GROUND, KEYS, instruments, plank, sockets } from './drawings/instruments.js';
import { chassis } from './drawings/chassis.js';
import { go2 } from './drawings/go2.js';
import { hydraulics } from './drawings/hydraulics.js';
import { servoDrivers } from './drawings/servo-driver.js';
import { vehicle } from './drawings/vehicle.js';
import { bits, cable, chip, darker, hole, holes, knob, lamp, leg, metal, module, paler, plastic, quartz, regulator, round, scale, screw, screws, shaft, sheen, spikes, twoLegs, wheel } from './drawings/material.js';
import { LIGHTS, METAL, MONO, Pen, labels, mix, ohms } from './drawings/pen.js';
import { quantity } from './units.js';
import { beside, colors } from './theme.js';

export { LIGHTS, mix, ohms };

const breadboard = (pen, d) => pen.still(d.type, d, pen => {
    const isRail = ({ name }) => name.length > 2 && (name[1] === '+' || name[1] === '-'), rail = name => d.pins.find(pin => pin.name === name), { width: w, height: h } = d;
    plank(pen, d, 5); pen.box(4, 109.5, w - 8, 11, 1, pen.fade(0, 109, 0, 121, GROUND.slot, GROUND.low)); for (const y of [49, 181]) { pen.path(`M1 ${y}H${w - 1}`, null, GROUND.line, .9); pen.path(`M1 ${y + 1}H${w - 1}`, null, GROUND.shine, .6); }
    for (const [name, y, color] of [['t+1', 12, '#e2453c'], ['t-1', 38, '#3f7ee8'], ['b+1', 192, '#e2453c'], ['b-1', 218, '#3f7ee8']]) {
        const { x, y: at } = rail(name); pen.c.fillStyle = color; pen.c.fillRect(x - 4, y - .6, w - 2 * x + 8, 1.2);
        for (const place of [x - 11, w - x + 11]) pen.text(name[1] === '+' ? '+' : '−', place, at, 9, color, { weight: 700 });
    }
    sockets(pen, d);
    for (const { name, x, y } of d.pins) {
        if (isRail({ name })) continue;
        if (name.endsWith('1') && name.length === 2) for (const place of [x - 10, w - x + 10]) pen.text(name[0], place, y, 5.5, GROUND.ink, { weight: 600 });
        const column = Number(name.slice(1)); if ((name[0] === 'a' || name[0] === 'j') && (column === 1 || column % 5 === 0)) pen.text(column, x, name[0] === 'a' ? y - 9 : y + 9, 5, GROUND.ink, { weight: 600 });
    }
});

/** Boards without pins of their own that are pieces of other parts. */
const STRIP = { type: 'strip', width: 21, height: 70, pins: [] }, DRIVER = { type: 'driver', width: 62, height: 98, pins: [] };
const piece = (pen, d, x, y, color) => { pen.c.save(); pen.c.translate(x, y); module(pen, d, color, 2); pen.c.restore(); };

const drawings = {
    ...boards, ...electric, ...controls, ...drivers, ...servoDrivers, ...go2, ...brushless, ...vehicle, ...chassis, ...hydraulics, ...instruments,
    battery(pen, d, p) {
        for (const [y, color] of [[20, '#e8433a'], [40, '#3d4048']]) cable(pen, `M108 ${y}H119`, color); pen.shadow(0, 3, 110, 54, 6, 2.4); pen.box(0, 3, 110, 54, 5, pen.fade(0, 3, 0, 57, '#1b1c20', [.12, '#6b6f79'], [.3, '#33363d'], [.8, '#1d1f23'], '#08090a'), '#050506', 1); pen.box(0, 3, 30, 54, [5, 0, 0, 5], pen.fade(0, 3, 0, 57, '#9c6e14', [.12, '#ffe9a8'], [.3, '#e3ae37'], [.8, '#b07d17'], '#6e4b08')); pen.box(105, 3, 5, 54, [0, 5, 5, 0], sheen(pen, 105, 3, 5, 54));
        pen.text(quantity(+p.voltage.toFixed(1), 'V'), 64, 31, 16, '#fff', { weight: 800 }); pen.text('+', 97, 20, 12, '#ff8a82', { weight: 700 }); pen.text('−', 97, 40, 12, '#dfe3ea', { weight: 700 });
    },
    l298n(pen, d, p, s) {
        pen.still(d.type, d, pen => { module(pen, d, '#b3232b'); for (const [x, y] of [[8, 8], [162, 8], [162, 162]]) hole(pen, x, y, 3.2);
        pen.shadow(44, 8, 82, 50, 1, 3); pen.box(44, 8, 82, 50, 1, pen.fade(0, 8, 0, 58, '#3a3d44', '#131417'), '#050506', .8); for (let i = 0; i < 9; i++) pen.box(45.6 + i * 9, 8, 5.4, 46, .8, pen.fade(45 + i * 9, 0, 51 + i * 9, 0, '#5b606b', '#33363d', '#17181b'), '#08090a', .4); pen.box(44, 50, 82, 8, 1, '#24262b'); screw(pen, 85, 54, 3, 30, true);
        for (let i = 0; i < 9; i++) pen.box(59.4 + i * 6, 82, 2.4, 5, .3, i % 2 ? '#e3e6eb' : '#a9afb9'); chip(pen, 56, 62, 58, 20, 'L298N', { legs: '', size: 9 });
        const at = names => names.map(name => d.pins.find(pin => pin.name === name)); screws(pen, 0, 49, 19, 42, at(['OUT1', 'OUT2']), 'l', '#2f7fd6'); screws(pen, 151, 49, 19, 42, at(['OUT4', 'OUT3']), 'r', '#2f7fd6'); screws(pen, 9, 150, 62, 20, at(['12V', 'GND', '5V']), 'b', '#2f7fd6');
        for (const x of [41, 129]) { pen.shadow(x - 11, 100, 22, 22, 11, 3); round(pen, x, 111, 11, '#2b4f94', '#0d1a36'); pen.dot(x, 111, 8, pen.ball(x, 111, 8, '#ffffff', '#d3d8df', '#8f959f'), '#6e747e', .6); pen.path(`M${x - 5} 111H${x + 5}M${x} 106V116`, null, '#8a909b', .9); }
        const low = d.pins.filter(pin => pin.x > 80 && pin.x < 150); spikes(pen, low.map(pin => ({ x: pin.x, y: 165 }))); for (const pin of low) pen.text(pin.name, pin.x, 157, 5, '#fff', { align: 'left', turn: -90, weight: 600 });
        regulator(pen, 77, 118, '78M05'); bits(pen, ['d', 64, 98], ['d', 64, 106], ['d', 106, 98], ['d', 106, 106], ['r', 60, 130], ['r', 108, 130], ['c', 64, 116], ['r', 106, 116], ['C', 30, 30], ['C', 140, 30]);
        ['OUT1', 'OUT2'].forEach((name, i) => pen.text(name, 23, 60 + i * 20, 6, '#fff', { align: 'left', weight: 600 })); ['OUT4', 'OUT3'].forEach((name, i) => pen.text(name, 147, 60 + i * 20, 6, '#fff', { align: 'right', weight: 600 }));
        ['12V', 'GND', '5V'].forEach((name, i) => pen.text(name, 20 + i * 20, 143.5, 6, '#fff', { weight: 600 })); });
        pen.small(85, 96, '#ff5247', s?.isOn ? .9 : 0);
        s?.outputs?.forEach((level, i) => { const x = i < 2 ? 27 : 143, y = [68, 88, 88, 68][i]; if (level) pen.path(level > 0 ? `M${x - 3} ${y + 2}L${x} ${y - 2}L${x + 3} ${y + 2}` : `M${x - 3} ${y - 2}L${x} ${y + 2}L${x + 3} ${y - 2}`, null, level > 0 ? '#8dff9e' : '#ffd0ce', 1.4); });
    },
    breadboard, 'breadboard-full': breadboard,
    resistor(pen, d, p) {
        leg(pen, 'M0 10H60', 2.2); pen.shadow(12, 4, 36, 12, 4); const shape = 'M12 6Q12 2 16 2Q20 2 22 4H38Q40 2 44 2Q48 2 48 6V14Q48 18 44 18Q40 18 38 16H22Q20 18 16 18Q12 18 12 14Z'; pen.path(shape, '#dcc08e', '#7d6337', 1);
        bands(p.resistance).forEach((color, i) => pen.box([16, 23, 29, 42.5][i], i === 0 || i === 3 ? 2.4 : 4.2, 3.2, i === 0 || i === 3 ? 15.2 : 11.6, 0, color)); pen.path(shape, pen.fade(0, 2, 0, 18, '#ffffff26', [.22, '#ffffffa0'], [.42, '#ffffff10'], [.6, '#00000000'], '#00000073'));
        pen.text(ohms(p.resistance), 30, -5, 7, beside('#b9bdc6'));
    },
    potentiometer(pen, d, p) {
        for (const pin of d.pins) leg(pen, `M${pin.x} 54V70`, 2.6); plastic(pen, 2, 2, 56, 56, 6, '#2660b8', '#12306b'); pen.dot(30, 30, 24, pen.ball(30, 30, 24, '#ffffff', '#d9dde3', '#a3a9b4'), '#7d838e', .8); scale(pen, 30, 30, 19, '#4d525b'); knob(pen, 30, 30, 17.5, p.value / 100);
        pen.text('−', 8.5, 53, 8, '#fff', { weight: 700 }); pen.text('+', 51.5, 53, 8, '#fff', { weight: 700 });
    },
    button(pen, d, p, s) {
        for (const pin of d.pins) pen.box(pin.x === 0 ? 0 : 50, pin.y - 2.2, 10, 4.4, .6, pen.fade(0, pin.y - 2, 0, pin.y + 2, '#f3f5f7', '#a9afb9'), '#6e747e', .5);
        plastic(pen, 8, 8, 44, 44, 3, '#33363d', '#08090a'); metal(pen, 10.5, 10.5, 39, 39, 2); for (const [x, y] of [[14, 14], [46, 14], [14, 46], [46, 46]]) round(pen, x, y, 2.2, '#8a909b', '#4d535d', .6);
        const color = LIGHTS[p.color] ?? LIGHTS.red, isDown = s?.isPressed, y = isDown ? 30.6 : 29.6; pen.dot(30, 30.6, 16, '#17181b'); if (!isDown) pen.dot(30.8, 32.4, 15.4, '#00000066'); round(pen, 30, y, isDown ? 14 : 15, mix(color, '#000000', isDown ? .4 : .18), mix(color, '#000000', .6)); pen.dot(30, y, isDown ? 9.5 : 10.5, pen.fade(20, y - 10, 40, y + 10, mix(color, '#000000', isDown ? .4 : .2), mix(color, '#ffffff', isDown ? 0 : .18)));
        if (p.key) { pen.text(p.key.toUpperCase(), 30, y + .4, 10, '#000b', { weight: 700 }); }
    },
    'slide-switch'(pen, d, p) {
        for (const pin of d.pins) leg(pen, `M${pin.x} 28V40`, 2.4); metal(pen, 2, 4, 56, 26, 2.4); for (const x of [6.5, 53.5]) pen.dot(x, 17, 2, '#33363d', '#767c87', .6); pen.box(12, 10, 36, 14, 1.6, '#0b0c0e', '#5b616c', .8); plastic(pen, p.isRight ? 31.5 : 13.5, 7, 15, 20, 2, '#2b2e34', '#050506'); for (let i = 0; i < 4; i++) { const x = (p.isRight ? 34.6 : 16.6) + i * 2.9; pen.box(x, 10, 1, 14, 0, '#08090a'); pen.box(x + 1, 10, .7, 14, 0, '#ffffff33'); }
    },
    joystick(pen, d, p, s) {
        pen.still(d.type, d, pen => { module(pen, d, '#1a2a52'); holes(pen, d, 8, 3); metal(pen, 15, 13, 70, 70, 4); for (const [x, y, w, h] of [[2.5, 34, 13, 28], [36, 2, 28, 11.5]]) plastic(pen, x, y, w, h, 1.6, '#2f7a52'); bits(pen, ['R', 91, 40], ['C', 91, 54]); });
        const x = 50 + p.horizontal / 100 * 14, y = 48 + p.vertical / 100 * 14;
        pen.dot(50, 48, 33, '#08090a', '#5b616c', 1); pen.dot(50, 48, 27, pen.ball(50, 48, 27, '#3a3d44', '#1d1f23', '#0b0c0e')); pen.dot(x + 2, y + 4, 23, '#00000059'); round(pen, x, y, s?.isPressed ? 20.5 : 22.5, '#26282d', '#050506', 1.2); pen.dot(x, y, 15, pen.fade(x - 12, y - 12, x + 12, y + 12, '#17181b', '#4d525b'), '#08090a', .8); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; pen.dot(x + Math.cos(a) * 11, y + Math.sin(a) * 11, 1, '#08090a'); }
        spikes(pen, d.pins.map(pin => ({ ...pin, y: 115 }))); for (const pin of d.pins) pen.text(pin.name, pin.x, 107, 5, '#eef3ff', { align: 'left', turn: -90, weight: 600 });
    },
    led(pen, d, p, s) {
        const color = LIGHTS[p.color] ?? LIGHTS.red, light = s?.lights?.[0] ?? 0;
        leg(pen, 'M15 38V48Q15 50 13 51L10 53V60', 2.2); leg(pen, 'M25 38V48Q25 50 27 51L30 53V60', 2.2);
        lamp(pen, 20, 24, 12, color, light); pen.box(6, 34, 28, 5.4, [1.5, 1.5, 2.5, 2.5], pen.fade(6, 0, 34, 0, mix(color, '#000000', .5), mix(color, '#ffffff', .15 + light * .3), mix(color, '#000000', .55)), mix(color, '#000000', .6), .8);
    },
    'rgb-led'(pen, d, p, s) {
        const [red = 0, green = 0, blue = 0] = s?.lights ?? [], light = Math.max(red, green, blue), color = light > .02 ? '#' + [red, green, blue].map(value => Math.round(255 * value / light).toString(16).padStart(2, '0')).join('') : '#e9ecf2';
        d.pins.forEach((pin, i) => leg(pen, `M${17 + i * 5.3} 38V46L${pin.x} 52V60`, 2, i === 1 ? '#9aa0ab' : METAL)); lamp(pen, 25, 24, 13, color, light, '#dfe4ec'); pen.box(10, 34.4, 30, 5.4, [1.5, 1.5, 2.5, 2.5], pen.fade(10, 0, 40, 0, '#8a909b', '#eef0f3', '#8a909b'), '#767c87', .8);
        d.pins.forEach((pin, i) => pen.text(['R', p.common === 'anode' ? '+' : '−', 'G', 'B'][i], pin.x, 67, 5.5, beside(['#ff8a82', '#c3c8d0', '#86f0a0', '#93b8ff'][i]), { weight: 700 }));
    },
    'seven-segment'(pen, d, p, s) {
        for (const pin of d.pins) pen.dot(pin.x, pin.y, 2.4, METAL, '#767c87', .6);
        plastic(pen, 3, 4, 74, 102, 2.4, '#26282d', '#050506'); pen.box(7, 8, 66, 94, 1.5, pen.fade(7, 8, 73, 102, '#1b1c20', '#0d0e10')); const color = LIGHTS[p.color] ?? LIGHTS.red, lights = s?.lights ?? [];
        ['M26 18H56', 'M58 20L54 52', 'M53 57L49 90', 'M18 92H46', 'M20 57L16 90', 'M25 20L21 52', 'M24 55H50'].forEach((segment, i) => { pen.path(segment, null, mix('#3b3e45', color, lights[i] ?? 0), 6.5); if (lights[i] > .2) pen.path(segment, null, mix(color, '#ffffff', .55), 2); });
        pen.dot(62, 92, 4, mix('#3b3e45', color, lights[7] ?? 0)); pen.glow(38, 55, 58, color, Math.min(.5, lights.reduce((sum, value) => sum + value, 0) / 14));
    },
    buzzer(pen, d, p, s) {
        for (const pin of d.pins) leg(pen, `M${pin.x} 50V70`, 2.2);
        pen.shadow(2, 2, 56, 56, 28, 3); round(pen, 30, 30, 28, '#26282d', '#050506', 1.2); pen.dot(30, 30, 23.5, pen.fade(12, 12, 48, 48, '#17181b', '#3f434c'), '#0b0c0e', .8); pen.dot(30, 30, 20.5, pen.ball(30, 30, 20.5, '#4a4d55', '#26282d', '#17181b')); pen.dot(30, 30, 5.4, '#050506', '#5b616c', 1); pen.text('+', 15, 45, 9, '#eef0f3', { weight: 700 });
        if (s?.frequency) { const time = performance.now() / 260; for (let i = 0; i < 3; i++) { const t = (time + i / 3) % 1; pen.c.save(); pen.c.globalAlpha = (1 - t) * .8; pen.dot(30, 30, 30 + t * 16, null, '#8ab8ff', 1.6); pen.c.restore(); } }
    },
    neopixel(pen, d, p, s) {
        pen.still(d.type, d, pen => { module(pen, d, '#1f2126', 3); pen.pads(d.pins.map(pin => ({ ...pin, x: pin.x ? 195 : 5 }))); for (let i = 0; i < 7; i++) bits(pen, ['C', 35.7 + i * 21.4, 33]); });
        for (let i = 0; i < 8; i++) { const x = 25 + i * 21.4, value = s?.colors?.[i] ?? 0; pixel(pen, x, 20, 16, value, 1); }
    },
    oled(pen, d, p, s) {
        pen.still(d.type, d, pen => { module(pen, d, '#1b3a86'); holes(pen, d, 7, 2.6); pen.pads(d.pins.map(pin => ({ ...pin, y: 5 }))); d.pins.forEach(pin => pen.text(pin.name, pin.x, 12.4, 4, '#fff', { weight: 600 }));
        pen.box(50, 95, 50, 14, 1, pen.fade(0, 95, 0, 109, '#d98a2b', '#a3611a'), '#6b3f0a', .5); if (pen.isFine) for (let x = 54; x < 98; x += 4) pen.path(`M${x} 97V108`, null, '#6b3f0a66', .7); pen.shadow(8, 17, 134, 79, 1.5, 2.4); pen.box(8, 17, 134, 79, 1.5, pen.fade(8, 17, 142, 96, '#1d222c', '#07090d', '#11151c'), '#3b4252', .8); pen.box(10, 23, 130, 68, 1, '#030406'); }); screen(pen, 11, 25, s?.pixels, s?.contrast ?? 0); if (pen.isFine) pen.path('M9 18H70L30 95H9Z', '#ffffff0a');
    },
    ili9341(pen, d, p, s) {
        pen.still(d.type, d, pen => { module(pen, d, '#b3232b'); for (const x of [8, d.width - 8]) for (const y of [8, d.height - 20]) hole(pen, x, y, 2.8);
        spikes(pen, d.pins.map(pin => ({ ...pin, y: 265 }))); d.pins.forEach(pin => pen.text(pin.name, pin.x, d.height - 11, 4.2, '#fff', { align: 'left', turn: -90, weight: 600 }));
        pen.shadow(9, 15, 152, 226, 2, 3); pen.box(9, 15, 152, 226, 2, pen.fade(9, 15, 161, 241, '#ffffff', '#dfe3e8', '#c3c9d2'), '#8a909b', .8); pen.box(13, 24, 144, 192, 1, '#0a0b0e', '#3b3e45', .6); }); picture565(pen, 13, 24, 144, 192, s); if (pen.isFine && !s?.isOn) pen.path('M13 24H100L40 216H13Z', '#ffffff0c'); pen.box(60, 224, 50, 12, 1, pen.fade(0, 224, 0, 236, '#e0983a', '#a8671c'), '#6b3f0a', .5);
    },
    'sd-card'(pen, d, p, s) {
        pen.still(d.type, d, pen => { module(pen, d, '#1f57b0'); holes(pen, d, 6.5, 2.4); spikes(pen, d.pins.map(pin => ({ ...pin, y: 95 }))); d.pins.forEach(pin => pen.text(pin.name, pin.x, d.height - 11, 4.2, '#fff', { align: 'left', turn: -90, weight: 600 }));
        pen.shadow(24, -8, 42, 44, 3); pen.box(24, -8, 42, 46, 3, pen.fade(24, -8, 66, 36, '#3f434c', '#1d1f23', '#0d0e10'), '#050506', .8); pen.text('microSD', 45, 2, 7, '#fff', { weight: 700 }); pen.text('32 GB'.replace('G', 'M'), 45, 10, 5, '#c3c8d0'); metal(pen, 15, 16, 60, 48, 2); pen.path('M30 16H60L56 24H34Z', '#1d1f23', '#767c87', .6); for (const x of [22, 62]) pen.box(x, 30, 6, 14, 1, '#9aa0ab', '#767c87', .5); pen.text('SD', 45, 46, 10, '#8a909b', { weight: 700 });
        chip(pen, 24, 69, 12, 8, '', { legs: 'tb', pitch: 2.4, long: 2 }); bits(pen, ['r', 50, 70], ['r', 50, 76], ['c', 62, 70], ['c', 62, 76], ['C', 76, 74]); }); pen.small(12, 74, '#4cf07a', s?.isActive ? .9 : 0);
    },
    'web-server'(pen, d, p, s) {
        plastic(pen, 0, 0, d.width, d.height, 5, '#2b303b', '#08090c');
        for (const y of [8, 31]) { pen.box(7, y, d.width - 14, 20, 2, pen.fade(0, y, 0, y + 20, '#4d5566', '#2f3541', '#20242d'), '#0b0d12', .8); for (let x = 48; x < d.width - 34; x += 5) pen.box(x, y + 4, 2.6, 12, 1.2, '#0b0d12'); for (const x of [d.width - 29, d.width - 20]) pen.box(x, y + 4, 7, 12, 1, '#14171d', '#5b6272', .5); pen.small(17, y + 10, '#4cf07a', s ? y === 8 && s.isAsked ? 1 : .45 : 0); pen.small(29, y + 10, '#3f9cff', s?.isAsked ? 1 : 0); }
        const name = p.host || '—'; pen.text(name.length > 20 ? name.slice(0, 19) + '…' : name, d.width / 2, 66, 9.5, '#eef3ff', { weight: 600 });
    },
    lcd1602(pen, d, p, s) {
        pen.still(d.type, d, pen => { module(pen, d, '#1f7a46'); holes(pen, d, 7.5, 3); spikes(pen, d.pins.map(pin => ({ ...pin, x: 5 }))); labels(pen, d.pins.map(pin => ({ ...pin, x: 5 })), { side: 'right', size: 5.2, color: '#fff' }); pen.pads(Array.from({ length: 16 }, (_, i) => ({ x: 84 + i * 10, y: 8 })));
        pen.shadow(32, 17, 276, 96, 2, 3); pen.box(32, 17, 276, 96, 2, pen.fade(32, 17, 60, 113, '#4a4d55', '#1d1f23', '#0d0e10'), '#050506', 1); for (const x of [60, 150, 240]) for (const y of [14.6, 110.6]) pen.box(x, y, 16, 5, 1, '#2b2e34', '#050506', .5); }); const isLit = s?.isLit, isGreen = p.background === 'green', back = isGreen ? isLit ? '#9fcf3a' : '#4f6624' : isLit ? '#2b55e6' : '#152a63', ink = isGreen ? '#1c2a0c' : isLit ? '#f2f6ff' : '#5e78c0';
        pen.box(41, 29, 258, 72, 2, pen.fade(41, 29, 299, 101, paler(back, .12), back, darker(back, .14)), '#000', 1); const { c } = pen;
        for (let line = 0; line < 2; line++) for (let column = 0; column < 16; column++) {
            const x = 47 + column * 15.5, y = 36 + line * 30; c.fillStyle = isGreen ? '#0000000e' : '#ffffff10'; c.fillRect(x, y, 13, 27);
            const code = s?.text?.[line][column]; if (code === undefined || code === 32) continue;
            if (code < 16) { c.fillStyle = ink; for (let row = 0; row < 8; row++) for (let bit = 0; bit < 5; bit++) if (s.glyphs[(code & 7) * 8 + row] >> 4 - bit & 1) c.fillRect(x + bit * 2.6, y + row * 3.35, 2.4, 3.1); }
            else pen.text(code === 0xdf ? '°' : code === 0x7e ? '→' : code === 0x7f ? '←' : code === 0xff ? '█' : String.fromCharCode(code), x + 6.5, y + 14.5, 21, ink, { font: MONO, weight: 600 });
        }
        if (s?.cursor) { c.fillStyle = ink; const x = 47 + s.cursor.column * 15.5, y = 36 + s.cursor.line * 30; if (s.cursor.isBlinking && performance.now() % 1000 < 500) c.fillRect(x, y, 13, 27); else c.fillRect(x, y + 25, 13, 2); }
    },
    'hc-sr04'(pen, d, p, s) {
        pen.still(d.type, d, pen => { module(pen, d, '#1f62b5'); for (const x of [6.5, 173.5]) for (const y of [6.5, 83.5]) hole(pen, x, y, 2.4);
        for (const x of [42, 138]) { pen.dot(x + 1.5, 44.5, 33.5, '#00000052'); pen.dot(x, 42, 32.5, pen.fade(x - 26, 16, x + 26, 68, '#ffffff', [.35, '#c9ced6'], [.6, '#eceef2'], '#8a909b'), '#6e747e', 1); pen.dot(x, 42, 27, '#17181b', '#767c87', 1); pen.dot(x, 42, 25, pen.ball(x, 42, 25, '#6b6f79', '#3a3d44', '#1d1f23')); let net = ''; for (let i = -6; i <= 6; i++) { const half = Math.sqrt(625 - (i * 3.7) ** 2).toFixed(1), at = (i * 3.7).toFixed(1); net += `M${x + +at} ${42 - half}V${42 + +half}M${x - half} ${42 + +at}H${x + +half}`; } pen.path(net, null, '#0d0e10', .9); pen.path(`M${x - 24} 24A30 30 0 0 1 ${x - 6} 12.6`, null, '#ffffffcc', 1.6); }
        quartz(pen, 79, 7, 22, 10, '4.000'); chip(pen, 82, 30, 16, 12, '', { legs: 'tb', pitch: 2.6, long: 2.2 }); bits(pen, ['r', 90, 50], ['r', 90, 56], ['C', 76, 24], ['C', 104, 24]); pen.text('HC-SR04', 90, 23.4, 5.4, '#fff', { weight: 700 }); spikes(pen, d.pins.map(pin => ({ ...pin, y: 85 }))); d.pins.forEach(pin => pen.text(pin.name, pin.x, 78, 4.8, '#fff', { align: 'left', turn: -90, weight: 600 }));
        pen.text('T', 42, 80.5, 7, '#fff', { weight: 700 }); pen.text('R', 138, 80.5, 7, '#fff', { weight: 700 }); });
        if (s?.isPowered) { const time = performance.now() / 700; if (s.isMeasuring) for (let i = 0; i < 3; i++) { const t = (time + i / 3) % 1; pen.c.save(); pen.c.globalAlpha = (1 - t) * .7; pen.c.beginPath(); pen.c.arc(42, 42, 34 + t * 34, -2.3, -.84); pen.c.strokeStyle = '#7db7ff'; pen.c.lineWidth = 1.8; pen.c.stroke(); pen.c.restore(); } pen.text(quantity(Math.round(p.distance), 'cm'), 90, -10, 10, beside('#9cc6ff'), { weight: 600 }); }
    },
    pir(pen, d, p, s) {
        pen.still(d.type, d, pen => { module(pen, d, '#1f7a46'); holes(pen, d, 7, 2.6); spikes(pen, d.pins.map(pin => ({ ...pin, y: 95 }))); d.pins.forEach(pin => pen.text(pin.name, pin.x, 87.4, 4, '#fff', { weight: 600 })); for (const x of [18, 82]) { plastic(pen, x - 7, 80, 14, 14, 2, '#e08a2b'); screw(pen, x, 87, 4, x, true); }
        plastic(pen, 16, 8, 68, 68, 5, '#eceef2', '#9ba1ab'); pen.dot(51, 44, 32, '#00000026'); pen.dot(50, 42, 31, pen.ball(50, 42, 31, '#ffffff', [.5, '#eceef2'], '#b3b9c4'), '#9ba1ab', .9);
        // The lens: small six-sided windows.
        if (pen.isFine) { let net = ''; for (let row = -3; row <= 3; row++) for (let i = -3; i <= 3; i++) { const x = 50 + i * 8.6 + (row & 1) * 4.3, y = 42 + row * 7.4; if (Math.hypot(x - 50, y - 42) < 26) net += `M${x} ${y - 4.9}l4.3 2.45v4.9l-4.3 2.45l-4.3 -2.45v-4.9z`; } pen.path(net, null, '#9ba1ab80', .7); } pen.path('M28 30Q33 18 46 15', null, '#ffffff', 3); });
        pen.glow(50, 42, 46, '#ff5247', s?.isActive ? .75 : 0);
    },
    dht22(pen, d, p, s) {
        pen.still(d.type, d, pen => { for (const pin of d.pins) leg(pen, `M${pin.x} 90V110`, 2.2);
        plastic(pen, 6, 2, 58, 90, 3.4, '#f0f2f5', '#9ba1ab'); pen.dot(35, 9.6, 3.6, '#aab0ba', '#8a909b', .8); pen.dot(35, 10.2, 2.4, '#4d525b'); pen.box(9.5, 16, 51, 52, 2, null, '#00000024', .8); for (let row = 0; row < 7; row++) for (let i = 0; i < 4; i++) { const x = 12 + i * 12, y = 20 + row * 6.7; pen.box(x, y, 10, 3.7, 1.7, pen.fade(0, y, 0, y + 3.7, '#4d525b', '#8a909b')); pen.box(x, y + 3.4, 10, .9, .4, '#ffffff'); } });
        pen.text(quantity(p.temperature.toFixed(1), '°C'), 35, 75.6, 8.5, '#b8433c', { weight: 700 }); pen.text(`${Math.round(p.humidity)} %`, 35, 85.4, 7, '#2c64b4', { weight: 600 }); if (s?.isBusy) pen.glow(35, 45, 30, '#4b8dff', .4);
    },
    photoresistor(pen, d, p) { twoLegs(pen); pen.shadow(3, 3, 34, 34, 17); pen.dot(20, 20, 17, pen.ball(20, 20, 17, '#fbe7c0', '#dcb578', '#a67c3e'), '#7d5a26', 1); pen.dot(20, 20, 13.8, pen.ball(20, 20, 13.8, '#fff6df', '#f0d7a6', '#d9b87a'), '#b08a4c', .6); pen.path('M10 13H30Q32 13 32 15.5Q32 18 30 18H10Q8 18 8 20.5Q8 23 10 23H30Q32 23 32 25.5Q32 28 30 28H12', null, '#a4462e', 1.9); for (const x of [9.4, 30.6]) pen.dot(x, 20.5, 1.5, '#d9dde3', '#767c87', .5); pen.path('M8 15Q11 8 19 6.4', null, '#ffffffa6', 1.5); pen.text(lux(p.light), 20, -5, 7, beside('#e3cf9a')); },
    thermistor(pen, d, p) { twoLegs(pen); pen.shadow(6, 7, 28, 28, 14); pen.path('M6 21A14 14 0 1 1 34 21Q34 28 28 33L25 30.5H15L12 33Q6 28 6 21Z', pen.ball(20, 21, 15, '#5b606b', '#26282d', '#0d0e10'), '#050506', 1); pen.path('M10 17Q12.6 11 19 10', null, '#ffffff66', 1.6); pen.text('10K', 20, 21.5, 7.5, '#dfe3ea', { weight: 600 }); pen.text(quantity(p.temperature.toFixed(0), '°C'), 20, 0, 7, beside('#ff9d95')); },
    'line-sensor'(pen, d, p, s) {
        pen.still(d.type, d, pen => { module(pen, d, '#1f57b0'); spikes(pen, d.pins.map(pin => ({ ...pin, y: 5 }))); d.pins.forEach(pin => pen.text(pin.name, pin.x, 12.4, 4, '#fff', { weight: 600 })); plastic(pen, 27, 18, 16, 16, 1.6, '#2b6bd6'); screw(pen, 35, 26, 5, 30, true); chip(pen, 26, 46, 18, 12, 'LM393', { legs: 'tb', pitch: 4, size: 4 }); hole(pen, 35, 68, 3); bits(pen, ['R', 14, 24], ['R', 56, 24], ['R', 14, 56], ['c', 56, 58], ['r', 18, 68], ['r', 52, 68]);
        plastic(pen, 14, 76, 42, 24, 2, '#1d1f23', '#050506'); for (const [x, color] of [[25, '#5c86d6'], [45, '#26282d']]) { pen.dot(x, 88, 8, '#08090a'); pen.dot(x, 88, 7, pen.ball(x, 88, 7, paler(color, .6), color, darker(color, .6))); pen.dot(x - 2.2, 85.6, 1.6, '#ffffffb0'); } }); pen.small(14, 42, '#4cf07a', s?.isPowered ? .8 : 0); pen.small(56, 42, '#ff5247', s?.isWhite ? .9 : 0);
        const shade = Math.round(25 + p.reflection * 2.2).toString(16).padStart(2, '0'); pen.box(8, 103, 54, 6, 1, `#${shade}${shade}${shade}`, '#555a63', .6);
    },
    mpu6050(pen, d, p) {
        pen.still(d.type, d, pen => { module(pen, d, '#2447a3'); pen.pads(d.pins.map(pin => ({ ...pin, y: 5 }))); d.pins.forEach(pin => pen.text(pin.name, pin.x, 11, 4.6, '#fff', { align: 'left', turn: 90, weight: 600 })); for (const x of [7, 93]) hole(pen, x, 73, 3); pen.c.save(); chip(pen, 39, 37, 22, 22, 'MPU', { legs: 'trbl', pitch: 3, long: 1.8, size: 6, second: '6050' }); pen.c.restore(); regulator(pen, 72, 36, '3V3');
        bits(pen, ['R', 30, 36], ['R', 30, 48], ['C', 68, 62], ['c', 50, 68], ['r', 62, 68], ['R', 90, 20], ['r', 82, 58]); pen.small(88, 64, '#4cf07a', 0); pen.path('M14 66H26M23 63.5L26 66L23 68.5M14 66V54M11.5 57L14 54L16.5 57', null, '#fff', 1); pen.text('X', 30, 66, 5.5); pen.text('Y', 14, 49, 5.5); pen.text('GY-521', 74, 74, 5.5, '#fff', { weight: 600 }); });
    },
    servo(pen, d, p, s) {
        ['#6b4a2b', '#c8372f', '#e98a2b'].forEach((color, i) => cable(pen, `M0 ${50 + i * 10}H18Q26 ${50 + i * 10} 30 60`, color)); for (const x of [140, 12]) { plastic(pen, x, 24, x > 100 ? 15 : 13, 72, 2, '#2461c4', '#0d2c66'); for (const y of [36, 84]) { pen.dot(x + 7, y, 3.6, '#173f87'); pen.dot(x + 7, y, 2.8, colors.stage, '#0008', .6); } } plastic(pen, 24, 18, 117, 84, 4, '#2766cf', '#0d2c66'); pen.path('M36 19V101M128 19V101', null, '#00000033', .8); for (const x of [30, 135]) for (const y of [25, 95]) screw(pen, x, y, 2.8, x + y, true);
        pen.box(38, 70, 44, 22, 1.5, pen.fade(0, 70, 0, 92, '#ffffff', '#dfe3e8'), '#9ba1ab', .6); pen.text('SERVO', 60, 77.6, 7.5, '#1f4b9c', { weight: 800 }); pen.text('180°', 60, 86.6, 5.4, '#4d525b', { weight: 600 });
        round(pen, 104, 60, 30, '#2158b8', '#0d2c66'); if (pen.isFine) { let marks = ''; for (let i = 0; i <= 12; i++) { const a = (i * 15) * Math.PI / 180, long = i % 3 ? 2 : 4; marks += `M${(104 + Math.sin(a) * 28.6).toFixed(2)} ${(60 - Math.cos(a) * 28.6).toFixed(2)}L${(104 + Math.sin(a) * (28.6 - long)).toFixed(2)} ${(60 - Math.cos(a) * (28.6 - long)).toFixed(2)}`; } pen.path(marks, null, '#cfe0ff', .9); }
        const angle = s?.angle ?? 90; pen.c.save(); pen.c.translate(104, 60); pen.c.rotate((90 - angle) * Math.PI / 180);
        const arm = (turn, isShadow) => { pen.c.save(); if (isShadow) pen.c.translate(1.4, 2.4); pen.c.rotate(turn); if (isShadow) pen.path('M-7.5 0L-4.4 -45Q0 -51 4.4 -45L7.5 0Z', '#00000047'); else { pen.path('M-7.5 0L-4.4 -45Q0 -51 4.4 -45L7.5 0Z', pen.fade(-7, 0, 7, 0, '#ffffff', '#eef0f3', '#bfc5cf'), '#8a909b', .8); for (const y of [-43, -36, -29, -22]) pen.dot(0, y, 1.5, '#5b616c', '#ffffff', .4); } pen.c.restore(); }, turns = { single: [0], double: [0, Math.PI], cross: [0, Math.PI, Math.PI / 2, -Math.PI / 2] }[p.horn] ?? [0];
        for (const turn of turns) arm(turn, true); for (const turn of turns) arm(turn, false);
        round(pen, 0, 0, 11, '#eef0f3', '#8a909b', .8); screw(pen, 0, 0, 4.6, 45, true); pen.c.restore();
        pen.text(`${Math.round(angle)}°`, 58, 40, 13, s?.isHeld ? '#ffffff' : '#b9d0f8', { weight: 800 });
    },
    gripper(pen, d, p, s) {
        ['#6b4a2b', '#c8372f', '#e98a2b'].forEach((color, i) => cable(pen, `M0 ${50 + i * 10}H12Q18 ${50 + i * 10} 22 60`, color)); plastic(pen, 20, 30, 62, 60, 4, '#2766cf', '#0d2c66'); for (const x of [26, 76]) for (const y of [36, 84]) screw(pen, x, y, 2.6, x + y, true); pen.text(`${Math.round(s?.angle ?? 90)}°`, 46, 48, 12, s?.isHeld ? '#ffffff' : '#b9d0f8', { weight: 800 }); pen.box(30, 68, 32, 12, 1.5, '#f1f3f6', '#9ba1ab', .6); pen.text('SERVO', 46, 74.4, 6.4, '#1f4b9c', { weight: 800 });
        // The jaws stay parallel; at the widest they are 80 points from each other.
        const half = Math.min(1, (s?.gap ?? p.opening) / p.opening) * 40;
        for (const side of [-1, 1]) { const y = 60 + side * half; pen.path(`M76 ${60 + side * 9}L112 ${y + side * 5}`, null, '#23262c', 7); pen.path(`M76 ${60 + side * 9}L112 ${y + side * 5}`, null, '#8a909b', 5); pen.path(`M76 ${59 + side * 9}L112 ${y - 1 + side * 5}`, null, '#ffffff66', 1.2); const color = s?.isHolding ? '#ffb547' : '#c3c9d3'; pen.path(`M106 ${y}H166V${y + side * 7}L158 ${y + side * 11}H106Z`, pen.fade(0, y, 0, y + side * 11, paler(color, .5), color, darker(color, .3)), '#4d525b', 1); for (let x = 118; x <= 162; x += 4) pen.path(`M${x} ${y}v${side * 3.4}`, null, '#4d525b', 1.5); screw(pen, 112, y + side * 5, 3.4, 30 * side); }
        round(pen, 76, 60, 13, '#eef0f3', '#8a909b'); screw(pen, 76, 60, 4.6, 45, true);
    },
    'dc-motor'(pen, d, p, s) { for (const y of [30, 50]) leg(pen, `M0 ${y}H16`, 2.6); metal(pen, 9, 22, 12, 36, 2); pen.shadow(18, 14, 50, 52, 4, 2.4); pen.box(18, 14, 50, 52, 4, pen.fade(0, 14, 0, 66, '#8a909b', [.16, '#ffffff'], [.38, '#c9ced6'], [.75, '#9299a4'], '#5b616c'), '#5b616c', 1); pen.path('M25 14V66M61 14V66', null, '#00000033', .8); pen.text('M', 43, 33, 13, '#3d424b', { weight: 800 }); pen.text(rpm(s), 43, 51, 7.5, '#3d424b', { weight: 600 }); wheel(pen, 92, 40, 30, s); pen.text('+', 5, 22, 7, beside('#ff8a82'), { weight: 700 }); },
    'encoder-motor'(pen, d, p, s) { d.pins.forEach((pin, i) => cable(pen, `M0 ${pin.y}H13`, ['#e8433a', '#33363d', '#f0c23b', '#42b45c', '#4b8dff', '#eceef2'][i], 2.2)); piece(pen, STRIP, 10, 10, '#1f7a46'); d.pins.forEach(pin => pen.text(pin.name, 20.5, pin.y, 5, '#fff', { weight: 600 })); pen.shadow(31, 15, 46, 60, 3, 2.4); pen.box(31, 15, 46, 60, 3, pen.fade(0, 15, 0, 75, '#8a909b', [.16, '#ffffff'], [.38, '#c9ced6'], [.75, '#9299a4'], '#5b616c'), '#5b616c', 1); pen.path('M38 15V75M70 15V75', null, '#00000033', .8); pen.text('M', 54, 37, 13, '#3d424b', { weight: 800 }); pen.text(rpm(s), 54, 56, 7.5, '#3d424b', { weight: 600 }); wheel(pen, 106, 45, 32, s); },
    a4988(pen, d, p, s) {
        pen.still(d.type, d, pen => { module(pen, d, '#9c2231', 3); pen.pads(d.pins); for (const { name, x, y } of d.pins) pen.text(name.replace(/\.\d$/, ''), x + (x < 40 ? 6 : -6), y, 4.4, '#fff', { align: x < 40 ? 'left' : 'right', weight: 600 });
        pen.box(28, 33, 24, 32, 1, '#00000030'); pen.box(28, 32, 24, 32, 1, pen.fade(28, 32, 52, 64, '#eef0f3', '#b9bfc9', '#8a909b'), '#5b616c', .7); for (let i = 0; i < 5; i++) { pen.box(30, 35 + i * 5.8, 20, 3.2, .4, pen.fade(0, 35 + i * 5.8, 0, 38 + i * 5.8, '#ffffff', '#9aa0ab')); pen.box(30, 38.2 + i * 5.8, 20, 1.2, 0, '#5b616c'); } round(pen, 40, 82, 5.6, '#d9dde3', '#767c87'); screw(pen, 40, 82, 4, 40, true); bits(pen, ['r', 40, 71], ['C', 31, 96], ['C', 49, 96]);
        pen.text('A4988', 40, 9, 6.5, '#fff', { font: MONO, weight: 700 }); }); pen.small(40, 98, '#4cf07a', s?.isOn ? .9 : 0); if (s) pen.text(s.parts === 1 ? '1' : `1/${s.parts}`, 40, 25, 6.5, '#ffd9a0', { weight: 700 });
    },
    nema17(pen, d, p, s) {
        pen.still(d.type, d, pen => { d.pins.forEach((pin, i) => { cable(pen, `M0 ${pin.y}H22`, ['#e8433a', '#4b8dff', '#42b45c', '#33363d'][i]); pen.text(pin.name, 7, pin.y - 7, 6, beside('#c3c8d0'), { weight: 700 }); });
        pen.shadow(18, 5, 94, 90, 8, 3); pen.path('M26 5H102L112 15V85L102 95H26L16 85V15Z', pen.fade(16, 5, 112, 95, '#4a4d55', '#26282d', '#0d0e10'), '#050506', 1.2); pen.path('M31 11H97L106 20V80L97 89H31L22 80V20Z', pen.fade(22, 11, 106, 89, '#f6f8fa', [.3, '#c3c9d2'], [.55, '#e3e6eb'], '#9299a4'), '#767c87', .8);
        for (const x of [31, 97]) for (const y of [20, 80]) { pen.dot(x, y, 4.4, '#8a909b', '#5b616c', .7); screw(pen, x, y, 3, x + y, true); } round(pen, 64, 50, 25.5, '#dfe3e8', '#8a909b'); pen.dot(64, 50, 21.6, null, '#8a909b', .8); }); shaft(pen, 64, 50, 18, s, '#e8433a'); pen.text('NEMA 17', 64, 82, 6.5, '#33363d', { weight: 700 }); pen.text(turned(s), 64, 18, 7.5, '#33363d', { weight: 600 });
    },
    '28byj-48'(pen, d, p, s) {
        piece(pen, DRIVER, 6, 6, '#1f7a46'); for (const pin of d.pins) { leg(pen, `M0 ${pin.y}H10`, 2.2); pen.box(8, pin.y - 4.4, 6, 8.8, 1, '#17181b', '#050506', .5); pen.text(pin.name, 16, pin.y, 5, '#fff', { align: 'left', weight: 600 }); }
        chip(pen, 36, 15, 15, 44, 'ULN2003', { legs: 'lr', pitch: 5, turn: 90, size: 6 }); for (let i = 0; i < 4; i++) { pen.small(60, 20 + i * 10, '#ff5247', s?.coils?.[i] ? .9 : 0); } bits(pen, ['R', 16, 92], ['R', 26, 92], ['r', 36, 66]);
        ['#f28a2e', '#ecd13b', '#ff8fc7', '#4b8dff', '#e8433a'].forEach((color, i) => cable(pen, `M58 ${70 + i * 5}H76Q84 ${70 + i * 5} 88 ${62 + i * 3}`, color, 1.8)); pen.box(49, 65, 12, 30, 1.5, pen.fade(49, 0, 61, 0, '#ffffff', '#d9d6ca'), '#9a978b', .7);
        for (const y of [14, 96]) { metal(pen, 117, y - 8, 18, 16, 8); pen.dot(126, y, 3.4, colors.stage, '#5b616c', .8); } pen.shadow(87, 16, 78, 78, 39, 3); pen.dot(126, 55, 39, pen.fade(92, 22, 160, 88, '#ffffff', [.3, '#c9ced6'], [.55, '#eceef2'], '#8a909b'), '#6e747e', 1); pen.dot(126, 55, 34, null, '#8a909b', .8); round(pen, 126, 40, 15, '#d9dde3', '#8a909b', .8); shaft(pen, 126, 40, 11, s, '#4b8dff'); pen.text('28BYJ-48', 126, 66, 6.5, '#33363d', { weight: 700 }); pen.text(turned(s), 126, 77, 7.5, '#33363d', { weight: 600 });
    },
    relay(pen, d, p, s) {
        pen.still(d.type, d, pen => { module(pen, d, '#1f57b0'); const left = d.pins.filter(pin => !pin.x), right = d.pins.filter(pin => pin.x); spikes(pen, left.map(pin => ({ ...pin, x: 5 }))); screws(pen, 93, 10, 17, 60, right, 'r', '#2f9e57'); d.pins.forEach(pin => pen.text(pin.name, pin.x ? 90.5 : 12, pin.y, 5, '#fff', { align: pin.x ? 'right' : 'left', weight: 600 }));
        plastic(pen, 29, 23, 48, 50, 2, '#2f6fd0', '#12306b'); pen.box(31, 25, 44, 46, 1.5, null, '#ffffff26', .7); pen.text('SRD-05VDC', 53, 33, 5.5, '#eef4ff', { weight: 700 }); pen.dot(66, 60, 2, '#eef4ff'); pen.dot(66, 44, 1.4, '#eef4ff'); pen.dot(66, 66, 1.4, '#eef4ff'); }); pen.path(`M42 55H48L${s?.isOn ? '65 45' : '65 65'}`, null, s?.isOn ? '#ffe04a' : '#eef4ff', 2);
        bits(pen, ['t', 46, 13], ['d', 60, 13], ['r', 74, 13], ['r', 44, 81], ['r', 56, 81], ['C', 84, 82]); pen.small(16, 13, '#4cf07a', s ? .7 : 0); pen.small(30, 13, '#ff5247', s?.isOn ? .9 : 0);
    },
    keypad(pen, d, p, s) {
        pen.still(d.type, d, pen => { pen.path('M26 168H114V178H26Z', '#c9ced6'); for (const pin of d.pins) leg(pen, `M${pin.x} 166V${pin.y}`, 2.4);
        plastic(pen, 0, 0, d.width, 172, 6, '#26292f', '#050506'); pen.box(3, 3, d.width - 6, 166, 4, null, '#ffffff1f', .8); for (const pin of d.pins) pen.text(pin.name, pin.x, 163.6, 5, '#c3c8d0', { weight: 600 }); });
        KEYPAD.forEach((name, i) => { const [x, y] = keypadKey(i), isDown = s?.pressed?.includes(i), color = isDown ? '#8ab8ff' : /[A-D*#]/.test(name) ? '#c03d36' : '#2f6fd0', at = y - 14 + (isDown ? 1.4 : 0); if (!isDown) pen.box(x - 13, y - 12, 27, 29, 4, '#00000073'); pen.box(x - 13, at, 26, 28, 4, pen.fade(x - 8, at, x + 8, at + 28, paler(color, .28), color, darker(color, .28)), '#08090a', 1); pen.path(`M${x - 9} ${at + 1.4}H${x + 9}`, null, '#ffffff66', .8); pen.text(name, x, at + 14.4, 14, isDown ? '#10203a' : '#fff', { weight: 700 }); });
    },
    '74hc595'(pen, d, p, s) { logicChip('74HC595')(pen, d, p); for (let i = 0; i < 8; i++) { const isOn = s?.outputs >> i & 1; pen.dot(14 + i * 9, 37.6, 2, isOn ? '#ff8a82' : '#4a4d55'); pen.glow(14 + i * 9, 37.6, 9, '#ff5247', isOn ? .7 : 0); } },
    'ir-receiver'(pen, d, p, s) {
        for (const pin of d.pins) leg(pen, `M${pin.x} 38V60`, 2.2); plastic(pen, 3, 4, 34, 36, 2.6, '#26282d', '#050506'); pen.dot(20, 18, 12, pen.ball(20, 18, 12, '#6b6f79', '#2b2e34', '#0b0c0e'), '#050506', .8); pen.path('M12 15Q14 9.6 19 8.6', null, '#ffffff80', 1.6); d.pins.forEach(pin => pen.text(pin.name, pin.x, 35.4, 4, '#dfe3ea', { weight: 600 })); pen.glow(20, 19, 22, '#ff5247', s?.isActive ? .9 : 0);
    },
    'ir-remote'(pen, d, p, s) {
        pen.dot(45, 1, 5, pen.ball(45, 1, 5, '#8a6470', s?.isSending ? '#ff5247' : '#3b1d22')); pen.glow(45, 0, 26, '#ff5247', s?.isSending ? .9 : 0); plastic(pen, 0, 2, d.width, d.height - 2, 10, '#eceef2', '#9ba1ab'); pen.box(4, 6, d.width - 8, d.height - 10, 7, pen.fade(4, 6, 86, 186, '#3a3d44', '#212328', '#131417'), '#08090a', .8); pen.dot(45, 46, 34, '#ffffff0a', '#ffffff14', .8);
        REMOTE.forEach((name, i) => { const [x, y] = remoteKey(i), isDown = s?.pressed?.includes(i); if (!isDown) pen.dot(x + .8, y + 1.8, 10.8, '#00000080'); round(pen, x, y + (isDown ? .8 : 0), 10.5, isDown ? '#8ab8ff' : i < 5 ? '#3f6fd0' : '#4a4f59', '#08090a', .8); pen.text(name, x, y + .5, i === 2 ? 7 : 10, isDown ? '#10203a' : '#fff', { weight: 700 }); });
    },
};

const KEYPAD = [...'123A456B789C*0#D'], REMOTE = ['▲', '◀', 'OK', '▶', '▼', ...'123456789*0#'], REMOTE_CODES = ['ArrowUp', 'ArrowLeft', 'Enter', 'ArrowRight', 'ArrowDown'];
const keypadKey = i => [22 + (i & 3) * 32, 24 + (i >> 2) * 36], remoteKey = i => i < 5 ? [[45, 22], [20, 46], [45, 46], [70, 46], [45, 70]][i] : [20 + (i - 5) % 3 * 25, 98 + Math.floor((i - 5) / 3) * 25];

/** The control of a part that a key of the keyboard presses while the circuit runs, or null. The code is the name of the key in the English layout. */
export function keyOf(part, key, code) {
    const at = names => names.findIndex(name => name === key.toUpperCase() || name === code.toUpperCase() && /[A-Z]/.test(name));
    if (part.type === 'keypad' || part.type === 'ir-remote') { if (!part.properties.fromKeyboard) return null; const place = part.type === 'keypad' ? at(KEYPAD) : REMOTE_CODES.includes(key) ? REMOTE_CODES.indexOf(key) : at(REMOTE); return place < 0 ? null : `key:${place}`; }
    if (part.type === 'can-joystick') return ({ WASD: { W: 'up', A: 'left', S: 'down', D: 'right' }, arrows: { ArrowUp: 'up', ArrowLeft: 'left', ArrowDown: 'down', ArrowRight: 'right' } }[part.properties.stickKeys] ?? {})[part.properties.stickKeys === 'arrows' ? key : code] ?? null;
    if (part.type === 'steering') return part.properties.hasArrows ? { ArrowLeft: 'left', ArrowRight: 'right' }[key] ?? null : null;
    const own = part.properties.key; return own && (own.toLowerCase() === key.toLowerCase() || own.toUpperCase() === code.toUpperCase()) ? 'pressed' : null;
}

const turned = state => state ? `${(((state.angle % 360) + 360) % 360).toFixed(1)}°` : '';

const rpm = state => state ? `${Math.round(state.speed)}` : '';
const lux = value => value >= 1000 ? `${+(value / 1000).toFixed(1)} klx` : quantity(+value.toFixed(1), 'lx');
/** The coloured rings of a resistor: two digits, the power of ten and the tolerance. */
function bands(value) {
    const colors = ['#1b1b1d', '#7b4a24', '#d23a32', '#e8852c', '#ecd13b', '#3f9d4b', '#3568d4', '#8448c4', '#8a8f98', '#f2f3f5'];
    let power = Math.floor(Math.log10(value)) - 1, digits = Math.round(value / 10 ** power); if (digits > 99) { digits /= 10; power++; }
    return [colors[Math.floor(digits / 10) % 10], colors[digits % 10], power === -1 ? '#c9a13b' : power === -2 ? '#c4c9d2' : colors[Math.min(9, power)], '#c9a13b'];
}

const picture = globalThis.document?.createElement('canvas');
function screen(pen, x, y, pixels, contrast) {
    if (!pixels) return;
    picture.width = 128; picture.height = 64;
    const context = picture.getContext('2d'), image = context.createImageData(128, 64), alpha = 130 + contrast * 125;
    for (let i = 0; i < 8192; i++) if (pixels[i >> 3] >> 7 - (i & 7) & 1) image.data.set([190, 226, 255, alpha], i * 4);
    context.putImageData(image, 0, 0);
    pen.c.save(); pen.c.imageSmoothingEnabled = pen.c.getTransform().a < 1; pen.c.drawImage(picture, x, y); pen.c.restore();
}

/** A colour picture of 240×320 points; it is made anew only when the points are others. */
const pictures = new WeakMap();
function picture565(pen, x, y, width, height, state) {
    if (!state?.isOn || !state.pixels) { if (state?.light) pen.box(x, y, width, height, 1, mix('#0a0b0e', '#dfe6f2', state.light * .8)); return; }
    let shown = pictures.get(state.pixels);
    if (!shown) {
        shown = document.createElement('canvas'); shown.width = 240; shown.height = 320;
        const context = shown.getContext('2d'), image = context.createImageData(240, 320), points = new Uint32Array(image.data.buffer), { pixels } = state;
        for (let i = 0; i < pixels.length; i++) { const color = pixels[i], red = color >> 11, green = color >> 5 & 63, blue = color & 31; points[i] = 0xff000000 | (blue << 3 | blue >> 2) << 16 | (green << 2 | green >> 4) << 8 | red << 3 | red >> 2; }
        context.putImageData(image, 0, 0); pictures.set(state.pixels, shown);
    }
    const { c } = pen; c.save(); c.globalAlpha = state.light; c.imageSmoothingEnabled = c.getTransform().a < 2; c.drawImage(shown, x, y, width, height); c.restore();
}

/** Draws a part; the canvas is already in its units. */
export function drawPart(context, part, descriptor, state) {
    const pen = new Pen(context);
    (drawings[part.type] ?? (() => module(pen, descriptor, '#33363d')))(pen, descriptor, part.properties, state);
    if (state?.isPowered === false) { pen.box(descriptor.width / 2 - 9, descriptor.height / 2 - 9, 18, 18, 9, '#000c', '#f0a93a', 1.2); pen.path(`M${descriptor.width / 2 + 2} ${descriptor.height / 2 - 6}L${descriptor.width / 2 - 3.5} ${descriptor.height / 2 + 1}H${descriptor.width / 2 + 3.5}L${descriptor.width / 2 - 2} ${descriptor.height / 2 + 6}`, null, '#f0a93a', 1.4); }
}

/** What a hand can do with a part while the circuit runs: the kind of the control under a point, or null. */
export function controlAt(part, x, y) {
    const near = (cx, cy, radius) => Math.hypot(x - cx, y - cy) <= radius, keyAt = (names, place, radius) => { const i = names.findIndex((_, i) => near(...place(i), radius)); return i < 0 ? null : `key:${i}`; };
    switch (part.type) {
        case 'arduino-uno': return near(66, 22, 12) ? 'reset' : null;
        case 'arduino-nano': return near(119, 40, 9) ? 'reset' : null;
        case 'esp32-devkit': case 'esp32-s3-devkit': case 'esp32-c3-devkit': return near(37, 34, 9) ? 'reset' : near(37, 76, 9) ? 'boot' : null;
        case 'esp32-wroom-38': return near(37, 34, 9) ? 'reset' : near(37, 76, 9) ? 'boot' : null;
        case 'esp32-c3-mini': return near(26.5, 52.5, 6.5) ? 'reset' : near(26.5, 28, 6.5) ? 'boot' : null;
        case 'pico-2': return near(48, 49, 9) ? 'boot' : null;
        case 'esp32-cam': return near(150, 55, 10) ? 'reset' : null;
        case 'button': case 'push-button': return near(30, 30, 20) ? 'press' : null;
        case 'emergency-stop': return near(45, 43, 32) ? 'toggle:isPressed' : null;
        case 'microswitch': return x > 22 && y < 24 ? 'press' : null;
        case 'rocker-switch': return x > 8 && x < 52 && y > 10 && y < 48 ? `choose:position:${x < 24 ? 'left' : x > 36 ? 'right' : 'middle'}` : null;
        case 'encoder': return near(35, 38, 20) ? 'spin:35,38' : null;
        case 'encoder-module': return near(40, 40, 24) ? 'spin:40,40' : null;
        case 'multimeter': case 'multimeter-rotary': { const dial = DIALS[part.type]; if (!near(dial.x, dial.y, dial.far) || near(dial.x, dial.y, 8)) return null; const angle = (Math.atan2(x - dial.x, dial.y - y) * 180 / Math.PI + 360) % 360, far = at => Math.abs((angle - at + 540) % 360 - 180); return `choose:dial:${dial.places.reduce((best, place) => far(place[1]) < far(best[1]) ? place : best)[0]}`; }
        case 'oscilloscope': case 'logic-analyser': return KEYS[part.type].find(([left, top, width]) => x >= left && x <= left + width && y >= top && y <= top + 12)?.[3] ?? null;
        case 'trimmer': return near(10, 13, 8) ? 'dial:10,13,value,0,100' : null;
        case 'rheostat': return y < 28 ? 'slide:14,92,value,0,100' : null;
        case 'bench-supply': return near(160, 26, 16) ? 'dial:160,26,voltage,0,30' : near(160, 66, 16) ? 'dial:160,66,limit,0,5' : x >= 82 && x <= 120 && y >= 78 && y <= 100 ? 'toggle:isOn' : null;
        case 'ignition-switch': return near(40, 46, 34) ? x > 56 ? 'press' : `choose:ignition:${x < 27 ? 'off' : 'on'}` : null;
        case 'fuse': return y < 32 ? 'press' : null;
        case 'brake-pedal': return x < 66 && y > 30 ? 'press' : null;
        case 'auto-gearbox': { const i = Math.round((x - 84) / 19); return y > 56 && y < 78 && i >= 0 && i < 4 ? `choose:lever:${'PRND'[i]}` : null; }
        case 'column-switch': return near(100, 36, 13) ? 'toggle:hazard' : null;
        case 'door-lock': return near(92, 50, 26) ? 'toggle:isOpen' : null;
        case 'pedal': return x > 40 && y < 100 ? 'slide:50,110,value,0,100' : null;
        case 'obd-socket': return !part.properties.hasScanner ? near(100, 65, 50) ? 'toggle:hasScanner' : null : near(43, 52, 11) ? 'key:0' : near(43, 78, 11) ? 'key:1' : null;
        case 'slide-switch': return x > 6 && x < 54 && y > 4 && y < 30 ? 'switch' : null;
        case 'potentiometer': return near(30, 30, 24) ? 'knob' : null;
        case 'joystick': return near(50, 48, 37) ? 'stick' : null;
        case 'can-joystick': { const i = [2, 3, 4].find(i => near(i * 30 - 30, 126, 11)); return near(60, 58, 42) ? 'stick' : i ? `key:${i}` : null; }
        case 'keypad': return keyAt(KEYPAD, keypadKey, 16);
        case 'ir-remote': return keyAt(REMOTE, remoteKey, 12);
        case 'pir': return near(50, 42, 31) ? 'motion' : null;
        default: return null;
    }
}

export const drawnTypes = Object.keys(drawings);
