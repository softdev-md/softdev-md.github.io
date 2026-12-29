// The server side of TLS 1.2, with one cipher that every library for the boards knows: ECDHE-ECDSA-AES128-GCM-SHA256.
import { join } from '../web/http.js';
import { identityOf, signature } from './certificates.js';
import { agree, encoder, Gcm, keyFrom, sha256, stretch } from './crypto.js';

const CHANGE = 20, ALERT = 21, HANDSHAKE = 22, DATA = 23, CIPHER = 0xc02b, SCSV = 0xff, PIECE = 4096, LONGEST = 16384 + 2048;
const word = value => [value >> 8, value & 255], sized = bytes => join([Uint8Array.from(word(bytes.length)), bytes]), long = value => [value >> 16, ...word(value & 0xffff)];
/** The messages about a certificate that the board does not like. */
const CERTIFICATE = [42, 43, 44, 45, 46, 48];
class Refusal extends Error { constructor(alert) { super(`alert ${alert}`); this.alert = alert; } }

/** One direction of the connection after the keys are there. */
class Cipher {
    #gcm; #salt; #count = 0;
    constructor(key, salt) { this.#gcm = new Gcm(key); this.#salt = salt; }
    #extra(type, length) { const extra = new Uint8Array(13), view = new DataView(extra.buffer); view.setUint32(4, this.#count++); extra.set([type, 3, 3, ...word(length)], 8); return extra; }
    seal(type, data) { const own = new Uint8Array(8); new DataView(own.buffer).setUint32(4, this.#count); return join([own, this.#gcm.seal(join([this.#salt, own]), this.#extra(type, data.length), data)]); }
    open(type, record) { const data = record.length < 24 ? null : this.#gcm.open(join([this.#salt, record.subarray(0, 8)]), this.#extra(type, record.length - 24), record.subarray(8)); if (!data) throw new Refusal(20); return data; }
}

/** A safe connection: it takes the bytes of the board and gives the opened ones to the server behind it. */
export class Secure {
    #rest = new Uint8Array(); #talk = new Uint8Array(); #heard = []; #step = 'hello'; #reader = null; #writer = null; #next = []; #visit = null; #isOver = false; #secret; #key; #randoms;

    /**
     * @param line { write(bytes), end() } leads to the board.
     * @param host The name of the server.
     * @param accept Gets a line for opened bytes and gives what listens to it, { take(bytes), over() }.
     * @param failed Is told why there is no connection: 'certificate' or 'tls'.
     */
    constructor(line, host, accept, failed) { this.line = line; this.host = host; this.accept = accept; this.failed = failed; }

    take(bytes) {
        if (this.#isOver) return;
        this.#rest = this.#rest.length ? join([this.#rest, bytes]) : bytes;
        try {
            while (!this.#isOver && this.#rest.length >= 5) {
                const [type, major] = this.#rest, size = this.#rest[3] << 8 | this.#rest[4]; if (major !== 3 || size > LONGEST) throw new Refusal(70); if (this.#rest.length < 5 + size) break;
                const record = this.#rest.subarray(5, 5 + size); this.#rest = this.#rest.slice(5 + size); this.#record(type, this.#reader ? this.#reader.open(type, record) : record);
            }
        } catch (error) { this.#fail(error instanceof Refusal ? error.alert : 50); }
    }

    over() { if (this.#isOver) return; this.#isOver = true; if (this.#step !== 'open') this.failed('tls'); this.#visit?.over(); }

    #fail(alert) { this.#send(ALERT, Uint8Array.of(2, alert)); if (this.#step !== 'open') this.failed('tls'); this.#close(); }
    #close() { if (this.#isOver) return; this.#isOver = true; this.#visit?.over(); this.line.end(); }
    #send(type, data) { const body = this.#writer ? this.#writer.seal(type, data) : data; this.line.write(join([Uint8Array.of(type, 3, 3, ...word(body.length)), body])); }

    #record(type, data) {
        if (type === DATA && this.#step === 'open') { if (data.length) this.#visit.take(data); return; }
        if (type === ALERT) {
            // Zero says goodbye, and 100 only refuses new keys.
            const [level, alert] = data; if (level === 2 || !alert) { if (this.#step !== 'open') this.failed(CERTIFICATE.includes(alert) ? 'certificate' : 'tls'); else this.#send(ALERT, Uint8Array.of(1, 0)); this.#close(); }
            return;
        }
        if (type === CHANGE && this.#step === 'change') { this.#reader = this.#next[0]; this.#step = 'finished'; return; }
        if (type !== HANDSHAKE) throw new Refusal(10);
        this.#talk = join([this.#talk, data]); if (this.#talk.length > 65536) throw new Refusal(50);
        while (this.#talk.length >= 4) {
            const size = this.#talk[1] << 16 | this.#talk[2] << 8 | this.#talk[3]; if (this.#talk.length < 4 + size) break;
            const message = this.#talk.slice(0, 4 + size); this.#talk = this.#talk.slice(4 + size); this.#message(message[0], message.subarray(4), message);
        }
    }

    #message(kind, body, whole) {
        if (this.#step === 'open') { if (kind === 1) this.#send(ALERT, Uint8Array.of(1, 100)); return; }
        if (kind === 1 && this.#step === 'hello') { this.#heard.push(whole); this.#hello(body); return; }
        if (kind === 16 && this.#step === 'key') { this.#heard.push(whole); this.#keys(body.subarray(1, 1 + body[0])); return; }
        if (kind === 20 && this.#step === 'finished') {
            if (stretch(this.#secret, 'client finished', sha256(join(this.#heard)), 12).some((byte, i) => byte !== body[i]) || body.length !== 12) throw new Refusal(51);
            this.#heard.push(whole); this.#send(CHANGE, Uint8Array.of(1)); this.#writer = this.#next[1]; this.#send(HANDSHAKE, join([Uint8Array.of(20, ...long(12)), stretch(this.#secret, 'server finished', sha256(join(this.#heard)), 12)])); this.#heard = [];
            this.#step = 'open'; this.#visit = this.accept({
                write: data => { if (this.#isOver) return; for (let at = 0; at < data.length; at += PIECE) this.#send(DATA, data.subarray(at, at + PIECE)); },
                end: () => { if (this.#isOver) return; this.#send(ALERT, Uint8Array.of(1, 0)); this.#isOver = true; this.line.end(); },
            });
            return;
        }
        throw new Refusal(10);
    }

    #hello(body) {
        const view = new DataView(body.buffer, body.byteOffset, body.length), random = body.slice(2, 34); let at = 34; if (view.getUint16(0) < 0x0303) throw new Refusal(70);
        at += 1 + body[at]; const ciphers = []; for (let i = view.getUint16(at); i > 0; i -= 2) ciphers.push(view.getUint16(at + i));
        at += 2 + view.getUint16(at); at += 1 + body[at]; if (!ciphers.includes(CIPHER)) throw new Refusal(40);
        const wishes = new Map(); if (at + 2 <= body.length) for (at += 2; at + 4 <= body.length;) { const kind = view.getUint16(at), size = view.getUint16(at + 2); wishes.set(kind, body.subarray(at + 4, at + 4 + size)); at += 4 + size; }
        const groups = wishes.get(10); if (groups && !groups.some((byte, i) => i > 1 && i % 2 === 1 && byte === 23 && !groups[i - 1])) throw new Refusal(40);
        const { key, chain } = identityOf(this.host), own = sha256(join([encoder.encode(`random ${this.host}`), random])); this.#key = keyFrom(join([own, random])); this.#randoms = [random, own];
        const extensions = []; if (wishes.has(0xff01) || ciphers.includes(SCSV)) extensions.push(0xff, 1, 0, 1, 0); if (wishes.has(11)) extensions.push(0, 11, 0, 2, 1, 0);
        // The first protocol that the board names is right; only the second version of HTTP is not known here.
        const offered = wishes.get(16); if (offered) for (let i = 2; i < offered.length; i += 1 + offered[i]) { const name = offered.subarray(i + 1, i + 1 + offered[i]); if (name.length === 2 && name[0] === 104 && name[1] === 50) continue; extensions.push(0, 16, ...word(name.length + 3), ...word(name.length + 1), name.length, ...name); break; }
        const point = Uint8Array.of(3, 0, 23, 65, ...this.#key.point), send = (kind, ...parts) => { const data = join(parts), message = join([Uint8Array.of(kind, ...long(data.length)), data]); this.#heard.push(message); this.#send(HANDSHAKE, message); };
        send(2, Uint8Array.of(3, 3), own, Uint8Array.of(0, ...word(CIPHER), 0), extensions.length ? sized(Uint8Array.from(extensions)) : new Uint8Array());
        const certificates = join(chain.map(item => join([Uint8Array.from(long(item.length)), item]))); send(11, Uint8Array.from(long(certificates.length)), certificates);
        send(12, point, Uint8Array.of(4, 3), sized(signature(key, join([random, own, point])))); send(14); this.#step = 'key';
    }

    #keys(point) {
        const common = agree(this.#key, point); if (!common) throw new Refusal(47);
        const [client, server] = this.#randoms; this.#secret = stretch(common, 'master secret', join([client, server]), 48);
        const block = stretch(this.#secret, 'key expansion', join([server, client]), 40); this.#next = [new Cipher(block.slice(0, 16), block.slice(32, 36)), new Cipher(block.slice(16, 32), block.slice(36))]; this.#step = 'change';
    }
}
