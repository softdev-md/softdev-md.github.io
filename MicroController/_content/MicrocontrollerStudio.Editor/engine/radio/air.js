// The air of Bluetooth: it carries the packets between its stations, which are the controllers of the boards and the phone of the person.
// A station has:
//   address, name        who it is; the address is a text such as '24:6F:28:00:11:24'
//   advert               what it says about itself in BLE, { type, address, isRandom, data, response }, or null
//   heard(advert)        it hears what others say while `isListening`
//   card                 what it tells to a search of classic Bluetooth, { group, eir }, or null; `isCallable` says whether it can be called
//   called(link)         somebody calls it over classic Bluetooth; `air.accept` or `air.refuse` has to follow
//   joined(link)         a link is there, ended(link, reason) it is gone, missed(address, reason) there was no answer
//   take(link, isStart, bytes)   a packet has come; `isStart` is the beginning of a message of L2CAP
export const Reason = Object.freeze({ noKey: 0x06, pageTimeout: 0x04, timeout: 0x08, refused: 0x0d, byPeer: 0x13, bySelf: 0x16 });

const MS = 1e6, ADVERT = 100 * MS, FLIGHT = 4 * MS, CALL = 40 * MS, NO_ANSWER = 5120 * MS;

export const bytesOf = address => address.split(':').map(part => parseInt(part, 16)).reverse();
/** @param bytes Six bytes, the last one is the first in the text. */
export const addressOf = bytes => [...bytes].reverse().map(byte => byte.toString(16).padStart(2, '0').toUpperCase()).join(':');

/** A connection of two stations. The first one has asked for it. */
export class Link {
    isOpen = true; isSafe = false;
    constructor(isClassic, first, second) { Object.assign(this, { isClassic, first, second }); }
    other(station) { return station === this.first ? this.second : this.first; }
}

export class Air {
    #stations = new Set(); #isTicking = false;

    /** @param after Calls a function when this many nanoseconds have passed in the circuit. */
    constructor(after) { this.after = after; }

    get stations() { return [...this.#stations]; }
    add(station) { this.#stations.add(station); }

    /** Somebody has begun to speak or to listen. */
    wake() { if (!this.#isTicking) { this.#isTicking = true; this.after(ADVERT / 4, () => this.#tick()); } }

    #tick() {
        const listeners = this.stations.filter(station => station.isListening);
        if (!listeners.length) { this.#isTicking = false; return; }
        for (const { advert } of this.stations) if (advert) for (const listener of listeners) if (listener.advert !== advert) listener.heard(advert);
        this.after(ADVERT, () => this.#tick());
    }

    /** Joins a station that advertises itself in BLE, as soon as it does so. @param wish { address, isOver }, `isOver` ends the waiting. */
    join(from, wish) {
        this.after(CALL, () => {
            if (wish.isOver) return;
            const to = this.stations.find(station => station !== from && station.advert?.address === wish.address && station.advert.type === 0);
            if (!to) { this.join(from, wish); return; }
            wish.isOver = true;
            const link = new Link(false, from, to); from.joined(link); to.joined(link);
        });
    }

    /** Calls a station over classic Bluetooth. */
    call(from, address) {
        const to = this.stations.find(station => station !== from && station.address === address && station.isCallable);
        if (!to) { this.after(NO_ANSWER, () => from.missed(address, Reason.pageTimeout)); return; }
        this.after(CALL, () => to.called(new Link(true, from, to)));
    }
    accept(link) { this.after(FLIGHT, () => { link.first.joined(link); link.second.joined(link); }); }
    refuse(link, reason) { this.after(FLIGHT, () => link.first.missed(link.second.address, reason)); }

    /** Carries a packet to the other end; `done` is called when it is there. */
    carry(link, from, isStart, bytes, done) { this.after(FLIGHT, () => { if (link.isOpen) { done?.(); link.other(from).take(link, isStart, bytes); } }); }

    end(link, from, reason = Reason.byPeer) { if (!link.isOpen) return; link.isOpen = false; link.other(from).ended(link, reason); }
}
