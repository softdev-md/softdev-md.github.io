// The bus of a real machine: the adapter that hears it, the frames that have come, and the record of them. The editor only listens; there is no way from here into the machine.
import { UsbError } from '../usb/line.js';
import { textOf, Traffic } from '../vehicle/traffic.js';
import { readDbc } from '../vehicle/dbc.js';
import { DEVICES, GsUsbAdapter } from './gs-usb.js';
import { readLog, writeLog } from './log.js';
import { SlcanAdapter } from './slcan.js';

/** The order of the search: first the trucks and the machines, then the cars. */
export const SPEEDS = [250000, 500000, 125000, 1000000, 100000, 50000, 800000, 20000, 10000];
/** How long one speed is tried, and how many whole frames say that it is right. */
const TRIAL = 600, ENOUGH = 2;
const KEPT = 1e6, SHOWN = 400, PORTION = 300, SPAN = 1000, MS = 1e6;
const wait = ms => new Promise(done => setTimeout(done, ms));
/** About so many bits are in a frame with the silence after it; the bits that are put in depend on the bytes. */
const bitsOf = ({ isLong, isRemote, length }) => ((isLong ? 67 : 47) + (isRemote ? 0 : length * 8)) * 1.1;

/** The frames as the list of messages and their meanings take them: they look like those of a decoder. */
class Heard {
    messages = []; #next = 0;
    constructor(format) { this.bus = { kind: 'can', format }; }
    add(frames) { this.messages.push(...frames.map(({ time, id, isLong, isRemote, length, data }) => ({ id: this.#next++, kind: 'can', from: time * MS, to: time * MS, address: id, isLong, isRemote, isRefused: false, isBroken: false, bytes: data, answers: [], count: isRemote ? 0 : length, isOver: true }))); if (this.messages.length > SHOWN) this.messages.splice(0, this.messages.length - SHOWN); }
}

export class RealBus {
    #host; #ways; #adapter = null; #phase = 'closed'; #speed = 0; #error = null; #name = null; #frames = []; #began = 0; #start = 0; #skipped = 0; #record = null; #trial = null; #language = 'auto'; #database = null; #description = null; #format = 'hex'; #timer = null; #run = 0; #isBusy = false;

    /**
     * @param host { changed(state), heard(frame) }: what the panel shows, and every frame as it comes.
     * @param ways { serial, usb }: what the browser has for the ports and for the devices.
     */
    constructor(host, ways = { serial: globalThis.navigator?.serial, usb: globalThis.navigator?.usb }) { this.#host = host; this.#ways = ways; this.#forget(); }

    #forget() { this.#frames = []; this.heard = new Heard(this.#format); this.traffic = new Traffic(this.heard); this.traffic.speak(this.#language); this.traffic.describe(this.#database); this.#record = null; this.#skipped = 0; this.#start = null; this.#began = Date.now() / 1000; }

    get frames() { return this.#frames; }
    get state() {
        const { length } = this.#frames, last = this.#frames.at(-1)?.time ?? 0, isOpen = this.#phase === 'open', now = isOpen && this.#start !== null ? performance.now() - this.#start : last; let count = 0, bits = 0;
        if (isOpen) for (let i = length - 1; i >= 0 && this.#frames[i].time > now - SPAN; i--) { count++; bits += bitsOf(this.#frames[i]); }
        return { hasSerial: !!this.#ways.serial, hasUsb: !!this.#ways.usb, phase: this.#phase, name: this.#name, speed: this.#speed, count: length, kinds: this.traffic.table.size, rate: count, load: this.#speed ? Math.min(100, Math.round(bits / this.#speed * 100 * 1000 / SPAN)) : 0, seconds: last / 1000, record: this.#record, skipped: this.#skipped, language: this.#language, description: this.#description, error: this.#error?.code ?? null, about: this.#error?.about || null };
    }
    #tell() { this.#host.changed(this.state); }

    #take(frame) {
        if (this.#trial) { this.#trial.push(frame); return; } if (this.#phase !== 'open') return;
        // The time of a record goes from its first frame.
        if (this.#start === null) { this.#start = frame.time; this.#began = (Date.now() - (performance.now() - frame.time)) / 1000; } const own = { ...frame, time: Math.max(this.#frames.at(-1)?.time ?? 0, frame.time - this.#start) };
        this.#frames.push(own); if (this.#frames.length > KEPT) { const gone = this.#frames.splice(0, KEPT / 10); this.#skipped += gone.length; } this.heard.add([own]); this.traffic.advance(); this.#host.heard(own);
    }

    /** Opens an adapter. It has to be called at a click: the browser shows its window with the devices. @param way 'serial' or 'usb' @param speed Bits per second, or 0 to find it */
    async connect(way, speed) {
        if (this.#isBusy || this.#adapter) return; this.#isBusy = true; this.#error = null; let port;
        try { port = way === 'usb' ? await this.#ways.usb.requestDevice({ filters: DEVICES }) : await this.#ways.serial.requestPort(); } catch { this.#isBusy = false; this.#tell(); return; }
        const adapter = way === 'usb' ? new GsUsbAdapter(port) : new SlcanAdapter(port), run = ++this.#run, check = () => { if (this.#run !== run) throw new UsbError('stopped'); };
        adapter.heard = frame => { if (this.#adapter === adapter) this.#take(frame); }; adapter.lost = () => { if (this.#adapter !== adapter) return; this.#run++; this.#adapter = null; this.#error = new UsbError('lost'); this.#close(adapter); };
        this.#adapter = adapter; this.#name = adapter.name; this.#speed = 0; this.#phase = 'connecting'; this.#tell();
        try {
            await adapter.connect(); check(); this.#phase = 'searching'; const found = speed || await this.#find(adapter, check); check(); if (speed) { this.#speed = speed; await adapter.listen(speed); check(); }
            this.#speed = found; this.#forget(); this.#phase = 'open'; this.#timer = setInterval(() => this.#tell(), 500);
        } catch (error) { if (this.#run === run) { this.#adapter = null; this.#error = error instanceof UsbError ? error : new UsbError('failed', error.message); await this.#close(adapter); } }
        finally { this.#trial = null; this.#isBusy = false; this.#tell(); }
    }

    /** Listens at one speed after another until whole frames come. An adapter that only listens disturbs nobody, also at a wrong speed. */
    async #find(adapter, check) {
        let isAny = false;
        for (const speed of SPEEDS) {
            this.#speed = speed; this.#tell(); this.#trial = [];
            try { await adapter.listen(speed); } catch (error) { if (error.code === 'speed') continue; throw error; } check(); isAny = true;
            for (const end = performance.now() + TRIAL; performance.now() < end && this.#trial.length < ENOUGH;) { await wait(20); check(); }
            if (this.#trial.length >= ENOUGH) return speed;
        }
        throw new UsbError(isAny ? 'silence' : 'speed', isAny ? '' : '…');
    }

    async #close(adapter) { clearInterval(this.#timer); this.#timer = null; this.#phase = 'closed'; try { await adapter.close(); } catch { /* It is gone. */ } this.#tell(); }
    async disconnect() { const adapter = this.#adapter; if (!adapter) return; this.#run++; this.#adapter = null; this.#error = null; this.#isBusy = true; try { await this.#close(adapter); } finally { this.#isBusy = false; } }

    /** Opens a record instead of the bus. @returns Whether it was one */
    async open(name, bytes) {
        if (this.#isBusy) return false; await this.disconnect(); const log = readLog(textOf(bytes)); this.#error = log ? null : new UsbError('noRecord', name);
        if (log) { this.#forget(); this.#frames = log.frames; this.#skipped = log.skipped; this.#record = name; this.#began = log.began ?? 0; this.#name = null; this.#speed = 0; this.#read(); } this.#tell(); return !!log;
    }
    /** All the frames go through the meanings, portion by portion: the list keeps only the last ones. */
    #read() { for (let i = 0; i < this.#frames.length; i += PORTION) { this.heard.add(this.#frames.slice(i, i + PORTION)); this.traffic.advance(); } }

    get text() { return writeLog(this.#frames, this.#began); }
    clear() { this.#forget(); this.#error = null; this.#tell(); }

    show(format) { this.#format = format; this.heard.bus.format = format; }
    speak(language) { this.#language = language; this.traffic.speak(language); this.#again(); this.#tell(); }
    /** Takes the text of a DBC file, or null. */
    describe(name, text) {
        let isGood = !text; if (text) try { isGood = readDbc(text).messages.length > 0; } catch { /* It is another file. */ }
        this.#error = isGood ? null : new UsbError('noDescription', name); if (isGood) { this.#description = text ? name : null; this.#database = text; this.traffic.describe(text); this.#again(); } this.#tell();
    }
    translate() { this.traffic.translate(); }
    /** Another meaning gives another table, and the table needs all the frames. */
    #again() { if (!this.#frames.length) return; this.heard = new Heard(this.#format); this.traffic = new Traffic(this.heard); this.traffic.speak(this.#language); this.traffic.describe(this.#database); this.#read(); }

    async dispose() { await this.disconnect(); }
}
