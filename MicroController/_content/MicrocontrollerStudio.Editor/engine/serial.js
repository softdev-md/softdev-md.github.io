// The monitor of a serial port: the text a board has sent, and a graph of the numbers in it.
const LIMIT = 200000, POINTS = 1000, COLORS = ['#62a0ff', '#4cc38a', '#f5a524', '#ff7b74', '#b07cff', '#35c5d8', '#ff8fc7', '#f2e24b'];

/** What a board has sent: the text and the series of numbers. */
export class SerialLog {
    text = ''; series = new Map(); count = 0; #line = ''; #decoder = new TextDecoder();

    /** Takes bytes and gives them as a text. */
    add(bytes) {
        const text = this.#decoder.decode(bytes, { stream: true });
        this.text += text; if (this.text.length > LIMIT) this.text = this.text.slice(this.text.indexOf('\n', this.text.length - LIMIT * .8) + 1);
        const lines = (this.#line + text).split('\n'); this.#line = lines.pop().slice(-400);
        for (const line of lines) this.#read(line);
        return text;
    }

    // As the plotter of Arduino IDE: numbers with commas, spaces or tabs between them; a name may stand before a number: 'speed:12'.
    #read(line) {
        const values = [...line.trim().matchAll(/(?:([\p{L}_][\p{L}\w ]*?)\s*[:=]?\s*)?(-?\d+(?:\.\d+)?)/gu)];
        if (!values.length || values.length > 12) return;
        this.count++;
        values.forEach(([, name, value], i) => { const key = name?.trim() || `${i + 1}`; let list = this.series.get(key); if (!list) { if (this.series.size >= 8) return; this.series.set(key, list = []); } list.push([this.count, Number(value)]); if (list.length > POINTS) list.shift(); });
    }

    clear() { this.text = this.#line = ''; this.series.clear(); this.count = 0; }
}

/** Shows a log in the panel. */
export class SerialView {
    #isBottom = true; #abort = new AbortController(); #observer;
    constructor(output, canvas) {
        this.output = output; this.canvas = canvas; this.log = null; this.isPlot = false;
        output.addEventListener('scroll', () => { this.#isBottom = output.scrollTop + output.clientHeight >= output.scrollHeight - 24; }, { signal: this.#abort.signal, passive: true });
        this.#observer = new ResizeObserver(() => this.draw()); this.#observer.observe(canvas.parentElement);
    }

    show(log, isPlot) { this.log = log; this.isPlot = isPlot; this.output.textContent = log?.text ?? ''; this.#isBottom = true; this.#follow(); this.draw(); }

    add(text) {
        this.output.append(text);
        if (this.output.childNodes.length > 400) this.output.textContent = this.log.text;
        this.#follow(); this.isDirty = true;
    }

    #follow() { if (this.#isBottom) this.output.scrollTop = this.output.scrollHeight; }

    draw() {
        this.isDirty = false;
        if (!this.isPlot || !this.log) return;
        const { canvas } = this, ratio = devicePixelRatio || 1, width = canvas.clientWidth, height = canvas.clientHeight;
        if (!width || !height) return;
        if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) { canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio); }
        const c = canvas.getContext('2d'); c.setTransform(ratio, 0, 0, ratio, 0, 0); c.clearRect(0, 0, width, height); c.font = '11px Inter, sans-serif'; c.textBaseline = 'middle';
        const { series, count } = this.log, all = [...series.values()].flat(), left = 48, right = width - 10, top = 22, bottom = height - 10;
        if (!all.length) return;
        let least = Infinity, most = -Infinity; for (const [, value] of all) { least = Math.min(least, value); most = Math.max(most, value); }
        if (least === most) { least--; most++; }
        const step = niceStep((most - least) / Math.max(2, Math.floor((bottom - top) / 34))), from = Math.floor(least / step) * step, to = Math.ceil(most / step) * step, y = value => bottom - (value - from) / (to - from) * (bottom - top), first = Math.max(1, count - POINTS + 1), x = index => left + (index - first) / Math.max(20, count - first) * (right - left);
        c.textAlign = 'right';
        for (let value = from; value <= to + step / 2; value += step) { c.strokeStyle = '#2b2b30'; c.beginPath(); c.moveTo(left, y(value)); c.lineTo(right, y(value)); c.stroke(); c.fillStyle = '#85858d'; c.fillText(String(+value.toFixed(6)), left - 6, y(value)); }
        c.textAlign = 'left'; c.lineWidth = 1.6; c.lineJoin = 'round'; let place = left;
        [...series].forEach(([name, list], i) => {
            c.strokeStyle = c.fillStyle = COLORS[i]; c.beginPath(); for (const [index, value] of list) if (index >= first) c.lineTo(x(index), y(value)); c.stroke();
            const label = `${name}: ${list.at(-1)[1]}`; c.fillRect(place, 7, 8, 8); c.fillStyle = '#d5d5da'; c.fillText(label, place + 12, 11.5); place += c.measureText(label).width + 28;
        });
    }

    dispose() { this.#abort.abort(); this.#observer.disconnect(); }
}

/** 1, 2 or 5 by a power of ten, not less than the value. */
export function niceStep(value) { const power = 10 ** Math.floor(Math.log10(value)), rest = value / power; return (rest <= 1 ? 1 : rest <= 2 ? 2 : rest <= 5 ? 5 : 10) * power; }
