// A module that gives a CAN to a board without one: the controller MCP2515 on the SPI and a transceiver, the TJA1050 of the usual blue one or the SN65HVD230 of those for boards with 3.3 V.
// The registers and what they do follow the document DS20001801 of Microchip.
import { bitsOf } from '../can.js';
import { CanEnd } from './can.js';
import { SpiDevice } from './spi.js';

const CANSTAT = 0x0e, CANCTRL = 0x0f, TEC = 0x1c, REC = 0x1d, CNF3 = 0x28, CNF2 = 0x29, CNF1 = 0x2a, CANINTE = 0x2b, CANINTF = 0x2c, EFLG = 0x2d, TXB = [0x30, 0x40, 0x50], RXB = [0x60, 0x70], FILTERS = [0x00, 0x04, 0x08, 0x10, 0x14, 0x18], MASKS = [0x20, 0x24];
const NORMAL = 0, SLEEP = 1, LOOPBACK = 2, LISTEN = 3, CONFIGURE = 4;
const TXREQ = 0x08, TXERR = 0x10, MLOA = 0x20, ABTF = 0x40, RTR = 0x40, EXIDE = 0x08, ERRIF = 0x20, WAKIF = 0x40, MERRF = 0x80, ABAT = 0x10, OSM = 0x08, BUKT = 0x04;
/** What a program may change, for the registers where it is not everything. */
const WRITABLE = { 0x0c: 0x3f, 0x0d: 0x07, [CANCTRL]: 0xff, [CNF3]: 0xc7, [EFLG]: 0xc0, 0x30: 0x0b, 0x40: 0x0b, 0x50: 0x0b, 0x60: 0x64, 0x70: 0x60, [TEC]: 0, [REC]: 0, [CANSTAT]: 0 };
/** The registers whose single bits can be changed; for the others the whole byte is written. */
const SINGLE = new Set([0x0c, 0x0d, CANCTRL, CNF3, CNF2, CNF1, CANINTE, CANINTF, EFLG, ...TXB, ...RXB]);

export class CanController extends SpiDevice {
    #registers = new Uint8Array(128); #mode = CONFIGURE; #sending = -1; #turn = 0; #instruction = -1; #count = 0; #address = 0; #mask = 0; #passed = 0;

    constructor(io) {
        super(io, { data: 'SI', answer: 'SO', least: 2.7, most: io.properties.transceiver === 'SN65HVD230' ? 3.7 : 5.5 }); this.interrupt = io.output('INT', 'VCC', 'GND'); this.bus = new CanEnd(io, undefined, () => this.hasVoice);
        const chip = this; this.node = io.canNode({ get bit() { return chip.bit; }, place: () => this.hasVoice ? this.bus.place : null, tell: (event, frame) => chip.#hear(event, frame) });
        io.watch('VCC', () => this.start());
    }
    /** The TJA1050 needs more volts than the controller, the SN65HVD230 takes 3 to 3.6 V. */
    get hasVoice() { return this.power.volts >= (this.io.properties.transceiver === 'SN65HVD230' ? 3 : 4.5); }
    /** A bit in nanoseconds: the quanta of the three registers, each of two periods of the crystal or more. */
    get bit() {
        const one = this.#registers[CNF1], two = this.#registers[CNF2], first = (two >> 3 & 7) + 1, second = two & 0x80 ? (this.#registers[CNF3] & 7) + 1 : Math.max(first, 2);
        return 2 * ((one & 0x3f) + 1) * 1e3 / Number(this.io.properties.crystal) * (1 + (two & 7) + 1 + first + second);
    }

    start() { const { isOn } = this.power; this.bus.rest(); if (isOn !== this.wasOn) { this.wasOn = isOn; this.#reset(); } }
    change(name) { if (name === 'hasEnd') this.bus.change(); }

    #reset() {
        const all = this.#registers; all.fill(0); all[CANCTRL] = 0x87; this.#mode = CONFIGURE; this.#sending = -1; this.#turn++; if (this.node.mode) this.node.leave(); this.#instruction = -1; this.#tell();
    }

    // ── The SPI ──

    transfer(byte) {
        if (!this.power.isOn) return 0xff; const count = this.#count++;
        if (!count) { this.#instruction = byte; if (byte === 0xc0) this.#reset(); else if ((byte & 0xf8) === 0x80) for (let n = 0; n < 3; n++) { if (byte >> n & 1) this.#write(TXB[n], this.#registers[TXB[n]] | TXREQ); } else if ((byte & 0xf9) === 0x90) this.#address = RXB[byte >> 2 & 1] + (byte & 2 ? 6 : 1); else if ((byte & 0xf8) === 0x40 && (byte & 7) < 6) this.#address = TXB[byte >> 1 & 3] + (byte & 1 ? 6 : 1); return 0xff; }
        const instruction = this.#instruction, next = () => { const address = this.#address; this.#address = address + 1 & 0x7f; return address; };
        if (instruction === 0x03) { if (count === 1) { this.#address = byte & 0x7f; return 0xff; } return this.#read(next()); }
        if ((instruction & 0xf9) === 0x90) return this.#read(next());
        if (instruction === 0x02) { if (count === 1) this.#address = byte & 0x7f; else this.#write(next(), byte); return 0xff; }
        if ((instruction & 0xf8) === 0x40) { this.#write(next(), byte); return 0xff; }
        if (instruction === 0x05) { if (count === 1) this.#address = byte & 0x7f; else if (count === 2) this.#mask = byte; else if (count === 3) { const place = placeOf(this.#address), mask = SINGLE.has(place) ? this.#mask : 0xff; this.#write(place, this.#registers[place] & ~mask | byte & mask); } return 0xff; }
        return instruction === 0xa0 ? this.#status : instruction === 0xb0 ? this.#received : 0xff;
    }
    end() { if (this.#count && (this.#instruction & 0xf9) === 0x90) this.#write(CANINTF, this.#registers[CANINTF] & ~(1 << (this.#instruction >> 2 & 1))); this.#count = 0; this.#instruction = -1; }

    get #status() { const all = this.#registers, flags = all[CANINTF]; return flags & 3 | TXB.reduce((sum, place, n) => sum | (all[place] & TXREQ ? 4 : 0) << n * 2 | (flags >> n + 2 & 1) << n * 2 + 3, 0); }
    get #received() {
        const all = this.#registers, full = all[CANINTF] & 3; if (!full) return 0; const n = full & 1 ? 0 : 1, place = RXB[n], isLong = !!(all[place + 2] & EXIDE), isRemote = !!(all[place] & 0x08), hit = all[place] & (n ? 7 : 1);
        return full << 6 | (isLong ? 0x10 : 0) | (isRemote ? 0x08 : 0) | (n && hit < 2 ? 6 + hit : hit);
    }

    #read(address) {
        const all = this.#registers, place = placeOf(address);
        if (place === CANSTAT) return this.#mode << 5 | this.#cause << 1; if (place === TEC) return Math.min(255, all[TEC]); if (place === REC) return Math.min(255, this.node.faults);
        if (place === 0x0d) return all[place] | 0x38; if (place === RXB[0]) return all[place] | (all[place] & BUKT) >> 1;
        return this.#mode !== CONFIGURE && isSieve(place) ? 0 : all[place];
    }

    #write(address, value) {
        const all = this.#registers, place = placeOf(address), old = all[place], mask = WRITABLE[place] ?? 0xff;
        if (isSieve(place) || place >= CNF3 && place <= CNF1 || place === 0x0d) { if (this.#mode !== CONFIGURE) return; } else if (place > 0x60 && place < 0x70 || place > 0x70) return;
        const buffer = TXB.findIndex(start => place >= start && place < start + 14);
        // A message that waits to be sent keeps its bytes.
        if (buffer >= 0 && place !== TXB[buffer]) { if (!(all[TXB[buffer]] & TXREQ)) all[place] = value; return; }
        all[place] = old & ~mask | value & mask;
        if (buffer >= 0) { if (value & TXREQ && !(old & TXREQ)) { all[place] &= ~(ABTF | MLOA | TXERR); this.#say(); } else if (old & TXREQ && !(value & TXREQ)) this.#cancel(buffer); }
        else if (place === CANCTRL) { if (value & ABAT && !(old & ABAT)) for (let n = 0; n < 3; n++) if (all[TXB[n]] & TXREQ) this.#cancel(n, true); this.#turnTo(); }
        else if (place === CANINTF && value & WAKIF && this.#mode === SLEEP) this.#wake();
        else if (place === EFLG) this.#errors();
        this.#tell();
    }

    // ── The modes ──

    /** Another mode begins when nothing waits to be sent. */
    #turnTo() {
        const all = this.#registers, mode = all[CANCTRL] >> 5; if (mode === this.#mode || mode > CONFIGURE || (this.#mode === NORMAL || this.#mode === LOOPBACK) && TXB.some(place => all[place] & TXREQ)) return;
        this.#enter(mode);
    }
    #enter(mode) {
        const { node, io } = this; this.#mode = mode; this.#turn++; this.#sending = -1; if (node.mode) { const { faults } = node; node.leave(); node.faults = mode === CONFIGURE ? 0 : faults; }
        if (mode === CONFIGURE) { this.#registers[TEC] = 0; node.faults = 0; this.#errors(); }
        if (mode === NORMAL) { node.join(); if (!this.hasVoice) io.warn('canSupply', { value: Number(this.power.volts.toFixed(1)) }); this.#say(); } else if (mode === LISTEN || mode === SLEEP) node.join(true); else if (mode === LOOPBACK) this.#say();
    }
    #wake() { this.#registers[CANCTRL] = this.#registers[CANCTRL] & 0x1f | LISTEN << 5; this.#enter(LISTEN); }

    // ── Sending ──

    /** Sends the message with the highest priority; of equal ones the last buffer goes first. */
    #say() {
        const all = this.#registers, { node } = this; if (this.#mode !== NORMAL && this.#mode !== LOOPBACK || this.#sending >= 0 && (this.#mode === LOOPBACK || node.wires.isSpeaking(node))) return;
        let best = -1; for (let n = 0; n < 3; n++) if (all[TXB[n]] & TXREQ && (best < 0 || (all[TXB[n]] & 3) >= (all[TXB[best]] & 3))) best = n;
        this.#sending = best; if (best < 0) return; const frame = frameOf(all.subarray(TXB[best] + 1, TXB[best] + 14));
        if (this.#mode === NORMAL) { if (node.mode === 1) node.send(frame, { isOnce: !!(all[CANCTRL] & OSM) }); return; }
        const turn = this.#turn; this.io.after(bitsOf(frame).bits.length * this.bit, () => { if (turn !== this.#turn) return; this.#take(frame); this.#sent(); });
    }
    #sent() { const all = this.#registers, n = this.#sending; this.#sending = -1; if (n >= 0) { all[TXB[n]] &= ~TXREQ; all[CANINTF] |= 4 << n; } this.#more(); }
    #more() { this.#turnTo(); this.#say(); this.#tell(); }
    #cancel(n, isMarked = false) {
        const all = this.#registers, { node } = this, isSpeaking = this.#sending === n && (this.#mode === LOOPBACK || node.wires.isSpeaking(node)); if (isSpeaking) { node.abort(); all[TXB[n]] |= TXREQ; return; }
        all[TXB[n]] = all[TXB[n]] & ~TXREQ | (isMarked ? ABTF : 0); if (this.#sending === n) { this.#sending = -1; node.frame = null; } this.#more();
    }

    #hear(event, frame) {
        const all = this.#registers, { node } = this;
        if (this.#mode === SLEEP) { if (['received', 'receiveError', 'noise'].includes(event) && all[CANINTE] & WAKIF) { all[CANINTF] |= WAKIF; this.#wake(); this.#tell(); } return; }
        if (event === 'received') { this.#passed++; this.#take(frame); this.#errors(); this.#tell(); return; }
        if (event === 'receiveError') { this.#errors(); this.#tell(); return; }
        if (event === 'recovered') { all[TEC] = 0; node.faults = 0; if (this.#mode === NORMAL) node.join(); this.#errors(); this.#say(); this.#tell(); return; }
        const n = this.#sending, isOnce = !!(all[CANCTRL] & OSM); if (n < 0) return;
        if (event === 'sent') { this.#passed++; all[TEC] = Math.max(0, all[TEC] - 1); this.#errors(); this.#sent(); return; }
        if (event === 'lost') { all[TXB[n]] |= MLOA; if (isOnce) { node.frame = null; all[TXB[n]] &= ~TXREQ; this.#sending = -1; } this.#tell(); return; }
        if (event !== 'unanswered' && event !== 'bitError') return;
        all[TXB[n]] |= TXERR; all[CANINTF] |= MERRF;
        // A node that has made many errors does not count a missing answer any more, so one that is alone never goes off.
        const errors = all[TEC] + (event === 'unanswered' && all[TEC] > 127 ? 0 : 8); all[TEC] = Math.min(255, errors);
        if (errors > 255) { this.#sending = -1; node.leave(); node.recover(); this.#errors(true); this.#tell(); return; }
        this.#errors(); if (!node.frame) { all[TXB[n]] &= ~TXREQ; this.#sending = -1; this.#more(); } else this.#say(); this.#tell();
    }

    /** The state of the errors; a worse one asks for the board. */
    #errors(isOff = false) {
        const all = this.#registers, sent = all[TEC], heard = this.node.faults, old = all[EFLG], next = old & 0xc0 | (isOff ? 0x20 : 0) | (sent > 127 ? 0x10 : 0) | (heard > 127 ? 0x08 : 0) | (sent > 95 ? 0x04 : 0) | (heard > 95 ? 0x02 : 0) | (sent > 95 || heard > 95 ? 0x01 : 0);
        all[EFLG] = next; if (next & ~old & 0x3f) all[CANINTF] |= ERRIF;
    }

    // ── Receiving ──

    #take(frame) {
        const all = this.#registers, hits = (mask, filters) => filters.find(n => matches(all, MASKS[mask], FILTERS[n], frame)) ?? -1, isOpen = n => (all[RXB[n]] & 0x60) === 0x60;
        const first = isOpen(0) ? 0 : hits(0, [0, 1]); let n = 0, hit = first;
        if (first >= 0) { if (all[CANINTF] & 1) { if (!(all[RXB[0]] & BUKT)) { this.#overflow(0); return; } n = 1; } } else { n = 1; hit = isOpen(1) ? 2 : hits(1, [2, 3, 4, 5]); if (hit < 0) return; }
        if (all[CANINTF] >> n & 1) { this.#overflow(n); return; }
        const { id, isLong = false, isRemote = false, length, data } = frame, place = RXB[n], base = isLong ? Math.floor(id / 2 ** 18) : id, rest = isLong ? id % 2 ** 18 : 0;
        all[place] = all[place] & 0x64 | (isRemote ? 0x08 : 0) | hit; all[place + 1] = base >> 3; all[place + 2] = (base & 7) << 5 | (!isLong && isRemote ? 0x10 : 0) | (isLong ? EXIDE : 0) | rest >> 16; all[place + 3] = rest >> 8; all[place + 4] = rest; all[place + 5] = length | (isLong && isRemote ? RTR : 0);
        if (!isRemote) data.forEach((byte, i) => { all[place + 6 + i] = byte; }); all[CANINTF] |= 1 << n;
    }
    #overflow(n) { this.#registers[EFLG] |= 0x40 << n; this.#registers[CANINTF] |= ERRIF; }

    // ── The pin of the interrupt ──

    get #cause() { const asked = this.#registers[CANINTE] & this.#registers[CANINTF]; for (const [bit, code] of [[ERRIF, 1], [WAKIF, 2], [4, 3], [8, 4], [16, 5], [1, 6], [2, 7]]) if (asked & bit) return code; return 0; }
    #tell() { this.interrupt.set(this.power.isOn ? !(this.#registers[CANINTE] & this.#registers[CANINTF]) : null); }

    frame() { const isBusy = this.#passed > 0; this.#passed = 0; return { isBusy, mode: this.#mode, speed: this.#mode === CONFIGURE ? 0 : Math.round(1e9 / this.bit), sendErrors: this.#registers[TEC], receiveErrors: this.node.faults }; }
}

/** CANSTAT and CANCTRL are in every row of the registers. */
const placeOf = address => (address & 0x0e) === 0x0e ? address & 0x0f : address;
const isSieve = place => place < 0x0c || place >= 0x10 && place < 0x1c || place >= 0x20 && place < 0x28;

function frameOf([high, low, upper, lower, size, ...data]) {
    const isLong = !!(low & EXIDE), base = high << 3 | low >> 5, isRemote = !!(size & RTR), length = Math.min(8, size & 15);
    return { id: isLong ? base * 2 ** 18 + ((low & 3) << 16 | upper << 8 | lower) : base, isLong, isRemote, length, data: isRemote ? [] : data.slice(0, length) };
}

/** Whether a filter lets a frame in. In a short frame the lower bytes of the filter look at the first two bytes of the data. */
function matches(all, mask, filter, { id, isLong = false, isRemote = false, data }) {
    if (!!(all[filter + 1] & EXIDE) !== isLong) return false; const base = isLong ? Math.floor(id / 2 ** 18) : id, rest = id % 2 ** 18;
    const bytes = isLong ? [base >> 3, (base & 7) << 5 | rest >> 16, rest >> 8 & 255, rest & 255] : [base >> 3, (base & 7) << 5, isRemote ? 0 : data[0] ?? 0, isRemote ? 0 : data[1] ?? 0];
    return bytes.every((byte, i) => !((byte ^ all[filter + i]) & all[mask + i] & (i === 1 ? isLong ? 0xe3 : 0xe0 : 0xff)));
}
