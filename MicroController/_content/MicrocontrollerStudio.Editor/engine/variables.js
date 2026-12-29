// Reads the variables of a sketch from the memory and the registers of its board. The compiler tells where they are (SketchDataReader.cs): the places are
// small programs of DWARF, "DWARF Debugging Information Format" 4, part 2.5.

import { ConditionError, evaluate, parse } from './condition.js';

/** How much of a value is shown. */
const MOST_ITEMS = 64, MOST_ROWS = 600, DEEPEST = 6, LONGEST_TEXT = 200, LONGEST_LINE = 72;
const decoder = new TextDecoder(), encoder = new TextEncoder(), NUMBERS = new Set(['boolean', 'character', 'whole', 'natural', 'real', 'enumeration']);

const bytesOf = hex => Uint8Array.from(hex.match(/../g) ?? [], pair => parseInt(pair, 16));

/**
 * Finds a variable.
 * @param chip register(number), registerSize, peek(address, length).
 * @param frame Gives the address of the frame of the function, or null.
 * @returns { address } or { bytes, homes }, or null when the variable is nowhere now. A home is the register of a byte, { register, byte }, or its { address }; a value that
 * the compiler has only counted has no homes.
 */
export function locate(chip, code, frame) {
    const view = new DataView(code.buffer, code.byteOffset, code.length), stack = [], pieces = [], homes = []; let at = 0, place = null, isWhole = true;
    const unsigned = () => { let value = 0, shift = 1, byte; do { byte = code[at++]; value += (byte & 127) * shift; shift *= 128; } while (byte > 127); return value; };
    const signed = () => { let value = 0, shift = 0, byte; do { byte = code[at++]; value |= (byte & 127) << shift; shift += 7; } while (byte > 127); return shift < 32 && byte & 64 ? value | -1 << shift : value; };
    const push = value => { if (value === null || Number.isNaN(value)) isWhole = false; else stack.push(value >>> 0); }, pop = () => { if (!stack.length) isWhole = false; return stack.pop() ?? 0; }, two = make => { const b = pop(), a = pop(); push(make(a, b)); };
    const wide = number => { const value = chip.register(number); return value === null || chip.registerSize > 1 || number > 30 ? value : value | chip.register(number + 1) << 8; };
    const add = (number, offset) => { const value = wide(number); push(value === null ? null : value + offset); };
    const word = (address, size) => { const bytes = chip.peek(address, size); return bytes ? bytes.reduceRight((sum, byte) => sum * 256 + byte, 0) : null; };
    const register = number => { const value = chip.register(number); if (value === null) isWhole = false; else place = { bytes: Uint8Array.from({ length: number === 32 && chip.registerSize === 1 ? 2 : chip.registerSize }, (_, i) => value >>> i * 8), homes: Array.from({ length: chip.registerSize }, (_, byte) => ({ register: number, byte })), isWhole: true }; };
    while (at < code.length && isWhole) {
        const op = code[at++];
        if (op >= 0x30 && op < 0x50) push(op - 0x30); else if (op >= 0x50 && op < 0x70) register(op - 0x50); else if (op >= 0x70 && op < 0x90) add(op - 0x70, signed());
        else switch (op) {
            case 0x03: push(view.getUint32(at, true)); at += 4; break;
            case 0x06: push(word(pop(), chip.registerSize > 1 ? 4 : 2)); break;
            case 0x08: push(code[at++]); break; case 0x09: push(view.getInt8(at++)); break;
            case 0x0a: push(view.getUint16(at, true)); at += 2; break; case 0x0b: push(view.getInt16(at, true)); at += 2; break;
            case 0x0c: case 0x0d: push(view.getUint32(at, true)); at += 4; break;
            case 0x10: push(unsigned()); break; case 0x11: push(signed()); break;
            case 0x12: { const a = pop(); push(a); push(a); break; } case 0x13: pop(); break; case 0x14: push(stack.at(-2) ?? null); break; case 0x15: push(stack.at(-1 - code[at++]) ?? null); break;
            case 0x16: { const b = pop(), a = pop(); push(b); push(a); break; } case 0x17: { const c = pop(), b = pop(), a = pop(); push(c); push(a); push(b); break; }
            case 0x19: push(Math.abs(pop() | 0)); break; case 0x1a: two((a, b) => a & b); break; case 0x1b: two((a, b) => b ? Math.trunc((a | 0) / (b | 0)) : null); break; case 0x1c: two((a, b) => a - b); break;
            case 0x1d: two((a, b) => b ? a % b : null); break; case 0x1e: two(Math.imul); break; case 0x1f: push(-(pop() | 0)); break; case 0x20: push(~pop()); break; case 0x21: two((a, b) => a | b); break; case 0x22: two((a, b) => a + b); break;
            case 0x23: push(pop() + unsigned()); break; case 0x24: two((a, b) => b > 31 ? 0 : a << b); break; case 0x25: two((a, b) => b > 31 ? 0 : a >>> b); break; case 0x26: two((a, b) => (a | 0) >> Math.min(31, b)); break; case 0x27: two((a, b) => a ^ b); break;
            case 0x28: { const jump = view.getInt16(at, true); at += 2; if (pop()) at += jump; break; } case 0x2f: at += 2 + view.getInt16(at, true); break;
            case 0x29: two((a, b) => a === b ? 1 : 0); break; case 0x2a: two((a, b) => (a | 0) >= (b | 0) ? 1 : 0); break; case 0x2b: two((a, b) => (a | 0) > (b | 0) ? 1 : 0); break;
            case 0x2c: two((a, b) => (a | 0) <= (b | 0) ? 1 : 0); break; case 0x2d: two((a, b) => (a | 0) < (b | 0) ? 1 : 0); break; case 0x2e: two((a, b) => a !== b ? 1 : 0); break;
            case 0x90: register(unsigned()); break;
            case 0x91: { const offset = signed(), start = frame(); push(start === null ? null : start + offset); break; }
            case 0x92: { const number = unsigned(); add(number, signed()); break; }
            case 0x93: { const size = unsigned(), address = place || !stack.length ? null : pop(), bytes = place ? place.bytes?.subarray(0, size) : address === null ? null : chip.peek(address, size); if (bytes?.length !== size) return null; pieces.push(...bytes); for (let i = 0; i < size; i++) homes.push(place ? place.homes?.[i] ?? null : { address: address + i }); place = null; break; }
            case 0x94: push(word(pop(), code[at++])); break;
            case 0x96: break; case 0x9c: push(frame()); break;
            case 0x9e: { const length = unsigned(); place = { bytes: code.slice(at, at + length) }; at += length; break; }
            case 0x9f: { const value = pop(); place = { bytes: Uint8Array.from({ length: 8 }, (_, i) => i < 4 ? value >>> i * 8 : 0), isValue: true }; break; }
            // What a register had when the function began, and other things that are not in the board any more.
            default: return null;
        }
    }
    if (!isWhole) return null;
    return pieces.length ? { bytes: Uint8Array.from(pieces), homes } : place ?? (stack.length ? { address: stack.at(-1) } : null);
}

const real = value => { if (!Number.isFinite(value)) return String(value).replace('Infinity', 'inf').replace('NaN', 'nan'); for (let digits = 1; digits < 10; digits++) { const short = Number(value.toPrecision(digits)); if (Math.fround(short) === value) return String(short); } return String(value); };
const quoted = text => `"${text.length > LONGEST_TEXT ? text.slice(0, LONGEST_TEXT) + '…' : text}"`.replace(/(?<=.)["\\](?=.)|[\0-\x1f\x7f]/gs, letter => ({ '\n': '\\n', '\r': '\\r', '\t': '\\t', '"': '\\"', '\\': '\\\\' })[letter] ?? `\\x${letter.charCodeAt(0).toString(16).padStart(2, '0')}`);
const letter = code => code >= 32 && code < 127 ? `'${String.fromCharCode(code)}' (${code})` : String(code);
const short = text => text.length > LONGEST_LINE ? text.slice(0, LONGEST_LINE - 1) + '…' : text;

/** Whether a function is only a part of another one: a compiler may cut a function into two, and one of them calls the other from the line where both begin. */
export const isPartOf = (inner, outer, line) => Boolean(inner && outer && inner !== outer && inner.name === outer.name && inner.file === outer.file && inner.line === outer.line && line === outer.line);

/** The variables of one program. */
export class Variables {
    #chip; #registers; #types; #globals; #constants; #functions; #calls; #statics = []; #left = 0; #path = ''; #twin = null; #places = new Map();

    /** @param data { types, globals, constants, functions } as SketchData.cs has them. Without a chip only the names can be looked at. */
    constructor(chip, data) {
        this.#chip = this.#registers = chip; this.#types = data.types; this.#calls = data.calls; const ready = item => ({ ...item, places: item.places.map(({ from = 0, to = 0, code }) => ({ from, to, code: bytesOf(code) })) });
        const scopeOf = (scope, owner) => {
            const name = scope.name ?? owner, result = { ...scope, frame: scope.frame && ready({ places: scope.frame }).places, variables: scope.variables.map(ready) };
            // A static variable of a function lives all the time too.
            for (const item of result.variables) if (item.places.length === 1 && item.places[0].to === 0 && item.places[0].code.length === 5 && item.places[0].code[0] === 3 && !this.#statics.some(other => other.item.places[0].code.join() === item.places[0].code.join())) this.#statics.push({ item, owner: name });
            result.scopes = (scope.scopes ?? []).map(inner => scopeOf(inner, name)); return result;
        };
        this.#globals = data.globals.map(ready); this.#constants = (data.constants ?? []).map(ready); this.#functions = data.functions.map(scope => scopeOf(scope, null));
    }

    /**
     * What the variables are now.
     * @param here { address, file, line, isStart } where the board stands; without it only what lives all the time is told. A caller has { path, registers } too: its blocks around the place, and its registers.
     * @returns { function, locals, globals }, every one is { name, type, text, isGone, canChange, items, scope }.
     */
    view(here = null) {
        this.#left = MOST_ROWS; this.#places.clear(); const { path, own, address, frame } = this.#stand(here), name = path.findLast(scope => scope.name)?.name ?? null;
        const seen = new Set([...own.values()].map(item => item.places)), row = (item, scope, owner = scope) => { this.#path = `${owner ?? ''}|`; this.#twin = () => this.#next(item, address, frame); return { ...this.#row(item.name, item.type, this.#find(item, address, frame), 0), ...(scope && { scope }) }; };
        return { function: name, locals: [...own.values()].map(item => row(item, undefined, name)), globals: [...this.#globals.map(item => row(item)), ...this.#statics.filter(({ item }) => !seen.has(item.places)).map(({ item, owner }) => row(item, owner))] };
    }

    /**
     * Gives a variable, or a part of it, another value.
     * @param path The path of a row of the last `view`: the function, or nothing for a global one, a stroke, and the names with dots between them. @param text An expression.
     * @param names The texts of the names that `#define` gives.
     * @returns null, or { code, name } when it cannot be done.
     */
    change(here, path, text, names) {
        const target = this.#places.get(path), last = path.slice(path.lastIndexOf('|') + 1).replaceAll('.[', '['); if (!target) return { code: 'gone', name: last };
        try { this.#put(target, evaluate(parse(text.replace(/^\s*=(?!=)/, '')), this.reader(here), names), last); return null; } catch (error) { if (error instanceof ConditionError) return { code: error.code, name: error.name }; throw error; }
    }

    #put({ type, place, bits, twin }, value, name) {
        const fail = (code, about = name) => { throw new ConditionError(code, about); };
        if (type.kind === 'array' || type.kind === 'text') {
            if (value.text === undefined) fail('quotes'); const letters = encoder.encode(value.text), room = this.#room(type, place) ?? fail('fixed'); if (letters.includes(0)) fail('syntax', '\\0'); if (letters.length > room.most) fail('long', String(room.most));
            if (!this.#store(room.place, Uint8Array.of(...letters, 0)) || room.length && !this.#store(room.length.place, room.length.of(letters.length))) fail('fixed'); return;
        }
        if (value.number === undefined) fail('number'); let size = bits ? Math.ceil((bits.bit + bits.bits) / 8) : type.size, bytes = new Uint8Array(size), isMinus = false;
        if (type.kind === 'real') { const view = new DataView(bytes.buffer); if (size === 4) { if (Number.isFinite(value.number) && !Number.isFinite(Math.fround(value.number))) fail('range', '±3.4e38'); view.setFloat32(0, value.number, true); } else view.setFloat64(0, value.number, true); }
        else {
            if (!Number.isInteger(value.number)) fail('whole'); const width = BigInt(bits?.bits ?? size * 8), number = type.kind === 'boolean' ? value.number ? 1n : 0n : value.exact ?? BigInt(value.number);
            const least = type.kind === 'natural' || type.kind === 'boolean' ? 0n : -(1n << width - 1n), most = (1n << (type.kind === 'whole' ? width - 1n : width)) - 1n; if (number < least || number > most) fail('range', `${least}…${most}`);
            let whole = BigInt.asUintN(Number(width), number); isMinus = number < 0n;
            // The neighbours of a bit field stay as they are.
            if (bits) { const old = this.#number(this.#take(place, 0, size) ?? fail('gone'), false, null), mask = (1n << width) - 1n << BigInt(bits.bit); whole = old & ~mask | whole << BigInt(bits.bit); }
            for (let i = 0; i < size; i++) bytes[i] = Number(whole >> BigInt(i * 8) & 255n);
        }
        // The value may be in the memory already, and the program takes it from there.
        if (twin && this.#take(twin, 0, size)?.join() === this.#take(place, 0, size)?.join()) this.#store(twin, bytes);
        // A short number in a wide register fills all of it.
        if (place.isWhole && !bits && size < place.homes.length) { const long = new Uint8Array(place.homes.length).fill(isMinus ? 255 : 0); long.set(bytes); bytes = long; }
        if (!this.#store(place, bytes)) fail('fixed');
    }

    /**
     * The functions that are at one place of the program: the inner ones have become parts of their callers.
     * @returns [{ function, here, scope }], the inner one is the first, and `here` is what `view` takes; nothing for a place outside the sketch.
     */
    callsAt(here) {
        const path = this.#pathTo(here), calls = []; let end = path.length, { file, line } = here;
        for (let i = path.length - 1; i >= 0; i--) if (path[i].name) {
            if (isPartOf(calls.at(-1)?.scope, path[i], line)) { file = path[i].callFile ?? path[i].file; line = path[i].callLine ?? 0; end = i; continue; }
            calls.push({ function: path[i].name, here: { ...here, file, line, path: path.slice(0, end) }, scope: path[i] }); file = path[i].callFile ?? path[i].file; line = path[i].callLine ?? 0; end = i; }
        return calls;
    }

    /** The way back to the callers, for the chip. */
    get calls() { return this.#calls; }

    /** Where the letters of a text are, how many of them fit, and where their count is. The program itself gives a text more room, the editor does not. */
    #room(type, place) {
        if (type.kind === 'array') return { place, most: type.size - 1 };
        const count = (offset, size = this.#chip.registerSize > 1 ? 4 : 2) => ({ place: this.#part(place, offset), of: length => Uint8Array.from({ length: size }, (_, i) => length >>> i * 8) }), start = this.#word(place, 0);
        if (type.size === 16) { const last = this.#word(place, 15, 1); if (last === null) return null; if (last & 128) return { place, most: 14, length: { place: this.#part(place, 15), of: length => Uint8Array.of(length | 128) } }; return start && { place: { address: start }, most: this.#word(place, 4), length: count(8) }; }
        if (this.#chip.registerSize === 1) return start && { place: { address: start }, most: this.#word(place, 2), length: count(4) };
        return start && { place: { address: start }, most: start === place.address + 8 ? 15 : this.#word(place, 8), length: count(4) };
    }

    /** Puts bytes to a place, and gives whether all of them are there. */
    #store(place, bytes) {
        if (!place.bytes) return this.#chip.poke(place.address, bytes); const homes = place.homes?.slice(0, bytes.length) ?? []; if (homes.length < bytes.length || homes.includes(null)) return false; const registers = new Map();
        for (const [i, { address, register, byte }] of homes.entries()) if (address !== undefined) { if (!this.#chip.poke(address, bytes.subarray(i, i + 1))) return false; } else { const old = registers.get(register) ?? this.#registers.register(register) ?? 0; registers.set(register, (old & ~(255 << byte * 8) | bytes[i] << byte * 8) >>> 0); }
        for (const [number, value] of registers) if (!this.#registers.setRegister(number, value)) return false; return true;
    }

    /** Gets ready to read where the board stands, and tells which variables are there. */
    #stand(here) {
        // At the beginning of a function an ESP32 still has the registers of the caller, and the parameters are further in them.
        const chip = here?.registers ?? this.#chip, shift = here?.isStart ? chip?.startShift ?? 0 : 0; this.#registers = shift ? { registerSize: chip.registerSize, register: number => number > 1 && number < 8 ? chip.register(number + shift) : null, setRegister: (number, value) => number > 1 && number < 8 && chip.setRegister(number + shift, value), peek: (address, length) => chip.peek(address, length) } : chip;
        const path = here ? here.path ?? this.#pathTo(here) : [], own = new Map(), first = path.findLastIndex(scope => scope.name), frame = () => this.#frame(path[0], here.address), address = here?.address ?? 0;
        // A name in an inner block hides the same name outside, and what is declared below is not there yet.
        for (const scope of path.slice(Math.max(0, first))) for (const item of scope.variables) if (item.file !== here.file || !here.line || item.line <= here.line) { own.delete(item.name); own.set(item.name, item); }
        return { path, own, address, frame };
    }

    /**
     * Finds single variables for a condition. Every value is { ref, name } and is read by `load`.
     * @param isCheck Whether only the names and the types are looked at: the memory is not read, and every number is 1.
     */
    reader(here, isCheck = false) {
        const { own, address, frame } = this.#stand(here), gone = name => { throw new ConditionError('gone', name); };
        const open = (type, place, name, bits = null) => { const known = this.#types[type]; return known.kind === 'link' && known.name.endsWith('&') ? follow({ type, place }, name) : { ref: { type, place, bits }, name }; };
        const follow = ({ type, place }, name) => { const known = this.#types[type]; if (known.kind !== 'link' || known.item == null) throw new ConditionError('kind', name); return open(known.item, isCheck ? {} : { address: this.#word(place, 0) || gone(name) }, name); };
        const member = ({ type, place }, name) => {
            const known = this.#types[type]; if (known.kind !== 'structure') throw new ConditionError('kind', name);
            for (const item of known.members) { const part = isCheck ? {} : this.#part(place, item.offset); if (item.name === name) return open(item.type, part, name, item.bits ? { bit: item.bit ?? 0, bits: item.bits } : null); if (!item.name && this.#types[item.type].members?.some(inner => inner.name === name)) return member({ type: item.type, place: part }, name); }
            throw new ConditionError('member', name);
        };
        const take = item => { if (isCheck) return item.places.some(({ from, to }) => !to || address >= from && address < to) ? open(item.type, {}, item.name) : gone(item.name); return open(item.type, this.#find(item, address, frame) ?? gone(item.name), item.name); };
        const ends = ref => { const from = this.#word(ref.place, 0), to = this.#word(ref.place, 4); return from === null || to === null || to < from ? null : { from, count: Math.floor((to - from) / this.#types[this.#types[ref.type].item].size) }; };
        return {
            isCheck, member,
            find: full => {
                const name = full.slice(full.lastIndexOf(':') + 1), item = own.get(name) ?? this.#globals.find(other => other.name === name) ?? this.#constants.find(other => other.name === name); if (item) return take(item);
                // Inside a method the members go without `this`, and a name of an enumeration is a number.
                const self = own.get('this'); if (self && this.#types[this.#types[self.type].item]?.members?.some(other => other.name === name)) return member(follow(take(self).ref, 'this').ref, name);
                // A static variable of another function is seen in the panel, so it is known here too.
                const other = this.#statics.find(({ item: found }) => found.name === name); if (other) return take(other.item);
                for (const { names } of this.#types) { const found = names?.find(other => other.name === name); if (found) return { number: found.value, isReal: false, name }; } return null;
            },
            item: (ref, index, name) => {
                const type = this.#types[ref.type]; if (!['array', 'list', 'link'].includes(type.kind) || type.item == null) throw new ConditionError('kind', name); if (isCheck) return open(type.item, {}, name);
                const { size } = this.#types[type.item], list = type.kind === 'list' ? ends(ref) ?? gone(name) : null; if (!Number.isInteger(index) || type.kind !== 'link' && (index < 0 || index >= (list?.count ?? type.count ?? 0))) throw new ConditionError('index', name);
                return type.kind === 'array' ? open(type.item, this.#part(ref.place, index * size), name) : open(type.item, { address: (list ? list.from : this.#word(ref.place, 0) || gone(name)) + index * size }, name);
            },
            size: (ref, name) => { const type = this.#types[ref.type]; if (type.kind !== 'text' && type.kind !== 'list') throw new ConditionError('kind', name); return isCheck ? 1 : type.kind === 'list' ? (ends(ref) ?? gone(name)).count : (this.#text(type, ref.place) ?? gone(name)).length; },
            load: ({ type: index, place, bits }, name) => {
                const type = this.#types[index], isLetters = (type.kind === 'array' || type.kind === 'link') && this.#types[type.item]?.kind === 'character';
                if (type.kind === 'text') return { text: isCheck ? '' : this.#text(type, place) ?? gone(name) };
                if (type.kind === 'array') { if (!isLetters) return {}; if (isCheck) return { text: '' }; const bytes = this.#take(place, 0, Math.min(type.size, 4096)) ?? gone(name), end = bytes.indexOf(0); return { text: decoder.decode(end < 0 ? bytes : bytes.subarray(0, end)) }; }
                if (!['boolean', 'character', 'whole', 'natural', 'real', 'enumeration', 'link'].includes(type.kind)) return {}; const isReal = type.kind === 'real'; if (isCheck) return { number: 1, isReal, ...(isLetters && { text: '' }) };
                const size = bits ? Math.ceil((bits.bit + bits.bits) / 8) : type.size, bytes = this.#take(place, 0, size) ?? gone(name);
                if (isReal) { const view = new DataView(bytes.slice().buffer); return { number: size === 4 ? view.getFloat32(0, true) : size === 8 ? view.getFloat64(0, true) : gone(name), isReal }; }
                const number = Number(this.#number(bytes, type.kind === 'whole' || type.kind === 'character' || type.kind === 'enumeration' && Boolean(type.names?.some(item => item.value < 0)), bits));
                return { number: type.kind === 'boolean' ? Number(number !== 0) : number, isReal, ...(isLetters && { text: number ? this.#letters(number, 2048) ?? '' : '' }) };
            },
        };
    }

    /** The function and the blocks around a place. A function that has become a part of its caller begins where the line of the call does, so the line tells which one is meant. */
    #pathTo({ address, file, line }) {
        const isIn = ({ ranges }) => ranges.some((start, i) => i % 2 === 0 && address >= start && address < ranges[i + 1]), path = [];
        for (let scopes = this.#functions, scope; (scope = scopes.find(isIn)); scopes = scope.scopes) path.push(scope);
        const owners = path.map((scope, index) => ({ scope, index })).filter(({ scope }) => scope.name && scope.file === file && scope.line <= line), owner = owners.reduce((best, item) => !best || item.scope.line >= best.scope.line ? item : best, null);
        if (!owner) return path;
        const next = path.findIndex((scope, i) => i > owner.index && scope.name); return next < 0 ? path : path.slice(0, next);
    }

    #frame(scope, address) { const place = scope?.frame?.find(({ from, to }) => !to || address >= from && address < to); return place ? locate(this.#registers, place.code, () => null)?.address ?? null : null; }

    #find({ places }, address, frame) { const place = places.find(({ from, to }) => !to || address >= from && address < to); return place ? locate(this.#registers, place.code, frame) : null; }

    /** The place in the memory where a variable is as soon as it leaves its register. */
    #next({ places }, address, frame) { const now = places.find(({ from, to }) => to && address >= from && address < to), next = now && places.find(({ from }) => from === now.to), place = next ? locate(this.#registers, next.code, frame) : null; return place?.bytes ? null : place; }

    /** The bytes of a part of a place. A value in a register may be longer than its type. */
    #take(place, offset, size) { if (!place) return null; if (place.bytes) return offset + size <= place.bytes.length ? place.bytes.subarray(offset, offset + size) : null; return size ? this.#chip.peek(place.address + offset, size) : new Uint8Array(); }
    #part(place, offset) { return place?.bytes ? { bytes: place.bytes.subarray(offset), homes: place.homes?.slice(offset) } : { address: place.address + offset }; }

    #row(name, index, place, depth, bits = null) {
        const type = this.#types[index], row = { name, type: type.name }, outer = this.#path, path = depth ? `${outer}.${name}` : outer + name; this.#left--;
        this.#path = path; const value = place && this.#read(type, place, depth, bits); this.#path = outer; if (!value) return { ...row, text: '', isGone: true };
        const canChange = !value.text.endsWith('…"') && this.#keep(path, type, place, bits); return { ...row, ...value, ...(canChange && { canChange }) };
    }

    /** Remembers where a value is when it can be changed. A text that is not shown whole would lose its end. */
    #keep(path, type, place, bits) {
        // A reference is the variable that it means.
        if (type.kind === 'link' && type.name.endsWith('&') && type.item != null) { const address = this.#word(place, 0); return Boolean(address) && this.#keep(path, this.#types[type.item], { address }, null); }
        const isText = type.kind === 'text' || type.kind === 'array' && this.#types[type.item].kind === 'character'; if (!isText && !NUMBERS.has(type.kind) || type.kind === 'real' && type.size !== 4 && type.size !== 8) return false;
        if (place.bytes && (!place.homes || place.homes.slice(0, type.size).includes(null)) || isText && (type.kind === 'array' ? type.size < 2 : !this.#room(type, place))) return false;
        this.#places.set(path, { type, place, bits, twin: place.isWhole ? this.#twin() : null }); return true;
    }

    #rows(items, depth) { const rows = []; for (const make of items) { if (this.#left <= 0) break; rows.push(make(depth + 1)); } return rows; }

    #number(bytes, isSigned, bits) {
        let value = 0n; for (let i = bytes.length - 1; i >= 0; i--) value = value << 8n | BigInt(bytes[i]);
        const width = bits?.bits || bytes.length * 8; if (bits?.bits) value = value >> BigInt(bits.bit) & (1n << BigInt(width)) - 1n;
        return isSigned ? BigInt.asIntN(width, value) : value;
    }

    /** @returns { text, items }, or null when there is nothing to read. */
    #read(type, place, depth, bits) {
        if (type.kind === 'array') return this.#array(type, place, depth);
        if (type.kind === 'structure') return this.#structure(type, place, depth);
        if (type.kind === 'text') { const text = this.#text(type, place); return text === null ? null : { text: quoted(text) }; }
        if (type.kind === 'list') return this.#list(type, place, depth);
        const size = bits ? Math.ceil((bits.bit + bits.bits) / 8) : type.size, bytes = size ? this.#take(place, 0, size) : null; if (!bytes) return null;
        switch (type.kind) {
            case 'boolean': return { text: this.#number(bytes, false, bits) ? 'true' : 'false' };
            case 'character': return { text: letter(Number(this.#number(bytes, true, bits))) };
            case 'whole': return { text: String(this.#number(bytes, true, bits)) };
            case 'natural': return { text: String(this.#number(bytes, false, bits)) };
            case 'real': { const view = new DataView(bytes.slice().buffer); return size === 4 ? { text: real(view.getFloat32(0, true)) } : size === 8 ? { text: String(view.getFloat64(0, true)) } : null; }
            case 'enumeration': { const value = this.#number(bytes, false, bits), signed = this.#number(bytes, true, bits), found = type.names?.find(item => BigInt(item.value) === value || BigInt(item.value) === signed); return { text: found ? `${found.name} (${found.value})` : String(value) }; }
            case 'link': return this.#link(type, Number(this.#number(bytes, false, null)), depth);
            default: return null;
        }
    }

    #link(type, address, depth) {
        const isReference = type.name.endsWith('&'), target = type.item == null ? null : this.#types[type.item], where = `0x${address.toString(16).padStart(type.size * 2, '0')}`;
        if (!address) return { text: 'nullptr' };
        if (!target || depth >= DEEPEST) return { text: where };
        if (target.kind === 'character' && !isReference) { const text = this.#letters(address, LONGEST_TEXT + 1); return { text: text === null ? where : quoted(text) }; }
        const value = this.#read(target, { address }, depth + 1, null); if (!value) return { text: where };
        return isReference ? value : { text: short(`${where} → ${value.text}`), ...(value.items && { items: value.items }) };
    }

    #array(type, place, depth) {
        const item = this.#types[type.item], bytes = item.kind === 'character' ? this.#take(place, 0, Math.min(type.size, 4096)) : null;
        if (bytes) { const end = bytes.indexOf(0); return { text: quoted(decoder.decode(end < 0 ? bytes : bytes.subarray(0, end))) }; }
        return this.#items(type.item, type.count ?? 0, index => this.#part(place, index * item.size), depth);
    }

    #items(index, count, placeOf, depth) {
        const shown = depth < DEEPEST ? Math.min(count, MOST_ITEMS) : 0, items = this.#rows(Array.from({ length: shown }, (_, i) => next => this.#row(`[${i}]`, index, placeOf(i), next)), depth);
        const isCut = items.length < count; return { text: count ? short(`{${items.map(item => item.isGone ? '?' : item.text).join(', ')}${isCut ? ', …' : ''}}`) : '{}', items, ...(isCut && { more: count - items.length }) };
    }

    #structure(type, place, depth) {
        const items = depth < DEEPEST ? this.#rows(type.members.map(member => next => this.#row(member.name, member.type, this.#part(place, member.offset), next, member.bits ? { bit: member.bit ?? 0, bits: member.bits } : null)), depth) : [];
        if (items.length && items.every(item => item.isGone)) return null;
        return { text: short(`{${items.map(item => `${item.name}: ${item.isGone ? '?' : item.text}`).join(', ')}}`), items };
    }

    #word(place, offset, size = this.#chip.registerSize > 1 ? 4 : 2) { const bytes = this.#take(place, offset, size); return bytes ? Number(this.#number(bytes, false, null)) : null; }

    /** `String` of the AVR is { buffer, capacity, length }; that of the ESP32 keeps up to 14 letters in itself, and its last byte tells that; `std::string` is { data, length, … }. */
    #text(type, place) {
        if (type.size === 16) { const last = this.#word(place, 15, 1); if (last === null) return null; if (last & 128) return decoder.decode(this.#take(place, 0, last & 127)); return this.#letters(this.#word(place, 0), this.#word(place, 8)); }
        return this.#letters(this.#word(place, 0), this.#word(place, 4));
    }

    #letters(address, length) {
        if (address === null || length === null) return null; if (!address) return '';
        const bytes = []; for (length = Math.min(length, 2048); bytes.length < length;) { const next = this.#chip.peek(address + bytes.length, Math.min(32, length - bytes.length)) ?? this.#chip.peek(address + bytes.length, 1); if (!next) return bytes.length ? decoder.decode(Uint8Array.from(bytes)) : null; const end = next.indexOf(0); bytes.push(...end < 0 ? next : next.subarray(0, end)); if (end >= 0) break; }
        return decoder.decode(Uint8Array.from(bytes));
    }

    #list(type, place, depth) {
        const from = this.#word(place, 0), to = this.#word(place, 4), { size } = this.#types[type.item]; if (from === null || to === null || to < from || !size || (to - from) / size > 1e6) return null;
        return this.#items(type.item, Math.floor((to - from) / size), index => ({ address: from + index * size }), depth);
    }
}
