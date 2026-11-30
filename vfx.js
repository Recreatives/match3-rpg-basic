// --- VFX ENGINE ---------------------------------------------------------------------
// Every combat effect, drawn live on the GPU: no image files, sharp at any
// size and pixel ratio, moving at the screen's own frame rate. It replaced
// the baked pixel-art sheets (pixelfx, 20 frames a second, 16 MB).
//
// An effect is a RECIPE (vfx-recipes.js): a function that stacks layers on
// a builder. Three kinds of layer:
//   v.S(shader, {...})   a quad running one of the shaders below
//   v.P(count, {...})    particles (sprites from one painted atlas)
//   v.X(texture, {...})  one sprite with its own animation (a prop)
// Everything is a pure function of the effect's age - no state between
// frames - so an effect can start part-way in, freeze with a hit-stop, or
// be drawn at any moment (tools/vfx-preview.html).
//
// Units: a fighter is 48 units tall, feet at y = 0, up is negative, and the
// effect faces right (pfx.js mirrors and scales the whole thing). The look:
// painted flat layers - a hot core, a body color, a dark edge - inside a
// soft light, like the inked heroes they play over.

// premultiplied output; opacity 0 = pure light (added), 1 = solid paint
// (GLSL ES 3.00: the crisp painted edges need fwidth)
const VFX_LIB = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 finalColor;
uniform float uT;      // 0..1 over the layer's life
uniform float uAge;    // seconds since the layer began
uniform float uSeed;
uniform float uAlpha;
uniform vec2 uSize;    // the quad, in units
uniform vec3 uA;       // hot core
uniform vec3 uB;       // body
uniform vec3 uC;       // dark edge
uniform vec4 uP;       // the shader's own parameters
uniform float uDetail; // 4, or 2 on a slow device: layers of noise
#define PI 3.14159265
#define TAU 6.2831853
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 4; i++) {
        if (float(i) >= uDetail) break;
        s += a * vn(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5;
    }
    return uDetail > 2.5 ? s * 1.066 : s * 1.333;
}
float eo(float t) { t = clamp(t, 0.0, 1.0); return 1.0 - (1.0 - t) * (1.0 - t) * (1.0 - t); }
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)); }
void put(vec3 c, float a, float opacity) { a = clamp(a, 0.0, 1.0); finalColor = vec4(c * a, a * opacity) * uAlpha; }
// painted: v <= 0 nothing, then dark edge, body, hot core - each with a
// crisp but anti-aliased border
void paint(float v, float opacity) {
    float w = fwidth(v) + 0.004;
    vec3 c = mix(uC, uB, smoothstep(0.16 - w, 0.16 + w + 0.05, v));
    c = mix(c, mix(uB, uA, 0.55), smoothstep(0.38 - w, 0.38 + w + 0.05, v));
    c = mix(c, uA, smoothstep(0.62 - w, 0.62 + w + 0.06, v));
    put(c, smoothstep(0.0, w * 1.5, v), opacity);
}
`;

const VFX_SHADERS = {
    // flames rising from the bottom edge. P: speed, base width, taper power, hold (1 = steady loop)
    fire: `
        vec2 p = vec2(vUV.x * 2.0 - 1.0, 1.0 - vUV.y);
        float grow = mix(eo(uT / 0.25), 1.0, uP.w), die = mix(smoothstep(0.45, 1.0, uT), 0.0, uP.w);
        float asp = uSize.y / uSize.x;
        float n = fbm(vec2(p.x * 1.7 + uSeed, p.y * 1.7 * asp - uAge * 1.9 * uP.x));
        float n2 = fbm(vec2(p.x * 4.2 - uSeed, p.y * 3.4 * asp - uAge * 3.6 * uP.x));
        float h = p.y / max(0.05, grow);
        float x = p.x + (n - 0.5) * 1.25 * h;
        float w = uP.y * (1.0 - pow(clamp(h, 0.0, 1.0), uP.z)) + 0.02;
        float v = 1.0 - abs(x) / w + (n2 - 0.5) * 1.5 * (0.35 + h) - h * 0.25 - die * (0.45 + n + 1.3 * h);
        v *= smoothstep(0.0, 0.07, p.y) * smoothstep(1.0, 0.8, p.y);
        paint(v, 0.85);`,
    // a fireball bursting into rolling smoke. P: heat kept (0 = all smoke), roughness, rise
    blast: `
        vec2 p = vUV * 2.0 - 1.0;
        p.y += uT * uP.z;
        float R = 0.16 + 0.68 * eo(uT * 1.5);
        float r = length(p);
        vec2 q = p / R;
        float n = fbm(q * 2.1 + uSeed + vec2(0.0, uAge * 0.9)), n2 = fbm(q * 5.0 - uSeed + vec2(uAge * 0.6, uAge * 1.2));
        float lump = 0.72 + uP.y * (n - 0.35) * 0.9 + (n2 - 0.5) * 0.28;
        float v = (lump - r / R) * 1.35;
        float gone = smoothstep(0.3, 1.0, uT);
        v -= gone * (0.25 + 1.25 * n2);
        float heat = clamp(1.25 - uT * (2.6 - 1.8 * uP.x) + (n - 0.5) * 0.9, 0.0, 1.0);
        float w = fwidth(v) + 0.004;
        vec3 hot = mix(uC, uB, smoothstep(0.1, 0.2, v));
        hot = mix(hot, mix(uB, uA, 0.5), smoothstep(0.3, 0.38, v + (n2 - 0.5) * 0.5));
        hot = mix(hot, uA, smoothstep(0.5, 0.64, v + (n2 - 0.5) * 0.6));
        float lit = clamp(0.5 - q.y * 0.45 + (n2 - 0.5) * 1.1, 0.0, 1.0);
        vec3 smoke = mix(vec3(0.07, 0.06, 0.08), vec3(0.34, 0.31, 0.33), smoothstep(0.35, 0.75, lit)) + uC * 0.18;
        vec3 c = mix(smoke, hot, smoothstep(0.25, 0.6, heat));
        put(c, smoothstep(0.0, w * 1.5, v) * (1.0 - smoothstep(0.75, 1.0, uT)), 1.0);`,
    // a soft cloud of smoke, dust, mist or gas. P: density, drift speed, hold, bottom-heavy
    cloud: `
        vec2 p = vUV * 2.0 - 1.0;
        float R = mix(0.3 + 0.6 * eo(uT * 1.2), 0.9, uP.z);
        float n = fbm(p * 1.9 + uSeed + vec2(uAge * 0.25 * uP.y, uAge * 0.5 * uP.y));
        float n2 = fbm(p * 4.6 - uSeed + vec2(-uAge * 0.4 * uP.y, uAge * 0.7 * uP.y));
        float d = length(p * vec2(1.0, 1.0 + uP.w * max(0.0, -p.y)));
        float v = 1.0 - d / R + (n - 0.5) * 1.35 + (n2 - 0.5) * 0.45;
        v -= mix(smoothstep(0.35, 1.0, uT) * 1.3, 0.0, uP.z);
        float lit = clamp(0.5 - p.y * 0.5 + (n2 - 0.5) * 1.5, 0.0, 1.0);
        vec3 c = mix(uC, uB, smoothstep(0.25, 0.5, lit));
        c = mix(c, uA, smoothstep(0.62, 0.8, lit));
        put(c, smoothstep(0.0, 0.34, v) * smoothstep(1.0, 0.86, length(p)) * uP.x, 1.0);`,
    // a shockwave. P: thickness, break-up, start radius, opacity
    ring: `
        vec2 p = vUV * 2.0 - 1.0;
        float r = length(p), R = mix(uP.z, 0.88, eo(uT)), th = mix(0.15, 0.025, sqrt(uT)) * uP.x;
        vec2 dir = p / max(r, 0.001);
        float n = fbm(dir * 2.6 + uSeed + r * 1.5) * 0.65 + fbm(dir * 7.0 - uSeed) * 0.35;
        float side = r > R ? (r - R) / (th * 0.35) : (R - r) / th;
        float v = (1.0 - side) * (0.85 - uT * 0.5) + (n - 0.5) * uP.y * 1.5 - uT * uT * 0.45 * (0.6 + uP.y);
        paint(v, uP.w);`,
    // the crescent of a blade. P: start angle, end angle (radians, y down), radius (0..1), width
    slash: `
        vec2 p = (vUV * 2.0 - 1.0);
        float r = length(p), a = atan(p.y, p.x);
        float span = uP.y - uP.x, sg = sign(span);
        float s = mod((a - uP.x) * sg, TAU) / abs(span);
        if (s > 1.0) discard;
        float head = eo(uT / 0.42), tail = pow(clamp((uT - 0.1) / 0.9, 0.0, 1.0), 1.5);
        float u = (s - tail) / max(0.001, head - tail);
        if (u < 0.0 || u > 1.0) discard;
        float shape = pow(u, 0.75) * pow(clamp((1.0 - u) * 5.0, 0.0, 1.0), 0.6) * pow(sin(PI * clamp(s * 0.94 + 0.03, 0.0, 1.0)), 0.5);
        float th = uP.w * shape + 0.002;
        float k = (uP.z - r) / th;
        if (k < -0.2 || k > 1.0) discard;
        float lines = fbm(vec2(r * 38.0 + uSeed, s * 2.4 - uAge * 2.0));
        float v = k < 0.0 ? 1.0 + k * 5.0 : pow(1.0 - k, 1.9) * (0.75 + 0.5 * u) + (lines - 0.45) * 1.1 * smoothstep(0.05, 0.5, k);
        v = v * 0.98 - smoothstep(0.5, 1.0, uT) * (0.25 + lines * 0.6);
        paint(v, 0.45);`,
    // a straight stab of light, left to right. P: thickness, streakiness
    streak: `
        vec2 p = vec2(vUV.x, vUV.y * 2.0 - 1.0);
        float head = eo(uT / 0.4), tail = pow(clamp((uT - 0.12) / 0.88, 0.0, 1.0), 1.4);
        float u = (p.x - tail) / max(0.001, head - tail);
        if (u < 0.0 || u > 1.0) discard;
        float th = uP.x * pow(u, 1.3) * sqrt(clamp((1.0 - u) * 4.0, 0.0, 1.0)) * smoothstep(0.0, 0.5, head - tail) + 0.002;
        float n = fbm(vec2(p.x * 3.0 - uAge * 5.0, p.y * 12.0 + uSeed));
        float v = 1.0 - pow(abs(p.y) / th, 0.6) + (n - 0.5) * uP.y - smoothstep(0.45, 0.95, uT) * 1.1;
        paint(v, 0.4);`,
    // lightning from the left middle to the right middle. P: wildness, branches, reveal time, thickness (units)
    bolt: `
        float x = vUV.x, y = (vUV.y - 0.5) * uSize.y;
        float q = floor(uAge * 17.0) * 7.31 + uSeed * 13.0;
        float amp = uP.x * uSize.y * 0.5;
        float env = pow(max(0.0, 4.0 * x * (1.0 - x)), 0.55);
        float off = ((vn(vec2(x * 5.0, q)) - 0.5) * 1.3 + (vn(vec2(x * 13.0, q + 3.0)) - 0.5) * 0.6 + (vn(vec2(x * 34.0, q + 9.0)) - 0.5) * 0.22) * amp * env;
        float d = abs(y - off);
        float core = smoothstep(uP.w, uP.w * 0.35, d), glow = exp(-d * 0.42);
        float mid = smoothstep(uP.w * 2.6, uP.w * 1.4, d);
        for (int i = 0; i < 3; i++) {
            if (float(i) >= uP.y) break;
            float fi = float(i), bx = 0.14 + 0.24 * fi + 0.14 * h21(vec2(q, fi)), len = 0.18 + 0.16 * h21(vec2(fi, q));
            float k = (x - bx) / len;
            if (k > 0.0 && k < 1.0) {
                float e0 = pow(max(0.0, 4.0 * bx * (1.0 - bx)), 0.55);
                float o0 = ((vn(vec2(bx * 5.0, q)) - 0.5) * 1.3 + (vn(vec2(bx * 13.0, q + 3.0)) - 0.5) * 0.6) * amp * e0;
                float dirn = h21(vec2(fi + 4.0, q)) > 0.5 ? 1.0 : -1.0;
                float bo = o0 + dirn * k * amp * 0.75 + (vn(vec2(k * 7.0, q + fi)) - 0.5) * amp * 0.4 * k;
                float bd = abs(y - bo);
                core = max(core, smoothstep(uP.w * 0.6, uP.w * 0.1, bd) * (1.0 - k));
                glow = max(glow, exp(-bd * 0.7) * (1.0 - k) * 0.8);
            }
        }
        float shown = step(x, uT / max(0.001, uP.z));
        float flick = 0.65 + 0.35 * step(0.35, h21(vec2(q, 1.7)));
        float fade = 1.0 - smoothstep(0.55, 1.0, uT);
        vec3 c = uC * glow * 0.75 + uB * mid * 0.8 + uA * core;
        float edge = smoothstep(0.5, 0.36, abs(vUV.y - 0.5));
        finalColor = vec4(c, core * 0.55) * shown * flick * fade * edge * uAlpha;`,
    // a held beam, left to right. P: thickness, flow speed, hold
    beam: `
        float y = vUV.y * 2.0 - 1.0, x = vUV.x;
        float grow = eo(uT / 0.18), die = smoothstep(0.78, 1.0, uT);
        if (x > grow) discard;
        float n = fbm(vec2(x * 5.0 * uSize.x / 90.0 - uAge * 4.5 * uP.y, y * 1.6 + uSeed));
        float n2 = fbm(vec2(x * 11.0 * uSize.x / 90.0 - uAge * 9.0 * uP.y, y * 4.0 - uSeed));
        float th = uP.x * (0.75 + 0.35 * n) * (1.0 - die) * smoothstep(0.0, 0.05, x) * (1.0 - 0.75 * smoothstep(0.96, 1.0, x / max(grow, 0.001)));
        float v = 1.0 - abs(y) / (th + 0.001) + (n2 - 0.5) * 0.7;
        paint(v, 0.3);`,
    // a ball of churning energy. P: spin, radius, hold, opacity
    orb: `
        vec2 p = vUV * 2.0 - 1.0;
        float r = length(p);
        float born = mix(eo(uT / 0.2) * (1.0 - smoothstep(0.85, 1.0, uT)), 1.0, uP.z);
        float R = uP.y * (born + 0.001) * (1.0 + 0.04 * sin(uAge * 21.0));
        vec2 q = rot(uAge * uP.x + (1.0 - r / R) * 2.6) * p / R;
        float n = fbm(q * 2.3 + uSeed + uAge * 0.6), n2 = fbm(q * 5.2 - uAge);
        float v = 1.0 - r / R + (n2 - 0.5) * 0.14;
        float w = fwidth(v) + 0.004;
        float body = v * 0.95 + (n - 0.5) * 0.95;
        vec3 c = mix(uC, uB, smoothstep(0.1, 0.22, body));
        c = mix(c, uA, smoothstep(0.46, 0.62, body));
        c += uB * smoothstep(0.22, 0.0, v) * 0.7;
        float inside = smoothstep(0.0, w * 2.0, v);
        float glow = exp(-max(0.0, r - R) * 5.5) * (1.0 - inside) * smoothstep(1.0, 0.7, r) * born * 0.6;
        finalColor = vec4(c * inside + uB * glow, inside * uP.w) * uAlpha;`,
    // a head with a burning tail, flying right. P: head radius, tail wildness, head x
    comet: `
        vec2 p = vUV * 2.0 - 1.0;
        float asp = uSize.x / uSize.y;
        vec2 hd = vec2(uP.z, 0.0), q = vec2((p.x - hd.x) * asp, p.y);
        float back = clamp((hd.x - p.x) / (1.0 + hd.x), 0.0, 1.0);
        float n = fbm(vec2(p.x * 2.2 * asp * 0.5 + uAge * 5.2, p.y * 1.9 + uSeed)), n2 = fbm(vec2(p.x * 5.0 * asp * 0.5 + uAge * 9.5, p.y * 4.4 - uSeed));
        float w = uP.x * (1.0 - pow(back, 1.15)) + 0.001;
        float tail = p.x < hd.x ? 1.0 - abs(p.y + (n - 0.5) * back * 0.9 * uP.y) / w : -1.0;
        tail += (n2 - 0.5) * (0.25 + 1.5 * back) * uP.y - back * 0.55;
        float head = (1.0 - length(q) / uP.x) * 1.1 + (n2 - 0.5) * 0.16;
        float v = max(tail * 0.85, head);
        v *= smoothstep(1.0, 0.9, abs(p.y));
        paint(v, 0.7);`,
    // a magic circle (give it a flat quad to lay it on the floor). P: star points, star step, spin, hold
    rune: `
        vec2 p = vUV * 2.0 - 1.0;
        float r = length(p), a = atan(p.y, p.x);
        float on = mix(eo(uT / 0.3), 1.0, uP.w), off = mix(smoothstep(0.72, 1.0, uT), 0.0, uP.w);
        float px = fwidth(r) + 0.001;
        float lw = 0.009 + px * 0.35;
        float l = 0.0, g = 0.0, d;
        d = abs(r - 0.93); l = max(l, smoothstep(lw + px, lw, d)); g += exp(-d * 26.0);
        d = abs(r - 0.76); l = max(l, smoothstep(lw * 0.7 + px, lw * 0.7, d)); g += exp(-d * 30.0) * 0.6;
        d = abs(r - 0.3); l = max(l, smoothstep(lw * 0.7 + px, lw * 0.7, d)); g += exp(-d * 30.0) * 0.5;
        // letters between the outer rings
        float an = a + uAge * uP.z, cells = 20.0, cell = floor(an / TAU * cells), fx = fract(an / TAU * cells), fy = (r - 0.79) / 0.11;
        if (fy > 0.0 && fy < 1.0 && fx > 0.2 && fx < 0.8) {
            float gx = floor((fx - 0.2) / 0.2), gy = floor(fy * 4.0);
            float k = step(0.46, h21(vec2(cell * 3.1 + gx, gy + uSeed)));
            l = max(l, k * 0.85);
        }
        // the star
        vec2 q = rot(-uAge * uP.z * 0.7) * p;
        float sd = 9.0;
        for (int i = 0; i < 8; i++) {
            if (float(i) >= uP.x) break;
            float a0 = float(i) / uP.x * TAU, a1 = (float(i) + uP.y) / uP.x * TAU;
            sd = min(sd, seg(q, vec2(cos(a0), sin(a0)) * 0.76, vec2(cos(a1), sin(a1)) * 0.76));
        }
        l = max(l, smoothstep(lw * 0.8 + px, lw * 0.8, sd)); g += exp(-sd * 30.0) * 0.7;
        float turn = fract((a + PI) / TAU + 0.25);
        float seen = smoothstep(0.0, 0.12, on * 1.12 - turn) * (1.0 - off);
        float edge = exp(-abs(turn - on) * 18.0) * step(on, 0.98);
        float fill = smoothstep(0.93, 0.2, r) * 0.16;
        vec3 c = mix(uB, uA, 0.28) * l * 0.9 + uB * (g * 0.28 + fill) * (1.0 + edge * 1.5) + uA * l * edge;
        float cut = smoothstep(1.0, 0.97, r);
        finalColor = vec4(c * seen, l * seen * 0.35) * cut * uAlpha;`,
    // a shaft of light standing on the bottom edge. P: width, streaks, hold, slam (1 = falls from above)
    pillar: `
        float x = vUV.x * 2.0 - 1.0, y = 1.0 - vUV.y;
        float on = mix(eo(uT / 0.14), 1.0, uP.z), off = mix(smoothstep(0.5, 1.0, uT), 0.0, uP.z);
        if (uP.w > 0.5 && y < 1.0 - on) discard;
        float w = uP.x * mix(0.25, 1.0, on) * (1.0 - off * off) * (1.0 + 0.5 * exp(-y * 14.0));
        float n = vn(vec2(x * 13.0 + uSeed, uAge * 1.6)) * 0.6 + vn(vec2(x * 31.0 - uSeed, uAge * 2.7 - y)) * 0.4;
        float up = fbm(vec2(x * 4.0 + uSeed, y * 3.0 * uSize.y / uSize.x * 0.4 + uAge * 1.6));
        float d = abs(x) / (w + 0.001);
        float core = smoothstep(0.42, 0.2, d + (up - 0.5) * 0.18);
        float body = smoothstep(1.0, 0.82, d + (up - 0.5) * 0.5 * uP.y);
        float rays = mix(1.0, smoothstep(0.25, 0.8, n), uP.y);
        float fadeTop = smoothstep(1.0, 0.45, y);
        vec3 c = uB * body * (0.26 + 0.44 * rays) + mix(uB, uA, 0.6) * core * 0.6 + uC * exp(-d * 1.4) * 0.35 * smoothstep(1.0, 0.6, abs(x));
        finalColor = vec4(c, body * 0.2 + core * 0.35) * fadeTop * (1.0 - off) * smoothstep(0.0, 0.02, y) * uAlpha;`,
    // a protective shell. P: pattern (0 hexagons, 1 facets, 2 plates), hold, struck (0..1 flash)
    dome: `
        vec2 p = vUV * 2.0 - 1.0;
        float r = length(p);
        float on = eo(uT / 0.22), off = mix(smoothstep(0.75, 1.0, uT), smoothstep(0.88, 1.0, uT), uP.y);
        float sc = mix(0.75, 1.0, on);
        r /= sc * 0.94;
        if (r > 1.12) discard;
        vec2 s = p / (sc * 0.94) * (1.0 + 0.55 * r * r);
        float pat;
        if (uP.x < 0.5) {
            vec2 hx = s * 4.2, k = vec2(1.0, 1.7320508);
            vec2 ha = mod(hx, k) - k * 0.5, hb = mod(hx - k * 0.5, k) - k * 0.5;
            vec2 gv = dot(ha, ha) < dot(hb, hb) ? ha : hb;
            gv = abs(gv);
            pat = smoothstep(0.4, 0.49, max(gv.x, dot(gv, k * 0.5)));
        } else if (uP.x < 1.5) {
            vec2 c0 = floor(s * 2.6), f = fract(s * 2.6);
            float m1 = 9.0, m2 = 9.0;
            for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
                vec2 o = vec2(float(i), float(j));
                vec2 pt = o + vec2(h21(c0 + o + uSeed), h21(c0 + o + uSeed + 7.0)) - f;
                float dd = length(pt);
                if (dd < m1) { m2 = m1; m1 = dd; } else if (dd < m2) m2 = dd;
            }
            pat = smoothstep(0.12, 0.02, m2 - m1);
        } else {
            float bark = fbm(vec2(s.x * 5.0, s.y * 1.4 + uSeed));
            pat = smoothstep(0.1, 0.02, abs(fract(bark * 4.0) - 0.5) * 0.5);
        }
        float rim = 0.8 * pow(smoothstep(0.5, 1.0, r), 2.2) * smoothstep(1.02, 0.985, r);
        float line = smoothstep(0.045, 0.012, abs(r - 0.975));
        float wave = exp(-pow((s.y * 0.6 + s.x * 0.35 + 1.4 - mod(uAge * 2.3, 3.6)) * 3.2, 2.0));
        float inside = smoothstep(1.0, 0.97, r);
        float hit = uP.z * exp(-uT * 7.0);
        vec3 c = uB * (rim * 0.75 + pat * inside * (0.05 + 0.6 * rim + 0.4 * wave) + wave * inside * 0.07) + uA * (line + hit * (0.12 + pat * 0.7) * inside) + uC * inside * 0.08;
        finalColor = vec4(c, (rim * 0.3 + line * 0.5) * inside) * on * (1.0 - off) * uAlpha;`,
    // a spiral pulling inwards. P: arms, darkness of the middle, spin, hold
    vortex: `
        vec2 p = vUV * 2.0 - 1.0;
        float r = length(p), a = atan(p.y, p.x);
        float on = mix(eo(uT / 0.25), 1.0, uP.w), off = mix(smoothstep(0.7, 1.0, uT), 0.0, uP.w);
        float R = 0.95 * on * (1.0 - off * 0.85);
        float rr = r / max(R, 0.01);
        if (rr > 1.0) discard;
        float sw = sin(a * uP.x + log(rr + 0.06) * 4.6 + uAge * uP.z);
        vec2 q = rot(log(rr + 0.06) * 1.6 + uAge * uP.z * 0.35) * p / max(R, 0.01);
        float n = fbm(q * 3.4 + uSeed);
        float v = 0.34 + sw * 0.34 + (n - 0.5) * 0.9 - rr * rr * 0.75;
        float hole = smoothstep(0.36, 0.24, rr) * uP.y;
        float rim = smoothstep(0.07, 0.0, abs(rr - 0.31)) * uP.y;
        float w = fwidth(v) + 0.004;
        vec3 c = mix(uC, uB, smoothstep(0.14, 0.26, v));
        c = mix(c, uA, smoothstep(0.5, 0.64, v));
        float al = smoothstep(0.0, w * 2.0, v) * smoothstep(1.0, 0.85, rr);
        c = mix(c, vec3(0.015, 0.0, 0.03), hole) + uA * rim;
        al = max(al, max(hole, rim));
        put(c, al, mix(0.45, 1.0, uP.y));`,
    // a whirling column, narrow at the foot. P: spin, hold, density
    tornado: `
        float y = 1.0 - vUV.y, x = vUV.x * 2.0 - 1.0;
        float on = mix(eo(uT / 0.22), 1.0, uP.y), off = mix(smoothstep(0.75, 1.0, uT), 0.0, uP.y);
        x += sin(y * 5.0 - uAge * 4.0) * 0.1 * y;
        float w = (0.13 + 0.72 * pow(y, 1.25)) * on;
        float k = x / w;
        if (abs(k) > 1.0) discard;
        float z = sqrt(1.0 - k * k), ang = asin(clamp(k, -1.0, 1.0));
        float sl = y * 15.0 + k * 1.6 * (0.3 + y);
        float n = fbm(vec2(ang * 0.8 + uAge * uP.x + y * 2.5, sl - uAge * 1.4 + uSeed));
        float n2 = fbm(vec2(ang * 1.2 + uAge * uP.x * 1.6, sl * 2.6 + uSeed));
        float band = n * 0.75 + n2 * 0.35 + z * 0.12;
        vec3 c = mix(uC, uB, smoothstep(0.42, 0.52, band));
        c = mix(c, uA, smoothstep(0.64, 0.74, band));
        float al = (0.18 + 0.82 * smoothstep(0.5, 0.64, band)) * smoothstep(1.0, 0.75, abs(k)) * smoothstep(1.0, 0.8, y / max(on, 0.01)) * smoothstep(0.0, 0.05, y);
        put(c, al * uP.z * (1.0 - off), 0.9);`,
    // glowing cracks in the floor (a flat quad). P: rays, reveal time, hold
    crack: `
        vec2 p = vUV * 2.0 - 1.0;
        float r = length(p), a = atan(p.y, p.x), best = 9.0;
        for (int i = 0; i < 11; i++) {
            float fi = float(i);
            if (fi >= uP.x) break;
            float ra = (fi + 0.7 * h21(vec2(fi, uSeed))) / uP.x * TAU;
            float len = 0.5 + 0.48 * h21(vec2(fi + 3.0, uSeed));
            float bend = (vn(vec2(r * 7.0, fi * 5.0 + uSeed)) - 0.5) * 0.75 + (vn(vec2(r * 22.0, fi + uSeed)) - 0.5) * 0.22;
            float da = mod(a - ra - bend + PI, TAU) - PI;
            float d = abs(da) * r / max(0.02, 1.0 - r / len);
            if (r < len && r > 0.02) best = min(best, d);
        }
        float seen = step(r, eo(uT / max(0.01, uP.y)));
        float cool = smoothstep(0.35, 1.0, uT);
        float px = fwidth(r);
        float l = smoothstep(0.03 + px, 0.008, best), dark = smoothstep(0.06 + px, 0.02, best), glow = exp(-best * 13.0) * smoothstep(1.0, 0.3, r);
        vec3 c = mix(uA, uC, cool) * l + uB * glow * 0.75 * (1.0 - cool);
        finalColor = vec4(c, max(dark * 0.85, l) ) * seen * (1.0 - smoothstep(0.8, 1.0, uT)) * uAlpha;`,
    // a pool of liquid on the floor (a flat quad). P: bubbles, hold
    puddle: `
        vec2 p = vUV * 2.0 - 1.0;
        float on = mix(eo(uT / 0.3), 1.0, uP.y), off = mix(smoothstep(0.75, 1.0, uT), 0.0, uP.y);
        vec2 dir = p / max(length(p), 0.001);
        float R = 0.8 * on * (1.0 - off * 0.5) * (0.82 + 0.4 * (fbm(dir * 1.7 + uSeed) - 0.3)) + 0.02 * sin(uAge * 5.0 + dir.x * 7.0);
        float v = 1.0 - length(p) / max(R, 0.01);
        float n = fbm(p * 3.2 + vec2(uAge * 0.35, -uAge * 0.2) + uSeed);
        float w = fwidth(v) + 0.004;
        vec3 c = mix(uC, uB, smoothstep(0.1 - w, 0.1 + w, v));
        c = mix(c, uA, smoothstep(0.57, 0.62, n + v * 0.12));
        vec2 cellp = p * vec2(5.0, 4.0) + uSeed, ci = floor(cellp);
        float born = fract(uAge * (0.6 + 0.6 * h21(ci)) + h21(ci + 2.0));
        float bd = length(fract(cellp) - 0.5) - 0.34 * born;
        c = mix(c, uA, smoothstep(0.07, 0.0, abs(bd)) * step(0.5, h21(ci + 5.0)) * step(0.2, v) * (1.0 - born) * uP.x);
        put(c, smoothstep(0.0, w * 1.5, v) * 0.92 * (1.0 - off), 1.0);`,
    // stalks growing up from the bottom edge and swaying. P: count, thickness, wildness, hold
    tendril: `
        float y = 1.0 - vUV.y, x = vUV.x * 2.0 - 1.0, best = -9.0;
        float on = eo(uT / 0.32), off = mix(smoothstep(0.72, 1.0, uT), smoothstep(0.86, 1.0, uT), uP.w);
        float len = on * (1.0 - off);
        for (int i = 0; i < 7; i++) {
            float fi = float(i);
            if (fi >= uP.x) break;
            float root = uP.x < 1.5 ? 0.0 : ((fi + 0.5) / uP.x * 2.0 - 1.0) * 0.72;
            float top = (0.6 + 0.38 * h21(vec2(fi, uSeed + 2.0))) * len;
            float k = y / max(0.01, top);
            if (k > 1.0) continue;
            float lean = -root * 0.75 * k * k;
            float wave = sin(y * 7.5 + fi * 2.1 + uSeed - uAge * 4.4) * 0.15 * uP.z * k + (vn(vec2(y * 5.0, fi * 9.0 + uSeed)) - 0.5) * 0.3 * uP.z * k;
            float th = uP.y * pow(1.0 - k, 0.8) * (1.0 + 0.25 * sin(y * 34.0 + fi));
            best = max(best, 1.0 - abs(x - root - lean - wave) / (th + 0.002));
        }
        float v = best * 0.9;
        float w = fwidth(v) + 0.004;
        vec3 c = mix(uC, uB, smoothstep(0.3 - w, 0.3 + w, v));
        c = mix(c, uA, smoothstep(0.74, 0.84, v));
        put(c, smoothstep(0.0, w * 1.5, v), 1.0);`,
    // a flowing ribbon, left to right with a wave. P: thickness, waves, speed, strands (negative: flows left)
    stream: `
        float x = vUV.x, y = vUV.y * 2.0 - 1.0;
        float on = eo(uT / 0.25), off = smoothstep(0.75, 1.0, uT);
        float along = uP.w > 0.0 ? x : 1.0 - x, many = abs(uP.w), dirn = sign(uP.w);
        if (along > on || along < off) discard;
        float env = sin(PI * x);
        float v = -1.0, n = fbm(vec2(x * 5.0 - uAge * uP.z * dirn, y * 2.5 + uSeed));
        for (int i = 0; i < 4; i++) {
            float fi = float(i), ph = fi * 2.4 + uSeed;
            if (fi >= many) break;
            float c0 = (sin(x * uP.y * (0.75 + 0.3 * fi) * PI - uAge * uP.z * dirn * 1.6 + ph) * (0.46 - 0.07 * fi) + (vn(vec2(x * 7.0 - uAge * uP.z * dirn, fi * 5.0)) - 0.5) * 0.3) * env;
            float bead = many < 1.5 ? 0.75 : 0.5 + 0.5 * sin((along * 1.6 - uAge * 1.8 + fi * 0.37) * TAU);
            float th = uP.x * (0.12 + 0.5 * bead * bead) * (0.5 + 0.5 * env);
            v = max(v, 1.0 - abs(y - c0) / th);
        }
        v += (n - 0.5) * 0.35;
        paint(v, 0.25);`,
    // a soft light. P: falloff, flicker speed
    light: `
        float r = length(vUV * 2.0 - 1.0);
        float f = pow(max(0.0, 1.0 - r), uP.x);
        float fl = uP.y > 0.0 ? 0.86 + 0.14 * vn(vec2(uAge * uP.y, uSeed)) : 1.0;
        finalColor = vec4(mix(uB, uA, f * f) * f * fl, 0.0) * uAlpha;`,
};

const VFX = {
    broken: false,      // a shader failed once: everything falls back (pfx.js)
    programs: {},       // shader name -> PIXI.GlProgram
    quad: null,
    atlas: null,        // { tex name -> PIXI.Texture }
    live: 0,            // particles on screen, all arenas
    maxLive: 420,
    effects: 0,         // effects on screen
    warm: false,
    lite: false,        // this device is slow: simpler noise, fewer particles
    lastFrame: 0,
    frameMs: 16,        // smoothed, while effects play
};

// Called on every frame an effect plays. A device that can't keep up gets
// lighter effects from the next one on (until the page is reloaded).
function vfxGauge() {
    const now = performance.now(), gap = now - VFX.lastFrame;
    if (gap < 2) return; // another effect on the same frame
    VFX.lastFrame = now;
    if (gap > 250) return; // nothing was playing, or the tab was away
    VFX.frameMs += (gap - VFX.frameMs) * 0.04;
    if (VFX.frameMs > 26) VFX.lite = true;
}

function vfxHas(name) { return !VFX.broken && typeof VFX_RECIPES !== 'undefined' && !!VFX_RECIPES[name]; }

const VFX_VERTEX = `#version 300 es
in vec2 aPosition;
in vec2 aUV;
out vec2 vUV;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
    mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
    gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
    vUV = aUV;
}`;
function vfxFragment(kind) { return VFX_LIB + 'void main() {' + VFX_SHADERS[kind] + '\n}'; }

// Pixi doesn't report a shader the device's driver refuses - it just draws
// nothing. Ask the driver itself, once per shader; throws if it can't.
function vfxCheck(kind) {
    const gl = typeof cgShared !== 'undefined' && cgShared.renderer && cgShared.renderer.gl;
    if (!gl || gl.isContextLost()) return;
    const sh = gl.createShader(gl.FRAGMENT_SHADER);
    gl.shaderSource(sh, vfxFragment(kind));
    gl.compileShader(sh);
    const ok = gl.getShaderParameter(sh, gl.COMPILE_STATUS), log = ok ? '' : gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    if (!ok && !gl.isContextLost()) throw new Error('shader ' + kind + ': ' + log);
}

function vfxProgram(kind) {
    if (!VFX.programs[kind]) {
        vfxCheck(kind);
        VFX.programs[kind] = PIXI.GlProgram.from({
            vertex: VFX_VERTEX,
            fragment: vfxFragment(kind),
            name: 'vfx-' + kind,
        });
    }
    return VFX.programs[kind];
}

function vfxQuad() {
    if (!VFX.quad) {
        VFX.quad = new PIXI.MeshGeometry({
            positions: new Float32Array([-0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5]),
            uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
            indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
        });
    }
    return VFX.quad;
}

function vfxRgb(hex) { return new Float32Array([((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255]); }

// --- the atlas ------------------------------------------------------------------------
// Painted once on a 2D canvas. The light shapes are white (tinted per
// effect); the props (arrow, skull, chest...) carry their own colors and
// the same ink outline as the heroes.
const VFX_INK = '#14101c';
const VFX_ATLAS_SIZE = 1024;
// name: [x, y, w, h] in the atlas
const VFX_CELLS = {
    glow: [0, 0, 128, 128], spark: [128, 0, 128, 64], star: [256, 0, 128, 128], puff: [384, 0, 128, 128],
    shard: [512, 0, 64, 128], leaf: [576, 0, 64, 128], feather: [640, 0, 64, 128], rock: [704, 0, 96, 96],
    drop: [800, 0, 64, 96], bubble: [864, 0, 80, 80], flake: [944, 0, 80, 80],
    dot: [128, 64, 64, 64], petal: [192, 64, 64, 64], bit: [800, 96, 64, 32],
    skull: [0, 128, 128, 128], hand: [128, 128, 128, 256], icespike: [256, 128, 128, 256], rockspike: [384, 128, 128, 256],
    arrow: [512, 128, 256, 64], lance: [512, 192, 256, 64], potion: [768, 128, 96, 160], cross: [864, 128, 96, 96],
    chest: [512, 256, 192, 160], chestlid: [704, 288, 192, 128], thorn: [0, 256, 128, 128], chain: [864, 224, 64, 64],
    skullghost: [0, 384, 160, 192], crystal: [160, 384, 160, 256], meteor: [320, 384, 192, 192], barrel: [512, 416, 128, 160],
    swirl: [640, 416, 128, 128], sunray: [768, 416, 192, 192], claw: [0, 576, 128, 64], clock: [320, 576, 192, 192],
    eye: [512, 576, 160, 96], cloudtop: [672, 608, 288, 160], heart: [0, 640, 96, 96], tooth: [96, 640, 64, 96],
    dagger: [0, 768, 192, 64], bone: [0, 832, 160, 64], axe: [192, 768, 160, 128], wave: [384, 768, 160, 256],
};

function vfxPaintAtlas() {
    const cv = document.createElement('canvas');
    cv.width = cv.height = VFX_ATLAS_SIZE;
    const g = cv.getContext('2d');
    const rnd = (() => { let s = 77; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; })();
    // draws in a box of its own, clipped, (0, 0) at its middle
    const cell = (name, fn) => {
        const [x, y, w, h] = VFX_CELLS[name];
        g.save();
        g.beginPath(); g.rect(x, y, w, h); g.clip();
        g.translate(x + w / 2, y + h / 2);
        g.lineJoin = g.lineCap = 'round';
        fn(w, h);
        g.restore();
    };
    const poly = pts => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); };
    const lin = (x0, y0, x1, y1, ...stops) => { const a = g.createLinearGradient(x0, y0, x1, y1); stops.forEach((c, i) => a.addColorStop(i / (stops.length - 1), c)); return a; };
    const rad = (x, y, r, ...stops) => { const a = g.createRadialGradient(x, y, 0, x, y, r); stops.forEach((c, i) => a.addColorStop(i / (stops.length - 1), c)); return a; };
    const ink = (w, fill) => { g.lineWidth = w; g.strokeStyle = VFX_INK; g.stroke(); if (fill) { g.fillStyle = fill; g.fill(); } };
    const W = a => `rgba(255,255,255,${a})`;

    cell('glow', () => { g.fillStyle = rad(0, 0, 62, W(1), W(0.55), W(0.22), W(0.06), W(0)); g.fillRect(-64, -64, 128, 128); });
    cell('dot', () => { g.fillStyle = rad(0, 0, 28, W(1), W(1), W(0.9), W(0)); g.fillRect(-32, -32, 64, 64); });
    cell('spark', () => {
        poly([[62, 0], [26, -13], [-62, 0], [26, 13]]); g.fillStyle = lin(-60, 0, 60, 0, W(0), W(0.7), W(1)); g.fill();
    });
    cell('star', () => {
        g.fillStyle = rad(0, 0, 40, W(0.8), W(0.15), W(0)); g.fillRect(-64, -64, 128, 128);
        g.beginPath();
        for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, r = i % 2 ? 9 : 60; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
        g.closePath(); g.fillStyle = W(1); g.fill();
    });
    cell('puff', () => {
        for (let i = 0; i < 9; i++) {
            const a = i / 9 * Math.PI * 2, r = i ? 24 : 0, R = 24 + rnd() * 10;
            g.fillStyle = rad(Math.cos(a) * r, Math.sin(a) * r, R, W(0.55), W(0.4), W(0)); g.fillRect(-64, -64, 128, 128);
        }
    });
    cell('shard', () => {
        poly([[0, -58], [18, -6], [6, 56], [-14, 18], [-16, -16]]); g.fillStyle = W(0.95); g.fill();
        poly([[0, -58], [18, -6], [2, 2]]); g.fillStyle = 'rgba(120,150,190,.5)'; g.fill();
        poly([[18, -6], [6, 56], [2, 2]]); g.fillStyle = 'rgba(70,95,150,.6)'; g.fill();
    });
    cell('leaf', () => {
        g.beginPath(); g.moveTo(0, -56); g.quadraticCurveTo(30, -14, 0, 44); g.quadraticCurveTo(-30, -14, 0, -56); ink(6, lin(-22, 0, 22, 0, W(1), '#b9c4b0'));
        g.beginPath(); g.moveTo(0, -42); g.lineTo(0, 60); g.lineWidth = 4; g.strokeStyle = '#5a6650'; g.stroke();
    });
    cell('petal', () => { g.beginPath(); g.moveTo(0, -26); g.bezierCurveTo(26, -20, 20, 18, 0, 26); g.bezierCurveTo(-20, 18, -26, -20, 0, -26); g.fillStyle = lin(0, -26, 0, 26, W(1), W(0.75)); g.fill(); });
    cell('feather', () => {
        g.beginPath(); g.moveTo(5, -58); g.bezierCurveTo(21, -30, 16, 14, 2, 40); g.bezierCurveTo(-12, 22, -17, -14, 5, -58);
        g.fillStyle = lin(-16, 0, 18, 0, '#cfc6b0', W(1), '#f6f1e4'); g.fill();
        // two notches, a pale quill
        g.globalCompositeOperation = 'destination-out'; poly([[16, 2], [5, 4], [15, 10]]); g.fill(); poly([[-14, -8], [-3, 0], [-13, 0]]); g.fill();
        g.globalCompositeOperation = 'source-over';
        g.lineWidth = 2; g.strokeStyle = 'rgba(160,146,116,.75)'; g.beginPath(); g.moveTo(4, -48); g.quadraticCurveTo(3, 0, -2, 60); g.stroke();
    });
    cell('rock', () => {
        poly([[-34, 10], [-22, -28], [12, -36], [36, -8], [26, 28], [-12, 34]]); ink(8, '#8d8378');
        poly([[-22, -28], [12, -36], [4, -6], [-18, -4]]); g.fillStyle = '#c2b6a6'; g.fill();
        poly([[4, -6], [36, -8], [26, 28], [0, 18]]); g.fillStyle = '#5e564f'; g.fill();
    });
    cell('drop', () => { g.beginPath(); g.moveTo(0, -42); g.bezierCurveTo(10, -14, 24, 0, 24, 18); g.arc(0, 18, 24, 0, Math.PI); g.bezierCurveTo(-24, 0, -10, -14, 0, -42); g.fillStyle = lin(-20, 0, 24, 0, W(1), W(0.8), 'rgba(150,150,170,.95)'); g.fill(); g.beginPath(); g.ellipse(-9, 12, 5, 9, 0.4, 0, 7); g.fillStyle = W(1); g.fill(); });
    cell('bubble', () => { g.beginPath(); g.arc(0, 0, 33, 0, 7); g.fillStyle = W(0.18); g.fill(); g.lineWidth = 6; g.strokeStyle = W(0.95); g.stroke(); g.beginPath(); g.arc(-11, -12, 8, 0, 7); g.fillStyle = W(0.95); g.fill(); });
    cell('flake', () => {
        g.strokeStyle = W(1); g.lineWidth = 5;
        for (let i = 0; i < 6; i++) {
            g.save(); g.rotate(i * Math.PI / 3); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -34); g.moveTo(0, -20); g.lineTo(9, -29); g.moveTo(0, -20); g.lineTo(-9, -29); g.stroke(); g.restore();
        }
    });
    cell('bit', () => { g.fillStyle = W(1); g.fillRect(-26, -11, 52, 22); });
    cell('skull', () => {
        g.beginPath(); g.moveTo(0, -50); g.bezierCurveTo(38, -50, 50, -24, 48, 0); g.bezierCurveTo(46, 18, 34, 22, 30, 28); g.lineTo(28, 50); g.lineTo(-28, 50); g.lineTo(-30, 28); g.bezierCurveTo(-34, 22, -46, 18, -48, 0); g.bezierCurveTo(-50, -24, -38, -50, 0, -50);
        g.closePath(); ink(9, lin(-40, -40, 40, 50, '#fffaf0', '#dccfb4', '#8f8068'));
        g.fillStyle = VFX_INK; g.beginPath(); g.ellipse(-20, 0, 13, 15, 0.2, 0, 7); g.ellipse(20, 0, 13, 15, -0.2, 0, 7); g.fill();
        poly([[0, 14], [-7, 28], [7, 28]]); g.fill();
        g.lineWidth = 4; g.strokeStyle = VFX_INK; [-12, 0, 12].forEach(x => { g.beginPath(); g.moveTo(x, 36); g.lineTo(x, 50); g.stroke(); });
    });
    cell('skullghost', () => {
        g.beginPath(); g.moveTo(0, -84); g.bezierCurveTo(52, -84, 66, -44, 60, -8); g.bezierCurveTo(54, 24, 40, 36, 24, 88); g.lineTo(8, 48); g.lineTo(-6, 90); g.lineTo(-20, 44); g.lineTo(-40, 74); g.bezierCurveTo(-48, 30, -60, 10, -62, -14); g.bezierCurveTo(-64, -50, -50, -84, 0, -84);
        g.closePath(); g.fillStyle = lin(0, -84, 0, 90, W(1), W(0.85), W(0.05)); g.fill();
        g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000';
        g.beginPath(); g.ellipse(-24, -26, 15, 19, 0.25, 0, 7); g.ellipse(24, -26, 15, 19, -0.25, 0, 7); g.fill();
        g.beginPath(); g.ellipse(0, 14, 11, 18, 0, 0, 7); g.fill();
    });
    cell('hand', () => {
        const bone = (pts, w) => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.lineWidth = w + 8; g.strokeStyle = VFX_INK; g.stroke(); };
        const fill = (pts, w) => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.lineWidth = w; g.strokeStyle = '#e6dabd'; g.stroke(); };
        const parts = [[[[-9, 128], [-6, 10]], 12], [[[11, 128], [8, 10]], 10], [[[-6, 6], [-34, -34], [-28, -70], [-8, -84]], 10], [[[0, 4], [-12, -58], [-2, -100], [20, -106]], 11],
            [[[6, 4], [14, -56], [28, -90], [46, -88]], 10], [[[10, 6], [38, -30], [52, -58]], 9], [[[-8, 12], [-42, 0], [-50, -26]], 9]];
        parts.forEach(p => bone(p[0], p[1])); parts.forEach(p => fill(p[0], p[1]));
        g.beginPath(); g.ellipse(2, 8, 20, 15, 0, 0, 7); g.fillStyle = lin(-20, 0, 20, 0, '#fff6e0', '#a89878'); g.fill();
        g.fillStyle = '#8d7c5c'; [[-34, -34], [-12, -58], [14, -56], [38, -30]].forEach(p => { g.beginPath(); g.arc(p[0], p[1], 5, 0, 7); g.fill(); });
    });
    const spike = (name, cols) => cell(name, (w, h) => {
        poly([[-44, 128], [-30, 10], [-6, -118], [14, -30], [44, 128]]); ink(9, cols[1]);
        poly([[-44, 128], [-30, 10], [-6, -118], [-8, 128]]); g.fillStyle = cols[0]; g.fill();
        poly([[-6, -118], [14, -30], [44, 128], [18, 128]]); g.fillStyle = cols[2]; g.fill();
        poly([[-30, 10], [-6, -118], [-14, 20]]); g.fillStyle = cols[3]; g.fill();
    });
    spike('icespike', ['#bdefff', '#6fc9f5', '#2c7cc4', '#f4fdff']);
    spike('rockspike', ['#a8977e', '#7c6c58', '#463b30', '#d3c3a8']);
    cell('crystal', () => {
        const c = (x, y, s, r) => {
            g.save(); g.translate(x, y); g.rotate(r); g.scale(s, s);
            poly([[0, -100], [26, -62], [24, 60], [0, 84], [-24, 60], [-26, -62]]); ink(8 / s, '#5fc4f2');
            poly([[0, -100], [-26, -62], [-24, 60], [-6, 70], [-6, -60]]); g.fillStyle = '#c9f4ff'; g.fill();
            poly([[26, -62], [24, 60], [10, 76], [10, -60]]); g.fillStyle = '#2873bd'; g.fill();
            poly([[0, -100], [-26, -62], [-6, -60], [10, -60], [26, -62]]); g.fillStyle = '#f2fdff'; g.fill();
            g.restore();
        };
        c(-38, 50, 0.6, -0.42); c(40, 46, 0.66, 0.4); c(0, 12, 1.05, 0.03);
    });
    cell('arrow', () => {
        g.fillStyle = lin(0, -5, 0, 5, '#c98f56', '#6d4423'); g.beginPath(); g.rect(-96, -4, 176, 8); ink(7, g.fillStyle);
        poly([[74, -17], [118, 0], [74, 17], [84, 0]]); ink(7, lin(74, -17, 110, 17, '#ffffff', '#8ea0b8'));
        poly([[-118, -20], [-76, -18], [-58, 0], [-100, 0]]); ink(6, '#f3efe4'); poly([[-118, 20], [-76, 18], [-58, 0], [-100, 0]]); ink(6, '#c9c2ae');
    });
    cell('lance', () => {
        poly([[120, 0], [30, -20], [-118, -8], [-80, 0], [-118, 10], [30, 20]]); ink(7, '#6fc9f5');
        poly([[120, 0], [30, -20], [-118, -8], [-60, 0]]); g.fillStyle = '#d8f8ff'; g.fill();
        poly([[120, 0], [30, 20], [-118, 10], [-60, 0]]); g.fillStyle = '#2c82cc'; g.fill();
        poly([[120, 0], [30, -20], [-10, -6]]); g.fillStyle = '#ffffff'; g.fill();
    });
    cell('potion', () => {
        g.beginPath(); g.moveTo(-13, -50); g.lineTo(-13, -18); g.bezierCurveTo(-48, -2, -44, 70, 0, 70); g.bezierCurveTo(44, 70, 48, -2, 13, -18); g.lineTo(13, -50); g.closePath(); ink(8, 'rgba(230,245,255,.5)');
        g.save(); g.clip(); g.fillStyle = lin(0, 4, 0, 72, W(1), 'rgba(170,170,170,1)'); g.fillRect(-48, 12, 96, 70); g.restore();
        g.beginPath(); g.rect(-17, -70, 34, 22); ink(7, '#9a6a3c');
        g.beginPath(); g.ellipse(-17, 22, 6, 18, 0.25, 0, 7); g.fillStyle = W(0.85); g.fill();
    });
    cell('cross', () => { poly([[-13, -40], [13, -40], [13, -13], [40, -13], [40, 13], [13, 13], [13, 40], [-13, 40], [-13, 13], [-40, 13], [-40, -13], [-13, -13]]); g.fillStyle = W(1); g.fill(); });
    cell('heart', () => { g.beginPath(); g.moveTo(0, 38); g.bezierCurveTo(-58, -4, -36, -46, 0, -20); g.bezierCurveTo(36, -46, 58, -4, 0, 38); g.fillStyle = W(1); g.fill(); });
    cell('chest', () => {
        g.beginPath(); g.roundRect(-84, -44, 168, 116, 10); ink(9, lin(0, -44, 0, 72, '#a8642e', '#5c3114'));
        g.fillStyle = '#3a1d0a'; [-12, 22].forEach(y => g.fillRect(-80, y, 160, 4));
        g.fillStyle = lin(0, -44, 0, 72, '#ffe08a', '#b87a1e'); [-70, 50].forEach(x => { g.beginPath(); g.rect(x, -44, 20, 116); ink(5, g.fillStyle); g.fillStyle = lin(0, -44, 0, 72, '#ffe08a', '#b87a1e'); });
        g.beginPath(); g.roundRect(-16, -36, 32, 42, 6); ink(6, '#f5cf62'); g.fillStyle = VFX_INK; g.beginPath(); g.arc(0, -18, 6, 0, 7); g.fill(); g.fillRect(-3, -18, 6, 14);
    });
    cell('chestlid', () => {
        g.beginPath(); g.moveTo(-84, 48); g.lineTo(-84, 6); g.bezierCurveTo(-80, -50, 80, -50, 84, 6); g.lineTo(84, 48); g.closePath(); ink(9, lin(0, -44, 0, 48, '#c67f3e', '#74421c'));
        [-70, 50].forEach(x => { g.beginPath(); g.rect(x, -18, 20, 66); ink(5, lin(0, -20, 0, 48, '#fff0a8', '#c98a26')); });
    });
    cell('thorn', () => {
        g.beginPath(); g.moveTo(-60, 46); g.bezierCurveTo(-20, 40, -30, -20, 8, -22); g.bezierCurveTo(34, -24, 34, 6, 58, -8); g.lineWidth = 20; g.strokeStyle = VFX_INK; g.stroke(); g.lineWidth = 11; g.strokeStyle = '#5f9a3c'; g.stroke();
        [[-34, 20, -54, 4], [-14, -6, -34, -24], [14, -24, 14, -48], [40, -6, 52, -30], [-22, 34, -4, 48]].forEach(p => { poly([[p[0] - 5, p[1] + 4], [p[2], p[3]], [p[0] + 7, p[1] - 2]]); ink(4, '#d8e8a8'); });
    });
    cell('chain', () => { g.beginPath(); g.ellipse(0, 0, 14, 24, 0, 0, 7); g.lineWidth = 15; g.strokeStyle = VFX_INK; g.stroke(); g.lineWidth = 8; g.strokeStyle = '#c3cbdc'; g.stroke(); });
    cell('meteor', () => {
        poly([[-70, 12], [-52, -46], [-4, -76], [52, -52], [76, 4], [44, 62], [-20, 74]]); ink(10, '#4a2a22');
        poly([[-52, -46], [-4, -76], [52, -52], [10, -22], [-30, -20]]); g.fillStyle = '#80503c'; g.fill();
        g.lineWidth = 8; g.strokeStyle = '#ff8a1e'; g.beginPath(); g.moveTo(-50, 14); g.lineTo(-14, 4); g.lineTo(6, 34); g.lineTo(40, 26); g.moveTo(-14, 4); g.lineTo(10, -22); g.lineTo(48, -20); g.stroke();
        g.lineWidth = 3; g.strokeStyle = '#fff3b0'; g.stroke();
    });
    cell('barrel', () => {
        g.beginPath(); g.moveTo(-40, -66); g.bezierCurveTo(-58, -24, -58, 24, -40, 66); g.lineTo(40, 66); g.bezierCurveTo(58, 24, 58, -24, 40, -66); g.closePath(); ink(9, lin(-50, 0, 50, 0, '#6b3516', '#c8763a', '#5c2c10'));
        [-40, 30].forEach(y => { g.beginPath(); g.rect(-54, y, 108, 13); ink(5, lin(-54, 0, 54, 0, '#4b515e', '#b7c0d0', '#3a3f4a')); });
        g.fillStyle = '#ffd24a'; poly([[4, -20], [-16, 8], [-2, 8], [-6, 26], [16, -4], [2, -4]]); ink(4, '#ffd24a');
    });
    cell('swirl', () => { g.beginPath(); for (let i = 0; i < 60; i++) { const a = i * 0.2, r = i * 0.9; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } g.lineWidth = 8; g.strokeStyle = W(1); g.stroke(); });
    cell('sunray', () => {
        for (let i = 0; i < 12; i++) {
            g.save(); g.rotate(i * Math.PI / 6); poly([[-7, 0], [0, i % 2 ? -62 : -94], [7, 0]]); g.fillStyle = lin(0, 0, 0, -90, W(0.95), W(0)); g.fill(); g.restore();
        }
    });
    cell('claw', () => { poly([[-60, 8], [0, -24], [60, 2], [0, -4]]); g.fillStyle = W(1); g.fill(); });
    cell('clock', () => {
        g.lineWidth = 9; g.strokeStyle = W(1); g.beginPath(); g.arc(0, 0, 84, 0, 7); g.stroke(); g.lineWidth = 4; g.beginPath(); g.arc(0, 0, 70, 0, 7); g.stroke();
        for (let i = 0; i < 12; i++) { g.save(); g.rotate(i * Math.PI / 6); g.fillStyle = W(1); g.fillRect(-3, -66, 6, i % 3 ? 9 : 18); g.restore(); }
        g.beginPath(); g.arc(0, 0, 7, 0, 7); g.fill();
    });
    cell('eye', () => {
        g.beginPath(); g.moveTo(-70, 0); g.quadraticCurveTo(0, -62, 70, 0); g.quadraticCurveTo(0, 62, -70, 0); g.lineWidth = 8; g.strokeStyle = W(1); g.stroke(); g.fillStyle = W(0.2); g.fill();
        g.beginPath(); g.arc(0, 0, 22, 0, 7); g.fillStyle = W(0.9); g.fill(); g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.ellipse(0, 0, 5, 17, 0, 0, 7); g.fill();
    });
    cell('cloudtop', () => {
        const b = [[-84, 24, 40], [-44, -10, 48], [10, -24, 52], [62, -2, 46], [96, 30, 34], [0, 30, 46]];
        g.beginPath(); b.forEach(c => { g.moveTo(c[0] + c[2], c[1]); g.arc(c[0], c[1], c[2], 0, 7); }); g.lineWidth = 12; g.strokeStyle = VFX_INK; g.stroke();
        g.fillStyle = '#4c5478'; g.fill();
        g.save(); g.clip(); b.forEach(c => { g.fillStyle = rad(c[0] - 8, c[1] - c[2] * 0.5, c[2], '#aab4dc', 'rgba(120,132,178,.7)', 'rgba(76,84,120,0)'); g.fillRect(-144, -80, 288, 160); }); g.restore();
    });
    cell('dagger', () => {
        poly([[-12, -13], [58, -11], [92, 0], [58, 11], [-12, 13]]); ink(7, '#dfe8f4');
        poly([[-12, 1], [92, 0], [58, 11], [-12, 13]]); g.fillStyle = '#7f90aa'; g.fill();
        g.beginPath(); g.rect(-70, -8, 54, 16); ink(7, '#5a3420'); g.beginPath(); g.roundRect(-22, -24, 13, 48, 4); ink(6, '#e0b048');
        g.beginPath(); g.arc(-76, 0, 10, 0, 7); ink(6, '#e0b048');
    });
    cell('bone', () => {
        const part = (w, col) => { g.strokeStyle = g.fillStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(-46, 0); g.lineTo(46, 0); g.stroke(); [[-54, -10], [-54, 10], [54, -10], [54, 10]].forEach(p => { g.beginPath(); g.arc(p[0], p[1], w * 0.62, 0, 7); g.fill(); }); };
        part(25, VFX_INK); part(16, '#efe3c6');
        g.fillStyle = '#fffaf0'; g.fillRect(-44, -6, 88, 4);
    });
    cell('axe', () => {
        g.beginPath(); g.roundRect(-74, -7, 136, 14, 5); ink(8, '#7a4a28');
        const head = sy => { g.beginPath(); g.moveTo(22, sy * 6); g.lineTo(52, sy * 6); g.bezierCurveTo(54, sy * 24, 62, sy * 34, 70, sy * 44); g.bezierCurveTo(44, sy * 58, 14, sy * 54, 2, sy * 42); g.bezierCurveTo(12, sy * 34, 20, sy * 22, 22, sy * 6); g.closePath(); ink(8, lin(0, sy * 6, 0, sy * 56, '#5f6b80', '#eef4fc')); };
        head(-1); head(1);
        g.beginPath(); g.roundRect(24, -11, 26, 22, 4); ink(6, '#b8332a');
    });
    cell('wave', () => {
        g.beginPath(); g.moveTo(-60, -120); g.quadraticCurveTo(120, 0, -60, 120); g.quadraticCurveTo(44, 0, -60, -120);
        g.fillStyle = rad(-80, 0, 150, W(0), W(0.1), W(0.55), W(1)); g.fill();
    });
    cell('tooth', () => { poly([[-14, -40], [14, -40], [4, 42]]); ink(6, lin(-14, 0, 14, 0, '#fff', '#b9ab8c')); });
    return cv;
}

function vfxTex(name) {
    if (!VFX.atlas) {
        const source = PIXI.Texture.from(vfxPaintAtlas()).source;
        source.scaleMode = 'linear';
        VFX.atlas = {};
        Object.keys(VFX_CELLS).forEach(k => {
            const [x, y, w, h] = VFX_CELLS[k];
            VFX.atlas[k] = new PIXI.Texture({ source, frame: new PIXI.Rectangle(x, y, w, h) });
        });
    }
    return VFX.atlas[name];
}

// --- the builder -----------------------------------------------------------------------
const VFX_EASE = {
    out: t => 1 - Math.pow(1 - t, 3), in: t => t * t * t, inOut: t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    back: t => 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2), line: t => t,
};
// [core, body, edge] of any one color, like VFX_PAL's
function vfxPalette(hex) {
    const mix = (to, k) => [16, 8, 0].reduce((sum, b) => sum | (Math.round(((hex >> b) & 255) * (1 - k) + ((to >> b) & 255) * k) << b), 0);
    return [mix(0xffffff, 0.78), hex, mix(0x10081c, 0.6)];
}
const vfxPick = (v, r) => (Array.isArray(v) ? v[0] + (v[1] - v[0]) * r : v);

class VfxBuild {
    // o: ms (how long it plays in all), hit (ms of its contact), loop,
    // scale (of the whole effect), body (its origin is mid-body, not the
    // feet), reach (units to the foe), tx (units to its target)
    constructor(o) {
        this.front = new PIXI.Container();
        this.back = new PIXI.Container();
        this.layers = [];
        this.count = 0; // particles
        this.D = o.ms;
        this.H = o.hit || 0;
        this.loop = !!o.loop;
        const k = o.scale || 1;
        this.cy = o.body ? 0 : -24 / k;  // the middle of a body
        this.gy = o.body ? 24 / k : 0;   // the floor
        this.tx = o.tx || 0;
        this.reach = o.reach || o.tx || 110;
        this.color = o.color; // for the recipes drawn in any color (cast-*)
        this.rand = typeof cgRand === 'function' ? cgRand : Math.random;
        // fewer particles when a lot is going on already
        this.density = VFX.lite || VFX.live > VFX.maxLive * 0.6 ? 0.45 : 1;
    }

    // A shader quad. at / ms: when and how long (loops: the whole effect).
    // x, y: its middle (with ay: 1 its bottom edge); w, h in units;
    // c: [core, body, edge]; p: the shader's parameters.
    S(kind, o) {
        const at = o.at || 0, ms = o.ms || Math.max(1, this.D - at), w = o.w, h = o.h || o.w;
        const c = o.c || [0xffffff, 0xffffff, 0xffffff];
        const uniforms = new PIXI.UniformGroup({
            uT: { value: 0, type: 'f32' }, uAge: { value: 0, type: 'f32' },
            uSeed: { value: this.rand() * 40, type: 'f32' }, uAlpha: { value: 1, type: 'f32' },
            uSize: { value: new Float32Array([w, h]), type: 'vec2<f32>' },
            uA: { value: vfxRgb(c[0]), type: 'vec3<f32>' }, uB: { value: vfxRgb(c[1]), type: 'vec3<f32>' }, uC: { value: vfxRgb(c[2] === undefined ? c[1] : c[2]), type: 'vec3<f32>' },
            uDetail: { value: VFX.lite ? 2 : 4, type: 'f32' },
            uP: { value: new Float32Array([0, 1, 2, 3].map(i => (o.p && o.p[i]) || 0)), type: 'vec4<f32>' },
        });
        const mesh = new PIXI.Mesh({ geometry: vfxQuad(), shader: new PIXI.Shader({ glProgram: vfxProgram(kind), resources: { vfx: uniforms } }) });
        const ay = o.ay === undefined ? 0.5 : o.ay, ax = o.ax === undefined ? 0.5 : o.ax;
        mesh.scale.set(o.flip ? -w : w, h);
        mesh.pivot.set(ax - 0.5, ay - 0.5);
        mesh.rotation = o.rot || 0;
        mesh.position.set(o.x || 0, o.y || 0);
        mesh.visible = false;
        (o.back ? this.back : this.front).addChild(mesh);
        this.layers.push({
            at, ms, node: mesh,
            draw: (t, age) => {
                const u = uniforms.uniforms;
                u.uT = t; u.uAge = age / 1000;
                u.uAlpha = (o.alpha === undefined ? 1 : o.alpha) * (o.fade ? o.fade(t) : 1);
                if (o.move) o.move(t, mesh, w, h);
                uniforms.update();
            },
        });
        return mesh;
    }

    // A light in the air plus its pool on the floor: what makes an effect
    // light the fighters. size in units.
    light(color, size, o) {
        o = o || {};
        // lights add up: the more are lit (in this effect and the others on
        // screen), the dimmer each new one, or an ult bleaches the arena
        this.lights = (this.lights || 0) + 1;
        const dim = 1 / (1 + 0.45 * VFX.effects + 0.12 * (this.lights - 1));
        const fade = o.fade || (t => (t < 0.12 ? t / 0.12 : Math.pow(1 - (t - 0.12) / 0.88, 1.6)));
        const base = { at: o.at, ms: o.ms, c: [o.core || color, color, color], x: o.x || 0, fade };
        this.S('light', Object.assign({}, base, { y: o.y === undefined ? this.cy : o.y, w: size, p: [1.9, o.flicker || 0], alpha: (o.alpha || 1) * 0.45 * dim }));
        this.S('light', Object.assign({}, base, { y: this.gy, w: size * 1.1, h: size * 0.28, p: [1.5, o.flicker || 0], alpha: (o.alpha || 1) * 0.6 * dim, back: true }));
    }

    // Particles. Each lives life ms, born somewhere in [at, at + over];
    // in a loop they keep being reborn. From (x, y) +- (dx, dy):
    //   a: [from, to] direction (radians, -PI/2 is up), v: speed (units/s),
    //   g: gravity, drag, size: [born, dying] (units across), tex, c: colors,
    //   add: light (default) or paint, aim: points along its flight,
    //   spin: turns/s, sway: side to side (units), inward: flies IN to
    //   (x, y) from this far away, orbit: circles at this radius
    P(n, o) {
        const count = Math.max(1, Math.round(n * this.density));
        const at = o.at || 0, over = o.over === undefined ? 60 : o.over, tex = vfxTex(o.tex || 'spark');
        const colors = [].concat(o.c === undefined ? 0xffffff : o.c);
        const add = o.add === undefined ? true : o.add, box = o.back ? this.back : this.front;
        for (let i = 0; i < count; i++) {
            const r = this.rand;
            const s = new PIXI.Sprite(tex);
            s.anchor.set(0.5);
            s.tint = colors[Math.floor(r() * colors.length)];
            if (add) s.blendMode = 'add';
            s.visible = false;
            box.addChild(s);
            const life = vfxPick(o.life || 500, r()), born = at + over * (o.even ? i / count : r());
            const ang = vfxPick(o.a || [0, Math.PI * 2], o.even && !o.a ? i / count : r()), v = vfxPick(o.v || 0, r());
            const x0 = (o.x || 0) + (r() * 2 - 1) * (o.dx || 0), y0 = (o.y === undefined ? this.cy : o.y) + (r() * 2 - 1) * (o.dy || 0);
            const size0 = vfxPick(o.size ? o.size[0] : 4, r()), size1 = vfxPick(o.size ? o.size[1] : 0, r());
            const spin = vfxPick(o.spin || 0, r()) * (r() < 0.5 ? -1 : 1) * Math.PI * 2, rot0 = o.rot0 !== undefined ? o.rot0 : o.aim ? 0 : r() * Math.PI * 2;
            const sway = vfxPick(o.sway || 0, r()), ph = r() * 6.28, drag = o.drag || 0, grav = o.g || 0;
            const inward = vfxPick(o.inward || 0, r()), orbit = vfxPick(o.orbit || 0, r()), flat = o.flat === undefined ? 1 : o.flat;
            const peak = o.alpha === undefined ? 1 : o.alpha, stretch = o.stretch || 1, floor = o.floor;
            const unit = 1 / tex.frame.width;
            this.layers.push({
                at: born, ms: life, node: s, cycle: this.loop && o.cycle !== false,
                draw: t => {
                    const sec = t * life / 1000;
                    let x, y, vx, vy;
                    if (inward) {
                        const e = VFX_EASE.in(t), d = inward * (1 - e), tw = ang + (o.twist || 0) * t;
                        x = x0 + Math.cos(tw) * d; y = y0 + Math.sin(tw) * d * flat;
                        vx = -Math.cos(tw); vy = -Math.sin(tw) * flat;
                    } else if (orbit) {
                        const a = ang + (o.turn || 4) * sec;
                        x = x0 + Math.cos(a) * orbit; y = y0 + Math.sin(a) * orbit * flat + Math.sin(ph + sec * 3) * 2 + v * Math.sin(-Math.PI / 2) * sec;
                        vx = -Math.sin(a); vy = Math.cos(a) * flat;
                        s.zIndex = Math.sin(a);
                    } else {
                        const k = drag ? (1 - Math.exp(-drag * sec)) / drag : sec, kv = drag ? Math.exp(-drag * sec) : 1;
                        x = x0 + Math.cos(ang) * v * k; y = y0 + Math.sin(ang) * v * k * flat + 0.5 * grav * sec * sec;
                        vx = Math.cos(ang) * v * kv; vy = Math.sin(ang) * v * kv * flat + grav * sec;
                    }
                    if (sway) x += Math.sin(ph + sec * 5) * sway * Math.min(1, t * 3);
                    if (floor !== undefined && y > floor) y = floor;
                    s.position.set(x, y);
                    s.rotation = o.aim ? Math.atan2(vy, vx) : rot0 + spin * sec;
                    const size = size0 + (size1 - size0) * (o.grow ? VFX_EASE.out(t) : t);
                    s.scale.set(size * unit * stretch, size * unit);
                    s.alpha = peak * (t < 0.12 ? t / 0.12 : t > 0.65 ? (1 - t) / 0.35 : 1);
                },
            });
            this.count++;
        }
    }

    // One sprite with its own animation: fn(t, sprite, age) sets position,
    // rotation, scale and alpha. w: its width in units at scale 1 (fn gets
    // the base scale as sprite.k).
    X(tex, o, fn) {
        const t0 = vfxTex(tex), s = new PIXI.Sprite(t0), at = o.at || 0, ms = o.ms || Math.max(1, this.D - at);
        s.anchor.set(o.ax === undefined ? 0.5 : o.ax, o.ay === undefined ? 0.5 : o.ay);
        s.k = (o.w || 20) / t0.frame.width;
        s.scale.set(s.k);
        s.position.set(o.x || 0, o.y || 0);
        if (o.c !== undefined) s.tint = o.c;
        if (o.add) s.blendMode = 'add';
        s.visible = false;
        (o.back ? this.back : this.front).addChild(s);
        this.layers.push({ at, ms, node: s, draw: (t, age) => { if (fn) fn(t, s, age); } });
        return s;
    }

    // Draws the whole effect as it is `age` ms after it began.
    frame(age) {
        for (const l of this.layers) {
            let a = age - l.at;
            if (l.cycle && a > 0) {
                a %= l.ms;
            }
            const on = a >= 0 && a <= l.ms;
            l.node.visible = on;
            if (on) l.draw(Math.min(1, a / l.ms), a);
        }
        if (this.loop) {
            // a loop eases in, and out at the end of its time
            const k = Math.max(0, Math.min(1, age / Math.min(160, this.D * 0.15), (this.D - age) / (this.D * 0.18)));
            this.front.alpha = this.back.alpha = k;
            for (const l of this.layers) {
                const g = l.node.shader && l.node.shader.resources.vfx;
                if (g && l.node.visible) { g.uniforms.uAlpha *= k; g.update(); }
            }
        }
    }

    destroy() {
        VFX.live -= this.count;
        VFX.effects--;
        for (const c of [this.front, this.back]) {
            if (c.parent) c.parent.removeChild(c);
            c.destroy({ children: true });
        }
    }
}

// Builds effect `name` (see VfxBuild for o). Null if it can't be drawn:
// the caller falls back to the old vector effects.
function vfxBuild(name, o) {
    if (!vfxHas(name)) return null;
    let v = null;
    try {
        v = new VfxBuild(o);
        VFX_RECIPES[name](v);
        VFX.live += v.count;
        VFX.effects++;
        v.frame(0);
        return v;
    } catch (e) {
        console.warn('vfx: ' + name + ' could not be drawn, using the old effects', e);
        VFX.broken = true;
        return null;
    }
}

// Compiles the shaders one at a time while nothing else happens, so the
// first fireball of a fight doesn't stutter. Each is drawn once, tiny and
// invisible.
function vfxWarm() {
    if (VFX.warm || VFX.broken || typeof PIXI === 'undefined' || (typeof window !== 'undefined' && window.PFX_NO_PRELOAD)) return;
    VFX.warm = true;
    cgInitShared().then(() => {
        const kinds = Object.keys(VFX_SHADERS), later = fn => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 1200 }) : setTimeout(fn, 120));
        const next = () => {
            const kind = kinds.shift(), r = cgShared.renderer;
            if (!kind || !r || cgShared.lost || !cgEffectsEnabled()) return;
            try {
                const v = new VfxBuild({ ms: 1000 }), rt = PIXI.RenderTexture.create({ width: 4, height: 4 });
                v.S(kind, { w: 4, alpha: 0, p: [1, 1, 1, 1] });
                VFX.effects++; // destroy() takes it off again
                v.frame(500);
                r.render({ container: v.front, target: rt, clear: true });
                rt.destroy(true);
                v.destroy();
            } catch (e) {
                console.warn('vfx: shader ' + kind, e);
                VFX.broken = true;
                return;
            }
            later(next);
        };
        vfxTex('glow');
        later(next);
    });
}
