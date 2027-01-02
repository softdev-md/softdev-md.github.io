// The panel with the walking robot: it stands on a floor with lines of ten centimetres, and the camera goes around it.
import { colors } from '../theme.js';
import { quantity } from '../units.js';
import { eyesOf, hit, partsOf } from './built/shape.js';
import { load, piecesOn } from './go2/shape.js';
import { LEGS } from './leg.js';
import { SMALL, heightOf } from './model.js';
import { ball, drum, limb, roundBox } from './shapes.js';
import { camera, moved, placed, pointOf, times, turnedBy } from './space.js';

/** How far the camera stands from a robot, and how high it looks. */
const USUAL = { small: { yaw: 40, pitch: 20, distance: 62, middle: 9 }, go2: { yaw: 40, pitch: 18, distance: 165, middle: 19 } }, LIGHT = [.38, -.28, .88], FLOOR = 1800, FAR = 1500;
/** The usual camera of a robot; one that a person has put together is seen whole. */
const usualOf = ({ kind, size, middle }) => kind === 'built' ? { yaw: 40, pitch: 22, distance: Math.max(30, Math.min(FAR, size * 3.1)), middle: middle[2] } : USUAL[kind];
/** A press that moves less than this, in pixels, is a click. */
const CLICK = 5;
const PAINT = { body: '#5d6a82', cover: '#8794ab', motor: '#c6ccd6', thigh: '#74829b', calf: '#d3d8e0', foot: '#1f2227', eye: '#2b2f37', black: '#24272d', white: '#eef1f5', gray: '#a3aabb', metal: '#d8dfe3' };
/** A number for the eye: what is rounded to zero has no minus. */
const rounded = (value, digits) => (Math.round(value * 10 ** digits) / 10 ** digits + 0).toFixed(digits);
const mixed = (from, to, share) => from.map((value, i) => value + (to[i] - value) * share);
const rgb = color => [1, 3, 5].map(at => parseInt(color.slice(at, at + 2), 16) / 255);

const SOLID = [`#version 300 es
    uniform mat4 camera, place; uniform vec3 scale; layout(location = 0) in vec3 point; layout(location = 1) in vec3 normal; out vec3 facing, spot;
    void main() { vec4 at = place * vec4(point * scale, 1.); spot = at.xyz; facing = mat3(place) * (normal / scale); gl_Position = camera * at; }`, `#version 300 es
    precision highp float; uniform vec3 color, light, eye; uniform float flat_, glow; in vec3 facing, spot; out vec4 result;
    void main() {
        if (flat_ > 0.) { result = vec4(0., 0., 0., flat_); return; }
        vec3 n = normalize(facing), v = normalize(eye - spot); float sun = max(dot(n, light), 0.), sky = .5 + .5 * n.z, shine = pow(max(dot(n, normalize(light + v)), 0.), 40.) * .28;
        // A lamp that is on shines by itself, and its middle goes to white.
        result = vec4(mix(color * (.34 + .26 * sky + .62 * sun) + shine, min(color * 1.5 + .28, 1.), glow), 1.);
    }`];
const GROUND = [`#version 300 es
    uniform mat4 camera; uniform vec3 middle; uniform float size; layout(location = 0) in vec3 point; out vec2 spot, away;
    void main() { away = point.xy * size; spot = middle.xy + away; gl_Position = camera * vec4(spot, 0., 1.); }`, `#version 300 es
    precision highp float; uniform vec3 stage, lines; uniform float wide; in vec2 spot, away; out vec4 result;
    float line(float step, float width) { vec2 at = spot / step, near = abs(fract(at - .5) - .5) / fwidth(at); return 1. - clamp(min(near.x, near.y) - width, 0., 1.); }
    void main() { float far = 1. - smoothstep(60. * wide, 260. * wide, length(away)); result = vec4(mix(stage, lines, max(line(10., 0.) * .55, line(50., .5)) * far), 1.); }`];

function program(gl, [vertex, fragment]) {
    const made = gl.createProgram();
    for (const [kind, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) { const shader = gl.createShader(kind); gl.shaderSource(shader, text); gl.compileShader(shader); gl.attachShader(made, shader); }
    gl.linkProgram(made); if (!gl.getProgramParameter(made, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(made) || [...gl.getAttachedShaders(made)].map(shader => gl.getShaderInfoLog(shader)).join('\n'));
    const at = {}; for (let i = gl.getProgramParameter(made, gl.ACTIVE_UNIFORMS) ?? 0; i--;) { const { name } = gl.getActiveUniform(made, i); at[name] = gl.getUniformLocation(made, name); }
    return { made, at };
}

const JOINT = ['hip', 'thigh', 'knee'];
/** The pieces of the robot with their places, for a frame of the simulation or for the robot at rest: [shape, place, paint, scale]. */
export function piecesOf(robot, live) {
    const { body, leg, stance } = robot, base = live ? placed(live.x, live.y, live.height, live.turn) : placed(0, 0, heightOf(robot), [1, 0, 0, 0]), at = (place, x, y, z) => times(place, moved(x, y, z));
    if (robot.kind === 'go2') return piecesOn(base, robot, (name, i) => live?.joints[`${name}_${JOINT[i]}`].angle ?? stance[i]);
    const pieces = [['body', base, 'body'], ['cover', at(base, 0, 0, body.height / 2), 'cover'], ['eye', at(base, body.length / 2 + .9, 0, .4), 'eye']];
    for (const { name, ahead, side } of LEGS) {
        const [hip, thigh, knee] = JOINT.map((joint, i) => live?.joints[`${name}_${joint}`].angle ?? stance[i]);
        const first = times(at(base, ahead * body.length / 2, side * body.width / 2, 0), turnedBy(0, hip)), second = times(at(first, 0, side * leg.hip, 0), turnedBy(1, thigh)), third = times(at(second, 0, 0, -leg.thigh), turnedBy(1, knee));
        pieces.push(['hip', times(at(first, 0, side * .6, 0), turnedBy(1, 90)), 'motor'], ['shoulder', times(at(first, 0, side * (leg.hip - .6), 0), turnedBy(0, 90)), 'motor'], ['thigh', second, 'thigh', [1, .62, 1]], ['joint', times(third, turnedBy(0, 90)), 'motor'], ['calf', third, 'calf', [1, .7, 1]], ['foot', at(third, 0, 0, -leg.calf), 'foot']);
    }
    return pieces;
}

const shapesOf = ({ body, leg }) => ({
    body: roundBox(body.length + 2, body.width, body.height, 1.4), cover: roundBox(body.length - 3, body.width - 2, 1.6, .7), eye: roundBox(.6, body.width - 4, 1.8, .28), hip: drum(2.1, 4.4), shoulder: drum(2.3, 2.6), joint: drum(1.35, 1.9),
    thigh: limb(leg.thigh, 2, 1.25), calf: limb(leg.calf, .95, .6), foot: ball(leg.foot),
});

export class WalkerView {
    #abort = new AbortController(); #observer; #pointers = new Map(); #pinch = 0; #gl = null; #meshes = null; #solid; #ground; #quad; #target = [0, 0, 9]; #click = null; #kept = new Map(); isDirty = true;

    /** @param host { live(), robot(), chosen(), choose(id) } The last frame of the robot, or null while nothing runs; what robot it is; which link of it is chosen, and what a click on a link does. */
    constructor(canvas, host) {
        this.canvas = canvas; this.host = host; this.robot = host.robot?.() ?? SMALL; this.reset(); const listen = (name, handler, options) => canvas.addEventListener(name, handler, { signal: this.#abort.signal, ...options });
        listen('pointerdown', event => { canvas.setPointerCapture(event.pointerId); canvas.focus({ preventScroll: true }); this.#pointers.set(event.pointerId, [event.clientX, event.clientY]); this.#pinch = this.#spread(); this.#click = this.#pointers.size === 1 && event.button === 0 ? [event.clientX, event.clientY] : null; }); listen('pointermove', event => this.#move(event));
        for (const name of ['pointerup', 'pointercancel']) listen(name, event => { if (name === 'pointerup' && this.#click) this.#choose(event); this.#click = null; this.#pointers.delete(event.pointerId); this.#pinch = this.#spread(); });
        listen('wheel', event => { event.preventDefault(); this.zoom(Math.exp(-event.deltaY * .0012)); }, { passive: false }); listen('dblclick', () => this.reset());
        listen('webglcontextlost', event => { event.preventDefault(); this.#gl = null; }); listen('webglcontextrestored', () => this.#begin());
        this.#observer = new ResizeObserver(() => this.#resize()); this.#observer.observe(canvas); this.#begin(); this.#resize();
    }

    dispose() { this.#abort.abort(); this.#observer.disconnect(); this.#gl?.getExtension('WEBGL_lose_context')?.loseContext(); this.#gl = null; }

    #begin() {
        const gl = this.#gl = this.canvas.getContext('webgl2', { antialias: true, stencil: true, alpha: false }); this.canvas.parentElement?.classList.toggle('has-no-3d', !gl); if (!gl) return;
        this.#kept.clear(); this.#solid = program(gl, SOLID); this.#ground = program(gl, GROUND);
        this.#quad = this.#keep({ data: new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), index: new Uint16Array([0, 1, 2, 0, 2, 3]) }, 3); this.#dress();
    }

    #keep({ data, index, isPacked = false, scale = 1 }, size = 6) {
        const gl = this.#gl, array = gl.createVertexArray(), buffers = [gl.createBuffer(), gl.createBuffer()]; gl.bindVertexArray(array); gl.bindBuffer(gl.ARRAY_BUFFER, buffers[0]); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers[1]); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
        if (isPacked) { gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.SHORT, false, 12, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.BYTE, true, 12, 8); }
        else for (let i = 0; i < size / 3; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, size * 4, i * 12); }
        return { array, buffers, count: index.length, scale };
    }

    /** The shapes of a robot that is being put together: only those that are new are made, and those that are needed no more go away. */
    #freshen(parts) {
        const gl = this.#gl, used = new Set(parts.map(({ name }) => name)); for (const { name, make } of parts) if (!this.#kept.has(name)) this.#kept.set(name, this.#keep(make()));
        for (const [name, { array, buffers }] of this.#kept) if (!used.has(name)) { gl.deleteVertexArray(array); for (const buffer of buffers) gl.deleteBuffer(buffer); this.#kept.delete(name); }
    }

    /** Gives the picture the shapes of its robot; those of the Go2 come from a file. */
    async #dress() {
        const { robot } = this, gl = this.#gl; this.#meshes = null; this.isDirty = true; if (robot.kind === 'built') return; let shapes;
        try { shapes = robot.kind === 'go2' ? await load() : shapesOf(robot); } catch (error) { console.error(error); return; }
        if (this.#gl !== gl || !gl || this.robot !== robot) return; this.#meshes = Object.fromEntries(Object.entries(shapes).map(([name, shape]) => [name, this.#keep(shape)])); this.isDirty = true;
    }

    #resize() { const { clientWidth: width, clientHeight: height } = this.canvas, ratio = Math.min(2, globalThis.devicePixelRatio || 1); if (!width || !height) return; this.canvas.width = Math.round(width * ratio); this.canvas.height = Math.round(height * ratio); this.isDirty = true; this.draw(); }

    // ───────── Camera

    #spread() { const [a, b] = this.#pointers.values(); return a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0; }
    #move(event) {
        const before = this.#pointers.get(event.pointerId); if (!before) return; if (this.#click && Math.hypot(event.clientX - this.#click[0], event.clientY - this.#click[1]) < CLICK) return; this.#click = null; this.#pointers.set(event.pointerId, [event.clientX, event.clientY]);
        if (this.#pointers.size > 1) { const now = this.#spread(); if (this.#pinch && now) this.zoom(now / this.#pinch); this.#pinch = now; return; }
        this.orbit((before[0] - event.clientX) * .4, (event.clientY - before[1]) * .3);
    }
    orbit(yaw, pitch) { this.yaw = (this.yaw + yaw) % 360; this.pitch = Math.max(2, Math.min(88, this.pitch + pitch)); this.isDirty = true; }
    zoom(factor) { this.distance = Math.max(25, Math.min(FAR, this.distance / factor)); this.isDirty = true; }
    /** The link of a robot under the pointer is chosen; a click beside it chooses nothing. */
    #choose({ clientX, clientY }) {
        const { robot, canvas } = this; if (robot.kind !== 'built' || !this.host.choose) return; const box = canvas.getBoundingClientRect(), { eye, back, focus, aspect } = this.#look(box.width / box.height), turn = this.yaw * Math.PI / 180, right = [-Math.sin(turn), Math.cos(turn), 0], up = [back[1] * right[2] - back[2] * right[1], back[2] * right[0] - back[0] * right[2], back[0] * right[1] - back[1] * right[0]];
        const x = ((clientX - box.left) / box.width * 2 - 1) * aspect / focus, y = (1 - (clientY - box.top) / box.height * 2) / focus; this.host.choose(hit(robot, this.#live, eye, [0, 1, 2].map(i => right[i] * x + up[i] * y - back[i])));
    }
    #look(aspect) { return { aspect, ...camera(this.#target, this.yaw, this.pitch, this.distance, aspect) }; }
    get #live() { const live = this.host.live(); return (live?.kind ?? 'small') === this.robot.kind ? live : null; }
    reset() { const { yaw, pitch, distance } = usualOf(this.robot); Object.assign(this, { yaw, pitch, distance }); this.isDirty = true; }
    /** The way from the eye of the person along the floor. */
    get ahead() { const turn = this.yaw * Math.PI / 180; return [-Math.cos(turn), -Math.sin(turn)]; }

    /** The keys that this panel takes for itself. */
    key(name) {
        const turns = { ArrowLeft: [-6, 0], ArrowRight: [6, 0], ArrowUp: [0, 4], ArrowDown: [0, -4] }[name]; if (turns) { this.orbit(...turns); return true; }
        const factor = { Equal: 1.15, NumpadAdd: 1.15, Minus: 1 / 1.15, NumpadSubtract: 1 / 1.15 }[name]; if (factor) { this.zoom(factor); return true; }
        return false;
    }

    // ───────── Drawing

    draw() {
        const gl = this.#gl; if (!gl || !this.isDirty || !this.canvas.width) return; this.isDirty = false; const robot = this.host.robot?.() ?? SMALL; if (robot !== this.robot) { const isOther = robot.kind !== this.robot.kind || robot.main?.id !== this.robot.main?.id; this.robot = robot; if (isOther) this.reset(); this.#dress(); }
        const live = this.#live, isBuilt = robot.kind === 'built', { middle } = usualOf(robot), goal = isBuilt ? this.#goal(robot, live) : live ? [live.x, live.y, middle] : [0, 0, middle], parts = isBuilt ? partsOf(robot, live) : null, chosen = isBuilt ? this.host.chosen?.() ?? null : null;
        if (parts) this.#freshen(parts); const pieces = parts ? parts.map(({ id, name, place, paint, glow = 0 }) => [name, place, paint, [1, 1, 1], id === chosen, glow]) : this.#meshes ? piecesOf(robot, live) : []; this.#tell(live);
        // The camera goes after the robot softly, but not when the robot has been put to another place.
        this.#follow(live); if (Math.hypot(goal[0] - this.#target[0], goal[1] - this.#target[1]) > Math.max(40, (robot.size ?? 0) * 1.5)) this.#target = goal; else this.#target = this.#target.map((value, i) => { const left = goal[i] - value; if (Math.abs(left) > .02) this.isDirty = true; return Math.abs(left) > .02 ? value + left * .12 : goal[i]; });
        const { width, height } = this.canvas, stage = rgb(colors.stage), { eye, matrix } = camera(this.#target, this.yaw, this.pitch, this.distance, width / height);
        gl.viewport(0, 0, width, height); gl.clearColor(...stage, 1); gl.clearStencil(0); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
        gl.disable(gl.DEPTH_TEST); const { at: floor } = this.#ground; gl.useProgram(this.#ground.made); gl.uniformMatrix4fv(floor.camera, false, matrix); gl.uniform3fv(floor.middle, this.#target); gl.uniform1f(floor.size, FLOOR); gl.uniform1f(floor.wide, Math.max(1, this.distance / 250)); gl.uniform3fv(floor.stage, stage); gl.uniform3fv(floor.lines, rgb(colors.grid)); this.#mesh(this.#quad);
        // Every point of the floor takes the shadow once.
        const { at } = this.#solid, [lx, ly, lz] = LIGHT, flat = [1, 0, 0, 0, 0, 1, 0, 0, -lx / lz, -ly / lz, 0, 0, 0, 0, 0, 1]; gl.useProgram(this.#solid.made); gl.uniformMatrix4fv(at.camera, false, matrix); gl.uniform3fv(at.light, LIGHT); gl.uniform3fv(at.eye, eye);
        gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.enable(gl.STENCIL_TEST); gl.stencilFunc(gl.EQUAL, 0, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR); gl.uniform1f(at.flat_, .24); this.#solids(pieces, flat); gl.disable(gl.STENCIL_TEST); gl.disable(gl.BLEND);
        gl.enable(gl.DEPTH_TEST); gl.uniform1f(at.flat_, 0); this.#solids(pieces, null);
    }

    /** The camera turns with a car that goes, as if it went behind it. */
    #follow(live) {
        const { robot } = this, now = robot.all?.some(({ grip }) => grip > 0) ? live?.links?.[robot.main?.id] : null; if (!now) { this.#heading = null; return; }
        const [, , , w, x, y, z] = now, heading = Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)) * 180 / Math.PI, before = this.#heading ?? heading, left = ((heading - before + 540) % 360 + 360) % 360 - 180; this.#heading = before + left * .06; this.yaw += left * .06; if (Math.abs(left) > .05) this.isDirty = true;
    }
    #heading = null;

    /** What the camera looks at: the middle of the robot, which goes with its main link. */
    #goal({ main, middle, rest }, live) { const now = live?.links?.[main?.id]; return now && main.joint === 'free' ? [now[0] + middle[0] - rest[main.id][12], now[1] + middle[1] - rest[main.id][13], middle[2]] : middle; }

    #mesh({ array, count }) { const gl = this.#gl; gl.bindVertexArray(array); gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0); }
    #solids(pieces, flat) { const gl = this.#gl, { at } = this.#solid; const accent = rgb(colors.free); for (const [shape, place, paint, scale = [1, 1, 1], isChosen = false, glow = 0] of pieces) { gl.uniform1f(at.glow, glow); gl.uniformMatrix4fv(at.place, false, flat ? times(flat, place) : place); const mesh = this.#kept.get(shape) ?? this.#meshes[shape]; gl.uniform3fv(at.scale, scale.map(value => value * mesh.scale)); const color = rgb(PAINT[paint] ?? paint); gl.uniform3fv(at.color, isChosen ? mixed(color, accent, .7) : color); this.#mesh(mesh); } }

    /** The numbers beside the picture. */
    #tell(live) {
        const panel = this.canvas.closest('.walker-panel'), values = live && { tilt: quantity(Math.round(live.tilt), '°'), height: quantity(live.height.toFixed(1), 'cm'), x: quantity(live.x.toFixed(0), 'cm'), ...Object.fromEntries(Object.entries(live.joints).map(([name, { angle, force, isSlide = false, isPushed = false }]) => [name, isPushed ? `${quantity(rounded(angle, isSlide ? 1 : 0), isSlide ? 'cm' : '°')} · ${quantity(rounded(force / 1000, 1), 'kN')}` : isSlide ? `${quantity(rounded(angle, 1), 'cm')} · ${quantity(rounded(force, 1), 'N')}` : `${quantity(rounded(angle, 0), '°')} · ${quantity(rounded(force, live.kind === 'built' ? 2 : 1), 'Nm')}`])) };
        for (const element of panel?.querySelectorAll('[data-walker]') ?? []) { const text = values?.[element.dataset.walker] ?? '—'; if (element.textContent !== text) element.textContent = text; }
        for (const element of panel?.querySelectorAll('[data-tie]') ?? []) { const tie = this.robot.ties?.find(({ link }) => link.id === element.dataset.tie), text = tie ? quantity(eyesOf(this.robot, tie, null, tie.link.tie).length.toFixed(1), 'cm') : '—'; if (element.textContent !== text) element.textContent = text; }
        // A cylinder tells its length also at rest: so a person sees whether its eyes stand within the way of the rod.
        for (const element of panel?.querySelectorAll('[data-ram]') ?? []) { const ram = this.robot.rams?.find(({ link }) => link.id === element.dataset.ram); if (!ram) continue; const { length } = eyesOf(this.robot, ram, live), [least, most] = [ram.closed / 10, (ram.closed + ram.stroke) / 10], text = `${quantity(length.toFixed(1), 'cm')} (${least.toFixed(0)}–${most.toFixed(0)})`; if (element.textContent !== text) element.textContent = text; element.classList.toggle('is-wrong', length < least - .5 || length > most + .5); }
    }
}

/** Where the feet of the robot are, in centimetres. */
export const feetOf = (robot, live) => piecesOf(robot, live).filter(([shape]) => shape === 'foot').map(([, place]) => pointOf(place));
