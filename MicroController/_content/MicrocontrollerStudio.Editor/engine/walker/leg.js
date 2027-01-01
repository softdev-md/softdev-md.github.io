// One leg of a walking robot: three joints, and the way between their angles and the place of the foot. Centimetres and degrees; x looks forward, y to the left, z up.
const RADIAN = Math.PI / 180, clamp = value => Math.max(-1, Math.min(1, value));

/** The legs: front and rear, left and right. `ahead` and `side` are the signs of x and y. */
export const LEGS = [{ name: 'FL', ahead: 1, side: 1 }, { name: 'FR', ahead: 1, side: -1 }, { name: 'RL', ahead: -1, side: 1 }, { name: 'RR', ahead: -1, side: -1 }];

/** The joints from the body to the foot. `middle` is the angle of the joint when its servo stands at 90 degrees, `range` is how far the joint goes. */
export const JOINTS = [{ name: 'hip', middle: 0, range: [-40, 40] }, { name: 'thigh', middle: 45, range: [-40, 130] }, { name: 'knee', middle: -90, range: [-155, -25] }];

/** The place of the foot from the axis of the hip. At zero angles the leg hangs straight down; a negative angle of the knee bends it backwards. */
export function footOf({ hip, thigh, calf }, side, [a, t, k]) {
    const upper = t * RADIAN, lower = (t + k) * RADIAN, turn = a * RADIAN, down = thigh * Math.cos(upper) + calf * Math.cos(lower), out = side * hip;
    return [-thigh * Math.sin(upper) - calf * Math.sin(lower), out * Math.cos(turn) + down * Math.sin(turn), out * Math.sin(turn) - down * Math.cos(turn)];
}

/** The angles that put the foot to a place, or null when the leg does not reach it. */
export function anglesOf({ hip, thigh, calf }, side, [x, y, z]) {
    const square = y * y + z * z - hip * hip; if (square < 0) return null;
    const down = Math.sqrt(square), far = Math.hypot(x, down); if (far > thigh + calf + 1e-9 || far < Math.abs(thigh - calf) - 1e-9) return null;
    const knee = -Math.acos(clamp((far * far - thigh * thigh - calf * calf) / (2 * thigh * calf)));
    const upper = Math.atan2(-x, down) - Math.atan2(calf * Math.sin(knee), thigh + calf * Math.cos(knee));
    let turn = Math.atan2(z, y) - Math.atan2(-down, side * hip); turn -= 2 * Math.PI * Math.round(turn / (2 * Math.PI));
    return [turn, upper, knee].map(value => value / RADIAN);
}

/** The servos of the right legs are mirrored in the body, those of the thighs and the knees only: the hips turn around the length of the body. */
const wayOf = (side, joint) => joint === 0 ? 1 : side;
/** The angle of a joint for an angle of its servo, 0 to 180, and back. */
export const jointOf = (side, joint, servo) => { const { middle, range: [least, most] } = JOINTS[joint]; return Math.max(least, Math.min(most, middle + wayOf(side, joint) * (servo - 90))); };
export const servoOf = (side, joint, angle) => 90 + wayOf(side, joint) * (angle - JOINTS[joint].middle);
