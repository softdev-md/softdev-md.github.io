// The script that goes into a page of a board. The page lives in a frame without rights, so all it asks of the board goes to the editor by messages.
/** Runs inside the frame; it is sent there as a text, so it uses nothing from outside. */
function inside(address) {
    const send = (kind, data = {}, transfer = []) => parent.postMessage({ studio: true, kind, ...data }, '*', transfer), waiting = new Map(), here = new URL(address); let last = 0;
    const isBoard = url => (url.protocol === 'http:' || url.protocol === 'ws:') && (url.hostname === here.hostname || url.hostname.endsWith('.local'));
    const resolve = text => new URL(text, here), call = (kind, data, calls) => { const id = ++last; waiting.set(id, calls); send(kind, { id, ...data }); return id; };
    addEventListener('message', event => { if (event.source !== parent || !event.data?.studio) return; const { id, kind, ...data } = event.data; waiting.get(id)?.[kind]?.(data); });

    // Storage is closed in a frame without rights; a page gets one that lives as long as the page.
    for (const name of ['localStorage', 'sessionStorage']) { const map = new Map(); Object.defineProperty(window, name, { value: { getItem: key => map.get(String(key)) ?? null, setItem: (key, value) => { map.set(String(key), String(value)); }, removeItem: key => { map.delete(String(key)); }, clear: () => map.clear(), key: i => [...map.keys()][i] ?? null, get length() { return map.size; } } }); }

    const go = (url, request = {}) => { const target = resolve(url); if (isBoard(target)) send('go', { url: target.href, ...request }); };
    const place = { get href() { return here.href; }, set href(url) { go(url); }, assign: go, replace: go, reload: () => send('reload'), toString: () => here.href };
    for (const name of ['origin', 'protocol', 'host', 'hostname', 'port', 'pathname', 'search', 'hash']) Object.defineProperty(place, name, { get: () => here[name], set: value => { const url = new URL(here); url[name] = value; if (name === 'hash') { here.hash = value; } else go(url.href); } });
    window.__studio = { get location() { return place; }, set location(url) { go(String(url)); } };

    const nativeFetch = window.fetch.bind(window);
    window.fetch = async (input, options = {}) => {
        const url = resolve(input instanceof Request ? input.url : String(input)); if (!isBoard(url)) return nativeFetch(input, options);
        const method = (options.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase(), source = input instanceof Request ? input : options.body == null ? null : new Response(options.body), headers = Object.fromEntries(new Headers(options.headers ?? (input instanceof Request ? input.headers : {})));
        const body = source && !['GET', 'HEAD'].includes(method) ? new Uint8Array(await source.arrayBuffer()) : null; if (body && !headers['content-type'] && source.headers.get('content-type')) headers['content-type'] = source.headers.get('content-type');
        return new Promise((done, fail) => {
            const signal = options.signal; if (signal?.aborted) { fail(signal.reason); return; }
            const id = call('ask', { url: url.href, method, headers, body }, {
                answer: ({ status, reason, headers: names, body: content, url: from }) => { waiting.delete(id); const answer = new Response([204, 205, 304].includes(status) ? null : content, { status: status >= 200 ? status : 500, statusText: reason, headers: names }); Object.defineProperty(answer, 'url', { value: from }); done(answer); },
                failed: () => { waiting.delete(id); fail(new TypeError('Failed to fetch')); },
            });
            signal?.addEventListener('abort', () => { waiting.delete(id); fail(signal.reason); }, { once: true });
        });
    };

    const NativeRequest = window.XMLHttpRequest;
    window.XMLHttpRequest = class extends EventTarget {
        static UNSENT = 0; static OPENED = 1; static HEADERS_RECEIVED = 2; static LOADING = 3; static DONE = 4;
        UNSENT = 0; OPENED = 1; HEADERS_RECEIVED = 2; LOADING = 3; DONE = 4; readyState = 0; status = 0; statusText = ''; response = ''; responseText = ''; responseType = ''; responseURL = ''; responseXML = null; timeout = 0; withCredentials = false; upload = new EventTarget(); #headers = {}; #answer = null; #stop = null;
        open(method, url) { this.method = method.toUpperCase(); this.url = resolve(url); this.#headers = {}; this.#answer = null; this.#state(1); }
        setRequestHeader(name, value) { this.#headers[name] = String(value); }
        overrideMimeType() { }
        getResponseHeader(name) { return this.#answer?.headers.get(name) ?? null; }
        getAllResponseHeaders() { return [...this.#answer?.headers ?? []].map(([name, value]) => `${name}: ${value}\r\n`).join(''); }
        abort() { this.#stop?.abort(); }
        #state(value) { this.readyState = value; this.#tell('readystatechange'); }
        #tell(name) { const event = new ProgressEvent(name); this[`on${name}`]?.call(this, event); this.dispatchEvent(event); }
        async send(body = null) {
            const stop = this.#stop = new AbortController(); let timer, isLate = false; if (this.timeout) timer = setTimeout(() => { isLate = true; stop.abort(); }, this.timeout);
            this.#tell('loadstart');
            try {
                const answer = this.#answer = await fetch(this.url.href, { method: this.method, headers: this.#headers, body: ['GET', 'HEAD'].includes(this.method) ? undefined : body, signal: stop.signal });
                Object.assign(this, { status: answer.status, statusText: answer.statusText, responseURL: answer.url }); this.#state(2);
                const kind = this.responseType;
                if (kind === 'arraybuffer') this.response = await answer.arrayBuffer(); else if (kind === 'blob') this.response = await answer.blob();
                else { const text = await answer.text(); if (kind === 'json') { try { this.response = JSON.parse(text); } catch { this.response = null; } } else { this.response = this.responseText = text; if (/xml/.test(answer.headers.get('content-type') ?? '')) this.responseXML = new DOMParser().parseFromString(text, 'text/xml'); } }
                clearTimeout(timer); this.#state(3); this.#state(4); this.#tell('load');
            } catch { clearTimeout(timer); this.status = 0; this.#state(4); this.#tell(isLate ? 'timeout' : stop.signal.aborted ? 'abort' : 'error'); }
            this.#tell('loadend');
        }
    };
    window.XMLHttpRequest.native = NativeRequest;

    const NativeSocket = window.WebSocket;
    window.WebSocket = class extends EventTarget {
        static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
        CONNECTING = 0; OPEN = 1; CLOSING = 2; CLOSED = 3; readyState = 0; binaryType = 'blob'; bufferedAmount = 0; protocol = ''; extensions = ''; #id;
        constructor(address, protocols = []) {
            super(); const url = resolve(address); this.url = url.href; if (!isBoard(url)) return new NativeSocket(address, protocols);
            this.#id = call('socket', { url: url.href, protocols: [protocols].flat() }, {
                open: ({ protocol }) => { this.protocol = protocol; this.readyState = 1; this.#tell(new Event('open')); },
                message: ({ data }) => this.#tell(new MessageEvent('message', { data: typeof data === 'string' ? data : this.binaryType === 'arraybuffer' ? data.buffer : new Blob([data]), origin: url.origin })),
                close: ({ code }) => { waiting.delete(this.#id); const wasOpen = this.readyState > 0; this.readyState = 3; if (!wasOpen) this.#tell(new Event('error')); this.#tell(new CloseEvent('close', { code, wasClean: code === 1000 })); },
            });
        }
        #tell(event) { this[`on${event.type}`]?.call(this, event); this.dispatchEvent(event); }
        async send(data) { if (this.readyState === 0) throw new DOMException('Still in CONNECTING state', 'InvalidStateError'); if (this.readyState === 1) send('say', { id: this.#id, data: typeof data === 'string' ? data : data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice() : new Uint8Array(data) }); }
        close(code = 1000) { if (this.readyState < 2) { this.readyState = 2; send('leave', { id: this.#id, code }); } }
    };

    const NativeEvents = window.EventSource;
    window.EventSource = class extends EventTarget {
        static CONNECTING = 0; static OPEN = 1; static CLOSED = 2; readyState = 0; #id; #timer; #text = '';
        constructor(address) { super(); const url = resolve(address); this.url = url.href; if (!isBoard(url)) return new NativeEvents(address); this.#begin(); }
        #begin() {
            const decoder = new TextDecoder();
            this.#id = call('stream', { url: this.url }, {
                open: () => { this.readyState = 1; this.#tell(new Event('open')); },
                part: ({ data }) => { this.#text += decoder.decode(data, { stream: true }).replace(/\r\n?/g, '\n'); for (let end; (end = this.#text.indexOf('\n\n')) >= 0;) { this.#read(this.#text.slice(0, end)); this.#text = this.#text.slice(end + 2); } },
                close: () => { waiting.delete(this.#id); if (this.readyState === 2) return; this.readyState = 0; this.#tell(new Event('error')); this.#timer = setTimeout(() => this.#begin(), 3000); },
            });
        }
        #read(block) { let name = 'message', lastEventId = ''; const data = []; for (const line of block.split('\n')) { const [, field, value] = /^([^:]*):? ?(.*)$/.exec(line); if (field === 'event') name = value; else if (field === 'data') data.push(value); else if (field === 'id') lastEventId = value; } if (data.length) this.#tell(new MessageEvent(name, { data: data.join('\n'), lastEventId })); }
        #tell(event) { this[`on${event.type}`]?.call(this, event); this.dispatchEvent(event); }
        close() { clearTimeout(this.#timer); if (this.readyState === 2) return; this.readyState = 2; waiting.delete(this.#id); send('leave', { id: this.#id }); }
    };

    // Links and forms lead through the editor too; the page itself has the first word.
    addEventListener('click', event => {
        const link = event.target.closest?.('a[href]'); if (!link || event.defaultPrevented || event.button) return;
        const text = link.getAttribute('href'); if (/^javascript:/i.test(text)) return;
        event.preventDefault(); if (text.startsWith('#')) document.getElementById(text.slice(1))?.scrollIntoView(); else go(text);
    });
    const submit = async (form, button) => {
        const url = resolve(button?.getAttribute('formaction') ?? form.getAttribute('action') ?? here.href), data = new FormData(form, button ?? undefined), method = (button?.getAttribute('formmethod') ?? form.getAttribute('method') ?? 'get').toUpperCase();
        if (method !== 'POST') { url.search = new URLSearchParams([...data].map(([name, value]) => [name, typeof value === 'string' ? value : value.name])); go(url.href); return; }
        const content = new Response(form.enctype === 'multipart/form-data' ? data : new URLSearchParams([...data].map(([name, value]) => [name, typeof value === 'string' ? value : value.name])));
        go(url.href, { method, headers: { 'Content-Type': content.headers.get('content-type') }, body: new Uint8Array(await content.arrayBuffer()) });
    };
    addEventListener('submit', event => { if (event.defaultPrevented) return; event.preventDefault(); submit(event.target, event.submitter); });
    HTMLFormElement.prototype.submit = function () { submit(this); };

    // Pictures from the board, also those that a program of the page changes.
    const seen = new WeakMap(), show = async image => {
        const text = image.getAttribute('src'); if (!text || /^(data|blob):/.test(text) || seen.get(image) === text) return;
        const url = resolve(text); if (!isBoard(url)) return;
        seen.set(image, text);
        try { const picture = URL.createObjectURL(await (await fetch(url.href)).blob()); if (seen.get(image) !== text) return; image.addEventListener('load', () => URL.revokeObjectURL(picture), { once: true }); image.src = picture; } catch { /* the picture stays broken */ }
    };
    new MutationObserver(changes => { for (const { target, addedNodes } of changes) { if (target.localName === 'img') show(target); for (const node of addedNodes) { if (node.localName === 'img') show(node); else node.querySelectorAll?.('img').forEach(show); } } }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['src'] });
}

/** Programs of a page reach its address through the editor: `location` itself cannot be replaced. */
export const redirect = code => code.replace(/(?<![\w$.'"`-])(?:(?:window|document|self|top|parent)\s*\.\s*)?location(?=\s*(?:\.\s*[a-z]|=(?!=)))/g, '__studio.location');

const POLICY = "default-src https: data: blob: 'unsafe-inline' 'unsafe-eval'; connect-src https: wss: data: blob:; form-action 'none'";

/** Prepares a page of a board for the frame; `load(url)` gives a file of the board as { body, type }. */
export async function prepare(html, address, load) {
    const page = new DOMParser().parseFromString(html, 'text/html'), here = new URL(address), of = text => { try { const url = new URL(text, here); return url.host === here.host && url.protocol === 'http:' ? url : null; } catch { return null; } };
    const text = async url => { try { const answer = await load(url.href); return new TextDecoder().decode(answer.body); } catch { return ''; } };
    let wait = null; const refresh = page.querySelector('meta[http-equiv="refresh" i]');
    if (refresh) { const [, seconds, , target] = /^\s*([\d.]+)\s*(;\s*(?:url\s*=\s*)?['"]?([^'"]*))?/i.exec(refresh.content) ?? []; if (seconds) wait = { seconds: Number(seconds), url: new URL(target || here.href, here).href }; refresh.remove(); }
    // One after another: a small server talks to one visitor at a time.
    for (const link of page.querySelectorAll('link[href]')) {
        const url = of(link.getAttribute('href')); if (!url) continue;
        if (/\bstylesheet\b/i.test(link.rel)) { const style = page.createElement('style'); style.textContent = await text(url); if (link.media) style.media = link.media; link.replaceWith(style); } else link.remove();
    }
    for (const script of page.querySelectorAll('script')) {
        const source = script.getAttribute('src'), url = source && of(source); if (source && !url) continue;
        const code = redirect(url ? await text(url) : script.textContent);
        // A program with a delay runs after the page is read, so it keeps an address of its own.
        if (url && (script.defer || script.async || script.type === 'module' || /<\/script/i.test(code))) script.src = `data:text/javascript;charset=utf-8,${encodeURIComponent(code)}`; else { script.removeAttribute('src'); script.textContent = code; }
    }
    for (const item of page.querySelectorAll('*')) for (const { name, value } of [...item.attributes]) if (/^on/i.test(name) || /^\s*javascript:/i.test(value)) item.setAttribute(name, redirect(value));
    const start = page.createElement('script'), policy = page.createElement('meta'), base = page.createElement('base');
    start.textContent = `(${inside})(${JSON.stringify(here.href).replaceAll('<', '\\u003c')})`; policy.httpEquiv = 'Content-Security-Policy'; policy.content = POLICY; base.href = here.href;
    page.querySelectorAll('base').forEach(item => item.remove()); page.head.prepend(policy, base, start);
    return { html: '<!DOCTYPE html>' + page.documentElement.outerHTML, title: page.title, refresh: wait };
}
