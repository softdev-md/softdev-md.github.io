// The Unitree Go2: twelve motors that hold an angle, a speed and a torque at once, as the real ones do. The mechanics is the open model of MuJoCo Menagerie.
import { Body, names } from '../body.js';
import { GO2 } from './look.js';
import { MECHANICS } from './mechanics.js';

/** Without orders for this long, in nanoseconds, the motors only slow the legs down, so the robot lies down softly. */
const SILENCE = 1e8, SOFT = { angle: 0, speed: 0, torque: 0, stiffness: 0, damping: 3 };

export class Go2 extends Body {
    #orders = names.map(() => SOFT); #age = Infinity; #torques = new Float64Array(names.length);

    /** @param setup { port: the part of the circuit through which the orders come } */
    constructor({ port = null } = {}) { super(MECHANICS, GO2); this.port = port; this.place(); }

    place(height) { super.place(height); this.#orders = names.map(() => SOFT); this.#age = Infinity; }

    has(part) { return part === this.port; }
    /** Whether the motors obey: the orders come often enough. */
    get isDriven() { return this.#age <= SILENCE; }

    /** Orders for all the joints in the order of `names`: { angle, speed, torque, stiffness, damping } in radians, newton metres and seconds. */
    order(orders) { this.#orders = orders; this.#age = 0; }

    /** The controller of every motor: torque = stiffness · (angle − now) + damping · (speed − now) + torque. The model keeps it in the limits of the motor. */
    go() {
        const { ctrl, qpos, qvel } = this.data, isDriven = this.isDriven; this.#age += this.step;
        names.forEach((_, i) => { const { angle, speed, torque, stiffness, damping } = isDriven ? this.#orders[i] : SOFT; ctrl[i] = stiffness * (angle - qpos[7 + i]) + damping * (speed - qvel[6 + i]) + torque; });
        this.advance(); const { actuator_force: force } = this.data; for (let i = 0; i < names.length; i++) this.#torques[i] = force[i];
    }

    /** What the robot tells about itself: the quaternion w, x, y, z, radians a second, metres a second squared, the joints and the loads of the feet in newtons. */
    get state() {
        const { qpos, qvel, sensordata } = this.data, of = (list, from, count) => Array.from({ length: count }, (_, i) => list[from + i]);
        return { turn: of(qpos, 3, 4), rotation: of(sensordata, 0, 3), acceleration: of(sensordata, 3, 3), joints: names.map((_, i) => ({ angle: qpos[7 + i], speed: qvel[6 + i], torque: this.#torques[i] })), loads: of(sensordata, 6, 4) };
    }

    frame() { return { ...super.frame(), kind: 'go2', isDriven: this.isDriven }; }
}
