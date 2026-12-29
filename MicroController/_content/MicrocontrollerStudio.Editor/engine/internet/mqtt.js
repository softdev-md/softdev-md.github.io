// A broker of MQTT 3.1 and 3.1.1 inside the simulation. Every board that asks for the port 1883 comes to it, whatever the name of its server is.
import { join } from '../web/http.js';

const CONNECT = 1, CONNACK = 2, PUBLISH = 3, PUBACK = 4, PUBREC = 5, PUBREL = 6, PUBCOMP = 7, SUBSCRIBE = 8, SUBACK = 9, UNSUBSCRIBE = 10, UNSUBACK = 11, PINGREQ = 12, PINGRESP = 13, DISCONNECT = 14;
const LONGEST = 256 * 1024, KEPT = 1000, encoder = new TextEncoder(), decoder = new TextDecoder();

const packet = (head, ...parts) => { const body = join(parts.map(part => part instanceof Uint8Array ? part : Uint8Array.from(part))), size = []; let left = body.length; do { size.push(left % 128 | (left > 127 ? 128 : 0)); left = Math.floor(left / 128); } while (left); return join([Uint8Array.of(head, ...size), body]); };
const word = value => [value >> 8, value & 255];
const string = text => { const bytes = encoder.encode(text); return join([Uint8Array.from(word(bytes.length)), bytes]); };

/** Whether a topic falls under a filter with + and #. The topics of the broker itself, with $, are not for a filter that begins with a sign. */
export function fits(filter, topic) {
    const wanted = filter.split('/'), given = topic.split('/');
    if (topic.startsWith('$') && /^[+#]/.test(filter)) return false;
    for (let i = 0; i < wanted.length; i++) { if (wanted[i] === '#') return true; if (i >= given.length || wanted[i] !== '+' && wanted[i] !== given[i]) return false; }
    return wanted.length === given.length;
}

const isTopic = topic => topic.length > 0 && !/[+#\0]/.test(topic);
const isFilter = filter => filter.length > 0 && filter.split('/').every((part, i, all) => part === '+' || part === '#' && i === all.length - 1 || !/[+#\0]/.test(part));

/** Reads the fields of a packet; a field past the end is an error. */
class Fields {
    #at = 0; constructor(bytes) { this.bytes = bytes; }
    get isOver() { return this.#at >= this.bytes.length; }
    take(count) { if (this.#at + count > this.bytes.length) throw new Error('short'); return this.bytes.subarray(this.#at, this.#at += count); }
    byte() { return this.take(1)[0]; }
    word() { const [high, low] = this.take(2); return high << 8 | low; }
    data() { return this.take(this.word()).slice(); }
    text() { return decoder.decode(this.data()); }
    rest() { return this.take(this.bytes.length - this.#at).slice(); }
}

/** The talk with one client. */
class Session {
    #rest = new Uint8Array(); #last = 0; #taken = new Set(); id = null; will = null; filters = new Map(); isOver = false;

    /** @param line { write(bytes), end() } leads to the client. */
    constructor(broker, line) { this.broker = broker; this.line = line; }

    take(bytes) {
        this.#rest = this.#rest.length ? join([this.#rest, bytes]) : bytes;
        try { while (!this.isOver && this.#next()); } catch { this.finish(); }
    }

    /** The connection is over; a client that has not said goodbye leaves its last will. */
    over() { this.finish(); }

    finish() {
        if (this.isOver) return;
        this.isOver = true; this.line.end(); this.broker.leave(this);
    }

    /** Gives a message to the client. */
    give(topic, payload, qos, isRetained) {
        const id = qos ? word(this.#last = this.#last % 65535 + 1) : [];
        this.line.write(packet(PUBLISH << 4 | qos << 1 | (isRetained ? 1 : 0), string(topic), id, payload));
    }

    #next() {
        const rest = this.#rest; let size = 0, at = 1;
        if (this.id === null && rest.length && rest[0] !== CONNECT << 4) throw new Error('no client of MQTT');
        for (let shift = 0; ; shift += 7) { if (at >= rest.length) return false; if (shift > 21) throw new Error('size'); const byte = rest[at++]; size += (byte & 127) << shift; if (byte < 128) break; }
        if (size > LONGEST) throw new Error('size');
        if (rest.length < at + size) return false;
        this.#rest = rest.slice(at + size); this.#handle(rest[0] >> 4, rest[0] & 15, new Fields(rest.slice(at, at + size)));
        return true;
    }

    #handle(kind, flags, fields) {
        if ((kind === CONNECT) === (this.id !== null)) throw new Error('order');
        switch (kind) {
            case CONNECT: this.#connect(fields); break;
            case PUBLISH: this.#publish(flags, fields); break;
            case PUBREC: this.line.write(packet(PUBREL << 4 | 2, fields.take(2))); break;
            case PUBREL: { const id = fields.word(); this.#taken.delete(id); this.line.write(packet(PUBCOMP << 4, word(id))); break; }
            case PUBACK: case PUBCOMP: break;
            case SUBSCRIBE: this.#subscribe(fields); break;
            case UNSUBSCRIBE: { const id = fields.word(); while (!fields.isOver) this.filters.delete(fields.text()); this.line.write(packet(UNSUBACK << 4, word(id))); break; }
            case PINGREQ: this.line.write(packet(PINGRESP << 4)); break;
            case DISCONNECT: this.will = null; this.finish(); break;
            default: throw new Error('kind');
        }
    }

    #connect(fields) {
        const name = fields.text(), level = fields.byte(), flags = fields.byte(); fields.word();
        if (level === 5) { this.line.write(packet(CONNACK << 4, [0, 0x84, 0])); this.finish(); return; }
        if (!(name === 'MQTT' && level === 4 || name === 'MQIsdp' && level === 3)) { this.line.write(packet(CONNACK << 4, [0, 1])); this.finish(); return; }
        const id = fields.text();
        if (flags & 4) { const topic = fields.text(), payload = fields.data(); if (!isTopic(topic)) throw new Error('topic'); this.will = { topic, payload, qos: flags >> 3 & 3, isRetained: (flags & 32) > 0 }; }
        // Any name and password are right here.
        this.id = id; this.broker.join(this); this.line.write(packet(CONNACK << 4, [0, 0]));
    }

    #publish(flags, fields) {
        const qos = flags >> 1 & 3, topic = fields.text(), id = qos ? fields.word() : 0, payload = fields.rest();
        if (qos === 3 || !isTopic(topic)) throw new Error('topic');
        const isNew = qos < 2 || !this.#taken.has(id);
        if (qos === 1) this.line.write(packet(PUBACK << 4, word(id))); else if (qos === 2) { this.#taken.add(id); this.line.write(packet(PUBREC << 4, word(id))); }
        if (isNew) this.broker.publish({ topic, payload, qos, isRetained: (flags & 1) > 0 }, this.id);
    }

    #subscribe(fields) {
        const id = fields.word(), granted = [], added = [];
        while (!fields.isOver) { const filter = fields.text(), qos = Math.min(2, fields.byte() & 3); if (isFilter(filter)) { this.filters.set(filter, qos); added.push(filter); granted.push(qos); } else granted.push(0x80); }
        this.line.write(packet(SUBACK << 4, word(id), granted));
        for (const filter of added) for (const [topic, kept] of this.broker.kept) if (fits(filter, topic)) this.give(topic, kept.payload, Math.min(kept.qos, this.filters.get(filter)), true);
    }
}

/** The broker remembers the last messages that asked for it, until the simulation ends. */
export class Broker {
    #sessions = new Set(); #guests = 0; kept = new Map();

    /** @param tell Takes what has happened: { kind: 'message', from, topic, payload, isRetained } or { kind: 'client', name, isOn }. */
    constructor(tell) { this.tell = tell; }

    accept(line) { return new Session(this, line); }

    join(session) {
        session.id ||= `guest-${++this.#guests}`;
        // Two clients with one name put each other out, as with a real broker.
        for (const other of this.#sessions) if (other.id === session.id) other.finish();
        this.#sessions.add(session); this.tell({ kind: 'client', name: session.id, isOn: true });
    }

    leave(session) {
        if (!this.#sessions.delete(session)) return;
        this.tell({ kind: 'client', name: session.id, isOn: false });
        if (session.will) this.publish(session.will, session.id);
    }

    /** @param from The name of the client, or null for the person at the editor. */
    publish({ topic, payload, qos = 0, isRetained = false }, from = null) {
        if (!isTopic(topic)) return false;
        this.tell({ kind: 'message', from, topic, payload, isRetained });
        if (isRetained) { this.kept.delete(topic); if (payload.length && this.kept.size < KEPT) this.kept.set(topic, { payload, qos }); }
        for (const session of [...this.#sessions]) {
            const wanted = [...session.filters].filter(([filter]) => fits(filter, topic)).map(([, most]) => most);
            if (wanted.length) session.give(topic, payload, Math.min(qos, Math.max(...wanted)), false);
        }
        return true;
    }
}
