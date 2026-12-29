// Draws a composition with WebGL2: every layer becomes a texture, goes through its effects and is blended over the layers under it.
// Textures have premultiplied alpha; the first row of a texture is the top of the picture.
import { effectProperties, effectValues, parseColor, valueOf, valuesOf } from './evaluate.js';
import { BLEND, BLEND_MODES, HEADER, VERTEX } from './glsl.js';
import { CHAINS, choicesOf, effectTypes, reachOf, shaderSource, shaderUniforms } from './effects.js';
import { identity, multiply, rotationX, rotationY, rotationZ, scaling, transformPoint, translation } from './matrix.js';
import { drawCaptions, drawShape, drawText } from './sources.js';

const COPY = 'uniform float uAmount; void main() { outColor = texture(uTex, vUv) * uAmount; }';
// A layer turned in the frame has smooth edges: the last pixel inside fades by how much of it is covered.
const PLACE = 'uniform float uAmount; void main() { vec2 d = min(vUv, 1.0 - vUv) / max(fwidth(vUv), vec2(1e-6)); outColor = texture(uTex, vUv) * uAmount * clamp(min(d.x, d.y) + 0.5, 0.0, 1.0); }';
const SOLID = 'uniform vec4 uColor; void main() { outColor = vec4(uColor.rgb * uColor.a, uColor.a); }';
const PRESENT = 'uniform float uDither; void main() { vec4 c = texture(uTex, vec2(vUv.x, 1.0 - vUv.y)); outColor = vec4(c.rgb + (hash(gl_FragCoord.xy) - 0.5) / 255.0 * uDither, c.a); }';
const MATTE = `uniform sampler2D uMatte; uniform int uMode; void main() { vec4 m = texture(uMatte, vUv); float k = uMode < 2 ? m.a : luma(m.rgb); outColor = texture(uTex, vUv) * clamp(uMode == 1 || uMode == 3 ? 1.0 - k : k, 0.0, 1.0); }`;
const MEDIA = `uniform vec4 uCrop; uniform float uRadius; uniform vec2 uBox; void main() { vec2 p = vUv * uBox; vec2 low = uCrop.xy * uBox, high = (1.0 - uCrop.zw) * uBox, half_ = (high - low) * 0.5, q = abs(p - (low + high) * 0.5) - half_ + min(uRadius, min(half_.x, half_.y));
    float r = min(uRadius, min(half_.x, half_.y)), d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; outColor = texture(uTex, vUv) * (1.0 - smoothstep(-0.5, 0.5, d)); }`;
const MIXTURE = 'uniform sampler2D uOther; uniform float uAmount; void main() { outColor = mix(texture(uOther, vUv), texture(uTex, vUv), uAmount); }';
const MATTES = { alpha: 0, alphaInverted: 1, luma: 2, lumaInverted: 3 };
const BLUR_SAMPLES = 12;
const SHUTTER = .5;

export class Compositor {
    /**
     * @param canvas the canvas to draw on
     * @param media gives pictures, videos and 3D models by the identifiers of the files
     * @param options { float: draw with half-float colours }
     */
    constructor(canvas, media, options = {}) {
        this.canvas = canvas;
        this.media = media;
        this.options = options;
        this.lost = false;
        canvas.addEventListener?.('webglcontextlost', event => { event.preventDefault(); this.lost = true; });
        canvas.addEventListener?.('webglcontextrestored', () => { this.lost = false; this.#start(); options.onRestored?.(); });
        this.#start();
    }

    #start() {
        const gl = this.gl = this.canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
        if (!gl) throw new Error('webgl2');
        this.isFloat = this.options.float !== false && !!gl.getExtension('EXT_color_buffer_float') && !!gl.getExtension('OES_texture_float_linear');
        this.maxSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
        this.programs = new Map();
        this.pool = [];
        this.inUse = new Set();
        this.pictures = new Map();
        this.uploads = new Map();
        this.quad = gl.createVertexArray();
        gl.bindVertexArray(this.quad);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        gl.disable(gl.DEPTH_TEST);
        gl.enable(gl.BLEND);
    }

    // ───────── Programs, targets, passes

    #program(name, source) {
        let program = this.programs.get(name);
        if (program) return program;
        const gl = this.gl, id = gl.createProgram();
        const compile = (type, text) => { const shader = gl.createShader(type); gl.shaderSource(shader, text); gl.compileShader(shader); gl.attachShader(id, shader); return shader; };
        compile(gl.VERTEX_SHADER, VERTEX);
        const fragment = compile(gl.FRAGMENT_SHADER, HEADER + source());
        gl.bindAttribLocation(id, 0, 'aPosition');
        gl.linkProgram(id);
        if (!gl.getProgramParameter(id, gl.LINK_STATUS)) {
            const log = gl.getShaderInfoLog(fragment) || gl.getProgramInfoLog(id);
            throw new Error(`The shader '${name}' does not compile: ${log}`);
        }
        program = { id, uniforms: new Map() };
        const count = gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS);
        for (let i = 0; i < count; i++) { const info = gl.getActiveUniform(id, i); program.uniforms.set(info.name, { at: gl.getUniformLocation(id, info.name), type: info.type }); }
        this.programs.set(name, program);
        return program;
    }

    #acquire(width, height) {
        const gl = this.gl;
        width = Math.max(1, Math.min(this.maxSize, Math.round(width)));
        height = Math.max(1, Math.min(this.maxSize, Math.round(height)));
        let index = this.pool.findIndex(target => target.width === width && target.height === height), target;
        if (index >= 0) target = this.pool.splice(index, 1)[0];
        else {
            const texture = gl.createTexture(), buffer = gl.createFramebuffer();
            gl.bindTexture(gl.TEXTURE_2D, texture);
            if (this.isFloat) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
            else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
            for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
            gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
            target = { texture, buffer, width, height };
        }
        this.inUse.add(target);
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.buffer);
        gl.viewport(0, 0, width, height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        return target;
    }

    #release(target) {
        if (target && this.inUse.delete(target)) this.pool.push(target);
    }

    #trimPool() {
        const gl = this.gl;
        for (const target of this.inUse) this.pool.push(target);
        this.inUse.clear();
        while (this.pool.length > 24) { const old = this.pool.shift(); gl.deleteTexture(old.texture); gl.deleteFramebuffer(old.buffer); }
    }

    /** Draws a rectangle with a shader. `matrix` takes the rectangle `quad` to the clip space; without them the shader covers the whole target. */
    #draw(name, source, target, texture, uniforms = {}, { matrix, quad, blend = 'none' } = {}) {
        const gl = this.gl, program = this.#program(name, source);
        gl.bindFramebuffer(gl.FRAMEBUFFER, target?.buffer ?? null);
        gl.viewport(0, 0, target?.width ?? this.canvas.width, target?.height ?? this.canvas.height);
        gl.useProgram(program.id);
        gl.bindVertexArray(this.quad);
        if (blend === 'none') gl.disable(gl.BLEND);
        else { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, blend === 'add' ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA); }
        let unit = 0;
        const all = { uTex: texture, uMatrix: { matrix: matrix ?? FULL }, uQuad: quad ?? [0, 0, 1, 1], uRect: [0, 0, 1, 1], uSize: [texture?.width ?? target?.width ?? 1, texture?.height ?? target?.height ?? 1], uTime: 0, uScale: 1, ...uniforms };
        for (const key in all) {
            const uniform = program.uniforms.get(key), value = all[key];
            if (!uniform || value === undefined || value === null) continue;
            if (value.texture) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, value.texture); gl.uniform1i(uniform.at, unit++); }
            else if (value.matrix) gl.uniformMatrix4fv(uniform.at, false, value.matrix);
            else if (value.int !== undefined) gl.uniform1i(uniform.at, value.int);
            else if (typeof value === 'number') uniform.type === gl.INT ? gl.uniform1i(uniform.at, value) : gl.uniform1f(uniform.at, value);
            else gl[`uniform${value.length}fv`](uniform.at, value);
        }
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    // ───────── Textures of the sources

    #upload(key, source, width, height, { version = 0, mipmap = false, premultiply = true } = {}) {
        const gl = this.gl;
        let texture = this.uploads.get(key);
        if (texture && texture.version === version) { this.uploads.delete(key); this.uploads.set(key, texture); return texture; }
        if (!texture) texture = { texture: gl.createTexture() };
        gl.bindTexture(gl.TEXTURE_2D, texture.texture);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
        if (mipmap) gl.generateMipmap(gl.TEXTURE_2D);
        for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, mipmap ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
        Object.assign(texture, { width, height, version });
        this.uploads.delete(key);
        this.uploads.set(key, texture);
        return texture;
    }

    #forgetOld() {
        const gl = this.gl;
        while (this.uploads.size > 160) { const [key, texture] = this.uploads.entries().next().value; gl.deleteTexture(texture.texture); this.uploads.delete(key); this.pictures.delete(key); }
    }

    #picture(key, draw) {
        let picture = this.pictures.get(key);
        if (!picture || !this.uploads.has(key)) {
            const drawn = draw();
            if (!drawn) return null;
            this.#upload(key, drawn.canvas, drawn.canvas.width, drawn.canvas.height);
            picture = { x: drawn.x, y: drawn.y, width: drawn.width, height: drawn.height, bounds: drawn.bounds };
            this.pictures.set(key, picture);
        }
        return { ...picture, texture: this.#upload(key, null, 0, 0, { version: 0 }) };
    }

    /** The content of a layer: { texture, x, y, width, height } in the space of the layer, whose zero is its middle. */
    #content(frame, layer, time, scale) {
        const { composition, project } = frame;
        switch (layer.kind) {
            case 'text': {
                const style = valuesOf(layer, time, 'text.'), animator = valuesOf(layer, time, 'animator.');
                if (animator['animator.style'] === 'none' || animator['animator.progress'] >= 100) for (const key in animator) if (key !== 'animator.style') animator[key] = 100;
                if (animator['animator.progress'] >= 100) animator['animator.style'] = 'none';
                const content = style['text.content'];
                return this.#picture(`text|${scale}|${JSON.stringify([style, animator, this.media.fontVersion])}`, () => drawText(content, style, animator, scale));
            }
            case 'captions': {
                const style = valuesOf(layer, time, 'text.'), options = valuesOf(layer, time, 'captions.'), cues = layer.cues ?? [];
                const cue = cues.find(item => time >= item.start && time < item.end);
                return cue ? this.#picture(`captions|${scale}|${JSON.stringify([style, options, cue, this.media.fontVersion])}|${Math.round((time - cue.start) * 60)}`, () => drawCaptions(cues, options, style, scale, time)) : null;
            }
            case 'shape': { const v = valuesOf(layer, time, 'shape.'); return this.#picture(`shape|${scale}|${JSON.stringify(v)}`, () => drawShape(v, scale)); }
            case 'solid': {
                let [width, height] = valueOf(layer, 'solid.size', time);
                width ||= composition.width; height ||= composition.height;
                const target = this.#acquire(width * scale, height * scale);
                this.#draw('solid', () => SOLID, target, null, { uColor: parseColor(valueOf(layer, 'solid.color', time)).map(part => part / 255) });
                return { texture: target, x: -width / 2, y: -height / 2, width, height, owned: true };
            }
            case 'image': case 'video': {
                const source = layer.kind === 'image' ? this.media.image(layer.assetId) : this.media.video(layer, time, frame);
                if (!source) return null;
                const texture = this.#upload((layer.kind === 'video' ? `video|${layer.id}` : `image|${layer.assetId}`), source.source, source.width, source.height, { version: source.version, mipmap: layer.kind === 'image', premultiply: layer.kind === 'video' });
                return this.#placeMedia(layer, time, texture, source.width, source.height, composition, scale);
            }
            case 'model': {
                const v = valuesOf(layer, time, 'model.'), drawn = this.media.model(layer, v, scale, project);
                if (!drawn) return null;
                const texture = this.#upload(`model|${layer.id}`, drawn.canvas, drawn.canvas.width, drawn.canvas.height, { version: drawn.version });
                return { texture, x: -drawn.width / 2, y: -drawn.height / 2, width: drawn.width, height: drawn.height, bounds: [-v['model.size'] / 2, -v['model.size'] / 2, v['model.size'], v['model.size']] };
            }
            case 'composition': {
                const nested = project.compositions.get(layer.compositionId);
                if (!nested || frame.depth > 8) return null;
                const at = Math.min(time * layer.speed / 100, nested.duration - 1e-4);
                const target = this.#composition({ ...frame, composition: nested, time: at, depth: frame.depth + 1, scale }, false);
                return { texture: target, x: -nested.width / 2, y: -nested.height / 2, width: nested.width, height: nested.height, owned: true };
            }
            default: return null;
        }
    }

    #placeMedia(layer, time, texture, naturalWidth, naturalHeight, composition, scale) {
        const v = valuesOf(layer, time, 'media.');
        let width = naturalWidth, height = naturalHeight;
        if (v['media.fit'] === 'stretch') { width = composition.width; height = composition.height; }
        else if (v['media.fit'] !== 'none') {
            const pick = v['media.fit'] === 'cover' ? Math.max : Math.min, k = pick(composition.width / naturalWidth, composition.height / naturalHeight);
            width *= k; height *= k;
        }
        const crop = ['Left', 'Top', 'Right', 'Bottom'].map(side => v['media.crop' + side] / 100), place = { x: -width / 2, y: -height / 2, width, height };
        if (!v['media.radius'] && crop.every(part => part === 0)) return { texture, ...place };
        const target = this.#acquire(width * scale, height * scale);
        this.#draw('media', () => MEDIA, target, texture, { uCrop: crop, uRadius: v['media.radius'] * scale, uBox: [width * scale, height * scale] });
        return { texture: target, ...place, owned: true, bounds: [-width / 2 + crop[0] * width, -height / 2 + crop[1] * height, width * (1 - crop[0] - crop[2]), height * (1 - crop[1] - crop[3])] };
    }

    // ───────── Effects

    #blur(input, radius) {
        // A large blur works on a smaller picture: the eye does not see the difference, the graphics card does.
        const factor = Math.max(1, 2 ** Math.floor(Math.log2(Math.max(1, radius / 16)))), sigma = Math.max(.01, radius / factor / 2);
        let small = input;
        for (let f = 2; f <= factor; f *= 2) { const next = this.#acquire(input.width / f, input.height / f); this.#draw('_copy', () => COPY, next, small, { uAmount: 1 }); if (small !== input) this.#release(small); small = next; }
        const across = this.#acquire(small.width, small.height);
        this.#draw('_blur', () => shaderSource('_blur'), across, small, { uWay: [1, 0], uSigma: sigma });
        if (small !== input) this.#release(small);
        const down = this.#acquire(across.width, across.height);
        this.#draw('_blur', () => shaderSource('_blur'), down, across, { uWay: [0, 1], uSigma: sigma });
        this.#release(across);
        if (factor === 1) return down;
        const full = this.#acquire(input.width, input.height);
        this.#draw('_copy', () => COPY, full, down, { uAmount: 1 });
        this.#release(down);
        return full;
    }

    #effect(input, effect, time, rect, scale) {
        const values = effectValues(effect, time), chain = CHAINS[effect.type];
        const run = (name, texture, uniforms) => { const target = this.#acquire(texture.width, texture.height); this.#draw(name, () => shaderSource(name), target, texture, { ...uniforms, uRect: rect, uTime: time, uScale: scale }); return target; };
        if (chain) return chain(input, values, { run, blur: (texture, radius) => this.#blur(texture, radius), scale, color: text => parseColor(text).map(part => part / 255) });
        const properties = effectProperties(effect.type), target = this.#acquire(input.width, input.height);
        this.#draw(effect.type, () => shaderSource(effect.type, properties), target, input, { ...shaderUniforms(effect.type, properties, values, choicesOf, parseColor), uRect: rect, uTime: time, uScale: scale });
        return target;
    }

    #withEffects(content, layer, time, scale) {
        const effects = (layer.effects ?? []).filter(effect => effect.enabled && effectProperties(effect.type));
        if (!effects.length) return content;
        const reach = Math.min(1200, effects.reduce((sum, effect) => sum + reachOf(effect.type, effectValues(effect, time), content.width, content.height), 0));
        const width = content.width + reach * 2, height = content.height + reach * 2;
        let current = this.#acquire(width * scale, height * scale);
        const rect = [reach / width, reach / height, content.width / width, content.height / height];
        this.#draw('_copy', () => COPY, current, content.texture, { uAmount: 1 }, { matrix: ortho(1, 1), quad: rect });
        if (content.owned) this.#release(content.texture);
        for (const effect of effects) { const next = this.#effect(current, effect, time, rect, scale); if (next !== current) { this.#release(current); current = next; } }
        return { texture: current, x: content.x - reach, y: content.y - reach, width, height, owned: true, bounds: content.bounds ?? [content.x, content.y, content.width, content.height] };
    }

    // ───────── Layers

    /** Draws one layer on its own over the whole frame; used for blend modes, mattes and motion blur. */
    #single(frame, layer) {
        const { composition, scale } = frame, target = this.#acquire(composition.width * scale, composition.height * scale);
        this.#place(frame, layer, target);
        return target;
    }

    #place(frame, layer, target, opacityFactor = 1) {
        const time = frame.time - layer.start, opacity = valueOf(layer, 'transform.opacity', time) / 100 * opacityFactor;
        if (opacity <= 0) return;
        const world = worldMatrix(frame.composition, layer, frame.time), raster = rasterScale(world, frame.scale, layer.kind);
        let content = this.#content(frame, layer, time, raster);
        if (!content) return;
        content = this.#withEffects(content, layer, time, raster);
        const quad = [content.x, content.y, content.width, content.height], project = matrix => multiply(projection(frame.composition, layer.threeD, frame.time), matrix);
        const moving = layer.motionBlur && frame.motionBlur !== false;
        if (!moving) this.#draw('place', () => PLACE, target, content.texture, { uAmount: opacity }, { matrix: project(world), quad, blend: 'over' });
        else {
            const shutter = SHUTTER / frame.composition.frameRate, sum = this.#acquire(target.width, target.height);
            for (let i = 0; i < BLUR_SAMPLES; i++) {
                const at = frame.time + shutter * (i / (BLUR_SAMPLES - 1) - .5);
                this.#draw('place', () => PLACE, sum, content.texture, { uAmount: opacity / BLUR_SAMPLES }, { matrix: multiply(projection(frame.composition, layer.threeD, at), worldMatrix(frame.composition, layer, at)), quad, blend: 'add' });
            }
            this.#draw('_copy', () => COPY, target, sum, { uAmount: 1 }, { blend: 'over' });
            this.#release(sum);
        }
        if (content.owned) this.#release(content.texture);
    }

    #adjust(frame, layer, base) {
        const time = frame.time - layer.start, amount = valueOf(layer, 'transform.opacity', time) / 100;
        let current = base;
        for (const effect of (layer.effects ?? []).filter(item => item.enabled && effectProperties(item.type))) {
            const next = this.#effect(current, effect, time, [0, 0, 1, 1], frame.scale);
            if (current !== base && next !== current) this.#release(current);
            current = next;
        }
        if (current === base) return base;
        if (amount >= 1) { this.#release(base); return current; }
        const mixed = this.#acquire(base.width, base.height);
        this.#draw('mixture', () => MIXTURE, mixed, current, { uOther: base, uAmount: amount });
        this.#release(base);
        this.#release(current);
        return mixed;
    }

    #composition(frame, isRoot) {
        const { composition, scale } = frame;
        let base = this.#acquire(composition.width * scale, composition.height * scale);
        if (isRoot && !frame.transparent) {
            const [r, g, b] = parseColor(composition.background), gl = this.gl;
            gl.clearColor(r / 255, g / 255, b / 255, 1);
            gl.clear(gl.COLOR_BUFFER_BIT);
        }
        for (const layer of drawnLayers(composition, frame.time)) {
            if (frame.hidden === layer.id) continue;
            if (layer.kind === 'adjustment') { base = this.#adjust(frame, layer, base); continue; }
            const matte = layer.matte && layer.matte !== 'none' ? composition.byId.get(layer.matteLayerId) : null, mode = BLEND_MODES.indexOf(layer.blend ?? 'normal');
            if (!matte && mode <= 0) { this.#place(frame, layer, base); continue; }
            let picture = this.#single(frame, layer);
            if (matte) {
                const cut = this.#acquire(picture.width, picture.height), shape = isActive(matte, frame.time) ? this.#single(frame, matte) : this.#acquire(picture.width, picture.height);
                this.#draw('matte', () => MATTE, cut, picture, { uMatte: shape, uMode: { int: MATTES[layer.matte] } });
                this.#release(shape);
                this.#release(picture);
                picture = cut;
            }
            if (mode <= 0) this.#draw('_copy', () => COPY, base, picture, { uAmount: 1 }, { blend: 'over' });
            else {
                const next = this.#acquire(base.width, base.height);
                this.#draw('blend', () => BLEND, next, picture, { uBase: base, uMode: { int: mode } });
                this.#release(base);
                base = next;
            }
            this.#release(picture);
        }
        return base;
    }

    /** Draws a moment of a composition on the canvas. */
    render(project, composition, time, { scale = 1, transparent = false, motionBlur = true, exact = false, hidden = null } = {}) {
        if (this.lost || this.gl.isContextLost()) return;
        const width = Math.max(1, Math.round(composition.width * scale)), height = Math.max(1, Math.round(composition.height * scale));
        if (this.canvas.width !== width || this.canvas.height !== height) { this.canvas.width = width; this.canvas.height = height; }
        const target = this.#composition({ project, composition, time, scale, transparent, motionBlur, exact, hidden, depth: 0 }, true);
        this.#draw('present', () => PRESENT, null, target, { uDither: this.isFloat ? 1 : 0 });
        this.#trimPool();
        this.#forgetOld();
    }

    /** The rectangle of the content of a layer in its own space: [x, y, width, height]; null for a layer without a picture. */
    boundsOf(project, composition, layer, time) {
        if (layer.kind === 'null') return [-50, -50, 100, 100];
        if (layer.kind === 'adjustment') return [-composition.width / 2, -composition.height / 2, composition.width, composition.height];
        const content = this.#content({ project, composition, time, scale: 1, depth: 0, measuring: true }, layer, time - layer.start, 1);
        if (!content) return null;
        if (content.owned) this.#release(content.texture);
        return content.bounds ?? [content.x, content.y, content.width, content.height];
    }

    /** Compiles every effect; gives the errors by the name of the effect. */
    checkShaders() {
        const errors = {};
        for (const type of effectTypes()) {
            const properties = effectProperties(type);
            if (!properties) { errors[type] = 'The catalog has no such effect.'; continue; }
            if (CHAINS[type]) continue;
            try { this.#program(type, () => shaderSource(type, properties)); } catch (error) { errors[type] = error.message; }
        }
        for (const part of ['_blur', '_bright', '_glow', '_shadow']) try { this.#program(part, () => shaderSource(part)); } catch (error) { errors[part] = error.message; }
        return errors;
    }

    dispose() {
        this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
}

// ───────── The space of a composition

const FULL = [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1, 0, -1, -1, 0, 1];
const ortho = (width, height) => [2 / width, 0, 0, 0, 0, 2 / height, 0, 0, 0, 0, 0, 0, -1, -1, 0, 1];

export const isActive = (layer, time) => time >= layer.start + layer.in - 1e-6 && time < layer.start + layer.out - 1e-6;

/** The layers that are drawn at a moment, from the bottom to the top. A layer that serves as a matte is not drawn itself. */
export function drawnLayers(composition, time) {
    const solo = composition.layers.some(layer => layer.solo), mattes = new Set(composition.layers.filter(layer => layer.matte && layer.matte !== 'none').map(layer => layer.matteLayerId));
    const drawn = composition.layers.filter(layer => layer.visible && isActive(layer, time) && (!solo || layer.solo) && !mattes.has(layer.id)
        && !['audio', 'music', 'sound', 'null', 'camera'].includes(layer.kind)).reverse();
    // Neighbours in the space of the camera are drawn from the far one to the near one.
    for (let from = 0; from < drawn.length; from++) {
        if (!drawn[from].threeD) continue;
        let to = from;
        while (to + 1 < drawn.length && drawn[to + 1].threeD) to++;
        if (to > from) {
            const view = projection(composition, true, time), depth = new Map(drawn.slice(from, to + 1).map(layer => { const m = multiply(view, worldMatrix(composition, layer, time)); return [layer, m[15]]; }));
            drawn.splice(from, to - from + 1, ...drawn.slice(from, to + 1).sort((a, b) => depth.get(b) - depth.get(a)));
        }
        from = to;
    }
    return drawn;
}

export function localMatrix(layer, time) {
    const at = time - layer.start, position = valueOf(layer, 'transform.position', at), scale = valueOf(layer, 'transform.scale', at), anchor = valueOf(layer, 'transform.anchor', at);
    let matrix = translation(position[0], position[1], layer.threeD ? valueOf(layer, 'transform.z', at) : 0);
    if (layer.threeD) matrix = multiply(multiply(matrix, rotationY(valueOf(layer, 'transform.rotationY', at))), rotationX(valueOf(layer, 'transform.rotationX', at)));
    matrix = multiply(matrix, rotationZ(valueOf(layer, 'transform.rotation', at)));
    matrix = multiply(matrix, scaling(scale[0] / 100, scale[1] / 100));
    return anchor[0] || anchor[1] ? multiply(matrix, translation(-anchor[0], -anchor[1])) : matrix;
}

export function parentMatrix(composition, layer, time) {
    let matrix = identity(), parent = composition.byId.get(layer.parentId);
    for (let steps = 0; parent && steps < 64; steps++) { matrix = multiply(localMatrix(parent, time), matrix); parent = composition.byId.get(parent.parentId); }
    return matrix;
}

export const worldMatrix = (composition, layer, time) => layer.parentId ? multiply(parentMatrix(composition, layer, time), localMatrix(layer, time)) : localMatrix(layer, time);

/** The matrix from the pixels of the composition to the clip space. The plane z = 0 is seen in its own size when the camera stands in its place. */
export function projection(composition, threeD, time) {
    const { width, height } = composition;
    if (!threeD) return ortho(width, height);
    const camera = composition.layers.find(layer => layer.kind === 'camera' && layer.visible && isActive(layer, time)), at = camera ? time - camera.start : 0, get = key => valueOf(camera, key, at);
    const distance = height / 2 / Math.tan((camera ? get('camera.perspective') : 40) * Math.PI / 360), zoom = camera ? get('camera.zoom') / 100 : 1;
    let view = identity();
    if (camera) {
        const [x, y] = get('transform.position');
        const turn = multiply(rotationZ(-get('transform.rotation')), multiply(rotationX(-get('transform.rotationX')), rotationY(-get('transform.rotationY'))));
        view = multiply(translation(0, 0, -distance), multiply(turn, translation(-x, -y, distance - get('transform.z'))));
    } else view = translation(-width / 2, -height / 2, 0);
    const k = 1 / distance, lens = [2 / width * zoom, 0, 0, 0, 0, 2 / height * zoom, 0, 0, 0, 0, 0, k, 0, 0, 0, 1];
    return multiply(lens, view);
}

/** How many pixels a raster of a layer needs for a pixel of the layer; in steps, so that a growing layer is not drawn anew every frame. */
function rasterScale(matrix, scale, kind) {
    const size = Math.max(Math.hypot(matrix[0], matrix[1], matrix[2]), Math.hypot(matrix[4], matrix[5], matrix[6])) * scale;
    if (kind === 'solid' || kind === 'composition' || kind === 'image' || kind === 'video') return Math.min(1, Math.max(.05, scale * Math.min(1, Math.ceil(size / scale * 4) / 4)));
    const steps = [.1, .25, .5, .75, 1, 1.5, 2, 3, 4];
    return steps.find(step => step >= size - .02) ?? 4;
}

/** The corners of a rectangle of a layer in the pixels of the composition. */
export function cornersOf(composition, layer, time, [x, y, width, height]) {
    const matrix = multiply(projection(composition, layer.threeD, time), worldMatrix(composition, layer, time));
    return [[x, y], [x + width, y], [x + width, y + height], [x, y + height]].map(([px, py]) => pointOf(composition, matrix, px, py));
}

export function pointOf(composition, matrix, x, y) {
    const [cx, cy] = transformPoint(matrix, x, y);
    return [(cx + 1) / 2 * composition.width, (cy + 1) / 2 * composition.height];
}
