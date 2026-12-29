// The scene: the same project in three dimensions, lit by the sun of the simulation. A thing can be chosen and moved here too.
import { ACESFilmicToneMapping, BackSide, BoxGeometry, BufferGeometry, Color, DirectionalLight, EdgesGeometry, Float32BufferAttribute, Fog, Group, HemisphereLight, LineBasicMaterial, LineSegments, Mesh, MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, Plane, PointLight, Points, PointsMaterial, Raycaster, SRGBColorSpace, Scene, ShaderMaterial, SphereGeometry, Vector2, Vector3, WebGLRenderer, OrbitControls, GLTFExporter } from '../lib/three/three.bundle.min.js';
import { buildItem, buildWall, buildRoof, buildRoute, buildCeilings, showGate, flat, plantsOn, place, showItem, isMoving, solid } from './solid.js';
import { scaleOf } from './paint.js';
import { colour } from './theme.js';
import { TourView } from './tourview.js';
import { clamp, contains, distance, footprintOf, outsideOf, round, along, boundsOfPoints } from './geometry.js';

const VIEW = 42, LAMPS = 6, LOW = .12, INNER_LOW = 1.05, DROPS = 900;
const GROUND = { room: '#d9cdbb', lawn: '#6c9a4b', bed: '#5a4230', paving: '#aaa59b', gravel: '#b8ad98', water: '#3a84c4' };
const FLOOR = { greenhouse: '#a08d72', warehouse: '#a7abb0', garage: '#a7abb0', workshop: '#a7abb0' };

/** Where a sprinkler of the scene waters: the first angle and the width of its sector. */
function headingOf(app, { element, object }) {
    const south = new Vector3(0, 0, 1).transformDirection(object.matrixWorld), wide = clamp(app.valueOf(element, 'sector') || 360, 5, 360) * Math.PI / 180;
    return [Math.atan2(south.z, south.x) - wide / 2, wide];
}

const isSeen = object => { for (let node = object; node; node = node.parent) if (!node.visible) return false; return true; };

/** Makes the drops round with a soft edge, and keeps those right before the eyes small. */
const soften = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <logdepthbuf_vertex>', 'gl_PointSize = min(gl_PointSize, 14.0);\n#include <logdepthbuf_vertex>');
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_particle_fragment>', 'diffuseColor.a *= smoothstep(.5, .12, length(gl_PointCoord - .5));');
};

export class SceneView {
    dirty = true; width = 0; height = 0;
    #canvas; #renderer; #controls; #watch; #abort; #scene = new Scene(); #camera = new PerspectiveCamera(VIEW, 1, .05, 2500); #sun = new DirectionalLight('#fff4e0', 3); #sky = new HemisphereLight('#cfe2ff', '#6d6a5c', 1.4); #dome; #root = new Group(); #marks = new Group(); #lamps = []; #drops; #rain; #built = null; #views = new Map(); #drag = null; #ray = new Raycaster(); #isMoved = false; #ghost = null; #sunMark = ''; #cutMark = ''; #fitted = null; #walk = null; #stage; #fill = new DirectionalLight('#fff3e2', 0); #open = 1;

    constructor(app) {
        this.app = app;
        this.#dome = new Mesh(new SphereGeometry(900, 24, 16), new ShaderMaterial({
            side: BackSide, depthWrite: false, fog: false, uniforms: { high: { value: new Color('#5d92cf') }, low: { value: new Color('#dbe7f2') } },
            vertexShader: 'varying float h; void main() { h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
            fragmentShader: 'uniform vec3 high; uniform vec3 low; varying float h; void main() { gl_FragColor = vec4(mix(low, high, pow(clamp(h, 0.0, 1.0), 0.55)), 1.0); }',
        }));
        this.#dome.renderOrder = -1;
        this.#sun.castShadow = true;
        this.#sun.shadow.mapSize.set(2048, 2048);
        this.#sun.shadow.bias = -.0004; this.#sun.shadow.normalBias = .03;
        this.#scene.fog = new Fog('#dbe7f2', 120, 700);
        this.#scene.add(this.#sky, this.#sun, this.#sun.target, this.#dome, this.#root, this.#marks);
        // What the floor and the walls throw back: for the one who stands in a room, it tells one wall from the other and lights the ceiling.
        this.#fill.position.set(.55, -.62, .3);
        this.#scene.add(this.#fill, this.#fill.target);
        for (let i = 0; i < LAMPS; i++) { const lamp = new PointLight('#ffdca0', 0, 9, 1.6); this.#lamps.push(lamp); this.#scene.add(lamp); }
        const points = (count, size, color, alpha) => { const geometry = new BufferGeometry(); geometry.setAttribute('position', new Float32BufferAttribute(new Float32Array(count * 3), 3)); const material = new PointsMaterial({ color, size, transparent: true, opacity: alpha, depthWrite: false }); material.onBeforeCompile = soften; const result = new Points(geometry, material); result.frustumCulled = false; result.visible = false; this.#scene.add(result); return result; };
        this.#drops = points(DROPS, .07, '#9fd0ff', .85);
        this.#rain = points(1600, .06, '#c6d8ea', .6);
    }

    get isShown() { return !!this.#canvas?.isConnected && this.width > 0; }
    get isAnimated() { return this.app.isRunning; }
    /** Whether somebody walks through the scene. */
    get isToured() { return !!this.#walk && this.isShown; }
    get walker() { return this.#walk?.tour ?? null; }

    attach(stage, canvas) {
        this.detach();
        this.#canvas = canvas; this.#stage = stage;
        this.#renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
        Object.assign(this.#renderer, { toneMapping: ACESFilmicToneMapping, toneMappingExposure: .95, outputColorSpace: SRGBColorSpace });
        this.#renderer.shadowMap.enabled = true;
        this.#renderer.shadowMap.type = PCFShadowMap;
        this.#renderer.shadowMap.autoUpdate = false;
        this.#controls = new OrbitControls(this.#camera, canvas);
        Object.assign(this.#controls, { enableDamping: true, dampingFactor: .14, zoomToCursor: true, maxPolarAngle: Math.PI * .495, minDistance: .3, maxDistance: 500 });
        this.#controls.addEventListener('start', () => { this.#fitted = null; });
        canvas.addEventListener('wheel', () => { this.#fitted = null; }, { passive: true });
        this.#controls.addEventListener('change', () => { this.dirty = true; this.app.request(); });
        this.#abort = new AbortController();
        const listen = (type, listener) => canvas.addEventListener(type, listener, { signal: this.#abort.signal });
        // Before the controls: a drag of a chosen thing does not turn the camera.
        canvas.addEventListener('pointerdown', event => this.#down(event), { capture: true, signal: this.#abort.signal });
        listen('pointermove', event => this.#move(event));
        listen('pointerup', event => this.#up(event));
        listen('pointercancel', event => { this.#walk?.up(event); this.#end(); });
        listen('dblclick', event => { if (this.#walk) return; const element = this.app.find(this.#pick(event)); if (element?.spaceId) this.app.send('SpaceOpened', element.spaceId); });
        listen('contextmenu', event => event.preventDefault());
        listen('dragover', event => { if (this.app.dragged?.item && !this.#walk) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; this.#hover(event); } });
        listen('dragleave', () => this.leave());
        listen('drop', event => { event.preventDefault(); const type = this.app.dragged?.item, point = this.#groundAt(event, this.app.itemOf(type)?.elevation ?? 0); this.leave(); if (type && point) this.app.send('ItemPlaced', type, round(point.x, .05), round(point.z, .05), 0); });
        this.#watch = new ResizeObserver(() => this.#resize(stage));
        this.#watch.observe(stage);
        this.#sunMark = '';
        if (this.#walk) { this.#controls.enabled = false; this.#walk.attach(stage, canvas, this.#abort.signal); }
        this.#resize(stage);
        if (this.app.space) this.open();
    }

    detach() {
        this.#keep(); this.#clear();
        this.#abort?.abort(); this.#watch?.disconnect(); this.#controls?.dispose(); this.#controls = null;
        if (this.#renderer) { this.#renderer.dispose(); this.#renderer.forceContextLoss(); this.#renderer = null; }
        this.width = 0;
    }
    dispose() { this.detach(); this.#clear(); }

    #resize(stage) {
        const { width, height } = stage.getBoundingClientRect();
        [this.width, this.height] = height ? [width, height] : [0, 0];
        if (!this.width) return;
        this.#renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        this.#renderer.setSize(width, height, false);
        this.#camera.aspect = width / height; this.#camera.fov = this.#walk ? TourView.fieldOf(width / height) : VIEW; this.#camera.updateProjectionMatrix();
        if (this.#fitted && this.#built) this.use(this.#fitted);
        this.render(performance.now());
    }

    // ── What stands in the scene

    forget() { this.leaveTour(); this.#clear(); this.#views.clear(); }
    #clear() { this.#root.clear(); this.#built = null; }

    /** Remembers how the user has turned a space; a view nobody has touched is fitted anew. */
    #keep() {
        if (!this.#built || !this.#controls || this.#walk) return;
        if (this.#fitted) this.#views.delete(this.#built.id); else this.#views.set(this.#built.id, [this.#camera.position.clone(), this.#controls.target.clone()]);
    }

    open() {
        if (!this.#controls) return;
        this.#keep(); this.#clear();
        this.#build();
        if (this.#walk) { this.#walk.tour.follow(this.app.space); this.dirty = true; return; }
        const view = this.#views.get(this.app.space.id);
        this.#fitted = null;
        if (view) { this.#camera.position.copy(view[0]); this.#controls.target.copy(view[1]); this.#controls.update(); } else this.use('corner');
    }

    viewed() { if (this.#built) { this.#built.roof.cover.visible = this.#isCovered; this.#cutMark = ''; this.#paintGround(); this.#shade(); } }

    get #isCovered() { return this.app.view.roof || !!this.#walk; }

    /** Follows a change of the project or a drag. */
    follow() {
        if (!this.#canvas?.isConnected || !this.app.space) return;
        this.#build();
        for (const [id, draft] of this.app.drafts) { const known = this.#built.items.get(id); if (known && draft.width) { place(known.object, draft); if (known.nested) known.object.position.y = 0; this.#shade(); } }
        if (!this.app.drafts.size) for (const { element, object, nested } of this.#built.items.values()) { place(object, element); if (nested) object.position.y = 0; }
        this.#walk?.tour.follow(this.app.space);
        this.#mark();
        this.dirty = true;
    }

    #shade() { if (this.#renderer) this.#renderer.shadowMap.needsUpdate = true; this.dirty = true; }

    #lookOf(space) { const envelope = this.app.envelopeOf(space); return { color: envelope.isClear ? envelope.color : { house: '#e9e2d4', apartment: '#eceae5' }[space.kind] ?? envelope.color, isClear: envelope.isClear }; }

    /** Builds what is new and keeps what did not change. */
    #build() {
        const space = this.app.space;
        if (!space) return;
        if (this.#built?.id !== space.id) { this.#clear(); this.#built = { id: space.id, items: new Map(), walls: [], floors: [], shell: null, roof: { cover: new Group(), ribs: new Group() } }; }
        const built = this.#built, shell = [space.walls, space.openings, space.areas, space.routes, space.envelope, space.height, space.roof, space.kind, space.width, space.depth];
        if (!built.shell || shell.some((value, i) => value !== built.shell[i])) { built.shell = shell; this.#buildShell(space, built); this.#shade(); }
        const seen = new Set();
        for (const item of space.items) {
            seen.add(item.id);
            const known = built.items.get(item.id), inner = item.spaceId ? this.app.spaceOf(item.spaceId) : null;
            if (known?.element === item && known.inner === inner) continue;
            if (known) this.#root.remove(known.object);
            const descriptor = this.app.itemOf(item.type);
            if (!descriptor) continue;
            const object = inner ? this.#building(item, inner) : buildItem(item, descriptor);
            this.#root.add(object);
            built.items.set(item.id, { element: item, inner, object, nested: !!inner });
            this.#shade();
        }
        for (const [id, { object }] of built.items) if (!seen.has(id)) { this.#root.remove(object); built.items.delete(id); this.#shade(); }
        this.#hang(built.walls.flatMap(wall => [wall.full, wall.low]), space.items);
    }

    /** Where a door with a drive hangs in a gate, the gate has no other leaf. */
    #hang(walls, items) {
        for (const { userData: { wall, gates } } of walls) for (const gate of gates) { const place = along(wall, gate.offset); gate.mesh.visible = !items.some(item => this.app.itemOf(item.type)?.shape === 'shutter' && distance(item, place) < .6); }
    }

    #buildShell(space, built) {
        for (const object of [...built.walls.flatMap(wall => [wall.full, wall.low]), ...built.floors.map(floor => floor.mesh), ...(built.extras ?? []), built.roof.cover, built.roof.ribs]) this.#root.remove(object);
        const look = this.#lookOf(space), top = space.height;
        built.extras = [];
        built.walls = space.walls.map(wall => {
            const out = outsideOf(space, wall), height = wall.height || top, full = buildWall(wall, space.openings, height, look), low = buildWall(wall, space.openings, Math.min(height, out ? LOW : INNER_LOW), look);
            low.visible = false;
            return { full, low, out, middle: along(wall, distance(wall.a, wall.b) / 2) };
        });
        built.floors = this.#ground(space);
        for (const area of space.areas) if (area.kind === 'bed') { const plants = plantsOn(area.points, point => contains(area.points, point)); if (plants) { const mesh = new Mesh(plants, solid); mesh.castShadow = mesh.receiveShadow = true; mesh.userData = { id: area.id }; built.extras.push(mesh); } }
        for (const route of space.routes) { const mesh = buildRoute(route, space); if (mesh) built.extras.push(mesh); }
        if (this.#walk) built.extras.push(...this.#ceilings(space, look));
        built.roof = buildRoof(space, look);
        built.roof.cover.visible = this.#isCovered;
        for (const object of [...built.walls.flatMap(wall => [wall.full, wall.low]), ...built.floors.map(floor => floor.mesh), ...built.extras, built.roof.cover, built.roof.ribs]) this.#root.add(object);
        this.#cutMark = '';
        this.#paintGround();
        this.#fitShadow(space);
    }

    #ceilings(space, look) { return look.isClear || space.kind === 'site' ? [] : buildCeilings(space); }

    #ground(space) {
        const isPlot = space.kind === 'site', box = isPlot ? { left: 0, top: 0, right: space.width, bottom: space.depth } : footprintOf(space), half = isPlot ? 0 : Math.max(0, ...space.walls.map(wall => wall.thickness)) / 2, floors = [];
        const add = (points, y, thickness, color, id, zone, water) => { const mesh = new Mesh(flat(points, y, thickness), new MeshStandardMaterial({ color, roughness: water ? .12 : .95, metalness: water ? .2 : 0 })); mesh.receiveShadow = true; mesh.userData = { id, isGround: true }; floors.push({ mesh, color, zone }); };
        const corners = grow => [{ x: box.left - grow, y: box.top - grow }, { x: box.right + grow, y: box.top - grow }, { x: box.right + grow, y: box.bottom + grow }, { x: box.left - grow, y: box.bottom + grow }];
        // The ground around is so wide that the haze hides its edge.
        const wide = 700, middle = { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
        add(Array.from({ length: 48 }, (_, i) => ({ x: middle.x + Math.cos(i * Math.PI / 24) * wide, y: middle.y + Math.sin(i * Math.PI / 24) * wide })), -.12, 0, isPlot ? '#8b9c74' : '#c3c8cc', null, null);
        add(corners(half), 0, .1, isPlot ? '#7ea35c' : FLOOR[space.kind] ?? GROUND.room, null, space.id);
        space.areas.forEach((area, i) => add(area.points, .012 + i * .002 + (area.kind === 'room' ? 0 : .01), 0, area.color?.slice(0, 7) ?? (area.kind === 'room' ? FLOOR[space.kind] ?? GROUND.room : GROUND[area.kind]), area.id, area.id, area.kind === 'water'));
        return floors;
    }

    /** A building on the plot: its shell with the roof, and what stands in it when the walls are clear or somebody walks there. */
    #building(item, space) {
        const group = new Group(), inside = new Group(), look = this.#lookOf(space), box = footprintOf(space), roof = buildRoof(space, look), inner = [], walls = [], isOpen = look.isClear || !!this.#walk, items = [];
        // The floor lies a step above the grass around.
        inside.position.set(-(box.left + box.right) / 2, .05, -(box.top + box.bottom) / 2);
        for (const wall of space.walls) if (outsideOf(space, wall) || isOpen) { const object = buildWall(wall, space.openings, wall.height || space.height, look); inside.add(object); walls.push(object); }
        inside.add(roof.cover, roof.ribs);
        const floor = new Mesh(new BoxGeometry(box.right - box.left, .1, box.bottom - box.top).translate((box.left + box.right) / 2, -.05, (box.top + box.bottom) / 2), new MeshStandardMaterial({ color: FLOOR[space.kind] ?? '#b9b2a6', roughness: .95 }));
        floor.receiveShadow = true;
        inside.add(floor);
        if (this.#walk) {
            space.areas.forEach((area, i) => { const mesh = new Mesh(flat(area.points, .008 + i * .001), new MeshStandardMaterial({ color: area.color?.slice(0, 7) ?? (area.kind === 'room' ? FLOOR[space.kind] ?? GROUND.room : GROUND[area.kind]), roughness: .95 })); mesh.receiveShadow = true; inside.add(mesh); });
            for (const route of space.routes) { const mesh = buildRoute(route, space); if (mesh) inside.add(mesh); }
            for (const mesh of this.#ceilings(space, look)) inside.add(mesh);
        }
        for (const thing of space.items) {
            const descriptor = this.app.itemOf(thing.type);
            if (!descriptor || thing.spaceId || !isOpen && !this.#isOutside(thing, box)) continue;
            const object = buildItem(thing, descriptor); inside.add(object); inner.push({ element: thing, object }); items.push(thing);
        }
        this.#hang(walls, items);
        group.add(inside);
        group.userData = { id: item.id, inner, walls };
        place(group, item); group.position.y = 0;
        return group;
    }
    #isOutside(thing, box) { return thing.x < box.left || thing.x > box.right || thing.y < box.top || thing.y > box.bottom; }

    #fitShadow(space) {
        const box = space.kind === 'site' ? { left: 0, top: 0, right: space.width, bottom: space.depth } : footprintOf(space), size = Math.hypot(box.right - box.left, box.bottom - box.top) / 2 + space.height + 2, { camera } = this.#sun.shadow;
        this.box = box; this.tall = space.kind === 'site' ? 4 : space.height + (this.app.view.roof ? 2 : 0);
        this.radius = size; this.middle = new Vector3((box.left + box.right) / 2, 0, (box.top + box.bottom) / 2);
        Object.assign(camera, { left: -size, right: size, top: size, bottom: -size, near: 1, far: size * 6 });
        camera.updateProjectionMatrix(); this.#sunMark = '';
    }

    // ── The state of the simulation

    framed() { this.dirty = true; this.#paintGround(); }

    #paintGround() {
        if (!this.#built) return;
        const heat = scaleOf(this.app.view.heat, this.app.space, this.app.frame), zones = new Map((this.app.frame?.zones ?? []).map(zone => [zone.id, zone]));
        for (const { mesh, color, zone } of this.#built.floors) {
            const value = heat && zone && zones.has(zone) ? heat.of(zones.get(zone)) : null;
            mesh.material.color.set(color);
            if (value === null || value === undefined) continue;
            const share = clamp((value - heat.low) / (heat.high - heat.low), 0, 1) ** (heat.bend ?? 1), [first, middle, last] = heat.colors;
            if (last) mesh.material.color.set(middle).lerp(new Color(share < .5 ? first : last), Math.min(1, Math.abs(share - .5) * 2.4)); else mesh.material.color.lerp(new Color(first), .1 + share * .85);
        }
    }

    #light() {
        const sky = this.app.frame?.sky ?? { sunHeight: 40, sunTurn: 150, sunlight: 600, rain: 0 }, mark = `${Math.round(sky.sunHeight * 2)}|${Math.round(sky.sunTurn * 2)}|${Math.round(sky.sunlight / 10)}|${sky.rain > 0}`;
        if (mark === this.#sunMark || !this.middle) return;
        this.#sunMark = mark;
        const day = clamp((sky.sunHeight + 6) / 16, 0, 1), isUp = sky.sunHeight > 0, height = Math.max(isUp ? sky.sunHeight : 48, 4) * Math.PI / 180, turn = (isUp ? sky.sunTurn : 210) * Math.PI / 180, warm = clamp(1 - sky.sunHeight / 22, 0, 1), far = this.radius * 3;
        // At night the moon gives a bit of light, so that one still sees what there is.
        this.#sun.position.set(this.middle.x + Math.sin(turn) * Math.cos(height) * far, Math.sin(height) * far, this.middle.z - Math.cos(turn) * Math.cos(height) * far);
        this.#sun.target.position.copy(this.middle);
        this.#sun.color.set(isUp ? '#fff6e6' : '#b9c6e2').lerp(new Color('#ff9c4a'), isUp ? warm * .75 : 0);
        this.#sun.intensity = isUp ? .35 + clamp(sky.sunlight / 700, 0, 1) * 3 : .28;
        this.#sky.intensity = .62 + day * 1.01;
        this.#sky.color.set('#8a95b4').lerp(new Color('#d5e5fb'), day); this.#sky.groundColor.set('#3a3b45').lerp(new Color('#83806f'), day);
        const { high, low } = this.#dome.material.uniforms, isGray = sky.rain > 0;
        high.value.set('#0b101c').lerp(new Color(isGray ? '#7d8894' : '#4f8ad0'), day);
        low.value.set('#1a2133').lerp(new Color(isGray ? '#b4bcc4' : '#dbe8f3'), day).lerp(new Color('#f0a868'), isUp && !isGray ? warm * day * .7 : 0);
        this.#scene.fog.color.copy(low.value);
        this.#shade();
    }

    /** In a room and in the dark the eyes open wider than under the sky. */
    #adapt() {
        const place = this.walker?.place, isIn = !!place && this.app.spaceOf(place.spaceId)?.kind !== 'site' && !this.app.isClear(this.app.spaceOf(place.spaceId)), day = this.#sky.intensity, isLit = this.#lamps.some(lamp => lamp.intensity > 2 && lamp.position.distanceTo(this.#camera.position) < 7), wish = (isIn ? 1.65 : 1) * (1 + clamp(1.63 - day, 0, 1) * (isLit ? .3 : 1.5));
        this.#fill.intensity = this.#walk ? day * .75 : 0;
        if (Math.abs(this.#open - wish) > .005) { this.#open = this.#walk ? this.#open + (wish - this.#open) * .12 : 1; this.dirty = true; }
        this.#renderer.toneMappingExposure = .95 * this.#open;
    }

    #haze() {
        const away = this.#walk ? 25 : this.#camera.position.distanceTo(this.#controls.target), reach = Math.max(this.radius * 7, 60) * (this.app.frame?.sky.rain > 0 ? .5 : 1);
        this.#scene.fog.near = away + this.radius * 1.2; this.#scene.fog.far = away + reach;
    }

    #live(time) {
        const spot = new Vector3(), levels = this.app.frame?.levels ?? {}, lights = [], sprays = [], isRunning = this.app.isRunning, tour = this.walker;
        const visit = (element, object, parent) => {
            const level = Math.max(levels[element.id] ?? 0, tour?.opened(element.id) ?? 0), data = object.userData;
            if (level !== data.level || isMoving(object, level) && isRunning) { if (data.moving?.some(({ part }) => ['slide', 'lift', 'drop', 'tilt'].includes(part.role)) && Math.abs(level - data.level) > .01) this.#shade(); data.level = level; showItem(object, level, time); }
            if (level < .04) return;
            const lumens = this.app.valueOf(element, 'lumens');
            if (lumens) lights.push({ element, object, power: level * Math.min(lumens, 9000), parent });
            if (element.type === 'sprinkler' || element.type === 'fogger') sprays.push({ element, object });
        };
        for (const { element, object } of this.#built.items.values()) { if (object.userData.inner) for (const inner of object.userData.inner) visit(inner.element, inner.object, object); else visit(element, object, null); }
        for (const { full, low } of this.#built.walls) this.#lift([full, low], tour);
        for (const { object } of this.#built.items.values()) if (object.userData.walls) this.#lift(object.userData.walls, tour);
        // Who walks sees the lamps around him, not the strongest of the plot.
        if (tour) for (const light of lights) { light.object.getWorldPosition(spot); light.rank = light.power / (4 + (spot.x - tour.x) ** 2 + (spot.z - tour.y) ** 2); }
        lights.sort((a, b) => (b.rank ?? b.power) - (a.rank ?? a.power));
        const dark = clamp(1 - (this.app.frame?.sky.sunlight ?? 500) / 260, .12, 1), place = new Vector3();
        this.#lamps.forEach((lamp, i) => {
            const light = lights[i], isGrowing = light?.element.type === 'growLamp';
            lamp.intensity = light ? Math.sqrt(light.power) * (isGrowing ? .16 : .32) * dark : 0;
            if (light) { light.object.getWorldPosition(place); lamp.position.set(place.x, Math.max(place.y - .05, .3), place.z); lamp.color.set(isGrowing ? '#f0c4ff' : '#ffdca0'); lamp.distance = clamp(Math.sqrt(light.power) / 5, 5, 22); }
        });
        this.#spray(sprays, time);
        this.#pour(time);
    }

    #lift(walls, tour) { for (const wall of walls) for (const gate of wall.userData.gates) { const level = tour?.opened(gate.id) ?? 0; if (level !== (gate.level ?? 0)) { gate.level = level; showGate(gate, level); this.#shade(); } } }

    #spray(sprays, time) {
        this.#drops.visible = sprays.length > 0 && this.app.isRunning;
        if (!this.#drops.visible) return;
        const { position } = this.#drops.geometry.attributes, place = new Vector3(), share = Math.floor(DROPS / sprays.length);
        let from = 0, wide = Math.PI * 2, axis = null;
        for (let i = 0; i < DROPS; i++) {
            const spray = sprays[Math.floor(i / share)];
            if (!spray) { position.setXYZ(i, 0, -50, 0); continue; }
            if (i % share === 0) { spray.object.getWorldPosition(place); [from, wide] = spray.element.type === 'sprinkler' ? headingOf(this.app, spray) : [0, Math.PI * 2]; axis = spray.element.type === 'fogger' ? new Vector3(spray.element.width, 0, 0).transformDirection(spray.object.matrixWorld).multiplyScalar(spray.element.width) : null; }
            const isFog = spray.element.type === 'fogger', t = (time * (isFog ? .22 : .7) + i * .618) % 1, angle = from + (i * 4.743 + (isFog ? 0 : time * 1.3)) % wide, reach = (isFog ? .7 : this.app.valueOf(spray.element, 'radius')) * (.35 + (i * .37 % 1) * .65), aside = axis ? i * .5698 % 1 - .5 : 0, top = isFog ? -t * 1.1 : spray.element.height + 4 * reach * .28 * t * (1 - t);
            position.setXYZ(i, place.x + (axis?.x ?? 0) * aside + Math.cos(angle) * reach * t, Math.max(.03, place.y + top - (isFog ? 0 : place.y * t)), place.z + (axis?.z ?? 0) * aside + Math.sin(angle) * reach * t);
        }
        position.needsUpdate = true;
    }

    #pour(time) {
        const rain = this.app.space.kind === 'site' ? this.app.frame?.sky.rain ?? 0 : 0;
        this.#rain.visible = rain > 0;
        if (!rain) return;
        const { position } = this.#rain.geometry.attributes, size = Math.min(this.radius * 2, 60), { target } = this.#controls;
        for (let i = 0; i < position.count; i++) position.setXYZ(i, target.x + ((i * .7548) % 1 - .5) * size, 14 - (time * 11 + i * .5698 * 14) % 14, target.z + ((i * .5698) % 1 - .5) * size);
        position.needsUpdate = true;
    }

    /** The walls between the camera and the rooms are cut low, as in a model one looks into. */
    #cut() {
        const { position } = this.#camera, space = this.app.space, box = footprintOf(space), isInside = position.y < space.height && position.x > box.left && position.x < box.right && position.z > box.top && position.z < box.bottom, isWhole = this.#isCovered || isInside || space.kind === 'site' || this.app.isClear(space);
        const cuts = this.#built.walls.map(({ out, middle }) => !isWhole && (out ? (position.x - middle.x) * out.x + (position.z - middle.y) * out.y > 0 : true)), mark = cuts.join('');
        if (mark === this.#cutMark) return;
        this.#cutMark = mark;
        this.#built.walls.forEach((wall, i) => { wall.full.visible = !cuts[i]; wall.low.visible = cuts[i]; });
        this.#shade();
    }

    // ── The marks

    #mark() {
        for (const mark of this.#marks.children) mark.geometry.dispose();
        this.#marks.clear();
        const material = new LineBasicMaterial({ color: colour('accent'), depthTest: false, transparent: true });
        const outline = (width, height, depth, x, y, z, turn) => { const lines = new LineSegments(new EdgesGeometry(new BoxGeometry(width, height, depth)), material); lines.position.set(x, y, z); lines.rotation.y = turn; lines.renderOrder = 9; this.#marks.add(lines); };
        for (const id of this.app.selection) {
            const element = this.app.drafts.get(id) ?? this.app.find(id);
            if (!element) continue;
            const item = element.itemId ? this.app.find(element.itemId) : element;
            if (!item) continue;
            if (item.a) { const length = distance(item.a, item.b), middle = along(item, length / 2), height = item.height || this.app.space.height; outline(length, height, item.thickness, middle.x, height / 2, middle.y, -Math.atan2(item.b.y - item.a.y, item.b.x - item.a.x)); }
            else if (item.wallId) { const wall = this.app.find(item.wallId); if (wall) { const middle = along(wall, item.offset); outline(item.width, item.height, wall.thickness + .02, middle.x, item.sill + item.height / 2, middle.y, -Math.atan2(wall.b.y - wall.a.y, wall.b.x - wall.a.x)); } }
            else if (item.points) { const values = item.points.flatMap((point, i) => { const next = item.points[(i + 1) % item.points.length]; return i === item.points.length - 1 && !item.name ? [] : [point.x, .05, point.y, next.x, .05, next.y]; }), geometry = new BufferGeometry(); geometry.setAttribute('position', new Float32BufferAttribute(values, 3)); const lines = new LineSegments(geometry, material); lines.renderOrder = 9; this.#marks.add(lines); }
            else if (item.width) { const height = item.spaceId ? this.app.spaceOf(item.spaceId)?.height ?? item.height : item.height; outline(item.width + .02, height + .02, item.depth + .02, item.x, item.elevation * (item.spaceId ? 0 : 1) + height / 2, item.y, -item.rotation * Math.PI / 180); }
        }
    }

    // ── The camera

    use(name) {
        if (!this.app.space || !this.middle || !this.#controls) return;
        this.leaveTour();
        const space = this.app.space, { target } = this.#controls, { position } = this.#camera;
        target.copy(this.middle);
        if (name === 'inside') {
            const room = space.areas.find(area => area.kind === 'room'), box = room ? boundsOfPoints(room.points) : footprintOf(space), at = space.kind === 'site' ? { x: this.middle.x, y: space.depth - 1.5 } : { x: (box.left + box.right) / 2, y: box.bottom - .6 };
            position.set(at.x, 1.65, at.y); target.set(at.x, 1.45, at.y - .6);
        } else {
            const way = { corner: [.62, .62, .85], top: [0, 1, .001], south: [0, .16, 1] }[name];
            this.#stepBack(new Vector3(...way).normalize());
        }
        this.#fitted = name === 'inside' ? null : name;
        this.#controls.update();
        this.dirty = true; this.app.request();
    }

    // ── The tour

    /** Lets the user walk through the scene. */
    tour(fromId, isGuided) {
        if (!this.app.space || !this.#controls) return;
        if (!this.#walk) {
            this.#keep(); this.leave(); this.#end();
            this.#walk = new TourView(this.app, { touch: event => this.#touch(event), leave: () => this.leaveTour() });
            // The buildings get their rooms, the rooms their ceilings.
            this.#clear(); this.#build();
            this.#fitted = null; this.#controls.enabled = false; this.#marks.visible = false;
            this.#resize(this.#stage);
            this.#walk.attach(this.#stage, this.#canvas, this.#abort.signal);
        }
        if (fromId) this.walker.visit(fromId);
        if (isGuided) this.walker.guide(true);
        this.#walk.tell(); this.dirty = true; this.app.request();
    }

    leaveTour() {
        if (!this.#walk) return;
        this.#walk.detach(); this.#walk = null; this.#marks.visible = true;
        this.app.send('TourTold', '{"isOn":false}');
        this.#clear();
        if (!this.#controls) return;
        this.#controls.enabled = true;
        this.#resize(this.#stage);
        if (this.app.space) this.open();
        this.#canvas.focus({ preventScroll: true });
    }
    captureMouse() { this.#walk?.capture(); }
    /** Shows another place to the walker and gives him the keys again. */
    visit(id) { if (this.walker?.visit(id)) { this.#canvas.focus({ preventScroll: true }); this.dirty = true; this.app.request(); } }
    tourKey(code, keys) { return this.#walk?.key(code, keys) ?? false; }

    /** What the walker points at: its place, its id and how far it is. */
    #touch(event) {
        if (event) this.#aim(event); else this.#ray.setFromCamera(new Vector2(0, 0), this.#camera);
        const hit = this.#ray.intersectObject(this.#root, true).find(({ object }) => isSeen(object));
        if (!hit) return null;
        let id = null;
        for (let node = hit.object; node && !id; node = node.parent) id = node.userData.id ?? null;
        return { id, point: hit.point, distance: hit.distance };
    }

    /** Goes so far away that everything is just seen, whatever shape the panel has. */
    #stepBack(way) {
        const { box, middle } = this, { target } = this.#controls, camera = this.#camera, corner = new Vector3(), aside = new Vector3();
        const stand = far => { camera.position.copy(way).multiplyScalar(far).add(target); camera.lookAt(target); camera.updateMatrixWorld(); };
        const seen = () => [box.left, box.right].flatMap(x => [box.top, box.bottom].flatMap(z => [0, this.tall].map(y => { corner.set(x, y, z).project(camera); return { x: corner.x, y: corner.y, isBefore: corner.z < 1 }; })));
        target.set(middle.x, 0, middle.z);
        for (let turn = 0; turn < 3; turn++) {
            let near = this.radius * .3, far = this.radius * 30;
            for (let i = 0; i < 22; i++) { const half = (near + far) / 2; stand(half); if (seen().every(point => point.isBefore && Math.abs(point.x) < .93 && Math.abs(point.y) < .88)) far = half; else near = half; }
            stand(far);
            // The near side takes more room than the far one: the picture is moved to the middle.
            const heights = seen().map(point => point.y), away = (Math.min(...heights) + Math.max(...heights)) / 2 * Math.tan(camera.fov / 2 * Math.PI / 180) * far;
            aside.setFromMatrixColumn(camera.matrixWorld, 1).multiplyScalar(away);
            target.add(aside); stand(far);
        }
    }

    /** Looks at what is selected. */
    look() {
        const id = [...this.app.selection][0], object = this.#built?.items.get(id)?.object;
        if (!object || !this.#controls || this.#walk) return;
        this.#fitted = null;
        const { element } = this.#built.items.get(id), way = this.#camera.position.clone().sub(this.#controls.target).normalize();
        this.#controls.target.copy(object.position).y += element.height / 2;
        this.#camera.position.copy(this.#controls.target).addScaledVector(way, Math.max(element.width, element.depth, element.height, 1) * 3.2);
        this.#controls.update();
    }

    // ── The pointer

    #aim(event) { const box = this.#canvas.getBoundingClientRect(); this.#ray.setFromCamera(new Vector2((event.clientX - box.left) / box.width * 2 - 1, 1 - (event.clientY - box.top) / box.height * 2), this.#camera); }
    #groundAt(event, height = 0) { this.#aim(event); return this.#ray.ray.intersectPlane(new Plane(new Vector3(0, 1, 0), -height), new Vector3()); }

    #pick(event) {
        this.#aim(event);
        for (const hit of this.#ray.intersectObject(this.#root, true)) {
            if (!isSeen(hit.object)) continue;
            // The building on the plot is chosen as a whole.
            let id = null;
            for (let node = hit.object; node && node !== this.#root; node = node.parent) if (node.userData.id) id = node.userData.id;
            if (id) return id;
            if (hit.object.userData.isGround) return null;
        }
        return null;
    }

    #down(event) {
        if (this.#walk) { this.#canvas.focus({ preventScroll: true }); this.#walk.down(event); return; }
        this.#isMoved = false;
        this.#canvas.focus({ preventScroll: true });
        if (event.button !== 0) return;
        const id = this.#pick(event), known = this.#built?.items.get(id);
        this.#drag = { id, x: event.clientX, y: event.clientY };
        if (known && this.app.selection.has(id)) {
            // What is chosen already is moved, and the camera waits.
            this.#drag.element = known.element; this.#drag.from = this.#groundAt(event, known.element.elevation);
            this.#controls.enabled = false;
            this.#canvas.setPointerCapture(event.pointerId);
        }
    }

    #move(event) {
        if (this.#walk) { this.#walk.move(event); return; }
        const drag = this.#drag;
        if (!drag) return;
        if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 4) this.#isMoved = true;
        if (!drag.element || !this.#isMoved) return;
        const now = this.#groundAt(event, drag.element.elevation);
        if (!now || !drag.from) return;
        const step = this.app.view.snap && !event.altKey ? .05 : .001;
        this.app.drafts.set(drag.element.id, { ...drag.element, x: round(drag.element.x + now.x - drag.from.x, step), y: round(drag.element.y + now.z - drag.from.z, step) });
        this.app.redraw();
    }

    #up(event) {
        if (this.#walk) { this.#walk.up(event); return; }
        const drag = this.#drag;
        this.#end();
        if (!drag || event.button !== 0) return;
        if (drag.element && this.#isMoved) { this.app.commit('move'); return; }
        if (this.#isMoved) return;
        const isAdding = event.shiftKey || event.ctrlKey || event.metaKey, element = this.app.find(drag.id);
        this.app.select(drag.id ? [drag.id] : [], isAdding);
        if (this.app.isRunning && !isAdding && element?.type && this.app.itemOf(element.type)?.isDevice) this.app.send('Pressed', drag.id);
    }

    #end() { this.#drag = null; if (this.#controls) this.#controls.enabled = !this.#walk; }

    #hover(event) {
        const type = this.app.dragged.item, descriptor = this.app.itemOf(type), point = this.#groundAt(event, descriptor.elevation);
        if (!point) return;
        if (!this.#ghost) { this.#ghost = buildItem({ id: 'ghost', type, x: 0, y: 0, rotation: 0, width: descriptor.width, depth: descriptor.depth, height: descriptor.height, elevation: descriptor.elevation }, descriptor); this.#scene.add(this.#ghost); }
        this.#ghost.position.set(round(point.x, .05), descriptor.elevation, round(point.z, .05));
        this.dirty = true; this.app.request();
    }
    leave() { if (this.#ghost) { this.#scene.remove(this.#ghost); this.#ghost = null; this.dirty = true; this.app.request(); } }

    // ── Drawing

    render(now) {
        if (!this.isShown || !this.#built || !this.app.space) return;
        this.dirty = false;
        // The camera of a walker is moved by him alone.
        if (this.#walk) { if (this.#walk.pose(this.#camera, this.#controls.target, now)) this.dirty = true; } else this.#controls.update();
        this.#light(); this.#adapt(); this.#haze(); this.#cut(); this.#live(now / 1000);
        this.#renderer.render(this.#scene, this.#camera);
    }

    /** A picture of the scene as it is seen now. */
    picture() {
        if (!this.isShown) return null;
        this.#marks.visible = false;
        this.render(performance.now());
        const canvas = Object.assign(document.createElement('canvas'), { width: this.#canvas.width, height: this.#canvas.height });
        canvas.getContext('2d').drawImage(this.#canvas, 0, 0);
        this.#marks.visible = !this.#walk; this.dirty = true; this.app.request();
        return canvas;
    }

    /** The scene as a file other programs for three dimensions can open. */
    async model() {
        if (!this.#built) return null;
        const root = this.#root.clone();
        root.traverse(node => { node.userData = {}; });
        for (const node of root.children.filter(node => !node.visible)) root.remove(node);
        // The ground around the plot is only scenery.
        const around = root.children[this.#root.children.filter(node => node.visible).indexOf(this.#built.floors[0].mesh)];
        if (around) root.remove(around);
        return new GLTFExporter().parseAsync(root, { binary: true, onlyVisible: true });
    }
}

