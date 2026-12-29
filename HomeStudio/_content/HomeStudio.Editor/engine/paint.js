// Draws a space from above: the plan itself, the buildings on a plot and the small pictures of the projects.
import { colour } from './theme.js';
import { drawIcon } from './icons.js';
import { partsOf, shade } from './shapes.js';
import { TAU, clamp, along, directionOf, distance, middleOf, footprintOf, boundsOfItem, areaOf } from './geometry.js';

const PLANTS = new Set(['tree', 'conifer', 'shrub', 'pot']);
/** The devices a sign with an icon stands for: they are too small to be seen in their real size. */
export const hasSign = descriptor => descriptor && (descriptor.isDevice || descriptor.category === 'water' && descriptor.type !== 'dripLine');

export const mix = (a, b, share) => {
    const read = color => { const value = parseInt(color.slice(1, 7), 16); return [value >> 16, value >> 8 & 255, value & 255]; }, x = read(a), y = read(b);
    return '#' + x.map((channel, i) => Math.round(channel + (y[i] - channel) * share).toString(16).padStart(2, '0')).join('');
};
export const fade = (color, alpha) => color.slice(0, 7) + Math.round(clamp(alpha, 0, 1) * 255).toString(16).padStart(2, '0');

/** A real house knows of a zone only what its sensors tell. */
export const knows = (zone, value) => !zone.told || zone.told.includes(value);

/** The values the zones are coloured by: two poles for the temperature, one growing colour for the others. The ends of a scale lie on whole steps. */
const HEATS = {
    temperature: { step: 5, least: 10, unit: 'C', of: zone => knows(zone, 'temperature') ? zone.temperature : null, colors: ['#257de0', '#8b8b90', '#dc3c3d'] },
    humidity: { step: 20, least: 40, top: 100, unit: 'percent', of: zone => knows(zone, 'humidity') ? zone.humidity : null, colors: ['#257de0'] },
    light: { steps: [100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000], unit: 'lx', of: zone => knows(zone, 'light') ? zone.light : null, colors: ['#e8a200'], bend: .6 },
    moisture: { step: 20, least: 40, top: 100, unit: 'percent', of: zone => knows(zone, 'moisture') ? zone.moisture : null, colors: ['#00a888'] },
    co2: { step: 200, least: 600, unit: 'ppm', of: zone => knows(zone, 'co2') ? zone.co2 : null, colors: ['#e76624'] },
};
/** Gets the scale for what is shown now, so that also a difference of one degree between two rooms is seen; null when nothing is coloured. */
export function scaleOf(name, space, frame) {
    const heat = HEATS[name];
    if (!heat || !space) return null;
    const values = (frame?.zones ?? []).filter(zone => space.kind === 'site' || zone.spaceId === space.id).map(heat.of).filter(value => value !== null && value !== undefined);
    if (!values.length) return null;
    const least = Math.min(...values), most = Math.max(...values);
    if (heat.steps) return { ...heat, low: 0, high: heat.steps.find(step => step >= most) ?? heat.steps.at(-1) };
    let low = Math.floor(least / heat.step) * heat.step, high = Math.ceil(most / heat.step) * heat.step;
    for (let isUp = true; high - low < heat.least; isUp = !isUp) if (isUp && high < (heat.top ?? Infinity) || low <= 0 && !heat.colors[1]) high += heat.step; else low -= heat.step;
    return { ...heat, low, high };
}
export function heatOf(heat, value) {
    const share = clamp((value - heat.low) / (heat.high - heat.low), 0, 1) ** (heat.bend ?? 1);
    if (heat.colors.length === 1) return fade(heat.colors[0], .06 + share * .74);
    const [cold, middle, hot] = heat.colors;
    return fade(share < .5 ? mix(cold, middle, share * 2) : mix(middle, hot, share * 2 - 1), .32 + Math.abs(share - .5) * .9);
}

export function trace(context, points, isClosed = true) {
    context.beginPath();
    points.forEach((point, i) => i ? context.lineTo(point.x, point.y) : context.moveTo(point.x, point.y));
    if (isClosed) context.closePath();
}

/** Draws one thing in its place. The context measures in metres, `pixel` is the size of a pixel. */
export function paintItem(context, item, descriptor, pixel, { level = 0, time = 0, alpha = 1 } = {}) {
    const color = item.color ?? descriptor.color, stroke = colour('plan-symbol'), paper = colour('plan-room'), isLight = document.documentElement.dataset.theme === 'light';
    context.save();
    context.translate(item.x, item.y);
    context.rotate(item.rotation * Math.PI / 180);
    context.globalAlpha *= alpha;
    context.lineWidth = pixel;
    if (PLANTS.has(descriptor.shape)) {
        const lobes = descriptor.shape === 'conifer' ? 14 : 9, size = Math.min(item.width, item.depth) / 2, tint = mix(color, paper, isLight ? .35 : .4);
        context.beginPath();
        for (let i = 0; i <= lobes * 8; i++) {
            const angle = i / (lobes * 8) * TAU, wave = descriptor.shape === 'conifer' ? .84 + Math.abs(Math.sin(angle * lobes / 2)) * .16 : .9 + Math.sin(angle * lobes) * .07;
            context.lineTo(Math.cos(angle) * size * wave * item.width / (size * 2), Math.sin(angle) * size * wave * item.depth / (size * 2));
        }
        context.closePath();
        context.fillStyle = fade(tint, .82); context.fill();
        context.strokeStyle = mix(color, stroke, .3); context.stroke();
        context.beginPath(); context.arc(0, 0, size * .12, 0, TAU); context.fillStyle = mix(color, '#000000', .3); context.fill();
    } else {
        const isTiny = Math.min(item.width, item.depth) / pixel < 5;
        for (const part of partsOf(descriptor.shape, item.width, item.depth, item.height, '#' + color.slice(1, 7))) {
            if (isTiny && part.form === 'ball') continue;
            context.save();
            context.translate(part.x, part.z);
            let { w, d } = part;
            if (part.across && part.form === 'cylinder') [w, d] = [part.h, part.w];
            else if (part.lie) [w, d] = [part.w, part.h];
            if (part.role === 'spin') context.rotate((part.axis === 'y' ? time * 7 : 0) * (level > .05 ? 1 : 0));
            if (part.role === 'slide') context.translate(w * .94 * level, 0);
            if (part.role === 'drop') part.axis === 'x' ? (w *= .15 + .85 * level) : (context.translate(0, -d * .47 * (1 - level)), d *= .06 + .94 * level);
            if (part.role === 'lift') context.globalAlpha *= 1 - level * .8;
            context.beginPath();
            if (part.form === 'box') context.rect(-w / 2, -d / 2, w, d);
            else if (part.form === 'cylinder' && (part.across || part.lie)) context.rect(-w / 2, -d / 2, w, d);
            else if (part.sides === 4) context.rect(-w * Math.SQRT1_2 / 2, -d * Math.SQRT1_2 / 2, w * Math.SQRT1_2, d * Math.SQRT1_2);
            else context.ellipse(0, 0, Math.max(w / 2, .001), Math.max(d / 2, .001), 0, 0, TAU);
            const live = part.role === 'heat' ? ['#ff5a30', level] : part.role === 'glow' ? ['#ffd666', level] : part.role === 'cool' ? ['#4db8ff', level] : null;
            context.fillStyle = fade(live && live[1] > .02 ? mix(mix(part.color, paper, .3), live[0], live[1]) : mix(part.color, paper, isLight ? .22 : .42), part.opacity ?? 1);
            context.fill();
            if (!isTiny || part.w === item.width) { context.strokeStyle = part.form === 'ball' ? mix(part.color, stroke, .35) : stroke; context.stroke(); }
            context.restore();
        }
    }
    context.restore();
}

function paintOpening(context, wall, opening, pixel, isMarked) {
    const u = directionOf(wall), middle = along(wall, opening.offset), half = opening.width / 2, t = wall.thickness, side = opening.isFlipped ? -1 : 1, stroke = isMarked ? colour('accent') : colour('plan-symbol');
    context.save();
    context.translate(middle.x, middle.y);
    context.rotate(Math.atan2(u.y, u.x));
    context.fillStyle = colour('plan-room');
    context.fillRect(-half, -t / 2 - pixel, opening.width, t + pixel * 2);
    context.lineWidth = pixel * (isMarked ? 2 : 1.2);
    context.strokeStyle = stroke;
    if (opening.kind === 'window') {
        context.fillStyle = fade(colour('plan-glass'), .3);
        context.fillRect(-half, -t / 2, opening.width, t);
        context.strokeRect(-half, -t / 2, opening.width, t);
        context.strokeStyle = colour('plan-glass');
        context.beginPath(); context.moveTo(-half, 0); context.lineTo(half, 0); context.stroke();
    } else if (opening.kind === 'gate') {
        context.strokeRect(-half, -t * .2, opening.width, t * .4);
        context.setLineDash([pixel * 5, pixel * 4]);
        context.strokeRect(-half, t / 2 * side, opening.width, Math.min(opening.height, 2.4) * .5 * side);
    } else {
        context.beginPath(); context.moveTo(-half, t / 2 * side); context.lineTo(-half, (t / 2 + opening.width) * side); context.stroke();
        context.lineWidth = pixel * .8;
        context.beginPath(); context.arc(-half, t / 2 * side, opening.width, side > 0 ? 0 : 0, side * Math.PI / 2, side < 0); context.stroke();
        context.beginPath(); context.moveTo(-half, -t / 2); context.lineTo(-half, t / 2); context.moveTo(half, -t / 2); context.lineTo(half, t / 2); context.stroke();
    }
    context.restore();
}

function paintWalls(context, space, get, pixel, marked) {
    const walls = space.walls.map(get), draw = (color, more) => {
        context.strokeStyle = color; context.lineCap = 'square'; context.setLineDash([]);
        for (const wall of walls) { context.lineWidth = wall.thickness + more; context.beginPath(); context.moveTo(wall.a.x, wall.a.y); context.lineTo(wall.b.x, wall.b.y); context.stroke(); }
    };
    // The edge under the filling joins the walls into one figure.
    draw(colour('plan-wall-edge'), pixel * 1.6);
    draw(colour(space.isClear ? 'plan-wall-clear' : 'plan-wall'), -pixel * .4);
    for (const wall of walls) if (marked?.has(wall.id)) { context.strokeStyle = colour('accent'); context.lineWidth = wall.thickness; context.beginPath(); context.moveTo(wall.a.x, wall.a.y); context.lineTo(wall.b.x, wall.b.y); context.stroke(); }
    context.lineCap = 'butt';
    const byId = new Map(walls.map(wall => [wall.id, wall]));
    for (const opening of space.openings.map(get)) if (byId.has(opening.wallId)) paintOpening(context, byId.get(opening.wallId), opening, pixel, marked?.has(opening.id));
}

function paintGround(context, area, pixel, isMarked) {
    trace(context, area.points);
    context.fillStyle = area.color ? mix(area.color, colour('plan-room'), .5) : colour(area.kind === 'room' ? 'plan-room' : 'ground-' + area.kind);
    context.fill();
    if (area.kind === 'paving' && .5 / pixel > 7) {
        const xs = area.points.map(p => p.x), ys = area.points.map(p => p.y), [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
        context.save(); context.clip(); context.beginPath();
        for (let x = Math.ceil(left * 2) / 2; x < right; x += .5) { context.moveTo(x, top); context.lineTo(x, bottom); }
        for (let y = Math.ceil(top * 2) / 2; y < bottom; y += .5) { context.moveTo(left, y); context.lineTo(right, y); }
        context.strokeStyle = colour('plan-grid'); context.lineWidth = pixel; context.stroke(); context.restore();
        trace(context, area.points);
    } else if (area.kind === 'bed' && .4 / pixel > 5) {
        const xs = area.points.map(p => p.x), ys = area.points.map(p => p.y);
        context.save(); context.clip(); context.beginPath();
        for (let y = Math.min(...ys) + .2; y < Math.max(...ys); y += .4) { context.moveTo(Math.min(...xs), y); context.lineTo(Math.max(...xs), y); }
        context.strokeStyle = fade('#6fae5a', .5); context.lineWidth = Math.min(.12, pixel * 5); context.setLineDash([.12, .16]); context.stroke(); context.restore();
        trace(context, area.points);
    }
    if (area.kind !== 'room' || isMarked) { context.strokeStyle = isMarked ? colour('accent') : fade(colour('plan-symbol'), .4); context.lineWidth = pixel * (isMarked ? 2 : 1); context.stroke(); }
}

const ROUTES = { water: [.035, 2.4], cable: [.02, 1.6], duct: [.2, 4], fence: [.05, 2], path: [1, 3] };
export function paintRoute(context, route, pixel, { time = 0, flows = false, isMarked = false } = {}) {
    const [size, least] = ROUTES[route.kind], width = Math.max(size, pixel * least);
    trace(context, route.points, false);
    context.lineJoin = 'round'; context.lineCap = route.kind === 'path' ? 'butt' : 'round';
    if (isMarked) { context.strokeStyle = fade(colour('accent'), .45); context.lineWidth = width + pixel * 6; context.stroke(); }
    context.strokeStyle = route.kind === 'path' ? colour('ground-paving') : colour('route-' + route.kind);
    context.lineWidth = width;
    if (route.kind === 'cable') context.setLineDash([pixel * 7, pixel * 4]);
    context.globalAlpha *= route.kind === 'duct' ? .55 : flows || route.kind === 'fence' || route.kind === 'path' ? 1 : .6;
    context.stroke();
    context.globalAlpha = 1;
    context.setLineDash([]);
    if (route.kind === 'fence') for (let i = 1; i < route.points.length; i++) {
        const a = route.points[i - 1], b = route.points[i], length = distance(a, b), count = Math.max(1, Math.round(length / 2.5));
        context.fillStyle = colour('route-fence');
        for (let j = 0; j <= count; j++) { const size = Math.max(.12, pixel * 4); context.fillRect(a.x + (b.x - a.x) * j / count - size / 2, a.y + (b.y - a.y) * j / count - size / 2, size, size); }
    }
    if (flows) {
        trace(context, route.points, false);
        context.setLineDash([pixel * 5, pixel * 13]);
        context.lineDashOffset = -time * pixel * 42;
        context.strokeStyle = route.kind === 'cable' ? '#ffe28a' : route.kind === 'duct' ? '#ffffff' : '#d5ecff';
        context.lineWidth = Math.max(pixel * 1.6, width * .5);
        context.stroke();
        context.setLineDash([]);
    }
    context.lineCap = 'butt';
}

/** Draws a whole space in metres. `app` gives the drafts of a drag and the state of the simulation. */
export function paintSpace(context, app, space, pixel, { view, time = 0, depth = 0, selected = null, hidden = null } = {}) {
    const get = element => app.drafts.get(element.id) ?? element, frame = app.frame, zones = new Map((frame?.zones ?? []).filter(zone => zone.spaceId === space.id).map(zone => [zone.id, zone])), isPlot = space.kind === 'site';
    const heat = depth === 0 ? scaleOf(view?.heat, space, frame) : view?.scale ?? null, levels = frame?.levels ?? {}, flows = new Set(frame?.flows ?? []);
    if (isPlot) { context.fillStyle = colour('ground-plot'); context.fillRect(0, 0, space.width, space.depth); }
    for (const area of space.areas) paintGround(context, get(area), pixel, selected?.has(area.id));
    if (heat) {
        const tint = (zone, outline) => { const value = zone && heat.of(zone); if (value === undefined || value === null) return; outline(); context.fillStyle = heatOf(heat, value); context.fill(); };
        if (isPlot || !space.areas.some(area => zones.has(area.id))) { const box = isPlot ? { left: 0, top: 0, right: space.width, bottom: space.depth } : footprintOf(space); tint(zones.get(space.id), () => { context.beginPath(); context.rect(box.left, box.top, box.right - box.left, box.bottom - box.top); }); }
        for (const area of space.areas) if (zones.has(area.id)) tint(zones.get(area.id), () => trace(context, get(area).points));
    }
    const routes = space.routes.map(get), paintRoutes = kinds => { for (const route of routes) if (kinds.includes(route.kind)) paintRoute(context, route, pixel, { time, flows: app.isRunning && flows.has(route.id), isMarked: selected?.has(route.id) }); };
    paintRoutes(['path']);
    const items = space.items.filter(item => item.id !== hidden).map(get), solid = items.filter(item => !item.spaceId).sort((a, b) => a.elevation + a.height - b.elevation - b.height);
    const small = item => { const descriptor = app.itemOf(item.type); return descriptor && (item.elevation < 1.2 || hasSign(descriptor)); };
    for (const item of solid) if (small(item) || depth === 0) {
        const descriptor = app.itemOf(item.type);
        if (descriptor && !(depth > 0 && hasSign(descriptor) && Math.max(item.width, item.depth) / pixel < 6)) paintItem(context, item, descriptor, pixel, { level: levels[item.id] ?? 0, time: app.isRunning ? time : 0, alpha: item.elevation > 1.9 && !descriptor.isDevice ? .6 : 1 });
    }
    if (view?.routes !== false) paintRoutes(['duct', 'water', 'cable']);
    paintRoutes(['fence']);
    for (const item of items) if (item.spaceId && depth < 3) {
        const inner = app.spaceOf(item.spaceId);
        if (!inner) continue;
        const box = footprintOf(inner);
        context.save();
        context.translate(item.x, item.y);
        context.rotate(item.rotation * Math.PI / 180);
        context.translate(-(box.left + box.right) / 2, -(box.top + box.bottom) / 2);
        context.fillStyle = colour('plan-room');
        context.fillRect(box.left, box.top, box.right - box.left, box.bottom - box.top);
        paintSpace(context, app, inner, pixel, { view: { ...view, scale: heat }, time, depth: depth + 1 });
        context.restore();
    }
    paintWalls(context, { ...space, isClear: app.isClear(space) }, get, pixel, selected);
}

export { middleOf, boundsOfItem, areaOf, drawIcon, shade };

/** The walker on a plan: a dot and what he sees. */
export function drawWalker(context, x, y, heading, size) {
    context.save();
    context.translate(x, y); context.rotate(heading); context.setLineDash([]);
    context.fillStyle = colour('accent'); context.globalAlpha = .3;
    context.beginPath(); context.moveTo(0, 0); context.arc(0, 0, 26 * size, -.62, .62); context.closePath(); context.fill();
    context.globalAlpha = 1; context.strokeStyle = '#ffffff'; context.lineWidth = 2 * size;
    context.beginPath(); context.arc(0, 0, 5 * size, 0, TAU); context.fill(); context.stroke();
    context.restore();
}
