// What the frames of a CAN say: the names and the numbers inside of them. It joins the messages that are longer than a frame, so it reads the frames in their order.
import { Database } from './dbc.js';
import * as j1939 from './j1939.js';
import { packetOf, pieceOf, roleOf } from './obd.js';
import { gapOf, rawOf, roundOf } from './signal.js';
import { knows, say } from './words.js';

const hex = (value, size = 2) => value.toString(16).toUpperCase().padStart(size, '0'), FAULTS = 20;
/** A text by its key; what is no key stays as it is. */
const named = key => knows(key) ? say(key) : key.includes('.') && /^[A-Z][a-z]+\./.test(key) ? say(key) : key;
const unitOf = address => { const key = j1939.unitKey(address); return key ? say(key) : `0x${hex(address)}`; };

/** The same for a group in one frame and in many packets: a fault more must not leave the old list beside the new one. */
const keyOf = (from, to, group) => `${from} ${to ?? 255} ${group}`;

/**
 * Reads the frames of one bus. The meaning of a frame is { key, code, name, from, to, note, values }: the key is the same for all the frames that say the same things,
 * and a value is { name, value, unit, text, gap }, where the gap is 'missing' or 'error' when the sender has no number to tell.
 */
export class Reader {
    #packets = new Map(); #database;
    /** @param language 'auto', 'none', 'j1939' or 'obd' @param database What `readDbc` has read, or null */
    constructor(language, database) { this.language = language; this.#database = database ? new Database(database) : null; }

    /** @param message { address, isLong, isRemote, bytes } */
    read({ address, isLong, isRemote, bytes }) {
        if (isRemote) return null;
        const { language } = this, own = this.#database?.find(address, isLong);
        // A transport frame of J1939 has to be read for its contents also when the file describes it.
        const group = isLong && language !== 'obd' ? j1939.partsOf(address).group : -1, isCarrier = group === j1939.SPECIAL.connect || group === j1939.SPECIAL.packet;
        if (own && !isCarrier) return this.#described(own, address, isLong, bytes);
        const role = language === 'auto' || language === 'obd' ? roleOf(address, isLong) : null; if (role) return this.#diagnostics(role, address, bytes);
        return isLong && (language === 'auto' || language === 'j1939' || isCarrier && this.#database) ? this.#group(address, bytes) : null;
    }

    #described(message, address, isLong, bytes) {
        const { from, to } = message.isGroup ? j1939.partsOf(address) : { from: null, to: null }, raws = new Map(), rawFor = signal => { if (!raws.has(signal)) raws.set(signal, signal.size <= bytes.length ? rawOf(signal, bytes) : null); return raws.get(signal); };
        // A signal that has a chooser is there only while the chooser has its number, and the chooser may have one of its own.
        const isHere = (signal, depth = 0) => { if (!signal.choices) return true; const chooser = message.signals.find(other => other.name === signal.chooser); if (!chooser || depth > 8 || !isHere(chooser, depth + 1)) return false; const raw = rawFor(chooser); return raw !== null && signal.choices.some(([least, most]) => raw >= least && raw <= most); };
        const signals = message.signals.filter(signal => rawFor(signal) !== null && isHere(signal)), chosen = signals.filter(signal => signal.isChooser).map(rawFor);
        return { key: [message.isGroup ? keyOf(from, to, message.id) : address, isLong, ...chosen].join(' '), code: message.name, name: '', from: from === null ? message.sender : unitOf(from), to: to === null ? '' : unitOf(to), note: '', values: signals.map(signal => this.#value(signal, rawFor(signal), signal.name, message.isGroup, text => text)) };
    }

    #value({ factor, offset, unit, states, length, kind = 'whole' }, raw, name, hasGaps, textOf) {
        const state = states?.[raw]; if (state !== undefined) return { name, value: raw, unit: '', text: textOf(state), gap: null };
        const gap = hasGaps && kind === 'whole' ? gapOf(raw, length) : null; if (gap) return { name, value: null, unit, text: say(`Gap.${gap}`), gap };
        return { name, value: roundOf(raw * factor + offset, factor), unit, text: null, gap: null };
    }

    #group(address, bytes) {
        const { group, from, to } = j1939.partsOf(address), base = { key: keyOf(from, to, group), from: unitOf(from), to: to === null || to === 255 ? '' : unitOf(to), note: '', values: [] };
        if (group === j1939.SPECIAL.connect) return { ...base, code: 'TP.CM', name: say('Pgn.TP.CM'), ...this.#connect(from, to, bytes) };
        if (group === j1939.SPECIAL.packet) return this.#packet(address, from, to, base, bytes);
        return { ...base, ...this.#contents(group, bytes) };
    }

    /** What a whole group says, however many frames it took. */
    #contents(group, bytes) {
        const item = j1939.find(group), { SPECIAL } = j1939; if (!item) return { code: `PGN ${group}`, name: group >= 65280 && group < 65536 ? say('Pgn.Own') : '', values: [] };
        const result = { code: item.code, name: say(`Pgn.${item.code}`), values: [] };
        if (group === SPECIAL.request) { const asked = bytes[0] + bytes[1] * 256 + (bytes[2] & 3) * 65536, known = j1939.find(asked); if (bytes.length > 2) result.note = known ? `${known.code} · ${say(`Pgn.${known.code}`)}` : `PGN ${asked}`; }
        else if (group === SPECIAL.answer) { const asked = bytes[5] + bytes[6] * 256 + (bytes[7] & 3) * 65536; result.note = `${named(['Answer.yes', 'Answer.no', 'Answer.denied', 'Answer.busy'][bytes[0]] ?? `${bytes[0]}`)}: ${j1939.find(asked)?.code ?? `PGN ${asked}`}`; }
        else if (group === SPECIAL.claim && bytes.length === 8) result.values = [['Claim.Maker', (bytes[2] >> 5) + bytes[3] * 8], ['Claim.Number', bytes[0] + bytes[1] * 256 + (bytes[2] & 31) * 65536], ['Claim.Role', bytes[5]], ['Claim.Industry', bytes[7] >> 4 & 7]].map(([name, value]) => ({ name: say(name), value, unit: '', text: null, gap: null }));
        else if (group === SPECIAL.active || group === SPECIAL.earlier) result.values = this.#faults(bytes);
        else if (item.isText) { const text = String.fromCharCode(...bytes.slice(group === 65242 ? 1 : 0).filter(byte => byte > 31 && byte < 127)); result.values = [{ name: say('Text'), value: null, unit: '', text, gap: null }]; }
        else result.values = item.signals.filter(signal => signal.size <= bytes.length).map(signal => this.#value(signal, rawOf(signal, bytes), say(signal.name), true, say));
        return result;
    }

    #faults(bytes) {
        const lamps = j1939.lampsOf(bytes[0] ?? 0), values = [{ name: say('Fault.Lamps'), value: null, unit: '', text: lamps.length ? lamps.map(lamp => say(`Lamp.${lamp}`)).join(', ') : say('Lamp.none'), gap: null }]; let count = 0;
        for (let at = 2; at + 3 < bytes.length && count < FAULTS; at += 4) {
            const { number, way, count: times } = j1939.faultOf(bytes.slice(at, at + 4)); if (!number && !way || number === 0x7ffff) continue; count++;
            const key = `Spn.${number}`; values.push({ name: `SPN ${number}${knows(key) ? ` · ${say(key)}` : ''}`, value: null, unit: '', text: `FMI ${way} · ${knows(`Fmi.${way}`) ? say(`Fmi.${way}`) : '—'}${times && times < 127 ? ` · ${times}×` : ''}`, gap: 'error' });
        }
        if (!count) values.push({ name: say('Fault.Faults'), value: null, unit: '', text: say('Fault.none'), gap: null }); return values;
    }

    /** A group of more than eight bytes is told first: to everybody (BAM), or to one unit that says when it is ready. */
    #connect(from, to, bytes) {
        const [kind, low = 0, high = 0, count = 0] = bytes, group = (bytes[5] ?? 0) + (bytes[6] ?? 0) * 256 + ((bytes[7] ?? 0) & 3) * 65536, name = j1939.find(group)?.code ?? `PGN ${group}`, key = `${from} ${to}`;
        if (kind === 32 || kind === 16) { this.#packets.set(key, { group, length: low + high * 256, next: 1, bytes: [] }); return { note: say(kind === 32 ? 'Transport.all' : 'Transport.one', name, low + high * 256, count) }; }
        if (kind === 255) this.#packets.delete(`${to} ${from}`);
        return { note: `${named({ 17: 'Transport.ready', 19: 'Transport.taken', 255: 'Transport.broken' }[kind] ?? `${kind}`)}: ${name}` };
    }

    #packet(address, from, to, base, bytes) {
        const key = `${from} ${to}`, packet = this.#packets.get(key), plain = { ...base, code: 'TP.DT', name: say('Pgn.TP.DT'), note: say('Transport.packet', bytes[0]) }; if (!packet) return plain;
        if (bytes[0] !== packet.next) { if (bytes[0] !== packet.next - 1) this.#packets.delete(key); return plain; }
        packet.next++; packet.bytes.push(...bytes.slice(1)); if (packet.bytes.length < packet.length) return plain;
        this.#packets.delete(key); const whole = packet.bytes.slice(0, packet.length), own = this.#database?.find(0x18000000 + packet.group * 256 + from, true), contents = own ? this.#described(own, address, true, whole) : this.#contents(packet.group, whole);
        return { ...base, ...contents, key: keyOf(from, to, packet.group), from: base.from, to: base.to, note: [say('Transport.whole', packet.length), contents.note].filter(Boolean).join(' · ') };
    }

    #diagnostics({ isAsking, unit }, address, bytes) {
        const piece = pieceOf(bytes), base = { key: `${address}`, code: 'OBD', name: '', from: isAsking ? say('Obd.Tester') : say('Obd.Unit', unit + 1), to: isAsking && unit !== null ? say('Obd.Unit', unit + 1) : '', note: '', values: [] }; if (!piece) return null;
        if (piece.kind === 'flow') return { ...base, key: `${address} flow`, name: say('Obd.Flow'), note: named(['Obd.go', 'Obd.wait', 'Obd.full'][piece.state] ?? `${piece.state}`) };
        if (piece.kind === 'single') return this.#talk(base, address, piece.bytes, isAsking);
        if (piece.kind === 'first') { this.#packets.set(address, { length: piece.length, next: 1, bytes: piece.bytes }); return { ...base, key: `${address} first`, name: say('Obd.First'), note: say('Transport.bytes', piece.length) }; }
        const packet = this.#packets.get(address), plain = { ...base, key: `${address} next`, name: say('Obd.Next'), note: say('Transport.packet', piece.number) }; if (!packet) return plain;
        if (piece.number !== packet.next) { this.#packets.delete(address); return plain; }
        packet.next = packet.next + 1 & 15; packet.bytes.push(...piece.bytes); if (packet.bytes.length < packet.length) return plain;
        this.#packets.delete(address); const whole = this.#talk(base, address, packet.bytes.slice(0, packet.length), isAsking); return { ...whole, note: [say('Transport.whole', packet.length), whole.note].filter(Boolean).join(' · ') };
    }

    #talk(base, address, bytes, isAsking) {
        const { service, name, values, refusal } = packetOf(bytes, isAsking), isUds = service > 15;
        return { ...base, code: isUds ? 'UDS' : 'OBD', key: [address, service, ...values.map(value => value.name)].join(' '), name: named(name), note: refusal ? `${say('Obd.refused')}: ${named(refusal)}` : '', values: values.map(({ name: item, value, factor, unit = '', text = null }) => ({ name: named(item), value: value === undefined ? null : roundOf(value, factor), unit, text: text === null ? null : named(text), gap: null })) };
    }
}
