// The charts of the processes. They stand one under another with the same time axis, so the line under the pointer goes through all of them.
import { colour } from './theme.js';
import { fade } from './paint.js';

const charts = new Map();
let pointed = null, tip = null;

export const ticksOf = (low, high, count) => {
    const span = high - low || 1, raw = span / count, power = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].find(value => value * power >= raw) * power, ticks = [];
    for (let value = Math.ceil(low / step - 1e-6) * step; value <= high + step * 1e-6; value += step) ticks.push(Math.round(value * 1e6) / 1e6);
    return { ticks, step };
};
const hourOf = time => { const minutes = Math.round(time / 60) % 1440; return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`; };

export function drawChart(app, canvas, data) {
    const known = charts.get(canvas), chart = known ?? { app, canvas };
    chart.data = data;
    if (!known) {
        charts.set(canvas, chart);
        for (const other of charts.keys()) if (!other.isConnected) charts.delete(other);
        new ResizeObserver(() => draw(chart)).observe(canvas);
        canvas.addEventListener('pointermove', event => point(chart, event.offsetX, event));
        canvas.addEventListener('pointerleave', () => { pointed = null; tip?.remove(); redraw(); });
        canvas.addEventListener('blur', () => { pointed = null; tip?.remove(); redraw(); });
        canvas.addEventListener('keydown', event => {
            const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
            if (!step) return;
            event.preventDefault(); event.stopPropagation();
            const { times } = chart.data, at = pointed === null ? times.length - 1 : nearest(times, pointed) + step, box = canvas.getBoundingClientRect();
            pointed = times[Math.max(0, Math.min(times.length - 1, at))];
            showTip(chart, box.left + chart.x(pointed), box.top + 20); redraw();
        });
    }
    draw(chart);
}

export const redraw = () => { for (const chart of charts.values()) if (chart.canvas.isConnected) draw(chart); };
window.addEventListener('ws-theme', redraw);

const nearest = (times, time) => times.reduce((best, value, i) => Math.abs(value - time) < Math.abs(times[best] - time) ? i : best, 0);

function point(chart, x, event) {
    const { data, left, right } = chart;
    if (!data.times.length || x < left - 6) { pointed = null; tip?.remove(); redraw(); return; }
    pointed = data.times[nearest(data.times, data.from + (Math.min(x, right) - left) / (right - left) * (data.to - data.from))];
    showTip(chart, event.clientX, event.clientY);
    redraw();
}

function showTip(chart, x, y) {
    const { data, app } = chart, at = nearest(data.times, pointed);
    tip ??= Object.assign(document.createElement('div'), { className: 'chart-tip' });
    tip.replaceChildren(Object.assign(document.createElement('b'), { textContent: hourOf(pointed) }));
    for (const series of data.series) {
        const value = series.values[at];
        if (value === null || value === undefined) continue;
        const row = document.createElement('span'), mark = document.createElement('i'), name = document.createElement('em'), number = document.createElement('strong');
        mark.style.setProperty('--color', colorOf(series)); name.textContent = series.name;
        number.textContent = data.kind === 'lanes' ? `${app.number(value * 100, 0)}%` : `${app.number(value, Math.abs(value) < 10 ? 2 : Math.abs(value) < 1000 ? 1 : 0)} ${data.unit}`;
        row.append(mark, name, number); tip.append(row);
    }
    if (!tip.isConnected) document.body.append(tip);
    const box = tip.getBoundingClientRect();
    tip.style.left = `${x + 16 + box.width > innerWidth ? x - box.width - 14 : x + 16}px`;
    tip.style.top = `${Math.max(4, Math.min(y - box.height / 2, innerHeight - box.height - 4))}px`;
}

const colorOf = series => series.color < 0 ? colour('text-3') : colour('series-' + (series.color + 1));

function draw(chart) {
    const { canvas, data, app } = chart, width = canvas.clientWidth, height = canvas.clientHeight, ratio = window.devicePixelRatio || 1;
    if (!width || !height || !data) return;
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) { canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio); }
    const context = canvas.getContext('2d'), isLanes = data.kind === 'lanes', left = chart.left = isLanes ? Math.min(150, width * .38) : 44, right = chart.right = width - 10, top = 6, bottom = height - 18, x = chart.x = time => left + (time - data.from) / (data.to - data.from || 1) * (right - left);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    context.font = `400 10.5px ${colour('font')}`; context.textBaseline = 'middle';
    // The hours below.
    const hours = [1, 2, 3, 6, 12, 24].find(step => (right - left) / ((data.to - data.from) / 3600 / step) > 54) ?? 24;
    context.textAlign = 'center'; context.lineWidth = 1;
    for (let time = Math.ceil(data.from / 3600 / hours) * hours * 3600; time <= data.to; time += hours * 3600) {
        context.strokeStyle = colour('chart-grid'); context.beginPath(); context.moveTo(Math.round(x(time)) + .5, top); context.lineTo(Math.round(x(time)) + .5, bottom); context.stroke();
        context.fillStyle = colour('text-3'); context.fillText(hourOf(time), Math.min(Math.max(x(time), left + 12), right - 12), height - 7);
    }
    if (isLanes) lanes(context, chart, x, left, right, top, bottom); else lines(context, chart, x, left, right, top, bottom);
    if (pointed !== null && pointed >= data.from && pointed <= data.to) { const at = Math.round(x(pointed)) + .5; context.strokeStyle = colour('text-3'); context.lineWidth = 1; context.beginPath(); context.moveTo(at, top); context.lineTo(at, bottom); context.stroke(); }
}

function lines(context, { data, app }, x, left, right, top, bottom) {
    const values = data.series.flatMap(series => series.values).filter(value => value !== null);
    let low = data.minimum ?? Math.min(...values), high = data.maximum ?? Math.max(...values);
    if (!values.length) [low, high] = [0, 1];
    if (high - low < 1e-6) high = low + 1;
    const pad = (high - low) * .08;
    if (data.minimum === null || data.minimum === undefined) low -= pad;
    if (data.maximum === null || data.maximum === undefined) high += pad;
    const y = value => bottom - (value - low) / (high - low) * (bottom - top), { ticks, step } = ticksOf(low, high, 4), digits = step < .1 ? 2 : step < 1 ? 1 : step % 1 ? 1 : 0, isLarge = high >= 10000;
    for (const tick of ticks) {
        const at = Math.round(y(tick)) + .5;
        context.strokeStyle = colour('chart-grid'); context.lineWidth = 1; context.beginPath(); context.moveTo(left, at); context.lineTo(right, at); context.stroke();
        context.fillStyle = colour('text-3'); context.textAlign = 'right'; context.fillText(isLarge ? `${app.number(tick / 1000, 1)}k` : app.number(tick, digits), left - 6, at);
    }
    context.save(); context.beginPath(); context.rect(left, top - 3, right - left + 6, bottom - top + 6); context.clip();
    context.lineJoin = context.lineCap = 'round';
    for (const series of data.series) {
        const color = colorOf(series), path = new Path2D(), fill = new Path2D();
        let isOpen = false, first = 0, last = 0;
        series.values.forEach((value, i) => {
            if (value === null) { isOpen = false; return; }
            const px = x(data.times[i]), py = y(value);
            if (isOpen) { path.lineTo(px, py); fill.lineTo(px, py); } else { path.moveTo(px, py); fill.moveTo(px, bottom); fill.lineTo(px, py); first = px; }
            isOpen = true; last = px;
        });
        if (series.isFilled) { fill.lineTo(last, bottom); fill.lineTo(first, bottom); context.fillStyle = fade(color, .1); context.fill(fill); }
        context.strokeStyle = color; context.lineWidth = 2; context.stroke(path);
    }
    context.restore();
    if (pointed === null) return;
    const at = nearest(data.times, pointed);
    for (const series of data.series) { const value = series.values[at]; if (value === null || value === undefined) continue; context.beginPath(); context.arc(x(data.times[at]), y(value), 4, 0, Math.PI * 2); context.fillStyle = colorOf(series); context.fill(); context.strokeStyle = colour('panel'); context.lineWidth = 2; context.stroke(); }
}

/** Every device has a lane: a bar while it works, as high as its level. */
function lanes(context, { data }, x, left, right, top, bottom) {
    const height = (bottom - top) / data.series.length, tall = Math.min(12, height - 5);
    data.series.forEach((series, row) => {
        const base = top + height * (row + 1) - (height - tall) / 2;
        context.textAlign = 'left'; context.fillStyle = colour('text-2');
        let name = series.name;
        while (name.length > 2 && context.measureText(name).width > left - 14) name = name.slice(0, name.endsWith('…') ? -2 : -1).trimEnd() + '…';
        context.fillText(name, 6, top + height * (row + .5));
        context.strokeStyle = colour('chart-grid'); context.lineWidth = 1; context.beginPath(); context.moveTo(left, Math.round(base) + .5); context.lineTo(right, Math.round(base) + .5); context.stroke();
        context.fillStyle = colorOf(series);
        for (let i = 0; i < data.times.length; i++) {
            const level = series.values[i];
            if (!level || level < .02) continue;
            let end = i;
            while (end + 1 < data.times.length && Math.abs((series.values[end + 1] ?? 0) - level) < .02) end++;
            const from = x(data.times[i]), to = x(Math.min(data.times[end] + 300, data.to)), size = Math.max(2, tall * level);
            context.beginPath(); context.roundRect(from, base - size, Math.max(1.5, to - from), size, size > 4 && to - from > 4 ? [2, 2, 0, 0] : 0); context.fill();
            i = end;
        }
    });
}
