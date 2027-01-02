// The canvas where the circuit is built: choosing, moving, wiring, zoom, touch, and the hands on the parts while the circuit runs.
import { GRID, boundsOf, centerOf, inwards, simplify, snap, toCanvas } from './geometry.js';
import { controlAt, drawPart } from './parts.js';
import { through } from './router.js';
import { trace, widthOf } from './scene.js';
import { quantity } from './units.js';
import { colors } from './theme.js';

// CLOSE is the largest scale that a circuit is shown with when it is fitted: around a single part there is place for more.
/** A current in words: the unit suits its size. */
const ampere = value => value >= 1 ? quantity(value.toFixed(2), 'A') : value >= 1e-4 ? quantity((value * 1e3).toFixed(value < .01 ? 2 : 1), 'mA') : quantity((value * 1e6).toFixed(0), 'µA');

const LEAST = .15, MOST = 8, CLOSE = 1.4, CLICK = 4;

export class Canvas {
    #abort = new AbortController(); #observer; #pointers = new Map(); #drag = null; #wire = null; #hover = null; #shift = null; #moved = null; #ghost = null; #pinch = null; #frame = null; #width = 0; #height = 0; #at = null; #told = 0;
    x = 0; y = 0; scale = 1; isFit = true; isDirty = true; isPanning = false; selection = new Set(); options = { grid: true, labels: true, levels: true, currents: false }; #drawn = 0;

    /** @param host { scene, isRunning(), selected, moved, connected, routed, changed, input, placed, opened, zoomed, probed } */
    constructor(canvas, host) {
        this.canvas = canvas; this.host = host; this.context = canvas.getContext('2d');
        const listen = (name, handler, options) => canvas.addEventListener(name, handler, { signal: this.#abort.signal, ...options });
        listen('pointerdown', event => this.#down(event)); listen('pointermove', event => this.#move(event)); listen('pointerup', event => this.#up(event)); listen('pointercancel', event => this.#cancel(event));
        listen('pointerleave', () => { if (!this.#drag) this.#show(null); this.#at = null; this.isDirty = true; });
        listen('dblclick', event => this.#open(event)); listen('contextmenu', event => event.preventDefault());
        listen('wheel', event => { event.preventDefault(); const [x, y] = this.#place(event); if (event.shiftKey) this.pan(-(event.deltaX || event.deltaY), 0); else if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) this.pan(-event.deltaX, -event.deltaY); else this.zoomAt(Math.exp(-event.deltaY * (event.ctrlKey ? .01 : .0014)), x, y); }, { passive: false });
        listen('dragover', event => { const type = this.host.dragged(); if (!type) return; event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; const [x, y] = this.toWorld(...this.#place(event)); this.#ghost = { type, ...this.#centred(type, x, y) }; this.isDirty = true; });
        listen('dragleave', () => { this.#ghost = null; this.isDirty = true; });
        listen('drop', event => { if (!this.#ghost) return; event.preventDefault(); const { type, x, y } = this.#ghost; this.#ghost = null; this.isDirty = true; this.host.placed(type, x, y); });
        this.#observer = new ResizeObserver(() => this.#resize()); this.#observer.observe(canvas); this.#resize();
    }

    dispose() { this.#abort.abort(); this.#observer.disconnect(); }

    get isWiring() { return this.#wire !== null; }

    // ───────── View

    toWorld(x, y) { return [(x - this.x) / this.scale, (y - this.y) / this.scale]; }
    #place(event) { const box = this.canvas.getBoundingClientRect(); return [event.clientX - box.left, event.clientY - box.top]; }
    #centred(type, x, y) { const [cx, cy] = centerOf(this.host.scene.catalog.get(type)); return { x: snap(x) - cx, y: snap(y) - cy }; }

    #resize() {
        const width = this.canvas.clientWidth, height = this.canvas.clientHeight, ratio = devicePixelRatio || 1;
        if (!width || !height) return;
        this.canvas.width = Math.round(width * ratio); this.canvas.height = Math.round(height * ratio);
        if (!this.isFit) { this.x += (width - this.#width) / 2; this.y += (height - this.#height) / 2; }
        this.#width = width; this.#height = height;
        if (this.isFit) this.fit(); this.isDirty = true; this.draw();
    }

    fit() {
        this.isFit = true;
        const box = this.host.scene.bounds();
        if (!this.#width) return;
        if (!box) { this.scale = 1; this.x = this.#width / 2; this.y = this.#height / 2; } else {
            const width = box.right - box.left + 80, height = box.bottom - box.top + 80;
            this.scale = Math.min(CLOSE, Math.max(LEAST, Math.min(this.#width / width, this.#height / height)));
            this.x = this.#width / 2 - (box.left + box.right) / 2 * this.scale; this.y = this.#height / 2 - (box.top + box.bottom) / 2 * this.scale;
        }
        this.#tellZoom();
    }

    zoomAt(factor, x = this.#width / 2, y = this.#height / 2) {
        const scale = Math.min(MOST, Math.max(LEAST, this.scale * factor)), k = scale / this.scale;
        this.x = x - (x - this.x) * k; this.y = y - (y - this.y) * k; this.scale = scale; this.isFit = false; this.#tellZoom();
    }
    setZoom(scale) { this.zoomAt(scale / this.scale); }
    pan(x, y) { this.x += x; this.y += y; this.isFit = false; this.#tellZoom(); }
    #tellZoom() { this.isDirty = true; const key = `${Math.round(this.scale * 100)} ${this.isFit}`; if (key !== this.#told) { this.#told = key; this.host.zoomed(this.scale, this.isFit); } }

    /** Moves the view so that a part is seen. */
    reveal(id) {
        const part = this.host.scene.parts.get(id); if (!part) return;
        const box = boundsOf(part, this.host.scene.descriptorOf(part)), [left, top] = this.toWorld(20, 20), [right, bottom] = this.toWorld(this.#width - 20, this.#height - 20);
        if (box.left >= left && box.right <= right && box.top >= top && box.bottom <= bottom) return;
        this.x = this.#width / 2 - (box.left + box.right) / 2 * this.scale; this.y = this.#height / 2 - (box.top + box.bottom) / 2 * this.scale; this.isFit = false; this.#tellZoom();
    }

    /** A free place near the middle of the view for a new part. */
    freePlace(type) {
        const { scene } = this.host, { width, height } = scene.catalog.get(type), middle = this.toWorld(this.#width / 2, this.#height / 2), boxes = scene.circuit.parts.map(part => boundsOf(part, scene.descriptorOf(part)));
        const isFree = ({ x, y }) => boxes.every(box => x + width + 20 <= box.left || x - 20 >= box.right || y + height + 20 <= box.top || y - 20 >= box.bottom);
        for (let ring = 0; ring < 40; ring++) for (let i = 0; i < (ring ? ring * 8 : 1); i++) { const angle = i / (ring * 8 || 1) * Math.PI * 2, place = this.#centred(type, middle[0] + Math.cos(angle) * ring * 30, middle[1] + Math.sin(angle) * ring * 30); if (isFree(place)) return place; }
        return this.#centred(type, ...middle);
    }

    /** The circuit has come from the .NET side, so what was moved here is in it. */
    refresh() { this.#shift = this.#moved = null; if (this.#wire && !this.host.scene.nets.has(this.#wire.from)) this.#wire = null; if (this.isFit) this.fit(); this.isDirty = true; }

    // ───────── Pointer

    #find(x, y, isTouch) {
        const { scene } = this.host, pin = scene.pinAt(x, y, Math.max(isTouch ? 9 : 5.5, (isTouch ? 18 : 8) / this.scale)), found = scene.partAt(x, y), control = this.host.isRunning() && found ? controlAt(found.part, found.x, found.y) : null;
        if (this.#wire) return pin ? { kind: 'pin', pin } : null;
        if (control) return { kind: 'control', control, ...found };
        // A wire over a row of holes can be taken between the holes.
        const over = pin && scene.isHole(pin) && !isTouch ? scene.wireAt(x, y, 2) : null;
        if (pin && (!over || Math.hypot(...scene.endOf(pin).point.map((value, i) => value - [x, y][i])) < 2.4)) return { kind: 'pin', pin };
        const wire = over ?? scene.wireAt(x, y, found ? 3 : Math.max(5, (isTouch ? 14 : 6) / this.scale));
        return wire ? { kind: 'wire', ...wire } : found ? { kind: 'part', ...found } : null;
    }

    #down(event) {
        this.canvas.focus({ preventScroll: true });
        const place = this.#place(event), [x, y] = this.toWorld(...place), isTouch = event.pointerType === 'touch';
        this.#pointers.set(event.pointerId, place); this.canvas.setPointerCapture(event.pointerId); this.isDirty = true;
        if (this.#pointers.size === 2) { this.#stop(); const [a, b] = [...this.#pointers.values()]; this.#pinch = { distance: Math.hypot(a[0] - b[0], a[1] - b[1]), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 }; return; }
        if (event.button === 1 || event.button === 2 || this.isPanning) { this.#drag = { kind: 'pan', place, button: event.button }; return; }
        const found = this.#find(x, y, isTouch);
        if (this.#wire) {
            if (found && found.pin !== this.#wire.from) this.#connect(found.pin);
            else if (!found) this.#wire.corners.push([snap(x), snap(y)]);
            return;
        }
        const isAdding = event.shiftKey || event.ctrlKey || event.metaKey;
        switch (found?.kind) {
            case 'control': this.#drag = { ...found, kind: 'control', place, x, y }; this.#operate(x, y, true); break;
            case 'pin': if (event.altKey) { this.host.probed(found.pin); break; } this.#wire = { from: found.pin, corners: [], to: [x, y] }; this.#drag = { kind: 'wire', place }; break;
            case 'part': {
                const isChosen = this.selection.has(found.part.id);
                if (isTouch && !isChosen) { this.#drag = { kind: 'pan', place, tap: found.part.id }; break; }
                if (!isChosen || isAdding) this.host.selected([found.part.id], isAdding);
                if (!isAdding || !isChosen) this.#drag = { kind: 'part', place, x, y, tap: isChosen && !isAdding ? found.part.id : null };
                break;
            }
            case 'wire': this.host.selected([found.wire.id], isAdding); if (!isAdding) this.#drag = { kind: 'segment', place, x, y, wire: found.wire, points: this.host.scene.ways.get(found.wire.id).map(point => [...point]), index: found.index }; break;
            default: this.#drag = isTouch ? { kind: 'pan', place, tap: '' } : { kind: 'frame', place, x, y, isAdding }; if (!isTouch && !isAdding) this.host.selected([], false);
        }
    }

    #move(event) {
        const place = this.#place(event), [x, y] = this.toWorld(...place), drag = this.#drag;
        this.#at = place;
        if (this.#pointers.has(event.pointerId)) this.#pointers.set(event.pointerId, place);
        if (this.#pinch && this.#pointers.size === 2) { const [a, b] = [...this.#pointers.values()], distance = Math.hypot(a[0] - b[0], a[1] - b[1]), cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2; this.pan(cx - this.#pinch.x, cy - this.#pinch.y); this.zoomAt(distance / (this.#pinch.distance || 1), cx, cy); this.#pinch = { distance, x: cx, y: cy }; return; }
        if (this.#wire) { this.#wire.to = [x, y]; this.#show(this.#find(x, y, event.pointerType === 'touch')); this.isDirty = true; if (!drag || drag.kind !== 'pan') return; }
        if (!drag) { this.#show(this.#find(x, y, false)); return; }
        if (!drag.isMoved && Math.hypot(place[0] - drag.place[0], place[1] - drag.place[1]) < CLICK) return;
        drag.isMoved = true; this.isDirty = true;
        if (drag.kind === 'pan') { this.pan(place[0] - drag.place[0], place[1] - drag.place[1]); drag.place = place; }
        else if (drag.kind === 'part') this.#shift = { ids: this.host.scene.withPlugged(new Set([...this.selection].filter(id => this.host.scene.parts.has(id)))), x: snap(x - drag.x), y: snap(y - drag.y) };
        else if (drag.kind === 'frame') this.#frame = { left: Math.min(x, drag.x), top: Math.min(y, drag.y), right: Math.max(x, drag.x), bottom: Math.max(y, drag.y) };
        else if (drag.kind === 'segment') this.#moveSegment(drag, x, y);
        else if (drag.kind === 'control') this.#operate(x, y, false);
    }

    #up(event) {
        this.#pointers.delete(event.pointerId);
        if (this.#pinch) { if (!this.#pointers.size) this.#pinch = null; return; }
        const drag = this.#drag, [x, y] = this.toWorld(...this.#place(event)); this.#drag = null; this.isDirty = true;
        if (!drag) return;
        if (drag.kind === 'wire') {
            const found = this.#find(x, y, event.pointerType === 'touch'), isMoved = Math.hypot(event.clientX - this.canvas.getBoundingClientRect().left - drag.place[0], event.clientY - this.canvas.getBoundingClientRect().top - drag.place[1]) > 10;
            if (found && found.pin !== this.#wire?.from) this.#connect(found.pin); else if (isMoved) this.#wire = null;
        } else if (drag.kind === 'part') { if (this.#shift && (this.#shift.x || this.#shift.y)) this.host.moved([...this.selection].filter(id => this.#shift.ids.has(id)), this.#shift.x, this.#shift.y); else { this.#shift = null; if (drag.tap && !drag.isMoved) this.host.selected([drag.tap], false); } }
        else if (drag.kind === 'frame') { if (this.#frame) this.#choose(this.#frame, drag.isAdding); this.#frame = null; }
        else if (drag.kind === 'segment') { if (this.#moved) this.host.routed(drag.wire.id, this.#moved.points.slice(1, -1)); }
        else if (drag.kind === 'pan') { if (!drag.isMoved && drag.tap !== undefined) this.host.selected(drag.tap ? [drag.tap] : [], false); else if (!drag.isMoved && drag.button === 2) this.cancelWire(); }
        else if (drag.kind === 'control') this.#release(drag);
    }

    #cancel(event) { this.#pointers.delete(event.pointerId); this.#stop(); if (!this.#pointers.size) this.#pinch = null; }
    #stop() { if (this.#drag?.kind === 'control') this.#release(this.#drag); this.#drag = this.#shift = this.#moved = this.#frame = this.#wire = null; this.isDirty = true; }

    cancelWire() { const isWiring = this.#wire !== null; if (this.#wire?.corners.length) this.#wire.corners.pop(); else this.#wire = null; this.isDirty = true; return isWiring; }
    #connect(pin) { const { from, corners } = this.#wire; this.#wire = null; this.#drag = null; this.host.connected(from, pin, corners); }

    #choose({ left, top, right, bottom }, isAdding) {
        const { scene } = this.host, isIn = (x, y) => x >= left && x <= right && y >= top && y <= bottom;
        const parts = scene.circuit.parts.filter(part => { const box = boundsOf(part, scene.descriptorOf(part)); return box.left <= right && box.right >= left && box.top <= bottom && box.bottom >= top; }).map(part => part.id);
        this.host.selected([...parts, ...scene.circuit.wires.filter(wire => scene.ways.get(wire.id)?.every(point => isIn(...point))).map(wire => wire.id)], isAdding);
    }

    #moveSegment(drag, x, y) {
        const points = drag.points.map(point => [...point]); let { index } = drag;
        if (index + 1 === points.length - 1) points.push([...points.at(-1)]);
        if (index === 0) { points.unshift([...points[0]]); index = 1; }
        const isFlat = points[index][1] === points[index + 1][1], to = isFlat ? snap(points[index][1] + y - drag.y) : snap(points[index][0] + x - drag.x);
        points[index][isFlat ? 1 : 0] = points[index + 1][isFlat ? 1 : 0] = to;
        this.#moved = { id: drag.wire.id, points: simplify(points) };
    }

    #open(event) {
        const found = this.#find(...this.toWorld(...this.#place(event)), false); if (this.#wire && found?.pin !== this.#wire.from) return;
        if (found?.kind === 'wire') this.host.routed(found.wire.id, []); else if (found?.kind === 'part') this.host.opened(found.part.id); else if (found?.kind === 'pin') { this.#wire = null; this.host.probed(found.pin); }
    }

    // ───────── Hands on the parts

    #operate(x, y, isStart) {
        const drag = this.#drag, { part, control } = drag, turn = (dx, dy) => inwards(part, dx, dy);
        const { scene } = this.host, now = scene.parts.get(part.id) ?? part;
        if (control === 'press') { if (isStart) this.host.input(part.id, 'pressed', true); }
        else if (control.startsWith('key:')) { if (isStart) this.host.input(part.id, control, true); }
        else if (control === 'reset' || control === 'boot') { if (isStart) this.host.input(part.id, control, true); }
        else if (control === 'switch') { if (isStart) this.host.changed(part.id, 'isRight', !now.properties.isRight, true); }
        else if (control === 'motion') { if (isStart) this.host.changed(part.id, 'hasMotion', true, true); }
        else if (control.startsWith('toggle:')) { const name = control.slice(7); if (isStart) this.host.changed(part.id, name, !now.properties[name], true); }
        else if (control.startsWith('choose:')) { const [, name, ...value] = control.split(':'); if (isStart) this.host.changed(part.id, name, value.join(':'), true); }
        else if (control.startsWith('next:') || control.startsWith('back:')) {
            if (!isStart) return;
            const name = control.slice(5), { options } = scene.descriptorOf(part).properties.find(property => property.name === name), at = options.indexOf(now.properties[name]), isEndless = options.length < 10, to = at + (control[0] === 'n' ? 1 : -1);
            this.host.changed(part.id, name, options[isEndless ? (to + options.length) % options.length : Math.max(0, Math.min(options.length - 1, to))], true);
        } else if (control.startsWith('dial:') || control.startsWith('spin:')) {
            const [cx, cy, name = 'position', min, max] = control.slice(5).split(','), [px, py] = toCanvas(part, scene.descriptorOf(part), +cx, +cy), [dx, dy] = turn(x - px, y - py), angle = Math.atan2(dx, -dy) * 180 / Math.PI;
            if (isStart) { Object.assign(drag, { angle, name, value: now.properties[name], travel: 0 }); return; }
            // The hand turns the knob from where it has taken it; a knob with ends stops there, an encoder goes round and round.
            drag.travel += (angle - drag.angle + 540) % 360 - 180; drag.angle = angle;
            if (control[0] === 's') { const value = drag.value + Math.round(drag.travel / 360 * now.properties.steps); if (value !== now.properties[name]) this.host.changed(part.id, name, value, false); }
            else { const { step } = scene.descriptorOf(part).properties.find(property => property.name === name), value = Math.max(+min, Math.min(+max, drag.value + drag.travel / 270 * (max - min))); this.host.changed(part.id, name, +(Math.round(value / step) * step).toFixed(4), false); }
        } else if (control.startsWith('slide:')) {
            const [left, width, name, min, max] = control.slice(6).split(','), [px, py] = toCanvas(part, scene.descriptorOf(part), +left, 0), share = Math.max(0, Math.min(1, turn(x - px, y - py)[0] / width));
            drag.name = name; this.host.changed(part.id, name, Math.round((+min + share * (max - min)) * 10) / 10, false);
        }
        else if (control === 'knob') {
            if (isStart) return;
            const [cx, cy] = toCanvas(part, scene.descriptorOf(part), 30, 30), [dx, dy] = turn(x - cx, y - cy), angle = Math.atan2(dx, -dy) * 180 / Math.PI, value = Math.round(Math.min(1, Math.max(0, (angle + 135) / 270)) * 1000) / 10;
            // At the lower end the knob does not jump from one stop to the other.
            if (Math.abs(value - now.properties.value) < 60) this.host.changed(part.id, 'value', value, false);
        } else if (control === 'stick') {
            if (isStart) return;
            const [dx, dy] = turn(x - drag.x, y - drag.y), length = Math.hypot(dx, dy) || 1, k = Math.min(1, length / 26) * 100 / length; this.host.changed(part.id, 'horizontal', Math.round(dx * k), false); this.host.changed(part.id, 'vertical', Math.round(dy * k), false);
        }
    }

    #release({ part, control, isMoved, name }) {
        const click = () => { this.host.input(part.id, 'pressed', true); setTimeout(() => this.host.input(part.id, 'pressed', false), 150); };
        // A short click on the knob of an encoder presses its button.
        if (control.startsWith('spin:') && !isMoved) click();
        else if (name) this.host.changed(part.id, name, this.host.scene.parts.get(part.id)?.properties[name] ?? 0, true);
        if (control === 'press') this.host.input(part.id, 'pressed', false);
        else if (control.startsWith('key:')) this.host.input(part.id, control, false);
        else if (control === 'reset' || control === 'boot') this.host.input(part.id, control, false);
        else if (control === 'motion') this.host.changed(part.id, 'hasMotion', false, true);
        else if (control === 'knob') this.host.changed(part.id, 'value', this.host.scene.parts.get(part.id)?.properties.value ?? 0, true);
        else if (control === 'stick') { if (isMoved) { this.host.changed(part.id, 'horizontal', 0, true); this.host.changed(part.id, 'vertical', 0, true); } else click(); }
    }

    #show(found) {
        const key = found ? found.pin ?? found.wire?.id ?? found.part?.id : null;
        this.canvas.style.cursor = this.isPanning ? 'grab' : found?.kind === 'pin' || this.#wire ? 'crosshair' : found?.kind === 'control' ? 'pointer' : found?.kind === 'part' ? 'move' : found?.kind === 'wire' ? 'pointer' : 'default';
        if (key !== this.#hover?.key) { this.#hover = found ? { ...found, key } : null; this.isDirty = true; }
    }

    // ───────── Drawing

    draw() {
        // The dots of the currents go on while the circuit runs.
        const now = performance.now(), passed = Math.min(.1, (now - this.#drawn) / 1000); this.#drawn = now;
        if (this.options.currents && this.host.isRunning() && this.host.scene.flow(passed)) this.isDirty = true;
        if (!this.isDirty || !this.#width) return;
        this.isDirty = false;
        const { context: c, scale } = this, { scene } = this.host, ratio = devicePixelRatio || 1, [left, top] = this.toWorld(0, 0), [right, bottom] = this.toWorld(this.#width, this.#height), hover = this.#hover;
        c.setTransform(ratio, 0, 0, ratio, 0, 0); c.fillStyle = colors.stage; c.fillRect(0, 0, this.#width, this.#height);
        if (this.options.grid) this.#grid(c, left, top, right, bottom);
        c.setTransform(ratio * scale, 0, 0, ratio * scale, ratio * this.x, ratio * this.y);
        scene.draw(c, { visible: { left, top, right, bottom }, shift: this.#shift, selection: this.selection, hover: hover && (hover.kind === 'part' || hover.kind === 'wire') ? hover.key : null, labels: this.options.labels && scale > .55, levels: this.options.levels && this.host.isStarted(), currents: this.options.currents && this.host.isStarted(), moved: this.#moved });
        scene.circuit.probes.forEach((pin, i) => this.#probe(c, pin, i));
        if (this.#ghost) { c.save(); c.globalAlpha = .65; c.translate(this.#ghost.x, this.#ghost.y); const descriptor = scene.catalog.get(this.#ghost.type); drawPart(c, { type: this.#ghost.type, properties: Object.fromEntries((descriptor.properties ?? []).map(item => [item.name, item.default])) }, descriptor, null); c.restore(); this.#landing(c, scene.landingOf([{ id: '', rotation: 0, ...this.#ghost }])); }
        if (this.#shift) this.#landing(c, scene.landingOf(scene.circuit.parts.filter(part => this.#shift.ids.has(part.id)), this.#shift));
        if (hover?.kind === 'pin') { const { point: [x, y] } = scene.endOf(hover.pin, this.#shift); c.beginPath(); c.arc(x, y, 5, 0, Math.PI * 2); c.strokeStyle = colors.ring; c.lineWidth = 1.5; c.stroke(); this.#net(c, hover.pin); }
        if (this.#wire) this.#drawWire(c);
        if (this.#frame) { const box = this.#frame; c.fillStyle = colors.chosen + '22'; c.strokeStyle = colors.chosen; c.lineWidth = 1 / scale; c.fillRect(box.left, box.top, box.right - box.left, box.bottom - box.top); c.strokeRect(box.left, box.top, box.right - box.left, box.bottom - box.top); }
        c.setTransform(ratio, 0, 0, ratio, 0, 0);
        if (hover?.kind === 'pin' && this.#at) this.#hint(c, hover.pin);
        if (hover?.kind === 'wire' && this.#at && this.host.isStarted()) { const flow = scene.flows.get(hover.wire.id); if (flow) this.#note(c, scene.isOil(hover.wire.from) ? `${quantity(Math.abs(flow.current).toFixed(1), 'L/min')}   ${quantity((scene.volts[hover.wire.from] ?? 0).toFixed(0), 'bar')}` : `${ampere(Math.abs(flow.current))}   ${quantity(Math.abs(scene.volts[hover.wire.from] ?? 0).toFixed(2), 'V')}`); }
    }

    #grid(c, left, top, right, bottom) {
        let step = GRID; while (step * this.scale < 9) step *= 5;
        c.fillStyle = colors.grid; const size = this.scale > 1.6 ? 1.6 : 1.1;
        for (let x = Math.ceil(left / step) * step; x <= right; x += step) for (let y = Math.ceil(top / step) * step; y <= bottom; y += step) c.fillRect(x * this.scale + this.x - size / 2, y * this.scale + this.y - size / 2, size, size);
    }

    /** Shows into which holes the pins come: green ones are free, in a red one there is another pin. */
    #landing(c, places) { c.lineWidth = 1.6; for (const { x, y, isFree } of places) { c.beginPath(); c.arc(x, y, 4.4, 0, Math.PI * 2); c.strokeStyle = isFree ? colors.free : colors.taken; c.stroke(); } }

    /** Shows the other pins of the net of a pin. */
    #net(c, pin) { const { scene } = this.host, net = scene.circuit.nets[(scene.nets.get(pin) ?? 0) - 1]; if (!net || net.length < 2) return; c.strokeStyle = colors.net; c.lineWidth = 1.4; for (const other of net) { if (other === pin) continue; const { point: [x, y] } = scene.endOf(other, this.#shift); c.beginPath(); c.arc(x, y, 4.2, 0, Math.PI * 2); c.stroke(); } }

    #probe(c, pin, i) {
        const { point: [x, y], exit: [dx, dy] } = this.host.scene.endOf(pin, this.#shift), color = colors.series[i % 8], tx = x - dx * 9, ty = y - dy * 9;
        c.beginPath(); c.arc(tx, ty, 5.4, 0, Math.PI * 2); c.fillStyle = color; c.fill(); c.strokeStyle = colors.edge; c.lineWidth = 1; c.stroke(); c.fillStyle = colors.onSeries; c.font = '700 7px Inter, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(`${i + 1}`, tx, ty + .4);
    }

    #drawWire(c) {
        const { from, corners, to } = this.#wire, start = this.host.scene.endOf(from), target = this.#hover?.kind === 'pin' && this.#hover.pin !== from ? this.host.scene.endOf(this.#hover.pin) : { point: [snap(to[0]), snap(to[1])] }, points = through(start, corners, target);
        if (points.length < 2) return;
        trace(c, points); c.lineJoin = c.lineCap = 'round'; const width = widthOf({ size: this.options.wireSize }); c.strokeStyle = colors.edge; c.lineWidth = width + 1.8; c.stroke(); c.strokeStyle = this.options.wireColor ?? colors.draft; c.lineWidth = width; c.stroke();
    }

    #hint(c, pin) {
        const { scene } = this.host, dot = pin.indexOf('.'), part = scene.parts.get(pin.slice(0, dot)), volts = this.host.isStarted() ? scene.volts[pin] : undefined;
        this.#note(c, `${part.label} · ${pin.slice(dot + 1)}${volts === undefined ? '' : `   ${scene.isOil(pin) ? quantity(volts.toFixed(volts < 10 ? 1 : 0), 'bar') : quantity(volts.toFixed(2), 'V')}`}`);
    }

    /** Writes a few words beside the mouse. */
    #note(c, text) {
        c.font = '600 12px Inter, sans-serif'; c.textAlign = 'left'; c.textBaseline = 'middle';
        const width = c.measureText(text).width + 18, x = Math.min(this.#width - width - 6, this.#at[0] + 14), y = Math.max(6, this.#at[1] - 36); c.fillStyle = '#000000e0'; c.beginPath(); c.roundRect(x, y, width, 25, 5); c.fill(); c.fillStyle = '#fff'; c.fillText(text, x + 9, y + 13);
    }
}
