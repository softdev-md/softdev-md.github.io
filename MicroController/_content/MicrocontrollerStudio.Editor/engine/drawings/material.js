// What the parts are made of: boards with copper, chips, connectors, metal and plastic. Everything is drawn here; there are no pictures in files.
import { colors } from '../theme.js';
import { GOLD, METAL, MONO, mix } from './pen.js';

export const paler = (color, share) => mix(color, '#ffffff', share), darker = (color, share) => mix(color, '#000000', share);

/** Numbers that look random and are the same in every frame. */
const dice = seed => () => { seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

const TRACKS = new WeakMap();
/** The copper of a board: a line from every pin to the middle and some long lines, each with a hole at its end. */
function tracksOf(d) {
    let found = TRACKS.get(d); if (found) return found;
    const next = dice(d.type.length * 977 + d.width * 31 + d.height), { width: w, height: h } = d, edge = d.type === 'arduino-uno' ? 16 : 5, inside = (value, most) => +Math.max(edge, Math.min(most - edge, value)).toFixed(1), vias = []; let path = '';
    const run = points => { points = points.map(([x, y]) => [inside(x, w), inside(y, h)]); path += points.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(''); vias.push(points.at(-1)); };
    for (const { x, y } of d.pins.slice(0, 60)) {
        const near = Math.min(x, w - x, y, h - y), [ix, iy] = near === y ? [0, 1] : near === h - y ? [0, -1] : near === x ? [1, 0] : [-1, 0], first = 8 + next() * 12, aside = (next() - .5) * 28, far = next() * Math.min(w, h) * .3, deep = first + Math.abs(aside);
        run([[x, y], [x + ix * first, y + iy * first], [x + ix * deep + iy * aside, y + iy * deep + ix * aside], [x + ix * (deep + far) + iy * aside, y + iy * (deep + far) + ix * aside]]);
    }
    for (let i = 0, count = Math.round(w * h / 1600); i < count; i++) { const x = next() * w, y = h * (.2 + next() * .6), long = 14 + next() * 40, step = (next() - .5) * 16; run([[x, y], [x + long, y], [x + long + Math.abs(step), y + step], [x + long * 1.6, y + step]]); vias.push([inside(x, w), inside(y, h)]); }
    TRACKS.set(d, found = { path, vias }); return found;
}

/** A printed board: fibreglass under lacquer, with copper that shows through. @param shape The outline when the board is not a rectangle. */
export function module(pen, d, color, radius = 3, shape = null) {
    const { width: w, height: h } = d; if (!shape) pen.shadow(0, 0, w, h, radius, 3);
    const fill = pen.fade(0, 0, w * .25, h, paler(color, .1), color, darker(color, .16)); if (shape) pen.path(shape, fill, darker(color, .45), 1.2); else pen.box(0, 0, w, h, radius, fill, darker(color, .45), 1);
    if (!pen.isFine) return;
    const { path, vias } = tracksOf(d), copper = paler(color, .16); pen.path(path, null, copper, .8); for (const [x, y] of vias) { pen.dot(x, y, 1.3, copper); pen.dot(x, y, .5, darker(color, .5)); }
    if (!shape) pen.box(.9, .9, w - 1.8, h - 1.8, Math.max(0, radius - .9), null, '#ffffff2e', .6);
}
/** A hole for a screw with a ring of copper. */
export function hole(pen, x, y, radius = 3.4) { pen.dot(x, y, radius + 1.7, pen.ball(x, y, radius + 1.7, '#fbf6e4', '#d8cfae', '#a89a6c'), '#00000040', .5); pen.dot(x, y, radius, colors.stage, '#0007', .7); }
export const holes = (pen, d, inset = 7, radius = 2.8) => { for (const x of [inset, d.width - inset]) for (const y of [inset, d.height - inset]) hole(pen, x, y, radius); };

/** Small parts on a board: 'r' a resistor, 'c' a capacitor, 't' a transistor, 'd' a diode; a capital letter stands upright. */
export function bits(pen, ...list) {
    if (!pen.isFine) return; const { c } = pen, fill = (color, x, y, w, h) => { c.fillStyle = color; c.fillRect(x, y, w, h); };
    for (const [kind, x, y] of list) {
        const isUp = kind < 'a', name = kind.toLowerCase(), put = (color, dx, dy, w, h) => isUp ? fill(color, x + dy, y + dx, h, w) : fill(color, x + dx, y + dy, w, h);
        if (name === 't') { for (const at of [-2.6, 1.2]) put('#d9dde3', at, 1.8, 1.5, 2.4); put('#d9dde3', -.7, -4.2, 1.5, 2.4); put('#17181b', -3.6, -2.2, 7.2, 4.4); put('#3b3e45', -3.6, -2.2, 7.2, .7); continue; }
        if (name === 'd') { put('#d9dde3', -5.4, -1.3, 10.8, 2.6); put('#1b1c20', -4, -2.3, 8, 4.6); put('#c9ced6', 1.8, -2.3, 1.1, 4.6); continue; }
        put('#00000033', -3.6, -1.1, 7.8, 4); put('#dfe3e8', -3.8, -1.9, 7.6, 3.8); put(name === 'r' ? '#1b1c20' : '#b38a5c', -2.2, -1.9, 4.4, 3.8); put(name === 'r' ? '#45484f' : '#d1ab7e', -2.2, -1.9, 4.4, .9);
    }
}

/** A chip: its legs go out at the sides that are named with the letters t, r, b, l. */
export function chip(pen, x, y, w, h, name = '', { legs = 'lr', pitch = 4, size = 5.5, second = '', long = 2.6, turn = 0, color = '#a9afb9' } = {}) {
    pen.shadow(x, y, w, h, 1, 1.2); const { c } = pen, half = pitch * .5;
    for (const side of legs) { const isAcross = side === 't' || side === 'b', length = isAcross ? w : h, count = Math.floor((length - 1) / pitch), from = (length - (count - 1) * pitch) / 2; c.fillStyle = side === 't' || side === 'l' ? '#e3e6eb' : '#b9bec8'; for (let i = 0; i < count; i++) { const at = from + i * pitch - half / 2; if (isAcross) c.fillRect(x + at, side === 't' ? y - long : y + h, half, long); else c.fillRect(side === 'l' ? x - long : x + w, y + at, long, half); } }
    pen.box(x, y, w, h, .9, pen.fade(x, y, x + w * .4, y + h, '#3a3c42', '#232529', '#15161a'), '#060607', .6); if (pen.isFine) { pen.path(`M${x + 1} ${y + 1}H${x + w - 1}`, null, '#ffffff2e', .6); pen.dot(x + Math.min(3, w * .2), y + h - Math.min(3, h * .2), Math.min(1.2, w * .08), '#0a0b0c', '#4a4d55', .3); }
    const middle = [x + w / 2, y + h / 2], shift = second ? size * .6 : 0; if (name) pen.text(name, middle[0] + (turn ? shift : 0), middle[1] - (turn ? 0 : shift), size, color, { font: MONO, turn }); if (second) pen.text(second, middle[0] - (turn ? shift : 0), middle[1] + (turn ? 0 : shift), size * .8, '#7f858f', { font: MONO, turn });
}
/** A chip in a body with two rows of legs that go through the board; the legs stand where the pins are. */
export function dip(pen, x, y, w, h, legs, name, size = 7) {
    for (const leg of legs) { const isTop = leg < 0, at = Math.abs(leg); pen.box(at - 2.3, isTop ? y - 4 : y + h - 2, 4.6, 6, .6, isTop ? '#eceff3' : '#b4bac4', '#5b616c', .4); }
    pen.shadow(x, y, w, h, 1.5, 2); pen.box(x, y, w, h, 1.5, pen.fade(0, y, 0, y + h, '#45484f', [.12, '#2c2e33'], [.85, '#1b1c20'], '#0e0f11'), '#050506', .8); if (pen.isFine) pen.path(`M${x + 1.5} ${y + 1.4}H${x + w - 1.5}`, null, '#ffffff33', .7);
    pen.path(`M${x} ${y + h / 2 - 3.6}A3.6 3.6 0 0 1 ${x} ${y + h / 2 + 3.6}Z`, '#08090a', '#3b3e45', .5); if (name) pen.text(name, x + w / 2 + 2, y + h / 2, size, '#b9bfc9', { font: MONO });
}

/** Polished metal: bright and dark bands from edge to edge. */
export const sheen = (pen, x, y, w, h, isAcross = false) => pen.fade(x, y, isAcross ? x + w : x, isAcross ? y : y + h, '#f6f8fa', [.18, '#cdd2da'], [.45, '#e9ecf0'], [.75, '#b0b6c0'], '#8a909b');
export function metal(pen, x, y, w, h, radius = 1.5, isAcross = false) { pen.shadow(x, y, w, h, radius); pen.box(x, y, w, h, radius, sheen(pen, x, y, w, h, isAcross), '#767c87', .8); }
/** A body of plastic with light on its upper edge. */
export function plastic(pen, x, y, w, h, radius, color, line = darker(color, .5)) {
    const r = Math.max(...[].concat(radius)); pen.shadow(x, y, w, h, r, 2.4); pen.box(x, y, w, h, radius, pen.fade(x, y, x + w * .2, y + h, paler(color, .2), [.25, paler(color, .05)], [.7, color], darker(color, .22)), line, 1);
    if (pen.isFine) pen.path(`M${x + r + 1} ${y + 1.3}H${x + w - r - 1}`, null, '#ffffff59', .8);
}
/** A round thing of plastic or metal in the light. */
export const round = (pen, x, y, radius, color, line = darker(color, .5), width = 1) => pen.dot(x, y, radius, pen.ball(x, y, radius, paler(color, .42), [.45, color], darker(color, .32)), line, width);
/** The head of a screw. */
export function screw(pen, x, y, radius, turn = 25, isCross = false) { pen.dot(x, y, radius, pen.ball(x, y, radius, '#ffffff', '#c3c9d2', '#878d98'), '#4d535d', .7); pen.c.save(); pen.c.translate(x, y); pen.c.rotate(turn * Math.PI / 180); pen.path(`M${-radius * .7} 0H${radius * .7}${isCross ? `M0 ${-radius * .7}V${radius * .7}` : ''}`, null, '#3d424b', radius * .32); pen.c.restore(); }

/** Terminals with screws along an edge. @param pins Where the screws are. @param side The side where the wires go in: l, r, t or b. */
export function screws(pen, x, y, w, h, pins, side, color = '#2f9e57') {
    const isSide = side === 'l' || side === 'r', { c } = pen; plastic(pen, x, y, w, h, 1.4, color);
    pins.forEach((pin, i) => {
        const cx = isSide ? x + w / 2 + (side === 'l' ? 1.5 : -1.5) : pin.x, cy = isSide ? pin.y : y + h / 2 + (side === 't' ? 1.5 : -1.5);
        pen.dot(cx, cy, 5.4, darker(color, .42)); screw(pen, cx, cy, 4.3, 20 + i * 50); const inner = darker(color, .68);
        if (side === 'l') pen.box(x, cy - 3.4, 2.6, 6.8, .5, inner); else if (side === 'r') pen.box(x + w - 2.6, cy - 3.4, 2.6, 6.8, .5, inner); else pen.box(cx - 3.4, side === 't' ? y : y + h - 2.6, 6.8, 2.6, .5, inner);
        const last = pins[i - 1]; if (last) { c.strokeStyle = darker(color, .4); c.lineWidth = .8; c.beginPath(); if (isSide) { const at = (last.y + pin.y) / 2; c.moveTo(x, at); c.lineTo(x + w, at); } else { const at = (last.x + pin.x) / 2; c.moveTo(at, y); c.lineTo(at, y + h); } c.stroke(); }
    });
}
/** Gold pins in black plastic that stand on a board. */
export function spikes(pen, pins) { for (const { x, y } of pins) { pen.box(x - 4.6, y - 4.6, 9.2, 9.2, 1.4, pen.fade(x, y - 5, x, y + 5, '#3a3d44', '#131417'), '#060607', .5); pen.box(x - 1.8, y - 1.8, 3.6, 3.6, .5, pen.fade(x - 2, y - 2, x + 2, y + 2, '#fff3c4', GOLD, '#96731f'), '#5c4710', .4); } }
/** A white connector with pins for a plug. */
export function jst(pen, x, y, w, h, pins, isSide) { pen.shadow(x, y, w, h, 1.5); pen.box(x, y, w, h, 1.5, pen.fade(x, y, x + w * .3, y + h, '#ffffff', '#eceae2', '#cfccc0'), '#9a978b', .8); pen.box(x + 2, y + 2, w - 4, h - 4, 1, '#d9d6ca', '#aeab9f', .5); for (const pin of pins) { const px = isSide ? x + w / 2 : pin.x, py = isSide ? pin.y : y + h / 2; pen.box(isSide ? px - 3.4 : px - 1.3, isSide ? py - 1.3 : py - 3.4, isSide ? 6.8 : 2.6, isSide ? 2.6 : 6.8, .4, GOLD, '#8a6d22', .4); } }

/** A capacitor in an aluminium can, from above. */
export function can(pen, x, y, radius, name = '') { pen.shadow(x - radius, y - radius, radius * 2, radius * 2, radius, 2); pen.box(x - radius - .8, y - radius - .8, radius * 2 + 1.6, radius * 2 + 1.6, 1.6, '#17181b', '#000', .5); pen.dot(x, y, radius, pen.ball(x, y, radius, '#ffffff', '#d3d8df', '#9299a4'), '#6e747e', .7); pen.c.save(); pen.c.beginPath(); pen.c.arc(x, y, radius - .6, Math.PI * .7, Math.PI * 1.3); pen.c.closePath(); pen.c.fillStyle = '#2b2d33'; pen.c.fill(); pen.c.restore(); if (name) pen.text(name, x + radius * .15, y, radius * .55, '#33363d', { weight: 700 }); }
/** A capacitor of tantalum: a yellow brick with a band. */
export function brick(pen, x, y, w = 13, h = 8) { pen.box(x - 1.6, y + h * .2, w + 3.2, h * .6, .4, '#d9dde3'); pen.shadow(x, y, w, h, .8, 1); pen.box(x, y, w, h, .8, pen.fade(x, y, x, y + h, '#f4bd55', '#d99528', '#a86a12'), '#7a4b0a', .6); pen.box(x + 1.2, y, 2.4, h, 0, '#6b3f0a'); }
/** A coil in a black body. */
export function coil(pen, x, y, size, name = '') { pen.shadow(x, y, size, size, 2); pen.box(x, y, size, size, size * .16, pen.fade(x, y, x + size, y + size, '#4a4d55', '#2a2c31', '#17181b'), '#08090a', .8); const r = size * .38, at = x + size / 2, down = y + size / 2; pen.dot(at, down, r, pen.ball(at, down, r, '#5b5f69', '#2e3036', '#1a1b1f'), '#0b0c0e', .8); if (name) pen.text(name, at, down, size * .24, '#d3d8df', { weight: 700 }); }
/** A quartz in a metal can. */
export function quartz(pen, x, y, w, h, name = '') { metal(pen, x, y, w, h, Math.min(w, h) / 2); pen.box(x + 2, y + 2, w - 4, h - 4, Math.min(w, h) / 2 - 2, null, '#8a909b88', .6); if (name) pen.text(name, x + w / 2, y + h / 2, h * .42, '#555b64', { font: MONO }); }
/** A voltage regulator with a wide leg on one side. */
export function regulator(pen, x, y, name = '') { pen.box(x + 3, y - 4.5, 10, 6, .5, '#d9dde3', '#7d838e', .4); for (let i = 0; i < 3; i++) pen.box(x + 1.4 + i * 5.2, y + 9.5, 2.8, 4.5, .3, '#c4c9d2'); pen.shadow(x, y, 16, 10, .8, 1); pen.box(x, y, 16, 10, .8, pen.fade(x, y, x, y + 10, '#3f4248', '#1a1b1f'), '#060607', .5); if (name) pen.text(name, x + 8, y + 5.2, 3.4, '#a9afb9', { font: MONO }); }

/** The socket of a cable at the left edge: 'B' the square one, 'mini', 'micro', 'C'. */
export function usb(pen, x, y, w, h, kind) {
    metal(pen, x, y, w, h, kind === 'C' ? 4 : 1.6); if (!pen.isFine) return;
    if (kind === 'B') { pen.box(x, y, 5, h, [1.6, 0, 0, 1.6], '#9aa0ab', '#767c87', .6); for (const at of [.24, .62]) pen.box(x + 12, y + h * at, w * .36, h * .14, 1, '#868c97', '#6e747e', .5); pen.path(`M${x + w - 8} ${y + 1}V${y + h - 1}`, null, '#8a909b', .8); return; }
    pen.path(`M${x + 3.4} ${y + 1}V${y + h - 1}`, null, '#8a909b', .7); for (const at of [.24, .6]) pen.box(x + w * .4, y + h * at, w * .3, h * .15, .6, '#8a909b', '#737984', .4);
    for (const at of [y - 2.4, y + h - .6]) pen.box(x + w * .5, at, w * .28, 3, .4, '#d9dde3', '#8a909b', .4);
}
/** A little button of a board in its metal frame. */
export function tact(pen, x, y, w, h, isDown, color = '#2b2e34') { for (const dx of [1.5, w - 4.5]) for (const at of [y - 1.8, y + h - .4]) pen.box(x + dx, at, 3, 2.2, .3, '#c4c9d2'); metal(pen, x, y, w, h, 1.2); const r = Math.min(w, h) * .32; pen.dot(x + w / 2, y + h / 2 + .5, r + .8, '#0005'); round(pen, x + w / 2, y + h / 2 + (isDown ? .4 : 0), isDown ? r * .85 : r, color, darker(color, .6), .6); }
/** The metal lid over the radio of a module, with letters in it. */
export function lid(pen, x, y, w, h, lines) { pen.shadow(x, y, w, h, 1.5); pen.box(x, y, w, h, 1.5, pen.fade(x, y, x + w, y + h, '#eef0f3', [.3, '#c9ced6'], [.55, '#dde1e6'], '#a3a9b4'), '#757b86', .8); pen.box(x + 2, y + 2, w - 4, h - 4, 1, null, '#ffffff99', .6); pen.box(x + 2.6, y + 2.6, w - 5.2, h - 5.2, 1, null, '#8a909b66', .5); lines.forEach(([text, at, size, weight = 600]) => pen.text(text, x + w / 2, y + h * at, size, '#4b515b', { weight })); }

/** A seven-segment digit. @param bits The segments a to g, from the lowest bit. */
const SEGMENTS = ['M.18 .04H.82L.7 .13H.3Z', 'M.88 .07V.47L.74 .42V.17Z', 'M.88 .53V.93L.74 .83V.58Z', 'M.3 .87H.7L.82 .96H.18Z', 'M.12 .53V.93L.26 .83V.58Z', 'M.12 .07V.47L.26 .42V.17Z', 'M.2 .5L.28 .45H.72L.8 .5L.72 .55H.28Z'];
const SIGNS = { 0: 63, 1: 6, 2: 91, 3: 79, 4: 102, 5: 109, 6: 125, 7: 7, 8: 127, 9: 111, '-': 64, ' ': 0 };
export function digit(pen, x, y, w, h, lit, on, off) { const { c } = pen; c.save(); c.translate(x, y); c.transform(w, 0, -h * .08, h, h * .08, 0); SEGMENTS.forEach((segment, i) => { const color = lit >> i & 1 ? on : off; if (color) pen.path(segment, color); }); c.restore(); }
/** A number in glowing digits that ends at the right edge. */
export function readout(pen, right, y, h, text, color, off = mix('#101214', color, .1)) {
    const w = h * .56, signs = []; for (const sign of String(text)) if (sign === '.' && signs.length) signs.at(-1)[1] = true; else signs.push([sign, false]);
    signs.reverse().forEach(([sign, hasPoint], i) => { const x = right - (i + 1) * w * 1.22; digit(pen, x, y, w, h, SIGNS[sign] ?? 0, color, off); if (hasPoint) pen.dot(x + w * 1.06, y + h * .95, h * .06, color); });
}

/** A round handle with a mark; the share of its turn is 0 to 1. */
export function knob(pen, x, y, radius, share, color = '#33373e') {
    const angle = (share * 270 - 135) * Math.PI / 180, { c } = pen; pen.dot(x + 1, y + 2, radius + .8, '#00000038'); pen.dot(x, y, radius, pen.ball(x, y, radius, paler(color, .25), color, darker(color, .5)), '#0b0c0e', 1);
    if (pen.isFine) { c.save(); c.translate(x, y); c.rotate(angle); c.beginPath(); for (let i = 0; i < 24; i++) { const at = i * Math.PI / 12; c.moveTo(Math.cos(at) * (radius - 2.2), Math.sin(at) * (radius - 2.2)); c.lineTo(Math.cos(at) * (radius - .6), Math.sin(at) * (radius - .6)); } c.strokeStyle = '#00000066'; c.lineWidth = .9; c.stroke(); c.restore(); }
    pen.dot(x, y, radius * .7, pen.fade(x - radius * .6, y - radius * .6, x + radius * .6, y + radius * .6, paler(color, .38), paler(color, .08), darker(color, .25)), '#00000066', .6);
    pen.path(`M${x + Math.sin(angle) * radius * .35} ${y - Math.cos(angle) * radius * .35}L${x + Math.sin(angle) * (radius - 1.8)} ${y - Math.cos(angle) * (radius - 1.8)}`, null, '#ffffff', Math.max(1.6, radius * .13));
}
/** Marks around a handle. */
export function scale(pen, x, y, radius, color, count = 11) { if (!pen.isFine) return; let path = ''; for (let i = 0; i < count; i++) { const at = (i / (count - 1) * 270 - 135) * Math.PI / 180, long = i % 5 ? 2 : 3.4; path += `M${(x + Math.sin(at) * radius).toFixed(2)} ${(y - Math.cos(at) * radius).toFixed(2)}L${(x + Math.sin(at) * (radius + long)).toFixed(2)} ${(y - Math.cos(at) * (radius + long)).toFixed(2)}`; } pen.path(path, null, color, .8); }

/** The shaft of a motor with a mark that shows its angle. */
export function shaft(pen, x, y, radius, state, color) { pen.dot(x + .8, y + 1.4, radius + .6, '#00000038'); pen.dot(x, y, radius, pen.fade(x - radius, y - radius, x + radius, y + radius, '#ffffff', '#c9ced6', '#eef0f3', '#9299a4'), '#767c87', 1); pen.c.save(); pen.c.translate(x, y); pen.c.rotate((state?.turn ?? 0) * Math.PI * 2); pen.path(`M0 0V${4 - radius}`, null, color, 3.2); pen.dot(0, 0, radius * .3, state?.isHeld ? '#3d424b' : '#8a909b', '#5b626c', .6); pen.c.restore(); }

/** A wheel with a tyre that turns. */
export function wheel(pen, x, y, radius, state) {
    const { c } = pen; pen.dot(x + 1.5, y + 2.5, radius + .6, '#00000040'); pen.dot(x, y, radius, pen.ball(x, y, radius, '#4a4d55', '#26282d', '#111215'), '#050506', 1.2);
    c.save(); c.translate(x, y); c.rotate((state?.turn ?? 0) * Math.PI * 2); c.beginPath(); for (let i = 0; i < 28; i++) { const at = i * Math.PI / 14; c.moveTo(Math.cos(at) * (radius - 3.4), Math.sin(at) * (radius - 3.4)); c.lineTo(Math.cos(at + .05) * (radius - .6), Math.sin(at + .05) * (radius - .6)); } c.strokeStyle = '#08090a'; c.lineWidth = 1.4; c.stroke();
    pen.dot(0, 0, radius - 6, pen.ball(0, 0, radius - 6, '#ffe08a', '#edbf3c', '#b98a18'), '#7d5d10', 1); for (let i = 0; i < 5; i++) { c.rotate(Math.PI * 2 / 5); pen.box(-4, -radius + 9, 8, radius - 16, 3.4, i ? '#1b1c20' : '#fff6d8', '#8f6f18', .6); } c.restore();
    round(pen, x, y, 6, '#e3e6eb', '#767c87'); pen.dot(x, y, 2, '#5b626c');
}

export const twoLegs = pen => { for (const path of ['M12 30L10 38V50', 'M28 30L30 38V50']) leg(pen, path); };
/** A wire leg of a part with light on it. */
export function leg(pen, path, width = 2, color = METAL) { pen.path(path, null, darker(color, .35), width + .6); pen.path(path, null, color, width); if (pen.isFine) pen.path(path, null, '#ffffff8c', width * .3); }
/** A wire in rubber. */
export function cable(pen, path, color, width = 3) { pen.path(path, null, darker(color, .5), width + .8); pen.path(path, null, color, width); if (pen.isFine) pen.path(path, null, '#ffffff4d', width * .3); }

/** A light-emitting diode from the side. */
export function lamp(pen, x, y, radius, color, light, off = color) {
    const at = light ** .7, dark = mix(off, '#000000', off === color ? .45 : .2), body = pen.c.createRadialGradient(x - radius * .3, y - radius * .4, radius * .1, x, y + radius * .1, radius * 1.35);
    body.addColorStop(0, mix(mix(off, '#ffffff', .45), '#ffffff', at)); body.addColorStop(.5, mix(mix(off, '#000000', off === color ? .12 : .04), mix(color, '#ffffff', .35), at)); body.addColorStop(1, mix(dark, color, at)); const shape = `M${x - radius} ${y + 11}V${y}A${radius} ${radius} 0 0 1 ${x + radius} ${y}V${y + 11}Z`;
    pen.path(shape, body, mix(dark, color, at * .6), 1); pen.path(`M${x - radius * .5} ${y + 11}V${y + 3}H${x - radius * .05}L${x + radius * .1} ${y + 6}M${x + radius * .5} ${y + 11}V${y + 1}H${x + radius * .2}`, null, mix(dark, '#ffffff', at * .5) + '99', 1.6);
    pen.path(`M${x - radius * .62} ${y + 5}V${y}A${radius * .62} ${radius * .62} 0 0 1 ${x - radius * .15} ${y - radius * .6}`, null, '#ffffffb0', radius * .16); pen.glow(x, y, radius * 4.6, color, at * .85);
}
