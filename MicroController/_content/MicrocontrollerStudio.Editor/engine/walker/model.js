// A walking robot as a model for MuJoCo: a body with four legs, twelve servos, a motion sensor in the body and a touch sensor in every foot.
import { JOINTS, LEGS, footOf } from './leg.js';

/** A small robot on servos of the MG996R size. Centimetres and grams; the force of a servo is in newton metres, its speed in degrees a second, both at 4.8 V. */
export const SMALL = {
    kind: 'small', stance: JOINTS.map(({ middle }) => middle), kick: 12,
    body: { length: 20, width: 9, height: 5, mass: 640 }, leg: { hip: 4, thigh: 10, calf: 10, foot: 1 }, masses: { hip: 65, thigh: 80, calf: 20 },
    servo: { force: .92, speed: 350, stiffness: 20, damping: .5 },
};

/** The angles of the joints in which the robot stands. */
export const STANCE = SMALL.stance;

export const massOf = ({ body, masses }) => body.mass + LEGS.length * (masses.hip + masses.thigh + masses.calf);
/** How high the middle of the body is when the robot stands. */
export const heightOf = ({ leg, stance }, angles = stance) => leg.foot - footOf(leg, 1, angles)[2];

/** What the servos of the thigh and the knee have to hold, in newton metres, when `count` feet carry the robot. */
export function holdingOf(robot, count, [, thigh, knee] = STANCE) {
    const force = massOf(robot) / 1000 * 9.81 / count, x = footOf(robot.leg, 1, [0, thigh, knee])[0], joint = -robot.leg.thigh * Math.sin(thigh * Math.PI / 180);
    return { thigh: Math.abs(x) / 100 * force, knee: Math.abs(x - joint) / 100 * force };
}

const metres = (...values) => values.map(value => +(value / 100).toFixed(5)).join(' '), kilograms = value => +(value / 1000).toFixed(5);

/** The text of the model in MJCF. The units there are metres, kilograms and, for the angles of the joints, degrees. */
export function modelOf(robot) {
    const { body, leg, masses, servo } = robot;
    const joint = (index, axis) => `<joint name="NAME_${JOINTS[index].name}" axis="${axis}" range="${JOINTS[index].range.join(' ')}"/>`;
    const legs = LEGS.map(({ name, ahead, side }) => `
      <body name="${name}_hip" pos="${metres(ahead * body.length / 2, side * body.width / 2, 0)}">
        ${joint(0, '1 0 0')}
        <geom type="capsule" fromto="${metres(0, 0, 0, 0, side * leg.hip, 0)}" size="${metres(1)}" mass="${kilograms(masses.hip)}" class="inner"/>
        <body name="${name}_thigh" pos="${metres(0, side * leg.hip, 0)}">
          ${joint(1, '0 1 0')}
          <geom type="capsule" fromto="${metres(0, 0, 0, 0, 0, -leg.thigh)}" size="${metres(1)}" mass="${kilograms(masses.thigh)}"/>
          <body name="${name}_calf" pos="${metres(0, 0, -leg.thigh)}">
            ${joint(2, '0 1 0')}
            <geom type="capsule" fromto="${metres(0, 0, 0, 0, 0, -leg.calf)}" size="${metres(.5)}" mass="${kilograms(masses.calf * .75)}"/>
            <geom name="${name}_foot" type="sphere" pos="${metres(0, 0, -leg.calf)}" size="${metres(leg.foot)}" mass="${kilograms(masses.calf * .25)}" class="foot"/>
            <site name="${name}_touch" type="sphere" pos="${metres(0, 0, -leg.calf)}" size="${metres(leg.foot * 1.2)}"/>
          </body>
        </body>
      </body>`.replaceAll('NAME', name)).join('');
    const each = make => LEGS.flatMap(({ name }) => JOINTS.map(item => make(`${name}_${item.name}`))).join('\n    ');
    return `<mujoco model="walker">
  <compiler angle="degree" autolimits="true"/>
  <option timestep="0.002" integrator="implicitfast"/>
  <default>
    <joint damping="0.01" armature="0.002" frictionloss="0.03"/>
    <geom friction="0.8 0.005 0.0001"/>
    <position kp="${servo.stiffness}" kv="${servo.damping}" forcerange="${-servo.force} ${servo.force}" inheritrange="1"/>
    <default class="inner"><geom contype="0" conaffinity="0"/></default>
    <default class="foot"><geom friction="1 0.005 0.0001"/></default>
  </default>
  <worldbody>
    <geom name="floor" type="plane" size="0 0 1"/>
    <body name="body" pos="${metres(0, 0, heightOf(robot))}">
      <freejoint name="free"/>
      <geom type="box" size="${metres(body.length / 2, body.width / 2, body.height / 2)}" mass="${kilograms(body.mass)}"/>
      <site name="motion"/>${legs}
    </body>
  </worldbody>
  <actuator>
    ${each(name => `<position name="${name}" joint="${name}"/>`)}
  </actuator>
  <sensor>
    <gyro name="turn" site="motion"/>
    <accelerometer name="push" site="motion"/>
    ${LEGS.map(({ name }) => `<touch name="${name}" site="${name}_touch"/>`).join('\n    ')}
  </sensor>
</mujoco>
`;
}
