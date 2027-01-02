// Adapters with the firmware candleLight and those that speak as it does: CANable, CANtact, cannectivity. Linux calls the protocol gs_usb. The browser talks to them by itself, without a driver of a serial port.
// Nothing here can send a frame into the bus: the channel starts only to listen, and nothing is written into the endpoint for frames.
import { UsbError } from '../usb/line.js';
import { Clock } from './clock.js';

/** The same as in the driver of Linux. */
export const DEVICES = [[0x1d50, 0x606f], [0x1209, 0x2323], [0x1cd2, 0x606f], [0x16d0, 0x10b8], [0x16d0, 0x0f30], [0x1209, 0xca01]].map(([vendorId, productId]) => ({ vendorId, productId }));
const ASK = { format: 0, timing: 1, mode: 2, limits: 4, config: 5 }, STOP = 0, START = 1, ONLY_LISTEN = 1, STAMPS = 1 << 4, ORDER = 0xbeef;
const RECEIVED = 0xffffffff, LONG = 0x80000000, REMOTE = 0x40000000, FAULT = 0x20000000, LOST = 1, IS_FD = 2, HEAD = 12, TURN = 2 ** 32 / 1000, WAITING = 8, SAMPLE = .875;

/**
 * Divides a bit into parts of the clock: as near to the speed as it goes, the sample at 87.5 % as J1939 and CANopen want, and then as many parts as possible.
 * @param limits { clock, tseg1: [least, most], tseg2: [least, most], sjw, brp: [least, most, step] }
 * @returns { brp, tseg1, tseg2, sjw } or null when the clock cannot give the speed
 */
export function timingOf({ clock, tseg1, tseg2, sjw, brp }, speed) {
    let best = null;
    for (let divider = brp[0]; divider <= brp[1]; divider += Math.max(1, brp[2])) {
        const parts = Math.round(clock / divider / speed); if (parts < 1 + tseg1[0] + tseg2[0]) break; if (parts > 1 + tseg1[1] + tseg2[1]) continue; const error = Math.abs(clock / divider / parts / speed - 1); if (error > .005) continue;
        const last = Math.min(tseg2[1], Math.max(tseg2[0], Math.round(parts * (1 - SAMPLE)))), first = parts - 1 - last; if (first < tseg1[0] || first > tseg1[1]) continue;
        const score = error * 1e3 + Math.abs((1 + first) / parts - SAMPLE) - parts * 1e-5; if (!best || score < best.score) best = { score, brp: divider, tseg1: first, tseg2: last, sjw: Math.min(sjw, last, 4) };
    }
    if (!best) return null; const { score, ...timing } = best; return timing;
}

/** The frames in a packet of the adapter. @returns A list of { id, isLong, isRemote, length, data, stamp, isFault, isLate } */
export function readPacket(view, hasStamps) {
    const size = HEAD + 8 + (hasStamps ? 4 : 0), result = [];
    for (let at = 0; at + size <= view.byteLength; at += size) {
        const echo = view.getUint32(at, true), id = view.getUint32(at + 4, true), length = view.getUint8(at + 8), flags = view.getUint8(at + 10); if (echo !== RECEIVED || flags & IS_FD || length > 8) continue;
        const isLong = (id & LONG) !== 0, isRemote = (id & REMOTE) !== 0;
        result.push({ id: isLong ? id & 0x1fffffff : id & 0x7ff, isLong, isRemote, length, data: isRemote ? [] : Array.from({ length }, (_, i) => view.getUint8(at + HEAD + i)), stamp: hasStamps ? view.getUint32(at + HEAD + 8, true) / 1000 : null, isFault: (id & FAULT) !== 0, isLate: (flags & LOST) !== 0 });
    }
    return result;
}

export class GsUsbAdapter {
    #device; #number = 0; #input = 1; #size = 64; #limits = null; #hasStamps = false; #clock = null; #isOpen = false; #isListening = false; #isGone = false; #works = [];
    heard = null; lost = null;
    /** How many errors of the bus the adapter has told of, and how often it was too slow. */
    faults = 0; late = 0;

    constructor(device) { this.#device = device; }
    get port() { return this.#device; }
    get name() { const { productName, vendorId, productId } = this.#device; return productName || `USB (${vendorId.toString(16).padStart(4, '0')}:${productId.toString(16).padStart(4, '0')})`; }
    get version() { return 'gs_usb'; }

    async #put(request, value, index, words) { const data = new DataView(new ArrayBuffer(words.length * 4)); words.forEach((word, i) => data.setUint32(i * 4, word, true)); const { status } = await this.#device.controlTransferOut({ requestType: 'vendor', recipient: 'interface', request, value, index }, data.buffer); if (status !== 'ok') throw new UsbError('refused'); }
    async #get(request, value, index, size) { const { status, data } = await this.#device.controlTransferIn({ requestType: 'vendor', recipient: 'interface', request, value, index }, size); if (status !== 'ok' || data.byteLength < size) throw new UsbError('refused'); return i => data.getUint32(i * 4, true); }

    async connect() {
        const device = this.#device; try { await device.open(); if (!device.configuration) await device.selectConfiguration(1); } catch (error) { throw new UsbError('busy', error.message); }
        const found = device.configuration.interfaces.map(item => ({ item, ends: item.alternates[0].endpoints.filter(({ type }) => type === 'bulk') })).find(({ ends }) => ends.some(end => end.direction === 'in') && ends.some(end => end.direction === 'out')); if (!found) { await device.close(); throw new UsbError('noAdapter'); }
        const end = found.ends.find(({ direction }) => direction === 'in'); this.#number = found.item.interfaceNumber; this.#input = end.endpointNumber; this.#size = end.packetSize;
        try { await device.claimInterface(this.#number); } catch (error) { await device.close().catch(() => {}); throw new UsbError('busy', error.message); } this.#isOpen = true;
        await this.#put(ASK.format, 1, this.#number, [ORDER]); await this.#get(ASK.config, 1, this.#number, 12); const word = await this.#get(ASK.limits, 0, 0, 40);
        this.#limits = { features: word(0), clock: word(1), tseg1: [word(2), word(3)], tseg2: [word(4), word(5)], sjw: word(6), brp: [word(7), word(8), word(9)] };
        if (!(this.#limits.features & ONLY_LISTEN)) throw new UsbError('notSilent', this.name);
    }

    async listen(speed) {
        await this.#stop(); const timing = timingOf(this.#limits, speed); if (!timing) throw new UsbError('speed', `${speed / 1000}`);
        this.#hasStamps = (this.#limits.features & STAMPS) !== 0; this.#clock = new Clock(TURN); this.faults = 0;
        // The part before the sample is given in two pieces; the adapter adds them.
        const before = timing.tseg1 > 1 ? 1 : 0; await this.#put(ASK.timing, 0, 0, [before, timing.tseg1 - before, timing.tseg2, timing.sjw, timing.brp]);
        await this.#put(ASK.mode, 0, 0, [START, ONLY_LISTEN | (this.#hasStamps ? STAMPS : 0)]); this.#isListening = true;
        // Several requests wait at once, so that nothing is lost between them. They come back in their order.
        if (!this.#works.length) this.#works = Array.from({ length: WAITING }, () => this.#read());
    }

    async #read() {
        while (this.#isOpen) {
            let result; try { result = await this.#device.transferIn(this.#input, this.#size); } catch { if (this.#isOpen && !this.#isGone) { this.#isGone = true; this.#isOpen = false; this.lost?.(); } return; }
            if (result.status === 'stall') { try { await this.#device.clearHalt('in', this.#input); } catch { /* The next request tells. */ } continue; } if (!result.data || !this.#isListening) continue;
            const now = performance.now(); for (const { stamp, isFault, isLate, ...frame } of readPacket(result.data, this.#hasStamps)) { if (isLate) this.late++; if (isFault) { this.faults++; continue; } this.heard?.({ ...frame, time: stamp === null ? now : this.#clock.at(stamp, now) }); }
        }
    }
    async #stop() { if (!this.#isListening) return; this.#isListening = false; await this.#put(ASK.mode, 0, 0, [STOP, 0]); }

    async close() {
        if (this.#device.opened) { try { await this.#stop(); } catch { /* It is gone. */ } } this.#isOpen = false;
        // Closing ends the requests that wait.
        try { await this.#device.close(); } catch { /* The same. */ } await Promise.all(this.#works); this.#works = [];
    }
}
