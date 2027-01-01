// The drawing of the board with a PCA9685: a header of the bus, a terminal of the servo supply, and sixteen rows of three pins.
import { BLACK, MONO, module } from './pen.js';

const INK = '#dbe6ff', ROWS = { PWM: '#e8b923', 'V+': '#d8342b', GND: '#26282d' };

export const servoDrivers = {
    pca9685(pen, d, p, s) {
        module(pen, d, '#1f4fa0');
        const bus = d.pins.filter(pin => pin.x === 0), supply = d.pins.filter(pin => pin.y === 0), rows = d.pins.filter(pin => pin.x && pin.y);
        pen.header(bus.map(pin => ({ ...pin, x: 5 }))); for (const { name, y } of bus) pen.text(name, 13, y, 4.6, INK, { align: 'left' });
        pen.box(supply[0].x - 10, 0, 40, 18, 1.5, '#2f9e57', '#1a5c32'); for (const { name, x } of supply) { pen.dot(x, 8, 4.2, '#c9ced6', '#5b626c'); pen.text(name.replace('.T', ''), x, 24, 5, INK, { weight: 700 }); }
        pen.box(100, 34, 44, 18, 1, BLACK, '#000'); pen.text('PCA9685', 122, 43, 6, '#9aa1ab', { font: MONO }); pen.text(p.address, 172, 43, 6, INK, { font: MONO }); pen.small(64, 43, '#ff5247', s?.isPowered ? .9 : 0);
        for (const { name, x, y } of rows) { const kind = name.replace(/[.]?\d+$/, ''); pen.box(x - 4.4, y - 4.4, 8.8, 8.8, 1, ROWS[kind], '#000', .5); pen.box(x - 1.6, y - 1.6, 3.2, 3.2, .4, '#d9b65a'); if (kind === 'PWM') pen.text(name.slice(3), x, y - 10, 4.8, INK); }
    },
};
