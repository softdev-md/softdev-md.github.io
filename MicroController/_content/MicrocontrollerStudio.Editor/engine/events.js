// A small queue of things that happen at a moment. A processor counts moments in cycles, a circuit in nanoseconds.
export class EventQueue {
    #items = [];

    /** The nearest moment; Infinity when nothing is planned. */
    next = Infinity;

    /** Plans a call. The returned event can be moved with `move` or taken away with `cancel`. */
    add(at, run) { return this.move({ at, run }, at); }

    /** Plans an event again at another moment. */
    move(event, at) {
        const items = this.#items, known = items.indexOf(event);
        if (known >= 0) items.splice(known, 1);
        event.at = at;
        let place = items.length;
        while (place > 0 && items[place - 1].at > at) place--;
        items.splice(place, 0, event);
        this.next = items[0].at;
        return event;
    }

    cancel(event) {
        const place = event ? this.#items.indexOf(event) : -1;
        if (place >= 0) { this.#items.splice(place, 1); this.next = this.#items[0]?.at ?? Infinity; }
    }

    /** Runs everything planned up to a moment, in order. */
    run(now) {
        while (this.next <= now) {
            const event = this.#items.shift();
            this.next = this.#items[0]?.at ?? Infinity;
            event.run(event.at);
        }
    }

    clear() { this.#items.length = 0; this.next = Infinity; }
}
