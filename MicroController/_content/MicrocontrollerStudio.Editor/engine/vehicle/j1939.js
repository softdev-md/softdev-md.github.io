// SAE J1939, the language of trucks, tractors, excavators and their engines, and the messages of ISO 11783 (ISOBUS) that go the same way.
// Every value has its number, the SPN; the values that belong together go in one group with its number, the PGN.
import { groupOf } from './dbc.js';

const SWITCH = { 0: 'off', 1: 'on' }, TORQUE_MODE = { 0: 'idle', 1: 'pedal', 2: 'cruise', 3: 'pto', 4: 'roadSpeed', 5: 'asr', 6: 'gearbox', 7: 'abs', 8: 'torqueLimit', 9: 'speedGovernor', 10: 'brakes', 11: 'remotePedal' };
const STARTER = { 0: 'notAsked', 1: 'cranking', 2: 'cranking', 3: 'cranked', 4: 'engineRuns', 12: 'inhibited' }, CONTROL = { 0: 'off', 1: 'speedControl', 2: 'torqueControl', 3: 'limitControl' };
const PERCENT = [.4, 0, '%'], TORQUE = [1, -125, '%'], SPEED = [.125, 0, 'rpm'], WARM = [1, -40, '°C'], HOT = [.03125, -273, '°C'], VOLTS = [.05, 0, 'V'], ROAD = [1 / 256, 0, 'km/h'], SLOPE = [1 / 32768, -250, '°'];

// The code of a group and its values: the SPN, the place as byte or byte.bit from 1, the bits, the factor with the offset and the unit, or the states.
const GROUPS = {
    0: ['TSC1', [695, 1.1, 2, CONTROL], [898, 2, 16, SPEED], [518, 4, 8, TORQUE]],
    61441: ['EBC1', [563, 1.5, 2, SWITCH], [521, 2, 8, PERCENT]],
    61442: ['ETC1', [560, 1.1, 2, SWITCH], [573, 1.3, 2, SWITCH], [574, 1.5, 2, SWITCH], [191, 2, 16, SPEED], [522, 4, 8, PERCENT], [161, 6, 16, SPEED]],
    61443: ['EEC2', [558, 1.1, 2, SWITCH], [559, 1.3, 2, SWITCH], [91, 2, 8, PERCENT], [92, 3, 8, [1, 0, '%']]],
    61444: ['EEC1', [899, 1.1, 4, TORQUE_MODE], [512, 2, 8, TORQUE], [513, 3, 8, TORQUE], [190, 4, 16, SPEED], [1675, 7.1, 4, STARTER], [2432, 8, 8, TORQUE]],
    61445: ['ETC2', [524, 1, 8, [1, -125, '']], [526, 2, 16, [.001, 0, '']], [523, 4, 8, [1, -125, '']]],
    61481: ['SSI2', ['Pitch', 1, 24, SLOPE], ['Roll', 4, 24, SLOPE]],
    64982: ['BJM1', ['StickX', 1.7, 10, [.1, 0, '%']], ['StickLeft', 1.3, 2, SWITCH], ['StickRight', 1.5, 2, SWITCH], ['StickY', 3.7, 10, [.1, 0, '%']], ['StickBack', 3.3, 2, SWITCH], ['StickAhead', 3.5, 2, SWITCH], ...[[1, 6.7], [2, 6.5], [3, 6.3], [4, 6.1]].map(([number, place]) => [`Button${number}`, place, 2, SWITCH])],
    65091: ['RPTO', [1883, 1, 16, SPEED]],
    65092: ['FPTO', [1882, 1, 16, SPEED]],
    65093: ['RHS', [1873, 1, 8, PERCENT]],
    65094: ['FHS', [1872, 1, 8, PERCENT]],
    65096: ['WBSD', [1862, 1, 16, [.001, 0, 'm/s']], [1863, 3, 32, [.001, 0, 'm']]],
    65097: ['GBSD', [1859, 1, 16, [.001, 0, 'm/s']], [1860, 3, 32, [.001, 0, 'm']]],
    65128: ['VF', [1638, 1, 8, WARM]],
    65217: ['VDHR', [917, 1, 32, [.005, 0, 'km']], [918, 5, 32, [.005, 0, 'km']]],
    65243: ['EFL/P2', [157, 3, 16, [1 / 256, 0, 'MPa']]],
    65247: ['EEC3', [514, 1, 8, TORQUE], [515, 2, 16, SPEED]],
    65248: ['VD', [244, 1, 32, [.125, 0, 'km']], [245, 5, 32, [.125, 0, 'km']]],
    65253: ['HOURS', [247, 1, 32, [.05, 0, 'h']], [249, 5, 32, [1000, 0, 'rev']]],
    65256: ['VDS', [165, 1, 16, [1 / 128, 0, '°']], [517, 3, 16, ROAD], [583, 5, 16, [1 / 128, -200, '°']], [580, 7, 16, [.125, -2500, 'm']]],
    65257: ['LFC', [182, 1, 32, [.5, 0, 'L']], [250, 5, 32, [.5, 0, 'L']]],
    65262: ['ET1', [110, 1, 8, WARM], [174, 2, 8, WARM], [175, 3, 16, HOT], [176, 5, 16, HOT], [52, 7, 8, WARM], [1134, 8, 8, PERCENT]],
    65263: ['EFL/P1', [94, 1, 8, [4, 0, 'kPa']], [22, 2, 8, [.05, 0, 'kPa']], [98, 3, 8, PERCENT], [100, 4, 8, [4, 0, 'kPa']], [101, 5, 16, [1 / 128, -250, 'kPa']], [109, 7, 8, [2, 0, 'kPa']], [111, 8, 8, PERCENT]],
    65264: ['PTO', [90, 1, 8, WARM], [186, 2, 16, SPEED]],
    65265: ['CCVS1', [70, 1.3, 2, SWITCH], [84, 2, 16, ROAD], [595, 4.1, 2, SWITCH], [597, 4.5, 2, SWITCH], [598, 4.7, 2, SWITCH], [86, 6, 8, [1, 0, 'km/h']]],
    65266: ['LFE', [183, 1, 16, [.05, 0, 'L/h']], [184, 3, 16, [1 / 512, 0, 'km/L']], [51, 7, 8, PERCENT]],
    65269: ['AMB', [108, 1, 8, [.5, 0, 'kPa']], [170, 2, 16, HOT], [171, 4, 16, HOT], [172, 6, 8, WARM]],
    65270: ['IC1', [81, 1, 8, [.5, 0, 'kPa']], [102, 2, 8, [2, 0, 'kPa']], [105, 3, 8, WARM], [106, 4, 8, [2, 0, 'kPa']], [107, 5, 8, [.05, 0, 'kPa']], [173, 6, 16, HOT], [112, 8, 8, [.5, 0, 'kPa']]],
    65271: ['VEP1', [114, 1, 8, [1, -125, 'A']], [115, 2, 8, [1, 0, 'A']], [167, 3, 16, VOLTS], [168, 5, 16, VOLTS], [158, 7, 16, VOLTS]],
    65272: ['TF1', [124, 2, 8, PERCENT], [127, 4, 8, [16, 0, 'kPa']], [177, 5, 16, HOT]],
    65276: ['DD1', [80, 1, 8, PERCENT], [96, 2, 8, PERCENT], [95, 3, 8, [2, 0, 'kPa']], [99, 4, 8, [.5, 0, 'kPa']]],
    65279: ['WFI', [97, 1.1, 2, { 0: 'no', 1: 'yes' }]],
};
// The valves of ISO 11783-7: the command to each one of the sixteen, and how much oil it says goes through it. The standard gives their fields no numbers that are known here, so they have names.
const FLOW = { 0: 'block', 1: 'extend', 2: 'retract', 3: 'float' }, VALVES = Array.from({ length: 16 }, (_, i) => i);
for (const i of VALVES) { GROUPS[65072 + i] = [`AVC${i}`, ['AvFlow', 1, 8, PERCENT], ['AvState', 3.1, 4, FLOW]]; GROUPS[65040 + i] = [`AVEF${i}`, ['AvExtend', 1, 8, TORQUE], ['AvRetract', 2, 8, TORQUE], ['AvState', 3.1, 4, { ...FLOW, 14: 'valveFault' }]]; }
/** The groups without numbers inside, or with a form of their own. */
export const SPECIAL = { request: 59904, answer: 59392, claim: 60928, connect: 60416, packet: 60160, active: 65226, earlier: 65227, clear: 65228 };
const PLAIN = { [SPECIAL.request]: 'RQST', [SPECIAL.answer]: 'ACKM', [SPECIAL.claim]: 'AC', [SPECIAL.connect]: 'TP.CM', [SPECIAL.packet]: 'TP.DT', [SPECIAL.active]: 'DM1', [SPECIAL.earlier]: 'DM2', [SPECIAL.clear]: 'DM3', 58880: 'VT→ECU', 59136: 'ECU→VT', 51968: 'PD', 61184: 'PropA', 65242: 'SOFT', 65259: 'CI', 65260: 'VI' };
const TEXTS = new Set([65242, 65259, 65260]);
/** The addresses that the units of a machine usually have. */
const UNITS = new Set([192, 193, 194, 195, 241, 242, 243, 0, 1, 3, 11, 23, 33, 34, 38, 39, 46, 49, 249, 254, 255, ...VALVES.map(i => 128 + i)]);

const known = new Map(Object.entries(GROUPS).map(([group, [code, ...signals]]) => [Number(group), { code, signals: signals.map(([number, place, length, scale]) => {
    const byte = Math.floor(place), bit = Math.round((place - byte) * 10), [factor, offset, unit] = Array.isArray(scale) ? scale : [1, 0, ''];
    return { name: `Spn.${number}`, number, start: (byte - 1) * 8 + Math.max(0, bit - 1), length, factor, offset, unit, states: Array.isArray(scale) ? null : Object.fromEntries(Object.entries(scale).map(([raw, name]) => [raw, `State.${name}`])), size: byte + Math.ceil(length / 8) - 1 };
}) }]));
for (const [group, code] of Object.entries(PLAIN)) known.set(Number(group), { code, signals: [], isText: TEXTS.has(Number(group)) });

/** What is known of a group: { code, signals, isText }; the names of the signals and of their states are keys of texts. Undefined for the groups that only their maker knows. */
export const find = group => known.get(group);
export const groups = () => [...known].map(([group, item]) => ({ group, ...item }));
export const unitKey = address => UNITS.has(address) ? `Unit.${address}` : null;

/** The number of a message in its pieces; the receiver is null when everybody is meant. */
export function partsOf(id) { const format = Math.floor(id / 65536) % 256; return { priority: Math.floor(id / 2 ** 26) % 8, group: groupOf(id), from: id % 256, to: format < 240 ? Math.floor(id / 256) % 256 : null }; }

/** A code of a fault in four bytes: what has failed (SPN), how (FMI) and how many times. */
export function faultOf([a, b, c, d]) { return { number: a + b * 256 + (c >> 5) * 65536, way: c & 31, count: d & 127 }; }

/** The lamps in the first byte of DM1, two bits for each. */
export const lampsOf = byte => ['protect', 'warning', 'stop', 'check'].filter((_, i) => (byte >> i * 2 & 3) === 1).reverse();
