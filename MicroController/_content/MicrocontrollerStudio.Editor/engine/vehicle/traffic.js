// The frames of a CAN by what they say: the meaning of every frame, and the last one of every kind with how often it comes.
import { readDbc } from './dbc.js';
import { Reader } from './meaning.js';

// Some senders count inside of the number, so the kinds can be many.
const MOST = 400, GENTLE = .2;

/** The text of a DBC file. They are older than UTF-8: the sign of the degree is usually one byte. */
export function textOf(bytes) { try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); } }

export class Traffic {
    #reader; #meanings = new WeakMap(); #messages = null; #next = 0; #language = 'auto'; #database = null;
    /** The kinds of frames: key => { message, meaning, count, period }, the period in nanoseconds, 0 after the first frame. */
    table = new Map();
    /** Another number when the meanings of the same frames are others. */
    edition = 0;

    /** @param decoder The `Decoder` of a CAN */
    constructor(decoder) { this.decoder = decoder; this.#renew(); }

    /** Chooses the language: 'auto', 'none', 'j1939' or 'obd'. */
    speak(language) { if (language === this.#language) return; this.#language = language; this.#renew(); }
    /** Takes the text of a DBC file, or null. A wrong text is the same as none: the editor has checked it. */
    describe(text) { try { this.#database = text ? readDbc(text) : null; } catch { this.#database = null; } this.#renew(); }
    /** The words have changed, and they are in the meanings. */
    translate() { this.#renew(); }
    #renew() { this.edition++; this.#reader = new Reader(this.#language, this.#database); this.#meanings = new WeakMap(); this.#messages = null; this.advance(); }

    /** Reads the frames that have come since the last time. */
    advance() {
        const { messages } = this.decoder; if (messages !== this.#messages) { this.#messages = messages; this.#next = 0; this.table.clear(); }
        let first = messages.length; while (first && messages[first - 1].id >= this.#next) first--;
        for (const message of messages.slice(first)) {
            if (!message.isOver) break; this.#next = message.id + 1; if (message.isBroken) continue;
            const meaning = this.#reader.read(message); if (meaning) this.#meanings.set(message, meaning);
            const key = meaning?.key ?? `${message.address} ${message.isLong} ${message.isRemote}`, old = this.table.get(key); if (!old && this.table.size >= MOST) continue;
            const step = old ? message.from - old.message.from : 0;
            this.table.set(key, { message, meaning, count: (old?.count ?? 0) + 1, period: old?.period ? old.period + (step - old.period) * GENTLE : step });
        }
    }

    /** What a frame says, or undefined. */
    meaningOf(message) { return this.#meanings.get(message); }
}
