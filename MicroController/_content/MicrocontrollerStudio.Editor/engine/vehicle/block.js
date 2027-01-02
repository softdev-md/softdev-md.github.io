// What every engine has: a shaft with its flywheel, the oil that it presses, and the coolant that takes its heat.
export const clamp = (value, least, most) => Math.max(least, Math.min(most, value));
/** A line through points [x, y]; outside of them the value stays. */
export function along(points, x) {
    if (x <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i++) { const [x1, y1] = points[i], [x0, y0] = points[i - 1]; if (x <= x1) return y0 + (y1 - y0) * (x - x0) / (x1 - x0); }
    return points.at(-1)[1];
}

export const RADIANS = Math.PI / 30, AMBIENT = 20;
/** The coolant and the metal take ten times less heat than the real ones, so that nobody waits for a quarter of an hour. */
const HEAT = 9000, OPENS = 82, FULL = 95;

export class Block {
    /** Turns a minute, turns from the start, degrees, bar, and the share of the oil that is left. */
    speed = 0; turns = 0; coolant = AMBIENT; oil = 0; level = 1;

    /** @param inertia The crankshaft with its flywheel, in kg·m². @param fastest Turns a minute that it never goes over. */
    constructor(inertia, fastest) { this.inertia = inertia; this.fastest = fastest; }

    /** Turns the shaft. At rest the friction holds it until something stronger turns it. @param sum The torques that turn it, in N·m. @param against The torques that only brake. */
    spin(seconds, sum, against) {
        const { speed, inertia } = this, net = speed < 1 && Math.abs(sum) < against ? -speed * RADIANS * inertia / seconds : sum - against;
        this.speed = clamp(speed + net / inertia * seconds / RADIANS, 0, this.fastest); this.turns += (speed + this.speed) / 120 * seconds;
    }

    /** Counts the heat and the oil. @param heat The watts that go into the coolant. */
    warm(seconds, heat, hasLeak, isClogged) {
        const open = clamp((this.coolant - OPENS) / (FULL - OPENS), 0, 1) * (isClogged ? .12 : 1); this.coolant += (heat - (25 + 1400 * open) * (this.coolant - AMBIENT)) / HEAT * seconds; this.coolant = Math.min(this.coolant, 140);
        this.level = clamp(this.level + (hasLeak ? -this.speed / 1500 / 6 : .5) * seconds, 0, 1);
        const thick = 1 + clamp(90 - this.coolant, 0, 90) / 90 * .9, wanted = Math.min(4.6, this.speed / 900 * 1.9 * thick) * clamp(this.level * 1.6 - .1, 0, 1); this.oil += (wanted - this.oil) * (1 - Math.exp(-seconds / .25));
    }
}
