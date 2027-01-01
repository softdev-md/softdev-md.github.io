// The pen of the drawings: the canvas with short names, and the shapes that many parts share.
import { colors } from '../theme.js';
import { quantity } from '../units.js';

export const LIGHTS = { red: '#ff4b3e', orange: '#ff9326', yellow: '#ffe04a', green: '#42e66c', blue: '#4b8dff', white: '#f4f7ff' };
export const FONT = 'Inter, "Segoe UI", sans-serif', MONO = '"JetBrains Mono", Consolas, monospace', METAL = '#c9ced6', GOLD = '#d9b65a', BLACK = '#1d1f23';

const PATHS = new Map();
/** A path by its text; a picture in SVG takes the text itself. The same shapes are drawn in every frame, so they are kept. */
export function outline(text) { let path = PATHS.get(text); if (!path) { if (PATHS.size > 3000) PATHS.clear(); path = new Path2D(text); path.text = text; PATHS.set(text, path); } return path; }

const HOLES = new WeakMap();
/** The holes of a breadboard: they are many and always the same, so they are one path. */
export function holesOf(d) { let path = HOLES.get(d); if (!path) HOLES.set(d, path = outline(d.pins.map(({ x, y }) => `M${x - 1.2} ${y - 2.2}h2.4a1 1 0 0 1 1 1v2.4a1 1 0 0 1-1 1h-2.4a1 1 0 0 1-1-1v-2.4a1 1 0 0 1 1-1z`).join(''))); return path; }

const PICTURES = new Map(), MOST = 24e6;
let taken = 0;
const drop = key => { taken -= PICTURES.get(key)?.size ?? 0; PICTURES.delete(key); };
// A picture with words in a font that has not been loaded yet would stay as it is.
globalThis.document?.fonts?.addEventListener('loadingdone', () => { PICTURES.clear(); taken = 0; });

/** The canvas with short names for what the drawings do all the time. */
export class Pen {
    /** How many points of the screen are in one point of the drawing: what is too small to see is not drawn. */
    constructor(context) { this.c = context; const { a, b } = context.getTransform(); this.scale = Math.round(Math.hypot(a, b) * 1e4) / 1e4; this.isFine = this.scale > .55; }
    box(x, y, w, h, radius, fill, stroke, line = 1) { const { c } = this; c.beginPath(); c.roundRect(x, y, w, h, radius); if (fill) { c.fillStyle = fill; c.fill(); } if (stroke) { c.strokeStyle = stroke; c.lineWidth = line; c.stroke(); } }
    dot(x, y, radius, fill, stroke, line = 1) { const { c } = this; c.beginPath(); c.arc(x, y, radius, 0, Math.PI * 2); if (fill) { c.fillStyle = fill; c.fill(); } if (stroke) { c.strokeStyle = stroke; c.lineWidth = line; c.stroke(); } }
    path(d, fill, stroke, line = 1) { const { c } = this, path = outline(d); if (fill) { c.fillStyle = fill; c.fill(path); } if (stroke) { c.strokeStyle = stroke; c.lineWidth = line; c.lineCap = c.lineJoin = 'round'; c.stroke(path); } }
    text(text, x, y, size = 7, color = '#fff', { align = 'center', weight = 500, font = FONT, turn = 0 } = {}) {
        if (size * this.scale < 1.5) return;
        const { c } = this; c.save(); c.translate(x, y); if (turn) c.rotate(turn * Math.PI / 180);
        c.font = `${weight} ${size}px ${font}`; c.textAlign = align; c.textBaseline = 'middle'; c.fillStyle = color; c.fillText(text, 0, 0); c.restore();
    }
    /** A colour that goes over into others from one point to another: colours at even steps, or pairs [place, colour]. */
    fade(x1, y1, x2, y2, ...stops) { return shaded(this.c.createLinearGradient(x1, y1, x2, y2), stops); }
    /** The same from a point of light to the edge of a round thing. */
    ball(x, y, radius, ...stops) { return shaded(this.c.createRadialGradient(x - radius * .35, y - radius * .4, 0, x, y, radius), stops); }
    /** The soft shadow of a thing that stands on a board or on the table. */
    shadow(x, y, w, h, radius = 2, far = 1.6) { if (!this.isFine) return; this.box(x + far * .2, y + far * .5, w + far * .6, h + far * .7, radius + 1, '#0000002b'); this.box(x - far * .3, y + far * .2, w + far * 1.6, h + far * 1.6, radius + 2, '#0000001c'); }
    /**
     * Draws what does not change from frame to frame. The second time it is asked for in the same size it is kept as a picture, and from then on only the picture is put on the canvas.
     * @param key What the look depends on. @param pad How far the drawing goes beyond the part.
     */
    still(key, { width, height }, draw, pad = 20) {
        const { c, scale } = this, w = Math.ceil((width + pad * 2) * scale), h = Math.ceil((height + pad * 2) * scale);
        // A file takes the shapes themselves, and a mirrored part turns its words one by one.
        if (!c.canvas || Object.hasOwn(c, 'fillText') || w * h > 6e6 || w * h < 1) { draw(this); return; }
        key = `${key}|${width}|${height}|${colors.stage}`; let kept = PICTURES.get(key);
        if (kept?.scale !== scale) { drop(key); PICTURES.set(key, { scale, size: 0 }); draw(this); return; }
        if (!kept.picture) {
            const picture = document.createElement('canvas'); picture.width = w; picture.height = h; const context = picture.getContext('2d'); context.setTransform(scale, 0, 0, scale, pad * scale, pad * scale); draw(new Pen(context));
            kept = { scale, picture, size: w * h }; taken += kept.size; while (taken > MOST && PICTURES.size > 1) drop(PICTURES.keys().next().value);
        }
        PICTURES.delete(key); PICTURES.set(key, kept);
        // The picture lies on whole points of the screen, so it stays sharp.
        const { a, b, c: e, d: f, e: x, f: y } = c.getTransform(); c.save(); c.setTransform(a / scale, b / scale, e / scale, f / scale, Math.round(x - (a + e) * pad), Math.round(y - (b + f) * pad)); c.drawImage(kept.picture, 0, 0); c.restore();
    }
    /** Light around a lamp; the power is 0 to 1. */
    glow(x, y, radius, color, power) {
        if (power < .02) return;
        const { c } = this, shade = c.createRadialGradient(x, y, 0, x, y, radius);
        shade.addColorStop(0, color); shade.addColorStop(1, 'transparent');
        c.save(); c.globalAlpha = Math.min(1, power); c.globalCompositeOperation = 'lighter'; c.fillStyle = shade; c.fillRect(x - radius, y - radius, radius * 2, radius * 2); c.restore();
    }
    /** Plated holes of a board. */
    pads(pins, color = GOLD) { for (const { x, y } of pins) { this.dot(x, y, 3.5, color, mix(color, '#000000', .35), .6); if (this.isFine) this.path(`M${x - 2.3} ${y + .6}A2.4 2.4 0 0 1 ${x + .6} ${y - 2.3}`, null, '#fff8dc', .7); this.dot(x, y, 1.7, '#0b0c0e'); } }
    /** A socket for wires: a black strip with a square hole at every pin. */
    header(pins) {
        const xs = pins.map(pin => pin.x), ys = pins.map(pin => pin.y), x = Math.min(...xs) - 5, y = Math.min(...ys) - 5, w = Math.max(...xs) - x + 5, h = Math.max(...ys) - y + 5;
        this.shadow(x, y, w, h, 1); this.box(x, y, w, h, 1, this.fade(x, y, w > h ? x : x + w, w > h ? y + h : y, '#3a3d44', '#1d1f23', '#101114'), '#050506', .6);
        for (const pin of pins) { this.box(pin.x - 2.6, pin.y - 2.6, 5.2, 5.2, .6, '#4b4f58'); this.box(pin.x - 2, pin.y - 2, 4.6, 4.6, .4, '#050506'); if (this.isFine) this.box(pin.x - .5, pin.y - 1.6, 1.4, 3.6, .2, '#8a7440'); }
    }
    /** A small lamp on a board with its two tin ends. */
    small(x, y, color, power) { this.box(x - 3.8, y - 2, 7.6, 4, .5, '#d3d7de', '#00000055', .4); this.box(x - 2.4, y - 2, 4.8, 4, .3, power > .05 ? mix(color, '#ffffff', .25) : '#e9e6cf'); this.glow(x, y, 13, color, power); }
}

function shaded(shade, stops) { stops.forEach((stop, i) => Array.isArray(stop) ? shade.addColorStop(...stop) : shade.addColorStop(stops.length > 1 ? i / (stops.length - 1) : 0, stop)); return shade; }

/** Mixes two colours '#rrggbb'. */
export const mix = (a, b, t) => { const part = (color, i) => parseInt(color.slice(1 + i * 2, 3 + i * 2), 16); return '#' + [0, 1, 2].map(i => Math.round(part(a, i) + (part(b, i) - part(a, i)) * t).toString(16).padStart(2, '0')).join(''); };

export const labels = (pen, pins, { side, size = 6, color = '#eaf7f7', mark = new Set(), names = {} }) => {
    for (const { name, x, y } of pins) {
        const text = (mark.has(name) ? '~' : '') + (names[name] ?? name.replace(/\.\d$/, ''));
        if (side === 'down') pen.text(text, x, y + 9, size, color, { align: 'left', turn: 90 });
        else if (side === 'up') pen.text(text, x, y - 9, size, color, { align: 'left', turn: -90 });
        else pen.text(text, x + (side === 'right' ? 9 : -9), y, size, color, { align: side === 'right' ? 'left' : 'right' });
    }
};
export const ohms = value => value >= 1e6 ? quantity(+(value / 1e6).toPrecision(3), 'MΩ') : value >= 1000 ? quantity(+(value / 1000).toPrecision(3), 'kΩ') : quantity(+value.toPrecision(3), 'Ω');

/** The board of a module lives with the other materials; the drawings may take it from here as well. */
export { module } from './material.js';
