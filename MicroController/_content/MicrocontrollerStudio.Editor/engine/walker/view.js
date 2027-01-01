// The panel with the walking robot: it stands on a floor with lines of ten centimetres, and the camera goes around it.
import { colors } from '../theme.js';
import { quantity } from '../units.js';
import { LEGS } from './leg.js';
import { SMALL, STANCE, heightOf } from './model.js';
import { ball, drum, limb, roundBox } from './shapes.js';
import { camera, moved, placed, pointOf, times, turnedBy } from './space.js';

const USUAL = { yaw: 40, pitch: 20, distance: 62 }, LIGHT = [.38, -.28, .88], FLOOR = 600;
const PAINT = { body: '#5d6a82', cover: '#8794ab', motor: '#c6ccd6', thigh: '#74829b', calf: '#d3d8e0', foot: '#1f2227', eye: '#2b2f37' };
const rgb = color => [1, 3, 5].map(at => parseInt(color.slice(at, at + 2), 16) / 255);

const SOLID = [`#version 300 es
    uniform mat4 camera, place; uniform vec3 scale; layout(location = 0) in vec3 point; layout(location = 1) in vec3 normal; out vec3 facing, spot;
    void main() { vec4 at = place * vec4(point * scale, 1.); spot = at.xyz; facing = mat3(place) * (normal / scale); gl_Position = camera * at; }`, `#version 300 es
    precision highp float; uniform vec3 color, light, eye; uniform float flat_; in vec3 facing, spot; out vec4 result;
    void main() {
        if (flat_ > 0.) { result = vec4(0., 0., 0., flat_); return; }
        vec3 n = normalize(facing), v = normalize(eye - spot); float sun = max(dot(n, light), 0.), sky = .5 + .5 * n.z, shine = pow(max(dot(n, normalize(light + v)), 0.), 40.) * .28;
        result = vec4(color * (.34 + .26 * sky + .62 * sun) + shine, 1.);
    }`];
const GROUND = [`#version 300 es
    uniform mat4 camera; uniform vec3 middle; uniform float size; layout(location = 0) in vec3 point; out vec2 spot, away;
    void main() { away = point.xy * size; spot = middle.xy + away; gl_Position = camera * vec4(spot, 0., 1.); }`, `#version 300 es
    precision highp float; uniform vec3 stage, lines; in vec2 spot, away; out vec4 result;
    float line(float step, float width) { vec2 at = spot / step, near = abs(fract(at - .5) - .5) / fwidth(at); return 1. - clamp(min(near.x, near.y) - width, 0., 1.); }
    void main() { float far = 1. - smoothstep(60., 260., length(away)); result = vec4(mix(stage, lines, max(line(10., 0.) * .55, line(50., .5)) * far), 1.); }`];

function program(gl, [vertex, fragment]) {
    const made = gl.createProgram();
    for (const [kind, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) { const shader = gl.createShader(kind); gl.shaderSource(shader, text); gl.compileShader(shader); gl.attachShader(made, shader); }
    gl.linkProgram(made); if (!gl.getProgramParameter(made, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(made) || [...gl.getAttachedShaders(made)].map(shader => gl.getShaderInfoLog(shader)).join('\n'));
    const at = {}; for (let i = gl.getProgramParameter(made, gl.ACTIVE_UNIFORMS) ?? 0; i--;) { const { name } = gl.getActiveUniform(made, i); at[name] = gl.getUniformLocation(made, name); }
    return { made, at };
}

/** The pieces of the robot with their places, for a frame of the simulation or for the robot at rest: [shape, place, paint, scale]. */
export function piecesOf(robot, live) {
    const { body, leg } = robot, base = live ? placed(live.x, live.y, live.height, live.turn) : placed(0, 0, heightOf(robot), [1, 0, 0, 0]), at = (place, x, y, z) => times(place, moved(x, y, z));
    const pieces = [['body', base, 'body'], ['cover', at(base, 0, 0, body.height / 2), 'cover'], ['eye', at(base, body.length / 2 + .9, 0, .4), 'eye']];
    for (const { name, ahead, side } of LEGS) {
        const [hip, thigh, knee] = ['hip', 'thigh', 'knee'].map((joint, i) => live?.joints[`${name}_${joint}`].angle ?? STANCE[i]);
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
    #abort = new AbortController(); #observer; #pointers = new Map(); #pinch = 0; #gl = null; #meshes; #solid; #ground; #quad; #target = [0, 0, 9]; isDirty = true; yaw = USUAL.yaw; pitch = USUAL.pitch; distance = USUAL.distance;

    /** @param host { live() } The last frame of the robot, or null while nothing runs. */
    constructor(canvas, host, robot = SMALL) {
        this.canvas = canvas; this.host = host; this.robot = robot; const listen = (name, handler, options) => canvas.addEventListener(name, handler, { signal: this.#abort.signal, ...options });
        listen('pointerdown', event => { canvas.setPointerCapture(event.pointerId); canvas.focus({ preventScroll: true }); this.#pointers.set(event.pointerId, [event.clientX, event.clientY]); this.#pinch = this.#spread(); }); listen('pointermove', event => this.#move(event));
        for (const name of ['pointerup', 'pointercancel']) listen(name, event => { this.#pointers.delete(event.pointerId); this.#pinch = this.#spread(); });
        listen('wheel', event => { event.preventDefault(); this.zoom(Math.exp(-event.deltaY * .0012)); }, { passive: false }); listen('dblclick', () => this.reset());
        listen('webglcontextlost', event => { event.preventDefault(); this.#gl = null; }); listen('webglcontextrestored', () => this.#begin());
        this.#observer = new ResizeObserver(() => this.#resize()); this.#observer.observe(canvas); this.#begin(); this.#resize();
    }

    dispose() { this.#abort.abort(); this.#observer.disconnect(); this.#gl?.getExtension('WEBGL_lose_context')?.loseContext(); this.#gl = null; }

    #begin() {
        const gl = this.#gl = this.canvas.getContext('webgl2', { antialias: true, stencil: true, alpha: false }); this.canvas.parentElement?.classList.toggle('has-no-3d', !gl); if (!gl) return;
        this.#solid = program(gl, SOLID); this.#ground = program(gl, GROUND); const keep = ({ data, index }, size = 6) => {
            const array = gl.createVertexArray(); gl.bindVertexArray(array); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
            for (let i = 0; i < size / 3; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, size * 4, i * 12); } return { array, count: index.length };
        };
        this.#meshes = Object.fromEntries(Object.entries(shapesOf(this.robot)).map(([name, shape]) => [name, keep(shape)])); this.#quad = keep({ data: new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), index: new Uint16Array([0, 1, 2, 0, 2, 3]) }, 3); this.isDirty = true;
    }

    #resize() { const { clientWidth: width, clientHeight: height } = this.canvas, ratio = Math.min(2, globalThis.devicePixelRatio || 1); if (!width || !height) return; this.canvas.width = Math.round(width * ratio); this.canvas.height = Math.round(height * ratio); this.isDirty = true; this.draw(); }

    // ───────── Camera

    #spread() { const [a, b] = this.#pointers.values(); return a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0; }
    #move(event) {
        const before = this.#pointers.get(event.pointerId); if (!before) return; this.#pointers.set(event.pointerId, [event.clientX, event.clientY]);
        if (this.#pointers.size > 1) { const now = this.#spread(); if (this.#pinch && now) this.zoom(now / this.#pinch); this.#pinch = now; return; }
        this.orbit((before[0] - event.clientX) * .4, (event.clientY - before[1]) * .3);
    }
    orbit(yaw, pitch) { this.yaw = (this.yaw + yaw) % 360; this.pitch = Math.max(2, Math.min(88, this.pitch + pitch)); this.isDirty = true; }
    zoom(factor) { this.distance = Math.max(25, Math.min(400, this.distance / factor)); this.isDirty = true; }
    reset() { Object.assign(this, USUAL); this.isDirty = true; }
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
        const gl = this.#gl; if (!gl || !this.isDirty || !this.canvas.width) return; this.isDirty = false;
        const live = this.host.live(), goal = live ? [live.x, live.y, 9] : [0, 0, 9], pieces = piecesOf(this.robot, live); this.#tell(live);
        // The camera goes after the robot softly, but not when the robot has been put to another place.
        if (Math.hypot(goal[0] - this.#target[0], goal[1] - this.#target[1]) > 40) this.#target = goal; else this.#target = this.#target.map((value, i) => { const left = goal[i] - value; if (Math.abs(left) > .02) this.isDirty = true; return Math.abs(left) > .02 ? value + left * .12 : goal[i]; });
        const { width, height } = this.canvas, stage = rgb(colors.stage), { eye, matrix } = camera(this.#target, this.yaw, this.pitch, this.distance, width / height);
        gl.viewport(0, 0, width, height); gl.clearColor(...stage, 1); gl.clearStencil(0); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
        gl.disable(gl.DEPTH_TEST); const { at: floor } = this.#ground; gl.useProgram(this.#ground.made); gl.uniformMatrix4fv(floor.camera, false, matrix); gl.uniform3fv(floor.middle, this.#target); gl.uniform1f(floor.size, FLOOR); gl.uniform3fv(floor.stage, stage); gl.uniform3fv(floor.lines, rgb(colors.grid)); this.#mesh(this.#quad);
        // Every point of the floor takes the shadow once.
        const { at } = this.#solid, [lx, ly, lz] = LIGHT, flat = [1, 0, 0, 0, 0, 1, 0, 0, -lx / lz, -ly / lz, 0, 0, 0, 0, 0, 1]; gl.useProgram(this.#solid.made); gl.uniformMatrix4fv(at.camera, false, matrix); gl.uniform3fv(at.light, LIGHT); gl.uniform3fv(at.eye, eye);
        gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.enable(gl.STENCIL_TEST); gl.stencilFunc(gl.EQUAL, 0, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR); gl.uniform1f(at.flat_, .24); this.#solids(pieces, flat); gl.disable(gl.STENCIL_TEST); gl.disable(gl.BLEND);
        gl.enable(gl.DEPTH_TEST); gl.uniform1f(at.flat_, 0); this.#solids(pieces, null);
    }

    #mesh({ array, count }) { const gl = this.#gl; gl.bindVertexArray(array); gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0); }
    #solids(pieces, flat) { const gl = this.#gl, { at } = this.#solid; for (const [shape, place, paint, scale = [1, 1, 1]] of pieces) { gl.uniformMatrix4fv(at.place, false, flat ? times(flat, place) : place); gl.uniform3fv(at.scale, scale); gl.uniform3fv(at.color, rgb(PAINT[paint])); this.#mesh(this.#meshes[shape]); } }

    /** The numbers beside the picture. */
    #tell(live) {
        const panel = this.canvas.closest('.walker-panel'), values = live && { tilt: quantity(Math.round(live.tilt), '°'), height: quantity(live.height.toFixed(1), 'cm'), x: quantity(live.x.toFixed(0), 'cm') };
        for (const element of panel?.querySelectorAll('[data-walker]') ?? []) { const text = values?.[element.dataset.walker] ?? '—'; if (element.textContent !== text) element.textContent = text; }
    }
}

/** Where the feet of the robot are, in centimetres. */
export const feetOf = (robot, live) => piecesOf(robot, live).filter(([shape]) => shape === 'foot').map(([, place]) => pointOf(place));
