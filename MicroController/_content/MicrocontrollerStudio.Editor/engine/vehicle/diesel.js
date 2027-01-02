// A diesel engine: its crankshaft, its oil and its coolant.
import { Block, RADIANS, along, clamp } from './block.js';

/**
 * The engines: the torque with the full fuel in N·m, where the pump gives less and less above the rated speed; the crankshaft with its flywheel in kg·m²; the friction beside that of two litres; the share of the fuel that becomes work.
 * Hatz 4H50TIC: 1.95 litres, 244 N·m, 55 kW at 2800 rpm, idle at 900 rpm. Yanmar 3TNV74F, which small excavators have: 0.99 litres, 12.8 kW at 3000 rpm, 279 g of fuel for a kilowatt-hour at most; its fuel burns in swirl chambers, so a cold one needs glow plugs.
 * The makers tell neither the inertia nor, for the Yanmar, the torque below the rated speed: these are what such engines usually have.
 */
export const MODELS = {
    '4H50TIC': { litres: 1.95, cylinders: 4, inertia: .45, rubs: 1, works: .38, glows: false, torque: [[0, 90], [600, 130], [900, 175], [1200, 215], [1600, 244], [2000, 238], [2400, 215], [2800, 189], [3100, 110], [3400, 0]] },
    '3TNV74F': { litres: .99, cylinders: 3, inertia: .16, rubs: .5, works: .3, glows: true, torque: [[0, 25], [600, 33], [900, 38], [1350, 43], [1800, 46], [2200, 46], [2600, 44], [3000, 40.7], [3235, 18], [3400, 0]] },
};
const FUEL = 42.8e6 * .84, FIRST = 110, COLD = 45, RED = 500;

export class Diesel extends Block {
    /** The share of the fuel rack, litres an hour, and the torque at the flywheel. */
    rack = 0; fuel = 0; torque = 0;
    constructor(model = '4H50TIC') { const kind = MODELS[model] ?? MODELS['4H50TIC']; super(kind.inertia, 4500); this.kind = kind; }

    get isRunning() { return this.speed > 450 && this.rack > .02; }

    /**
     * @param seconds A short step. @param rack The share of the fuel that is asked for. @param load The share of the largest torque that the machine takes.
     * @param others The torque of the starter and of the alternator, in N·m. @param faults { hasLeak, isClogged } and the degrees of the glow plugs.
     */
    go(seconds, { rack, load, others, glow = 0, hasLeak = false, isClogged = false }) {
        this.rack += (clamp(rack, 0, 1) - this.rack) * (1 - Math.exp(-seconds / .04)); const { speed } = this, angular = speed * RADIANS, { kind } = this, top = along(kind.torque, speed);
        const isFiring = speed > FIRST && this.rack > .02 && (!kind.glows || this.coolant > COLD || glow > RED || speed > 600), dry = this.level < .1 ? 60 : 0, drag = (16 + speed * .011 + dry + (speed < 300 ? 30 : 0)) * kind.rubs;
        const inside = isFiring ? this.rack * (top + drag) : 0, machine = load * top * Math.min(1, speed / 700); this.spin(seconds, inside + others, drag + machine); this.torque = inside - drag;
        const power = inside * angular; this.fuel = power / kind.works / FUEL * 3600; this.warm(seconds, (power * .75 + drag * angular * .5) / kind.rubs, hasLeak, isClogged);
    }
}
