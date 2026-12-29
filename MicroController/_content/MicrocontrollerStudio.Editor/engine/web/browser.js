// A small browser for the server of a board: the pages come over the virtual network and live in a frame without rights.
import { ask, Socket } from './http.js';
import { prepare } from './page.js';

/** The board as a guest of a network, and the board that has made a network of its own. */
export const BOARD = '10.0.2.15', OWNER = '192.168.4.1';
const HOPS = 5, PATIENCE = 10, escape = text => text.replace(/[&<>]/g, letter => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[letter]);

/** The address that a person has typed; null when it is not an address of the board. */
export function addressOf(text, home = BOARD) {
    const value = text.trim() || '/';
    try { const url = new URL(/^[a-z]+:\/\//i.test(value) ? value : /^[/?]/.test(value) ? `http://${home}${value}` : /^:\d/.test(value) ? `http://${home}${value}` : `http://${value}`); if (url.hostname.endsWith('.local')) url.hostname = home; return url.protocol === 'http:' && [BOARD, OWNER].includes(url.hostname) ? url.href : null; } catch { return null; }
}

const pathOf = url => { const { pathname, search } = new URL(url); return pathname + search; }, placeOf = url => { const { port, hostname } = new URL(url); return [Number(port) || 80, hostname === OWNER]; };

export class Browser {
    #frame; #connect; #tell; #open = new Map(); #visit = 0; #timer = 0; #history = []; #at = -1; #page = null; #home = null; #state = 'empty'; #title = ''; #abort = new AbortController();

    /** @param connect Opens a line to a port of the board: (port, isOwn). @param tell Takes { home, url, state: 'empty' | 'loading' | 'ready' | 'failed', reason, title, canGoBack }. */
    constructor(frame, connect, tell) {
        this.#frame = frame; this.#connect = connect; this.#tell = tell;
        addEventListener('message', event => { if (event.source === this.#frame.contentWindow && event.data?.studio) this.#hear(event.data); }, { signal: this.#abort.signal });
    }

    dispose() { this.#abort.abort(); this.#tell = () => { }; this.clear(); }

    /** The board has stopped or started anew: its pages are gone. */
    clear() { this.#leave(); this.#history = []; this.#at = -1; this.#page = null; this.#home = null; this.#frame.srcdoc = ''; this.#say('empty'); }

    /** The address of the board in the network; null while it has none. */
    set home(value) { this.#home = value; this.#say(this.#state, { title: this.#title }); }

    /** Opens the first page; the server may start a little later than the network. */
    async welcome() {
        if (this.#page) return;
        for (let i = 0; i < PATIENCE; i++) { const visit = this.#visit + 1; await this.go(`http://${this.#home}/`); if (visit !== this.#visit || this.#state !== 'failed' || !this.#home) return; await new Promise(done => setTimeout(done, 1000)); if (visit !== this.#visit) return; }
    }

    get url() { return this.#page?.url ?? this.#history[this.#at]?.url ?? (this.#home ? `http://${this.#home}/` : ''); }

    #say(state, more = {}) { this.#state = state; this.#title = more.title ?? ''; this.#tell({ home: this.#home, url: this.url, state, reason: null, title: '', canGoBack: this.#at > 0, ...more }); }
    #leave() { this.#visit++; clearTimeout(this.#timer); for (const item of this.#open.values()) item.close(); this.#open.clear(); }

    back() { if (this.#at > 0) { this.#at--; return this.#go(this.#history[this.#at], false); } }
    reload() { if (this.url) return this.#go({ url: this.url }, false); }
    go(url) { return this.#go({ url }, true); }

    /** Asks and follows the server when it sends to another place. */
    async #ask(request, isPage = false) {
        let { url, method = 'GET', headers = {}, body = null } = request;
        for (let hop = 0; hop <= HOPS; hop++) {
            const answer = await ask(this.#connect(...placeOf(url)), { method, path: pathOf(url), host: new URL(url).host, headers: { Accept: isPage ? 'text/html,*/*' : '*/*', ...headers }, body }), target = answer.headers.get('location');
            if (![301, 302, 303, 307, 308].includes(answer.status) || !target) return { answer, url };
            const next = addressOf(new URL(target, url).href, new URL(url).hostname); if (!next) throw new Error('outside');
            url = next; if (answer.status === 303 || method === 'POST' && answer.status < 303) { method = 'GET'; body = null; headers = {}; }
        }
        throw new Error('loop');
    }

    async #go(request, isNew) {
        this.#leave(); const visit = this.#visit; this.#page = { url: request.url }; this.#say('loading');
        try {
            const { answer, url } = await this.#ask(request, true); if (visit !== this.#visit) return;
            // The server has nothing to show, so the page stays.
            if (answer.status === 204) { this.#page = null; this.#say('ready'); return; }
            const type = answer.headers.get('content-type') ?? 'text/html', charset = /charset=([\w-]+)/i.exec(type)?.[1] ?? 'utf-8', text = () => { try { return new TextDecoder(charset).decode(answer.body); } catch { return new TextDecoder().decode(answer.body); } };
            const html = /html/i.test(type) ? text() : /^image\//i.test(type) ? `<img alt="" src="data:${escape(type)};base64,${btoa(Array.from(answer.body, byte => String.fromCharCode(byte)).join(''))}">` : `<pre style="white-space:pre-wrap">${escape(text())}</pre>`;
            const page = await prepare(html, url, async address => { const { answer: file } = await this.#ask({ url: address }); return { body: file.body }; });
            if (visit !== this.#visit) return;
            if (isNew) { this.#history.splice(++this.#at, Infinity, { url }); } else if (this.#at < 0) { this.#history = [{ url }]; this.#at = 0; }
            this.#page = { url }; this.#frame.srcdoc = page.html; this.#say('ready', { title: page.title });
            if (page.refresh) this.#timer = setTimeout(() => this.#go({ url: addressOf(page.refresh.url, new URL(url).hostname) ?? url }, false), Math.max(0.2, page.refresh.seconds) * 1000);
        } catch (error) { if (visit === this.#visit) this.#say('failed', { reason: ['silent', 'refused', 'broken', 'outside', 'loop'].includes(error.message) ? error.message : 'broken' }); }
    }

    /** What the page in the frame asks for. */
    async #hear({ kind, id, url, ...data }) {
        const visit = this.#visit, answer = (name, more = {}) => { if (visit === this.#visit) this.#frame.contentWindow?.postMessage({ studio: true, id, kind: name, ...more }, '*'); };
        const address = url === undefined ? null : addressOf(url.replace(/^ws:/, 'http:'), this.#home ?? BOARD); if (url !== undefined && !address) { answer('failed'); return; }
        switch (kind) {
            case 'go': this.#go({ url: address, method: data.method, headers: data.headers, body: data.body }, true); break;
            case 'reload': this.reload(); break;
            case 'ask': try { const { answer: got, url: from } = await this.#ask({ url: address, method: data.method, headers: data.headers, body: data.body }); answer('answer', { status: got.status, reason: got.reason, headers: [...got.headers].filter(([, value]) => !/[^\t\x20-\xff]/.test(value)), body: got.body, url: from }); } catch { answer('failed'); } break;
            case 'socket': this.#open.set(id, new Socket(this.#connect(...placeOf(address)), { path: pathOf(address), host: new URL(address).host, protocols: data.protocols }, { onOpen: protocol => answer('open', { protocol }), onMessage: text => answer('message', { data: text }), onClose: code => { this.#open.delete(id); answer('close', { code }); } })); break;
            case 'stream': {
                const line = this.#connect(...placeOf(address)); this.#open.set(id, { close: () => { line.onOver?.(); line.close(); } });
                ask(line, { path: pathOf(address), host: new URL(address).host, headers: { Accept: 'text/event-stream', 'Cache-Control': 'no-cache' } }, { onHead: () => answer('open'), onBody: part => answer('part', { data: part.slice() }) }).catch(() => { }).finally(() => { this.#open.delete(id); answer('close'); });
                break;
            }
            case 'say': this.#open.get(id)?.send?.(data.data); break;
            case 'leave': this.#open.get(id)?.close(data.code); break;
        }
    }
}
