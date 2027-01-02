// The drawings of a brushless motor with its gearbox, of its driver and of the transceiver of the CAN bus.
import { beside } from '../theme.js';
import { quantity } from '../units.js';
import { bits, cable, chip, holes, jst, module, round, screw, screws, spikes } from './material.js';
import { LIGHTS, MONO } from './pen.js';

const PHASES = ['#f0c23b', '#42b45c', '#4b8dff'], MIDDLE = 74, MIDDLE_Y = 60, BOLTS = 8;
const names = (pen, pins, x, align, color = '#fff') => { for (const pin of pins) pen.text(pin.name.replace('.2', ''), x, pin.y, 5.2, color, { align, weight: 600 }); };
const COLORS = { on: LIGHTS.green, off: '#ffb020' };

export const brushless = {
    'bldc-motor'(pen, d, p, s) {
        pen.still(d.type, d, pen => {
            d.pins.forEach((pin, i) => { cable(pen, `M0 ${pin.y}H26`, PHASES[i], 3.4); pen.text(pin.name, 7, pin.y - 5.6, 5.4, beside('#c3c8d0'), { weight: 700 }); });
            const { c } = pen; pen.shadow(MIDDLE - 54, MIDDLE_Y - 54, 108, 108, 54, 3); pen.dot(MIDDLE, MIDDLE_Y, 54, pen.fade(20, 6, 128, 114, '#5b616c', [.3, '#3a3e47'], [.7, '#24272d'], '#121316'), '#050506', 1.2); pen.dot(MIDDLE, MIDDLE_Y, 50.5, null, '#ffffff26', .7);
            // The ribs of the case take the heat away.
            for (let i = 0; i < 36; i++) { c.save(); c.translate(MIDDLE, MIDDLE_Y); c.rotate(i * Math.PI / 18); pen.box(46.5, -1.1, 6, 2.2, .8, '#0d0e10'); c.restore(); }
            pen.dot(MIDDLE, MIDDLE_Y, 43, pen.fade(30, 16, 118, 104, '#f6f8fa', [.35, '#c3c9d2'], [.6, '#dfe3e8'], '#8a909b'), '#5b616c', 1); for (let i = 0; i < BOLTS; i++) { const at = (i + .5) * Math.PI * 2 / BOLTS; screw(pen, MIDDLE + Math.cos(at) * 37, MIDDLE_Y + Math.sin(at) * 37, 2.6, i, true); }
        });
        // The flange behind the gearbox turns with the shaft; its mark shows the angle.
        const { c } = pen; round(pen, MIDDLE, MIDDLE_Y, 29, '#3a3e47', '#17181b'); c.save(); c.translate(MIDDLE, MIDDLE_Y); c.rotate(-(s?.angle ?? 0) * Math.PI / 180); pen.path('M0 0L25 -4.6A25.4 25.4 0 0 1 25 4.6Z', s?.isDriven ? LIGHTS.blue : '#f5a524'); for (let i = 0; i < 6; i++) { const at = (i + .5) * Math.PI / 3; pen.dot(Math.cos(at) * 20, Math.sin(at) * 20, 2.3, '#0d0e10', '#8a909b', .6); } c.restore(); pen.dot(MIDDLE, MIDDLE_Y, 9.5, pen.ball(MIDDLE, MIDDLE_Y, 9.5, '#eef0f3', '#8a909b'), '#5b616c', .7);
        const warm = Math.max(0, Math.min(1, ((s?.warmth ?? 25) - 45) / 60)); if (warm) pen.glow(MIDDLE, MIDDLE_Y, 62, '#ff4a2e', warm * .7);
        pen.text(s ? `${s.torque.toFixed(1)} N·m · ${quantity(Math.round(s.speed), 'rpm')} · ${Math.round(s.warmth)} °C` : `${p.torque} N·m · ${p.gear}:1`, MIDDLE - 8, 123, 6.6, beside('#c3c8d0'), { weight: 600 });
    },
    'bldc-driver'(pen, d, p, s) {
        pen.still(d.type, d, pen => {
            const on = (...list) => d.pins.filter(pin => list.includes(pin.name)), low = d.pins.filter(pin => pin.y === 90); module(pen, d, '#16181d'); holes(pen, d, 6, 2.4);
            screws(pen, 0, 13, 17, 24, on('V+', 'GND'), 'l', '#2f9e57'); names(pen, on('V+', 'GND'), 20, 'left'); jst(pen, 0, 43, 16, 24, on('CANH', 'CANL')); names(pen, on('CANH', 'CANL'), 20, 'left'); screws(pen, 113, 23, 17, 34, on('U', 'V', 'W'), 'r', '#2f7fd6'); names(pen, on('U', 'V', 'W'), 110, 'right');
            spikes(pen, low.map(pin => ({ ...pin, y: 85 }))); for (const pin of low) pen.text(pin.name.replace('.2', '').replace('CAN', ''), pin.x, 77.5, 4.6, '#fff', { weight: 600 });
            // Three pairs of keys, the processor and the sensor of the magnet in the middle.
            for (let i = 0; i < 3; i++) for (const y of [13, 26]) { pen.box(76 + i * 10, y - 4, 8, 10, .8, '#2b2e35', '#050506', .5); pen.box(77.5 + i * 10, y + 4.6, 5, 1.6, .3, '#c9ced6'); }
            chip(pen, 46, 14, 20, 20, 'FOC', { legs: 'lrtb', pitch: 3.4, size: 5.4 }); pen.dot(66, 54, 9.5, '#23262d', '#4d525b', .8); chip(pen, 61.5, 50, 9, 8, '', { legs: 'lr', pitch: 2.6, size: 3 }); bits(pen, ['c', 42, 62], ['r', 90, 44], ['r', 90, 50], ['c', 84, 62], ['t', 50, 44]);
        });
        const color = s?.state === null || !s ? null : COLORS[s.state] ?? LIGHTS.red; pen.small(100, 66, color ?? '#3a3e47', color ? .9 : 0); pen.small(108, 66, LIGHTS.blue, s?.isBusy ? .9 : 0); pen.text(`ID ${p.id}`, 44, 69, 6.2, '#ffd9a0', { font: MONO, weight: 700 });
        pen.box(20, 69, 12, 6, 1, '#7c130e'); pen.box(p.hasEnd ? 26 : 20, 69, 6, 6, 1, '#fff'); pen.text('120Ω', 26, 79.5, 3.9, '#c3c8d0');
    },
    'can-transceiver'(pen, d, p, s) {
        pen.still(d.type, d, pen => {
            const left = d.pins.filter(pin => pin.x === 0), right = d.pins.filter(pin => pin.x === 90); module(pen, d, '#1f57b0'); spikes(pen, left.map(pin => ({ ...pin, x: 5 }))); names(pen, left, 11, 'left'); screws(pen, 73, 13, 17, 24, right, 'r', '#2f9e57'); names(pen, right, 70.5, 'right');
            chip(pen, 33, 15, 18, 20, 'VP230', { legs: 'lr', pitch: 4, size: 4.2 }); pen.text('CAN', 42, 46, 7, '#fff', { weight: 800 }); bits(pen, ['c', 32, 42], ['r', 56, 42]);
        });
        pen.small(28, 52, LIGHTS.green, s && s.isPowered !== false ? .9 : 0); pen.small(56, 52, LIGHTS.blue, s?.isBusy ? .9 : 0); pen.box(66, 45, 12, 6, 1, '#122f61'); pen.box(p.hasEnd ? 72 : 66, 45, 6, 6, 1, '#fff'); pen.text('120Ω', 72, 55, 3.9, '#dbe6ff');
    },
    mcp2515(pen, d, p, s) {
        pen.still(d.type, d, pen => {
            const left = d.pins.filter(pin => pin.x === 0), right = d.pins.filter(pin => pin.x === 150); module(pen, d, '#1a4fa8'); spikes(pen, left.map(pin => ({ ...pin, x: 5 }))); names(pen, left, 11, 'left'); screws(pen, 131, 42, 19, 27, right, 'r', '#2f6fd0'); names(pen, right, 128, 'right');
            chip(pen, 38, 22, 24, 50, 'MCP2515', { legs: 'lr', pitch: 5, size: 5, turn: -90 }); chip(pen, 92, 42, 16, 22, p.transceiver === 'SN65HVD230' ? 'VP230' : 'TJA1050', { legs: 'lr', pitch: 4.5, size: 3.6, turn: -90 });
            // The crystal in its can of metal.
            pen.box(70, 24, 13, 30, 6.4, pen.fade(70, 24, 83, 24, '#f2f4f7', '#9aa2ae'), '#6a717c', .6); pen.box(72, 27, 9, 24, 4.4, 'none', '#aab2bd', .5); bits(pen, ['c', 88, 30], ['c', 88, 74], ['r', 76, 66], ['r', 76, 74]);
        });
        pen.text(`${p.crystal}.000`, 76.5, 39, 3.9, '#3a3f48', { font: MONO, weight: 700, turn: -90 }); pen.small(40, 88, LIGHTS.red, s && s.isPowered !== false ? .9 : 0); pen.text('PWR', 48, 88, 4, '#dbe6ff', { align: 'left' });
        pen.box(100, 80, 12, 6, 1, '#0d2a5e'); pen.box(p.hasEnd ? 106 : 100, 80, 6, 6, 1, '#fff'); pen.text('J1 120Ω', 106, 92, 3.9, '#dbe6ff'); if (s?.speed) pen.text(`${s.speed / 1000}k`, 120, 20, 5.6, '#bfe0ff', { font: MONO, weight: 700 });
    },
};
