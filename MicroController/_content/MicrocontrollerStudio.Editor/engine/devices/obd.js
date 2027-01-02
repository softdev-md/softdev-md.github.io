// The socket of the diagnostics, SAE J1962, and the scanner that is put into it: it asks the units of the machine by OBD-II and shows their answers.
import { CanEnd } from './can.js';
import { packetOf, pieceOf } from '../vehicle/obd.js';

const MS = 1e6, EVERYBODY = 0x7df, EVERYBODY_LONG = 0x18db33f1, FILL = 0xcc;
/** How long the scanner waits for an answer, and how often it asks. */
const PATIENCE = 150, PAUSE = 25, LOST = 12;
/** What is asked again and again, when a unit says that it knows the value: the numbers of the service 1. */
const WANTED = [0x0c, 0x0d, 0x05, 0x04, 0x11, 0x42, 0x2f, 0x0f];
export const PAGES = 3;

export class ObdSocket {
    #state = 'off'; #isLong = false; #asked = null; #at = 0; #turn = 0; #missed = 0; #known = new Set(); #long = null; #page = 0; #count = 0;
    values = {}; codes = null; vin = '';

    constructor(io) {
        this.io = io; this.bus = new CanEnd(io, ['6', '14'], () => this.isOn, '5'); this.load = io.branch('16', '4');
        this.node = io.canNode({ bit: 2000, place: () => this.isOn ? this.bus.place : null, tell: (event, frame) => this.#hear(event, frame) }); io.every(5 * MS, () => this.#go());
    }

    get volts() { return this.io.volts('16') - this.io.volts('4'); }
    get isOn() { return this.io.properties.hasScanner && this.volts > 8; }
    start() { this.change(); }
    change() { this.io.set(this.load, this.io.properties.hasScanner ? 1 / 250 : 0); this.bus.rest(); }

    /** Two keys: the next page, and the codes of the faults are wiped out. */
    input(name, value) { if (!value) return; if (name === 'key:0') this.#page = (this.#page + 1) % PAGES; if (name === 'key:1' && this.#state === 'ready') this.#turn = -1; }

    #reset(state) { this.#state = state; this.#asked = null; this.#long = null; this.#known.clear(); this.#missed = 0; this.values = {}; this.codes = null; this.vin = ''; this.#turn = 0; }

    #go() {
        const { io, node } = this, { now } = io;
        if (!this.isOn) { if (this.#state !== 'off') { this.#reset('off'); node.leave(); this.bus.rest(); } return; }
        if (this.#state === 'off') { this.bus.rest(); this.#reset('search'); node.join(); this.#at = now + 400 * MS; return; }
        if (now < this.#at) return;
        if (this.#asked) { if (++this.#missed > LOST && this.#state === 'ready') this.#reset('search'); this.#asked = null; if (this.#state === 'search') this.#isLong = !this.#isLong; }
        this.#ask();
    }

    #ask() {
        if (this.#state === 'search') {
            // A real scanner tries 500 and 250 kilobits one after another; this one takes at once the speed that it would find.
            const { key } = this.bus.place, other = [...this.io.simulation.can.nodes].find(node => node !== this.node && node.mode === 1 && node.owner.place()?.key === key), bit = other?.owner.bit;
            this.node.owner.bit = bit && Math.abs(bit - 4000) < 100 ? 4000 : 2000; return this.#send([1, 0]);
        }
        const turn = this.#turn++; if (turn === -1) return this.#send([4]); if (turn === 0) return this.#send([3]); if (turn === 1 && !this.vin) return this.#send([9, 2]);
        const values = WANTED.filter(number => this.#known.has(number)), place = Math.max(0, turn - 2); if (place >= values.length * 3) { this.#turn = 0; return this.#send([3]); }
        return this.#send(values.length ? [1, values[place % values.length]] : [1, 0]);
    }

    #put(id, bytes) { const data = [...bytes, ...new Array(8 - bytes.length).fill(FILL)]; this.node.send({ id, isLong: this.#isLong, length: 8, data }, { isOnce: true }); this.#count++; }
    #send(bytes) { this.#asked = bytes; this.#long = null; this.#at = this.io.now + PATIENCE * MS; this.#put(this.#isLong ? EVERYBODY_LONG : EVERYBODY, [bytes.length, ...bytes]); }

    #hear(event, frame) {
        if (event !== 'received' || !this.#asked || !!frame.isLong !== this.#isLong) return;
        const { id } = frame, unit = this.#isLong ? Math.floor(id / 256) === 0x18daf1 ? id % 256 : -1 : id >= 0x7e8 && id <= 0x7ef ? id - 0x7e8 : -1; if (unit < 0) return;
        const piece = pieceOf([...frame.data]); if (!piece) return; this.#count++;
        if (piece.kind === 'single') return this.#take(piece.bytes);
        // A long answer waits until the scanner lets it go on.
        if (piece.kind === 'first') { this.#long = { unit, length: piece.length, bytes: [...piece.bytes], next: 1 }; this.#at = this.io.now + PATIENCE * 2 * MS; this.#put(this.#isLong ? 0x18da00f1 + unit * 256 : 0x7e0 + unit, [0x30, 0, 0]); return; }
        const long = this.#long; if (piece.kind !== 'next' || !long || long.unit !== unit) return; if (piece.number !== long.next) { this.#long = null; return; }
        long.bytes.push(...piece.bytes); long.next = (long.next + 1) % 16; if (long.bytes.length >= long.length) { this.#long = null; this.#take(long.bytes.slice(0, long.length)); }
    }

    #take(bytes) {
        const [service, number] = this.#asked, refused = bytes[0] === 0x7f && bytes[1] === service; if (!refused && bytes[0] !== service + 0x40 || !refused && number !== undefined && bytes[1] !== number) return;
        this.#missed = 0; this.#asked = null; this.#at = this.io.now + PAUSE * MS; if (refused) return;
        if (service === 1 && number === 0) { for (let i = 0; i < 32; i++) if (bytes[2 + (i >> 3)] >> 7 - (i & 7) & 1) this.#known.add(i + 1); this.#state = 'ready'; if (this.#known.has(0x20)) this.#more(0x20); return; }
        if (service === 1 && number % 32 === 0) { for (let i = 0; i < 32; i++) if (bytes[2 + (i >> 3)] >> 7 - (i & 7) & 1) this.#known.add(number + i + 1); if (this.#known.has(number + 32)) this.#more(number + 32); return; }
        const { values } = packetOf(bytes, false);
        if (service === 1) this.values[number] = values[0]?.value ?? null; else if (service === 3) this.codes = values.filter(item => item.name === 'Obd.Trouble').map(item => item.text); else if (service === 9) this.vin = values[0]?.text ?? ''; else if (service === 4) this.codes = null;
    }
    /** The next list of values that a unit knows. */
    #more(number) { this.#send([1, number]); }

    frame() {
        const isBusy = this.#count > 0; this.#count = 0;
        return { state: this.#state, values: { ...this.values }, codes: this.codes, vin: this.vin, page: this.#page, isBusy, speed: this.#state === 'ready' ? 1e6 / this.node.owner.bit : 0, volts: Math.round(this.volts * 10) / 10 };
    }
}
