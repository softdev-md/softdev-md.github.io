// How the parts look. A drawing gets the canvas in the units of the part, its properties and what the simulation says about it.
import { quantity } from './units.js';

export const LIGHTS = { red: '#ff4b3e', orange: '#ff9326', yellow: '#ffe04a', green: '#42e66c', blue: '#4b8dff', white: '#f4f7ff' };
const FONT = 'Inter, "Segoe UI", sans-serif', MONO = '"JetBrains Mono", Consolas, monospace', METAL = '#c9ced6', GOLD = '#d9b65a', BLACK = '#1d1f23';

/** The canvas with short names for what the drawings do all the time. */
class Pen {
    constructor(context) { this.c = context; }
    box(x, y, w, h, radius, fill, stroke, line = 1) { const { c } = this; c.beginPath(); c.roundRect(x, y, w, h, radius); if (fill) { c.fillStyle = fill; c.fill(); } if (stroke) { c.strokeStyle = stroke; c.lineWidth = line; c.stroke(); } }
    dot(x, y, radius, fill, stroke, line = 1) { const { c } = this; c.beginPath(); c.arc(x, y, radius, 0, Math.PI * 2); if (fill) { c.fillStyle = fill; c.fill(); } if (stroke) { c.strokeStyle = stroke; c.lineWidth = line; c.stroke(); } }
    path(d, fill, stroke, line = 1) { const { c } = this, path = new Path2D(d); if (fill) { c.fillStyle = fill; c.fill(path); } if (stroke) { c.strokeStyle = stroke; c.lineWidth = line; c.lineCap = c.lineJoin = 'round'; c.stroke(path); } }
    text(text, x, y, size = 7, color = '#fff', { align = 'center', weight = 500, font = FONT, turn = 0 } = {}) {
        const { c } = this; c.save(); c.translate(x, y); if (turn) c.rotate(turn * Math.PI / 180);
        c.font = `${weight} ${size}px ${font}`; c.textAlign = align; c.textBaseline = 'middle'; c.fillStyle = color; c.fillText(text, 0, 0); c.restore();
    }
    /** Light around a lamp; the power is 0 to 1. */
    glow(x, y, radius, color, power) {
        if (power < .02) return;
        const { c } = this, shade = c.createRadialGradient(x, y, 0, x, y, radius);
        shade.addColorStop(0, color); shade.addColorStop(1, 'transparent');
        c.save(); c.globalAlpha = Math.min(1, power); c.globalCompositeOperation = 'lighter'; c.fillStyle = shade; c.fillRect(x - radius, y - radius, radius * 2, radius * 2); c.restore();
    }
    pads(pins, color = GOLD) { for (const { x, y } of pins) this.dot(x, y, 2.6, '#0006', color, 1.6); }
    header(pins, isVertical = false) {
        const xs = pins.map(pin => pin.x), ys = pins.map(pin => pin.y), x = Math.min(...xs) - 5, y = Math.min(...ys) - 5;
        this.box(x, y, Math.max(...xs) - x + 5, Math.max(...ys) - y + 5, 1, '#16171a', '#000', .5);
        for (const pin of pins) this.box(pin.x - 2, pin.y - 2, 4, 4, .5, '#3b3d42');
        return isVertical;
    }
    small(x, y, color, power) { this.box(x - 3, y - 1.8, 6, 3.6, .8, power > .05 ? color : '#d8dcc8'); this.glow(x, y, 13, color, power); }
}

/** Mixes two colours '#rrggbb'. */
export const mix = (a, b, t) => { const part = (color, i) => parseInt(color.slice(1 + i * 2, 3 + i * 2), 16); return '#' + [0, 1, 2].map(i => Math.round(part(a, i) + (part(b, i) - part(a, i)) * t).toString(16).padStart(2, '0')).join(''); };

const labels = (pen, pins, { side, size = 6, color = '#eaf7f7', mark = new Set(), names = {} }) => {
    for (const { name, x, y } of pins) {
        const text = (mark.has(name) ? '~' : '') + (names[name] ?? name.replace(/\.\d$/, ''));
        if (side === 'down') pen.text(text, x, y + 9, size, color, { align: 'left', turn: 90 });
        else if (side === 'up') pen.text(text, x, y - 9, size, color, { align: 'left', turn: -90 });
        else pen.text(text, x + (side === 'right' ? 9 : -9), y, size, color, { align: side === 'right' ? 'left' : 'right' });
    }
};
const PWM = new Set(['3', '5', '6', '9', '10', '11']);

const module = (pen, d, color, radius = 4) => pen.box(0, 0, d.width, d.height, radius, color, mix(color, '#000000', .35), 1.2);
const holes = (pen, d, inset = 7, radius = 3.4) => { for (const x of [inset, d.width - inset]) for (const y of [inset, d.height - inset]) pen.dot(x, y, radius, '#141417', '#c9b36a', 1); };

/** A breadboard; the holes are many and always the same, so they are one path. */
const HOLES = new WeakMap();
const breadboard = (pen, d) => {
    const { c } = pen, isRail = ({ name }) => name.length > 2 && (name[1] === '+' || name[1] === '-'), rail = name => d.pins.find(pin => pin.name === name);
    let path = HOLES.get(d); if (!path) { path = new Path2D(); for (const { x, y } of d.pins) path.roundRect(x - 2.2, y - 2.2, 4.4, 4.4, 1); HOLES.set(d, path); }
    pen.box(0, 0, d.width, d.height, 5, '#3d4149', '#0c0d0f', 1.2); pen.box(8, 109, d.width - 16, 12, 2, '#2f3238');
    for (const [name, y, color] of [['t+1', 12, '#f0524f'], ['t-1', 38, '#5b9dff'], ['b+1', 192, '#f0524f'], ['b-1', 218, '#5b9dff']]) {
        const { x, y: at } = rail(name); c.fillStyle = color; c.fillRect(x - 4, y - .6, d.width - 2 * x + 8, 1.2);
        for (const place of [x - 11, d.width - x + 11]) pen.text(name[1] === '+' ? '+' : '−', place, at, 9, color, { weight: 700 });
    }
    c.fillStyle = '#17181b'; c.fill(path); c.strokeStyle = '#5a5f6a'; c.lineWidth = .5; c.stroke(path);
    for (const { name, x, y } of d.pins) {
        if (isRail({ name })) continue;
        if (name.endsWith('1') && name.length === 2) for (const place of [x - 10, d.width - x + 10]) pen.text(name[0], place, y, 5.5, '#a4a9b4');
        const column = Number(name.slice(1)); if ((name[0] === 'a' || name[0] === 'j') && (column === 1 || column % 5 === 0)) pen.text(column, x, name[0] === 'a' ? y - 9 : y + 9, 5, '#a4a9b4');
    }
};

/** A development board with a module of Espressif: the USB on the left, the antenna on the right. */
const espressif = (pen, d, s, { board, chip, x, names }) => {
    const middle = d.height / 2, right = d.width;
    pen.box(0, 0, right, d.height, 4, board, '#000', 1.2);
    pen.box(-8, middle - 11, 26, 22, 2, METAL, '#8f959f');
    pen.box(x, middle - 28, right - x + 4, 56, 1.5, '#101215', '#000'); pen.box(x + 5, middle - 24, right - x - 32, 48, 2, METAL, '#8f959f');
    pen.path(`M${right - 20} ${middle - 22}h18v9h-14v9h14v9h-14v9h14v9h-18`, null, GOLD, 1.8);
    pen.text(chip, x + 5 + (right - x - 32) / 2, middle - 4, 7.5, '#3b4048', { weight: 700 }); pen.text('ESPRESSIF', x + 5 + (right - x - 32) / 2, middle + 8, 4.6, '#5b626c');
    pen.pads(d.pins);
    for (const { name, x: at, y } of d.pins) { const text = names[name] ?? name.replace(/\.\d$/, ''); pen.text(text, at, y < middle ? 20 : d.height - 20, text.length > 2 ? 3.9 : 4.8, '#e8eaee'); }
    for (const [y, name, isDown] of [[middle - 21, names.EN, s?.isHeld], [middle + 21, 'BOOT', s?.isBoot]]) { pen.box(30, y - 6, 14, 12, 2, '#d4d8de', '#8b919b'); pen.dot(37, y, isDown ? 3 : 3.8, '#23262c', '#0b0c0e'); pen.text(name, 47, y, 4.6, '#aeb4bd', { align: 'left' }); }
    pen.small(52, middle, '#ffd23e', s?.isSending ? .9 : 0); pen.small(62, middle, '#8dff9e', s?.isReceiving ? .9 : 0);
    if (s?.isStopped) pen.box(0, 0, right, d.height, 4, null, '#ff5b52', 2);
};

const drawings = {
    'arduino-uno'(pen, d, p, s) {
        pen.path('M6 0H272L280 8V42L290 52V188L280 198V204Q280 210 274 210H6Q0 210 0 204V6Q0 0 6 0Z', '#0b7f88', '#064f55', 1.4);
        pen.box(-14, 38, 58, 44, 2, METAL, '#8f959f'); pen.box(-14, 44, 50, 32, 1, '#dfe3e8');
        pen.box(-8, 146, 52, 34, 2, '#202226', '#000'); pen.box(-8, 152, 14, 22, 1, '#101114');
        const top = d.pins.filter(pin => pin.y < 100), bottom = d.pins.filter(pin => pin.y > 100), split = (pins, x) => [pins.filter(pin => pin.x < x), pins.filter(pin => pin.x > x)];
        for (const group of [...split(top, 190), ...split(bottom, 210)]) pen.header(group);
        labels(pen, top, { side: 'down', mark: PWM, names: { 0: 'RX 0', 1: 'TX 1' } }); labels(pen, bottom, { side: 'up' });
        pen.text('DIGITAL (PWM ~)', 222, 36, 6, '#bfe9ea'); pen.text('POWER', 172, 168, 6, '#bfe9ea'); pen.text('ANALOG IN', 246, 168, 6, '#bfe9ea');
        pen.box(128, 108, 146, 34, 2, BLACK, '#000'); pen.dot(136, 125, 3.5, '#0c0d0f'); for (let i = 0; i < 14; i++) for (const y of [104, 142]) pen.box(132 + i * 10.2, y, 4, 4, .5, '#aab0b9');
        pen.text('ATMEGA328P', 205, 125, 9, '#9aa1ab', { font: MONO });
        pen.box(74, 92, 30, 13, 6.5, METAL, '#8f959f'); pen.text('16.000', 89, 98.5, 5.5, '#555b64', { font: MONO });
        pen.text('UNO', 160, 72, 22, '#f3ffff', { weight: 700 }); pen.text('R3', 192, 77, 9, '#bfe9ea', { weight: 600 });
        pen.box(56, 12, 20, 20, 2, '#d4d8de', '#8b919b'); pen.dot(66, 22, s?.isHeld ? 5 : 6, s?.isHeld ? '#8a2b26' : '#c23a33', '#7a211c'); pen.text('RESET', 66, 38, 5, '#bfe9ea');
        pen.small(112, 56, '#ffd23e', s?.led ?? 0); pen.text('L', 102, 56, 6); pen.small(112, 68, '#ffd23e', s?.isSending ? .9 : 0); pen.text('TX', 100, 68, 6); pen.small(112, 80, '#ffd23e', s?.isReceiving ? .9 : 0); pen.text('RX', 100, 80, 6);
        pen.small(262, 56, '#4cf07a', s ? .8 : 0); pen.text('ON', 250, 56, 6);
        if (s?.isStopped) pen.box(128, 108, 146, 34, 2, null, '#ff5b52', 2);
    },
    'arduino-nano'(pen, d, p, s) {
        pen.box(0, 0, 180, 80, 3, '#0a6f8e', '#064459', 1.2); pen.box(-10, 26, 34, 28, 2, METAL, '#8f959f');
        pen.pads(d.pins); const top = d.pins.filter(pin => pin.y < 40), bottom = d.pins.filter(pin => pin.y > 40), names = { RESET: 'RST', 'RESET.2': 'RST', AREF: 'REF', 0: 'RX', 1: 'TX' };
        for (const { name, x } of top) pen.text(names[name] ?? (PWM.has(name) ? `~${name}` : name.replace(/\.\d$/, '')), x, 18.5, 4.6); for (const { name, x } of bottom) pen.text(names[name] ?? name.replace(/\.\d$/, ''), x, 61.5, 4.6);
        pen.c.save(); pen.c.translate(82, 40); pen.c.rotate(Math.PI / 4); pen.box(-12, -12, 24, 24, 1.5, BLACK, '#000'); pen.c.restore();
        pen.box(112, 33, 14, 14, 2, '#d4d8de', '#8b919b'); pen.dot(119, 40, s?.isHeld ? 3.6 : 4.4, '#f3f4f6', '#8b919b'); pen.text('NANO', 42, 40, 9, '#f3ffff', { weight: 700 });
        pen.small(140, 33, '#ffd23e', s?.led ?? 0); pen.small(140, 47, '#4cf07a', s ? .8 : 0); pen.small(152, 33, '#ffd23e', s?.isSending ? .9 : 0); pen.small(152, 47, '#ffd23e', s?.isReceiving ? .9 : 0);
        if (s?.isStopped) pen.box(0, 0, 180, 80, 3, null, '#ff5b52', 2);
    },
    'esp32-devkit'(pen, d, p, s) {
        espressif(pen, d, s, { board: '#1b1d22', chip: 'ESP-WROOM-32', x: 92, names: { 1: 'TX', 3: 'RX', 36: 'VP', 39: 'VN', EN: 'EN' } });
        pen.small(62, 40, '#4b8dff', s?.led ?? 0); pen.small(62, 70, '#ff4b3e', s ? .8 : 0);
    },
    'esp32-s3-devkit'(pen, d, p, s) {
        espressif(pen, d, s, { board: '#17191e', chip: 'ESP32-S3', x: 142, names: { 43: 'TX', 44: 'RX', EN: 'RST' } });
        const color = '#' + (s?.rgb ?? 0).toString(16).padStart(6, '0'), peak = Math.max(...[1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16))), full = peak ? '#' + [1, 3, 5].map(i => Math.round(parseInt(color.slice(i, i + 2), 16) * 255 / peak).toString(16).padStart(2, '0')).join('') : '#e9ecef';
        pen.box(82, 50, 10, 10, 1, '#f4f6f8', '#aab0b9'); pen.dot(87, 55, 3.2, full); pen.glow(87, 55, 22, full, (peak / 255) ** .5); pen.small(104, 55, '#ff4b3e', s ? .8 : 0);
    },
    battery(pen, d, p) {
        pen.box(0, 3, 112, 54, 6, '#23262c', '#0d0e10', 1.4); pen.box(0, 3, 30, 54, [6, 0, 0, 6], '#e0a63a');
        pen.text(quantity(+p.voltage.toFixed(1), 'V'), 66, 30, 16, '#f4f5f7', { weight: 700 }); pen.text('+', 104, 20, 12, '#ff7b74', { weight: 700 }); pen.text('−', 104, 40, 12, '#c3c8d0', { weight: 700 });
        pen.path('M112 20H120', null, '#f0524f', 3); pen.path('M112 40H120', null, '#8a9099', 3);
    },
    l298n(pen, d, p, s) {
        module(pen, d, '#a8242c'); holes(pen, d);
        pen.box(45, 12, 80, 46, 2, '#17181b', '#000'); for (let i = 0; i < 9; i++) pen.box(48 + i * 8.6, 12, 4, 46, 1, '#2b2d32');
        pen.box(56, 62, 58, 20, 1, BLACK, '#000'); pen.text('L298N', 85, 72, 9, '#9aa1ab', { font: MONO });
        const block = (x, y, w, h) => pen.box(x, y, w, h, 1.5, '#2f7fd6', '#1c4f88');
        block(0, 48, 20, 44); block(150, 48, 20, 44); block(8, 150, 64, 20);
        for (const pin of d.pins) if (pin.x === 0 || pin.x === 170 || pin.x < 70) pen.dot(pin.x === 0 ? 9 : pin.x === 170 ? 161 : pin.x, pin.y === 170 ? 160 : pin.y, 4.4, '#c9ced6', '#5b626c'); else pen.box(pin.x - 3.5, 160, 7, 10, 1, '#16171a');
        for (const pin of d.pins) if (pin.x > 80 && pin.x < 150) { pen.text(pin.name, pin.x, 154, 5, '#ffe3e3', { align: 'left', turn: -90 }); pen.box(pin.x - 1.2, 166, 2.4, 6, 0, GOLD); }
        ['OUT1', 'OUT2'].forEach((name, i) => pen.text(name, 24, 60 + i * 20, 6, '#ffe3e3', { align: 'left' })); ['OUT4', 'OUT3'].forEach((name, i) => pen.text(name, 146, 60 + i * 20, 6, '#ffe3e3', { align: 'right' }));
        ['12V', 'GND', '5V'].forEach((name, i) => pen.text(name, 20 + i * 20, 144, 6, '#ffe3e3')); pen.box(30, 100, 22, 22, 11, '#26282d', '#0b0c0e'); pen.box(118, 100, 22, 22, 11, '#26282d', '#0b0c0e');
        pen.small(85, 96, '#ff5247', s?.isOn ? .9 : 0);
        s?.outputs?.forEach((level, i) => { const x = i < 2 ? 27 : 143, y = [68, 88, 88, 68][i]; if (level) pen.path(level > 0 ? `M${x - 3} ${y + 2}L${x} ${y - 2}L${x + 3} ${y + 2}` : `M${x - 3} ${y - 2}L${x} ${y + 2}L${x + 3} ${y - 2}`, null, level > 0 ? '#8dff9e' : '#ffd0ce', 1.4); });
    },
    breadboard, 'breadboard-full': breadboard,
    resistor(pen, d, p) {
        pen.path('M0 10H60', null, '#a9aeb6', 2.2); pen.path('M12 5Q12 2 16 2Q20 2 22 4H38Q40 2 44 2Q48 2 48 5V15Q48 18 44 18Q40 18 38 16H22Q20 18 16 18Q12 18 12 15Z', '#d9bd8b', '#9c8354');
        bands(p.resistance).forEach((color, i) => pen.box([16, 23, 29, 42.5][i], i === 0 || i === 3 ? 2.3 : 4, 3.2, i === 0 || i === 3 ? 15.4 : 12, 0, color));
        pen.text(ohms(p.resistance), 30, -5, 7, '#b9bdc6');
    },
    potentiometer(pen, d, p) {
        for (const pin of d.pins) pen.box(pin.x - 1.5, 56, 3, 14, .5, METAL);
        pen.box(2, 2, 56, 56, 6, '#2660b8', '#153a73', 1.2); pen.dot(30, 30, 23, '#e8eaee', '#9ba1ab'); knob(pen, 30, 30, 18, p.value / 100);
        pen.text('−', 9, 53, 8); pen.text('+', 51, 53, 8);
    },
    button(pen, d, p, s) {
        for (const pin of d.pins) pen.box(pin.x === 0 ? 0 : 50, pin.y - 2, 10, 4, .5, METAL);
        pen.box(8, 8, 44, 44, 3, '#3a3d44', '#141518', 1.2); for (const [x, y] of [[13, 13], [47, 13], [13, 47], [47, 47]]) pen.dot(x, y, 2, '#1c1e22');
        const color = LIGHTS[p.color] ?? LIGHTS.red, isDown = s?.isPressed; if (!isDown) pen.dot(30, 32, 15.5, '#0007'); pen.dot(30, isDown ? 31 : 30, isDown ? 14 : 15, mix(color, '#000000', isDown ? .45 : .22), mix(color, '#000000', .55), 1.2); pen.dot(30, isDown ? 31 : 29, 10.5, mix(color, '#000000', isDown ? .35 : .08));
        if (p.key) { pen.text(p.key.toUpperCase(), 30, 30, 10, '#000b', { weight: 700 }); }
    },
    'slide-switch'(pen, d, p) {
        for (const pin of d.pins) pen.box(pin.x - 1.5, 28, 3, 12, .5, METAL);
        pen.box(2, 4, 56, 26, 3, METAL, '#8b919b'); pen.box(13, 11, 34, 12, 2, '#17181b'); pen.box(p.isRight ? 31 : 14, 8, 15, 18, 2, '#33363d', '#000'); for (let i = 0; i < 3; i++) pen.box((p.isRight ? 35 : 18) + i * 3, 11, 1.2, 12, 0, '#5a5f69');
    },
    joystick(pen, d, p, s) {
        module(pen, d, '#1c2a49'); holes(pen, d, 8);
        const x = 50 + p.horizontal / 100 * 14, y = 48 + p.vertical / 100 * 14;
        pen.dot(50, 48, 37, '#0f1114', '#33363d', 2); pen.dot(50, 48, 27, '#1b1d21'); pen.dot(x, y, s?.isPressed ? 20 : 22, '#2b2e34', '#050506', 1.5); pen.dot(x, y, 14, '#393d45'); pen.dot(x, y, 8, '#2b2e34');
        pen.header(d.pins.map(pin => ({ ...pin, y: 114 }))); for (const pin of d.pins) pen.text(pin.name, pin.x, 105, 5, '#dbe6ff', { align: 'left', turn: -90 });
    },
    led(pen, d, p, s) {
        const color = LIGHTS[p.color] ?? LIGHTS.red, light = s?.lights?.[0] ?? 0;
        pen.path('M15 38V48Q15 50 13 51L10 53V60', null, METAL, 2.2); pen.path('M25 38V48Q25 50 27 51L30 53V60', null, METAL, 2.2);
        lamp(pen, 20, 24, 12, color, light); pen.box(6, 34, 28, 5, [1, 1, 2, 2], mix(color, '#000000', .45));
    },
    'rgb-led'(pen, d, p, s) {
        const [red = 0, green = 0, blue = 0] = s?.lights ?? [], light = Math.max(red, green, blue), color = light > .02 ? '#' + [red, green, blue].map(value => Math.round(255 * value / light).toString(16).padStart(2, '0')).join('') : '#e9ecf2';
        d.pins.forEach((pin, i) => pen.path(`M${17 + i * 5.3} 38V46L${pin.x} 52V60`, null, i === 1 ? '#8b919b' : METAL, 2)); lamp(pen, 25, 24, 13, color, light, '#e9ecf2'); pen.box(10, 35, 30, 5, [1, 1, 2, 2], '#b9bec8');
        d.pins.forEach((pin, i) => pen.text(['R', p.common === 'anode' ? '+' : '−', 'G', 'B'][i], pin.x, 67, 5.5, ['#ff8a82', '#c3c8d0', '#86f0a0', '#93b8ff'][i], { weight: 700 }));
    },
    'seven-segment'(pen, d, p, s) {
        for (const pin of d.pins) pen.dot(pin.x, pin.y, 2.4, METAL);
        pen.box(3, 4, 74, 102, 3, '#17181b', '#000'); const color = LIGHTS[p.color] ?? LIGHTS.red, lights = s?.lights ?? [];
        ['M26 18H56', 'M58 20L54 52', 'M53 57L49 90', 'M18 92H46', 'M20 57L16 90', 'M25 20L21 52', 'M24 55H50'].forEach((segment, i) => { pen.path(segment, null, mix('#34373d', color, lights[i] ?? 0), 6.5); });
        pen.dot(62, 92, 4, mix('#34373d', color, lights[7] ?? 0)); pen.glow(38, 55, 58, color, Math.min(.5, lights.reduce((sum, value) => sum + value, 0) / 14));
    },
    buzzer(pen, d, p, s) {
        for (const pin of d.pins) pen.box(pin.x - 1.2, 50, 2.4, 20, .5, METAL);
        pen.dot(30, 30, 28, '#1d1f23', '#000', 1.4); pen.dot(30, 30, 20, '#26292e'); pen.dot(30, 30, 5, '#08090a', '#4d525b'); pen.text('+', 16, 47, 9, '#e8eaee', { weight: 700 });
        if (s?.frequency) { const time = performance.now() / 260; for (let i = 0; i < 3; i++) { const t = (time + i / 3) % 1; pen.c.save(); pen.c.globalAlpha = (1 - t) * .8; pen.dot(30, 30, 30 + t * 16, null, '#8ab8ff', 1.6); pen.c.restore(); } }
    },
    neopixel(pen, d, p, s) {
        pen.box(0, 0, 200, 40, 3, '#1c1e22', '#000', 1.2); pen.pads(d.pins);
        for (let i = 0; i < 8; i++) { const x = 25 + i * 21.4, value = s?.colors?.[i] ?? 0, power = Math.max(value >> 16, value >> 8 & 255, value & 255) / 255, color = power ? '#' + [value >> 16, value >> 8 & 255, value & 255].map(part => Math.round(part / power).toString(16).padStart(2, '0').slice(-2)).join('') : '#e9ecf2'; pen.box(x - 8, 12, 16, 16, 1.5, '#eceff4', '#9ba1ab', .8); pen.dot(x, 20, 6, power ? mix('#7c818b', color, power ** .4) : '#c4c9d2'); pen.glow(x, 20, 26, color, power ** .5); }
    },
    oled(pen, d, p, s) {
        module(pen, d, '#1a2740'); holes(pen, d, 8); pen.pads(d.pins); d.pins.forEach(pin => pen.text(pin.name, pin.x, 9, 4, '#dbe6ff'));
        pen.box(8, 18, 134, 78, 2, '#05070b', '#2b3950'); screen(pen, 11, 25, s?.pixels, s?.contrast ?? 0);
    },
    ili9341(pen, d, p, s) {
        module(pen, d, '#a3262b'); for (const x of [8, d.width - 8]) for (const y of [8, d.height - 20]) pen.dot(x, y, 3.4, '#141417', '#c9b36a', 1);
        pen.pads(d.pins); d.pins.forEach(pin => pen.text(pin.name, pin.x, d.height - 7, 4.4, '#ffe4e4', { align: 'left', turn: -90 }));
        pen.box(9, 16, 152, 226, 2, '#e8eaee', '#a5abb5'); pen.box(13, 24, 144, 192, 1, '#0a0b0e'); picture565(pen, 13, 24, 144, 192, s);
    },
    'sd-card'(pen, d, p, s) {
        module(pen, d, '#1f4fa0'); holes(pen, d, 7); pen.pads(d.pins); d.pins.forEach(pin => pen.text(pin.name, pin.x, d.height - 8, 4.6, '#dbe6ff', { align: 'left', turn: -90 }));
        pen.box(16, 10, 58, 54, 2, '#c4cad3', '#8b919b', 1.2); pen.box(24, -8, 42, 44, 3, '#17181b', '#000'); pen.text('microSD', 45, 6, 7, '#e8eaee', { weight: 700 }); pen.text('32 MB', 45, 18, 5.5, '#9aa1ab'); pen.box(20, 36, 50, 22, 1, '#aeb4be');
        pen.small(12, 72, '#4cf07a', s?.isActive ? .9 : 0);
    },
    'web-server'(pen, d, p, s) {
        pen.box(0, 0, d.width, d.height, 6, '#23272f', '#0d0f13', 1.4);
        for (const y of [9, 32]) { pen.box(8, y, d.width - 16, 19, 3, '#343a45', '#15181d'); for (let x = 50; x < d.width - 16; x += 6) pen.box(x, y + 5, 3, 9, 1, '#1b1f26'); pen.small(17, y + 9.5, '#4cf07a', s ? y === 9 && s.isAsked ? 1 : .45 : 0); pen.small(27, y + 9.5, '#3f9cff', s?.isAsked ? 1 : 0); }
        const name = p.host || '—'; pen.text(name.length > 20 ? name.slice(0, 19) + '…' : name, d.width / 2, 66, 9.5, '#dbe6ff', { weight: 600 });
    },
    lcd1602(pen, d, p, s) {
        module(pen, d, '#1f7a46'); holes(pen, d, 8); pen.header(d.pins.map(pin => ({ ...pin, x: 6 }))); labels(pen, d.pins.map(pin => ({ ...pin, x: 6 })), { side: 'right', size: 5.5 });
        pen.box(32, 18, 276, 94, 3, '#191b1f', '#000'); const isLit = s?.isLit, isGreen = p.background === 'green', back = isGreen ? isLit ? '#9fcf3a' : '#4f6624' : isLit ? '#2b55e6' : '#152a63', ink = isGreen ? '#1c2a0c' : isLit ? '#f2f6ff' : '#5e78c0';
        pen.box(41, 30, 258, 70, 2, back); const { c } = pen;
        for (let line = 0; line < 2; line++) for (let column = 0; column < 16; column++) {
            const x = 47 + column * 15.5, y = 36 + line * 30; c.fillStyle = isGreen ? '#0000000e' : '#ffffff10'; c.fillRect(x, y, 13, 27);
            const code = s?.text?.[line][column]; if (code === undefined || code === 32) continue;
            if (code < 16) { c.fillStyle = ink; for (let row = 0; row < 8; row++) for (let bit = 0; bit < 5; bit++) if (s.glyphs[(code & 7) * 8 + row] >> 4 - bit & 1) c.fillRect(x + bit * 2.6, y + row * 3.35, 2.4, 3.1); }
            else pen.text(code === 0xdf ? '°' : code === 0x7e ? '→' : code === 0x7f ? '←' : code === 0xff ? '█' : String.fromCharCode(code), x + 6.5, y + 14.5, 21, ink, { font: MONO, weight: 600 });
        }
        if (s?.cursor) { c.fillStyle = ink; const x = 47 + s.cursor.column * 15.5, y = 36 + s.cursor.line * 30; if (s.cursor.isBlinking && performance.now() % 1000 < 500) c.fillRect(x, y, 13, 27); else c.fillRect(x, y + 25, 13, 2); }
    },
    'hc-sr04'(pen, d, p, s) {
        module(pen, d, '#1f5fa8'); pen.pads([{ x: 7, y: 7 }, { x: 173, y: 7 }, { x: 7, y: 83 }, { x: 173, y: 83 }]);
        for (const x of [42, 138]) { pen.dot(x, 42, 32, '#d3d7de', '#8b919b', 1.4); pen.dot(x, 42, 26, '#22252a'); pen.dot(x, 42, 22, '#34383f'); for (let i = -2; i <= 2; i++) { const half = Math.sqrt(484 - (i * 7) ** 2); pen.path(`M${x + i * 7} ${42 - half}V${42 + half}M${x - half} ${42 + i * 7}H${x + half}`, null, '#1a1c20', .8); } }
        pen.box(80, 12, 20, 10, 5, METAL, '#8b919b'); pen.text('HC-SR04', 90, 40, 6.5, '#dcebff', { weight: 600 }); d.pins.forEach(pin => pen.text(pin.name, pin.x, 79, 5, '#dcebff', { align: 'left', turn: -90 })); pen.pads(d.pins.map(pin => ({ ...pin, y: 86 })));
        pen.text('T', 42, 42, 9, '#8b919b'); pen.text('R', 138, 42, 9, '#8b919b');
        if (s?.isPowered) { const time = performance.now() / 700; if (s.isMeasuring) for (let i = 0; i < 3; i++) { const t = (time + i / 3) % 1; pen.c.save(); pen.c.globalAlpha = (1 - t) * .7; pen.c.beginPath(); pen.c.arc(42, 42, 34 + t * 34, -2.3, -.84); pen.c.strokeStyle = '#7db7ff'; pen.c.lineWidth = 1.8; pen.c.stroke(); pen.c.restore(); } pen.text(quantity(Math.round(p.distance), 'cm'), 90, -10, 10, '#9cc6ff', { weight: 600 }); }
    },
    pir(pen, d, p, s) {
        module(pen, d, '#1f7a46'); holes(pen, d, 7); pen.pads(d.pins.map(pin => ({ ...pin, y: 95 }))); d.pins.forEach(pin => pen.text(pin.name, pin.x, 87, 4, '#dfffe9'));
        pen.box(16, 8, 68, 68, 5, '#e6e9ee', '#a5abb5'); const dome = pen.c.createRadialGradient(42, 32, 4, 50, 42, 34); dome.addColorStop(0, '#ffffff'); dome.addColorStop(1, '#c4cad3'); pen.dot(50, 42, 31, dome, '#a5abb5');
        for (const r of [11, 21]) pen.dot(50, 42, r, null, '#a5abb588', .8); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; pen.path(`M${50 + Math.cos(a) * 11} ${42 + Math.sin(a) * 11}L${50 + Math.cos(a) * 30} ${42 + Math.sin(a) * 30}`, null, '#a5abb588', .8); }
        pen.glow(50, 42, 46, '#ff5247', s?.isActive ? .75 : 0);
    },
    dht22(pen, d, p, s) {
        for (const pin of d.pins) pen.box(pin.x - 1.2, 90, 2.4, 20, .5, METAL);
        pen.box(6, 2, 58, 90, 4, '#eef0f4', '#a5abb5', 1.2); pen.dot(35, 10, 3.4, '#c4c9d2', '#a5abb5'); for (let row = 0; row < 7; row++) for (let i = 0; i < 4; i++) pen.box(12 + i * 12, 20 + row * 7, 9, 3.4, 1.6, '#b9bfc9');
        pen.text(quantity(p.temperature.toFixed(1), '°C'), 35, 76, 8.5, '#b8433c', { weight: 700 }); pen.text(`${Math.round(p.humidity)} %`, 35, 86, 7, '#2c64b4', { weight: 600 }); if (s?.isBusy) pen.glow(35, 45, 30, '#4b8dff', .4);
    },
    photoresistor(pen, d, p) { twoLegs(pen); pen.dot(20, 20, 17, '#e6c58a', '#9c8354'); pen.dot(20, 20, 14, '#f0d7a6'); pen.path('M10 13H30Q32 13 32 15.5Q32 18 30 18H10Q8 18 8 20.5Q8 23 10 23H30Q32 23 32 25.5Q32 28 30 28H12', null, '#a4462e', 1.8); pen.text(lux(p.light), 20, -5, 7, '#e3cf9a'); },
    thermistor(pen, d, p) { twoLegs(pen); pen.dot(20, 21, 14, '#23262b', '#0b0c0e', 1.2); pen.text('10K', 20, 21, 7.5, '#cfd4dc'); pen.text(quantity(p.temperature.toFixed(0), '°C'), 20, 0, 7, '#ff9d95'); },
    'line-sensor'(pen, d, p, s) {
        module(pen, d, '#1f4fa0'); pen.pads(d.pins); d.pins.forEach(pin => pen.text(pin.name, pin.x, 9, 4, '#dbe6ff')); pen.dot(35, 32, 7, '#d4d8de', '#8b919b'); pen.box(28, 50, 14, 10, 1, BLACK);
        pen.box(14, 76, 42, 24, 2, '#17181b', '#000'); pen.dot(25, 88, 7.5, '#5c79b8', '#2d3f66'); pen.dot(45, 88, 7.5, '#0c0d10', '#2d3036'); pen.small(14, 44, '#4cf07a', s?.isPowered ? .8 : 0); pen.small(56, 44, '#ff5247', s?.isWhite ? .9 : 0);
        const shade = Math.round(25 + p.reflection * 2.2).toString(16).padStart(2, '0'); pen.box(8, 103, 54, 6, 1, `#${shade}${shade}${shade}`, '#555a63', .6);
    },
    mpu6050(pen, d, p) {
        module(pen, d, '#2b3f8f'); pen.pads(d.pins); d.pins.forEach(pin => pen.text(pin.name, pin.x, 8, 4.6, '#dbe6ff', { align: 'left', turn: 90 })); pen.box(38, 36, 24, 24, 1.5, BLACK, '#000'); pen.dot(42, 40, 1.4, '#8b919b'); pen.text('MPU', 50, 49, 6.5, '#9aa1ab', { font: MONO });
        pen.path('M14 66H26M23 63.5L26 66L23 68.5M14 66V54M11.5 57L14 54L16.5 57', null, '#dbe6ff', 1); pen.text('X', 30, 66, 5.5); pen.text('Y', 14, 49, 5.5); pen.text('GY-521', 80, 66, 5.5, '#dbe6ff');
    },
    servo(pen, d, p, s) {
        ['#6b4a2b', '#c8372f', '#e98a2b'].forEach((color, i) => pen.path(`M0 ${50 + i * 10}H18Q26 ${50 + i * 10} 30 60`, null, color, 3)); pen.box(24, 20, 116, 80, 5, '#2461c4', '#123c80', 1.4); pen.box(140, 24, 14, 72, 2, '#2461c4', '#123c80'); pen.box(12, 24, 12, 72, 2, '#2461c4', '#123c80'); for (const y of [36, 84]) for (const x of [147, 18]) pen.dot(x, y, 3, '#101114');
        pen.text('SERVO', 60, 88, 8, '#cfe0ff', { weight: 700 }); pen.dot(104, 60, 27, '#1f55ad', '#123c80');
        const angle = s?.angle ?? 90; pen.c.save(); pen.c.translate(104, 60); pen.c.rotate((90 - angle) * Math.PI / 180);
        const arm = turn => { pen.c.save(); pen.c.rotate(turn); pen.path('M-7 0L-4 -46Q0 -51 4 -46L7 0Z', '#f1f3f7', '#a5abb5'); for (const y of [-42, -34, -26]) pen.dot(0, y, 1.5, '#7d838e'); pen.c.restore(); };
        for (const turn of { single: [0], double: [0, Math.PI], cross: [0, Math.PI, Math.PI / 2, -Math.PI / 2] }[p.horn] ?? [0]) arm(turn);
        pen.dot(0, 0, 10, '#f1f3f7', '#a5abb5'); pen.dot(0, 0, 3.6, '#7d838e'); pen.c.restore();
        pen.text(`${Math.round(angle)}°`, 60, 34, 11, s?.isHeld ? '#ffffff' : '#a9c4f5', { weight: 700 });
    },
    gripper(pen, d, p, s) {
        ['#6b4a2b', '#c8372f', '#e98a2b'].forEach((color, i) => pen.path(`M0 ${50 + i * 10}H12Q18 ${50 + i * 10} 22 60`, null, color, 3)); pen.box(20, 30, 62, 60, 5, '#2461c4', '#123c80', 1.4); pen.text(`${Math.round(s?.angle ?? 90)}°`, 44, 46, 11, s?.isHeld ? '#ffffff' : '#a9c4f5', { weight: 700 }); pen.text('SERVO', 44, 78, 7, '#cfe0ff', { weight: 700 });
        // The jaws stay parallel; at the widest they are 80 points from each other.
        const half = Math.min(1, (s?.gap ?? p.opening) / p.opening) * 40;
        for (const side of [-1, 1]) { const y = 60 + side * half; pen.path(`M76 ${60 + side * 9}L112 ${y + side * 5}`, null, '#5b616c', 6); pen.path(`M106 ${y}H166V${y + side * 7}L158 ${y + side * 11}H106Z`, s?.isHolding ? '#ffb547' : '#c3c9d3', '#5b616c', 1.2); for (let x = 122; x <= 160; x += 8) pen.path(`M${x} ${y}v${side * 4}`, null, '#7d838e', 1.4); pen.dot(112, y + side * 5, 3, '#5b616c'); }
        pen.dot(76, 60, 13, '#f1f3f7', '#a5abb5'); pen.dot(76, 60, 4, '#7d838e');
    },
    'dc-motor'(pen, d, p, s) { pen.path('M0 30H16M0 50H16', null, METAL, 2.6); pen.box(12, 14, 54, 52, 4, '#f0c23b', '#a5801c', 1.2); pen.box(12, 24, 10, 32, 1, '#c39a26'); pen.text('M', 42, 32, 13, '#6b4e08', { weight: 700 }); pen.text(rpm(s), 42, 52, 7.5, '#6b4e08', { weight: 600 }); wheel(pen, 92, 40, 30, s); pen.text('+', 5, 22, 7, '#ff8a82', { weight: 700 }); },
    'encoder-motor'(pen, d, p, s) { d.pins.forEach(pin => pen.path(`M0 ${pin.y}H12`, null, METAL, 2.2)); pen.box(10, 10, 20, 70, 2, '#1f7a46', '#0f4427'); d.pins.forEach(pin => pen.text(pin.name, 20, pin.y, 5, '#dfffe9')); pen.box(30, 16, 46, 58, 4, METAL, '#8b919b', 1.2); pen.text('M', 53, 36, 13, '#3d424b', { weight: 700 }); pen.text(rpm(s), 53, 56, 7.5, '#3d424b', { weight: 600 }); wheel(pen, 106, 45, 32, s); },
    a4988(pen, d, p, s) {
        module(pen, d, '#8d2230', 3); pen.pads(d.pins); for (const { name, x, y } of d.pins) pen.text(name.replace(/\.\d$/, ''), x + (x < 40 ? 6 : -6), y, 4.4, '#ffe3e3', { align: x < 40 ? 'left' : 'right' });
        pen.box(29, 34, 22, 30, 1, '#aeb4be', '#6e747e'); for (let i = 0; i < 5; i++) pen.box(31, 37 + i * 5.4, 18, 2.2, 0, '#8b919b'); pen.dot(40, 82, 5, '#d4d8de', '#8b919b'); pen.path('M37 82H43', null, '#5b626c', 1.2);
        pen.text('A4988', 40, 9, 6.5, '#ffe3e3', { font: MONO }); pen.small(40, 98, '#4cf07a', s?.isOn ? .9 : 0); if (s) pen.text(s.parts === 1 ? '1' : `1/${s.parts}`, 40, 25, 6.5, '#ffd9a0', { weight: 700 });
    },
    nema17(pen, d, p, s) {
        d.pins.forEach((pin, i) => { pen.path(`M0 ${pin.y}H18`, null, ['#e8433a', '#4b8dff', '#42b45c', '#2b2e34'][i], 3); pen.text(pin.name, 7, pin.y - 7, 6, '#c3c8d0', { weight: 700 }); });
        pen.path('M26 5H102L112 15V85L102 95H26L16 85V15Z', '#2a2d33', '#0b0c0e', 1.4); pen.path('M31 12H97L105 20V80L97 88H31L23 80V20Z', '#c4c9d2', '#8b919b', 1);
        for (const x of [31, 97]) for (const y of [20, 80]) pen.dot(x, y, 3.4, '#5b626c', '#3b4048'); pen.dot(64, 50, 25, '#d9dde3', '#8b919b', 1.2); shaft(pen, 64, 50, 20, s, '#e8433a'); pen.text('NEMA 17', 64, 82, 6.5, '#3d424b', { weight: 700 }); pen.text(turned(s), 64, 18, 7.5, '#3d424b', { weight: 600 });
    },
    '28byj-48'(pen, d, p, s) {
        pen.box(6, 6, 62, 98, 3, '#1f7a46', '#0f4427', 1.2); for (const pin of d.pins) { pen.path(`M0 ${pin.y}H12`, null, METAL, 2.2); pen.text(pin.name, 15, pin.y, 5, '#dfffe9', { align: 'left' }); }
        pen.box(38, 18, 14, 40, 1.5, BLACK, '#000'); pen.text('ULN2003', 45, 38, 5.5, '#9aa1ab', { font: MONO, turn: 90 }); for (let i = 0; i < 4; i++) pen.small(60, 20 + i * 10, '#ff5247', s?.coils?.[i] ? .9 : 0);
        ['#f28a2e', '#ecd13b', '#ff8fc7', '#4b8dff', '#e8433a'].forEach((color, i) => pen.path(`M58 ${70 + i * 5}H76Q84 ${70 + i * 5} 88 ${62 + i * 3}`, null, color, 1.8)); pen.box(50, 66, 10, 28, 1.5, '#f1f3f7', '#a5abb5');
        for (const y of [14, 96]) { pen.dot(126, y, 8, METAL, '#8b919b'); pen.dot(126, y, 3, '#17181b'); } pen.dot(126, 55, 39, '#d3d7de', '#8b919b', 1.4); pen.dot(126, 55, 33, null, '#a5abb5', .8); shaft(pen, 126, 40, 12, s, '#4b8dff'); pen.text('28BYJ-48', 126, 66, 6.5, '#3d424b', { weight: 700 }); pen.text(turned(s), 126, 77, 7.5, '#3d424b', { weight: 600 });
    },
    relay(pen, d, p, s) {
        module(pen, d, '#1f4fa0'); d.pins.forEach(pin => { const isLeft = pin.x === 0; if (isLeft) pen.box(0, pin.y - 2, 10, 4, .5, GOLD); else { pen.box(94, pin.y - 9, 16, 18, 1.5, '#2f7fd6', '#1c4f88'); pen.dot(102, pin.y, 4.4, METAL, '#5b626c'); } pen.text(pin.name, isLeft ? 13 : 91, pin.y, 5, '#dbe6ff', { align: isLeft ? 'left' : 'right' }); });
        pen.box(30, 24, 46, 48, 2, '#2f6fd0', '#173c78', 1.2); pen.text('SRD-05VDC', 53, 33, 5.5, '#cfe0ff', { weight: 700 }); pen.dot(66, 60, 2, '#cfe0ff'); pen.dot(66, 44, 1.4, '#cfe0ff'); pen.dot(66, 66, 1.4, '#cfe0ff'); pen.path(`M42 55H48L${s?.isOn ? '65 45' : '65 65'}`, null, s?.isOn ? '#ffe04a' : '#cfe0ff', 2);
        pen.small(18, 12, '#4cf07a', s ? .7 : 0); pen.small(30, 12, '#ff5247', s?.isOn ? .9 : 0);
    },
    keypad(pen, d, p, s) {
        for (const pin of d.pins) { pen.path(`M${pin.x} 168V${pin.y}`, null, METAL, 2.4); pen.text(pin.name, pin.x, 163, 5, '#aeb4bd'); }
        pen.box(0, 0, d.width, 170, 6, '#24272d', '#0b0c0e', 1.4); for (const pin of d.pins) pen.text(pin.name, pin.x, 163, 5, '#aeb4bd');
        KEYPAD.forEach((name, i) => { const [x, y] = keypadKey(i), isDown = s?.pressed?.includes(i); pen.box(x - 13, y - 14 + (isDown ? 1 : 0), 26, 28, 4, isDown ? '#8ab8ff' : /[A-D*#]/.test(name) ? '#b8403a' : '#2f6fd0', '#101114', 1); pen.text(name, x, y + (isDown ? 1 : 0), 14, isDown ? '#10203a' : '#fff', { weight: 700 }); });
    },
    '74hc595'(pen, d, p, s) {
        for (const pin of d.pins) pen.box(pin.x - 2, pin.y ? 48 : 0, 4, 12, .5, METAL); pen.box(2, 9, d.width - 4, 42, 2, BLACK, '#000'); pen.dot(6, 30, 3, '#0c0d0f');
        for (const pin of d.pins) pen.text(pin.name, pin.x, pin.y ? 45 : 15, 3.9, '#c3c8d0'); pen.text('74HC595', 45, 23, 6.5, '#9aa1ab', { font: MONO }); for (let i = 0; i < 8; i++) { const isOn = s?.outputs >> i & 1; pen.dot(14 + i * 9, 34, 2.6, isOn ? '#ff5247' : '#3b3d42'); pen.glow(14 + i * 9, 34, 9, '#ff5247', isOn ? .7 : 0); }
    },
    'ir-receiver'(pen, d, p, s) {
        for (const pin of d.pins) { pen.path(`M${pin.x} 40V60`, null, METAL, 2.2); } pen.box(3, 4, 34, 36, 3, '#1d1f23', '#000', 1.2); pen.dot(20, 19, 11, '#2b2e34', '#0b0c0e'); pen.dot(17, 16, 4, '#474b54'); d.pins.forEach(pin => pen.text(pin.name, pin.x, 35, 4, '#c3c8d0')); pen.glow(20, 19, 22, '#ff5247', s?.isActive ? .9 : 0);
    },
    'ir-remote'(pen, d, p, s) {
        pen.box(0, 0, d.width, d.height, 10, '#e9ebef', '#a5abb5', 1.4); pen.box(4, 4, d.width - 8, d.height - 8, 7, '#23262c'); pen.dot(45, 3, 3.5, s?.isSending ? '#ff5247' : '#3b1d22'); pen.glow(45, 0, 26, '#ff5247', s?.isSending ? .9 : 0);
        REMOTE.forEach((name, i) => { const [x, y] = remoteKey(i), isDown = s?.pressed?.includes(i); pen.dot(x, y, 10.5, isDown ? '#8ab8ff' : i < 5 ? '#3f66b5' : '#454a53', '#0b0c0e'); pen.text(name, x, y + .5, i === 2 ? 7 : 10, isDown ? '#10203a' : '#fff', { weight: 700 }); });
    },
};

const KEYPAD = [...'123A456B789C*0#D'], REMOTE = ['▲', '◀', 'OK', '▶', '▼', ...'123456789*0#'], REMOTE_CODES = ['ArrowUp', 'ArrowLeft', 'Enter', 'ArrowRight', 'ArrowDown'];
const keypadKey = i => [22 + (i & 3) * 32, 24 + (i >> 2) * 36], remoteKey = i => i < 5 ? [[45, 22], [20, 46], [45, 46], [70, 46], [45, 70]][i] : [20 + (i - 5) % 3 * 25, 98 + Math.floor((i - 5) / 3) * 25];

/** The control of a part that a key of the keyboard presses while the circuit runs, or null. The code is the name of the key in the English layout. */
export function keyOf(part, key, code) {
    const at = names => names.findIndex(name => name === key.toUpperCase() || name === code.toUpperCase() && /[A-Z]/.test(name));
    if (part.type === 'keypad' || part.type === 'ir-remote') { if (!part.properties.fromKeyboard) return null; const place = part.type === 'keypad' ? at(KEYPAD) : REMOTE_CODES.includes(key) ? REMOTE_CODES.indexOf(key) : at(REMOTE); return place < 0 ? null : `key:${place}`; }
    const own = part.properties.key; return own && (own.toLowerCase() === key.toLowerCase() || own.toUpperCase() === code.toUpperCase()) ? 'pressed' : null;
}

/** The shaft of a stepper with a mark that shows its angle. */
function shaft(pen, x, y, radius, state, color) { pen.c.save(); pen.c.translate(x, y); pen.c.rotate((state?.turn ?? 0) * Math.PI * 2); pen.dot(0, 0, radius, '#f1f3f7', '#8b919b', 1); pen.path(`M0 0V${4 - radius}`, null, color, 3.4); pen.dot(0, 0, radius * .3, state?.isHeld ? '#3d424b' : '#a5abb5'); pen.c.restore(); }
const turned = state => state ? `${(((state.angle % 360) + 360) % 360).toFixed(1)}°` : '';

const twoLegs = pen => { pen.path('M12 30L10 38V50', null, METAL, 2); pen.path('M28 30L30 38V50', null, METAL, 2); };
const rpm = state => state ? `${Math.round(state.speed)}` : '';
const lux = value => value >= 1000 ? `${+(value / 1000).toFixed(1)} klx` : quantity(+value.toFixed(1), 'lx');
export const ohms = value => value >= 1e6 ? quantity(+(value / 1e6).toPrecision(3), 'MΩ') : value >= 1000 ? quantity(+(value / 1000).toPrecision(3), 'kΩ') : quantity(+value.toPrecision(3), 'Ω');

/** The coloured rings of a resistor: two digits, the power of ten and the tolerance. */
function bands(value) {
    const colors = ['#1b1b1d', '#7b4a24', '#d23a32', '#e8852c', '#ecd13b', '#3f9d4b', '#3568d4', '#8448c4', '#8a8f98', '#f2f3f5'];
    let power = Math.floor(Math.log10(value)) - 1, digits = Math.round(value / 10 ** power); if (digits > 99) { digits /= 10; power++; }
    return [colors[Math.floor(digits / 10) % 10], colors[digits % 10], power === -1 ? '#c9a13b' : power === -2 ? '#c4c9d2' : colors[Math.min(9, power)], '#c9a13b'];
}

function lamp(pen, x, y, radius, color, light, off = color) {
    const body = pen.c.createRadialGradient(x - 4, y - 6, 1, x, y, radius * 1.3), dark = mix(off, '#000000', off === color ? .5 : .25), at = light ** .7;
    body.addColorStop(0, mix(mix(off, '#ffffff', .25), '#ffffff', at)); body.addColorStop(1, mix(dark, color, at));
    pen.path(`M${x - radius} ${y + 11}V${y}A${radius} ${radius} 0 0 1 ${x + radius} ${y}V${y + 11}Z`, body, mix(dark, color, at * .6)); pen.glow(x, y, radius * 4.6, color, at * .85);
}

function knob(pen, x, y, radius, share) { const angle = (share * 270 - 135) * Math.PI / 180; pen.dot(x, y, radius, '#33373e', '#0d0e10', 1.2); pen.dot(x, y, radius - 4, '#454a53'); pen.path(`M${x + Math.sin(angle) * 5} ${y - Math.cos(angle) * 5}L${x + Math.sin(angle) * (radius - 2)} ${y - Math.cos(angle) * (radius - 2)}`, null, '#ffffff', 3); }

function wheel(pen, x, y, radius, state) {
    pen.dot(x, y, radius, '#1d1f23', '#000', 1.4); pen.dot(x, y, radius - 6, '#e3b73b', '#8f6f18');
    pen.c.save(); pen.c.translate(x, y); pen.c.rotate((state?.turn ?? 0) * Math.PI * 2); for (let i = 0; i < 5; i++) { pen.c.rotate(Math.PI * 2 / 5); pen.box(-4, -radius + 9, 8, radius - 16, 3, i ? '#1d1f23' : '#fff6d8'); } pen.c.restore();
    pen.dot(x, y, 6, '#f1f3f7', '#8b919b');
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
        case 'esp32-devkit': case 'esp32-s3-devkit': return near(37, 34, 9) ? 'reset' : near(37, 76, 9) ? 'boot' : null;
        case 'button': return near(30, 30, 20) ? 'press' : null;
        case 'slide-switch': return x > 6 && x < 54 && y > 4 && y < 30 ? 'switch' : null;
        case 'potentiometer': return near(30, 30, 24) ? 'knob' : null;
        case 'joystick': return near(50, 48, 37) ? 'stick' : null;
        case 'keypad': return keyAt(KEYPAD, keypadKey, 16);
        case 'ir-remote': return keyAt(REMOTE, remoteKey, 12);
        case 'pir': return near(50, 42, 31) ? 'motion' : null;
        default: return null;
    }
}

export const drawnTypes = Object.keys(drawings);
