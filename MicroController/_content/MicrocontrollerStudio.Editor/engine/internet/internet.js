// Where the connections of the boards go. There is a broker of MQTT for everyone, there are the servers of the circuit with their files, and there is
// the real internet, only when the person has allowed it: then the browser asks for the page, under its own rules.
import { Broker } from './mqtt.js';
import { answerTo, lasts, Requests } from './server.js';
import { Secure } from './tls.js';

const MQTT = [1883, 8883], SECURE = [443, 8443, 8883], HELLO = 22, SHOWN = 400, MOST_EVENTS = 500, decoder = new TextDecoder();
/** The browser fills these headers itself. */
const OWN_HEADERS = ['host', 'connection', 'content-length', 'accept-encoding', 'user-agent', 'transfer-encoding', 'keep-alive', 'cookie', 'origin', 'referer'];

/** The beginning of a text for the person; bytes that are no text are shown as numbers. */
export function shown(bytes) {
    const part = bytes.subarray(0, SHOWN), text = decoder.decode(part), isText = !/[\0-\x08\x0e-\x1f]|\ufffd(?!$)/.test(text);
    return (isText ? text : [...part.subarray(0, 64)].map(byte => byte.toString(16).padStart(2, '0')).join(' ')) + (bytes.length > (isText ? SHOWN : 64) ? '…' : '');
}

export class Internet {
    #sites = new Map(); #events = [];
    /** Whether the boards may reach the real internet. */
    isOpen = false;
    broker = new Broker(event => this.#tell(event.kind === 'message' ? { ...event, payload: undefined, text: shown(event.payload) } : event));

    /** @param now Gives the time of the circuit; @param ask Asks the real internet, as `fetch` does. */
    constructor(now, ask = globalThis.fetch?.bind(globalThis)) { this.now = now; this.ask = ask; }

    /** Puts a server with files on the network. */
    add(name, site) { this.#sites.set(name.trim().toLowerCase(), site); }

    /** What has happened since the last question. */
    take() { return this.#events.splice(0); }

    #tell(event) { if (this.#events.length < MOST_EVENTS) this.#events.push({ time: this.now(), ...event }); }

    /**
     * A board calls a port of a server. Returns what listens to it, { take(bytes), over() }, or null when nobody answers.
     * @param line { write(bytes), end() } leads to the board.
     */
    dial(name, port, line) {
        const host = name.toLowerCase(), site = this.#sites.get(host), refuse = reason => this.#tell({ kind: 'refused', host, port, reason });
        if (MQTT.includes(port)) return new Door(line, host, port, inside => this.broker.accept(inside), refuse);
        if (!site && !this.isOpen) { refuse('closed'); return null; }
        return new Door(line, host, port, (inside, isSafe) => this.#visit(inside, host, addressOf(host, port, isSafe), site), refuse);
    }

    #visit(line, host, address, site) {
        return new Visit(site ? request => site.handle(request) : request => this.#fetch(host, address, request), line, (request, answer) => this.#tell({
            kind: 'request', method: request.method, url: address + request.path, status: answer.status, reason: answer.reason ?? null, sent: shown(request.body), text: shown(answer.body ?? new Uint8Array()) }));
    }

    async #fetch(host, address, { method, path, headers, body }) {
        // A page of a safe site may ask only safe servers.
        const url = new URL((globalThis.location?.protocol === 'https:' ? address.replace(/^http:/, 'https:') : address) + path);
        const failed = reason => ({ status: 502, reason, type: 'text/plain', body: new TextEncoder().encode(`The simulator could not reach ${host}.`) });
        // The server of the editor itself is not for the sketches.
        if (url.origin === globalThis.location?.origin) return failed('own');
        try {
            const answer = await this.ask(url, { method, headers: [...headers].filter(([name]) => !OWN_HEADERS.includes(name)), body: ['GET', 'HEAD'].includes(method) ? undefined : body, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' });
            return { status: answer.status, type: answer.headers.get('content-type'), body: new Uint8Array(await answer.arrayBuffer()) };
        } catch { return failed('blocked'); }
    }
}

const addressOf = (host, port, isSafe) => `http${isSafe ? 's' : ''}://${host}${port === (isSafe ? 443 : 80) ? '' : `:${port}`}`;

/** The beginning of a connection. The first byte says whether the board wants a safe one, on any port. */
class Door {
    #behind = null;
    /** @param accept Gets the line and whether it is safe, and gives what listens to it. */
    constructor(line, host, port, accept, refuse) { Object.assign(this, { line, host, port, accept, refuse }); }

    take(bytes) {
        if (!this.#behind && bytes.length) {
            if (bytes[0] === HELLO) this.#behind = new Secure(this.line, this.host, inside => this.accept(inside, true), this.refuse);
            else if (SECURE.includes(this.port)) { this.refuse('plain'); this.line.end(); this.#behind = { take() { }, over() { } }; }
            else this.#behind = this.accept(this.line, false);
        }
        this.#behind?.take(bytes);
    }

    over() { this.#behind?.over(); }
}

/** A connection of a board to a server of HTTP. The answers go in the order of the requests. */
class Visit {
    #requests; #queue = Promise.resolve(); #waiting = 0; #isOver = false;

    constructor(handle, line, tell) {
        const finish = (request, answer) => { tell(request, answer); if (this.#isOver) return; line.write(answerTo(request, answer)); if (!lasts(request)) { this.#isOver = true; line.end(); } };
        this.line = line;
        this.#requests = new Requests(request => {
            const answer = this.#waiting ? null : handle(request);
            // A virtual server answers at once, so the circuit does the same thing every time.
            if (answer && !(answer instanceof Promise)) { finish(request, answer); return; }
            this.#waiting++; this.#queue = this.#queue.then(() => answer ?? handle(request)).then(result => { this.#waiting--; finish(request, result); });
        });
    }

    take(bytes) { if (this.#isOver) return; try { this.#requests.add(bytes); } catch { this.#isOver = true; this.line.end(); } }
    over() { this.#isOver = true; this.line.end(); }
}
