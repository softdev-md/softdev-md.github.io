// The timeline: Blazor draws the rows, this file moves them. Zoom and scroll are two CSS variables, so they cost no rendering of the rows.
import { peaks } from './audio.js';
import { colour } from './theme.js';

const EDGE = 7;
const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600];

export function timecode(seconds, frameRate) {
    const whole = Math.max(1, Math.round(frameRate)), frames = Math.round(Math.abs(seconds) * frameRate), all = Math.floor(frames / whole), two = value => String(value).padStart(2, '0');
    return `${seconds < 0 && frames ? '-' : ''}${Math.floor(all / 3600)}:${two(Math.floor(all / 60) % 60)}:${two(all % 60)}:${two(frames % whole)}`;
}

export class Timeline {
    #abort = new AbortController(); #drag = null; #waves = new Map(); #frame = 0; #autoFit = true;
    pixels = 60; // for a second
    offset = 0;  // pixels scrolled to the right

    /** @param host { composition(), time(), seek(time, isFinal), send(name, ...values), wave(layer) } */
    constructor(root, host) {
        this.root = root; this.host = host; this.ruler = root.querySelector('[data-ruler]'); this.context = this.ruler.getContext('2d');
        const listen = (target, name, handler, options) => target.addEventListener(name, handler, { signal: this.#abort.signal, ...options });
        listen(root, 'pointerdown', event => this.#down(event));
        listen(root, 'pointermove', event => this.#move(event));
        listen(root, 'pointerup', () => this.#up());
        listen(root, 'pointercancel', () => this.#up());
        listen(root, 'wheel', event => this.#wheel(event), { passive: false });
        this.resizing = new ResizeObserver(() => { if (this.#autoFit) this.fit(); else this.apply(); });
        this.resizing.observe(this.ruler.parentElement);
        // The bars appear after the .NET side has drawn the rows.
        this.watching = new MutationObserver(() => this.#schedule());
        this.watching.observe(root, { childList: true, subtree: true });
        this.fit();
    }

    dispose() { this.#abort.abort(); this.resizing.disconnect(); this.watching.disconnect(); cancelAnimationFrame(this.#frame); }

    get width() { return this.ruler.parentElement.clientWidth; }

    fit() {
        const composition = this.host.composition();
        if (!composition || !this.width) return;
        this.#autoFit = true;
        this.pixels = Math.max(.05, (this.width - 24) / composition.duration); this.offset = -8;
        this.apply();
    }

    /** Zooms around a place of the screen, or around the playhead. */
    zoomTo(pixels, at) {
        const time = at === undefined ? this.host.time() : (at + this.offset) / this.pixels, place = at ?? Math.min(this.width * .9, Math.max(this.width * .1, time * this.pixels - this.offset)), composition = this.host.composition();
        this.#autoFit = false;
        this.pixels = Math.min(4000, Math.max((this.width - 24) / (composition?.duration ?? 10) * .5, pixels)); this.offset = time * this.pixels - place;
        this.apply();
    }

    apply() {
        const composition = this.host.composition();
        if (!composition) return;
        this.offset = Math.max(-8, Math.min(this.offset, Math.max(-8, composition.duration * this.pixels - this.width + 40)));
        this.root.style.setProperty('--tl-z', this.pixels); this.root.style.setProperty('--tl-x', this.offset + 'px');
        this.showTime();
        this.#paintRuler();
        this.#schedule();
    }

    showTime() {
        const composition = this.host.composition();
        if (!composition) return;
        const x = this.host.time() * this.pixels - this.offset;
        this.root.style.setProperty('--tl-head', x + 'px');
        this.root.classList.toggle('is-head-out', x < -6 || x > this.width);
    }

    /** Keeps the playhead in sight while it plays. */
    follow() { const x = this.host.time() * this.pixels - this.offset; if (!this.#autoFit && (x > this.width * .96 || x < 0)) { this.offset = this.host.time() * this.pixels - this.width * .08; this.apply(); } }

    reveal(time) { const x = time * this.pixels - this.offset; if (x < 0 || x > this.width) { this.offset = time * this.pixels - this.width / 2; this.apply(); } }

    // ───────── Ruler and waves

    #paintRuler() {
        const composition = this.host.composition(), c = this.context, ratio = devicePixelRatio || 1, width = this.width, height = this.ruler.clientHeight || 28;
        if (this.ruler.width !== Math.round(width * ratio) || this.ruler.height !== Math.round(height * ratio)) { this.ruler.width = Math.round(width * ratio); this.ruler.height = Math.round(height * ratio); }
        c.setTransform(ratio, 0, 0, ratio, 0, 0); c.clearRect(0, 0, width, height);
        const { frameRate, duration } = composition, frame = 1 / frameRate, steps = [...[1, 2, 5, 10].filter(count => count < frameRate / 2).map(count => count * frame), ...STEPS], step = steps.find(value => value * this.pixels >= 74) ?? 3600;
        const small = steps.filter(value => value < step && value * this.pixels >= 6 && Math.abs(step / value - Math.round(step / value)) < 1e-6)[0] ?? step, x = time => Math.round(time * this.pixels - this.offset) + .5;
        const from = composition.workStart || 0, to = composition.workEnd > from ? composition.workEnd : duration;
        c.fillStyle = colour('accent'); c.globalAlpha = .18; c.fillRect(x(from), 0, x(to) - x(from), 6); c.globalAlpha = 1; for (const at of [from, to]) c.fillRect(x(at) - 3, 0, 6, 6);
        c.strokeStyle = colour('tick'); c.fillStyle = colour('tick-text'); c.font = '10.5px Inter, "Segoe UI", sans-serif'; c.lineWidth = 1; c.beginPath();
        const first = Math.max(0, Math.floor(this.offset / this.pixels / small));
        for (let i = first; i * small <= Math.min(duration, (this.offset + width) / this.pixels) + 1e-6; i++) {
            const time = i * small, at = x(time), isLarge = Math.abs(time / step - Math.round(time / step)) < 1e-6;
            c.moveTo(at, height); c.lineTo(at, height - (isLarge ? 9 : 4));
            if (isLarge) c.fillText(step < 1 ? timecode(time, frameRate).slice(-5) : time >= 60 ? `${Math.floor(time / 60)}:${String(Math.round(time % 60)).padStart(2, '0')}` : `${Math.round(time)}s`, at + 4, height - 7);
        }
        c.stroke();
        for (const marker of composition.markers ?? []) { const at = x(marker.time); c.fillStyle = marker.color || '#f6d14b'; c.beginPath(); c.moveTo(at - 4, 8); c.lineTo(at + 4, 8); c.lineTo(at + 4, 13); c.lineTo(at, 18); c.lineTo(at - 4, 13); c.fill(); if (marker.text) { c.fillStyle = colour('marker-text') || c.fillStyle; c.fillText(marker.text, at + 7, 16); } }
        this.root.style.setProperty('--tl-end', duration * this.pixels - this.offset + 'px');
    }

    #schedule() { this.#frame ||= requestAnimationFrame(() => { this.#frame = 0; this.#paintWaves(); }); }

    #paintWaves() {
        const composition = this.host.composition();
        for (const canvas of this.root.querySelectorAll('canvas[data-wave]')) {
            const layer = composition?.byId.get(canvas.dataset.wave), width = Math.min(6000, Math.round(canvas.clientWidth)), height = canvas.clientHeight;
            if (!layer || width < 4 || !height) continue;
            const key = [layer.assetId, layer.kind, layer.in, layer.out, layer.speed, width, height, JSON.stringify(layer.properties)].join('|');
            if (canvas.painted === key) continue;
            canvas.painted = key;
            this.host.wave(layer).then(buffer => {
                if (!buffer || canvas.painted !== key) return;
                const rate = layer.kind === 'video' || layer.kind === 'audio' ? layer.speed / 100 : 1, values = peaks(buffer, Math.ceil(width / 2), layer.in * rate, (layer.out - layer.in) * rate), c = canvas.getContext('2d');
                canvas.width = width; canvas.height = height; c.fillStyle = 'rgba(255,255,255,.55)';
                values.forEach((value, i) => { const size = Math.max(1, Math.min(1, value * 1.1) * height); c.fillRect(i * 2, (height - size) / 2, 1.3, size); });
            }).catch(() => { });
        }
    }

    // ───────── Pointer

    #timeAt(event) { return (event.clientX - this.ruler.getBoundingClientRect().left + this.offset) / this.pixels; }

    #targets(moved) {
        const composition = this.host.composition(), times = [0, composition.duration, this.host.time(), ...(composition.markers ?? []).map(marker => marker.time)];
        for (const layer of composition.layers) if (!moved.has(layer.id)) times.push(layer.start + layer.in, layer.start + layer.out);
        return times;
    }

    /** The movement of a drag: by whole frames, and to a near edge, marker or the playhead. */
    #snapped(delta, points, targets, isFree) {
        const { frameRate } = this.host.composition();
        if (!isFree) {
            let best = null;
            for (const point of points) for (const target of targets) { const miss = target - point - delta; if (Math.abs(miss) * this.pixels < EDGE && (!best || Math.abs(miss) < Math.abs(best))) best = miss; }
            if (best !== null) return delta + best;
        }
        return Math.round((points[0] + delta) * frameRate) / frameRate - points[0];
    }

    #down(event) {
        if (event.button !== 0) return;
        const composition = this.host.composition(), target = event.target, start = this.#timeAt(event), keys = { shift: event.shiftKey, ctrl: event.ctrlKey || event.metaKey, alt: event.altKey };
        if (!composition) return;
        const capture = () => { this.root.setPointerCapture(event.pointerId); event.preventDefault(); };
        if (target.closest('[data-divider]')) { this.#drag = { kind: 'divider', x: event.clientX, width: this.root.querySelector('[data-info]').offsetWidth }; capture(); return; }
        if (target.closest('[data-ruler]')) {
            const y = event.offsetY, workStart = composition.workStart || 0, workEnd = composition.workEnd > workStart ? composition.workEnd : composition.duration, near = time => Math.abs((time - start) * this.pixels) < 7;
            this.#drag = y < 10 && near(workStart) ? { kind: 'work', edge: 'start' } : y < 10 && near(workEnd) ? { kind: 'work', edge: 'end' } : { kind: 'head' };
            capture(); this.#move(event); return;
        }
        const key = target.closest('[data-key]');
        if (key) {
            const { layer: layerId, path, key: time } = key.dataset, layer = composition.byId.get(layerId);
            this.host.send('TimelineKeyPressed', layerId, path, +time, keys.shift || keys.ctrl);
            this.#drag = { kind: 'keys', start, points: [layer.start + +time], targets: this.#targets(new Set()), layerId }; capture(); return;
        }
        const bar = target.closest('[data-bar]');
        if (bar) {
            const layer = composition.byId.get(bar.dataset.bar);
            this.host.send('TimelineLayerPressed', layer.id, keys.shift, keys.ctrl);
            if (layer.locked) return;
            const part = target.closest('[data-part]')?.dataset.part ?? 'move', edges = [layer.start + layer.in, layer.start + layer.out];
            this.#drag = { kind: part, start, layerId: layer.id, isPlain: !keys.shift && !keys.ctrl, points: part === 'in' ? [edges[0]] : part === 'out' ? [edges[1]] : edges, targets: this.#targets(new Set([layer.id])) }; capture(); return;
        }
        const grip = target.closest('[data-grip]');
        if (grip) { this.#drag = { kind: 'order', layerId: grip.dataset.grip, y: event.clientY, isWaiting: true, isPlain: !keys.shift && !keys.ctrl }; this.host.send('TimelineLayerPressed', grip.dataset.grip, keys.shift, keys.ctrl); return; }
        if (target.closest('[data-tracks]')) { const box = this.root.getBoundingClientRect(); this.#drag = { kind: 'marquee', x: event.clientX - box.left, y: event.clientY - box.top, isAdding: keys.shift || keys.ctrl, start }; capture(); }
    }

    #move(event) {
        const drag = this.#drag;
        if (!drag) { if (event.target.dataset?.ruler !== undefined) event.target.style.cursor = event.offsetY < 10 ? 'ew-resize' : 'default'; return; }
        const composition = this.host.composition(), time = this.#timeAt(event);
        switch (drag.kind) {
            case 'divider': this.root.style.setProperty('--tl-info', Math.max(220, Math.min(this.root.clientWidth * .75, drag.width + event.clientX - drag.x)) + 'px'); return;
            case 'head': { const at = Math.min(composition.duration - 1 / composition.frameRate, Math.max(0, event.shiftKey ? time + this.#snapped(0, [time], this.#targets(new Set()), false) : time)); this.host.seek(Math.round(at * composition.frameRate) / composition.frameRate, false); return; }
            case 'work': this.host.send('TimelineWorkArea', drag.edge, Math.min(composition.duration, Math.max(0, Math.round(time * composition.frameRate) / composition.frameRate)), false); drag.last = time; return;
            case 'order': this.#order(event); return;
            case 'marquee': { const box = this.root.getBoundingClientRect(), frame = this.root.querySelector('[data-marquee]'), x = event.clientX - box.left, y = event.clientY - box.top; if (!drag.isMoved && Math.hypot(x - drag.x, y - drag.y) < 4) return; drag.isMoved = true; Object.assign(frame.style, { display: 'block', left: Math.min(x, drag.x) + 'px', top: Math.min(y, drag.y) + 'px', width: Math.abs(x - drag.x) + 'px', height: Math.abs(y - drag.y) + 'px' }); return; }
        }
        const raw = time - drag.start;
        if (!drag.isMoved && Math.abs(raw * this.pixels) < 3) return;
        drag.isMoved = true;
        const delta = this.#snapped(raw, drag.points, drag.targets, event.ctrlKey);
        if (delta === drag.delta) return;
        drag.delta = delta;
        this.host.send('TimelineDragged', drag.kind, drag.layerId, delta, false);
    }

    #rows() { return [...this.root.querySelectorAll('[data-row]')]; }

    #order(event) {
        const drag = this.#drag;
        if (drag.isWaiting) { if (Math.abs(event.clientY - drag.y) < 5) return; drag.isWaiting = false; this.root.setPointerCapture(event.pointerId); this.root.classList.add('is-ordering'); }
        const rows = this.#rows(), index = rows.findIndex(row => { const box = row.getBoundingClientRect(); return event.clientY < box.top + Math.min(box.height, 26) / 2; }), row = index < 0 ? rows.at(-1) : rows[index];
        drag.before = index < 0 ? null : rows[index].dataset.row;
        const line = this.root.querySelector('[data-order]'), box = row.getBoundingClientRect(), base = this.root.getBoundingClientRect();
        Object.assign(line.style, { display: 'block', top: (index < 0 ? box.bottom : box.top) - base.top - 1 + 'px' });
    }

    #up() {
        const drag = this.#drag;
        this.#drag = null;
        if (!drag) return;
        if (drag.isPlain && !drag.isMoved && (drag.isWaiting ?? true)) this.host.send('TimelineLayerClicked', drag.layerId);
        if (drag.kind === 'head') this.host.seek(this.host.time(), true);
        else if (drag.kind === 'work') this.host.send('TimelineWorkArea', drag.edge, null, true);
        else if (drag.kind === 'order') { this.root.classList.remove('is-ordering'); this.root.querySelector('[data-order]').style.display = 'none'; if (!drag.isWaiting) this.host.send('TimelineOrdered', drag.layerId, drag.before); }
        else if (drag.kind === 'marquee') {
            const frame = this.root.querySelector('[data-marquee]');
            if (!drag.isMoved) { this.host.send('TimelineCleared'); return; }
            const area = frame.getBoundingClientRect(), hits = [...this.root.querySelectorAll('[data-key]')].filter(key => { const box = key.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2; return x >= area.left && x <= area.right && y >= area.top && y <= area.bottom; });
            frame.style.display = 'none';
            this.host.send('TimelineKeysFramed', hits.map(({ dataset }) => ({ layerId: dataset.layer, path: dataset.path, time: +dataset.key })), drag.isAdding);
        } else if (drag.isMoved) this.host.send('TimelineDragged', drag.kind, drag.layerId, drag.delta ?? 0, true);
    }

    #wheel(event) {
        const left = this.ruler.getBoundingClientRect().left;
        if (event.ctrlKey || event.altKey) { event.preventDefault(); this.zoomTo(this.pixels * Math.exp(-Math.sign(event.deltaY) * Math.min(80, Math.abs(event.deltaY)) * .004), Math.max(0, event.clientX - left)); return; }
        const across = event.shiftKey ? event.deltaY || event.deltaX : event.deltaX;
        if (across && event.clientX > left) { event.preventDefault(); this.#autoFit = false; this.offset += across; this.apply(); }
    }
}
