// The certificates of the servers inside the simulator, and what makes a firmware trust them.
import { join } from '../web/http.js';
import { bytesOf, encoder, keyFrom, sha256, sign } from './crypto.js';

const der = (tag, ...parts) => { const body = join(parts), { length } = body; return join([Uint8Array.of(tag, ...(length < 128 ? [length] : length < 256 ? [0x81, length] : [0x82, length >> 8, length & 255])), body]); };
const list = (...parts) => der(0x30, ...parts), hex = text => Uint8Array.from(text.match(/../g), byte => parseInt(byte, 16));
const number = bytes => { let at = 0; while (at < bytes.length - 1 && !bytes[at]) at++; return der(2, bytes[at] & 128 ? Uint8Array.of(0) : new Uint8Array(), bytes.subarray(at)); };
const PRINTABLE = 0x13, UTF8 = 0x0c, name = (type, ...parts) => list(...parts.map(([kind, text]) => der(0x31, list(hex(`06035504${kind}`), der(type, encoder.encode(text))))));
const SIGNATURE = list(hex('06082a8648ce3d040302')), CURVE = list(hex('06072a8648ce3d0201'), hex('06082a8648ce3d030107')), FROM = '200101000000Z', TO = '491231235959Z';
const publicKey = key => list(CURVE, der(3, Uint8Array.of(0), key.point));

export const signature = (key, data) => list(...sign(key, data).map(value => number(bytesOf(value))));

function certificate(subject, key, issuer, signer, extensions) {
    const serial = sha256(join([subject, issuer, key.point])).slice(0, 8); serial[0] &= 127; serial[0] |= 64;
    const body = list(der(0xa0, number(Uint8Array.of(2))), number(serial), SIGNATURE, issuer, list(der(0x17, encoder.encode(FROM)), der(0x17, encoder.encode(TO))), subject, publicKey(key), der(0xa3, list(...extensions)));
    return list(body, SIGNATURE, der(3, Uint8Array.of(0), signature(signer, body)));
}

/**
 * The root of the simulator. Its key is known to everyone who reads this file, so nothing outside the simulator may ever trust it.
 * The list of roots that Arduino builds into a firmware is found by names. One of its entries gets the key of the simulator, and the root is
 * signed a second time under the name of this entry.
 */
const ROOT = keyFrom(encoder.encode('MicrocontrollerStudio: the root of the simulator')), NAME = name(UTF8, ['03', 'Simulator, not for real devices']), LISTED = name(PRINTABLE, ['06', 'US'], ['0a', 'Amazon'], ['03', 'Amazon Root CA 3']);
const IS_ROOT = list(hex('0603551d13'), hex('0101ff'), der(4, list(hex('0101ff'))));
export const root = certificate(NAME, ROOT, NAME, ROOT, [IS_ROOT]);
const second = certificate(NAME, ROOT, LISTED, ROOT, [IS_ROOT]);

const PEM = `-----BEGIN CERTIFICATE-----\n${btoa(String.fromCharCode(...root)).match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;
export { PEM as rootText };

const made = new Map();
/** The key and the certificates of a server with any name or address. */
export function identityOf(host) {
    if (!made.has(host)) {
        const key = keyFrom(encoder.encode(`server ${host}`)), address = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host)?.slice(1).map(Number), names = list(address ? der(0x87, Uint8Array.from(address)) : der(0x82, encoder.encode(host)));
        made.set(host, { key, chain: [certificate(name(UTF8, ['03', host.slice(0, 64)]), key, NAME, ROOT, [list(hex('0603551d11'), der(4, names))]), second] });
    }
    return made.get(host);
}

/** Whether a certificate is a root: it may sign others or has signed itself. The one of a client is not. */
function isRoot(bytes) {
    const read = at => { let size = bytes[at + 1], start = at + 2; if (size & 128) { const count = size & 127; size = 0; for (let i = 0; i < count; i++) size = size << 8 | bytes[start++]; } return { at, start, end: start + size }; };
    let item = read(read(0).start); const end = item.end, parts = []; for (let at = item.start; at < end; at = item.end) parts.push(item = read(at));
    if (bytes[parts[0]?.at] === 0xa0) parts.shift();
    const textOf = part => part && String(bytes.subarray(part.at, part.end));
    return textOf(parts[2]) === textOf(parts[4]) || /,6,3,85,29,19,(1,1,255,)?4,\d+,48,\d+,1,1,255/.test(String(bytes));
}

const find = (bytes, wanted, from = 0) => { for (let at = bytes.indexOf(wanted[0], from); at >= 0; at = bytes.indexOf(wanted[0], at + 1)) if (wanted.every((byte, i) => bytes[at + i] === byte)) return at; return -1; };

/** Counts the sums of an application again, as esptool does; the bootloader looks at them. */
function sum(image, at) {
    let place = at + 24, check = 0xef; const view = new DataView(image.buffer, image.byteOffset);
    for (let i = 0; i < image[at + 1]; i++) { const size = view.getUint32(place + 4, true); place += 8; if (place + size > image.length) return; for (const end = place + size; place < end; place++) check ^= image[place]; }
    const end = at + ((place - at | 15) + 1); image[end - 1] = check; if (image[at + 23] === 1) image.set(sha256(image.subarray(at, end)), end);
}

/**
 * A sketch trusts the real roots, and nobody but them can sign for a server in their name. So every root inside a firmware is replaced by the one of
 * the simulator: the board checks the certificates as before, and a sketch needs no change.
 * @param places Where the applications begin.
 * @returns The same image when there are no roots in it.
 */
export function trustSimulator(image, places) {
    const BEGIN = encoder.encode('-----BEGIN CERTIFICATE-----'), END = encoder.encode('-----END CERTIFICATE-----'), text = encoder.encode(PEM); let result = null;
    const put = (at, bytes) => { result ??= image.slice(); result.set(bytes, at); };
    for (let at = find(image, BEGIN); at >= 0; at = find(image, BEGIN, at + 1)) {
        const end = find(image.subarray(at, at + 8192), END) + at + END.length; if (end < at + END.length || end - at < text.length - 1) continue;
        try { const body = new TextDecoder('latin1').decode(image.subarray(at + BEGIN.length, end - END.length)).replace(/\s/g, ''); if (!isRoot(Uint8Array.from(atob(body), char => char.charCodeAt(0)))) continue; } catch { continue; }
        const filled = new Uint8Array(end - at).fill(10); filled.set(text.subarray(0, text.length - 1)); put(at, filled);
    }
    for (let at = find(image, LISTED); at >= 0; at = find(image, LISTED, at + 1)) {
        const key = publicKey(ROOT), from = at + LISTED.length; if (image[at - 2] + image[at - 1] === key.length && image[from] === 0x30) put(from, key);
    }
    if (result) for (const at of places) if (result[at] === 0xe9) sum(result, at);
    return result ?? image;
}
