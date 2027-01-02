// The circuit as a picture: the parts, the wires with their ways, and what the simulation shows on them.
import { plugsOf } from './breadboard.js';
import { boundsOf, centerOf, distanceTo, exitOf, labelOf, toCanvas, toPart } from './geometry.js';
import { WireCurrents } from './currents.js';
import { drawPart } from './parts.js';
import { quickRoute, routeAll, through } from './router.js';
import { colors } from './theme.js';

/** The widths of the wires by their sizes, from a thin one to a cable. */
export const widthOf = wire => [1.6, 2.6, 4.2, 6][(wire.size ?? 0) + 1];

/** The way between two dots of a current. */
const DOTS = 12;

const EMPTY = { id: '', parts: [], wires: [], nets: [], probes: [], buses: [] };

export class Scene {
    circuit = EMPTY; parts = new Map(); ways = new Map(); nets = new Map(); states = {}; volts = {}; plugs = []; /** What flows in the wires: { id: { current, phase } }. */ flows = new Map(); #laid = ''; #shares = null;

    /** @param catalog Map of the types and the descriptors of the parts. */
    constructor(catalog) { this.catalog = catalog; }

    use(circuit) {
        // The breadboards lie under all the other parts.
        const isBoard = part => Boolean(this.catalog.get(part.type).isBreadboard);
        if (circuit.parts.some(isBoard)) circuit = { ...circuit, parts: [...circuit.parts.filter(isBoard), ...circuit.parts.filter(part => !isBoard(part))] };
        this.#shares = null; this.circuit = circuit; this.parts = new Map(circuit.parts.map(part => [part.id, part]));
        this.nets = new Map(circuit.nets.flatMap((net, i) => net.map(pin => [pin, i + 1])));
        const laid = JSON.stringify([circuit.parts.map(({ id, x, y, rotation, isMirrored }) => [id, x, y, rotation, isMirrored]), circuit.wires.map(({ id, from, to, route }) => [id, from, to, route])]);
        if (laid !== this.#laid) { this.#laid = laid; this.#layOut(); }
    }

    #layOut() {
        this.plugs = plugsOf(this.circuit.parts, this.catalog);
        this.ways = routeAll(this.circuit.wires.map(wire => {
            const from = this.endOf(wire.from), to = this.endOf(wire.to);
            return { id: wire.id, net: this.nets.get(wire.from) ?? 0, from, to, fixed: wire.route.length ? through(from, wire.route.map(({ x, y }) => [x, y]), to) : null };
        }), this.circuit.parts.map(part => ({ part, descriptor: this.catalog.get(part.type) })));
    }

    /** Takes the currents of the pins, see `WireCurrents`; null when nothing runs. */
    useCurrents(pins) {
        if (!pins) { this.flows = new Map(); return; }
        this.#shares ??= new WireCurrents(this.circuit, this.catalog);
        const flows = new Map(); for (const [id, current] of this.#shares.share(pins)) flows.set(id, { current, phase: this.flows.get(id)?.phase ?? 0 }); this.flows = flows;
    }

    /** Moves the dots of the currents by some seconds: ten times more current goes only a few times faster, so that a lamp and a motor are seen side by side. Returns whether anything moves. */
    flow(seconds) {
        let isMoving = false;
        for (const flow of this.flows.values()) { const amperes = Math.abs(flow.current); if (amperes < 2e-5) continue; flow.phase = (flow.phase + Math.sign(flow.current) * seconds * 14 * Math.log10(1 + amperes * 1e4)) % DOTS; isMoving = true; }
        return isMoving;
    }

    descriptorOf(part) { return this.catalog.get(part.type); }

    /** Adds the parts that are plugged into the breadboards among these. */
    withPlugged(ids) { return new Set([...ids, ...this.plugs.filter(plug => ids.has(plug.board)).map(plug => plug.part)]); }

    /** Where the pins of parts come into holes: [{ x, y, isFree }]; a hole is not free when another pin is in it. */
    landingOf(parts, shift = null) {
        const moved = new Set(parts.map(part => part.id)), taken = new Set(this.plugs.filter(plug => !moved.has(plug.part)).map(plug => `${plug.board}.${plug.hole}`));
        return plugsOf(this.circuit.parts, this.catalog, shift, parts).map(({ board, hole, x, y }) => ({ x, y, isFree: !taken.has(`${board}.${hole}`) }));
    }

    /** The place of a pin 'part.pin' on the canvas and the way a wire leaves it. */
    endOf(reference, shift) {
        const dot = reference.indexOf('.'), part = this.parts.get(reference.slice(0, dot)), descriptor = this.catalog.get(part.type), pin = descriptor.pins.find(item => item.name === reference.slice(dot + 1)), [x, y] = toCanvas(part, descriptor, pin.x, pin.y), [dx, dy] = shift?.ids.has(part.id) ? [shift.x, shift.y] : [0, 0];
        return { point: [x + dx, y + dy], exit: exitOf(part, descriptor, pin) };
    }

    /** The way of a wire; the parts of a drag are shifted. */
    wayOf(wire, shift) {
        const dot = reference => reference.slice(0, reference.indexOf('.')), isFrom = shift?.ids.has(dot(wire.from)), isTo = shift?.ids.has(dot(wire.to)), way = this.ways.get(wire.id) ?? [];
        if (!shift || (!isFrom && !isTo)) return way;
        if (isFrom && isTo) return way.map(([x, y]) => [x + shift.x, y + shift.y]);
        const from = this.endOf(wire.from, shift), to = this.endOf(wire.to, shift);
        return wire.route.length ? through(from, wire.route.map(({ x, y }) => [x, y]), to) : quickRoute(from.point, from.exit, to.point, to.exit);
    }

    /** The edges of the parts, or null when there are none. */
    bounds(ids) {
        const boxes = this.circuit.parts.filter(part => !ids || ids.has(part.id)).map(part => boundsOf(part, this.catalog.get(part.type)));
        if (!boxes.length) return null;
        const points = ids ? [] : [...this.ways.values()].flat();
        return { left: Math.min(...boxes.map(box => box.left), ...points.map(point => point[0])), top: Math.min(...boxes.map(box => box.top), ...points.map(point => point[1])), right: Math.max(...boxes.map(box => box.right), ...points.map(point => point[0])), bottom: Math.max(...boxes.map(box => box.bottom), ...points.map(point => point[1])) };
    }

    isHole(reference) { return Boolean(this.catalog.get(this.parts.get(reference.slice(0, reference.indexOf('.')))?.type)?.isBreadboard); }

    /** The nearest pin within a distance. What a part covers cannot be reached, but the holes beside its pins can. */
    pinAt(x, y, radius) {
        let best = null, least = radius;
        for (let i = this.circuit.parts.length - 1; i >= 0; i--) {
            const part = this.circuit.parts[i], descriptor = this.catalog.get(part.type), [px, py] = toPart(part, descriptor, x, y);
            if (px < -radius || py < -radius || px > descriptor.width + radius || py > descriptor.height + radius) continue;
            for (const pin of descriptor.pins) { const distance = Math.hypot(pin.x - px, pin.y - py); if (distance < least) { least = distance; best = `${part.id}.${pin.name}`; } }
            if (px >= 5 && py >= 5 && px <= descriptor.width - 5 && py <= descriptor.height - 5) return best;
        }
        return best;
    }

    partAt(x, y) {
        for (let i = this.circuit.parts.length - 1; i >= 0; i--) { const part = this.circuit.parts[i], descriptor = this.catalog.get(part.type), [px, py] = toPart(part, descriptor, x, y); if (px >= 0 && py >= 0 && px <= descriptor.width && py <= descriptor.height) return { part, x: px, y: py }; }
        return null;
    }

    wireAt(x, y, radius) {
        let best = null, least = radius;
        for (const wire of this.circuit.wires) { const { distance, index } = distanceTo(this.ways.get(wire.id) ?? [], x, y); if (distance < least) { least = distance; best = { wire, index }; } }
        return best;
    }

    /** Whether a pin is a port for a hose. */
    isOil(pin) { const dot = pin.indexOf('.'), part = this.parts.get(pin.slice(0, dot)), name = pin.slice(dot + 1); return part !== undefined && this.catalog.get(part.type)?.pins.find(pin => pin.name === name)?.isOil === true; }

    /** A hose: black rubber with light on it, a stripe of its colour, and a fitting of steel at each end. */
    #hose(context, wire, points, mark, flow) {
        if (points.length < 2) return; const width = 5 + (wire.size ?? 0) * 1.4, line = (color, size) => { context.strokeStyle = color; context.lineWidth = size; context.stroke(); };
        trace(context, points, 9); context.lineJoin = context.lineCap = 'round'; line(mark ?? colors.hose, width + (mark ? 3 : 1.8)); line('#24262b', width); line('#3d4149', width * .55); line(wire.color, width * .22);
        if (flow && Math.abs(flow.current) >= .02) { context.save(); context.setLineDash([.01, DOTS]); context.lineDashOffset = -flow.phase; line('#0b0c0e', width * .7 + 1.6); line('#ffcf5a', width * .7); context.restore(); }
        for (const [[x, y], [nx, ny]] of [[points[0], points[1]], [points.at(-1), points.at(-2)]]) { const long = Math.hypot(nx - x, ny - y) || 1, far = Math.min(8, long), ex = x + (nx - x) / long * far, ey = y + (ny - y) / long * far; context.lineCap = 'butt'; context.beginPath(); context.moveTo(x, y); context.lineTo(ex, ey); line('#565c67', width + 3.4); line('#c9ced6', width + 1.8); line('#eef1f4', width * .4); }
    }

    /** Draws the parts and the wires; the context is already in the units of the canvas. */
    draw(context, { visible, shift, selection = new Set(), hover = null, labels = false, levels = false, currents = false, moved = null } = {}) {
        for (const part of this.circuit.parts) {
            const descriptor = this.catalog.get(part.type), [cx, cy] = centerOf(descriptor), [dx, dy] = shift?.ids.has(part.id) ? [shift.x, shift.y] : [0, 0], box = boundsOf(part, descriptor);
            if (visible && (box.right + dx < visible.left - 60 || box.left + dx > visible.right + 60 || box.bottom + dy < visible.top - 60 || box.top + dy > visible.bottom + 60)) continue;
            context.save(); context.translate(part.x + cx + dx, part.y + cy + dy); context.rotate(part.rotation * Math.PI / 180); if (part.isMirrored) context.scale(-1, 1); context.translate(-cx, -cy);
            const draw = () => drawPart(context, part, descriptor, this.states[part.id]); if (part.isMirrored) unmirrored(context, draw); else draw();
            if (selection.has(part.id) || hover === part.id) { context.strokeStyle = selection.has(part.id) ? colors.chosen : colors.chosen + '80'; context.lineWidth = 1.6; context.beginPath(); context.roundRect(-5, -5, descriptor.width + 10, descriptor.height + 10, 5); context.stroke(); }
            context.restore();
        }
        for (const wire of this.circuit.wires) {
            if (this.isOil(wire.from)) { this.#hose(context, wire, moved?.id === wire.id ? moved.points : this.wayOf(wire, shift), selection.has(wire.id) ? colors.chosenWire : hover === wire.id ? colors.hoverWire : null, currents ? this.flows.get(wire.id) : null); continue; }
            const points = moved?.id === wire.id ? moved.points : this.wayOf(wire, shift), isChosen = selection.has(wire.id), width = widthOf(wire), flow = currents ? this.flows.get(wire.id) : null;
            if (points.length < 2) continue;
            trace(context, points);
            context.lineJoin = context.lineCap = 'round';
            context.strokeStyle = isChosen ? colors.chosenWire : hover === wire.id ? colors.hoverWire : colors.edge; context.lineWidth = width + (isChosen ? 2.4 : 1.8); context.stroke();
            context.strokeStyle = wire.color; context.lineWidth = width; context.stroke();
            const volts = levels ? Math.abs(this.volts[wire.from] ?? 0) : 0;
            if (flow && Math.abs(flow.current) >= 2e-5) { context.save(); context.setLineDash([.01, DOTS]); context.lineDashOffset = -flow.phase; context.strokeStyle = colors.edge; context.lineWidth = width * .5 + 2.2; context.stroke(); context.strokeStyle = colors.flow; context.lineWidth = width * .5 + .9; context.stroke(); context.restore(); }
            else if (volts > .3) { context.save(); context.globalAlpha = Math.min(1, volts / 5) * .85; context.strokeStyle = '#ffffff'; context.lineWidth = width * .35; context.stroke(); context.restore(); }
            for (const [x, y] of [points[0], points.at(-1)]) { context.beginPath(); context.arc(x, y, Math.max(2.5, width / 2 + .6), 0, Math.PI * 2); context.fillStyle = wire.color; context.fill(); context.strokeStyle = colors.edge; context.lineWidth = .8; context.stroke(); }
        }
        if (labels) {
            context.font = '500 8px Inter, sans-serif'; context.textBaseline = 'top'; context.lineJoin = 'round';
            // On a breadboard the names would cover the holes, so a name is seen when its part is chosen or under the mouse.
            const plugged = new Set(this.plugs.map(plug => plug.part));
            for (const part of this.circuit.parts) { if (plugged.has(part.id) && !selection.has(part.id) && hover !== part.id) continue; const place = labelOf(part, this.catalog.get(part.type)), [dx, dy] = shift?.ids.has(part.id) ? [shift.x, shift.y] : [0, 0], x = place.x + dx, y = place.y + dy; context.textAlign = place.align; context.strokeStyle = colors.stage; context.lineWidth = 3.5; context.strokeText(part.label, x, y); context.fillStyle = colors.label; context.fillText(part.label, x, y); }
        }
    }
}

/** Draws a mirrored part: its words and pictures still read from left to right. */
function unmirrored(context, draw) {
    const flip = (x, paint) => { context.save(); context.translate(x, 0); context.scale(-1, 1); paint(); context.restore(); }, sides = { left: 'right', right: 'left', start: 'right', end: 'left' };
    const words = name => function (text, x, y, ...rest) { const original = Object.getPrototypeOf(context)[name]; flip(x, () => { context.textAlign = sides[context.textAlign] ?? context.textAlign; original.call(context, text, 0, y, ...rest); }); };
    context.fillText = words('fillText'); context.strokeText = words('strokeText');
    try { draw(); } finally { delete context.fillText; delete context.strokeText; }
}

/** Makes the path of a wire with round corners. */
export function trace(context, points, most = 5) {
    context.beginPath(); context.moveTo(...points[0]);
    for (let i = 1; i < points.length - 1; i++) { const [x, y] = points[i], [ax, ay] = points[i - 1], [bx, by] = points[i + 1], radius = Math.min(most, Math.hypot(x - ax, y - ay) / 2, Math.hypot(bx - x, by - y) / 2); context.arcTo(x, y, bx, by, radius); }
    context.lineTo(...points.at(-1));
}

/** A picture of a circuit for the lists of projects; gives a data address. */
export function pictureOf(catalog, circuit, width, height, states = {}, type = 'image/webp') {
    const scene = new Scene(catalog); scene.use(circuit); scene.states = states;
    const canvas = document.createElement('canvas'), context = canvas.getContext('2d'), box = scene.bounds(); canvas.width = width; canvas.height = height;
    context.fillStyle = colors.stage; context.fillRect(0, 0, width, height);
    if (!box) return null;
    const scale = Math.min(2.5, (width - 24) / (box.right - box.left + 20), (height - 24) / (box.bottom - box.top + 20));
    context.translate(width / 2, height / 2); context.scale(scale, scale); context.translate(-(box.left + box.right) / 2, -(box.top + box.bottom) / 2);
    scene.draw(context);
    return canvas.toDataURL(type, .86);
}
