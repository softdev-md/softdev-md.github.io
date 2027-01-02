// The walking robot in a run of a circuit: the servos of the circuit turn its joints, and its motion sensor feels how the body goes. The mechanics is counted by MuJoCo.
import { Body, RADIAN, names } from './body.js';
import { Built } from './built/robot.js';
import { Go2 } from './go2/robot.js';
import { LEGS, jointOf } from './leg.js';
import { SMALL, modelOf } from './model.js';

export { isReady, names, prepare } from './body.js';

/** The robot of a circuit: { links } is put together by a person, { port } is a Go2 that takes its orders from this part, anything else is the small one on servos. */
export const robotOf = (setup, parts) => setup.links?.length ? new Built(setup, parts) : setup.port ? new Go2(setup) : new Walker(setup);

export class Walker extends Body {
    #targets; #servos;

    /** @param setup { servos: { joint: part }, sensor: the part of the motion sensor, or null } A joint without a servo is loose. */
    constructor({ servos = {}, sensor = null } = {}, robot = SMALL) { super(modelOf(robot), robot); this.sensor = sensor; this.#servos = names.map(name => servos[name] ?? null); this.place(); }

    place(height) { super.place(height); this.#targets = names.map((_, i) => this.robot.stance[i % 3]); }

    has(part) { return part === this.sensor; }

    /** One step of the mechanics; `angleOf` gives the angle of the servo of a part, or null when it is let go. */
    go(angleOf) {
        const { ctrl, qpos } = this.data, force = this.model.actuator_forcerange, { servo } = this.robot, most = servo.speed * this.step / 1e9;
        this.#servos.forEach((part, i) => {
            const angle = part === null ? null : angleOf(part), isHeld = angle !== null; force[i * 2] = isHeld ? -servo.force : 0; force[i * 2 + 1] = isHeld ? servo.force : 0;
            // A servo that gets its pulses again goes on from where the leg is now.
            if (isHeld) { const wanted = jointOf(LEGS[Math.floor(i / 3)].side, i % 3, angle); this.#targets[i] += Math.max(-most, Math.min(most, wanted - this.#targets[i])); } else this.#targets[i] = qpos[7 + i] / RADIAN;
            ctrl[i] = this.#targets[i] * RADIAN;
        });
        this.advance();
    }
}
