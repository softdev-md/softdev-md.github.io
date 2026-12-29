// An expression of C++ over the variables of the sketch: the condition of a stop, such as `speed > 100 && isOn`, or a new value of a variable. It only looks and never changes anything.
// The numbers are exact, so `-1 < size` is true also where C++ would turn the minus into a large number.

/** What is wrong with an expression: the code of the message (StopTrouble.cs has them all) and the name or the sign it is about. */
export class ConditionError extends Error { constructor(code, name = '') { super(`${code} ${name}`); this.code = code; this.name = name; } }

const TOKENS = /\s*(?:(0[xX][\da-fA-F']+|0[bB][01']+|(?:\d[\d']*\.?[\d']*|\.\d+)(?:[eE][+-]?\d+)?)([uUlLfF]*)|([A-Za-z_]\w*(?:\s*::\s*[A-Za-z_]\w*)*)|"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)+)'|(<<=|>>=|->|\+\+|--|<<|>>|<=|>=|==|!=|&&|\|\||[-+*/%&|^]=|[-+*/%&|^~!<>=?:.()[\],]))/y;
const LEVELS = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];
const CHANGING = new Set(['=', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=']), WORDS = { true: 1, false: 0, nullptr: 0, NULL: 0, HIGH: 1, LOW: 0 }, REALS = { NAN: NaN, INFINITY: Infinity, nan: NaN, inf: Infinity }, FUNCTIONS = { abs: [1, Math.abs], min: [2, Math.min], max: [2, Math.max] }, LONGEST = 300, DEEPEST = 60;
const unescape = text => text.replace(/\\(x[\da-fA-F]{1,2}|[0-7]{1,3}|.)/g, (_, code) => code[0] === 'x' && code.length > 1 ? String.fromCharCode(parseInt(code.slice(1), 16)) : /^[0-7]/.test(code) ? String.fromCharCode(parseInt(code, 8)) : { n: '\n', r: '\r', t: '\t' }[code] ?? code);

function tokensOf(text) {
    const tokens = []; if (text.length > LONGEST) throw new ConditionError('syntax', '…'); TOKENS.lastIndex = 0;
    for (let at = 0; text.slice(at).trim(); at = TOKENS.lastIndex) {
        TOKENS.lastIndex = at; const found = TOKENS.exec(text); if (!found) throw new ConditionError('syntax', text.slice(at).trim().slice(0, 12));
        const [whole, number, suffix, name, string, letter, sign] = found;
        if (number !== undefined) {
            const digits = number.replaceAll("'", ''), isHex = /^0[xX]/.test(digits), isReal = !isHex && /[.eE]/.test(digits), isOctal = /^0[0-7]+$/.test(digits); if (/^\w/.test(text.slice(TOKENS.lastIndex))) throw new ConditionError('syntax', whole.trim() + text.slice(TOKENS.lastIndex).match(/^\w+/)[0]);
            // The largest whole numbers of 64 bits do not fit into a number of JavaScript.
            const value = { number: isOctal ? parseInt(digits, 8) : Number(digits), isReal: isReal || !isHex && /[fF]/.test(suffix) }; if (!value.isReal && !isOctal && !Number.isSafeInteger(value.number)) value.exact = BigInt(digits);
            tokens.push({ kind: 'number', value, text: whole.trim() });
        } else if (name !== undefined) tokens.push({ kind: 'name', text: name.replace(/\s/g, '') });
        else if (string !== undefined) tokens.push({ kind: 'text', value: { text: unescape(string) }, text: whole.trim() });
        else if (letter !== undefined) { const value = unescape(letter); if (value.length !== 1) throw new ConditionError('syntax', whole.trim()); tokens.push({ kind: 'number', value: { number: value.charCodeAt(0), isReal: false }, text: whole.trim() }); }
        else { if (CHANGING.has(sign)) throw new ConditionError('assign', sign); tokens.push({ kind: 'sign', text: sign }); }
    }
    return tokens;
}

/** Reads an expression into a tree. */
export function parse(text) {
    const tokens = tokensOf(text); let at = 0, depth = 0;
    const is = sign => tokens[at]?.kind === 'sign' && tokens[at].text === sign, take = sign => is(sign) && Boolean(++at), fail = () => { throw tokens[at] ? new ConditionError('syntax', tokens[at].text) : new ConditionError('end'); }, need = sign => { if (!take(sign)) fail(); };
    const whole = () => { if (++depth > DEEPEST) fail(); const test = level(0); let node = test; if (take('?')) { const yes = whole(); need(':'); node = { kind: 'choice', test, yes, no: whole() }; } depth--; return node; };
    const level = index => {
        if (index === LEVELS.length) return prefix();
        let left = level(index + 1); while (tokens[at]?.kind === 'sign' && LEVELS[index].includes(tokens[at].text)) { const sign = tokens[at++].text; left = { kind: 'pair', sign, left, right: level(index + 1) }; } return left;
    };
    const prefix = () => { for (const sign of ['!', '-', '+', '~', '*']) if (take(sign)) { if (++depth > DEEPEST) fail(); const of = prefix(); depth--; return { kind: 'single', sign, of }; } return suffix(first()); };
    const suffix = node => {
        for (;;) {
            if (take('[')) { const index = whole(); need(']'); node = { kind: 'item', of: node, index }; continue; }
            const isLink = is('->'); if (!isLink && !is('.')) return node; at++;
            const name = tokens[at++]; if (name?.kind !== 'name') { at--; fail(); }
            if (take('(')) { need(')'); node = { kind: 'size', of: node, name: name.text }; } else node = { kind: 'member', of: node, name: name.text, isLink };
        }
    };
    const first = () => {
        const token = tokens[at]; if (!token) fail(); at++;
        if (token.kind === 'number' || token.kind === 'text') return { kind: 'value', value: token.value };
        if (token.kind === 'name') { if (!take('(')) return { kind: 'name', name: token.text }; const items = []; if (!is(')')) do items.push(whole()); while (take(',')); need(')'); return { kind: 'call', name: token.text, items }; }
        if (token.text === '(') { const node = whole(); need(')'); return node; }
        at--; return fail();
    };
    const tree = whole(); if (at < tokens.length) fail(); return tree;
}

const truth = value => { if (value.number === undefined) throw new ConditionError('kind', value.name); return value.number !== 0; };

/** Whether a condition is true, see `evaluate`. */
export const isTrue = (tree, reader, names) => truth(evaluate(tree, reader, names));

/**
 * Counts an expression.
 * @param reader Finds the variables, see `Variables.reader`. @param names The texts of the names that `#define` gives.
 * @returns { number, isReal, exact } or { text }, or nothing of these for a whole structure. It throws a ConditionError when something is not known.
 */
export function evaluate(tree, reader, names = {}) {
    const { isCheck } = reader; let depth = 0;
    const whole = (number, isReal = false) => ({ number, isReal });
    const load = value => value.ref ? { name: value.name, ...reader.load(value.ref, value.name) } : value, count = node => { const value = load(run(node)); if (value.number === undefined) throw new ConditionError('kind', value.name); return value; };
    const compare = (sign, a, b) => { switch (sign) { case '==': return a === b; case '!=': return a !== b; case '<': return a < b; case '>': return a > b; case '<=': return a <= b; default: return a >= b; } };
    function pair({ sign, left, right }) {
        if (sign === '&&' || sign === '||') { const first = truth(load(run(left))); if (!isCheck && first === (sign === '||')) return whole(Number(first)); return whole(Number(truth(load(run(right))))); }
        const a = load(run(left)), b = load(run(right));
        if (LEVELS[5].includes(sign) || LEVELS[6].includes(sign)) {
            // A text is compared by its letters, also when the sketch has only its address.
            if (a.text !== undefined && b.text !== undefined && !(a.number !== undefined && b.number !== undefined)) return whole(Number(compare(sign, a.text, b.text)));
            if (a.number === undefined || b.number === undefined) throw new ConditionError('kind', a.name ?? b.name); return whole(Number(compare(sign, a.number, b.number)));
        }
        if (a.number === undefined || b.number === undefined) throw new ConditionError('kind', (a.number === undefined ? a : b).name);
        const isReal = a.isReal || b.isReal, [x, y] = [a.number, b.number], bits = make => { if (isReal) throw new ConditionError('kind', (a.isReal ? a : b).name); return whole(Number(make(BigInt(x), BigInt(y)))); };
        if ((sign === '/' || sign === '%') && !isReal && !y) { if (isCheck) return whole(1); throw new ConditionError('zero'); }
        switch (sign) {
            case '+': return whole(x + y, isReal); case '-': return whole(x - y, isReal); case '*': return whole(x * y, isReal);
            case '/': return whole(isReal ? x / y : Math.trunc(x / y), isReal); case '%': return whole(x % y, isReal);
            case '&': return bits((p, q) => p & q); case '|': return bits((p, q) => p | q); case '^': return bits((p, q) => p ^ q);
            default: return bits((p, q) => { const by = q < 0n || q > 63n ? 63n : q; return sign === '<<' ? BigInt.asIntN(64, p << by) : p >> by; });
        }
    }
    function single({ sign, of }) {
        if (sign === '*') return reader.item(refOf(run(of)), 0, nameOf(of));
        if (sign === '!') return whole(Number(!truth(load(run(of)))));
        const { number, isReal, name, exact } = count(of); if (sign === '-' && exact !== undefined) return { ...whole(-number), exact: -exact }; if (sign === '~' && isReal) throw new ConditionError('kind', name); return whole(sign === '-' ? -number : sign === '~' ? Number(~BigInt(number)) : number, isReal);
    }
    const nameOf = node => node.kind === 'name' || node.kind === 'member' ? node.name : node.of ? nameOf(node.of) : '', refOf = value => { if (!value.ref) throw new ConditionError('kind', value.name); return value.ref; };
    function name(text) {
        if (Object.hasOwn(WORDS, text)) return whole(WORDS[text]);
        const found = reader.find(text); if (found) return found; if (Object.hasOwn(REALS, text)) return whole(REALS[text], true);
        if (!Object.hasOwn(names, text)) throw new ConditionError('unknown', text);
        if (++depth > 20) throw new ConditionError('unknown', text); let value; try { value = load(run(parse(names[text]))); } catch { throw new ConditionError('unknown', text); } depth--; return { ...value, name: text };
    }
    function run(node) {
        switch (node.kind) {
            case 'value': return node.value;
            case 'name': return name(node.name);
            case 'pair': return pair(node);
            case 'single': return single(node);
            case 'choice': { const isYes = truth(load(run(node.test))); if (isCheck) { run(node.yes); return run(node.no); } return run(isYes ? node.yes : node.no); }
            case 'item': { const of = run(node.of), { number } = count(node.index); return reader.item(refOf(of), number, nameOf(node.of)); }
            case 'member': { const of = run(node.of); return reader.member(node.isLink ? refOf(reader.item(refOf(of), 0, nameOf(node.of))) : refOf(of), node.name); }
            case 'size': { if (node.name !== 'length' && node.name !== 'size') throw new ConditionError('call', node.name); return whole(reader.size(refOf(run(node.of)), nameOf(node.of))); }
            default: { const known = Object.hasOwn(FUNCTIONS, node.name) ? FUNCTIONS[node.name] : null; if (!known || node.items.length !== known[0]) throw new ConditionError('call', node.name); const items = node.items.map(count); return whole(known[1](...items.map(item => item.number)), items.some(item => item.isReal)); }
        }
    }
    return load(run(tree));
}
