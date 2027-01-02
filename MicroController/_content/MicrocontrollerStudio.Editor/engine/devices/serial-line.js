// A serial port of a device: bytes on a wire, bit by bit, as the boards send and read them.

/** Tells when a wire goes over a voltage; the moments are exact. */
export function watchOver(io, pin, ground, level, callback) {
    let isHigh = false; io.cross([pin, ground], (volts, base) => volts - base - level);
    io.watch(pin, () => { const next = io.volts(pin) - io.volts(ground) > level; if (next !== isHigh) callback(isHigh = next); });
}

/**
 * Reads the bits of a byte from the changes of its wire, each in its middle.
 * @param edges [moment, isHigh, …] after the falling edge that has begun the byte. @returns The byte; null when it has no stop bit.
 */
export function byteOf(edges, start, bit) {
    let value = 0, at = 0, isHigh = false;
    for (let i = 0; i < 9; i++) { while (at < edges.length && edges[at] <= start + bit * (i + 1.5)) { isHigh = edges[at + 1]; at += 2; } if (isHigh) value |= 1 << i; }
    return isHigh ? value & 255 : null;
}

export class SerialLine {
    #byte = null; #until = 0; #isSending = false;

    /**
     * @param options { listens, speaks, ground, baud, level, output }: the pins, the speed, the voltage between low and high, and the output that sends. The line listens when `onByte` is given; with `isDuplex` also while it speaks, as it has a wire for each way.
     */
    constructor(io, { listens = null, ground = 'GND', baud = 115200, level = 1.6, output = null, isDuplex = false }, onByte = null) {
        Object.assign(this, { io, listens, ground, baud, level, output, onByte });
        if (onByte) watchOver(io, listens, ground, level, isHigh => { if (this.#byte) this.#byte.push(io.now, isHigh); else if (!isHigh && (isDuplex || !this.#isSending)) this.#take(); });
    }

    get bit() { return 1e9 / this.baud; }
    /** Whether bytes of this device are on the wire now. */
    get isSending() { return this.#isSending; }

    #take() {
        const { io, bit } = this, start = io.now, edges = this.#byte = [];
        io.after(bit * 9.5, () => { this.#byte = null; const byte = byteOf(edges, start, bit); if (byte !== null) this.onByte(byte); });
    }

    /** Sends bytes one after another. With `isShared` the wire is let go after the last one. */
    send(bytes, { delay = 0, isShared = false } = {}) {
        const { io, bit, output } = this, start = Math.max(io.now + delay, this.#until); this.#until = start + bytes.length * 10 * bit; this.#isSending = true;
        const put = (at, level) => io.after(at - io.now, () => output.set(level)); let last = null;
        bytes.forEach((byte, n) => { for (let i = 0; i < 10; i++) { const level = i === 0 ? false : i === 9 ? true : (byte >> i - 1 & 1) === 1; if (level !== last) put(start + (n * 10 + i) * bit, level); last = level; } });
        const end = this.#until; io.after(end - io.now, () => { if (this.#until !== end) return; if (isShared) output.set(null); this.#isSending = false; });
    }
}
