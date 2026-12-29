// The engine of the editor. The .NET side owns the project and sends what changed; the engine draws, plays, measures and exports.
import { setCatalog } from './evaluate.js';
import { Compositor, drawnLayers, isActive, cornersOf } from './compositor.js';
import { Media, RATE } from './media.js';
import { Player, analyse, collect, soundPreview } from './audio.js';
import { Timeline, timecode } from './timeline.js';
import { Viewer } from './viewer.js';
import { Meters } from './meters.js';
import { activeVideos, exportComposition, exportFormats } from './exporter.js';
import { pack, unpack } from './zip.js';
import * as storage from './storage.js';
import './theme.js';

const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), value => ALPHABET[value % ALPHABET.length]).join('');
const PACKAGE = 'application/x-workflow-studio';
const ACCEPT = 'image/*,video/*,audio/*,.glb,.ttf,.otf,.woff,.woff2,.mov,.mkv,.m4a';
const EDITABLE = 'input, textarea, select, [contenteditable="true"]';

class Engine {
    #dotnet; #project = { name: '', compositions: new Map(), assets: new Map() }; #composition = null; #time = 0; #isDirty = true; #loop = 0; #compositor = null; #offline = null;
    #viewer = null; #timeline = null; #meters = null; #isLooping = true; #quality = 'auto'; #keys = new Set(); #export = null; #abort = new AbortController(); #slow = 0; #wasPlaying = false; #hidden = null;

    constructor(dotnet, catalog) {
        this.#dotnet = dotnet;
        setCatalog(catalog);
        this.media = new Media(() => this.invalidate());
        this.player = new Player(this.media);
        const listen = (target, name, handler, options) => target.addEventListener(name, handler, { signal: this.#abort.signal, ...options });
        listen(window, 'keydown', event => this.#key(event), { capture: true });
        listen(window, 'keyup', event => { if (event.code === 'Space' && this.#viewer?.isPanning) { this.#viewer.isPanning = false; event.preventDefault(); } });
        listen(window, 'dragover', event => { if (event.dataTransfer?.types.includes('Files')) { event.preventDefault(); document.body.classList.add('is-dropping'); } });
        listen(window, 'dragleave', event => { if (!event.relatedTarget) document.body.classList.remove('is-dropping'); });
        listen(window, 'drop', event => { document.body.classList.remove('is-dropping'); if (event.dataTransfer?.files.length) { event.preventDefault(); this.importFiles([...event.dataTransfer.files]); } });
        listen(window, 'ws-theme', () => { this.#timeline?.apply(); this.#meters?.draw([0, 0]); });
        listen(document, 'visibilitychange', () => { if (document.hidden) this.#send('LeavingPage'); });
        document.fonts.addEventListener?.('loadingdone', () => { this.media.fontVersion++; this.media.redrawModels(); this.invalidate(); }, { signal: this.#abort.signal });
        this.#loop = requestAnimationFrame(() => this.#tick());
    }

    dispose() {
        this.#abort.abort(); cancelAnimationFrame(this.#loop); this.player.stop();
        this.#viewer?.dispose(); this.#timeline?.dispose(); this.#meters?.dispose(); this.#compositor?.dispose(); this.#offline?.dispose();
        this.#dotnet = null;
    }

    #send(name, ...values) { return this.#dotnet?.invokeMethodAsync(name, ...values).catch(error => console.error(`${name}:`, error)); }

    // ───────── Project

    /** Takes what changed in the project (ProjectPatch). */
    patch(json) {
        const patch = JSON.parse(json), project = this.#project;
        project.name = patch.name; project.mainCompositionId = patch.mainCompositionId;
        if (patch.assets) { project.assets = new Map(patch.assets.map(asset => [asset.id, asset])); this.media.use(patch.assets); }
        for (const { head, order, layers } of patch.compositions) {
            const known = project.compositions.get(head.id)?.byId ?? new Map(), changed = new Map(layers.map(layer => [layer.id, layer])), byId = new Map(order.map(id => [id, changed.get(id) ?? known.get(id)]));
            project.compositions.set(head.id, { ...head, byId, layers: [...byId.values()] });
        }
        const kept = new Set(patch.order);
        for (const id of project.compositions.keys()) if (!kept.has(id)) project.compositions.delete(id);
        const before = this.#composition;
        this.#composition = project.compositions.get(before?.id) ?? null;
        if (this.#composition && patch.compositions.some(({ head }) => head.id === before.id)) {
            if (before.duration !== this.#composition.duration) this.#timeline?.fit(); else this.#timeline?.apply();
            if (before.width !== this.#composition.width || before.height !== this.#composition.height) this.#viewer?.layout();
        }
        if (this.player.isPlaying) this.#restart();
        this.invalidate();
    }

    open(compositionId, time) {
        this.pause();
        this.#composition = this.#project.compositions.get(compositionId) ?? null;
        this.#time = time; this.#hidden = null;
        this.#viewer?.setZoom(0); this.#timeline?.fit();
        this.invalidate(); this.#showTime();
    }

    invalidate() { this.#isDirty = true; this.#viewer?.invalidate(); }

    // ───────── Panels

    attachViewer(stage, canvas, overlay) {
        this.#viewer?.dispose(); this.#compositor?.dispose();
        this.#compositor = new Compositor(canvas, this.media, { onRestored: () => this.invalidate() });
        this.#viewer = new Viewer(stage, canvas, overlay, {
            composition: () => this.#composition, project: () => this.#project, time: () => this.#time,
            bounds: layer => this.#compositor.boundsOf(this.#project, this.#composition, layer, this.#time),
            changed: change => this.#send('ViewerChanged', change.title, change.values, change.isFinal),
            select: (ids, isAdding) => this.#send('ViewerSelected', ids, isAdding), created: (tool, data) => this.#send('ViewerCreated', tool, data),
            edit: id => this.#send('ViewerEditing', id), zoomed: (scale, isFit) => this.#send('ViewerZoomed', scale, isFit),
        });
        this.#viewer.layout();
        this.invalidate();
    }
    detachViewer() { this.#viewer?.dispose(); this.#compositor?.dispose(); this.#viewer = this.#compositor = null; }

    attachTimeline(root) {
        this.#timeline?.dispose();
        this.#timeline = new Timeline(root, {
            composition: () => this.#composition, time: () => this.#time, seek: (time, isFinal) => this.seek(time, isFinal), send: (name, ...values) => this.#send(name, ...values),
            wave: async layer => (await collect(this.#project, this.media, { layers: [{ ...layer, audible: true, solo: false }] }))[0]?.buffer,
        });
        this.#showTime();
    }
    detachTimeline() { this.#timeline?.dispose(); this.#timeline = null; }
    attachMeters(canvas) { this.#meters?.dispose(); this.#meters = new Meters(canvas); }
    detachMeters() { this.#meters?.dispose(); this.#meters = null; }

    fitTimeline() { this.#timeline?.fit(); }
    zoomTimeline(factor) { if (this.#timeline) this.#timeline.zoomTo(this.#timeline.pixels * factor); }
    setZoom(value) { this.#viewer?.setZoom(value); }
    setTool(tool) { if (this.#viewer) { if (this.#viewer.isDrawing) this.#viewer.finishPen(); this.#viewer.tool = tool; this.#viewer.draw(); } }
    setSelection(ids) { if (this.#viewer) { this.#viewer.selection = ids; this.#viewer.draw(); } }
    setView(options) { if (this.#viewer) { Object.assign(this.#viewer.options, options); this.#viewer.draw(); } }
    setQuality(quality) { this.#quality = quality; this.#slow = 0; this.invalidate(); }
    /** Hides a layer while its text is edited over the frame. */
    hideLayer(id) { this.#hidden = id; if (this.#viewer) { this.#viewer.hidden = id; this.#viewer.draw(); } this.invalidate(); }

    /** The place of a layer on the stage for an editor over it: { left, top, width, height, scale }. */
    placeOf(layerId) {
        const layer = this.#composition?.byId.get(layerId), box = layer && this.#compositor?.boundsOf(this.#project, this.#composition, layer, this.#time);
        if (!box) return null;
        const points = cornersOf(this.#composition, layer, this.#time, box), xs = points.map(point => point[0]), ys = points.map(point => point[1]), { left, top, scale } = this.#viewer;
        return { left: left + Math.min(...xs) * scale, top: top + Math.min(...ys) * scale, width: (Math.max(...xs) - Math.min(...xs)) * scale, height: (Math.max(...ys) - Math.min(...ys)) * scale, scale };
    }

    // ───────── Playback

    get #range() { const { duration, workStart = 0, workEnd = 0 } = this.#composition; return [workStart, workEnd > workStart ? Math.min(workEnd, duration) : duration]; }

    seek(time, isFinal = true) {
        if (!this.#composition) return;
        const { frameRate, duration } = this.#composition, wasPlaying = this.player.isPlaying;
        this.#time = Math.min(Math.max(0, Math.round(time * frameRate) / frameRate), Math.max(0, duration - 1 / frameRate));
        if (wasPlaying) { if (isFinal) this.#restart(); } else if (!isFinal) this.player.scrub(this.#project, this.#composition, this.#time);
        this.invalidate(); this.#showTime();
        if (isFinal || performance.now() - (this.told ?? 0) > 60) { this.told = performance.now(); this.#send('TimeChanged', this.#time); }
    }

    async play() {
        if (!this.#composition || this.player.isPlaying) return;
        const [from, to] = this.#range;
        if (this.#time < from || this.#time >= to - 1.5 / this.#composition.frameRate) this.#time = from;
        if (await this.player.play(this.#project, this.#composition, this.#time, to)) this.#send('PlayingChanged', true);
    }

    pause() {
        if (!this.player.isPlaying) return;
        this.player.stop();
        this.media.syncVideos([], false);
        if (this.#composition) this.#time = Math.min(this.#composition.duration - 1 / this.#composition.frameRate, Math.round(this.#time * this.#composition.frameRate) / this.#composition.frameRate);
        this.invalidate(); this.#showTime();
        this.#send('PlayingChanged', false); this.#send('TimeChanged', this.#time);
    }

    toggle() { this.player.isPlaying ? this.pause() : this.play(); }
    setLooping(value) { this.#isLooping = value; }
    setVolume(value) { this.player.setVolume(value); }
    preview(kind, value) { return soundPreview(kind, value); }

    // A change while it plays: the sound starts again from the same moment, but not at every step of a drag.
    #restart() {
        clearTimeout(this.restarting);
        this.restarting = setTimeout(() => { if (this.player.isPlaying) this.player.play(this.#project, this.#composition, this.#time, this.#range[1]); }, 160);
    }

    #tick() {
        this.#loop = requestAnimationFrame(() => this.#tick());
        const composition = this.#composition, { isPlaying } = this.player;
        if (isPlaying && composition) {
            const [from, to] = this.#range, time = this.player.time;
            if (time >= to) {
                if (!this.#isLooping) { this.#time = to; this.pause(); }
                else if (!this.isTurning) { this.isTurning = true; this.#time = from; this.player.play(this.#project, composition, from, to).finally(() => { this.isTurning = false; }); }
            } else if (!this.isTurning) this.#time = time;
            this.#showTime(); this.#timeline?.follow(); this.#isDirty = true;
        }
        if (this.#viewer) this.#viewer.isPlaying = isPlaying;
        if (this.#meters && (isPlaying || !this.#meters.isQuiet)) this.#meters.draw(this.player.levels());
        if (!this.#isDirty || !composition || !this.#compositor || !this.#viewer) return;
        this.#isDirty = false;
        const frame = Math.min(composition.duration - 1e-4, Math.floor(this.#time * composition.frameRate + 1e-4) / composition.frameRate), started = performance.now();
        this.media.syncVideos(isPlaying ? activeVideos(this.#project, composition, this.#time) : [], isPlaying);
        try { this.#compositor.render(this.#project, composition, frame, { scale: this.#scale(), motionBlur: !isPlaying || this.#slow < 3, hidden: this.#hidden }); this.failed = null; }
        catch (error) { if (this.failed !== error.message) { this.failed = error.message; console.error(error); this.#send('EngineFailed', error.message); } }
        if (isPlaying) this.#measure(performance.now() - started, composition); else if (this.#wasPlaying) this.#slow = 0;
        this.#wasPlaying = isPlaying;
        this.#viewer.draw();
    }

    // The picture needs no more pixels than the screen shows; a slow device gets fewer while it plays.
    #scale() {
        const fixed = { full: 1, half: .5, third: 1 / 3, quarter: .25 }[this.#quality];
        if (fixed) return fixed;
        const shown = this.#viewer.scale * (devicePixelRatio || 1), steps = [.25, 1 / 3, .5, .75, 1], index = steps.findIndex(step => step >= shown - .02);
        return steps[Math.max(0, (index < 0 ? 4 : index) - (this.player.isPlaying ? Math.min(3, this.#slow) : 0))];
    }
    #measure(milliseconds, composition) { this.cost = (this.cost ?? 0) * .9 + milliseconds * .1; if (this.cost > 900 / composition.frameRate && this.#slow < 3) { this.#slow++; this.cost = 0; } }

    #showTime() {
        if (!this.#composition) return;
        const text = timecode(this.#time, this.#composition.frameRate);
        for (const element of document.querySelectorAll('[data-timecode]')) if (element.textContent !== text) element.textContent = text;
        this.#timeline?.showTime();
    }

    // ───────── Keyboard

    /** The combinations the .NET side answers, such as `Ctrl+Z`. */
    setShortcuts(keys) { this.#keys = new Set(keys); }

    #key(event) {
        if (event.isComposing || document.querySelector('.ant-modal-wrap:not([style*="display: none"]), .menu-bar.is-open')) return;
        const typing = event.target.closest?.(EDITABLE), isCommand = event.ctrlKey || event.metaKey;
        const name = event.code.replace(/^Key|^Digit/, ''), combination = [isCommand && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift', name].filter(Boolean).join('+');
        if (typing && !(isCommand && ['S', 'Z', 'Y'].includes(name) && !typing.matches('input, textarea, [contenteditable]'))) return;
        if (this.#viewer?.isDrawing && ['Enter', 'Escape'].includes(name)) { this.#viewer.finishPen(); event.preventDefault(); return; }
        if (!this.#keys.has(combination)) return;
        event.preventDefault(); event.stopPropagation();
        if (event.target.closest?.('button, [role="menuitem"], [role="tab"]') && name === 'Space') event.target.blur();
        this.#send('ShortcutTyped', combination);
    }

    // ───────── Files

    async pickFiles() {
        const files = await chooseFiles(ACCEPT, true);
        return files.length ? this.importFiles(files) : 0;
    }

    async importFiles(files) {
        const isPackage = files.length === 1 && /\.wfs$/i.test(files[0].name);
        if (isPackage) { await this.#openPackage(files[0]); return 1; }
        const cues = files.filter(file => /\.(srt|vtt)$/i.test(file.name)), rest = files.filter(file => !cues.includes(file)), assets = [], failed = [];
        for (const file of cues) await this.#send('CaptionsImported', file.name, await file.text());
        if (rest.length) this.#send('ImportStarted', rest.length);
        for (const file of rest) { try { assets.push(await this.media.import(newId(), file)); } catch (error) { console.warn(file.name, error); failed.push(file.name); } }
        if (rest.length) await this.#send('FilesImported', assets, failed);
        if (assets.length) storage.persist();
        return assets.length;
    }

    async pickCaptions() { const [file] = await chooseFiles('.srt,.vtt', false); return file ? file.text() : null; }
    async pickPackage() { const [file] = await chooseFiles('.wfs,.json', false); if (file) await this.#openPackage(file); }

    async #openPackage(file) {
        try {
            if (/\.json$/i.test(file.name)) { await this.#send('PackageOpened', await file.text()); return; }
            const files = await unpack(file), json = await files.get('project.json')?.text();
            if (!json) throw new Error('notPackage');
            for (const asset of JSON.parse(json).assets ?? []) { const blob = files.get('assets/' + asset.id); if (blob) await storage.putAsset(asset.id, new Blob([blob], { type: asset.contentType })); }
            await this.#send('PackageOpened', json);
        } catch (error) { await this.#send('PackageFailed', error.message); }
    }

    async savePackage(name, json) {
        const files = [{ name: 'project.json', blob: new Blob([json], { type: 'application/json' }) }];
        for (const asset of JSON.parse(json).assets ?? []) { const blob = await storage.getAsset(asset.id); if (blob) files.push({ name: 'assets/' + asset.id, blob }); }
        await this.#download(await pack(files, PACKAGE), name + '.wfs');
    }

    saveText(name, text) { return this.#download(new Blob([text], { type: 'text/plain;charset=utf-8' }), name); }

    async #download(blob, name) {
        // In the application for Windows and Android the .NET side writes the file; a browser downloads it.
        if (window.workflowHost?.saves) {
            const part = 4 * 1024 * 1024, id = newId();
            for (let at = 0; at < blob.size || at === 0; at += part) await this.#send('FilePart', id, name, blob.type, await toBase64(blob.slice(at, at + part)), at + part >= blob.size);
            return;
        }
        const link = document.createElement('a'), url = URL.createObjectURL(blob);
        link.href = url; link.download = name; link.click();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
    }

    saveProject(id, name, json, thumbnail) { return storage.saveProject({ id, name, json, thumbnail, updated: Date.now() }); }
    async loadProject(id) { return (await storage.loadProject(id))?.json ?? null; }
    listProjects() { return storage.listProjects(); }
    deleteProject(id) { return storage.deleteProject(id); }

    /** A small picture of a file for the Project panel. */
    async assetThumbnail(id, isVideo) {
        const blob = await storage.getAsset(id);
        if (!blob) return null;
        const url = URL.createObjectURL(blob), side = 96;
        try {
            const source = document.createElement(isVideo ? 'video' : 'img');
            if (!isVideo) { source.src = url; await source.decode(); }
            else { Object.assign(source, { muted: true, preload: 'auto', src: url }); await new Promise((resolve, reject) => { source.onloadeddata = resolve; source.onerror = reject; }); source.currentTime = Math.min(1, source.duration / 3); await new Promise(resolve => { source.onseeked = resolve; setTimeout(resolve, 1500); }); }
            const canvas = document.createElement('canvas'), width = source.videoWidth || source.naturalWidth || side, height = source.videoHeight || source.naturalHeight || side, k = side / Math.max(width, height); canvas.width = Math.max(1, Math.round(width * k)); canvas.height = Math.max(1, Math.round(height * k));
            canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
            return canvas.toDataURL('image/webp', .8);
        } catch { return null; } finally { URL.revokeObjectURL(url); }
    }

    // ───────── Pictures, measures, analysis

    /** Draws a moment of a composition aside; gives a data address. `maximum` is the longest side in pixels. */
    async snapshot(compositionId, time, maximum = 768, type = 'image/jpeg') {
        const composition = this.#project.compositions.get(compositionId);
        if (!composition) return null;
        const compositor = this.#offline ??= new Compositor(document.createElement('canvas'), this.media, { float: false });
        const scale = Math.min(1, maximum / Math.max(composition.width, composition.height)), options = { scale, transparent: false, motionBlur: true };
        await this.media.ready(this.#project);
        const videos = activeVideos(this.#project, composition, time);
        if (videos.length) { await this.media.prepareFrames(videos); options.exact = true; }
        compositor.render(this.#project, composition, Math.min(time, composition.duration - 1e-3), options);
        await this.media.ready(this.#project);
        compositor.render(this.#project, composition, Math.min(time, composition.duration - 1e-3), options);
        if (videos.length && !this.#export) this.media.releaseFrames();
        return compositor.canvas.toDataURL(type, .82);
    }

    async savePicture(time, name) {
        const blob = await exportComposition(this.#project, this.#composition, this.media, { format: 'png', from: time }, () => { }, new AbortController().signal);
        await this.#download(blob, name);
    }

    /** The places of the layers in the frame, each in the middle of its time: LayerBounds. */
    measure(compositionId) {
        const composition = this.#project.compositions.get(compositionId), places = [];
        if (!composition || !this.#compositor) return places;
        for (const layer of composition.layers) {
            const time = Math.min(composition.duration - .01, Math.max(0, layer.start + (layer.in + layer.out) / 2));
            if (!layer.visible || !['text', 'captions', 'shape', 'image', 'video', 'model'].includes(layer.kind) || !isActive(layer, time)) continue;
            const box = this.#compositor.boundsOf(this.#project, composition, layer, time);
            if (!box) continue;
            const corners = cornersOf(composition, layer, time, box), xs = corners.map(corner => corner[0]), ys = corners.map(corner => corner[1]);
            places.push({ layerId: layer.id, left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) });
        }
        return places;
    }

    async analyse(compositionId, layerId) {
        const layer = this.#project.compositions.get(compositionId)?.byId.get(layerId), found = layer ? await analyse(this.media, layer) : { tempo: 0, beats: [], speech: [] };
        return { ...found, speech: found.speech.map(([start, end]) => ({ start, end })) };
    }

    // ───────── Export

    formats() { return exportFormats(); }

    async export(compositionId, options, name) {
        const composition = this.#project.compositions.get(compositionId);
        this.pause();
        this.#export = new AbortController();
        const watch = new Set(), report = (part, speed) => { const step = Math.floor(part * 200); if (!watch.has(step)) { watch.add(step); this.#send('ExportProgress', part, speed); } };
        try {
            const blob = await exportComposition(this.#project, composition, this.media, options, report, this.#export.signal);
            await this.#download(blob, name);
            return { size: blob.size, error: null };
        } catch (error) {
            if (error.name !== 'AbortError') console.error(error);
            return { size: 0, error: error.name === 'AbortError' ? 'cancelled' : error.message };
        } finally { this.#export = null; this.invalidate(); }
    }

    cancelExport() { this.#export?.abort(); }

    // ───────── Tests

    checkShaders() { return this.#compositor?.checkShaders() ?? {}; }
    get state() { return { time: this.#time, isPlaying: this.player.isPlaying, composition: this.#composition?.id, layers: this.#composition ? drawnLayers(this.#composition, this.#time).length : 0, cost: this.cost, rate: RATE }; }
}

const toBase64 = blob => new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1)); reader.onerror = () => reject(reader.error); reader.readAsDataURL(blob); });

function chooseFiles(accept, multiple) {
    return new Promise(resolve => {
        const input = document.createElement('input');
        Object.assign(input, { type: 'file', accept, multiple });
        input.onchange = () => resolve([...input.files]);
        input.oncancel = () => resolve([]);
        input.click();
    });
}

export function create(dotnet, catalog) {
    const engine = new Engine(dotnet, JSON.parse(catalog));
    // Only for looking inside from the developer tools and the tests.
    window.workflowEngine = engine;
    return engine;
}
