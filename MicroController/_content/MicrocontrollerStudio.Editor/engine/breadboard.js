// What is plugged into the breadboards. The nets come from the C# side, which finds the same; here it is for the hands and the eyes.
import { toCanvas, toPart } from './geometry.js';

const layouts = new WeakMap(), key = (x, y) => isNear(x) && isNear(y) ? `${Math.round(x)} ${Math.round(y)}` : '';
/** A pin of a part that stands aslant is seldom right over a hole. */
const isNear = value => Math.abs(value - Math.round(value)) < .3;

function holesOf(descriptor) { let holes = layouts.get(descriptor); if (!holes) layouts.set(descriptor, holes = new Map(descriptor.pins.map(({ name, x, y }) => [key(x, y), name]))); return holes; }

/**
 * Finds the pins that lie on holes.
 * @param parts The parts, of which only the ones in `moved` are looked at when it is given.
 * @param catalog Map of the types and the descriptors.
 * @param shift { ids, x, y } The parts of a drag and their way.
 * @returns [{ part, pin, board, hole, x, y }]
 */
export function plugsOf(parts, catalog, shift = null, moved = null) {
    const boards = parts.filter(part => catalog.get(part.type).isBreadboard), plugs = [], wayOf = id => shift?.ids.has(id) ? shift : { x: 0, y: 0 };
    if (boards.length) for (const part of moved ?? parts) {
        const descriptor = catalog.get(part.type), way = wayOf(part.id); if (descriptor.isBreadboard) continue;
        for (const pin of descriptor.pins) {
            const [px, py] = toCanvas(part, descriptor, pin.x, pin.y), x = px + way.x, y = py + way.y;
            for (const board of boards) { const type = catalog.get(board.type), own = wayOf(board.id), hole = holesOf(type).get(key(...toPart(board, type, x - own.x, y - own.y))); if (hole) { plugs.push({ part: part.id, pin: pin.name, board: board.id, hole, x, y }); break; } }
        }
    }
    return plugs;
}
