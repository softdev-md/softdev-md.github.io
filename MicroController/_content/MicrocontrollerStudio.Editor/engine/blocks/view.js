// The sheet with the blocks and the list they come from. Blocks are drawn as SVG; what is typed or chosen is an ordinary field over them.
import { BLOCKS, GROUPS, TYPES, pinsOf, shapeOf } from './catalog.js';
import { generate, isTextOf, remarksOf } from './generate.js';
import { heightOf, layOut, paint, paintList, wordOf } from './layout.js';
import { change, copyOf, find, isHat, isValue, makeBlock, namesOf, newProgram, put, readProgram, removeVariable, setVariable, take, writeProgram } from './program.js';

const WORDS = {
    ru: { search: 'Найти блок', variable: 'выбрать', newVariable: 'Новая переменная…', rename: 'Изменить', remove: 'Удалить', name: 'Имя', create: 'Создать', save: 'Сохранить', duplicate: 'Дублировать', removeBlock: 'Удалить', removeOne: 'Удалить только этот', found: 'Найдено', nothing: 'Ничего не нашлось', drop: 'Отпустите, чтобы удалить', fit: 'Показать всё', larger: 'Крупнее', smaller: 'Мельче', sheet: 'Поле с блоками', line: 'Строка', taken: 'Такое имя уже есть', ready: 'Готово',
        loose: 'Этот блок ни к чему не присоединён и в скетч не попадёт', function: 'Функции с таким именем нет', variableRemark: 'Переменная не выбрана', changed: 'В плате другой скетч: его правили руками или он был раньше. Первая правка блоков заменит его. Вернуть можно кнопкой «Отменить».', replace: 'Взять скетч из блоков', inputs: 'Входы функции через запятую: скорость, угол', textHint: 'Текст' },
    en: { search: 'Find a block', variable: 'choose', newVariable: 'New variable…', rename: 'Change', remove: 'Remove', name: 'Name', create: 'Create', save: 'Save', duplicate: 'Duplicate', removeBlock: 'Remove', removeOne: 'Remove only this one', found: 'Found', nothing: 'Nothing is found', drop: 'Let it go to remove', fit: 'Show everything', larger: 'Larger', smaller: 'Smaller', sheet: 'The sheet with the blocks', line: 'Line', taken: 'There is such a name already', ready: 'Done',
        loose: 'This block is not joined to anything and will not be in the sketch', function: 'There is no function with this name', variableRemark: 'No variable is chosen', changed: 'The board has another sketch: it was changed by hand or it was there before. The first change of the blocks will replace it. Undo brings it back.', replace: 'Take the sketch of the blocks', inputs: 'The inputs of the function with commas: speed, angle', textHint: 'Text' },
};
const PALETTE = ['#ff3030', '#ff8000', '#ffd000', '#40d040', '#00c0a0', '#00a0ff', '#3050ff', '#a040ff', '#ff40a0', '#ffffff', '#ffc890', '#000000'];
const LIST_SCALE = .88, REACH = 46, make = (name, className, text) => { const element = document.createElement(name); if (className) element.className = className; if (text !== undefined) element.textContent = text; return element; };

export class BlocksView {
    #program = newProgram(); #part = null; #board = 'arduino-uno'; #language = 'ru'; #sent = null; #host; #abort = new AbortController(); #observer; #view = { x: 24, y: 20, scale: 1 }; #views = new Map(); #group = null; #chosen = null; #hover = null; #sheet; #flyout; #groups; #search; #line; #notice; #popup = null; #popupDone = null; #tools;
    #spots = []; #holes = []; #places = new Map(); #drag = null; #pan = null; #pointers = new Map(); #pinch = null; #hold = 0; #code = { text: '', lines: new Map(), blockAt: [] }; #text = ''; #isOther = false; #buffer = null; #remarks = new Map(); #listed = [];

    /** @param host { changed(part, blocks as JSON, the text of the sketch), lineChosen(line) } */
    constructor(element, host) {
        this.element = element; this.#host = host; element.classList.add('blocks'); element.tabIndex = 0; element.replaceChildren();
        const list = make('div', 'blocks-list'); this.#search = make('input'); this.#search.type = 'search'; const label = make('label', 'search'); label.append(this.#search); this.#groups = make('div', 'blocks-groups'); this.#groups.setAttribute('role', 'tablist'); list.append(label, this.#groups);
        this.#flyout = make('div', 'blocks-flyout'); this.#flyout.hidden = true; this.#sheet = make('div', 'blocks-sheet'); this.#line = make('div', 'blocks-line'); this.#notice = make('div', 'blocks-notice'); this.#notice.hidden = true; this.#tools = make('div', 'blocks-tools');
        element.append(list, this.#flyout, this.#sheet, this.#tools, this.#notice, this.#line);
        const listen = (target, name, handler, options) => target.addEventListener(name, handler, { signal: this.#abort.signal, ...options });
        listen(element, 'pointerdown', event => this.#down(event)); listen(element, 'pointermove', event => this.#move(event)); listen(element, 'pointerup', event => this.#up(event)); listen(element, 'pointercancel', event => this.#cancel(event));
        listen(this.#sheet, 'wheel', event => this.#wheel(event), { passive: false }); listen(element, 'contextmenu', event => this.#menu(event));
        listen(this.#sheet, 'pointerover', event => { if (event.pointerType !== 'touch' && !this.#drag) { this.#hover = event.target.closest?.('[data-id]')?.dataset.id ?? null; this.#tell(); } });
        listen(this.#search, 'input', () => { this.#group = null; this.#showList(); }); listen(this.#search, 'keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); this.#search.value = ''; this.#closeList(); } });
        listen(this.#groups, 'click', event => { const group = event.target.closest('[data-group]')?.dataset.group; if (!group) return; this.#search.value = ''; this.#group = this.#group === group && !this.#isWide() ? null : group; this.#showList(); });
        listen(this.#tools, 'click', event => { const way = event.target.closest('button')?.dataset.way; if (way === 'fit') this.fit(); else if (way) this.#zoom(way === 'in' ? 1.2 : 1 / 1.2); });
        listen(this.#notice, 'click', event => { if (event.target.closest('button')) this.#commit(); }); listen(this.#line, 'click', () => { const line = this.#lineOf(this.#hover ?? this.#chosen); if (line) this.#host.lineChosen(line); });
        listen(document, 'pointerdown', event => { if (this.#popup && !this.#popup.contains(event.target)) this.#close(); }, { capture: true });
        this.#observer = new ResizeObserver(() => { const isWide = this.#isWide(); if (isWide !== this.element.classList.contains('is-wide')) { this.element.classList.toggle('is-wide', isWide); this.#group = isWide ? this.#group ?? 'pins' : null; } this.#showList(); }); this.#observer.observe(element);
    }

    dispose() { this.#close(); this.#abort.abort(); this.#observer.disconnect(); this.element.replaceChildren(); }

    /** Shows the blocks of a board. @param blocks The program as JSON, or null. @param text The main file as it is now. */
    show(part, blocks, text, board, language) {
        const isNew = part !== this.#part, isSame = !isNew && (blocks ?? null) === this.#sent && language === this.#language && board === this.#board; this.#text = text; const isOther = language !== this.#language || !this.#groups.childElementCount;
        if (!isSame) {
            if (isNew && this.#part) this.#views.set(this.#part, { ...this.#view });
            this.#stop(); this.#close(); this.#chosen = this.#hover = null; this.#part = part; this.#board = board; this.#language = language; this.#sent = blocks ?? null;
            try { this.#program = blocks ? readProgram(blocks) : newProgram(); } catch { this.#program = newProgram(); }
            if (!this.#program.stacks.length && !blocks) this.#program = newProgram(); if (isNew) { this.#view = this.#views.get(part) ?? { x: 24, y: 20, scale: 1 }; }
        }
        if (isOther) this.#name(); this.#code = generate(this.#program, this.#board, this.#language); this.#draw(); if (!isSame || isOther) this.#showList();
    }

    /** A key of the keyboard while the sheet has the focus; true when it was for the blocks. */
    key(combination) {
        const block = this.#chosen && find(this.#program, this.#chosen)?.block;
        if (combination === 'Escape') { if (this.#drag) { this.#restore(); return true; } if (this.#chosen) { this.#chosen = null; this.#draw(); return true; } return false; }
        if (combination === 'Ctrl+V') { if (this.#buffer) this.#paste(this.#buffer); return true; }
        if (!block) return ['Delete', 'Backspace', 'Ctrl+C', 'Ctrl+X', 'Ctrl+D'].includes(combination);
        if (combination === 'Delete' || combination === 'Backspace') { this.#remove(block, true); return true; }
        if (combination === 'Ctrl+C' || combination === 'Ctrl+X') { this.#buffer = JSON.stringify({ stacks: [{ blocks: [block] }] }); if (combination === 'Ctrl+X') this.#remove(block, true); return true; }
        if (combination === 'Ctrl+D') { this.#paste(JSON.stringify({ stacks: [{ blocks: [block] }] })); return true; }
        return false;
    }

    /** Whether the user types or chooses something in a small window now. */
    get isBusy() { return !!this.#popup; }

    /** Shows all the blocks at once. */
    fit() {
        let right = 0, bottom = 0, left = Infinity, top = Infinity; for (const stack of this.#program.stacks) { const nodes = this.#lay(stack.blocks); left = Math.min(left, stack.x); top = Math.min(top, stack.y); right = Math.max(right, stack.x + Math.max(...nodes.map(node => node.width))); bottom = Math.max(bottom, stack.y + heightOf(nodes)); }
        if (left === Infinity) return; const { clientWidth, clientHeight } = this.#sheet, covered = this.#covered, scale = Math.min(1.1, Math.max(.35, Math.min((clientWidth - covered - 40) / (right - left), (clientHeight - 60) / (bottom - top)))); this.#view = { scale, x: covered + 20 - left * scale, y: 16 - top * scale }; this.#draw();
    }

    /** How much of the sheet is under the list: on a wide panel the list stands beside it. */
    get #covered() { return this.#flyout.hidden || this.#isWide() ? 0 : this.#flyout.offsetWidth; }
    get #words() { return WORDS[this.#language] ?? WORDS.en; }
    get #context() { return { program: this.#program, language: this.#language, words: this.#words }; }
    #lay(blocks) { return blocks.map(block => layOut(block, this.#context)); }
    #isWide() { return this.element.clientWidth > 760; }

    #name() {
        const words = this.#words; this.#search.placeholder = words.search; this.#search.setAttribute('aria-label', words.search); this.element.setAttribute('aria-label', words.sheet);
        this.#groups.replaceChildren(...Object.entries(GROUPS).map(([group, about]) => { const button = make('button', '', about[this.#language] ?? about.en); button.type = 'button'; button.dataset.group = group; button.setAttribute('role', 'tab'); button.style.setProperty('--group', about.color); return button; }));
        this.#tools.innerHTML = [['out', '−', words.smaller], ['fit', '⛶', words.fit], ['in', '+', words.larger]].map(([way, sign, title]) => `<button type="button" class="icon-button" data-way="${way}" title="${title}" aria-label="${title}">${sign}</button>`).join('');
    }

    // ───────── Drawing

    #draw() {
        const { x, y, scale } = this.#view; this.#spots = []; this.#holes = []; this.#places.clear(); this.#remarks = new Map(remarksOf(this.#program).map(item => [item.id, item.kind]));
        const view = { chosen: this.#chosen, marked: id => this.#remarks.has(id), at: (node, bx, by) => this.#places.set(node.block.id, { x: bx, y: by, node }), place: (item, block, px, py) => this.#holes.push({ item, block, x: px, y: py }), list: (list, owner, index, sx, sy) => this.#spots.push({ list, owner, index, x: sx, y: sy }) };
        let inner = ''; for (const stack of this.#program.stacks) { const nodes = this.#lay(stack.blocks), isLoose = !isHat(stack.blocks[0]); inner += `<g class="${isLoose ? 'is-loose' : ''}" transform="translate(${stack.x},${stack.y})">${paintList(nodes, stack.blocks, stack, 0, 0, stack.x, stack.y, view)}</g>`; }
        const { drag } = { drag: this.#drag }; let over = ''; if (drag?.target) over = drag.target.place ? this.#frame(drag.target) : `<path class="block-target" d="M${drag.target.x},${drag.target.y}h${Math.max(90, drag.nodes[0].width)}"/>`;
        if (drag?.isOut) { const nodes = drag.nodes; over += `<g class="is-dragged" transform="translate(${drag.x},${drag.y})">${paintList(nodes, drag.blocks, null, 0, 0, 0, 0, {})}</g>`; }
        this.#sheet.innerHTML = `<svg width="100%" height="100%"><defs><pattern id="blocks-dots" width="24" height="24" patternUnits="userSpaceOnUse" patternTransform="translate(${x},${y}) scale(${scale})"><circle cx="1" cy="1" r="1"/></pattern></defs><rect class="blocks-ground" width="100%" height="100%" fill="url(#blocks-dots)"/><g transform="translate(${x},${y}) scale(${scale})">${inner}${over}</g></svg>`;
        this.element.classList.toggle('is-dragging', !!drag?.isOut); this.element.classList.toggle('is-removing', !!drag?.isRemoving);
        this.#isOther = !isTextOf(this.#text, this.#code); this.#notice.hidden = !this.#isOther || !!drag; if (this.#isOther && !this.#notice.childElementCount || this.#notice.dataset.language !== this.#language) { const button = make('button', 'icon-button is-framed', this.#words.replace); button.type = 'button'; this.#notice.replaceChildren(make('span', '', this.#words.changed), button); this.#notice.dataset.language = this.#language; }
        this.#tell();
    }
    #frame({ x, y, item }) { return `<rect class="block-target" x="${x - 2}" y="${y - 2}" width="${item.width + 4}" height="${item.height + 4}" rx="10"/>`; }

    /** The line of the sketch that the block under the mouse, or the chosen one, has become. */
    #lineOf(id) { for (let found = id && find(this.#program, id); found; found = found.parent ? find(this.#program, found.parent.id) : null) { const line = this.#code.lines.get(found.block.id); if (line) return line; } return 0; }
    #tell() {
        const id = this.#hover ?? this.#chosen, remark = id && this.#remarks.get(id), line = this.#lineOf(id); this.#line.classList.toggle('is-remark', !!remark);
        this.#line.textContent = this.#drag?.isRemoving ? this.#words.drop : remark ? this.#words[remark === 'variable' ? 'variableRemark' : remark] : line ? `${this.#words.line} ${line}: ${this.#code.text.split('\n')[line - 1].trim()}` : ''; this.#line.hidden = !this.#line.textContent;
    }

    /** The list of the blocks of a group, or of those that have the words of the search. */
    #showList() {
        const words = this.#search.value.trim().toLowerCase(), isShown = !!(this.#group || words); this.#flyout.hidden = !isShown; for (const button of this.#groups.children) button.setAttribute('aria-selected', String(!words && button.dataset.group === this.#group)); if (!isShown) return;
        const program = this.#program, blocks = [], title = words ? this.#words.found : GROUPS[this.#group][this.#language], rows = [];
        const offered = (type, more) => blocks.push(makeBlock(program, type, more));
        for (const [type, known] of Object.entries(BLOCKS)) {
            if (known.isHidden || (words ? !`${known.ru} ${known.en} ${type}`.toLowerCase().replace(/%\w+/g, '').includes(words) : known.group !== this.#group)) continue;
            if (type === 'get') { for (const name of namesOf(program)) offered('get', { f: { var: name } }); continue; }
            offered(type, known.places.var && program.variables.length ? { f: { var: program.variables[0].name } } : {});
        }
        if (this.#group === 'own' && !words) for (const [name, block] of program.functions) offered((block.f.type ?? 'void') === 'void' ? 'call' : 'callValue', { f: { name } });
        this.#listed = []; let y = 6, width = 0, inner = ''; for (const block of blocks) { const [node] = this.#lay([block]); inner += `<g transform="translate(10,${y})">${paint(node, 10, y, {})}</g>`; rows.push({ block, y, node }); y += node.height + 12; width = Math.max(width, node.width + 24); } this.#listed = rows;
        const head = make('div', 'blocks-title', title); const scroll = this.#flyout.scrollTop, isKept = this.#flyout.dataset.shown === `${this.#group} ${words}`; this.#flyout.replaceChildren(head);
        if (this.#group === 'data' && !words) { const button = make('button', 'icon-button is-framed', this.#words.newVariable); button.type = 'button'; button.addEventListener('click', () => this.#askVariable(button.getBoundingClientRect(), null)); this.#flyout.append(button); }
        if (!blocks.length) this.#flyout.append(make('p', 'panel-note', this.#words.nothing)); const holder = make('div'); holder.innerHTML = `<svg width="${Math.ceil(width * LIST_SCALE)}" height="${Math.ceil(y * LIST_SCALE)}"><g transform="scale(${LIST_SCALE})">${inner}</g></svg>`; this.#flyout.append(holder); this.#flyout.dataset.shown = `${this.#group} ${words}`; this.#flyout.scrollTop = isKept ? scroll : 0;
    }
    #closeList() { if (!this.#isWide()) { this.#group = null; this.#search.value = ''; } this.#showList(); }

    // ───────── The pointer

    #point(event) { const box = this.#sheet.getBoundingClientRect(); return [(event.clientX - box.left - this.#view.x) / this.#view.scale, (event.clientY - box.top - this.#view.y) / this.#view.scale]; }

    #down(event) {
        if (event.target.closest('input, button, .blocks-popup, .blocks-notice, .blocks-line') || this.#popup || event.button === 2) return;
        const [x, y] = this.#point(event), isTouch = event.pointerType === 'touch'; this.#pointers.set(event.pointerId, [event.clientX, event.clientY]); this.element.focus({ preventScroll: true });
        if (this.#pointers.size === 2 && !this.#drag?.isOut) { this.#drag = null; this.#pan = null; clearTimeout(this.#hold); const [a, b] = [...this.#pointers.values()]; this.#pinch = { distance: Math.hypot(a[0] - b[0], a[1] - b[1]), ...this.#view, cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2 }; return; }
        const id = event.target.closest('[data-id]')?.dataset.id, place = event.target.closest('[data-place]')?.dataset.place, start = { px: event.clientX, py: event.clientY, pointer: event.pointerId, isTouch };
        if (event.target.closest('.blocks-flyout')) { const row = id && this.#listed.find(item => item.block.id === id || find({ stacks: [{ blocks: [item.block] }] }, id)); if (row) { const box = this.#flyout.querySelector('svg').getBoundingClientRect(); this.#drag = { ...start, source: row.block, dx: (event.clientX - box.left) / LIST_SCALE - 10, dy: (event.clientY - box.top) / LIST_SCALE - row.y }; } return; }
        if (event.button === 1 || !id) { this.#pan = { ...start, x: this.#view.x, y: this.#view.y }; this.element.setPointerCapture(event.pointerId); if (this.#chosen && !id) { this.#chosen = null; this.#draw(); } if (!this.#isWide()) this.#closeList(); return; }
        event.preventDefault(); const at = this.#places.get(id); this.#chosen = id; this.#drag = { ...start, id, place, dx: x - at.x, dy: y - at.y, isCopy: event.ctrlKey || event.metaKey || event.altKey, isAlone: event.shiftKey }; this.element.setPointerCapture(event.pointerId); this.#draw();
        if (isTouch) this.#hold = setTimeout(() => { if (this.#drag && !this.#drag.isOut) { this.#drag = null; this.#menuOf(id, event.clientX, event.clientY); } }, 550);
    }

    #move(event) {
        if (!this.#pointers.has(event.pointerId)) return; this.#pointers.set(event.pointerId, [event.clientX, event.clientY]);
        if (this.#pinch) { if (this.#pointers.size < 2) return; const [a, b] = [...this.#pointers.values()], box = this.#sheet.getBoundingClientRect(), { distance, scale, x, y, cx, cy } = this.#pinch, next = Math.min(2.5, Math.max(.3, scale * Math.hypot(a[0] - b[0], a[1] - b[1]) / distance)), nx = (a[0] + b[0]) / 2, ny = (a[1] + b[1]) / 2; this.#view = { scale: next, x: nx - box.left - (cx - box.left - x) / scale * next, y: ny - box.top - (cy - box.top - y) / scale * next }; this.#draw(); return; }
        if (this.#pan) { this.#view.x = this.#pan.x + event.clientX - this.#pan.px; this.#view.y = this.#pan.y + event.clientY - this.#pan.py; this.#draw(); return; }
        const drag = this.#drag; if (!drag || drag.pointer !== event.pointerId) return;
        if (!drag.isOut) {
            if (Math.hypot(event.clientX - drag.px, event.clientY - drag.py) < (drag.isTouch ? 8 : 4)) return; clearTimeout(this.#hold); drag.before = writeProgram(this.#program); drag.isOut = true;
            if (drag.source) { drag.blocks = copyOf(this.#program, [drag.source]); this.element.setPointerCapture(event.pointerId); if (!this.#isWide()) { this.#group = null; this.#search.value = ''; this.#flyout.hidden = true; } }
            else if (drag.isCopy) { const found = find(this.#program, drag.id); drag.blocks = copyOf(this.#program, [found.block]); } else drag.blocks = take(this.#program, drag.id, drag.isAlone);
            drag.nodes = this.#lay(drag.blocks); this.#chosen = drag.blocks[0].id; this.#draw();
        }
        const [x, y] = this.#point(event); drag.x = x - drag.dx; drag.y = y - drag.dy; const under = document.elementFromPoint(event.clientX, event.clientY), box = this.element.getBoundingClientRect();
        drag.isRemoving = !!under?.closest?.('.blocks-list, .blocks-flyout') && this.element.contains(under) || event.clientX < box.left; drag.target = drag.isRemoving ? null : this.#targetFor(drag); this.#draw();
    }

    /** Where the blocks would join now: the nearest place of a value, or the nearest joint between the steps. */
    #targetFor({ blocks, nodes, x, y }) {
        let best = null, nearest = REACH; const [first] = blocks; if (isHat(first)) return null;
        if (isValue(first)) { const { height } = nodes[0]; for (const hole of this.#holes) { const { item } = hole; if (!['field', 'flag', 'color', 'value'].includes(item.kind) || item.kind === 'field' && !['number', 'text', 'pin'].includes(item.spec.kind)) continue; const distance = Math.hypot(Math.max(0, hole.x - x - 12, x - hole.x - item.width), (hole.y + item.height / 2 - y - height / 2) * 1.4) + Math.abs(hole.x - x) * .05; if (distance < Math.min(nearest, 30)) { nearest = distance; best = { ...hole, place: item.place }; } } return best; }
        const height = heightOf(nodes), isEnd = nodes.at(-1).isEnd;
        for (const spot of this.#spots) { const own = spot.list[0]; if (own && isValue(own) || spot.index === 0 && own && isHat(own) || isEnd && spot.index < spot.list.length) continue; const isAbove = spot.index === 0 && own && this.#program.stacks.includes(spot.owner), distance = Math.hypot(spot.x - x, spot.y - (isAbove ? y + height : y)); if (distance < nearest) { nearest = distance; best = { ...spot, isAbove }; } }
        return best;
    }

    #up(event) {
        this.#pointers.delete(event.pointerId); clearTimeout(this.#hold); if (this.#pinch) { if (!this.#pointers.size) this.#pinch = null; return; }
        if (this.#pan) { this.#pan = null; return; } const drag = this.#drag; this.#drag = null; if (!drag) return;
        if (!drag.isOut) { if (drag.source) { this.#paste(JSON.stringify({ stacks: [{ blocks: [drag.source] }] }), true); return; } const place = drag.place; if (place) this.#edit(drag.id, place); else this.#draw(); return; }
        if (drag.isRemoving) { this.#chosen = null; if (drag.source) this.#draw(); else this.#commit(); return; }
        const { target } = drag; if (target?.isAbove) target.owner.y -= heightOf(drag.nodes);
        put(this.#program, drag.blocks, target ? target.place ? { block: target.block, place: target.place, x: target.x, y: target.y } : { list: target.list, index: target.index } : { x: drag.x, y: drag.y }); this.#commit();
    }
    #cancel(event) { this.#pointers.delete(event.pointerId); clearTimeout(this.#hold); this.#pan = null; this.#pinch = null; if (this.#drag) this.#restore(); }
    #restore() { const drag = this.#drag; this.#drag = null; if (drag?.before) { this.#program = readProgram(drag.before); this.#chosen = null; } this.#draw(); }
    #stop() { clearTimeout(this.#hold); this.#drag = this.#pan = this.#pinch = null; this.#pointers.clear(); }

    #wheel(event) { event.preventDefault(); if (this.#drag?.isOut) return; if (event.ctrlKey) { const box = this.#sheet.getBoundingClientRect(); this.#zoom(Math.exp(-event.deltaY / 400), event.clientX - box.left, event.clientY - box.top); return; } this.#view.x -= event.shiftKey ? event.deltaY : event.deltaX; this.#view.y -= event.shiftKey ? 0 : event.deltaY; this.#close(); this.#draw(); }
    #zoom(times, cx = this.#sheet.clientWidth / 2, cy = this.#sheet.clientHeight / 2) { const { x, y, scale } = this.#view, next = Math.min(2.5, Math.max(.3, scale * times)); this.#view = { scale: next, x: cx - (cx - x) / scale * next, y: cy - (cy - y) / scale * next }; this.#close(); this.#draw(); }

    // ───────── Changes

    /** Tells the project what has changed. */
    #commit() { const blocks = writeProgram(this.#program); this.#code = generate(this.#program, this.#board, this.#language); this.#sent = blocks; this.#text = this.#code.text; this.#draw(); this.#showList(); this.#host.changed(this.#part, blocks, this.#code.text); }
    #remove(block, isAlone) { take(this.#program, block.id, isAlone && !isHat(block)); this.#chosen = this.#hover = null; this.#commit(); }

    /** Puts a copy of a block under the chosen one, or on a free place of the sheet. */
    #paste(json, isFromList = false) {
        const blocks = copyOf(this.#program, readProgram({ ...JSON.parse(json) }).stacks[0]?.blocks ?? []); if (!blocks.length) return; const chosen = this.#chosen && find(this.#program, this.#chosen), isStep = !isValue(blocks[0]) && !isHat(blocks[0]);
        if (isStep && chosen?.list && !shapeOf(chosen.block, this.#program).isEnd && !isValue(chosen.block)) put(this.#program, blocks, { list: chosen.list, index: chosen.index + 1 });
        else if (isStep && isFromList && !chosen && this.#program.stacks.some(stack => stack.blocks[0].type === 'loop' && !shapeOf(stack.blocks.at(-1), this.#program).isEnd)) { const { blocks: list } = this.#program.stacks.find(stack => stack.blocks[0].type === 'loop'); put(this.#program, blocks, { list, index: list.length }); }
        else { const covered = this.#covered, { x, y, scale } = this.#view, shift = this.#program.stacks.length % 6 * 18; put(this.#program, blocks, { x: (covered + (this.#sheet.clientWidth - covered) * .45 - x) / scale + shift, y: (this.#sheet.clientHeight * .5 - y) / scale + shift }); }
        this.#chosen = blocks[0].id; if (isFromList && !this.#isWide()) this.#closeList(); this.#commit();
    }

    // ───────── What is typed and chosen

    #edit(id, place) {
        const found = find(this.#program, id), hole = this.#holes.find(item => item.block.id === id && item.item.place === place); if (!found || !hole) return; const { spec } = hole.item, { block } = found, set = value => { change(this.#program, block, place, value); this.#commit(); };
        const { x, y, scale } = this.#view, box = this.#sheet.getBoundingClientRect(), rect = new DOMRect(box.left + x + hole.x * scale, box.top + y + hole.y * scale, hole.item.width * scale, hole.item.height * scale), now = String((['number', 'text', 'flag', 'color', 'pin'].includes(spec.kind) ? block.v[place] : block.f[place]) ?? spec.other ?? '');
        if (spec.kind === 'flag' || spec.kind === 'function') { this.#draw(); return; }
        if (spec.kind === 'number' || spec.kind === 'text' || spec.kind === 'name') this.#type(rect, now, spec.kind, place, set, scale);
        else if (spec.kind === 'color') this.#chooseColor(rect, now, set); else if (spec.kind === 'picture') this.#drawPicture(rect, hole.item, set);
        else if (spec.kind === 'variable') this.#chooseVariable(rect, now, set);
        else { const values = spec.options ? spec.options.map(([value]) => value) : [...new Set([now, ...pinsOf(this.#board, spec.set)])].sort((a, b) => a.startsWith('A') - b.startsWith('A') || parseInt(a.replace('A', ''), 10) - parseInt(b.replace('A', ''), 10)); this.#choose(rect, values.map(value => ({ text: wordOf(spec, value, this.#language), isChosen: value === now, run: () => set(value) })), !spec.options); }
    }

    /** A small window over the sheet. */
    #open(rect, content, done = null) {
        this.#close(); const popup = make('div', 'blocks-popup'); popup.append(...content); this.element.append(popup); this.#popup = popup; this.#popupDone = done; const box = this.element.getBoundingClientRect(), { offsetWidth: w, offsetHeight: h } = popup, under = rect.bottom - box.top + 5;
        popup.style.left = `${Math.max(4, Math.min(rect.left - box.left, box.width - w - 4))}px`; popup.style.top = `${under + h > box.height - 4 && rect.top - box.top - h - 5 > 0 ? rect.top - box.top - h - 5 : Math.max(4, Math.min(under, box.height - h - 4))}px`;
        popup.addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); this.#popupDone = null; this.#close(); this.element.focus({ preventScroll: true }); } }); return popup;
    }
    #close() { const popup = this.#popup, done = this.#popupDone; if (!popup) return; this.#popup = this.#popupDone = null; popup.remove(); done?.(); }

    #type(rect, now, kind, place, set, scale) {
        const input = make('input', 'blocks-input'); input.value = now; input.spellcheck = false; input.autocomplete = 'off'; if (kind === 'number') input.inputMode = 'decimal'; if (place === 'inputs') input.title = input.placeholder = this.#words.inputs; input.setAttribute('aria-label', place === 'inputs' ? this.#words.inputs : this.#words.textHint);
        let isOver = false; const finish = () => { if (!isOver) { isOver = true; if (input.value !== now) set(kind === 'number' ? input.value.trim().replace(',', '.') || '0' : input.value); else this.#draw(); } }, popup = this.#open(rect, [input], finish); popup.classList.add('is-bare');
        const box = this.element.getBoundingClientRect(); popup.style.left = `${rect.left - box.left}px`; popup.style.top = `${rect.top - box.top}px`; const fitWidth = () => { input.style.width = `${Math.max(rect.width, 50 * scale, input.value.length * 8.4 * scale + 22)}px`; }; Object.assign(input.style, { height: `${rect.height}px`, fontSize: `${Math.max(12.5 * scale, 12)}px`, borderRadius: kind === 'number' ? '20px' : '4px' }); fitWidth();
        input.addEventListener('input', fitWidth); input.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === 'Tab') { event.preventDefault(); this.#close(); this.element.focus({ preventScroll: true }); } }); input.addEventListener('blur', () => this.#close()); input.focus(); input.select();
    }

    #choose(rect, items, isGrid = false) {
        const list = make('div', `blocks-options${isGrid && items.length > 8 ? ' is-grid' : ''}`); list.setAttribute('role', 'listbox');
        list.append(...items.map(item => { const button = make('button', item.isChosen ? 'is-chosen' : '', item.text); button.type = 'button'; button.setAttribute('role', 'option'); button.setAttribute('aria-selected', String(!!item.isChosen)); button.addEventListener('click', () => { this.#popupDone = null; this.#close(); this.element.focus({ preventScroll: true }); item.run(); }); return button; }));
        this.#open(rect, [list]); (list.querySelector('.is-chosen') ?? list.firstElementChild)?.focus();
        list.addEventListener('keydown', event => { const way = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key]; if (!way) return; event.preventDefault(); event.stopPropagation(); const all = [...list.children]; all[(all.indexOf(document.activeElement) + way + all.length) % all.length].focus(); });
    }

    #chooseColor(rect, now, set) {
        const row = make('div', 'blocks-colors'); for (const value of PALETTE) { const button = make('button', value === now.toLowerCase() ? 'is-chosen' : ''); button.type = 'button'; button.style.background = value; button.title = value; button.addEventListener('click', () => { this.#close(); set(value); }); row.append(button); }
        const own = make('input'); own.type = 'color'; own.value = /^#[\da-f]{6}$/i.test(now) ? now : '#ffffff'; own.addEventListener('change', () => { this.#close(); set(own.value); }); row.append(own); this.#open(rect, [row]);
    }

    #drawPicture(rect, item, set) {
        const { width, height } = item.spec, bits = [...item.bits], grid = make('div', 'blocks-dots'); grid.style.gridTemplateColumns = `repeat(${width}, 1fr)`; let brush = null; bits.forEach((bit, i) => { const dot = make('i', bit === '1' ? 'is-on' : ''); dot.dataset.index = i; grid.append(dot); });
        const put = event => { const dot = document.elementFromPoint(event.clientX, event.clientY)?.closest('.blocks-dots i'); if (!dot || brush === null) return; bits[+dot.dataset.index] = brush; dot.classList.toggle('is-on', brush === '1'); };
        grid.addEventListener('pointerdown', event => { const index = event.target.dataset.index; if (index === undefined) return; event.preventDefault(); brush = bits[+index] === '1' ? '0' : '1'; put(event); }); grid.addEventListener('pointermove', put); for (const name of ['pointerup', 'pointerleave']) grid.addEventListener(name, () => { brush = null; });
        const row = make('div', 'blocks-row'), act = (sign, work) => { const button = make('button', 'icon-button is-framed', sign); button.type = 'button'; button.addEventListener('click', () => { const next = work(); next.forEach((bit, i) => { bits[i] = bit; grid.children[i].classList.toggle('is-on', bit === '1'); }); }); return button; }, moved = (dx, dy) => bits.map((_, i) => bits[(Math.floor(i / width) - dy + height) % height * width + (i % width - dx + width) % width]);
        row.append(act('←', () => moved(-1, 0)), act('→', () => moved(1, 0)), act('↑', () => moved(0, -1)), act('↓', () => moved(0, 1)), act('◐', () => bits.map(bit => bit === '1' ? '0' : '1')), act('×', () => bits.map(() => '0'))); const done = make('button', 'icon-button is-framed is-main', this.#words.ready); done.type = 'button'; done.addEventListener('click', () => this.#close()); row.append(done);
        this.#open(rect, [grid, row], () => { const text = bits.join(''); if (text !== item.bits) set(text); });
    }

    #chooseVariable(rect, now, set) {
        const { variables } = this.#program, own = variables.find(item => item.name === now), words = this.#words;
        this.#choose(rect, [...namesOf(this.#program).map(name => ({ text: name, isChosen: name === now, run: () => set(name) })), { text: words.newVariable, run: () => this.#askVariable(rect, null, set) }, ...own ? [{ text: `${words.rename} «${now}»…`, run: () => this.#askVariable(rect, own) }, { text: `${words.remove} «${now}»`, run: () => { removeVariable(this.#program, now); this.#commit(); } }] : []]);
    }
    /** Asks for the name and the kind of a variable. */
    #askVariable(rect, own, set = null) {
        const form = make('form', 'blocks-form'), input = make('input', 'field'), type = make('select', 'field'), button = make('button', 'icon-button is-framed is-main', own ? this.#words.save : this.#words.create); input.value = own?.name ?? ''; input.placeholder = this.#words.name; input.setAttribute('aria-label', this.#words.name); input.maxLength = 40; input.autocomplete = 'off'; button.type = 'submit';
        for (const [value, ru, en] of TYPES) { const option = make('option', '', this.#language === 'ru' ? ru : en); option.value = value; type.append(option); } type.value = own?.type ?? 'int'; form.append(input, type, button);
        form.addEventListener('submit', event => { event.preventDefault(); const name = input.value.trim().replace(/,/g, ' '); if (!setVariable(this.#program, own?.name ?? null, name, type.value)) { input.setCustomValidity(this.#words.taken); input.reportValidity(); return; } this.#popupDone = null; this.#close(); if (set) set(name); else this.#commit(); });
        input.addEventListener('input', () => input.setCustomValidity('')); this.#open(rect, [form]); input.focus();
    }

    #menu(event) { if (event.target.closest('input')) return; event.preventDefault(); const id = event.target.closest('.blocks-sheet [data-id]')?.dataset.id; if (id) this.#menuOf(id, event.clientX, event.clientY); }
    #menuOf(id, x, y) {
        const found = find(this.#program, id); if (!found) return; const { block } = found, words = this.#words; this.#chosen = id; this.#draw(); const line = this.#lineOf(id), hasMore = found.list && found.index < found.list.length - 1 && !isHat(block);
        this.#choose(new DOMRect(x, y, 0, 0), [{ text: words.duplicate, run: () => this.#paste(JSON.stringify({ stacks: [{ blocks: [block] }] })) }, ...line ? [{ text: `${words.line} ${line}`, run: () => this.#host.lineChosen(line) }] : [], ...hasMore ? [{ text: words.removeOne, run: () => this.#remove(block, true) }] : [], { text: words.removeBlock, run: () => this.#remove(block, false) }]);
    }
}
