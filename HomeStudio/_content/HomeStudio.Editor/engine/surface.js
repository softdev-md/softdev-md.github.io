// A canvas one can move and zoom: with the wheel, the middle or the right button, the space bar or two fingers. The plan and the diagram stand on it.
import { clamp } from './geometry.js';

export class Surface {
    scale = 1; left = 0; top = 0; width = 0; height = 0; dirty = true; isFitted = false; cursor = 'default';
    #pointers = new Map(); #pinch = null; #pan = null; #abort = null; #watch = null; #press = null; #limits;

    constructor(app, minimum, maximum) { this.app = app; this.#limits = [minimum, maximum]; }

    get isShown() { return !!this.canvas?.isConnected && this.width > 0; }

    attach(stage, canvas) {
        this.detach();
        this.canvas = canvas;
        this.context = canvas.getContext('2d');
        this.#abort = new AbortController();
        const listen = (type, listener, options) => canvas.addEventListener(type, listener, { signal: this.#abort.signal, ...options });
        listen('pointerdown', event => this.#down(event));
        listen('pointermove', event => this.#move(event));
        listen('pointerup', event => this.#up(event));
        listen('pointercancel', event => this.#up(event, true));
        listen('pointerleave', () => { if (!this.#press) this.leave?.(); });
        listen('dblclick', event => this.double?.(this.point(event), event));
        listen('contextmenu', event => event.preventDefault());
        listen('wheel', event => this.#wheel(event), { passive: false });
        listen('dragover', event => { if (this.dragOver?.(this.point(event), this.app.dragged)) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; } });
        listen('dragleave', () => this.leave?.());
        listen('drop', event => { event.preventDefault(); this.drop?.(this.point(event), this.app.dragged); });
        this.#watch = new ResizeObserver(() => this.#resize(stage));
        this.#watch.observe(stage);
        this.#resize(stage);
    }

    detach() { this.#abort?.abort(); this.#watch?.disconnect(); this.#pointers.clear(); this.#press = this.#pan = this.#pinch = null; }

    #resize(stage) {
        const { width, height } = stage.getBoundingClientRect();
        if (!width || !height) { this.width = 0; return; }
        const before = this.width ? { x: this.width, y: this.height } : null, ratio = window.devicePixelRatio || 1;
        [this.width, this.height, this.ratio] = [width, height, ratio];
        this.canvas.width = Math.round(width * ratio);
        this.canvas.height = Math.round(height * ratio);
        if (before) { this.left += (width - before.x) / 2; this.top += (height - before.y) / 2; }
        // What was fitted stays fitted until the user moves it.
        if (before && this.isFitted) this.refit(); else this.resized?.(!before);
        this.invalidate();
        // The canvas is empty after a change of its size: it is drawn at once so that it does not flash.
        this.render(performance.now());
    }

    invalidate() { this.dirty = true; this.app.request(); }
    x(value) { return this.left + value * this.scale; }
    y(value) { return this.top + value * this.scale; }

    point(event) {
        const box = this.canvas.getBoundingClientRect(), sx = event.clientX - box.left, sy = event.clientY - box.top;
        return { x: (sx - this.left) / this.scale, y: (sy - this.top) / this.scale, sx, sy };
    }

    zoomAt(factor, sx = this.width / 2, sy = this.height / 2) {
        this.isFitted = false;
        const scale = clamp(this.scale * factor, ...this.#limits), real = scale / this.scale;
        this.left = sx - (sx - this.left) * real;
        this.top = sy - (sy - this.top) * real;
        this.scale = scale;
        this.zoomed?.();
        this.invalidate();
    }

    fit(box, margin = 46, largest = this.#limits[1]) {
        if (!this.width) return false;
        const width = Math.max(box.right - box.left, .01), height = Math.max(box.bottom - box.top, .01);
        this.scale = clamp(Math.min((this.width - margin * 2) / width, (this.height - margin * 2) / height), this.#limits[0], Math.min(largest, this.#limits[1]));
        this.left = this.width / 2 - (box.left + box.right) / 2 * this.scale;
        this.top = this.height / 2 - (box.top + box.bottom) / 2 * this.scale;
        this.zoomed?.();
        this.invalidate();
        return true;
    }

    /** Moves so far that a box is seen. */
    show(box, margin = 40) {
        this.isFitted = false;
        const left = this.x(box.left), right = this.x(box.right), top = this.y(box.top), bottom = this.y(box.bottom);
        if (left < margin || right > this.width - margin) this.left += this.width / 2 - (left + right) / 2;
        if (top < margin || bottom > this.height - margin) this.top += this.height / 2 - (top + bottom) / 2;
        this.invalidate();
    }

    use(cursor) { if (this.cursor !== cursor) { this.cursor = cursor; if (this.canvas) this.canvas.style.cursor = cursor; } }

    #wheel(event) {
        event.preventDefault();
        const step = event.deltaMode === 1 ? 32 : 1;
        if (event.shiftKey && !event.ctrlKey) { this.isFitted = false; this.left -= (event.deltaX || event.deltaY) * step; this.invalidate(); return; }
        const { sx, sy } = this.point(event);
        this.zoomAt(Math.exp(-clamp(event.deltaY * step, -240, 240) * (event.ctrlKey ? .009 : .0016)), sx, sy);
        this.hover?.(this.point(event), event);
    }

    #down(event) {
        this.canvas.focus({ preventScroll: true });
        this.canvas.setPointerCapture(event.pointerId);
        this.#pointers.set(event.pointerId, this.point(event));
        if (this.#pointers.size === 2) {
            // The second finger ends what the first one has begun and zooms.
            if (this.#press) { this.cancel?.(); this.#press = null; }
            const [a, b] = [...this.#pointers.values()];
            this.#pinch = { distance: Math.hypot(a.sx - b.sx, a.sy - b.sy), x: (a.sx + b.sx) / 2, y: (a.sy + b.sy) / 2 };
            return;
        }
        const point = this.point(event);
        if (event.button === 1 || event.button === 2 || this.app.isPanning || this.pans?.(point)) {
            event.preventDefault();
            this.#pan = { x: point.sx, y: point.sy, cursor: this.cursor };
            this.use('grabbing');
            return;
        }
        if (event.button === 0) { this.#press = point; this.press?.(point, event); }
    }

    #move(event) {
        const point = this.point(event);
        if (this.#pointers.has(event.pointerId)) this.#pointers.set(event.pointerId, point);
        if (this.#pinch && this.#pointers.size === 2) {
            const [a, b] = [...this.#pointers.values()], distance = Math.hypot(a.sx - b.sx, a.sy - b.sy), x = (a.sx + b.sx) / 2, y = (a.sy + b.sy) / 2;
            this.left += x - this.#pinch.x; this.top += y - this.#pinch.y;
            this.zoomAt(distance / (this.#pinch.distance || 1), x, y);
            this.#pinch = { distance, x, y };
        } else if (this.#pan) {
            this.isFitted = false;
            this.left += point.sx - this.#pan.x; this.top += point.sy - this.#pan.y;
            Object.assign(this.#pan, { x: point.sx, y: point.sy });
            this.invalidate();
        } else if (this.#press) this.drag?.(point, this.#press, event);
        else this.hover?.(point, event);
    }

    #up(event, isCancelled = false) {
        this.#pointers.delete(event.pointerId);
        if (this.#pinch) { if (!this.#pointers.size) this.#pinch = null; return; }
        if (this.#pan) { this.use(this.#pan.cursor); this.#pan = null; return; }
        if (!this.#press) return;
        const start = this.#press;
        this.#press = null;
        isCancelled ? this.cancel?.() : this.release?.(this.point(event), start, event);
    }

    render(now) {
        if (!this.isShown) return;
        this.dirty = false;
        this.context.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
        this.draw(this.context, now);
    }
}
