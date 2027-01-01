// A program of blocks: stacks that stand on a sheet, and the variables. It is plain data, so it lives in the project as JSON.
// A block is { id, type, f: { choice: value }, v: { place: text or block }, s: { body: [blocks] } }; only what differs from the usual is there.
import { BLOCKS, TYPES, inputsOf, shapeOf } from './catalog.js';

const LARGEST = 3000, DEEPEST = 60;

/** What a new program has: the two places where every sketch begins, and the light of the board that blinks. */
export const newProgram = () => readProgram({ stacks: [{ x: 30, y: 30, blocks: [{ type: 'setup' }] }, { x: 30, y: 150, blocks: [{ type: 'loop' }, { type: 'digitalWrite' }, { type: 'delay' }, { type: 'digitalWrite', f: { level: 'LOW' } }, { type: 'delay' }] }] });

/** Reads a program; what this version does not know is left out. */
export function readProgram(source) {
    const data = typeof source === 'string' ? JSON.parse(source) : source, program = { stacks: [], variables: [], functions: new Map(), count: 0 }; let left = LARGEST;
    const wordOf = value => typeof value === 'string' ? value.slice(0, 400) : typeof value === 'number' || typeof value === 'boolean' ? String(value) : undefined;
    const read = (item, depth) => {
        const known = Object.hasOwn(BLOCKS, item?.type ?? '') ? BLOCKS[item.type] : null; if (!known || depth > DEEPEST || left-- <= 0) return null;
        const block = { id: `b${++program.count}`, type: item.type, f: {}, v: {}, s: {} };
        for (const [name, value] of Object.entries(item.f ?? {})) if (/^\w{1,20}$/.test(name) && wordOf(value) !== undefined) block.f[name] = wordOf(value);
        for (const [name, value] of Object.entries(item.v ?? {})) if (/^\w{1,20}$/.test(name)) { const inner = typeof value === 'object' && value ? read(value, depth + 1) : wordOf(value); if (inner !== null && inner !== undefined && !(inner.type && !isValue(inner))) block.v[name] = inner; }
        for (const [name, list] of Object.entries(item.s ?? {})) if (known.places[name]?.kind === 'body' && Array.isArray(list)) block.s[name] = list.map(inner => read(inner, depth + 1)).filter(inner => inner && BLOCKS[inner.type].shape === 'step');
        return block;
    };
    for (const stack of Array.isArray(data?.stacks) ? data.stacks.slice(0, 400) : []) {
        const blocks = (Array.isArray(stack?.blocks) ? stack.blocks : []).map(item => read(item, 0)).filter((block, i) => block && (i === 0 || BLOCKS[block.type].shape === 'step')); if (blocks.length) program.stacks.push({ x: +stack.x || 0, y: +stack.y || 0, blocks: isValue(blocks[0]) ? [blocks[0]] : blocks });
    }
    for (const item of Array.isArray(data?.variables) ? data.variables.slice(0, 200) : []) if (wordOf(item?.name)?.trim() && !program.variables.some(known => known.name === item.name)) program.variables.push({ name: wordOf(item.name).slice(0, 40), type: TYPES.some(([type]) => type === item.type) ? item.type : 'int' });
    return index(program);
}

/** Writes a program for the project. */
export function writeProgram(program) {
    const write = ({ type, f, v, s }) => { const item = { type }; if (Object.keys(f).length) item.f = f; const values = Object.entries(v), bodies = Object.entries(s).filter(([, list]) => list.length); if (values.length) item.v = Object.fromEntries(values.map(([name, value]) => [name, value.type ? write(value) : value])); if (bodies.length) item.s = Object.fromEntries(bodies.map(([name, list]) => [name, list.map(write)])); return item; };
    return JSON.stringify({ stacks: program.stacks.map(({ x, y, blocks }) => ({ x: Math.round(x), y: Math.round(y), blocks: blocks.map(write) })), variables: program.variables });
}

export const isValue = block => ['value', 'flag'].includes(BLOCKS[block.type].shape);
export const isHat = block => BLOCKS[block.type].shape === 'hat';
export const makeBlock = (program, type, more = {}) => ({ id: `b${++program.count}`, type, f: {}, v: {}, s: {}, ...more });

/** Every block of a list with what is inside of it. */
export function* walk(blocks) { for (const block of blocks) { yield block; for (const value of Object.values(block.v)) if (value.type) yield* walk([value]); for (const list of Object.values(block.s)) yield* walk(list); } }
export const all = program => walk(program.stacks.flatMap(stack => stack.blocks));

/** Finds the functions again after a change. Of two with one name the first one counts. */
export function index(program) { program.functions = new Map(); for (const { blocks: [first] } of program.stacks) if (first.type === 'function') { const name = nameOf(first); if (!program.functions.has(name)) program.functions.set(name, first); } return program; }
export const nameOf = block => block.f.name ?? BLOCKS[block.type].places.name.other;

/** The names that may stand in a place for a variable: the variables and the inputs of the functions. */
export const namesOf = program => [...new Set([...program.variables.map(item => item.name), ...[...program.functions.values()].flatMap(inputsOf)])];

/** Where a block is: in a list, or in a place of another block. */
export function find(program, id) {
    const look = (list, owner) => { for (const [i, block] of list.entries()) { if (block.id === id) return { block, list, index: i, owner }; for (const [name, value] of Object.entries(block.v)) if (value.type) { if (value.id === id) return { block: value, parent: block, place: name }; const found = look([value], block); if (found) return found; } for (const inner of Object.values(block.s)) { const found = look(inner, block); if (found) return found; } } return null; };
    for (const stack of program.stacks) { const found = look(stack.blocks, stack); if (found) return found; } return null;
}

/** Takes a block out, with all that stands under it or alone. Gives the blocks. */
export function take(program, id, isAlone = false) {
    const found = find(program, id); if (!found) return [];
    if (found.parent) { delete found.parent.v[found.place]; return [found.block]; }
    const taken = found.list.splice(found.index, isAlone || isHat(found.block) && isAlone ? 1 : Infinity); program.stacks = program.stacks.filter(stack => stack.blocks.length); index(program); return taken;
}

/** Puts blocks at a place: { list, index }, { block, place } or { x, y } of the sheet. What was in the place of a value goes out on the sheet. */
export function put(program, blocks, target) {
    if (target.list) target.list.splice(target.index, 0, ...blocks);
    else if (target.block) { const old = target.block.v[target.place]; target.block.v[target.place] = blocks[0]; if (old?.type) program.stacks.push({ x: (target.x ?? 0) + 40, y: (target.y ?? 0) + 40, blocks: [old] }); }
    else program.stacks.push({ x: target.x, y: target.y, blocks });
    index(program);
}

/** The same blocks with other ids. */
export function copyOf(program, blocks) { const copy = ({ type, f, v, s }) => makeBlock(program, type, { f: { ...f }, v: Object.fromEntries(Object.entries(v).map(([name, value]) => [name, value.type ? copy(value) : value])), s: Object.fromEntries(Object.entries(s).map(([name, list]) => [name, list.map(copy)])) }); return blocks.map(copy); }

/** Changes what stands in a place. A new name of a function goes to its calls too. */
export function change(program, block, place, value) {
    const spec = shapeOf(block, program).places[place]; if (!spec) return;
    if (block.type === 'function' && place === 'name') { const old = nameOf(block), name = value.trim() || old; for (const other of all(program)) if (other.type.startsWith('call') && other.f.name === old && program.functions.get(old) === block) other.f.name = name; block.f.name = name; }
    else if (['number', 'text', 'flag', 'color', 'pin'].includes(spec.kind)) block.v[place] = value; else block.f[place] = value;
    index(program);
}

/** Adds a variable or changes one; the blocks follow its new name. */
export function setVariable(program, old, name, type) {
    name = name.trim().slice(0, 40); if (!name || name !== old && namesOf(program).includes(name)) return false;
    const known = program.variables.find(item => item.name === old); if (!known) { program.variables.push({ name, type }); return true; }
    for (const block of all(program)) if (block.f.var === old) block.f.var = name;
    known.name = name; known.type = type; return true;
}
export const removeVariable = (program, name) => { program.variables = program.variables.filter(item => item.name !== name); };
