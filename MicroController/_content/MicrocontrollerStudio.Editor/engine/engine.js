// The engine of the editor. The .NET side owns the project and sends the circuit; the engine draws it, runs it and tells what the user does.
import { Canvas } from './canvas.js';
import { BlocksView } from './blocks/view.js';
import { CodeView } from './code.js';
import { RealBoard } from './usb/board.js';
import { RealBus } from './real-can/bus.js';
import { checkStop } from './debugger.js';
import { Decoder } from './decode.js';
import { FieldView } from './field/view.js';
import { builtOf } from './walker/built/shape.js';
import { GO2 } from './walker/go2/look.js';
import { SMALL } from './walker/model.js';
import { WalkerView } from './walker/view.js';
import { MessageList } from './messages.js';
import { readDbc } from './vehicle/dbc.js';
import { Traffic, textOf } from './vehicle/traffic.js';
import { useWords } from './vehicle/words.js';
import { keyOf } from './parts.js';
import { messagesOf, shorten, signalOf, tableOf } from './report.js';
import { LONGEST, copyText, linkOf, projectOf } from './link.js';
import { exportPicture } from './picture.js';
import { Runner } from './runner.js';
import { useUnits } from './units.js';
import { Scene, pictureOf } from './scene.js';
import { Scope, Trace } from './scope.js';
import { SerialLog, SerialView } from './serial.js';
import { Sound } from './sound.js';
import * as storage from './storage.js';
import { BOARD, Browser, OWNER, addressOf } from './web/browser.js';
import { ask } from './web/http.js';
import { readTheme } from './theme.js';
import { showPictures } from './thumbnail.js';

/** What works also while a program is being typed. */
const CODE_KEYS = new Set(['F9', 'F10', 'F11', 'Shift+F11', 'Ctrl+S', 'Ctrl+B', 'Ctrl+Enter', 'Ctrl+K', 'F1', 'F5', 'Shift+F5', 'Alt+Shift+F']);
const EDITABLE = 'input, textarea, select, [contenteditable="true"]', PROGRAMS = '.hex,.elf,.bin,.uf2', SOURCES = '.ino,.h,.hpp,.cpp,.c,.S', PROJECTS = '.circuit,.json', MODAL = '.ant-modal-wrap:not([style*="display: none"])';

/** The bytes of a text, or the bytes themselves when they are written as 0x01 ff. */
const bytesOf = text => /^0x([\da-f]{2}[ ,]*)+$/i.test(text) ? Uint8Array.from(text.slice(2).match(/[\da-f]{2}/gi), item => parseInt(item, 16)) : new TextEncoder().encode(text);

class Engine {
    #dotnet; #catalog; #scene; #runner; #sound = new Sound(); #canvas = null; #scope = null; #serial = null; #code = null; #blocks = null; #usb = null; #machine = null; #machineList = null; #codeSize = 0; #web = null; #webBoard = null; #webHome = null; #lines = new Map(); #line = 0; #calls = []; #isNewRun = false; #phone = null; #phoned = 0; #logs = new Map(); #traces = new Map(); #buses = new Map(); #traffic = new Map(); #descriptions = new Map(); #addresses = {}; #messages = null; #shownBus = null; #seen = 0; #firmware = new Map(); #abort = new AbortController(); #loop = 0;
    #state = 'stopped'; #speed = 1; #time = 0; #pace = 0; #shape = ''; #board = null; #isPlot = false; #inspected = null; #watched = null; #keys = new Set(); #held = new Map(); #dragged = null; #told = 0; #options = {}; #field = null; #walker = null; #walking = null; #built = null; #link = null; #fieldTool = 'select'; #robot = null; #trail = []; #selection = []; #epoch = 0; #loaded = 0; #stops = {}; #asked = 0; #answers = new Map(); #goal = null;

    constructor(dotnet, catalog) {
        this.#dotnet = dotnet; this.#catalog = new Map(catalog.map(item => [item.type, item])); this.#scene = new Scene(this.#catalog); this.#runner = new Runner(message => this.#receive(message));
        const listen = (target, name, handler, options) => target.addEventListener(name, handler, { signal: this.#abort.signal, ...options });
        listen(window, 'keydown', event => this.#key(event), { capture: true });
        // The old value of a variable gives way to the first letter of the new one.
        listen(document, 'focusin', ({ target }) => { if (target.matches('.variable-line > .field')) target.select(); });
        listen(window, 'keyup', event => this.#release(event.code)); listen(window, 'blur', () => { for (const code of [...this.#held.keys()]) this.#release(code); });
        listen(document, 'dragstart', event => { const type = event.target.closest?.('[data-part]')?.dataset.part; if (!type) return; this.#dragged = type; event.dataTransfer.setData('text/plain', type); event.dataTransfer.effectAllowed = 'copy'; });
        listen(document, 'dragend', () => { this.#dragged = null; });
        listen(window, 'dragover', event => { if (event.dataTransfer?.types.includes('Files')) { event.preventDefault(); document.body.classList.add('is-dropping'); } });
        listen(window, 'dragleave', event => { if (!event.relatedTarget) document.body.classList.remove('is-dropping'); });
        listen(window, 'drop', event => { document.body.classList.remove('is-dropping'); if (event.dataTransfer?.files.length) { event.preventDefault(); const files = [...event.dataTransfer.files]; if (event.target.closest?.('.assistant')) this.#attach(files); else this.#take(files, this.#partUnder(event)); } });
        listen(document, 'visibilitychange', () => { if (document.hidden) this.#send('LeavingPage'); });
        document.fonts.addEventListener?.('loadingdone', () => { if (this.#canvas) this.#canvas.isDirty = true; showPictures(); }, { signal: this.#abort.signal });
        listen(window, 'ms-theme', () => { readTheme(); for (const view of [this.#canvas, this.#field, this.#walker, this.#scope, this.#serial]) if (view) view.isDirty = true; showPictures(); });
        showPictures(this.#catalog); this.#loop = requestAnimationFrame(() => this.#tick());
    }

    dispose() { this.#abort.abort(); cancelAnimationFrame(this.#loop); this.#runner.dispose(); this.#sound.dispose(); this.#canvas?.dispose(); this.#scope?.dispose(); this.#serial?.dispose(); this.#machine?.dispose(); this.#machineList?.dispose(); this.#field?.dispose(); this.#walker?.dispose(); this.#code?.dispose(); this.#blocks?.dispose(); this.#usb?.dispose(); this.#web?.dispose(); this.#dotnet = null; }

    #send(name, ...values) { return this.#dotnet?.invokeMethodAsync(name, ...values).catch(error => console.error(`${name}:`, error)); }

    // ───────── Circuit

    /** Takes the circuit after a change (EngineCircuit). */
    setCircuit(json) {
        const circuit = JSON.parse(json), before = this.#scene.parts, field = JSON.stringify(this.#scene.circuit.field), isOther = circuit.id !== this.#scene.circuit.id;
        this.#scene.use(circuit);
        if (isOther) { this.stop(); this.#firmware.clear(); this.#stops = {}; this.#logs.clear(); this.#traces.clear(); this.#buses.clear(); this.#traffic.clear(); this.#descriptions.clear(); this.#showSerial(); if (this.#canvas) this.#canvas.isFit = true; }
        this.#readBuses(circuit.buses);
        this.#canvas?.refresh(); if (this.#scope) this.#scope.isDirty = true;
        if (this.#field && isOther) this.#field.isFit = true; this.#field?.refresh(); if (this.#walker) this.#walker.isDirty = true;
        if (this.#state === 'stopped') return;
        // A new structure needs a new simulation; a slider of a sensor only tells its value.
        if (this.#structure() !== this.#shape) this.#runAgain();
        else {
            for (const part of circuit.parts) for (const [name, value] of Object.entries(part.properties)) if (before.get(part.id)?.properties[name] !== value) this.#runner.send('change', { part: part.id, name, value });
            if (JSON.stringify(circuit.field) !== field) this.#runner.send('field', { field: circuit.field });
            this.#probe(circuit.probes); this.#readBuses(circuit.buses);
        }
    }

    /** Takes the program of a board: base64, or null when it is taken away. The circuit comes after it. */
    /** @param isThere The running part has this content already, so the circuit goes on. */
    setFirmware(partId, image, isThere = false) { if (image) this.#firmware.set(partId, { bytes: Uint8Array.from(atob(image), letter => letter.charCodeAt(0)), version: isThere ? this.#firmware.get(partId)?.version ?? 0 : ++this.#epoch }); else this.#firmware.delete(partId); }

    /** Takes where the lines and the variables of a sketch are in the program of a board: [{ file, places }] and { types, globals, functions } or null. It comes after the program. */
    setLines(partId, lines, variables) { Object.assign(this.#firmware.get(partId), { lines: JSON.parse(lines), variables: variables ? JSON.parse(variables) : null }); }
    /** Takes the lines where the sketches should stop: { part: { file: [{ line, when, names }, …] } }, see `Debugger.useStops`. */
    setStops(json) { this.#stops = JSON.parse(json); this.#runner.send('stops', { stops: this.#stops }); }

    #structure() {
        const { parts, nets, field, walker } = this.#scene.circuit;
        // The names and the colours of the links change nothing in the mechanics.
        return JSON.stringify([Boolean(field), walker?.links?.length ? walker.links.map(link => ({ ...link, name: '', color: '' })) : walker, parts.map(({ id, type, properties }) => [id, type, this.#firmware.get(id)?.version ?? 0, (this.#catalog.get(type).properties ?? []).filter(item => !item.isLive && !['color', 'key', 'horn', 'background'].includes(item.name)).map(item => properties[item.name])]), nets]);
    }

    #probe(probes) { for (const pin of this.#traces.keys()) if (!probes.includes(pin)) this.#traces.delete(pin); for (const pin of probes) if (!this.#traces.has(pin)) this.#traces.set(pin, new Trace()); this.#runner.send('probe', { pins: probes }); }

    /** Keeps a decoder for every bus. Another wire or another setting reads the recorded signals again; how the bytes are shown changes nothing in them. */
    #readBuses(buses) {
        const keyOf = ({ format, language, ...bus }) => JSON.stringify(bus);
        for (const id of [...this.#buses.keys()]) if (!buses.some(bus => bus.id === id)) { this.#buses.delete(id); this.#traffic.delete(id); }
        for (const bus of buses) {
            const old = this.#buses.get(bus.id); if (old && keyOf(old.bus) === keyOf(bus)) { old.bus = bus; this.#traffic.get(bus.id)?.speak(bus.language); continue; }
            const decoder = new Decoder(bus, pin => this.#traces.get(pin)); decoder.advance(this.#seen); this.#buses.set(bus.id, decoder); this.#traffic.delete(bus.id);
            if (bus.kind === 'can') { const traffic = new Traffic(decoder); traffic.speak(bus.language); traffic.describe(this.#descriptions.get(bus.id)); this.#traffic.set(bus.id, traffic); }
        }
        this.#messages?.draw(true); if (this.#scope) this.#scope.isDirty = true;
    }

    /** Takes the DBC file of a bus; null takes it away. */
    setDescription(id, text) { if (text) this.#descriptions.set(id, text); else this.#descriptions.delete(id); this.#traffic.get(id)?.describe(text); this.#messages?.draw(true); }
    /** Takes the names of what goes over the CAN of a vehicle: { 'Spn.190': 'Обороты двигателя', … }. */
    setVehicleWords(words) { useWords(words); for (const traffic of this.#traffic.values()) traffic.translate(); this.#machine?.translate(); this.#messages?.draw(true); this.#machineList?.draw(true); }
    /** The person chooses a DBC file for a bus. */
    async pickDescription(id) { const [file] = await chooseFiles('.dbc'); if (file) await this.#describe(file, id); }
    async #describe(file, id) { const text = textOf(await file.arrayBuffer()); let count = 0; try { count = readDbc(text).messages.length; } catch { /* it is another file */ } await (count ? this.#send('DescriptionChosen', id, file.name, text, count) : this.#send('DescriptionRefused', file.name)); }

    /** The name of the device with an address on the I²C. */
    #deviceAt(bus, address) { const part = this.#addresses[bus.data]?.[address]; return part === undefined ? undefined : this.#scene.parts.get(part)?.label; }

    /** The signals and, under the last wire of every bus, its bytes. */
    #channels() {
        const { probes } = this.#scene.circuit, channels = probes.map(pin => { const dot = pin.indexOf('.'); return { pin, name: `${this.#scene.parts.get(pin.slice(0, dot))?.label ?? ''} ${pin.slice(dot + 1)}`, trace: this.#traces.get(pin) }; });
        for (const { bus, rows, speed } of [...this.#buses.values()].reverse()) {
            const notes = { format: bus.format, partOf: address => this.#deviceAt(bus, address) }, last = channels.findLastIndex(({ pin }) => pin && [bus.data, bus.clock, bus.answer, bus.select].includes(pin));
            channels.splice(last + 1, 0, ...bus.kind === 'uart' ? [{ ...notes, name: speed ? `UART ${speed}` : 'UART', marks: rows[0] }] : bus.kind === 'i2c' ? [{ ...notes, name: 'I²C', marks: rows[0] }] : bus.kind === 'can' ? [{ ...notes, name: speed ? `CAN ${speed / 1000}k` : 'CAN', marks: rows[0] }] : [...bus.data ? [{ ...notes, name: 'SPI →', marks: rows[0] }] : [], ...bus.answer ? [{ ...notes, name: 'SPI ←', marks: rows[1] }] : []]);
        }
        return channels;
    }

    setSelection(ids) { this.#selection = ids; if (this.#canvas) { this.#canvas.selection = new Set(ids); this.#canvas.isDirty = true; } }

    // ───────── Simulation

    #load() {
        const { parts, nets, probes, field = null, walker = null } = this.#scene.circuit;
        this.#forgetRobot(); this.#cut(); this.#shape = this.#structure(); this.#time = this.#pace = 0; this.#logs.clear(); this.#traces.clear(); this.#seen = 0; this.#addresses = {}; this.#showSerial(); this.#loaded++; this.#calls = []; this.#isNewRun = true; this.#forgetPhone();
        this.#runner.send('load', { load: this.#loaded, circuit: { parts: parts.map(({ id, type, properties }) => { const item = this.#catalog.get(type); return { id, type, supply: item.supply, pins: item.pins.map(pin => pin.name), properties, firmware: this.#firmware.get(id)?.bytes ?? null, variables: this.#firmware.get(id)?.variables ?? null, lines: this.#firmware.get(id)?.lines ?? null }; }), nets, field, walker }, probes, stops: this.#stops, speed: this.#speed });
        this.#probe(probes); for (const decoder of this.#buses.values()) decoder.reset(); if (this.#inspected) this.#runner.send('inspect', { part: this.#inspected }); if (this.#watched) this.#runner.send('watch', { part: this.#watched });
    }

    #runAgain() { this.#goal?.('restarted'); this.#load(); if (this.#state === 'running') this.#runner.send('play'); }

    #setState(state) { if (state === this.#state) return; this.#state = state; if (state !== 'running') this.#goal?.(state); if (this.#canvas) this.#canvas.isDirty = true; this.#send('RunChanged', state); }

    play() { if (this.#state === 'running') return; try { this.#sound.start(); } catch { /* there is no sound device */ } if (this.#state === 'stopped') this.#load(); this.#runner.send('play'); this.#setState('running'); }
    pause() { if (this.#state !== 'running') return; this.#runner.send('pause'); this.#sound.stop(); this.#setState('paused'); }
    stop() { if (this.#state === 'stopped') return; this.#cut(); this.#runner.send('unload'); this.#loaded++; this.#forgetPhone(); this.#forgetRobot(); this.#sound.stop(); this.#scene.states = {}; this.#scene.volts = {}; this.#scene.useCurrents(null); this.#time = 0; this.#showTime(); this.#setState('stopped'); }
    restart() { if (this.#state === 'stopped') this.play(); else this.#runAgain(); }
    /** Goes forward by some microseconds. */
    step(microseconds) { if (this.#state === 'running') this.pause(); if (this.#state === 'stopped') { this.#load(); this.#setState('paused'); } this.#runner.send('step', { time: microseconds * 1000 }); }
    /** Goes to another line of the sketch of a board: 'over', 'into' or 'out'. */
    stepLine(part, way) { if (this.#state === 'running') this.pause(); if (this.#state === 'stopped') this.#load(); this.#runner.send('line', { part, way }); this.#setState('running'); }
    setSpeed(value) { this.#speed = value; this.#runner.send('speed', { value }); }
    setMuted(value) { this.#sound.isMuted = value; }

    #receive(message) {
        if (message.type === 'failed') { console.error(message.message, message.stack); this.#goal?.('failed'); for (const answer of this.#answers.values()) answer({ code: 'gone', name: '' }); this.#answers.clear(); this.stop(); this.#send('EngineFailed', message.message); return; }
        if (message.type === 'assigned') { this.#answers.get(message.id)?.(message.trouble); this.#answers.delete(message.id); return; }
        if (message.type === 'line') { const line = this.#lines.get(message.line); if (!line) return; if (message.bytes) line.onBytes?.(message.bytes); else { this.#lines.delete(message.line); line.onOver?.(); } return; }
        if (message.type === 'files') { Promise.all(message.files.map(file => toBase64(new Blob([file.bytes])))).then(contents => this.#send('FilesChosen', message.files.map(file => file.name), contents, message.id, true)); return; }
        // A frame of the simulation before the last start comes a little later than the start.
        if (this.#state === 'stopped' || message.load !== this.#loaded) return;
        if (message.type === 'reached') { this.#goal?.('time'); this.#sound.stop(); this.#setState('paused'); return; }
        if (message.type === 'halted') { const { place } = message; this.#goal?.(place ? 'stop' : 'noLines'); this.#sound.stop(); this.#setState('paused'); this.#send('HaltedAt', place?.part ?? null, place?.file ?? null, place?.line ?? 0, place?.trouble ?? null); return; }
        const { frame, speed, frequency } = message; this.#time = frame.time; this.#pace = speed;
        // A large picture comes only when it has changed.
        for (const [id, state] of Object.entries(frame.parts)) if (state.isSame) state.pixels = this.#scene.states[id]?.pixels ?? null;
        this.#scene.states = frame.parts; this.#scene.volts = frame.volts; this.#scene.useCurrents(frame.currents);
        for (const [pin, points] of Object.entries(frame.traces)) this.#traces.get(pin)?.add(points);
        this.#addresses = frame.addresses; this.#seen = frame.time; for (const decoder of this.#buses.values()) decoder.advance(frame.time); for (const traffic of this.#traffic.values()) traffic.advance();
        for (const { id, bytes } of frame.serial) { let log = this.#logs.get(id); if (!log) this.#logs.set(id, log = new SerialLog()); const text = log.add(bytes); if (id === this.#board) { if (this.#serial && this.#serial.log !== log) this.#showSerial(); else this.#serial?.add(text); } }
        this.#sound.play(frame.parts); if (this.#canvas) this.#canvas.isDirty = true; this.#scope?.advance(frame.time);
        this.#visit(frame.parts[this.#webBoard]); this.#follow(frame.field); if (frame.walker) { this.#walking = frame.walker; if (this.#walker) this.#walker.isDirty = true; }
        if (frame.warnings.length) this.#send('Warned', frame.warnings);
        if (frame.details && frame.details.part === this.#inspected) this.#send('Inspected', frame.details.part, frame.details.state);
        if (frame.variables && frame.variables.part === this.#watched) this.#send('Watched', frame.variables.part, frame.variables.state);
        this.#showTime(); this.#calls.push(...frame.calls);
        this.#phone = frame.radio ?? this.#phone;
        const now = performance.now(); if (this.#phone && (now - this.#phoned > 150 || this.#state === 'paused')) { this.#phoned = now; this.#send('PhoneChanged', this.#phone); this.#phone = null; }
        if (now - this.#told > 400) { this.#told = now; this.#send('Ticked', frame.time, speed, frequency); this.#tellCalls(); } else if (this.#state === 'paused') this.#tellCalls();
    }

    /** What the boards have done on the network goes to the panel a few times a second. */
    #tellCalls() { if (!this.#calls.length && !this.#isNewRun) return; this.#send('Called', this.#calls.splice(0), this.#isNewRun); this.#isNewRun = false; }

    /** The robot leaves its trail on the field, also while nobody looks at it. */
    #follow(robot) {
        if (!robot) return; this.#robot = robot; if (this.#field) this.#field.isDirty = true;
        const last = this.#trail.at(-1); if (!last || Math.hypot(last[0] - robot.x, last[1] - robot.y) > .5) { this.#trail.push([robot.x, robot.y]); if (this.#trail.length > 6000) this.#trail.splice(0, 1000); }
    }
    #forgetRobot() { this.#walking = null; if (this.#walker) this.#walker.isDirty = true; this.#robot = null; this.#trail = []; if (this.#field) this.#field.isDirty = true; }

    #forgetPhone() { this.#phone = null; this.#send('PhoneChanged', null); }

    #showTime() {
        const total = this.#time / 1e6, text = `${Math.floor(total / 60000)}:${String(Math.floor(total / 1000) % 60).padStart(2, '0')}.${String(Math.floor(total % 1000)).padStart(3, '0')}`;
        for (const element of document.querySelectorAll('[data-time]')) if (element.textContent !== text) element.textContent = text;
    }

    #tick() { this.#loop = requestAnimationFrame(() => this.#tick()); this.#canvas?.draw(); this.#field?.draw(); this.#walker?.draw(); this.#scope?.draw(); this.#usb?.draw(); this.#machineList?.draw(); if (this.#messages?.element.isConnected === false) { this.#messages.dispose(); this.#messages = null; } this.#messages?.draw(); if (this.#serial?.isDirty) this.#serial.draw(); }

    // ───────── Panels

    attachCanvas(element) {
        this.#canvas?.dispose();
        this.#canvas = new Canvas(element, {
            scene: this.#scene, isRunning: () => this.#state === 'running', isStarted: () => this.#state !== 'stopped', dragged: () => this.#dragged,
            selected: (ids, isAdding) => this.#send('Selected', ids, isAdding), moved: (ids, x, y) => this.#send('Moved', ids, x, y), connected: (from, to, corners) => this.#send('Connected', from, to, corners.flat()),
            routed: (id, corners) => this.#send('Routed', id, corners.flat()), changed: (id, name, value, isFinal) => this.#change(id, name, value, isFinal), input: (part, name, value) => this.#runner.send('input', { part, name, value }),
            placed: (type, x, y) => this.#send('Placed', type, x, y), opened: id => this.#send('Opened', id), zoomed: (scale, isFit) => this.#send('Zoomed', scale, isFit), probed: pin => this.#send('Probed', pin),
        });
        Object.assign(this.#canvas.options, this.#options); this.setSelection(this.#selection);
    }
    detachCanvas() { this.#canvas?.dispose(); this.#canvas = null; }

    /** A property changed by a hand on the canvas: the simulation knows it at once, the project a moment later. */
    #change(id, name, value, isFinal) {
        const part = this.#scene.parts.get(id); if (!part) return;
        part.properties[name] = value; this.#runner.send('change', { part: id, name, value }); this.#canvas.isDirty = true;
        const key = id + '.' + name, now = performance.now(); if (!isFinal && now - (this.changes?.[key] ?? 0) < 60) return;
        (this.changes ??= {})[key] = now; this.#send('PropertyChanged', id, name, value, isFinal);
    }

    /** Takes the words of the units: { 'V': 'В', … } and the decimal sign of the language. */
    setUnits(words, decimal) { useUnits(words, decimal); if (this.#canvas) this.#canvas.isDirty = true; if (this.#scope) this.#scope.isDirty = true; }
    setView(options) { this.#options = { ...this.#options, ...options }; if (this.#canvas) { Object.assign(this.#canvas.options, options); this.#canvas.isDirty = true; } }
    /** Tells how the next wire looks: its colour, or null when the pins decide, and its size. */
    useWire(color, size) { this.#options = { ...this.#options, wireColor: color, wireSize: size }; if (this.#canvas) Object.assign(this.#canvas.options, this.#options); }
    fit() { this.#canvas?.fit(); }
    zoom(factor) { this.#canvas?.zoomAt(factor); }
    setZoom(scale) { this.#canvas?.setZoom(scale); }
    reveal(id) { this.#canvas?.reveal(id); }
    freePlace(type) { const { x, y } = this.#canvas?.freePlace(type) ?? { x: 0, y: 0 }; return [x, y]; }

    #onField() { return { field: () => this.#scene.circuit.field ?? null, typeOf: part => this.#scene.parts.get(part)?.type, stateOf: part => this.#scene.states[part], propertyOf: (part, name) => this.#scene.parts.get(part)?.properties[name], live: () => this.#robot, trail: () => this.#trail }; }
    attachField(element) {
        this.#field?.dispose();
        this.#field = new FieldView(element, {
            ...this.#onField(),
            changed: (step, field) => this.#send('FieldChanged', step, field), chosen: (kind, id) => this.#send('FieldChosen', kind, id === null ? null : String(id)), placed: (pose, thing) => this.putOnField(pose, thing), done: () => this.#send('FieldToolChosen', 'select'),
        });
        this.#field.tool = this.#fieldTool;
    }
    detachField() { this.#field?.dispose(); this.#field = null; }
    useFieldTool(tool) { this.#fieldTool = tool; if (this.#field) { this.#field.tool = tool; this.#field.isDirty = true; } }
    /** Chooses a thing on the field, as a button of the panel does. */
    chooseOnField(kind, id) { if (this.#field) { this.#field.chosen = kind && { kind, id: kind === 'mount' || id === null ? id : Number(id) }; this.#field.isDirty = true; } }
    /** A hand presses or lets go a key of a part from outside of the canvas. */
    press(part, name, isDown) { this.#runner.send('input', { part, name, value: isDown }); }
    /** Puts the robot, or a thing by its number, into another place while the circuit runs. */
    putOnField(pose, thing = null) { if (thing === null) this.#trail = []; this.#runner.send('robot', { pose, thing }); }
    removeFromField() { this.#field?.remove(); }
    attachWalker(element) { this.#walker?.dispose(); this.#walker = new WalkerView(element, { live: () => this.#walking, robot: () => this.#robotOf(this.#scene.circuit?.walker), chosen: () => this.#link, choose: id => this.#send('LinkChosen', id) }); }
    /** The robot of the project for the picture; the one that is put together from links is made again only when they change. */
    #robotOf(walker) {
        if (!walker?.links?.length) return walker?.port ? GO2 : SMALL; if (this.#built?.from === walker) return this.#built.robot;
        const cylinders = new Map(this.#scene.circuit.parts.filter(({ type }) => type === 'cylinder').map(({ id, properties }) => [id, properties])), key = JSON.stringify([walker.links, [...cylinders].map(([id, { bore, rod, stroke, closed }]) => [id, bore, rod, stroke, closed])]); if (this.#built?.key === key) this.#built.from = walker; else this.#built = { from: walker, key, robot: builtOf(walker.links, cylinders) }; return this.#built.robot;
    }
    /** Chooses a link of the robot, as the list in the panel does. */
    chooseLink(id) { this.#link = id; if (this.#walker) this.#walker.isDirty = true; }
    detachWalker() { this.#walker?.dispose(); this.#walker = null; }
    /** The camera comes closer, or goes back to its usual place with 0. */
    zoomWalker(factor) { if (factor) this.#walker?.zoom(factor); else this.#walker?.reset(); }
    /** A hand puts the walking robot on its feet, 'place', or pushes it away from the person, 'push'. */
    moveWalker(action) { this.#runner.send('walker', { action, way: this.#walker?.ahead ?? [0, 1] }); }
    zoomField(factor) { if (factor) this.#field?.zoomAt(factor); else this.#field?.fit(); }

    attachScope(element) {
        this.#scope?.dispose();
        this.#scope = new Scope(element, { channels: () => this.#channels(), changed: (window, isFollowing) => { if (isFollowing !== this.isFollowing) { this.isFollowing = isFollowing; this.#send('ScopeChanged', isFollowing); } } });
        this.isFollowing = true; this.#scope.advance(this.#seen);
    }
    detachScope() { this.#scope?.dispose(); this.#scope = null; }
    /** Lists the messages of a bus in an element of the page. */
    showMessages(element, id, words) {
        if (this.#messages?.element !== element) { this.#messages?.dispose(); this.#messages = new MessageList(element, { words, decoder: () => this.#buses.get(this.#shownBus), traffic: () => this.#traffic.get(this.#shownBus), partOf: address => this.#deviceAt(this.#buses.get(this.#shownBus).bus, address), choose: ({ from, to }) => this.#scope?.show(from, to) }); }
        if (this.#shownBus !== id && this.#scope) { this.#scope.chosen = null; this.#scope.isDirty = true; }
        this.#shownBus = id; this.#messages.host.words = words; this.#messages.draw(true);
    }
    zoomScope(factor) { this.#scope?.zoom(factor); }
    followScope(isFollowing) { this.#scope?.follow(isFollowing); }

    attachUsb(output, plot) { this.#usb ??= new RealBoard({ changed: state => this.#send('UsbChanged', state) }); this.#usb.attach(output, plot); }
    detachUsb() { this.#usb?.detach(); }
    useUsb(isPlot) { this.#usb?.use(isPlot); }
    clearUsb() { this.#usb?.clear(); }
    saveUsb(name) { return this.#download(new Blob([this.#usb?.log.text ?? ''], { type: 'text/plain;charset=utf-8' }), name); }
    chooseUsb() { return this.#usb?.choose() ?? false; }
    openUsb(isOther) { return this.#usb?.connect(isOther); }
    closeUsb() { return this.#usb?.disconnect(); }
    resetUsb() { return this.#usb?.reset(); }
    setUsb(baudRate, dataBits, stopBits, parity, dtr, rts) { return this.#usb?.set({ baudRate, dataBits, stopBits, parity }, dtr, rts); }
    sendUsb(text) { return this.#usb?.send(text) ?? false; }
    /** Writes a program into the real board. @param image The memory as base64. @param processor The processor that it was built for. */
    writeUsb(image, processor) { return this.#usb?.write(image, processor) ?? false; }

    get #realBus() { return this.#machine ??= new RealBus({ changed: state => this.#send('MachineChanged', state), heard: frame => { if (this.#state !== 'stopped' && this.#scene.circuit.parts.some(part => part.type === 'can-bridge')) this.#runner.send('hear', { frames: [frame] }); } }); }
    /** Lists what the bus of a real machine says in an element of the page. */
    showMachine(element, words, format) {
        const bus = this.#realBus; bus.show(format); if (this.#machineList?.element !== element) { this.#machineList?.dispose(); this.#machineList = new MessageList(element, { words, decoder: () => bus.heard, traffic: () => bus.traffic, partOf: () => undefined, choose: () => {} }); this.#send('MachineChanged', bus.state); }
        this.#machineList.host.words = words; this.#machineList.draw(true);
    }
    hideMachine() { this.#machineList?.dispose(); this.#machineList = null; }
    /** @param way 'serial' or 'usb' @param speed Bits per second, 0 to find it */
    openMachine(way, speed) { return this.#realBus.connect(way, speed); }
    closeMachine() { return this.#machine?.disconnect(); }
    clearMachine() { this.#machine?.clear(); this.#machineList?.draw(true); }
    speakMachine(language) { this.#realBus.speak(language); this.#machineList?.draw(true); }
    async pickRecord() { const [file] = await chooseFiles('.log,.txt,.asc,.trc,.csv'); if (file) { await this.#realBus.open(file.name, new Uint8Array(await file.arrayBuffer())); this.#machineList?.draw(true); } }
    saveRecord(name) { return this.#download(new Blob([this.#machine?.text ?? ''], { type: 'text/plain;charset=utf-8' }), name); }
    /** The record as base64, for the part that plays it in the circuit. */
    takeRecord() { return toBase64(new Blob([this.#machine?.text ?? ''])); }
    async pickMachineDescription() { const [file] = await chooseFiles('.dbc'); if (file) { this.#realBus.describe(file.name, textOf(await file.arrayBuffer())); this.#machineList?.draw(true); } }
    dropMachineDescription() { this.#machine?.describe(null, null); this.#machineList?.draw(true); }

    attachSerial(output, plot) { this.#serial?.dispose(); this.#serial = new SerialView(output, plot); this.#showSerial(); }
    detachSerial() { this.#serial?.dispose(); this.#serial = null; }
    #showSerial() { this.#serial?.show(this.#logs.get(this.#board) ?? null, this.#isPlot); }
    useSerial(board, isPlot) { this.#board = board; this.#isPlot = isPlot; this.#showSerial(); }
    clearSerial() { this.#logs.get(this.#board)?.clear(); this.#showSerial(); }
    sendSerial(text) { if (this.#state === 'stopped' || !this.#board) return false; this.#runner.send('send', { part: this.#board, bytes: new TextEncoder().encode(text) }); return true; }
    saveSerial(name) { return this.#download(new Blob([this.#logs.get(this.#board)?.text ?? ''], { type: 'text/plain;charset=utf-8' }), name); }

    attachCode(element) { this.#code?.dispose(); this.#code = new CodeView(element, { typed: (key, text, stops, conditions) => this.#send('CodeTyped', ...key.split('\n'), text, stops, conditions), toggled: (key, line) => this.#send('StopToggled', ...key.split('\n'), line), asked: (key, line) => this.#send('ConditionAsked', ...key.split('\n'), line), sized: step => this.#send('CodeSized', step) }); this.#code.setSize(this.#codeSize); }
    detachCode() { this.#code?.dispose(); this.#code = null; }
    attachBlocks(element) { this.#blocks?.dispose(); this.#blocks = new BlocksView(element, { changed: (part, blocks, text) => this.#send('BlocksChanged', part, blocks, text), lineChosen: line => this.#send('BlockLineChosen', line) }); }
    detachBlocks() { this.#blocks?.dispose(); this.#blocks = null; }
    /** Shows the blocks of a board. @param blocks The program of blocks as JSON, or null. @param text The main file. @param board The type of the board. */
    showBlocks(part, blocks, text, board, language) { this.#blocks?.show(part, blocks, text, board, language); }
    fitBlocks() { this.#blocks?.fit(); }

    /**
     * Shows a file of the sketch of a board.
     * @param marks The messages of the compiler: [{ line, column, isError, text }]. @param stops The lines with stops. @param conditions Their conditions, an empty text where there is none. @param here The line where the board stands, or 0. @param caller The line of the chosen call, or 0.
     */
    showCode(part, file, text, marks, stops, conditions, here, caller) { this.#code?.show(part + '\n' + file, text, marks, stops, conditions, here, caller); }
    /** Puts a stop at the line of the caret, or takes it away. */
    toggleStop() { this.#code?.toggleStop(); }
    /** Puts the lines of the shown file in order, or makes its chosen lines a comment. */
    formatCode() { return this.#code?.format() ?? false; }
    commentCode() { this.#code?.comment(); }
    setCodeSize(size) { this.#codeSize = size; this.#code?.setSize(size); }
    /** Asks for the condition of the stop at the line of the caret. */
    askStop() { this.#code?.askStop(); }
    /** Looks at the condition of a stop: { code, name } when something is wrong with it, or null. */
    checkStop(part, file, stop) { return checkStop(this.#firmware.get(part), file, JSON.parse(stop)); }
    revealCode(line, column) { this.#code?.reveal(line, column); }
    /** Tells the .NET side what has been typed a moment ago. */
    async flushCode() { await this.#code?.flush(); }

    attachWeb(frame) { this.#web?.dispose(); this.#webHome = null; this.#web = new Browser(frame, (port, isOwn) => this.#connect(port, isOwn), state => this.#send('PageChanged', state)); this.#web.clear(); }
    detachWeb() { this.#web?.dispose(); this.#web = null; }
    useWeb(board) { if (board !== this.#webBoard) { this.#webBoard = board; this.#webHome = null; this.#web?.clear(); } }
    /** Opens an address of the board; returns false when it leads to another place. */
    openWeb(text) { const url = addressOf(text, this.#webHome ?? BOARD); if (url) this.#web?.go(url); return url !== null; }
    openInternet(isOpen) { this.#runner.send('internet', { isOpen }); }
    /** Sends a message to the boards through the broker of MQTT. */
    publish(topic, text, isRetained) { this.#runner.send('publish', { topic, text, isRetained }); }
    /** The phone of the person does something over Bluetooth: connect(address, isClassic), disconnect(), read(handle), listen(handle, isOn), write(handle, text) or say(text). */
    phone(action, values) { if (this.#state !== 'stopped') this.#runner.send('phone', { action, values: action === 'write' || action === 'say' ? [...values.slice(0, -1), bytesOf(values.at(-1))] : values }); }
    backWeb() { this.#web?.back(); }
    reloadWeb() { this.#web?.reload(); }

    /** A line to a server of the board over the virtual network. */
    #connect(port, isOwn, part = this.#webBoard) {
        const id = ++this.#line, line = { onBytes: null, onOver: null, write: bytes => this.#runner.send('transmit', { line: id, bytes }), close: () => { if (this.#lines.delete(id)) this.#runner.send('hangUp', { line: id }); } };
        this.#lines.set(id, line);
        if (this.#state === 'stopped' || !part) setTimeout(() => { this.#lines.delete(id); line.onOver?.(); }); else this.#runner.send('connect', { part, line: id, port, isOwn });
        return line;
    }

    /** The circuit begins anew: the boards have forgotten all. */
    #cut() { const lines = [...this.#lines.values()]; this.#lines.clear(); this.#webHome = null; this.#web?.clear(); for (const line of lines) line.onOver?.(); }

    /** The first page opens by itself when the board has come to a network. */
    #visit(state) {
        if (!this.#web || !state) return;
        const home = state.isVisited ? OWNER : state.isJoined ? BOARD : null; if (home === this.#webHome) return;
        this.#webHome = home; this.#web.home = home; if (home) this.#web.welcome();
    }

    /** Chooses the board whose variables are told, or none. */
    watch(part) { this.#watched = part; this.#runner.send('watch', { part }); }
    /** Chooses one of the functions that have called each other, by its number: its variables are told. */
    lookAtCall(call) { this.#runner.send('look', { part: this.#watched, call }); }
    /** Gives a variable of the watched board another value: null, or { code, name } when it cannot be done. */
    setVariable(path, text, names) { return new Promise(resolve => { const id = ++this.#asked; this.#answers.set(id, resolve); this.#runner.send('assign', { id, part: this.#watched, path, text, names: JSON.parse(names) }); }); }
    /** Chooses the board whose processor is shown; null shows none. */
    inspect(part) { this.#inspected = part; this.#runner.send('inspect', { part }); }

    // ───────── Assistant

    /** Lets the circuit run for some nanoseconds; the answer is 'time', or why it stands already: 'stop' at a breakpoint, 'paused', 'stopped', 'restarted' or 'failed'. */
    runFor(time) {
        this.#goal?.('restarted'); if (this.#state === 'stopped') this.#load();
        return new Promise(resolve => { this.#goal = reason => { this.#goal = null; resolve(reason); }; this.#runner.send('until', { time }); this.#setState('running'); });
    }

    /** How everything stands. @param part The board whose variables and pins are wanted, or null. @param call The number of the function whose variables are told. @param letters How much of the text of every serial port is given. */
    async report(part, call, letters) {
        const inside = this.#state === 'stopped' ? {} : await new Promise(resolve => { const id = ++this.#asked; this.#answers.set(id, resolve); this.#runner.send('report', { id, part, call }); });
        return JSON.stringify({ state: this.#state, time: this.#time / 1e9, parts: shorten(this.#scene.states), volts: shorten(this.#scene.volts), serial: Object.fromEntries([...this.#logs].map(([id, { text }]) => [id, text.slice(-letters)])), robot: this.#robot && shorten(this.#robot), ...inside });
    }

    /** What the analyser has recorded; the moments are in seconds, null is the beginning or the end. */
    signals(from, to) {
        const start = (from ?? 0) * 1e9, end = to === null ? this.#seen : to * 1e9;
        return JSON.stringify({ time: this.#seen / 1e9, pins: Object.fromEntries([...this.#traces].filter(([, trace]) => trace.times.length).map(([pin, trace]) => [pin, signalOf(trace, start, end)])), buses: [...this.#buses.values()].map(decoder => ({ id: decoder.bus.id, kind: decoder.bus.kind, speed: decoder.speed, messages: messagesOf(decoder, start, end, address => this.#deviceAt(decoder.bus, address), this.#traffic.get(decoder.bus.id)), ...this.#traffic.has(decoder.bus.id) ? { latest: tableOf(this.#traffic.get(decoder.bus.id), decoder.bus.format) } : {} })) });
    }

    /** Sends bytes to the serial port of any board. */
    tellBoard(part, text) { this.#runner.send('send', { part, bytes: new TextEncoder().encode(text) }); }

    /** Asks the server of a board for a page; the circuit runs meanwhile. */
    async askBoard(part, method, path, body, type) {
        const isOwn = this.#scene.states[part]?.isVisited ?? false, wasRunning = this.#state === 'running'; if (this.#state === 'stopped') return JSON.stringify({ trouble: 'stopped' });
        this.play();
        try {
            const answer = await ask(this.#connect(80, isOwn, part), { method, path, host: isOwn ? OWNER : BOARD, headers: { Accept: '*/*', ...type && { 'Content-Type': type } }, body }), kind = answer.headers.get('content-type') ?? '';
            return JSON.stringify({ status: answer.status, reason: answer.reason, type: kind, location: answer.headers.get('location') ?? null, size: answer.body.length, text: /^(image|audio|video)|octet-stream/.test(kind) ? null : new TextDecoder().decode(answer.body).slice(0, 12000) });
        } catch (error) { return JSON.stringify({ trouble: error.message }); } finally { if (!wasRunning) this.pause(); }
    }

    /** The circuit or the field as a JPEG in base64, as it looks now; null when there is nothing to draw. */
    snapshot(view, width, height) {
        const type = 'image/jpeg', address = view === 'field' ? this.#scene.circuit.field && FieldView.pictureOf(this.#onField(), width, height, type) : pictureOf(this.#catalog, this.#scene.circuit, width, height, this.#scene.states, type);
        return address ? address.slice(address.indexOf(',') + 1) : null;
    }

    // ───────── Keyboard

    /** The combinations the .NET side answers, such as `Ctrl+Z`. */
    setShortcuts(keys) { this.#keys = new Set(keys); }

    #key(event) {
        if (event.isComposing || document.querySelector(MODAL)) return;
        const typing = event.target.closest?.(EDITABLE), isCommand = event.ctrlKey || event.metaKey, name = event.code.replace(/^Key|^Digit/, ''), combination = [isCommand && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift', name].filter(Boolean).join('+');
        const isCode = typing?.matches('.code textarea') && CODE_KEYS.has(combination);
        if (typing && !isCode && !(isCommand && ['S', 'Z', 'Y'].includes(name) && !typing.matches('input, textarea, [contenteditable]'))) return;
        if (name === 'Escape' && this.#canvas?.cancelWire()) { event.preventDefault(); return; }
        // A key of a button on the canvas works before the shortcuts, but only while the circuit runs.
        if (this.#state === 'running' && !isCommand && !event.altKey) {
            const pressed = this.#scene.circuit.parts.flatMap(part => { const control = keyOf(part, event.key, name); return control ? { part: part.id, name: control } : []; });
            if (pressed.length) { event.preventDefault(); event.stopPropagation(); if (!event.repeat && !this.#held.has(event.code)) { this.#held.set(event.code, pressed); for (const key of pressed) this.#runner.send('input', { ...key, value: true }); } return; }
        }
        if (this.#field && event.target === this.#field.canvas && !isCommand && this.#field.key(name)) { event.preventDefault(); event.stopPropagation(); return; }
        if (this.#walker && event.target === this.#walker.canvas && !isCommand && this.#walker.key(name)) { event.preventDefault(); event.stopPropagation(); return; }
        if (this.#blocks?.element.contains(event.target) && !event.target.closest('input, select')) { if (this.#blocks.isBusy) return; if (this.#blocks.key(combination)) { event.preventDefault(); event.stopPropagation(); return; } }
        if (!this.#keys.has(combination)) return;
        event.preventDefault(); event.stopPropagation(); if (isCode) this.#code?.flush();
        if (event.target.closest?.('button, [role="menuitem"], [role="tab"]') && name === 'Space') event.target.blur();
        this.#send('ShortcutTyped', combination);
    }
    #release(code) { for (const key of this.#held.get(code) ?? []) this.#runner.send('input', { ...key, value: false }); this.#held.delete(code); }

    // ───────── Files

    #partUnder(event) { if (!this.#canvas || event.target !== this.#canvas.canvas) return null; const box = this.#canvas.canvas.getBoundingClientRect(); return this.#scene.partAt(...this.#canvas.toWorld(event.clientX - box.left, event.clientY - box.top))?.part.id ?? null; }

    async #take(files, partId) {
        const sources = files.filter(file => /\.(ino|h|hpp|cpp|c|S)$/.test(file.name)), [file] = files;
        if (/\.dbc$/i.test(file.name)) { const id = this.#traffic.has(this.#shownBus) ? this.#shownBus : this.#traffic.keys().next().value; await (id ? this.#describe(file, id) : this.#send('DescriptionRefused', file.name)); return; }
        if (sources.length) { await this.#send('SketchChosen', sources.map(source => source.name), await Promise.all(sources.map(source => source.text())), partId); return; }
        if (/\.(hex|elf|bin)$/i.test(file.name)) await this.#send('FirmwareChosen', file.name, await toBase64(file), partId); else if (/\.(circuit|json)$/i.test(file.name)) await this.#send('ProjectRead', await file.text()); else await this.#send('FileRefused', file.name);
    }
    async pickFirmware(partId) { const [file] = await chooseFiles(PROGRAMS); if (file) await this.#take([file], partId); }
    async pickSketch(partId) { const files = await chooseFiles(SOURCES, true); if (files.length) await this.#take(files, partId); }
    async pickCardFiles(partId) { const files = await chooseFiles('', true); if (files.length) await this.#send('FilesChosen', files.map(file => file.name), await Promise.all(files.map(toBase64)), partId, false); }
    async #attach(files) { if (files.length) await this.#send('FilesAttached', files.map(file => file.name), await Promise.all(files.map(toBase64))); }
    /** Files for the assistant: it decides with the person what to do with them. */
    async pickAttachments() { await this.#attach(await chooseFiles('', true)); }
    /** Brings the files that the program has left on a card into the project. */
    takeCardFiles(partId) { this.#runner.send('files', { part: partId, id: partId }); }
    saveBytes(name, content) { return this.#download(new Blob([Uint8Array.from(atob(content), letter => letter.charCodeAt(0))]), name); }
    async pickProject() { const [file] = await chooseFiles(PROJECTS); if (file) await this.#take([file], null); }

    saveText(name, text, type = 'application/json') { return this.#download(new Blob([text], { type }), name); }
    /** Saves the circuit as a picture, see `exportPicture`. */
    async savePicture(name, options) { const file = await exportPicture({ catalog: this.#catalog, circuit: this.#scene.circuit, states: this.#scene.states }, options); if (file) await this.#download(file, name); return file !== null; }

    /** Copies a link with the project in it; gives its length, 0 when the browser has not let it into the clipboard, or -1 when it is too long. @param page The address of the editor; null for this page. */
    async copyLink(json, page) { const link = await linkOf(json, page ?? location.href); return link.length > LONGEST ? -1 : await copyText(link) ? link.length : 0; }
    /** The project that the address of the page has brought, or null. A link that is opened on this page later loads it again. */
    async takeLink() { addEventListener('hashchange', () => { if (location.hash.startsWith('#project=')) location.reload(); }, { once: true }); try { const json = await projectOf(location.href); if (json) history.replaceState(null, '', location.pathname + location.search); return json; } catch { return ''; } }

    async #download(blob, name) {
        // In the application for Windows and Android the .NET side writes the file; a browser downloads it.
        if (window.studioHost?.saves) {
            const part = 4 * 1024 * 1024, id = crypto.randomUUID();
            for (let at = 0; at < blob.size || at === 0; at += part) await this.#send('FilePart', id, name, blob.type, await toBase64(blob.slice(at, at + part)), at + part >= blob.size);
            return;
        }
        const link = document.createElement('a'), url = URL.createObjectURL(blob);
        link.href = url; link.download = name; link.click();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
    }

    saveProject(id, name, json) { return storage.saveProject({ id, name, json, thumbnail: pictureOf(this.#catalog, this.#scene.circuit, 480, 300), updated: Date.now() }); }
    async loadProject(id) { return (await storage.loadProject(id))?.json ?? null; }
    listProjects() { return storage.listProjects(); }
    deleteProject(id) { return storage.deleteProject(id); }
    persist() { return storage.persist(); }

    /** A picture of any circuit (EngineCircuit). */
    pictureOf(json, width, height) { return pictureOf(this.#catalog, JSON.parse(json), width, height); }

    /** Only for looking inside from the developer tools and the tests. */
    get state() { return { state: this.#state, time: this.#time, speed: this.#pace, place: this.#runner.place, parts: this.#scene.states, volts: this.#scene.volts, serial: Object.fromEntries([...this.#logs].map(([id, log]) => [id, log.text])), canvas: this.#canvas, scene: this.#scene }; }
}

const toBase64 = blob => new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1 || Infinity)); reader.onerror = () => reject(reader.error); reader.readAsDataURL(blob); });

function chooseFiles(accept, multiple = false) {
    return new Promise(resolve => {
        const input = document.createElement('input');
        Object.assign(input, { type: 'file', accept, multiple });
        input.onchange = () => resolve([...input.files]);
        input.oncancel = () => resolve([]);
        input.click();
    });
}

export function create(dotnet, catalog) { const engine = new Engine(dotnet, JSON.parse(catalog)); window.studioEngine = engine; return engine; }
