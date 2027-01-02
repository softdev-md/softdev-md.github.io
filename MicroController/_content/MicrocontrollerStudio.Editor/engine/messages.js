// The list of the messages of a bus beside its signals. The newest is the first; a click shows where it is in time.
// The frames of a CAN can also be seen as a table: one row for every kind of frame with its last values.
import { byteText } from './decode.js';
import { quantity } from './units.js';

const ROWS = 200, BYTES = 32;
const make = (name, className, text) => { const element = document.createElement(name); if (className) element.className = className; if (text !== undefined) element.textContent = text; return element; };

export class MessageList {
    #items = new Map(); #decoder = null; #format = ''; #drawn = 0; #isTable = false; #translations = null; #abort = new AbortController();

    /** @param host { decoder() => Decoder or undefined, traffic() => Traffic or undefined, partOf(address) => name or undefined, choose(message), words: { refused, more, isTable } } */
    constructor(element, host) {
        this.element = element; this.host = host;
        element.addEventListener('click', event => { const item = event.target.closest('li'), message = item && this.#items.get(item)?.message; if (!message) return; for (const other of element.children) other.classList.toggle('is-chosen', other === item); host.choose(message); }, { signal: this.#abort.signal });
    }

    /** Shows what is new, some times a second. */
    draw(isNow = false) {
        const now = performance.now(); if (!isNow && now - this.#drawn < 120) return; this.#drawn = now;
        const { element, host } = this, decoder = host.decoder(), format = decoder?.bus.format ?? '', messages = (decoder?.messages ?? []).slice(-ROWS);
        const traffic = host.traffic?.(), isTable = !!traffic && !!host.words.isTable;
        // The meaning of a frame does not change, but another language or another file gives it again.
        if (decoder !== this.#decoder || format !== this.#format || isTable !== this.#isTable || traffic?.edition !== this.#translations) { element.replaceChildren(); this.#items.clear(); this.#decoder = decoder; this.#format = format; this.#isTable = isTable; this.#translations = traffic?.edition; element.classList.toggle('is-table', isTable); }
        if (isTable) { this.#drawTable(traffic); return; }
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

    #drawTable({ table }) {
        const { element } = this, kept = new Set(), items = new Map([...this.#items].map(([item, entry]) => [entry.key, [item, entry]]));
        for (const [key, { message, meaning, count, period }] of table) {
            kept.add(key); const [item, entry] = items.get(key) ?? []; if (entry?.message === message) continue;
            const line = this.#line(message, meaning, period ? quantity(period >= 1e8 ? Math.round(period / 1e7) * 10 : period >= 1e7 ? Math.round(period / 1e6) : (period / 1e6).toFixed(1), 'ms') : '—', count);
            // The row stays itself, so that it keeps the focus and the choice.
            if (item) item.firstChild.replaceChildren(...line.firstChild.childNodes); else element.append(line);
            this.#items.set(item ?? line, { key, message });
        }
        for (const [item, { key }] of this.#items) if (!kept.has(key)) { item.remove(); this.#items.delete(item); }
    }

    /** What a frame says: who speaks, and every value in a line of its own. */
    #meaning({ code, name, from, to, note, values }) {
        const head = make('span', 'meaning'); head.append(make('strong', '', code)); if (name) head.append(make('em', '', name)); if (from || to) head.append(make('small', '', [from, to].filter(Boolean).join(' → ')));
        const rows = values.filter(value => value.gap !== 'missing').map(value => { const row = make('span', `value${value.gap ? ' is-bad' : ''}`); row.append(make('span', '', value.name), make('b', '', value.text ?? (value.unit ? quantity(value.value, value.unit) : quantity(value.value, '').trim()))); return row; });
        return [head, ...note ? [make('span', 'note', note)] : [], ...rows];
    }

    #line(message, meaning = this.host.traffic?.()?.meaningOf(message), time = (message.from / 1e9).toFixed(4), count = 0) {
        const { words, partOf } = this.host, item = make('li', message.isRefused || message.isBroken ? 'is-bad' : ''), button = make('button'), body = make('span'); button.type = 'button';
        button.append(make('time', '', time), body); if (count) button.firstChild.append(make('small', '', `${count}×`)); item.append(button);
        const bytes = (values, arrow) => { const line = make('span', 'bytes'); if (arrow) line.append(make('i', '', arrow)); line.append(this.#text(values)); if (message.count > Math.min(values.length, BYTES)) line.append(make('small', '', words.more.replace('{0}', message.count))); return line; };
        if (message.kind === 'i2c') {
            const part = partOf(message.address), line = make('span', 'address'); line.append(make('i', '', message.isRead ? '←' : '→'), make('b', '', `0x${byteText(message.address, 'hex')}`), ...part ? [make('em', '', part)] : [], ...message.isRefused && !message.count ? [make('small', '', words.refused)] : []);
            body.append(line); if (message.count) body.append(bytes(message.bytes));
        } else if (message.kind === 'can') {
            const line = make('span', 'address'); line.append(make('b', '', `0x${byteText(message.address, 'hex').padStart(message.isLong ? 8 : 3, '0')}`), ...message.isRefused ? [make('small', '', words.refused)] : []); body.append(line); if (message.count) body.append(bytes(message.bytes)); if (meaning) body.append(...this.#meaning(meaning));
        } else if (message.kind === 'spi') { const { data, answer } = this.#decoder.bus; if (data) body.append(bytes(message.bytes, '→')); if (answer) body.append(bytes(message.answers, '←')); }
        else body.append(bytes(message.bytes));
        return item;
    }

    #text(bytes) { const texts = bytes.slice(0, BYTES).map(value => this.#format === 'text' && value === 32 ? ' ' : byteText(value, this.#format)); return texts.join(this.#format === 'text' ? '' : ' '); }

    dispose() { this.#abort.abort(); this.element.replaceChildren(); }
}
