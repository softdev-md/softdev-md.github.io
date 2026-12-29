// Parts the shaders share.

export const VERTEX = `#version 300 es
in vec2 aPosition;
uniform mat4 uMatrix;
uniform vec4 uQuad;
out vec2 vUv;
void main() {
    vUv = aPosition;
    gl_Position = uMatrix * vec4(uQuad.xy + aPosition * uQuad.zw, 0.0, 1.0);
}`;

export const HEADER = `#version 300 es
precision highp float;
precision highp int;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTex;
uniform vec2 uSize;   // the texture in pixels
uniform vec4 uRect;   // the content of the layer in the texture: x, y, width, height from 0 to 1
uniform float uTime;  // the time of the layer
uniform float uScale; // pixels of the texture in a pixel of the layer
const float PI = 3.14159265358979;

vec2 content(vec2 uv) { return (uv - uRect.xy) / uRect.zw; }
vec2 fromContent(vec2 p) { return uRect.xy + p * uRect.zw; }
vec2 contentSize() { return uRect.zw * uSize; }
vec4 tex(vec2 uv) { return any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0))) ? vec4(0.0) : texture(uTex, uv); }
vec3 straight(vec4 c) { return c.a > 0.0001 ? c.rgb / c.a : vec3(0.0); }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec2 rotate(vec2 p, float degrees) { float a = radians(degrees); float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }

float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 hash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float noise3(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    vec2 a = i.xy + i.z * vec2(37.0, 17.0), b = a + vec2(37.0, 17.0);
    float low = mix(mix(hash(a), hash(a + vec2(1, 0)), f.x), mix(hash(a + vec2(0, 1)), hash(a + vec2(1, 1)), f.x), f.y);
    float high = mix(mix(hash(b), hash(b + vec2(1, 0)), f.x), mix(hash(b + vec2(0, 1)), hash(b + vec2(1, 1)), f.x), f.y);
    return mix(low, high, f.z);
}
float fbm(vec3 p, float octaves) {
    float sum = 0.0, weight = 0.5, total = 0.0;
    for (int i = 0; i < 8; i++) {
        float part = clamp(octaves - float(i), 0.0, 1.0);
        if (part <= 0.0) break;
        sum += noise3(p) * weight * part; total += weight * part;
        p = p * 2.03 + vec3(17.3, 9.1, 3.7); weight *= 0.5;
    }
    return total > 0.0 ? sum / total : 0.0;
}
vec3 toHsl(vec3 c) {
    float high = max(c.r, max(c.g, c.b)), low = min(c.r, min(c.g, c.b)), l = (high + low) * 0.5, d = high - low;
    if (d < 0.00001) return vec3(0.0, 0.0, l);
    float s = l > 0.5 ? d / max(2.0 - high - low, 0.00001) : d / max(high + low, 0.00001);
    float h = high == c.r ? (c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0) : high == c.g ? (c.b - c.r) / d + 2.0 : (c.r - c.g) / d + 4.0;
    return vec3(h / 6.0, s, l);
}
vec3 toRgb(vec3 hsl) {
    vec3 k = clamp(abs(mod(hsl.x * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
    return hsl.z + hsl.y * (k - 0.5) * (1.0 - abs(2.0 * hsl.z - 1.0));
}
`;

// The composite of a layer over what is under it. Both textures have premultiplied alpha and the size of the composition.
export const BLEND = `
uniform sampler2D uBase;
uniform int uMode;
float lum(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
float sat(vec3 c) { return max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b)); }
vec3 clipColor(vec3 c) {
    float l = lum(c), n = min(c.r, min(c.g, c.b)), x = max(c.r, max(c.g, c.b));
    if (n < 0.0) c = l + (c - l) * l / max(l - n, 0.00001);
    if (x > 1.0) c = l + (c - l) * (1.0 - l) / max(x - l, 0.00001);
    return c;
}
vec3 setLum(vec3 c, float l) { return clipColor(c + (l - lum(c))); }
vec3 setSat(vec3 c, float s) { float n = min(c.r, min(c.g, c.b)), x = max(c.r, max(c.g, c.b)); return x > n ? (c - n) * s / (x - n) : vec3(0.0); }
vec3 hardLight(vec3 b, vec3 s) { return mix(2.0 * b * s, 1.0 - 2.0 * (1.0 - b) * (1.0 - s), step(0.5, s)); }
vec3 blend(vec3 b, vec3 s) {
    if (uMode == 1) return min(b, s);
    if (uMode == 2) return b * s;
    if (uMode == 3) return mix(1.0 - min(vec3(1.0), (1.0 - b) / max(s, 0.00001)), vec3(1.0), step(1.0, b));
    if (uMode == 4) return max(b, s);
    if (uMode == 5) return b + s - b * s;
    if (uMode == 6) return mix(min(vec3(1.0), b / max(1.0 - s, 0.00001)), vec3(0.0), 1.0 - step(0.00001, b));
    if (uMode == 8) return hardLight(s, b);
    if (uMode == 9) {
        vec3 d = mix(((16.0 * b - 12.0) * b + 4.0) * b, sqrt(b), step(0.25, b));
        return mix(b - (1.0 - 2.0 * s) * b * (1.0 - b), b + (2.0 * s - 1.0) * (d - b), step(0.5, s));
    }
    if (uMode == 10) return hardLight(b, s);
    if (uMode == 11) return abs(b - s);
    if (uMode == 12) return b + s - 2.0 * b * s;
    if (uMode == 13) return setLum(setSat(s, sat(b)), lum(b));
    if (uMode == 14) return setLum(setSat(b, sat(s)), lum(b));
    if (uMode == 15) return setLum(s, lum(b));
    if (uMode == 16) return setLum(b, lum(s));
    return s;
}
void main() {
    vec4 base = texture(uBase, vUv), top = texture(uTex, vUv);
    if (uMode == 7) { outColor = vec4(base.rgb + top.rgb, base.a + top.a * (1.0 - base.a)); return; }
    vec3 mixed = blend(clamp(straight(base), 0.0, 1.0), clamp(straight(top), 0.0, 1.0));
    outColor = vec4(top.rgb * (1.0 - base.a) + base.rgb * (1.0 - top.a) + mixed * base.a * top.a, base.a + top.a * (1.0 - base.a));
}`;

export const BLEND_MODES = ['normal', 'darken', 'multiply', 'colorBurn', 'lighten', 'screen', 'colorDodge', 'add', 'overlay', 'softLight', 'hardLight',
    'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'];
