// What the assistant is told about a circuit: short, in numbers and texts, without the pictures of the screens.
import { byteText } from './decode.js';

const LONGEST = 64, DIGITS = 4, EDGES = 40, MESSAGES = 40, KINDS = 60, BYTES = 48;
const rounded = value => Number.isFinite(value) ? Number(value.toPrecision(Math.abs(value) >= 1000 ? 7 : DIGITS)) : null;

// A moment is told to the microsecond, however long the circuit runs.
const moment = time => Math.round(time / 1e3) / 1e6;

// The screen keeps codes of letters; the first sixteen are the pictures of the sketch.
const lineOf = codes => Array.from(codes, code => code < 16 ? '▯' : String.fromCharCode(code)).join('');

/** A state of a part without what only a drawing needs. */
export function shorten(value) {
    if (typeof value === 'number') return rounded(value);
    if (ArrayBuffer.isView(value)) return value.length > LONGEST ? undefined : Array.from(value, rounded);
    if (Array.isArray(value)) return value.length > LONGEST ? undefined : value.map(shorten);
    if (value?.glyphs) { const { glyphs, text, ...rest } = value; return { text: Array.from(text, lineOf), ...shorten(rest) }; }
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([name]) => name !== 'isSame').map(([name, item]) => [name, shorten(item)]).filter(([, item]) => item !== undefined));
    return value;
}

/** What the analyser has recorded of a pin between two moments, all in seconds. */
export function signalOf(trace, from, to) {
    const { times, volts } = trace, first = Math.max(0, trace.at(from)), last = trace.at(to), { frequency, duty, width } = trace.measure(from, to), edges = [];
    for (let i = first; i <= last && edges.length < EDGES; i++) edges.push([moment(Math.max(times[i], from)), rounded(volts[i])]);
    return { frequency: rounded(frequency), duty: rounded(duty), lastPulse: rounded(width / 1e9), changes: Math.max(0, last - first), volts: last >= 0 ? rounded(volts[last]) : null, edges };
}

/** What a message of a CAN says, in names and numbers. */
const meant = ({ code, name, from, to, note, values }) => ({ message: [code, name].filter(Boolean).join(' · '), ...from ? { from } : {}, ...to ? { to } : {}, ...note ? { note } : {}, values: Object.fromEntries(values.filter(value => value.gap !== 'missing').map(value => [value.name, value.text ?? `${value.value} ${value.unit}`.trim()])) });

/** The last message of every kind on a CAN and how often it comes. */
export function tableOf({ table }, format) {
    return [...table.values()].slice(0, KINDS).map(({ message, meaning, count, period }) => ({ address: `0x${byteText(message.address, 'hex')}`, count, periodMs: rounded(period / 1e6), bytes: message.bytes.map(byte => byteText(byte, format)).join(format === 'text' ? '' : ' '), ...meaning ? { meaning: meant(meaning) } : {} }));
}

/** The last messages of a bus, as they are read by its decoder. */
export function messagesOf(decoder, from, to, partOf, traffic) {
    const { bus } = decoder, text = bytes => bytes.slice(0, BYTES).map(byte => byteText(byte, bus.format)).join(bus.format === 'text' ? '' : ' ');
    return decoder.messages.filter(message => message.to >= from && message.from <= to).slice(-MESSAGES).map(message => ({
        time: moment(message.from), count: message.count, bytes: text(message.bytes), ...message.answers.length ? { answers: text(message.answers) } : {},
        ...message.kind === 'i2c' ? { address: `0x${byteText(message.address, 'hex')}`, part: partOf(message.address) ?? null, direction: message.isRead ? 'read' : 'write' } : {},
        ...message.kind === 'can' ? { address: `0x${byteText(message.address, 'hex')}`, ...message.isRemote ? { isRemote: true } : {}, ...traffic?.meaningOf(message) ? { meaning: meant(traffic.meaningOf(message)) } : {} } : {},
        ...message.isRefused ? { isRefused: true } : {}, ...message.isBroken ? { isBroken: true } : {},
    }));
}
