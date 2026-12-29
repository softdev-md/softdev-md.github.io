// The list of the messages of a bus beside its signals. The newest is the first; a click shows where it is in time.
import { byteText } from './decode.js';

const ROWS = 200, BYTES = 32;
const make = (name, className, text) => { const element = document.createElement(name); if (className) element.className = className; if (text !== undefined) element.textContent = text; return element; };

export class MessageList {
    #items = new Map(); #decoder = null; #format = ''; #drawn = 0; #abort = new AbortController();

    /** @param host { decoder() => Decoder or undefined, partOf(address) => name or undefined, choose(message), words: { refused, more } } */
    constructor(element, host) {
        this.element = element; this.host = host;
        element.addEventListener('click', event => { const item = event.target.closest('li'), message = item && this.#items.get(item)?.message; if (!message) return; for (const other of element.children) other.classList.toggle('is-chosen', other === item); host.choose(message); }, { signal: this.#abort.signal });
    }

    /** Shows what is new, some times a second. */
    draw(isNow = false) {
        const now = performance.now(); if (!isNow && now - this.#drawn < 120) return; this.#drawn = now;
        const { element, host } = this, decoder = host.decoder(), format = decoder?.bus.format ?? '', messages = (decoder?.messages ?? []).slice(-ROWS);
        if (decoder !== this.#decoder || format !== this.#format) { element.replaceChildren(); this.#items.clear(); this.#decoder = decoder; this.#format = format; }
        const kept = new Set(messages);
        for (const [item, { message }] of this.#items) if (!kept.has(message)) { item.remove(); this.#items.delete(item); }
        const known = new Map([...this.#items].map(([item, entry]) => [entry.message, [item, entry]]));
        for (const message of messages) {
            const [item, entry] = known.get(message) ?? []; if (entry?.isWhole) continue;
            // A message that goes on is written again only when it has more.
            if (entry && entry.count === message.count && !message.isOver) continue;
            const line = this.#line(message); if (item) { item.replaceChildren(...line.childNodes); item.className = line.className; } else element.prepend(line);
            this.#items.set(item ?? line, { message, count: message.count, isWhole: message.isOver });
        }
    }

    #line(message) {
        const { words, partOf } = this.host, item = make('li', message.isRefused || message.isBroken ? 'is-bad' : ''), button = make('button'), body = make('span'); button.type = 'button';
        button.append(make('time', '', (message.from / 1e9).toFixed(4)), body); item.append(button);
        const bytes = (values, arrow) => { const line = make('span', 'bytes'); if (arrow) line.append(make('i', '', arrow)); line.append(this.#text(values)); if (message.count > Math.min(values.length, BYTES)) line.append(make('small', '', words.more.replace('{0}', message.count))); return line; };
        if (message.kind === 'i2c') {
            const part = partOf(message.address), line = make('span', 'address'); line.append(make('i', '', message.isRead ? '←' : '→'), make('b', '', `0x${byteText(message.address, 'hex')}`), ...part ? [make('em', '', part)] : [], ...message.isRefused && !message.count ? [make('small', '', words.refused)] : []);
            body.append(line); if (message.count) body.append(bytes(message.bytes));
        } else if (message.kind === 'spi') { const { data, answer } = this.#decoder.bus; if (data) body.append(bytes(message.bytes, '→')); if (answer) body.append(bytes(message.answers, '←')); }
        else body.append(bytes(message.bytes));
        return item;
    }

    #text(bytes) { const texts = bytes.slice(0, BYTES).map(value => this.#format === 'text' && value === 32 ? ' ' : byteText(value, this.#format)); return texts.join(this.#format === 'text' ? '' : ' '); }

    dispose() { this.#abort.abort(); this.element.replaceChildren(); }
}
