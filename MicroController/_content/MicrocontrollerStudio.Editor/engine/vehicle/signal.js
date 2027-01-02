// A value inside of the bytes of a message, as both J1939 and the DBC files describe it.

/** The number that lies in some bits. In the order of Intel the place is the lowest bit, in the order of Motorola the highest one; the bits of byte n have the numbers from 8n, the lowest first. */
export function rawOf({ start, length, isMotorola = false, isSigned = false, kind = 'whole' }, bytes) {
    let raw = 0n;
    if (isMotorola) for (let i = 0, at = start; i < length; i++) { raw = raw << 1n | BigInt(bytes[at >> 3] >> (at & 7) & 1); at = at & 7 ? at - 1 : at + 15; }
    else for (let i = length - 1; i >= 0; i--) { const at = start + i; raw = raw << 1n | BigInt(bytes[at >> 3] >> (at & 7) & 1); }
    if (kind === 'whole') return Number(isSigned ? BigInt.asIntN(length, raw) : raw);
    const view = new DataView(new ArrayBuffer(8)); view.setBigUint64(0, raw); return kind === 'single' ? view.getFloat32(4) : view.getFloat64(0);
}

/** The number of bytes that a message needs to have this value. */
export function endOf({ start, length, isMotorola }) {
    if (!isMotorola) return Math.floor((start + length - 1) / 8) + 1;
    const first = (start & 7) + 1; return (start >> 3) + 1 + Math.max(0, Math.ceil((length - first) / 8));
}

/** J1939 keeps the highest numbers for "I have no such sensor" and "the sensor is broken": 255 and 254 in the highest byte, all ones and one less in the short values. */
export function gapOf(raw, length) {
    const top = length > 8 ? Math.floor(raw / 2 ** (length - 8)) : raw, most = 2 ** Math.min(length, 8) - 1;
    return length < 2 || top < most - 1 ? null : top === most ? 'missing' : 'error';
}

/** A number without false digits. */
export function roundOf(value, factor) {
    const size = Math.abs(value), digits = Number.isInteger(factor) && Number.isInteger(value) ? 0 : size >= 1000 ? 0 : size >= 100 ? 1 : 2, least = Number.isInteger(factor * 10) ? 1 : 2; return Number(value.toFixed(Math.min(digits, least)));
}
