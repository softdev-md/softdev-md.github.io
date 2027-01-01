// A serial port of the computer with a real board behind it. The browser gives it as streams; here are bytes and waiting.
export const wait = ms => new Promise(done => setTimeout(done, ms));

/** What went wrong with a real board. The code is a key of the texts. */
export class UsbError extends Error { constructor(code, about = '') { super(`${code} ${about}`.trim()); this.code = code; this.about = about; } }

// The makers of the chips that stand between USB and the processor.
const MAKERS = { 0x2341: 'Arduino', 0x2a03: 'Arduino', 0x1a86: 'CH340 / CH9102', 0x10c4: 'CP210x', 0x0403: 'FTDI', 0x303a: 'Espressif USB', 0x067b: 'PL2303', 0x239a: 'Adafruit', 0x1b4f: 'SparkFun', 0x2e8a: 'Raspberry Pi' };

/** The name that the user sees for a port. */
export function nameOf(port) { const { usbVendorId: vendor, usbProductId: product } = port.getInfo?.() ?? {}; return vendor === undefined ? 'COM' : `${MAKERS[vendor] ?? 'USB'} (${vendor.toString(16).padStart(4, '0')}:${(product ?? 0).toString(16).padStart(4, '0')})`; }

/** An open port. What has come goes to the listener, or waits for the one who reads. */
export class SerialLine {
    #port; #reader = null; #writer = null; #bytes = []; #wake = null; #done = null; #isClosing = false;

    /** Called with the bytes that nobody waits for. */
    listener = null;
    /** Called when the cable was pulled out. */
    lost = null;

    constructor(port) { this.#port = port; }
    get port() { return this.#port; }
    /** Whether the processor itself speaks USB, without a chip between. */
    get isNative() { const { usbVendorId: vendor, usbProductId: product } = this.#port.getInfo?.() ?? {}; return vendor === 0x303a && product === 0x1001; }

    /** Opens the port. @param settings { baudRate, dataBits, stopBits, parity } */
    async open(settings) {
        try { await this.#port.open({ bufferSize: 16384, ...settings }); } catch (error) { throw new UsbError('busy', error.message); }
        this.#isClosing = false; this.#bytes = []; this.#writer = this.#port.writable.getWriter(); this.#done = this.#read();
    }

    async #read() {
        while (this.#port.readable && !this.#isClosing) {
            this.#reader = this.#port.readable.getReader();
            try { for (;;) { const { value, done } = await this.#reader.read(); if (done) break; if (this.listener) this.listener(value); else { for (const byte of value) this.#bytes.push(byte); this.#wake?.(); } } }
            catch { /* A wrong bit on the line: the port gives a new stream. When the cable is out, there is none. */ }
            finally { this.#reader.releaseLock(); this.#reader = null; }
        }
        if (!this.#isClosing) { this.#wake?.(); this.lost?.(); }
    }

    async write(bytes) { try { await this.#writer.write(bytes); } catch (error) { throw new UsbError('lost', error.message); } }
    async signals(dtr, rts) { try { await this.#port.setSignals({ dataTerminalReady: dtr, requestToSend: rts }); } catch (error) { throw new UsbError('lost', error.message); } }

    /** Takes one byte, or gives -1 when the time is over. @param until The time of performance.now(). */
    async byte(until) {
        while (!this.#bytes.length) { const left = until - performance.now(); if (left <= 0 || !this.#port.readable) return -1; let timer; await new Promise(done => { this.#wake = done; timer = setTimeout(done, left); }); clearTimeout(timer); this.#wake = null; }
        return this.#bytes.shift();
    }
    /** Takes so many bytes, or null. */
    async bytes(count, ms) { const until = performance.now() + ms, result = new Uint8Array(count); for (let i = 0; i < count; i++) { const byte = await this.byte(until); if (byte < 0) return null; result[i] = byte; } return result; }
    drop() { this.#bytes = []; }

    async close() {
        this.#isClosing = true; try { await this.#reader?.cancel(); } catch { /* It is closed already. */ } await this.#done;
        try { this.#writer?.releaseLock(); } catch { /* The same. */ } this.#writer = null; try { await this.#port.close(); } catch { /* The same. */ }
    }
}
