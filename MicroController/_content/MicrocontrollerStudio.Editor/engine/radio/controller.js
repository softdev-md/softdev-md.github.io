// The Bluetooth controller of an ESP32: it answers the commands of HCI that the library in the firmware gives, for BLE and for classic Bluetooth.
// The numbers are from the Bluetooth Core Specification 5.4, volume 4, part E.
import { encryptBlock } from '../internet/crypto.js';
import { addressOf, bytesOf, Reason } from './air.js';
import { Pairing } from './pairing.js';

const COMMAND = 1, DATA = 2, EVENT = 4, LOW = 0x3e, OK = 0, UNKNOWN = 0x01, NO_LINK = 0x02, BAD = 0x12, BUSY = 0x0c, MS = 1e6;
/** A packet has to fit into the buffer that the bridge has in the memory of the chip. */
const LE_LENGTH = 251, CLASSIC_LENGTH = 480, PACKETS = 8, SECOND = 1280 * MS, LIST = 10;
/** Classic Bluetooth without voice, without the roles changing places and without sleep; the last bits say that BLE and the simple pairing are there. */
const FEATURES = { esp32: [0x1f, 0x02, 0x06, 0x7e, 0xd8, 0x1d, 0x5b, 0x83], esp32s3: [0, 0, 0, 0, 0x60, 0, 0, 0x80], esp32c3: [0, 0, 0, 0, 0x60, 0, 0, 0x80] };
const COMMANDS = [[0, 0x20], [2, 0xe0], [5, 0xd0], [7, 0xab], [10, 0xf0], [14, 0xf8], [15, 0x22], [18, 8], [22, 4], [25, 0xf7], [26, 0xff], [27, 0xff], [28, 8], [34, 0xf8], [35, 7], [39, 4]];

/** These commands only set something that does not matter here. */
const SILENT = new Set([
    0x080f, 0x0c01, 0x0c05, 0x0c0a, 0x0c16, 0x0c18, 0x0c1c, 0x0c1e, 0x0c22, 0x0c26, 0x0c2f, 0x0c31, 0x0c33, 0x0c3a, 0x0c43, 0x0c47, 0x0c5b, 0x0c63, 0x0c6d, 0x0c7a, 0x2001, 0x2010, 0x2011, 0x2012, 0x2014, 0x2024,
    0x202d, 0x202e, 0xfc82, 0xfd09, 0xfd0a, 0xfd0c, 0xfd0e, 0xfd12, 0xfd16, 0xfd82]);
/** These ones give the number of the link back. */
const OF_LINK = new Set([0x080d, 0x0811, 0x0c08, 0x0c28, 0x0c37, 0x2022]);
/** These ones name the other station and get its address back. */
const OF_PEER = new Set([0x040b, 0x040c, 0x040d, 0x040e, 0x042b, 0x042c, 0x042d, 0x042e, 0x042f, 0x0434]);

const word = (bytes, at) => bytes[at] | bytes[at + 1] << 8, low = value => [value & 255, value >> 8 & 255];
const same = (one, two) => one.length === two.length && one.every((byte, i) => byte === two[i]);

export class Controller {
    #air; #give; #kind; #links = new Map(); #next = 1; #advert = null; #scan = null; #heard = new Set(); #joining = null; #calls = new Map(); #search = null; #random = 0x32535045n; #resolving = []; #pairing = new Map();
    address; name = ''; isJoining = false;

    /** @param give Takes a packet for the firmware. @param note Hears about commands that are not known here. */
    constructor(air, kind, address, give, note) { this.#air = air; this.#kind = kind; this.address = address; this.#give = give; this.note = note; this.#clear(); air.add(this); }

    /** The firmware has started anew. */
    reset() { for (const link of [...this.#links.values()]) { this.#air.end(link, this, Reason.timeout); this.#pairing.get(link)?.end(); } this.#clear(); }

    #clear() {
        if (this.#joining) this.#joining.isOver = true; this.#links.clear(); this.#next = 1; this.#advert = this.#scan = this.#search = this.#joining = null; this.isJoining = false; this.#calls.clear(); this.#pairing.clear(); this.#resolving = [];
        this.settings = { random: '00:00:00:00:00:00', type: 0, own: 0, data: [], response: [], isActive: false, group: [0, 0, 0], eir: [], scan: 0, mode: 0, isSimple: false, local: new Uint8Array(248), leHost: 0 };
        this.name = '';
    }

    // ───────── What the others see

    get advert() { return this.#advert; }
    get isListening() { return this.#scan !== null; }
    get isCallable() { return (this.settings.scan & 2) !== 0; }
    get card() { return this.settings.scan & 1 ? { group: this.settings.group, eir: this.settings.eir } : null; }
    get isSimple() { return this.settings.isSimple; }
    get features() { return FEATURES[this.#kind]; }

    heard(advert) {
        const { type, address, isRandom, data, response } = advert, scan = this.#scan, key = [address, data, response].join();
        if (scan.isOnce) { if (this.#heard.has(key)) return; this.#heard.add(key); }
        const report = (kind, bytes) => this.#low(0x02, 1, kind, isRandom ? 1 : 0, ...bytesOf(address), bytes.length, ...bytes, 0xcc);
        report(type, data); if (this.settings.isActive && type !== 3) report(4, response);
    }

    called(link) {
        const { address } = link.first; this.#calls.set(address, link);
        this.#event(0x04, ...bytesOf(address), ...(link.first.settings?.group ?? [0x0c, 0x02, 0x5a]), 1);
    }

    joined(link) {
        const handle = this.#next++, other = link.other(this); this.#links.set(handle, link);
        if (link.isClassic) { this.#calls.delete(other.address); this.#event(0x03, OK, ...low(handle), ...bytesOf(other.address), 1, 0); return; }
        const isFirst = link.first === this, seen = isFirst ? this.#joining : null; if (isFirst) { this.isJoining = false; this.#joining = null; } else this.#advert = null;
        const isRandom = seen ? seen.isRandom : other.isRandom ?? false, address = seen ? seen.address : isRandom ? other.settings?.random ?? other.address : other.address;
        this.#low(0x01, OK, ...low(handle), isFirst ? 0 : 1, isRandom ? 1 : 0, ...bytesOf(address), 24, 0, 0, 0, 0xf4, 1, 0);
    }

    ended(link, reason) { const handle = this.handleOf(link); if (handle === null) return; this.#pairing.get(link)?.end(); this.#pairing.delete(link); this.#links.delete(handle); this.#event(0x05, OK, ...low(handle), reason); }

    missed(address, reason) { this.#event(0x03, reason, 0, 0, ...bytesOf(address), 1, 0); }

    take(link, isStart, bytes) {
        const handle = this.handleOf(link), most = link.isClassic ? CLASSIC_LENGTH : LE_LENGTH; if (handle === null) return;
        for (let at = 0; at < bytes.length; at += most) { const part = bytes.subarray(at, at + most); this.#give(Uint8Array.of(DATA, handle & 255, handle >> 8 | (isStart && !at ? 0x20 : 0x10), ...low(part.length), ...part)); }
    }

    handleOf(link) { for (const [handle, item] of this.#links) if (item === link) return handle; return null; }

    /** An event about pairing, it comes from the other end. */
    tell(code, ...bytes) { this.#event(code, ...bytes); }
    tellLow(code, ...bytes) { this.#low(code, ...bytes); }

    // ───────── What the firmware sends

    /** @param packet With its type in the first byte. */
    send(packet) {
        if (packet[0] === COMMAND && packet.length >= 4 && packet.length === 4 + packet[3]) this.#command(word(packet, 1), packet.subarray(4));
        else if (packet[0] === DATA && packet.length >= 5) this.#data(packet);
    }

    #data(packet) {
        const handle = word(packet, 1) & 0xfff, link = this.#links.get(handle); if (!link) return;
        this.#air.carry(link, this, (packet[2] >> 4 & 3) !== 1, packet.slice(5), () => this.#event(0x13, 1, ...low(handle), 1, 0));
    }

    #event(code, ...bytes) { this.#give(Uint8Array.of(EVENT, code, bytes.length, ...bytes)); }
    #low(code, ...bytes) { this.#event(LOW, code, ...bytes); }

    #command(code, p) {
        const settings = this.settings, done = (...bytes) => this.#event(0x0e, 1, ...low(code), ...bytes), begun = (status = OK) => this.#event(0x0f, status, 1, ...low(code));
        const link = this.#links.get(word(p, 0)), ofLink = run => { if (!link) { begun(NO_LINK); return; } begun(); run(link, word(p, 0)); };
        if (SILENT.has(code)) { done(OK); return; }
        if (OF_LINK.has(code)) { done(link ? OK : NO_LINK, p[0], p[1]); return; }
        if (OF_PEER.has(code)) { const address = addressOf(p.subarray(0, 6)); done(OK, ...p.subarray(0, 6)); this.#pairingWith(address)?.answer(this, code, p.subarray(6)); return; }
        switch (code) {
            // ── The links
            case 0x0401: begun(); this.#look(p[3], p[4]); break;
            case 0x0402: this.#search = null; done(OK); break;
            case 0x0405: begun(); this.#air.call(this, addressOf(p.subarray(0, 6))); break;
            case 0x0408: done(OK, ...p.subarray(0, 6)); break;
            case 0x0406: ofLink((item, handle) => { this.#pairing.get(item)?.end(); this.#pairing.delete(item); this.#links.delete(handle); this.#air.end(item, this, p[2]); this.#event(0x05, OK, ...low(handle), Reason.bySelf); }); break;
            case 0x0409: case 0x040a: {
                const address = addressOf(p.subarray(0, 6)), call = this.#calls.get(address); if (!call) { begun(NO_LINK); break; }
                begun(); if (code === 0x0409) this.#air.accept(call); else { this.#calls.delete(address); this.#air.refuse(call, p[6]); }
                break;
            }
            case 0x040f: ofLink((_, handle) => this.#event(0x1d, OK, ...low(handle), p[2], p[3])); break;
            case 0x0411: ofLink(item => this.#pair(item).begin(this)); break;
            case 0x0413: ofLink((item, handle) => { item.isSafe = p[2] === 1; this.#event(0x08, OK, ...low(handle), p[2]); item.other(this).madeSafe?.(item, p[2]); }); break;
            case 0x0419: {
                begun(); const address = addressOf(p.subarray(0, 6)), found = this.#air.stations.find(station => station !== this && station.address === address), name = new Uint8Array(248);
                name.set(new TextEncoder().encode(found?.name ?? '').subarray(0, 247));
                this.#air.after(20 * MS, () => this.#event(0x07, found ? OK : Reason.pageTimeout, ...p.subarray(0, 6), ...name));
                break;
            }
            case 0x041a: done(OK, ...p.subarray(0, 6)); break;
            case 0x041b: ofLink((item, handle) => this.#event(0x0b, OK, ...low(handle), ...item.other(this).features)); break;
            case 0x041c: ofLink((item, handle) => this.#event(0x23, OK, ...low(handle), p[2], 1, ...(p[2] ? [item.other(this).isSimple ? 1 : 0, 0, 0, 0, 0, 0, 0, 0] : item.other(this).features))); break;
            case 0x041d: ofLink((_, handle) => this.#event(0x0c, OK, ...low(handle), 8, 0x60, 0, 0, 0)); break;
            case 0x041f: ofLink((_, handle) => this.#event(0x1c, OK, ...low(handle), 0, 0)); break;
            case 0x0807: ofLink((_, handle) => this.#event(0x0d, OK, ...low(handle), 0, ...p.subarray(3, 20))); break;
            case 0x0809: done(link ? OK : NO_LINK, p[0], p[1], link?.first === this ? 0 : 1); break;
            case 0x080c: done(link ? OK : NO_LINK, p[0], p[1], 0, 0); break;
            case 0x080e: done(OK, 0, 0); break;
            // ── The controller itself
            case 0x0c03: this.reset(); done(OK); break;
            case 0x0c0d: done(OK, 0, 0, 0, 0); break;
            case 0x0c12: done(OK, 0, 0); break;
            case 0x0c13: settings.local = p.slice(); this.name = new TextDecoder().decode(p.subarray(0, p.indexOf(0) < 0 ? p.length : p.indexOf(0))); done(OK); break;
            case 0x0c14: done(OK, ...settings.local); break;
            case 0x0c19: done(OK, settings.scan); break;
            case 0x0c1a: settings.scan = p[0]; done(OK); break;
            case 0x0c23: done(OK, ...settings.group); break;
            case 0x0c24: settings.group = [...p]; done(OK); break;
            case 0x0c25: done(OK, 0x60, 0); break;
            case 0x0c2d: done(link ? OK : NO_LINK, p[0], p[1], 0); break;
            case 0x0c35: break;
            case 0x0c45: settings.mode = p[0]; done(OK); break;
            case 0x0c52: { let end = 1; while (end < p.length && p[end]) end += p[end] + 1; settings.eir = [...p.subarray(1, end)]; done(OK); break; }
            case 0x0c56: settings.isSimple = p[0] === 1; done(OK); break;
            case 0x0c58: done(OK, 0); break;
            case 0x1001: done(OK, 8, 0, 0, 8, 0x60, 0, 0, 0); break;
            case 0x1002: { const table = new Array(64).fill(0); for (const [at, bits] of COMMANDS) table[at] = bits; done(OK, ...table); break; }
            case 0x1003: done(OK, ...this.features); break;
            case 0x1004: if (p[0] > 1) done(BAD); else done(OK, p[0], 1, ...(p[0] ? [(settings.isSimple ? 1 : 0) | 2, 0, 0, 0, 0, 0, 0, 0] : this.features)); break;
            case 0x1005: done(OK, ...low(this.#kind === 'esp32' ? CLASSIC_LENGTH : LE_LENGTH), 0, ...low(PACKETS), 0, 0); break;
            case 0x1009: done(OK, ...bytesOf(this.address)); break;
            case 0x1405: done(link ? OK : NO_LINK, p[0], p[1], 0xcc); break;
            // ── BLE
            case 0x2002: done(OK, ...low(LE_LENGTH), PACKETS); break;
            case 0x2003: done(OK, 0x41, 0, 0, 0, 0, 0, 0, 0); break;
            case 0x2005: settings.random = addressOf(p.subarray(0, 6)); done(OK); break;
            case 0x2006: settings.type = p[4]; settings.own = p[5]; done(OK); break;
            case 0x2007: done(OK, 0); break;
            case 0x2008: case 0x2009: settings[code === 0x2008 ? 'data' : 'response'] = [...p.subarray(1, 1 + Math.min(31, p[0]))]; done(OK); if (this.#advert) this.#speak(); break;
            case 0x200a: if (p[0]) this.#speak(); else this.#advert = null; done(OK); break;
            case 0x200b: settings.isActive = p[0] === 1; done(OK); break;
            case 0x200c: this.#scan = p[0] ? { isOnce: p[1] === 1 } : null; this.#heard.clear(); done(OK); if (p[0]) this.#air.wake(); break;
            case 0x200d:
                if (this.isJoining) { begun(BUSY); break; }
                begun(); this.#joining = { isRandom: (p[5] & 1) === 1, address: addressOf(p.subarray(6, 12)), isOver: false }; this.isJoining = true; this.#air.join(this, this.#joining);
                break;
            case 0x200e: {
                if (!this.isJoining) { done(BUSY); break; }
                const { isRandom, address } = this.#joining; this.#joining.isOver = true; this.isJoining = false; this.#joining = null; done(OK); this.#low(0x01, NO_LINK, 0, 0, 0, isRandom ? 1 : 0, ...bytesOf(address), 0, 0, 0, 0, 0, 0, 0);
                break;
            }
            case 0x200f: done(OK, LIST); break;
            case 0x2013: ofLink((item, handle) => { const change = [...p.subarray(4, 6), ...p.subarray(6, 10)]; this.#low(0x03, OK, ...low(handle), ...change); item.other(this).tuned?.(item, change); }); break;
            case 0x2015: done(link ? OK : NO_LINK, p[0], p[1], 0xff, 0xff, 0xff, 0xff, 0x1f); break;
            case 0x2016: ofLink((_, handle) => this.#low(0x04, OK, ...low(handle), 0x01, 0, 0, 0, 0, 0, 0, 0)); break;
            case 0x2017: done(OK, ...encryptBlock(p.slice(0, 16).reverse(), p.slice(16, 32).reverse()).reverse()); break;
            case 0x2018: { const bytes = []; for (let i = 0; i < 8; i++) { let r = this.#random; r ^= r << 13n & 0xffffffffffffffffn; r ^= r >> 7n; r ^= r << 17n & 0xffffffffffffffffn; this.#random = r; bytes.push(Number(r >> 24n & 255n)); } done(OK, ...bytes); break; }
            // The one who has begun asks the other one for the key they agreed on.
            case 0x2019: ofLink(item => { item.key = [...p.subarray(12, 28)]; item.other(this).askedForKey?.(item, p.subarray(2, 12)); }); break;
            case 0x201a: case 0x201b: done(link ? OK : NO_LINK, p[0], p[1]); if (link) this.#agree(link, code === 0x201a ? [...p.subarray(2, 18)] : null); break;
            case 0x201c: done(OK, 0xff, 0x07, 0, 0, 0, 0, 0, 0); break;
            case 0x2023: done(OK, 27, 0, 0x48, 1); break;
            case 0x202f: done(OK, 27, 0, 0x48, 1, 27, 0, 0x48, 1); break;
            // The list of the friends whose addresses change.
            case 0x2027: { const entry = p.slice(0, 7), isKnown = this.#resolving.some(item => same(item, entry)); if (!isKnown) this.#resolving.push(entry); done(isKnown ? BAD : OK); break; }
            case 0x2028: { const at = this.#resolving.findIndex(item => same(item, p.subarray(0, 7))); if (at >= 0) this.#resolving.splice(at, 1); done(at < 0 ? NO_LINK : OK); break; }
            case 0x2029: this.#resolving = []; done(OK); break;
            case 0x202a: done(OK, LIST); break;
            case 0x202b: case 0x202c: done(NO_LINK, 0, 0, 0, 0, 0, 0); break;
            case 0x204e: done(this.#resolving.some(item => same(item, p.subarray(0, 7))) ? OK : NO_LINK); break;
            default: this.note?.(code, p); done(UNKNOWN);
        }
    }

    #speak() {
        const { type, own, random, data, response } = this.settings, isRandom = (own & 1) === 1;
        this.isRandom = isRandom; this.#advert = { type, address: isRandom ? random : this.address, isRandom, data, response }; this.#air.wake();
    }

    /** The search of classic Bluetooth. */
    #look(length, most) {
        const search = this.#search = {}; let count = 0;
        const found = this.#air.stations.filter(station => station !== this && station.card);
        found.forEach((station, i) => this.#air.after((300 + i * 150) * MS, () => {
            const { card, address } = station; if (this.#search !== search || !card || most && count >= most) return;
            count++; const base = [1, ...bytesOf(address), 1];
            if (this.settings.mode === 2 && card.eir.length) { const eir = new Array(240).fill(0); card.eir.slice(0, 240).forEach((byte, at) => { eir[at] = byte; }); this.#event(0x2f, ...base, 0, ...card.group, 0, 0, 0xcc, ...eir); }
            else if (this.settings.mode) this.#event(0x22, ...base, 0, ...card.group, 0, 0, 0xcc);
            else this.#event(0x02, ...base, 0, 0, ...card.group, 0, 0);
        }));
        this.#air.after(Math.max(1, length) * SECOND, () => { if (this.#search === search) { this.#search = null; this.#event(0x01, OK); } });
    }

    // ───────── Safety

    /** The other end asks for the key of the link of BLE. */
    askedForKey(link, words) { this.#low(0x05, ...low(this.handleOf(link)), ...words); }

    #agree(link, key) {
        const isRight = key !== null && link.key && same(key, link.key), status = isRight ? OK : Reason.noKey; link.isSafe = isRight;
        for (const station of [link.other(this), this]) station.madeSafe?.(link, isRight ? 1 : 0, status);
    }

    madeSafe(link, isOn, status = OK) { const handle = this.handleOf(link); if (handle !== null) this.#event(0x08, status, ...low(handle), isOn); }
    tuned(link, change) { const handle = this.handleOf(link); if (handle !== null) this.#low(0x03, OK, ...low(handle), ...change); }

    #pair(link) { let pairing = this.#pairing.get(link); if (!pairing) { pairing = new Pairing(link); this.#pairing.set(link, pairing); link.other(this).pairedBy?.(link, pairing); } return pairing; }
    paired(link, status) { const handle = this.handleOf(link); if (handle !== null) this.#event(0x06, status, ...low(handle)); }
    pairedBy(link, pairing) { this.#pairing.set(link, pairing); }
    #pairingWith(address) { for (const [link, pairing] of this.#pairing) if (link.other(this).address === address) return pairing; return null; }
}
