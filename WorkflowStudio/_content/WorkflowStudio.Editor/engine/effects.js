// The effects: one shader each, or a small chain of passes. A name and its properties are described in EffectCatalog of WorkflowStudio.Timeline;
// a property is the uniform of the same name: numbers are floats, points vec2, colours vec4 (straight alpha, 0 to 1), flags and choices int.

const colorBody = body => `void main() { vec4 source = texture(uTex, vUv); vec3 c = straight(source); ${body} outColor = vec4(clamp(c, 0.0, 1.0) * source.a, source.a); }`;
const wipeBody = body => `void main() { float visible = 1.0; vec2 p = content(vUv); ${body} outColor = texture(uTex, vUv) * clamp(visible, 0.0, 1.0); }`;
// A generated picture takes the shape of the layer: it is painted where the layer is opaque.
const paintBody = body => `void main() { vec4 source = texture(uTex, vUv); vec2 p = content(vUv); vec4 paint = vec4(0.0); ${body}
    outColor = vec4(paint.rgb * paint.a * source.a + source.rgb * (1.0 - paint.a), source.a); }`;
const addBody = body => `void main() { vec4 source = texture(uTex, vUv); vec2 p = content(vUv); vec4 paint = vec4(0.0); ${body}
    outColor = vec4(source.rgb + paint.rgb * paint.a * source.a, source.a); }`;

const SHADERS = {
    directionalBlur: `void main() { vec4 sum = vec4(0.0); vec2 way = rotate(vec2(length_ * uScale, 0.0), angle) / uSize;
        for (int i = 0; i < 48; i++) sum += tex(vUv + way * (float(i) / 47.0 - 0.5)); outColor = sum / 48.0; }`,
    zoomBlur: `void main() { vec2 middle = fromContent(center / 100.0), way = (vUv - middle) * amount / 100.0; vec4 sum = vec4(0.0); float shift = hash(vUv * uSize) / 40.0;
        for (int i = 0; i < 40; i++) sum += tex(vUv - way * (float(i) / 40.0 + shift - 0.5)); outColor = sum / 40.0; }`,
    spinBlur: `void main() { vec2 middle = fromContent(center / 100.0) * uSize, way = vUv * uSize - middle; vec4 sum = vec4(0.0);
        for (int i = 0; i < 40; i++) sum += tex((middle + rotate(way, amount * (float(i) / 39.0 - 0.5))) / uSize); outColor = sum / 40.0; }`,
    sharpen: `void main() { vec2 e = uScale / uSize; vec4 c = texture(uTex, vUv);
        vec4 around = (tex(vUv + vec2(e.x, 0)) + tex(vUv - vec2(e.x, 0)) + tex(vUv + vec2(0, e.y)) + tex(vUv - vec2(0, e.y))) * 0.25;
        outColor = vec4(clamp(c.rgb + (c.rgb - around.rgb) * amount / 50.0, 0.0, c.a), c.a); }`,

    colorCorrection: colorBody(`
        c *= exp2(exposure);
        c += vec3(temperature, tint * -0.5, -temperature) * vec3(0.0012, 0.002, 0.0012) + vec3(tint, 0.0, tint) * 0.0006;
        float l = luma(c);
        c += (highlights / 250.0) * smoothstep(0.4, 1.0, l) + (shadows / 250.0) * (1.0 - smoothstep(0.0, 0.6, l));
        c = (c - 0.5) * (contrast >= 0.0 ? 1.0 + contrast / 60.0 : 1.0 + contrast / 100.0) + 0.5;
        l = luma(c);
        float colorful = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
        c = mix(vec3(l), c, 1.0 + saturation / 100.0 + vibrance / 100.0 * (1.0 - clamp(colorful, 0.0, 1.0)));`),
    hueSaturation: colorBody(`vec3 h = toHsl(clamp(c, 0.0, 1.0)); h.x = fract(h.x + hue / 360.0); h.y = clamp(h.y * (1.0 + saturation / 100.0), 0.0, 1.0);
        c = toRgb(h); c = lightness >= 0.0 ? mix(c, vec3(1.0), lightness / 100.0) : c * (1.0 + lightness / 100.0);`),
    levels: colorBody(`c = pow(clamp((c * 255.0 - black) / max(white - black, 1.0), 0.0, 1.0), vec3(1.0 / gamma)); c = mix(vec3(outBlack), vec3(outWhite), c) / 255.0;`),
    lift: colorBody(`float l = luma(c); c += (shadows.rgb - 0.5) * (1.0 - smoothstep(0.0, 0.5, l)) + (midtones.rgb - 0.5) * (1.0 - abs(l * 2.0 - 1.0)) + (highlights.rgb - 0.5) * smoothstep(0.5, 1.0, l);`),
    tint: colorBody(`c = mix(c, mix(dark.rgb, light.rgb, luma(c)), amount / 100.0);`),
    fill: colorBody(`c = mix(c, color.rgb, amount / 100.0);`),
    invert: colorBody(`c = mix(c, 1.0 - c, amount / 100.0);`),
    posterize: colorBody(`float n = floor(levels) - 1.0; c = floor(c * n + 0.5) / n;`),

    lightSweep: `void main() { vec4 source = texture(uTex, vUv); vec2 size = contentSize(), p = rotate((content(vUv) - 0.5) * size, -angle);
        float reach = abs(size.x * cos(radians(angle))) + abs(size.y * sin(radians(angle))), at = p.x / max(reach, 1.0) + 0.5, d = abs(at - position / 100.0) / (width / 200.0);
        float light = pow(max(0.0, 1.0 - d), 1.6) * intensity / 100.0; outColor = vec4(source.rgb + color.rgb * light * source.a, source.a); }`,
    lightRays: `void main() { vec4 source = texture(uTex, vUv); vec2 middle = fromContent(center / 100.0), way = (middle - vUv) * length_ / 100.0 / 60.0, at = vUv + way * hash(vUv * uSize); vec3 sum = vec3(0.0); float weight = 1.0;
        for (int i = 0; i < 60; i++) { vec4 s = tex(at); sum += s.rgb * smoothstep(threshold / 100.0, threshold / 100.0 + 0.3, luma(s.rgb)) * weight; weight *= 0.965; at += way; }
        vec3 light = sum / 22.0 * intensity / 100.0; outColor = vec4(source.rgb + light, max(source.a, min(1.0, luma(light)))); }`,
    lightLeak: addBody(`float t = uTime * speed / 100.0; vec2 q = p * 1.3; float a = fbm(vec3(q + vec2(t * 0.6, seed), t * 0.5), 3.0), b = fbm(vec3(q * 1.7 - t * 0.4, t * 0.4 + seed), 3.0);
        float edge = pow(clamp(abs(p.x - 0.5) * 2.0, 0.0, 1.0), 1.5); float light = smoothstep(0.45, 0.95, a * 0.8 + edge * 0.45); paint = vec4(mix(color.rgb, vec3(1.0, 0.85, 0.6), b * light), light * intensity / 100.0);`),

    vignette: `void main() { vec4 source = texture(uTex, vUv); float d = length((content(vUv) - 0.5) * 2.0) / 1.4142, start = size / 100.0, k = smoothstep(start, start + softness / 100.0, d);
        outColor = amount >= 0.0 ? vec4(source.rgb * (1.0 - k * amount / 100.0), source.a) : vec4(mix(source.rgb, vec3(source.a), k * -amount / 100.0), source.a); }`,
    grain: `void main() { vec4 source = texture(uTex, vUv); vec2 cell = floor(vUv * uSize / (size * uScale)); float frame = animated == 1 ? floor(uTime * 24.0) : 0.0;
        float n = hash(cell + frame * vec2(12.7, 31.3)) + hash(cell * 1.3 + frame * vec2(5.1, 7.9)) - 1.0; outColor = vec4(clamp(source.rgb + n * amount / 180.0 * source.a, 0.0, source.a), source.a); }`,
    glitch: `void main() { float frame = floor(uTime * speed) + seed * 13.0, power = amount / 100.0; vec2 p = content(vUv); float row = floor(p.y * blocks), r = hash(vec2(row, frame));
        float shift = r > 1.0 - power * 0.7 ? (hash(vec2(row, frame + 7.0)) - 0.5) * power * 0.4 : 0.0; vec2 cell = floor(p * vec2(blocks * 0.4, blocks));
        if (hash(cell + frame) > 1.0 - power * 0.12) shift += (hash(cell - frame) - 0.5) * 0.3 * power;
        float split = power * 0.02 * (hash(vec2(frame, 3.0)) + 0.4); vec2 uv = vUv + vec2(shift, 0.0) * uRect.zw;
        vec4 a = tex(uv + vec2(split, 0) * uRect.zw), b = tex(uv), c = tex(uv - vec2(split, 0) * uRect.zw); outColor = vec4(a.r, b.g, c.b, max(b.a, max(a.a, c.a))); }`,
    chromaticAberration: `void main() { vec2 way = radial == 1 ? (content(vUv) - 0.5) * 2.0 * amount * uScale / uSize : rotate(vec2(amount * uScale, 0.0), angle) / uSize;
        vec2 lo = uRect.xy, hi = uRect.xy + uRect.zw; // a straight edge of a picture gets no fringe
        vec4 a = tex(clamp(vUv + way, min(lo, vUv), max(hi, vUv))), b = tex(vUv), c = tex(clamp(vUv - way, min(lo, vUv), max(hi, vUv))); outColor = vec4(a.r, b.g, c.b, max(b.a, max(a.a, c.a))); }`,
    pixelate: `void main() { vec2 cell = vec2(size * uScale) / uSize, origin = uRect.xy; vec4 sum = vec4(0.0); vec2 corner = origin + floor((vUv - origin) / cell) * cell;
        for (int i = 0; i < 16; i++) sum += tex(corner + cell * (vec2(i % 4, i / 4) + 0.5) / 4.0); outColor = sum / 16.0; }`,
    halftone: `void main() { vec4 source = texture(uTex, vUv); float step_ = size * uScale; vec2 p = rotate(vUv * uSize, angle), cell = (floor(p / step_) + 0.5) * step_; vec4 s = tex(rotate(cell, -angle) / uSize);
        float r = sqrt(1.0 - clamp(luma(straight(s)), 0.0, 1.0)) * step_ * 0.72, k = smoothstep(r + 0.75, r - 0.75, length(p - cell)); outColor = vec4(mix(paper.rgb, ink.rgb, k) * source.a, source.a); }`,
    edges: `void main() { vec2 e = 1.2 * uScale / uSize; vec4 source = texture(uTex, vUv);
        #define L(x, y) (luma(tex(vUv + vec2(x, y) * e).rgb) + tex(vUv + vec2(x, y) * e).a * 0.5)
        float a = L(-1, -1), b = L(0, -1), c = L(1, -1), d = L(-1, 0), f = L(1, 0), g = L(-1, 1), h = L(0, 1), i = L(1, 1);
        float k = clamp(length(vec2(c + 2.0 * f + i - a - 2.0 * d - g, g + 2.0 * h + i - a - 2.0 * b - c)) * strength / 300.0, 0.0, 1.0); vec4 under = source * original / 100.0;
        outColor = vec4(color.rgb * k + under.rgb * (1.0 - k), k + under.a * (1.0 - k)); }`,
    scanlines: `void main() { vec2 p = content(vUv) * 2.0 - 1.0; p *= 1.0 + curvature / 100.0 * 0.25 * dot(p.yx, p.yx); vec2 uv = fromContent(p * 0.5 + 0.5); if (curvature > 0.0 && any(greaterThan(abs(p), vec2(1.0)))) { outColor = vec4(0.0); return; }
        vec4 source = tex(uv); float k = 0.5 + 0.5 * sin(uv.y * uSize.y / (size * uScale) * 2.0 * PI); outColor = vec4(source.rgb * (1.0 - k * amount / 100.0), source.a); }`,

    wave: `void main() { vec2 p = rotate(vUv * uSize, -angle); p.y += sin(p.x / (length_ * uScale) * 2.0 * PI + uTime * speed / 100.0 * 2.0 * PI) * height * uScale; outColor = tex(rotate(p, angle) / uSize); }`,
    lens: `void main() { vec2 size = contentSize(), p = (content(vUv) - 0.5) * size / max(size.x, size.y) * 2.0; float r = dot(p, p); p *= (1.0 + amount / 100.0 * r) * 100.0 / zoom; outColor = tex(fromContent(p * max(size.x, size.y) / size / 2.0 + 0.5)); }`,
    twirl: `void main() { vec2 size = contentSize(), middle = center / 100.0 * size, p = content(vUv) * size - middle; float reach = radius / 100.0 * max(size.x, size.y), k = 1.0 - clamp(length(p) / max(reach, 1.0), 0.0, 1.0);
        outColor = tex(fromContent((rotate(p, angle * k * k) + middle) / size)); }`,
    turbulence: `void main() { vec2 p = vUv * uSize / (size * uScale); float t = uTime * speed / 100.0; vec2 way = vec2(fbm(vec3(p, t + seed), 3.0), fbm(vec3(p + 31.7, t + seed * 1.7), 3.0)) - 0.5; outColor = tex(vUv + way * 2.0 * amount * uScale / uSize); }`,
    mirror: `void main() { vec2 size = contentSize(), p = rotate((content(vUv) - 0.5) * size, -angle); float at = (position / 100.0 - 0.5) * size.x; if (p.x > at) p.x = 2.0 * at - p.x; outColor = tex(fromContent(rotate(p, angle) / size + 0.5)); }`,
    kaleidoscope: `void main() { vec2 size = contentSize(), p = (content(vUv) - 0.5) * size; float a = atan(p.y, p.x) + radians(rotation), part = 2.0 * PI / floor(segments); a = abs(mod(a, part) - part * 0.5);
        vec2 q = vec2(cos(a), sin(a)) * length(p) * 100.0 / zoom / size; q = abs(mod(q + 0.5, 2.0) - 1.0); outColor = tex(fromContent(q)) * texture(uTex, vUv).a; }`,
    tile: `void main() { vec2 p = content(vUv) * vec2(columns, rows) + offset / 100.0, cell = floor(p), q = fract(p); if (mirrored == 1) q = mix(q, 1.0 - q, mod(cell, 2.0)); if (any(lessThan(content(vUv), vec2(0.0))) || any(greaterThan(content(vUv), vec2(1.0)))) outColor = vec4(0.0); else outColor = tex(fromContent(q)); }`,

    gradient: paintBody(`vec2 size = contentSize(); float k; if (shape == 0) { vec2 way = vec2(cos(radians(angle)), sin(radians(angle))); float reach = abs(size.x * way.x) + abs(size.y * way.y); k = dot((p - 0.5) * size, way) / max(reach, 1.0) * 100.0 / scale + 0.5; }
        else k = length((p - 0.5) * size) / (length(size) * 0.5) * 100.0 / scale; k = clamp(k + (hash(vUv * uSize) - 0.5) / 200.0, 0.0, 1.0); vec4 c = mix(start, end, k); paint = vec4(c.rgb, c.a * amount / 100.0);`),
    meshGradient: paintBody(`float t = uTime * speed / 100.0 + seed * 3.7; vec2 size = contentSize(), q = (p - 0.5) * size / min(size.x, size.y); vec3 sum = vec3(0.0); float total = 0.0;
        q += (vec2(noise3(vec3(q * 1.4, t * 0.5)), noise3(vec3(q * 1.4 + 9.0, t * 0.5))) - 0.5) * 0.6; vec4 colors[4] = vec4[4](color1, color2, color3, color4);
        for (int i = 0; i < 4; i++) { float f = float(i); vec2 at = vec2(sin(t * (0.5 + f * 0.13) + f * 2.1 + seed), cos(t * (0.4 + f * 0.17) + f * 1.7)) * vec2(0.55, 0.75) * size / min(size.x, size.y) * 0.8;
            float w = 1.0 / pow(length(q - at) + 0.08, 0.8 + (100.0 - softness) / 100.0 * 5.0); sum += colors[i].rgb * w; total += w; }
        paint = vec4(sum / total + (hash(vUv * uSize) - 0.5) / 200.0, 1.0);`),
    fractalNoise: paintBody(`vec2 q = (p - 0.5) * contentSize() / (size * uScale); float n = fbm(vec3(q + seed * 7.3, uTime * speed / 100.0), detail); n = clamp((n - 0.5) * contrast / 60.0 + 0.5, 0.0, 1.0); vec4 c = mix(dark, light, n); paint = vec4(c.rgb + (hash(vUv * uSize) - 0.5) / 200.0, c.a * amount / 100.0);`),
    particles: addBody(`vec2 q = (p - 0.5) * contentSize() / uScale; float sum = 0.0; vec3 tone = vec3(0.0); float t = uTime * speed;
        for (int layer = 0; layer < 4; layer++) { float f = float(layer), depth = 0.5 + f * 0.28, cell = max(size * depth * 9.0, 14.0) * (style == 1 ? 1.4 : 1.0); vec2 way = vec2(cos(radians(direction)), sin(radians(direction))) * t * depth * (style == 4 ? 0.0 : 1.0);
            if (style == 2) way.x += sin(uTime * 0.8 + f * 2.0) * 18.0 * depth; vec2 g = (q - way) / cell + f * 19.7 + seed * 3.1, id = floor(g);
            for (int k = 0; k < 9; k++) { vec2 near = id + vec2(k % 3 - 1, k / 3 - 1), r = hash2(near); float luck = hash(near + 41.3 + seed); if (luck > density / 100.0) continue;
                vec2 at = near + 0.5 + (r - 0.5) * 0.8; if (style == 0) at += vec2(sin(uTime * (0.5 + r.x) + r.y * 6.3), cos(uTime * (0.4 + r.y) + r.x * 6.3)) * 0.18;
                vec2 d = (g - at) * cell; float radius = size * depth * (0.35 + 0.65 * r.x), k2;
                if (style == 3) { d = rotate(d, uTime * 140.0 * (r.x - 0.3) + r.y * 360.0); d.y /= max(abs(cos(uTime * 5.0 * r.y + r.x * 6.0)), 0.12); k2 = step(abs(d.x), radius * 0.5) * step(abs(d.y), radius * 0.8); tone += toRgb(vec3(r.y, 0.9, 0.6)) * k2; sum += k2; continue; }
                if (style == 1) k2 = smoothstep(radius, radius * 0.86, length(d)) * (0.18 + 0.2 * r.y) + smoothstep(radius * 0.12, 0.0, abs(length(d) - radius * 0.93)) * 0.12;
                else if (style == 4) { float twinkle = 0.4 + 0.6 * pow(0.5 + 0.5 * sin(uTime * (1.0 + r.x * 3.0) + r.y * 40.0), 3.0); k2 = twinkle * (exp(-dot(d, d) / (radius * radius) * 6.0) + 0.35 * exp(-abs(d.x * d.y) / (radius * 0.6)) * exp(-length(d) / radius * 1.8)); }
                else k2 = smoothstep(radius, 0.0, length(d)) * (style == 0 ? 0.35 + 0.65 * r.y : 0.9);
                tone += color.rgb * k2; sum += k2; } }
        paint = vec4(tone / max(sum, 0.0001), min(sum, 1.0) * color.a);`),
    gridLines: addBody(`vec2 q = (p - 0.5) * contentSize() / uScale; float fade = 1.0; if (perspective > 0.0) { float h = contentSize().y / uScale, y = p.y - mix(-0.2, 0.42, perspective / 100.0); if (y <= 0.002) { outColor = source; return; } float k = mix(1.0, 0.35 / y, perspective / 100.0); q = vec2(q.x * k, k * h * 0.6); fade = smoothstep(0.0, 0.35, y); }
        q.y += uTime * speed * 2.0; vec2 d = abs(fract(q / size - 0.5) - 0.5) * size, e = fwidth(q); vec2 line = smoothstep(vec2(width * 0.5) + e, vec2(width * 0.5), d); paint = vec4(color.rgb, max(line.x, line.y) * fade * color.a);`),
    speedLines: addBody(`vec2 q = (p - 0.5) * contentSize() / min(contentSize().x, contentSize().y); float a = atan(q.y, q.x) / PI, n = floor(density * 2.4) + 8.0, cell = floor((a + 1.0) * n), frame = floor(uTime * speed), r = hash(vec2(cell, frame)), w = abs(fract((a + 1.0) * n) - 0.5);
        float start = inner / 100.0 * (0.7 + r * 0.9); paint = vec4(color.rgb, step(0.45, r) * smoothstep(start, start + 0.35, length(q)) * smoothstep(0.5, 0.1, w / max(r, 0.2)) * color.a);`),

    mask: `void main() { vec2 full = contentSize(), p = (content(vUv) - center / 100.0) * full, half_ = size / 200.0 * full; float d; if (shape == 0) { float r = radius / 100.0 * min(half_.x, half_.y); vec2 q = abs(p) - half_ + r; d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
        else { float k = length(p / max(half_, vec2(0.001))); d = (k - 1.0) * min(half_.x, half_.y); } float soft = max(feather * uScale, 0.75), k = 1.0 - smoothstep(-soft, soft, d); outColor = texture(uTex, vUv) * (inverted == 1 ? 1.0 - k : k); }`,
    linearWipe: wipeBody(`vec2 way = vec2(cos(radians(angle)), sin(radians(angle))); float reach = abs(way.x) + abs(way.y), at = dot(p - 0.5, way) / reach + 0.5, soft = max(feather / 100.0, 0.002), edge = (1.0 - completion / 100.0) * (1.0 + soft); visible = 1.0 - smoothstep(edge - soft, edge, at);`),
    radialWipe: wipeBody(`vec2 q = (p - 0.5) * contentSize(); float a = fract((atan(q.x, -q.y) - radians(start)) / (2.0 * PI)), soft = max(feather / 100.0, 0.001), edge = completion / 100.0 * (1.0 + soft); visible = smoothstep(edge - soft, edge, a); if (completion <= 0.0) visible = 1.0;`),
    irisWipe: wipeBody(`vec2 size = contentSize(), q = (p - center / 100.0) * size; float reach = length(max(center / 100.0, 1.0 - center / 100.0) * size), soft = max(feather / 100.0, 0.002), edge = (1.0 - completion / 100.0) * (1.0 + soft); visible = 1.0 - smoothstep(edge - soft, edge, length(q) / reach);`),
    dissolve: `void main() { vec4 source = texture(uTex, vUv); float n = clamp((fbm(vec3(vUv * uSize / (size * uScale), 1.0), 5.0) - 0.5) * 2.2 + 0.5, 0.0, 1.0), edge = completion / 100.0 * 1.12 - 0.06, k = smoothstep(edge - 0.01, edge + 0.01, n);
        float rim = glow / 100.0 * smoothstep(edge + 0.1, edge, n) * k * step(0.001, completion); outColor = vec4(mix(source.rgb, edge_.rgb * source.a * 1.4, rim) * k, source.a * k); }`,
    blinds: wipeBody(`vec2 q = rotate((p - 0.5) * contentSize(), -angle); visible = step(completion / 100.0, fract(q.x / (width * uScale)) + 0.0001); if (completion >= 100.0) visible = 0.0;`),

    chromaKey: `vec2 chroma(vec3 c) { return vec2(-0.1687 * c.r - 0.3313 * c.g + 0.5 * c.b, 0.5 * c.r - 0.4187 * c.g - 0.0813 * c.b); }
        void main() { vec4 source = texture(uTex, vUv); vec3 c = straight(source); float d = distance(chroma(c), chroma(key.rgb)), low = tolerance / 200.0, a = smoothstep(low, low + softness / 200.0 + 0.001, d);
        vec3 k = key.rgb; float isGreen = step(k.b, k.g), other = isGreen > 0.5 ? max(c.r, c.b) : max(c.r, c.g), own = isGreen > 0.5 ? c.g : c.b, clean = min(own, mix(own, other, spill / 100.0)); if (isGreen > 0.5) c.g = clean; else c.b = clean;
        outColor = vec4(c * source.a * a, source.a * a); }`,
    lumaKey: `void main() { vec4 source = texture(uTex, vUv); float a = smoothstep(threshold / 100.0, threshold / 100.0 + softness / 100.0 + 0.001, luma(straight(source))); outColor = source * (inverted == 1 ? 1.0 - a : a); }`,

    // Parts of the chains below
    _blur: `uniform vec2 uWay; uniform float uSigma; void main() { vec4 sum = texture(uTex, vUv); float total = 1.0; int reach = int(min(ceil(uSigma * 3.0), 40.0));
        for (int i = 1; i <= reach; i += 2) { float a = exp(-0.5 * float(i * i) / (uSigma * uSigma)), b = exp(-0.5 * float((i + 1) * (i + 1)) / (uSigma * uSigma)), w = a + b, at = float(i) + b / w; vec2 way = uWay * at / uSize; sum += (texture(uTex, vUv + way) + texture(uTex, vUv - way)) * w; total += 2.0 * w; }
        outColor = sum / total; }`,
    _bright: `uniform float uThreshold; void main() { vec4 c = texture(uTex, vUv); float l = max(c.r, max(c.g, c.b)); outColor = c * smoothstep(uThreshold, uThreshold + 0.25, l); }`,
    _glow: `uniform sampler2D uOther; uniform float uAmount; uniform vec4 uColor; void main() { vec4 source = texture(uTex, vUv), light = texture(uOther, vUv) * uAmount; light.rgb *= uColor.rgb; outColor = vec4(source.rgb + light.rgb * (1.0 - source.rgb * 0.5), min(1.0, source.a + light.a * (1.0 - source.a))); }`,
    _shadow: `uniform sampler2D uOther; uniform vec2 uOffset; uniform vec4 uColor; uniform float uAmount; void main() { vec4 source = texture(uTex, vUv); vec2 at = vUv - uOffset / uSize; float a = any(lessThan(at, vec2(0.0))) || any(greaterThan(at, vec2(1.0))) ? 0.0 : texture(uOther, at).a * uAmount; outColor = source + vec4(uColor.rgb, 1.0) * a * (1.0 - source.a); }`,
    outline: `void main() { vec4 source = texture(uTex, vUv); float reach = width * uScale, a = 0.0; for (int ring = 1; ring <= 3; ring++) for (int i = 0; i < 24; i++) { float t = float(i) / 24.0 * 2.0 * PI; a = max(a, tex(vUv + vec2(cos(t), sin(t)) * reach * float(ring) / 3.0 / uSize).a); } a *= color.a; outColor = source + vec4(color.rgb, 1.0) * a * (1.0 - source.a); }`,
};

// Uniforms cannot be named like a function or a word of GLSL.
const RENAMED = { length: 'length_', 'dissolve.edge': 'edge_' };
const uniformName = (type, key) => RENAMED[type + '.' + key] ?? RENAMED[key] ?? key;

export const effectTypes = () => [...Object.keys(SHADERS).filter(name => name[0] !== '_'), 'gaussianBlur', 'glow', 'dropShadow'];

/** The source of a shader with the uniforms of the properties of its effect. */
export function shaderSource(type, properties = {}) {
    const declared = Object.entries(properties).map(([key, { type: kind }]) =>
        `uniform ${{ number: 'float', point: 'vec2', color: 'vec4' }[kind] ?? 'int'} ${uniformName(type, key)};`).join('\n');
    return declared + '\n' + SHADERS[type];
}

/** The values of the uniforms of an effect. */
export function shaderUniforms(type, properties, values, choices, parseColor) {
    const uniforms = {};
    for (const key in properties) {
        const value = values[key], name = uniformName(type, key);
        switch (properties[key].type) {
            case 'color': uniforms[name] = parseColor(value).map(part => part / 255); break;
            case 'flag': uniforms[name] = { int: value ? 1 : 0 }; break;
            case 'choice': uniforms[name] = { int: Math.max(0, choices(type, key).indexOf(value)) }; break;
            default: uniforms[name] = value;
        }
    }
    return uniforms;
}

const CHOICES = {
    'gradient.shape': ['linear', 'radial'], 'mask.shape': ['rectangle', 'ellipse'],
    'particles.style': ['dust', 'bokeh', 'snow', 'confetti', 'stars'],
};
export const choicesOf = (type, key) => CHOICES[type + '.' + key] ?? [];

/** How far an effect paints outside the layer, in pixels of the layer. */
export function reachOf(type, v, width, height) {
    switch (type) {
        case 'gaussianBlur': return v.radius * 1.5;
        case 'directionalBlur': return v.length / 2;
        case 'zoomBlur': return Math.max(width, height) * v.amount / 200;
        case 'glow': return v.radius * 1.6;
        case 'dropShadow': return v.distance + v.softness * 1.5;
        case 'outline': return v.width + 2;
        case 'wave': return Math.abs(v.height);
        case 'turbulence': return v.amount;
        case 'chromaticAberration': return Math.abs(v.amount);
        case 'glitch': return width * v.amount / 100 * .1;
        case 'spinBlur': return Math.max(width, height) * .1;
        case 'lens': return v.amount < 0 ? Math.max(width, height) * .15 : 0;
        case 'twirl': return Math.max(width, height) * .1;
        case 'lightRays': return Math.max(width, height) * .15;
        default: return 0;
    }
}

/** The effects made of several passes. `run(shader, input, uniforms)` draws one pass and gives its result; `blur(input, radius)` is a Gaussian blur. */
export const CHAINS = {
    gaussianBlur: (input, v, { blur, scale }) => v.radius > 0 ? blur(input, v.radius * scale) : input,
    glow: (input, v, { run, blur, scale, color }) => {
        const light = blur(run('_bright', input, { uThreshold: v.threshold / 100 }), v.radius * scale);
        return run('_glow', input, { uOther: light, uAmount: v.intensity / 100 * 1.4, uColor: color(v.color) });
    },
    dropShadow: (input, v, { run, blur, scale, color }) => {
        const angle = v.angle * Math.PI / 180, shade = v.softness > 0 ? blur(input, v.softness * scale) : input;
        return run('_shadow', input, { uOther: shade, uOffset: [Math.cos(angle) * v.distance * scale, Math.sin(angle) * v.distance * scale], uColor: color(v.color), uAmount: v.opacity / 100 });
    },
};
