// The logic analyser: the voltages of the chosen pins over time.
import { byteText } from './decode.js';
import { niceStep } from './serial.js';
import { quantity } from './units.js';
import { colors } from './theme.js';

const MS = 1e6, KEPT = 20e9, POINTS = 400000, NAMES = 118, HEAD = 22, NOTES = 24;

const NOTE_COLORS = { byte: 0, address: 4, ack: 1, nack: 3, error: 3, start: 1, stop: 3 };

/** The changes of the voltage of one pin: moments in nanoseconds and volts in turns. */
export class Trace {
    times = []; volts = [];
    /** How many changes have been thrown away before the first kept one. */
    start = 0;
    add(points) {
        for (let i = 0; i < points.length; i += 2) { this.times.push(points[i]); this.volts.push(points[i + 1]); }
        const last = this.times.at(-1); let drop = this.times.length - POINTS; if (last - this.times[0] > KEPT * 1.3) drop = Math.max(drop, this.at(last - KEPT));
        if (drop > 0) { this.times.splice(0, drop); this.volts.splice(0, drop); this.start += drop; }
    }
    /** The number of the last change not later than a moment; -1 before the first one. */
    at(time) { let low = 0, high = this.times.length; while (low < high) { const middle = low + high >> 1; if (this.times[middle] <= time) low = middle + 1; else high = middle; } return low - 1; }

    /** The frequency, the share of the high level and the width of the last pulse between two moments. */
    measure(from, to) {
        const { times, volts } = this, first = Math.max(0, this.at(from)), last = this.at(to); let rises = 0, start = 0, end = 0, high = 0, rise = 0, width = 0, isHigh = null;
        for (let i = first; i <= last; i++) {
            const next = volts[i] > 2.5; if (next === isHigh) continue;
            if (isHigh !== null) { if (next) { if (!rises) start = times[i]; else high += width; rises++; end = rise = times[i]; } else if (rises) width = times[i] - rise; }
            isHigh = next;
        }
        return { frequency: rises > 1 ? (rises - 1) * 1e9 / (end - start) : 0, duty: rises > 1 ? high / (end - start) : isHigh ? 1 : 0, width };
    }
}

export const timeText = nanoseconds => { const size = Math.abs(nanoseconds); return size >= 1e9 ? quantity(+(nanoseconds / 1e9).toFixed(3), 's') : size >= 1e6 ? quantity(+(nanoseconds / 1e6).toFixed(3), 'ms') : quantity(+(nanoseconds / 1e3).toFixed(2), 'µs'); };
/** A moment on the axis, with as many digits as the neighbours need to differ. */
const axisText = (time, step) => { const [size, unit] = time >= 1e9 ? [1e9, 's'] : time >= 1e6 ? [1e6, 'ms'] : [1e3, 'µs']; return quantity(+(time / size).toFixed(Math.max(0, Math.min(9, Math.ceil(-Math.log10(step / size) - 1e-9)))), unit); };
const frequencyText = value => value >= 1e6 ? quantity(+(value / 1e6).toFixed(2), 'MHz') : value >= 1000 ? quantity(+(value / 1000).toFixed(2), 'kHz') : quantity(+value.toFixed(1), 'Hz');

export class Scope {
    #abort = new AbortController(); #observer; #hover = null; #drag = null; #width = 0; #height = 0; #scroll = 0; #most = 0; #rows = [];
    /** The message that is shown in the list: { from, to } or null. */
    chosen = null;
    window = 100 * MS; end = 0; isFollowing = true; now = 0; isDirty = true;

    /** @param host { channels() => [{ pin, name, trace }, or { name, marks, format, partOf } for the bytes of a bus], changed(window, isFollowing) } */
    constructor(canvas, host) {
        this.canvas = canvas; this.host = host;
        const listen = (name, handler, options) => canvas.addEventListener(name, handler, { signal: this.#abort.signal, ...options }), place = event => { const box = canvas.getBoundingClientRect(); return [event.clientX - box.left, event.clientY - box.top]; };
        listen('wheel', event => { event.preventDefault(); const [x] = place(event); if (x < NAMES && this.#most && !event.shiftKey) this.#roll(event.deltaY); else if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) this.#pan((event.deltaX || event.deltaY) * this.#scale); else this.zoom(1.0016 ** event.deltaY, this.isFollowing ? this.#width : x); }, { passive: false });
        listen('pointerdown', event => { canvas.setPointerCapture(event.pointerId); this.#drag = place(event); });
        listen('pointermove', event => { const [x, y] = place(event); this.#hover = [x, y]; if (this.#drag !== null) { this.#pan((this.#drag[0] - x) * this.#scale); this.#roll(this.#drag[1] - y); this.#drag = [x, y]; } this.isDirty = true; });
        listen('pointerup', () => { this.#drag = null; }); listen('pointerleave', () => { this.#hover = null; this.isDirty = true; });
        this.#observer = new ResizeObserver(() => { this.isDirty = true; this.draw(); }); this.#observer.observe(canvas);
    }

    get #scale() { return this.window / Math.max(1, this.#width - NAMES); }

    #pan(time) { if (!time) return; const end = Math.min(this.now, Math.max(this.window * .2, this.end + time)); this.isFollowing = end >= this.now; this.end = end; this.#tell(); }

    #roll(distance) { this.#scroll = Math.max(0, Math.min(this.#most, this.#scroll + distance)); this.isDirty = true; }

    /** Shows a message of a bus with a little time around it. */
    show(from, to) { const room = Math.max(2000, (to - from) * 1.3); this.window = Math.min(KEPT, room); this.isFollowing = false; this.end = (from + to + room) / 2; this.chosen = { from, to }; this.#tell(); }

    /** Stretches the time around a place: the last moment while the view follows it, or the middle. */
    zoom(factor, x = this.isFollowing ? this.#width : (NAMES + this.#width) / 2) {
        const before = this.end - (this.#width - x) * this.#scale; this.window = Math.min(KEPT, Math.max(2000, this.window * factor));
        if (!this.isFollowing) this.end = Math.min(this.now, before + (this.#width - x) * this.#scale);
        this.#tell();
    }

    follow(isFollowing) { this.isFollowing = isFollowing; if (isFollowing) { this.end = this.now; this.chosen = null; } this.#tell(); }
    #tell() { this.isDirty = true; this.host.changed(this.window, this.isFollowing); }

    advance(now) { if (now < this.now) this.isFollowing = true; this.now = now; if (this.isFollowing) this.end = now; this.isDirty = true; }

    draw() {
        if (!this.isDirty) return;
        this.isDirty = false;
        const { canvas } = this, ratio = devicePixelRatio || 1, width = this.#width = canvas.clientWidth, height = this.#height = canvas.clientHeight;
        if (!width || !height) return;
        if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) { canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio); }
        const c = canvas.getContext('2d'); c.setTransform(ratio, 0, 0, ratio, 0, 0); c.fillStyle = colors.screen; c.fillRect(0, 0, width, height); c.font = '11px Inter, sans-serif'; c.textBaseline = 'middle';
        const channels = this.host.channels(), from = this.end - this.window, x = time => NAMES + (time - from) / this.#scale, notes = channels.filter(item => item.marks).length, signals = channels.length - notes, row = Math.min(64, Math.max(26, (height - HEAD - notes * NOTES) / Math.max(1, signals)));
        this.#most = Math.max(0, notes * NOTES + signals * row - (height - HEAD)); this.#scroll = Math.min(this.#scroll, this.#most); let place = HEAD - this.#scroll, number = 0;
        this.#rows = channels.map(channel => { const size = channel.marks ? NOTES : row, item = { channel, top: place, size, color: channel.marks ? colors.marks : colors.series[number++ % colors.series.length] }; place += size; return item; });
        const step = niceStep(this.window / Math.max(2, (width - NAMES) / 110)); c.textAlign = 'center';
        for (let time = Math.max(0, Math.ceil(from / step)) * step; time <= this.end; time += step) { c.strokeStyle = colors.line; c.beginPath(); c.moveTo(x(time), HEAD); c.lineTo(x(time), height); c.stroke(); c.fillStyle = colors.faint; c.fillText(axisText(time, step), Math.max(NAMES + 24, Math.min(width - 28, x(time))), HEAD / 2); }
        if (this.chosen) { const left = Math.max(NAMES, x(this.chosen.from)), right = Math.min(width, x(this.chosen.to)); if (right > left) { c.fillStyle = colors.veil; c.fillRect(left, HEAD, right - left, height - HEAD); } }
        c.save(); c.beginPath(); c.rect(0, HEAD, width, height - HEAD); c.clip();
        this.#rows.forEach(({ channel, top, size: row, color }) => {
            const { name, trace } = channel, low = top + row - 6, high = top + 6; if (top > height || top + row < HEAD) return;
            c.fillStyle = colors.head; c.fillRect(0, top, NAMES, row - 1); c.fillStyle = color; c.fillRect(0, top, 3, row - 1);
            c.save(); c.beginPath(); c.rect(0, top, NAMES - 4, row); c.clip(); c.textAlign = 'left'; c.fillStyle = colors.text; c.fillText(name, 10, row > 40 ? top + row / 2 - 8 : top + row / 2);
            if (row > 40 && trace) { const { frequency, duty } = trace.measure(from, this.end); c.fillStyle = colors.faint; c.fillText(frequency ? `${frequencyText(frequency)} · ${Math.round(duty * 100)}%` : quantity((trace.volts[trace.at(this.end)] ?? 0).toFixed(2), 'V'), 10, top + row / 2 + 8); } c.restore();
            c.strokeStyle = colors.line; c.beginPath(); c.moveTo(0, top + row - .5); c.lineTo(width, top + row - .5); c.stroke();
            if (channel.marks) this.#notes(c, channel, from, x, top, width);
            if (trace?.times.length) this.#wave(c, trace, from, x, volts => low - Math.max(-.05, Math.min(1.1, volts / 5)) * (low - high), color, width, top, row);
        });
        c.restore();
        if (this.#most) { const room = height - HEAD, size = room * room / (room + this.#most); c.fillStyle = colors.bar; c.beginPath(); c.roundRect(width - 5, HEAD + (room - size) * this.#scroll / this.#most, 3, size, 2); c.fill(); }
        if (this.#hover && this.#hover[0] > NAMES) this.#showHover(c, from, width, height);
    }

    /** The bytes of a bus in boxes under its signals. */
    #notes(c, channel, from, x, top, width) {
        const { marks } = channel, middle = top + NOTES / 2 - .5, until = this.end; let low = 0, high = marks.length;
        while (low < high) { const half = low + high >> 1; if (marks[half].to < from) low = half + 1; else high = half; }
        c.save(); c.beginPath(); c.rect(NAMES, top, width - NAMES, NOTES); c.clip(); c.textAlign = 'center'; c.lineWidth = 1;
        // Marks thinner than a pixel become one stripe.
        for (let i = low, filled = -Infinity; i < marks.length && marks[i].from <= until; i++) {
            const mark = marks[i], left = x(mark.from), right = x(mark.to), size = right - left, color = colors.series[NOTE_COLORS[mark.kind] ?? NOTE_COLORS.byte];
            if (mark.from === mark.to) { if (left - filled < 2) continue; filled = left; c.fillStyle = color; c.fillRect(left - .75, top + 4, 1.5, NOTES - 9); continue; }
            if (size < 3) { if (right <= filled) continue; const start = Math.max(left, filled); filled = Math.max(right, start + 1); c.fillStyle = color + '99'; c.fillRect(start, top + 6, filled - start, NOTES - 13); continue; }
            filled = right; c.fillStyle = color + '2e'; c.strokeStyle = color; c.beginPath(); c.roundRect(left + .5, top + 3.5, Math.max(1, size - 1), NOTES - 8, 3); c.fill(); c.stroke();
            const text = this.#wordsOf(channel, mark).find(text => c.measureText(text).width < size - 5); if (text) { c.fillStyle = colors.text; c.fillText(text, (Math.max(left, NAMES) + Math.min(right, width)) / 2, middle); }
        }
        c.restore();
    }

    /** What stands in a box, from the longest text to the shortest one. */
    #wordsOf({ format, partOf }, { kind, value }) {
        if (kind === 'ack') return ['ACK', 'A']; if (kind === 'nack') return ['NACK', 'N'];
        if (kind === 'number') return [`ID ${byteText(value, 'hex')}`, byteText(value, 'hex')];
        if (kind === 'address') { const number = `0x${byteText(value >> 1, 'hex')}`, way = value & 1 ? 'R' : 'W', part = partOf?.(value >> 1); return [...part ? [`${part} ${number} ${way}`] : [], `${number} ${way}`, byteText(value >> 1, 'hex')]; }
        return [byteText(value, format)];
    }

    #wave(c, trace, from, x, y, color, width, top, row) {
        const { times, volts } = trace, first = Math.max(0, trace.at(from)), last = trace.at(this.end); if (last < 0) return;
        c.save(); c.beginPath(); c.rect(NAMES, top, width - NAMES, row); c.clip(); c.strokeStyle = color; c.lineWidth = 1.4; c.beginPath();
        if (last - first > (width - NAMES) * 3) {
            // More changes than pixels: a pixel shows from the lowest to the highest voltage in it.
            for (let px = NAMES, i = first; px < width; px++) { const until = from + (px + 1 - NAMES) * this.#scale; let low = volts[i], high = volts[i]; while (i < last && times[i + 1] <= until) { i++; low = Math.min(low, volts[i]); high = Math.max(high, volts[i]); } c.moveTo(px + .5, y(low) + .5); c.lineTo(px + .5, y(high) - .5); }
        } else { c.moveTo(Math.max(NAMES, x(times[first])), y(volts[first])); for (let i = first + 1; i <= last; i++) { c.lineTo(x(times[i]), y(volts[i - 1])); c.lineTo(x(times[i]), y(volts[i])); } c.lineTo(x(this.end), y(volts[last])); }
        c.stroke(); c.restore();
    }

    #showHover(c, from, width, height) {
        const [px, py] = this.#hover, time = from + (px - NAMES) * this.#scale, channel = this.#rows.find(({ top, size }) => py >= Math.max(top, HEAD) && py < top + size)?.channel; if (time < 0) return;
        c.strokeStyle = colors.cursor; c.beginPath(); c.moveTo(px, HEAD); c.lineTo(px, height); c.stroke();
        let text = timeText(time); const trace = channel?.trace, at = trace?.at(time) ?? -1;
        if (at >= 0) { text += ` · ${quantity(trace.volts[at].toFixed(2), 'V')}`; const next = trace.times[at + 1]; if (next) text += ` · ${timeText(next - trace.times[at])}`; }
        const mark = channel?.marks?.findLast(item => item.from <= time && item.to >= time);
        if (mark) text += ` · ${this.#wordsOf(channel, mark)[0]}${mark.kind === 'byte' || mark.kind === 'error' ? ` · 0x${byteText(mark.value, 'hex')} · ${mark.value}` : ''}`;
        const size = c.measureText(text).width + 14, left = Math.min(width - size - 4, px + 10); c.fillStyle = '#000d'; c.beginPath(); c.roundRect(left, Math.max(HEAD, py - 26), size, 20, 4); c.fill(); c.fillStyle = '#fff'; c.textAlign = 'left'; c.fillText(text, left + 7, Math.max(HEAD, py - 26) + 10.5);
    }

    dispose() { this.#abort.abort(); this.#observer.disconnect(); }
}
