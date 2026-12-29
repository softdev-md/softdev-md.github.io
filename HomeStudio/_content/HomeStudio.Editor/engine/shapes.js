// Every thing of the library as simple parts. The plan draws them from above, the scene in three dimensions, so both always agree.
// A thing stands around its middle: x to the right, z to the front, y upwards from its bottom; its back, which goes to a wall, is at -z.
const box = (x, y, z, w, h, d, color, more) => ({ form: 'box', x, y, z, w, h, d, color, ...more });
const cylinder = (x, y, z, r, h, color, more) => ({ form: 'cylinder', x, y, z, w: r * 2, h, d: r * 2, color, ...more });
const cone = (x, y, z, r, h, color, more) => ({ form: 'cone', x, y, z, w: r * 2, h, d: r * 2, color, ...more });
const ball = (x, y, z, w, h, d, color, more) => ({ form: 'ball', x, y, z, w, h, d, color, ...more });

const clamp = value => Math.max(0, Math.min(255, Math.round(value)));
/** A lighter (above 0) or a darker colour. */
export function shade(color, amount) {
    const value = parseInt(color.slice(1, 7), 16), mix = channel => clamp(amount > 0 ? channel + (255 - channel) * amount : channel * (1 + amount));
    return '#' + ((mix(value >> 16) << 16) | (mix(value >> 8 & 255) << 8) | mix(value & 255)).toString(16).padStart(6, '0');
}

const METAL = '#8d959e', DARK = '#33383f', WHITE = '#f3f4f6', SOIL = '#4b3626', LEAF = '#4f9a48', WOOD = '#a77f58';
const legs = (w, d, h, size, color) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => box(x * (w - size) / 2, 0, z * (d - size) / 2, size, h, size, color));
// The same numbers every time: the leaves of a bed must not jump when the bed is drawn again.
const random = seed => { let state = seed * 9301 + 49297; return () => (state = (state * 9301 + 49297) % 233280) / 233280; };

function plants(w, d, top, step, height, color, seed = 1) {
    const next = random(seed), across = Math.max(1, Math.min(14, Math.round(w / step))), deep = Math.max(1, Math.min(8, Math.round(d / step))), parts = [];
    for (let i = 0; i < across; i++) for (let j = 0; j < deep; j++) {
        const size = step * (.75 + next() * .4), tall = height * (.7 + next() * .5);
        parts.push(ball((i + .5) * w / across - w / 2, top + tall / 2, (j + .5) * d / deep - d / 2, size, tall, size, shade(color, next() * .3 - .15), { rough: true }));
    }
    return parts;
}

const shapes = {
    building: (w, d, h, c) => [box(0, 0, 0, w, h, d, c)],
    sensor: (w, d, h, c) => [box(0, 0, 0, w, h, d, c), cylinder(0, h, 0, Math.min(w, d) * .22, h * .3, '#4d90ff', { role: 'glow' })],
    probe: (w, d, h, c) => [cylinder(0, 0, 0, w * .16, h, METAL), box(0, h * .75, 0, w, h * .3, d * .6, c)],
    station: (w, d, h, c) => [cylinder(0, 0, 0, .025, h * .82, METAL), box(0, h * .55, 0, w * .4, h * .14, d * .4, c), cylinder(0, h * .82, 0, .02, h * .1, METAL), box(0, h * .92, 0, w, .02, .05, DARK, { role: 'spin', axis: 'y' }), ball(-w * .45, h * .94, 0, .08, .08, .08, c), ball(w * .45, h * .94, 0, .08, .08, .08, c)],
    panel: (w, d, h, c) => [box(0, 0, 0, w, h, d, c), box(0, h * .12, d / 2, w * .82, h * .76, .006, shade(c, -.12))],
    heater: (w, d, h, c) => [box(0, 0, 0, w, h, d, c), ...[.25, .5, .75].map(y => box(0, h * y, d / 2, w * .86, h * .06, .01, '#7d3b2c', { role: 'heat' }))],
    radiator: (w, d, h, c) => Array.from({ length: Math.max(3, Math.min(24, Math.round(w / .08))) }, (_, i, all = Math.max(3, Math.min(24, Math.round(w / .08)))) => box((i + .5) * w / all - w / 2, 0, 0, w / all * .8, h, d, c, { role: 'heat' })),
    mat: (w, d, h, c) => [box(0, 0, 0, w, h, d, shade(c, .2), { opacity: .5 }), ...Array.from({ length: Math.min(24, Math.max(2, Math.round(d / .15))) }, (_, i, n = Math.min(24, Math.max(2, Math.round(d / .15)))) => box(0, h, (i + .5) * d / n - d / 2, w * .94, .008, .025, c, { role: 'heat' }))],
    gun: (w, d, h, c) => [box(0, h * .18, 0, w, h * .7, d, c), cylinder(-w * .3, 0, 0, h * .12, h * .2, DARK), cylinder(w * .3, 0, 0, h * .12, h * .2, DARK), box(0, h * .3, d / 2, w * .7, h * .45, .012, DARK, { role: 'heat' }), box(0, h * .88, 0, w * .5, h * .08, d * .1, DARK)],
    conditioner: (w, d, h, c) => [box(0, 0, 0, w, h, d, c), box(0, h * .06, d / 2, w * .88, h * .16, .02, shade(c, -.35), { role: 'cool' })],
    fan: (w, d, h, c) => [box(0, 0, 0, w, h, d * .5, shade(c, -.1)), cylinder(0, h / 2, d * .25, Math.min(w, h) * .45, d * .3, DARK, { lie: true }), ...[0, 60, 120].map(turn => box(0, h / 2, d * .42, Math.min(w, h) * .82, .05, .02, c, { role: 'spin', axis: 'z', turn }))],
    vent: (w, d, h, c) => [box(0, 0, 0, w, .02, d, METAL, { opacity: .5 }), box(0, .02, 0, w, Math.max(h, .03), d, c, { role: 'tilt', opacity: .55 })],
    screen: (w, d, h, c) => [cylinder(0, 0, -d / 2, .04, w, METAL, { across: true }), box(0, 0, 0, w, h, d, c, { role: 'drop', axis: 'z', opacity: .8 })],
    tank: (w, d, h, c) => [cylinder(0, 0, 0, Math.min(w, d) / 2, h, c, { opacity: .45 }), cylinder(0, h * .02, 0, Math.min(w, d) * .47, h * .94, '#2f7fe0', { role: 'water' }), cylinder(0, h, 0, Math.min(w, d) * .2, h * .05, DARK)],
    valve: (w, d, h, c) => [cylinder(0, h * .15, 0, h * .14, w * 1.4, METAL, { across: true }), box(0, h * .3, 0, w * .7, h * .5, d * .7, c), cylinder(0, h * .8, 0, w * .4, h * .1, shade(c, -.2))],
    well: (w, d, h, c) => [cylinder(0, 0, 0, w / 2, h * .55, c), cylinder(0, h * .55, 0, w * .38, .02, '#1f3a4d'), box(-w * .42, h * .5, 0, .06, h, .06, WOOD), box(w * .42, h * .5, 0, .06, h, .06, WOOD), box(0, h * 1.45, 0, w, .06, d * .7, shade(WOOD, -.2))],
    pump: (w, d, h, c) => [box(0, 0, 0, w, h * .1, d, DARK), cylinder(-w * .1, h * .5, 0, h * .32, w * .6, c, { across: true }), cylinder(w * .3, h * .5, 0, h * .26, w * .25, METAL, { across: true }), box(0, h * .8, 0, w * .25, h * .2, d * .3, DARK)],
    drip: (w, d, h, c) => [cylinder(0, 0, 0, Math.max(d / 2, .02), w, c, { across: true }), ...Array.from({ length: Math.min(20, Math.max(2, Math.round(w / .3))) }, (_, i, n = Math.min(20, Math.max(2, Math.round(w / .3)))) => ball((i + .5) * w / n - w / 2, d / 2, d / 2, .035, .035, .035, '#4d90ff', { role: 'glow' }))],
    sprinkler: (w, d, h, c) => [cylinder(0, 0, 0, w * .2, h * .8, c), cylinder(0, h * .8, 0, w * .45, h * .2, shade(c, .2), { role: 'spin', axis: 'y' })],
    lamp: (w, d, h, c) => [cylinder(0, h * .4, 0, w * .42, h * .6, METAL), cylinder(0, 0, 0, w / 2, h * .4, c, { role: 'glow' })],
    floorLamp: (w, d, h, c) => [cylinder(0, 0, 0, w * .42, .03, DARK), cylinder(0, 0, 0, .015, h * .8, DARK), cone(0, h * .78, 0, w / 2, h * .22, c, { role: 'glow', cut: .6 })],
    tube: (w, d, h, c) => [box(0, h * .4, 0, w, h * .6, d, WHITE), box(0, 0, 0, w * .96, h * .4, d * .7, c, { role: 'glow' })],
    post: (w, d, h, c) => [cylinder(0, 0, 0, w * .2, h * .75, DARK), cylinder(0, h * .72, 0, w * .4, h * .2, c, { role: 'glow' }), cylinder(0, h * .92, 0, w * .5, h * .05, DARK)],
    solar: (w, d, h, c) => [box(0, h * .4, 0, w, .04, d * 1.08, c, { lean: .42, shine: true }), ...[-1, 1].map(x => box(x * w * .4, 0, -d * .35, .05, h * .75, .05, METAL)), ...[-1, 1].map(x => box(x * w * .4, 0, d * .35, .05, h * .2, .05, METAL))],
    curtain: (w, d, h, c) => [cylinder(0, h, 0, .02, w * 1.06, METAL, { across: true }), box(0, 0, 0, w, h, d * .6, c, { role: 'drop', axis: 'x', opacity: .92 })],
    gate: (w, d, h, c) => [box(-w / 2 - .06, 0, 0, .12, h * 1.05, .12, DARK), box(w / 2 + .06, 0, 0, .12, h * 1.05, .12, DARK), box(0, .06, 0, w, h * .92, d * .6, c, { role: 'slide' })],
    shutter: (w, d, h, c) => [box(0, h, 0, w * 1.05, .3, d * 2.4, METAL), box(0, 0, 0, w, h, d, c, { role: 'lift' })],
    camera: (w, d, h, c) => [box(0, h * .5, -d * .4, w * .4, h * .5, d * .2, METAL), box(0, 0, 0, w, h, d * .8, c), cylinder(0, h / 2, d * .42, h * .3, .03, '#15181c', { lie: true })],
    bed: (w, d, h, c) => [box(0, 0, 0, w, h * .7, d, shade(WOOD, -.1)), box(0, h * .7, 0, w - .08, .03, d - .08, SOIL), ...plants(w - .16, d - .16, h * .72, Math.max(.32, Math.min(w, d) * .38), Math.max(.35, h * 1.3), c)],
    plantRack: (w, d, h, c) => [...legs(w, d, h, .04, METAL), ...[.12, .4, .68].flatMap(y => [box(0, h * y, 0, w, .04, d, WHITE), ...plants(w * .94, d * .8, h * y + .04, .22, .18, c, y * 100)])],
    pot: (w, d, h, c) => [cone(0, 0, 0, w * .38, h * .35, '#b5694a', { cut: -.75 }), ball(0, h * .66, 0, w, h * .68, d, c, { rough: true })],
    tree: (w, d, h, c) => [cylinder(0, 0, 0, w * .055, h * .5, '#6b4a30'), ball(0, h * .66, 0, w * .82, h * .56, d * .82, c, { rough: true }), ball(-w * .22, h * .56, d * .12, w * .52, h * .36, d * .52, shade(c, -.12), { rough: true }), ball(w * .22, h * .6, -d * .14, w * .5, h * .38, d * .5, shade(c, .1), { rough: true })],
    conifer: (w, d, h, c) => [cylinder(0, 0, 0, w * .05, h * .2, '#5d4230'), ...[[.12, 1, .42], [.36, .76, .38], [.6, .5, .4]].map(([y, r, t], i) => cone(0, h * y, 0, w / 2 * r, h * t, shade(c, i * .07)))],
    shrub: (w, d, h, c) => [ball(0, h * .45, 0, w * .8, h * .9, d * .8, c, { rough: true }), ball(w * .22, h * .36, d * .16, w * .52, h * .68, d * .52, shade(c, .12), { rough: true }), ball(-w * .22, h * .34, -d * .14, w * .5, h * .64, d * .5, shade(c, -.1), { rough: true })],
    flowers: (w, d, h, c) => [box(0, 0, 0, w, h * .25, d, SOIL), ...plants(w, d, h * .2, .34, h * .8, LEAF, 3), ...plants(w * .94, d * .9, h * .7, .3, h * .35, c, 7)],
    sofa: (w, d, h, c) => [box(0, h * .08, 0, w, h * .4, d, c), box(0, h * .3, -d * .38, w, h * .7, d * .24, shade(c, -.08)), ...[-1, 1].map(x => box(x * (w / 2 - .09), h * .1, 0, .18, h * .6, d, shade(c, -.14))), ...Array.from({ length: w > 1.4 ? 2 : 1 }, (_, i, n = w > 1.4 ? 2 : 1) => box(((i + .5) / n - .5) * (w - .4), h * .46, d * .1, (w - .42) / n, h * .1, d * .7, shade(c, .14)))],
    sleep: (w, d, h, c) => [box(0, 0, 0, w, h * .5, d, shade(WOOD, -.05)), box(0, h * .5, .02, w * .96, h * .4, d * .95, WHITE), box(0, h * .86, d * .14, w * .98, h * .14, d * .68, c), box(0, 0, -d / 2 + .03, w, h * 1.9, .06, shade(WOOD, -.15)), ...(w > 1.3 ? [-.24, .24] : [0]).map(x => box(x * w, h * .9, -d * .36, w > 1.3 ? w * .42 : w * .7, h * .2, d * .17, '#ffffff'))],
    table: (w, d, h, c) => [box(0, h - .04, 0, w, .04, d, c), ...legs(w * .94, d * .92, h - .04, .06, shade(c, -.2))],
    chair: (w, d, h, c) => [box(0, h * .5, 0, w, .04, d, c), box(0, h * .5, -d / 2 + .02, w, h * .5, .04, shade(c, -.1)), ...legs(w, d, h * .5, .035, shade(c, -.25))],
    desk: (w, d, h, c) => [box(0, h - .04, 0, w, .04, d, c), box(-w / 2 + .03, 0, 0, .05, h - .04, d * .94, shade(c, -.15)), box(w * .36, 0, 0, w * .26, h - .04, d * .9, shade(c, -.12)), box(-w * .06, h + .1, -d * .22, w * .4, .3, .03, DARK), box(-w * .06, h, -d * .22, .06, .12, .1, DARK)],
    cabinet: (w, d, h, c) => [box(0, 0, 0, w, h, d, c), ...Array.from({ length: Math.max(1, Math.round(w / .6)) }, (_, i, n = Math.max(1, Math.round(w / .6))) => box(((i + .5) / n - .5) * w, h * .03, d / 2, w / n * .95, h * .94, .012, shade(c, .15)))],
    shelf: (w, d, h, c) => [box(-w / 2 + .015, 0, 0, .03, h, d, c), box(w / 2 - .015, 0, 0, .03, h, d, c), ...Array.from({ length: 6 }, (_, i) => box(0, i * (h - .03) / 5, 0, w, .03, d, c)), ...[0, 1, 2, 3].map(i => box((i % 2 ? .1 : -.12) * w, i * (h - .03) / 5 + .03, 0, w * .56, h * .12, d * .7, ['#7a8fb0', '#b0705f', '#7f9a74', '#c4a868'][i]))],
    tv: (w, d, h, c) => [box(0, 0, 0, w, h, d, c), box(0, .02, d / 2, w * .97, h * .94, .006, '#1b2b44', { shine: true })],
    kitchen: (w, d, h, c) => [box(0, 0, 0, w, h - .04, d, c), box(0, h - .04, 0, w, .04, d + .02, '#55595f'), box(-w * .26, h, 0, .5, .006, d * .62, METAL), box(w * .22, h, 0, .56, .008, d * .78, '#17191c', { shine: true }), ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => cylinder(w * .22 + x * .14, h + .008, z * d * .18, .075, .003, '#6b2f26')), box(0, h + .6, -d * .22, w, .65, d * .5, shade(c, .12), { opacity: .96 })],
    sink: (w, d, h, c) => [box(0, 0, 0, w * .8, h * .8, d * .8, '#cfc4b4'), box(0, h * .8, 0, w, h * .2, d, c), ball(0, h, d * .05, w * .7, .06, d * .6, '#cfd8df'), cylinder(0, h, -d * .36, .02, .16, METAL)],
    toilet: (w, d, h, c) => [box(0, h * .4, -d * .38, w * .94, h * .6, d * .24, c), ball(0, h * .34, d * .12, w, h * .34, d * .7, c), cylinder(0, 0, d * .05, w * .3, h * .3, c), ball(0, h * .47, d * .12, w * .74, .03, d * .5, '#bfd3df')],
    bath: (w, d, h, c) => [box(0, 0, 0, w, h, d, c), ball(0, h, 0, w * .88, .08, d * .78, '#a9cfe2'), cylinder(-w * .42, h, 0, .02, .14, METAL)],
    shower: (w, d, h, c) => [box(0, 0, 0, w, .08, d, WHITE), box(w / 2 - .01, .08, 0, .015, h * .95, d, c, { opacity: .28 }), box(0, .08, d / 2 - .01, w, h * .95, .015, c, { opacity: .28 }), cylinder(-w * .36, .08, -d * .36, .015, h * .95, METAL), cylinder(-w * .2, h * .96, -d * .2, .1, .02, METAL)],
    washer: (w, d, h, c) => [box(0, 0, 0, w, h, d, c), cylinder(0, h * .46, d / 2, w * .32, .03, '#3d4650', { lie: true }), box(0, h * .86, d / 2, w * .9, h * .1, .01, shade(c, -.2))],
    car: (w, d, h, c) => [box(0, h * .2, 0, w, h * .38, d, c), box(0, h * .56, d * .04, w * .84, h * .42, d * .5, shade(c, -.1)), box(0, h * .62, d * .04, w * .86, h * .28, d * .44, '#1d2a36', { shine: true }), box(0, h * .6, d * .04, w * .7, h * .3, d * .52, '#1d2a36', { shine: true }), ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => cylinder(x * w * .44, h * .22, z * d * .31, h * .22, .2, '#17181b', { across: true })), ...[-1, 1].map(x => box(x * w * .36, h * .42, -d / 2, w * .18, h * .08, .02, '#fff6d8'))],
    pool: (w, d, h, c) => [box(0, 0, 0, w + .5, h * .6, d + .5, '#d9d4c8'), box(0, h * .6, 0, w, .02, d, c, { shine: true })],
    gazebo: (w, d, h, c) => [box(0, 0, 0, w, .1, d, shade(c, .15)), ...legs(w * .92, d * .92, h * .72, .12, c), cone(0, h * .72, 0, Math.min(w, d) * .74, h * .28, shade(c, -.25), { sides: 4 })],
    bench: (w, d, h, c) => [...[-.12, .06, .24].map(z => box(0, h * .5, z * d * 1.4, w, .035, d * .2, c)), ...[.68, .86].map(y => box(0, h * y, -d * .42, w, h * .1, .03, c)), ...[-1, 1].map(x => box(x * w * .4, 0, 0, .06, h * .5, d * .8, DARK))],
    crate: (w, d, h, c) => [box(0, 0, 0, w, h, d, c), ...[-1, 1].flatMap(side => Array.from({ length: Math.max(3, Math.min(18, Math.round(d / .35))) }, (_, i, n = Math.max(3, Math.min(18, Math.round(d / .35)))) => box(side * w / 2, h * .04, ((i + .5) / n - .5) * d, .03, h * .92, d / n * .45, shade(c, -.16))))],
    rack: (w, d, h, c) => [...[-1, 1].flatMap(x => [-1, 1].map(z => box(x * (w / 2 - .05), 0, z * (d / 2 - .05), .1, h, .1, '#2f5f9e'))), ...Array.from({ length: Math.max(1, Math.round(h / 1.7)) }, (_, i) => i).flatMap(i => [...[-1, 1].map(z => box(0, .1 + i * 1.6, z * (d / 2 - .06), w, .12, .06, c)), ...[-1, 1].map(x => box(x * w * .24, .24 + i * 1.6, 0, w * .4, 1.02, d * .84, i % 2 ^ x > 0 ? '#c9a878' : '#bf9560'))])],
    pallet: (w, d, h, c) => [box(0, 0, 0, w, .14, d, shade(WOOD, -.1)), box(0, .14, 0, w * .94, h - .14, d * .94, c), box(0, h * .5, 0, w * .95, h * .05, d * .95, shade(c, -.2))],
    forklift: (w, d, h, c) => [box(0, h * .12, d * .12, w, h * .34, d * .5, c), box(0, h * .46, d * .26, w * .8, h * .12, d * .2, DARK), ...legs(w * .9, d * .42, h, .05, DARK), box(0, h * .97, 0, w * .9, .04, d * .42, DARK), ...[-1, 1].map(x => box(x * w * .24, h * .02, -d * .34, w * .12, .05, d * .34, METAL)), box(0, 0, -d * .16, w * .7, h * .9, .08, METAL), ...[[-1, -.05], [1, -.05], [1, .3], [-1, .3]].map(([x, z]) => cylinder(x * w * .42, h * .12, z * d, h * .12, .16, '#17181b', { across: true }))],
    conveyor: (w, d, h, c) => [box(0, h * .82, 0, w, h * .14, d, '#23272c'), ...[-1, 1].map(z => box(0, h * .78, z * d * .5, w, h * .22, .05, c)), ...[-1, 0, 1].flatMap(x => [-1, 1].map(z => box(x * w * .44, 0, z * d * .42, .07, h * .8, .07, METAL))), ...[-.3, .05, .36].map(x => box(x * w, h * .96, 0, .42, .32, .4, '#c9a878', { role: 'ride', length: w }))],
    machine: (w, d, h, c) => [box(0, 0, 0, w, h * .55, d, shade(c, -.2)), box(-w * .14, h * .55, 0, w * .7, h * .42, d * .8, c), box(-w * .14, h * .62, d * .4, w * .5, h * .26, .01, '#b9dfe8', { shine: true }), box(w * .36, h * .6, d * .3, w * .16, h * .3, .1, DARK), cylinder(w * .36, h * .97, 0, .04, h * .14, '#43c06d', { role: 'glow' })],
};

const known = new Map();

/** The parts of a thing by its form, its size and its colour. */
export function partsOf(shape, width, depth, height, color) {
    const key = `${shape}|${width}|${depth}|${height}|${color}`;
    if (!known.has(key)) {
        if (known.size > 900) known.clear();
        known.set(key, (shapes[shape] ?? shapes.crate)(width, depth, height, color));
    }
    return known.get(key);
}

export const shapeNames = Object.keys(shapes);
