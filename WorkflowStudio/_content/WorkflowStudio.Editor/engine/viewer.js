// The composition viewer: zoom and pan, the frame of the selection with its handles, guides, and the tools that draw on the frame.
import { cornersOf, drawnLayers, isActive, parentMatrix, pointOf, projection, worldMatrix } from './compositor.js';
import { valueOf } from './evaluate.js';
import { multiply, unprojectVector } from './matrix.js';

const HANDLE = 5, HIT = 11, BLUE = '#4d90ff', DEGREES = 180 / Math.PI;
const SNAP = 7;

export class Viewer {
    #stage; #canvas; #overlay; #context; #drag = null; #bounds = new Map(); #pen = null; #guides = []; #abort = new AbortController();
    zoom = 0; // 0 fits the frame into the panel
    pan = [0, 0];
    tool = 'select';
    selection = [];
    options = { guides: false, grid: false, thirds: false, path: true };

    /** @param host { composition(), project(), time(), bounds(layer), changed(change), select(ids, add), created(kind, data), edit(id), zoomed(value), redraw() } */
    constructor(stage, canvas, overlay, host) {
        this.#stage = stage; this.#canvas = canvas; this.#overlay = overlay; this.#context = overlay.getContext('2d'); this.host = host;
        const listen = (target, name, handler, options) => target.addEventListener(name, handler, { signal: this.#abort.signal, ...options });
        listen(stage, 'pointerdown', event => this.#down(event));
        listen(stage, 'pointermove', event => this.#move(event));
        listen(stage, 'pointerup', event => this.#up(event));
        listen(stage, 'pointercancel', event => this.#up(event));
        listen(stage, 'dblclick', event => this.#double(event));
        listen(stage, 'wheel', event => this.#wheel(event), { passive: false });
        listen(stage, 'contextmenu', event => event.preventDefault());
        this.resizing = new ResizeObserver(() => this.layout());
        this.resizing.observe(stage);
        this.#touches = new Map();
    }

    #touches;

    dispose() { this.#abort.abort(); this.resizing.disconnect(); }

    // ───────── Place of the frame on the screen

    get fit() {
        const composition = this.host.composition(), margin = this.#stage.clientWidth < 500 ? 12 : 28;
        return composition ? Math.max(.01, Math.min((this.#stage.clientWidth - margin) / composition.width, (this.#stage.clientHeight - margin) / composition.height)) : 1;
    }

    get scale() { return this.zoom || this.fit; }

    layout() {
        const composition = this.host.composition();
        if (!composition) return;
        const { clientWidth, clientHeight } = this.#stage, scale = this.scale, width = composition.width * scale, height = composition.height * scale, ratio = devicePixelRatio || 1;
        this.left = (clientWidth - width) / 2 + this.pan[0]; this.top = (clientHeight - height) / 2 + this.pan[1];
        Object.assign(this.#canvas.style, { width: width + 'px', height: height + 'px', left: this.left + 'px', top: this.top + 'px' });
        if (this.#overlay.width !== Math.round(clientWidth * ratio) || this.#overlay.height !== Math.round(clientHeight * ratio)) { this.#overlay.width = Math.round(clientWidth * ratio); this.#overlay.height = Math.round(clientHeight * ratio); }
        this.draw();
        this.host.zoomed(scale, this.zoom === 0);
    }

    setZoom(value, x = this.#stage.clientWidth / 2, y = this.#stage.clientHeight / 2) {
        const before = this.scale;
        if (!value) { this.zoom = 0; this.pan = [0, 0]; this.layout(); return; }
        const next = Math.min(32, Math.max(.02, value)), k = next / before, middleX = this.#stage.clientWidth / 2, middleY = this.#stage.clientHeight / 2;
        this.pan = [(this.pan[0] + middleX - x) * k - middleX + x, (this.pan[1] + middleY - y) * k - middleY + y];
        this.zoom = next;
        this.layout();
    }

    #toFrame(event) { const box = this.#stage.getBoundingClientRect(); return [(event.clientX - box.left - this.left) / this.scale, (event.clientY - box.top - this.top) / this.scale]; }
    #toScreen = ([x, y]) => [this.left + x * this.scale, this.top + y * this.scale];

    // ───────── Drawing

    /** The measured contents are kept until the project or the time changes. */
    invalidate() { this.#bounds.clear(); }

    #boxOf(layer) {
        if (!this.#bounds.has(layer.id)) this.#bounds.set(layer.id, this.host.bounds(layer));
        return this.#bounds.get(layer.id);
    }

    #cornersOf(layer) {
        const box = this.#boxOf(layer);
        return box ? cornersOf(this.host.composition(), layer, this.host.time(), box) : null;
    }

    draw() {
        const c = this.#context, composition = this.host.composition(), ratio = devicePixelRatio || 1;
        c.setTransform(ratio, 0, 0, ratio, 0, 0);
        c.clearRect(0, 0, this.#overlay.width, this.#overlay.height);
        if (!composition || this.left === undefined) return;
        const { width, height } = composition, line = (x1, y1, x2, y2) => { const [a, b] = this.#toScreen([x1, y1]), [d, e] = this.#toScreen([x2, y2]); c.beginPath(); c.moveTo(Math.round(a) + .5, Math.round(b) + .5); c.lineTo(Math.round(d) + .5, Math.round(e) + .5); c.stroke(); };
        c.lineWidth = 1;
        if (this.options.grid) { c.strokeStyle = '#4d90ff38'; const step = Math.max(10, Math.round(Math.min(width, height) / 18 / 10) * 10); for (let x = width / 2 % step; x < width; x += step) line(x, 0, x, height); for (let y = height / 2 % step; y < height; y += step) line(0, y, width, y); }
        if (this.options.thirds) { c.strokeStyle = '#ffffff60'; for (const k of [1 / 3, 2 / 3]) { line(width * k, 0, width * k, height); line(0, height * k, width, height * k); } }
        if (this.options.guides) {
            c.strokeStyle = '#ffffff90';
            for (const k of [.05, .1]) { const [x, y] = this.#toScreen([width * k, height * k]); c.strokeRect(Math.round(x) + .5, Math.round(y) + .5, width * (1 - 2 * k) * this.scale, height * (1 - 2 * k) * this.scale); }
            line(width / 2 - width * .02, height / 2, width / 2 + width * .02, height / 2); line(width / 2, height / 2 - width * .02, width / 2, height / 2 + width * .02);
        }
        c.strokeStyle = '#ff4fd0';
        for (const [axis, at] of this.#guides) axis === 'x' ? line(at, 0, at, height) : line(0, at, width, at);
        if (!this.isPlaying) for (const layer of this.selection.filter(id => id !== this.hidden).map(id => composition.byId.get(id)).filter(Boolean)) this.#drawSelected(layer, this.selection.length === 1);
        if (this.#pen) this.#drawPen();
        if (this.#drag?.kind === 'shape' || this.#drag?.kind === 'marquee') { const { from, to } = this.#drag, [x, y] = this.#toScreen(from), [x2, y2] = this.#toScreen(to); c.strokeStyle = BLUE; c.setLineDash([4, 3]); c.strokeRect(x, y, x2 - x, y2 - y); c.setLineDash([]); }
    }

    #drawSelected(layer, isSingle) {
        const time = this.host.time();
        if (['audio', 'music', 'sound', 'camera'].includes(layer.kind) || !isActive(layer, time)) return;
        const corners = this.#cornersOf(layer), c = this.#context;
        if (!corners) return;
        const points = corners.map(this.#toScreen);
        c.strokeStyle = BLUE; c.lineWidth = 1.25; c.beginPath(); points.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.closePath(); c.stroke();
        if (isSingle && this.options.path) this.#drawPath(layer);
        if (!isSingle || layer.locked) return;
        const handles = this.#handles(points);
        c.fillStyle = '#fff'; c.strokeStyle = BLUE;
        for (const { name, at: [x, y] } of handles) {
            if (name === 'rotate') { const [tx, ty] = middle(points[0], points[1]); c.beginPath(); c.moveTo(tx, ty); c.lineTo(x, y); c.stroke(); c.beginPath(); c.arc(x, y, HANDLE, 0, 7); c.fill(); c.stroke(); }
            else { c.beginPath(); c.rect(x - 3.5, y - 3.5, 7, 7); c.fill(); c.stroke(); }
        }
        const [ax, ay] = this.#toScreen(this.#anchorOf(layer));
        c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.beginPath(); c.arc(ax, ay, 4, 0, 7); c.moveTo(ax - 8, ay); c.lineTo(ax + 8, ay); c.moveTo(ax, ay - 8); c.lineTo(ax, ay + 8); c.stroke(); c.lineWidth = 1;
    }

    #anchorOf(layer) {
        const composition = this.host.composition(), time = this.host.time(), [x, y] = valueOf(layer, 'transform.anchor', time - layer.start);
        return pointOf(composition, multiply(projection(composition, layer.threeD, time), worldMatrix(composition, layer, time)), x, y);
    }

    #drawPath(layer) {
        const keyframes = layer.properties?.['transform.position']?.keyframes, composition = this.host.composition(), c = this.#context;
        if (!keyframes || keyframes.length < 2) return;
        const from = Math.max(keyframes[0].time, layer.in), to = Math.min(keyframes.at(-1).time, layer.out), steps = Math.min(240, Math.max(8, Math.round((to - from) * composition.frameRate)));
        const at = local => { const time = layer.start + local, matrix = multiply(projection(composition, layer.threeD, time), parentMatrix(composition, layer, time)), [x, y] = valueOf(layer, 'transform.position', local); return this.#toScreen(pointOf(composition, matrix, x, y)); };
        c.fillStyle = '#ffffffb0';
        for (let i = 0; i <= steps; i++) { const [x, y] = at(from + (to - from) * i / steps); c.fillRect(x - .75, y - .75, 1.5, 1.5); }
        c.strokeStyle = '#fff'; c.fillStyle = BLUE;
        for (const { time } of keyframes) { const [x, y] = at(time); c.beginPath(); c.rect(x - 3, y - 3, 6, 6); c.fill(); c.stroke(); }
    }

    #handles(points) {
        const [a, b, d, e] = points, top = middle(a, b), bottom = middle(d, e), length = Math.hypot(top[0] - bottom[0], top[1] - bottom[1]) || 1;
        return [
            { name: 'corner', at: a }, { name: 'corner', at: b }, { name: 'corner', at: d }, { name: 'corner', at: e },
            { name: 'vertical', at: top }, { name: 'horizontal', at: middle(b, d) }, { name: 'vertical', at: bottom }, { name: 'horizontal', at: middle(e, a) },
            { name: 'rotate', at: [top[0] + (top[0] - bottom[0]) / length * 24, top[1] + (top[1] - bottom[1]) / length * 24] },
        ];
    }

    // ───────── Pointer

    #layerAt(x, y) {
        const composition = this.host.composition(), time = this.host.time(), layers = drawnLayers(composition, time).reverse().filter(layer => !layer.locked && layer.kind !== 'adjustment');
        const area = corners => Math.abs(corners.reduce((sum, [px, py], i) => { const [qx, qy] = corners[(i + 1) % 4]; return sum + px * qy - qx * py; }, 0) / 2), whole = composition.width * composition.height;
        const hits = layers.map(layer => ({ layer, corners: this.#cornersOf(layer) })).filter(({ corners }) => corners && contains(corners, x, y));
        return (hits.find(({ corners }) => area(corners) < whole * .9) ?? hits[0])?.layer ?? null;
    }

    #down(event) {
        if (event.target.closest?.('[data-editor]')) return;
        this.#touches.set(event.pointerId, [event.clientX, event.clientY]);
        if (this.#touches.size === 2) { this.#startPinch(); return; }
        this.#stage.setPointerCapture(event.pointerId);
        const [x, y] = this.#toFrame(event), screen = [event.clientX, event.clientY], composition = this.host.composition(), time = this.host.time();
        if (!composition) return;
        if (event.button === 1 || this.tool === 'hand' || this.isPanning) { this.#drag = { kind: 'pan', screen, pan: [...this.pan] }; return; }
        if (event.button !== 0) return;
        if (this.tool === 'zoom') { const box = this.#stage.getBoundingClientRect(); this.setZoom(this.scale * (event.altKey ? .5 : 2), event.clientX - box.left, event.clientY - box.top); return; }
        if (this.tool === 'pen') { this.#penDown(x, y); return; }
        if (this.tool === 'shape' || this.tool === 'text') { this.#drag = { kind: 'shape', from: [x, y], to: [x, y] }; return; }

        const selected = this.selection.length === 1 ? composition.byId.get(this.selection[0]) : null, corners = selected && !selected.locked && isActive(selected, time) ? this.#cornersOf(selected) : null;
        if (corners) {
            const box = this.#stage.getBoundingClientRect(), px = event.clientX - box.left, py = event.clientY - box.top, near = ([hx, hy]) => Math.hypot(hx - px, hy - py) <= (event.pointerType === 'touch' ? HIT * 2 : HIT);
            const local = time - selected.start, start = { layer: selected, from: [x, y], position: valueOf(selected, 'transform.position', local), scale: valueOf(selected, 'transform.scale', local), rotation: valueOf(selected, 'transform.rotation', local), anchor: valueOf(selected, 'transform.anchor', local), pivot: this.#anchorOf(selected) };
            if (this.tool === 'anchor' || event.altKey && near(this.#toScreen(start.pivot))) { this.#drag = { kind: 'anchor', ...start }; return; }
            const handle = this.#handles(corners.map(this.#toScreen)).find(({ at }) => near(at));
            if (this.tool === 'rotate' || handle?.name === 'rotate') { this.#drag = { kind: 'rotate', ...start }; return; }
            if (handle) { this.#drag = { kind: 'scale', handle: handle.name, ...start }; return; }
        }
        const hit = this.#layerAt(x, y), isAdding = event.shiftKey || event.ctrlKey || event.metaKey;
        if (!hit) { this.#drag = { kind: 'marquee', from: [x, y], to: [x, y], isAdding }; return; }
        if (!this.selection.includes(hit.id) || isAdding) this.host.select([hit.id], isAdding);
        const ids = this.selection.includes(hit.id) && !isAdding ? this.selection : [hit.id];
        this.#drag = { kind: 'move', from: [x, y], alone: isAdding || ids.length < 2 ? null : hit.id, items: ids.map(id => composition.byId.get(id)).filter(layer => layer && !layer.locked).map(layer => ({ layer, position: valueOf(layer, 'transform.position', time - layer.start), corners: this.#cornersOf(layer) })) };
    }

    #startPinch() {
        const [a, b] = [...this.#touches.values()];
        this.#cancel();
        this.#drag = { kind: 'pinch', length: Math.hypot(a[0] - b[0], a[1] - b[1]), middle: middle(a, b), scale: this.scale, pan: [...this.pan] };
    }

    #cancel() { if (this.#drag?.isMoved) this.host.changed({ title: this.#drag.kind, isFinal: true, values: [] }); this.#drag = null; this.#guides = []; }

    #move(event) {
        if (this.#touches.has(event.pointerId)) this.#touches.set(event.pointerId, [event.clientX, event.clientY]);
        const drag = this.#drag;
        if (this.tool === 'pen' && this.#pen) { this.#penMove(...this.#toFrame(event)); return; }
        if (!drag) return;
        if (drag.kind === 'pinch') {
            if (this.#touches.size < 2) return;
            const [a, b] = [...this.#touches.values()], now = middle(a, b);
            this.zoom = Math.min(32, Math.max(.02, drag.scale * Math.hypot(a[0] - b[0], a[1] - b[1]) / drag.length)); this.pan = [drag.pan[0] + now[0] - drag.middle[0], drag.pan[1] + now[1] - drag.middle[1]];
            this.layout();
            return;
        }
        if (drag.kind === 'pan') { if (!this.zoom) this.zoom = this.fit; this.pan = [drag.pan[0] + event.clientX - drag.screen[0], drag.pan[1] + event.clientY - drag.screen[1]]; this.layout(); return; }
        const [x, y] = this.#toFrame(event);
        if (drag.kind === 'shape' || drag.kind === 'marquee') { drag.to = [x, y]; if (drag.kind === 'shape' && event.shiftKey) { const side = Math.max(Math.abs(x - drag.from[0]), Math.abs(y - drag.from[1])); drag.to = [drag.from[0] + Math.sign(x - drag.from[0]) * side, drag.from[1] + Math.sign(y - drag.from[1]) * side]; } this.draw(); return; }
        if (!drag.isMoved && Math.hypot(x - drag.from[0], y - drag.from[1]) * this.scale < 3) return;
        drag.isMoved = true;
        this.#send(drag, this.#valuesOf(drag, x, y, event), false);
    }

    #valuesOf(drag, x, y, event) {
        const composition = this.host.composition(), time = this.host.time(), round = (value, step = .1) => Math.round(value / step) * step;
        const inParent = (layer, dx, dy) => { if (layer.threeD) { const near = this.#depthOf(layer, time); dx *= near; dy *= near; } return layer.parentId ? unprojectVector(parentMatrix(composition, layer, time), dx, dy) : [dx, dy]; };
        if (drag.kind === 'move') {
            let dx = x - drag.from[0], dy = y - drag.from[1];
            if (event.shiftKey) Math.abs(dx) > Math.abs(dy) ? dy = 0 : dx = 0;
            [dx, dy] = event.ctrlKey ? [dx, dy] : this.#snap(drag, dx, dy);
            return drag.items.map(({ layer, position }) => { const [px, py] = inParent(layer, dx, dy); return { layerId: layer.id, path: 'transform.position', value: [round(position[0] + px), round(position[1] + py)] }; });
        }
        const { layer, pivot, from } = drag, before = [from[0] - pivot[0], from[1] - pivot[1]], now = [x - pivot[0], y - pivot[1]];
        if (drag.kind === 'rotate') {
            let turn = (Math.atan2(now[1], now[0]) - Math.atan2(before[1], before[0])) * DEGREES;
            drag.last ??= 0; turn += Math.round((drag.last - turn) / 360) * 360; drag.last = turn;
            const value = drag.rotation + turn;
            return [{ layerId: layer.id, path: 'transform.rotation', value: event.shiftKey ? Math.round(value / 15) * 15 : round(value) }];
        }
        if (drag.kind === 'anchor') {
            const matrix = worldMatrix(composition, layer, time), [ax, ay] = unprojectVector(matrix, x - from[0], y - from[1]), [px, py] = inParent(layer, x - from[0], y - from[1]);
            return [{ layerId: layer.id, path: 'transform.anchor', value: [round(drag.anchor[0] + ax), round(drag.anchor[1] + ay)] }, { layerId: layer.id, path: 'transform.position', value: [round(drag.position[0] + px), round(drag.position[1] + py)] }];
        }
        // Along the sides of the layer itself, however it is turned.
        const matrix = worldMatrix(composition, layer, time), a = unprojectVector(matrix, ...before), b = unprojectVector(matrix, ...now), ratio = (p, q) => Math.abs(p) < 1e-6 ? 1 : q / p, uniform = Math.hypot(...now) / Math.max(1e-6, Math.hypot(...before)) * (before[0] * now[0] + before[1] * now[1] < 0 ? -1 : 1);
        let kx = drag.handle === 'horizontal' ? ratio(a[0], b[0]) : drag.handle === 'vertical' ? 1 : uniform, ky = drag.handle === 'vertical' ? ratio(a[1], b[1]) : drag.handle === 'horizontal' ? 1 : uniform;
        if (drag.handle === 'corner' && event.shiftKey) { kx = ratio(a[0], b[0]); ky = ratio(a[1], b[1]); }
        return [{ layerId: layer.id, path: 'transform.scale', value: [round(drag.scale[0] * kx), round(drag.scale[1] * ky)] }];
    }

    #depthOf(layer, time) { const composition = this.host.composition(), matrix = multiply(projection(composition, true, time), worldMatrix(composition, layer, time)); return Math.abs(matrix[15]) || 1; }

    /** Pulls the edges and the middle of what is moved to the edges and the middle of the frame and of the other layers. */
    #snap(drag, dx, dy) {
        const { width, height } = this.host.composition(), points = drag.items.flatMap(item => item.corners ?? []), reach = SNAP / this.scale;
        this.#guides = [];
        if (!points.length || this.options.snap === false) return [dx, dy];
        if (!drag.targets) {
            const moved = new Set(drag.items.map(item => item.layer.id)), others = drawnLayers(this.host.composition(), this.host.time()).filter(layer => !moved.has(layer.id) && layer.kind !== 'adjustment').map(layer => this.#cornersOf(layer)).filter(Boolean);
            const lines = axis => [0, axis ? height / 2 : width / 2, axis ? height : width, ...others.flatMap(corners => { const values = corners.map(corner => corner[axis]), low = Math.min(...values), high = Math.max(...values); return [low, (low + high) / 2, high]; })];
            drag.targets = [lines(0), lines(1)];
        }
        return [dx, dy].map((delta, axis) => {
            const values = points.map(point => point[axis]), low = Math.min(...values), high = Math.max(...values);
            let best = null;
            for (const own of [(low + high) / 2, low, high]) for (const target of drag.targets[axis]) { const miss = target - own - delta; if (Math.abs(miss) < reach && (!best || Math.abs(miss) < Math.abs(best.miss) - .01)) best = { miss, target }; }
            if (best) this.#guides.push([axis ? 'y' : 'x', best.target]);
            return best ? delta + best.miss : delta;
        });
    }

    #send(drag, values, isFinal) { this.host.changed({ title: drag.kind, values, isFinal }); }

    #up(event) {
        this.#touches.delete(event.pointerId);
        const drag = this.#drag;
        if (this.tool === 'pen') { this.#penUp(); return; }
        if (!drag || drag.kind === 'pinch' && this.#touches.size > 0) return;
        this.#drag = null; this.#guides = [];
        if (drag.kind === 'shape') {
            const [x, y] = [0, 1].map(i => (drag.from[i] + drag.to[i]) / 2), size = [0, 1].map(i => Math.abs(drag.to[i] - drag.from[i]));
            const isClick = Math.max(...size) * this.scale < 6;
            this.host.created(this.tool, { position: [Math.round(x), Math.round(y)], size: isClick ? null : size.map(Math.round), path: null });
        } else if (drag.kind === 'marquee') {
            const low = [0, 1].map(i => Math.min(drag.from[i], drag.to[i])), high = [0, 1].map(i => Math.max(drag.from[i], drag.to[i]));
            const isClick = Math.max(high[0] - low[0], high[1] - low[1]) * this.scale < 4, composition = this.host.composition();
            const ids = isClick ? [] : drawnLayers(composition, this.host.time()).filter(layer => !layer.locked).filter(layer => { const corners = this.#cornersOf(layer); return corners && corners.every(([x, y]) => x >= low[0] && x <= high[0] && y >= low[1] && y <= high[1]); }).map(layer => layer.id);
            this.host.select(ids, drag.isAdding);
        } else if (drag.isMoved) this.#send(drag, [], true);
        else if (drag.alone) this.host.select([drag.alone], false);
        this.draw();
    }

    #double(event) {
        if (event.target.closest?.('[data-editor]') || this.tool !== 'select') return;
        const hit = this.#layerAt(...this.#toFrame(event));
        if (hit) this.host.edit(hit.id);
    }

    #wheel(event) {
        event.preventDefault();
        const box = this.#stage.getBoundingClientRect();
        if (event.shiftKey || !event.ctrlKey && Math.abs(event.deltaX) > Math.abs(event.deltaY)) { if (!this.zoom) this.zoom = this.fit; this.pan = [this.pan[0] - (event.deltaX || event.deltaY), this.pan[1]]; this.layout(); return; }
        this.setZoom(this.scale * Math.exp(-Math.sign(event.deltaY) * Math.min(80, Math.abs(event.deltaY)) * .0022), event.clientX - box.left, event.clientY - box.top);
    }

    // ───────── Pen

    #penDown(x, y) {
        const pen = this.#pen ??= { points: [], isDown: false }, first = pen.points[0];
        if (first && pen.points.length > 1 && Math.hypot(first.x - x, first.y - y) * this.scale < HIT) { this.finishPen(true); return; }
        pen.points.push({ x, y, hx: 0, hy: 0 }); pen.isDown = true;
        this.draw();
    }
    #penMove(x, y) { const pen = this.#pen, last = pen.points.at(-1); if (pen.isDown) { last.hx = x - last.x; last.hy = y - last.y; } pen.cursor = [x, y]; this.draw(); }
    #penUp() { if (this.#pen) this.#pen.isDown = false; }

    #penPath(points, isClosed, map = point => point) {
        const text = values => values.map(value => +value.toFixed(2)).join(' '), segment = (a, b) => ` C${text([...map([a.x + a.hx, a.y + a.hy]), ...map([b.x - b.hx, b.y - b.hy]), ...map([b.x, b.y])])}`;
        return 'M' + text(map([points[0].x, points[0].y])) + points.slice(1).map((point, i) => segment(points[i], point)).join('') + (isClosed ? segment(points.at(-1), points[0]) + 'Z' : '');
    }

    finishPen(isClosed = false) {
        const pen = this.#pen;
        this.#pen = null;
        if (pen && pen.points.length > 1) {
            const xs = pen.points.map(point => point.x), ys = pen.points.map(point => point.y), x = (Math.min(...xs) + Math.max(...xs)) / 2, y = (Math.min(...ys) + Math.max(...ys)) / 2;
            this.host.created('pen', { position: [Math.round(x), Math.round(y)], size: null, path: this.#penPath(pen.points, isClosed, ([px, py]) => [px - Math.round(x), py - Math.round(y)]) });
        }
        this.draw();
    }

    #drawPen() {
        const c = this.#context, { points, cursor, isDown } = this.#pen;
        c.strokeStyle = BLUE; c.lineWidth = 1.5; c.fillStyle = '#fff';
        if (points.length > 1) c.stroke(new Path2D(this.#penPath(points, false, this.#toScreen)));
        if (cursor && !isDown) { const [x, y] = this.#toScreen([points.at(-1).x, points.at(-1).y]), [x2, y2] = this.#toScreen(cursor); c.setLineDash([3, 3]); c.beginPath(); c.moveTo(x, y); c.lineTo(x2, y2); c.stroke(); c.setLineDash([]); }
        for (const { x, y, hx, hy } of points) { const [sx, sy] = this.#toScreen([x, y]); if (hx || hy) { const [ax, ay] = this.#toScreen([x + hx, y + hy]), [bx, by] = this.#toScreen([x - hx, y - hy]); c.lineWidth = 1; c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.stroke(); } c.beginPath(); c.rect(sx - 3, sy - 3, 6, 6); c.fill(); c.stroke(); }
    }

    get isDrawing() { return !!this.#pen; }
}

const middle = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
function contains(corners, x, y) { let inside = false; for (let i = 0, j = corners.length - 1; i < corners.length; j = i++) { const [xi, yi] = corners[i], [xj, yj] = corners[j]; if (yi > y !== yj > y && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside; } return inside; }
