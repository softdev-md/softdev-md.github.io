// Makes the sketch in C++ of a program of blocks, and tells which line every block is.
import { ANY, ATOM, BLOCKS, inputsOf, shapeOf } from './catalog.js';
import { all, isHat, nameOf, walk } from './program.js';

const LETTERS = Object.fromEntries('а a,б b,в v,г g,д d,е e,ё e,ж zh,з z,и i,й y,к k,л l,м m,н n,о o,п p,р r,с s,т t,у u,ф f,х h,ц ts,ч ch,ш sh,щ sch,ъ ,ы y,ь ,э e,ю yu,я ya,і i,ї i,є e,ґ g'.split(',').map(pair => pair.split(' ')));
// A name of the user must not take the name of something that is there already.
const TAKEN = new Set('setup loop auto bool break byte case char class const continue default delay delete digit do double else enum extern false float for goto if int int8_t int16_t int32_t lcd long map matrix max millis micros min new oled private public random range return round servo short signed sizeof static strip struct switch template this tone true typedef uint8_t uint16_t uint32_t union unsigned using virtual void volatile while word String Serial Wire SPI abs sq sin cos tan sqrt pow log exp y0 y1 yn j0 j1 jn time index'.split(' '));

const MARKS = { ru: '// Этот скетч собран из блоков.', en: '// This sketch is made of blocks.' };

/** Says if a text is the one of a program; the first line may be in the other language. */
export const isTextOf = (text, code) => { const rest = of => Object.values(MARKS).reduce((left, mark) => left.startsWith(`${mark}\n`) ? left.slice(mark.length) : left, of); return rest(text) === rest(code.text); };

/** The name in C++ for a name in any language: "скорость мотора" becomes skorostMotora. */
export function nameFor(text, taken = new Set()) {
    const words = [...text].map(letter => { const small = letter.toLowerCase(), latin = LETTERS[small]; return latin === undefined ? /[\w]/.test(letter) ? letter : ' ' : letter === small ? latin : latin.charAt(0).toUpperCase() + latin.slice(1); }).join('').split(' ').filter(Boolean);
    let name = words.map((word, i) => i ? word.charAt(0).toUpperCase() + word.slice(1) : /^[A-ZА-Я][^A-Z]*$/.test(word) ? word.charAt(0).toLowerCase() + word.slice(1) : word).join('') || 'value'; if (/^\d/.test(name)) name = '_' + name;
    if (TAKEN.has(name) || /^(button|servo|dht)[A-Z]?\d+$/.test(name) || /^i\d*$/.test(name)) name += '_';
    for (let i = 2, first = name; taken.has(name); i++) name = `${first}${i}`; return name;
}

/**
 * Makes the text of the main file. @param board The type of the board: some libraries differ.
 * @returns { text, lines: Map(id of a block => its line from one), blockAt: [id by the line] }
 */
export function generate(program, board = 'arduino-uno', language = 'ru') {
    const isEsp = /esp32/.test(board), isPico = /pico/.test(board), used = program.stacks.filter(stack => isHat(stack.blocks[0])), reached = [...walk(used.flatMap(stack => stack.blocks))], types = new Set(reached.map(block => block.type)), devices = new Set(reached.map(block => BLOCKS[block.type].device).filter(Boolean));
    const includes = new Set(), globals = new Map(), helpers = new Map(), starts = new Map(), modes = new Map(), ready = new Set(), pictures = new Map(), signs = new Map(), names = new Map(), taken = new Set(); let depth = 0;
    for (const { name } of program.variables) { const own = nameFor(name, taken); taken.add(own); names.set(name, own); }
    const functionNames = new Map(); for (const name of program.functions.keys()) { const own = nameFor(name, taken); taken.add(own); functionNames.set(name, own); }
    // An input of a function may have the same name as one of another function.
    for (const block of program.functions.values()) for (const input of inputsOf(block)) if (!names.has(input)) { const own = nameFor(input, taken); taken.add(own); names.set(input, own); }
    const typeOf = name => program.variables.find(item => item.name === name)?.type, quote = text => `"${text.replace(/[\\"]/g, '\\$&').replace(/\n/g, '\\n').replace(/[\0-\x1f]/g, ' ').replace(/\?\?/g, '?\\?')}"`;
    const numberOf = text => { const plain = String(text).trim().replace(',', '.').replace('−', '-'); return /^-?\d+$/.test(plain) ? plain.replace(/^(-?)0+(?=\d)/, '$1') : /^-?\d*\.?\d+$/.test(plain) ? plain.replace(/^(-?)\./, '$10.') : '0'; };
    // A pin that has its own block of the mode, for example in setup, is not touched.
    for (const block of reached) if (block.type === 'pinMode' && typeof (block.v.pin ?? '13') === 'string') modes.set(block.v.pin ?? '13', null);

    const contextOf = block => {
        const shape = shapeOf(block, program), field = name => block.f[name] ?? shape.places[name].other;
        const value = (name, holds = ANY) => {
            const inner = block.v[name], { kind, other } = shape.places[name]; if (kind === 'choice') return field(name);
            if (inner?.type) { const [text, own] = valueOf(inner); return own > holds ? `(${text})` : text; }
            const plain = inner ?? other; if (kind === 'flag') return 'false'; if (kind === 'text') return quote(plain); if (kind === 'color') return '0x' + (/^#[\da-f]{6}$/i.test(plain) ? plain.slice(1).toUpperCase() : 'FFFFFF'); if (kind === 'pin') return /^A?\d{1,2}$/.test(plain) ? plain : '0';
            const number = numberOf(plain); return number.startsWith('-') && holds < ANY ? `(${number})` : number;
        };
        const g = {
            isEsp, isPico, analogMax: isEsp ? 4095 : 1023, field, value, quote,
            whole: (name, otherwise) => { const number = parseInt(field(name), 10); return String(number > 0 && number <= 1024 ? number : otherwise); },
            has: type => types.has(type),
            include: header => includes.add(header), global: (key, line) => { if (!globals.has(key)) globals.set(key, { text: line, id: block.id }); }, helper: (key, code) => { if (!helpers.has(key)) helpers.set(key, code); }, start: (key, line) => { if (!starts.has(key)) starts.set(key, line); },
            mode: (name, mode) => { const pin = value(name); if (/^A?\d+$/.test(pin) && !modes.has(pin)) modes.set(pin, mode); },
            device: (name, make) => { if (!devices.has(name) && !ready.has(name)) { ready.add(name); starts.set(name, make(g).join('\n')); } },
            variable: () => { const name = field('var'); return names.get(name) ?? (program.variables[0] ? names.get(program.variables[0].name) : (globals.has('value') || globals.set('value', { text: 'int value = 0;', id: null }), 'value')); },
            counter: make => { const name = depth ? `i${depth + 1}` : 'i'; depth++; const lines = make(name); depth--; return lines; },
            body: name => linesOf(block.s[name] ?? []).map(line => ({ ...line, text: '  ' + line.text })),
            functionName: () => functionNames.get(field('name')) ?? 'nothing', inputs: () => Object.keys(shape.places).filter(name => /^i\d$/.test(name)),
            picture: name => { const bits = bitsOf(field(name), 64), rows = bits.match(/.{8}/g); if (!pictures.has(bits)) { const own = `PICTURE_${pictures.size + 1}`; pictures.set(bits, own); globals.set(own, { text: `const byte ${own}[] PROGMEM = { ${rows.map(row => `0b${row}`).join(', ')} };`, id: block.id }); } return pictures.get(bits); },
            sign: name => { const bits = bitsOf(field(name), 40); if (!signs.has(bits)) { const number = signs.size % 8, own = `SIGN_${signs.size}`; signs.set(bits, { number, name: own }); globals.set(own, { text: `byte ${own}[] = { ${bits.match(/.{5}/g).map(row => `0b${row}`).join(', ')} };`, id: block.id }); } return signs.get(bits); },
        };
        return g;
    };
    const valueOf = block => { const g = contextOf(block), known = BLOCKS[block.type]; if (block.type.startsWith('call') && !program.functions.has(block.f.name)) return ['0', ATOM]; return known.code(g); };
    const linesOf = blocks => blocks.flatMap(block => { if (block.type === 'call' && !program.functions.has(block.f.name)) return []; return BLOCKS[block.type].code(contextOf(block)).flat().map(line => typeof line === 'string' ? { text: line, id: block.id } : line); });
    const inside = lines => lines.map(line => ({ ...line, text: '  ' + line.text }));

    const setups = [], loops = [], others = []; let timers = 0;
    for (const { blocks: [hat, ...blocks] } of used) {
        if (hat.type === 'setup') setups.push(...linesOf(blocks));
        else if (hat.type === 'loop') loops.push(...linesOf(blocks));
        else if (hat.type === 'every') {
            const number = ++timers, period = contextOf(hat).value('ms', 8), id = hat.id;
            globals.set(`every${number}`, { text: `unsigned long everyAt${number} = 0;`, id });
            loops.unshift(...[`if (millis() - everyAt${number} >= ${/^\d+$/.test(period) ? period : `(unsigned long)(${period})`}) {`, `  everyAt${number} = millis();`, `  every${number}();`, '}'].map(text => ({ text, id })));
            others.push({ text: '', id: null }, { text: `void every${number}() {`, id }, ...inside(linesOf(blocks)), { text: '}', id });
        } else if (program.functions.get(nameOf(hat)) === hat) {
            const type = hat.f.type ?? 'void', inputs = inputsOf(hat).map(input => `${typeOf(input) ?? 'int'} ${names.get(input)}`);
            others.push({ text: '', id: null }, { text: `${type} ${functionNames.get(nameOf(hat))}(${inputs.join(', ')}) {`, id: hat.id }, ...inside(linesOf(blocks)), ...type !== 'void' && blocks.at(-1)?.type !== 'returnValue' ? [{ text: `  return ${type === 'String' ? '""' : '0'};`, id: hat.id }] : [], { text: '}', id: hat.id });
        }
    }
    const first = [...modes].filter(([, mode]) => mode).map(([pin, mode]) => `pinMode(${pin}, ${mode});`), plain = text => text.split('\n').map(line => ({ text: line, id: null }));
    const variables = program.variables.map(({ name, type }) => `${type} ${names.get(name)}${type === 'String' ? '' : ` = ${type === 'bool' ? 'false' : '0'}`};`), hatOf = type => used.find(stack => stack.blocks[0].type === type)?.blocks[0].id ?? null;
    const result = [
        ...plain(MARKS[language] ?? MARKS.en), ...[...includes].flatMap(header => plain(`#include <${header}>`)),
        ...variables.length || globals.size ? [...plain(''), ...[...globals.values()].flatMap(({ text, id }) => text.split('\n').map(line => ({ text: line, id, isAbove: true }))), ...variables.flatMap(plain)] : [],
        ...[...helpers.values()].flatMap(code => plain('\n' + code)),
        ...plain(''), { text: 'void setup() {', id: hatOf('setup') }, ...inside([...first, ...[...starts.values()].flatMap(code => code.split('\n'))].map(text => ({ text, id: null }))), ...inside(setups), { text: '}', id: hatOf('setup') },
        ...plain(''), { text: 'void loop() {', id: hatOf('loop') }, ...inside(loops), { text: '}', id: hatOf('loop') }, ...others,
    ];
    const lines = new Map(), blockAt = result.map(line => line.id); 
    // A block that is work and a value above it too is shown where it works.
    for (const isAbove of [false, true]) result.forEach((line, i) => { if (line.id && !!line.isAbove === isAbove && !lines.has(line.id)) lines.set(line.id, i + 1); });
    return { text: result.map(line => line.text.trimEnd()).join('\n') + '\n', lines, blockAt };
}

/** A picture is its dots: ones and zeros, row by row. */
export const bitsOf = (text, count) => String(text).replace(/[^01]/g, '').slice(0, count).padEnd(count, '0');

/** What the user should know about a program: { id, kind: 'loose' | 'function' | 'variable' }. */
export function remarksOf(program) {
    const remarks = []; for (const { blocks: [first] } of program.stacks) if (!isHat(first)) remarks.push({ id: first.id, kind: 'loose' });
    for (const block of all(program)) { if (block.type.startsWith('call') && !program.functions.has(block.f.name)) remarks.push({ id: block.id, kind: 'function' }); if (Object.hasOwn(BLOCKS[block.type].places, 'var') && !program.variables.some(item => item.name === block.f.var) && ![...program.functions.values()].flatMap(inputsOf).includes(block.f.var)) remarks.push({ id: block.id, kind: 'variable' }); }
    return remarks;
}
