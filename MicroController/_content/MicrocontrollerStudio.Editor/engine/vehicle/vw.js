// The frames of the cars of Volkswagen on the platform MQB that the units of the studio send by themselves: the places of the values and the secret bytes of the sums are those that the project opendbc has read from real cars. The sketches have the same in shared/vw.h.
export const IDS = { Getriebe_11: 0x0ad, LWI_01: 0x086, ESP_21: 0x0fd, Motor_20: 0x121, Motor_14: 0x3be };
const PADS = { 0x0ad: [0x3f, 0x69, 0x39, 0xdc, 0x94, 0xf9, 0x14, 0x64, 0xd8, 0x6a, 0x34, 0xce, 0xa2, 0x55, 0xb5, 0x2c], 0x086: Array(16).fill(0x86) };

/** Puts a number into a frame: its lowest bit comes first. */
export function put(data, start, length, value) { for (let i = 0; i < length; i++) { const at = start + i, mask = 1 << at % 8; if (Math.floor(value / 2 ** i) % 2) data[at >> 3] |= mask; else data[at >> 3] &= ~mask; } }
export function take(data, start, length) { let value = 0; for (let i = 0; i < length; i++) value += (data[start + i >> 3] >> (start + i) % 8 & 1) * 2 ** i; return value; }

/** The sum CRC8H2F of AUTOSAR over the bytes after the first one and over the secret byte of the counter. */
export function sumOf(id, data) { let sum = 0xff; for (const byte of [...data.slice(1), PADS[id][data[1] & 15]]) { sum ^= byte; for (let i = 0; i < 8; i++) sum = (sum & 0x80 ? sum << 1 ^ 0x2f : sum << 1) & 0xff; } return sum ^ 0xff; }

/** A frame of eight bytes with its counter and its sum. @param values [[start, length, value], …] */
export function frameOf(id, count, values) { const data = Array(8).fill(0); for (const [start, length, value] of values) put(data, start, length, value); put(data, 8, 4, count & 15); data[0] = sumOf(id, data); return { id, isLong: false, length: 8, data }; }
