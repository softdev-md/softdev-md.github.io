// The page side of the editor. It keeps a copy of the project for drawing; what the user does goes to .NET, and .NET answers with a patch.
import { Plan } from './plan.js';
import { Graph } from './graph.js';
import { drawChart, redraw as redrawCharts } from './chart.js';
import { load as loadIcons } from './icons.js';
import * as storage from './storage.js';
import { HomeLink } from './home.js';

const KINDS = ['walls', 'openings', 'areas', 'items', 'routes', 'nodes', 'links'];
const EDITABLE = 'input, textarea, select, [contenteditable]';
/** Drawing that only moves water and light takes every second picture: that is enough for the eye. */
const PACE = 30;

export const create = (self, catalog) => new Engine(self, JSON.parse(catalog));

class Engine {
    spaces = new Map(); space = null; selection = new Set(); drafts = new Map(); frame = null; tool = 'select'; placed = null; isRunning = false; speed = 1; dragged = null; isPanning = false;
    view = { grid: true, snap: true, dimensions: true, names: true, devices: true, routes: true, heat: 'none', roof: false };
    /** The devices the real house tells nothing about. */
    unknown = new Set();
    #self; #items; #nodes; #envelopes; #texts = {}; #language = 'ru'; #formats = new Map(); #index = new Map(); #keys = new Set(); #abort = new AbortController(); #waiting = 0; #painted = 0; #scene = null; #loading = null; #projectId = null; #home = null; #tourAsked = null;

    constructor(self, catalog) {
        this.#self = self;
        this.#items = new Map(catalog.items.map(item => [item.type, item]));
        this.#nodes = new Map(catalog.nodes.map(node => [node.type, node]));
        this.#envelopes = new Map(catalog.envelopes.map(envelope => [envelope.id, envelope]));
        this.plan = new Plan(this);
        this.graph = new Graph(this);
        const { signal } = this.#abort;
        document.addEventListener('keydown', event => this.#key(event), { signal });
        document.addEventListener('dragstart', event => this.#dragStart(event), { signal });
        document.addEventListener('dragend', () => { this.dragged = null; this.plan.leave(); this.#scene?.leave(); }, { signal });
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') this.send('LeavingPage'); }, { signal });
        window.addEventListener('ws-theme', () => this.redraw(), { signal });
        loadIcons().then(() => this.redraw());
        document.fonts.ready.then(() => this.redraw());
    }

    // ── What the canvases ask

    itemOf(type) { return this.#items.get(type); }
    nodeOf(type) { return this.#nodes.get(type); }
    spaceOf(id) { return this.spaces.get(id); }
    envelopeOf(space) { return this.#envelopes.get(space.envelope) ?? this.#envelopes.values().next().value; }
    isClear(space) { return this.envelopeOf(space).isClear; }
    find(id) { return this.#index.get(id); }
    valueOf(item, key) { return item.values?.[key] ?? this.itemOf(item.type)?.properties.find(property => property.key === key)?.default ?? 0; }
    text(key) { return this.#texts[key] ?? key; }
    number(value, digits = 0) {
        const key = `${this.#language}|${digits}`;
        if (!this.#formats.has(key)) this.#formats.set(key, new Intl.NumberFormat(this.#language, { maximumFractionDigits: digits, signDisplay: 'negative' }));
        return this.#formats.get(key).format(value);
    }
    hour(value) { const minutes = Math.round(value * 60) % 1440; return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`; }
    duration(seconds) { return seconds >= 3600 ? `${this.number(seconds / 3600, 1)} ${this.text('Units.h')}` : seconds >= 60 ? `${this.number(seconds / 60, 1)} ${this.text('Units.min')}` : `${this.number(seconds, 0)} ${this.text('Units.s')}`; }
    value(port, value) {
        if (port.kind === 'switch') return this.text(value > .5 ? 'Canvas.on' : 'Canvas.off');
        if (port.kind === 'level') return `${this.number(value * 100, 0)}%`;
        if (!port.unit) return this.number(value, 2);
        if (port.unit === 'h') return this.hour(value);
        const unit = this.text('Units.' + port.unit);
        return this.number(value, Math.abs(value) >= 100 ? 0 : 1) + (port.unit === 'C' || port.unit === 'percent' ? unit : ' ' + unit);
    }
    /** Selected itself, or its other half is: the device of a node, the node of a device. */
    isMarked(id) { return this.selection.has(id) || [...this.selection].some(selected => { const element = this.find(selected); return element?.itemId === id || this.find(id)?.itemId === selected; }); }

    // ── What the canvases do

    async send(name, ...values) { try { return await this.#self.invokeMethodAsync(name, ...values); } catch (error) { console.error(name, error); } }
    zoomed(scale) { this.send('Zoomed', scale); }

    select(ids, isAdding = false) {
        this.selection = isAdding ? this.selection.symmetricDifference(new Set(ids)) : new Set(ids);
        this.redraw();
        this.send('Selected', ids, isAdding);
    }

    /** Sends the result of a drag. The drafts stay on the canvas until the project has them. */
    async commit(title) {
        const change = {};
        for (const [id, draft] of this.drafts) { const kind = KINDS.find(kind => this.space[kind].some(element => element.id === id)); if (kind) (change[kind] ??= []).push(draft); }
        if (Object.keys(change).length) await this.send('Changed', title, change);
        this.drafts.clear();
        this.redraw();
    }

    request() { this.#waiting ||= requestAnimationFrame(now => this.#tick(now)); }
    redraw() { this.plan.dirty = this.graph.dirty = true; this.#scene?.follow(); this.request(); }

    #tick(now) {
        this.#waiting = 0;
        const parts = [this.plan, this.graph, this.#scene].filter(part => part?.isShown), isDue = now - this.#painted >= PACE;
        for (const part of parts) if (part.dirty || part.isAnimated && isDue) part.render(now);
        if (isDue) this.#painted = now;
        if (parts.some(part => part.dirty || part.isAnimated)) this.request();
    }

    // ── What .NET says

    setTexts(language, json) { this.#language = language; this.#texts = JSON.parse(json); this.redraw(); redrawCharts(); }
    setView(view) { this.view = view; this.#scene?.viewed(); this.redraw(); }
    setShortcuts(keys) { this.#keys = new Set(keys); }
    setSelection(ids) { this.selection = new Set(ids); this.redraw(); }
    setTool(tool, placed) { if (tool === this.tool && placed === this.placed) return; this.tool = tool; this.placed = placed; this.plan.useTool(); this.request(); }
    setRunning(isRunning, speed) { this.isRunning = isRunning; this.speed = speed; this.redraw(); }
    /** The state of the simulation, ten times a second, or of the real house. */
    setFrame(json) { this.frame = JSON.parse(json); this.unknown = new Set(this.frame.unknown); this.plan.dirty = this.graph.dirty = true; this.#scene?.framed(); this.request(); }

    patch(json) {
        const patch = JSON.parse(json), isOther = patch.projectId !== this.#projectId;
        if (isOther) { this.#projectId = patch.projectId; this.spaces.clear(); this.space = null; this.plan.forget(); this.graph.forget(); this.#scene?.forget(); }
        for (const space of patch.spaces) this.spaces.set(space.id, keep(this.spaces.get(space.id), space));
        const order = new Set(patch.order);
        for (const id of this.spaces.keys()) if (!order.has(id)) this.spaces.delete(id);
        this.climate = patch.climate;
        this.drafts.clear();
        if (this.space && this.spaces.has(this.space.id)) this.#use(this.spaces.get(this.space.id));
        this.graph.patched();
        this.redraw();
    }

    open(id) {
        const space = this.spaces.get(id);
        if (!space) return;
        this.drafts.clear();
        this.#use(space);
        this.plan.open(space); this.graph.open(space); this.#scene?.open();
        this.redraw();
    }

    #use(space) {
        this.space = space;
        this.#index = new Map(KINDS.flatMap(kind => space[kind].map(element => [element.id, element])));
    }

    // ── The places of the canvases

    attachPlan(stage, canvas) { this.plan.attach(stage, canvas); }
    attachGraph(stage, canvas) { this.graph.attach(stage, canvas); }
    async attachScene(stage, canvas) {
        try {
            const { SceneView } = await (this.#loading ??= import('./scene.js'));
            this.#scene ??= new SceneView(this);
            this.#scene.attach(stage, canvas);
            if (this.#tourAsked) this.startTour(...this.#tourAsked);
            this.request();
        } catch (error) { console.error(error); await this.send('EngineFailed', error.message); }
    }
    drawChart(canvas, data) { if (canvas) drawChart(this, canvas, data); }

    zoomPlan(factor) { this.plan.zoomAt(factor); }
    fitPlan() { this.plan.fitAll(); }
    fitSelection() { this.selection.size ? this.plan.fitSelection() : this.plan.fitAll(); this.#scene?.look(); }
    /** The assistant has changed the project: a view that showed all of it shows all of it again. */
    follow() { this.plan.follow(); this.graph.follow(); }
    fitGraph() { this.graph.fitAll(); }
    showGraph() { this.graph.fitNext(); }
    tidyGraph() { this.graph.tidy(); }
    placeNode(type) { this.graph.place(type); }
    reveal(id) { this.plan.reveal(id); this.graph.reveal(id); }
    useCamera(name) { this.#scene?.use(name); }

    /** Where the one who walks through the scene is, for the plan. */
    get walker() { return this.#scene?.isToured ? this.#scene.walker : null; }
    /** Draws the scene again, and the plan beside it. */
    wake() { if (this.#scene) this.#scene.dirty = true; if (this.plan.isShown) this.plan.dirty = true; this.request(); }
    /** The scene may still have to be opened: then the tour begins with it. */
    startTour(fromId, isGuided) {
        this.#tourAsked = this.#scene?.isShown ? null : [fromId, isGuided];
        if (!this.#tourAsked) this.#scene.tour(fromId, isGuided);
    }
    endTour() { this.#tourAsked = null; this.#scene?.leaveTour(); }
    guideTour(isOn) { this.#scene?.walker?.guide(isOn); this.wake(); }
    visitPlace(id) { this.#scene?.visit(id); }
    captureMouse() { this.#scene?.captureMouse(); }

    // ── The keyboard

    #key(event) {
        if (event.isComposing || document.querySelector('.ant-modal-wrap:not([style*="display: none"]), .menu-bar.is-open')) return;
        const typing = event.target.closest?.(EDITABLE), isCommand = event.ctrlKey || event.metaKey;
        const name = event.code.replace(/^Key|^Digit/, ''), keys = [isCommand && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift', name].filter(Boolean).join('+');
        if (typing && !(isCommand && ['S', 'Z', 'Y'].includes(name) && typing.matches('input[type="range"], input[type="checkbox"], input[type="color"], select'))) return;
        if (this.#scene?.isToured && this.#scene.tourKey(event.code, keys)) { event.preventDefault(); return; }
        if (this.plan.key(keys) || this.graph.key(keys)) { event.preventDefault(); return; }
        if (!this.#keys.has(keys)) return;
        // Enter and Space press the button that has the focus.
        if (event.target.closest?.('button, a, [role="menuitem"], [role="tab"]') && (name === 'Enter' || name === 'Space' && event.target.matches(':focus-visible'))) return;
        event.preventDefault(); event.stopPropagation();
        if (name === 'Space') event.target.blur?.();
        this.send('ShortcutTyped', keys);
    }

    #dragStart(event) {
        const source = event.target.closest?.('[data-item], [data-node]');
        if (!source) return;
        this.dragged = { item: source.dataset.item, node: source.dataset.node };
        event.dataTransfer.effectAllowed = 'copy';
        event.dataTransfer.setData('text/plain', source.textContent.trim());
    }

    // ── The real house

    connectHome(address, token) {
        this.#home ??= new HomeLink((status, message) => this.send('HomeChanged', status, message), (states, isAll) => this.send('HomeTold', JSON.stringify(states), isAll));
        this.#home.open(address, token);
    }
    disconnectHome() { this.#home?.close(); }
    callHome(action) { return this.#home.call(action); }

    // ── Files

    saveProject(id, name, json, thumbnail) { storage.persist(); return storage.saveProject({ id, name, json, thumbnail, updated: Date.now() }); }
    async loadProject(id) { return (await storage.loadProject(id))?.json ?? null; }
    listProjects() { return storage.listProjects(); }
    deleteProject(id) { return storage.deleteProject(id); }

    /** A small picture of a space for the first screen. */
    picture(id, width, height) { const space = this.spaces.get(id); return space ? this.plan.picture(space, width, height, 1, false).toDataURL('image/webp', .8) : null; }

    async pickPackage() { const file = await pick('.hsp,.json'); if (file) await this.send('PackageOpened', await file.text()); }
    async pickPriceList() { const file = await pick('.csv,.txt'); if (file) await this.send('PriceListOpened', textOf(await file.arrayBuffer())); }

    /** Saves a drawing of a panel: its shapes with the colours of paper. */
    saveDrawing(selector, name) {
        const drawings = [...document.querySelectorAll(selector)], gap = 24;
        if (!drawings.length) return;
        // The file is XML and not HTML: the text of the page itself, with its &nbsp;, would not open.
        const writer = new XMLSerializer(), xml = drawing => [...drawing.children].map(part => writer.serializeToString(part)).join('').replace(/<!--.*?-->/gs, '');
        const sizes = drawings.map(drawing => drawing.viewBox.baseVal), width = Math.max(...sizes.map(size => size.width)) + gap * 2;
        let top = gap;
        const parts = drawings.map((drawing, i) => { const part = `<svg x="${gap}" y="${top}" width="${sizes[i].width}" height="${sizes[i].height}" viewBox="0 0 ${sizes[i].width} ${sizes[i].height}" class="drawing">${xml(drawing)}</svg>`; top += sizes[i].height + gap; return part; });
        const paper = '.drawing text{font:12px Inter,"Segoe UI",sans-serif;fill:#1a1a1c}.drawing .is-title{font-size:14px;font-weight:600}.drawing .is-quiet{fill:#5b5b63}.drawing .is-line{fill:none;stroke:#2a2a2e;stroke-width:1.4}.drawing .is-bus{fill:none;stroke:#2a2a2e;stroke-width:3.5}.drawing .is-thin{fill:none;stroke:#c4c4cb;stroke-width:1}.drawing .is-part{fill:#fff;stroke:#2a2a2e;stroke-width:1.4}.drawing .is-bad{fill:#cf2f35}.drawing .is-hit{fill:none}.drawing use{color:#5b5b63}';
        this.#download(new Blob([`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${top}" viewBox="0 0 ${width} ${top}"><style>${paper}</style><rect width="100%" height="100%" fill="#fff"/>${parts.join('')}</svg>`], { type: 'image/svg+xml' }), name);
    }

    saveText(name, text) { this.#download(new Blob([text], { type: 'text/plain;charset=utf-8' }), name); }
    async savePlan(name) {
        const box = this.plan.bounds(), shape = (box.right - box.left + 3) / (box.bottom - box.top + 3), width = shape > 1 ? 1600 : 1600 * shape;
        this.#download(await blobOf(this.plan.picture(this.space, Math.round(width), Math.round(width / shape), 2, true)), name);
    }
    async saveScene(name) { const picture = await this.#withScene(scene => scene.picture()); if (picture) this.#download(await blobOf(picture), name); }
    async saveModel(name) { const model = await this.#withScene(scene => scene.model()); if (model) this.#download(new Blob([model], { type: 'model/gltf-binary' }), name); }

    /** Works with the scene of the panel or, when no panel shows one, with a scene of its own outside the page. */
    async #withScene(work) {
        if (this.#scene?.isShown) return work(this.#scene);
        const { SceneView } = await (this.#loading ??= import('./scene.js')), scene = new SceneView(this), stage = document.createElement('div'), canvas = document.createElement('canvas');
        stage.style.cssText = 'position:fixed;left:-4000px;top:0;width:1600px;height:1000px';
        stage.append(canvas); document.body.append(stage);
        try { scene.attach(stage, canvas); return await work(scene); }
        finally { scene.dispose(); stage.remove(); }
    }

    /** A picture for the assistant: the plan, the scene or the diagram of any space. What the user sees stays as it is. */
    async snapshot(id, view, aspect) {
        const { SceneView } = view === 'scene' ? await (this.#loading ??= import('./scene.js')) : {}, space = this.spaces.get(id);
        if (!space) return null;
        const kept = [this.space, this.#index, this.view, this.selection, this.drafts];
        try {
            [this.selection, this.drafts] = [new Set(), new Map()];
            this.#use(space);
            if (view === 'scene') return this.#lookAt(SceneView, aspect ?? 'corner');
            if (view === 'diagram') return this.graph.picture(space).toDataURL('image/jpeg', .85);
            this.view = { ...this.view, grid: true, dimensions: true, names: true, devices: true, routes: true, heat: aspect ?? 'none' };
            const box = this.plan.bounds(), shape = (box.right - box.left + 3) / (box.bottom - box.top + 3), width = Math.round(Math.max(520, shape > 1 ? 1280 : 1280 * shape));
            return this.plan.picture(space, width, Math.round(width / shape), 1, true).toDataURL('image/jpeg', .85);
        } catch (error) { console.error(error); return null; }
        finally { [this.space, this.#index, this.view, this.selection, this.drafts] = kept; }
    }
    #lookAt(SceneView, camera) {
        const scene = new SceneView(this), stage = document.createElement('div'), canvas = document.createElement('canvas');
        stage.style.cssText = 'position:fixed;left:-4000px;top:0;width:1200px;height:760px';
        stage.append(canvas); document.body.append(stage);
        try {
            scene.attach(stage, canvas); scene.use(camera);
            const picture = scene.picture(), small = Object.assign(document.createElement('canvas'), { width: 1200, height: 760 });
            small.getContext('2d').drawImage(picture, 0, 0, 1200, 760);
            return small.toDataURL('image/jpeg', .85);
        } finally { scene.dispose(); stage.remove(); }
    }

    #download(blob, name) {
        const link = document.createElement('a'), url = URL.createObjectURL(blob);
        link.href = url; link.download = name; link.click();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
    }

    dispose() { this.#abort.abort(); this.#home?.close(); cancelAnimationFrame(this.#waiting); this.plan.detach(); this.graph.detach(); this.#scene?.dispose(); }

}

const pick = accept => new Promise(resolve => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept });
    input.addEventListener('change', () => resolve(input.files[0]));
    input.addEventListener('cancel', () => resolve(null));
    input.click();
});

/** A table of an older spreadsheet is not in UTF-8 but in the Cyrillic page of Windows. */
const textOf = bytes => { try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1251').decode(bytes); } };

const blobOf = canvas => new Promise(resolve => canvas.toBlob(resolve, 'image/png'));

/** What did not change stays the same object, so that the scene builds again only what did. */
function keep(before, after) {
    if (!before) return after;
    for (const kind of KINDS) {
        const known = new Map(before[kind].map(element => [element.id, element]));
        let isSame = before[kind].length === after[kind].length;
        after[kind] = after[kind].map((element, i) => { const old = known.get(element.id); if (old && JSON.stringify(old) === JSON.stringify(element)) { isSame &&= before[kind][i] === old; return old; } isSame = false; return element; });
        if (isSame) after[kind] = before[kind];
    }
    return after;
}
