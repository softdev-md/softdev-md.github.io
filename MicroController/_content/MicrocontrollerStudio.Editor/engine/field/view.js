// The panel with the field: the plane from above, where the person draws the walls and the line and puts the robot, and where the robot goes.
import { quantity } from '../units.js';
import { GRIPPER } from './world.js';
import { RADIAN, WALL, awayFrom, bodyOf, cornersOf, curveOf, placeOf, simplified, wallBox } from './shapes.js';
import { colors } from '../theme.js';

const FLOOR = '#dfddd6', MARKS = '#cbc8bf', INK = '#17181b', WALLS = '#7b5a44', BOXES = '#c58a4e', THINGS = { box: '#4f9d69', can: '#8f9bb3', ball: '#e8743b' }, CHOSEN = '#2f7bff', TRAIL = '#ff7a1ab0';
/** What the tool puts on the field until the person makes something else. */
const THING = { kind: 'box', width: 8, height: 8, angle: 0, mass: 100 };
const CLICK = 4, STEP = 5, MOST = 30, WHEEL = 2.6;
/** The half sizes of the things on the robot, in centimetres: along it and across it. */
const SIZES = { 'hc-sr04': [1, 2.25], 'line-sensor': [.9, .8], vl53l0x: [.6, .9], lidar: [3.6, 3.6], mpu6050: [1, .8], icm20948: [1, .8], gripper: [1.5, 2.2] };

const isInside = (x, y, { x: cx, y: cy, width, height, angle = 0 }, more = 0) => { const c = Math.cos(angle * RADIAN), s = Math.sin(angle * RADIAN), dx = x - cx, dy = y - cy; return Math.abs(dx * c + dy * s) <= width / 2 + more && Math.abs(dy * c - dx * s) <= height / 2 + more; };
/** How far points may go along one side so that all of them stay on the field. */
const within = (values, by, most) => Math.min(most - Math.max(...values), Math.max(-Math.min(...values), by));
const isRound = ({ kind }) => kind !== 'box', round = (value, step) => Math.round(value / step) * step, point = ([x, y]) => ({ x, y }), same = (a, b) => a?.kind === b?.kind && a?.id === b?.id;

export class FieldView {
    #abort = new AbortController(); #observer; #pointers = new Map(); #pinch = null; #drag = null; #draft = null; #hover = null; #width = 0; #height = 0; #ratio = 1; x = 0; y = 0; scale = 1; isFit = true; isDirty = true; tool = 'select'; chosen = null;

    /** @param host { field(), typeOf(part), stateOf(part), propertyOf(part, name), live(), trail(), changed(step, field), chosen(kind, id), placed(pose, thing), done() } Everything that is chosen is { kind, id }: the robot, a wall, a box, a thing that the robot pushes, a line, or a part on the robot. */
    constructor(canvas, host) {
        this.canvas = canvas; this.host = host; this.context = canvas.getContext('2d');
        const listen = (name, handler, options) => canvas.addEventListener(name, handler, { signal: this.#abort.signal, ...options });
        listen('pointerdown', event => this.#down(event)); listen('pointermove', event => this.#move(event)); listen('pointerup', event => this.#up(event)); listen('pointercancel', () => this.#stop());
        listen('dblclick', event => this.#twice(event)); listen('contextmenu', event => event.preventDefault());
        listen('wheel', event => { event.preventDefault(); this.zoomAt(Math.exp(-event.deltaY * (event.ctrlKey ? .01 : .0014)), ...this.#place(event)); }, { passive: false });
        this.#observer = new ResizeObserver(() => this.#resize()); this.#observer.observe(canvas); this.#resize();
    }

    dispose() { this.#abort.abort(); this.#observer.disconnect(); }

    /** The whole field as a picture, also when no panel shows it. */
    static pictureOf(host, width, height, type) {
        const canvas = document.createElement('canvas'), view = new FieldView(canvas, host); view.#show(width, height, 1);
        const picture = canvas.toDataURL(type, .86); view.dispose(); return picture;
    }

    /** What is being drawn or moved now, or the field of the project. */
    get field() { return this.#draft ?? this.host.field(); }

    // ───────── View

    #place(event) { const box = this.canvas.getBoundingClientRect(); return [event.clientX - box.left, event.clientY - box.top]; }
    #toField(x, y) { return [(x - this.x) / this.scale, (y - this.y) / this.scale]; }

    #resize() { const { clientWidth: width, clientHeight: height } = this.canvas; if (width && height) this.#show(width, height, devicePixelRatio || 1); }

    #show(width, height, ratio) {
        this.#ratio = ratio; this.canvas.width = Math.round(width * ratio); this.canvas.height = Math.round(height * ratio); this.#width = width; this.#height = height;
        if (this.isFit) this.fit(); this.isDirty = true; this.draw();
    }

    fit() {
        this.isFit = this.isDirty = true; const field = this.host.field(); if (!field || !this.#width) return;
        this.scale = Math.max(.1, Math.min((this.#width - 24) / field.width, (this.#height - 24) / field.height)); this.x = (this.#width - field.width * this.scale) / 2; this.y = (this.#height - field.height * this.scale) / 2;
    }

    zoomAt(factor, x = this.#width / 2, y = this.#height / 2) { const scale = Math.min(MOST, Math.max(.2, this.scale * factor)), k = scale / this.scale; this.x = x - (x - this.x) * k; this.y = y - (y - this.y) * k; this.scale = scale; this.isFit = false; this.isDirty = true; }

    refresh() { if (this.#drag?.isEdit) return; this.#draft = null; if (this.isFit) this.fit(); this.isDirty = true; }

    /** The keys that this panel takes for itself. */
    key(name) {
        if (name === 'Escape') { if (this.#drag) this.#stop(); else if (this.tool !== 'select') this.host.done(); else this.#choose(null); return true; }
        if (name === 'Delete' || name === 'Backspace') { this.remove(); return true; }
        return false;
    }

    remove() {
        const { chosen } = this, field = this.host.field(); if (!chosen || !field || chosen.kind === 'robot') return;
        const without = (list, index) => list.filter((_, i) => i !== index); this.#choose(null);
        if (chosen.kind === 'mount') this.host.changed('mount', { ...field, mounts: field.mounts.filter(mount => mount.part !== chosen.id) });
        else { const name = { wall: 'walls', box: 'boxes', thing: 'things', line: 'lines' }[chosen.kind]; this.host.changed('remove', { ...field, [name]: without(field[name], chosen.id) }); }
    }

    #choose(chosen) { if (same(chosen, this.chosen)) return; this.chosen = chosen; this.isDirty = true; this.host.chosen(chosen?.kind ?? null, chosen?.id ?? null); }

    // ───────── Pointer

    get #pose() { return this.host.live() ?? this.field.robot; }

    /** Where a thing is now: the robot may have pushed it. */
    #thingAt(i) { const thing = this.field.things[i], live = this.#drag?.isEdit ? null : this.host.live()?.things?.[i]; return thing && live ? { ...thing, x: live[0], y: live[1], angle: live[2] } : thing; }

    /** The points by which the chosen thing is turned and stretched. */
    #handles() {
        const { chosen, field } = this, away = 18 / this.scale; if (!chosen || !field || this.tool !== 'select') return [];
        const ahead = (body, name) => { const c = Math.cos(body.angle * RADIAN), s = Math.sin(body.angle * RADIAN), far = body.width / 2 + away; return { name, x: body.x + c * far, y: body.y + s * far, from: [body.x + c * body.width / 2, body.y + s * body.width / 2] }; };
        if (chosen.kind === 'robot') return [ahead(bodyOf(field.robot, this.#pose), 'turn')];
        if (chosen.kind === 'box') { const box = field.boxes[chosen.id]; return box ? [ahead(box, 'turn'), ...cornersOf(box).map(([x, y], i) => ({ name: 'corner', i, x, y }))] : []; }
        if (chosen.kind === 'thing') { const thing = this.#thingAt(chosen.id); const isSmall = this.host.live() || !thing || Math.min(thing.width, thing.height) * this.scale < 44; return !thing ? [] : isRound(thing) ? isSmall ? [] : [{ name: 'side', x: thing.x + thing.width / 2, y: thing.y }] : [ahead(thing, 'turn'), ...isSmall ? [] : cornersOf(thing).map(([x, y], i) => ({ name: 'corner', i, x, y }))]; }
        if (chosen.kind === 'wall') { const wall = field.walls[chosen.id]; return wall ? [{ name: 'end', i: 1, x: wall.x1, y: wall.y1 }, { name: 'end', i: 2, x: wall.x2, y: wall.y2 }] : []; }
        if (chosen.kind === 'line') return (field.lines[chosen.id]?.points ?? []).map(({ x, y }, i) => ({ name: 'point', i, x, y }));
        return [];
    }

    #find(x, y, isTouch) {
        const { field } = this, near = (isTouch ? 16 : 8) / this.scale, pose = this.#pose, handle = this.#handles().find(item => Math.hypot(item.x - x, item.y - y) <= near); if (handle) return { ...this.chosen, handle };
        if (!field) return null;
        // The things on the robot are small: they are taken when the robot is large enough on the screen. A gripper stands before it, so it is always free.
        const isLarge = this.scale * field.robot.length > 70;
        for (const mount of [...field.mounts].reverse()) { const isGripper = this.host.typeOf(mount.part) === 'gripper'; if (!isLarge && !isGripper) continue; const [length, width] = this.#sizeOf(mount), place = placeOf(pose, mount); if (isInside(x, y, { ...place, width: length * 2, height: width * 2 }, isGripper ? near / 2 : 3 / this.scale)) return { kind: 'mount', id: mount.part }; }
        if (isInside(x, y, bodyOf(field.robot, pose), 2 / this.scale)) return { kind: 'robot', id: null };
        for (let i = field.things.length - 1; i >= 0; i--) { const thing = this.#thingAt(i), more = Math.max(0, near - thing.width / 2); if (isRound(thing) ? Math.hypot(thing.x - x, thing.y - y) <= thing.width / 2 + more : isInside(x, y, thing, more)) return { kind: 'thing', id: i }; }
        for (let i = field.boxes.length - 1; i >= 0; i--) if (isInside(x, y, field.boxes[i])) return { kind: 'box', id: i };
        for (let i = field.walls.length - 1; i >= 0; i--) if (isInside(x, y, wallBox(field.walls[i]), near / 2)) return { kind: 'wall', id: i };
        for (let i = field.lines.length - 1; i >= 0; i--) if (awayFrom(curveOf(field.lines[i]), x, y) <= field.lines[i].width / 2 + near / 2) return { kind: 'line', id: i };
        return null;
    }

    #sizeOf({ part }) { return SIZES[this.host.typeOf(part)] ?? [this.field.robot.wheel / 2, WHEEL / 2]; }

    /** The end of a wall sticks to another end, or to the marks of the floor. */
    #stick(x, y, event, skip = -1) {
        if (event.altKey) return [x, y];
        for (const [i, wall] of this.host.field().walls.entries()) if (i !== skip) for (const end of [[wall.x1, wall.y1], [wall.x2, wall.y2]]) if (Math.hypot(end[0] - x, end[1] - y) < Math.max(3, 8 / this.scale)) return end;
        return [round(x, STEP), round(y, STEP)];
    }

    #down(event) {
        this.canvas.focus({ preventScroll: true }); const field = this.host.field(); if (!field) return;
        const place = this.#place(event), [x, y] = this.#toField(...place), isTouch = event.pointerType === 'touch'; this.#pointers.set(event.pointerId, place); this.canvas.setPointerCapture(event.pointerId); this.isDirty = true;
        if (this.#pointers.size === 2) { this.#stop(true); const [a, b] = [...this.#pointers.values()]; this.#pinch = { distance: Math.hypot(a[0] - b[0], a[1] - b[1]), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 }; return; }
        if (event.button) { this.#drag = { kind: 'pan', place }; return; }
        if (this.tool === 'wall') { this.#drag = { kind: 'wall', isEdit: true, place, from: this.#stick(x, y, event) }; return; }
        if (this.tool === 'box') { this.#drag = { kind: 'box', isEdit: true, place, from: [round(x, STEP), round(y, STEP)] }; return; }
        if (this.tool === 'thing') { this.#drag = { kind: 'thing', isEdit: true, isMoved: true, place }; this.#put(field, x, y, event); return; }
        if (this.tool === 'line') { this.#drag = { kind: 'line', isEdit: true, place, points: [[x, y]] }; return; }
        const found = this.#find(x, y, isTouch); if (!found) { this.#drag = { kind: 'pan', place, isEmpty: true }; return; }
        // A line lies under everything, so it moves only when it has been chosen before; otherwise the hand moves the view.
        const isNew = !same(this.chosen, { kind: found.kind, id: found.id }); this.#choose({ kind: found.kind, id: found.id }); this.#drag = found.kind === 'line' && isNew ? { kind: 'pan', place } : { kind: 'edit', isEdit: true, place, x, y, found, field, pose: { ...this.#pose }, thing: found.kind === 'thing' ? this.#thingAt(found.id) : null };
    }

    /** A new thing is like the last one. */
    #put(field, x, y, event) { const step = event.altKey ? .1 : 1, inside = (value, most) => Math.min(most, Math.max(0, round(value, step))); this.#draft = { ...field, things: [...field.things, { ...THING, ...field.things.at(-1), x: inside(x, field.width), y: inside(y, field.height) }] }; }

    #move(event) {
        const place = this.#place(event), [x, y] = this.#toField(...place), drag = this.#drag; if (this.#pointers.has(event.pointerId)) this.#pointers.set(event.pointerId, place);
        if (this.#pinch && this.#pointers.size === 2) { const [a, b] = [...this.#pointers.values()], distance = Math.hypot(a[0] - b[0], a[1] - b[1]), cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2; this.x += cx - this.#pinch.x; this.y += cy - this.#pinch.y; this.zoomAt(distance / (this.#pinch.distance || 1), cx, cy); this.#pinch = { distance, x: cx, y: cy }; return; }
        if (!drag) { if (!this.host.field()) return; const found = this.tool === 'select' ? this.#find(x, y, false) : null; this.canvas.style.cursor = this.tool !== 'select' ? 'crosshair' : found?.handle ? 'grab' : found ? 'move' : 'default'; if (!same(found, this.#hover)) { this.#hover = found; this.isDirty = true; } return; }
        if (!drag.isMoved && Math.hypot(place[0] - drag.place[0], place[1] - drag.place[1]) < CLICK) return;
        drag.isMoved = this.isDirty = true; const field = this.host.field();
        if (drag.kind === 'pan') { this.x += place[0] - drag.place[0]; this.y += place[1] - drag.place[1]; this.isFit = false; drag.place = place; }
        else if (drag.kind === 'wall') { const [x2, y2] = this.#stick(x, y, event), [x1, y1] = drag.from; this.#draft = { ...field, walls: [...field.walls, { x1, y1, x2, y2 }] }; }
        else if (drag.kind === 'box') { const [x1, y1] = drag.from, x2 = round(x, STEP), y2 = round(y, STEP); this.#draft = { ...field, boxes: [...field.boxes, { x: (x1 + x2) / 2, y: (y1 + y2) / 2, width: Math.max(1, Math.abs(x2 - x1)), height: Math.max(1, Math.abs(y2 - y1)), angle: 0 }] }; }
        else if (drag.kind === 'thing') this.#put(field, x, y, event);
        else if (drag.kind === 'line') { const last = drag.points.at(-1); if (Math.hypot(last[0] - x, last[1] - y) > .5) drag.points.push([x, y]); this.#draft = { ...field, lines: [...field.lines, { points: drag.points.map(point), width: 2, isClosed: false, isDraft: true }] }; }
        else this.#edit(drag, x, y, event);
    }

    #edit({ found, field, pose, x: fromX, y: fromY, thing: held }, x, y, event) {
        const step = event.altKey ? .1 : 1, stay = (points, by, side) => within(points.map(item => item[side]), by, side === 'x' ? field.width : field.height), { kind, id, handle } = found, [dx, dy] = [round(x - fromX, step), round(y - fromY, step)], turned = (cx, cy) => round(Math.atan2(y - cy, x - cx) / RADIAN, event.altKey ? 1 : 5);
        const put = (name, change) => { this.#draft = { ...field, [name]: field[name].map((item, i) => i === id ? { ...item, ...change(item) } : item) }; };
        if (kind === 'robot') {
            const next = handle ? { x: pose.x, y: pose.y, angle: turned(pose.x, pose.y) } : { x: pose.x + stay([pose], dx, 'x'), y: pose.y + stay([pose], dy, 'y'), angle: pose.angle };
            // While the circuit runs a hand moves the robot itself, not the place where it starts.
            if (this.host.live()) this.host.placed(next); else this.#draft = { ...field, robot: { ...field.robot, ...next } };
        } else if (kind === 'mount') {
            const c = Math.cos(pose.angle * RADIAN), s = Math.sin(pose.angle * RADIAN), mx = x - fromX, my = y - fromY, fine = event.altKey ? .1 : .5;
            this.#draft = { ...field, mounts: field.mounts.map(mount => mount.part === id ? { ...mount, x: round(mount.x + mx * c + my * s, fine), y: round(mount.y + my * c - mx * s, fine) } : mount) };
        } else if (kind === 'thing' && this.host.live()) {
            // While the circuit runs a hand moves the thing itself, not the place where it starts.
            this.host.placed(handle ? { x: held.x, y: held.y, angle: turned(held.x, held.y) } : { x: held.x + stay([held], dx, 'x'), y: held.y + stay([held], dy, 'y'), angle: held.angle }, id);
        } else if (kind === 'thing' && handle?.name === 'side') put('things', thing => { const width = Math.max(1, round(Math.hypot(x - thing.x, y - thing.y) * 2, step / 2)); return { width, height: width }; });
        else if (kind === 'box' || kind === 'thing') put(kind === 'box' ? 'boxes' : 'things', box => {
            if (!handle) return { x: box.x + stay([box], dx, 'x'), y: box.y + stay([box], dy, 'y') };
            if (handle.name === 'turn') return { angle: turned(box.x, box.y) };
            const [ox, oy] = cornersOf(box)[(handle.i + 2) % 4], c = Math.cos(box.angle * RADIAN), s = Math.sin(box.angle * RADIAN), width = round((x - ox) * c + (y - oy) * s, step), height = round((y - oy) * c - (x - ox) * s, step);
            return { x: ox + (width * c - height * s) / 2, y: oy + (width * s + height * c) / 2, width: Math.max(1, Math.abs(width)), height: Math.max(1, Math.abs(height)) };
        });
        else if (kind === 'wall') put('walls', wall => { if (!handle) { const ends = [{ x: wall.x1, y: wall.y1 }, { x: wall.x2, y: wall.y2 }], mx = stay(ends, dx, 'x'), my = stay(ends, dy, 'y'); return { x1: wall.x1 + mx, y1: wall.y1 + my, x2: wall.x2 + mx, y2: wall.y2 + my }; } const [ex, ey] = this.#stick(x, y, event, id); return handle.i === 1 ? { x1: ex, y1: ey } : { x2: ex, y2: ey }; });
        else put('lines', line => { const mx = stay(line.points, dx, 'x'), my = stay(line.points, dy, 'y'); return { points: line.points.map((item, i) => handle ? i === handle.i ? { x, y } : item : { x: item.x + mx, y: item.y + my }) }; });
    }

    #up(event) {
        this.#pointers.delete(event.pointerId); if (this.#pinch) { if (!this.#pointers.size) this.#pinch = null; return; }
        const drag = this.#drag, draft = this.#draft; this.#drag = null; this.isDirty = true; if (!drag) return;
        if (!drag.isMoved) { this.#draft = null; if (drag.isEmpty) this.#choose(null); return; }
        if (!draft) return;
        // The draft is shown until the project comes back with the change.
        if (drag.kind === 'line') {
            let points = simplified(drag.points, 1); const [first, last] = [points[0], points.at(-1)], length = drag.points.reduce((sum, item, i) => i ? sum + Math.hypot(item[0] - drag.points[i - 1][0], item[1] - drag.points[i - 1][1]) : 0, 0), isClosed = points.length > 3 && length > 40 && Math.hypot(first[0] - last[0], first[1] - last[1]) < 8;
            if (length < 3) { this.#draft = null; return; }
            if (isClosed) points = points.slice(0, -1); draft.lines = [...draft.lines.slice(0, -1), { points: points.map(point), width: 2, isClosed }];
        }
        const kind = drag.kind === 'edit' ? drag.found.kind === 'mount' ? 'mount' : drag.found.kind === 'robot' ? 'robot' : 'move' : drag.kind; this.host.changed(kind, draft);
        if (drag.kind === 'box') { this.host.done(); this.#choose({ kind: 'box', id: draft.boxes.length - 1 }); }
        if (drag.kind === 'thing') this.#choose({ kind: 'thing', id: draft.things.length - 1 });
    }

    #stop(isPinch = false) { this.#drag = this.#draft = null; if (!isPinch) { this.#pointers.clear(); this.#pinch = null; } this.isDirty = true; }

    /** A double click adds a point to a line, or takes it away. */
    #twice(event) {
        const field = this.host.field(), { chosen } = this; if (!field || chosen?.kind !== 'line' || this.tool !== 'select') return;
        const [x, y] = this.#toField(...this.#place(event)), line = field.lines[chosen.id], handle = this.#handles().find(item => Math.hypot(item.x - x, item.y - y) <= 8 / this.scale); if (!line) return;
        let points; if (handle) { if (line.points.length < 3) return; points = line.points.filter((_, i) => i !== handle.i); }
        else { let best = 0, least = Infinity; const count = line.points.length; for (let i = 0; i < (line.isClosed ? count : count - 1); i++) { const a = line.points[i], b = line.points[(i + 1) % count], away = awayFrom([[a.x, a.y], [b.x, b.y]], x, y); if (away < least) { least = away; best = i + 1; } } points = [...line.points.slice(0, best), { x, y }, ...line.points.slice(best)]; }
        this.host.changed('line', { ...field, lines: field.lines.map((item, i) => i === chosen.id ? { ...item, points } : item) });
    }

    // ───────── Drawing

    draw() {
        if (!this.isDirty || !this.#width) return; this.isDirty = false;
        const { context: c, scale, field } = this, ratio = this.#ratio; c.setTransform(ratio, 0, 0, ratio, 0, 0); c.fillStyle = colors.stage; c.fillRect(0, 0, this.#width, this.#height); if (!field) return;
        c.setTransform(ratio * scale, 0, 0, ratio * scale, ratio * this.x, ratio * this.y); drawFloor(c, field, scale);
        const live = this.host.live(), trail = this.host.trail(), chosen = (kind, id) => same(this.chosen, { kind, id }) || same(this.#hover, { kind, id });
        c.save(); c.beginPath(); c.rect(0, 0, field.width, field.height); c.clip();
        for (const [i, line] of field.lines.entries()) { path(c, line.isDraft ? line.points.map(({ x, y }) => [x, y]) : curveOf(line)); c.lineJoin = c.lineCap = 'round'; if (chosen('line', i)) { c.strokeStyle = CHOSEN; c.lineWidth = line.width + 3 / scale; c.stroke(); } c.strokeStyle = INK; c.lineWidth = line.width; c.stroke(); }
        if (trail.length > 1) { path(c, trail); c.strokeStyle = TRAIL; c.lineWidth = Math.max(.5, 1.5 / scale); c.stroke(); }
        c.restore();
        for (const [i, box] of field.boxes.entries()) drawSolid(c, cornersOf(box), BOXES, chosen('box', i), scale);
        for (const [i, wall] of field.walls.entries()) drawSolid(c, cornersOf(wallBox(wall)), WALLS, chosen('wall', i), scale);
        const lifted = new Set(Object.values(live?.grips ?? {}).filter(grip => grip.isLifted).map(grip => grip.held));
        for (const [i, thing] of field.things.entries()) { const now = this.#thingAt(i); if (Math.hypot(now.x - thing.x, now.y - thing.y) > 1) { c.globalAlpha = .2; drawThing(c, thing, false, scale); c.globalAlpha = 1; } if (!lifted.has(i)) drawThing(c, now, chosen('thing', i), scale); }
        if (live) { c.globalAlpha = .25; drawRobot(c, field, field.robot, this.host, null, null, scale); c.globalAlpha = 1; for (const mount of field.mounts) if (['hc-sr04', 'vl53l0x'].includes(this.host.typeOf(mount.part))) this.#beam(c, live, mount); }
        drawRobot(c, field, this.#pose, this.host, live, this.chosen, scale); if (chosen('robot', null)) { path(c, cornersOf(bodyOf(field.robot, this.#pose)), true); c.strokeStyle = CHOSEN; c.lineWidth = 2 / scale; c.stroke(); }
        // What is lifted is above the robot, a little nearer to the eye.
        for (const i of lifted) { const thing = i >= 0 && this.#thingAt(i); if (!thing) continue; c.save(); c.shadowColor = '#000000a0'; c.shadowBlur = 10; c.shadowOffsetY = 5; drawThing(c, { ...thing, width: thing.width * 1.08, height: thing.height * 1.08 }, chosen('thing', i), scale); c.restore(); }
        for (const { x, y, name, from } of this.#handles()) { c.lineWidth = 1.5 / scale; c.strokeStyle = CHOSEN; if (from) { c.beginPath(); c.moveTo(...from); c.lineTo(x, y); c.stroke(); } c.beginPath(); c.arc(x, y, (name === 'turn' ? 6 : 5) / scale, 0, Math.PI * 2); c.fillStyle = '#fff'; c.fill(); c.stroke(); }
    }

    /** What a rangefinder hears: its cone up to the nearest thing, and the distance. */
    #beam(c, live, mount) {
        const distance = live.readings[mount.part]; if (distance === undefined) return;
        const { x, y, angle } = placeOf(live, mount, live.turns[mount.part] ?? 0), far = Math.min(400, distance); c.beginPath(); c.moveTo(x, y); c.arc(x, y, far, (angle - 12) * RADIAN, (angle + 12) * RADIAN); c.closePath(); c.fillStyle = '#2f7bff26'; c.fill();
        const size = 12 / this.scale, text = quantity(Math.round(distance), 'cm'), reach = Math.min(far, 30 + size); c.font = `600 ${size}px Inter, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#1b4ea8'; c.fillText(text, x + Math.cos(angle * RADIAN) * reach, y + Math.sin(angle * RADIAN) * reach);
    }
}

function path(c, points, isClosed = false) { c.beginPath(); points.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); if (isClosed) c.closePath(); }

function drawFloor(c, { width, height }, scale) {
    c.fillStyle = FLOOR; c.fillRect(0, 0, width, height); c.strokeStyle = MARKS; let step = 10; while (step * scale < 12) step *= 5;
    c.lineWidth = 1 / scale; c.beginPath(); for (let x = step; x < width; x += step) { c.moveTo(x, 0); c.lineTo(x, height); } for (let y = step; y < height; y += step) { c.moveTo(0, y); c.lineTo(width, y); } c.stroke();
    c.strokeStyle = WALLS; c.lineWidth = WALL; c.strokeRect(-WALL / 2, -WALL / 2, width + WALL, height + WALL);
}

function drawSolid(c, corners, color, isChosen, scale) { path(c, corners, true); c.fillStyle = color; c.fill(); c.strokeStyle = isChosen ? CHOSEN : '#00000055'; c.lineWidth = (isChosen ? 2.5 : 1) / scale; c.stroke(); }

/** A thing from above: a box with its cross, a can with its rim, a ball with its light. */
function drawThing(c, thing, isChosen, scale) {
    const { x, y, kind, width } = thing, color = THINGS[kind], radius = width / 2; if (kind === 'box') { const corners = cornersOf(thing); drawSolid(c, corners, color, isChosen, scale); c.beginPath(); for (const i of [0, 1]) { c.moveTo(...corners[i]); c.lineTo(...corners[i + 2]); } c.strokeStyle = '#00000038'; c.lineWidth = 1 / scale; c.stroke(); return; }
    c.beginPath(); c.arc(x, y, radius, 0, Math.PI * 2); c.fillStyle = color; c.fill(); c.strokeStyle = isChosen ? CHOSEN : '#00000070'; c.lineWidth = (isChosen ? 2.5 : 1) / scale; c.stroke(); c.beginPath();
    if (kind === 'can') { c.arc(x, y, radius * .78, 0, Math.PI * 2); c.strokeStyle = '#00000050'; c.lineWidth = 1 / scale; c.stroke(); } else { c.arc(x - radius * .3, y - radius * .3, radius * .28, 0, Math.PI * 2); c.fillStyle = '#ffffff90'; c.fill(); }
}

/** The robot from above: its body, the wheels at the sides and the sensors in their places. */
function drawRobot(c, field, pose, host, live, chosen, scale) {
    const { robot, mounts } = field, { length, width, wheel } = robot; c.save(); c.translate(pose.x, pose.y); c.rotate(pose.angle * RADIAN);
    const mark = mount => { if (chosen?.kind === 'mount' && chosen.id === mount.part) { c.strokeStyle = CHOSEN; c.lineWidth = 2 / scale; c.stroke(); } };
    const box = (x, y, w, h, r) => { c.beginPath(); c.roundRect(x - w / 2, y - h / 2, w, h, r); };
    const wheels = mounts.filter(mount => !SIZES[host.typeOf(mount.part)]), sensors = mounts.filter(mount => SIZES[host.typeOf(mount.part)]);
    for (const mount of wheels) {
        c.fillStyle = '#25262b'; box(mount.x, mount.y, wheel, WHEEL, .6); c.fill(); mark(mount); c.strokeStyle = '#70727c'; c.lineWidth = .25; c.beginPath(); const turn = ((host.stateOf(mount.part)?.turn ?? 0) * (mount.isReversed ? -1 : 1) % 1 + 1) % 1;
        for (let i = 0; i < 6; i++) { const angle = (i + turn * 12 % 1) / 6 * Math.PI, x = mount.x - Math.cos(angle) * wheel / 2; c.moveTo(x, mount.y - WHEEL / 2 + .3); c.lineTo(x, mount.y + WHEEL / 2 - .3); } c.stroke();
    }
    c.fillStyle = live?.isTouching ? '#d3622f' : '#2c5fb8'; box(0, 0, length, width - WHEEL * .7, 2); c.fill(); c.strokeStyle = '#0e1c36'; c.lineWidth = .3; c.stroke();
    c.fillStyle = '#ffffffb0'; c.beginPath(); c.moveTo(length * .2, 0); c.lineTo(length * .02, -width * .16); c.lineTo(length * .02, width * .16); c.closePath(); c.fill();
    for (const mount of sensors) {
        const type = host.typeOf(mount.part), [w, h] = SIZES[type]; c.save(); c.translate(mount.x, mount.y); c.rotate((mount.angle + (live?.turns[mount.part] ?? 0)) * RADIAN);
        if (type === 'hc-sr04') { c.fillStyle = '#157a5a'; box(-.4, 0, w * 1.2, h * 2, .3); c.fill(); mark(mount); c.fillStyle = '#c9cdd3'; for (const y of [-1.2, 1.2]) { box(.5, y, 1, 1.6, .2); c.fill(); } }
        else if (type === 'vl53l0x') { c.fillStyle = '#4b2a86'; box(0, 0, w * 2, h * 2, .2); c.fill(); mark(mount); c.fillStyle = '#17181b'; box(.3, 0, .5, 1, .1); c.fill(); }
        else if (type === 'lidar') { c.fillStyle = '#2b2e34'; c.beginPath(); c.arc(0, 0, w, 0, Math.PI * 2); c.fill(); mark(mount); c.fillStyle = '#5b616c'; c.beginPath(); c.arc(0, 0, w * .6, 0, Math.PI * 2); c.fill(); c.fillStyle = '#ff4d43'; box(w * .5, 0, .6, .6, .1); c.fill(); }
        else if (type === 'line-sensor') { const reading = live?.readings[mount.part]; c.fillStyle = '#101114'; box(0, 0, w * 2, h * 2, .25); c.fill(); mark(mount); c.fillStyle = reading === undefined ? '#6b6e78' : reading < 45 ? '#ff4d43' : '#4cc38a'; c.beginPath(); c.arc(0, 0, .42, 0, Math.PI * 2); c.fill(); }
        else if (type === 'gripper') {
            const grip = live?.grips[mount.part], { jaw, thick, base } = GRIPPER, half = (grip?.gap ?? host.propertyOf(mount.part, 'opening') ?? 10) / 2, end = base[0] / 2 + jaw; c.strokeStyle = '#3d424b'; c.lineWidth = 1; c.lineCap = 'round'; for (const side of [-1, 1]) { c.beginPath(); c.moveTo(.4, side * 1.2); c.lineTo(3, side * (half + thick / 2)); c.stroke(); }
            c.fillStyle = grip?.held >= 0 ? '#ffb547' : grip?.isLifted ? '#8fb6ff' : '#70757f'; for (const side of [-1, 1]) { box((base[0] / 2 + end) / 2, side * (half + thick / 2), jaw, thick, .3); c.fill(); }
            c.fillStyle = '#23252b'; box(0, 0, base[0], base[1], .4); c.fill(); mark(mount);
        } else { c.fillStyle = '#5b3fa0'; box(0, 0, w * 2, h * 2, .25); c.fill(); mark(mount); }
        c.restore();
    }
    c.restore();
}
