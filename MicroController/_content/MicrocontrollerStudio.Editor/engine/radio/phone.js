// The phone of the person: it sees the boards that are on the air, joins one of them and talks to it, through the services of BLE or through a serial port of
// classic Bluetooth.
import { Reason } from './air.js';
import { Can, Gatt, nameOf } from './gatt.js';
import { Pairing } from './pairing.js';
import { SerialPort } from './serial.js';

const NAME = 'Phone', ATT = 4, MANAGEMENT = 5, SAFETY = 6, MOST = 200, SHOWN = 512;
/** The service that many sketches use as a serial port, and its two values: what the board hears and what it says. */
const UART = '6e400001-b5a3-f393-e0a9-e50e24dcca9e', TO_BOARD = UART.replace('0001', '0002'), FROM_BOARD = UART.replace('0001', '0003');

/** The parts of an advertisement: [type, bytes]. */
function* partsOf(data) { for (let at = 0; at < data.length && data[at]; at += data[at] + 1) yield [data[at + 1], data.slice(at + 2, at + 1 + data[at])]; }

function read(advert) {
    let name = ''; const services = [], add = (bytes, size) => { for (let at = 0; at + size <= bytes.length; at += size) services.push(nameOf(bytes.slice(at, at + size))); };
    for (const [type, bytes] of [...partsOf(advert.data), ...partsOf(advert.response)]) if (type === 9 || type === 8 && !name) name = new TextDecoder().decode(Uint8Array.from(bytes)); else if (type === 2 || type === 3) add(bytes, 2); else if (type === 6 || type === 7) add(bytes, 16);
    return { name, services };
}

const nameBytes = [...new TextEncoder().encode(NAME)], isText = bytes => !/[\0-\x08\x0e-\x1f\x7f]|\ufffd/.test(new TextDecoder().decode(bytes));

export class Phone {
    #air; #now; #link = null; #wish = null; #talk = null; #words = []; #trouble = null; #buffer = null; #told = '';
    address = '5C:0E:8B:53:54:01'; name = NAME; isListening = false; isCallable = false; isSimple = true; features = [0x1f, 0x02, 0x06, 0x7e, 0xd8, 0x1d, 0x5b, 0x83];
    advert = { type: 3, address: this.address, isRandom: false, data: [2, 1, 6, nameBytes.length + 1, 9, ...nameBytes], response: [] };
    card = { group: [0x0c, 0x02, 0x5a], eir: [nameBytes.length + 1, 9, ...nameBytes] };

    constructor(air, now) { this.#air = air; this.#now = now; air.add(this); }

    // ───────── The hands of the person

    connect(address, isClassic) {
        this.disconnect(); this.#words = []; this.#trouble = null;
        const wish = this.#wish = { address, isClassic, isRandom: false, isOver: false, name: this.#devices.find(item => item.address === address && item.isClassic === isClassic)?.name ?? '' };
        if (isClassic) this.#air.call(this, address); else this.#air.join(this, wish);
    }

    disconnect() {
        if (this.#wish) { this.#wish.isOver = true; this.#wish = null; }
        const link = this.#link; if (!link) return; this.#talk?.close?.(); this.#link = this.#talk = null; this.#air.end(link, this);
    }

    read(handle) { this.#trouble = null; this.#talk?.read?.(handle); }
    listen(handle, isOn) { this.#trouble = null; this.#talk?.listen?.(handle, isOn); }
    write(handle, bytes) { this.#trouble = null; const item = this.#talk?.item?.(handle); if (item) { this.#talk.write(handle, bytes); this.#note(true, item.name, bytes); } }

    /** Says something through the serial port, or through the service that takes its place. */
    say(bytes) {
        const talk = this.#talk; if (!talk || !bytes.length) return;
        if (talk instanceof SerialPort) { talk.say(bytes); this.#note(true, null, bytes); return; }
        const item = talk.services.flatMap(service => service.items).find(entry => entry.name === TO_BOARD); if (item) { talk.write(item.handle, bytes); this.#note(true, null, bytes); }
    }

    // ───────── The air

    heard() { }
    called(link) { this.#air.refuse(link, Reason.refused); }
    missed() { this.#wish = null; this.#trouble = { code: 'noAnswer', value: 0 }; }

    joined(link) {
        const wish = this.#wish; if (!wish || wish.isClassic !== link.isClassic) { this.#air.end(link, this); return; }
        const send = (channel, bytes) => this.#air.carry(link, this, true, Uint8Array.of(bytes.length & 255, bytes.length >> 8, channel & 255, channel >> 8, ...bytes));
        const mine = run => (...values) => { if (this.#link === link) run(...values); };
        this.#wish = null; this.#link = link; this.name = NAME; this.#buffer = null; this.state = { address: wish.address, name: wish.name, isReady: false };
        const failed = mine((code, value = 0) => { this.#trouble = { code, value }; if (link.isClassic) this.disconnect(); });
        this.#talk = link.isClassic ? new SerialPort(send, { ready: mine(() => { this.state.isReady = true; }), heard: mine(bytes => this.#hear(bytes)), failed })
            : new Gatt(bytes => send(ATT, bytes), {
                changed() { }, failed, heard: mine((item, bytes) => this.#note(false, item.name === FROM_BOARD ? null : item.name, bytes)),
                ready: mine(() => { this.state.isReady = true; const item = this.#talk.services.flatMap(service => service.items).find(entry => entry.name === FROM_BOARD); if (item) this.#talk.listen(item.handle, true); }),
            });
        this.#air.after(30e6, mine(() => {
            if (!link.isClassic) { this.#talk.start(); return; }
            // A phone makes a pair with a device before it opens a port.
            const pairing = new Pairing(link); link.second.pairedBy(link, pairing); pairing.begin(this);
        }));
    }

    /** The board has agreed to be a pair, or has not. */
    paired(link, status) {
        if (link !== this.#link) return; if (status) { this.#trouble = { code: 'refusedPair', value: status }; this.disconnect(); return; }
        link.isSafe = true; link.second.madeSafe(link, 1); this.#talk.start();
    }

    ended(link, reason) { if (link === this.#link) { this.#link = this.#talk = null; this.#trouble ??= { code: 'left', value: reason }; } }

    take(link, isStart, bytes) {
        if (link !== this.#link) return;
        const all = this.#buffer = isStart || !this.#buffer ? bytes : Uint8Array.of(...this.#buffer, ...bytes); if (all.length < 4) return;
        const length = all[0] | all[1] << 8, channel = all[2] | all[3] << 8; if (all.length < length + 4) return;
        const message = all.slice(4, length + 4); this.#buffer = null;
        if (link.isClassic) this.#talk.take(channel, message);
        else if (channel === ATT) this.#talk.take(message);
        // The board wants other times for the link: let it have them.
        else if (channel === MANAGEMENT && message[0] === 0x12) this.#air.carry(link, this, true, Uint8Array.of(6, 0, MANAGEMENT, 0, 0x13, message[1], 2, 0, 0, 0));
        else if (channel === SAFETY && message[0] === 0x0b) this.#trouble = { code: 'pairing', value: 0 };
    }

    // ───────── What the panel shows

    /** The bytes of a serial port come as they like: they are joined until the end of a line. */
    #hear(bytes) {
        const last = this.#words.at(-1), end = last?.bytes.at(-1);
        if (last && !last.isMine && end !== 10 && last.bytes.length + bytes.length <= SHOWN) { last.bytes = Uint8Array.of(...last.bytes, ...bytes); this.#split(); } else this.#note(false, null, bytes);
        if (last?.isMine !== true) return; this.#split();
    }

    #split() { const last = this.#words.at(-1), at = last.bytes.indexOf(10); if (at >= 0 && at < last.bytes.length - 1) { const rest = last.bytes.slice(at + 1); last.bytes = last.bytes.slice(0, at + 1); this.#note(false, null, rest); this.#split(); } }

    #note(isMine, name, bytes) { this.#words.push({ time: this.#now(), isMine, name, bytes: bytes.slice(0, SHOWN) }); if (this.#words.length > MOST) this.#words.shift(); }

    get #devices() {
        return this.#air.stations.filter(station => station !== this).flatMap(station => {
            const { advert, card } = station, result = [];
            if (card) result.push({ address: station.address, name: station.name, isClassic: true, canJoin: station.isCallable, services: [] });
            if (advert) { const { name, services } = read(advert); result.push({ address: advert.address, name, isClassic: false, canJoin: advert.type === 0, services }); }
            return result;
        });
    }

    /** Everything that the panel shows, or null when nothing has changed since the last question. */
    view() {
        const talk = this.#talk, wish = this.#wish, valueOf = bytes => ({ text: isText(bytes) ? new TextDecoder().decode(bytes) : null, hex: Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join(' ') });
        const services = (talk?.isReady ? talk.services : []).map(({ name, items }) => ({ name, items: items.map(({ name: title, handle, can, value, isOn, settings }) => ({ name: title, handle, canRead: (can & Can.read) > 0, canWrite: (can & (Can.write | Can.writeSilently)) > 0, canTell: settings > 0 && (can & (Can.notify | Can.indicate)) > 0, isOn, value: value && valueOf(value) })) }));
        const view = {
            devices: this.#devices, services, trouble: this.#trouble,
            link: wish ? { address: wish.address, name: wish.name, isClassic: wish.isClassic, isReady: false } : this.#link ? { ...this.state, isClassic: this.#link.isClassic } : null,
            canSay: talk instanceof SerialPort ? this.state.isReady : services.some(service => service.name === UART),
            words: this.#words.map(({ time, isMine, name, bytes }) => ({ time, isMine, name, ...valueOf(bytes) })),
        };
        const text = JSON.stringify(view); if (text === this.#told) return null; this.#told = text; return view;
    }
}
