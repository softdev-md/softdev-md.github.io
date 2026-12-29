// Turns the parts of a thing, the walls and the roofs into meshes. Everything that stands still is one mesh with coloured corners.
import { BoxGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide, ExtrudeGeometry, Float32BufferAttribute, Group, IcosahedronGeometry, Mesh, MeshStandardMaterial, Shape, ShapeGeometry, SphereGeometry, mergeGeometries } from '../lib/three/three.bundle.min.js';
import { partsOf, shade } from './shapes.js';
import { distance, directionOf, footprintOf } from './geometry.js';

export const solid = new MeshStandardMaterial({ vertexColors: true, roughness: .82, metalness: .02 });
export const clear = new MeshStandardMaterial({ vertexColors: true, roughness: .25, metalness: .05, transparent: true, depthWrite: false, side: DoubleSide });
export const shiny = new MeshStandardMaterial({ vertexColors: true, roughness: .18, metalness: .35 });
const ceiling = new MeshStandardMaterial({ color: '#f4f2ee', roughness: .95, side: DoubleSide });
const tint = new Color();

/** Gives a geometry its colour; meshes with the same attributes can be merged. */
export function paint(geometry, color, alpha = 1) {
    const plain = geometry.index ? geometry.toNonIndexed() : geometry, count = plain.attributes.position.count, colors = new Float32Array(count * 4);
    plain.deleteAttribute('uv');
    tint.set(color);
    for (let i = 0; i < count; i++) colors.set([tint.r, tint.g, tint.b, alpha], i * 4);
    plain.setAttribute('color', new Float32BufferAttribute(colors, 4));
    return plain;
}

const leaves = new Map();
/** A crown of leaves: a rough ball with flat faces. */
function crown(seed) {
    const key = seed % 5;
    if (!leaves.has(key)) {
        const geometry = new IcosahedronGeometry(.5, 1), { position } = geometry.attributes, moved = new Map();
        for (let i = 0; i < position.count; i++) {
            const at = [position.getX(i), position.getY(i), position.getZ(i)], name = at.map(value => value.toFixed(3)).join();
            if (!moved.has(name)) moved.set(name, .86 + Math.abs(Math.sin(moved.size * 12.9898 + key * 78.233) * 43758.5453 % 1) * .28);
            position.setXYZ(i, ...at.map(value => value * moved.get(name)));
        }
        geometry.computeVertexNormals();
        leaves.set(key, geometry);
    }
    return leaves.get(key).clone();
}

function geometryOf(part, index) {
    const { form, w, h, d } = part;
    if (form === 'box') return new BoxGeometry(w, h, d);
    if (form === 'ball') return part.rough ? crown(index).scale(w, h, d) : new SphereGeometry(.5, 20, 12).scale(w, h, d);
    if (form === 'cone') {
        const cut = part.cut ?? 0, top = cut > 0 ? w / 2 * cut : cut < 0 ? w / 2 : 0, base = cut < 0 ? w / 2 * -cut : w / 2, geometry = cut ? new CylinderGeometry(top, base, h, 24) : new ConeGeometry(base, h, part.sides ?? 18);
        return part.sides === 4 ? geometry.rotateY(Math.PI / 4) : geometry;
    }
    const geometry = new CylinderGeometry(w / 2, w / 2, h, w > .3 ? 28 : 12);
    return part.across ? geometry.rotateZ(Math.PI / 2) : part.lie ? geometry.rotateX(Math.PI / 2) : geometry;
}

/** The middle of a part: balls and lying cylinders are given by it, all others stand on their bottom. */
const middleOf = part => part.form === 'ball' || part.form === 'cylinder' && (part.across || part.lie) ? part.y : part.y + part.h / 2;

const known = new Map();
/** The meshes of a thing: what stands still, what one sees through, what moves or glows. */
function modelOf(shape, width, depth, height, color) {
    const key = `${shape}|${width}|${depth}|${height}|${color}`;
    if (known.has(key)) return known.get(key);
    const still = [], seen = [], bright = [], moving = [];
    partsOf(shape, width, depth, height, color).forEach((part, index) => {
        const geometry = geometryOf(part, index), y = middleOf(part);
        if (part.lean) geometry.rotateX(part.lean);
        if (part.role) { if (part.turn) geometry.rotateZ(part.turn * Math.PI / 180); moving.push({ part, y, geometry: paint(geometry, part.color, part.opacity ?? 1) }); return; }
        (part.opacity < 1 ? seen : part.shine ? bright : still).push(paint(geometry.translate(part.x, y, part.z), part.color, part.opacity ?? 1));
    });
    const model = { still: still.length ? mergeGeometries(still) : null, seen: seen.length ? mergeGeometries(seen) : null, bright: bright.length ? mergeGeometries(bright) : null, moving };
    known.set(key, model);
    return model;
}

const GLOW = { glow: '#ffd98a', heat: '#ff4a1c', cool: '#3fb0ff' };

/** A thing as an object of the scene; `show(level, time)` puts its moving parts where they belong. */
export function buildItem(item, descriptor) {
    const color = (item.color ?? descriptor.color).slice(0, 7), model = modelOf(descriptor.shape, item.width, item.depth, item.height, color), group = new Group(), moving = [];
    for (const [geometry, material] of [[model.still, solid], [model.seen, clear], [model.bright, shiny]]) if (geometry) { const mesh = new Mesh(geometry, material); mesh.castShadow = material !== clear; mesh.receiveShadow = true; group.add(mesh); }
    for (const { part, y, geometry } of model.moving) {
        const isGlow = part.role in GLOW, material = isGlow ? new MeshStandardMaterial({ vertexColors: true, roughness: .5, emissive: item.type === 'growLamp' ? '#d66bff' : GLOW[part.role], emissiveIntensity: 0 }) : part.opacity < 1 ? clear : part.role === 'water' ? shiny : solid, mesh = new Mesh(geometry, material);
        mesh.position.set(part.x, y, part.z);
        mesh.castShadow = !isGlow && !(part.opacity < 1); mesh.receiveShadow = true;
        group.add(mesh); moving.push({ part, y, mesh, material });
    }
    group.userData = { id: item.id, moving, hasMotion: model.moving.some(({ part }) => part.role === 'spin' || part.role === 'ride'), level: -1 };
    place(group, item);
    showItem(group, 0, 0);
    return group;
}

export function place(group, item) { group.position.set(item.x, item.elevation, item.y); group.rotation.y = -item.rotation * Math.PI / 180; }

export function showItem(group, level, time) {
    for (const { part, y, mesh, material } of group.userData.moving) switch (part.role) {
        case 'glow': case 'heat': case 'cool': material.emissiveIntensity = level * (part.role === 'glow' ? 2.2 : 1.5); break;
        case 'spin': if (level > .02) mesh.rotation[part.axis] = time * (4 + level * 10); break;
        case 'ride': if (level > .02) mesh.position.x = ((part.x + part.length / 2 + time * .4 * level) % part.length) - part.length / 2; break;
        case 'water': mesh.scale.y = Math.max(level, .01); mesh.position.y = part.y + part.h * Math.max(level, .01) / 2; break;
        case 'slide': mesh.position.x = part.x + part.w * .94 * level; break;
        case 'lift': { const share = 1 - level * .92; mesh.scale.y = share; mesh.position.y = part.y + part.h * (1 - share / 2); break; }
        case 'tilt': { const angle = level * .75; mesh.rotation.x = -angle; mesh.position.set(part.x, y + Math.sin(angle) * part.d / 2, part.z - part.d / 2 * (1 - Math.cos(angle))); break; }
        case 'drop': {
            const share = part.axis === 'x' ? .15 + .85 * level : .06 + .94 * level;
            part.axis === 'x' ? mesh.scale.x = share : (mesh.scale.z = share, mesh.position.z = part.z - part.d * (1 - share) / 2);
        }
    }
}

export const isMoving = (group, level) => group.userData.hasMotion && level > .02;

// ── Walls

const box = (list, x, y, z, w, h, d, color, alpha) => { if (w > .002 && h > .002 && d > .002) list.push(paint(new BoxGeometry(w, h, d).translate(x + w / 2, y + h / 2, z), color, alpha)); };

/** A wall up to a height, with its doors, windows and gates. Its own x goes from the first end to the second. */
export function buildWall(wall, openings, top, look) {
    const length = distance(wall.a, wall.b), t = wall.thickness, still = [], seen = [], gates = [], own = openings.filter(opening => opening.wallId === wall.id).sort((a, b) => a.offset - b.offset), group = new Group();
    const piece = (from, to, low, high, isEnd) => {
        if (high <= low || to <= from) return;
        if (!look.isClear) { box(still, from - (isEnd & 1 ? t / 2 : 0), low, 0, to - from + (isEnd & 1 ? t / 2 : 0) + (isEnd & 2 ? t / 2 : 0), high - low, t, look.color); return; }
        // Clear walls are sheets between posts.
        box(seen, from, low, 0, to - from, high - low, t * .3, look.color, .26);
        const count = Math.max(1, Math.round((to - from) / 1.1));
        for (let i = 0; i <= count; i++) box(still, from + (to - from) * i / count - .02, low, 0, .04, high - low, .05, '#dfe5e8');
        for (const y of [low, high - .04]) box(still, from, y, 0, to - from, .04, .05, '#dfe5e8');
    };
    let at = 0;
    for (const opening of own) {
        const from = Math.max(at, opening.offset - opening.width / 2), to = Math.min(length, opening.offset + opening.width / 2), sill = opening.kind === 'window' ? opening.sill : 0, head = Math.min(top, sill + opening.height), width = to - from;
        if (width <= 0) continue;
        piece(at, from, 0, top, at === 0 ? 1 : 0);
        piece(from, to, 0, Math.min(sill, top), 0);
        piece(from, to, head, top, 0);
        if (head > sill) {
            const frame = '#eef1f3', side = opening.isFlipped ? -1 : 1;
            if (opening.kind === 'window') {
                box(seen, from, sill, 0, width, head - sill, .02, '#9fd0ea', .38);
                for (const x of [from, (from + to) / 2 - .02, to - .05]) box(still, x, sill, 0, .05, head - sill, Math.min(t, .09) + .01, frame);
                for (const y of [sill, head - .05]) box(still, from, y, 0, width, .05, Math.min(t, .09) + .01, frame);
                box(still, from - .04, sill - .03, side * t / 2, width + .08, .03, .12, frame);
            } else if (opening.kind === 'gate') { const leaf = []; gates.push({ id: opening.id, offset: opening.offset, head, leaf }); for (let y = 0; y < head; y += .5) box(leaf, from, y + .01, 0, width, Math.min(.48, head - y), Math.min(t, .07), look.isClear ? '#cfd8dc' : '#b9c1c8'); }
            else {
                for (const x of [from, to - .05]) box(still, x, 0, 0, .05, head, t + .02, frame);
                const leaf = paint(new BoxGeometry(width - .1, head - .03, .045).translate((width - .1) / 2, (head - .03) / 2, 0), look.isClear ? '#e6eef0' : '#a9794f');
                leaf.rotateY(side * -1.15).translate(from + .05, .01, side * t / 2); still.push(leaf);
            }
        }
        at = to;
    }
    piece(at, length, 0, top, (at === 0 ? 1 : 0) | 2);
    for (const [parts, material] of [[still, solid], [seen, clear]]) if (parts.length) { const mesh = new Mesh(mergeGeometries(parts), material); mesh.castShadow = material === solid; mesh.receiveShadow = true; group.add(mesh); }
    // The leaf of a gate goes up by itself, so it is a mesh of its own.
    for (const gate of gates) { gate.mesh = new Mesh(mergeGeometries(gate.leaf), solid); gate.mesh.castShadow = gate.mesh.receiveShadow = true; group.add(gate.mesh); }
    const u = directionOf(wall);
    group.position.set(wall.a.x, 0, wall.a.y);
    group.rotation.y = -Math.atan2(u.y, u.x);
    group.userData = { id: wall.id, wall, gates };
    return group;
}

/** Lifts the leaf of a gate. */
export function showGate({ mesh, head }, level) { const share = 1 - level * .92; mesh.scale.y = share; mesh.position.y = head * (1 - share); }

/** The ceilings of the rooms, for the one who stands below them. A hall shows its roof. */
export function buildCeilings(space) {
    if (space.roof !== 'none' && ['warehouse', 'workshop', 'garage'].includes(space.kind)) return [];
    return space.areas.filter(area => area.kind === 'room').map(area => { const mesh = new Mesh(flat(area.points, space.height - .01), ceiling); mesh.castShadow = true; return mesh; });
}

// ── Roofs

const shapeOf = points => { const shape = new Shape(); points.forEach(([x, y], i) => i ? shape.lineTo(x, y) : shape.moveTo(x, y)); shape.closePath(); return shape; };

/** The rise of a roof above its walls. */
export const riseOf = (space, span) => space.roof === 'gable' ? Math.min(span * (space.kind === 'warehouse' || space.kind === 'workshop' ? .13 : .34), 5) : space.roof === 'arch' ? span * .28 : 0;

/** The roof over the box of the walls: `cover` can be hidden, `ribs` stay. */
export function buildRoof(space, look) {
    const area = footprintOf(space), half = Math.max(.02, ...space.walls.map(wall => wall.thickness)) / 2, wide = area.right - area.left + half * 2, deep = area.bottom - area.top + half * 2, isAlongX = wide >= deep, span = isAlongX ? deep : wide, length = isAlongX ? wide : deep, rise = riseOf(space, span), cover = new Group(), ribs = new Group();
    if (space.roof === 'none' || !space.walls.length) return { cover, ribs, rise: 0 };
    const eaves = look.isClear ? 0 : .35, still = [], frame = [], sheet = [], color = look.isClear ? look.color : space.roof === 'flat' ? '#8b9096' : space.kind === 'warehouse' || space.kind === 'workshop' ? '#7c8a96' : '#8a4b3c';
    const bar = (points, from, size) => new ExtrudeGeometry(shapeOf(points), { depth: size, bevelEnabled: false }).translate(0, 0, from);
    if (space.roof === 'flat') (look.isClear ? sheet : still).push(paint(new BoxGeometry(span + eaves, look.isClear ? .04 : .24, length + eaves).translate(0, look.isClear ? .02 : .12, 0), color, look.isClear ? .22 : 1));
    else {
        const line = space.roof === 'gable' ? [[-1, 0], [0, 1], [1, 0]] : Array.from({ length: 21 }, (_, i) => { const angle = Math.PI * (1 - i / 20); return [Math.cos(angle), Math.sin(angle)]; });
        const curve = (grow, lift) => line.map(([x, y]) => [x * (span / 2 + grow), y * rise + lift - (space.roof === 'gable' ? (1 - y) * grow * rise / (span / 2) : 0)]), shell = (grow, thickness, from, size) => bar([...curve(grow, thickness), ...curve(grow, 0).reverse()], from, size);
        if (look.isClear) {
            sheet.push(paint(shell(0, .02, -length / 2, length), color, .22));
            const count = Math.max(1, Math.round(length / 2));
            for (let i = 0; i <= count; i++) frame.push(paint(shell(0, .06, -length / 2 + (length - .05) * i / count, .05), '#dfe5e8'));
            for (const [x, y] of line.filter((_, i) => i % 5 === 0)) frame.push(paint(new BoxGeometry(.05, .05, length).translate(x * span / 2, y * rise + .03, 0), '#dfe5e8'));
            for (const z of [-length / 2, length / 2]) sheet.push(paint(bar(curve(0, 0), z, .01), color, .22));
        } else {
            still.push(paint(shell(eaves, .16, -length / 2 - eaves, length + eaves * 2), color));
            for (const z of [-length / 2, length / 2 - half * 2]) still.push(paint(bar(curve(0, 0), z, half * 2), look.color));
        }
    }
    for (const [parts, material, group] of [[still, solid, cover], [sheet, clear, cover], [frame, solid, ribs]]) if (parts.length) { const mesh = new Mesh(mergeGeometries(parts), material); mesh.castShadow = material === solid; mesh.receiveShadow = true; group.add(mesh); }
    for (const group of [cover, ribs]) { group.position.set((area.left + area.right) / 2, space.height, (area.top + area.bottom) / 2); if (isAlongX) group.rotation.y = Math.PI / 2; }
    return { cover, ribs, rise };
}

// ── Ground and routes

/** A flat figure on the ground, a bit above it. */
export function flat(points, y, thickness = 0) {
    const shape = new Shape();
    points.forEach((point, i) => i ? shape.lineTo(point.x, point.y) : shape.moveTo(point.x, point.y));
    // The shape lies in x and y; turned to the ground its y becomes the z of the scene.
    const geometry = thickness ? new ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false }) : new ShapeGeometry(shape);
    geometry.rotateX(Math.PI / 2);
    if (!thickness) { const { position, normal } = geometry.attributes, { index } = geometry; for (let i = 0; i < index.count; i += 3) { const a = index.getX(i); index.setX(i, index.getX(i + 1)); index.setX(i + 1, a); } for (let i = 0; i < position.count; i++) normal.setXYZ(i, 0, 1, 0); }
    return geometry.translate(0, y, 0);
}

/** Rows of plants on a bed of the plot. */
export function plantsOn(points, inside) {
    const xs = points.map(point => point.x), ys = points.map(point => point.y), parts = [], step = Math.max(.45, Math.sqrt((Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)) / 260));
    let count = 0;
    for (let y = Math.min(...ys) + step / 2; y < Math.max(...ys); y += step) for (let x = Math.min(...xs) + step / 2; x < Math.max(...xs); x += step * .8) {
        if (!inside({ x, y })) continue;
        const size = step * (.42 + Math.abs(Math.sin(++count * 7.3)) * .2);
        parts.push(paint(crown(count).scale(size, size * 1.1, size).translate(x, size * .5 + .05, y), shade('#5c9c46', Math.sin(count * 3.1) * .16)));
    }
    return parts.length ? mergeGeometries(parts) : null;
}

const ROUTES = { water: ['#3f8fe0', .035, .05], cable: ['#d9a520', .018, .03], duct: ['#aab4bd', .12, null], fence: ['#8f7355', 0, 0], path: ['#b9b2a6', 0, .02] };

export function buildRoute(route, space) {
    const [color, radius, base] = ROUTES[route.kind], parts = [], y = base ?? Math.max(.4, space.height - .35), high = route.kind === 'fence' ? space.kind === 'site' ? space.height || 1.8 : 1.2 : 0;
    for (let i = 1; i < route.points.length; i++) {
        const a = route.points[i - 1], b = route.points[i], length = distance(a, b);
        if (length < .01) continue;
        const own = [], angle = -Math.atan2(b.y - a.y, b.x - a.x);
        if (route.kind === 'path') own.push(paint(new BoxGeometry(length + 1, .04, 1).translate(length / 2, 0, 0), color));
        else if (route.kind === 'fence') {
            const count = Math.max(1, Math.round(length / 2.5));
            for (let j = 0; j <= count; j++) own.push(paint(new BoxGeometry(.09, high + .08, .09).translate(length * j / count, high / 2, 0), shade(color, -.25)));
            for (const part of [.18, .52, .86]) own.push(paint(new BoxGeometry(length, high * .24, .03).translate(length / 2, high * part, 0), color));
        } else own.push(paint(new CylinderGeometry(radius, radius, length, 10).rotateZ(Math.PI / 2).translate(length / 2, 0, 0), color), paint(new SphereGeometry(radius * 1.15, 10, 8).translate(length, 0, 0), color));
        for (const geometry of own) parts.push(geometry.rotateY(angle).translate(a.x, y, a.y));
    }
    if (!parts.length) return null;
    const mesh = new Mesh(mergeGeometries(parts), solid);
    mesh.castShadow = route.kind === 'fence' || route.kind === 'duct'; mesh.receiveShadow = true;
    mesh.userData = { id: route.id };
    return mesh;
}

