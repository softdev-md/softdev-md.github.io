// The timers of the ATmega family, 8 and 16 bits. A timer does not count every tick: it jumps from one moment that matters
// (a match, the top, the bottom) to the next one, so a sleeping timer costs nothing.
const NORMAL = 0, CLEAR = 1, FAST = 2, PHASE = 3;
const FULL = -1, TOP_A = -2, TOP_ICR = -3;

// By the bits WGM: [mode, top].
const MODES_8 = [[NORMAL, FULL], [PHASE, FULL], [CLEAR, TOP_A], [FAST, FULL], [NORMAL, FULL], [PHASE, TOP_A], [NORMAL, FULL], [FAST, TOP_A]];
const MODES_16 = [[NORMAL, FULL], [PHASE, 0xff], [PHASE, 0x1ff], [PHASE, 0x3ff], [CLEAR, TOP_A], [FAST, 0xff], [FAST, 0x1ff], [FAST, 0x3ff],
    [PHASE, TOP_ICR], [PHASE, TOP_A], [PHASE, TOP_ICR], [PHASE, TOP_A], [CLEAR, TOP_ICR], [NORMAL, FULL], [FAST, TOP_ICR], [FAST, TOP_A]];

export class Timer {
    #count = 0; #isUp = true; #tick = 0; #divider = 0; #mode = NORMAL; #topKind = FULL; #compare; #buffer; #capture = 0; #temp = 0; #flags = 0; #levels; #event;

    /**
     * @param cpu The processor.
     * @param config { is16, registers: { controlA, controlB, count, compare: [A, B…], capture, mask, flags }, vectors: { overflow, compare: [A, B…], capture }, dividers, outputs: [pin…] }
     * @param drive Puts a level on the pin of an output: (pin, level); null gives the pin back to its port.
     */
    constructor(cpu, config, drive) {
        Object.assign(this, { cpu, config, drive });
        const { registers: r, is16 } = config, channels = r.compare.length;
        this.max = is16 ? 0xffff : 0xff;
        this.#compare = new Array(channels).fill(0); this.#buffer = new Array(channels).fill(0); this.#levels = new Array(channels).fill(0);
        this.#event = { at: 0, run: () => { this.#sync(); this.#plan(); } };
        const change = store => (value, address) => { this.#sync(); store(value, address); this.#configure(); this.#plan(); };
        cpu.writes[r.controlA] = cpu.writes[r.controlB] = change((value, address) => { cpu.data[address] = value; });
        cpu.writes[r.mask] = change(value => { cpu.data[r.mask] = value; this.#tell(); });
        cpu.isActing[r.flags] = 1;
        cpu.reads[r.flags] = () => { this.#sync(); return this.#flags; };
        cpu.writes[r.flags] = change(value => { this.#flags &= ~value; this.#tell(); });
        this.#register(r.count, () => { this.#sync(); return this.#count; }, change(value => { this.#count = value; }));
        r.compare.forEach((address, i) => this.#register(address, () => this.#buffer[i], change(value => { this.#buffer[i] = value; if (this.#mode < FAST) this.#compare[i] = value; })));
        if (r.capture) this.#register(r.capture, () => this.#capture, change(value => { this.#capture = value; }));
        config.vectors.compare.forEach((vector, i) => { cpu.served[vector] = () => { this.#flags &= ~(2 << i); this.#tell(); }; });
        cpu.served[config.vectors.overflow] = () => { this.#flags &= ~1; this.#tell(); };
        if (config.vectors.capture) cpu.served[config.vectors.capture] = () => { this.#flags &= ~32; this.#tell(); };
    }

    // A 16-bit register is read and written by halves through a common temporary byte.
    #register(address, read, write) {
        const { cpu, config: { is16 } } = this;
        if (!is16) { cpu.reads[address] = read; cpu.writes[address] = write; return; }
        cpu.reads[address] = () => { const value = read(); this.#temp = value >> 8; return value & 255; };
        cpu.reads[address + 1] = () => this.#temp;
        cpu.writes[address + 1] = value => { this.#temp = value; };
        cpu.writes[address] = value => write(this.#temp << 8 | value, address);
    }

    reset() {
        this.#count = this.#tick = this.#divider = this.#capture = this.#temp = this.#flags = 0; this.#isUp = true;
        for (const list of [this.#compare, this.#buffer, this.#levels]) list.fill(0);
        this.#configure();
    }

    /** What the timer does now, for the panel of the processor. */
    get state() { this.#sync(); return { count: this.#count, top: this.#top, divider: this.#divider, mode: ['normal', 'ctc', 'fast', 'phase'][this.#mode], compare: [...this.#buffer] }; }

    /** Remembers the count when the level of the capture pin changes. */
    captured(isHigh) {
        const { data } = this.cpu, control = data[this.config.registers.controlB];
        if (isHigh !== ((control & 64) !== 0) || this.#topKind === TOP_ICR) return;
        this.#sync(); this.#capture = this.#count; this.#flags |= 32; this.#tell();
    }

    get #top() { return this.#topKind === FULL ? this.max : this.#topKind === TOP_A ? this.#compare[0] : this.#topKind === TOP_ICR ? this.#capture : this.#topKind; }

    #control(i) { return this.cpu.data[this.config.registers.controlA] >> 6 - 2 * i & 3; }

    #configure() {
        const { cpu: { data, cycles }, config: { registers: r, is16, dividers, outputs } } = this, a = data[r.controlA], b = data[r.controlB];
        [this.#mode, this.#topKind] = is16 ? MODES_16[a & 3 | b >> 1 & 12] : MODES_8[a & 3 | b >> 1 & 4];
        if (this.#mode < FAST) for (let i = 0; i < this.#compare.length; i++) this.#compare[i] = this.#buffer[i];
        if (this.#mode !== PHASE) this.#isUp = true;
        const divider = dividers[b & 7];
        if (divider !== this.#divider) { this.#divider = divider; this.#tick = divider ? Math.floor(cycles / divider) : 0; }
        outputs.forEach((pin, i) => this.drive(pin, this.#isDriven(i) ? this.#levels[i] : null));
    }

    // A toggle in a PWM mode works only on the first channel, and only when it sets the top.
    #isDriven(i) { const control = this.#control(i); return control !== 0 && !(control === 1 && this.#mode >= FAST && (i > 0 || this.#topKind !== TOP_A)); }

    #tell() {
        const { cpu, config: { registers: r, vectors } } = this, waiting = this.#flags & cpu.data[r.mask];
        cpu.interrupt(vectors.overflow, (waiting & 1) !== 0);
        for (let i = 0; i < vectors.compare.length; i++) cpu.interrupt(vectors.compare[i], (waiting & 2 << i) !== 0);
        if (vectors.capture) cpu.interrupt(vectors.capture, (waiting & 32) !== 0);
    }

    #set(i, level) { if (this.#levels[i] !== level) { this.#levels[i] = level; if (this.#isDriven(i)) this.drive(this.config.outputs[i], level); } }

    #match(i, isUp, isTop) {
        this.#flags |= 2 << i;
        const control = this.#control(i);
        if (control === 0) return;
        if (control === 1) this.#set(i, 1 - this.#levels[i]);
        else if (this.#mode < FAST) this.#set(i, control - 2);
        else if (this.#mode === FAST) { if (!isTop) this.#set(i, control - 2); }
        else this.#set(i, isUp ? control - 2 : 3 - control);
    }

    #latch() { for (let i = 0; i < this.#compare.length; i++) this.#compare[i] = this.#buffer[i]; }

    /** Ticks to the next moment that matters. */
    #distance() {
        const count = this.#count, top = this.#top;
        let distance;
        if (this.#mode === PHASE) {
            if (this.#isUp) { distance = Math.max(0, top - count); for (const value of this.#compare) if (value >= count && value < top) distance = Math.min(distance, value - count + 1); }
            else { distance = count; for (const value of this.#compare) if (value <= count && value > 0) distance = Math.min(distance, count - value + 1); }
            return distance;
        }
        const end = count > top ? this.max : top;
        distance = end - count + 1;
        for (const value of this.#compare) if (value >= count && value < end) distance = Math.min(distance, value - count + 1);
        return distance;
    }

    #sync() {
        if (!this.#divider) return;
        const tick = Math.floor(this.cpu.cycles / this.#divider);
        let ticks = tick - this.#tick;
        this.#tick = tick;
        const before = this.#flags;
        while (ticks > 0) {
            const distance = this.#distance();
            if (ticks < distance) { this.#count += this.#isUp ? ticks : -ticks; break; }
            ticks -= distance;
            if (this.#mode === PHASE) this.#advancePhase(distance); else this.#advance(distance);
        }
        if (this.#flags !== before) this.#tell();
    }

    #advance(distance) {
        const left = this.#count + distance - 1, top = this.#top, isWrap = left === top || left === this.max, compare = this.#compare;
        this.#count = isWrap ? 0 : left + 1;
        for (let i = 0; i < compare.length; i++) if (compare[i] === left) this.#match(i, true, left === top);
        if (!isWrap) return;
        if (this.#topKind === TOP_ICR) this.#flags |= 32;
        if (this.#mode === FAST || left === this.max) this.#flags |= 1;
        if (this.#mode === FAST) {
            this.#latch();
            for (let i = 0; i < compare.length; i++) { const control = this.#control(i); if (control > 1) this.#set(i, 3 - control); }
        }
    }

    #advancePhase(distance) {
        const { max } = this, isUp = this.#isUp, compare = this.#compare;
        if (distance > 0) {
            const left = this.#count + (isUp ? distance - 1 : 1 - distance);
            this.#count = Math.min(max, this.#count + (isUp ? distance : -distance));
            for (let i = 0; i < compare.length; i++) if (compare[i] === left) this.#match(i, isUp, false);
        }
        if (isUp && this.#count >= this.#top) {
            this.#isUp = false; this.#latch();
            if (this.#topKind === TOP_ICR) this.#flags |= 32;
            // With a top of zero the timer stands still; one count keeps the time going.
            if (this.#count === 0) { this.#count = 1; }
        } else if (!isUp && this.#count === 0) { this.#isUp = true; this.#flags |= 1; }
    }

    #plan() {
        const { cpu, config: { registers: r, outputs } } = this;
        const isActive = this.#divider && (cpu.data[r.mask] !== 0 || outputs.some((_, i) => this.#control(i) !== 0));
        if (isActive) cpu.plan(this.#event, (this.#tick + Math.max(1, this.#distance())) * this.#divider);
        else cpu.events.cancel(this.#event);
    }
}
