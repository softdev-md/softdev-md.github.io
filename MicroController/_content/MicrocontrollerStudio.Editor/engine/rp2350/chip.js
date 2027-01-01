// An RP2350 as a processor of the engine: its module has the functions of that of the ESP32, and its cores are those of ARM.
import { Esp32, piecesOf } from '../esp32/chip.js';

/** The chip waits for a program from the computer: the button BOOTSEL was down at the start. */
export const WAITING = 5;

const STACK = 13, RETURN = 14, CORE = 16;

export class Rp2350 extends Esp32 {
    #isPressed = false;

    constructor(chip, ...rest) { super(chip, ...rest); this.keepsStack = true; }

    /** @param image The flash memory from its beginning. */
    load(image) { this.begin(image); }

    /** The button BOOTSEL. A program may look at it; at the start it stops the chip. */
    press(isPressed) { this.#isPressed = isPressed; this.tell('studio_button', isPressed ? 1 : 0); }
    resume(now) { super.resume(now); if (this.#isPressed) this.fault = { reason: 'halted', code: WAITING }; }

    get stackNumber() { return STACK; }

    /**
     * Goes from the function where the core stands to its callers, see `Atmega328p.callers`: the compiler tells how far the frame of a function is from its stack pointer, and what it
     * keeps there, see `SketchData.Calls`. An interrupt puts eight registers on the stack and gives its handler a return address that is no address, "ARMv8-M Architecture Reference Manual", B3.18.
     */
    *callers(isStart, calls = []) {
        const pieceAt = piecesOf(calls), word = place => { const bytes = this.peek(place, 4); return bytes && new DataView(bytes.buffer).getUint32(0, true); }, isSign = value => value >>> 24 === 255;
        let { address, stack } = this.halt, homes = Array.from({ length: 96 }, (_, number) => number < CORE || number > 63 ? { number } : null);
        const valueIn = (from, below, number) => { const home = from[number]; return number === STACK ? below : !home ? null : home.number === undefined ? word(home.address) : this.register(home.number); };
        for (let isLive = false; ;) {
            // What an interrupt has stopped may be a function that calls nothing and has no frame: the table does not tell about it, and the way back is still in its register.
            const at = isStart ? undefined : pieceAt(address), known = homes, below = stack; let top, back; homes = [...homes];
            if (at === undefined && !isStart && !isLive) {
                // Between the handlers that share an interrupt there are instructions without a frame, irq_handler_chain.S of the Pico SDK: they keep r0 and the way back on the stack.
                back = word(stack + 4); if (!isSign(back)) return; top = stack + 8;
            } else {
                const [register, offset, count] = at === undefined ? [STACK, 0, 0] : calls.slice(at + 2, at + 5);
                top = valueIn(known, below, register) + offset; if (!(top >= stack)) return;
                for (let i = 0; i < count; i++) homes[calls[at + 5 + i * 2]] = { address: top + calls[at + 6 + i * 2] };
                back = valueIn(homes, top, RETURN); if (!back || top === stack && (back & ~1) - 1 === address) return;
            }
            const isInterrupted = isSign(back);
            if (isInterrupted) {
                // The stack of a task of an operating system is another one.
                if (back & 4) return; const frame = top, hasNumbers = (back & 16) === 0;
                [0, 1, 2, 3, 12, RETURN].forEach((number, i) => { homes[number] = { address: frame + i * 4 }; }); back = word(frame + 24); if (back === null) return;
                // The chip leaves a place for s0 to s15, but fills it only when the handler needs them, so nobody knows here where they are.
                if (hasNumbers) homes.fill(null, 64, 80); top = frame + (hasNumbers ? 104 : 32) + (word(frame + 28) >>> 9 & 1) * 4;
            }
            const own = homes, sp = top; isLive = isInterrupted; [address, stack, isStart] = [isInterrupted ? back : (back & ~1) - 1, top, false];
            yield { address, isInterrupted, registers: { registerSize: 4, register: number => valueIn(own, sp, number), setRegister: (number, value) => { const home = own[number]; return number !== STACK && !!home && (home.number === undefined ? this.poke(home.address, Uint8Array.from({ length: 4 }, (_, i) => value >>> i * 8)) : this.setRegister(number, value)); }, peek: (from, length) => this.peek(from, length) } };
        }
    }
}
