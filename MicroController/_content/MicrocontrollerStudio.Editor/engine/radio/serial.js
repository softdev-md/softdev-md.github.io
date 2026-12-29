// A serial port over classic Bluetooth, as a phone opens it: L2CAP finds the way, SDP tells the number of the port and RFCOMM carries the bytes.
const SIGNALS = 1, FIND = 1, PORT = 3, OURS = 0x40, MTU = 1000, FRAME = 330, CREDITS = 7, low = value => [value & 255, value >> 8 & 255], word = (bytes, at) => bytes[at] | bytes[at + 1] << 8;
const OPEN = 0x3f, AGREED = 0x73, REFUSED = 0x1f, CLOSE = 0x53, TEXT = 0xef, TEXT_WITH_CREDITS = 0xff;
const CHECK = Uint8Array.from({ length: 256 }, (_, i) => { for (let bit = 0; bit < 8; bit++) i = i & 1 ? i >> 1 ^ 0xe0 : i >> 1; return i; });
const checked = bytes => 0xff - bytes.reduce((sum, byte) => CHECK[sum ^ byte], 0xff);

export class SerialPort {
    #send; #host; #next = 1; #channel = null; #found = []; #number = 0; #way = 0; #credits = 0; #given = CREDITS; #size = 127; #queue = []; #isReady = false; #ids = OURS; #isOver = false;

    /** @param send Sends a message of L2CAP, (channel, bytes). @param host { ready(), heard(bytes), failed(reason) } */
    constructor(send, host) { this.#send = send; this.#host = host; }

    start() { this.#open(FIND); }

    /** Says something to the board. */
    say(bytes) { for (let at = 0; at < bytes.length; at += this.#size) this.#queue.push(bytes.slice(at, at + this.#size)); this.#pump(); }

    close() { if (this.#isReady) this.#frame(this.#way, CLOSE); this.#isOver = true; }

    // ───────── L2CAP

    #signal(code, id, ...bytes) { this.#send(SIGNALS, Uint8Array.of(code, id, ...low(bytes.length), ...bytes)); }
    #open(service) { this.#channel = { service, ours: this.#ids++, theirs: 0, isSet: false, isAgreed: false, isOpen: false }; this.#signal(2, this.#next++, ...low(service), ...low(this.#channel.ours)); }
    #fail(reason) { if (!this.#isOver) { this.#isOver = true; this.#host.failed(reason); } }

    take(channel, bytes) {
        if (channel === SIGNALS) { for (let at = 0; at + 4 <= bytes.length;) { const length = word(bytes, at + 2); this.#signalled(bytes[at], bytes[at + 1], bytes.subarray(at + 4, at + 4 + length)); at += 4 + length; } }
        else if (channel === this.#channel?.ours) if (this.#channel.service === FIND) this.#told(bytes); else this.#heard(bytes);
    }

    #signalled(code, id, p) {
        const channel = this.#channel;
        switch (code) {
            // The board calls the phone back: there are no services here.
            case 2: this.#signal(3, id, 0, 0, p[2], p[3], 2, 0, 0, 0); break;
            case 3: {
                const result = word(p, 4); if (word(p, 2) !== channel.ours || result === 1) break;
                if (result) { this.#fail('noSerial'); break; }
                channel.theirs = word(p, 0); this.#signal(4, this.#next++, ...low(channel.theirs), 0, 0, 1, 2, ...low(MTU)); break;
            }
            case 4: this.#signal(5, id, ...low(channel.theirs), 0, 0, 0, 0); channel.isSet = true; this.#check(); break;
            case 5: channel.isAgreed = true; this.#check(); break;
            case 6: this.#signal(7, id, ...p.subarray(0, 4)); if (word(p, 0) === channel.ours && channel.service === PORT) this.#fail('closed'); break;
            case 7: if (channel.service === FIND) this.#open(PORT); break;
            case 8: this.#signal(9, id, ...p); break;
            case 0x0a: { const type = word(p, 0); this.#signal(0x0b, id, ...low(type), ...(type === 2 ? [0, 0, 0, 0, 0, 0] : type === 3 ? [0, 0, 2, 0, 0, 0, 0, 0, 0, 0] : [1, 0])); break; }
        }
    }

    #check() {
        const channel = this.#channel; if (channel.isOpen || !channel.isSet || !channel.isAgreed) return;
        channel.isOpen = true; if (channel.service === FIND) this.#ask([0]); else this.#frame(0, OPEN);
    }

    // ───────── SDP

    /** Asks for the services with a serial port and for all they tell. */
    #ask(rest) { const words = [0x35, 3, 0x19, 0x11, 0x01, 0x03, 0xc0, 0x35, 5, 0x0a, 0, 0, 0xff, 0xff, ...rest]; this.#send(this.#channel.theirs, Uint8Array.of(6, 0, 1, 0, words.length, ...words)); }

    #told(p) {
        if (p[0] !== 7) { this.#fail('noSerial'); return; }
        const count = p[5] << 8 | p[6]; this.#found.push(...p.subarray(7, 7 + count)); const rest = p.subarray(7 + count); if (rest[0]) { this.#ask(rest); return; }
        // The number stands after the name of RFCOMM.
        const found = this.#found, at = found.findIndex((_, i) => [0x19, 0, 3, 8].every((byte, j) => found[i + j] === byte)); if (at < 0) { this.#fail('noSerial'); return; }
        this.#number = found[at + 4]; this.#way = this.#number << 1; this.#signal(6, this.#next++, ...low(this.#channel.theirs), ...low(this.#channel.ours));
    }

    // ───────── RFCOMM

    #frame(way, control, bytes = [], { credits = null, isReply = false } = {}) {
        const head = [way << 2 | (isReply ? 0 : 2) | 1, control], length = bytes.length > 127 ? [bytes.length << 1 & 254, bytes.length >> 7] : [bytes.length << 1 | 1], isText = control === TEXT || control === TEXT_WITH_CREDITS;
        this.#send(this.#channel.theirs, Uint8Array.of(...head, ...length, ...(credits === null ? [] : [credits]), ...bytes, checked(isText ? head : [...head, ...length])));
    }
    #talk(type, ...bytes) { this.#frame(0, TEXT, [type, bytes.length << 1 | 1, ...bytes]); }

    #heard(p) {
        const way = p[0] >> 2, control = p[1], isLong = !(p[2] & 1), length = isLong ? p[2] >> 1 | p[3] << 7 : p[2] >> 1; let at = isLong ? 4 : 3;
        switch (control) {
            case AGREED: if (way === 0) this.#talk(0x83, this.#way, 0xf0, 0, 0, ...low(FRAME), 0, CREDITS); else if (!this.#isReady) { this.#talk(0xe3, this.#way << 2 | 3, 0x8d); this.#isReady = true; this.#host.ready(); this.#pump(); } break;
            case REFUSED: this.#fail('noSerial'); break;
            case CLOSE: this.#frame(way, AGREED, [], { isReply: true }); this.#fail('closed'); break;
            case TEXT: case TEXT_WITH_CREDITS:
                if (way === 0) { this.#managed(p.subarray(at, at + length)); break; }
                if (control === TEXT_WITH_CREDITS) { this.#credits += p[at++]; }
                if (length) { this.#given--; this.#host.heard(p.slice(at, at + length)); if (this.#given < 4) { this.#frame(this.#way, TEXT_WITH_CREDITS, [], { credits: CREDITS - this.#given }); this.#given = CREDITS; } }
                this.#pump();
        }
    }

    #managed(p) {
        const type = p[0], values = p.subarray(2, 2 + (p[1] >> 1));
        if (type === 0x81) { this.#size = Math.min(FRAME, word(values, 4)); this.#credits = values[7] & 7; this.#frame(this.#way, OPEN); }
        else if (type === 0xe3 || type === 0x93 || type === 0x53 || type === 0x23) this.#talk(type & ~2, ...values);
    }

    #pump() { while (this.#isReady && this.#credits > 0 && this.#queue.length) { this.#credits--; this.#frame(this.#way, TEXT, this.#queue.shift()); } }
}
