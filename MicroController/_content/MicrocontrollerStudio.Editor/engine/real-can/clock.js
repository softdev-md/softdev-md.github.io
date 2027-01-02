/** The clock of an adapter that begins again and again: its stamps become one time without turns. The time of the computer, which is late and shaky, says only how many turns there were. */
export class Clock {
    #offset = null;
    /** @param period After how many milliseconds the stamps begin again */
    constructor(period) { this.period = period; }
    /** @param stamp The stamp in milliseconds @param arrival When the frame came to the computer, in milliseconds */
    at(stamp, arrival) { this.#offset ??= arrival - stamp; return stamp + this.#offset + Math.round((arrival - this.#offset - stamp) / this.period) * this.period; }
}
