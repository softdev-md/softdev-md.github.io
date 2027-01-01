// The editor of a program: a text field of the browser with coloured lines under it, so that typing, the keyboard of a phone and undo work as everywhere.
import { argumentsAt, format, paint, suggest } from './cpp.js';

const INDENT = '  ', PAIRS = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'" }, WAIT = 350;
const escape = text => text.replace(/[&<>]/g, letter => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[letter]);

/** Where the marked lines are after a change of the text: they go with it, and those that are gone lose their mark. A mark is a line with something about it. */
export function moveLines(marked, before, after) {
    if (!marked.size) return marked;
    let head = 0; while (head < before.length && head < after.length && before[head] === after[head]) head++;
    let tail = 0; while (tail < before.length - head && tail < after.length - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
    const moved = [...marked].map(([line, about]) => [line <= head ? line : line > before.length - tail ? line + after.length - before.length : line <= after.length - tail ? line : 0, about]);
    return new Map(moved.filter(([line]) => line > 0));
}

export class CodeView {
    #input; #paint; #gutter; #list; #lines = ['']; #states = [false]; #marks = new Map(); #abort = new AbortController(); #observer; #timer; #sent = ''; #typed; #key = null; #places = new Map(); #width = 0; #words = null; #index = 0; #shown = ''; #stops = new Map(); #here = 0; #caller = 0;

    #toggled; #asked; #sized; #hint; #line = 19;

    /** @param host { typed: (key, text, stops, conditions), toggled: (key, line), asked: (key, line), sized: (step) } The element has a gutter, a layer for the colours, a text field, a list and a hint. */
    constructor(element, host) {
        this.element = element; this.#typed = host.typed; this.#toggled = host.toggled; this.#asked = host.asked; this.#sized = host.sized;
        this.#input = element.querySelector('textarea'); this.#paint = element.querySelector('pre'); this.#gutter = element.querySelector('.code-gutter'); this.#list = element.querySelector('.code-words'); this.#hint = element.querySelector('.code-hint');
        const listen = (name, handler, options) => this.#input.addEventListener(name, handler, { signal: this.#abort.signal, ...options });
        listen('input', event => { this.#changed(); this.#suggest(event); });
        listen('scroll', () => { this.#draw(); this.#hide(); }, { passive: true });
        listen('keydown', event => this.#keyDown(event));
        // When only the window loses the focus, the help stays.
        listen('blur', () => { this.flush(); setTimeout(() => { if (document.activeElement !== this.#input) this.#hide(); }, 150); });
        listen('click', () => this.#hide());
        // The wheel with Ctrl changes the size of the letters, as in other editors.
        element.addEventListener('wheel', event => { if (!event.ctrlKey || !event.deltaY) return; event.preventDefault(); this.#sized(event.deltaY < 0 ? 1 : -1); }, { signal: this.#abort.signal, passive: false });
        for (const name of ['keyup', 'click', 'focus', 'blur']) listen(name, () => { this.#draw(); this.#explain(); });
        this.#list.addEventListener('pointerdown', event => { const item = event.target.closest('[data-index]'); if (!item) return; event.preventDefault(); this.#index = +item.dataset.index; this.#take(); }, { signal: this.#abort.signal });
        this.#gutter.addEventListener('click', event => { const item = event.target.closest('[data-line]'); if (item) this.toggleStop(+item.dataset.line); }, { signal: this.#abort.signal });
        this.#gutter.addEventListener('contextmenu', event => { event.preventDefault(); const item = event.target.closest('[data-line]'); if (item) this.askStop(+item.dataset.line); }, { signal: this.#abort.signal });
        this.#observer = new ResizeObserver(() => { this.#shown = ''; this.#draw(); }); this.#observer.observe(element);
    }

    dispose() { this.flush(); this.#abort.abort(); this.#observer.disconnect(); }

    get text() { return this.#input.value; }

    /** The size of the letters in pixels; without one, the style of the page decides. */
    setSize(size) {
        const top = this.#input.scrollTop / this.#line; if (size) this.element.style.setProperty('--code-size', `${size}px`); else this.element.style.removeProperty('--code-size');
        this.#line = parseFloat(getComputedStyle(this.element).lineHeight) || 19; this.#width = 0; this.#shown = ''; this.#input.scrollTop = top * this.#line; this.#hide(); this.#draw();
    }

    /** Puts the lines in order; the caret stays at its letter. */
    format() {
        if (this.#key === null) return false;
        const input = this.#input, before = input.value, after = format(before); if (after === before) return false;
        const caret = input.selectionStart, line = this.#lineAt(caret), letters = before.slice(before.lastIndexOf('\n', caret - 1) + 1, caret).replace(/\s/g, '').length, top = input.scrollTop;
        let head = 0; while (before[head] === after[head]) head++;
        let tail = 0; while (tail < Math.min(before.length, after.length) - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
        const stops = new Map(this.#stops); input.focus(); this.#replace(head, before.length - tail, after.slice(head, after.length - tail)); this.#stops = stops;
        let place = 0; for (let i = 0; i < line; i++) place += this.#lines[i].length + 1;
        for (let left = letters || (this.#lines[line].trim() ? 1 : 0); left && place < after.length && after[place] !== '\n'; place++) if (!/\s/.test(after[place]) && !--left && !letters) break;
        input.setSelectionRange(place, place); input.scrollTop = top; this.#hide(); this.#shown = ''; this.#draw(); return true;
    }

    /** Makes the chosen lines a comment, or takes it away. */
    comment() { if (this.#key !== null) { this.#input.focus(); this.#comment(); } }

    /** Shows a file. The key names the board and the file; the same key with the text this editor has sent changes nothing. */
    show(key, text, marks, stops = [], conditions = [], here = 0, caller = 0) {
        this.#marks = new Map(); for (const { line, column, isError, text: message } of marks) { const known = this.#marks.get(line); if (!known || isError && !known.isError) this.#marks.set(line, { column, isError, message }); }
        if (key !== this.#key || text !== this.#sent) {
            if (this.#key !== null && key !== this.#key) { this.flush(); this.#places.set(this.#key, [this.#input.selectionStart, this.#input.scrollTop]); }
            const isOther = key !== this.#key, [caret, top] = isOther ? this.#places.get(key) ?? [0, 0] : [this.#input.selectionStart, this.#input.scrollTop];
            this.#key = key; this.#sent = text; this.#here = this.#caller = 0; if (this.#input.value !== text) this.#input.value = text;
            this.#input.setSelectionRange(caret, caret); this.#input.scrollTop = top; if (isOther) this.#input.scrollLeft = 0;
            this.#read(0); this.#hide();
        }
        // While the user goes on typing, the stops here are newer.
        if (this.#input.value === text) this.#stops = new Map(stops.map((line, i) => [line, conditions[i] ?? '']));
        const wanted = caller !== this.#caller ? caller || here : here !== this.#here ? here : 0;
        if (wanted) { const top = (wanted - 1) * this.#line, { scrollTop, clientHeight } = this.#input; if (top < scrollTop + this.#line || top > scrollTop + clientHeight - 3 * this.#line) this.#input.scrollTop = Math.max(0, top - clientHeight / 3); }
        this.#here = here; this.#caller = caller;
        this.#shown = ''; this.#draw();
    }

    /** Tells the last changes now. */
    flush() { clearTimeout(this.#timer); const { value } = this.#input; if (this.#key !== null && value !== this.#sent) { this.#sent = value; return this.#typed(this.#key, value, [...this.#stops.keys()], [...this.#stops.values()]); } }

    /** Puts a stop at a line, or takes it away; without a line, at the one with the caret. */
    async toggleStop(line = this.#lineAt(this.#input.selectionStart) + 1) { if (this.#key === null) return; await this.flush(); this.#toggled(this.#key, line); }

    /** The user wants to write the condition of a stop, which may be a new one. */
    async askStop(line = this.#lineAt(this.#input.selectionStart) + 1) { if (this.#key === null) return; await this.flush(); this.#asked(this.#key, line); }

    /** Puts the caret at a place and shows it. */
    reveal(line, column) {
        let at = 0; for (let i = 1; i < line && i <= this.#lines.length; i++) at += this.#lines[i - 1].length + 1;
        at = Math.min(this.text.length, at + Math.max(0, column - 1));
        this.#input.focus(); this.#input.setSelectionRange(at, at); this.#input.scrollTop = Math.max(0, (line - 1) * this.#line - this.#input.clientHeight / 2); this.#draw();
    }

    #changed() { const before = this.#lines; this.#read(); this.#stops = moveLines(this.#stops, before, this.#lines); this.#shown = ''; this.#draw(); clearTimeout(this.#timer); this.#timer = setTimeout(() => this.flush(), WAIT); }

    /** Cuts the text into lines; the state of a line says whether a comment goes on in it. */
    #read() {
        this.#lines = this.#input.value.split('\n'); this.#states.length = 0; let isComment = false;
        for (const line of this.#lines) { this.#states.push(isComment); if (isComment || line.includes('/*')) isComment = paint(line, isComment).isComment; }
        this.#gutter.style.width = `${Math.max(3, String(this.#lines.length).length) + 4}ch`;
    }

    /** Only the lines that are seen are coloured, so a long file is as fast as a short one. */
    #draw() {
        const input = this.#input, { scrollTop, scrollLeft, clientHeight } = input, first = Math.max(0, Math.floor(scrollTop / this.#line) - 2), last = Math.min(this.#lines.length, first + Math.ceil(clientHeight / this.#line) + 5);
        const current = document.activeElement === input && input.selectionStart === input.selectionEnd ? this.#lineAt(input.selectionStart) : -1, key = `${first} ${last} ${current}`;
        if (key !== this.#shown) {
            this.#shown = key; let code = '', numbers = '';
            for (let i = first; i < last; i++) {
                const mark = this.#marks.get(i + 1), kind = mark ? mark.isError ? ' is-error' : ' is-warning' : '';
                code += `<span class="code-line${kind}${this.#here === i + 1 ? ' is-here' : this.#caller === i + 1 ? ' is-caller' : ''}${i === current ? ' is-current' : ''}">${paint(this.#lines[i], this.#states[i]).pieces.map(([name, text]) => name ? `<i class="${name}">${escape(text)}</i>` : escape(text)).join('') || ' '}</span>`;
                const place = (this.#stops.has(i + 1) ? this.#stops.get(i + 1) ? ' is-stop has-condition' : ' is-stop' : '') + (this.#here === i + 1 ? ' is-here' : this.#caller === i + 1 ? ' is-caller' : '');
                numbers += `<span data-line="${i + 1}" class="${kind}${place}${i === current ? ' is-current' : ''}"${mark || this.#stops.get(i + 1) ? ` title="${escape(mark?.message ?? this.#stops.get(i + 1)).replaceAll('"', '&quot;')}"` : ''}>${i + 1}</span>`;
            }
            this.#paint.innerHTML = code; this.#gutter.firstElementChild.innerHTML = numbers;
        }
        this.#paint.style.transform = `translate(${-scrollLeft}px, ${first * this.#line - scrollTop}px)`; this.#gutter.firstElementChild.style.transform = `translateY(${first * this.#line - scrollTop}px)`;
    }

    #lineAt(position) { let line = 0; for (let i = this.#input.value.indexOf('\n'); i >= 0 && i < position; i = this.#input.value.indexOf('\n', i + 1)) line++; return line; }

    // The browser keeps its own undo only for the text that comes this way.
    #insert(text) { if (!document.execCommand('insertText', false, text)) { this.#input.setRangeText(text, this.#input.selectionStart, this.#input.selectionEnd, 'end'); this.#changed(); } }
    #replace(from, to, text) { this.#input.setSelectionRange(from, to); if (text) this.#insert(text); else document.execCommand('delete'); }

    #keyDown(event) {
        if (event.isComposing) return;
        const input = this.#input, { value, selectionStart: start, selectionEnd: end } = input, isCommand = event.ctrlKey || event.metaKey, stop = () => event.preventDefault();
        if (this.#words) {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { stop(); this.#index = (this.#index + (event.key === 'ArrowDown' ? 1 : this.#words.items.length - 1)) % this.#words.items.length; this.#showWords(); return; }
            if (event.key === 'Enter' && !isCommand || event.key === 'Tab') { stop(); this.#take(); return; }
            if (event.key === 'Escape') { stop(); event.stopPropagation(); this.#hide(); return; }
        }
        if (isCommand && event.shiftKey && event.code === 'Space') { stop(); this.#explain(); return; }
        if (isCommand && event.code === 'Space') { stop(); this.#suggest(null); return; }
        if (event.key === 'Escape' && !this.#hint.hidden) { stop(); event.stopPropagation(); this.#hint.hidden = true; return; }
        if (isCommand && event.code === 'Slash') { stop(); this.#comment(); return; }
        if (event.key === 'Tab' && !isCommand && !event.altKey) { stop(); if (start !== end && value.slice(start, end).includes('\n') || event.shiftKey) this.#shift(event.shiftKey ? -1 : 1); else this.#insert(INDENT); return; }
        if (isCommand || event.altKey) return;
        const next = value[end] ?? '';
        if (event.key === 'Enter') {
            stop(); const line = value.slice(value.lastIndexOf('\n', start - 1) + 1, start), indent = /^\s*/.exec(line)[0], isOpen = /[{([]\s*$/.test(line);
            this.#insert('\n' + indent + (isOpen ? INDENT : ''));
            if (isOpen && next === '}') { const caret = input.selectionStart; this.#insert('\n' + indent); input.setSelectionRange(caret, caret); this.#draw(); }
            return;
        }
        if (event.key === 'Backspace' && start === end && start > 0 && PAIRS[value[start - 1]] === next && next) { stop(); this.#replace(start - 1, start + 1, ''); return; }
        if (event.key === '}' && start === end) { const from = value.lastIndexOf('\n', start - 1) + 1, line = value.slice(from, start); if (next !== '}' && line && !line.trim() && line.endsWith(INDENT)) { stop(); this.#replace(start - INDENT.length, start, '}'); return; } }
        if (start === end && next === event.key && Object.values(PAIRS).includes(event.key)) { stop(); input.setSelectionRange(start + 1, start + 1); return; }
        if (PAIRS[event.key]) {
            const isQuote = event.key === PAIRS[event.key], isInText = /is-(comment|text)/.test(paint(value.slice(value.lastIndexOf('\n', start - 1) + 1, start), false).pieces.at(-1)?.[0] ?? '');
            if (start !== end) { stop(); const inner = value.slice(start, end); this.#insert(event.key + inner + PAIRS[event.key]); input.setSelectionRange(start + 1, start + 1 + inner.length); }
            else if (!isInText && /^[\s)\]};,]?$/.test(next) && !(isQuote && /\w/.test(value[start - 1] ?? ''))) { stop(); this.#insert(event.key + PAIRS[event.key]); input.setSelectionRange(start + 1, start + 1); }
        }
    }

    /** Changes the lines the choice touches. */
    #lineEdit(change) {
        const input = this.#input, { value } = input, from = value.lastIndexOf('\n', input.selectionStart - 1) + 1; let to = value.indexOf('\n', Math.max(from, input.selectionEnd - (input.selectionEnd > input.selectionStart && value[input.selectionEnd - 1] === '\n' ? 1 : 0))); if (to < 0) to = value.length;
        const text = change(value.slice(from, to).split('\n')).join('\n'); if (text === value.slice(from, to)) return;
        this.#replace(from, to, text); input.setSelectionRange(from, from + text.length); this.#draw();
    }
    #shift(way) { const isOne = this.#input.selectionStart === this.#input.selectionEnd, caret = this.#input.selectionStart, before = this.text.length; this.#lineEdit(lines => lines.map(line => way > 0 ? line ? INDENT + line : line : line.replace(/^(\t| {1,2})/, ''))); if (isOne) { const place = Math.max(0, caret + this.text.length - before); this.#input.setSelectionRange(place, place); } }
    #comment() { this.#lineEdit(lines => { const isOn = lines.every(line => !line.trim() || /^\s*\/\//.test(line)); return lines.map(line => !line.trim() ? line : isOn ? line.replace(/^(\s*)\/\/ ?/, '$1') : line.replace(/^(\s*)/, '$1// ')); }); }

    // ───────── Words

    #suggest(event) {
        const { selectionStart: caret, selectionEnd } = this.#input;
        if (caret !== selectionEnd || event && !/^insert(Text|CompositionText)$/.test(event.inputType) && !(this.#words && event.inputType.startsWith('delete'))) { this.#hide(); this.#explain(); return; }
        this.#words = suggest(this.text, caret); this.#index = 0; if (this.#words) this.#showWords(); else { this.#hide(); this.#explain(); }
    }
    #showWords() {
        const { start, items } = this.#words; this.#hint.hidden = true;
        this.#list.innerHTML = items.map((item, i) => `<div role="option" data-index="${i}" aria-selected="${i === this.#index}"${i === this.#index ? ' class="is-active"' : ''}><b>${escape(item.name)}</b><small>${item.call === item.name ? '' : escape(item.call.slice(item.name.length))}</small></div>`).join('');
        this.#list.hidden = false;
        this.#place(this.#list, start, false);
        this.#list.children[this.#index]?.scrollIntoView({ block: 'nearest' });
    }
    #take() {
        const { start, items } = this.#words, item = items[this.#index], { selectionStart: caret } = this.#input, hasCall = this.text[caret] === '('; this.#hide();
        this.#replace(start, caret, item.isCall && !hasCall ? item.name + '()' : item.name); this.#hide();
        if (item.isCall && !hasCall && !item.call.endsWith('()')) { const place = this.#input.selectionStart - 1; this.#input.setSelectionRange(place, place); }
        this.#explain();
    }
    #hide() { this.#words = null; this.#list.hidden = true; this.#hint.hidden = true; }

    /** Shows what the function at the caret wants: the argument that is being written is bold. */
    #explain() {
        const { selectionStart: caret, selectionEnd } = this.#input, found = document.activeElement === this.#input && caret === selectionEnd && this.#list.hidden ? argumentsAt(this.text, caret) : null;
        if (!found) { this.#hint.hidden = true; return; }
        // Of the ways to call a function the one with enough arguments is taken first.
        const calls = [...found.calls.filter(list => list.length > found.index), ...found.calls.filter(list => list.length <= found.index)].slice(0, 3);
        this.#hint.innerHTML = calls.map(list => `<div>${escape(found.name)}(${list.map((item, i) => i === found.index ? `<b>${escape(item)}</b>` : escape(item)).join(', ')})</div>`).join('');
        this.#hint.hidden = false; this.#place(this.#hint, found.start, true);
    }

    /** Puts a small window beside a letter of the text: over its line or under it, where there is room. */
    #place(element, position, isOver) {
        this.#width ||= this.#measure(); const value = this.text, from = value.lastIndexOf('\n', position - 1) + 1, line = this.#lineAt(position), column = [...value.slice(from, position)].reduce((sum, letter) => letter === '\t' ? sum + 2 - sum % 2 : sum + 1, 0);
        const box = this.element.getBoundingClientRect(), left = this.#input.parentElement.offsetLeft + 8 + column * this.#width - this.#input.scrollLeft, top = line * this.#line - this.#input.scrollTop, height = element.offsetHeight, over = top - height - 4, under = top + this.#line + 6;
        element.style.left = `${Math.max(4, Math.min(left, box.width - element.offsetWidth - 6))}px`; element.style.top = `${isOver && over >= 0 || under + height > box.height && over > 0 ? over : under}px`;
    }
    #measure() { const probe = document.createElement('span'); probe.textContent = '0'.repeat(100); this.#paint.append(probe); const { width } = probe.getBoundingClientRect(); probe.remove(); return width / 100; }
}
