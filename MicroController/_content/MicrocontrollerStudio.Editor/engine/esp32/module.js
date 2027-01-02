// Loads the emulators of the large chips: modules of WebAssembly built from src/Native/esp32 and src/Native/rp2350, the ROM of the chip, and the bootloader of those from Espressif.
const ESP32 = 'esp32.wasm', RP2350 = '../rp2350/rp2350.wasm';
const CHIPS = {
    esp32: { kind: 0, code: ESP32, rom: 'esp32_rom.bin', bootloader: 'esp32_bootloader.bin' }, esp32s3: { kind: 1, code: ESP32, rom: 'esp32s3_rom.bin', bootloader: 'esp32s3_bootloader.bin' },
    esp32c3: { kind: 2, code: ESP32, rom: 'esp32c3_rom.bin', bootloader: 'esp32c3_bootloader.bin' }, rp2350: { kind: 0, code: RP2350, rom: '../rp2350/rp2350_rom.bin' },
};
const modules = new Map(), files = new Map();

const download = async name => { const answer = await fetch(new URL(name, import.meta.url)); if (!answer.ok) throw new Error(`${name}: ${answer.status}`); return answer.arrayBuffer(); };

const missing = chips => [...new Set(chips)].flatMap(chip => [CHIPS[chip].rom, CHIPS[chip].bootloader]).filter(name => name && !files.has(name));
const absent = chips => [...new Set(chips.map(chip => CHIPS[chip].code))].filter(name => !modules.has(name));

/** Whether these chips can be made at once. */
export const isReady = chips => !absent(chips).length && !missing(chips).length;

/** Gets ready for these chips; `read` gives a file from this folder by its name. */
export async function prepare(chips, read = download) {
    if (isReady(chips)) return;
    await Promise.all([...absent(chips).map(async name => { modules.set(name, await WebAssembly.compile(await read(name))); }), ...missing(chips).map(async name => { files.set(name, new Uint8Array(await read(name))); })]);
}

/** Makes the memory and the code of one chip. Blocks of the firmware that are hot are compiled while it runs. */
export function instantiate(chip, calls) {
    const { kind, code, rom, bootloader } = CHIPS[chip], module = modules.get(code);
    if (!isReady([chip])) throw new Error(`The emulator of ${chip} is not loaded.`);
    let exports; const free = [], bytes = (at, length) => new Uint8Array(exports.memory.buffer, at, length);
    const compiler = {
        host_jit_compile(at, length) {
            try {
                const instance = new WebAssembly.Instance(new WebAssembly.Module(bytes(at, length).slice()), { env: { memory: exports.memory, table: exports.__indirect_function_table } });
                const slot = free.pop() ?? exports.__indirect_function_table.grow(1);
                exports.__indirect_function_table.set(slot, instance.exports.run);
                return slot;
            } catch { return 0; } // the block is interpreted then
        },
        host_jit_release(slot) { exports.__indirect_function_table.set(slot, null); free.push(slot); },
    };
    const text = (at, length) => new TextDecoder().decode(bytes(at, length));
    ({ exports } = new WebAssembly.Instance(module, { env: compiler, studio: { ...calls, frame: (cycle, pin, at, count) => calls.frame(cycle, pin, bytes(at, count).slice()), spi: (clock, data, answer, low, at, count, place, room, ...wave) => calls.spi(clock, data, answer, low, bytes(at, count), bytes(place, room), ...wave), can: (cycle, kind, output, input, bit, flags, at) => calls.can(cycle, kind, output, input, bit, flags, bytes(at, 13).slice()), log: (at, length) => calls.log(text(at, length)), radio: (at, length) => calls.radio(bytes(at, length).slice()) } }));
    const give = (data, use) => { const at = exports.studio_alloc(data.length); bytes(at, data.length).set(data); try { return use(at, data.length); } finally { exports.studio_free(at, data.length); } };
    return { kind, rom: files.get(rom), bootloader: files.get(bootloader), exports, bytes, give };
}
