// A canvas that writes what is drawn into SVG. It knows what the drawings of the parts use, not all that a canvas can do.
const number = value => String(Math.round(value * 1000) / 1000), escape = text => String(text).replace(/[&<>"]/g, sign => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[sign]);
const STATE = { fillStyle: '#000000', strokeStyle: '#000000', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', lineDashOffset: 0, globalAlpha: 1, globalCompositeOperation: 'source-over', imageSmoothingEnabled: true, font: '10px sans-serif', textAlign: 'start', textBaseline: 'alphabetic' };
const ANCHORS = { left: 'start', start: 'start', center: 'middle', right: 'end', end: 'end' }, LINES = { top: 'text-before-edge', hanging: 'hanging', middle: 'central', alphabetic: 'alphabetic', bottom: 'text-after-edge' };

/** A colour that goes over into another one. */
class Gradient {
    stops = [];
    constructor(id, kind, place) { Object.assign(this, { id, kind, place }); }
    addColorStop(offset, color) { this.stops.push([offset, color]); }
    get text() { return `<${this.kind}Gradient id="${this.id}" gradientUnits="userSpaceOnUse" ${this.place}>${this.stops.map(([offset, color]) => `<stop offset="${number(offset)}" ${color === 'transparent' ? `stop-color="${this.stops[0][1]}" stop-opacity="0"` : `stop-color="${escape(color)}"`}/>`).join('')}</${this.kind}Gradient>`; }
}

export class SvgContext {
    #items = []; #defs = []; #stack = []; #path = ''; #at = null; #count = 0; #matrix = [1, 0, 0, 1, 0, 0]; #dash = []; #clip = null; #ruler;

    /** @param ruler The context of a canvas that measures texts. */
    constructor(ruler = null) { this.#ruler = ruler; Object.assign(this, STATE); }

    save() { this.#stack.push([Object.fromEntries(Object.keys(STATE).map(name => [name, this[name]])), this.#matrix, this.#dash, this.#clip]); }
    restore() { const last = this.#stack.pop(); if (!last) return; Object.assign(this, last[0]); [, this.#matrix, this.#dash, this.#clip] = last; }
    transform(a, b, c, d, e, f) { const [A, B, C, D, E, F] = this.#matrix; this.#matrix = [A * a + C * b, B * a + D * b, A * c + C * d, B * c + D * d, A * e + C * f + E, B * e + D * f + F]; }
    translate(x, y) { this.transform(1, 0, 0, 1, x, y); }
    scale(x, y) { this.transform(x, 0, 0, y, 0, 0); }
    rotate(angle) { const sin = Math.sin(angle), cos = Math.cos(angle); this.transform(cos, sin, -sin, cos, 0, 0); }
    getTransform() { const [a, b, c, d, e, f] = this.#matrix; return { a, b, c, d, e, f }; }
    setLineDash(dash) { this.#dash = [...dash]; }

    beginPath() { this.#path = ''; this.#at = null; }
    closePath() { this.#path += 'Z'; }
    moveTo(x, y) { this.#path += `M${number(x)} ${number(y)}`; this.#at = [x, y]; }
    lineTo(x, y) { if (!this.#at) this.moveTo(x, y); else { this.#path += `L${number(x)} ${number(y)}`; this.#at = [x, y]; } }
    quadraticCurveTo(cx, cy, x, y) { this.#path += `Q${[cx, cy, x, y].map(number).join(' ')}`; this.#at = [x, y]; }
    bezierCurveTo(ax, ay, bx, by, x, y) { this.#path += `C${[ax, ay, bx, by, x, y].map(number).join(' ')}`; this.#at = [x, y]; }
    rect(x, y, w, h) { this.#path += `M${number(x)} ${number(y)}h${number(w)}v${number(h)}h${number(-w)}Z`; this.#at = [x, y]; }
    roundRect(x, y, w, h, radius = 0) {
        const most = Math.min(Math.abs(w), Math.abs(h)) / 2, all = [].concat(radius).map(item => Math.min(item, most)), [a, b = a, c = a, d = b] = all, turn = (r, dx, dy) => r ? `a${number(r)} ${number(r)} 0 0 1 ${number(dx)} ${number(dy)}` : '';
        this.#path += `M${number(x + a)} ${number(y)}H${number(x + w - b)}${turn(b, b, b)}V${number(y + h - c)}${turn(c, -c, c)}H${number(x + d)}${turn(d, -d, -d)}V${number(y + a)}${turn(a, a, -a)}Z`; this.#at = [x, y];
    }
    arc(x, y, radius, from, to, isBack = false) {
        const full = Math.PI * 2, span = isBack ? from - to : to - from, start = [x + radius * Math.cos(from), y + radius * Math.sin(from)], sweep = isBack ? 0 : 1, way = ([px, py], isLarge) => `A${number(radius)} ${number(radius)} 0 ${isLarge ? 1 : 0} ${sweep} ${number(px)} ${number(py)}`;
        this.#path += `${this.#at ? 'L' : 'M'}${number(start[0])} ${number(start[1])}`;
        if (span >= full - 1e-9) { const half = [2 * x - start[0], 2 * y - start[1]]; this.#path += way(half, false) + way(start, false); this.#at = start; return; }
        const size = ((span % full) + full) % full, end = [x + radius * Math.cos(to), y + radius * Math.sin(to)]; this.#path += way(end, size > Math.PI); this.#at = end;
    }
    arcTo(x, y, nx, ny, radius) {
        const [px, py] = this.#at, a = [px - x, py - y], b = [nx - x, ny - y], la = Math.hypot(...a), lb = Math.hypot(...b), cross = a[0] * b[1] - a[1] * b[0]; if (!la || !lb || !radius || Math.abs(cross) < 1e-9) { this.lineTo(x, y); return; }
        const angle = Math.acos(Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1]) / la / lb))), far = radius / Math.tan(angle / 2), end = [x + b[0] / lb * far, y + b[1] / lb * far];
        this.lineTo(x + a[0] / la * far, y + a[1] / la * far); this.#path += `A${number(radius)} ${number(radius)} 0 0 ${cross < 0 ? 1 : 0} ${number(end[0])} ${number(end[1])}`; this.#at = end;
    }

    #color(style) { if (!(style instanceof Gradient)) return escape(style); if (!this.#defs.includes(style)) this.#defs.push(style); return `url(#${style.id})`; }
    get #common() {
        const matrix = this.#matrix, isPlain = matrix.every((value, i) => value === [1, 0, 0, 1, 0, 0][i]);
        return (isPlain ? '' : ` transform="matrix(${matrix.map(number).join(' ')})"`) + (this.globalAlpha < 1 ? ` opacity="${number(this.globalAlpha)}"` : '') + (this.globalCompositeOperation === 'lighter' ? ' style="mix-blend-mode:screen"' : '');
    }
    get #line() { return `fill="none" stroke="${this.#color(this.strokeStyle)}" stroke-width="${number(this.lineWidth)}"${this.lineCap === 'butt' ? '' : ` stroke-linecap="${this.lineCap}"`}${this.lineJoin === 'miter' ? '' : ` stroke-linejoin="${this.lineJoin}"`}${this.#dash.length ? ` stroke-dasharray="${this.#dash.map(number).join(' ')}" stroke-dashoffset="${number(this.lineDashOffset)}"` : ''}`; }
    #put(item) { this.#items.push(this.#clip ? `<g clip-path="url(#${this.#clip})">${item}</g>` : item); }

    fill(path) { const text = path?.text ?? this.#path; if (text) this.#put(`<path d="${text}" fill="${this.#color(this.fillStyle)}"${this.#common}/>`); }
    stroke(path) { const text = path?.text ?? this.#path; if (text) this.#put(`<path d="${text}" ${this.#line}${this.#common}/>`); }
    clip(path) { const id = `c${++this.#count}`; this.#defs.push({ text: `<clipPath id="${id}"${this.#clip ? ` clip-path="url(#${this.#clip})"` : ''}><path d="${path?.text ?? this.#path}" transform="matrix(${this.#matrix.map(number).join(' ')})"/></clipPath>` }); this.#clip = id; }
    fillRect(x, y, w, h) { this.#put(`<rect x="${number(x)}" y="${number(y)}" width="${number(w)}" height="${number(h)}" fill="${this.#color(this.fillStyle)}"${this.#common}/>`); }
    strokeRect(x, y, w, h) { this.#put(`<rect x="${number(x)}" y="${number(y)}" width="${number(w)}" height="${number(h)}" ${this.#line}${this.#common}/>`); }
    #words(text, x, y, paint) {
        const [, style, size, family] = /^(.*?)([\d.]+)px (.+)$/.exec(this.font) ?? [null, '', '10', 'sans-serif'], weight = /\d{3}|bold/.exec(style)?.[0];
        this.#put(`<text x="${number(x)}" y="${number(y)}" font-family="${escape(family)}" font-size="${size}"${weight ? ` font-weight="${weight}"` : ''}${/italic/.test(style) ? ' font-style="italic"' : ''} text-anchor="${ANCHORS[this.textAlign]}" dominant-baseline="${LINES[this.textBaseline] ?? 'alphabetic'}" xml:space="preserve" ${paint}${this.#common}>${escape(text)}</text>`);
    }
    fillText(text, x, y) { this.#words(text, x, y, `fill="${this.#color(this.fillStyle)}"`); }
    strokeText(text, x, y) { this.#words(text, x, y, this.#line); }
    measureText(text) { if (!this.#ruler) return { width: String(text).length * parseFloat(/([\d.]+)px/.exec(this.font)?.[1] ?? 10) * .55 }; this.#ruler.font = this.font; return this.#ruler.measureText(text); }

    createRadialGradient(fx, fy, from, x, y, radius) { return new Gradient(`g${++this.#count}`, 'radial', `cx="${number(x)}" cy="${number(y)}" r="${number(radius)}" fx="${number(fx)}" fy="${number(fy)}" fr="${number(from)}"`); }
    createLinearGradient(x1, y1, x2, y2) { return new Gradient(`g${++this.#count}`, 'linear', `x1="${number(x1)}" y1="${number(y1)}" x2="${number(x2)}" y2="${number(y2)}"`); }
    /** The picture of a screen goes into the file as PNG. */
    drawImage(image, x, y, w = image.width, h = image.height) { this.#put(`<image x="${number(x)}" y="${number(y)}" width="${number(w)}" height="${number(h)}" preserveAspectRatio="none" href="${image.toDataURL('image/png')}"${this.imageSmoothingEnabled ? '' : ' image-rendering="pixelated"'}${this.#common}/>`); }

    /** The whole file. @param box { x, y, width, height } @param title What the picture shows. */
    write({ x, y, width, height }, title) {
        return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="${[x, y, width, height].map(number).join(' ')}" width="${number(width)}" height="${number(height)}"><title>${escape(title)}</title>${this.#defs.length ? `<defs>${this.#defs.map(item => item.text).join('')}</defs>` : ''}\n${this.#items.join('\n')}\n</svg>\n`;
    }
}
