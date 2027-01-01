// Writes a program into an Arduino through its bootloader. The bootloader of Uno and Nano speaks a small part of STK500, version 1.
import { UsbError, wait } from './line.js';

const OK = 0x10, IN_SYNC = 0x14, END = 0x20, PAGE = 128, CHIPS = { '1e950f': 'ATmega328P', '1e9514': 'ATmega328', '1e950b': 'ATmega328PB' };
// The new bootloader takes half a kilobyte at the end of the memory and the old one of Nano two; the new one must not be written over.
const LARGEST = { 115200: 32256, 57600: 30720 };

/** @param line A port that is not open. @param told Called with { step: 'connect' | 'write' | 'verify', part: 0…1 }. @returns The name of the processor and the speed of the bootloader. */
export async function writeArduino(line, image, told = () => {}) {
    const ask = async (bytes, count = 0, ms = 1000) => { line.drop(); await line.write(Uint8Array.from([...bytes, END])); const answer = await line.bytes(count + 2, ms); return answer && answer[0] === IN_SYNC && answer[count + 1] === OK ? answer.subarray(1, count + 1) : null; };
    let end = image.length; while (end && image[end - 1] === 0xff) end--; if (!end) throw new UsbError('empty');
    told({ step: 'connect', part: 0 });
    for (const baudRate of [115200, 57600, 115200, 57600]) {
        await line.open({ baudRate });
        try {
            // The reset of the board is a fall of DTR through a capacitor.
            await line.signals(false, false); await wait(60); await line.signals(true, true); await wait(baudRate === 115200 ? 110 : 260);
            let isReady = false; for (let i = 0; i < 6 && !isReady; i++) isReady = !!await ask([0x30], 0, 220); if (!isReady) continue;
            const sign = await ask([0x75], 3), name = sign && CHIPS[[...sign].map(byte => byte.toString(16).padStart(2, '0')).join('')]; if (!name) throw new UsbError('otherChip', sign ? [...sign].map(byte => byte.toString(16)).join(' ') : '');
            if (end > LARGEST[baudRate]) throw new UsbError('tooLarge'); if (!await ask([0x50])) throw new UsbError('noAnswer');
            const pages = Math.ceil(end / PAGE), at = async page => { const word = page * PAGE / 2; if (!await ask([0x55, word & 255, word >> 8])) throw new UsbError('noAnswer'); }, pageOf = page => { const bytes = new Uint8Array(PAGE).fill(0xff); bytes.set(image.subarray(page * PAGE, Math.min(end, (page + 1) * PAGE))); return bytes; };
            for (let page = 0; page < pages; page++) { await at(page); if (!await ask([0x64, 0, PAGE, 0x46, ...pageOf(page)])) throw new UsbError('write'); told({ step: 'write', part: (page + 1) / pages }); }
            for (let page = 0; page < pages; page++) { await at(page); const read = await ask([0x74, 0, PAGE, 0x46], PAGE), wanted = pageOf(page); if (!read || read.some((byte, i) => byte !== wanted[i])) throw new UsbError('verify'); told({ step: 'verify', part: (page + 1) / pages }); }
            await ask([0x51], 0, 300); return { name, baudRate };
        } finally { await line.close(); }
    }
    throw new UsbError('noAnswer');
}
