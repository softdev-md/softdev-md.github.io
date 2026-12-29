// A web server on the network of the boards. It stands beside the circuit and has no pins.
import { Site } from '../internet/server.js';
import { filesOf } from './files.js';

const BLINK = 150e6;

/** Gives its files over HTTP under the name that the person has chosen. */
export class WebServer {
    #asked = -Infinity; #count = 0;

    constructor(io) {
        const site = this.site = new Site(filesOf(io.firmware)); this.io = io;
        io.simulation.internet.add(io.properties.host, { handle: request => { this.#asked = io.now; this.#count++; return site.handle(request); } });
    }

    /** The files as they are now, with those that the sketches have sent. */
    get files() { return this.site.files; }

    frame() { return { isAsked: this.io.now - this.#asked < BLINK, count: this.#count }; }
}
