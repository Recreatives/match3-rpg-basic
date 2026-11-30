// --- VFX RECIPES ----------------------------------------------------------------------
// What every combat effect looks like, built from vfx.js's layers. A recipe
// gets the builder v (see VfxBuild): v.D how long it plays, v.H when it
// hits (ms), v.cy the middle of a body, v.gy the floor, v.tx how far ahead
// its target stands, v.reach how far the foe is. Units: a fighter is 48
// tall, the effect faces right, up is negative. The names are the ones the
// moves ask for (moves.js CG_PFX_MOVES, pfx.js); their lengths and contact
// times come from VFX_TIMES at the end.
//
// Each element has its own SHAPE, not just its color: fire licks upwards,
// ice breaks in straight edges, lightning forks, shadow pulls inwards, holy
// light falls straight down, nature grows, poison drips and bubbles.

const VFX_PAL = { // [hot core, body, dark edge]
    fire: [0xfff6b8, 0xff961c, 0xb0200a], ice: [0xffffff, 0x7fdcff, 0x1f5fb8], arcane: [0xfff0ff, 0xc86bff, 0x4a1aa8],
    holy: [0xfffdf0, 0xffd65a, 0xb87412], shadow: [0xe9bfff, 0x8d38da, 0x1c0833], storm: [0xffffff, 0x86c8ff, 0x2c4fd8],
    nature: [0xf4ffc0, 0x7fd04a, 0x1f6a2c], poison: [0xf3ffb0, 0x9be02c, 0x2f6a12], blood: [0xffd8cf, 0xf0303c, 0x6a0614],
    steel: [0xffffff, 0xcfe2f5, 0x5478ac], earth: [0xe8d6b0, 0xa08660, 0x46382a], soul: [0xf0fffa, 0x6fe8c8, 0x14685e],
    dust: [0xe6dccb, 0xb5a78f, 0x6c604f], gold: [0xfffdf0, 0xffc93c, 0xd05a10], smoke: [0xb9b4bd, 0x6d6873, 0x2c2931],
    blue: [0xf2f9ff, 0x4fa8ff, 0x1748c8], yellow: [0xfffde0, 0xffd92e, 0xb87a06], green: [0xf0ffe8, 0x4fe07a, 0x0b7a34],
    orange: [0xfff4d8, 0xff8f2a, 0xb83a06], red: [0xffe6e0, 0xff4545, 0x98101c], teal: [0xecfffb, 0x3fe6cf, 0x0a7a78],
};
const VFX_UP = -Math.PI / 2;

// --- shared pieces ---
const VfxBits = {
    // the bright pop of a contact
    pop(v, P, size, o) {
        o = o || {};
        const at = o.at || 0, x = o.x || 0, y = o.y === undefined ? v.cy : o.y, a0 = v.rand() * 6.28;
        v.light(P[1], size * 2.6, { at, ms: 420, x, y, core: P[0] });
        v.X('sunray', { at, ms: 230, w: size * 2, x, y, c: P[1], add: true }, (t, s) => {
            s.rotation = a0 + t * 0.25; s.scale.set(s.k * (0.35 + 0.9 * VFX_EASE.out(t))); s.alpha = 1 - t * t;
        });
        v.X('star', { at, ms: 260, w: size * 1.15, x, y, c: P[0], add: true }, (t, s) => {
            s.rotation = a0 - t * 0.5; s.scale.set(s.k * (1.1 - 0.9 * t), s.k * (1.1 - 0.5 * t)); s.alpha = 1 - t * t;
        });
    },
    sparks(v, n, P, o) {
        v.P(n, Object.assign({ tex: 'spark', aim: true, c: [P[0], P[1], P[1]], v: [90, 260], drag: 3.6, g: 140, life: [280, 600], size: [[11, 21], 4], over: 30 }, o));
    },
    motes(v, n, P, o) {
        v.P(n, Object.assign({ tex: 'glow', c: [P[0], P[1]], life: [500, 1000], size: [[3, 6], 0], a: [VFX_UP - 0.5, VFX_UP + 0.5], v: [14, 40], sway: 3, over: 400 }, o));
    },
    ring(v, P, size, o) {
        v.S('ring', Object.assign({ w: size, ms: 480, y: v.cy, c: P, p: [1, 0.5, 0.12, 0.25] }, o));
    },
    floorRing(v, P, size, o) {
        v.S('ring', Object.assign({ w: size, h: size * 0.3, ms: 620, y: v.gy, c: P, p: [1.1, 0.7, 0.1, 0.4], back: true }, o));
    },
    dust(v, n, spread, o) {
        o = o || {};
        const at = o.at || 0, P = o.c || VFX_PAL.dust;
        for (let i = 0; i < n; i++) {
            const side = n === 1 ? 0 : i / (n - 1) * 2 - 1, s = 24 + v.rand() * 16;
            v.S('cloud', {
                at: at + v.rand() * 60, ms: 650 + v.rand() * 450, w: s * 1.25, h: s, c: P, p: [0.8, 1, 0, 1], back: i % 2 === 0,
                x: 0, y: v.gy - s * 0.28,
                move: (t, m) => { m.position.x = (o.x || 0) + side * spread * (0.35 + 0.65 * VFX_EASE.out(t)); m.position.y = v.gy - s * 0.28 - t * 7; },
            });
        }
    },
    rocks(v, n, o) {
        v.P(n, Object.assign({ tex: 'rock', add: false, y: v.gy - 2, a: [VFX_UP - 0.9, VFX_UP + 0.9], v: [80, 190], g: 420, spin: [0.6, 2], life: [520, 900], size: [[4, 10], [3, 8]], floor: v.gy, alpha: 1, over: 40 }, o));
    },
    slash(v, P, o) {
        // o: at, ms, x, y, size, a0, a1, width, squash
        v.S('slash', { at: o.at || 0, ms: o.ms || 380, x: o.x || 0, y: o.y === undefined ? v.cy : o.y, w: o.size, h: o.size * (o.squash || 1), rot: o.rot || 0, c: P, p: [o.a0, o.a1, 0.94, (o.width || 0.42) * 0.85], back: o.back });
    },
    // a cut through the foe: the crescent, its pop, its sparks
    cut(v, P, o) {
        const x = o.x === undefined ? v.tx : o.x, hit = o.hit === undefined ? v.H : o.hit;
        VfxBits.slash(v, P, Object.assign({}, o, { x: x - (o.size * 0.4), at: Math.max(0, hit - 90) }));
        VfxBits.pop(v, P, o.pop || 26, { at: hit, x, y: o.py });
        VfxBits.sparks(v, o.sparks || 9, P, { at: hit, x, y: o.py === undefined ? v.cy : o.py, a: o.dir || [-0.9, 0.9] });
    },
    blast(v, P, size, o) {
        o = o || {};
        const at = o.at || 0, x = o.x || 0, y = o.y === undefined ? v.cy : o.y;
        v.light(P[1], size * 2, { at, ms: 620, x, y, core: P[1], alpha: 0.75 });
        v.S('blast', { at, ms: o.ms || 900, x, y, w: size, c: P, p: [o.heat === undefined ? 0.35 : o.heat, 1, 0.3, 0] });
        v.S('blast', { at: at + 40, ms: (o.ms || 900) * 1.1, x: x - size * 0.2, y: y + size * 0.1, w: size * 0.7, c: P, p: [0.2, 1.1, 0.35, 0], back: true });
        VfxBits.pop(v, P, size * 0.5, { at, x, y });
        VfxBits.sparks(v, o.sparks || 16, P, { at, x, y, v: [100, 300], size: [[10, 20], 3], life: [320, 720] });
    },
    embers(v, n, P, o) {
        v.P(n, Object.assign({ tex: 'glow', c: [P[0], P[1], P[2]], a: [VFX_UP - 0.6, VFX_UP + 0.6], v: [25, 80], drag: 1.4, g: -20, sway: 4, life: [600, 1300], size: [[2.5, 5], 0], over: 350 }, o));
    },
    flame(v, P, o) {
        v.S('fire', Object.assign({ w: 40, h: 60, ay: 1, y: v.gy + 2, c: P, p: [1, 0.75, 1.3, v.loop ? 1 : 0] }, o));
    },
    circle(v, P, size, o) {
        o = o || {};
        v.light(P[1], size * 0.9, { at: o.at, ms: o.ms, y: v.gy - 6, alpha: 0.55, fade: t => Math.min(1, t * 5, (1 - t) * 4) });
        v.S('rune', { at: o.at, ms: o.ms, w: size, h: size * 0.32, y: v.gy, c: P, p: [o.n || 6, o.step || 2, o.spin || 1.1, 0], back: true });
    },
    aura(v, P, o) {
        o = o || {};
        VfxBits.motes(v, o.n || 14, P, { y: v.gy - 4, dx: 15, dy: 4, v: [35, 85], life: [450, 900], over: v.D * 0.7 });
    },
    // solid spikes shooting out of the floor at x
    spikes(v, tex, list, o) {
        list.forEach(([x, h, lean, delay]) => {
            const at = (o.at || 0) + (delay || 0), ms = o.ms || 900;
            v.X(tex, { at, ms, w: h * 0.5, x, y: v.gy + 2, ay: 1, back: (x | 0) % 2 === 0 }, (t, s) => {
                const up = VFX_EASE.back(Math.min(1, t / 0.16)), down = t > 0.75 ? 1 - VFX_EASE.in((t - 0.75) / 0.25) : 1;
                s.rotation = lean || 0; s.scale.set(s.k * (0.75 + 0.25 * up), s.k * up * down); s.alpha = Math.min(1, down * 2);
            });
        });
    },
    bolt(v, P, x0, y0, x1, y1, o) {
        o = o || {};
        const len = Math.hypot(x1 - x0, y1 - y0);
        v.S('bolt', { at: o.at || 0, ms: o.ms || 420, x: x0, y: y0, ax: 0, w: len, h: o.h || 44, rot: Math.atan2(y1 - y0, x1 - x0), c: P, p: [o.wild === undefined ? 0.8 : o.wild, o.branches === undefined ? 2 : o.branches, o.reveal || 0.1, o.thick || 1.5] });
    },
    crackle(v, P, n, r, o) {
        o = o || {};
        for (let i = 0; i < n; i++) {
            const a = v.rand() * 6.28, b = a + 1 + v.rand() * 1.8, at = (o.at || 0) + i * (o.gap || 70), cy = o.y === undefined ? v.cy : o.y, x = o.x || 0;
            VfxBits.bolt(v, P, x + Math.cos(a) * r, cy + Math.sin(a) * r * 1.2, x + Math.cos(b) * r, cy + Math.sin(b) * r * 1.2, { at, ms: 190, h: 18, branches: 0, thick: 0.9, wild: 0.9 });
        }
    },
    bubbles(v, n, P, o) {
        v.P(n, Object.assign({ tex: 'bubble', c: [P[0], P[1]], a: [VFX_UP - 0.2, VFX_UP + 0.2], v: [14, 38], sway: 4, life: [600, 1100], size: [[2, 4], [4, 7]], over: v.D * 0.6, y: v.gy - 4, dx: 18 }, o));
    },
};

const VFX_RECIPES = (() => {
    const B = VfxBits, C = VFX_PAL, R = {};
    const PI = Math.PI;

    // --- fire ---
    R['fire-fireball'] = v => {
        v.light(C.fire[1], 90, { y: 0, flicker: 14, fade: () => 0.9, x: 6 });
        v.S('comet', { w: 112, h: 46, ax: 0.8, c: C.fire, p: [0.5, 1, 0.6, 0] });
        v.P(16, { tex: 'glow', c: [C.fire[0], C.fire[1], C.fire[2]], x: -10, y: 0, dy: 5, dx: 8, a: [PI - 0.35, PI + 0.35], v: [60, 150], drag: 2, life: [220, 480], size: [[3, 6], 0], over: 480 });
    };
    R['explosions-small-explosion'] = v => {
        const y = v.gy - 30;
        B.blast(v, C.fire, 128, { y });
        B.floorRing(v, C.fire, 190);
        B.dust(v, 5, 66, { c: C.smoke });
        B.embers(v, 22, C.fire, { y, dx: 26, dy: 16 });
        B.rocks(v, 6);
    };
    R['explosions-barrel-explosion'] = v => {
        const h = v.H, y = v.gy - 34;
        v.X('barrel', { ms: h, w: 24, x: 0, y: v.gy, ay: 1 }, (t, s) => {
            const drop = t < 0.45 ? 1 - VFX_EASE.in(t / 0.45) : 0;
            s.y = v.gy - drop * 110; s.rotation = drop * 1.2 + (t > 0.5 ? Math.sin(t * 90) * 0.08 : 0);
            s.tint = t > 0.5 && Math.sin(t * 60) > 0 ? 0xffb090 : 0xffffff;
        });
        B.sparks(v, 12, C.fire, { at: h * 0.45, over: h * 0.5, x: 2, y: v.gy - 38, a: [VFX_UP - 0.8, VFX_UP + 0.8], v: [30, 90], size: [[4, 8], 1] });
        B.blast(v, C.fire, 176, { at: h, y, ms: 1150, heat: 0.45, sparks: 24 });
        v.S('blast', { at: h + 110, ms: 950, x: 34, y: y - 16, w: 92, c: C.fire, p: [0.25, 1, 0.3, 0] });
        v.S('blast', { at: h + 170, ms: 900, x: -38, y: y - 4, w: 84, c: C.fire, p: [0.2, 1, 0.3, 0] });
        B.floorRing(v, C.fire, 250, { at: h });
        B.dust(v, 6, 92, { at: h, c: C.smoke });
        v.P(10, { tex: 'bit', add: false, at: h, c: [0x8a4a20, 0xb06a34, 0x5c2c10], y, a: [VFX_UP - 1.3, VFX_UP + 1.3], v: [110, 250], g: 420, spin: [1, 3], life: [600, 1000], size: [[8, 14], [6, 10]], floor: v.gy });
        B.embers(v, 24, C.fire, { at: h + 60, y, dx: 40, dy: 20 });
    };
    R['explosions-dirt-explosion'] = v => {
        const y = v.gy - 26;
        B.pop(v, C.dust, 40, { y: v.gy - 8 });
        v.S('blast', { ms: 950, w: 130, y, c: C.earth, p: [0, 1.2, 0.2, 0] });
        B.floorRing(v, C.dust, 210);
        B.dust(v, 6, 88);
        B.rocks(v, 16, { v: [110, 280], size: [[5, 13], [4, 10]] });
        v.S('crack', { ms: 1200, w: 150, h: 46, y: v.gy, c: [0xffe2a8, 0xd89a4a, 0x2a1f18], p: [9, 0.16, 0, 0], back: true });
    };
    R['explosions-smoke-bomb'] = v => {
        B.pop(v, C.smoke, 26, { y: v.gy - 14 });
        [[-30, -16, 74], [28, -18, 78], [0, -32, 92], [-12, -10, 64], [16, -44, 60]].forEach(([x, y, s], i) => {
            v.S('cloud', { at: i * 35, ms: 1450 - i * 60, w: s * 1.2, h: s, c: C.smoke, p: [0.96, 1, 0, 0.5], back: i === 1, y: v.gy + y,
                move: (t, m) => { m.position.set(x * (0.4 + 0.7 * VFX_EASE.out(t)), v.gy + y - t * 12); } });
        });
        B.sparks(v, 8, C.smoke, { y: v.gy - 12 });
    };
    R['fire-meteor'] = v => {
        const h = v.H, y = v.gy - 28, x0 = -118, y0 = v.gy - 200;
        v.light(C.fire[1], 110, { ms: h, flicker: 12, y, alpha: 0.7, fade: t => t * t });
        const ang = Math.atan2(y - y0, -x0);
        v.S('comet', { ms: h, w: 190, h: 84, ax: 0.8, rot: ang, c: C.fire, p: [0.56, 1, 0.6, 0],
            move: (t, m) => { const e = t * t; m.position.set(x0 * (1 - e), y0 + (y - y0) * e); } });
        v.X('meteor', { ms: h, w: 38 }, (t, s) => { const e = t * t; s.position.set(x0 * (1 - e), y0 + (y - y0) * e); s.rotation = t * 5; });
        B.blast(v, C.fire, 170, { at: h, y, ms: 1250, heat: 0.45, sparks: 24 });
        v.S('crack', { at: h, ms: 1500, w: 190, h: 58, y: v.gy, c: C.fire, p: [10, 0.12, 0, 0], back: true });
        B.floorRing(v, C.fire, 260, { at: h });
        B.dust(v, 6, 98, { at: h, c: C.smoke });
        B.rocks(v, 12, { at: h, v: [120, 290] });
        B.embers(v, 28, C.fire, { at: h + 60, y, dx: 44, dy: 18 });
    };
    R['fire-flame-pillar'] = v => {
        v.light(C.fire[1], 190, { flicker: 12, y: v.gy - 60, fade: t => Math.min(1, t * 6, (1 - t) * 3) });
        B.floorRing(v, C.fire, 150);
        B.flame(v, C.fire, { w: 92, h: 178, p: [1.25, 0.8, 1.6, 0] });
        B.flame(v, C.fire, { w: 62, h: 132, x: -26, at: 60, back: true, p: [1.1, 0.8, 1.4, 0] });
        B.flame(v, C.fire, { w: 62, h: 140, x: 26, at: 30, back: true, p: [1.35, 0.8, 1.4, 0] });
        B.embers(v, 34, C.fire, { y: v.gy - 20, dx: 34, dy: 30, v: [70, 190], over: v.D * 0.6 });
        v.S('crack', { ms: v.D, w: 130, h: 40, y: v.gy, c: C.fire, p: [8, 0.12, 0, 0], back: true });
    };
    R['fire-fire-ring'] = v => {
        v.light(C.fire[1], 150, { flicker: 12, y: v.gy - 24, fade: t => Math.min(1, t * 8) * (1 - t) });
        B.floorRing(v, C.fire, 200, { ms: 800 });
        v.S('crack', { ms: v.D * 0.9, w: 150, h: 46, y: v.gy, c: C.fire, p: [9, 0.2, 0, 0], back: true });
        const n = 15;
        for (let i = 0; i < n; i++) {
            const a = (i + 0.5) / n * PI * 2, behind = Math.sin(a) < 0;
            const m = { at: i % 3 * 40, ms: v.D * 0.85, w: 46, h: 46 + (i % 2) * 8, back: behind, p: [1.2, 1, 1.1, 0],
                move: (t, q) => { const r = 26 + 34 * VFX_EASE.out(t); q.position.set(Math.cos(a) * r, v.gy + 2 + Math.sin(a) * r * 0.3); } };
            B.flame(v, C.fire, m);
        }
        B.embers(v, 24, C.fire, { y: v.gy - 8, dx: 62, dy: 8, v: [40, 110] });
    };

    // --- contacts ---
    const spark = P => v => {
        B.pop(v, P, 24);
        B.sparks(v, 12, P, { a: [-1.1, 1.1], v: [90, 260] });
        B.ring(v, P, 46, { ms: 260, p: [0.8, 0.4, 0.15, 0.15] });
    };
    R['impacts-hit-spark'] = spark(C.gold);
    ['blue', 'yellow', 'green', 'orange', 'red', 'teal'].forEach(k => { R['impacts-hit-spark-' + k] = spark(C[k]); });
    const crit = P => v => {
        B.pop(v, P, 54);
        B.ring(v, P, 120, { ms: 430, p: [1, 0.7, 0.1, 0.25] });
        // two crossing cuts of light
        [[-0.65, 0], [0.75, 60]].forEach(([r, at]) => v.S('streak', { at, ms: 380, w: 150, h: 26, rot: r, y: v.cy, c: P, p: [0.8, 0.6, 0, 0] }));
        B.sparks(v, 22, P, { v: [130, 360], size: [[12, 24], 3], life: [300, 640] });
        v.P(8, { tex: 'star', c: [P[0], P[1]], v: [40, 130], drag: 4, spin: [0.2, 0.8], life: [400, 800], size: [[9, 16], 0] });
    };
    R['impacts-crit-hit'] = crit(C.gold);
    R['impacts-crit-hit-teal'] = crit(C.teal);
    R['impacts-blunt-hit'] = v => {
        B.pop(v, C.gold, 34);
        B.ring(v, [0xffffff, 0xffe9bc, 0x9a7a48], 84, { at: 50, ms: 380, p: [1.1, 0.8, 0.36, 0.4] });
        B.ring(v, C.dust, 110, { at: 70, ms: 420, p: [0.7, 0.8, 0.2, 0.2] });
        v.P(7, { tex: 'star', c: [0xffffff, 0xffe08a], v: [50, 150], drag: 4, spin: [0.3, 1], life: [380, 700], size: [[9, 15], 2] });
        B.sparks(v, 8, C.dust, { v: [70, 170] });
    };
    R['impacts-ground-slam'] = v => {
        B.pop(v, C.gold, 46, { y: v.gy - 8 });
        B.floorRing(v, [0xffffff, 0xffdf9a, 0x8a6434], 240, { ms: 640 });
        B.floorRing(v, C.dust, 170, { at: 110, ms: 640 });
        v.S('crack', { ms: 1300, w: 200, h: 60, y: v.gy, c: [0xfff3c8, 0xffa640, 0x221a18], p: [10, 0.14, 0, 0], back: true });
        B.dust(v, 7, 104);
        B.rocks(v, 13, { dx: 34, v: [100, 250] });
    };
    R['impacts-shield-block'] = v => {
        B.pop(v, C.steel, 34, { x: 16 });
        v.S('dome', { ms: 620, w: 66, h: 74, y: v.cy, c: C.steel, p: [0, 0, 1.6, 0] });
        B.ring(v, C.steel, 78, { x: 14, ms: 380, p: [0.9, 0.35, 0.2, 0.2] });
        B.sparks(v, 16, C.gold, { x: 18, a: [-1.3, 1.3], v: [110, 280] });
    };
    R['impacts-ricochet'] = v => {
        const P = C.teal;
        [[-62, 16, 0, 0, 0], [0, 0, 66, -26, 120], [66, -26, 122, 14, 240]].forEach(([x0, y0, x1, y1, at]) => {
            const len = Math.hypot(x1 - x0, y1 - y0);
            v.S('streak', { at, ms: 360, x: x0, y: v.cy + y0, ax: 0, w: len, h: 12, rot: Math.atan2(y1 - y0, x1 - x0), c: P, p: [0.7, 0.4, 0, 0] });
            B.pop(v, P, 20, { at: at + 90, x: x1, y: v.cy + y1 });
            B.sparks(v, 6, P, { at: at + 90, x: x1, y: v.cy + y1 });
        });
    };

    // --- blades and fists ---
    R['melee-sword-slash'] = v => B.cut(v, C.steel, { size: 112, a0: -2.1, a1: 1.35, width: 0.46 });
    R['melee-sword-slash-holy'] = v => {
        B.cut(v, C.holy, { size: 122, a0: -2.1, a1: 1.35, width: 0.52, sparks: 12, pop: 34 });
        v.P(7, { tex: 'feather', add: false, at: v.H, x: v.tx, v: [30, 90], drag: 2.5, g: 40, spin: [0.1, 0.5], life: [600, 1000], size: [[5, 8], [4, 6]] });
    };
    R['melee-thrust'] = v => {
        const at = Math.max(0, v.H - 70);
        v.S('streak', { at, ms: 420, x: v.tx - 76, y: v.cy, ax: 0, w: 112, h: 24, c: C.steel, p: [0.85, 0.5, 0, 0] });
        v.S('streak', { at: at + 20, ms: 340, x: v.tx - 60, y: v.cy - 6, ax: 0, w: 92, h: 9, c: C.steel, p: [0.8, 0.3, 0, 0] });
        v.S('streak', { at: at + 30, ms: 340, x: v.tx - 56, y: v.cy + 7, ax: 0, w: 84, h: 9, c: C.steel, p: [0.8, 0.3, 0, 0] });
        v.S('ring', { at: v.H, ms: 360, x: v.tx, y: v.cy, w: 26, h: 64, c: C.steel, p: [0.9, 0.3, 0.2, 0.2] });
        B.pop(v, C.steel, 28, { at: v.H, x: v.tx });
        B.sparks(v, 10, C.steel, { at: v.H, x: v.tx, a: [-0.5, 0.5], v: [130, 300] });
    };
    R['melee-heavy-cleave'] = v => {
        const h = v.H;
        v.P(12, { tex: 'glow', c: [C.gold[0], C.gold[1]], at: 0, over: h * 0.5, life: [180, 300], x: v.tx - 40, y: v.cy - 34, inward: [20, 40], size: [[3, 5], 2] });
        B.cut(v, C.orange, { hit: h, size: 148, a0: -2.5, a1: 1.5, width: 0.62, pop: 44, sparks: 18, ms: 460 });
        B.slash(v, C.steel, { at: h - 60, ms: 380, x: v.tx - 30, size: 124, a0: -2.4, a1: 1.45, width: 0.22 });
        B.floorRing(v, C.dust, 120, { at: h + 40, x: v.tx });
        B.dust(v, 4, 44, { at: h + 40, x: v.tx });
    };
    R['melee-spin-slash'] = v => {
        const P = C.red;
        [[0, 150, 0], [130, 168, 0.5], [260, 150, 1]].forEach(([at, size, r]) => {
            B.slash(v, at === 130 ? C.steel : P, { at, ms: 420, x: v.tx * 0.5, y: v.cy + 4, size, squash: 0.36, a0: PI + r, a1: 0.05 + r, width: 0.5, back: true });
            B.slash(v, at === 130 ? C.steel : P, { at: at + 70, ms: 420, x: v.tx * 0.5, y: v.cy + 4, size, squash: 0.36, a0: r, a1: PI + r, width: 0.5 });
        });
        B.pop(v, P, 30, { at: v.H, x: v.tx });
        B.sparks(v, 14, P, { at: v.H, x: v.tx, a: [-0.9, 0.9] });
        B.dust(v, 4, 60, { x: v.tx * 0.5 });
    };
    R['melee-double-slash'] = v => {
        B.cut(v, C.steel, { hit: 70, size: 106, a0: -2.2, a1: 1.1, width: 0.46, sparks: 7 });
        B.cut(v, C.red, { hit: 190, size: 106, a0: 2.2, a1: -1.1, width: 0.46, sparks: 9, pop: 32 });
    };
    R['melee-dagger-flurry'] = v => {
        [0, 55, 110, 165, 220, 275].forEach((d, i) => {
            const dy = [-12, 8, -4, 13, -16, 2][i], r = [-0.25, 0.2, 0.05, 0.3, -0.35, 0][i];
            v.S('streak', { at: d, ms: 230, x: v.tx - 48, y: v.cy + dy, ax: 0, w: 76, h: 12, rot: r, c: i % 2 ? C.arcane : C.steel, p: [0.85, 0.4, 0, 0] });
            B.sparks(v, 3, C.steel, { at: d + 50, x: v.tx, y: v.cy + dy, a: [-0.8, 0.8] });
        });
        B.cut(v, C.arcane, { hit: 420, size: 112, a0: 2.1, a1: -1.3, width: 0.5, pop: 38, sparks: 14 });
    };
    R['melee-uppercut'] = v => {
        B.cut(v, C.orange, { size: 126, a0: 1.5, a1: -1.7, width: 0.56, pop: 36, sparks: 12, dir: [VFX_UP - 0.6, VFX_UP + 0.5], py: v.cy - 8 });
        v.S('streak', { at: v.H, ms: 420, x: v.tx, y: v.cy + 14, ax: 0, w: 66, h: 22, rot: VFX_UP, c: C.gold, p: [0.8, 0.8, 0, 0] });
        B.dust(v, 3, 26, { at: v.H, x: v.tx - 10 });
    };
    R['melee-hammer-smash'] = v => {
        B.slash(v, C.steel, { at: Math.max(0, v.H - 120), ms: 360, x: v.tx - 34, size: 140, a0: -2.5, a1: 0.9, width: 0.5 });
        B.pop(v, C.gold, 52, { at: v.H, x: v.tx, y: v.cy + 6 });
        B.ring(v, C.gold, 112, { at: v.H, x: v.tx, ms: 420, p: [1.4, 0.4, 0.1, 0.4] });
        B.sparks(v, 16, C.gold, { at: v.H, x: v.tx, v: [120, 300] });
        B.dust(v, 4, 56, { at: v.H + 30, x: v.tx });
        B.rocks(v, 6, { at: v.H + 20, x: v.tx });
    };
    R['melee-claw-swipe'] = v => {
        [-13, 0, 13].forEach((d, i) => {
            B.slash(v, C.red, { at: 10 + i * 30, ms: 380, x: v.tx - 34 + d * 0.5, y: v.cy + d, size: 96, a0: -1.6, a1: 1.1, width: 0.2 });
            B.sparks(v, 5, C.blood, { at: v.H + i * 40, x: v.tx, y: v.cy + d, a: [-0.8, 0.8] });
        });
        B.pop(v, C.red, 28, { at: v.H, x: v.tx });
        v.P(8, { tex: 'drop', add: false, c: [0xc0182c, 0x8a0c1c], at: v.H, x: v.tx, a: [-1, 0.9], v: [60, 170], g: 340, aim: true, rot0: 0, life: [400, 700], size: [[3, 6], 2] });
    };

    // --- holy ---
    const holyPillar = (w, h, size) => v => {
        const H = v.H;
        B.circle(v, C.holy, size * 0.8, { ms: v.D * 0.92, n: 8, step: 3 });
        B.motes(v, 16, C.holy, { y: v.gy - 4, dx: w * 0.5, over: H, v: [30, 70] });
        v.S('pillar', { at: H - 110, ms: v.D - H + 60, w, h, ay: 1, y: v.gy + 2, c: C.holy, p: [0.5, 0.6, 0, 1] });
        v.S('pillar', { at: H - 40, ms: (v.D - H) * 0.8, w: w * 1.7, h: h * 0.9, ay: 1, y: v.gy + 2, c: C.holy, p: [0.4, 1, 0, 1], back: true });
        v.light(C.holy[1], size * 1.2, { at: H, ms: 700, alpha: 0.8 });
        B.pop(v, C.holy, size * 0.36, { at: H, y: v.gy - 12 });
        B.floorRing(v, C.holy, size * 1.25, { at: H });
        B.sparks(v, 20, C.holy, { at: H, y: v.gy - 8, a: [VFX_UP - 1.2, VFX_UP + 1.2], v: [120, 300], g: 90 });
        v.P(10, { tex: 'cross', c: [C.holy[0], C.holy[1]], at: H + 80, over: 420, y: v.gy - 10, dx: w * 0.4, a: [VFX_UP - 0.15, VFX_UP + 0.15], v: [40, 90], rot0: 0, life: [600, 900], size: [[5, 9], 2] });
    };
    R['holy-smite'] = holyPillar(74, 215, 150);
    R['holy-holy-pillar'] = v => {
        holyPillar(116, 250, 190)(v);
        v.P(9, { tex: 'feather', add: false, at: v.H + 100, over: 400, y: v.gy - 110, dx: 50, a: [PI / 2 - 0.3, PI / 2 + 0.3], v: [22, 48], sway: 9, spin: [0.05, 0.25], life: [900, 1300], size: [[6, 10], [6, 9]] });
    };
    const healing = (P, wide) => v => {
        const w = wide ? 190 : 62;
        v.light(P[1], wide ? 200 : 110, { fade: t => Math.min(1, t * 5, (1 - t) * 2), alpha: 0.9 });
        B.circle(v, P, wide ? 190 : 90, { ms: v.D * 0.9, n: 6, step: 2 });
        v.S('pillar', { ms: v.D * 0.85, w: w * 1.1, h: wide ? 90 : 100, ay: 1, y: v.gy + 2, c: P, p: [0.55, 1, 0, 0], alpha: 0.7, back: true });
        B.floorRing(v, P, w * 1.8, { at: 120 });
        v.P(wide ? 20 : 11, { tex: 'cross', c: [P[0], P[1]], y: v.gy - 8, dx: w * 0.38, dy: 10, a: [VFX_UP - 0.1, VFX_UP + 0.1], v: [28, 62], sway: 2, rot0: 0, life: [700, 1100], size: [[5, 10], 3], over: v.D * 0.5 });
        B.motes(v, wide ? 30 : 20, P, { y: v.gy - 4, dx: w * 0.45, over: v.D * 0.55, v: [30, 80] });
    };
    R['holy-heal'] = healing(C.green);
    R['holy-heal-aoe'] = healing(C.holy, true);
    const dome = (P, pattern) => v => {
        v.light(P[1], 120, { fade: t => Math.min(1, t * 6, (1 - t) * 3) * 0.8 });
        v.S('dome', { ms: v.D, w: 76, h: 84, y: v.cy - 1, c: P, p: [pattern, 1, 0.9, 0] });
        B.ring(v, P, 100, { ms: 420, p: [0.6, 0.3, 0.3, 0.1] });
        B.floorRing(v, P, 96, { ms: 560 });
        B.motes(v, 10, P, { y: v.gy - 2, dx: 28, over: v.D * 0.6 });
    };
    R['holy-divine-shield'] = dome(C.holy, 0);
    R['holy-divine-shield-bark'] = v => {
        dome(C.nature, 2)(v);
        v.P(10, { tex: 'leaf', add: false, c: [0x8fd05a, 0x5f9a3c, 0xc8e070], orbit: [32, 42], flat: 0.35, turn: 4, v: [4, 14], spin: [0.1, 0.4], life: [700, 1000], size: [[5, 8], [5, 7]], over: v.D * 0.5 });
    };
    R['holy-blessing'] = v => {
        const P = C.holy;
        v.light(P[1], 130, { flicker: 5, fade: () => 0.8 });
        v.S('pillar', { w: 66, h: 128, ay: 1, y: v.gy + 2, c: P, p: [0.6, 1, 1, 0], alpha: 0.8, back: true });
        v.X('sunray', { w: 54, x: 0, y: v.cy - 34, c: P[1], add: true, back: true }, (t, s, age) => { s.rotation = age * 0.0009; s.alpha = 0.8; });
        // the halo
        v.S('ring', { w: 40, h: 13, y: v.cy - 34, c: P, p: [0.9, 0, 0.7, 0.4], move: (t, m, w, h) => { m.scale.set(w, h); }, fade: () => 1, ms: 1e6 });
        B.motes(v, 20, P, { y: v.gy - 4, dx: 20, v: [35, 80], over: 900 });
    };
    R['holy-feather-burst'] = v => {
        B.pop(v, C.holy, 40);
        B.ring(v, C.holy, 120, { p: [0.8, 0.5, 0.15, 0.15] });
        v.P(16, { tex: 'feather', add: false, v: [60, 190], drag: 2.6, g: 34, sway: 5, spin: [0.1, 0.6], life: [900, 1500], size: [[4, 7], [4, 6]] });
        B.motes(v, 22, C.holy, { dx: 10, dy: 10, a: [0, 6.28], v: [20, 90], over: 120 });
    };
    R['holy-sunburst'] = v => {
        const P = C.holy;
        v.light(P[1], 150, { flicker: 8, fade: () => 0.8 });
        [[92, 0.0012], [66, -0.0017]].forEach(([w, sp]) => v.X('sunray', { w, y: v.cy, c: P[1], add: true }, (t, s, age) => { s.rotation = age * sp; s.scale.set(s.k * (1 + 0.1 * Math.sin(age * 0.012))); }));
        v.S('orb', { w: 62, y: v.cy, c: P, p: [2, 0.5, 1, 0.5] });
        B.sparks(v, 18, P, { v: [90, 200], over: 700, g: 0 });
    };

    // --- arcane ---
    const blink = out => v => {
        const P = C.arcane, at = out ? 0 : v.H;
        v.light(P[1], 120, { at, ms: 600 });
        v.S('streak', { at, ms: 420, x: 0, y: v.gy, ax: 0, w: 92, h: 46, rot: VFX_UP, c: P, p: [0.9, 0.9, 0, 0] });
        v.S('vortex', { ms: out ? 620 : v.H + 300, w: 74, h: 74, y: v.cy, c: P, p: [3, 0, out ? 9 : -9, 0] });
        if (out) v.P(22, { tex: 'glow', c: [P[0], P[1]], dx: 10, dy: 22, v: [20, 90], drag: 2, g: -60, life: [350, 750], size: [[4, 8], 0], over: 160 });
        else v.P(24, { tex: 'spark', c: [P[0], P[1]], aim: true, inward: [34, 64], twist: 1.4, life: [300, 460], size: [[8, 14], 5], over: 160 });
        B.floorRing(v, P, 90, { at });
        v.P(5, { tex: 'star', at, c: [P[0]], dx: 16, dy: 22, spin: [0.1, 0.4], life: [300, 600], size: [[10, 18], 0], over: 200 });
    };
    R['arcane-blink-out'] = blink(true);
    R['arcane-blink-in'] = blink(false);
    R['arcane-mana-burst'] = v => {
        const P = C.arcane;
        v.light(P[1], 170, { ms: 700, core: P[1], alpha: 0.8 });
        v.S('orb', { ms: 460, w: 96, y: v.cy, c: P, p: [7, 0.62, 0, 0.9], move: (t, m, w, h) => { const k = 0.4 + 1.1 * VFX_EASE.out(t); m.scale.set(w * k, h * k); }, fade: t => 1 - t * t });
        B.ring(v, P, 150, { ms: 600, p: [1, 0.7, 0.08, 0.2] });
        B.ring(v, C.blue, 110, { at: 110, ms: 600, p: [0.6, 0.8, 0.1, 0.1] });
        v.S('rune', { ms: 900, w: 116, y: v.cy, c: P, p: [5, 2, 2.4, 0], alpha: 0.8, back: true });
        B.pop(v, P, 44);
        v.P(16, { tex: 'star', c: [P[0], P[1], 0x8fd0ff], v: [70, 220], drag: 3, spin: [0.2, 0.9], life: [500, 1000], size: [[9, 18], 0] });
        B.sparks(v, 16, P, { v: [120, 300], g: 0 });
    };
    // a caster's own circle, light and aura, in the move's color (graphics.js CG_VFX)
    const own = v => vfxPalette(v.color === undefined ? 0xc86bff : v.color);
    R['cast-circle'] = v => {
        const P = own(v);
        B.circle(v, P, 86, { ms: v.D });
        B.motes(v, 12, P, { y: v.gy - 2, dx: 34, dy: 5, over: v.D * 0.5 });
    };
    R['cast-pillar'] = v => {
        const P = own(v);
        v.light(P[1], 110, { alpha: 0.8 });
        v.S('pillar', { w: 70, h: 120, ay: 1, y: v.gy + 2, c: P, p: [0.55, 1, 0, 0], alpha: 0.75, back: true });
        B.floorRing(v, P, 100);
        B.motes(v, 14, P, { y: v.gy - 4, dx: 20, over: v.D * 0.5, v: [40, 100] });
    };
    R['cast-aura'] = v => {
        const P = own(v);
        v.light(P[1], 120, { alpha: 0.8, flicker: 9, fade: t => Math.min(1, t * 6, (1 - t) * 3) });
        B.flame(v, P, { w: 58, h: 78, back: true, alpha: 0.6, p: [0.8, 0.85, 1.2, 0] });
        B.motes(v, 14, P, { y: v.gy - 4, dx: 18, over: v.D * 0.6, v: [40, 100] });
    };
    R['arcane-missile'] = v => {
        const P = C.arcane;
        v.light(P[1], 80, { y: 0, flicker: 14, fade: () => 0.9 });
        v.S('comet', { w: 108, h: 34, ax: 0.8, c: P, p: [0.52, 0.8, 0.6, 0] });
        v.X('star', { w: 34, x: 4, add: true }, (t, s, age) => { s.rotation = age * 0.008; });
        v.P(12, { tex: 'star', c: [P[0], P[1], 0x8fd0ff], x: -14, y: 0, dx: 8, dy: 4, a: [PI - 0.5, PI + 0.5], v: [40, 110], spin: [0.2, 0.8], life: [240, 460], size: [[5, 10], 0], over: 420 });
    };
    R['arcane-magic-circle-cast'] = v => {
        const P = C.arcane;
        B.circle(v, P, 160, { ms: v.D, n: 7, step: 3, spin: 1.4 });
        v.S('rune', { at: 180, ms: v.D - 300, w: 92, h: 30, y: v.cy - 8, c: P, p: [5, 2, -2, 0], alpha: 0.75 });
        v.S('pillar', { at: 120, ms: v.D - 200, w: 120, h: 170, ay: 1, y: v.gy + 2, c: P, p: [0.6, 1, 0, 0], alpha: 0.5, back: true });
        v.P(26, { tex: 'spark', aim: true, c: [P[0], P[1]], inward: [46, 86], twist: 1.8, y: v.cy, life: [480, 760], size: [[7, 13], 4], over: v.D * 0.6 });
        B.motes(v, 22, P, { y: v.gy - 2, dx: 60, dy: 8, v: [40, 110], over: v.D * 0.6 });
    };
    R['arcane-spell-charge'] = v => {
        const P = C.arcane;
        v.light(P[1], 110, { x: 22, flicker: 12, fade: () => 1 });
        v.S('orb', { x: 22, y: v.cy - 2, w: 40, c: P, p: [6, 0.6, 1, 0.5], move: (t, m, w, h) => { const k = 0.35 + 0.65 * VFX_EASE.out(Math.min(1, t * 1.4)); m.scale.set(w * k, h * k); } });
        v.P(26, { tex: 'spark', aim: true, c: [P[0], P[1]], x: 22, y: v.cy - 2, inward: [30, 60], twist: 1.5, life: [260, 460], size: [[7, 12], 3], over: 420 });
    };
    R['arcane-star-fall'] = v => {
        const P = C.arcane, H = v.H;
        [[0, H, 1], [-34, H + 130, 0.65], [32, H + 240, 0.75], [-12, H + 360, 0.55]].forEach(([x, hit, k], i) => {
            const ms = 360, at = Math.max(0, hit - ms), dx = -70 * k, y1 = v.gy - 8, y0 = v.gy - 170;
            const ang = Math.atan2(y1 - y0, -dx);
            v.S('comet', { at, ms, w: 110 * k, h: 42 * k, ax: 0.8, rot: ang, c: i % 2 ? C.blue : P, p: [0.5, 0.8, 0.6, 0], move: (t, m) => { m.position.set(x + dx * (1 - t), y0 + (y1 - y0) * t); } });
            v.X('star', { at, ms, w: 30 * k, c: 0xffffff, add: true }, (t, s) => { s.position.set(x + dx * (1 - t), y0 + (y1 - y0) * t); s.rotation = t * 6; });
            B.pop(v, P, 40 * k, { at: hit, x, y: y1 });
            B.floorRing(v, P, 110 * k, { at: hit, x });
            v.P(8, { tex: 'star', at: hit, c: [P[0], P[1], 0x8fd0ff], x, y: y1, a: [VFX_UP - 1.2, VFX_UP + 1.2], v: [60, 170], drag: 1.5, g: 160, spin: [0.2, 0.8], life: [450, 800], size: [[7, 13], 0] });
        });
    };
    R['arcane-arcane-missiles'] = v => {
        const P = C.arcane, d = v.reach;
        v.light(P[1], 80, { x: 14, ms: 700 });
        v.S('rune', { ms: 900, x: 14, y: v.cy, w: 26, h: 56, c: P, p: [5, 2, 3, 0] });
        [0.77, 0.85, 0.95, 1.08, 1.2].forEach((hs, i) => {
            const hit = hs * 1000, ms = 430, at = hit - ms, lift = [-46, 22, -24, 34, -60][i];
            const pos = t => ({ x: 16 + (d - 16) * t, y: v.cy + lift * 4 * t * (1 - t) * 0.5 + [-6, 4, 0, -3, 5][i] * t });
            v.S('comet', { at, ms, w: 56, h: 18, ax: 0.8, c: i % 2 ? C.blue : P, p: [0.6, 0.6, 0.6, 0], move: (t, m) => {
                const p = pos(t), q = pos(Math.min(1, t + 0.02)), r = pos(Math.max(0, t - 0.02));
                m.position.set(p.x, p.y); m.rotation = Math.atan2(q.y - r.y, q.x - r.x);
            } });
            const e = pos(1);
            B.pop(v, i % 2 ? C.blue : P, 24, { at: hit, x: e.x, y: e.y });
            B.sparks(v, 6, P, { at: hit, x: e.x, y: e.y, g: 0 });
        });
    };
    R['arcane-arcane-beam'] = v => {
        const P = C.arcane, d = v.reach;
        v.light(P[1], 90, { x: 12, flicker: 18, fade: () => 1 });
        v.light(P[1], 120, { x: d, flicker: 18, fade: () => 1 });
        v.S('beam', { x: 12, y: v.cy, ax: 0, w: d - 12, h: 44, c: P, p: [0.55, 1, 0, 0] });
        v.S('orb', { x: 14, y: v.cy, w: 36, c: P, p: [8, 0.6, 1, 0.4] });
        B.sparks(v, 22, P, { x: d, over: 400, a: [PI - 1.3, PI + 1.3], g: 0 });
    };
    R['arcane-time-stop'] = v => {
        const P = C.teal;
        v.light(P[1], 170, { fade: t => Math.min(1, t * 6, (1 - t) * 3), core: P[0] });
        B.ring(v, P, 150, { ms: 620, p: [0.8, 0.2, 0.1, 0.1] });
        v.S('rune', { w: 112, y: v.cy, c: P, p: [4, 1, -0.7, 0], alpha: 0.5, back: true });
        v.X('clock', { w: 78, y: v.cy, c: P[0], add: true }, (t, s) => {
            const k = VFX_EASE.back(Math.min(1, t / 0.25));
            s.scale.set(s.k * k); s.alpha = Math.min(1, (1 - t) * 3) * 0.95;
        });
        // hands that race, then stop dead
        [[30, 1.5, 9], [21, 2.2, 2.2]].forEach(([len, th, turns]) => v.X('bit', { w: len, y: v.cy, ax: 0.08, c: 0xffffff, add: true }, (t, s) => {
            s.scale.set(s.k, s.k * (th / 10)); s.rotation = VFX_UP + turns * 6.28 * VFX_EASE.out(Math.min(1, t / 0.5)); s.alpha = Math.min(1, t * 8, (1 - t) * 3);
        }));
        B.pop(v, P, 40, { at: v.D * 0.5 });
        v.P(22, { tex: 'dot', c: [P[0], P[1]], orbit: [34, 56], turn: 0.4, flat: 0.95, life: [900, 1400], size: [[2, 3.5], 1], over: 250 });
    };

    // --- arrows and thrown things ---
    R['projectiles-arrow'] = v => {
        v.S('streak', { ms: 1e6, x: -78, y: 0, ax: 0, w: 80, h: 9, c: C.steel, p: [0.7, 0.5, 0, 0], fade: () => 0.7, move: (t, m) => { m.position.x = -78; } });
        v.X('arrow', { w: 46, ax: 0.86 }, (t, s, age) => { s.rotation = Math.sin(age * 0.05) * 0.02; });
        v.P(8, { tex: 'spark', aim: true, c: [0xffffff, C.steel[1]], x: -24, y: 0, dy: 2, a: [PI - 0.08, PI + 0.08], v: [90, 180], life: [120, 240], size: [[12, 22], 8], over: 240, alpha: 0.6 });
    };
    // a thrown thing with a streak of its color behind it
    const thrown = (tex, w, P, spin) => v => {
        v.light(P[1], 46, { y: 0, fade: () => 0.5 });
        v.S('comet', { x: -6, w: 74, h: 20, ax: 0.8, c: P, p: [0.4, 0.6, 0.6, 0], alpha: 0.6 });
        v.X(tex, { w }, (t, s, age) => { s.rotation = spin ? age * spin : Math.sin(age * 0.04) * 0.03; });
    };
    R['projectiles-dagger'] = thrown('dagger', 32, C.arcane, 0);
    R['projectiles-dagger-venom'] = v => {
        thrown('dagger', 32, C.poison, 0)(v);
        v.P(8, { tex: 'drop', add: false, c: [C.poison[1]], x: -8, y: 0, rot0: 0, dx: 8, v: 0, g: 160, life: [260, 420], size: [[3, 5], 2], over: 400 });
    };
    R['projectiles-bone'] = thrown('bone', 28, C.soul, 0.022);
    R['projectiles-axe'] = thrown('axe', 38, C.red, 0.024);
    const rain = P => v => {
        const H = v.H, fall = 190, dx = -62, dy = -190, rot = Math.atan2(-dy, -dx);
        B.circle(v, P, 130, { ms: v.D * 0.8 });
        for (let i = 0; i < 15; i++) {
            // the first volley lands on the beat, the rest keep falling
            const hit = i < 5 ? H + i * 14 : H + 60 + v.rand() * (v.D - H - 480), at = Math.max(0, hit - fall);
            const x = (v.rand() * 2 - 1) * 46, y = v.gy - 3 + v.rand() * 6;
            v.S('streak', { at, ms: fall + 120, x: x + dx, y: y + dy, ax: 0, w: 200, h: 7, rot, c: P, p: [0.8, 0.3, 0, 0], alpha: 0.6 });
            v.X('arrow', { at, ms: fall + 380, w: 34, ax: 0.94, back: i % 2 === 0 }, (t, s, age) => {
                const k = Math.min(1, age / fall);
                s.position.set(x + dx * (1 - k), y + dy * (1 - k));
                s.rotation = rot + (k === 1 ? Math.sin((age - fall) * 0.12) * 0.1 * Math.exp((fall - age) * 0.012) : 0);
                s.alpha = Math.min(1, (1 - t) * 4);
            });
            B.sparks(v, 3, P, { at: hit, x, y, a: [VFX_UP - 1, VFX_UP + 1], size: [[7, 12], 3] });
        }
        B.pop(v, P, 40, { at: H });
        B.dust(v, 4, 56, { at: H });
    };
    R['projectiles-arrow-rain'] = rain(C.nature);
    R['projectiles-arrow-rain-red'] = rain(C.red);
    R['holy-wave'] = v => {
        const P = C.holy;
        v.light(P[1], 120, { y: 0, flicker: 10, fade: () => 0.9 });
        [[0, 1], [-11, 0.6], [-21, 0.34]].forEach(([x, a], i) => v.X('wave', { w: 34 - i * 5, x, c: i ? P[1] : P[0], add: true }, (t, s, age) => { s.alpha = a * (0.85 + 0.15 * Math.sin(age * 0.03 + i)); }));
        v.P(16, { tex: 'spark', aim: true, c: [P[0], P[1]], x: -4, y: 0, dy: 24, a: [PI - 0.15, PI + 0.15], v: [70, 170], life: [200, 420], size: [[10, 18], 4], over: 400 });
    };
    const flask = P => v => {
        v.light(P[1], 46, { y: -34, fade: () => 0.8 });
        v.X('potion', { w: 18, y: -34, c: P[1] }, (t, s, age) => { s.rotation = age * 0.013; });
        v.P(8, { tex: 'glow', c: [P[0], P[1]], y: -34, dx: 3, dy: 3, v: [4, 16], g: 30, life: [240, 420], size: [[3, 5], 0], over: 400 });
    };
    R['pickups-potion'] = flask(C.orange);
    R['pickups-potion-acid'] = flask(C.poison);

    // --- ice ---
    R['ice-ice-lance'] = v => {
        v.light(C.ice[1], 80, { y: 0, fade: () => 0.9 });
        v.S('comet', { x: -8, w: 120, h: 26, ax: 0.8, c: C.ice, p: [0.5, 0.45, 0.6, 0], alpha: 0.75 });
        v.X('lance', { w: 72, ax: 0.8 });
        v.P(12, { tex: 'flake', c: [0xffffff, C.ice[1]], x: -24, y: 0, dx: 14, dy: 5, a: [PI - 0.5, PI + 0.5], v: [30, 90], g: 30, spin: [0.3, 1], life: [260, 480], size: [[3, 6], 1], over: 420 });
    };
    const iceShards = (v, n, o) => v.P(n, Object.assign({ tex: 'shard', add: false, c: [0xffffff, 0xbfeeff, 0x8fd8ff], v: [90, 260], drag: 1.2, g: 330, spin: [0.5, 2.2], life: [500, 950], size: [[4, 10], [3, 7]], floor: v.gy }, o));
    R['ice-ice-shatter'] = v => {
        B.pop(v, C.ice, 42);
        B.ring(v, C.ice, 112, { ms: 420, p: [0.9, 0.25, 0.1, 0.25] });
        iceShards(v, 18);
        v.S('cloud', { ms: 1100, w: 88, h: 60, y: v.cy + 8, c: [0xffffff, 0xcdefff, 0x8ac4e8], p: [0.5, 0.7, 0, 0] });
        v.P(14, { tex: 'flake', c: [0xffffff, C.ice[1]], v: [30, 110], drag: 2, g: 50, spin: [0.1, 0.6], life: [700, 1200], size: [[4, 8], 2] });
    };
    R['ice-frost-nova'] = v => {
        const H = v.H;
        v.P(20, { tex: 'flake', c: [0xffffff, C.ice[1]], inward: [40, 80], twist: 1.5, y: v.gy - 14, life: [300, H], size: [[4, 7], 3], over: 120 });
        v.light(C.ice[1], 220, { at: H, ms: 900, y: v.gy - 14, core: 0xffffff });
        B.floorRing(v, C.ice, 260, { at: H, ms: 780, p: [1.4, 0.35, 0.05, 0.5] });
        B.floorRing(v, C.ice, 180, { at: H + 130, ms: 700, p: [0.8, 0.5, 0.1, 0.3] });
        B.spikes(v, 'icespike', [[-84, 42, -0.5, 130], [-58, 56, -0.36, 80], [-31, 50, -0.18, 30], [31, 54, 0.18, 30], [57, 60, 0.36, 80], [86, 40, 0.5, 130]], { at: H, ms: 1150 });
        B.pop(v, C.ice, 52, { at: H, y: v.gy - 14 });
        v.S('cloud', { at: H, ms: 1300, w: 220, h: 50, y: v.gy - 8, c: [0xffffff, 0xd6f3ff, 0x8ac4e8], p: [0.55, 0.8, 0, 0] });
        iceShards(v, 12, { at: H, y: v.gy - 10, a: [VFX_UP - 1.2, VFX_UP + 1.2] });
    };
    R['ice-ice-spikes'] = v => {
        const d = v.reach, n = 6, list = [];
        for (let i = 0; i < n; i++) list.push([24 + (d - 24) * i / (n - 1), 30 + i * 8 + (i === n - 1 ? 12 : 0), (v.rand() - 0.5) * 0.3 + 0.16, i * (v.H / n)]);
        B.spikes(v, 'icespike', list, { ms: 1050 });
        list.forEach(([x, h, l, at]) => { iceShards(v, 3, { at, x, y: v.gy - 4, a: [VFX_UP - 0.7, VFX_UP + 0.7], v: [60, 160] }); });
        v.light(C.ice[1], 120, { at: v.H, ms: 700, x: d });
        B.pop(v, C.ice, 40, { at: v.H, x: d });
        v.S('cloud', { ms: 1400, x: d * 0.55, w: d, h: 34, y: v.gy - 4, c: [0xffffff, 0xd6f3ff, 0x8ac4e8], p: [0.5, 0.8, 0, 0], back: true });
    };
    R['ice-freeze'] = v => {
        const H = v.H;
        v.P(24, { tex: 'flake', c: [0xffffff, C.ice[1]], inward: [36, 70], twist: 2, life: [320, H], size: [[4, 8], 3], over: 160 });
        v.light(C.ice[1], 150, { at: H, ms: v.D - H, fade: t => Math.min(1, t * 10, (1 - t) * 2) });
        v.X('crystal', { at: H - 120, ms: v.D - H + 40, w: 62, y: v.gy + 4, ay: 0.94 }, (t, s) => {
            const k = VFX_EASE.back(Math.min(1, t / 0.2)), out = Math.min(1, (1 - t) * 6);
            s.scale.set(s.k * k); s.alpha = 0.7 * out; s.rotation = t > 0.75 ? Math.sin(t * 130) * 0.025 : 0;
        });
        B.pop(v, C.ice, 42, { at: H });
        B.ring(v, C.ice, 110, { at: H, p: [0.8, 0.25, 0.15, 0.2] });
        iceShards(v, 14, { at: v.D - 260, life: [240, 260], v: [80, 190] });
    };
    R['ice-ice-crystal'] = v => {
        v.light(C.ice[1], 120, { fade: () => 0.8, flicker: 4 });
        v.S('dome', { w: 80, h: 86, y: v.cy, c: C.ice, p: [1, 1, 0.8, 0] });
        v.P(7, { tex: 'shard', add: false, c: [0xffffff, 0xbfeeff], orbit: [36, 42], flat: 0.32, turn: 3, rot0: 0, life: [1400, 1400], size: [[8, 11], [8, 11]], over: 1200, cycle: true });
        v.P(10, { tex: 'flake', c: [0xffffff, C.ice[1]], dx: 34, dy: 34, a: [PI / 2, PI / 2], v: [6, 18], sway: 3, life: [700, 1100], size: [[3, 6], 2], over: 900 });
    };
    R['ice-icicle-fall'] = v => {
        [[0, 60, 0], [-32, 44, 260], [30, 50, 480], [-14, 40, 760], [16, 46, 1000]].forEach(([x, h, at]) => {
            const ms = 330, hit = at + ms;
            v.X('icespike', { at, ms, w: h * 0.5, x, ay: 0 }, (t, s) => { s.rotation = PI; s.y = v.gy - 170 + 170 * t * t; s.alpha = Math.min(1, t * 5); });
            v.S('streak', { at, ms: ms + 120, x, y: v.gy - 170, ax: 0, w: 165, h: 8, rot: PI / 2, c: C.ice, p: [0.6, 0.6, 0, 0], alpha: 0.6 });
            B.pop(v, C.ice, 26, { at: hit, x, y: v.gy - 6 });
            iceShards(v, 7, { at: hit, x, y: v.gy - 6, a: [VFX_UP - 1, VFX_UP + 1], v: [80, 200] });
            v.S('cloud', { at: hit, ms: 800, x, w: 46, h: 24, y: v.gy - 6, c: [0xffffff, 0xd6f3ff, 0x8ac4e8], p: [0.6, 0.8, 0, 1] });
        });
    };
    R['ice-blizzard-vortex'] = v => {
        const P = [0xffffff, 0xa8e4ff, 0x4c8fd0];
        v.light(C.ice[1], 170, { fade: () => 0.8, flicker: 6 });
        v.S('tornado', { w: 112, h: 128, ay: 1, y: v.gy + 2, c: P, p: [5, 1, 0.75, 0] });
        v.P(34, { tex: 'flake', c: [0xffffff, C.ice[1]], y: v.gy - 10, dy: 12, orbit: [18, 52], flat: 0.3, turn: 7, v: [40, 100], life: [700, 1200], size: [[4, 8], 3], over: 1000 });
        v.P(9, { tex: 'shard', add: false, c: [0xffffff, 0xbfeeff], y: v.gy - 14, dy: 20, orbit: [26, 50], flat: 0.3, turn: 6, v: [20, 70], spin: [0.4, 1], life: [800, 1100], size: [[5, 9], 4], over: 1000 });
        B.floorRing(v, C.ice, 130, { ms: 700 });
    };

    // --- lightning ---
    R['lightning-zap-hit'] = v => {
        const P = C.storm;
        B.pop(v, P, 40);
        for (let i = 0; i < 6; i++) { const a = i / 6 * 6.28 + v.rand() * 0.6, r = 34 + v.rand() * 22; B.bolt(v, P, 0, v.cy, Math.cos(a) * r, v.cy + Math.sin(a) * r, { at: i * 14, ms: 300, h: 26, branches: 1, thick: 1.1 }); }
        B.crackle(v, P, 5, 18, { at: 180 });
        B.sparks(v, 14, P, { v: [120, 300], g: 60 });
        B.ring(v, P, 74, { ms: 300, p: [0.6, 0.6, 0.15, 0.1] });
    };
    R['lightning-lightning-strike'] = v => {
        const P = C.storm, H = v.H, top = v.gy - 220;
        B.circle(v, P, 90, { ms: H + 200, n: 5, step: 2, spin: 2 });
        B.crackle(v, P, 4, 24, { at: H * 0.4, gap: 70, y: v.gy - 16 });
        B.bolt(v, P, -8, top, 0, v.gy, { at: H, ms: 380, h: 96, branches: 3, thick: 3, wild: 0.65, reveal: 0.06 });
        B.bolt(v, P, 14, top, 2, v.gy, { at: H + 70, ms: 420, h: 84, branches: 2, thick: 1.9, wild: 0.8, reveal: 0.05 });
        B.bolt(v, P, -20, top, -2, v.gy, { at: H + 200, ms: 300, h: 90, branches: 2, thick: 1.5, wild: 0.9, reveal: 0.05 });
        v.light(P[1], 300, { at: H, ms: 520, core: 0xffffff, alpha: 1.6, y: v.gy - 40 });
        B.pop(v, P, 66, { at: H, y: v.gy - 8 });
        B.floorRing(v, P, 220, { at: H });
        v.S('crack', { at: H, ms: 620, w: 150, h: 46, y: v.gy, c: [0xffffff, P[1], 0x1a1830], p: [9, 0.1, 0, 0], back: true });
        B.sparks(v, 22, P, { at: H, y: v.gy - 8, a: [VFX_UP - 1.3, VFX_UP + 1.3], v: [130, 340] });
        B.crackle(v, P, 6, 30, { at: H + 180, gap: 60, y: v.gy - 24 });
        B.dust(v, 4, 70, { at: H, c: C.smoke });
    };
    R['lightning-charge-up'] = v => {
        const P = C.gold;
        v.light(P[1], 130, { fade: t => Math.min(1, t * 2, (1 - t) * 5), core: P[0], flicker: 16 });
        v.P(30, { tex: 'spark', aim: true, c: [P[0], P[1]], inward: [38, 78], twist: 0.9, life: [280, 460], size: [[9, 16], 4], over: v.D * 0.55 });
        B.crackle(v, P, 6, 26, { at: 120, gap: v.D * 0.11 });
        v.S('orb', { w: 46, y: v.cy, c: P, p: [5, 0.5, 0, 0.1], alpha: 0.8, move: (t, m, w, h) => { const k = 0.3 + t * 0.8; m.scale.set(w * k, h * k); } });
        B.floorRing(v, P, 110, { at: v.D * 0.62, ms: 360 });
        B.ring(v, P, 96, { at: v.D * 0.62, ms: 360, p: [0.8, 0.5, 0.2, 0.15] });
    };
    R['lightning-ball-lightning'] = v => {
        const P = C.storm;
        v.light(P[1], 110, { flicker: 20, fade: () => 1 });
        v.S('orb', { w: 50, y: v.cy, c: P, p: [9, 0.56, 1, 0.3] });
        for (let i = 0; i < 10; i++) {
            const a = v.rand() * 6.28, b = a + 1.6 + v.rand() * 1.6, at = i * 80;
            B.bolt(v, P, Math.cos(a) * 22, v.cy + Math.sin(a) * 22, Math.cos(b) * 24, v.cy + Math.sin(b) * 24, { at, ms: 200, h: 24, branches: 0, thick: 1 });
        }
    };
    R['lightning-chain-lightning'] = v => {
        const P = C.storm, d = v.reach, y = v.cy;
        v.light(P[1], 80, { ms: 400, x: 10 });
        [[50, 0, 2.2], [140, -14, 1.5], [230, 12, 1.8]].forEach(([at, dy, thick]) => {
            B.bolt(v, P, 12, y, d, y + dy * 0.4, { at, ms: 420, h: 70, branches: 3, thick, wild: 0.75 });
            B.pop(v, P, 34, { at: at + 20, x: d, y: y + dy * 0.4 });
            B.sparks(v, 8, P, { at: at + 20, x: d, v: [110, 260] });
        });
        B.crackle(v, P, 7, 24, { at: 320, gap: 80, x: d });
    };
    R['lightning-thunderclap'] = v => {
        const P = C.storm;
        B.pop(v, P, 56, { at: v.H });
        [[v.H, 230], [v.H + 110, 170], [v.H + 220, 260]].forEach(([at, s], i) => {
            B.ring(v, i === 1 ? C.blue : P, s, { at, ms: 520, p: [0.8, 0.5, 0.06, 0.15] });
            B.floorRing(v, P, s, { at });
        });
        for (let i = 0; i < 7; i++) { const a = (i / 7) * 6.28, r = 70 + v.rand() * 46; B.bolt(v, P, 0, v.cy + 8, Math.cos(a) * r, v.cy + 8 + Math.sin(a) * r * 0.55, { at: v.H + i * 22, ms: 360, h: 38, branches: 2, thick: 1.6 }); }
        v.light(P[1], 260, { at: v.H, ms: 520, core: 0xffffff, alpha: 1.4 });
        B.sparks(v, 20, P, { at: v.H, v: [140, 340] });
        B.dust(v, 5, 100, { at: v.H });
    };
    R['lightning-storm-cloud'] = v => {
        const P = C.storm, y = v.gy - 118;
        v.light(P[1], 150, { y, flicker: 24, fade: () => 0.7 });
        v.S('cloud', { w: 190, h: 74, y: y - 4, c: [0x9aa6d8, 0x525c8c, 0x262b4c], p: [0.95, 0.6, 1, 0], back: true });
        [[-26, 6, 92, 0], [26, 0, 104, 900], [0, 12, 80, 1700]].forEach(([x, dy, w, ph]) => v.X('cloudtop', { w, x, y: y + dy }, (t, s, age) => { s.x = x + Math.sin((age + ph) * 0.002) * 6; s.y = y + dy + Math.sin((age + ph) * 0.003) * 2; s.alpha = Math.min(1, age / 200, (v.D - age) / 200); }));
        for (let i = 0; i < 8; i++) { const x = (v.rand() - 0.5) * 90, at = 120 + i * (v.D / 8.5); B.bolt(v, P, x, y + 16, x + (v.rand() - 0.5) * 40, v.gy - v.rand() * 40, { at, ms: 220, h: 46, branches: 2, thick: 1.2 }); }
        v.P(30, { tex: 'spark', aim: true, c: [0xbfe0ff, 0x86c8ff], y: y + 22, dx: 64, a: [PI / 2 - 0.12, PI / 2 + 0.02], v: [230, 320], life: [280, 380], size: [[8, 14], 8], over: 380, alpha: 0.6 });
    };

    // --- shadow ---
    R['shadow-void-orb'] = v => {
        const P = C.shadow;
        v.light(P[1], 110, { fade: () => 0.9 });
        v.S('vortex', { w: 92, y: v.cy, c: P, p: [3, 1, -7, 1] });
        v.P(20, { tex: 'glow', c: [P[0], P[1]], inward: [40, 62], twist: 2.4, life: [320, 560], size: [[4, 7], 1], over: 500 });
    };
    R['shadow-dark-explosion'] = v => {
        const P = C.shadow, at = v.H;
        v.S('vortex', { ms: 420, w: 120, y: v.cy, c: P, p: [4, 1, -12, 0] });
        v.light(P[1], 230, { at, ms: 800, core: P[0] });
        v.S('blast', { at, ms: 1150, w: 170, y: v.cy, c: P, p: [0.75, 1.1, 0.15, 0] });
        v.S('blast', { at: at + 70, ms: 1100, x: -30, y: v.cy + 10, w: 110, c: P, p: [0.55, 1.1, 0.2, 0], back: true });
        B.ring(v, P, 210, { at, ms: 640, p: [1.1, 0.8, 0.08, 0.5] });
        B.floorRing(v, P, 230, { at });
        B.sparks(v, 18, P, { at, v: [120, 320], g: -40 });
        v.P(5, { tex: 'skullghost', add: true, c: [P[0], P[1]], at: at + 80, dx: 20, a: [VFX_UP - 0.9, VFX_UP + 0.9], v: [60, 130], drag: 1, rot0: 0, life: [700, 1100], size: [[14, 22], [20, 28]], alpha: 0.7, over: 160 });
    };
    R['shadow-life-steal'] = v => {
        const P = C.blood, d = v.reach * 0.92;
        B.pop(v, P, 28, { x: d });
        v.S('stream', { ms: v.D * 0.85, x: 4, y: v.cy, ax: 0, w: d - 4, h: 52, c: P, p: [0.2, 2.6, 3.4, -3] });
        v.P(22, { tex: 'glow', c: [P[0], P[1]], x: d, dy: 12, a: [PI - 0.22, PI + 0.22], v: [d * 1.15, d * 1.5], life: [620, 820], size: [[4, 8], 3], over: 620, sway: 4 });
        v.light(P[1], 100, { at: 460, ms: v.D - 460 });
        v.P(7, { tex: 'heart', c: [P[0], P[1]], at: 620, over: 420, y: v.cy, dx: 12, a: [VFX_UP - 0.2, VFX_UP + 0.2], v: [26, 54], rot0: 0, life: [500, 800], size: [[6, 10], 2] });
    };
    R['shadow-soul-drain'] = v => {
        const P = C.soul, d = v.reach * 0.95;
        v.light(P[1], 110, { x: d, flicker: 8, fade: () => 0.8 });
        v.light(P[1], 110, { flicker: 8, fade: () => 0.8 });
        v.S('stream', { x: 4, y: v.cy, ax: 0, w: d - 4, h: 66, c: P, p: [0.17, 3, 4, -4] });
        v.P(5, { tex: 'skullghost', add: true, c: [P[0], P[1]], x: d, dy: 8, a: [PI - 0.1, PI + 0.1], v: [d * 0.9, d * 1.1], rot0: 0, life: [760, 860], size: [[14, 20], [8, 10]], over: 900, alpha: 0.85 });
        v.P(22, { tex: 'glow', c: [P[0], P[1]], x: d, dy: 16, a: [PI - 0.2, PI + 0.2], v: [d * 1.1, d * 1.5], life: [600, 800], size: [[4, 8], 2], over: 800, sway: 4 });
    };
    R['shadow-grasping-hands'] = v => {
        const P = C.shadow, H = v.H;
        v.light(P[1], 120, { y: v.gy - 10, fade: t => Math.min(1, t * 5, (1 - t) * 3) });
        v.S('vortex', { ms: v.D, w: 130, h: 40, y: v.gy, c: P, p: [4, 0.9, -5, 0], back: true });
        [[-28, 62, -0.2, 0, 1], [26, 68, 0.16, 70, -1], [-4, 80, 0.02, 130, 1], [-46, 46, -0.34, 190, 1], [46, 48, 0.34, 230, -1]].forEach(([x, h, lean, d, f], i) => {
            v.X('hand', { at: Math.max(0, H - 260) + d, ms: 1050, w: h * 0.5, x, y: v.gy + 4, ay: 1, back: i > 2 }, (t, s, age) => {
                const up = VFX_EASE.out(Math.min(1, t / 0.28)), down = t > 0.72 ? 1 - VFX_EASE.in((t - 0.72) / 0.28) : 1;
                s.scale.set(s.k * f, s.k * up * down); s.rotation = lean + Math.sin(age * 0.014 + i) * 0.09;
            });
        });
        B.dust(v, 4, 56, { at: Math.max(0, H - 260), c: C.smoke });
        B.pop(v, P, 34, { at: H });
        B.embers(v, 18, P, { y: v.gy - 6, dx: 46 });
    };
    R['shadow-hex-sigil'] = v => {
        const P = C.shadow;
        B.circle(v, P, 120, { ms: v.D, n: 5, step: 2, spin: -1.6 });
        v.light(P[1], 140, { fade: t => Math.min(1, t * 5, (1 - t) * 3) * 0.9 });
        v.S('rune', { w: 74, y: v.cy - 22, c: [0xffd8ff, 0xd04cff, 0x3a0c66], p: [5, 2, 2, 0] });
        v.X('eye', { at: 180, ms: v.D - 260, w: 34, y: v.cy - 22, c: 0xf0b8ff, add: true }, (t, s) => { const o = Math.min(1, t * 6, (1 - t) * 6); s.scale.set(s.k, s.k * o * (0.9 + 0.1 * Math.sin(t * 30))); });
        B.embers(v, 22, P, { y: v.gy - 4, dx: 44, over: v.D * 0.6 });
    };
    R['shadow-curse'] = v => {
        const P = C.shadow, H = v.H;
        v.light(P[1], 120, { fade: t => Math.min(1, t * 3, (1 - t) * 3) });
        v.X('skull', { ms: v.D * 0.9, w: 34, x: 0, y: v.cy - 44, c: 0xe2c0ff }, (t, s) => {
            const p = H / (v.D * 0.9), e = t < p ? VFX_EASE.in(t / p) : 1;
            s.y = v.cy - 60 + 60 * e; s.scale.set(s.k * (1.25 - 0.35 * e + (t > p ? (t - p) * 2.4 : 0))); s.alpha = Math.min(1, t * 6) * (t > p ? Math.max(0, 1 - (t - p) / 0.28) : 0.95);
        });
        B.pop(v, P, 40, { at: H });
        B.ring(v, P, 118, { at: H, p: [1, 0.8, 0.1, 0.5] });
        v.S('cloud', { at: H, ms: v.D - H, w: 92, h: 92, y: v.cy, c: [0xb070e8, 0x5c2490, 0x180528], p: [0.75, 1, 0, 0] });
        B.embers(v, 22, P, { at: H, dx: 20, dy: 24 });
    };
    R['shadow-shadow-tendrils'] = v => {
        const P = [0xd58cff, 0x52187e, 0x0e0418];
        v.S('vortex', { ms: v.D, w: 150, h: 44, y: v.gy, c: C.shadow, p: [4, 0.9, -6, 0], back: true });
        v.S('tendril', { ms: v.D, w: 130, h: 104, ay: 1, y: v.gy + 4, c: P, p: [4, 0.085, 1.1, 0], back: true });
        v.S('tendril', { at: 90, ms: v.D - 90, w: 118, h: 84, ay: 1, y: v.gy + 6, c: P, p: [4, 0.095, 1.3, 0] });
        v.light(C.shadow[1], 150, { at: v.H, ms: v.D - v.H });
        B.pop(v, C.shadow, 36, { at: v.H });
        B.embers(v, 20, C.shadow, { y: v.gy - 4, dx: 50 });
    };
    R['shadow-necro-skulls'] = v => {
        const P = C.soul;
        v.light(P[1], 130, { flicker: 6, fade: () => 0.8 });
        v.S('vortex', { w: 110, h: 34, y: v.gy, c: P, p: [4, 0.4, -4, 1], back: true });
        [0, 1, 2, 3].forEach(i => {
            const a0 = i * PI / 2;
            ['back', 'front'].forEach(side => v.X('skull', { w: 17, back: side === 'back', c: 0xd8fff0 }, (t, s, age) => {
                const a = a0 + age * 0.0034, behind = Math.sin(a) < 0;
                s.position.set(Math.cos(a) * 42, v.cy - 2 + Math.sin(a) * 13 + Math.sin(age * 0.006 + i) * 3);
                s.alpha = behind === (side === 'back') ? Math.min(1, age / 150, (v.D - age) / 180) : 0;
                s.scale.set(s.k * (1 + 0.18 * Math.sin(a)));
            }));
        });
        B.embers(v, 26, P, { y: v.cy, dx: 38, dy: 16, over: 900, v: [20, 60] });
    };

    // --- nature and poison ---
    R['nature-acid-splash'] = v => {
        const P = C.poison;
        B.pop(v, P, 32, { y: v.cy });
        v.S('blast', { ms: 620, w: 84, y: v.cy, c: P, p: [1, 1.3, -0.15, 0] });
        v.P(20, { tex: 'drop', add: false, c: [P[1], 0xc8f04a, P[2]], a: [VFX_UP - 1.5, VFX_UP + 1.5], v: [80, 230], g: 420, life: [450, 800], size: [[4, 8], 3], floor: v.gy });
        v.S('puddle', { at: 160, ms: v.D - 160, w: 92, h: 27, y: v.gy, c: P, p: [1, 0, 0, 0], back: true });
        B.bubbles(v, 14, P, { at: 260 });
        v.light(P[1], 110, { ms: 900 });
    };
    R['nature-spore-burst'] = v => {
        const P = C.poison;
        B.pop(v, P, 30);
        [[-20, -4, 62], [20, 2, 66], [0, -18, 74]].forEach(([x, y, s], i) => v.S('cloud', { at: i * 60, ms: 1350, w: s * 1.2, h: s, c: [0xe8ff9a, 0x8cc23a, 0x3c6a1c], p: [0.66, 0.8, 0, 0], x, y: v.cy + y, back: i === 1 }));
        v.P(30, { tex: 'dot', c: [0xf0ffb0, 0xb8e84a], v: [30, 130], drag: 2, g: -14, sway: 5, life: [700, 1300], size: [[2.5, 5], 1], over: 160 });
    };
    R['nature-poison-cloud'] = v => {
        const P = [0xd8ff7a, 0x78b830, 0x2c5414];
        v.light(C.poison[1], 150, { fade: () => 0.6, flicker: 4, y: v.gy - 20 });
        [[-66, 74], [-22, 92], [26, 88], [68, 72], [0, 70]].forEach(([x, s], i) => v.S('cloud', { w: s * 1.25, h: s * 0.72, c: P, p: [0.62, 1.1, 1, 0], y: v.gy - 18, back: i % 2 === 0, move: (t, m) => { m.position.x = x + Math.sin(t * 9 + i) * 7; } }));
        B.bubbles(v, 16, C.poison, { dx: 70, over: 900, y: v.gy - 8 });
    };
    R['nature-toxic-puddle'] = v => {
        v.light(C.poison[1], 110, { fade: () => 0.8, y: v.gy - 8 });
        v.S('puddle', { w: 118, h: 36, y: v.gy, c: C.poison, p: [1, 1, 0, 0], back: true });
        B.bubbles(v, 18, C.poison, { dx: 40, over: 900 });
        v.S('cloud', { w: 120, h: 40, y: v.gy - 16, c: [0xd8ff7a, 0x78b830, 0x2c5414], p: [0.34, 1, 1, 0] });
    };
    const vines = [0xc8ee7a, 0x4f8a34, 0x1c3a18];
    R['nature-root-snare'] = v => {
        v.S('crack', { ms: v.D, w: 96, h: 30, y: v.gy, c: [0xc8a878, 0x7a5a38, 0x241a12], p: [7, 0.15, 0, 0], back: true });
        v.S('tendril', { ms: v.D, w: 84, h: 70, ay: 1, y: v.gy + 4, c: vines, p: [3, 0.12, 0.9, 1], back: true });
        v.S('tendril', { at: 60, ms: v.D - 60, w: 78, h: 60, ay: 1, y: v.gy + 5, c: vines, p: [4, 0.12, 1.2, 1] });
        B.dust(v, 4, 40, { c: C.earth });
        B.pop(v, C.nature, 30, { at: v.H });
        v.P(10, { tex: 'leaf', add: false, c: [0x9bd860, 0x5f9a3c], at: v.H, y: v.cy + 8, v: [50, 130], drag: 1.6, g: 120, spin: [0.2, 1], life: [600, 1000], size: [[5, 8], 4] });
    };
    R['nature-thorns'] = v => {
        const d = v.reach, n = 7;
        v.S('tendril', { ms: v.D, x: 14, y: v.gy - 2, ax: 0.5, ay: 1, w: 46, h: d - 8, rot: PI / 2, c: vines, p: [1, 0.3, 1, 0] });
        for (let i = 0; i < n; i++) {
            const x = 26 + (d - 26) * i / (n - 1), at = 60 + i * 50, size = 26 + i * 3;
            v.X('thorn', { at, ms: 900, w: size, x, y: v.gy + 2, ay: 0.95, back: i % 2 === 0 }, (t, s) => {
                const up = VFX_EASE.back(Math.min(1, t / 0.2)), out = Math.min(1, (1 - t) * 5);
                s.scale.set(s.k * up * (i % 2 ? -1 : 1), s.k * up); s.rotation = -0.5 + (i % 3) * 0.4; s.alpha = out;
            });
            B.rocks(v, 2, { at, x, size: [[2, 5], 2], v: [50, 120] });
        }
        B.pop(v, C.nature, 34, { at: 60 + n * 50, x: d });
        v.P(10, { tex: 'leaf', add: false, c: [0x9bd860, 0x5f9a3c, 0xd8ee8a], at: 60 + n * 50, x: d, v: [50, 140], drag: 1.6, g: 120, spin: [0.2, 1], life: [600, 900], size: [[5, 8], 4] });
    };
    R['nature-vine-whip'] = v => {
        const d = v.reach;
        v.S('stream', { ms: v.D * 0.8, x: 8, y: v.cy + 4, ax: 0, w: d - 4, h: 58, c: vines, p: [0.42, 1.6, 5, 1], alpha: 1 });
        B.slash(v, C.nature, { at: 190, ms: 430, x: d - 34, size: 110, a0: -2.2, a1: 1.2, width: 0.4 });
        B.pop(v, C.nature, 34, { at: 300, x: d });
        v.P(14, { tex: 'leaf', add: false, c: [0x9bd860, 0x5f9a3c, 0xd8ee8a], at: 260, x: d, a: [-1.3, 1.3], v: [70, 190], drag: 1.8, g: 120, spin: [0.2, 1.2], life: [600, 1000], size: [[5, 9], 4] });
        B.dust(v, 3, 30, { at: 300, x: d });
    };
    R['nature-earth-spike'] = v => {
        B.floorRing(v, C.dust, 210);
        v.S('crack', { ms: 1300, w: 200, h: 60, y: v.gy, c: [0xffe2a8, 0xd08a3c, 0x241a14], p: [10, 0.12, 0, 0], back: true });
        B.spikes(v, 'rockspike', [[0, 116, 0.04, 40], [-36, 84, -0.24, 100], [38, 90, 0.26, 130], [-70, 54, -0.42, 190], [72, 58, 0.44, 210]], { ms: 1150 });
        B.pop(v, C.gold, 44, { at: 70, y: v.gy - 30 });
        B.dust(v, 7, 96, { at: 30 });
        B.rocks(v, 16, { at: 40, dx: 40, v: [110, 280] });
    };
    R['nature-tornado'] = v => {
        const P = [0xf0ffe0, 0xa8cc8c, 0x54744c];
        v.light(C.nature[1], 120, { fade: () => 0.5 });
        v.S('tornado', { w: 136, h: 142, ay: 1, y: v.gy + 2, c: P, p: [5, 1, 0.82, 0] });
        v.S('cloud', { w: 130, h: 34, y: v.gy - 6, c: C.dust, p: [0.7, 2.4, 1, 0], back: true });
        v.P(26, { tex: 'leaf', add: false, c: [0x9bd860, 0x5f9a3c, 0xd8ee8a, 0xd0a040], y: v.gy - 12, dy: 12, orbit: [22, 64], flat: 0.28, turn: 8, v: [40, 110], spin: [0.5, 2], life: [700, 1100], size: [[5, 9], [4, 6]], over: 1000 });
        v.P(8, { tex: 'rock', add: false, y: v.gy - 10, orbit: [30, 56], flat: 0.28, turn: 7, v: [20, 70], spin: [0.5, 1.5], life: [700, 1000], size: [[4, 8], 4], over: 900 });
    };
    R['nature-leaf-storm'] = v => {
        v.light(C.nature[1], 120, { fade: () => 0.7 });
        v.S('ring', { ms: 700, w: 110, h: 36, y: v.cy + 6, c: C.nature, p: [0.7, 0.6, 0.2, 0.2] });
        [0, 1].forEach(i => v.S('vortex', { w: 118, h: 40, y: v.cy + (i ? 14 : -12), c: [0xf4ffc0, 0x9bd860, 0x3c7a34], p: [2, 0, i ? 6 : -6, 1], alpha: 0.35, back: !!i }));
        v.P(34, { tex: 'leaf', add: false, c: [0x9bd860, 0x5f9a3c, 0xd8ee8a], dy: 22, orbit: [28, 52], flat: 0.34, turn: 6, v: [0, 14], spin: [0.3, 1.2], life: [700, 1200], size: [[5, 9], [5, 8]], over: 1000 });
        B.motes(v, 12, C.nature, { dx: 34, dy: 20, over: 900 });
    };
    R['nature-healing-bloom'] = v => {
        const P = C.green;
        healing(P)(v);
        // a flower opening under the hero
        for (let i = 0; i < 9; i++) {
            const a = i / 9 * 6.28, behind = Math.sin(a) < 0;
            v.X('petal', { at: 60 + i * 22, ms: v.D - 260, w: 18, c: i % 2 ? 0xff9ecb : 0xffd0e6, y: v.gy, ay: 1, back: behind }, (t, s) => {
                const k = VFX_EASE.back(Math.min(1, t / 0.25)) * Math.min(1, (1 - t) * 5);
                s.position.set(Math.cos(a) * 13, v.gy + Math.sin(a) * 4); s.rotation = Math.cos(a) * 1.25; s.scale.set(s.k * k, s.k * k * 1.3);
            });
        }
        v.P(14, { tex: 'petal', add: false, c: [0xffb0d4, 0xffe0f0], y: v.gy - 10, dx: 24, a: [VFX_UP - 0.5, VFX_UP + 0.5], v: [26, 70], sway: 7, spin: [0.1, 0.6], life: [800, 1300], size: [[4, 7], 3], over: v.D * 0.4 });
    };

    // --- states on a fighter (loops) ---
    R['status-burning'] = v => {
        v.light(C.fire[1], 90, { flicker: 14, fade: () => 0.9 });
        B.flame(v, C.fire, { w: 44, h: 66, p: [1.3, 0.8, 1.2, 1], back: true });
        B.flame(v, C.fire, { w: 22, h: 34, x: -11, p: [1.5, 0.8, 1.2, 1] });
        B.flame(v, C.fire, { w: 20, h: 30, x: 12, p: [1.2, 0.8, 1.2, 1] });
        B.embers(v, 16, C.fire, { y: v.gy - 16, dx: 14, dy: 12, over: 900 });
    };
    R['status-poisoned'] = v => {
        v.light(C.poison[1], 76, { fade: () => 0.7 });
        B.bubbles(v, 16, C.poison, { dx: 15, dy: 14, y: v.cy + 4, over: 900 });
        v.S('cloud', { w: 62, h: 56, y: v.cy, c: [0xd8ff7a, 0x78b830, 0x2c5414], p: [0.34, 1.2, 1, 0] });
        v.P(8, { tex: 'drop', add: false, c: [C.poison[1]], dx: 13, dy: 14, a: [PI / 2, PI / 2], v: [8, 20], g: 120, rot0: 0, life: [400, 700], size: [[3, 5], 2], over: 900 });
    };
    R['status-bleeding'] = v => {
        v.light(C.blood[1], 60, { fade: () => 0.5 });
        v.P(18, { tex: 'drop', add: false, c: [0xe02438, 0xa80c20], dx: 12, dy: 12, a: [0.2, PI - 0.2], v: [10, 46], g: 300, rot0: 0, life: [380, 700], size: [[3, 6], 2.5], over: 800, floor: v.gy });
        v.S('puddle', { w: 40, h: 11, y: v.gy, c: [0xff6a70, 0xb81028, 0x50040e], p: [0, 1, 0, 0], back: true });
    };
    R['status-stunned'] = v => {
        const y = v.cy - 32;
        v.light(C.yellow[1], 56, { y, fade: () => 0.7 });
        [0, 1, 2].forEach(i => ['back', 'front'].forEach(side => v.X('star', { w: 19, back: side === 'back', c: i === 1 ? 0xffffff : 0xffe04a }, (t, s, age) => {
            const a = i * 2.094 + age * 0.0062;
            s.position.set(Math.cos(a) * 19, y + Math.sin(a) * 6); s.rotation = age * 0.004;
            s.alpha = (Math.sin(a) < 0) === (side === 'back') ? 1 : 0; s.scale.set(s.k * (1 + 0.2 * Math.sin(a)));
        })));
        v.X('swirl', { w: 22, y, c: 0xffe04a, add: true }, (t, s, age) => { s.rotation = -age * 0.008; s.scale.set(s.k, s.k * 0.34); s.alpha = 0.6; });
    };
    R['status-cursed'] = v => {
        v.light(C.shadow[1], 90, { fade: () => 0.8, flicker: 5 });
        v.S('vortex', { w: 84, h: 26, y: v.gy, c: C.shadow, p: [3, 0.7, -5, 1], back: true });
        v.P(22, { tex: 'glow', c: [C.shadow[0], C.shadow[1], 0x5c1a98], y: v.cy - 20, dx: 18, dy: 8, a: [PI / 2 - 0.2, PI / 2 + 0.2], v: [24, 54], life: [500, 900], size: [[4, 8], 1], over: 800 });
        v.X('skull', { w: 14, y: v.cy - 36, c: 0xd8a8ff }, (t, s, age) => { s.y = v.cy - 36 + Math.sin(age * 0.006) * 2; s.alpha = 0.9; });
    };
    R['status-frozen'] = v => {
        v.light(C.ice[1], 100, { fade: () => 0.9 });
        v.X('crystal', { w: 56, y: v.gy + 4, ay: 0.94 }, (t, s, age) => { s.alpha = 0.72 * Math.min(1, age / 120, (v.D - age) / 140); s.scale.set(s.k * VFX_EASE.back(Math.min(1, age / 200))); });
        v.P(14, { tex: 'flake', c: [0xffffff, C.ice[1]], dx: 24, dy: 26, a: [PI / 2, PI / 2], v: [5, 16], sway: 3, spin: [0.05, 0.3], life: [700, 1100], size: [[3, 6], 2], over: 900 });
    };
    R['status-slowed'] = v => {
        v.light(C.ice[1], 70, { fade: () => 0.6 });
        [0, 1].forEach(i => v.S('vortex', { w: 74, h: 22, y: v.gy - i * 15, c: [0xe8f8ff, 0x7fb8e8, 0x2c5aa0], p: [2, 0, i ? 2.4 : -2.4, 1], alpha: 0.75, back: i === 1 }));
        v.P(12, { tex: 'chain', add: false, y: v.gy - 8, orbit: [26, 28], flat: 0.28, turn: 1.6, rot0: 1.57, life: [1000, 1000], size: [[6, 6], [6, 6]], over: 1000, even: true });
        v.P(10, { tex: 'flake', c: [0xffffff, C.ice[1]], dx: 18, dy: 20, a: [PI / 2, PI / 2], v: [5, 14], life: [700, 1000], size: [[3, 5], 2], over: 900 });
    };
    R['status-rage'] = v => {
        const P = C.red;
        v.light(P[1], 120, { flicker: 14, fade: () => 1 });
        B.flame(v, P, { w: 66, h: 88, p: [1.7, 0.85, 1.4, 1], back: true });
        B.floorRing(v, P, 100, { ms: 560 });
        B.ring(v, P, 96, { ms: 460, p: [0.8, 0.7, 0.25, 0.2] });
        v.P(22, { tex: 'spark', aim: true, c: [P[0], P[1]], y: v.gy - 6, dx: 20, a: [VFX_UP - 0.15, VFX_UP + 0.15], v: [90, 210], life: [260, 480], size: [[9, 16], 4], over: 600 });
    };
    R['status-haste'] = v => {
        const P = C.teal;
        v.light(P[1], 90, { fade: () => 0.7 });
        v.P(22, { tex: 'spark', aim: true, c: [0xffffff, P[0], P[1]], x: 6, dy: 24, dx: 12, a: [PI - 0.03, PI + 0.03], v: [150, 280], life: [200, 380], size: [[18, 36], 12], over: 380, alpha: 0.85 });
        v.S('vortex', { w: 82, h: 22, y: v.gy, c: P, p: [2, 0, 9, 1], alpha: 0.7, back: true });
    };

    // --- coming and going ---
    R['spawn-poof'] = v => {
        B.pop(v, C.dust, 32);
        [[0, 0], [1, 1], [-1, 1], [0.8, -1], [-0.8, -1]].forEach(([dx, dy], i) => v.S('cloud', { at: i * 25, ms: 1150, w: 62, h: 56, c: [0xffffff, 0xd8d0c4, 0x8f8578], p: [0.95, 1, 0, 0], y: v.cy, move: (t, m) => { const e = VFX_EASE.out(t); m.position.set(dx * 22 * e, v.cy + dy * 15 * e - t * 9); } }));
        v.P(8, { tex: 'star', c: [0xffffff, 0xffe08a], v: [50, 140], drag: 2.5, spin: [0.2, 0.8], life: [500, 900], size: [[8, 14], 0] });
        v.P(5, { tex: 'tooth', add: false, a: [VFX_UP - 1, VFX_UP + 1], v: [90, 180], g: 380, spin: [0.5, 2], life: [600, 950], size: [[4, 6], 4], floor: v.gy });
    };
    R['spawn-soul-rise'] = v => {
        const P = C.soul;
        v.light(P[1], 120, { fade: t => Math.min(1, t * 4) * (1 - t) });
        B.circle(v, P, 84, { ms: v.D * 0.7, n: 6, step: 2 });
        v.S('pillar', { ms: v.D, w: 56, h: 120, ay: 1, y: v.gy + 2, c: P, p: [0.5, 1, 0, 0], alpha: 0.6, back: true });
        v.X('skullghost', { w: 30, c: P[0], add: true }, (t, s, age) => { s.position.set(Math.sin(age * 0.005) * 5, v.cy - 92 * VFX_EASE.inOut(t)); s.alpha = Math.min(1, t * 5) * (1 - t * t); s.scale.set(s.k * (1 + t * 0.4)); });
        B.motes(v, 24, P, { y: v.cy, dx: 12, dy: 20, v: [30, 90], over: v.D * 0.5 });
    };

    // --- rewards ---
    ['blue', 'yellow', 'green', 'orange', 'red', 'teal'].forEach(k => {
        const P = C[k], big = ['orange', 'red', 'teal', 'green'].indexOf(k) !== -1;
        R['pickups-loot-beam-' + k] = v => {
            v.light(P[1], 120, { flicker: 4, fade: () => 1, y: v.gy - 20 });
            v.S('pillar', { w: 66, h: 190, ay: 1, y: v.gy + 2, c: P, p: [0.42, 0.7, 1, 0] });
            v.S('pillar', { w: 120, h: 170, ay: 1, y: v.gy + 2, c: P, p: [0.5, 1, 1, 0], alpha: 0.5, back: true });
            v.S('rune', { w: 96, h: 30, y: v.gy, c: P, p: [big ? 8 : 5, big ? 3 : 2, 1, 1], back: true });
            B.motes(v, 24, P, { y: v.gy - 4, dx: 20, v: [50, 130], over: 1000 });
            if (big) v.P(12, { tex: 'star', c: [P[0], P[1], 0xffffff], y: v.gy - 40, dy: 50, orbit: [20, 34], flat: 0.3, turn: 3, v: [6, 24], spin: [0.1, 0.4], life: [900, 1400], size: [[8, 14], 3], over: 1200 });
        };
    });
    R['pickups-chest-open'] = v => {
        const open = 620, w = 44, y = v.gy;
        B.dust(v, 3, 30, { at: 150 });
        const drop = t => { const k = Math.min(1, t / 160); return (1 - k * k) * -46; };
        v.X('chest', { w, y, ay: 1 }, (t, s, age) => { s.y = y + drop(age); s.alpha = Math.min(1, (v.D - age) / 250); s.rotation = age > 330 && age < open ? Math.sin(age * 0.08) * 0.05 : 0; s.scale.set(s.k, s.k * (age > 150 && age < 260 ? 0.88 : 1)); });
        v.X('chestlid', { w, y: y - w * 0.56, ay: 0.95 }, (t, s, age) => {
            const k = Math.max(0, Math.min(1, (age - open) / 180));
            s.y = y - w * 0.56 + drop(age) - VFX_EASE.out(k) * 12; s.rotation = age > 330 && age < open ? Math.sin(age * 0.08) * 0.05 : -0.28 * VFX_EASE.back(k); s.x = -5 * k; s.alpha = Math.min(1, (v.D - age) / 250);
        });
        v.light(C.gold[1], 150, { at: open, ms: v.D - open, core: C.gold[0], y: y - 26 });
        v.S('pillar', { at: open, ms: v.D - open, w: 80, h: 110, ay: 1, y: y - w * 0.5, c: C.gold, p: [0.6, 1, 0, 0], back: true });
        B.pop(v, C.gold, 40, { at: open, y: y - 28 });
        v.P(16, { tex: 'dot', add: false, c: [0xffe27a, 0xf5b83a, 0xfff2b0], at: open, y: y - 26, dx: 12, a: [VFX_UP - 0.7, VFX_UP + 0.7], v: [110, 220], g: 420, life: [600, 1000], size: [[4, 6], [3, 5]], floor: v.gy, over: 160 });
        v.P(10, { tex: 'star', c: [0xffffff, 0xffe27a], at: open, y: y - 30, dx: 14, a: [VFX_UP - 0.9, VFX_UP + 0.9], v: [40, 120], drag: 1.5, spin: [0.2, 0.6], life: [600, 1100], size: [[7, 13], 0], over: 300 });
    };
    R['ui-confetti'] = v => {
        [-1, 1].forEach(s => v.P(26, { tex: 'bit', add: false, c: [0xff5577, 0x3fc1ff, 0xffd83d, 0x58ea93, 0xb06bff, 0xffffff], x: s * 60, y: v.gy, a: [VFX_UP - s * 0.75, VFX_UP - s * 0.1], v: [150, 300], drag: 1.3, g: 170, sway: 5, spin: [0.6, 2.4], life: [1200, 1900], size: [[4, 8], [4, 7]], over: 140 }));
    };
    R['ui-level-up'] = v => {
        const P = C.gold, H = v.H;
        B.circle(v, P, 150, { ms: v.D * 0.95, n: 8, step: 3 });
        v.P(22, { tex: 'spark', aim: true, c: [P[0], P[1]], inward: [40, 80], twist: 1.2, life: [220, H], size: [[10, 16], 4], over: 80 });
        v.S('pillar', { at: H - 60, ms: v.D - H, w: 110, h: 190, ay: 1, y: v.gy + 2, c: P, p: [0.55, 1, 0, 0], back: true });
        v.S('pillar', { at: H, ms: (v.D - H) * 0.6, w: 56, h: 200, ay: 1, y: v.gy + 2, c: P, p: [0.5, 0.5, 0, 0], alpha: 0.6 });
        v.light(P[1], 260, { at: H, ms: 1100, core: 0xffffff, alpha: 1.3 });
        B.pop(v, P, 64, { at: H });
        B.ring(v, P, 170, { at: H, ms: 640, p: [1, 0.4, 0.08, 0.2] });
        B.floorRing(v, P, 220, { at: H });
        B.floorRing(v, P, 170, { at: H + 260 });
        v.P(26, { tex: 'star', c: [0xffffff, P[0], P[1]], at: H, over: 500, y: v.gy - 10, dx: 30, a: [VFX_UP - 0.5, VFX_UP + 0.5], v: [60, 190], drag: 0.8, spin: [0.2, 0.8], life: [800, 1400], size: [[8, 16], 0] });
    };
    R['own-rune-awaken'] = v => {
        // the board's five stones gather on the hero and burst
        const P = C.gold, hit = v.D * 0.5, cols = [0xffffff, 0xff4a5c, 0x3fc1ff, 0xffe033, 0xb04dff];
        B.circle(v, P, 130, { ms: v.D, n: 5, step: 2, spin: 2 });
        cols.forEach((c, i) => {
            const a0 = VFX_UP + i / 5 * 6.28;
            v.light(c, 44, { ms: hit, x: 0, fade: () => 0.001 });
            ['glow', 'star'].forEach(tex => v.X(tex, { ms: hit, w: tex === 'glow' ? 34 : 24, c, add: true }, t => t));
            const set = v.layers.slice(-2);
            set.forEach((l, k) => { l.draw = t => { const e = VFX_EASE.in(t), r = 62 * (1 - e), a = a0 + t * 3.6; l.node.position.set(Math.cos(a) * r, v.cy + Math.sin(a) * r * 0.9); l.node.rotation = k ? t * 8 : 0; l.node.alpha = Math.min(1, t * 5); }; });
        });
        v.light(P[1], 220, { at: hit, ms: v.D - hit, core: 0xffffff, alpha: 1.3 });
        B.pop(v, P, 58, { at: hit });
        B.ring(v, P, 160, { at: hit, ms: 560, p: [1, 0.5, 0.08, 0.2] });
        B.floorRing(v, P, 190, { at: hit });
        v.P(24, { tex: 'star', c: cols, at: hit, v: [80, 230], drag: 2.4, spin: [0.3, 1], life: [500, 900], size: [[8, 15], 0] });
    };
    R['weather-fireflies'] = v => {
        for (let i = 0; i < 34; i++) {
            const x = (v.rand() - 0.5) * 310, y = -8 - v.rand() * 138, s = 0.5 + v.rand(), p = v.rand() * 6.28, q = v.rand() * 6.28, size = 3 + v.rand() * 3.5;
            v.X('glow', { w: size * 2, c: i % 4 ? 0xe8ff8a : 0xffd27a, add: true, ms: 1e9 }, (t, sp, age) => {
                const k = age * 0.00052 * s; // a whole number of turns per loop isn't needed: it fades in and out
                sp.position.set(x + Math.sin(k * 2.1 + p) * 13, y + Math.sin(k * 3.3 + q) * 8);
                sp.alpha = Math.max(0, Math.sin(age * 0.0017 * s + q)) * 0.95;
            });
        }
    };
    return R;
})();

// How long each effect plays, when it first hits (ms), whether it loops, and
// how far ahead of its origin its target stands (a slash is drawn from the
// attacker's side: pfx.js puts that point on the foe).
const VFX_TIMES = {
    'fire-fireball': { ms: 1200, loop: true },
    'explosions-small-explosion': { ms: 1800 },
    'impacts-hit-spark': { ms: 500 },
    'impacts-crit-hit': { ms: 900 },
    'impacts-blunt-hit': { ms: 900 },
    'impacts-ground-slam': { ms: 1400 },
    'impacts-shield-block': { ms: 1100, hit: 5 },
    'melee-sword-slash': { ms: 767, hit: 60, tx: 58 },
    'melee-thrust': { ms: 767, hit: 70, tx: 80 },
    'melee-heavy-cleave': { ms: 1200, hit: 335, tx: 66 },
    'melee-spin-slash': { ms: 800, hit: 170, tx: 60 },
    'melee-double-slash': { ms: 800, hit: 60, tx: 62 },
    'melee-dagger-flurry': { ms: 967, hit: 50, tx: 60 },
    'melee-uppercut': { ms: 867, hit: 76, tx: 44 },
    'explosions-dirt-explosion': { ms: 1500 },
    'explosions-smoke-bomb': { ms: 1600 },
    'holy-smite': { ms: 1600, hit: 540 },
    'holy-holy-pillar': { ms: 1800, hit: 660 },
    'holy-heal': { ms: 1900 },
    'holy-heal-aoe': { ms: 1800 },
    'holy-divine-shield': { ms: 2400, loop: true },
    'holy-blessing': { ms: 3000, loop: true },
    'holy-feather-burst': { ms: 1600 },
    'arcane-blink-out': { ms: 1100 },
    'arcane-blink-in': { ms: 1100, hit: 480 },
    'arcane-mana-burst': { ms: 1500 },
    'arcane-magic-circle-cast': { ms: 2000 },
    'projectiles-arrow': { ms: 600, loop: true },
    'ice-ice-lance': { ms: 800, loop: true },
    'ice-ice-shatter': { ms: 1400 },
    'ice-frost-nova': { ms: 2000, hit: 420 },
    'lightning-zap-hit': { ms: 900 },
    'lightning-lightning-strike': { ms: 1400, hit: 760 },
    'lightning-charge-up': { ms: 1000 },
    'fire-meteor': { ms: 2200, hit: 620 },
    'shadow-void-orb': { ms: 800, loop: true },
    'shadow-dark-explosion': { ms: 1600, hit: 100 },
    'shadow-life-steal': { ms: 1600, hit: 10, tx: 104 },
    'shadow-grasping-hands': { ms: 1600, hit: 320 },
    'shadow-hex-sigil': { ms: 1800 },
    'shadow-necro-skulls': { ms: 3000, loop: true },
    'status-rage': { ms: 1200, loop: true },
    'nature-acid-splash': { ms: 1400 },
    'melee-hammer-smash': { ms: 1200, hit: 150, tx: 66 },
    'melee-claw-swipe': { ms: 900, hit: 40, tx: 58 },
    'melee-sword-slash-holy': { ms: 767, hit: 60, tx: 58 },
    'nature-earth-spike': { ms: 1400 },
    'nature-spore-burst': { ms: 1500 },
    'nature-root-snare': { ms: 1600, hit: 620 },
    'nature-thorns': { ms: 1500 },
    'impacts-ricochet': { ms: 1100 },
    'ice-ice-spikes': { ms: 1600, hit: 400 },
    'arcane-arcane-missiles': { ms: 1417, hit: 770, tx: 152 },
    'arcane-star-fall': { ms: 1600, hit: 600 },
    'shadow-curse': { ms: 1600, hit: 550 },
    'shadow-shadow-tendrils': { ms: 1600, hit: 500 },
    'holy-sunburst': { ms: 1200, loop: true },
    'impacts-hit-spark-blue': { ms: 500 },
    'impacts-hit-spark-yellow': { ms: 500 },
    'impacts-hit-spark-green': { ms: 500 },
    'impacts-hit-spark-orange': { ms: 500 },
    'impacts-hit-spark-red': { ms: 500 },
    'impacts-hit-spark-teal': { ms: 500 },
    'pickups-loot-beam-blue': { ms: 1200, loop: true },
    'pickups-loot-beam-yellow': { ms: 1200, loop: true },
    'pickups-loot-beam-green': { ms: 1200, loop: true },
    'pickups-loot-beam-orange': { ms: 1200, loop: true },
    'pickups-loot-beam-red': { ms: 1200, loop: true },
    'pickups-loot-beam-teal': { ms: 1200, loop: true },
    'impacts-crit-hit-teal': { ms: 900 },
    'pickups-chest-open': { ms: 2000 },
    'ui-confetti': { ms: 2000 },
    'fire-fire-ring': { ms: 1400, hit: 320 },
    'status-haste': { ms: 1200, loop: true },
    'spawn-poof': { ms: 1600 },
    'spawn-soul-rise': { ms: 1800 },
    'ui-level-up': { ms: 2000, hit: 280 },
    'weather-fireflies': { ms: 12000, loop: true },
    'status-burning': { ms: 1000, loop: true },
    'status-poisoned': { ms: 1000, loop: true },
    'status-bleeding': { ms: 1000, loop: true },
    'status-stunned': { ms: 1000, loop: true },
    'status-cursed': { ms: 1000, loop: true },
    'status-frozen': { ms: 1000, loop: true },
    'status-slowed': { ms: 1000, loop: true },
    'cast-circle': { ms: 1000 },
    'cast-pillar': { ms: 1000 },
    'cast-aura': { ms: 900 },
    'arcane-missile': { ms: 600, loop: true },
    'projectiles-dagger': { ms: 600, loop: true },
    'projectiles-dagger-venom': { ms: 600, loop: true },
    'projectiles-bone': { ms: 600, loop: true },
    'projectiles-axe': { ms: 600, loop: true },
    'holy-wave': { ms: 600, loop: true },
    'projectiles-arrow-rain': { ms: 1500, hit: 435 },
    'projectiles-arrow-rain-red': { ms: 1500, hit: 435 },
    'arcane-arcane-beam': { ms: 1200, hit: 100, loop: true, tx: 186 },
    'arcane-time-stop': { ms: 1600 },
    'arcane-spell-charge': { ms: 1600, loop: true },
    'ice-blizzard-vortex': { ms: 2000, loop: true },
    'ice-freeze': { ms: 1600, hit: 620 },
    'ice-icicle-fall': { ms: 2600 },
    'ice-ice-crystal': { ms: 1200, loop: true },
    'fire-flame-pillar': { ms: 1400 },
    'shadow-soul-drain': { ms: 1600, loop: true },
    'nature-vine-whip': { ms: 1400 },
    'nature-healing-bloom': { ms: 1600 },
    'nature-leaf-storm': { ms: 1200, loop: true },
    'nature-tornado': { ms: 1200, loop: true },
    'own-rune-awaken': { ms: 1417 },
    'lightning-chain-lightning': { ms: 1208, hit: 50 },
    'lightning-thunderclap': { ms: 1300, hit: 120 },
    'lightning-ball-lightning': { ms: 800, loop: true },
    'lightning-storm-cloud': { ms: 1200, loop: true },
    'explosions-barrel-explosion': { ms: 2200, hit: 800 },
    'nature-toxic-puddle': { ms: 1200, loop: true },
    'nature-poison-cloud': { ms: 1200, loop: true },
    'pickups-potion': { ms: 800, loop: true },
    'pickups-potion-acid': { ms: 800, loop: true },
    'holy-divine-shield-bark': { ms: 2400, loop: true },
};
