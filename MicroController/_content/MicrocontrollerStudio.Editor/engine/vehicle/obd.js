// The diagnostics of cars: the services of OBD-II (SAE J1979, ISO 15031-5) and of UDS (ISO 14229) in the packets of ISO 15765-2, which are larger than a frame.
const PERCENT = [1, 100 / 255, 0, '%'], TRIM = [1, 100 / 128, -100, '%'], WARM = [1, 1, -40, '°C'], WORD = 2;

/** The values of the services 1 and 2: the number of bytes, the factor, the offset and the unit. */
const VALUES = {
    0x04: PERCENT, 0x05: WARM, 0x06: TRIM, 0x07: TRIM, 0x08: TRIM, 0x09: TRIM, 0x0a: [1, 3, 0, 'kPa'], 0x0b: [1, 1, 0, 'kPa'], 0x0c: [WORD, .25, 0, 'rpm'], 0x0d: [1, 1, 0, 'km/h'], 0x0e: [1, .5, -64, '°'], 0x0f: WARM,
    0x10: [WORD, .01, 0, 'g/s'], 0x11: PERCENT, 0x1f: [WORD, 1, 0, 's'], 0x21: [WORD, 1, 0, 'km'], 0x2c: PERCENT, 0x2f: PERCENT, 0x31: [WORD, 1, 0, 'km'], 0x33: [1, 1, 0, 'kPa'], 0x42: [WORD, .001, 0, 'V'], 0x43: [WORD, 100 / 255, 0, '%'],
    0x45: PERCENT, 0x46: WARM, 0x47: PERCENT, 0x49: PERCENT, 0x4a: PERCENT, 0x4c: PERCENT, 0x52: PERCENT, 0x5a: PERCENT, 0x5c: WARM, 0x5e: [WORD, .05, 0, 'L/h'], 0xa6: [4, .1, 0, 'km'],
};
/** The values that are bits or codes: only their bytes are shown. */
const CODES = { 0x00: 4, 0x01: 4, 0x03: 2, 0x1c: 1, 0x20: 4, 0x40: 4, 0x51: 1, 0x60: 4, 0x80: 4, 0xa0: 4 };
const SERVICES = new Set([1, 2, 3, 4, 7, 9, 10, 0x10, 0x11, 0x14, 0x19, 0x22, 0x27, 0x2e, 0x2f, 0x31, 0x3e]), REFUSALS = new Set([0x10, 0x11, 0x12, 0x13, 0x22, 0x31, 0x33, 0x35, 0x36, 0x37, 0x78, 0x7e, 0x7f]);
const hex = (value, size = 2) => value.toString(16).toUpperCase().padStart(size, '0');

/** Every key of a text that this module may name. */
export const keys = () => [...Object.keys(VALUES), ...Object.keys(CODES)].map(code => `Pid.${hex(Number(code))}`).concat([...SERVICES].map(code => `Service.${hex(code)}`), [...REFUSALS].map(code => `Refusal.${hex(code)}`));

/** Who speaks: the tester asks everybody or one unit, a unit answers the tester. Null when the number is none of the diagnostics. */
export function roleOf(id, isLong) {
    if (!isLong) return id === 0x7df ? { isAsking: true, unit: null } : id >= 0x7e0 && id <= 0x7e7 ? { isAsking: true, unit: id - 0x7e0 } : id >= 0x7e8 && id <= 0x7ef ? { isAsking: false, unit: id - 0x7e8 } : null;
    const format = Math.floor(id / 65536), to = Math.floor(id / 256) % 256, from = id % 256;
    return format === 0x18db && to === 0x33 ? { isAsking: true, unit: null } : format !== 0x18da ? null : from >= 0xf0 ? { isAsking: true, unit: to } : to >= 0xf0 ? { isAsking: false, unit: from } : null;
}

/** What one frame says of its packet: { kind: 'single' | 'first' | 'next' | 'flow', length, number, bytes }. */
export function pieceOf(bytes) {
    const [first = 0xff, second = 0] = bytes, kind = ['single', 'first', 'next', 'flow'][first >> 4]; if (!kind) return null;
    if (kind === 'single') { const length = first & 15; return length && length < bytes.length ? { kind, length, bytes: bytes.slice(1, 1 + length) } : null; }
    return kind === 'first' ? { kind, length: (first & 15) * 256 + second, bytes: bytes.slice(2) } : kind === 'next' ? { kind, number: first & 15, bytes: bytes.slice(1) } : { kind, state: first & 15 };
}

/** A code of a fault in two bytes, as P0301. */
export const troubleOf = (a, b) => `${'PCBU'[a >> 6]}${a >> 4 & 3}${hex(a & 15, 1)}${hex(b)}`;
const textOf = bytes => String.fromCharCode(...bytes.filter(byte => byte > 31 && byte < 127));

/** What a whole packet says: { service, name, values: [{ name, value, factor, unit } or { name, text }], refusal }; the names are keys of texts. */
export function packetOf(bytes, isAsking) {
    const [code = 0] = bytes;
    if (code === 0x7f) return { service: bytes[1] ?? 0, name: serviceKey(bytes[1] ?? 0), values: [], refusal: REFUSALS.has(bytes[2]) ? `Refusal.${hex(bytes[2])}` : `0x${hex(bytes[2] ?? 0)}` };
    const service = isAsking ? code : code - 0x40, packet = { service, name: serviceKey(service), values: [], refusal: null }, rest = bytes.slice(1); if (service < 0) return packet;
    if (isAsking) { if ([1, 9].includes(service)) for (const number of rest) packet.values.push({ name: nameOf(service, number), text: '' }); else if (service === 2 && rest.length) packet.values.push({ name: nameOf(1, rest[0]), text: '' }); else if (service === 0x22) for (let i = 0; i + 1 < rest.length; i += 2) packet.values.push({ name: `0x${hex(rest[i])}${hex(rest[i + 1])}`, text: '' }); return packet; }
    if (service === 1 || service === 2) for (let at = 0; at < rest.length;) {
        const number = rest[at++]; if (service === 2) at++; const scale = VALUES[number], size = scale?.[0] ?? CODES[number]; if (!size || at + size > rest.length) break;
        const data = rest.slice(at, at += size), name = nameOf(1, number); packet.values.push(scale ? { name, value: data.reduce((sum, byte) => sum * 256 + byte, 0) * scale[1] + scale[2], factor: scale[1], unit: scale[3] } : { name, text: data.map(byte => hex(byte)).join(' ') });
    }
    // On a CAN the number of the codes goes before them.
    else if ([3, 7, 10].includes(service)) { const count = rest[0] ?? 0; if (!count) packet.values.push({ name: 'Obd.Troubles', text: 'Obd.None' }); for (let i = 1; i + 1 < rest.length && i < count * 2; i += 2) packet.values.push({ name: 'Obd.Trouble', text: troubleOf(rest[i], rest[i + 1]) }); }
    else if (service === 9) { const [number, count, ...data] = rest; packet.values.push({ name: nameOf(9, number), text: [2, 4, 10].includes(number) ? textOf(data) : [count, ...data].filter(byte => byte !== undefined).map(byte => hex(byte)).join(' ') }); }
    else if (service === 0x22 && rest.length > 1) packet.values.push({ name: `0x${hex(rest[0])}${hex(rest[1])}`, text: rest.slice(2).map(byte => hex(byte)).join(' ') });
    return packet;
}
const serviceKey = service => SERVICES.has(service) ? `Service.${hex(service)}` : `0x${hex(service)}`;
const nameOf = (service, number = 0) => service === 9 ? { 0: 'Info.00', 2: 'Info.02', 4: 'Info.04', 6: 'Info.06', 10: 'Info.0A' }[number] ?? `0x${hex(number)}` : VALUES[number] || number in CODES ? `Pid.${hex(number)}` : `0x${hex(number)}`;
