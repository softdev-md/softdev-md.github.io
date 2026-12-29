// The content of the imported files: pictures, videos, sounds, fonts and models, ready for the compositor and the mixer.
import { getAsset, putAsset } from './storage.js';
import { ModelRenderer } from './model3d.js';
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from '../lib/mediabunny/mediabunny.min.js';

const KINDS = [[/^image\//, 'image'], [/^video\//, 'video'], [/^audio\//, 'audio'], [/^font\/|font-(sfnt|ttf|otf|woff)/, 'font'], [/^model\//, 'model']];
const EXTENSIONS = { glb: ['model', 'model/gltf-binary'], ttf: ['font', 'font/ttf'], otf: ['font', 'font/otf'], woff: ['font', 'font/woff'], woff2: ['font', 'font/woff2'], mov: ['video', 'video/quicktime'], mkv: ['video', 'video/x-matroska'], m4a: ['audio', 'audio/mp4'], wav: ['audio', 'audio/wav'] };

export const RATE = 48000;

function kindOf(file) {
    const known = EXTENSIONS[file.name.split('.').pop().toLowerCase()];
    if (known) return known;
    const found = KINDS.find(([pattern]) => pattern.test(file.type));
    return found ? [found[1], file.type] : null;
}

const event = (target, name, milliseconds = 15000) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => done(reject, new Error('timeout')), milliseconds), done = (action, value) => { clearTimeout(timer); target.removeEventListener(name, good); target.removeEventListener('error', bad); action(value); };
    const good = () => done(resolve), bad = () => done(reject, new Error('unreadable'));
    target.addEventListener(name, good); target.addEventListener('error', bad);
});

export class Media {
    #images = new Map(); #urls = new Map(); #players = new Map(); #buffers = new Map(); #frames = new Map(); #sinks = new Map(); #fonts = new Map(); #loading = new Map();
    #models = new ModelRenderer();
    assets = new Map();
    fontVersion = 0;

    /** @param onReady called when a file that was still loading can be drawn */
    constructor(onReady) { this.onReady = onReady; }

    // ───────── Import

    /** Takes a file of the user: stores it and reads what the project has to know of it. */
    async import(id, file) {
        const [kind, contentType] = kindOf(file) ?? [];
        if (!kind) throw new Error('unsupported');
        const blob = file.type === contentType ? file : new Blob([file], { type: contentType }), asset = { id, name: file.name, kind, contentType, size: file.size, width: 0, height: 0, duration: 0, hasAudio: false };
        if (kind === 'image') { const bitmap = await this.#decode(blob); asset.width = bitmap.width; asset.height = bitmap.height; this.#images.set(id, { source: bitmap, width: bitmap.width, height: bitmap.height, version: 1 }); }
        else if (kind === 'video') {
            const video = await this.#openVideo(id, blob);
            Object.assign(asset, { width: video.videoWidth, height: video.videoHeight, duration: video.duration });
            asset.hasAudio = !!await this.#decodeSound(id, blob).catch(() => null);
        } else if (kind === 'audio') { const sound = await this.#decodeSound(id, blob); asset.duration = sound.duration; asset.hasAudio = true; }
        else if (kind === 'model') await this.#models.load(id, await blob.arrayBuffer());
        else await this.#addFont(asset, blob);
        await putAsset(id, blob);
        this.assets.set(id, asset);
        return asset;
    }

    /** Learns the files of an opened project. */
    use(assets) {
        this.assets = new Map(assets.map(asset => [asset.id, asset]));
        for (const asset of assets) if (asset.kind === 'font') this.#load(asset.id, blob => this.#addFont(asset, blob));
    }

    async #decode(blob) {
        if (blob.type !== 'image/svg+xml') return createImageBitmap(blob, { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'default' });
        const image = new Image(), url = URL.createObjectURL(blob);
        try {
            image.src = url; await image.decode();
            const canvas = document.createElement('canvas'), k = Math.max(1, 1024 / Math.max(image.naturalWidth || 1024, image.naturalHeight || 1024));
            canvas.width = Math.round((image.naturalWidth || 1024) * k); canvas.height = Math.round((image.naturalHeight || 1024) * k);
            canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
            return await createImageBitmap(canvas, { premultiplyAlpha: 'premultiply' });
        } finally { URL.revokeObjectURL(url); }
    }

    /** Loads the content of a file once; afterwards the frame is drawn again. */
    #load(id, use) {
        if (this.#loading.has(id)) return this.#loading.get(id);
        const loading = (async () => {
            const blob = await getAsset(id);
            if (!blob) throw new Error('missing');
            await use(blob);
            this.onReady?.();
        })();
        this.#loading.set(id, loading);
        loading.catch(error => console.warn(`The file ${id} cannot be read:`, error.message));
        return loading;
    }

    async #addFont(asset, blob) {
        if (this.#fonts.has(asset.id)) return;
        const face = new FontFace(fontFamily(asset.name), await blob.arrayBuffer(), { weight: '100 900' });
        document.fonts.add(await face.load());
        this.#fonts.set(asset.id, face);
        this.fontVersion++;
    }

    // ───────── Pictures

    image(id) {
        const known = this.#images.get(id);
        if (known) return known;
        if (id && this.assets.has(id)) this.#load(id, async blob => { const bitmap = await this.#decode(blob); this.#images.set(id, { source: bitmap, width: bitmap.width, height: bitmap.height, version: 1 }); });
        return null;
    }

    model(layer, values, scale, project) {
        if (values['model.kind'] === 'file' && layer.assetId && this.assets.has(layer.assetId)) this.#load(layer.assetId, async blob => this.#models.load(layer.assetId, await blob.arrayBuffer()));
        const screen = values['model.screen'];
        return this.#models.draw(layer, values, scale, screen && project.assets.has(screen) ? this.image(screen) : null);
    }

    // ───────── Videos

    async #openVideo(id, blob) {
        let url = this.#urls.get(id);
        if (!url) { url = URL.createObjectURL(blob); this.#urls.set(id, url); }
        const video = document.createElement('video');
        Object.assign(video, { muted: true, playsInline: true, preload: 'auto', src: url });
        await event(video, 'loadeddata');
        return video;
    }

    /** The picture of a video layer at a time of the layer. */
    video(layer, time, frame) {
        const exact = this.#frames.get(layer.id);
        if (frame.exact) return exact ?? null;
        let player = this.#players.get(layer.id);
        if (!player || player.asset !== layer.assetId) {
            if (!layer.assetId || !this.assets.has(layer.assetId)) return null;
            player = { asset: layer.assetId, version: 0, element: null };
            this.#players.set(layer.id, player);
            const asset = layer.assetId;
            (async () => {
                const blob = this.#urls.has(asset) ? null : await getAsset(asset);
                if (!blob && !this.#urls.has(asset)) return;
                const element = await this.#openVideo(asset, blob);
                player.element = element;
                element.addEventListener('seeked', () => { player.version++; this.onReady?.(); });
                player.version++;
                this.onReady?.();
            })().catch(error => console.warn('The video cannot be opened:', error.message));
        }
        const element = player.element;
        if (!element) return null;
        const wanted = Math.min(Math.max(0, time * layer.speed / 100), Math.max(0, element.duration - .001));
        player.wanted = wanted; player.used = performance.now();
        if (!this.isPlaying && !element.seeking && Math.abs(element.currentTime - wanted) > .012) element.currentTime = wanted;
        if (this.isPlaying) player.version++;
        return element.readyState >= 2 ? { source: element, width: element.videoWidth, height: element.videoHeight, version: player.version } : null;
    }

    /** Keeps the playing videos in step with the clock of the playback. */
    syncVideos(layers, isPlaying) {
        this.isPlaying = isPlaying;
        const active = new Map(layers.map(item => [item.layer.id, item]));
        for (const [id, player] of this.#players) {
            const { element } = player, item = active.get(id);
            if (!element) continue;
            if (!isPlaying || !item) { if (!element.paused) element.pause(); continue; }
            const rate = Math.min(16, Math.max(.0625, item.layer.speed / 100)), wanted = item.time * item.layer.speed / 100, late = element.currentTime - wanted;
            if (element.paused && wanted < element.duration) { element.currentTime = wanted; element.play().catch(() => { }); }
            if (Math.abs(late) > .25 && !element.seeking) element.currentTime = wanted;
            // A small difference is caught up by the speed, which the eye does not notice.
            element.playbackRate = Math.abs(late) > .04 && Math.abs(late) <= .25 ? rate * (late > 0 ? .94 : 1.06) : rate;
        }
    }

    /** Decodes the exact frames of the video layers for the export. */
    async prepareFrames(layers) {
        await Promise.all(layers.map(async ({ layer, time }) => {
            const wanted = Math.max(0, time * layer.speed / 100);
            try {
                let sink = this.#sinks.get(layer.id);
                if (!sink) {
                    const blob = await getAsset(layer.assetId), input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) }), track = await input.getPrimaryVideoTrack();
                    if (!track || !await track.canDecode()) throw new Error('decode');
                    const canvases = new CanvasSink(track, { poolSize: 3, alpha: true });
                    sink = { input, canvases, frames: null, next: null, current: null, first: await track.getFirstTimestamp?.() ?? 0 };
                    this.#sinks.set(layer.id, sink);
                }
                const at = wanted + Math.max(0, sink.first);
                if (!sink.frames || at < sink.position - .001 || at > sink.position + 2) { await sink.frames?.return?.(); sink.frames = sink.canvases.canvases(at); sink.current = (await sink.frames.next()).value ?? sink.current; sink.next = (await sink.frames.next()).value; }
                while (sink.next && sink.next.timestamp <= at + 1e-4) { sink.current = sink.next; sink.next = (await sink.frames.next()).value; }
                sink.position = at;
                if (sink.current) this.#frames.set(layer.id, { source: sink.current.canvas, width: sink.current.canvas.width, height: sink.current.canvas.height, version: 1e6 + sink.current.timestamp });
            } catch {
                // The browser plays some files the decoder cannot open: then the player itself seeks to the frame.
                const { element } = this.#players.get(layer.id) ?? {};
                if (!element) return;
                if (Math.abs(element.currentTime - wanted) > .001) { const seeked = event(element, 'seeked', 4000); element.currentTime = Math.min(wanted, element.duration - .001); await seeked.catch(() => { }); }
                this.#frames.set(layer.id, { source: element, width: element.videoWidth, height: element.videoHeight, version: 2e6 + wanted });
            }
        }));
    }

    releaseFrames() {
        for (const sink of this.#sinks.values()) { sink.frames?.return?.(); sink.input.dispose?.(); }
        this.#sinks.clear(); this.#frames.clear();
    }

    // ───────── Sounds

    async #decodeSound(id, blob) {
        const decoder = new OfflineAudioContext(2, 1, RATE), buffer = await decoder.decodeAudioData(await blob.arrayBuffer());
        this.#buffers.set(id, buffer);
        return buffer;
    }

    /** The decoded sound of a file; null when it has none. */
    async sound(id) {
        if (this.#buffers.has(id)) return this.#buffers.get(id);
        const asset = this.assets.get(id);
        if (!asset?.hasAudio) return null;
        const blob = await getAsset(id);
        if (!blob) return null;
        return this.#buffers.has(id) ? this.#buffers.get(id) : this.#decodeSound(id, blob).catch(() => null);
    }

    blob = id => getAsset(id);

    /** Waits until everything a project needs is loaded; what cannot be loaded is left out. */
    async ready(project) {
        const used = new Set([...project.compositions.values()].flatMap(composition => composition.layers.flatMap(layer => [layer.assetId, layer.properties?.['model.screen']?.value]))).values();
        const waiting = [document.fonts.ready];
        for (const id of used) {
            const asset = this.assets.get(id);
            if (asset?.kind === 'image') { this.image(id); waiting.push(this.#loading.get(id)); }
            if (asset?.kind === 'model') waiting.push(this.#load(id, async blob => this.#models.load(id, await blob.arrayBuffer())));
        }
        await Promise.allSettled(waiting);
    }

    redrawModels() { this.#models.reset(); }
}

export const fontFamily = name => name.replace(/\.[^.]+$/, '').replace(/["\\]/g, '');
