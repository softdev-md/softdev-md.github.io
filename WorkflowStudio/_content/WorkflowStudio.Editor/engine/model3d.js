// 3D models: procedural products and GLB files, drawn by three.js into a canvas the compositor takes as a texture.
import * as THREE from '../lib/three/three.bundle.min.js';

const RADIANS = Math.PI / 180, VIEW = 26, DISTANCE = 9, UNIT = 2.35;

const material = (color, metalness, roughness, extra) => new THREE.MeshPhysicalMaterial({ color, metalness, roughness, side: THREE.DoubleSide, ...extra });
const lathe = points => new THREE.LatheGeometry(points.map(([radius, y]) => new THREE.Vector2(radius, y)), 96);
const mesh = (geometry, surface, x = 0, y = 0, z = 0) => { const item = new THREE.Mesh(geometry, surface); item.position.set(x, y, z); return item; };

/** A band of a changing width along a curve: the headband of the headphones. */
function sweep(path, wide, thick, segments = 90, sides = 20) {
    const positions = [], indices = [], points = Array.from({ length: segments + 1 }, (_, i) => path(i / segments));
    points.forEach((point, i) => {
        const a = points[Math.max(0, i - 1)], b = points[Math.min(segments, i + 1)], tx = b.x - a.x, ty = b.y - a.y, length = Math.hypot(tx, ty), nx = -ty / length, ny = tx / length;
        for (let j = 0; j < sides; j++) {
            const angle = j / sides * Math.PI * 2, c = Math.cos(angle), s = Math.sin(angle), u = Math.sign(c) * Math.abs(c) ** .5 * wide(i / segments), v = Math.sign(s) * Math.abs(s) ** .8 * thick(i / segments);
            positions.push(point.x + nx * v, point.y + ny * v, u);
        }
    });
    for (let i = 0; i < segments; i++) for (let j = 0; j < sides; j++) { const a = i * sides + j, b = i * sides + (j + 1) % sides; indices.push(a, a + sides, b, b, a + sides, b + sides); }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
}

function roundedPlane(width, height, radius) {
    const shape = new THREE.Shape(), x = -width / 2, y = -height / 2;
    shape.moveTo(x + radius, y); shape.lineTo(x + width - radius, y); shape.absarc(x + width - radius, y + radius, radius, -Math.PI / 2, 0);
    shape.lineTo(x + width, y + height - radius); shape.absarc(x + width - radius, y + height - radius, radius, 0, Math.PI / 2);
    shape.lineTo(x + radius, y + height); shape.absarc(x + radius, y + height - radius, radius, Math.PI / 2, Math.PI);
    shape.lineTo(x, y + radius); shape.absarc(x + radius, y + radius, radius, Math.PI, Math.PI * 1.5);
    const geometry = new THREE.ShapeGeometry(shape, 16), { position, uv } = geometry.attributes;
    for (let i = 0; i < position.count; i++) uv.setXY(i, (position.getX(i) - x) / width, (position.getY(i) - y) / height);
    return geometry;
}

function label(v, ratio, kind, picture) {
    const canvas = document.createElement('canvas'), width = canvas.width = 1024, height = canvas.height = Math.round(1024 / ratio), c = canvas.getContext('2d'), text = v['model.label'] || 'WORKFLOW';
    if (picture) { const k = Math.max(width / picture.width, height / picture.height); c.drawImage(picture.source, (width - picture.width * k) / 2, (height - picture.height * k) / 2, picture.width * k, picture.height * k); }
    else if (kind === 'phone') {
        c.fillStyle = '#0d0d12'; c.fillRect(0, 0, width, height);
        const g = c.createLinearGradient(0, 0, width, height * .5); g.addColorStop(0, v['model.accent']); g.addColorStop(1, '#6c66f2'); c.fillStyle = g; c.beginPath(); c.roundRect(64, 230, width - 128, height * .34, 64); c.fill();
        c.fillStyle = '#fff'; c.font = '800 92px Inter, sans-serif'; c.fillText(text, 122, 390, width - 250);
        for (let i = 0; i < 4; i++) { const y = height * .34 + 290 + i * 250; c.fillStyle = '#1d1d26'; c.beginPath(); c.roundRect(64, y, width - 128, 214, 48); c.fill(); c.fillStyle = ['#2bd4d0', '#f58a3c', '#f58be4', '#8ee05c'][i]; c.beginPath(); c.roundRect(104, y + 40, 134, 134, 38); c.fill(); c.fillStyle = '#4a4a58'; c.beginPath(); c.roundRect(280, y + 56, 440, 38, 19); c.fill(); c.beginPath(); c.roundRect(280, y + 120, 280, 30, 15); c.fill(); }
    } else {
        c.fillStyle = kind === 'bottle' ? '#f4f1ea' : v['model.color']; c.fillRect(0, 0, width, height); c.fillStyle = v['model.accent']; c.fillRect(0, height * .72, width, height * .05);
        c.fillStyle = kind === 'bottle' ? '#111' : '#fff'; c.textAlign = 'center'; c.font = `800 ${width * .11}px Inter, sans-serif`;
        for (const x of kind === 'can' ? [.25, .75] : [.5]) c.fillText(text, width * x, height * .48, width * (kind === 'can' ? .42 : .84));
    }
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8;
    return texture;
}

const BUILDERS = {
    headphones(v) {
        const group = new THREE.Group(), body = material(v['model.color'], .35, .38, { clearcoat: .7, clearcoatRoughness: .25 }), leather = material('#141417', 0, .62, { sheen: .6, sheenRoughness: .5 }), steel = material('#d9dbe0', 1, .2), gold = material(v['model.accent'], 1, .24), dark = material('#0b0b0d', .3, .5);
        const arc = (rx, ry, y0) => k => { const a = Math.PI * (1 - k); return { x: Math.cos(a) * rx, y: y0 + Math.sin(a) * ry }; };
        group.add(mesh(sweep(arc(.86, .92, .12), k => .1 + .07 * Math.sin(k * Math.PI), () => .035), body), mesh(sweep(arc(.8, .85, .14), k => .085 + .06 * Math.sin(k * Math.PI), k => .03 + .025 * Math.sin(k * Math.PI)), leather), mesh(sweep(arc(.905, .965, .12), () => .012, () => .012), gold));
        for (const side of [-1, 1]) {
            const cup = new THREE.Group(); cup.position.set(side * .86, -.42, 0); cup.rotation.z = side * .07; group.add(cup);
            group.add(mesh(new THREE.CylinderGeometry(.03, .03, .42, 20), steel, side * .87, .02), mesh(new THREE.CapsuleGeometry(.055, .08, 6, 18), body, side * .87, .17));
            const yoke = mesh(new THREE.TorusGeometry(.47, .022, 14, 70, Math.PI), steel, 0, .02); yoke.rotation.y = Math.PI / 2; yoke.scale.set(1, 1.1, 1); cup.add(yoke);
            for (const z of [-1, 1]) cup.add(mesh(new THREE.SphereGeometry(.045, 20, 16), gold, 0, .02, z * .47));
            const part = (geometry, surface, x, apart) => { const item = new THREE.Mesh(geometry, surface), holder = new THREE.Group(); item.rotation.z = -side * Math.PI / 2; holder.add(item); holder.scale.set(1, 1.14, 1); holder.userData = { x: side * x, apart: side * apart }; holder.position.x = side * x; cup.add(holder); return item; };
            const cushion = part(new THREE.TorusGeometry(.29, .115, 28, 80), leather, -.17, -.62); cushion.rotation.set(0, Math.PI / 2, 0); cushion.scale.z = 1.05;
            part(lathe([[0, 0], [.3, 0], [.33, .02], [.33, .05], [0, .05]]), dark, -.12, -.3);
            part(lathe([[0, .055], [.12, .07], [.2, .06], [.21, .03], [0, .03]]), gold, -.13, -.44);
            part(lathe([[0, -.06], [.36, -.06], [.42, -.03], [.435, .03], [.42, .09], [.39, .13], [.3, .13]]), body, 0, 0);
            part(lathe([[.33, .11], [.4, .1], [.405, .135], [.375, .155], [.34, .15], [.33, .11]]), gold, .01, .3);
            part(lathe(Array.from({ length: 151 }, (_, i) => { const r = .12 + i / 150 * .22; return [r, .165 - (r - .12) * .16 + Math.sin(i * .9) * .0035]; })), steel, .01, .52);
            part(lathe([[0, .2], [.085, .195], [.105, .18], [.115, .15], [.115, .12]]), body, .01, .78);
            part(lathe([[.1, .188], [.117, .183], [.12, .165], [.113, .15]]), gold, .01, .78);
        }
        group.position.y = -.2;
        const outer = new THREE.Group(); outer.add(group);
        return outer;
    },
    phone(v, picture) {
        const group = new THREE.Group(), body = material(v['model.color'], .85, .28), accent = material(v['model.accent'], 1, .25);
        group.add(mesh(new THREE.RoundedBoxGeometry(1, 2.06, .11, 8, .055), body), mesh(roundedPlane(.985, 2.045, .13), material('#050506', .2, .1, { clearcoat: 1 }), 0, 0, .0555));
        const screen = mesh(roundedPlane(.93, 1.99, .11), new THREE.MeshBasicMaterial({ map: label(v, .93 / 1.99, 'phone', picture), toneMapped: false }), 0, 0, .057); screen.userData.keep = true;
        group.add(screen, mesh(roundedPlane(.25, .066, .033), new THREE.MeshBasicMaterial({ color: '#000' }), 0, .9, .058), mesh(new THREE.RoundedBoxGeometry(.44, .46, .05, 6, .05), body, .23, .73, -.07));
        for (const [x, y] of [[.13, .83], [.33, .83], [.13, .63]]) { const lens = mesh(new THREE.CylinderGeometry(.075, .075, .05, 40), material('#08080a', .4, .08, { clearcoat: 1 }), x, y, -.1); lens.rotation.x = Math.PI / 2; group.add(lens, mesh(new THREE.TorusGeometry(.077, .01, 12, 48), accent, x, y, -.125)); }
        return group;
    },
    bottle(v, picture) {
        const group = new THREE.Group(); group.add(mesh(lathe([[0, -1], [.5, -1], [.56, -.96], [.58, -.9], [.58, .25], [.55, .38], [.42, .48], [.24, .52], [.24, .6]]), material(v['model.color'], .1, .08, { clearcoat: 1 })));
        const cap = mesh(lathe([[0, 1.02], [.23, 1.02], [.26, .99], [.26, .6], [.24, .58]]), material('#101013', .3, .3, { clearcoat: .8 })); cap.userData = { y: 0, up: .5 };
        const ring = mesh(new THREE.TorusGeometry(.255, .02, 14, 80), material(v['model.accent'], 1, .2), 0, .6); ring.rotation.x = Math.PI / 2; ring.userData = { y: .6, up: .25 };
        group.add(cap, ring, mesh(new THREE.CylinderGeometry(.584, .584, .8, 80, 1, true, -1.1, 2.2), new THREE.MeshStandardMaterial({ map: label(v, 1.6, 'bottle', picture), roughness: .55 }), 0, -.36));
        return group;
    },
    can(v, picture) {
        const group = new THREE.Group(), steel = material('#dcdee3', 1, .22);
        group.add(mesh(new THREE.CylinderGeometry(.56, .56, 1.6, 96, 1, true), new THREE.MeshPhysicalMaterial({ map: label(v, 2.2, 'can', picture), metalness: .55, roughness: .28, clearcoat: .6 })),
            mesh(lathe([[.56, .8], [.54, .88], [.47, .95], [.47, .98], [.44, .98], [.43, .92], [0, .92]]), steel), mesh(lathe([[0, -.9], [.4, -.9], [.44, -.95], [.48, -.93], [.56, -.8]]), steel));
        const tab = mesh(new THREE.TorusGeometry(.09, .022, 10, 40), steel, .08, .945); tab.rotation.x = Math.PI / 2; tab.scale.x = 1.4; group.add(tab);
        return group;
    },
    box(v, picture) {
        const group = new THREE.Group(); group.add(mesh(new THREE.RoundedBoxGeometry(1.25, 1.6, .55, 5, .02), material(v['model.color'], 0, .5)), mesh(new THREE.PlaneGeometry(1.22, 1.57), new THREE.MeshStandardMaterial({ map: label(v, 1.22 / 1.57, 'box', picture), roughness: .45 }), 0, 0, .277));
        const side = mesh(new THREE.PlaneGeometry(.52, 1.57), material(v['model.accent'], .1, .45), .627); side.rotation.y = Math.PI / 2; group.add(side);
        return group;
    },
    sphere: v => new THREE.Group().add(mesh(new THREE.SphereGeometry(.95, 96, 64), material(v['model.color'], .9, .16, { clearcoat: 1 }))),
    torus: v => new THREE.Group().add(mesh(new THREE.TorusGeometry(.72, .27, 48, 160), material(v['model.color'], .8, .2, { clearcoat: 1 }))),
    knot: v => new THREE.Group().add(mesh(new THREE.TorusKnotGeometry(.6, .19, 260, 36), material(v['model.color'], .85, .18, { clearcoat: 1 }))),
    gem: v => { const surface = material(v['model.color'], .35, .05, { clearcoat: 1, flatShading: true }); return new THREE.Group().add(mesh(new THREE.IcosahedronGeometry(.95, 0), surface)); },
};

export class ModelRenderer {
    #gl; #camera; #stage; #light = {}; #models = new Map(); #files = new Map(); #states = new Map(); #failed = false;

    #start() {
        if (this.#gl || this.#failed) return !!this.#gl;
        try {
            const gl = this.#gl = new THREE.WebGLRenderer({ alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
            gl.setPixelRatio(1); gl.setClearColor(0, 0); gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 1.05;
            gl.domElement.addEventListener('webglcontextlost', event => { event.preventDefault(); this.#gl = null; this.#models.clear(); this.#states.clear(); });
            const maker = new THREE.PMREMGenerator(gl), room = (lamps, ambient) => {
                const scene = new THREE.Scene(); scene.background = new THREE.Color(ambient);
                for (const [x, y, z, width, height, color, power] of lamps) { const lamp = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide })); lamp.position.set(x, y, z); lamp.lookAt(0, 0, 0); scene.add(lamp); }
                return maker.fromScene(scene, .02).texture;
            };
            this.#light.studio = room([[0, 7, 2, 8, 5, '#fff', 9], [-7, 1, 3, 2.4, 9, '#fff', 11], [7, 2, 2, 2.4, 9, '#fff3dc', 9], [0, 0, 8, 7, 3, '#dfe6ff', 1.6], [0, -6, 0, 12, 12, '#c9c4b8', .5]], '#26272d');
            this.#light.rim = room([[-6, 3, -4, 2, 9, '#ffe2a6', 16], [6, 3, -4, 2, 9, '#fff', 16], [0, 7, -1, 7, 1.6, '#ffd98a', 12], [0, 1, 8, 4, 2, '#fff', .8]], '#050506');
            this.#camera = new THREE.PerspectiveCamera(VIEW, 1, .1, 60); this.#camera.position.set(0, 0, DISTANCE);
            this.#stage = new THREE.Scene();
            return true;
        } catch (error) { console.warn('3D is not available', error); this.#failed = true; return false; }
    }

    async load(assetId, buffer) {
        const { scene } = await new THREE.GLTFLoader().parseAsync(buffer, ''), box = new THREE.Box3().setFromObject(scene), size = box.getSize(new THREE.Vector3()), middle = box.getCenter(new THREE.Vector3());
        const k = 2 / Math.max(size.x, size.y, size.z, 1e-6), group = new THREE.Group();
        scene.position.copy(middle.multiplyScalar(-k)); scene.scale.setScalar(k); group.add(scene);
        this.#files.set(assetId, group);
        this.#states.clear();
    }

    /** Draws a model; the same state is not drawn twice. */
    draw(layer, v, scale, picture) {
        if (!this.#start()) return null;
        const kind = v['model.kind'], look = v['model.look'], size = v['model.size'], frame = size * 1.35, side = Math.max(2, Math.min(4096, Math.ceil(frame * scale)));
        const key = [kind, v['model.color'], v['model.accent'], look, v['model.label'], kind === 'file' ? layer.assetId : '', picture ? v['model.screen'] + picture.version : ''].join('|');
        const state = JSON.stringify([key, side, ...['X', 'Y', 'Z'].map(axis => v['model.rotation' + axis]), v['model.explode']]), known = this.#states.get(layer.id);
        if (known?.state === state) return known;
        let model = this.#models.get(key);
        if (!model) {
            model = kind === 'file' ? this.#files.get(layer.assetId)?.clone(true) : BUILDERS[kind]?.(v, picture);
            if (!model) return null;
            if (look === 'clay' || look === 'wire') { const surface = look === 'clay' ? material('#eceae6', 0, .75) : new THREE.MeshBasicMaterial({ color: v['model.accent'], wireframe: true, transparent: true, opacity: .32 }); model.traverse(item => { if (item.isMesh) item.material = surface; }); }
            if (this.#models.size > 24) this.#models.delete(this.#models.keys().next().value);
            this.#models.set(key, model);
        }
        const gl = this.#gl, apart = v['model.explode'] / 100;
        gl.setSize(side, side, false);
        model.traverse(item => { const data = item.userData; if (data.apart !== undefined) item.position.x = data.x + data.apart * apart; if (data.up !== undefined) item.position.y = data.y + data.up * apart; });
        model.rotation.set(v['model.rotationX'] * RADIANS, v['model.rotationY'] * RADIANS, -v['model.rotationZ'] * RADIANS, 'ZXY');
        this.#stage.clear(); this.#stage.add(model); this.#stage.environment = look === 'rim' ? this.#light.rim : this.#light.studio; this.#stage.environmentIntensity = look === 'rim' ? 1.25 : 1;
        this.#camera.aspect = 1; this.#camera.zoom = size / UNIT / (frame / (2 * Math.tan(VIEW / 2 * RADIANS) * DISTANCE)); this.#camera.updateProjectionMatrix();
        gl.render(this.#stage, this.#camera);
        // The next model draws over the same canvas, so each layer keeps a copy of its own.
        const canvas = known?.canvas ?? document.createElement('canvas'); canvas.width = canvas.height = side; canvas.getContext('2d').drawImage(gl.domElement, 0, 0);
        const drawn = { state, canvas, width: frame, height: frame, version: (known?.version ?? 0) + 1 };
        this.#states.set(layer.id, drawn);
        if (this.#states.size > 40) this.#states.delete(this.#states.keys().next().value);
        return drawn;
    }

    reset() { this.#models.clear(); this.#states.clear(); }
}
