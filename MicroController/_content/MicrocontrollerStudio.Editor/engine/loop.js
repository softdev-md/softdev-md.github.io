// Runs a circuit in the pace of the real time. It works in a worker, or on the page where a web view has no workers.
import { emulatorsOf } from './devices/index.js';
import { Debugger } from './debugger.js';
import { INSTRUCTION } from './esp32/chip.js';
import { isReady, prepare } from './esp32/module.js';
import { Simulation } from './simulation.js';
import * as walking from './walker/walker.js';

const MS = 1e6, US = 1e3, TURN = 4, BUDGET = 14, FRAME = 15;
/** The share of the real time that the work may take, and the shares where the frequency of the processors changes. */
const LOOK = 200, GOOD = 0.62, MUCH = 0.78, LITTLE = 0.45, WINDOW = 120;
/** An instruction takes from 2 cycles, as on the board, to this number: a quarter of the frequency. Below it the shortest pulses of a sketch would grow too long. */
const SLOWEST = 8;

/**
 * An ESP32 does up to 120 million instructions in a second, and not every computer can. When it falls behind, the processor of the board does less, as
 * if its frequency were lower, and the circuit keeps the pace of the real time: a `loop()` that only looks at the clock turns less often, and nothing else changes.
 */
export class Governor {
    #wall = 0; #spent = 0; #asked = 0; #done = 0; cycles = INSTRUCTION;

    /** The share of the frequency of the board that is left. */
    get share() { return INSTRUCTION / this.cycles; }

    /** @returns true when the frequency has to change. All the times are in milliseconds: of the clock on the wall, of the work, and those of the circuit that were wanted and reached. */
    add(wall, spent, asked, done) {
        this.#wall += wall; this.#spent += spent; this.#asked += asked; this.#done += done;
        if (this.#wall < WINDOW || this.#done <= 0) return false;
        const load = this.#spent / this.#wall * Math.max(1, this.#asked / this.#done), before = this.cycles;
        this.#wall = this.#spent = this.#asked = this.#done = 0;
        if (load > MUCH) this.cycles = Math.min(SLOWEST, Math.max(before + 1, Math.round(before * Math.min(2, load / GOOD))));
        else if (load < LITTLE) this.cycles = Math.max(INSTRUCTION, Math.min(before - 1, Math.round(before * load / GOOD)));
        return this.cycles !== before;
    }
}

export class Loop {
    #waiting = null; #simulation = null; #debugger = null; #load = 0; #post; #isPlaying = false; #speed = 1; #last = 0; #shown = 0; #timer = 0; #inspected = null; #detailed = 0; #watched = null; #looked = 0; #pace = { wall: 0, time: 0, value: 0 }; #governor = new Governor(); #isInternetOpen = false; #soon; #run = 0; #until = null;

    /**
     * @param post Takes the messages for the page.
     * @param soon Calls a function as soon as the waiting messages are handled. A thread with no other work gives it, and a late simulation goes on at once: a timer may sleep 16 ms, a half of the time.
     */
    constructor(post, soon = null) { this.#post = post; this.#soon = soon; }

    handle({ type, ...data }) {
        if (this.#waiting) { this.#waiting.push({ type, ...data }); return; }
        try { this[type](data); } catch (error) { this.#fail(error); }
    }

    #fail(error) { this.pause(); this.#post({ type: 'failed', message: error.message, stack: error.stack }); }

    /** The emulator of an ESP32 and the mechanics of a walking robot are downloaded when they are needed for the first time; the messages wait for them. */
    load(message) {
        const chips = emulatorsOf(message.circuit.parts), walks = Boolean(message.circuit.walker);
        if (isReady(chips) && (!walks || walking.isReady())) { this.#begin(message); return; }
        this.unload(); this.#waiting = [];
        Promise.all([prepare(chips), walks && walking.prepare()]).then(() => this.#begin(message)).catch(error => this.#fail(error)).finally(() => { const messages = this.#waiting; this.#waiting = null; for (const item of messages) this.handle(item); });
    }

    #begin({ load, circuit, probes, speed, stops = {} }) { this.unload(); this.#load = load; this.#simulation = new Simulation(circuit); this.#simulation.internet.isOpen = this.#isInternetOpen; this.#governor = new Governor(); this.#simulation.probe(probes); this.#debugger = new Debugger(this.#simulation, circuit.parts); this.#debugger.useStops(stops); this.#speed = speed; this.#pace = { wall: 0, time: 0, value: 0 }; this.#show(); }
    play() { if (this.#isPlaying || !this.#simulation) return; this.#debugger.release(); this.#start(); }
    #start() { this.#isPlaying = true; this.#simulation.halted = null; this.#run++; this.#last = performance.now(); this.#turn(); }
    /**
     * Goes on for some nanoseconds more and stops there. Nobody has to see every moment, so the circuit runs as fast as the computer can;
     * only the real internet has its own time.
     */
    until({ time }) { if (!this.#simulation) return; this.#until = this.#simulation.time + time; if (!this.#isPlaying) this.play(); }
    pause() { this.#until = null; this.#isPlaying = false; clearTimeout(this.#timer); this.#show(); }
    /** Goes forward by some nanoseconds and stops. */
    step({ time }) {
        const simulation = this.#simulation; if (!simulation) return;
        this.#isPlaying = false; clearTimeout(this.#timer); this.#debugger.release(); const end = simulation.time + time;
        do simulation.run(end); while (this.#isPassing());
        if (simulation.halted !== null) this.#halt(); else { this.#exchange(); this.#show(); }
    }
    /** Whether a board has stopped where the condition of the stop is not true, so the circuit goes on. */
    #isPassing() { const simulation = this.#simulation; if (simulation.halted === null || this.#debugger.isWanted(simulation.halted)) return false; simulation.halted = null; return true; }

    /** The places where the user wants the sketches to stop. */
    stops({ stops }) { this.#debugger?.useStops(stops); }
    /** Goes to another line of the sketch of a board. */
    line({ part, way }) { if (this.#isPlaying || !this.#simulation) return; if (this.#debugger.step(part, way)) this.#start(); else this.#post({ type: 'halted', load: this.#load, place: null }); }
    #halt() { this.#until = null; const { halted } = this.#simulation, place = this.#debugger.find(halted); this.#isPlaying = false; clearTimeout(this.#timer); this.#exchange(); this.#show(); this.#post({ type: 'halted', load: this.#load, place }); }
    unload() { this.pause(); this.#simulation?.dispose(); this.#simulation = null; }
    speed({ value }) { this.#speed = value; }
    input({ part, name, value }) { this.#simulation?.input(part, name, value); }
    change({ part, name, value }) { this.#simulation?.change(part, name, value); if (!this.#isPlaying) this.#show(); }
    send({ part, bytes }) { this.#simulation?.send(part, bytes); }
    connect({ part, line, port, isOwn }) { if (this.#simulation) { this.#simulation.connect(part, line, port, isOwn); this.#exchange(); } else this.#post({ type: 'line', line, bytes: null }); }
    transmit({ line, bytes }) { this.#simulation?.transmit(line, bytes); this.#exchange(); }
    hangUp({ line }) { this.#simulation?.hangUp(line); this.#exchange(); }
    #exchange() { for (const [line, bytes] of this.#simulation?.exchange() ?? []) this.#post({ type: 'line', line, bytes }); }
    /** Whether the boards may reach the real internet. */
    internet({ isOpen }) { this.#isInternetOpen = isOpen; if (this.#simulation) this.#simulation.internet.isOpen = isOpen; }
    /** The person sends a message through the broker. */
    publish({ topic, text, isRetained }) { this.#simulation?.internet.broker.publish({ topic, payload: new TextEncoder().encode(text), isRetained }); if (!this.#isPlaying) this.#show(); }
    /** The person does something with the phone: connect, disconnect, read, listen, write or say. */
    phone({ action, values }) { this.#simulation?.phone[action](...values); if (!this.#isPlaying) this.#show(); }
    /** The field has changed; the robot stays where it is. */
    field({ field }) { this.#simulation?.useField(field); if (!this.#isPlaying) this.#show(); }
    /** A hand moves the robot, or a thing on the field. */
    robot({ pose, thing = null }) { if (thing === null) this.#simulation?.placeRobot(pose); else this.#simulation?.placeThing(thing, pose); if (!this.#isPlaying) this.#show(); }
    /** A hand puts the walking robot on its feet or pushes it. */
    walker({ action, way }) { this.#simulation?.moveWalker(action, way); if (!this.#isPlaying) this.#show(); }
    probe({ pins }) { this.#simulation?.probe(pins); }
    /** The page asks for the files of a memory card. */
    /** Frames that an adapter has just heard on the bus of a real machine. */
    hear({ frames }) { for (const { device } of this.#simulation?.items ?? []) device.take?.(frames); }
    files({ part, id }) { this.#post({ type: 'files', id, files: this.#simulation?.files(part) ?? [] }); }
    inspect({ part }) { this.#inspected = part; this.#detailed = 0; if (!this.#isPlaying) this.#show(); }

    /** The board whose variables are shown. */
    watch({ part }) { this.#watched = part; if (!this.#isPlaying) this.#show(); }

    /** Chooses the function whose variables are shown, by its number among the calls. */
    look({ part, call }) { this.#debugger?.look(part, call); if (!this.#isPlaying) this.#show(); }

    /** Gives a variable another value; the answer has the same id. */
    assign({ id, part, path, text, names }) {
        const trouble = this.#simulation ? this.#debugger.change(part, path, text, names) : { code: 'gone', name: '' };
        this.#looked = 0; if (!this.#isPlaying) this.#show(); this.#post({ type: 'assigned', id, trouble });
    }

    /** Tells the assistant how everything stands: a frame, and then the variables and the pins of a board. */
    report({ id, part, call = 0 }) {
        const simulation = this.#simulation; let value = {};
        if (simulation) {
            if (part) this.#debugger.look(part, call); this.#show();
            value = part ? { variables: this.#debugger.variablesOf(part), pins: simulation.details(part)?.pins ?? null } : {};
        }
        this.#post({ type: 'assigned', id, trouble: value });
    }

    #turn() {
        if (!this.#isPlaying) return;
        const now = performance.now(), wall = Math.min(60, now - this.#last), simulation = this.#simulation, from = simulation.time, usual = Math.round((from + wall * MS * this.#speed) / US) * US, until = this.#until, isFast = until !== null && !this.#isInternetOpen, goal = until === null ? usual : isFast ? until : Math.min(usual, until);
        this.#last = now;
        // Small steps let the turn end in time when the computer is slower than the circuit.
        while (simulation.time < goal && (simulation.halted === null || this.#isPassing()) && performance.now() - now < BUDGET) simulation.run(Math.min(goal, simulation.time + MS / 2));
        this.#isPassing();
        if (simulation.halted !== null) { this.#halt(); return; }
        if (until !== null && simulation.time >= until) { this.#exchange(); this.pause(); this.#post({ type: 'reached', load: this.#load }); return; }
        const spent = performance.now() - now, asked = (goal - from) / MS;
        if (!isFast && simulation.canYield && this.#governor.add(wall, spent, asked, (simulation.time - from) / MS)) simulation.frequency = this.#governor.share;
        this.#exchange();
        const pace = this.#pace; pace.wall += wall; pace.time += (simulation.time - from) / MS;
        if (pace.wall > 400) { pace.value = pace.time / pace.wall; pace.wall = pace.time = 0; }
        if (now - this.#shown >= FRAME) this.#show();
        const run = this.#run;
        if (this.#soon && simulation.time < goal) this.#soon(() => this.#go(run)); else this.#timer = setTimeout(() => this.#go(run), TURN);
    }

    /** A turn that was asked for before a pause does not come after it. */
    #go(run) { if (run !== this.#run) return; try { this.#turn(); } catch (error) { this.#fail(error); } }

    #show() {
        if (!this.#simulation) return;
        const now = performance.now(), frame = this.#simulation.frame();
        this.#shown = now;
        if (this.#inspected && now - this.#detailed > 120) { this.#detailed = now; frame.details = { part: this.#inspected, state: this.#simulation.details(this.#inspected) }; }
        if (this.#watched && (!this.#isPlaying || now - this.#looked > LOOK)) { this.#looked = now; frame.variables = { part: this.#watched, state: this.#debugger.variablesOf(this.#watched) }; }
        this.#post({ type: 'frame', load: this.#load, frame, speed: this.#pace.value, frequency: this.#governor.share });
    }
}
