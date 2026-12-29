// Draws texts, captions and shapes into canvases. A picture is { canvas, x, y, width, height }: its place in the space of the layer, whose zero is
// the middle of the content; `scale` pixels of the canvas are one pixel of the layer.
import { parseColor } from './evaluate.js';

const probe = document.createElement('canvas').getContext('2d');
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const expoOut = u => u >= 1 ? 1 : 1 - 2 ** (-10 * u);
const backOut = u => 1 + 2.70158 * (u - 1) ** 3 + 1.70158 * (u - 1) ** 2;

export const cssColor = text => { const [r, g, b, a] = parseColor(text); return `rgba(${r},${g},${b},${a / 255})`; };
const isClear = text => parseColor(text)[3] === 0;

export function fontOf(style) {
    return `${style['text.italic'] ? 'italic ' : ''}${Math.round(style['text.weight'] / 100) * 100} ${style['text.size']}px "${style['text.font']}", Inter, sans-serif`;
}

function applyFont(context, style) {
    context.font = fontOf(style);
    context.letterSpacing = style['text.tracking'] / 1000 * style['text.size'] + 'px';
    context.textBaseline = 'alphabetic';
    context.fontKerning = 'normal';
}

const cased = (text, mode) => mode === 'upper' ? text.toLocaleUpperCase() : mode === 'lower' ? text.toLocaleLowerCase() : text;
const plain = word => word.toLocaleLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

/** Breaks a text into lines and words with their places; the zero is the middle of the block. */
export function layoutText(content, style) {
    applyFont(probe, style);
    const size = style['text.size'], limit = style['text.width'], text = cased(content, style['text.case']), lines = [];
    for (const paragraph of text.split('\n')) {
        const words = paragraph.split(' ');
        let line = '';
        for (const word of words) {
            const longer = line ? line + ' ' + word : word;
            if (limit > 0 && line && probe.measureText(longer).width > limit) { lines.push(line); line = word; } else line = longer;
        }
        lines.push(line);
    }
    const tracking = style['text.tracking'] / 1000 * size, measure = line => Math.max(0, probe.measureText(line).width - (line ? tracking : 0));
    const widths = lines.map(measure), leading = size * style['text.leading'] / 100, width = Math.max(1, limit > 0 ? limit : Math.max(...widths));
    const metrics = probe.measureText('Hg'), ascent = metrics.fontBoundingBoxAscent ?? size * .95, descent = metrics.fontBoundingBoxDescent ?? size * .25;
    // The height goes by the capitals, so a line of text stands in the middle of its box as the eye sees it.
    const cap = metrics.actualBoundingBoxAscent || size * .72, height = cap + leading * (lines.length - 1), align = style['text.align'];
    return {
        width, height, ascent, descent, cap, leading, size,
        lines: lines.map((line, index) => ({
            text: line, width: widths[index], y: -height / 2 + cap + index * leading,
            x: align === 'left' ? -width / 2 : align === 'right' ? width / 2 - widths[index] : -widths[index] / 2,
        })),
    };
}

function surface(left, top, right, bottom, scale) {
    const width = Math.max(1, Math.ceil((right - left) * scale)), height = Math.max(1, Math.ceil((bottom - top) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(width, 8192);
    canvas.height = Math.min(height, 8192);
    const context = canvas.getContext('2d');
    context.scale(canvas.width / (right - left), canvas.height / (bottom - top));
    context.translate(-left, -top);
    return { canvas, context, x: left, y: top, width: right - left, height: bottom - top };
}

function fillOf(context, style, layout) {
    if (style['text.fillMode'] !== 'linear') return cssColor(style['text.fill']);
    return gradientOf(context, layout.width, layout.height + layout.descent, style['text.gradientAngle'], style['text.fill'], style['text.fill2']);
}

function gradientOf(context, width, height, degrees, from, to) {
    const angle = degrees * Math.PI / 180, x = Math.cos(angle), y = Math.sin(angle), reach = (Math.abs(width * x) + Math.abs(height * y)) / 2;
    const gradient = context.createLinearGradient(-x * reach, -y * reach, x * reach, y * reach);
    gradient.addColorStop(0, cssColor(from));
    gradient.addColorStop(1, cssColor(to));
    return gradient;
}

function drawBackground(context, style, layout) {
    if (isClear(style['text.background'])) return;
    const pad = style['text.padding'], middle = (layout.cap - layout.size * .72) / 2;
    context.fillStyle = cssColor(style['text.background']);
    context.beginPath();
    const width = style['text.width'] > 0 ? Math.max(...layout.lines.map(line => line.width)) : layout.width;
    context.roundRect(-width / 2 - pad, -layout.height / 2 - pad * .75 + middle, width + pad * 2, layout.height + pad * 1.5, Math.min(style['text.radius'], (layout.height + pad * 1.5) / 2));
    context.fill();
}

function drawPiece(context, style, text, x, y, fill) {
    if (style['text.strokeWidth'] > 0) {
        context.lineJoin = 'round';
        context.lineWidth = style['text.strokeWidth'] * 2;
        context.strokeStyle = cssColor(style['text.stroke']);
        context.strokeText(text, x, y);
    }
    context.fillStyle = fill;
    context.fillText(text, x, y);
}

function marginOf(style, layout) {
    const pad = isClear(style['text.background']) ? 0 : style['text.padding'] + 2;
    return Math.max(pad, style['text.strokeWidth'] * 2 + layout.size * .35);
}

/** The pieces a text is animated by: letters, words or lines with their places. */
function piecesOf(layout, unit, accents) {
    const pieces = [];
    layout.lines.forEach((line, row) => {
        const place = at => probe.measureText(line.text.slice(0, at)).width;
        for (const match of line.text.matchAll(/\S+/g)) {
            const accent = accents.size > 0 && accents.has(plain(match[0]));
            if (unit !== 'character') { pieces.push({ text: match[0], x: line.x + place(match.index), y: line.y, row, accent }); continue; }
            let at = match.index;
            for (const letter of new Intl.Segmenter().segment(match[0])) {
                pieces.push({ text: letter.segment, x: line.x + place(at), y: line.y, row, accent });
                at += letter.segment.length;
            }
        }
    });
    pieces.forEach(piece => { piece.width = probe.measureText(piece.text).width; });
    if (unit === 'line') pieces.forEach(piece => { piece.group = piece.row; }); else pieces.forEach((piece, index) => { piece.group = index; });
    return pieces;
}

const shuffled = (index, count) => { let value = index; for (let i = 0; i < 3; i++) value = (value * 7919 + 104729) % count; return (value + index * 31) % count; };

function drawAnimated(context, style, layout, animator, fill, accentFill, accents) {
    const pieces = piecesOf(layout, animator['animator.unit'], accents), count = Math.max(1, ...pieces.map(piece => piece.group + 1));
    const progress = animator['animator.progress'] / 100, overlap = animator['animator.overlap'] / 100, strength = animator['animator.strength'] / 100, kind = animator['animator.style'];
    const step = 1 - overlap, length = 1 / (1 + (count - 1) * step), size = layout.size;
    for (const piece of pieces) {
        const order = kind === 'random' ? shuffled(piece.group, count) : piece.group, u = clamp((progress - order * step * length) / length, 0, 1);
        if (u <= 0) continue;
        const color = piece.accent ? accentFill : fill, middleX = piece.x + piece.width / 2, middleY = piece.y - layout.cap / 2, eased = expoOut(u);
        context.save();
        switch (kind) {
            case 'typewriter': break;
            case 'fade': context.globalAlpha = u; break;
            case 'rise': case 'drop': {
                // The letters come out of the line itself, as from behind an edge.
                const way = kind === 'rise' ? 1 : -1;
                context.beginPath();
                context.rect(-1e5, piece.y - layout.ascent - size * .1, 2e5, layout.ascent + layout.descent + size * .15);
                context.clip();
                context.translate(0, way * (1 - eased) * size * 1.25 * strength);
                break;
            }
            case 'scale': { const k = Math.max(0, 1 + (backOut(u) - 1) * strength); context.globalAlpha = clamp(u * 3, 0, 1); context.translate(middleX, middleY); context.scale(k, k); context.translate(-middleX, -middleY); break; }
            case 'blur': context.globalAlpha = eased; context.filter = `blur(${((1 - eased) * size * .3 * strength * context.getTransform().a).toFixed(1)}px)`; break;
            case 'wave': context.globalAlpha = clamp(u * 2, 0, 1); context.translate(0, -Math.sin(u * Math.PI) * size * .45 * strength); break;
            case 'rotate': context.globalAlpha = clamp(u * 2, 0, 1); context.translate(middleX, piece.y); context.rotate((1 - eased) * -1.4 * strength); context.translate(-middleX, -piece.y); break;
            case 'random': context.globalAlpha = eased; context.translate(0, (1 - eased) * size * .3 * strength * (order % 2 ? 1 : -1)); break;
        }
        drawPiece(context, style, piece.text, piece.x, piece.y, color);
        context.restore();
    }
}

export function drawText(content, style, animator, scale) {
    const layout = layoutText(content, style), margin = marginOf(style, layout);
    const extra = animator['animator.style'] === 'none' || animator['animator.progress'] >= 100 ? 0 : layout.size * .6 * Math.max(1, animator['animator.strength'] / 100);
    const picture = surface(-layout.width / 2 - margin - extra, -layout.height / 2 - margin - (layout.ascent - layout.cap) - extra, layout.width / 2 + margin + extra, layout.height / 2 + margin + layout.descent + extra, scale);
    const { context } = picture;
    drawBackground(context, style, layout);
    applyFont(context, style);
    const fill = fillOf(context, style, layout), accents = new Set(style['text.accent'].split(/[\s,;]+/).map(plain).filter(Boolean));
    if (animator['animator.style'] !== 'none' && animator['animator.progress'] < 100) drawAnimated(context, style, layout, animator, fill, cssColor(style['text.accentColor']), accents);
    else if (accents.size) piecesOf(layout, 'word', accents).forEach(piece => drawPiece(context, style, piece.text, piece.x, piece.y, piece.accent ? cssColor(style['text.accentColor']) : fill));
    else layout.lines.forEach(line => drawPiece(context, style, line.text, line.x, line.y, fill));
    return { ...picture, bounds: [-layout.width / 2, -layout.height / 2, layout.width, layout.height] };
}

/** The words of the phrase that is on at a time of the layer, with the time of each. */
export function captionAt(cues, options, time) {
    const cue = cues.find(item => time >= item.start && time < item.end);
    if (!cue) return null;
    const words = cue.text.split(/\s+/).filter(Boolean), weights = words.map(word => 1.6 + plain(word).length), total = weights.reduce((a, b) => a + b, 0);
    let at = cue.start;
    const timed = words.map((text, index) => { const from = at; at += (cue.end - cue.start) * weights[index] / total; return { text, from, to: at }; });
    const mode = options['captions.mode'], group = mode === 'word' ? 1 : mode === 'phrase' ? timed.length : Math.max(1, Math.floor(options['captions.words']));
    const active = Math.max(0, timed.findIndex(word => time < word.to)), first = Math.floor(active / group) * group;
    return { words: timed.slice(first, first + group), active: active - first, age: time - timed[active].from, mode };
}

export function drawCaptions(cues, options, style, scale, time) {
    const caption = captionAt(cues, options, time);
    if (!caption) return null;
    const layout = layoutText(caption.words.map(word => word.text).join(' '), style), margin = marginOf(style, layout) + layout.size * .2;
    const picture = surface(-layout.width / 2 - margin, -layout.height / 2 - margin - (layout.ascent - layout.cap), layout.width / 2 + margin, layout.height / 2 + margin + layout.descent, scale), { context } = picture;
    drawBackground(context, style, layout);
    applyFont(context, style);
    const fill = fillOf(context, style, layout), pop = 1 + options['captions.pop'] / 100 * Math.sin(clamp(caption.age / .22, 0, 1) * Math.PI);
    piecesOf(layout, 'word', new Set()).forEach((piece, index) => {
        const isActive = caption.mode !== 'phrase' && index === caption.active;
        context.save();
        if (isActive && pop !== 1) { const x = piece.x + piece.width / 2, y = piece.y - layout.cap / 2; context.translate(x, y); context.scale(pop, pop); context.translate(-x, -y); }
        drawPiece(context, style, piece.text, piece.x, piece.y, isActive ? cssColor(options['captions.active']) : fill);
        context.restore();
    });
    return { ...picture, bounds: [-layout.width / 2, -layout.height / 2, layout.width, layout.height] };
}

const ruler = document.createElementNS('http://www.w3.org/2000/svg', 'path');
const lengths = new Map();
function pathLength(path) {
    if (!lengths.has(path)) { if (lengths.size > 500) lengths.clear(); ruler.setAttribute('d', path); let length = 0; try { length = ruler.getTotalLength(); } catch { /* a path that is being typed */ } lengths.set(path, length); }
    return lengths.get(path);
}

/** The outline of a shape as an SVG path around the middle of the layer. */
export function shapePath(v) {
    const [width, height] = v['shape.size'], x = width / 2, y = height / 2, n = value => +value.toFixed(3);
    switch (v['shape.kind']) {
        case 'ellipse': return `M${n(-x)} 0A${n(x)} ${n(y)} 0 1 1 ${n(x)} 0A${n(x)} ${n(y)} 0 1 1 ${n(-x)} 0Z`;
        case 'polygon': case 'star': {
            const count = Math.max(3, Math.round(v['shape.points'])), isStar = v['shape.kind'] === 'star', total = isStar ? count * 2 : count, points = [];
            for (let i = 0; i < total; i++) { const a = i / total * 2 * Math.PI - Math.PI / 2, r = isStar && i % 2 ? v['shape.innerRadius'] / 100 : 1; points.push([Math.cos(a) * x * r, Math.sin(a) * y * r]); }
            return roundedPolygon(points, v['shape.radius']);
        }
        case 'line': return `M${n(-x)} 0L${n(x)} 0`;
        case 'arrow': { const head = Math.min(y, x); return `M${n(-x)} 0L${n(x)} 0M${n(x - head)} ${n(-head)}L${n(x)} 0L${n(x - head)} ${n(head)}`; }
        case 'heart': return `M0 ${n(y)}C${n(-x * 1.9)} ${n(-y * .1)} ${n(-x * .9)} ${n(-y * 1.55)} 0 ${n(-y * .55)}C${n(x * .9)} ${n(-y * 1.55)} ${n(x * 1.9)} ${n(-y * .1)} 0 ${n(y)}Z`;
        case 'path': return v['shape.path'];
        default: {
            const r = Math.min(v['shape.radius'], x, y);
            return r > 0 ? `M${n(-x + r)} ${n(-y)}H${n(x - r)}A${n(r)} ${n(r)} 0 0 1 ${n(x)} ${n(-y + r)}V${n(y - r)}A${n(r)} ${n(r)} 0 0 1 ${n(x - r)} ${n(y)}H${n(-x + r)}A${n(r)} ${n(r)} 0 0 1 ${n(-x)} ${n(y - r)}V${n(-y + r)}A${n(r)} ${n(r)} 0 0 1 ${n(-x + r)} ${n(-y)}Z`
                : `M${n(-x)} ${n(-y)}H${n(x)}V${n(y)}H${n(-x)}Z`;
        }
    }
}

function roundedPolygon(points, radius) {
    if (!(radius > 0)) return 'M' + points.map(point => point.map(value => value.toFixed(3)).join(' ')).join('L') + 'Z';
    const toward = (from, to, by) => { const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1, k = Math.min(by, length / 2) / length; return [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k]; };
    return points.map((point, i) => {
        const a = toward(point, points.at(i - 1), radius), b = toward(point, points[(i + 1) % points.length], radius), t = values => values.map(value => value.toFixed(3)).join(' ');
        return `${i ? 'L' : 'M'}${t(a)}Q${t(point)} ${t(b)}`;
    }).join('') + 'Z';
}

function pathBounds(path) {
    ruler.setAttribute('d', path);
    try {
        const svg = pathBounds.svg ??= (() => { const e = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); e.style.cssText = 'position:absolute;width:0;height:0;visibility:hidden'; e.append(ruler); document.body.append(e); return e; })();
        void svg;
        const box = ruler.getBBox();
        return [box.x, box.y, box.width, box.height];
    } catch { return [0, 0, 1, 1]; }
}

export function drawShape(v, scale) {
    const path = shapePath(v), isOpen = v['shape.kind'] === 'line' || v['shape.kind'] === 'arrow', stroke = isOpen ? Math.max(1, v['shape.strokeWidth'] || 6) : v['shape.strokeWidth'];
    const [bx, by, bw, bh] = v['shape.kind'] === 'path' ? pathBounds(path) : [-v['shape.size'][0] / 2, -v['shape.size'][1] / 2, v['shape.size'][0], v['shape.size'][1]];
    const margin = stroke + 2, picture = surface(bx - margin, by - margin, bx + Math.max(bw, .5) + margin, by + Math.max(bh, .5) + margin, scale), { context } = picture, outline = new Path2D(path);
    if (v['shape.fillMode'] !== 'none' && !isOpen) {
        if (v['shape.fillMode'] === 'linear') context.fillStyle = gradientOf(context, bw, bh, v['shape.gradientAngle'], v['shape.fill'], v['shape.fill2']);
        else if (v['shape.fillMode'] === 'radial') { const g = context.createRadialGradient(0, 0, 0, 0, 0, Math.max(bw, bh) / 2 || 1); g.addColorStop(0, cssColor(v['shape.fill'])); g.addColorStop(1, cssColor(v['shape.fill2'])); context.fillStyle = g; }
        else context.fillStyle = cssColor(v['shape.fill']);
        context.fill(outline);
    }
    if (stroke > 0) {
        context.lineWidth = stroke;
        context.lineJoin = context.lineCap = 'round';
        context.strokeStyle = isOpen && !v['shape.strokeWidth'] ? cssColor(v['shape.fill']) : cssColor(v['shape.stroke']);
        const from = Math.min(v['shape.trimStart'], v['shape.trimEnd']) / 100, to = Math.max(v['shape.trimStart'], v['shape.trimEnd']) / 100;
        if (to - from < 1) {
            const length = pathLength(path);
            if (to > from) { context.setLineDash([length * (to - from), length * (1 - to + from) + .01]); context.lineDashOffset = -length * (from + v['shape.trimOffset'] / 100); context.stroke(outline); }
        } else {
            if (v['shape.dash'] > 0) { context.setLineDash([v['shape.dash'], v['shape.dash'] + stroke]); context.lineDashOffset = -pathLength(path) * v['shape.trimOffset'] / 100; }
            context.stroke(outline);
        }
    }
    return { ...picture, bounds: [bx, by, bw, bh] };
}
