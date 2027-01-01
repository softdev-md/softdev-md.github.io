// The sizes and the outlines of the blocks. A block is its rows of words and places, with the bodies between them.
import { BLOCKS, GROUPS, shapeOf } from './catalog.js';
import { bitsOf } from './generate.js';

export const FONT = '500 12.5px Inter, "Segoe UI", system-ui, sans-serif';
const PAD = 9, GAP = 6, ROW = 34, FIELD = 22, MOUTH = 26, ARM = 14, HAT = 13;
const measure = (() => { let context; const known = new Map(); return text => { if (!known.has(text)) { context ??= globalThis.document?.createElement('canvas').getContext('2d') ?? { measureText: word => ({ width: word.length * 7 }) }; context.font = FONT; if (known.size > 4000) known.clear(); known.set(text, context.measureText(text).width); } return known.get(text); }; })();

/** What a choice shows: the words of its value in the language of the user. */
export function wordOf(spec, value, language) { if (spec.kind === 'number') return value === '' ? ' ' : value; const option = spec.options?.find(([key]) => key === value); return option ? option[language === 'ru' ? 1 : 2] ?? option[1] : value; }

/** Lays out a block: { block, width, height, shape, rows, items, mouths }. Every place is counted from its left upper corner. */
export function layOut(block, context) {
    const { program, language } = context, shape = shapeOf(block, program), isStep = shape.shape === 'step' || shape.shape === 'hat', items = [], mouths = [], top = shape.shape === 'hat' ? HAT : 0;
    let y = top, x = PAD, row = [], width = 0; const least = isStep ? ROW : FIELD;
    const endRow = () => { const height = Math.max(least, ...row.map(item => item.height + (isStep ? 10 : 4))); for (const item of row) item.y = y + (height - item.height) / 2; width = Math.max(width, x - GAP + PAD); y += height; x = PAD; row = []; };
    const put = item => { item.x = x; x += item.width + GAP; row.push(item); items.push(item); };
    if (!isStep && shape.shape === 'flag') x = PAD + 5;
    for (const piece of shape[language].split(/(%[a-z]\w*)/i)) {
        const spec = piece[0] === '%' ? shape.places[piece.slice(1)] : null, place = piece.slice(1);
        if (!spec) { const word = piece.trim(); if (word) put({ kind: 'word', text: word, width: measure(word), height: 16 }); continue; }
        if (spec.kind === 'body') { if (row.length) endRow(); const list = (block.s[place] ?? []).map(inner => layOut(inner, context)), height = Math.max(MOUTH, list.reduce((sum, inner) => sum + inner.height, 0)); mouths.push({ place, y, height, list }); y += height; continue; }
        const inner = block.v[place]; if (inner?.type) { const node = layOut(inner, context); put({ kind: 'value', place, node, width: node.width, height: node.height }); continue; }
        if (spec.kind === 'picture') { const step = 4; put({ kind: 'picture', place, spec, bits: bitsOf(block.f[place] ?? spec.other, spec.width * spec.height), step, width: spec.width * step + 6, height: spec.height * step + 6 }); continue; }
        if (spec.kind === 'flag') { put({ kind: 'flag', place, spec, width: 42, height: FIELD }); continue; }
        if (spec.kind === 'color') { put({ kind: 'color', place, spec, value: inner ?? spec.other, width: 34, height: FIELD }); continue; }
        const isOpen = ['number', 'text', 'pin', 'name'].includes(spec.kind), value = String((isOpen && spec.kind !== 'name' ? inner : block.f[place]) ?? spec.other ?? ''), text = wordOf(spec, value, language) || (spec.kind === 'variable' ? context.words.variable : '');
        const hasArrow = ['choice', 'variable', 'function', 'pin'].includes(spec.kind) && !(spec.kind === 'function');
        put({ kind: 'field', place, spec, value, text, hasArrow, isLight: isOpen, isRound: spec.kind === 'number' || spec.kind === 'pin', width: Math.max(spec.kind === 'text' || spec.kind === 'name' ? 34 : 30, measure(text) + 16 + (hasArrow ? 11 : 0)), height: FIELD });
    }
    const isOnlyValue = !isStep && items.length === 1 && items[0].kind === 'field' && block.type === 'number'; if (isOnlyValue) { items[0].x = PAD; }
    if (row.length || !mouths.length) endRow(); else y += 12;
    if (shape.shape === 'flag') { width += 5; }
    width = Math.max(width, isStep ? mouths.length ? 120 : 64 : 34);
    return { block, shape: shape.shape, isEnd: shape.isEnd, color: GROUPS[BLOCKS[block.type].group].color, width, height: y, items, mouths };
}

/** The outline of a block. The notch on the top takes the tooth of the block above. */
export function outlineOf({ shape, width: w, height: h, mouths, isEnd }) {
    if (shape === 'value') { const r = Math.min(h / 2, 13); return `M${r},0H${w - r}a${r},${r} 0 0 1 ${r},${r}V${h - r}a${r},${r} 0 0 1 ${-r},${r}H${r}a${r},${r} 0 0 1 ${-r},${-r}V${r}a${r},${r} 0 0 1 ${r},${-r}Z`; }
    if (shape === 'flag') { const s = Math.min(h / 2, 12); return `M${s},0H${w - s}L${w},${h / 2}L${w - s},${h}H${s}L0,${h / 2}Z`; }
    const start = shape === 'hat' ? `M0,${HAT + 1}C12,-3 70,-5 92,${HAT - 4}H${w - 5}a5,5 0 0 1 5,5` : 'M0,5a5,5 0 0 1 5,-5H14l4,4h10l4,-4H' + (w - 5) + 'a5,5 0 0 1 5,5', tooth = left => `H${left + 32}l-4,4h-10l-4,-4H${left + 5}`;
    return start + mouths.map(({ y, height }) => `V${y - 5}a5,5 0 0 1 -5,5${tooth(ARM)}a5,5 0 0 0 -5,5V${y + height - 5}a5,5 0 0 0 5,5H${w - 5}a5,5 0 0 1 5,5`).join('') + `V${h - 5}a5,5 0 0 1 -5,5${isEnd ? 'H5' : tooth(0)}a5,5 0 0 1 -5,-5Z`;
}

const escape = text => String(text).replace(/[&<>"]/g, letter => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[letter]);

/** Draws a block and all that is in it as SVG. @param view { chosen, marked(id), at(node, x, y) tells where every block is, place(item, block, x, y) tells where every place is, list(blocks, owner, index, x, y) tells where a block may be put } */
export function paint(node, x, y, view) {
    view.at?.(node, x, y); const { block, items, mouths } = node, id = block.id, mark = view.chosen === id ? ' is-chosen' : view.marked?.(id) ? ' is-marked' : '';
    let inner = `<path class="block-body" d="${outlineOf(node)}" fill="${node.color}"/>`;
    for (const item of items) {
        const { x: ix, y: iy, width: w, height: h, place } = item; if (item.kind !== 'word') view.place?.(item, block, x + ix, y + iy);
        if (item.kind === 'word') inner += `<text x="${ix}" y="${iy + 12.5}">${escape(item.text)}</text>`;
        else if (item.kind === 'value') inner += `<g transform="translate(${ix},${iy})">${paint(item.node, x + ix, y + iy, view)}</g>`;
        else {
            const attributes = `class="block-field${item.isLight ? ' is-light' : ''}" data-place="${place}"`;
            if (item.kind === 'flag') inner += `<g ${attributes}><path d="M${ix + 11},${iy}h${w - 22}l11,${h / 2}l-11,${h / 2}h${22 - w}l-11,${-h / 2}Z"/></g>`;
            else if (item.kind === 'color') inner += `<g ${attributes}><rect x="${ix}" y="${iy}" width="${w}" height="${h}" rx="11" style="fill:${/^#[\da-f]{6}$/i.test(item.value) ? item.value : '#ffffff'};stroke:#fff;stroke-width:2"/></g>`;
            else if (item.kind === 'picture') inner += `<g ${attributes}><rect x="${ix}" y="${iy}" width="${w}" height="${h}" rx="3"/>${[...item.bits].map((bit, i) => bit === '1' ? `<rect class="block-dot" x="${ix + 3 + i % item.spec.width * item.step}" y="${iy + 3 + Math.floor(i / item.spec.width) * item.step}" width="${item.step - .6}" height="${item.step - .6}"/>` : '').join('')}</g>`;
            else inner += `<g ${attributes}><rect x="${ix}" y="${iy}" width="${w}" height="${h}" rx="${item.isRound ? 11 : 4}"/><text x="${ix + 8}" y="${iy + 15.5}">${escape(item.text)}</text>${item.hasArrow ? `<path class="block-arrow" d="M${ix + w - 15},${iy + 9}l4,4.5l4,-4.5"/>` : ''}</g>`;
        }
    }
    for (const mouth of mouths) { block.s[mouth.place] ??= []; inner += paintList(mouth.list, block.s[mouth.place], block, ARM, mouth.y, x, y, view); }
    return `<g class="block${mark}" data-id="${id}">${inner}</g>`;
}

/** Draws blocks one under another. */
export function paintList(nodes, blocks, owner, left, top, x, y, view) {
    let at = top, result = ''; view.list?.(blocks, owner, 0, x + left, y + at);
    nodes.forEach((node, i) => { result += `<g transform="translate(${left},${at})">${paint(node, x + left, y + at, view)}</g>`; at += node.height; if (!node.isEnd) view.list?.(blocks, owner, i + 1, x + left, y + at); });
    return result;
}
export const heightOf = nodes => nodes.reduce((sum, node) => sum + node.height, 0);
