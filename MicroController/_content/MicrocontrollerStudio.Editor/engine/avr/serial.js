// The serial interfaces of the ATmega family: USART, SPI and TWI (I2C).

/** The asynchronous serial port. The bits are seen on the pins, so an analyser or another board reads them as they are. */
export class Usart {
    #line = null; #waiting = null; #received = []; #input = []; #isInputBusy = false; #wire = null; #sent; #arrived; #sampled;

    /**
     * @param config { registers: { status, control, frame, rateLow, rateHigh, data }, vectors: { received, empty, sent }, pins: { rx, tx } }
     * @param pins { drive(pin, level), level(pin) }
     */
    constructor(cpu, config, pins) {
        Object.assign(this, { cpu, config, pins });
        /** Told about every byte sent: (byte) => void. */
        this.onByte = null;
        const { registers: r, vectors } = config, { data, reads, writes } = cpu;
        this.#sent = { at: 0, run: () => this.#sendBit() };
        this.#arrived = { at: 0, run: () => this.#takeInput() };
        this.#sampled = { at: 0, run: () => this.#sample() };
        writes[r.control] = value => {
            const was = data[r.control]; data[r.control] = value;
            if ((was ^ value) & 8) pins.drive(config.pins.tx, value & 8 ? 1 : null);
            if (!(value & 16)) { this.#received.length = 0; data[r.status] &= ~128; }
            if ((value & 16) && this.#input.length) this.#startInput();
            this.#tell();
        };
        // Only the flag of a finished frame and the double speed can be written.
        writes[r.status] = value => { data[r.status] = data[r.status] & ~(value & 64) & 0xfc | value & 3; this.#tell(); };
        writes[r.data] = value => { if (data[r.control] & 8) this.#send(value); };
        reads[r.data] = () => { const value = this.#received.shift() ?? 0; if (!this.#received.length) data[r.status] &= ~128; data[r.status] &= ~8; this.#tell(); return value; };
        cpu.served[vectors.sent] = () => { data[r.status] &= ~64; };
    }

    reset() {
        this.#line = this.#waiting = this.#wire = null; this.#received.length = this.#input.length = 0; this.#isInputBusy = false;
        const { registers: r } = this.config;
        this.cpu.data[r.status] = 32; this.cpu.data[r.frame] = 6;
    }

    /** Cycles of one bit. */
    get bit() { const { cpu: { data }, config: { registers: r } } = this; return ((data[r.rateHigh] & 15) << 8 | data[r.rateLow]) * (data[r.status] & 2 ? 8 : 16) + (data[r.status] & 2 ? 8 : 16); }

    get baud() { return this.cpu.frequency / this.bit; }

    get #dataBits() { const { cpu: { data }, config: { registers: r } } = this; return Math.min(8, 5 + (data[r.frame] >> 1 & 3)); }

    /** Bytes from the computer: they come one after another at the speed of the port. */
    receive(bytes) { this.#input.push(...bytes); if (this.cpu.data[this.config.registers.control] & 16) this.#startInput(); }

    /** The level of the receiving pin has changed: a falling edge begins a byte from another device. */
    changed(isHigh) {
        if (isHigh || this.#wire || !(this.cpu.data[this.config.registers.control] & 16)) return;
        this.#wire = { bits: 0, value: 0 };
        this.cpu.plan(this.#sampled, this.cpu.cycles + this.bit * 1.5);
    }

    #sample() {
        const isHigh = this.pins.level(this.config.pins.rx), wire = this.#wire;
        if (!wire) return;
        if (wire.bits < this.#dataBits) { if (isHigh) wire.value |= 1 << wire.bits; wire.bits++; this.cpu.plan(this.#sampled, this.cpu.cycles + this.bit); return; }
        this.#wire = null;
        this.#accept(wire.value, !isHigh);
    }

    #startInput() { if (!this.#isInputBusy) { this.#isInputBusy = true; this.cpu.plan(this.#arrived, this.cpu.cycles + this.bit * 10); } }

    #takeInput() {
        this.#isInputBusy = false;
        // The computer waits while the program has not read the last bytes, so that a long text is not lost.
        if (this.#received.length < 2 && this.#input.length) this.#accept(this.#input.shift(), false);
        if (this.#input.length && this.cpu.data[this.config.registers.control] & 16) this.#startInput();
    }

    #accept(value, isBroken) {
        const { data } = this.cpu, { status } = this.config.registers;
        if (this.#received.length >= 2) data[status] |= 8; else this.#received.push(value);
        data[status] = data[status] & ~16 | 128 | (isBroken ? 16 : 0);
        this.#tell();
    }

    #send(value) {
        const { data } = this.cpu, { status } = this.config.registers;
        if (this.#line) { this.#waiting = value; data[status] &= ~32; } else this.#begin(value);
        this.#tell();
    }

    #begin(value) {
        const count = this.#dataBits, { data } = this.cpu, { frame } = this.config.registers, bits = [0];
        for (let i = 0; i < count; i++) bits.push(value >> i & 1);
        if (data[frame] & 32) bits.push(bits.slice(1).reduce((sum, bit) => sum ^ bit, data[frame] & 16 ? 1 : 0));
        bits.push(1); if (data[frame] & 8) bits.push(1);
        this.#line = { value: value & (1 << count) - 1, bits, place: 0 };
        this.#sendBit();
    }

    #sendBit() {
        const line = this.#line, { data } = this.cpu, { status } = this.config.registers;
        if (line.place < line.bits.length) { this.pins.drive(this.config.pins.tx, line.bits[line.place++]); this.cpu.plan(this.#sent, this.cpu.cycles + this.bit); return; }
        this.onByte?.(line.value);
        this.#line = null;
        if (this.#waiting !== null) { const next = this.#waiting; this.#waiting = null; data[status] |= 32; this.#begin(next); } else data[status] |= 64;
        this.#tell();
    }

    #tell() {
        const { cpu, config: { registers: r, vectors } } = this, status = cpu.data[r.status], control = cpu.data[r.control];
        cpu.interrupt(vectors.received, (status & control & 128) !== 0);
        cpu.interrupt(vectors.sent, (status & control & 64) !== 0);
        cpu.interrupt(vectors.empty, (status & control & 32) !== 0);
    }
}

const reversed = byte => { let value = 0; for (let bit = 0; bit < 8; bit++) value |= (byte >> bit & 1) << 7 - bit; return value; };

/** The synchronous serial interface as a master. A byte is exchanged at once at its end; `onWave` tells how its bits have gone. */
export class Spi {
    #event; #byte = 0; #isBusy = false;

    constructor(cpu, { registers: r, vector }) {
        Object.assign(this, { cpu });
        /** Exchanges a byte with the devices on the bus: (byte) => byte. */
        this.onTransfer = null;
        /** Told about the bits of a byte: ({ from, to, shape }, sent, answer) with the times in cycles; without the bytes it is the shape of the next ones. */
        this.onWave = null;
        const shapeOf = () => data[r.control] >> 2 & 1 | (data[r.control] >> 3 & 1) << 1 | (data[r.control] >> 5 & 1) << 2;
        let length = 0;
        const { data, reads, writes } = cpu, tell = () => cpu.interrupt(vector, (data[r.status] & data[r.control] & 128) !== 0);
        let isRead = false;
        this.#event = { at: 0, run: () => { this.#isBusy = false; const isLowFirst = (data[r.control] & 32) !== 0, sent = isLowFirst ? reversed(this.#byte) : this.#byte, answer = this.onTransfer?.(sent) ?? 0xff, received = isLowFirst ? reversed(answer) : answer; data[r.data] = received; this.onWave?.({ from: this.#event.at - length, to: this.#event.at, shape: shapeOf() }, this.#byte, received); data[r.status] |= 128; isRead = false; tell(); } };
        writes[r.control] = value => { data[r.control] = value; if ((value & 80) === 80) this.onWave?.({ from: cpu.cycles, to: cpu.cycles, shape: shapeOf() }); tell(); };
        writes[r.status] = value => { data[r.status] = data[r.status] & 0xfe | value & 1; };
        reads[r.status] = () => { isRead = (data[r.status] & 128) !== 0; return data[r.status]; };
        reads[r.data] = () => { if (isRead) { data[r.status] &= ~192; tell(); } return data[r.data]; };
        writes[r.data] = value => {
            if ((data[r.control] & 80) !== 80) return;
            if (this.#isBusy) { data[r.status] |= 64; return; }
            if (isRead) { data[r.status] &= ~192; tell(); }
            this.#isBusy = true; this.#byte = value;
            const divider = [4, 16, 64, 128][data[r.control] & 3] / (data[r.status] & 1 ? 2 : 1);
            length = divider * 8; cpu.plan(this.#event, cpu.cycles + length);
        };
        cpu.served[vector] = () => { data[r.status] &= ~128; };
    }

    reset() { this.#isBusy = false; }
}

/** The two-wire interface (I2C) as a master, by the status codes of the datasheet. */
export class Twi {
    #event; #next = null; #isReading = false; #from = 0; #bit = 16;

    constructor(cpu, { registers: r, vector }) {
        Object.assign(this, { cpu, r, vector });
        /** The bus: { start(), address(address, isRead) => ack, write(byte) => ack, read(ack) => byte, stop() }. */
        this.bus = null;
        /** Told about every step when it is over: ({ kind, from, bit, byte, ack }) with the times in cycles; the kind is 'start', 'byte' or 'stop'. */
        this.onStep = null;
        const { data, writes } = cpu;
        this.#event = { at: 0, run: () => { const next = this.#next; this.#next = null; next?.(); data[r.control] |= 128; this.#tell(); } };
        // The bits of the status are read-only.
        writes[r.status] = value => { data[r.status] = data[r.status] & 0xf8 | value & 3; };
        // A byte that comes before the last step is over is not taken, and TWWC tells about it. The Wire library waits for this
        // after a repeated start.
        writes[r.data] = value => { if (data[r.control] & 128) { data[r.data] = value; data[r.control] &= ~8; } else data[r.control] |= 8; };
        writes[r.control] = value => {
            const isGo = (value & 132) === 132;
            data[r.control] = value & 0x77 | data[r.control] & (value & 128 ? 8 : 136);
            this.#tell();
            if (isGo) this.#go(value);
        };
    }

    reset() { this.#next = null; this.#isReading = false; const { data } = this.cpu; data[this.r.status] = 0xf8; data[this.r.data] = 0xff; data[this.r.rate] = 0; }

    get #status() { return this.cpu.data[this.r.status] & 0xf8; }

    #finish(bits, run) {
        const { data } = this.cpu, bit = 16 + 2 * data[this.r.rate] * 4 ** (data[this.r.status] & 3);
        this.#from = this.cpu.cycles; this.#bit = bit;
        this.#next = () => { const status = run(); data[this.r.status] = data[this.r.status] & 3 | status; };
        this.cpu.plan(this.#event, this.cpu.cycles + bits * bit);
    }

    #step(kind, byte = 0, ack = false) { this.onStep?.({ kind, from: this.#from, bit: this.#bit, byte, ack }); }

    #go(value) {
        const { data } = this.cpu, status = this.#status;
        if (value & 16) {
            this.bus?.stop(); this.#from = this.cpu.cycles; this.#step('stop'); data[this.r.control] &= ~16; data[this.r.status] = data[this.r.status] & 3 | 0xf8;
            if (!(value & 32)) return;
        }
        if (value & 32) {
            const isRepeated = this.#status !== 0xf8;
            this.#finish(2, () => { this.bus?.start(); this.#step('start'); return isRepeated ? 0x10 : 0x08; });
        } else if (status === 0x08 || status === 0x10) {
            const byte = data[this.r.data]; this.#isReading = (byte & 1) === 1;
            this.#finish(9, () => { const isKnown = this.bus?.address(byte >> 1, this.#isReading) ?? false; this.#step('byte', byte, isKnown); return this.#isReading ? (isKnown ? 0x40 : 0x48) : isKnown ? 0x18 : 0x20; });
        } else if (this.#isReading && (status === 0x40 || status === 0x50)) {
            const isMore = (value & 64) !== 0;
            this.#finish(9, () => { data[this.r.data] = this.bus?.read(isMore) ?? 0xff; this.#step('byte', data[this.r.data], isMore); return isMore ? 0x50 : 0x58; });
        } else if (!this.#isReading && status >= 0x18 && status <= 0x30) {
            const byte = data[this.r.data];
            this.#finish(9, () => { const isTaken = this.bus?.write(byte) ?? false; this.#step('byte', byte, isTaken); return isTaken ? 0x28 : 0x30; });
        }
    }

    #tell() { this.cpu.interrupt(this.vector, (this.cpu.data[this.r.control] & 129) === 129); }
}
