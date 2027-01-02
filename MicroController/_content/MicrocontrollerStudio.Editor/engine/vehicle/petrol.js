// A petrol engine with four cylinders, counted stroke by stroke: the air that the throttle lets in, the fuel of every injection and the angle of every spark.
// The sizes are those of a Volkswagen 1.6 MPI (CWVA): 1598 cm³, 155 N·m at 3800–4000 rpm, 81 kW at 5800 rpm.
import { AMBIENT, Block, RADIANS, along, clamp } from './block.js';

export const ORDER = [1, 3, 4, 2], LITRES = 1.598;
/** The upper place of the first piston comes fourteen teeth, 84 degrees, after the gap of the wheel with 60−2 teeth. */
export const TOP = 84 / 360;
const VOLUME = LITRES * 1e-3, MANIFOLD = 4e-3, AIR = 287, OUTSIDE = 101325, PERFECT = 14.7, HEATING = 42.7e6, INERTIA = .15, FASTEST = 7500;
/** The intake valve closes 40 degrees after the lower place, and the work of a stroke is counted 30 degrees after the upper one: a late spark still burns until then. */
const CLOSES = -.5 + 40 / 360, BURNS = 30 / 360, LONG = .5 - BURNS;
/** How full a cylinder gets at a speed: from these the torque of the maker comes out. */
const FILLING = [[0, .76], [800, .84], [1500, .94], [2500, 1.05], [3800, 1.13], [4200, 1.12], [5000, 1.07], [5800, 1.045], [6500, .88], [7500, .6]];
/** The work that is left with more or less air than the fuel needs, and the share of the heat that becomes work with a full cylinder. */
const MIXTURE = [[.5, 0], [.6, .68], [.75, .93], [.88, 1], [1, .96], [1.1, .87], [1.25, .68], [1.38, .4], [1.45, 0]], WORK = .433;
/** What goes through a hole: a share of the most, by the pressure behind it. */
const through = ratio => { const r = clamp(ratio, 0, 1); return r <= .528 ? 1 : Math.sqrt(Math.max(0, (r ** 1.4286 - r ** 1.7143) / .06698)); };

export class Petrol extends Block {
    /** The pressure in the manifold in bar, the excess of air of the last stroke, litres an hour, and the torque at the flywheel. */
    manifold = 1.013; lambda = 1; fuel = 0; torque = 0; knocks = 0; misfires = 0; intake = AMBIENT; #cylinders = ORDER.map((number, i) => ({ number, top: TOP + i * .5, port: 0, air: 0, trapped: 0, spark: null, force: 0, left: 0 })); #burnt = 0; #grams = 0; #from = 0;
    constructor() { super(INERTIA, FASTEST); }

    get isRunning() { return this.speed > 400 && this.#burnt > 0; }
    #find(number) { return this.#cylinders.find(cylinder => cylinder.number === number); }

    /** An injector has let so many grams into the port of a cylinder. */
    inject(number, grams) { const cylinder = this.#find(number); if (cylinder) cylinder.port = Math.min(cylinder.port + grams, 1); }

    /** A spark at the plug of a cylinder. The sensors show the way of a step while the next one is counted, so `share` tells how much of the last step they have shown. */
    spark(number, energy, share = 1) {
        const cylinder = this.#find(number), at = this.#from + (this.turns - this.#from) * clamp(share, 0, 1); if (!cylinder || energy < .012) return null;
        const before = ((cylinder.top - at) % 2 + 2) % 2, advance = (before > 1 ? before - 2 : before) * 360; if (advance < 75 && advance > -28 && cylinder.spark === null) cylinder.spark = advance; return advance;
    }
    /** The advance with the most torque. */
    get best() { return clamp(14 + this.speed / 1000 * 4.6, 14, 34) + clamp(1 - this.manifold, 0, .7) * 22; }
    /** The advance with which petrol of 95 octane begins to knock. */
    get limit() { return 39 - 24 * this.manifold + this.speed / 420 - clamp(this.coolant - 95, 0, 30) * .4; }

    /** @param seconds A short step. @param area The opening of the throttle in square metres. @param others The torque of everything on the shaft, in N·m. @param load N·m of a brake at the flywheel. */
    go(seconds, { area, others, load = 0, hasLeak = false, isClogged = false }) {
        const { speed } = this, angular = speed * RADIANS, warmth = this.intake + 273, density = 1e5 / AIR / warmth, parts = 4, full = along(FILLING, speed);
        for (let i = 0; i < parts; i++) {
            const into = .8 * area * .0404 * OUTSIDE / Math.sqrt(warmth) * through(this.manifold / 1.01325), out = full * Math.max(0, this.manifold - .08) * density * VOLUME * speed / 120;
            this.manifold = clamp(this.manifold + (into - out) * AIR * warmth / MANIFOLD / 1e5 * seconds / parts, .1, 1.013);
        }
        this.intake = AMBIENT + clamp(this.coolant - AMBIENT, 0, 80) * .25;
        const drag = 12 + speed * .0036 + clamp(80 - this.coolant, 0, 100) * .1 + (this.level < .1 ? 40 : 0) + (speed < 300 ? 14 : 0), pumping = Math.max(0, 1.013 - this.manifold) * 1e5 * VOLUME / 4 / Math.PI * Math.min(1, speed / 200);
        let inside = 0; for (const cylinder of this.#cylinders) if (cylinder.left > 0) { const turned = speed / 60 * seconds; inside += cylinder.force * Math.min(1, cylinder.left / turned); cylinder.left -= turned; }
        // What the sensors have shown until now has happened; the way of this step is shown next.
        for (const cylinder of this.#cylinders) { if (passes(this.#from, this.turns, cylinder.top + CLOSES)) this.#close(cylinder, full, density); if (passes(this.#from, this.turns, cylinder.top + BURNS)) this.#burn(cylinder); }
        this.#from = this.turns; this.spin(seconds, inside + others, drag + pumping + load * Math.min(1, speed / 500)); this.torque = inside - drag - pumping;
        const power = inside * angular; this.#burnt = Math.max(0, this.#burnt - seconds); this.fuel += (this.#grams / seconds * 3600 / 745 - this.fuel) * (1 - Math.exp(-seconds / .3)); this.#grams = 0;
        this.warm(seconds, power * .8 + drag * angular * .5, hasLeak, isClogged);
    }
    /** The intake valve closes: what is in the cylinder now will burn. A cold engine turns a part of the fuel into drops, which do not. */
    #close(cylinder, full, density) {
        cylinder.air = full * Math.max(0, this.manifold - .08) * density * VOLUME / 4 * 1000; cylinder.trapped = cylinder.port * clamp(.72 + (this.coolant - 20) * .28 / 60, .5, 1); this.#grams += cylinder.port; cylinder.port = 0; cylinder.spark = null;
    }
    #burn(cylinder) {
        const { air, trapped, spark } = cylinder, lambda = trapped > 1e-6 ? air / PERFECT / trapped : 99, work = spark === null ? 0 : along(MIXTURE, lambda); cylinder.trapped = 0; cylinder.spark = null;
        // Without a fire the whole oxygen goes into the exhaust.
        this.lambda = work > 0 ? lambda : 99; if (!work) { if (trapped > 1e-6) this.misfires++; cylinder.left = 0; return; }
        const late = spark - this.best, heat = air / 1000 / PERFECT * HEATING * WORK * (1 - .35 * Math.exp(-this.manifold / .3)) * work * clamp(1 - 3.3e-4 * late * late, .1, 1);
        if (spark > this.limit + 2 && this.manifold > .5) this.knocks++; cylinder.force = heat / (LONG * 2 * Math.PI); cylinder.left = LONG; this.#burnt = .6;
    }
}
/** Whether a shaft has passed a place of the cycle of two turns. */
const passes = (from, to, place) => Math.floor((to - place) / 2) > Math.floor((from - place) / 2);
