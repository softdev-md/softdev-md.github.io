// The records of a CAN in files, as other programs write them: candump, Vector ASC, PEAK TRC and the CSV of SavvyCAN. They all become the same list of frames.

/** A frame of a record: { time, id, isLong, isRemote, length, data }, the time in milliseconds from the first frame. */
const MOST = 2e6, LONG = 0x1fffffff, FAULT = 0x20000000;
const bytesOf = text => (text.match(/[0-9a-f]{2}/gi) ?? []).slice(0, 8).map(byte => parseInt(byte, 16)), hex = (value, size) => value.toString(16).toUpperCase().padStart(size, '0');
const frameOf = (time, id, isLong, isRemote, length, data, bus = '') => time >= 0 && Number.isInteger(id) && id >= 0 && id <= (isLong ? LONG : 0x7ff) && length >= 0 && length <= 8 && (isRemote || data.length === length) ? { time, id, isLong, isRemote, length, data: isRemote ? [] : data, bus } : null;

/** `candump -l` and `candump -L`: (1735812345.123456) can0 18FEEE00#FFFF. An error frame has 29 bits and one more. */
function readDump(line) {
    const found = /^\((\d+\.\d+)\)\s+(\S+)\s+([0-9A-F]{3}|[0-9A-F]{8})#(?:(R)([0-8])?|((?:[0-9A-F]{2}\.?){0,8}))(?:_[0-9A-F])?(?:\s+[RT])?\s*$/i.exec(line); if (!found) return null;
    const [, time, bus, id, remote, size, data = ''] = found, number = parseInt(id, 16); if (number >= FAULT) return null; const bytes = bytesOf(data);
    return frameOf(time * 1e3, number, id.length === 8, !!remote, remote ? Number(size ?? 0) : bytes.length, bytes, bus);
}

/** What candump shows on a screen: (000.000000)  can0  18FEEE00   [8]  FF FF. Without a time the frames have no order in time, so they are not taken. */
function readScreen(line) {
    const found = /^\s*\((\d+\.\d+)\)\s+(\S+)\s+(?:[RT]X\s+(?:[-BE]+\s+)*)?([0-9A-F]{3}|[0-9A-F]{8})\s+\[([0-8])\]\s*(remote request|(?:\s*[0-9A-F]{2}\b){0,8})/i.exec(line); if (!found) return null;
    const [, time, bus, id, size, data] = found, number = parseInt(id, 16); return number >= FAULT ? null : frameOf(time * 1e3, number, id.length === 8, /^r/i.test(data), Number(size), bytesOf(/^r/i.test(data) ? '' : data), bus);
}

/** Vector ASC: 0.012345 1  18FEEE00x  Rx  d 8 FF FF. The head says in which base the numbers are and whether the times go from the start or from the frame before. */
class Vector {
    base = 16; isRelative = false; last = 0;
    head(line) { const found = /^\s*base\s+(hex|dec)\s+timestamps\s+(absolute|relative)/i.exec(line); if (!found) return false; this.base = /hex/i.test(found[1]) ? 16 : 10; this.isRelative = /relative/i.test(found[2]); return true; }
    read(line) {
        const found = /^\s*(\d+\.\d+)\s+(\d+)\s+(.*)$/.exec(line); if (!found) { const other = /^\s*(\d+\.\d+)\s/.exec(line); if (other) this.#at(other[1]); return null; }
        const time = this.#at(found[1]), parts = /^([0-9A-F]+)(x?)\s+(?:Rx|Tx|TxRq)\s+([dr])(?:\s+([0-9A-F]))?((?:\s+[0-9A-F]+)*)/i.exec(found[3]); if (!parts) return null;
        const [, id, long, kind, size = '0', data] = parts, isRemote = kind.toLowerCase() === 'r', length = parseInt(size, 16), bytes = data.trim().split(/\s+/).filter(Boolean).slice(0, length).map(byte => parseInt(byte, this.base));
        return bytes.some(byte => !(byte <= 255)) ? null : frameOf(time, parseInt(id, this.base), !!long, isRemote, length, bytes, found[2]);
    }
    #at(text) { const time = text * 1e3; this.last = this.isRelative ? this.last + time : time; return this.last; }
}

/** PEAK TRC. The older files have fixed columns; from the version 2.0 the head names them. */
class Peak {
    version = '1.0'; columns = null;
    head(line) { const version = /^;\$FILEVERSION=(\S+)/i.exec(line), columns = /^;\$COLUMNS=(\S+)/i.exec(line); if (version) this.version = version[1]; if (columns) this.columns = columns[1].split(','); return !!version; }
    read(line) {
        if (/^\s*(;|$)/.test(line)) return null; const words = line.trim().split(/\s+/);
        if (this.version.startsWith('2')) {
            const columns = this.columns ?? (this.version === '2.0' ? ['N', 'O', 'T', 'I', 'd', 'l', 'D'] : ['N', 'O', 'T', 'B', 'I', 'd', 'R', 'L', 'D']), at = name => columns.indexOf(name), size = Math.max(at('l'), at('L')), type = words[at('T')];
            if (type !== 'DT' && type !== 'RR') return null; return Peak.#frame(words[at('O')], words[at('I')], Number(words[size]), type === 'RR', words.slice(at('D')), words[at('B')] ?? '');
        }
        const [time, id, size] = this.version === '1.3' ? [1, 4, 6] : this.version === '1.2' ? [1, 4, 5] : this.version === '1.1' ? [1, 3, 4] : [1, 2, 3], way = { 1.1: 2, 1.2: 3, 1.3: 3 }[this.version];
        if (way && !/^[RT]x$/i.test(words[way] ?? '')) return null; return Peak.#frame(words[time], words[id], Number(words[size]), words[size + 1] === 'RTR', words.slice(size + 1), this.version === '1.3' || this.version === '1.2' ? words[2] : '');
    }
    static #frame(time, id, length, isRemote, data, bus) { return /^[0-9A-F]{4,8}$/i.test(id ?? '') && id.toUpperCase() !== 'FFFFFFFF' ? frameOf(Number(time), parseInt(id, 16), id.length > 4, isRemote, length, isRemote ? [] : data.slice(0, length).map(byte => parseInt(byte, 16)), bus) : null; }
}

/** The CSV of SavvyCAN, GVRET: Time Stamp,ID,Extended,Dir,Bus,LEN,D1…D8, the time in microseconds. */
class Savvy {
    places = null;
    head(line) { const names = line.trim().toLowerCase().split(',').map(name => name.trim()); if (!names.includes('time stamp') || !names.includes('id') || !names.includes('len')) return false; this.places = Object.fromEntries(names.map((name, i) => [name, i])); return true; }
    read(line) {
        const words = line.split(',').map(word => word.trim()), { places } = this; if (!places || !/^\d+$/.test(words[places['time stamp']]) || !/^[0-9A-F]+$/i.test(words[places.id] ?? '')) return null;
        const length = Number(words[places.len]), id = parseInt(words[places.id], 16); return frameOf(words[places['time stamp']] / 1e3, id, /true|1/i.test(words[places.extended] ?? '') || id > 0x7ff, false, length, words.slice(places.d1, places.d1 + length).map(byte => parseInt(byte, 16)), words[places.bus] ?? '');
    }
}

/**
 * Reads a record. Of a file with several buses only the one with the most frames is taken: together they would make a bus that no machine has.
 * @returns { frames, began, skipped }: the time of the first frame in seconds from 1970, or null, and how many lines were not understood; null when it is no record.
 */
export function readLog(text) {
    const lines = text.split(/\r?\n/), vector = new Vector(), peak = new Peak(), savvy = new Savvy(); let kind = null;
    for (const line of lines.slice(0, 200)) { kind = vector.head(line) ? line => vector.read(line) : peak.head(line) ? line => peak.read(line) : savvy.head(line) ? line => savvy.read(line) : readDump(line) || readScreen(line) ? line => readDump(line) ?? readScreen(line) : null; if (kind) break; }
    if (!kind) return null;
    const all = [], buses = new Map(); let skipped = 0;
    for (const line of lines) { if (!line.trim() || line.startsWith(';')) continue; peak.head(line); const frame = kind(line); if (!frame) { skipped++; continue; } if (all.length < MOST) { all.push(frame); buses.set(frame.bus, (buses.get(frame.bus) ?? 0) + 1); } }
    if (!all.length) return null; const [main] = [...buses].reduce((a, b) => b[1] > a[1] ? b : a), frames = all.filter(frame => frame.bus === main), first = frames.reduce((least, { time }) => Math.min(least, time), Infinity);
    return { frames: frames.map(({ bus, ...frame }) => ({ ...frame, time: frame.time - first })).sort((a, b) => a.time - b.time), began: first > 1e12 ? first / 1e3 : null, skipped: skipped + all.length - frames.length };
}

/** Writes frames as `candump -l` does: Wireshark, SavvyCAN, python-can and the tools of Linux read it. @param began Seconds from 1970 */
export const writeLog = (frames, began = 0) => frames.map(({ time, id, isLong, isRemote, length, data }) => {
    // Whole microseconds: seconds from 1970 with a fraction do not fit into a number exactly.
    const micros = Math.round(time * 1e3) + Math.round(began % 1 * 1e6), seconds = Math.floor(began) + Math.floor(micros / 1e6);
    return `(${seconds}.${String(micros % 1e6).padStart(6, '0')}) can0 ${hex(id, isLong ? 8 : 3)}#${isRemote ? `R${length || ''}` : data.map(byte => hex(byte, 2)).join('')}\n`;
}).join('');
