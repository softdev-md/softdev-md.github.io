// MD5: the loader in the chips of Espressif tells it of its memory, and the browser cannot count it.
const TURNS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21], SINES = Int32Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) | 0);

/** The sum of bytes as 32 letters. */
export function md5(bytes) {
    const length = (bytes.length + 72 >> 6) + 0 << 6, padded = new Uint8Array(length); padded.set(bytes); padded[bytes.length] = 0x80; const view = new DataView(padded.buffer); view.setUint32(length - 8, bytes.length << 3 >>> 0, true); view.setUint32(length - 4, Math.floor(bytes.length / 2 ** 29), true);
    const words = new Int32Array(padded.buffer); let a = 0x67452301, b = 0xefcdab89 | 0, c = 0x98badcfe | 0, d = 0x10325476;
    for (let start = 0; start < words.length; start += 16) {
        const [A, B, C, D] = [a, b, c, d];
        for (let i = 0; i < 64; i++) {
            const round = i >> 4, mix = round === 0 ? b & c | ~b & d : round === 1 ? d & b | ~d & c : round === 2 ? b ^ c ^ d : c ^ (b | ~d), at = round === 0 ? i : round === 1 ? i * 5 + 1 & 15 : round === 2 ? i * 3 + 5 & 15 : i * 7 & 15, turn = TURNS[round * 4 + (i & 3)], sum = a + mix + SINES[i] + words[start + at] | 0;
            a = d; d = c; c = b; b = b + (sum << turn | sum >>> 32 - turn) | 0;
        }
        a = a + A | 0; b = b + B | 0; c = c + C | 0; d = d + D | 0;
    }
    return [...new Uint8Array(Int32Array.of(a, b, c, d).buffer)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
