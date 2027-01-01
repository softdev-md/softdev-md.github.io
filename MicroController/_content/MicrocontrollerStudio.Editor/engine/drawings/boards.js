// How the boards with a controller look.
import { GOLD, labels } from './pen.js';
import { bits, brick, can, chip, coil, dip, hole, holes, lid, module, plastic, quartz, regulator, round, spikes, tact, usb } from './material.js';

const PWM = new Set(['3', '5', '6', '9', '10', '11']), STOPPED = '#ff5b52';

/** A development board with a module of Espressif: the USB on the left, the antenna on the right. @param more Draws what only this board has. */
const espressif = (pen, d, s, { board, name, x, names, socket = 'micro', radio = 'Wi-Fi + BT', more }) => {
    const middle = d.height / 2, right = d.width, wide = right - x - 28;
    pen.still(d.type, d, pen => {
        module(pen, d, board, 4); holes(pen, d, 7, 2.6);
        usb(pen, -8, middle - 11, 27, 22, socket); chip(pen, 25, middle - 7, 14, 14, '', { legs: 'trbl', pitch: 2.6, long: 2 });
        // The module: its own board with the antenna, the lid over the radio and the soldered edge.
        pen.shadow(x, middle - 28, right - x + 4, 56, 1.5); pen.box(x, middle - 28, right - x + 4, 56, 1.5, pen.fade(x, 0, right, 0, '#23262c', '#121317'), '#050506', .8);
        if (pen.isFine) for (let at = x + 5; at < right - 24; at += 5) for (const y of [middle - 28, middle + 26]) pen.box(at, y, 2.6, 2, .3, GOLD);
        lid(pen, x + 4, middle - 23.5, wide, 47, [[name, .36, Math.min(7.5, wide / 9), 700], [radio, .56, 4.6], ['2.4 GHz', .72, 4]]);
        pen.path(`M${right - 20} ${middle - 23}v46M${right - 20} ${middle - 23}h19v8h-13v8h13v8h-13v8h13v8h-13v7`, null, '#8a6d22', 2.4); pen.path(`M${right - 20} ${middle - 23}v46M${right - 20} ${middle - 23}h19v8h-13v8h13v8h-13v8h13v8h-13v7`, null, GOLD, 1.5);
        pen.pads(d.pins);
        for (const { name, x: at, y } of d.pins) { const text = names[name] ?? name.replace(/\.\d+$/, ''); pen.text(text, at, y < middle ? 19 : d.height - 19, text.length > 2 ? 3.9 : 4.8, '#f4f5f7', { weight: 600 }); }
        for (const [y, name] of [[middle - 21, names.EN], [middle + 21, 'BOOT']]) pen.text(name, 47, y, 4.6, '#dfe3ea', { align: 'left', weight: 600 });
        more(pen);
    });
    tact(pen, 30, middle - 27, 14, 12, s?.isHeld); tact(pen, 30, middle + 15, 14, 12, s?.isBoot);
    pen.small(51, middle, '#ffd23e', s?.isSending ? .9 : 0); pen.small(62, middle, '#8dff9e', s?.isReceiving ? .9 : 0);
    if (s?.isStopped) pen.box(0, 0, right, d.height, 4, null, STOPPED, 2);
};

/** The light of three colours on a board. */
const rainbow = (pen, x, y, rgb) => {
    const color = '#' + (rgb ?? 0).toString(16).padStart(6, '0'), peak = Math.max(...[1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16))), full = peak ? '#' + [1, 3, 5].map(i => Math.round(parseInt(color.slice(i, i + 2), 16) * 255 / peak).toString(16).padStart(2, '0')).join('') : '#e9ecef';
    pen.box(x - 6, y - 6, 12, 12, 1, '#f4f6f8', '#8a909b', .6); pen.dot(x, y, 4.2, pen.ball(x, y, 4.2, '#ffffff', full)); pen.glow(x, y, 22, full, (peak / 255) ** .5);
};

export const boards = {
    'arduino-uno'(pen, d, p, s) {
        pen.still(d.type, d, pen => { pen.shadow(0, 0, 281, 210, 6, 3); module(pen, d, '#087f8c', 6, 'M6 0H272L280 8V42L290 52V188L280 198V204Q280 210 274 210H6Q0 210 0 204V6Q0 0 6 0Z');
        for (const [x, y] of [[46, 9], [57, 199], [280, 74], [280, 176]]) hole(pen, x, y, 4);
        usb(pen, -14, 38, 58, 44, 'B'); plastic(pen, -8, 146, 54, 36, 2.5, '#22242a', '#050506'); pen.box(-8, 150, 9, 28, [2, 0, 0, 2], '#0d0e10'); pen.box(6, 149, 36, 30, 8, pen.fade(0, 149, 0, 179, '#494d56', '#202227', '#0f1012'), '#08090a', .6); for (const at of [14, 34]) pen.path(`M${at} 149V179`, null, '#00000080', .8);
        const top = d.pins.filter(pin => pin.y < 100), bottom = d.pins.filter(pin => pin.y > 100), split = (pins, x) => [pins.filter(pin => pin.x < x), pins.filter(pin => pin.x > x)];
        for (const group of [...split(top, 190), ...split(bottom, 210)]) pen.header(group);
        labels(pen, top, { side: 'down', mark: PWM, names: { 0: 'RX 0', 1: 'TX 1' }, color: '#ffffff' }); labels(pen, bottom, { side: 'up', color: '#ffffff' });
        const silk = '#e3f7f8'; pen.path('M124 43H274M138 163V161.5H206V163M218 163V161.5H272V163', null, silk, .7); pen.text('DIGITAL (PWM ~)', 200, 47, 6, silk, { weight: 600 }); pen.text('POWER', 172, 157, 6, silk, { weight: 600 }); pen.text('ANALOG IN', 245, 157, 6, silk, { weight: 600 });
        // The chip of the USB, the clock, the supply.
        chip(pen, 60, 52, 18, 18, '', { legs: 'trbl', pitch: 3, long: 2.2 }); spikes(pen, [0, 1, 2].flatMap(i => [{ x: 88, y: 53 + i * 9.4 }, { x: 97.4, y: 53 + i * 9.4 }])); quartz(pen, 52, 92, 30, 12, '16.000'); regulator(pen, 88, 118, '5V'); can(pen, 64, 164, 9.5, '47'); can(pen, 88, 164, 9.5, '47');
        pen.box(50, 112, 20, 12, 1, pen.fade(0, 112, 0, 124, '#3f9b57', '#1f6b37'), '#0f3d1d', .6); pen.box(50, 112, 4, 12, .5, '#d9dde3'); pen.box(66, 112, 4, 12, .5, '#d9dde3');
        bits(pen, ['R', 50, 53], ['R', 50, 65], ['c', 66, 80], ['C', 84, 46], ['d', 62, 134], ['c', 88, 140], ['C', 110, 118], ['C', 110, 134], ['r', 60, 145], ['r', 76, 145], ['c', 92, 96], ['r', 92, 104], ['R', 112, 98], ['t', 112, 150], ['r', 130, 96], ['c', 146, 96], ['R', 272, 92]);
        dip(pen, 126, 110, 126, 30, Array.from({ length: 28 }, (_, i) => (i < 14 ? -1 : 1) * (132.5 + i % 14 * 8.7)), 'ATMEGA328P', 9); spikes(pen, [0, 1, 2].flatMap(i => [{ x: 262.5, y: 115.6 + i * 9.4 }, { x: 272, y: 115.6 + i * 9.4 }])); pen.text('ICSP', 267, 105, 4.6, silk, { weight: 600 });
        pen.box(128, 57, 66, 31, 15.5, null, '#ffffff', 1.8); pen.text('UNO', 161, 73.5, 21, '#ffffff', { weight: 800 }); pen.text('R3', 208, 73, 13, '#ffffff', { weight: 700 });
        pen.text('RESET', 66, 39, 5, silk, { weight: 600 }); for (const [name, x, y] of [['L', 108, 58.4], ['TX', 107, 69.4], ['RX', 107, 80.4], ['ON', 246, 62.4]]) pen.text(name, x, y, 5.4, silk, { weight: 600 }); });
        tact(pen, 56, 12, 20, 20, s?.isHeld, '#c8362e');
        pen.small(116, 58, '#ffd23e', s?.led ?? 0); pen.small(116, 69, '#ffd23e', s?.isSending ? .9 : 0); pen.small(116, 80, '#ffd23e', s?.isReceiving ? .9 : 0);
        pen.small(258, 62, '#4cf07a', s ? .8 : 0);
        if (s?.isStopped) pen.box(126, 110, 126, 30, 2, null, STOPPED, 2);
    },
    'arduino-nano'(pen, d, p, s) {
        pen.still(d.type, d, pen => { module(pen, d, '#08708f', 3); holes(pen, d, 6, 2.2); usb(pen, -10, 26, 34, 28, 'mini'); pen.pads(d.pins);
        const top = d.pins.filter(pin => pin.y < 40), bottom = d.pins.filter(pin => pin.y > 40), names = { RESET: 'RST', 'RESET.2': 'RST', AREF: 'REF', 0: 'RX', 1: 'TX' }, style = { weight: 600 };
        for (const { name, x } of top) pen.text(names[name] ?? (PWM.has(name) ? `~${name}` : name.replace(/\.\d$/, '')), x, 18.5, 4.6, '#fff', style); for (const { name, x } of bottom) pen.text(names[name] ?? name.replace(/\.\d$/, ''), x, 62, 4.6, '#fff', style);
        pen.c.save(); pen.c.translate(82, 40); pen.c.rotate(Math.PI / 4); chip(pen, -11, -11, 22, 22, '328P', { legs: 'trbl', pitch: 2.5, long: 2.2, size: 5, turn: -45 }); pen.c.restore();
        bits(pen, ['R', 31, 32], ['R', 31, 46], ['C', 37, 28], ['r', 55, 27], ['c', 55, 53], ['C', 103, 30], ['C', 103, 49], ['R', 133, 27], ['r', 110, 54], ['r', 145, 54]); quartz(pen, 105, 34, 5, 12); pen.text('NANO', 49, 40, 8.5, '#ffffff', { weight: 800 });
        spikes(pen, [0, 1, 2].flatMap(i => [{ x: 163, y: 30.6 + i * 9.4 }, { x: 172.4, y: 30.6 + i * 9.4 }])); for (const [name, x, y] of [['L', 138, 28.5], ['TX', 150, 28.5]]) pen.text(name, x, y, 3.4, '#d5eef5'); });
        tact(pen, 112, 33, 14, 14, s?.isHeld, '#f0f1f4');
        pen.small(138, 34, '#ffd23e', s?.led ?? 0); pen.small(138, 46, '#4cf07a', s ? .8 : 0); pen.small(150, 34, '#ffd23e', s?.isSending ? .9 : 0); pen.small(150, 46, '#ffd23e', s?.isReceiving ? .9 : 0);
        if (s?.isStopped) pen.box(0, 0, 180, 80, 3, null, STOPPED, 2);
    },
    'esp32-devkit'(pen, d, p, s) {
        espressif(pen, d, s, { board: '#22252b', name: 'ESP-WROOM-32', x: 92, names: { 1: 'TX', 3: 'RX', 36: 'VP', 39: 'VN', EN: 'EN' }, more: pen => { regulator(pen, 70, 49.5, '1117'); bits(pen, ['r', 78, 31], ['r', 78, 37], ['r', 78, 74], ['c', 78, 80], ['C', 24, 30], ['C', 24, 80], ['R', 86, 78], ['R', 86, 32]); } });
        pen.small(62, 40, '#4b8dff', s?.led ?? 0); pen.small(62, 70, '#ff4b3e', s ? .8 : 0);
    },
    'esp32-s3-devkit'(pen, d, p, s) {
        espressif(pen, d, s, { board: '#1d2026', name: 'ESP32-S3', x: 142, names: { 43: 'TX', 44: 'RX', EN: 'RST' }, socket: 'C', more: pen => { regulator(pen, 114, 49.5, '3V3'); brick(pen, 112, 74); chip(pen, 74, 72, 12, 12, '', { legs: 'tb', pitch: 3 }); bits(pen, ['r', 76, 30], ['r', 76, 36], ['c', 92, 30], ['c', 92, 36], ['r', 110, 30], ['r', 110, 36], ['C', 126, 32], ['C', 132, 32], ['R', 98, 76], ['R', 104, 76], ['C', 134, 78], ['C', 24, 30], ['C', 24, 80], ['R', 72, 46]); } });
        rainbow(pen, 87, 55, s?.rgb); pen.small(104, 55, '#ff4b3e', s ? .8 : 0);
    },
    'esp32-c3-devkit'(pen, d, p, s) {
        espressif(pen, d, s, { board: '#1d2026', name: 'ESP32-C3', x: 126, names: { 20: 'RX', 21: 'TX', EN: 'RST' }, radio: 'Wi-Fi + BLE', more: pen => { regulator(pen, 104, 49.5, '3V3'); bits(pen, ['r', 76, 30], ['r', 76, 36], ['c', 90, 30], ['c', 90, 36], ['C', 112, 32], ['C', 118, 32], ['R', 92, 78], ['R', 98, 78], ['C', 112, 78], ['t', 76, 78], ['C', 24, 30], ['C', 24, 80], ['R', 66, 44]); } });
        rainbow(pen, 82, 55, s?.rgb); pen.small(70, 66, '#ff4b3e', s ? .8 : 0);
    },
    'esp32-c3-mini'(pen, d, p, s) {
        pen.still(d.type, d, pen => { module(pen, d, '#1d2026', 3); usb(pen, -7, 27, 25, 26, 'C'); pen.pads(d.pins);
        for (const { name, x, y } of d.pins) { const text = { 20: 'RX', 21: 'TX' }[name] ?? name.replace(/\.\d$/, ''); pen.text(text, x, y < 40 ? 18 : 62.5, text.length > 2 ? 3.7 : 4.6, '#f4f5f7', { weight: 600 }); }
        // The chip stands at an angle, the antenna is a small red brick at the edge.
        pen.c.save(); pen.c.translate(50, 40); pen.c.rotate(Math.PI / 4); chip(pen, -8.5, -8.5, 17, 17, 'C3', { legs: 'trbl', pitch: 2, long: 1.2, size: 5, turn: -45 }); pen.c.restore();
        pen.shadow(74, 28, 9, 24, 1); pen.box(74, 28, 9, 24, 1, pen.fade(74, 0, 83, 0, '#e2584a', '#a52d22'), '#5d1610', .6); pen.box(74, 28, 9, 3, .5, '#d9dde3'); pen.box(74, 49, 9, 3, .5, '#d9dde3'); quartz(pen, 64, 47, 7, 9);
        bits(pen, ['c', 66, 28], ['c', 66, 33], ['r', 37, 28], ['r', 37, 52], ['r', 62, 24]); pen.text('BOOT', 26.5, 35, 3.2, '#dfe3ea', { weight: 600 }); pen.text('RST', 26.5, 45.5, 3.2, '#dfe3ea', { weight: 600 }); });
        tact(pen, 21.5, 24, 10, 8, s?.isBoot); tact(pen, 21.5, 48.5, 10, 8, s?.isHeld);
        pen.small(50, 25, '#4b8dff', s?.led ?? 0); pen.small(50, 55.5, '#ff4b3e', s ? .8 : 0); if (s?.isStopped) pen.box(0, 0, d.width, d.height, 3, null, STOPPED, 2);
    },
    'pico-2'(pen, d, p, s) {
        pen.still(d.type, d, pen => { module(pen, d, '#0b7a45', 4);
        for (const [x, y] of [[7, 26.5], [7, 63.5], [203, 26.5], [203, 63.5]]) hole(pen, x, y, 2.6);
        usb(pen, -9, 33.5, 29, 23, 'micro'); pen.pads(d.pins); const silk = '#eafff3';
        for (const { name, x, y } of d.pins) { const text = { '3V3_EN': '3V3E', ADC_VREF: 'VREF' }[name] ?? name.replace(/\.\d$/, ''); pen.text(text, x, y < 45 ? 18.5 : 71.5, text.length > 3 ? 3.3 : text.length > 2 ? 3.7 : 4.8, silk, { weight: 600 }); }
        // The converter of the supply with its coil, the flash memory, the chip, the clock and the three pads of the debugger.
        coil(pen, 62, 25, 12); chip(pen, 46, 26, 10, 10, '', { legs: 'tb', pitch: 2.5, long: 1.6 }); chip(pen, 72, 48, 16, 13, '4 MB', { legs: 'lr', pitch: 3.2, long: 2, size: 4 });
        chip(pen, 101, 30, 30, 30, 'RP2350', { legs: 'trbl', pitch: 2.2, long: 1.6, size: 6.2 }); quartz(pen, 141, 50, 12, 9, '12'); pen.text('Pico 2', 166, 39, 10.5, silk, { weight: 800 }); pen.text('2 × Cortex-M33', 166, 48, 4, silk);
        pen.pads([0, 1, 2].map(i => ({ x: 192, y: 35 + i * 10 }))); pen.text('DEBUG', 192, 61.5, 3.4, silk, { weight: 600 }); pen.text('BOOTSEL', 48, 61.5, 3.6, silk, { weight: 600 }); pen.text('LED', 32, 33, 3.4, silk, { weight: 600 });
        bits(pen, ['C', 81, 27], ['C', 81, 36], ['c', 92, 27], ['c', 92, 33], ['r', 66, 43], ['r', 72, 43], ['c', 95, 62], ['c', 137, 27], ['c', 137, 33], ['r', 137, 39], ['R', 66, 58], ['c', 137, 63], ['r', 146, 27]); });
        tact(pen, 40, 42, 16, 14, s?.isBoot, '#f0f1f4'); pen.small(32, 27, '#8dff6e', s?.led ?? 0); if (s?.isStopped) pen.box(0, 0, d.width, d.height, 4, null, STOPPED, 2);
    },
    'esp32-wroom-38'(pen, d, p, s) {
        espressif(pen, d, s, { board: '#22252b', name: 'ESP-WROOM-32', x: 132, names: { 1: 'TX', 3: 'RX', 36: 'VP', 39: 'VN', EN: 'EN', 9: 'D2', 10: 'D3', 11: 'CMD', 6: 'CLK', 7: 'D0', 8: 'D1' }, more: pen => { regulator(pen, 106, 49.5, '1117'); brick(pen, 104, 74); bits(pen, ['r', 74, 31], ['r', 74, 37], ['t', 90, 34], ['t', 90, 78], ['r', 74, 74], ['c', 74, 80], ['C', 108, 34], ['C', 116, 34], ['R', 124, 34], ['C', 24, 30], ['C', 24, 80], ['R', 96, 54], ['R', 124, 76]); } });
        pen.small(84, 55, '#ff4b3e', s ? .8 : 0);
    },
    'esp32-cam'(pen, d, p, s) {
        pen.still(d.type, d, pen => { module(pen, d, '#1d2026'); pen.pads(d.pins); for (const { name, x, y } of d.pins) pen.text(name.replace(/\.\d$/, '').replace(/^3$/, 'RX').replace(/^1$/, 'TX'), x, y < 55 ? 19 : 91, 4.4, '#f4f5f7', { weight: 600 });
        const antenna = 'M5 14V96M5 18H14V28H5M5 38H14V48H5M5 62H14V72H5M5 82H14V92H5'; pen.path(antenna, null, '#8a6d22', 2.4); pen.path(antenna, null, GOLD, 1.5); lid(pen, 46, 27, 50, 56, [['ESP32-CAM', .38, 7, 700], ['Wi-Fi + BT', .56, 4.6], ['OV2640', .72, 4.6]]);
        // The camera in its socket with the flat cable.
        pen.box(134, 42, 8, 26, 1, pen.fade(134, 0, 142, 0, '#e58f2e', '#a85f14'), '#6b3f0a', .5); pen.shadow(102, 34, 33, 42, 2, 2); pen.box(102, 34, 33, 42, 2, pen.fade(102, 34, 135, 76, '#4a4d55', '#1d1f23'), '#050506', .8); round(pen, 118.5, 55, 13.4, '#26282d', '#050506'); pen.dot(118.5, 55, 9.6, '#0b0c0e', '#565b66', 1); pen.dot(118.5, 55, 6.6, pen.ball(118.5, 55, 6.6, '#6f8fd8', '#26346b', '#0b1024')); pen.dot(116, 52, 1.7, '#dcebff');
        pen.box(19, 47, 14, 14, 1.5, '#f0eddc', '#8a8568', .7); pen.dot(26, 54, 4.8, pen.ball(26, 54, 4.8, '#fffbe0', '#f3df7a', '#d4b53a')); bits(pen, ['r', 26, 32], ['c', 26, 38], ['R', 38, 34], ['R', 38, 46], ['C', 38, 60], ['C', 38, 74], ['r', 147, 30], ['r', 147, 36], ['t', 149, 82]); pen.text('RST', 150, 71, 4.4, '#dfe3ea'); });
        pen.glow(26, 54, 46, '#fff6d0', s?.led ?? 0); pen.small(26, 76, '#ff4b3e', s ? .8 : 0); tact(pen, 144, 47, 12, 16, s?.isHeld); if (s?.isStopped) pen.box(0, 0, d.width, d.height, 4, null, STOPPED, 2);
    },
};
