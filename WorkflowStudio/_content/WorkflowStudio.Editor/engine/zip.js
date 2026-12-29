// A small ZIP without compression, for project packages and sequences of pictures: videos and pictures are compressed already.
const table = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = bytes => { let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = table[(c ^ bytes[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const LIMIT = 0xffffffff;

/** Packs [{ name, blob }] into one file. */
export async function pack(files, type = 'application/zip') {
    const parts = [], directory = [];
    let offset = 0;
    for (const { name, blob } of files) {
        const bytes = new Uint8Array(await blob.arrayBuffer()), title = new TextEncoder().encode(name), crc = crc32(bytes);
        const fields = [20, 0x0800, 0, 0, 0x5c21], local = new DataView(new ArrayBuffer(30));
        local.setUint32(0, 0x04034b50, true);
        fields.forEach((value, i) => local.setUint16(4 + i * 2, value, true));
        [crc, bytes.length, bytes.length].forEach((value, i) => local.setUint32(14 + i * 4, value, true));
        local.setUint16(26, title.length, true);
        const central = new DataView(new ArrayBuffer(46));
        central.setUint32(0, 0x02014b50, true); central.setUint16(4, 20, true);
        fields.forEach((value, i) => central.setUint16(6 + i * 2, value, true));
        [crc, bytes.length, bytes.length].forEach((value, i) => central.setUint32(16 + i * 4, value, true));
        central.setUint16(28, title.length, true); central.setUint32(42, offset, true);
        parts.push(local, title, blob); directory.push(central, title);
        offset += 30 + title.length + bytes.length;
        if (offset > LIMIT) throw new Error('packageTooLarge');
    }
    const size = directory.reduce((sum, part) => sum + part.byteLength, 0), end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...directory, end], { type });
}

/** Reads a package made by `pack`; gives a map of blobs by their names. */
export async function unpack(blob) {
    const view = new DataView(await blob.arrayBuffer()), files = new Map();
    let at = view.byteLength - 22;
    while (at >= 0 && view.getUint32(at, true) !== 0x06054b50) at--;
    if (at < 0) throw new Error('notPackage');
    const count = view.getUint16(at + 10, true);
    at = view.getUint32(at + 16, true);
    for (let i = 0; i < count; i++) {
        if (view.getUint32(at, true) !== 0x02014b50 || view.getUint16(at + 10, true) !== 0) throw new Error('notPackage');
        const size = view.getUint32(at + 20, true), titleLength = view.getUint16(at + 28, true), local = view.getUint32(at + 42, true), name = new TextDecoder().decode(new Uint8Array(view.buffer, at + 46, titleLength));
        const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
        files.set(name, blob.slice(start, start + size));
        at += 46 + titleLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    }
    return files;
}
