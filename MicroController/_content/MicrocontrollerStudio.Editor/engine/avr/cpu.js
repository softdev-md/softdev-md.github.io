// The core of an 8-bit AVR (AVRe+), written after the "AVR Instruction Set Manual" (DS40002198).
// The program is decoded once, when it is loaded; running it is a switch over the decoded operations.
import { EventQueue } from '../events.js';

const names = `INVALID NOP ADD ADC SUB SBC AND OR EOR MOV CP CPC CPSE MUL MULS MULSU FMUL FMULS FMULSU MOVW
CPI SBCI SUBI ORI ANDI LDI COM NEG SWAP INC ASR LSR ROR DEC ADIW SBIW BSET BCLR BLD BST
RJMP RCALL JMP CALL IJMP ICALL RET RETI BRBS BRBC SBRC SBRS SBIC SBIS CBI SBI IN OUT
LDX LDXP LDXM LDDY LDYP LDYM LDDZ LDZP LDZM STX STXP STXM STDY STYP STYM STDZ STZP STZM LDS STS PUSH POP
LPM0 LPM LPMP ELPM0 ELPM ELPMP SPM SLEEP WDR BREAK EIJMP EICALL HALT`.split(/\s+/);
export const Op = Object.freeze(Object.fromEntries(names.map((name, index) => [name, index])));
export const operationNames = names;

const C = 1, Z = 2, N = 4, V = 8, S = 16, H = 32, T = 64, I = 128;
const SREG = 95, SPL = 93, SPH = 94;

/** Decodes one instruction: [operation, a, b]. */
export function decode(word, next, address, mask) {
    const d = word >> 4 & 31, r = word & 15 | word >> 5 & 16, k = word & 15 | word >> 4 & 240, high = 16 + (word >> 4 & 15);
    const q = word & 7 | word >> 7 & 24 | word >> 8 & 32;
    switch (word >> 12) {
        case 0:
            switch (word >> 10 & 3) {
                case 0:
                    if (word === 0) return [Op.NOP, 0, 0];
                    if ((word & 0xff00) === 0x0100) return [Op.MOVW, (word >> 4 & 15) * 2, (word & 15) * 2];
                    if ((word & 0xff00) === 0x0200) return [Op.MULS, high, 16 + (word & 15)];
                    if ((word & 0xff00) === 0x0300) return [[Op.MULSU, Op.FMUL, Op.FMULS, Op.FMULSU][word >> 6 & 2 | word >> 3 & 1], 16 + (word >> 4 & 7), 16 + (word & 7)];
                    return [Op.INVALID, 0, 0];
                case 1: return [Op.CPC, d, r];
                case 2: return [Op.SBC, d, r];
                default: return [Op.ADD, d, r];
            }
        case 1: return [[Op.CPSE, Op.CP, Op.SUB, Op.ADC][word >> 10 & 3], d, r];
        case 2: return [[Op.AND, Op.EOR, Op.OR, Op.MOV][word >> 10 & 3], d, r];
        case 3: return [Op.CPI, high, k];
        case 4: return [Op.SBCI, high, k];
        case 5: return [Op.SUBI, high, k];
        case 6: return [Op.ORI, high, k];
        case 7: return [Op.ANDI, high, k];
        case 8: case 10: return [word & 0x200 ? (word & 8 ? Op.STDY : Op.STDZ) : word & 8 ? Op.LDDY : Op.LDDZ, d, q];
        case 9: return decode9(word, next, address, mask, d, r);
        case 11: return [word & 0x800 ? Op.OUT : Op.IN, d, 32 + (word & 15 | word >> 5 & 48)];
        case 12: return [Op.RJMP, 0, address + 1 + (word << 20 >> 20) & mask];
        case 13: return [Op.RCALL, 0, address + 1 + (word << 20 >> 20) & mask];
        case 14: return [Op.LDI, high, k];
        default:
            if ((word & 0x800) === 0) return [word & 0x400 ? Op.BRBC : Op.BRBS, 1 << (word & 7), address + 1 + (word << 22 >> 25) & mask];
            if (word & 8) return [Op.INVALID, 0, 0];
            return [[Op.BLD, Op.BST, Op.SBRC, Op.SBRS][word >> 9 & 3], d, 1 << (word & 7)];
    }
}

function decode9(word, next, address, mask, d, r) {
    const kind = word >> 8 & 15;
    if (kind <= 1) {
        switch (word & 15) {
            case 0: return [Op.LDS, d, next];
            case 1: return [Op.LDZP, d, 0];
            case 2: return [Op.LDZM, d, 0];
            case 4: return [Op.LPM, d, 0];
            case 5: return [Op.LPMP, d, 0];
            case 6: return [Op.ELPM, d, 0];
            case 7: return [Op.ELPMP, d, 0];
            case 9: return [Op.LDYP, d, 0];
            case 10: return [Op.LDYM, d, 0];
            case 12: return [Op.LDX, d, 0];
            case 13: return [Op.LDXP, d, 0];
            case 14: return [Op.LDXM, d, 0];
            case 15: return [Op.POP, d, 0];
        }
        return [Op.INVALID, 0, 0];
    }
    if (kind <= 3) {
        switch (word & 15) {
            case 0: return [Op.STS, d, next];
            case 1: return [Op.STZP, d, 0];
            case 2: return [Op.STZM, d, 0];
            case 9: return [Op.STYP, d, 0];
            case 10: return [Op.STYM, d, 0];
            case 12: return [Op.STX, d, 0];
            case 13: return [Op.STXP, d, 0];
            case 14: return [Op.STXM, d, 0];
            case 15: return [Op.PUSH, d, 0];
        }
        return [Op.INVALID, 0, 0];
    }
    if (kind <= 5) {
        const far = ((word >> 3 & 62 | word & 1) << 16 | next) & mask;
        switch (word & 15) {
            case 0: return [Op.COM, d, 0];
            case 1: return [Op.NEG, d, 0];
            case 2: return [Op.SWAP, d, 0];
            case 3: return [Op.INC, d, 0];
            case 5: return [Op.ASR, d, 0];
            case 6: return [Op.LSR, d, 0];
            case 7: return [Op.ROR, d, 0];
            case 10: return [Op.DEC, d, 0];
            case 12: case 13: return [Op.JMP, 0, far];
            case 14: case 15: return [Op.CALL, 0, far];
            case 8:
                if (kind === 4) return [word & 0x80 ? Op.BCLR : Op.BSET, 1 << (word >> 4 & 7), 0];
                return [{ 0x9508: Op.RET, 0x9518: Op.RETI, 0x9588: Op.SLEEP, 0x9598: Op.BREAK, 0x95a8: Op.WDR, 0x95c8: Op.LPM0, 0x95d8: Op.ELPM0, 0x95e8: Op.SPM }[word] ?? Op.INVALID, 0, 0];
            case 9: return [{ 0x9409: Op.IJMP, 0x9509: Op.ICALL, 0x9419: Op.EIJMP, 0x9519: Op.EICALL }[word] ?? Op.INVALID, 0, 0];
        }
        return [Op.INVALID, 0, 0];
    }
    if (kind <= 7) return [kind === 6 ? Op.ADIW : Op.SBIW, 24 + (word >> 3 & 6), word & 15 | word >> 2 & 48];
    if (kind <= 11) return [[Op.CBI, Op.SBIC, Op.SBI, Op.SBIS][kind - 8], 1 << (word & 7), 32 + (word >> 3 & 31)];
    return [Op.MUL, d, r];
}

/** Whether an instruction takes two words. */
const isLong = op => op === Op.LDS || op === Op.STS || op === Op.JMP || op === Op.CALL;

export class Cpu {
    constructor({ flashWords, ramStart, ramEnd, hasLongAddress = false }) {
        this.flash = new Uint16Array(flashWords).fill(0xffff);
        this.operations = new Uint8Array(flashWords);
        this.first = new Uint8Array(flashWords);
        this.second = new Int32Array(flashWords);
        this.data = new Uint8Array(ramEnd + 1);
        this.ramStart = ramStart;
        this.ramEnd = ramEnd;
        this.hasLongAddress = hasLongAddress;
        /** What a read of a register of the peripherals does: (address) => value. */
        this.reads = new Array(ramStart).fill(null);
        /** What a write does: (value, address) => void; it stores the value itself. */
        this.writes = new Array(ramStart).fill(null);
        /** Registers where writing a one acts on its bit and the zeros do nothing: SBI writes only its bit there. */
        this.isActing = new Uint8Array(ramStart);
        this.events = new EventQueue();
        this.pending = new Uint8Array(64);
        this.served = new Array(64).fill(null);
        this.cycles = 0;
        this.stopAt = 0;
        this.pc = 0;
        this.pendingCount = 0;
        this.isSleeping = false;
        /** Why the program cannot go on: { reason, address }. */
        this.fault = null;
        /** The deepest place the stack has reached. */
        this.lowestStack = ramEnd;
        this.onWatchdogReset = null;
        /** Where the program stands because it should stop there: { address, stack } with the address in bytes, or null. Every stop is another object. */
        this.halt = null; this.limit = 0; this.kept = new Map(); this.rule = null;
        this.load(new Uint8Array(0));
    }

    /** Puts a program into the flash memory. */
    load(bytes) {
        this.flash.fill(0xffff);
        for (let i = 0; i < bytes.length && i >> 1 < this.flash.length; i += 2) this.flash[i >> 1] = bytes[i] | (bytes[i + 1] ?? 0xff) << 8;
        const mask = this.flash.length - 1;
        for (let address = 0; address < this.flash.length; address++) {
            const [op, a, b] = decode(this.flash[address], this.flash[address + 1 & mask], address, mask);
            this.operations[address] = op; this.first[address] = a; this.second[address] = b;
        }
        this.kept.clear(); this.halt = null;
    }

    /**
     * Where the program stops, before the instruction. The operations there are changed, so the others are as fast as before.
     * @param always The addresses in words where it always does.
     * @param steps Those where it does only while the stack pointer is from `low` to `high`; at `starts` it has to be from `least`.
     */
    setHalts(always, steps, starts, { low, high, least }) {
        for (const [address, operation] of this.kept) this.operations[address] = operation;
        this.kept.clear(); this.rule = { always: new Set(always), steps: new Set(steps), starts: new Set(starts), low, high, least };
        for (const address of [...always, ...steps, ...starts]) if (!this.kept.has(address)) { this.kept.set(address, this.operations[address]); this.operations[address] = Op.HALT; }
    }

    #isStopping(pc) { const { always, steps, starts, low, high, least } = this.rule, { sp } = this; return always.has(pc) || sp <= high && (steps.has(pc) && sp >= low || starts.has(pc) && sp >= least); }

    /** Does the instruction that a stop has taken the place of. */
    #pass() {
        const address = this.pc; this.limit = this.stopAt; this.stopAt = this.cycles + 1;
        this.operations[address] = this.kept.get(address); try { this.#work(); } finally { if (this.kept.has(address)) this.operations[address] = Op.HALT; }
        this.stopAt = this.limit;
    }

    reset() {
        this.data.fill(0);
        this.data[SPL] = this.ramEnd & 255; this.data[SPH] = this.ramEnd >> 8;
        this.pc = 0; this.pending.fill(0); this.pendingCount = 0; this.isSleeping = false; this.fault = null; this.halt = null; this.lowestStack = this.ramEnd;
        this.events.clear();
    }

    get sp() { return this.data[SPL] | this.data[SPH] << 8; }

    /** Tells whether an interrupt waits to be served. */
    interrupt(vector, isWaiting) {
        if (this.pending[vector] === (isWaiting ? 1 : 0)) return;
        this.pending[vector] = isWaiting ? 1 : 0;
        this.pendingCount += isWaiting ? 1 : -1;
    }

    /** Makes the running program stop earlier than it was told. */
    stopBefore(cycles) { if (cycles < this.stopAt) this.stopAt = cycles; if (cycles < this.limit) this.limit = cycles; }

    /** Plans a call of a peripheral. */
    plan(event, cycles) { return this.events.move(event, cycles); }

    readIo(address) { const read = this.reads[address]; return read ? read(address) : this.data[address]; }

    writeIo(address, value) { const write = this.writes[address]; if (write) write(value, address); else this.data[address] = value; }

    #push(value) {
        const { data } = this, sp = this.sp;
        if (sp >= this.ramStart) data[sp] = value;
        else this.fault ??= { reason: 'stack', address: this.pc };
        const next = sp - 1 & 0xffff;
        data[SPL] = next & 255; data[SPH] = next >> 8;
        if (next < this.lowestStack) this.lowestStack = next;
    }

    #pop() {
        const { data } = this, next = this.sp + 1 & 0xffff;
        data[SPL] = next & 255; data[SPH] = next >> 8;
        return next <= this.ramEnd ? data[next] : 0;
    }

    #pushPc(pc) { this.#push(pc & 255); this.#push(pc >> 8 & 255); if (this.hasLongAddress) this.#push(pc >> 16); }

    #popPc() { const top = this.hasLongAddress ? this.#pop() << 16 : 0, high = this.#pop() << 8; return (top | high | this.#pop()) & this.flash.length - 1; }

    #serve() {
        let vector = 1;
        while (!this.pending[vector]) vector++;
        this.isSleeping = false;
        this.interrupt(vector, false);
        this.served[vector]?.();
        this.#pushPc(this.pc);
        this.data[SREG] &= ~I;
        this.pc = vector * 2;
        this.cycles += this.hasLongAddress ? 5 : 4;
    }

    /** Runs one instruction, for a step in the debugger. */
    step() { this.run(this.cycles + 1); }

    /** Runs until a number of cycles is reached. An instruction is never cut, so a few cycles more may pass. */
    run(until) {
        this.stopAt = until;
        if (this.halt) { if (this.cycles >= until) return; const isHere = this.pc * 2 === this.halt.address && !this.isSleeping && this.kept.has(this.pc); this.halt = null; if (isHere) this.#pass(); }
        while (this.cycles < this.stopAt && !this.fault && !this.halt) {
            if (this.isSleeping) {
                // Nothing happens until the next event, so the time jumps to it.
                this.cycles = Math.min(this.stopAt, Math.max(this.cycles, this.events.next));
                this.events.run(this.cycles);
                if (this.pendingCount > 0 && this.data[SREG] & I) this.#serve();
                continue;
            }
            this.#work();
        }
    }

    #work() {
        const { data, flash, operations, first, second, ramStart, events } = this;
        const extra = this.hasLongAddress ? 1 : 0;
        let pc = this.pc, cycles = this.cycles, isHeld = false;
        while (cycles < this.stopAt) {
            const a = first[pc], b = second[pc];
            let x, y, result, address, flags;
            switch (operations[pc++]) {
                case Op.NOP: cycles++; break;
                case Op.ADD:
                    x = data[a]; y = data[b]; result = x + y & 255; data[a] = result;
                    flags = result === 0 ? Z : 0; if (result & 128) flags |= N; if ((x ^ result) & (y ^ result) & 128) flags |= V;
                    flags |= (flags << 2 ^ flags << 1) & S; if (x + y > 255) flags |= C; if ((x & 15) + (y & 15) > 15) flags |= H;
                    data[SREG] = data[SREG] & 0xc0 | flags; cycles++; break;
                case Op.ADC: {
                    const carry = data[SREG] & C;
                    x = data[a]; y = data[b]; result = x + y + carry & 255; data[a] = result;
                    flags = result === 0 ? Z : 0; if (result & 128) flags |= N; if ((x ^ result) & (y ^ result) & 128) flags |= V;
                    flags |= (flags << 2 ^ flags << 1) & S; if (x + y + carry > 255) flags |= C; if ((x & 15) + (y & 15) + carry > 15) flags |= H;
                    data[SREG] = data[SREG] & 0xc0 | flags; cycles++; break;
                }
                case Op.SUB: case Op.CP: case Op.SUBI: case Op.CPI: {
                    const op = operations[pc - 1];
                    x = data[a]; y = op === Op.SUB || op === Op.CP ? data[b] : b; result = x - y & 255;
                    if (op === Op.SUB || op === Op.SUBI) data[a] = result;
                    flags = result === 0 ? Z : 0; if (result & 128) flags |= N; if ((x ^ y) & (x ^ result) & 128) flags |= V;
                    flags |= (flags << 2 ^ flags << 1) & S; if (y > x) flags |= C; if ((y & 15) > (x & 15)) flags |= H;
                    data[SREG] = data[SREG] & 0xc0 | flags; cycles++; break;
                }
                case Op.SBC: case Op.CPC: case Op.SBCI: {
                    const op = operations[pc - 1], carry = data[SREG] & C;
                    x = data[a]; y = op === Op.SBCI ? b : data[b]; result = x - y - carry & 255;
                    if (op !== Op.CPC) data[a] = result;
                    // The zero flag stays only when the lower bytes were equal too.
                    flags = result === 0 ? data[SREG] & Z : 0; if (result & 128) flags |= N; if ((x ^ y) & (x ^ result) & 128) flags |= V;
                    flags |= (flags << 2 ^ flags << 1) & S; if (y + carry > x) flags |= C; if ((y & 15) + carry > (x & 15)) flags |= H;
                    data[SREG] = data[SREG] & 0xc0 | flags; cycles++; break;
                }
                case Op.AND: result = data[a] &= data[b]; data[SREG] = data[SREG] & 0xe1 | (result === 0 ? Z : 0) | (result & 128 ? N | S : 0); cycles++; break;
                case Op.ANDI: result = data[a] &= b; data[SREG] = data[SREG] & 0xe1 | (result === 0 ? Z : 0) | (result & 128 ? N | S : 0); cycles++; break;
                case Op.OR: result = data[a] |= data[b]; data[SREG] = data[SREG] & 0xe1 | (result === 0 ? Z : 0) | (result & 128 ? N | S : 0); cycles++; break;
                case Op.ORI: result = data[a] |= b; data[SREG] = data[SREG] & 0xe1 | (result === 0 ? Z : 0) | (result & 128 ? N | S : 0); cycles++; break;
                case Op.EOR: result = data[a] ^= data[b]; data[SREG] = data[SREG] & 0xe1 | (result === 0 ? Z : 0) | (result & 128 ? N | S : 0); cycles++; break;
                case Op.MOV: data[a] = data[b]; cycles++; break;
                case Op.MOVW: data[a] = data[b]; data[a + 1] = data[b + 1]; cycles++; break;
                case Op.LDI: data[a] = b; cycles++; break;
                case Op.MUL: result = data[a] * data[b]; data[0] = result; data[1] = result >> 8; data[SREG] = data[SREG] & 0xfc | (result & 0xffff ? 0 : Z) | result >> 15 & 1; cycles += 2; break;
                case Op.MULS: result = (data[a] << 24 >> 24) * (data[b] << 24 >> 24); data[0] = result; data[1] = result >> 8; data[SREG] = data[SREG] & 0xfc | (result & 0xffff ? 0 : Z) | result >> 15 & 1; cycles += 2; break;
                case Op.MULSU: result = (data[a] << 24 >> 24) * data[b]; data[0] = result; data[1] = result >> 8; data[SREG] = data[SREG] & 0xfc | (result & 0xffff ? 0 : Z) | result >> 15 & 1; cycles += 2; break;
                case Op.FMUL: case Op.FMULS: case Op.FMULSU: {
                    const op = operations[pc - 1];
                    x = op === Op.FMUL ? data[a] : data[a] << 24 >> 24; y = op === Op.FMULS ? data[b] << 24 >> 24 : data[b]; result = x * y;
                    const carry = result >> 15 & 1; result <<= 1;
                    data[0] = result; data[1] = result >> 8; data[SREG] = data[SREG] & 0xfc | (result & 0xffff ? 0 : Z) | carry; cycles += 2; break;
                }
                case Op.COM: result = data[a] = 255 - data[a]; data[SREG] = data[SREG] & 0xe0 | C | (result === 0 ? Z : 0) | (result & 128 ? N | S : 0); cycles++; break;
                case Op.NEG:
                    x = data[a]; result = -x & 255; data[a] = result;
                    flags = result === 0 ? Z : C; if (result & 128) flags |= N; if (result === 128) flags |= V; flags |= (flags << 2 ^ flags << 1) & S; if ((result | x) & 8) flags |= H;
                    data[SREG] = data[SREG] & 0xc0 | flags; cycles++; break;
                case Op.SWAP: x = data[a]; data[a] = x << 4 | x >> 4; cycles++; break;
                case Op.INC:
                    result = data[a] = data[a] + 1; result &= 255;
                    flags = result === 0 ? Z : 0; if (result & 128) flags |= N; if (result === 128) flags |= V; flags |= (flags << 2 ^ flags << 1) & S;
                    data[SREG] = data[SREG] & 0xe1 | flags; cycles++; break;
                case Op.DEC:
                    result = data[a] = data[a] - 1; result &= 255;
                    flags = result === 0 ? Z : 0; if (result & 128) flags |= N; if (result === 127) flags |= V; flags |= (flags << 2 ^ flags << 1) & S;
                    data[SREG] = data[SREG] & 0xe1 | flags; cycles++; break;
                case Op.ASR: case Op.LSR: case Op.ROR: {
                    const op = operations[pc - 1];
                    x = data[a]; result = x >> 1 | (op === Op.ASR ? x & 128 : op === Op.ROR ? (data[SREG] & C) << 7 : 0); data[a] = result;
                    flags = result === 0 ? Z : 0; if (result & 128) flags |= N; if (x & 1) flags |= C;
                    flags |= (flags << 1 ^ flags << 3) & V; flags |= (flags << 2 ^ flags << 1) & S;
                    data[SREG] = data[SREG] & 0xe0 | flags; cycles++; break;
                }
                case Op.ADIW:
                    x = data[a] | data[a + 1] << 8; result = x + b & 0xffff; data[a] = result; data[a + 1] = result >> 8;
                    flags = result === 0 ? Z : 0; if (result & 0x8000) flags |= N; if (~x & result & 0x8000) flags |= V; flags |= (flags << 2 ^ flags << 1) & S; if (~result & x & 0x8000) flags |= C;
                    data[SREG] = data[SREG] & 0xe0 | flags; cycles += 2; break;
                case Op.SBIW:
                    x = data[a] | data[a + 1] << 8; result = x - b & 0xffff; data[a] = result; data[a + 1] = result >> 8;
                    flags = result === 0 ? Z : 0; if (result & 0x8000) flags |= N; if (x & ~result & 0x8000) flags |= V; flags |= (flags << 2 ^ flags << 1) & S; if (result & ~x & 0x8000) flags |= C;
                    data[SREG] = data[SREG] & 0xe0 | flags; cycles += 2; break;
                case Op.BSET:
                    // After SEI one more instruction runs before an interrupt is served.
                    if (a === I && !(data[SREG] & I)) isHeld = true;
                    data[SREG] |= a; cycles++; break;
                case Op.BCLR: data[SREG] &= ~a; cycles++; break;
                case Op.BST: if (data[a] & b) data[SREG] |= T; else data[SREG] &= ~T; cycles++; break;
                case Op.BLD: if (data[SREG] & T) data[a] |= b; else data[a] &= ~b; cycles++; break;
                case Op.RJMP: pc = b; cycles += 2; break;
                case Op.JMP: pc = b; cycles += 3; break;
                case Op.IJMP: pc = data[30] | data[31] << 8; cycles += 2; break;
                case Op.EIJMP: pc = data[30] | data[31] << 8 | (data[0x5c] & 1) << 16; cycles += 2; break;
                case Op.RCALL: this.#pushPc(pc); pc = b; cycles += 3 + extra; break;
                case Op.CALL: this.#pushPc(pc + 1); pc = b; cycles += 4 + extra; break;
                case Op.ICALL: this.#pushPc(pc); pc = data[30] | data[31] << 8; cycles += 3 + extra; break;
                case Op.EICALL: this.#pushPc(pc); pc = data[30] | data[31] << 8 | (data[0x5c] & 1) << 16; cycles += 4; break;
                case Op.RET: pc = this.#popPc(); cycles += 4 + extra; break;
                case Op.RETI: pc = this.#popPc(); data[SREG] |= I; isHeld = true; cycles += 4 + extra; break;
                case Op.BRBS: if (data[SREG] & a) { pc = b; cycles += 2; } else cycles++; break;
                case Op.BRBC: if (data[SREG] & a) cycles++; else { pc = b; cycles += 2; } break;
                case Op.CPSE: cycles++; if (data[a] === data[b]) { const words = isLong(operations[pc] === Op.HALT ? this.kept.get(pc) : operations[pc]) ? 2 : 1; pc += words; cycles += words; } break;
                case Op.SBRC: cycles++; if ((data[a] & b) === 0) { const words = isLong(operations[pc] === Op.HALT ? this.kept.get(pc) : operations[pc]) ? 2 : 1; pc += words; cycles += words; } break;
                case Op.SBRS: cycles++; if (data[a] & b) { const words = isLong(operations[pc] === Op.HALT ? this.kept.get(pc) : operations[pc]) ? 2 : 1; pc += words; cycles += words; } break;
                case Op.SBIC: case Op.SBIS: {
                    this.cycles = cycles; const isSet = (this.readIo(b) & a) !== 0; cycles++;
                    if (isSet === (operations[pc - 1] === Op.SBIS)) { const words = isLong(operations[pc] === Op.HALT ? this.kept.get(pc) : operations[pc]) ? 2 : 1; pc += words; cycles += words; }
                    break;
                }
                case Op.SBI: cycles += 2; this.cycles = cycles; this.writeIo(b, this.isActing[b] ? a : this.readIo(b) | a); break;
                case Op.CBI: cycles += 2; this.cycles = cycles; if (!this.isActing[b]) this.writeIo(b, this.readIo(b) & ~a); break;
                case Op.IN: this.cycles = cycles; data[a] = this.readIo(b); cycles++; break;
                case Op.OUT: cycles++; this.cycles = cycles; this.writeIo(b, data[a]); break;
                case Op.LDS: pc++; if (b >= ramStart) data[a] = data[b]; else { this.cycles = cycles; data[a] = this.readIo(b); } cycles += 2; break;
                case Op.STS: pc++; cycles += 2; if (b >= ramStart) data[b] = data[a]; else { this.cycles = cycles; this.writeIo(b, data[a]); } break;
                case Op.LDX: address = data[26] | data[27] << 8; if (address >= ramStart) data[a] = data[address]; else { this.cycles = cycles; data[a] = this.readIo(address); } cycles += 2; break;
                case Op.LDXP: address = data[26] | data[27] << 8; x = address + 1; data[26] = x; data[27] = x >> 8; if (address >= ramStart) data[a] = data[address]; else { this.cycles = cycles; data[a] = this.readIo(address); } cycles += 2; break;
                case Op.LDXM: address = (data[26] | data[27] << 8) - 1 & 0xffff; data[26] = address; data[27] = address >> 8; if (address >= ramStart) data[a] = data[address]; else { this.cycles = cycles; data[a] = this.readIo(address); } cycles += 2; break;
                case Op.LDDY: address = (data[28] | data[29] << 8) + b & 0xffff; if (address >= ramStart) data[a] = data[address]; else { this.cycles = cycles; data[a] = this.readIo(address); } cycles += 2; break;
                case Op.LDYP: address = data[28] | data[29] << 8; x = address + 1; data[28] = x; data[29] = x >> 8; if (address >= ramStart) data[a] = data[address]; else { this.cycles = cycles; data[a] = this.readIo(address); } cycles += 2; break;
                case Op.LDYM: address = (data[28] | data[29] << 8) - 1 & 0xffff; data[28] = address; data[29] = address >> 8; if (address >= ramStart) data[a] = data[address]; else { this.cycles = cycles; data[a] = this.readIo(address); } cycles += 2; break;
                case Op.LDDZ: address = (data[30] | data[31] << 8) + b & 0xffff; if (address >= ramStart) data[a] = data[address]; else { this.cycles = cycles; data[a] = this.readIo(address); } cycles += 2; break;
                case Op.LDZP: address = data[30] | data[31] << 8; x = address + 1; data[30] = x; data[31] = x >> 8; if (address >= ramStart) data[a] = data[address]; else { this.cycles = cycles; data[a] = this.readIo(address); } cycles += 2; break;
                case Op.LDZM: address = (data[30] | data[31] << 8) - 1 & 0xffff; data[30] = address; data[31] = address >> 8; if (address >= ramStart) data[a] = data[address]; else { this.cycles = cycles; data[a] = this.readIo(address); } cycles += 2; break;
                case Op.STX: address = data[26] | data[27] << 8; cycles += 2; if (address >= ramStart) data[address] = data[a]; else { this.cycles = cycles; this.writeIo(address, data[a]); } break;
                case Op.STXP: address = data[26] | data[27] << 8; y = data[a]; x = address + 1; data[26] = x; data[27] = x >> 8; cycles += 2; if (address >= ramStart) data[address] = y; else { this.cycles = cycles; this.writeIo(address, y); } break;
                case Op.STXM: address = (data[26] | data[27] << 8) - 1 & 0xffff; y = data[a]; data[26] = address; data[27] = address >> 8; cycles += 2; if (address >= ramStart) data[address] = y; else { this.cycles = cycles; this.writeIo(address, y); } break;
                case Op.STDY: address = (data[28] | data[29] << 8) + b & 0xffff; cycles += 2; if (address >= ramStart) data[address] = data[a]; else { this.cycles = cycles; this.writeIo(address, data[a]); } break;
                case Op.STYP: address = data[28] | data[29] << 8; y = data[a]; x = address + 1; data[28] = x; data[29] = x >> 8; cycles += 2; if (address >= ramStart) data[address] = y; else { this.cycles = cycles; this.writeIo(address, y); } break;
                case Op.STYM: address = (data[28] | data[29] << 8) - 1 & 0xffff; y = data[a]; data[28] = address; data[29] = address >> 8; cycles += 2; if (address >= ramStart) data[address] = y; else { this.cycles = cycles; this.writeIo(address, y); } break;
                case Op.STDZ: address = (data[30] | data[31] << 8) + b & 0xffff; cycles += 2; if (address >= ramStart) data[address] = data[a]; else { this.cycles = cycles; this.writeIo(address, data[a]); } break;
                case Op.STZP: address = data[30] | data[31] << 8; y = data[a]; x = address + 1; data[30] = x; data[31] = x >> 8; cycles += 2; if (address >= ramStart) data[address] = y; else { this.cycles = cycles; this.writeIo(address, y); } break;
                case Op.STZM: address = (data[30] | data[31] << 8) - 1 & 0xffff; y = data[a]; data[30] = address; data[31] = address >> 8; cycles += 2; if (address >= ramStart) data[address] = y; else { this.cycles = cycles; this.writeIo(address, y); } break;
                case Op.PUSH: this.#push(data[a]); cycles += 2; break;
                case Op.POP: data[a] = this.#pop(); cycles += 2; break;
                case Op.LPM0: case Op.LPM: case Op.LPMP: case Op.ELPM0: case Op.ELPM: case Op.ELPMP: {
                    const op = operations[pc - 1], isFar = op >= Op.ELPM0;
                    address = data[30] | data[31] << 8 | (isFar ? data[0x5b] << 16 : 0); x = flash[address >> 1 & flash.length - 1]; result = address & 1 ? x >> 8 : x & 255;
                    if (op === Op.LPMP || op === Op.ELPMP) { x = address + 1; data[30] = x; data[31] = x >> 8; if (isFar) data[0x5b] = x >> 16; }
                    data[a] = result; cycles += 3; break;
                }
                case Op.SPM: cycles++; break;
                case Op.WDR: this.onWatchdogReset?.(cycles); cycles++; break;
                case Op.BREAK: cycles++; break;
                case Op.SLEEP: cycles++; if (data[0x53] & 1) { this.isSleeping = true; this.pc = pc; this.cycles = cycles; return; } break;
                case Op.HALT:
                    this.pc = pc - 1; this.cycles = cycles;
                    if (this.#isStopping(pc - 1)) { this.halt = { address: (pc - 1) * 2, stack: this.sp }; return; }
                    this.#pass(); if (this.isSleeping || this.halt) return;
                    pc = this.pc; cycles = this.cycles; break;
                default: this.fault = { reason: 'instruction', address: pc - 1 }; pc--; break;
            }
            if (cycles >= events.next) { this.cycles = cycles; this.pc = pc; events.run(cycles); pc = this.pc; cycles = this.cycles; }
            if (this.pendingCount !== 0 && data[SREG] & I) {
                if (isHeld) isHeld = false;
                else { this.cycles = cycles; this.pc = pc; this.#serve(); pc = this.pc; cycles = this.cycles; }
            } else isHeld = false;
            if (this.fault !== null) break;
        }
        this.pc = pc; this.cycles = cycles;
    }
}
