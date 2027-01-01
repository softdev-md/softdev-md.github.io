// Writes a program into an ESP32 or an ESP32-S3 through the loader that is in the chip from the factory.
// The protocol: https://docs.espressif.com/projects/esptool/en/latest/esp32/advanced-topics/serial-protocol.html
import { UsbError, wait } from './line.js';
import { md5 } from './md5.js';

const FRAME = 0xc0, ESCAPE = 0xdb, BLOCK = 1024, SECTOR = 4096, FAST = 460800;
const SYNC = 0x08, READ = 0x0a, WRITE = 0x09, ATTACH = 0x0d, PARAMETERS = 0x0b, SPEED = 0x0f, BEGIN = 0x10, DATA = 0x11, SUM = 0x13, ABOUT = 0x14;
/** The registers of the watchdogs: the lock of the plain one, the plain one, the lock of the super one, the super one. */
const WATCHDOGS = { esp32s3: [0x600080b0, 0x60008098, 0x600080b8, 0x600080b4], esp32c3: [0x600080a8, 0x60008090, 0x600080b0, 0x600080ac] };
const NAMES = { esp32: 'ESP32', esp32s3: 'ESP32-S3', esp32s2: 'ESP32-S2', esp32c3: 'ESP32-C3' }, NUMBERS = { 2: 'esp32s2', 5: 'esp32c3', 9: 'esp32s3' }, MAGIC = { 0x00f01d83: 'esp32', 0x000007c6: 'esp32s2' };
const words = (...values) => new Uint8Array(Uint32Array.from(values).buffer);

/** Packs a frame of SLIP. */
export function pack(bytes) { const result = [FRAME]; for (const byte of bytes) if (byte === FRAME) result.push(ESCAPE, 0xdc); else if (byte === ESCAPE) result.push(ESCAPE, 0xdd); else result.push(byte); result.push(FRAME); return Uint8Array.from(result); }

/** The parts of an image that hold something: whole sectors of the empty memory are left as they are, and the saved settings of the program with them. @returns [{ at, bytes }] */
export function partsOf(image) {
    const parts = []; let from = -1; const isEmpty = at => { for (let i = at; i < Math.min(at + SECTOR, image.length); i++) if (image[i] !== 0xff) return false; return true; };
    for (let at = 0; at < image.length + SECTOR; at += SECTOR) { const isOver = at >= image.length || isEmpty(at); if (!isOver && from < 0) from = at; else if (isOver && from >= 0) { const bytes = new Uint8Array(Math.ceil((Math.min(at, image.length) - from) / 4) * 4).fill(0xff); bytes.set(image.subarray(from, Math.min(at, image.length))); parts.push({ at: from, bytes }); from = -1; } }
    return parts;
}

class Loader {
    constructor(line) { this.line = line; }

    async #frame(until) {
        let isIn = false, frame = []; for (;;) {
            let byte = await this.line.byte(until); if (byte < 0) return null;
            if (byte === FRAME) { if (isIn && frame.length) return Uint8Array.from(frame); isIn = true; frame = []; continue; } if (!isIn) continue;
            if (byte === ESCAPE) { byte = await this.line.byte(until); if (byte < 0) return null; byte = byte === 0xdc ? FRAME : byte === 0xdd ? ESCAPE : byte; } frame.push(byte);
        }
    }

    /** Sends a command and waits for its answer. @returns { value, data } or null when there is none. */
    async ask(command, data = new Uint8Array(), { ms = 3000, sum = 0, isMaybe = false } = {}) {
        const packet = new Uint8Array(8 + data.length), view = new DataView(packet.buffer); packet[1] = command; view.setUint16(2, data.length, true); view.setUint32(4, sum, true); packet.set(data, 8); await this.line.write(pack(packet));
        const until = performance.now() + ms; for (;;) {
            const frame = await this.#frame(until); if (!frame) { if (isMaybe) return null; throw new UsbError('noAnswer', `0x${command.toString(16)}`); } if (frame.length < 10 || frame[0] !== 1 || frame[1] !== command) continue;
            // The last four bytes tell how it went; an old loader has only two.
            const body = frame.subarray(8), tail = body.length >= 4 ? 4 : 2, [failed, error] = body.subarray(body.length - tail); if (failed) { if (isMaybe) return null; throw new UsbError('refused', `0x${command.toString(16)}: 0x${error.toString(16)}`); }
            return { value: new DataView(frame.buffer, 4, 4).getUint32(0, true), data: body.slice(0, body.length - tail) };
        }
    }

    /** Resets the chip with the boot pin low, so that it listens. */
    async enter(way) {
        const { line } = this; if (way === 'native') { await line.signals(false, false); await wait(100); await line.signals(true, false); await wait(100); await line.signals(true, true); await line.signals(false, true); await wait(100); await line.signals(false, false); await wait(400); }
        else { await line.signals(false, true); await wait(100); await line.signals(true, false); await wait(way === 'slow' ? 550 : 60); await line.signals(false, false); await wait(40); }
        line.drop(); const hello = Uint8Array.from([0x07, 0x07, 0x12, 0x20, ...new Array(32).fill(0x55)]);
        for (let i = 0; i < 6; i++) if (await this.ask(SYNC, hello, { ms: 150, isMaybe: true })) { await wait(60); line.drop(); return true; } return false;
    }
    /** Starts the program that is in the memory. */
    async leave() { await this.line.signals(false, true); await wait(120); await this.line.signals(false, false); }

    async chip() {
        const about = await this.ask(ABOUT, undefined, { ms: 600, isMaybe: true }); if (about?.data.length >= 16) { const number = new DataView(about.data.buffer).getUint32(12, true); return NUMBERS[number] ?? `#${number}`; }
        this.line.drop(); const { value } = await this.ask(READ, words(0x40001000)); return MAGIC[value] ?? `0x${value.toString(16)}`;
    }
}

const zip = async bytes => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());

/** @param line A port that is not open. @param processor 'esp32', 'esp32s3' or 'esp32c3', as the program was built. @param told Called with { step: 'connect' | 'write' | 'verify', part }. @returns The name of the chip. */
export async function writeEspressif(line, image, processor, told = () => {}) {
    const parts = partsOf(image); if (!parts.length) throw new UsbError('empty'); told({ step: 'connect', part: 0 }); await line.open({ baudRate: 115200 });
    try {
        const loader = new Loader(line); let isReady = false; for (const way of line.isNative ? ['native', 'fast', 'native'] : ['fast', 'slow', 'fast', 'slow']) if (isReady = await loader.enter(way)) break; if (!isReady) throw new UsbError('noLoader');
        const chip = await loader.chip(); if (chip !== processor) throw new UsbError('otherChip', NAMES[chip] ?? chip);
        // The chip that speaks USB itself does not stop its watchdogs in the loader, and they would break a long write.
        const dogs = line.isNative && WATCHDOGS[chip]; if (dogs) { const set = (address, value) => loader.ask(WRITE, words(address, value, 0xffffffff, 0)), [key, plain, superKey, strict] = dogs; await set(key, 0x50d83aa1); await set(plain, 0); await set(key, 0); await set(superKey, 0x8f1d312a); const { value } = await loader.ask(READ, words(strict)); await set(strict, (value | 0x80000000) >>> 0); await set(superKey, 0); }
        if (!line.isNative) { await loader.ask(SPEED, words(FAST, 0)); await line.close(); await line.open({ baudRate: FAST }); await line.signals(false, false); await wait(60); line.drop(); }
        await loader.ask(ATTACH, words(0, 0)); const last = parts.at(-1), size = Math.max(4 << 20, 2 ** Math.ceil(Math.log2(last.at + last.bytes.length))); await loader.ask(PARAMETERS, words(0, size, 65536, SECTOR, 256, 0xffff));
        const packed = []; for (const part of parts) packed.push({ ...part, zip: await zip(part.bytes) }); const all = packed.reduce((sum, part) => sum + part.zip.length, 0); let done = 0;
        for (const { at, bytes, zip: data } of packed) {
            const count = Math.ceil(data.length / BLOCK), room = Math.ceil(bytes.length / BLOCK) * BLOCK;
            await loader.ask(BEGIN, words(room, count, BLOCK, at, ...chip === 'esp32' ? [] : [0]), { ms: 10000 + bytes.length / 20 });
            for (let i = 0; i < count; i++) { const block = data.subarray(i * BLOCK, (i + 1) * BLOCK); await loader.ask(DATA, Uint8Array.from([...words(block.length, i, 0, 0), ...block]), { ms: 15000, sum: block.reduce((sum, byte) => sum ^ byte, 0xef) }); done += block.length; told({ step: 'write', part: done / all }); }
        }
        for (const [i, { at, bytes }] of packed.entries()) { const { data } = await loader.ask(SUM, words(at, bytes.length, 0, 0), { ms: 5000 + bytes.length / 50 }), sum = data.length >= 32 ? new TextDecoder().decode(data.subarray(0, 32)).toLowerCase() : [...data.subarray(0, 16)].map(byte => byte.toString(16).padStart(2, '0')).join(''); if (sum !== md5(bytes)) throw new UsbError('verify'); told({ step: 'verify', part: (i + 1) / packed.length }); }
        await loader.leave(); return { name: NAMES[chip] };
    } finally { await line.close(); }
}
