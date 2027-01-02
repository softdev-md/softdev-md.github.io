// Adapters that speak SLCAN, the letters of LAWICEL: every command and every frame is a line of text on a serial port. https://www.canusb.com/docs/can232_v3.pdf
// Nothing here can send a frame into the bus: the channel is opened only to listen, and there is no command for sending.
import { SerialLine, UsbError, nameOf } from '../usb/line.js';
import { Clock } from './clock.js';

const SPEEDS = { 10000: 0, 20000: 1, 50000: 2, 100000: 3, 125000: 4, 250000: 5, 500000: 6, 800000: 7, 1000000: 8 };
/** The speeds of the port itself. An adapter with its own USB takes any; the rest have one of these. */
const PORTS = [115200, 921600, 57600, 1000000, 2000000, 460800, 230400];
const CR = 13, BELL = 7, MINUTE = 60000, LONGEST = 200, START = 1100, ANSWER = 400;

/** The frame of a line: t, r with an id of 3 digits, T, R with 8; then the length, the bytes, and four digits of milliseconds when the adapter keeps such a setting. Or null. */
export function readLine(line) {
    const found = /^(?:([tr])([0-7][0-9A-F]{2})|([TR])([01][0-9A-F]{7}))([0-8])((?:[0-9A-F]{2})*)$/i.exec(line); if (!found) return null;
    const kind = found[1] ?? found[3], isLong = kind === 'T' || kind === 'R', isRemote = kind === 'r' || kind === 'R', length = Number(found[5]), rest = found[6], own = isRemote ? 0 : length * 2; if (rest.length !== own && rest.length !== own + 4) return null;
    return { id: parseInt(found[2] ?? found[4], 16), isLong, isRemote, length, data: (rest.slice(0, own).match(/../g) ?? []).map(byte => parseInt(byte, 16)), stamp: rest.length > own ? parseInt(rest.slice(own), 16) : null };
}

/** Cuts what comes into lines. */
export class Lines {
    #text = '';
    /** @returns A list of 'ok' for an empty line, 'no' for the sign of an error, and { text } */
    add(bytes) {
        const result = []; for (const byte of bytes) { if (byte === CR || byte === BELL) { if (byte === CR) result.push(this.#text ? { text: this.#text } : 'ok'); else result.push('no'); this.#text = ''; } else if (byte !== 10) this.#text = (this.#text + String.fromCharCode(byte)).slice(-LONGEST); }
        return result;
    }
}

export class SlcanAdapter {
    #port; #line = null; #lines = new Lines(); #wake = null; #clock = new Clock(MINUTE);
    /** Called with { time, id, isLong, isRemote, length, data }, the time in milliseconds of performance.now(). */
    heard = null; lost = null;
    /** What the adapter says of itself, and the lines that were no frames. */
    version = ''; broken = 0;

    constructor(port) { this.#port = port; }
    get port() { return this.#port; }
    get name() { return nameOf(this.#port); }

    #take(bytes) {
        const now = performance.now();
        for (const item of this.#lines.add(bytes)) {
            const frame = item.text && readLine(item.text);
            if (frame) { const { stamp, ...rest } = frame; this.heard?.({ ...rest, time: stamp === null ? now : this.#clock.at(stamp, now) }); } else if (this.#wake) this.#wake(item); else if (item.text) this.broken++;
        }
    }
    /** Sends a command and waits for its answer: 'ok', 'no', { text }, or null. Frames go by. */
    async #ask(command, ms = ANSWER) { const answer = new Promise(done => { const timer = setTimeout(() => done(null), ms); this.#wake = item => { clearTimeout(timer); done(item); }; }); try { await this.#line.write(new TextEncoder().encode(command + '\r')); return await answer; } finally { this.#wake = null; } }
    #pause(ms) { return new Promise(done => setTimeout(done, ms)); }

    /** Finds the speed of the port at which the adapter answers. Empty commands and the question for the version change nothing in it. */
    async connect() {
        for (const baudRate of PORTS) {
            const line = new SerialLine(this.#port); this.#lines = new Lines(); line.listener = bytes => this.#take(bytes); await line.open({ baudRate, dataBits: 8, stopBits: 1, parity: 'none' }); this.#line = line;
            line.lost = () => { if (this.#line !== line) return; this.#line = null; line.close(); this.lost?.(); };
            try { await line.signals(true, true); } catch { /* Some have no such wires. */ }
            // A board may have been reset by the opening, and then it answers only when it has started.
            for (const end = performance.now() + START; performance.now() < end;) {
                const answer = await this.#ask('', 150); if (!this.#line) throw new UsbError('lost');
                if (answer === 'ok' || answer === 'no') { await this.#pause(30); const about = await this.#ask('V'); this.version = about?.text && /^[ -~]+$/.test(about.text) ? about.text : ''; return; }
                // The first firmware of CANable keeps silence at everything but this.
                const about = answer ?? await this.#ask('V', 150); if (about?.text && /^(V[0-9A-F]{4}$|.*(cantact|canable|slcan))/i.test(about.text)) { this.version = about.text; return; }
            }
            this.#line = null; await line.close();
        }
        throw new UsbError('noAdapter');
    }

    /** Opens the channel only to listen. An adapter that does not say yes to that stays closed: in the usual mode it would answer the frames of the machine, and at a wrong speed it would spoil them. */
    async listen(speed) {
        const number = SPEEDS[speed]; if (number === undefined) throw new UsbError('speed', `${speed / 1000}`);
        await this.#ask('C'); const isSet = await this.#ask(`S${number}`); if (isSet === 'no') throw new UsbError('speed', `${speed / 1000}`);
        const answer = await this.#ask('L'); if (answer === 'ok') return;
        await this.#line?.write(new TextEncoder().encode('C\r')).catch(() => {}); if (!this.#line) throw new UsbError('lost'); throw new UsbError('notSilent', this.version);
    }

    async close() { const line = this.#line; if (!line) return; try { await this.#ask('C', 150); } catch { /* It is gone. */ } this.#line = null; await line.close(); }
}
