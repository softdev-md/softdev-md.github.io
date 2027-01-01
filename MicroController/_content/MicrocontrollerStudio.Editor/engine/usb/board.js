// A real board on the USB cable: the monitor of its port, and the writing of a program.
import { SerialLog, SerialView } from '../serial.js';
import { writeArduino } from './arduino.js';
import { writeEspressif } from './espressif.js';
import { SerialLine, UsbError, nameOf } from './line.js';

const USUAL = { baudRate: 115200, dataBits: 8, stopBits: 1, parity: 'none' };

export class RealBoard {
    #host; #serial; #port = null; #line = null; #settings = USUAL; #signals = [true, true]; #step = null; #error = null; #done = null; #view = null; #isPlot = false; #last = 0; #wasLost = false;
    log = new SerialLog();

    /** @param host { changed(state) } @param serial navigator.serial, or nothing where there is none. */
    constructor(host, serial = globalThis.navigator?.serial) { this.#host = host; this.#serial = serial; }

    get state() { return { isSupported: !!this.#serial, isOpen: !!this.#line, isBusy: !!this.#step, name: this.#port ? nameOf(this.#port) : null, step: this.#step?.step ?? null, part: this.#step?.part ?? 0, error: this.#error?.code ?? null, about: this.#error?.about || null, done: this.#done }; }
    #tell() { this.#host.changed(this.state); }

    attach(output, canvas) { this.#view?.dispose(); this.#view = new SerialView(output, canvas); this.#view.show(this.log, this.#isPlot); this.#tell(); }
    detach() { this.#view?.dispose(); this.#view = null; }
    use(isPlot) { this.#isPlot = isPlot; this.#view?.show(this.log, isPlot); }
    clear() { this.log.clear(); this.#view?.show(this.log, this.#isPlot); }
    draw() { if (this.#view?.isDirty) this.#view.draw(); }

    /** Runs a work and keeps what went wrong for the user. */
    async #run(work) { this.#error = null; try { await work(); return true; } catch (error) { this.#error = error instanceof UsbError ? error : new UsbError('failed', error.message); return false; } finally { this.#step = null; this.#tell(); } }

    /** The window of the browser with the ports. It opens only at a click. */
    async choose() { let port; try { port = await this.#serial.requestPort(); } catch { return false; } if (port !== this.#port) { await this.#close(); this.#port = port; } this.#wasLost = false; this.#tell(); return true; }

    async connect(isOther = false) { if (!this.#serial || this.#step) return; this.#done = null; if ((isOther || !this.#port || this.#wasLost) && !await this.choose()) return; await this.#run(() => this.#open()); }
    async disconnect() { if (this.#step) return; await this.#close(); this.#tell(); }

    async #open() {
        await this.#close(); const line = new SerialLine(this.#port); line.listener = bytes => { const text = this.log.add(bytes); this.#view?.add(text); };
        line.lost = () => { if (this.#line === line) { this.#line = null; this.#wasLost = true; this.#error = new UsbError('lost'); this.#tell(); line.close(); } };
        await line.open(this.#settings); this.#line = line; try { await line.signals(...this.#signals); } catch { /* Some adapters have no such wires. */ }
    }
    async #close() { const line = this.#line; this.#line = null; await line?.close(); }

    /** @param settings { baudRate, dataBits, stopBits, parity } @param dtr @param rts The two wires that most boards use for their reset. */
    async set(settings, dtr, rts) {
        const isOther = Object.keys(USUAL).some(key => settings[key] !== this.#settings[key]); this.#settings = { ...USUAL, ...settings }; this.#signals = [dtr, rts];
        if (this.#line && !this.#step) await this.#run(async () => { if (isOther) await this.#open(); else await this.#line.signals(dtr, rts); });
    }

    async send(text) { if (!this.#line || this.#step) return false; return this.#run(() => this.#line.write(new TextEncoder().encode(text))); }

    /** Resets the board as its button does. */
    async reset() { if (!this.#line || this.#step) return; await this.#run(async () => { const line = this.#line; await line.signals(false, false); await new Promise(done => setTimeout(done, 60)); await line.signals(false, true); await new Promise(done => setTimeout(done, 120)); await line.signals(...this.#signals); }); }

    /** Writes a program. @param image The memory as base64. @param processor 'atmega328p', 'esp32', 'esp32s3' or 'esp32c3'. */
    async write(image, processor) {
        if (!this.#serial || this.#step) return false; this.#done = null; if ((!this.#port || this.#wasLost) && !await this.choose()) return false;
        const wasOpen = !!this.#line; return this.#run(async () => {
            this.#step = { step: 'connect', part: 0 }; this.#tell(); await this.#close(); const line = new SerialLine(this.#port), bytes = Uint8Array.from(atob(image), letter => letter.charCodeAt(0));
            const told = step => { const now = performance.now(), isNew = step.step !== this.#step.step; this.#step = step; if (isNew || now - this.#last > 120) { this.#last = now; this.#tell(); } };
            try { this.#done = (await (processor.startsWith('esp') ? writeEspressif(line, bytes, processor, told) : writeArduino(line, bytes, told))).name; }
            finally { if (wasOpen) await this.#open().catch(() => {}); }
        });
    }

    async dispose() { this.detach(); await this.#close(); }
}
