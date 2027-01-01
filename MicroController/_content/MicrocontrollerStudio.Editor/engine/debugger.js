// Stops a circuit at the lines of a sketch and goes from line to line. The compiler tells where every line begins in the program (SketchLines.cs).

import { ConditionError, isTrue, parse } from './condition.js';
import { isPartOf, Variables } from './variables.js';

/** How far a frame of a function may be from the one where a step begins: tasks of an ESP32 have stacks of their own, and a step stays in its task. */
const NEAR = 16384;

/** The places of the lines of one program. */
export class LineMap {
    #places = null;

    /** @param lines [{ file, places: [address, line, …] }]; a line below zero is the beginning of a function, before it has a frame. */
    constructor(lines) {
        this.entries = lines.flatMap(({ file, places }) => { const entries = []; for (let i = 0; i < places.length; i += 2) entries.push({ file, address: places[i], line: Math.abs(places[i + 1]), isStart: places[i + 1] < 0 }); return entries; }).sort((a, b) => a.address - b.address);
    }

    /** The lines that begin at an address. */
    at(address) { this.#places ??= Map.groupBy(this.entries, entry => entry.address); return this.#places.get(address) ?? []; }

    /** The line where a stop at this line works: the same one, or the next one that has a program; 0 when there is none. */
    lineFor(file, line) { let found = 0; for (const entry of this.entries) if (entry.file === file && entry.line >= line && (!found || entry.line < found)) found = entry.line; return found; }

    /** The line that a place inside the program belongs to. */
    lineAt(address) { return this.entries.findLast(entry => entry.address <= address) ?? null; }

    /** The addresses of a line. Where the line goes on after the beginning of a function, only what goes on counts. */
    addressesOf(file, line) { return this.entries.filter((entry, i) => entry.file === file && entry.line === line && !(entry.isStart && this.entries[i + 1]?.line === line && this.entries[i + 1].file === file)).map(entry => entry.address); }
}

let stops = 0;

/** How many functions are told: one that calls itself may be there a thousand times. */
const MOST_CALLS = 64;

/** The program was built without the places of the variables, so there is nothing to compare. */
const BARE = { code: 'bare', name: '' };

/** What is wrong with a condition, for the messages: { code, name }. */
const troubleOf = error => { if (!(error instanceof ConditionError)) throw error; return { code: error.code, name: error.name }; };

/**
 * Looks at the condition of a stop before the circuit runs.
 * @param program { lines, variables } of the board; without them only the condition itself is looked at.
 * @param stop { line, when, names } as `Debugger.useStops` takes it.
 * @returns { code, name }, or null when all is well.
 */
export function checkStop(program, file, { line: wanted, when, names }) {
    let tree; try { tree = parse(when); } catch (error) { return troubleOf(error); }
    if (!program?.lines?.length) return null; if (!program.variables) return BARE;
    const map = new LineMap(program.lines), line = map.lineFor(file, wanted), variables = new Variables(null, program.variables); let trouble = null;
    // A line may be in several places, and one where all is known is enough.
    for (const address of map.addressesOf(file, line)) try { isTrue(tree, variables.reader({ address, file, line, isStart: false }, true), names); return null; } catch (error) { trouble ??= troubleOf(error); }
    return trouble;
}

export class Debugger {
    #boards = new Map(); #stops = {}; #isStart = false; #stop = 0; #call = 0; #calls = null; #trouble = null;
    /** Where the circuit stands: { part, file, line }, or null. It has a `trouble`, { code, name }, when the condition of the stop cannot be counted. */
    here = null;

    /** @param parts The parts of the circuit; a board with `lines` can be stopped, and one with `variables` shows them. */
    constructor(simulation, parts) {
        for (const { id, lines, variables } of parts) { const chip = simulation.items.find(item => item.id === id)?.device.chip; if (lines?.length && chip?.setHalts) this.#boards.set(id, { chip, map: new LineMap(lines), marked: new Map(), steps: null, variables: variables ? new Variables(chip, variables) : null }); }
    }

    /** @param stops { part: { file: [stop, …] } }: a stop is a line or { line, when, names }, where `when` is its condition, and `names` are the texts of the names from `#define` in it. */
    useStops(stops) { this.#stops = stops; this.#tell(); }

    /** Goes on to the next stop of the user. */
    release() { this.here = null; this.#tell(); }

    /**
     * Gets ready to stop at another line.
     * @param way 'over' stays in the function or goes back to its caller, 'into' enters the functions of the sketch, 'out' waits for the caller.
     * @returns Whether the board can do it.
     */
    step(part, way) {
        const board = this.#boards.get(part), { here } = this; if (!board) return false;
        const { chip, map: { entries } } = board, isKnown = here?.part === part && chip.halt !== null, stack = isKnown ? chip.halt.stack : 0;
        // On a RISC-V and on an ARM a function and its first line begin at the same instruction, with the stack pointer of the caller: only the frame tells where the caller is.
        const isSame = chip.keepsStack === true, at = isKnown ? entries.findIndex(entry => entry.isStart && entry.address === chip.halt.address && (isSame ? way !== 'into' : entry.line === here.line && entry.file === here.file)) : -1;
        // At the beginning of a function its frame is still to be made, so the next line is any one of its own, whatever its stack pointer is.
        if (at >= 0 && way !== 'out') {
            const end = entries.findIndex((entry, i) => i > at && entry.isStart), own = entries.slice(at + 1, end < 0 ? undefined : end).filter(entry => entry.address !== entries[at].address);
            if (own.length) { this.here = null; this.#tell(); this.#go(board, own.map(entry => entry.address), [], { low: Math.max(0, stack - NEAR), high: stack, least: 0 }); return true; }
        }
        const top = isKnown && isSame ? chip.topOf(at >= 0, board.variables?.calls) : undefined, gap = top === undefined ? chip.startGap : top - stack, begins = new Set(!isSame || way === 'into' ? [] : entries.filter(entry => entry.isStart).map(entry => entry.address));
        const isOwn = way === 'out' && gap === 0 && isSame ? this.#functionOf(entries, chip.halt.address) : () => false;
        const steps = entries.filter(entry => !entry.isStart && !begins.has(entry.address) && !isOwn(entry) && !(isKnown && way !== 'out' && at < 0 && entry.file === here.file && entry.line === here.line)).map(entry => entry.address), starts = entries.filter(entry => entry.isStart).map(entry => entry.address);
        // Without a line to begin from, the next line of the sketch is good, whoever calls it.
        const range = !isKnown ? { low: 0, high: 0xffffffff, least: 0 } : { low: way === 'into' ? Math.max(0, stack - NEAR) : way === 'out' ? top ?? stack + 1 - (at < 0 ? 0 : gap) : stack, high: stack + NEAR, least: stack + gap };
        this.here = null; this.#tell(); this.#go(board, steps, isKnown ? starts : [], range);
        return true;
    }

    /** Tells which entries are in the function of an address. */
    #functionOf(entries, address) { const starts = entries.filter(entry => entry.isStart).map(entry => entry.address), from = Math.max(0, ...starts.filter(start => start <= address)), to = Math.min(Infinity, ...starts.filter(start => start > address)); return entry => entry.address >= from && entry.address < to; }

    /** Whether the user wants to stand where a board has stopped: a step has ended there, or the condition of a stop is true or cannot be counted. */
    isWanted(part) {
        const board = this.#boards.get(part), halt = board?.chip.halt; this.#trouble = null; if (!halt || !board.marked.size) return true;
        const { steps, marked, map } = board; if (steps && (steps.steps.has(halt.address) && halt.stack >= steps.low && halt.stack <= steps.high || steps.starts.has(halt.address) && halt.stack >= steps.least && halt.stack <= steps.high)) return true;
        let trouble = null, isMarked = false;
        for (const { file, line, isStart } of map.at(halt.address)) for (const { tree, names, error } of marked.get(`${file}:${line}`) ?? []) {
            isMarked = true; if (error) { trouble ??= error; continue; } if (!tree) return true;
            try { if (!board.variables) { trouble ??= BARE; continue; } if (isTrue(tree, board.variables.reader({ address: halt.address, file, line, isStart }), names)) return true; } catch (error) { trouble ??= troubleOf(error); }
        }
        this.#trouble = trouble; return !isMarked || trouble !== null;
    }

    /** Finds the line where a board has stopped. */
    find(part) {
        const board = this.#boards.get(part), trouble = this.#trouble; this.#trouble = null; if (!board?.chip.halt) return null;
        const found = board.map.entries.filter(entry => entry.address === board.chip.halt.address), entry = found.find(item => board.marked.has(`${item.file}:${item.line}`)) ?? found.findLast(item => !item.isStart) ?? found[0];
        this.#isStart = entry?.isStart ?? false; this.#stop = ++stops; this.#calls = null; this.#call = 0; return this.here = entry ? { part, file: entry.file, line: entry.line, ...(trouble && { trouble }) } : null;
    }

    /**
     * What the variables of a board are now, or null when its program does not tell: { stop, call, calls, function, locals, globals }. Those of a function are known only where the board
     * stands at a line; every stop has its own number, and it is 0 while the board goes on. `calls` are the functions from the one where the board stands to the outer one,
     * { function, file, line, isInterrupted }, where those of the libraries have no names, and `call` is the number of the one whose variables are told.
     */
    variablesOf(part) {
        const board = this.#boards.get(part); if (!board?.variables) return null; const here = this.#standOf(part); if (!here) return { stop: 0, call: 0, calls: [], ...board.variables.view() };
        const calls = this.#callsOf(part); return { stop: this.#stop, call: this.#call, calls: calls.map(({ function: name, here: { file, line } = {}, isInterrupted = false }) => ({ function: name, file: file ?? null, line: line ?? 0, isInterrupted })), ...board.variables.view(calls[this.#call]?.here ?? here) };
    }

    /** Chooses the function of `calls` whose variables are told, until the board goes on. */
    look(part, call) { if (this.#standOf(part) && this.#callsOf(part)[call]?.here) this.#call = call; }

    /** Gives a variable another value, see `Variables.change`. */
    change(part, path, text, names) { const { variables } = this.#boards.get(part) ?? {}, here = this.#standOf(part); return variables ? variables.change(here && this.#callsOf(part)[this.#call]?.here || here, path, text, names) : BARE; }

    #callsOf(part) {
        if (this.#calls) return this.#calls; const { chip, map, variables } = this.#boards.get(part), here = this.#standOf(part), calls = [...variables.callsAt(here)]; let left = MOST_CALLS;
        for (const { address, isInterrupted, registers } of chip.callers?.(here.isStart, variables.calls) ?? []) {
            const entry = map.lineAt(address), own = entry ? variables.callsAt({ address, file: entry.file, line: entry.line, registers }) : [];
            if (!--left) break; if (own.length && isPartOf(calls.at(-1)?.scope, own[0].scope, own[0].here.line)) { calls.push(...own.slice(1)); continue; }
            // The functions of the libraries in a row are one step.
            if (own.length) calls.push(...isInterrupted ? own.with(0, { ...own[0], isInterrupted }) : own); else if (calls.at(-1)?.function) calls.push({ function: null, isInterrupted }); else if (calls.length) calls.at(-1).isInterrupted ||= isInterrupted;
        }
        // Everybody knows who calls these two.
        if (calls.length > 1 && !calls.at(-1).function && ['loop', 'setup'].includes(calls.at(-2).function)) calls.pop(); return this.#calls = calls;
    }

    #standOf(part) { const { here } = this, halt = this.#boards.get(part)?.chip.halt; return here?.part === part && halt ? { address: halt.address, file: here.file, line: here.line, isStart: this.#isStart } : null; }

    #always(part, { map, marked }) {
        marked.clear(); const addresses = [];
        for (const [file, lines] of Object.entries(this.#stops[part] ?? {})) for (const stop of lines) {
            const { line: wanted, when, names } = typeof stop === 'number' ? { line: stop } : stop, line = map.lineFor(file, wanted), place = `${file}:${line}`; if (!line) continue;
            if (!marked.has(place)) { marked.set(place, []); addresses.push(...map.addressesOf(file, line)); }
            const mark = { tree: null, names, error: null }; if (when) try { mark.tree = parse(when); } catch (error) { mark.error = troubleOf(error); } marked.get(place).push(mark);
        }
        return addresses;
    }
    /** A board stops at the stops of the user, and at these places while its stack pointer is in the range. */
    #go(board, steps, starts, range) { board.steps = { steps: new Set(steps), starts: new Set(starts), ...range }; board.chip.setHalts(board.always, steps, starts, range); }
    #tell() { for (const [part, board] of this.#boards) { board.steps = null; board.always = this.#always(part, board); board.chip.setHalts(board.always, [], [], { low: 0, high: 0, least: 0 }); } }
}
