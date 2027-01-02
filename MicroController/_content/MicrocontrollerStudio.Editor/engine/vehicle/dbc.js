// The DBC files: how the makers of cars and machines describe the messages of a CAN. The statements that only the tools of the makers need are left out.
import { endOf } from './signal.js';

const EXTENDED = 0x80000000, NOBODY = 'Vector__XXX';
/** The parameter group of a 29-bit number of J1939: without the priority, the sender and, in the messages to one unit, the receiver. */
export const groupOf = id => { const format = Math.floor(id / 65536) % 256, page = Math.floor(id / 2 ** 24) % 4; return page * 65536 + format * 256 + (format >= 240 ? Math.floor(id / 256) % 256 : 0); };

/** Reads a file: { messages: [{ id, isLong, isGroup, name, length, sender, signals }] }. A signal is { name, start, length, isMotorola, isSigned, kind, factor, offset, unit, sender, states, chooser, choices, isChooser }. It throws when there are no messages. */
export function readDbc(text) {
    // A comment may have any text in many lines, even one that looks like a message.
    const lines = text.replace(/\r/g, '').replace(/^\s*CM_\s[^"]*"(?:[^"\\]|\\[\s\S])*"\s*;/gm, ''), messages = new Map(); let last = null;
    const find = id => messages.get(Number(id)), signalOf = (id, name) => find(id)?.signals.find(signal => signal.name === name);
    for (const line of lines.split('\n')) {
        let found = /^\s*BO_\s+(\d+)\s+(\w+)\s*:\s*(\d+)\s*(\w*)/.exec(line);
        if (found) {
            const key = Number(found[1]); last = { id: key % EXTENDED, isLong: key >= EXTENDED, isGroup: false, name: found[2], length: Number(found[3]), sender: found[4] === NOBODY ? '' : found[4], signals: [] };
            // This number in the files of Vector holds the signals that belong to no message.
            if (found[2] !== 'VECTOR__INDEPENDENT_SIG_MSG') messages.set(key, last); continue;
        }
        found = /^\s*SG_\s+(\w+)\s*(M|m\d+M?)?\s*:\s*(\d+)\s*\|\s*(\d+)\s*@\s*([01])\s*([+-])\s*\(\s*([^,\s]+)\s*,\s*([^)\s]+)\s*\)\s*\[[^\]]*\]\s*"([^"]*)"/.exec(line);
        if (!found || !last) { if (line.trim() && !/^\s*SG_/.test(line)) last = null; continue; }
        const [, name, role = '', start, length, order, sign, factor, offset, unit] = found, signal = { name, start: Number(start), length: Number(length), isMotorola: order === '0', isSigned: sign === '-', kind: 'whole', factor: Number(factor), offset: Number(offset), unit, states: null, isChooser: role.endsWith('M'), chooser: null, choices: role.startsWith('m') ? [[Number.parseInt(role.slice(1), 10), Number.parseInt(role.slice(1), 10)]] : null };
        if (signal.length >= 1 && signal.length <= 64 && Number.isFinite(signal.factor) && Number.isFinite(signal.offset)) { signal.size = endOf(signal); last.signals.push(signal); }
    }
    if (!messages.size) throw new Error('There are no messages in the file.');
    for (const message of messages.values()) for (const signal of message.signals) if (signal.choices) signal.chooser = message.signals.find(other => other.isChooser && !other.choices)?.name ?? null;

    for (const [, id, name, pairs] of lines.matchAll(/^\s*VAL_\s+(\d+)\s+(\w+)((?:\s+-?\d+\s+"[^"]*")*)\s*;/gm)) { const signal = signalOf(id, name); if (signal) signal.states = Object.fromEntries([...pairs.matchAll(/(-?\d+)\s+"([^"]*)"/g)].map(([, value, state]) => [value, state])); }
    for (const [, id, name, kind] of lines.matchAll(/^\s*SIG_VALTYPE_\s+(\d+)\s+(\w+)\s*:?\s*([12])\s*;/gm)) { const signal = signalOf(id, name); if (signal) signal.kind = kind === '1' ? 'single' : 'double'; }
    for (const [, id, name, chooser, ranges] of lines.matchAll(/^\s*SG_MUL_VAL_\s+(\d+)\s+(\w+)\s+(\w+)\s+([^;]+);/gm)) { const signal = signalOf(id, name); if (signal) { signal.chooser = chooser; signal.choices = [...ranges.matchAll(/(\d+)\s*-\s*(\d+)/g)].map(([, from, to]) => [Number(from), Number(to)]); } }

    // Whether a message is a group of J1939: it says so itself, or the whole file does.
    const formats = [...(/^\s*BA_DEF_\s+BO_\s+"VFrameFormat"\s+ENUM\s+([^;]+);/m.exec(lines)?.[1] ?? '').matchAll(/"([^"]*)"/g)].map(([, name]) => name), isGroup = value => (formats[Number(value)] ?? value) === 'J1939PG';
    const usual = /^\s*BA_DEF_DEF_\s+"VFrameFormat"\s+"?([^";]*)"?\s*;/m.exec(lines)?.[1], isWhole = /^\s*BA_\s+"ProtocolType"\s+"J1939"\s*;/m.test(lines);
    const own = new Map([...lines.matchAll(/^\s*BA_\s+"VFrameFormat"\s+BO_\s+(\d+)\s+"?(\w+)"?\s*;/gm)].map(([, id, value]) => [Number(id), isGroup(value)]));
    // 254 is the address of nobody: the files use it where the sender does not matter.
    for (const [id, message] of messages) message.isGroup = message.isLong && (own.get(id) ?? (isWhole || usual !== undefined && isGroup(usual) || message.id % 256 === 254));
    return { messages: [...messages.values()] };
}

/** Finds the description of a message by its number. */
export class Database {
    #exact = new Map(); #groups = new Map();
    constructor({ messages }) { for (const message of messages) { this.#exact.set(`${message.isLong} ${message.id}`, message); if (message.isGroup && !this.#groups.has(groupOf(message.id))) this.#groups.set(groupOf(message.id), message); } }
    find(id, isLong) { return this.#exact.get(`${isLong} ${id}`) ?? (isLong ? this.#groups.get(groupOf(id)) : undefined) ?? null; }
}
