// HTTP and WebSocket over a connection to a board. A line is { write(bytes), close(), onBytes, onOver }.
const encoder = new TextEncoder(), decoder = new TextDecoder();

export const join = parts => { const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0)); let at = 0; for (const part of parts) { all.set(part, at); at += part.length; } return all; };
const lineEnd = (bytes, from = 0) => { for (let i = from; i + 1 < bytes.length; i++) if (bytes[i] === 13 && bytes[i + 1] === 10) return i; return -1; };

/** The bytes of a request. */
export function compose({ method = 'GET', path = '/', host, headers = {}, body = null }) {
    const content = typeof body === 'string' ? encoder.encode(body) : body, names = Object.keys(headers).map(name => name.toLowerCase()), lines = [`${method} ${path} HTTP/1.1`, `Host: ${host}`];
    for (const [name, value] of Object.entries(headers)) if (!/[\r\n]/.test(name + value) && !['host', 'content-length'].includes(name.toLowerCase())) lines.push(`${name}: ${value}`);
    if (!names.includes('connection')) lines.push('Connection: close');
    if (content?.length || !['GET', 'HEAD'].includes(method)) lines.push(`Content-Length: ${content?.length ?? 0}`);
    const head = encoder.encode(lines.join('\r\n') + '\r\n\r\n');
    return content?.length ? join([head, content]) : head;
}

/** Reads an answer as it comes. */
export class Answer {
    status = 0; reason = ''; headers = new Map(); isDone = false; isBroken = false; #rest = new Uint8Array(); #parts = []; #left = null; #isChunked = false; #inChunk = false; #hasHead = false; #isHead;

    /** @param options isHead: the request was HEAD; onHead(answer); onBody(bytes) takes the body instead of keeping it. */
    constructor({ isHead = false, onHead, onBody } = {}) { this.#isHead = isHead; this.onHead = onHead; this.onBody = onBody; }

    get body() { return join(this.#parts); }

    /** Large pages lie packed in the memory of a board. */
    async unpack() {
        const coding = this.headers.get('content-encoding')?.toLowerCase(); if (!['gzip', 'deflate'].includes(coding) || !this.#parts.length) return this;
        this.#parts = [new Uint8Array(await new Response(new Blob(this.#parts).stream().pipeThrough(new DecompressionStream(coding))).arrayBuffer())]; this.headers.delete('content-encoding'); this.headers.delete('content-length');
        return this;
    }

    /** What came after the head when the connection has become a WebSocket. */
    get rest() { return this.#rest; }
    get hasHead() { return this.#hasHead; }

    add(bytes) {
        if (this.isDone) return;
        this.#rest = this.#rest.length ? join([this.#rest, bytes]) : bytes;
        if (!this.#hasHead && !this.#readHead()) return;
        if (this.status === 101 || this.isDone) return;
        if (this.#isChunked) this.#readChunks();
        else {
            const part = this.#left === null ? this.#rest : this.#rest.subarray(0, this.#left);
            this.#rest = new Uint8Array(); this.#take(part);
            if (this.#left !== null && (this.#left -= part.length) <= 0) this.isDone = true;
        }
    }

    /** The board has closed the connection. */
    end() { if (!this.isDone) { this.isBroken = !this.#hasHead || this.#isChunked || this.#left > 0; this.isDone = true; } }

    #take(part) { if (part.length) { if (this.onBody) this.onBody(part); else this.#parts.push(part.slice()); } }

    #readHead() {
        const lines = []; let from = 0;
        for (;;) { const end = lineEnd(this.#rest, from); if (end < 0) return false; const line = decoder.decode(this.#rest.subarray(from, end)); from = end + 2; if (!line) { if (!lines.length) continue; break; } lines.push(line); }
        const [, status, reason] = /^HTTP\/\d(?:\.\d)? (\d{3}) ?(.*)$/.exec(lines[0]) ?? [];
        this.#rest = this.#rest.slice(from);
        if (!status) { this.#hasHead = this.isDone = this.isBroken = true; return false; }
        if (status === '100') return this.#readHead();
        this.status = Number(status); this.reason = reason; this.#hasHead = true;
        for (const line of lines.slice(1)) { const colon = line.indexOf(':'); if (colon > 0) { const name = line.slice(0, colon).trim().toLowerCase(), value = line.slice(colon + 1).trim(); this.headers.set(name, this.headers.has(name) ? `${this.headers.get(name)}, ${value}` : value); } }
        this.#isChunked = /chunked/i.test(this.headers.get('transfer-encoding') ?? '');
        if (!this.#isChunked && this.headers.has('content-length')) this.#left = Number(this.headers.get('content-length')) || 0;
        if (this.#isHead || [204, 304].includes(this.status) || this.#left === 0) this.isDone = true;
        this.onHead?.(this);
        return true;
    }

    #readChunks() {
        for (;;) {
            if (!this.#inChunk) {
                const end = lineEnd(this.#rest); if (end < 0) return;
                const size = parseInt(decoder.decode(this.#rest.subarray(0, end)), 16);
                this.#rest = this.#rest.slice(end + 2);
                if (!(size >= 0)) { this.isDone = this.isBroken = true; return; }
                if (!size) { this.isDone = true; return; }
                this.#left = size; this.#inChunk = true;
            }
            const part = this.#rest.subarray(0, this.#left); this.#take(part); this.#left -= part.length; this.#rest = this.#rest.slice(part.length);
            if (this.#left || this.#rest.length < 2) return;
            this.#rest = this.#rest.slice(2); this.#inChunk = false;
        }
    }
}

/** Asks a board; `patience` is how many milliseconds of silence are allowed. */
export function ask(line, request, { onHead, onBody, patience = 20000 } = {}) {
    return new Promise((resolve, reject) => {
        const answer = new Answer({ isHead: request.method === 'HEAD', onHead, onBody }); let timer;
        const finish = error => { clearTimeout(timer); line.onBytes = line.onOver = null; line.close(); if (error) reject(new Error(error)); else answer.unpack().then(resolve, () => reject(new Error('broken'))); };
        const wait = () => { clearTimeout(timer); if (patience) timer = setTimeout(() => finish('silent'), patience); };
        line.onBytes = bytes => { answer.add(bytes); if (answer.isDone) finish(answer.isBroken ? 'broken' : null); else if (onBody && answer.hasHead) clearTimeout(timer); else wait(); };
        line.onOver = () => { answer.end(); finish(answer.hasHead ? answer.isBroken ? 'broken' : null : 'refused'); };
        wait(); line.write(compose(request));
    });
}

const TEXT = 1, BINARY = 2, CLOSE = 8, PING = 9, PONG = 10;

/** A WebSocket to a board: { onOpen(protocol), onMessage(text or bytes), onClose(code) }. */
export class Socket {
    #line; #answer = new Answer(); #isOpen = false; #isOver = false; #rest = new Uint8Array(); #parts = []; #kind = TEXT; #calls;

    constructor(line, { path, host, protocols = [] }, calls) {
        this.#line = line; this.#calls = calls;
        line.onBytes = bytes => this.#take(bytes); line.onOver = () => this.#finish(1006);
        const key = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
        line.write(compose({ path, host, headers: { Upgrade: 'websocket', Connection: 'Upgrade', 'Sec-WebSocket-Key': key, 'Sec-WebSocket-Version': '13', Origin: `http://${host}`, ...(protocols.length ? { 'Sec-WebSocket-Protocol': protocols.join(', ') } : {}) } }));
    }

    send(data) { if (this.#isOpen) this.#say(typeof data === 'string' ? TEXT : BINARY, typeof data === 'string' ? encoder.encode(data) : data); }
    close(code = 1000) { if (this.#isOpen) this.#say(CLOSE, Uint8Array.of(code >> 8, code & 255)); this.#finish(code); }

    #finish(code) { if (this.#isOver) return; this.#isOver = true; this.#isOpen = false; this.#line.onBytes = this.#line.onOver = null; this.#line.close(); this.#calls.onClose(code); }

    #say(kind, data) {
        const mask = crypto.getRandomValues(new Uint8Array(4)), size = data.length, head = size < 126 ? [128 | kind, 128 | size] : size < 65536 ? [128 | kind, 254, size >> 8, size & 255] : [128 | kind, 255, 0, 0, 0, 0, size >>> 24, size >> 16 & 255, size >> 8 & 255, size & 255];
        this.#line.write(join([Uint8Array.from(head), mask, data.map((byte, i) => byte ^ mask[i & 3])]));
    }

    #take(bytes) {
        if (!this.#isOpen) {
            this.#answer.add(bytes); if (!this.#answer.hasHead) return;
            if (this.#answer.status !== 101) { this.#finish(1006); return; }
            this.#isOpen = true; bytes = this.#answer.rest; this.#calls.onOpen(this.#answer.headers.get('sec-websocket-protocol') ?? '');
        }
        this.#rest = join([this.#rest, bytes]);
        while (!this.#isOver && this.#rest.length >= 2) {
            const rest = this.#rest, view = new DataView(rest.buffer, rest.byteOffset), short = rest[1] & 127; let at = 2, size = short;
            if (short === 126) { if (rest.length < 4) return; size = view.getUint16(2); at = 4; } else if (short === 127) { if (rest.length < 10) return; size = view.getUint32(6); at = 10; }
            const mask = rest[1] & 128 ? rest.subarray(at, at += 4) : null; if (rest.length < at + size) return;
            const data = rest.slice(at, at + size), kind = rest[0] & 15; if (mask) for (let i = 0; i < size; i++) data[i] ^= mask[i & 3];
            this.#rest = rest.slice(at + size);
            if (kind === PING) this.#say(PONG, data);
            else if (kind === CLOSE) { const code = size >= 2 ? data[0] << 8 | data[1] : 1005; this.#say(CLOSE, data.slice(0, 2)); this.#finish(code); }
            else if (kind <= BINARY) {
                if (kind) this.#kind = kind;
                this.#parts.push(data);
                if (rest[0] & 128) { const whole = join(this.#parts); this.#parts = []; this.#calls.onMessage(this.#kind === TEXT ? decoder.decode(whole) : whole); }
            }
        }
    }
}
