// The labels of a firmware: where the functions of its Bluetooth controller are. An image of the flash memory has no names in it, so the compiler of the
// editor writes them behind the program, where the chip never looks: lines of text, their length in four bytes and the mark.
const MARK = 'BTLB', NEEDED = ['esp_bt_controller_init', '_bt_controller_bss_start', '_bt_controller_bss_end', 'xTaskCreatePinnedToCore', 'vTaskDelay', 'esp_bt_controller_enable', 'esp_vhci_host_register_callback', 'esp_vhci_host_check_send_available', 'esp_vhci_host_send_packet'];
/** All the names that the emulator looks for; without the first ones there is no Bluetooth. */
export const NAMES = [...NEEDED, 'esp_bt_controller_get_status', 'esp_bt_controller_rom_mem_release', 'esp_bt_controller_disable', 'esp_bt_controller_deinit', 'esp_bt_controller_mem_release', 'esp_bt_mem_release', 'esp_ble_tx_power_get', 'esp_ble_tx_power_set'];

/** The labels of an image as text, or null. */
export function labelsOf(image) {
    const end = image.length - 8; if (end < 0 || MARK !== String.fromCharCode(...image.subarray(end + 4))) return null;
    const length = new DataView(image.buffer, image.byteOffset + end, 4).getUint32(0, true); return length > end ? null : new TextDecoder().decode(image.subarray(end - length, end));
}

/** What the driver of the controller says when it is called too early: every firmware with Bluetooth has these words. */
const DRIVER = [...'VHCI: Controller is not run'].map(letter => letter.charCodeAt(0));
/** Whether the firmware has Bluetooth inside. */
export function usesRadio(image) { for (let at = image.indexOf(DRIVER[0]); at >= 0; at = image.indexOf(DRIVER[0], at + 1)) if (DRIVER.every((byte, i) => image[at + i] === byte)) return true; return false; }

/** Reads the labels from an ELF file of a compiler, or null when the firmware has no Bluetooth. The same is in FirmwareLabels.cs. */
export function labelsIn(elf) {
    const view = new DataView(elf.buffer, elf.byteOffset, elf.length), table = view.getUint32(32, true), size = view.getUint16(46, true), count = view.getUint16(48, true), found = new Map(), decoder = new TextDecoder();
    const section = i => ({ type: view.getUint32(table + i * size + 4, true), offset: view.getUint32(table + i * size + 16, true), length: view.getUint32(table + i * size + 20, true), link: view.getUint32(table + i * size + 24, true) });
    for (let i = 0; i < count; i++) {
        const symbols = section(i); if (symbols.type !== 2) continue;
        const names = section(symbols.link);
        for (let at = symbols.offset; at < symbols.offset + symbols.length; at += 16) {
            const from = names.offset + view.getUint32(at, true); let end = from; while (elf[end]) end++;
            if (end - from < 40) { const name = decoder.decode(elf.subarray(from, end)); if (NAMES.includes(name)) found.set(name, `${name} ${view.getUint32(at + 4, true)} ${view.getUint32(at + 8, true)}`); }
        }
    }
    return NEEDED.every(name => found.has(name)) ? NAMES.filter(name => found.has(name)).map(name => found.get(name)).join('\n') : null;
}

/** Writes the labels behind an image without its empty end. */
export function withLabels(image, labels) {
    if (!labels) return image;
    const text = new TextEncoder().encode(labels), result = new Uint8Array(image.length + text.length + 8); result.set(image); result.set(text, image.length);
    new DataView(result.buffer).setUint32(image.length + text.length, text.length, true); result.set(new TextEncoder().encode(MARK), result.length - 4);
    return result;
}
