// A memory card with the file system FAT16: files are laid on it before the start and are read from it when a program has written them.
const SECTOR = 512, START = 128, TOTAL = 65536, SIZE = TOTAL - START, CLUSTER = 4, FAT = 64, ENTRIES = 512;
const FIRST_FAT = START + 1, ROOT = FIRST_FAT + FAT * 2, DATA = ROOT + ENTRIES * 32 / SECTOR, CLUSTERS = Math.floor((START + SIZE - DATA) / CLUSTER), LENGTH = CLUSTER * SECTOR;
const FOLDER = 0x10, LONG = 0x0f, LABEL = 0x08, DATE = (2026 - 1980) << 9 | 1 << 5 | 1;

/** The sectors that have something in them; the others are zeros. */
export class Card {
    #sectors = new Map();
    get count() { return TOTAL; }
    read(index) { return this.#sectors.get(index) ?? new Uint8Array(SECTOR); }
    write(index, bytes) { if (index < TOTAL) this.#sectors.set(index, bytes.slice(0, SECTOR)); }
    change(index, use) { const bytes = this.read(index).slice(); use(new DataView(bytes.buffer), bytes); this.write(index, bytes); }
}

const sectorOf = cluster => DATA + (cluster - 2) * CLUSTER;

/** The names of a folder in the old form, eight letters and three; a name that does not fit gets a number. */
function shortName(name, taken) {
    const upper = name.toUpperCase(), dot = upper.lastIndexOf('.'), clean = text => text.replace(/[^A-Z0-9!#$%&'()@^_`{}~-]/g, '_'), base = clean((dot > 0 ? upper.slice(0, dot) : upper).replace(/[ .]/g, '')), end = clean(dot > 0 ? upper.slice(dot + 1) : '').slice(0, 3);
    const isWhole = name === upper && base.length <= 8 && (dot > 0 ? upper.length - dot - 1 : 0) <= 3 && (dot > 0 ? upper.slice(0, dot) : upper) === base;
    let short = base.slice(0, 8);
    for (let i = 1; taken.has(`${short}.${end}`) || i === 1 && base.length > 8; i++) { const mark = `~${i}`; short = base.slice(0, 8 - mark.length) + mark; if (!taken.has(`${short}.${end}`)) break; }
    taken.add(`${short}.${end}`);
    return { bytes: new TextEncoder().encode(short.padEnd(8) + end.padEnd(3)), isWhole };
}

const checksum = bytes => bytes.reduce((sum, byte) => ((sum & 1) << 7 | sum >> 1) + byte & 255, 0);

/** The records of a name: the long form in pieces from the last one, then the old form. */
function records(name, taken, { attributes, cluster, size }) {
    const { bytes, isWhole } = shortName(name, taken), list = [], sum = checksum(bytes);
    if (!isWhole) {
        const count = Math.ceil((name.length + 1) / 13), letters = Array.from({ length: count * 13 }, (_, i) => i < name.length ? name.charCodeAt(i) : i === name.length ? 0 : 0xffff);
        for (let part = count; part > 0; part--) {
            const record = new DataView(new ArrayBuffer(32)); record.setUint8(0, part | (part === count ? 0x40 : 0)); record.setUint8(11, LONG); record.setUint8(13, sum);
            [1, 3, 5, 7, 9, 14, 16, 18, 20, 22, 24, 28, 30].forEach((at, i) => record.setUint16(at, letters[(part - 1) * 13 + i], true)); list.push(new Uint8Array(record.buffer));
        }
    }
    const record = new Uint8Array(32), view = new DataView(record.buffer); record.set(bytes); record[11] = attributes;
    for (const at of [16, 18, 24]) view.setUint16(at, DATE, true); view.setUint16(26, cluster, true); view.setUint32(28, size, true);
    return [...list, record];
}

/** Makes a card with these files: [{ name, bytes }]; a name may have folders in it. */
export function format(files) {
    const card = new Card(); let next = 2;
    card.change(0, (view, bytes) => { bytes.set([0, 2, 3, 0, 6, 0xfe, 0xff, 0xff], 446); view.setUint32(454, START, true); view.setUint32(458, SIZE, true); view.setUint16(510, 0xaa55, true); });
    card.change(START, (view, bytes) => {
        bytes.set([0xeb, 0x3c, 0x90]); bytes.set(new TextEncoder().encode('MSDOS5.0'), 3); view.setUint16(11, SECTOR, true); bytes[13] = CLUSTER; view.setUint16(14, 1, true); bytes[16] = 2; view.setUint16(17, ENTRIES, true); view.setUint16(19, SIZE, true); bytes[21] = 0xf8; view.setUint16(22, FAT, true);
        view.setUint16(24, 63, true); view.setUint16(26, 255, true); view.setUint32(28, START, true); bytes[36] = 0x80; bytes[38] = 0x29; view.setUint32(39, 0x4d535544, true); bytes.set(new TextEncoder().encode('STUDIO     FAT16   '), 43); view.setUint16(510, 0xaa55, true);
    });
    const link = (cluster, value) => { for (const copy of [0, 1]) card.change(FIRST_FAT + copy * FAT + (cluster >> 8), view => view.setUint16((cluster & 255) * 2, value, true)); };
    link(0, 0xfff8); link(1, 0xffff);
    const store = bytes => {
        const count = Math.ceil(bytes.length / LENGTH), first = next; if (!count) return 0; if (next + count > CLUSTERS + 2) throw new Error('The card is full.');
        for (let i = 0; i < count; i++, next++) { link(next, i === count - 1 ? 0xffff : next + 1); for (let s = 0; s < CLUSTER; s++) { const from = (i * CLUSTER + s) * SECTOR; if (from < bytes.length) { const sector = new Uint8Array(SECTOR); sector.set(bytes.subarray(from, from + SECTOR)); card.write(sectorOf(next) + s, sector); } } }
        return first;
    };
    const tree = { folders: new Map(), files: [] };
    for (const { name, bytes } of files) { const parts = name.split('/').filter(Boolean), last = parts.pop(); let at = tree; for (const part of parts) { let folder = at.folders.get(part); if (!folder) at.folders.set(part, folder = { folders: new Map(), files: [] }); at = folder; } if (last) at.files.push({ name: last, bytes }); }
    const lay = (folder, parent) => {
        const taken = new Set(), own = parent === null ? 0 : next, list = [];
        const total = [...folder.folders.keys(), ...folder.files.map(file => file.name)].reduce((sum, name) => sum + 1 + Math.ceil((name.length + 1) / 13), 2), room = Math.max(1, Math.ceil(total * 32 / LENGTH));
        // The place of a folder is taken before its content, because the content points back to it.
        if (parent !== null) { store(new Uint8Array(room * LENGTH).fill(1)); for (const [dots, cluster] of [['.', own], ['..', parent]]) { const record = new Uint8Array(32).fill(32, 0, 11); record.set(new TextEncoder().encode(dots)); record[11] = FOLDER; new DataView(record.buffer).setUint16(26, cluster, true); list.push(record); } }
        for (const [name, inner] of folder.folders) list.push(...records(name, taken, { attributes: FOLDER, cluster: lay(inner, own), size: 0 }));
        for (const { name, bytes } of folder.files) list.push(...records(name, taken, { attributes: 0x20, cluster: store(bytes), size: bytes.length }));
        const place = parent === null ? index => ROOT + index : index => sectorOf(own + Math.floor(index / CLUSTER)) + index % CLUSTER, sectors = parent === null ? ENTRIES * 32 / SECTOR : room * CLUSTER;
        if (list.length > sectors * SECTOR / 32) throw new Error('The card is full.');
        for (let index = 0; index < sectors; index++) { const sector = new Uint8Array(SECTOR); list.slice(index * 16, index * 16 + 16).forEach((record, i) => sector.set(record, i * 32)); card.write(place(index), sector); }
        return own;
    };
    lay(tree, null);
    return card;
}

/** The files on a card: [{ name, bytes }]; null when a program has formatted it in another way. */
export function list(card) {
    const table = card.read(0), start = new DataView(table.buffer, table.byteOffset).getUint32(454, true), boot = card.read(start), view = new DataView(boot.buffer, boot.byteOffset);
    const cluster = boot[13], fats = boot[16], entries = view.getUint16(17, true), size = view.getUint16(22, true), fat = start + view.getUint16(14, true), root = fat + fats * size, data = root + entries * 32 / SECTOR;
    if (view.getUint16(11, true) !== SECTOR || !cluster || !size || !entries) return null;
    const follow = first => { const chain = []; for (let at = first; at >= 2 && at < 0xfff0 && chain.length < CLUSTERS * 2; ) { chain.push(at); const sector = card.read(fat + (at >> 8)); at = sector[(at & 255) * 2] | sector[(at & 255) * 2 + 1] << 8; } return chain; };
    const read = sectors => { const bytes = new Uint8Array(sectors.length * SECTOR); sectors.forEach((sector, i) => bytes.set(card.read(sector), i * SECTOR)); return bytes; };
    const sectorsOf = first => follow(first).flatMap(at => Array.from({ length: cluster }, (_, i) => data + (at - 2) * cluster + i)), files = [];
    const walk = (bytes, path, depth) => {
        let long = [];
        for (let at = 0; at < bytes.length && bytes[at]; at += 32) {
            const record = new DataView(bytes.buffer, bytes.byteOffset + at, 32), attributes = bytes[at + 11];
            if (bytes[at] === 0xe5) { long = []; continue; }
            if (attributes === LONG) { long.unshift(...[1, 3, 5, 7, 9, 14, 16, 18, 20, 22, 24, 28, 30].map(place => record.getUint16(place, true))); continue; }
            const end = long.indexOf(0), letters = String.fromCharCode(...(end < 0 ? long.filter(letter => letter !== 0xffff) : long.slice(0, end))), part = (from, length, isSmall) => { const text = String.fromCharCode(...bytes.subarray(at + from, at + from + length)).trimEnd(); return isSmall ? text.toLowerCase() : text; };
            const base = part(0, 8, bytes[at + 12] & 8), extension = part(8, 3, bytes[at + 12] & 16), name = letters || base + (extension && '.' + extension); long = [];
            if (attributes & LABEL || base === '.' || base === '..') continue;
            const first = record.getUint16(26, true);
            if (attributes & FOLDER) { if (depth < 8) walk(read(sectorsOf(first)), `${path}${name}/`, depth + 1); } else files.push({ name: path + name, bytes: read(sectorsOf(first)).slice(0, record.getUint32(28, true)) });
        }
    };
    walk(read(Array.from({ length: entries * 32 / SECTOR }, (_, i) => root + i)), '', 0);
    return files;
}
