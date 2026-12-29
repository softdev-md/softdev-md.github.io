// The server side of HTTP: the requests of a sketch, and the files that a virtual server gives.
import { join } from '../web/http.js';

const encoder = new TextEncoder(), decoder = new TextDecoder(), LONGEST = 1 << 20;
const REASONS = { 200: 'OK', 201: 'Created', 204: 'No Content', 400: 'Bad Request', 404: 'Not Found', 405: 'Method Not Allowed', 502: 'Bad Gateway' };
const TYPES = { html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', json: 'application/json', txt: 'text/plain; charset=utf-8', csv: 'text/csv; charset=utf-8', xml: 'application/xml', js: 'text/javascript', css: 'text/css', png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', bin: 'application/octet-stream' };

/** Reads requests, one after another; `onRequest` gets { method, path, version, headers, body }. */
export class Requests {
    #rest = new Uint8Array(); #head = null; #parts = [];
    constructor(onRequest) { this.onRequest = onRequest; }

    /** Throws when the bytes are not HTTP. */
    add(bytes) { this.#rest = this.#rest.length ? join([this.#rest, bytes]) : bytes; if (this.#rest.length > LONGEST) throw new Error('long'); while (this.#next()); }

    #line() { const at = this.#rest.indexOf(10); if (at < 0) return null; const text = decoder.decode(this.#rest.subarray(0, at)).replace(/\r$/, ''); this.#rest = this.#rest.slice(at + 1); return text; }

    #next() {
        if (!this.#head) {
            // The whole head is read at once: it ends with an empty line.
            const text = decoder.decode(this.#rest), end = /\r?\n\r?\n/.exec(text); if (!/^\s*[A-Z]*( |$)/.test(text.slice(0, 20))) throw new Error('not HTTP'); if (!end) return false;
            let line; while (!(line = this.#line())) if (line === null) return false;
            const [, method, path, version] = /^([A-Z]+) (\S+) HTTP\/(1\.[01])$/.exec(line) ?? []; if (!method) throw new Error('not HTTP');
            const headers = new Map(); while (line = this.#line()) { const colon = line.indexOf(':'); if (colon > 0) headers.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim()); }
            this.#head = { method, path, version, headers }; this.#parts = [];
        }
        const { headers } = this.#head;
        if (/chunked/i.test(headers.get('transfer-encoding') ?? '')) {
            for (;;) {
                const at = this.#rest.indexOf(10); if (at < 0) return false;
                const size = parseInt(decoder.decode(this.#rest.subarray(0, at)), 16); if (!(size >= 0)) throw new Error('chunk');
                if (this.#rest.length < at + 1 + size + 2) return false;
                this.#parts.push(this.#rest.slice(at + 1, at + 1 + size)); this.#rest = this.#rest.slice(at + 1 + size + 2); if (!size) break;
            }
        } else { const size = Number(headers.get('content-length') ?? 0); if (!(size >= 0)) throw new Error('length'); if (this.#rest.length < size) return false; this.#parts.push(this.#rest.slice(0, size)); this.#rest = this.#rest.slice(size); }
        const request = { ...this.#head, body: join(this.#parts) }; this.#head = null; this.onRequest(request);
        return true;
    }
}

export const lasts = ({ version, headers }) => { const wish = headers.get('connection')?.toLowerCase() ?? ''; return version === '1.1' ? !wish.includes('close') : wish.includes('keep-alive'); };

/** The bytes of an answer: { status, type, body }. */
export function answerTo(request, { status, type = null, body = new Uint8Array() }) {
    const lines = [`HTTP/1.1 ${status} ${REASONS[status] ?? 'Answer'}`, `Content-Length: ${body.length}`, `Connection: ${lasts(request) ? 'keep-alive' : 'close'}`];
    if (type) lines.push(`Content-Type: ${type}`);
    const head = encoder.encode(lines.join('\r\n') + '\r\n\r\n');
    return request.method === 'HEAD' ? head : join([head, body]);
}

/** A server with files. A path finds the file with this name, with or without its extension; the question after ? does not matter. */
export class Site {
    #given; #files;

    /** @param files [{ name, bytes }] that lie on the server from the start. */
    constructor(files) { this.#files = new Map(files.map(({ name, bytes }) => [name, bytes])); this.#given = new Set(this.#files.keys()); }

    get files() { return [...this.#files].map(([name, bytes]) => ({ name, bytes })); }

    #find(name) { const small = name.toLowerCase(), names = [...this.#files.keys()]; return names.find(item => item.toLowerCase() === small) ?? names.find(item => item.toLowerCase().replace(/\.[^.]*$/, '') === small); }

    handle({ method, path, body }) {
        let name; try { name = decodeURIComponent(path.replace(/[?#].*$/, '')).split('/').filter(Boolean).at(-1) ?? 'index'; } catch { return { status: 400 }; }
        const found = this.#find(name), give = file => ({ status: 200, type: TYPES[file.split('.').at(-1).toLowerCase()] ?? 'text/plain; charset=utf-8', body: this.#files.get(file) });
        if (method === 'GET' || method === 'HEAD') return found ? give(found) : { status: 404, type: TYPES.txt, body: encoder.encode('Not found') };
        if (method === 'PUT') { this.#files.set(found ?? name, body); return { status: found ? 200 : 201 }; }
        if (method === 'DELETE') return { status: found && this.#files.delete(found) ? 204 : 404 };
        if (method !== 'POST' && method !== 'PATCH') return { status: 405 };
        // A file that lies here from the start is the answer to a POST; anything else gathers what is sent, a line for each.
        if (found && this.#given.has(found)) return give(found);
        this.#files.set(found ?? name, join([...(found ? [this.#files.get(found)] : []), body, ...(body.at(-1) === 10 ? [] : [Uint8Array.of(10)])]));
        return { status: found ? 200 : 201 };
    }
}
