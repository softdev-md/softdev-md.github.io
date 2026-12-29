// What a phone does with the services of BLE: it finds them, reads, writes and hears what the board tells by itself. It is the protocol ATT.
const ERROR = 1, FOUND_NOTHING = 0x0a, MTU = 517, low = value => [value & 255, value >> 8 & 255], word = (bytes, at) => bytes[at] | bytes[at + 1] << 8;
const SETTINGS = '2902', TITLE = '2901', hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
/** The troubles that the person has to know by name; the others are told by their numbers. */
const TROUBLES = { 2: 'notReadable', 3: 'notWritable', 5: 'pairing', 8: 'pairing', 12: 'pairing', 15: 'pairing', 13: 'length' };
export const Can = Object.freeze({ read: 2, writeSilently: 4, write: 8, notify: 16, indicate: 32 });

/** @param bytes A name of two or sixteen bytes. */
export const nameOf = bytes => { const text = hex([...bytes].reverse()); return text.length === 32 ? [text.slice(0, 8), text.slice(8, 12), text.slice(12, 16), text.slice(16, 20), text.slice(20)].join('-') : text; };

export class Gatt {
    #send; #host; #queue = []; #isBusy = false; #size = 23;
    /** [{ name, end, items: [{ name, handle, can, title, value, isOn, settings }] }] */
    services = []; isReady = false;

    /** @param host { ready(), heard(item, bytes), failed(reason) } */
    constructor(send, host) { this.#send = send; this.#host = host; }

    start() {
        this.#ask([2, ...low(MTU)], p => { if (p[0] === 3) this.#size = Math.min(MTU, word(p, 1)); this.#findServices(1); });
    }

    item(handle) { return this.services.flatMap(service => service.items).find(item => item.handle === handle) ?? null; }

    read(handle, done) {
        const item = this.item(handle), all = [];
        const more = p => { if (p[0] === ERROR) { if (all.length) finish(); else this.#fail(p); return; } all.push(...p.subarray(1)); if (p.length === this.#size) this.#ask([0x0c, ...low(handle), ...low(all.length)], more); else finish(); };
        const finish = () => { item.value = Uint8Array.from(all); this.#host.heard(item, item.value); done?.(); };
        if (item) this.#ask([0x0a, ...low(handle)], more);
    }

    write(handle, bytes) {
        const item = this.item(handle); if (!item) return;
        if (bytes.length <= this.#size - 3) { if (item.can & Can.write) this.#ask([0x12, ...low(handle), ...bytes], p => this.#fail(p)); else this.#send(Uint8Array.of(0x52, ...low(handle), ...bytes)); return; }
        // A long value goes in parts.
        const step = this.#size - 5, next = at => { if (at >= bytes.length) this.#ask([0x18, 1], p => this.#fail(p)); else this.#ask([0x16, ...low(handle), ...low(at), ...bytes.subarray(at, at + step)], p => { if (p[0] === ERROR) this.#fail(p); else next(at + step); }); };
        next(0);
    }

    /** Asks the board to tell about the changes of a value, or not to. */
    listen(handle, isOn) {
        const item = this.item(handle); if (!item?.settings) return;
        this.#ask([0x12, ...low(item.settings), isOn ? item.can & Can.notify ? 1 : 2 : 0, 0], p => { if (p[0] === ERROR) this.#fail(p); else { item.isOn = isOn; this.#host.changed(); } });
    }

    take(p) {
        const code = p[0];
        if (code === 0x1b || code === 0x1d) { if (code === 0x1d) this.#send(Uint8Array.of(0x1e)); const item = this.item(word(p, 1)); if (item) { item.value = p.slice(3); this.#host.heard(item, item.value); } return; }
        // The board asks the phone: there is nothing to give.
        if (!(code & 1) && code < 0x40) { this.#send(code === 2 ? Uint8Array.of(3, ...low(MTU)) : Uint8Array.of(ERROR, code, p[1] ?? 0, p[2] ?? 0, FOUND_NOTHING)); return; }
        if (!this.#isBusy) return;
        const { done } = this.#queue.shift(); this.#isBusy = false; done(p); this.#next();
    }

    #ask(bytes, done) { this.#queue.push({ bytes: Uint8Array.from(bytes), done }); this.#next(); }
    #next() { if (!this.#isBusy && this.#queue.length) { this.#isBusy = true; this.#send(this.#queue[0].bytes); } }
    #fail(p) { if (p[0] === ERROR) this.#host.failed(TROUBLES[p[4]] ?? 'refused', p[4]); }

    #findServices(from) {
        this.#ask([0x10, ...low(from), 0xff, 0xff, 0x00, 0x28], p => {
            let last = 0; if (p[0] === 0x11) for (let at = 2; at + p[1] <= p.length; at += p[1]) this.services.push({ name: nameOf(p.subarray(at + 4, at + p[1])), start: word(p, at), end: last = word(p, at + 2), items: [] });
            if (last && last < 0xffff) this.#findServices(last + 1); else this.#findItems(0, this.services[0]?.start);
        });
    }

    #findItems(index, from) {
        const service = this.services[index]; if (!service) { this.#findSettings(this.services.flatMap(item => item.items.map((entry, i) => ({ entry, end: (item.items[i + 1]?.place ?? item.end + 1) - 1 })))); return; }
        const next = () => this.#findItems(index + 1, this.services[index + 1]?.start); if (from > service.end) { next(); return; }
        this.#ask([8, ...low(from), ...low(service.end), 0x03, 0x28], p => {
            if (p[0] !== 9) { next(); return; }
            let last = from; for (let at = 2; at + p[1] <= p.length; at += p[1]) { last = word(p, at); service.items.push({ place: last, can: p[at + 2], handle: word(p, at + 3), name: nameOf(p.subarray(at + 5, at + p[1])), title: '', value: null, isOn: false, settings: 0 }); }
            this.#findItems(index, last + 1);
        });
    }

    #findSettings(rest) {
        const [first, ...others] = rest; if (!first) { this.isReady = true; this.#host.ready(); return; }
        const { entry, end } = first; let from = entry.handle + 1;
        const look = () => { if (from > end) { this.#findSettings(others); return; } this.#ask([4, ...low(from), ...low(end)], p => {
            if (p[0] !== 5) { this.#findSettings(others); return; }
            const size = p[1] === 1 ? 4 : 18; for (let at = 2; at + size <= p.length; at += size) { const handle = word(p, at), name = nameOf(p.subarray(at + 2, at + size)); from = handle + 1; if (name === SETTINGS) entry.settings = handle; if (name === TITLE) entry.titled = handle; }
            look();
        }); };
        const { titled } = entry; if (titled) this.#findSettings(others); else look();
    }
}
