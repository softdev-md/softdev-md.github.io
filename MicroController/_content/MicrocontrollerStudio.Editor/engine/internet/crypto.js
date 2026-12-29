// The encryption that a server of TLS 1.2 needs. The browser has it too, but only on safe pages and only with waiting, while the circuit has to do the
// same thing every time. The keys protect nothing: both ends of the connection are inside the simulator.
import { join } from '../web/http.js';

export const encoder = new TextEncoder();

const primes = []; for (let n = 2; primes.length < 64; n++) if (primes.every(prime => n % prime)) primes.push(n);
/** The first 32 bits of the fraction of a root. */
const fraction = (value, root) => { const wanted = BigInt(value) << BigInt(32 * root); let low = 0n, high = 1n << 40n; while (high - low > 1n) { const middle = low + high >> 1n; if (middle ** BigInt(root) <= wanted) low = middle; else high = middle; } return Number(low & 0xffffffffn); };
const K = Uint32Array.from(primes, prime => fraction(prime, 3)), START = Uint32Array.from(primes.slice(0, 8), prime => fraction(prime, 2));

export function sha256(data) {
    const padded = new Uint8Array(data.length + 72 & ~63), view = new DataView(padded.buffer), hash = START.slice(), w = new Uint32Array(64);
    padded.set(data); padded[data.length] = 128; view.setUint32(padded.length - 8, data.length / 0x20000000); view.setUint32(padded.length - 4, data.length << 3);
    const turn = (x, n) => x >>> n | x << 32 - n;
    for (let at = 0; at < padded.length; at += 64) {
        for (let i = 0; i < 16; i++) w[i] = view.getUint32(at + i * 4);
        for (let i = 16; i < 64; i++) w[i] = w[i - 16] + (turn(w[i - 15], 7) ^ turn(w[i - 15], 18) ^ w[i - 15] >>> 3) + w[i - 7] + (turn(w[i - 2], 17) ^ turn(w[i - 2], 19) ^ w[i - 2] >>> 10);
        let [a, b, c, d, e, f, g, h] = hash;
        for (let i = 0; i < 64; i++) {
            const one = h + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + (e & f ^ ~e & g) + K[i] + w[i] | 0, two = (turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + (a & b ^ a & c ^ b & c) | 0;
            h = g; g = f; f = e; e = d + one | 0; d = c; c = b; b = a; a = one + two | 0;
        }
        hash[0] += a; hash[1] += b; hash[2] += c; hash[3] += d; hash[4] += e; hash[5] += f; hash[6] += g; hash[7] += h;
    }
    const result = new Uint8Array(32), out = new DataView(result.buffer); hash.forEach((word, i) => out.setUint32(i * 4, word));
    return result;
}

export function hmac(key, data) {
    const block = new Uint8Array(64); block.set(key.length > 64 ? sha256(key) : key);
    return sha256(join([block.map(byte => byte ^ 0x5c), sha256(join([block.map(byte => byte ^ 0x36), data]))]));
}

/** The function of TLS 1.2 that makes keys from a secret. */
export function stretch(secret, label, seed, length) {
    const start = join([encoder.encode(label), seed]), parts = []; let turn = start;
    for (let made = 0; made < length; made += 32) { turn = hmac(secret, turn); parts.push(hmac(secret, join([turn, start]))); }
    return join(parts).slice(0, length);
}

const twice = byte => byte << 1 ^ (byte & 128 ? 0x11b : 0), S = new Uint8Array(256), T = [0, 1, 2, 3].map(() => new Uint32Array(256));
for (let p = 1, q = 1, i = 0; i < 255; i++) {
    p = p ^ twice(p) & 255; q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 255; if (q & 128) q ^= 9;
    S[p] = q ^ (q << 1 | q >> 7) ^ (q << 2 | q >> 6) ^ (q << 3 | q >> 5) ^ (q << 4 | q >> 4) ^ 0x63;
}
S[0] = 0x63;
for (let i = 0; i < 256; i++) { const s = S[i], d = twice(s), word = (d << 24 | s << 16 | s << 8 | d ^ s) >>> 0; T.forEach((table, turn) => { table[i] = turn ? word >>> turn * 8 | word << 32 - turn * 8 : word; }); }

/** AES-128 in the mode GCM, for one direction of a connection. */
export class Gcm {
    #keys = new Uint32Array(44); #high = new Uint32Array(16); #low = new Uint32Array(16); #block = new Uint32Array(4);

    constructor(key) {
        const view = new DataView(key.buffer, key.byteOffset), keys = this.#keys; for (let i = 0; i < 4; i++) keys[i] = view.getUint32(i * 4);
        for (let i = 4, round = 1; i < 44; i++) {
            let word = keys[i - 1]; if (i % 4 === 0) { word = word << 8 | word >>> 24; word = (S[word >>> 24] ^ round) << 24 | S[word >>> 16 & 255] << 16 | S[word >>> 8 & 255] << 8 | S[word & 255]; round = twice(round); }
            keys[i] = keys[i - 4] ^ word;
        }
        // The products of the key of the hash with four bits.
        this.#encrypt(0, 0, 0, 0); let [a, b, c, d] = this.#block; const table = Array.from({ length: 16 }, () => [0, 0, 0, 0]);
        for (let i = 8; i; i >>= 1) { table[i] = [a, b, c, d]; const last = d & 1; d = (d >>> 1 | c << 31) >>> 0; c = (c >>> 1 | b << 31) >>> 0; b = (b >>> 1 | a << 31) >>> 0; a = (a >>> 1 ^ (last ? 0xe1000000 : 0)) >>> 0; }
        for (let i = 2; i < 16; i *= 2) for (let j = 1; j < i; j++) table[i + j] = table[i].map((word, k) => (word ^ table[j][k]) >>> 0);
        this.table = table;
    }

    #encrypt(a, b, c, d) {
        const k = this.#keys; a ^= k[0]; b ^= k[1]; c ^= k[2]; d ^= k[3];
        for (let i = 4; i < 40; i += 4) {
            const e = T[0][a >>> 24] ^ T[1][b >>> 16 & 255] ^ T[2][c >>> 8 & 255] ^ T[3][d & 255] ^ k[i], f = T[0][b >>> 24] ^ T[1][c >>> 16 & 255] ^ T[2][d >>> 8 & 255] ^ T[3][a & 255] ^ k[i + 1], g = T[0][c >>> 24] ^ T[1][d >>> 16 & 255] ^ T[2][a >>> 8 & 255] ^ T[3][b & 255] ^ k[i + 2];
            d = T[0][d >>> 24] ^ T[1][a >>> 16 & 255] ^ T[2][b >>> 8 & 255] ^ T[3][c & 255] ^ k[i + 3]; a = e; b = f; c = g;
        }
        const last = (x, y, z, v) => S[x >>> 24] << 24 | S[y >>> 16 & 255] << 16 | S[z >>> 8 & 255] << 8 | S[v & 255], out = this.#block;
        out[0] = last(a, b, c, d) ^ k[40]; out[1] = last(b, c, d, a) ^ k[41]; out[2] = last(c, d, a, b) ^ k[42]; out[3] = last(d, a, b, c) ^ k[43];
    }

    /** One block, without any mode. */
    block(data) { const from = new DataView(data.buffer, data.byteOffset), result = new Uint8Array(16), to = new DataView(result.buffer); this.#encrypt(from.getUint32(0), from.getUint32(4), from.getUint32(8), from.getUint32(12)); this.#block.forEach((word, i) => to.setUint32(i * 4, word)); return result; }

    #tag(nonce, extra, data) {
        let a = 0, b = 0, c = 0, d = 0; const table = this.table;
        const add = (view, length) => {
            for (let at = 0; at < length; at += 16) {
                const word = i => at + i + 4 <= length ? view.getUint32(at + i) : [0, 1, 2, 3].reduce((sum, j) => sum << 8 | (at + i + j < length ? view.getUint8(at + i + j) : 0), 0);
                a ^= word(0); b ^= word(4); c ^= word(8); d ^= word(12);
                let e = 0, f = 0, g = 0, h = 0;
                for (let i = 31; i >= 0; i--) {
                    if (i < 31) { const rest = h & 15; h = h >>> 4 | g << 28; g = g >>> 4 | f << 28; f = f >>> 4 | e << 28; e = e >>> 4 ^ REST[rest]; }
                    const row = table[[a, b, c, d][i >> 3] >>> 28 - i % 8 * 4 & 15]; e ^= row[0]; f ^= row[1]; g ^= row[2]; h ^= row[3];
                }
                a = e; b = f; c = g; d = h;
            }
        };
        const viewOf = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.length), sizes = new DataView(new ArrayBuffer(16)); sizes.setUint32(4, extra.length * 8); sizes.setUint32(12, data.length * 8);
        add(viewOf(extra), extra.length); add(viewOf(data), data.length); add(sizes, 16);
        const start = viewOf(nonce), result = new Uint8Array(16), out = viewOf(result); this.#encrypt(start.getUint32(0), start.getUint32(4), start.getUint32(8), 1);
        [a, b, c, d].forEach((word, i) => out.setUint32(i * 4, word ^ this.#block[i]));
        return result;
    }

    #mix(nonce, data) {
        const start = new DataView(nonce.buffer, nonce.byteOffset, 12), one = start.getUint32(0), two = start.getUint32(4), three = start.getUint32(8), result = new Uint8Array(data.length), block = this.#block;
        for (let at = 0, count = 2; at < data.length; at += 16, count++) { this.#encrypt(one, two, three, count); for (let i = 0; i < 16 && at + i < data.length; i++) result[at + i] = data[at + i] ^ block[i >> 2] >>> 24 - (i & 3) * 8; }
        return result;
    }

    seal(nonce, extra, data) { const closed = this.#mix(nonce, data); return join([closed, this.#tag(nonce, extra, closed)]); }

    /** Gives null when the data are not whole. */
    open(nonce, extra, closed) {
        const data = closed.subarray(0, Math.max(0, closed.length - 16)), tag = this.#tag(nonce, extra, data);
        return closed.length >= 16 && tag.every((byte, i) => byte === closed[data.length + i]) ? this.#mix(nonce, data) : null;
    }
}
const REST = Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((sum, bit) => i >> bit & 1 ? sum ^ 0xe1000000 >>> 3 - bit : sum, 0));

/** AES-128 of one block. */
export const encryptBlock = (key, data) => new Gcm(key).block(data);

// The curve P-256.
const P = 2n ** 256n - 2n ** 224n + 2n ** 192n + 2n ** 96n - 1n, N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n, B = 0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604bn;
const G = [0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296n, 0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5n];
const over = (value, by) => { const rest = value % by; return rest < 0n ? rest + by : rest; };
const inverse = (value, by) => { let [a, b, x, y] = [over(value, by), by, 1n, 0n]; while (b) { const times = a / b; [a, b, x, y] = [b, a - times * b, y, x - times * y]; } return over(x, by); };
export const numberOf = bytes => bytes.reduce((sum, byte) => sum << 8n | BigInt(byte), 0n);
export const bytesOf = number => { const result = new Uint8Array(32); for (let i = 31; i >= 0; i--) { result[i] = Number(number & 255n); number >>= 8n; } return result; };

/** A point multiplied by a number; points on the way are [x, y, z]. */
function times(number, [x, y]) {
    let a = 0n, b = 1n, c = 0n;
    for (let i = 255n; i >= 0n; i--) {
        if (c) { const s = b * b % P, m = 3n * (a - c * c) * (a + c * c) % P, t = 4n * a * s % P, next = over(m * m - 2n * t, P); c = 2n * b * c % P; b = over(m * (t - next) - 8n * s * s, P); a = next; }
        if (!(number >> i & 1n)) continue;
        if (!c) { [a, b, c] = [x, y, 1n]; continue; }
        const square = c * c % P, h = over(x * square - a, P), r = over(y * square % P * c - b, P);
        if (!h) { if (r) [a, b, c] = [0n, 1n, 0n]; else [a, b, c] = [...times(2n, [x, y]), 1n]; continue; }
        const h2 = h * h % P, h3 = h2 * h % P, v = a * h2 % P, next = over(r * r - h3 - 2n * v, P); b = over(r * (v - next) - b * h3, P); a = next; c = c * h % P;
    }
    const back = inverse(c, P), square = back * back % P;
    return [a * square % P, b * square % P * back % P];
}

/** A key from any bytes: the same bytes give the same key. */
export const keyFrom = seed => { const secret = over(numberOf(sha256(seed)), N - 1n) + 1n; return { secret, point: join([Uint8Array.of(4), ...times(secret, G).map(bytesOf)]) }; };

/** The common secret of two keys, or null when the other one is not a point of the curve. */
export function agree({ secret }, point) {
    if (point.length !== 65 || point[0] !== 4) return null;
    const x = numberOf(point.subarray(1, 33)), y = numberOf(point.subarray(33));
    return x < P && y < P && over(y * y - x * x * x + 3n * x - B, P) === 0n ? bytesOf(times(secret, [x, y])[0]) : null;
}

/** The two numbers of a signature. */
export function sign({ secret }, data) {
    const hash = sha256(data);
    for (let i = 0; ; i++) {
        const k = over(numberOf(hmac(bytesOf(secret), join([hash, Uint8Array.of(i)]))), N), r = k ? over(times(k, G)[0], N) : 0n, s = r ? inverse(k, N) * (numberOf(hash) + r * secret) % N : 0n;
        if (s) return [r, s];
    }
}
