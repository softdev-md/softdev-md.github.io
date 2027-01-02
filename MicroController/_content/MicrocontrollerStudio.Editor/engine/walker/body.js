// What every walking robot has in the mechanics of MuJoCo: a body that is free, four legs with three joints, a motion sensor in the body and a touch sensor in every foot.
import { JOINTS, LEGS } from './leg.js';
import { heightOf } from './model.js';

export const RADIAN = Math.PI / 180;
const GRAVITY = 9.81;
/** So many metres under the floor a thing is lost, and everything begins again. */
export const LOST = -2;
let engine = null;

/** Whether a robot can be made at once. */
export const isReady = () => engine !== null;
/** Loads MuJoCo once: 6 MB, only for circuits with a walking robot. */
export async function prepare() { engine ??= await (await import('../mujoco/mujoco.js')).default(); }

/** The names of the joints in the order of the model: 'FL_hip', 'FL_thigh', … */
export const names = LEGS.flatMap(({ name }) => JOINTS.map(joint => `${name}_${joint.name}`));

/** A model of MuJoCo that goes by steps, and a hand that pushes one of its bodies. A class over it says where the things stand at the beginning: `place`. */
export class Mechanics {
    #kicked = 0;
    /** Whether the lengths and the speeds of the tendons are those after a step; otherwise they are as they were at its beginning. */
    isFresh = false;

    /** @param text The model in MJCF. @param main The number of the body that is pushed. */
    constructor(text, main = 1) {
        if (!engine) throw new Error('MuJoCo is not loaded.');
        this.model = engine.MjModel.from_xml_string(text); this.data = new engine.MjData(this.model); this.main = main; this.step = this.model.opt.timestep * 1e9;
    }

    /** The memory of MuJoCo is not collected by itself. */
    dispose() { this.data?.delete(); this.model?.delete(); this.data = this.model = null; }

    /** Goes back to the beginning; `set` changes the places of the joints there. */
    begin(set = null) { engine.mj_resetData(this.model, this.data); set?.(this.data.qpos); this.#kicked = 0; engine.mj_forward(this.model, this.data); }

    /** One step with the forces that are set. */
    advance() { if (this.isFresh) { engine.mj_step2(this.model, this.data); engine.mj_step1(this.model, this.data); } else engine.mj_step(this.model, this.data); if (this.#kicked && !--this.#kicked) this.push(0, 0); if (this.isLost) this.place(); }

    /** Counts where the bodies are now; a step leaves their places as they were at its beginning. */
    look() { engine.mj_kinematics(this.model, this.data); }

    /** A short push along the floor for a tenth of a second, in newtons. */
    kick(x, y) { this.push(x, y); this.#kicked = Math.round(1e8 / this.step); }

    /** A hand pushes the body: newtons forward, to the left and up, until the next call. */
    push(x, y, z = 0) { const force = this.data.xfrc_applied, at = this.main * 6; force[at] = x; force[at + 1] = y; force[at + 2] = z; }
}

/** What a motion sensor feels whose numbers begin at a place of the sensors: parts of the gravity and degrees a second, along its axes x forward, y left and z up. */
export const motionAt = (values, at) => ({ rotation: [0, 1, 2].map(i => values[at + i] / RADIAN), acceleration: [3, 4, 5].map(i => values[at + i] / GRAVITY) });

export class Body extends Mechanics {
    /** @param text The model in MJCF. Its first site is the motion sensor and the next four are the feet; the sensors are the rotation, the acceleration and the loads of the feet. */
    constructor(text, robot) { super(text); this.robot = robot; }

    /** Puts the robot on its feet, or `height` centimetres over the floor. */
    place(height = 0) {
        const { stance } = this.robot; this.begin(qpos => { qpos[2] = (heightOf(this.robot) + height) / 100; names.forEach((_, i) => { qpos[7 + i] = stance[i % 3] * RADIAN; }); });
    }

    get isLost() { return !(this.data.qpos[2] >= LOST); }

    /** `x` and `y` are parts of what the robot is made to stand. */
    kick(x, y) { const { kick } = this.robot; super.kick(x * kick, y * kick); }

    get motion() { return motionAt(this.data.sensordata, 0); }

    /** Where the middle of a foot is now, in centimetres; */
    footAt(index) { this.look(); const sites = this.data.site_xpos, at = (index + 1) * 3; return [0, 1, 2].map(i => sites[at + i] * 100); }

    /** What the page draws: centimetres and degrees; `turn` is a quaternion w, x, y, z; `loads` are what the feet carry, in newtons. */
    frame() {
        const { qpos, sensordata, actuator_force: force } = this.data, [w, x, y, z] = [3, 4, 5, 6].map(i => qpos[i]);
        return {
            x: qpos[0] * 100, y: qpos[1] * 100, height: qpos[2] * 100, turn: [w, x, y, z], tilt: Math.acos(Math.max(-1, Math.min(1, 1 - 2 * (x * x + y * y)))) / RADIAN,
            joints: Object.fromEntries(names.map((name, i) => [name, { angle: qpos[7 + i] / RADIAN, force: force[i] }])), loads: LEGS.map((_, i) => sensordata[6 + i]),
        };
    }
}
