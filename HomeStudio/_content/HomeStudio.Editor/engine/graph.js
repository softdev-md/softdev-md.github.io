// The diagram of the automation: nodes with ports, links in the colour of their signal, the values of the simulation on top.
import { Surface } from './surface.js';
import { colour } from './theme.js';
import { fade, drawIcon } from './paint.js';
import { TAU, round, boundsOfPoints, overlap, join } from './geometry.js';

const WIDTH = 176, HEAD = 26, NOTE = 15, ROW = 17, FOOT = 7, GROWING = new Set(['and', 'or', 'average']);

export class Graph extends Surface {
    #places = new Map(); #shown = null; #drag = null; #over = null; #marquee = null; #fitsNext = false; #least = 0; #wasEmpty = false;

    constructor(app) { super(app, .15, 2.5); }

    get space() { return this.app.space; }
    get isAnimated() { return this.app.isRunning && this.space?.links.length > 0; }
    pans() { return false; }

    open(space) {
        if (this.#shown && this.width && !this.isFitted) this.#places.set(this.#shown, [this.scale, this.left, this.top]);
        this.#shown = space.id;
        this.#drag = null;
        const place = this.#places.get(space.id);
        if (place) { this.isFitted = false; [this.scale, this.left, this.top] = place; this.invalidate(); } else this.fitAll(.58);
    }
    forget() { this.#places.clear(); this.#shown = null; }
    resized(isFirst) { if (isFirst && this.space && !this.#places.has(this.space.id)) this.fitAll(.58); }
    patched() { if (this.#fitsNext) { this.#fitsNext = false; this.fitAll(); } this.invalidate(); }
    refit() { this.fitAll(this.#least); }
    /** Keeps the whole diagram in sight while something else than the hand of the user changes it. */
    follow() { if (this.isFitted || this.#wasEmpty) this.fitAll(.45); }
    /** Shows the whole diagram, or its beginning when it would be too small to read. */
    fitAll(least = 0) {
        if (!this.space) return;
        const nodes = this.space.nodes;
        [this.isFitted, this.#least, this.#wasEmpty] = [this.width > 0 && nodes.length > 0, least, nodes.length === 0];
        if (nodes.length) {
            const box = join(nodes.map(node => this.box(node)));
            this.fit(box, 24, 1.1);
            if (!this.width || this.scale >= least) return;
            this.scale = least;
            const gap = (size, length) => length * least < size - 48 ? (size - length * least) / 2 : 24;
            this.left = gap(this.width, box.right - box.left) - box.left * least; this.top = gap(this.height, box.bottom - box.top) - box.top * least;
            this.invalidate();
        } else { this.scale = 1; this.left = this.top = 20; this.invalidate(); }
    }
    fitNext() { this.#fitsNext = true; }
    reveal(id) { const node = this.space.nodes.find(node => node.id === id || node.itemId === id); if (node && this.width) this.show(this.box(node)); }
    middle() { return { x: (this.width / 2 - this.left) / this.scale - WIDTH / 2, y: (this.height / 2 - this.top) / this.scale - 40 }; }

    // ── The form of a node

    get(node) { return this.app.drafts.get(node.id) ?? node; }
    itemOf(node) { return node.itemId ? this.app.find(node.itemId) : null; }
    kindOf(node) { const item = this.itemOf(node); return item ? this.app.itemOf(item.type) : this.app.nodeOf(node.type); }
    inputs(node) {
        const all = this.kindOf(node)?.inputs ?? [];
        if (!GROWING.has(node.type)) return all;
        // Two inputs, and one more as soon as they are taken.
        const last = Math.max(-1, ...this.space.links.filter(link => link.to === node.id).map(link => all.findIndex(port => port.key === link.input)));
        return all.slice(0, Math.min(all.length, Math.max(2, last + 2)));
    }
    outputs(node) { return this.kindOf(node)?.outputs ?? []; }
    note(node) {
        const { app } = this, value = key => node.values?.[key] ?? this.app.nodeOf(node.type)?.properties.find(property => property.key === key)?.default ?? 0, number = (key, digits = 1) => app.number(value(key), digits), hour = key => app.hour(value(key)), time = key => app.duration(value(key));
        switch (node.type) {
            case 'constant': return number('number', 2);
            case 'schedule': return `${hour('from')} – ${hour('to')}`;
            case 'pulse': return `${time('length')} / ${time('period')}`;
            case 'above': return `> ${number('threshold')}, ± ${number('hysteresis')}`;
            case 'below': return `< ${number('threshold')}, ± ${number('hysteresis')}`;
            case 'between': return `${number('low')} – ${number('high')}`;
            case 'delayOn': case 'delayOff': case 'impulse': return time('seconds');
            case 'thermostat': case 'regulator': return `${app.text('Ports.target')} ${number('setpoint')}`;
            case 'sequence': return `${number('steps', 0)} × ${time('seconds')}`;
            case 'scale': return `${number('inLow')}…${number('inHigh')} → ${number('outLow', 2)}…${number('outHigh', 2)}`;
            case 'send': case 'receive': return node.name || '—';
            default: return null;
        }
    }
    title(node) { return this.itemOf(node)?.name ?? (node.name && node.type !== 'send' && node.type !== 'receive' ? node.name : this.app.text('Nodes.' + node.type)); }
    headOf(node) { return HEAD + (this.note(node) === null ? 0 : NOTE); }
    heightOf(node) { return this.headOf(node) + Math.max(1, this.inputs(node).length, this.outputs(node).length) * ROW + FOOT; }
    box(node) { const now = this.get(node); return { left: now.x, top: now.y, right: now.x + WIDTH, bottom: now.y + this.heightOf(node) }; }
    port(node, key, isOutput) {
        const now = this.get(node), index = (isOutput ? this.outputs(node) : this.inputs(node)).findIndex(port => port.key === key);
        return index < 0 ? null : { x: now.x + (isOutput ? WIDTH : 0), y: now.y + this.headOf(node) + (index + .5) * ROW };
    }
    #switchOf(node) { const now = this.get(node); return node.type === 'toggle' ? { left: now.x + 10, top: now.y + this.headOf(node) + 1, right: now.x + 42, bottom: now.y + this.headOf(node) + 17 } : null; }

    // ── What lies under the pointer

    #portAt(point) {
        const reach = 9 / Math.max(this.scale, .5);
        for (const node of this.space.nodes.toReversed()) for (const isOutput of [true, false]) for (const port of isOutput ? this.outputs(node) : this.inputs(node)) {
            const place = this.port(node, port.key, isOutput);
            if (Math.hypot(place.x - point.x, place.y - point.y) < reach) return { node, port, isOutput };
        }
        return null;
    }
    #nodeAt(point) { return this.space.nodes.findLast(node => { const box = this.box(node); return point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom; }); }
    #linkAt(point) {
        const reach = 6 / this.scale;
        return this.space.links.find(link => { const ends = this.#endsOf(link); if (!ends) return false; for (let i = 0; i <= 24; i++) { const place = this.#pointOf(...ends, i / 24), next = this.#pointOf(...ends, Math.min(1, (i + 1) / 24)); const x = next.x - place.x, y = next.y - place.y, share = Math.max(0, Math.min(1, ((point.x - place.x) * x + (point.y - place.y) * y) / (x * x + y * y || 1))); if (Math.hypot(place.x + x * share - point.x, place.y + y * share - point.y) < reach) return true; } return false; });
    }
    #endsOf(link) {
        const from = this.space.nodes.find(node => node.id === link.from), to = this.space.nodes.find(node => node.id === link.to), a = from && this.port(from, link.output, true), b = to && this.port(to, link.input, false);
        return a && b ? [a, b] : null;
    }
    #bend(a, b) { return Math.max(36, Math.min(160, Math.abs(b.x - a.x) * .5 + (b.x < a.x ? 60 : 0))); }
    #pointOf(a, b, t) { const bend = this.#bend(a, b), s = 1 - t; return { x: s * s * s * a.x + 3 * s * s * t * (a.x + bend) + 3 * s * t * t * (b.x - bend) + t * t * t * b.x, y: s * s * s * a.y + 3 * s * s * t * a.y + 3 * s * t * t * b.y + t * t * t * b.y }; }

    // ── The pointer

    hover(point) {
        const port = this.#portAt(point), node = port ? null : this.#nodeAt(point), link = port || node ? null : this.#linkAt(point), over = port ? port.node.id + port.port.key + port.isOutput : node?.id ?? link?.id ?? null;
        this.use(port ? 'crosshair' : node || link ? 'pointer' : 'default');
        if (over !== this.#over) { this.#over = over; this.invalidate(); }
    }
    leave() { this.#over = null; this.invalidate(); }

    press(point, event) {
        const port = this.#portAt(point), isAdding = event.shiftKey || event.ctrlKey || event.metaKey;
        if (port) {
            const taken = port.isOutput ? null : this.space.links.find(link => link.to === port.node.id && link.input === port.port.key);
            // A link is taken off its input and goes on from its output.
            this.#drag = taken ? { kind: 'link', isOutput: true, node: this.space.nodes.find(node => node.id === taken.from), port: this.#portOf(taken.from, taken.output), removed: taken.id, point } : { kind: 'link', ...port, point };
            return;
        }
        const node = this.#nodeAt(point);
        if (node) {
            const button = this.#switchOf(node);
            if (button && point.x >= button.left && point.x <= button.right && point.y >= button.top && point.y <= button.bottom) { this.app.send('Pressed', node.id); return; }
            const isSelected = this.app.selection.has(node.id);
            if (!isSelected || isAdding) this.app.select([node.id], isAdding);
            this.#drag = { kind: 'move', node, wasSelected: isSelected, isAdding, nodes: this.space.nodes.filter(node => this.app.selection.has(node.id)) };
            return;
        }
        const link = this.#linkAt(point);
        if (link) { this.app.select([link.id], isAdding); return; }
        if (!isAdding) this.app.select([]);
        this.#drag = { kind: 'marquee', isAdding };
    }

    #portOf(nodeId, key) { const node = this.space.nodes.find(node => node.id === nodeId); return this.outputs(node).find(port => port.key === key); }

    drag(point, start) {
        const drag = this.#drag;
        if (!drag) return;
        if (drag.kind === 'link') { drag.point = point; drag.target = this.#targetAt(point); }
        else if (drag.kind === 'marquee') this.#marquee = [start, point];
        else if (drag.moved || Math.hypot(point.sx - start.sx, point.sy - start.sy) > 3) {
            drag.moved = true;
            this.app.drafts.clear();
            for (const node of drag.nodes) this.app.drafts.set(node.id, { ...node, x: round(node.x + point.x - start.x, 10), y: round(node.y + point.y - start.y, 10) });
        }
        this.invalidate();
    }

    /** Where a link would go: the port under the pointer, or the first free one of the node there. */
    #targetAt(point) {
        const { isOutput, node: own, port: from } = this.#drag, port = this.#portAt(point);
        if (port && port.isOutput !== isOutput && port.node.id !== own.id) return port;
        const node = this.#nodeAt(point);
        if (!node || node.id === own.id) return null;
        const free = (isOutput ? this.inputs(node) : this.outputs(node)).filter(port => !isOutput || !this.space.links.some(link => link.to === node.id && link.input === port.key && link.id !== this.#drag.removed)), found = free.find(port => (port.kind === 'number') === (from.kind === 'number')) ?? free[0];
        return found ? { node, port: found, isOutput: !isOutput } : null;
    }

    release(point) {
        const drag = this.#drag;
        this.#drag = null;
        if (!drag) return;
        if (drag.kind === 'link') {
            const target = (this.#drag = drag, this.#targetAt(point));
            this.#drag = null;
            if (target) { const [from, to] = drag.isOutput ? [drag, target] : [target, drag]; if (!this.space.links.some(link => link.id === drag.removed && link.to === to.node.id && link.input === to.port.key)) this.app.send('Linked', from.node.id, from.port.key, to.node.id, to.port.key, drag.removed ?? null); }
            else if (drag.removed) this.app.send('Linked', null, null, null, null, drag.removed);
        } else if (drag.kind === 'marquee' && this.#marquee) { const box = boundsOfPoints(this.#marquee); this.app.select(this.space.nodes.filter(node => overlap(this.box(node), box)).map(node => node.id), drag.isAdding); }
        else if (drag.moved) this.app.commit('nodes');
        else if (drag.kind === 'move' && drag.wasSelected && !drag.isAdding && this.app.selection.size > 1) this.app.select([drag.node.id]);
        this.#marquee = null;
        this.invalidate();
    }

    cancel() { this.app.drafts.clear(); this.#drag = this.#marquee = null; this.invalidate(); }
    key(keys) { if (this.#drag && keys === 'Escape') { this.cancel(); return true; } return false; }
    double(point) { const node = this.#nodeAt(point); if (node && !this.#portAt(point)) this.app.send('Pressed', node.id); }
    dragOver(point, dragged) { return !!dragged?.node; }
    drop(point, dragged) { if (dragged?.node) this.app.send('NodePlaced', dragged.node, round(point.x - WIDTH / 2, 10), round(point.y - HEAD / 2, 10)); }

    place(type) {
        const nodes = this.space.nodes;
        let { x, y } = this.width ? this.middle() : { x: 40, y: Math.max(0, ...nodes.map(node => node.y + 110)) + 40 };
        while (nodes.some(node => overlap(this.box(node), { left: x, top: y, right: x + WIDTH, bottom: y + 70 }))) y += 30;
        this.app.send('NodePlaced', type, round(x, 10), round(y, 10));
    }

    /** Puts every group of linked nodes into columns from the sensors to the drives. */
    tidy() {
        const { nodes, links } = this.space, group = new Map(nodes.map(node => [node.id, node.id])), root = id => group.get(id) === id ? id : root(group.get(id));
        for (const link of links) group.set(root(link.from), root(link.to));
        const groups = Map.groupBy(nodes, node => root(node.id)), known = links.filter(link => group.has(link.from) && group.has(link.to));
        let top = 40;
        this.app.drafts.clear();
        for (const members of [...groups.values()].sort((a, b) => Math.min(...a.map(node => node.y)) - Math.min(...b.map(node => node.y)))) {
            const depth = new Map(members.map(node => [node.id, 0]));
            for (let turn = 0; turn < members.length; turn++) { let changed = false; for (const link of known) if (depth.has(link.from) && depth.get(link.to) < depth.get(link.from) + 1 && depth.get(link.from) < members.length) { depth.set(link.to, depth.get(link.from) + 1); changed = true; } if (!changed) break; }
            const columns = Map.groupBy(members, node => depth.get(node.id)), places = new Map();
            let bottom = top;
            for (const column of [...columns.keys()].sort((a, b) => a - b)) {
                const wish = node => { const own = known.filter(link => link.to === node.id && places.has(link.from)).map(link => places.get(link.from)); return own.length ? own.reduce((sum, y) => sum + y, 0) / own.length : node.y; };
                let y = top;
                for (const node of columns.get(column).sort((a, b) => wish(a) - wish(b))) { places.set(node.id, y); this.app.drafts.set(node.id, { ...node, x: 40 + column * 240, y }); y += round(this.heightOf(node) + 22, 10); }
                bottom = Math.max(bottom, y);
            }
            top = bottom + 20;
        }
        this.fitNext();
        this.app.commit('tidy');
    }

    // ── Drawing

    /** The whole diagram of a space as a picture of its own. */
    picture(space) {
        const box = join(space.nodes.map(node => this.box(node))), margin = 24, scale = Math.min(1.1, 1500 / (box.right - box.left + margin * 2), 1200 / (box.bottom - box.top + margin * 2));
        const width = Math.ceil((box.right - box.left + margin * 2) * scale), height = Math.ceil((box.bottom - box.top + margin * 2) * scale);
        const canvas = Object.assign(document.createElement('canvas'), { width, height }), kept = [this.scale, this.left, this.top, this.width, this.height, this.#drag, this.#over];
        try {
            [this.scale, this.left, this.top, this.width, this.height, this.#drag, this.#over] = [scale, (margin - box.left) * scale, (margin - box.top) * scale, width, height, null, null];
            this.draw(canvas.getContext('2d'), 0);
        } finally { [this.scale, this.left, this.top, this.width, this.height, this.#drag, this.#over] = kept; }
        return canvas;
    }

    draw(context, now) {
        const { app, space } = this, time = now / 1000;
        context.fillStyle = colour('graph-paper'); context.fillRect(0, 0, this.width, this.height);
        const step = 20 * this.scale * (this.scale < .5 ? 5 : 1);
        context.fillStyle = colour('graph-dot');
        for (let x = this.left % step; x < this.width; x += step) for (let y = this.top % step; y < this.height; y += step) context.fillRect(x, y, 1.2, 1.2);
        if (!space) return;
        context.save();
        context.translate(this.left, this.top); context.scale(this.scale, this.scale);
        for (const link of space.links) this.#drawLink(context, link, time);
        for (const node of space.nodes) this.#drawNode(context, node);
        const drag = this.#drag;
        if (drag?.kind === 'link') {
            const own = this.port(drag.node, drag.port.key, drag.isOutput), end = drag.target ? this.port(drag.target.node, drag.target.port.key, drag.target.isOutput) : drag.point, [a, b] = drag.isOutput ? [own, end] : [end, own];
            this.#curve(context, a, b); context.strokeStyle = colour('signal-' + drag.port.kind); context.lineWidth = 2; context.setLineDash(drag.target ? [] : [6, 4]); context.stroke(); context.setLineDash([]);
            if (drag.target) { context.beginPath(); context.arc(end.x, end.y, 8, 0, TAU); context.stroke(); }
        }
        if (this.#marquee) { const box = boundsOfPoints(this.#marquee); context.fillStyle = fade(colour('accent'), .12); context.strokeStyle = colour('accent'); context.lineWidth = 1 / this.scale; context.fillRect(box.left, box.top, box.right - box.left, box.bottom - box.top); context.strokeRect(box.left, box.top, box.right - box.left, box.bottom - box.top); }
        context.restore();
    }

    #curve(context, a, b) { const bend = this.#bend(a, b); context.beginPath(); context.moveTo(a.x, a.y); context.bezierCurveTo(a.x + bend, a.y, b.x - bend, b.y, b.x, b.y); }

    #drawLink(context, link, time) {
        const { app } = this, ends = this.#endsOf(link);
        if (!ends || this.#drag?.removed === link.id) return;
        const from = this.space.nodes.find(node => node.id === link.from), index = this.outputs(from).findIndex(port => port.key === link.output), port = this.outputs(from)[index], value = this.#signals(from)?.[index] ?? 0, isOn = port.kind === 'number' ? true : value > .04, color = colour('signal-' + port.kind), isMarked = app.selection.has(link.id);
        this.#curve(context, ...ends);
        if (isMarked || this.#over === link.id) { context.strokeStyle = fade(colour('accent'), .35); context.lineWidth = 8; context.stroke(); }
        context.strokeStyle = isOn ? color : fade(color, .35); context.lineWidth = isOn && port.kind !== 'number' ? 2.4 : 1.7; context.stroke();
        if (!app.isRunning || !isOn) return;
        const count = Math.max(1, Math.round(Math.hypot(ends[1].x - ends[0].x, ends[1].y - ends[0].y) / 90)), speed = port.kind === 'number' ? .35 : .7;
        context.fillStyle = port.kind === 'number' ? fade(color, .75) : colour('graph-pulse');
        for (let i = 0; i < count; i++) { const place = this.#pointOf(...ends, (time * speed + i / count) % 1); context.beginPath(); context.arc(place.x, place.y, port.kind === 'number' ? 2.2 : 3, 0, TAU); context.fill(); }
    }

    #signals(node) { const signals = this.app.frame?.signals; return signals?.[node.id]; }

    #drawNode(context, node) {
        const { app } = this, box = this.box(node), item = this.itemOf(node), kind = this.kindOf(node), height = box.bottom - box.top, signals = this.#signals(node), level = item ? app.frame?.levels?.[item.id] ?? 0 : 0, inputs = this.inputs(node), outputs = this.outputs(node), isMarked = app.isMarked(node.id), font = colour('font');
        if (this.x(box.right) < 0 || this.y(box.bottom) < 0 || this.x(box.left) > this.width || this.y(box.top) > this.height || !kind) return;
        const isOn = item ? kind.inputs.length ? level > .04 : outputs[0]?.kind === 'switch' && signals?.[0] > .5 : outputs.length ? outputs.some((port, i) => port.kind !== 'number' && signals?.[i] > .04) : node.type !== 'display' && node.type !== 'send' && signals?.[0] > .5, group = item ? 'device' : kind.category;
        context.beginPath(); context.roundRect(box.left, box.top, WIDTH, height, 7);
        context.fillStyle = colour('graph-node'); context.shadowColor = colour('shadow'); context.shadowBlur = 8 * this.scale; context.shadowOffsetY = 2 * this.scale; context.fill();
        context.shadowColor = 'transparent';
        context.save(); context.clip();
        context.fillStyle = fade(colour('node-' + group), isOn ? .38 : .17); context.fillRect(box.left, box.top, WIDTH, HEAD);
        if (item && kind.inputs.length && level > .01) { context.fillStyle = fade(colour('live'), .3); context.fillRect(box.left, box.bottom - 4, WIDTH, 4); context.fillStyle = colour('live'); context.fillRect(box.left, box.bottom - 4, WIDTH * level, 4); }
        context.restore();
        context.beginPath(); context.roundRect(box.left, box.top, WIDTH, height, 7);
        context.strokeStyle = isMarked ? colour('accent') : isOn ? colour('live') : colour('edge'); context.lineWidth = isMarked ? 2 : 1; context.stroke();
        drawIcon(context, kind.icon, box.left + 14, box.top + HEAD / 2, 14, isOn ? colour('live') : colour('node-' + group));
        context.textBaseline = 'middle'; context.textAlign = 'left';
        context.font = `600 11.5px ${font}`; context.fillStyle = colour('text');
        context.fillText(this.#fitText(context, this.title(node), WIDTH - 34), box.left + 26, box.top + HEAD / 2 + .5);
        const note = this.note(node);
        if (note !== null) { context.font = `400 10.5px ${font}`; context.fillStyle = colour('text-3'); context.fillText(this.#fitText(context, note, WIDTH - 20), box.left + 10, box.top + HEAD + NOTE / 2 + 1); }
        const taken = new Set(this.space.links.filter(link => link.to === node.id).map(link => link.input)), used = new Set(this.space.links.filter(link => link.from === node.id).map(link => link.output));
        context.font = `400 11px ${font}`;
        for (const [ports, isOutput] of [[inputs, false], [outputs, true]]) ports.forEach((port, i) => {
            const place = this.port(node, port.key, isOutput), color = colour('signal-' + port.kind), isTaken = (isOutput ? used : taken).has(port.key);
            context.beginPath(); context.arc(place.x, place.y, this.#over === node.id + port.key + isOutput ? 6 : 4.5, 0, TAU);
            context.fillStyle = isTaken ? color : colour('graph-node'); context.fill(); context.strokeStyle = color; context.lineWidth = 1.6; context.stroke();
            context.textAlign = isOutput ? 'right' : 'left'; context.fillStyle = colour('text-2');
            const value = isOutput && signals && port.kind !== 'switch' ? app.value(port, signals[i] ?? 0) : null;
            if (value) { context.fillStyle = colour('text'); context.font = `600 11px ${font}`; context.fillText(value, place.x - 10, place.y); const width = context.measureText(value).width; context.font = `400 11px ${font}`; context.fillStyle = colour('text-3'); context.fillText(this.#fitText(context, app.text('Ports.' + port.key), WIDTH - width - 30 - (inputs[i] ? 60 : 0)), place.x - 15 - width, place.y); }
            else context.fillText(this.#fitText(context, app.text('Ports.' + port.key), node.type === 'toggle' ? 60 : inputs.length && outputs.length ? 80 : WIDTH - 24), place.x + (isOutput ? -10 : 10), place.y);
        });
        const button = this.#switchOf(node);
        if (button) { const isUp = signals?.[0] > .5; context.beginPath(); context.roundRect(button.left, button.top, 30, 15, 7.5); context.fillStyle = isUp ? colour('live') : colour('slider'); context.fill(); context.beginPath(); context.arc(button.left + (isUp ? 22 : 8), button.top + 7.5, 5.5, 0, TAU); context.fillStyle = '#fff'; context.fill(); }
        if (!outputs.length && !item && signals) { context.textAlign = 'right'; context.font = `600 12px ${font}`; context.fillStyle = colour('text'); const port = inputs[0]; context.fillText(port.kind === 'switch' ? app.text(signals[0] > .5 ? 'Canvas.on' : 'Canvas.off') : app.number(signals[0], 2), box.right - 10, box.top + this.headOf(node) + ROW / 2); }
    }

    #fitText(context, text, width) {
        if (context.measureText(text).width <= width) return text;
        while (text.length > 1 && context.measureText(text + '…').width > width) text = text.slice(0, -1);
        return text.trimEnd() + '…';
    }
}
