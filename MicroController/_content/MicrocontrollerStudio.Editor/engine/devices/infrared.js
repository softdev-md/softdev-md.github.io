// A remote control and the receivers that hear it: the protocol of NEC, thirty-two bits after a long burst.
const US = 1e3, MS = 1e6, UNIT = 562.5 * US, ADDRESS = 0;

/** The commands of the small remote with arrows, by the places of its keys: up, left, OK, right, down, 1 to 9, *, 0, #. */
export const COMMANDS = [0x18, 0x08, 0x1c, 0x5a, 0x52, 0x45, 0x46, 0x47, 0x44, 0x40, 0x43, 0x07, 0x15, 0x09, 0x16, 0x19, 0x0d];

export class InfraredRemote {
    #key = -1; #free = 0; #turn = 0;
    constructor(io) { this.io = io; }

    input(name, value) {
        const key = name.startsWith('key:') ? +name.slice(4) : -1; if (!(key in COMMANDS)) return;
        if (!value) { if (key === this.#key) this.#key = -1; return; }
        this.#key = key; const turn = ++this.#turn, { io } = this, wait = Math.max(0, this.#free - io.now);
        // A key pressed for a moment still sends its whole message; a held one says every 110 ms that it is still held.
        this.#free = io.now + wait + 110 * MS;
        io.after(wait, () => { this.#send(COMMANDS[key]); const again = () => { if (turn !== this.#turn || this.#key !== key) return; this.#free = io.now + 110 * MS; this.#burst(16, 0); this.#burst(1, 20); io.after(110 * MS, again); }; io.after(110 * MS, again); });
    }

    #send(command) {
        this.#burst(16, 0); let at = 24;
        for (const byte of [ADDRESS, ADDRESS ^ 0xff, command, command ^ 0xff]) for (let bit = 0; bit < 8; bit++) { this.#burst(1, at); at += byte >> bit & 1 ? 4 : 2; }
        this.#burst(1, at);
    }

    /** Light for some units of time, after others. */
    #burst(units, after) { this.io.after(after * UNIT, () => this.#shine(true)); this.io.after((after + units) * UNIT, () => this.#shine(false)); }
    #shine(isOn) { this.isShining = isOn; for (const { device } of this.io.simulation.items) device.hearLight?.(isOn); }
    frame() { return { pressed: this.#key < 0 ? [] : [this.#key], isSending: this.io.now < this.#free }; }
}

/** The receiver gives a low level while it sees a light of 38 kHz. */
export class InfraredReceiver {
    #heard = -Infinity;
    constructor(io) { this.io = io; this.power = io.power('VCC', 'GND', 2.5, 5.5); this.output = io.output('OUT', 'VCC', 'GND'); io.watch('VCC', () => this.start()); }
    start() { this.output.set(this.power.isOn ? true : null); }
    hearLight(isOn) { if (!this.power.isOn) return; if (isOn) this.#heard = this.io.now; this.output.set(!isOn); }
    frame() { return { isActive: this.io.now - this.#heard < 60 * MS }; }
}
