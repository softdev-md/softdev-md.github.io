// Screens and addressed lights.

/** The common part of devices on the I2C bus: the pull-ups of the module and the address. */
export class BusDevice {
    constructor(io, vcc = 'VCC', ground = 'GND', least = 3) {
        this.io = io; this.power = io.power(vcc, ground, least);
        for (const pin of ['SDA', 'SCL']) io.resistor(pin, vcc, 10000);
        io.onBus(this);
    }
    get address() { return Number(this.io.properties.address); }
    get isReady() { return this.power.isOn; }
    begin() { }
    write() { return true; }
    read() { return 0xff; }
    end() { }
}

/** How many bytes follow a command of the SSD1306. */
const ARGUMENTS = { 0x20: 1, 0x21: 2, 0x22: 2, 0x26: 6, 0x27: 6, 0x29: 5, 0x2a: 5, 0x81: 1, 0x8d: 1, 0xa3: 2, 0xa8: 1, 0xd3: 1, 0xd5: 1, 0xd9: 1, 0xda: 1, 0xdb: 1 };

/** The SSD1306 controller of a 128×64 OLED screen. */
export class Oled extends BusDevice {
    constructor(io) { super(io); this.#reset(); }

    #reset() {
        this.memory = new Uint8Array(1024); this.command = []; this.mode = 2; this.columns = [0, 127]; this.pages = [0, 7]; this.column = this.page = 0;
        this.contrast = 127; this.isOn = this.isPumped = this.isInverted = this.isFull = this.isRemapped = this.isFlipped = false; this.line = this.offset = 0; this.wasPowered = true;
    }

    begin() { this.isControl = true; if (!this.wasPowered) this.#reset(); }

    write(byte) {
        if (this.isControl) { this.isControl = false; this.isData = (byte & 64) !== 0; this.isSingle = (byte & 128) !== 0; return true; }
        if (this.isData) this.#store(byte); else this.#take(byte);
        if (this.isSingle) this.isControl = true;
        return true;
    }

    read() { return this.isOn ? 0 : 64; }

    #store(byte) {
        this.memory[this.page * 128 + this.column] = byte;
        const [left, right] = this.columns, [top, bottom] = this.pages;
        const nextColumn = () => { if (this.column === right) { this.column = left; return true; } this.column = this.column + 1 & 127; return false; };
        const nextPage = () => { if (this.page === bottom) { this.page = top; return true; } this.page = this.page + 1 & 7; return false; };
        if (this.mode === 2) this.column = this.column + 1 & 127;
        else if (this.mode === 0) { if (nextColumn()) nextPage(); }
        else if (nextPage()) nextColumn();
    }

    #take(byte) {
        this.command.push(byte);
        const [code, first, second] = this.command;
        if (this.command.length <= (ARGUMENTS[code] ?? 0)) return;
        this.command = [];
        if (code < 0x10) this.column = this.column & 0x70 | code;
        else if (code < 0x20) this.column = this.column & 15 | (code & 7) << 4;
        else if (code === 0x20) this.mode = Math.min(2, first & 3);
        else if (code === 0x21) { this.columns = [first & 127, second & 127]; this.column = first & 127; }
        else if (code === 0x22) { this.pages = [first & 7, second & 7]; this.page = first & 7; }
        else if (code >= 0x40 && code < 0x80) this.line = code & 63;
        else if (code === 0x81) this.contrast = first;
        else if (code === 0x8d) this.isPumped = (first & 4) !== 0;
        else if (code === 0xa0 || code === 0xa1) this.isRemapped = code === 0xa1;
        else if (code === 0xa4 || code === 0xa5) this.isFull = code === 0xa5;
        else if (code === 0xa6 || code === 0xa7) this.isInverted = code === 0xa7;
        else if (code === 0xae || code === 0xaf) this.isOn = code === 0xaf;
        else if (code >= 0xb0 && code < 0xb8) this.page = code & 7;
        else if (code === 0xc0 || code === 0xc8) this.isFlipped = code === 0xc8;
        else if (code === 0xd3) this.offset = first & 63;
    }

    /** The picture as it is seen: 128×64 bits, eight to a byte from the left. */
    frame() {
        this.wasPowered = this.power.isOn;
        if (!this.power.isOn || !this.isOn || !this.isPumped) return { pixels: null, contrast: 0 };
        const pixels = new Uint8Array(1024);
        for (let y = 0; y < 64; y++) for (let x = 0; x < 128; x++) {
            const row = (this.isFlipped ? y : 63 - y) + this.line + this.offset & 63, column = this.isRemapped ? x : 127 - x;
            if (this.isFull || ((this.memory[(row >> 3) * 128 + column] >> (row & 7) & 1) === 1) !== this.isInverted) pixels[y * 16 + (x >> 3)] |= 128 >> (x & 7);
        }
        return { pixels, contrast: this.contrast / 255 };
    }
}

/** The HD44780 text screen with 16×2 letters behind a PCF8574 expander. */
export class Lcd extends BusDevice {
    constructor(io) { super(io, 'VCC', 'GND', 4.2); this.#reset(); }

    #reset() { this.lines = new Uint8Array(80).fill(32); this.glyphs = new Uint8Array(64); this.at = 0; this.isGlyph = false; this.step = 1; this.isMoving = false; this.shift = 0; this.isOn = this.hasCursor = this.isBlinking = false; this.isLit = false; this.is4 = false; this.high = null; this.port = 0xff; this.wasPowered = true; }

    begin() { if (!this.wasPowered) this.#reset(); }

    write(byte) {
        const before = this.port; this.port = byte; this.isLit = (byte & 8) !== 0;
        // The screen takes the four bits when E falls.
        if ((before & 4) && !(byte & 4) && !(before & 2)) this.#nibble(before >> 4, (before & 1) === 1);
        return true;
    }

    read() { return this.port; }

    #nibble(value, isData) {
        if (!this.is4) { this.#run(value << 4, isData); this.high = null; return; }
        if (this.high === null) { this.high = value; return; }
        const byte = this.high << 4 | value; this.high = null; this.#run(byte, isData);
    }

    get #place() { const line = this.at >= 64 ? 1 : 0; return line * 40 + (this.at & 63) % 40; }

    #advance(step) {
        if (this.isGlyph) { this.at = this.at + step & 63; return; }
        const place = (this.#place + step + 80) % 80; this.at = place >= 40 ? 64 + place - 40 : place;
    }

    #run(byte, isData) {
        if (isData) { if (this.isGlyph) this.glyphs[this.at & 63] = byte & 31; else this.lines[this.#place] = byte; this.#advance(this.step); if (this.isMoving && !this.isGlyph) this.shift += this.step; }
        else if (byte & 128) { this.isGlyph = false; this.at = byte & 127; }
        else if (byte & 64) { this.isGlyph = true; this.at = byte & 63; }
        else if (byte & 32) { this.is4 = !(byte & 16); this.high = null; }
        else if (byte & 16) { const step = byte & 4 ? 1 : -1; if (byte & 8) this.shift -= step; else this.#advance(step); }
        else if (byte & 8) { this.isOn = (byte & 4) !== 0; this.hasCursor = (byte & 2) !== 0; this.isBlinking = (byte & 1) !== 0; }
        else if (byte & 4) { this.step = byte & 2 ? 1 : -1; this.isMoving = (byte & 1) !== 0; }
        else if (byte & 3) { if (byte & 1) { this.lines.fill(32); this.step = 1; } this.isGlyph = false; this.at = 0; this.shift = 0; }
    }

    frame() {
        const { isOn } = this.power; this.wasPowered = isOn;
        if (!isOn) return { text: null, isLit: false };
        const seen = line => Array.from({ length: 16 }, (_, x) => this.lines[line * 40 + ((x + this.shift) % 40 + 40) % 40]), column = this.isGlyph ? -1 : ((this.#place % 40 - this.shift) % 40 + 40) % 40;
        return { text: this.isOn ? [seen(0), seen(1)] : null, glyphs: [...this.glyphs], isLit: this.isLit, cursor: this.isOn && (this.hasCursor || this.isBlinking) && column < 16 ? { line: this.#place >= 40 ? 1 : 0, column, isBlinking: this.isBlinking } : null };
    }
}

const RESET_TIME = 50e3, ONE = 580;

/** WS2812B lights in a chain: a strip, a ring or a matrix. */
export class NeoPixel {
    #count; #bits = 0; #value = 0; #index = 0; #rise = 0; #fall = 0; #isHigh = false;
    constructor(io) {
        const { count = 8, columns, rows } = io.properties; this.#count = columns ? Math.min(256, columns * rows) : Number(count);
        this.io = io; this.power = io.power('VCC', 'GND', 3.5); this.output = io.output('DOUT', 'VCC', 'GND');
        this.next = new Array(this.#count).fill(0); this.shown = [...this.next]; this.order = 0;
        io.watchLevel('DIN', 'VCC', 'GND', isHigh => this.#change(isHigh));
        this.output.set(false);
    }

    #change(isHigh) {
        const { now } = this.io;
        if (isHigh === this.#isHigh) return;
        this.#isHigh = isHigh;
        if (!this.power.isOn) return;
        if (isHigh) { if (now - this.#fall > RESET_TIME) this.#latch(); this.#rise = now; if (this.#index >= this.#count) this.output.set(true); return; }
        this.#fall = now;
        if (this.#index >= this.#count) { this.output.set(false); return; }
        this.#value = this.#value << 1 | (now - this.#rise > ONE ? 1 : 0);
        if (++this.#bits < 24) return;
        // The order of the bits is green, red, blue.
        const value = this.#value & 0xffffff;
        this.next[this.#index++] = (value >> 8 & 255) << 16 | (value >> 16) << 8 | value & 255;
        this.#bits = this.#value = 0;
    }

    #latch() { if (this.#index) this.shown = [...this.next]; this.#bits = this.#value = this.#index = 0; }

    frame() {
        if (!this.power.isOn) { this.next.fill(0); this.shown.fill(0); }
        else if (!this.#isHigh && this.io.now - this.#fall > RESET_TIME) this.#latch();
        return { colors: [...this.shown] };
    }
}

/** The TM1637 with four digits: two wires, but not the I2C, because there are no addresses and the lowest bit goes first. */
export class FourDigits {
    #isClock = true; #isData = true; #bits = null; #value = 0; #isFirst = false; #isHolding = false; #place = 0; #isFixed = false; #mode = null;
    constructor(io) {
        this.io = io; this.power = io.power('VCC', 'GND', 3); for (const pin of ['CLK', 'DIO']) io.resistor(pin, 'VCC', 10000); this.wire = io.output('DIO', 'VCC', 'GND'); this.memory = new Uint8Array(6); this.level = 0; this.isOn = false;
        io.watchLevel('CLK', 'VCC', 'GND', isHigh => this.#clock(isHigh), .5); io.watchLevel('DIO', 'VCC', 'GND', isHigh => this.#data(isHigh), .5);
    }
    #data(isHigh) {
        const was = this.#isData; this.#isData = isHigh; if (this.#isHolding || was === isHigh || !this.#isClock || !this.power.isOn) return;
        if (!isHigh) { this.#bits = 0; this.#value = 0; this.#isFirst = true; } else this.#bits = null;
    }
    #clock(isHigh) {
        this.#isClock = isHigh; if (this.#bits === null || !this.power.isOn) return;
        if (isHigh) { if (this.#bits < 8) this.#value |= (this.#isData ? 1 : 0) << this.#bits; this.#bits++; return; }
        // After eight bits the chip pulls the data wire down for one clock.
        if (this.#bits === 8) { this.#isHolding = true; this.wire.set(false); this.#take(this.#value); }
        else if (this.#bits === 9) { this.wire.set(null); this.#isHolding = false; this.#bits = 0; this.#value = 0; }
    }
    #take(byte) {
        if (!this.#isFirst) { if (this.#mode === 'data') { if (this.#place < 6) this.memory[this.#place] = byte; if (!this.#isFixed) this.#place++; } return; }
        this.#isFirst = false; const kind = byte >> 6; this.#mode = null;
        if (kind === 1) this.#isFixed = (byte & 4) !== 0; else if (kind === 3) { this.#place = byte & 7; this.#mode = 'data'; } else if (kind === 2) { this.isOn = (byte & 8) !== 0; this.level = byte & 7; }
    }
    frame() { const isOn = this.power.isOn && this.isOn; if (!this.power.isOn) { this.memory.fill(0); this.isOn = false; } return { digits: isOn ? [...this.memory.slice(0, 4)] : [0, 0, 0, 0], light: isOn ? [.35, .5, .62, .72, .8, .87, .94, 1][this.level] : 0 }; }
}
