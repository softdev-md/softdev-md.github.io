// The bus of a real machine in the circuit: a record from the files of the part, or the frames that an adapter hears at this moment. The machine gets nothing back.
import { CanEnd } from './can.js';
import { filesOf } from './files.js';
import { readLog } from '../real-can/log.js';
import { textOf } from '../vehicle/traffic.js';

const MS = 1e6, MOST = 2000, GAP = 100 * MS;

export class CanBridge {
    #record = null; #place = 0; #began = 0; #waiting = []; #isSending = false; #count = 0; #sent = 0; #lost = 0; #isBad = false;

    constructor(io) {
        this.io = io; this.bus = new CanEnd(io);
        const files = this.files = filesOf(io.firmware); if (files.length) { try { this.#record = readLog(textOf(files[0].bytes))?.frames ?? null; } catch { /* It is no record. */ } this.#isBad = !this.#record; }
        this.node = io.canNode({ bit: 4000, place: () => this.bus.place, tell: event => this.#hear(event) });
    }

    start() { this.bus.rest(); this.node.join(); if (this.#isBad) this.io.warn('noRecord'); this.io.every(MS / 2, () => this.#go()); }
    change() { this.bus.change(); }

    /** The frames that an adapter has just heard. A record has its own frames. */
    take(frames) { if (this.#record) return; this.#waiting.push(...frames); if (this.#waiting.length > MOST) { this.#lost += this.#waiting.length - MOST; this.#waiting.splice(0, this.#waiting.length - MOST); } }

    #go() {
        const { io } = this, record = this.#record;
        if (record) {
            const now = io.now - this.#began; while (this.#place < record.length && record[this.#place].time * MS <= now) this.#waiting.push(record[this.#place++]);
            if (this.#place >= record.length && io.properties.isRepeated && !this.#waiting.length && now > record.at(-1).time * MS + GAP) { this.#place = 0; this.#began = io.now; }
        }
        this.#send();
    }

    #send() {
        if (this.#isSending || !this.#waiting.length) return; const { id, isLong, isRemote, length, data } = this.#waiting.shift();
        // The speed is that of the other nodes: a record does not say its own.
        const { key } = this.bus.place, other = [...this.io.simulation.can.nodes].find(node => node !== this.node && node.mode && node.owner.place()?.key === key); this.node.owner.bit = other?.owner.bit ?? this.node.owner.bit;
        // The frame was answered in the machine, so nobody has to answer it here.
        this.#isSending = true; this.node.send({ id, isLong, isRemote, length, data }, { isOnce: true, isAlone: true });
    }
    #hear(event) {
        // The circuit speaks to the machine, and the machine will never know of it.
        if (event === 'received') this.io.warn('canOneWay');
        if (event === 'received' || event === 'noise' || event === 'lost' || event === 'receiveError') return; if (event === 'recovered') this.node.join(); if (event === 'sent') { this.#count++; this.#sent++; } this.#isSending = false; this.#send();
    }

    frame() {
        const isBusy = this.#count > 0, record = this.#record, last = record?.at(-1).time ?? 0; this.#count = 0;
        return { isBusy, mode: this.#isBad ? 'bad' : record ? 'record' : 'live', count: this.#sent, lost: this.#lost, part: record ? Math.min(1, last ? (this.io.now - this.#began) / MS / last : 1) : 0 };
    }
}
