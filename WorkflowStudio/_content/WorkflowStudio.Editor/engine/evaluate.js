// Calculates the values of properties: the same calculation as PropertyEvaluator of WorkflowStudio.Timeline.
// tests/shared/evaluation-vectors.json holds both to the same numbers. No browser API here: the file is tested in Node.

const ITERATIONS = 40;

const coordinate = (a, b, t) => {
    const u = 1 - t;
    return 3 * u * u * t * a + 3 * u * t * t * b + t * t * t;
};

export function cubicBezier(x1, y1, x2, y2, x) {
    let low = 0, high = 1;
    for (let i = 0; i < ITERATIONS; i++) {
        const middle = (low + high) / 2;
        if (coordinate(x1, x2, middle) < x) low = middle; else high = middle;
    }
    return coordinate(y1, y2, (low + high) / 2);
}

function bounce(u) {
    const strength = 7.5625, step = 2.75;
    if (u < 1 / step) return strength * u * u;
    if (u < 2 / step) { u -= 1.5 / step; return strength * u * u + .75; }
    if (u < 2.5 / step) { u -= 2.25 / step; return strength * u * u + .9375; }
    u -= 2.625 / step;
    return strength * u * u + .984375;
}

function spring(u, swings, damping) {
    const at = x => 1 - Math.exp(-damping * x) * Math.cos(2 * Math.PI * swings * x);
    return at(u) + (1 - at(1)) * u;
}

export function ease(easing, u) {
    if (u <= 0) return 0;
    if (u >= 1) return 1;
    switch (easing.kind) {
        case 'hold': return 0;
        case 'bezier': return cubicBezier(easing.x1, easing.y1, easing.x2, easing.y2, u);
        case 'spring': return spring(u, easing.x1 > 0 ? easing.x1 : 1.5, easing.y1 > 0 ? easing.y1 : 6);
        case 'bounce': return bounce(u);
        default: return u;
    }
}

const lerp = (a, b, k) => a + (b - a) * k;
const colors = new Map();

/** Reads #rgb, #rrggbb or #rrggbbaa into four numbers from 0 to 255. */
export function parseColor(text) {
    let color = colors.get(text);
    if (color) return color;
    let digits = String(text).replace('#', '');
    if (digits.length <= 4) digits = [...digits].map(digit => digit + digit).join('');
    if (digits.length === 6) digits += 'ff';
    color = [0, 2, 4, 6].map(at => parseInt(digits.slice(at, at + 2), 16) || 0);
    if (colors.size > 4000) colors.clear();
    colors.set(text, color);
    return color;
}

export function formatColor([red, green, blue, alpha]) {
    const hex = value => value.toString(16).padStart(2, '0');
    return '#' + hex(red) + hex(green) + hex(blue) + (alpha >= 255 ? '' : hex(alpha));
}

export function mix(type, from, to, amount) {
    switch (type) {
        case 'number': return lerp(from, to, amount);
        case 'point': return [lerp(from[0], to[0], amount), lerp(from[1], to[1], amount)];
        case 'color': {
            const a = parseColor(from), b = parseColor(to);
            return formatColor(a.map((value, i) => Math.min(255, Math.max(0, Math.floor(lerp(value, b[i], amount) + .5)))));
        }
        default: return amount >= 1 ? to : from;
    }
}

function random(cell, seed) {
    let hash = (Math.imul(cell, 374761393) + Math.imul(seed, 668265263)) >>> 0;
    hash = Math.imul(hash ^ (hash >>> 13), 1274126177) >>> 0;
    hash = (hash ^ (hash >>> 16)) >>> 0;
    return hash / 4294967295 * 2 - 1;
}

function noise(x, seed) {
    const cell = Math.floor(x), part = x - cell, smooth = part * part * (3 - 2 * part);
    return lerp(random(cell, seed), random(cell + 1, seed), smooth);
}

function atKeyframes(keyframes, loop, type, time) {
    const first = keyframes[0], last = keyframes[keyframes.length - 1], length = last.time - first.time;
    if (loop && loop !== 'none' && length > 0 && time > last.time) {
        const passed = time - first.time, turn = Math.floor(passed / length), rest = passed - turn * length;
        time = first.time + (loop === 'pingPong' && turn % 2 === 1 ? length - rest : rest);
    }
    if (time <= first.time) return first.value;
    if (time >= last.time) return last.value;
    let index = 0;
    while (index < keyframes.length - 2 && keyframes[index + 1].time <= time) index++;
    const from = keyframes[index], to = keyframes[index + 1], span = to.time - from.time;
    return span <= 0 ? to.value : mix(type, from.value, to.value, ease(from.easing, (time - from.time) / span));
}

/** The value of a property at a time of the layer. */
export function evaluate(property, type, time) {
    const value = property.keyframes?.length ? atKeyframes(property.keyframes, property.loop, type, time) : property.value;
    const wiggle = property.wiggle;
    if (!wiggle) return value;
    const at = time * wiggle.frequency;
    if (typeof value === 'number') return value + wiggle.amplitude * noise(at, wiggle.seed);
    return Array.isArray(value)
        ? [value[0] + wiggle.amplitude * noise(at, wiggle.seed), value[1] + wiggle.amplitude * noise(at, wiggle.seed + 57)]
        : value;
}

let catalog = { layers: {}, effects: {} };

/** Takes the defaults and the types of the properties from the .NET side. */
export const setCatalog = value => { catalog = value; };
export const effectProperties = type => catalog.effects[type];

/** The value of a property of a layer at a time of the layer. */
export function valueOf(layer, key, time) {
    const known = catalog.layers[layer.kind]?.[key];
    if (!known) return undefined;
    const stored = layer.properties?.[key];
    return stored ? evaluate(stored, known.type, time) : known.default;
}

/** All the properties of a layer whose keys start with one of the prefixes, by their keys. */
export function valuesOf(layer, time, ...prefixes) {
    const values = {};
    for (const key in catalog.layers[layer.kind]) {
        if (prefixes.some(prefix => key.startsWith(prefix))) values[key] = valueOf(layer, key, time);
    }
    return values;
}

/** All the properties of an effect at a time of the layer. */
export function effectValues(effect, time) {
    const known = catalog.effects[effect.type], values = {};
    for (const key in known) {
        const stored = effect.properties?.[key];
        values[key] = stored ? evaluate(stored, known[key].type, time) : known[key].default;
    }
    return values;
}
