// The way of the page to the simulation: a worker, or the same loop on the page when the worker does not start.
import { Loop } from './loop.js';

const PATIENCE = 4000;

export class Runner {
    #worker = null; #loop = null; #waiting = []; #timer; #receive;

    /** @param receive Takes the messages of the simulation. */
    constructor(receive) {
        this.#receive = receive;
        try {
            this.#worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
            this.#worker.onmessage = ({ data }) => { if (data.type === 'ready') this.#open(message => this.#worker.postMessage(message)); else this.#receive(data); };
            this.#worker.onerror = event => { event.preventDefault?.(); if (!this.post) this.#useLoop(); else this.#receive({ type: 'failed', message: event.message }); };
            this.#timer = setTimeout(() => { if (!this.post) this.#useLoop(); }, PATIENCE);
        } catch { this.#useLoop(); }
    }

    /** 'worker', 'page', or null while it starts. */
    get place() { return this.#loop ? 'page' : this.post ? 'worker' : null; }

    #open(post) { clearTimeout(this.#timer); this.post = post; for (const message of this.#waiting.splice(0)) post(message); }
    #useLoop() { this.#worker?.terminate(); this.#worker = null; this.#loop = new Loop(message => this.#receive(message)); this.#open(message => this.#loop.handle(message)); }

    send(type, data = {}) { const message = { type, ...data }; if (this.post) this.post(message); else this.#waiting.push(message); }

    dispose() { clearTimeout(this.#timer); this.#worker?.terminate(); this.#loop?.unload(); }
}
