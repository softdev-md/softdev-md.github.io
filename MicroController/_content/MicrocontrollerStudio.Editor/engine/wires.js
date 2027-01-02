// The bits of the serial interfaces. The emulated chips exchange a byte at once; here its levels are drawn for the analyser, as they are on the wires of a board.

/** Draws the levels of some nets; a net that nobody looks at costs nothing. */
class Pen {
    #lines = new Map();
    constructor(simulation, high) { this.simulation = simulation; this.high = high; }
    /** Whether an analyser looks at one of the nets. */
    isWanted(...nets) { return nets.some(net => net !== null && this.simulation.isProbed(net)); }
    put(net, time, isHigh, volts = isHigh ? this.high : 0) { if (net === null) return; let points = this.#lines.get(net); if (!points) this.#lines.set(net, points = []); points.push(time, volts); }
    end() { this.simulation.draw(this.#lines); }
}

/** Draws a byte of a serial port: a start bit, eight bits from the lowest one and a stop bit. */
export function drawSerial(simulation, net, high, { start, bit, byte }) {
    const pen = new Pen(simulation, high); if (!pen.isWanted(net)) return;
    // Before the first byte the line is at rest, that is high.
    pen.put(net, start - bit, true); pen.put(net, start, false);
    for (let i = 0; i < 8; i++) pen.put(net, start + (i + 1) * bit, byte >> i & 1);
    pen.put(net, start + 9 * bit, true); pen.end();
}

/** The volts of the two wires of a CAN at rest and with a dominant bit. */
const CAN = { high: [3, 2.3], low: [1, 2.3] };

/**
 * Draws a frame of a CAN: the bits of its sender, what everybody hears, and the two wires.
 * @param place { high, low, sends, hears } The nets of the sender. @param others The same for the other nodes; those with `answers` pull the bit `ack` down.
 */
export function drawCan(simulation, place, others, { start, bit, bits, ack, isBroken }) {
    const nets = [place, ...others].flatMap(({ high, low, sends, hears }) => [high, low, sends, hears]), pen = new Pen(simulation, 3.3); if (!pen.isWanted(...nets)) return;
    // Six equal bits tell everybody about an error.
    const all = isBroken ? [...bits, 0, 0, 0, 0, 0, 0, 1] : bits, draw = (net, levelOf, volts) => { if (net === null || !pen.isWanted(net)) return; let last = null; for (let i = 0; i < all.length; i++) { const level = levelOf(i); if (level !== last) pen.put(net, start + i * bit, level, volts?.[level]); last = level; } pen.put(net, start + all.length * bit, 1, volts?.[1]); };
    const heard = i => i === ack ? 0 : all[i], drawn = new Set(), once = (net, ...rest) => { if (!drawn.has(net)) { drawn.add(net); draw(net, ...rest); } };
    once(place.sends, i => all[i]); once(place.high, heard, CAN.high); once(place.low, heard, CAN.low); once(place.hears, heard);
    for (const other of others) { once(other.hears, heard); once(other.sends, i => i === ack && other.answers ? 0 : 1); } pen.end();
}

/** Draws the level that the clock of the SPI has between the bytes. */
export function drawIdle(simulation, clock, high, time, shape) { const pen = new Pen(simulation, high); if (!pen.isWanted(clock)) return; pen.put(clock, time, shape & 2); pen.end(); }

/**
 * Draws bytes on the SPI.
 * @param nets { clock, data, answer }; null for a wire that is not there.
 * @param wave { start, bit, shape } The shape is 1 for CPHA, 2 for CPOL and 4 when the lowest bit goes first.
 */
export function drawSpi(simulation, { clock, data, answer }, high, { start, bit, shape }, sent, received) {
    const pen = new Pen(simulation, high); if (!pen.isWanted(clock, data, answer)) return;
    const isLate = shape & 1, idle = shape >> 1 & 1, place = shape & 4 ? i => i : i => 7 - i, count = Math.max(sent.length, received.length);
    for (let n = 0; n < count; n++) for (let i = 0; i < 8; i++) {
        const at = start + (n * 8 + i) * bit, shift = place(i);
        pen.put(clock, at, isLate ? !idle : idle);
        pen.put(data, at + bit * .1, (sent[n] ?? 0xff) >> shift & 1); pen.put(answer, at + bit * .1, (received[n] ?? 0xff) >> shift & 1);
        pen.put(clock, at + bit / 2, isLate ? idle : !idle);
    }
    pen.put(clock, start + count * 8 * bit, idle); pen.end();
}

/** The two wires of the I²C. A step never begins before the end of the last one, so a small error of the time does not mix them. */
export class WireLines {
    #until = 0;
    constructor(simulation, data, clock, high) { Object.assign(this, { simulation, data, clock, high }); }

    /** @param step { kind, start, bit, byte, ack } The kind is 'start', 'byte' or 'stop'. */
    draw({ kind, start, bit, byte = 0, ack = false }) {
        const { simulation, data, clock } = this, pen = new Pen(simulation, this.high), at = Math.max(start, this.#until);
        this.#until = at + bit * (kind === 'byte' ? 9 : 1);
        if (!pen.isWanted(data, clock)) return;
        if (kind === 'start') { pen.put(data, at + bit * .1, true); pen.put(clock, at + bit * .3, true); pen.put(data, at + bit * .6, false); pen.put(clock, at + bit * .9, false); }
        else if (kind === 'stop') { pen.put(data, at + bit * .1, false); pen.put(clock, at + bit * .4, true); pen.put(data, at + bit * .8, true); }
        else for (let i = 0; i < 9; i++) { const from = at + i * bit; pen.put(data, from + bit * .1, i < 8 ? byte >> 7 - i & 1 : !ack); pen.put(clock, from + bit * .4, true); pen.put(clock, from + bit * .9, false); }
        pen.end();
    }
}
