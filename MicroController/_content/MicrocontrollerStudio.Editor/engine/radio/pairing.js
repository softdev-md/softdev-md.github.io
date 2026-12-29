// How two stations of classic Bluetooth agree on a key: the simple pairing, or the old one with a PIN. What a real controller does with elliptic curves
// is not visible to the firmware, so here the key is simply made up.
import { bytesOf } from './air.js';

const KEY = 0x040b, NO_KEY = 0x040c, PIN = 0x040d, NO_PIN = 0x040e, CAPABILITY = 0x042b, CONFIRM = 0x042c, DENY = 0x042d, PASSKEY = 0x042e, NO_PASSKEY = 0x042f, NO_CAPABILITY = 0x0434;
const OK = 0, FAILED = 0x05, NUMBER = 123456;

export class Pairing {
    #link; #first = null; #replies = new Map(); #isDone = false;
    constructor(link) { this.#link = link; }

    /** This station wants to be sure who is there. A firmware is asked for a key of theirs from before; the phone always begins from nothing. */
    begin(station) {
        this.#first = station; this.#replies.clear(); this.#isDone = false; if (station.tell) { this.#ask(station, 0x17); return; }
        const board = this.#link.other(station); if (board.isSimple) this.#auto(station, CAPABILITY); else { this.#auto(station, PIN); this.#ask(board, 0x16); }
    }

    end() { this.#isDone = true; }

    #ask(station, code, ...bytes) { station.tell?.(code, ...bytesOf(this.#link.other(station).address), ...bytes); }

    #both(run) { const { first, second } = this.#link; run(first); run(second); }

    /** The answer of the firmware of a station to a question of its controller. */
    answer(station, code, bytes) {
        if (this.#isDone) return;
        const other = this.#link.other(station);
        switch (code) {
            // A key that is known from before is taken as it is.
            case KEY: this.#finish(OK, null); break;
            case NO_KEY:
                if (station.isSimple && other.isSimple) this.#ask(station, 0x31); else { this.#ask(station, 0x16); this.#ask(other, 0x16); this.#auto(other, PIN); }
                break;
            case PIN: {
                this.#replies.set(station, [...bytes].slice(1, 1 + bytes[0]).join()); const [mine, theirs] = [this.#replies.get(station), this.#replies.get(other)];
                if (theirs !== undefined) this.#finish(theirs === null || mine === theirs ? OK : FAILED, 0);
                break;
            }
            case CAPABILITY:
                this.#replies.set(station, bytes); this.#ask(other, 0x32, ...bytes);
                if (this.#replies.has(other)) { this.#replies.clear(); this.#both(end => this.#ask(end, 0x33, NUMBER & 255, NUMBER >> 8 & 255, NUMBER >> 16 & 255, 0)); this.#auto(other, CONFIRM); }
                else { this.#ask(other, 0x31); this.#auto(other, CAPABILITY); }
                break;
            case CONFIRM: case PASSKEY: this.#replies.set(station, true); if (this.#replies.has(other)) this.#finish(OK, 4); break;
            case NO_PIN: case DENY: case NO_PASSKEY: case NO_CAPABILITY: this.#finish(FAILED, 4); break;
        }
    }

    /** The phone has no questions: it agrees with everything. */
    #auto(station, code) {
        if (station.tell) return;
        if (code === PIN) this.#replies.set(station, null); else if (code === CAPABILITY) this.answer(station, CAPABILITY, Uint8Array.of(1, 0, 2)); else this.answer(station, CONFIRM, new Uint8Array());
    }

    /** @param type The type of the new key, or null when the key is the old one. */
    #finish(status, type) {
        this.#isDone = true; const key = Array.from({ length: 16 }, (_, i) => i * 37 + 11 & 255);
        if (type !== null) this.#both(end => { if (type) end.tell?.(0x36, status, ...bytesOf(this.#link.other(end).address)); if (status === OK) this.#ask(end, 0x18, ...key, type); });
        this.#first.paired(this.#link, status);
    }
}
