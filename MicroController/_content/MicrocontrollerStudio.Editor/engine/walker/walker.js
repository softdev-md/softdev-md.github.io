// The walking robot in a run of a circuit: the servos of the circuit turn its joints, and its motion sensor feels how the body goes. The mechanics is counted by MuJoCo.
import { JOINTS, LEGS, jointOf } from './leg.js';
import { SMALL, STANCE, heightOf, modelOf } from './model.js';

const RADIAN = Math.PI / 180, GRAVITY = 9.81, LOST = -2;
let engine = null;

/** Whether a robot can be made at once. */
export const isReady = () => engine !== null;
/** Loads MuJoCo once: 6 MB, only for circuits with a walking robot. */
export async function prepare() { engine ??= await (await import('../mujoco/mujoco.js')).default(); }

/** The names of the joints in the order of the model: 'FL_hip', 'FL_thigh', … */
export const names = LEGS.flatMap(({ name }) => JOINTS.map(joint => `${name}_${joint.name}`));

export class Walker {
    #model; #data; #targets; #servos; #kicked = 0;

    /** @param setup { servos: { joint: part }, sensor: the part of the motion sensor, or null } A joint without a servo is loose. */
    constructor({ servos = {}, sensor = null } = {}, robot = SMALL) {
        if (!engine) throw new Error('MuJoCo is not loaded.');
        this.robot = robot; this.sensor = sensor; this.#servos = names.map(name => servos[name] ?? null);
        this.#model = engine.MjModel.from_xml_string(modelOf(robot)); this.#data = new engine.MjData(this.#model); this.step = this.#model.opt.timestep * 1e9; this.place();
    }

    /** The memory of MuJoCo is not collected by itself. */
    dispose() { this.#data?.delete(); this.#model?.delete(); this.#data = this.#model = null; }

    /** Puts the robot on its feet, or `height` centimetres over the floor. */
    place(height = 0) {
        engine.mj_resetData(this.#model, this.#data); const { qpos } = this.#data; qpos[2] = (heightOf(this.robot) + height) / 100; names.forEach((_, i) => { qpos[7 + i] = STANCE[i % 3] * RADIAN; });
        this.#targets = names.map((_, i) => STANCE[i % 3]); engine.mj_forward(this.#model, this.#data);
    }

    has(part) { return part === this.sensor; }

    /** One step of the mechanics; `angleOf` gives the angle of the servo of a part, or null when it is let go. */
    go(angleOf) {
        const { ctrl, qpos } = this.#data, force = this.#model.actuator_forcerange, { servo } = this.robot, most = servo.speed * this.step / 1e9;
        this.#servos.forEach((part, i) => {
            const angle = part === null ? null : angleOf(part), isHeld = angle !== null; force[i * 2] = isHeld ? -servo.force : 0; force[i * 2 + 1] = isHeld ? servo.force : 0;
            // A servo that gets its pulses again goes on from where the leg is now.
            if (isHeld) { const wanted = jointOf(LEGS[Math.floor(i / 3)].side, i % 3, angle); this.#targets[i] += Math.max(-most, Math.min(most, wanted - this.#targets[i])); } else this.#targets[i] = qpos[7 + i] / RADIAN;
            ctrl[i] = this.#targets[i] * RADIAN;
        });
        engine.mj_step(this.#model, this.#data); if (this.#kicked && !--this.#kicked) this.push(0, 0);
        if (this.#data.qpos[2] < LOST || !Number.isFinite(this.#data.qpos[2])) this.place();
    }

    /** A short push: newtons along the floor for a tenth of a second. */
    kick(x, y) { this.push(x, y); this.#kicked = Math.round(1e8 / this.step); }

    /** A hand pushes the body: newtons forward, to the left and up, until the next call. */
    push(x, y, z = 0) { const force = this.#data.xfrc_applied; force[6] = x; force[7] = y; force[8] = z; }

    /** What the sensor in the body feels: parts of the gravity and degrees a second, along its axes x forward, y left and z up. */
    get motion() { const values = this.#data.sensordata; return { rotation: [0, 1, 2].map(i => values[i] / RADIAN), acceleration: [3, 4, 5].map(i => values[i] / GRAVITY) }; }

    /** Where the middle of a foot is now, in centimetres; a step leaves these places as they were at its beginning. */
    footAt(index) { engine.mj_kinematics(this.#model, this.#data); const sites = this.#data.site_xpos, at = (index + 1) * 3; return [0, 1, 2].map(i => sites[at + i] * 100); }

    /** What the page draws: centimetres and degrees; `turn` is a quaternion w, x, y, z; `loads` are what the feet carry, in newtons. */
    frame() {
        const { qpos, sensordata, actuator_force: force } = this.#data, [w, x, y, z] = [3, 4, 5, 6].map(i => qpos[i]);
        return {
            x: qpos[0] * 100, y: qpos[1] * 100, height: qpos[2] * 100, turn: [w, x, y, z], tilt: Math.acos(Math.max(-1, Math.min(1, 1 - 2 * (x * x + y * y)))) / RADIAN,
            joints: Object.fromEntries(names.map((name, i) => [name, { angle: qpos[7 + i] / RADIAN, force: force[i] }])), loads: LEGS.map((_, i) => sensordata[6 + i]),
        };
    }
}
