// --- AVATAR ART: class marks and creatures ------------------------------------------------
// What makes a figure more than "a body in some gear" (avatar.js paints
// those, and calls avArtFor here for the rest):
//   - every hero class wears one mark of its own (a scarf, a fur mantle, a
//     crown of antlers, a bandolier...), so classes read apart at a glance
//     whatever they have equipped
//   - every monster race has its own head, body, limbs and back (skulls
//     and bare bones, antlers, wings, void tendrils)
// and which monster stands on which floor (avMonsterSpec).
//
// Marks are never items: they have no stats, and gear always wins - a
// helmet hides a headpiece, a cape or robe replaces a class's own cape.
// Same skeleton and joints as any figure, so everything animates alike.

// --- brushes ----------------------------------------------------------------------------

// A tapering shape along a curve: p0 -> p2 bent through p1, width w0 -> w1.
function avTaper(S, p0, p1, p2, w0, w1, fill, ol) {
    const n = 10, a = [], b = [];
    for (let i = 0; i <= n; i++) {
        const t = i / n, u = 1 - t;
        const x = u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], y = u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1];
        let dx = 2 * u * (p1[0] - p0[0]) + 2 * t * (p2[0] - p1[0]), dy = 2 * u * (p1[1] - p0[1]) + 2 * t * (p2[1] - p1[1]);
        const l = Math.hypot(dx, dy) || 1, w = (w0 + (w1 - w0) * t) / 2;
        dx /= l; dy /= l;
        a.push([x - dy * w, y + dx * w]); b.unshift([x + dy * w, y - dx * w]);
    }
    return S.path('M' + a.concat(b).map(p => avN(p[0]) + ' ' + avN(p[1])).join(' L') + ' Z', fill, ol === undefined ? S.P.ol * 0.8 : ol);
}
// A bone between two joints: a thin shaft with knobbed ends.
function avBone(S, x1, y1, x2, y2, w, fill) {
    const l = Math.hypot(x2 - x1, y2 - y1) || 1, ux = (x2 - x1) / l, uy = (y2 - y1) / l, nx = -uy, ny = ux, at = (d, o) => avN(x1 + ux * d + nx * o) + ' ' + avN(y1 + uy * d + ny * o);
    return S.path(`M${at(0, w)} Q${at(w * 1.6, w * 1.1)} ${at(w * 2.2, w * 0.5)} L${at(l - w * 2.2, w * 0.5)} Q${at(l - w * 1.6, w * 1.1)} ${at(l, w)} Q${at(l + w * 0.9, 0)} ${at(l, -w)} Q${at(l - w * 1.6, -w * 1.1)} ${at(l - w * 2.2, -w * 0.5)} L${at(w * 2.2, -w * 0.5)} Q${at(w * 1.6, -w * 1.1)} ${at(0, -w)} Q${at(-w * 0.9, 0)} ${at(0, w)} Z`, fill, S.P.ol * 0.8);
}
// A glowing crack: a soft wide line under a thin bright one.
function avCrack(S, pts, color, w) {
    const d = 'M' + pts.map(p => avN(p[0]) + ' ' + avN(p[1])).join(' L');
    return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${avN(w * 3.4)}" stroke-opacity=".5" stroke-linejoin="round" filter="url(#avblur)"/>` + S.line(d, color, w) + S.line(d, avLight(color, 0.75), w * 0.4);
}
// A cluster of crystals growing from (x, y): [angle from straight up, length, width]
function avCrystals(S, x, y, list, color) {
    return list.map(([deg, len, w]) => S.rot(S.path(`M${avN(x - w / 2)} ${avN(y)} L${avN(x - w / 2)} ${avN(y - len * 0.7)} L${avN(x)} ${avN(y - len)} L${avN(x)} ${avN(y)} Z`, S.lin(avLight(color, 0.75), avDark(color, 0.1)), S.P.ol * 0.6)
        + S.path(`M${avN(x)} ${avN(y - len)} L${avN(x + w / 2)} ${avN(y - len * 0.7)} L${avN(x + w / 2)} ${avN(y)} L${avN(x)} ${avN(y)} Z`, S.lin(avLight(color, 0.2), avDark(color, 0.55)), S.P.ol * 0.6), deg, x, y)).join('');
}
// One antler: a curved beam with tines. dir -1 sweeps back, +1 forward.
function avAntler(S, x, y, r, dir, fill) {
    const p = (a, b) => [x + dir * r * a, y - r * b];
    return avTaper(S, p(0.3, 0.75), p(0.75, 1.15), p(0.72, 1.65), r * 0.2, r * 0.05, fill)
        + avTaper(S, p(0.75, 1.35), p(1.3, 1.5), p(1.5, 2.05), r * 0.2, r * 0.05, fill)
        + avTaper(S, p(0, 0), p(0.1, 1.2), p(1.05, 2.3), r * 0.32, r * 0.07, fill);
}

// --- class marks --------------------------------------------------------------------------

// A scarf round the neck; its tails hang at the back and swing.
function avScarf(S, c) {
    const P = S.P, k = P.k, x = P.neckX, y = P.sy - 7;
    return S.path(`M${avN(x - 13 * k)} ${avN(y - 5)} Q${avN(x)} ${avN(y + 5 * k)} ${avN(x + 13 * k)} ${avN(y - 6)} L${avN(x + 12 * k)} ${avN(y + 3 * k)} Q${avN(x + 2)} ${avN(y + 14 * k)} ${avN(x - 14 * k)} ${avN(y + 5 * k)} Z`, S.cloth(c))
        + S.line(`M${avN(x - 10 * k)} ${avN(y + 1)} Q${avN(x)} ${avN(y + 8 * k)} ${avN(x + 10 * k)} ${avN(y - 1)}`, avDark(c, 0.55), 1.4 * k, 0.8)
        + S.line(`M${avN(x - 9 * k)} ${avN(y - 2.6)} Q${avN(x)} ${avN(y + 4.4 * k)} ${avN(x + 9 * k)} ${avN(y - 4)}`, avLight(c, 0.4), 1 * k, 0.7);
}
function avScarfTails(S, c) {
    const P = S.P, k = P.k, x = P.neckX - 8 * k, y = P.sy - 6;
    return avTaper(S, [x, y], [x - 26 * k, y + 8 * k], [x - 46 * k, y + 40 * k], 8 * k, 11 * k, S.cloth(avDark(c, 0.2)))
        + avTaper(S, [x, y + 2], [x - 30 * k, y - 4 * k], [x - 58 * k, y + 22 * k], 8 * k, 10 * k, S.cloth(c));
}

const AV_CLASS_ART = {
    // a red scarf with long tails
    warrior: S => ({ chest: avScarf(S, '#b3312a'), back: avScarfTails(S, '#b3312a') }),
    // a blue cape and a gilded sun at the collar
    paladin(S) {
        const P = S.P, k = P.k, x = P.front - 2, y = P.sy + 1;
        let sun = '';
        for (let i = 0; i < 8; i++) sun += S.rot(S.path(`M${avN(x - 1.8 * k)} ${avN(y - 5 * k)} L${avN(x)} ${avN(y - 10.5 * k)} L${avN(x + 1.8 * k)} ${avN(y - 5 * k)} Z`, S.metal('#e8bd55'), P.ol * 0.35), i * 45, x, y);
        return { back: avCape(S, '#2c4f94', { tier: 2, trim: '#e8bd55' }), chest: sun + S.circle(x, y, 5.2 * k, S.metal('#f0c860'), P.ol * 0.5), chestGlow: S.glow(x, y, 7 * k, '#ffe08a', 0.45) };
    },
    // a shaggy fur mantle held by a tooth necklace
    berserker(S) {
        const P = S.P, k = P.k, x = P.neckX, y = P.sy - 2;
        let s = avFur(S, x - 1, y - 1, P.sw * 1.12, 12.5 * k, '#8d8a88', 15) + avFur(S, x + 1, y - 5, P.sw * 0.84, 7.5 * k, '#c4c0ba', 13);
        for (let i = -2; i <= 2; i++) s += S.path(`M${avN(x + 4 + i * 6 * k - 2 * k)} ${avN(y + 9 * k - Math.abs(i) * 2)} l${avN(4 * k)} 0 l${avN(-2 * k)} ${avN(8 * k)} Z`, S.lin('#f6eed8', '#a0906a'), P.ol * 0.45);
        return { chest: s, back: avTaper(S, [x - 14 * k, y], [x - 40 * k, y + 34 * k], [x - 32 * k, y + 84 * k], 30 * k, 10 * k, S.lin('#8d8a88', '#2a282c')) };
    },
    // a violet scarf that streams behind every dash
    rogue: S => ({ chest: avScarf(S, '#7a3fa8'), back: avScarfTails(S, '#7a3fa8') }),
    // a lowered green hood with a feather pinned to it
    archer(S) {
        const P = S.P, k = P.k, x = P.neckX, y = P.sy - 6, c = '#4d7a34';
        const feather = avTaper(S, [x - 11 * k, y + 2], [x - 26 * k, y - 12 * k], [x - 27 * k, y - 34 * k], 8 * k, 1.5, S.lin('#f0e6cc', '#c0562a'), P.ol * 0.6) + S.line(`M${avN(x - 12 * k)} ${avN(y)} Q${avN(x - 25 * k)} ${avN(y - 12 * k)} ${avN(x - 27 * k)} ${avN(y - 32 * k)}`, '#6a3a1c', 0.9);
        return { back: feather + avTaper(S, [x - 8 * k, y], [x - 34 * k, y + 30 * k], [x - 34 * k, y + 78 * k], 22 * k, 26 * k, S.cloth(avDark(c, 0.15))),
            chest: S.path(`M${avN(x - 19 * k)} ${avN(y - 7 * k)} Q${avN(x - 4)} ${avN(y + 6 * k)} ${avN(x + 13 * k)} ${avN(y - 5 * k)} L${avN(x + 15 * k)} ${avN(y + 5 * k)} Q${avN(x)} ${avN(y + 18 * k)} ${avN(x - 21 * k)} ${avN(y + 9 * k)} Z`, S.cloth(c))
                + S.line(`M${avN(x - 17 * k)} ${avN(y + 3 * k)} Q${avN(x - 2)} ${avN(y + 12 * k)} ${avN(x + 13 * k)} ${avN(y + 2)}`, avLight(c, 0.4), 1.1 * k, 0.7) };
    },
    // a high collar and a shoulder mantle sewn with stars
    mage(S) {
        const P = S.P, k = P.k, x = P.neckX, y = P.sy, c = '#3c52b8', gold = '#f0c860';
        let s = S.path(`M${avN(x - 10 * k)} ${avN(y - 4)} L${avN(x - 19 * k)} ${avN(y - 27 * k)} Q${avN(x - 5 * k)} ${avN(y - 16 * k)} ${avN(x + 3 * k)} ${avN(y - 10 * k)} Z`, S.cloth(avLight(c, 0.1)));
        s += S.path(`M${avN(x - 13 * k)} ${avN(y - 9 * k)} Q${avN(x)} ${avN(y - 1)} ${avN(x + 12 * k)} ${avN(y - 10 * k)} L${avN(x + P.sw * 1.02)} ${avN(y + 12 * k)} Q${avN(x + 8)} ${avN(y + 22 * k)} ${avN(x + 2)} ${avN(y + 30 * k)} Q${avN(x - 10)} ${avN(y + 20 * k)} ${avN(x - P.sw * 1.06)} ${avN(y + 15 * k)} Z`, S.cloth(c));
        s += S.line(`M${avN(x + P.sw)} ${avN(y + 11 * k)} Q${avN(x + 8)} ${avN(y + 20 * k)} ${avN(x + 2)} ${avN(y + 28 * k)} Q${avN(x - 10)} ${avN(y + 18 * k)} ${avN(x - P.sw * 1.03)} ${avN(y + 13.5 * k)}`, gold, 1.8 * k);
        [[-15, 8, 2.6], [-5, 13, 2], [8, 6, 2.8], [17, 9, 1.8]].forEach(([dx, dy, r0]) => { const r = r0 * k, X = x + dx * k, Y = y + dy * k; s += S.flat(`M${avN(X)} ${avN(Y - r)} L${avN(X + r * 0.3)} ${avN(Y - r * 0.3)} L${avN(X + r)} ${avN(Y)} L${avN(X + r * 0.3)} ${avN(Y + r * 0.3)} L${avN(X)} ${avN(Y + r)} L${avN(X - r * 0.3)} ${avN(Y + r * 0.3)} L${avN(X - r)} ${avN(Y)} L${avN(X - r * 0.3)} ${avN(Y - r * 0.3)} Z`, gold); });
        return { chest: s };
    },
    // a collar of ribs rising round the head, a green ember at the throat
    necromancer(S) {
        const P = S.P, k = P.k, x = P.neckX, y = P.sy - 4, bone = S.lin('#f2ead6', '#85775a', true);
        let s = S.path(`M${avN(x - P.sw)} ${avN(y + 16 * k)} Q${avN(x - 12 * k)} ${avN(y - 8 * k)} ${avN(x)} ${avN(y + 1)} Q${avN(x + 14 * k)} ${avN(y - 8 * k)} ${avN(x + P.sw * 0.98)} ${avN(y + 14 * k)} Q${avN(x)} ${avN(y + 24 * k)} ${avN(x - P.sw)} ${avN(y + 16 * k)} Z`, S.cloth('#3a4a34'));
        [[-21, -30, -15, 12], [-14, -22, -19, 4], [19, -14, 14, 10], [13, -9, 9, 3]].forEach(([tx, ty, bx, by]) => { s += avTaper(S, [x + bx * k, y + by * k], [x + (tx * 1.25) * k, y + (by + ty) * 0.4 * k], [x + tx * k, y + ty * k], 6 * k, 1.2 * k, bone, P.ol * 0.65); });
        return { chest: s + S.circle(x + 5 * k, y + 13 * k, 3.4 * k, S.radial('#e2ffd8', '#2f9a3a'), P.ol * 0.5), chestGlow: S.glow(x + 5 * k, y + 13 * k, 8 * k, '#7dff7a', 0.6) };
    },
    // a mantle of leaves and a crown of antlers
    druid(S) {
        const P = S.P, k = P.k, x = P.neckX, y = P.sy - 5, r = P.hr, horn = S.lin('#d9bd8a', '#6b4a28', true);
        let s = '';
        [[1.06, 13, 8], [0.78, 5, 7]].forEach(([w, dy, n], row) => { for (let i = 0; i < n; i++) { const u = i / (n - 1) * 2 - 1, X = x + u * P.sw * w, Y = y + dy * k - Math.abs(u) * 3, c = ['#5f9a35', '#477a2a', '#7fb544'][(i + row) % 3]; s += S.rot(S.path(`M${avN(X)} ${avN(Y - 7 * k)} Q${avN(X + 6.5 * k)} ${avN(Y)} ${avN(X)} ${avN(Y + 10 * k)} Q${avN(X - 6.5 * k)} ${avN(Y)} ${avN(X)} ${avN(Y - 7 * k)} Z`, S.lin(avLight(c, 0.3), avDark(c, 0.35)), P.ol * 0.5) + S.line(`M${avN(X)} ${avN(Y - 4 * k)} L${avN(X)} ${avN(Y + 7 * k)}`, avDark(c, 0.45), 0.8), -u * 24, X, Y); } });
        return { chest: s, headBack: avAntler(S, P.headX - r * 0.5, P.hy - r * 0.95, r * 0.72, -1, horn),
            crown: avAntler(S, P.headX + r * 0.32, P.hy - r * 1.0, r * 0.62, 1, horn) + avTaper(S, [P.headX - r * 0.98, P.hy - r * 0.42], [P.headX, P.hy - r * 0.95], [P.headX + r * 0.98, P.hy - r * 0.5], r * 0.2, r * 0.16, S.lin('#8a6236', '#4a3018'), P.ol * 0.5)
                + [-0.5, 0.1, 0.62].map((u, i) => S.ell(P.headX + r * u, P.hy - r * (0.7 - Math.abs(u) * 0.12), r * 0.14, r * 0.09, ['#7fb544', '#5f9a35', '#9acb5a'][i], P.ol * 0.35)).join('') };
    },
    // a storm-blue cape, its collar struck with lightning
    stormcaller(S) {
        const P = S.P, k = P.k, x = P.neckX, y = P.sy - 4, bolt = [[x - P.sw * 0.8, y + 14 * k], [x - 13 * k, y + 5 * k], [x - 8 * k, y + 13 * k], [x + 1, y + 6 * k], [x + 6 * k, y + 15 * k], [x + P.sw * 0.82, y + 8 * k]];
        return { chest: S.path(`M${avN(x - P.sw * 1.04)} ${avN(y + 18 * k)} Q${avN(x - 16 * k)} ${avN(y - 11 * k)} ${avN(x)} ${avN(y - 1)} Q${avN(x + 14 * k)} ${avN(y - 12 * k)} ${avN(x + P.sw * 1.0)} ${avN(y + 15 * k)} L${avN(x + 7 * k)} ${avN(y + 21 * k)} L${avN(x)} ${avN(y + 31 * k)} L${avN(x - 8 * k)} ${avN(y + 22 * k)} Z`, S.lin('#8fb2d8', '#2c4468')),
            chestGlow: avCrack(S, bolt, '#7fe8ff', 1.7 * k),
            back: avCape(S, '#35568c', { tier: 2, trim: '#9fe6ff' }) };
    },
    // a bandolier of glowing vials and goggles pushed up on the brow
    alchemist(S) {
        const P = S.P, k = P.k, r = P.hr, x0 = 100 - P.sw * 0.5 + P.lean, y0 = P.sy - 3, x1 = 100 + P.ww * 0.95, y1 = P.wy - 1;
        let s = S.path(`M${avN(x0)} ${avN(y0)} L${avN(x0 + 8 * k)} ${avN(y0 - 4)} L${avN(x1)} ${avN(y1 - 5)} L${avN(x1 - 5)} ${avN(y1 + 4)} Z`, S.lin('#9a6a36', '#46280f')), glow = '';
        ['#9dff5a', '#ff9a3c', '#6fd4ff'].forEach((c, i) => {
            const t = 0.26 + i * 0.25, x = x0 + 5 + (x1 - x0 - 5) * t, y = y0 + (y1 - y0) * t;
            s += S.path(`M${avN(x - 1.6 * k)} ${avN(y - 7 * k)} L${avN(x + 1.6 * k)} ${avN(y - 7 * k)} L${avN(x + 1.6 * k)} ${avN(y - 3 * k)} Q${avN(x + 5 * k)} ${avN(y)} ${avN(x + 3.6 * k)} ${avN(y + 5 * k)} L${avN(x - 3.6 * k)} ${avN(y + 5 * k)} Q${avN(x - 5 * k)} ${avN(y)} ${avN(x - 1.6 * k)} ${avN(y - 3 * k)} Z`, S.lin(avLight(c, 0.55), avDark(c, 0.25)), P.ol * 0.5)
                + S.path(`M${avN(x - 2 * k)} ${avN(y - 9 * k)} h${avN(4 * k)} v${avN(2.6 * k)} h${avN(-4 * k)} Z`, '#b98a54', P.ol * 0.35);
            glow += S.glow(x, y + 1, 5.5 * k, c, 0.4);
        });
        const gx = P.headX, gy = P.hy - r * 0.7;
        const lens = (dx, w) => S.ell(gx + r * dx, gy, r * w, r * 0.25, S.metal('#c89a4a'), P.ol * 0.6) + S.ell(gx + r * dx, gy, r * w * 0.62, r * 0.15, S.radial('#eaffc8', '#5a9a2a'), P.ol * 0.3);
        return { chest: s, chestGlow: glow, crown: S.line(`M${avN(gx - r * 1.0)} ${avN(gy + r * 0.2)} Q${avN(gx)} ${avN(gy - r * 0.12)} ${avN(gx + r * 0.92)} ${avN(gy + r * 0.04)}`, '#2c1a0e', r * 0.24) + lens(0.22, 0.27) + lens(0.74, 0.19) };
    },
};

// --- creatures ----------------------------------------------------------------------------

// A bare chest: the race's skin with its muscles drawn in.
function avBareTorso(S, skin) {
    const P = S.P, k = P.k, fx = P.front, sy = P.sy, wy = P.wy, d = avDark(skin[1], 0.35), l = avLight(skin[0], 0.28);
    let s = S.path(avTorsoPath(P, 1), S.lin(skin[0], skin[1], true)) + avTorsoShade(S, P, 1);
    s += S.line(`M${avN(fx - 17 * k)} ${avN(sy + 14 * k)} Q${avN(fx - 8 * k)} ${avN(sy + 23 * k)} ${avN(fx)} ${avN(sy + 17 * k)} Q${avN(fx + 7 * k)} ${avN(sy + 22 * k)} ${avN(fx + 14 * k)} ${avN(sy + 12 * k)}`, d, 1.8 * k, 0.85);
    s += S.line(`M${avN(fx - 1)} ${avN(sy + 2)} Q${avN(fx + 2)} ${avN((sy + wy) / 2)} ${avN(fx - 6 * k)} ${avN(wy + 4)}`, d, 1.4 * k, 0.75);
    for (let i = 0; i < 3; i++) s += S.line(`M${avN(fx - 11 * k)} ${avN(sy + (27 + i * 7.5) * k)} Q${avN(fx - 4 * k)} ${avN(sy + (30 + i * 7.5) * k)} ${avN(fx + 5 * k)} ${avN(sy + (26 + i * 7.5) * k)}`, d, 1.2 * k, 0.6);
    s += S.line(`M${avN(fx - 12 * k)} ${avN(sy + 4)} Q${avN(fx - 6 * k)} ${avN(sy + 1)} ${avN(fx - 3)} ${avN(sy + 6)} M${avN(fx + 4)} ${avN(sy + 4)} Q${avN(fx + 9 * k)} ${avN(sy + 1)} ${avN(fx + 13 * k)} ${avN(sy + 5)}`, l, 2 * k, 0.55);
    return s;
}
// A ragged loincloth from the belt.
function avRags(S, c) {
    const P = S.P, k = P.k, wy = P.wy, hy = P.hipy, w = P.ww;
    return S.path(`M${avN(100 - w * 0.98)} ${avN(wy + 2)} L${avN(100 + w)} ${avN(wy + 2)} L${avN(100 + w * 1.1)} ${avN(hy + 22 * k)} L${avN(100 + w * 0.72)} ${avN(hy + 15 * k)} L${avN(100 + w * 0.4)} ${avN(hy + 36 * k)} L${avN(100)} ${avN(hy + 22 * k)} L${avN(100 - w * 0.4)} ${avN(hy + 40 * k)} L${avN(100 - w * 0.75)} ${avN(hy + 20 * k)} L${avN(100 - w * 1.2)} ${avN(hy + 29 * k)} Z`, S.cloth(c))
        + [-0.5, 0.15, 0.6].map(u => S.line(`M${avN(100 + w * u)} ${avN(wy + 8)} L${avN(100 + w * u * 1.1)} ${avN(hy + 16 * k)}`, avDark(c, 0.6), 1.3 * k, 0.7)).join('');
}

// A skull turned toward the enemy; the jaw hangs a little open.
function avSkull(S, bone) {
    const P = S.P, r = P.hr, X = v => avN(P.headX + r * v), Y = v => avN(P.hy + r * v), line = '#4a3d2a';
    let s = S.path(`M${X(-0.16)} ${Y(0.34)} L${X(0.06)} ${Y(1.0)} Q${X(0.42)} ${Y(1.3)} ${X(0.84)} ${Y(1.1)} L${X(0.92)} ${Y(0.8)} L${X(0.2)} ${Y(0.74)} Z`, bone, P.ol * 0.85);
    s += S.path(`M${X(-0.98)} ${Y(-0.08)} Q${X(-1.08)} ${Y(-1.16)} ${X(0.05)} ${Y(-1.2)} Q${X(1.0)} ${Y(-1.12)} ${X(0.98)} ${Y(-0.26)} L${X(1.06)} ${Y(0.2)} L${X(0.94)} ${Y(0.36)} L${X(0.92)} ${Y(0.74)} L${X(0.28)} ${Y(0.72)} L${X(0.14)} ${Y(0.42)} Q${X(-0.2)} ${Y(0.5)} ${X(-0.46)} ${Y(0.4)} Q${X(-0.9)} ${Y(0.4)} ${X(-0.98)} ${Y(-0.08)} Z`, bone);
    s += S.ell(P.headX + r * 0.36, P.hy + r * 0.04, r * 0.26, r * 0.27, '#0d0a10', P.ol * 0.35) + S.ell(P.headX + r * 0.85, P.hy + r * 0.02, r * 0.13, r * 0.23, '#0d0a10', P.ol * 0.35);
    s += S.path(`M${X(0.66)} ${Y(0.24)} L${X(0.78)} ${Y(0.5)} L${X(0.58)} ${Y(0.48)} Z`, '#0d0a10', 0);
    for (let i = 0; i < 5; i++) s += S.line(`M${X(0.36 + i * 0.12)} ${Y(0.6)} L${X(0.36 + i * 0.12)} ${Y(0.74)} M${X(0.3 + i * 0.13)} ${Y(0.79)} L${X(0.3 + i * 0.13)} ${Y(0.95)}`, line, 1);
    s += S.line(`M${X(-0.1)} ${Y(-1.12)} L${X(0.02)} ${Y(-0.82)} L${X(-0.1)} ${Y(-0.66)} L${X(0.04)} ${Y(-0.46)}`, line, 1.1, 0.8);
    return s + S.line(`M${X(0.08)} ${Y(-0.26)} Q${X(0.36)} ${Y(-0.4)} ${X(0.62)} ${Y(-0.2)}`, line, 1.6, 0.7);
}
function avEyeLights(S, c, k2, dy) {
    const P = S.P, r = P.hr, ey = P.hy + r * (dy === undefined ? 0.05 : dy), m = k2 || 1;
    return [[0.38, 1], [0.85, 0.7]].map(([o, k]) => S.glow(P.headX + r * o, ey, r * 0.34 * k * m, c, 0.85) + S.ell(P.headX + r * o, ey, r * 0.12 * k * m, r * 0.11 * m, avLight(c, 0.6), 0)).join('');
}

function avArtSkeleton(S, spec) {
    const P = S.P, k = P.k, tone = spec.skinTone, bone = S.lin(tone[0], tone[1], true), dark = avDark(tone[1], 0.45);
    const spineX = 100 + P.lean * 0.5 - 2, cx = 100 + P.sw * 0.18 + P.lean, top = P.sy - 2;
    // the spine, the ribs round a dark hollow, the pelvis
    let t = '';
    for (let y = P.neck - 2; y < P.hipy; y += 6.2) t += S.ell(spineX + (P.neckX - spineX) * Math.max(0, 1 - (y - P.neck) / 40), y, 4.2 * k, 3 * k, bone, P.ol * 0.5);
    t += S.path(`M${avN(cx - P.sw * 0.66)} ${avN(top + 2)} Q${avN(cx)} ${avN(top - 10)} ${avN(cx + P.sw * 0.6)} ${avN(top + 2)} Q${avN(cx + P.sw * 0.82)} ${avN(top + 22 * k)} ${avN(cx + P.sw * 0.3)} ${avN(top + 38 * k)} L${avN(cx - P.sw * 0.5)} ${avN(top + 36 * k)} Q${avN(cx - P.sw * 0.86)} ${avN(top + 18 * k)} ${avN(cx - P.sw * 0.66)} ${avN(top + 2)} Z`, '#14101a', P.ol * 0.7);
    for (let i = 0; i < 5; i++) {
        const y = top + (4 + i * 7) * k, w = P.sw * (0.74 - Math.abs(i - 1.5) * 0.06);
        t += avTaper(S, [cx - w, y - 1], [cx - 2, y + 9 * k], [cx + w * 0.98, y - 2], 4.4 * k, 3.2 * k, bone, P.ol * 0.55);
    }
    t += avTaper(S, [cx + P.sw * 0.22, top - 3], [cx + P.sw * 0.3, top + 14 * k], [cx + P.sw * 0.2, top + 31 * k], 6 * k, 3.4 * k, bone, P.ol * 0.6);
    t += avBone(S, P.shR[0], P.shR[1] - 2, P.shL[0], P.shL[1] - 2, 2.7 * k, bone);
    t += S.path(`M${avN(100 - P.hipw * 1.05)} ${avN(P.hipy - 7)} Q${avN(100)} ${avN(P.hipy - 1)} ${avN(100 + P.hipw * 1.05)} ${avN(P.hipy - 7)} Q${avN(100 + P.hipw * 0.9)} ${avN(P.hipy + 9)} ${avN(100)} ${avN(P.hipy + 10)} Q${avN(100 - P.hipw * 0.9)} ${avN(P.hipy + 9)} ${avN(100 - P.hipw * 1.05)} ${avN(P.hipy - 7)} Z`, bone);
    return {
        bones: true, neck: ' ', torso: t + avRags(S, spec.rags || '#5a4636'),
        head: avSkull(S, bone), headGlow: avEyeLights(S, spec.eyeGlow || '#ff5a3a'),
        arm: A => avBone(S, A.ax, A.ay, A.ex, A.ey, 3.5 * k * A.f, bone) + avBone(S, A.ex, A.ey, A.wx, A.wy, 3 * k * A.f, bone),
        leg: g => avBone(S, g.hip[0], g.hip[1], g.knee[0], g.knee[1], 4.2 * k, bone) + avBone(S, g.knee[0], g.knee[1], g.ank[0], g.ank[1], 3.6 * k, bone) + S.circle(g.knee[0] + 1.5, g.knee[1], 4 * k, bone, P.ol * 0.6),
        foot: g => { const [x, y] = g.ank; let f = S.path(`M${avN(x - 5 * k)} ${avN(y - 2)} L${avN(x + 4 * k)} ${avN(y - 2)} L${avN(x + 17 * k)} ${avN(P.fy - 4)} L${avN(x + 17 * k)} ${P.fy} L${avN(x - 7 * k)} ${P.fy} Z`, bone, P.ol * 0.8); for (let i = 0; i < 3; i++) f += S.line(`M${avN(x + (2 + i * 4) * k)} ${avN(y + 3 + i * 1.5)} L${avN(x + (6 + i * 4.5) * k)} ${avN(P.fy - 1)}`, dark, 1); return f; },
    };
}

// The forest's lord: a stag's skull over a body of bark and moss.
function avStagHead(S, bone, horn) {
    const P = S.P, r = P.hr, X = v => avN(P.headX + r * v), Y = v => avN(P.hy + r * v);
    return {
        back: avAntler(S, P.headX - r * 0.45, P.hy - r * 0.8, r * 1.85, -1, horn),
        head: avFur(S, P.headX - r * 0.35, P.hy + r * 0.7, r * 1.15, r * 1.0, '#4c5a30', 14)
            + S.path(`M${X(-0.95)} ${Y(-0.2)} Q${X(-0.95)} ${Y(-1.12)} ${X(0.0)} ${Y(-1.15)} Q${X(0.7)} ${Y(-1.1)} ${X(1.05)} ${Y(-0.5)} L${X(2.1)} ${Y(0.36)} Q${X(2.28)} ${Y(0.62)} ${X(2.0)} ${Y(0.74)} L${X(1.1)} ${Y(0.7)} Q${X(0.5)} ${Y(0.62)} ${X(0.2)} ${Y(0.42)} Q${X(-0.75)} ${Y(0.5)} ${X(-0.95)} ${Y(-0.2)} Z`, bone)
            + S.ell(P.headX + r * 0.4, P.hy - r * 0.22, r * 0.32, r * 0.26, '#0c0d0a', P.ol * 0.35)
            + S.ell(P.headX + r * 1.86, P.hy + r * 0.42, r * 0.17, r * 0.09, '#0c0d0a', 0)
            + S.line(`M${X(0.8)} ${Y(-0.12)} Q${X(1.3)} ${Y(0.06)} ${X(1.72)} ${Y(0.36)}`, '#5a4c34', 1.3, 0.7)
            + [0, 1, 2, 3, 4].map(i => S.line(`M${X(1.05 + i * 0.16)} ${Y(0.58)} L${X(1.05 + i * 0.16)} ${Y(0.71)}`, '#5a4c34', 1)).join(''),
        crown: avAntler(S, P.headX + r * 0.35, P.hy - r * 0.85, r * 1.62, 1, horn),
        eye: c => S.glow(P.headX + r * 0.42, P.hy - r * 0.2, r * 0.5, c, 0.9) + S.ell(P.headX + r * 0.42, P.hy - r * 0.2, r * 0.15, r * 0.12, avLight(c, 0.6), 0),
    };
}
function avArtForest(S, spec) {
    const P = S.P, k = P.k, skin = spec.skinTone, bone = S.lin('#f0e8d0', '#8a7c5a', true), horn = S.lin('#d8c49a', '#5c4426', true);
    const H = avStagHead(S, bone, horn), g = spec.eyeGlow || '#b8ff5a', bark = avDark(skin[1], 0.4);
    let t = avBareTorso(S, skin);
    for (let i = 0; i < 9; i++) { const x = 100 - P.sw * 0.5 + P.lean + i * P.sw * 0.16, y = P.sy + (i * 13) % 26; t += S.line(`M${avN(x)} ${avN(y)} Q${avN(x - 3)} ${avN(y + 9 * k)} ${avN(x + 1)} ${avN(y + 18 * k)}`, bark, 1.7 * k, 0.75); }
    t += avFur(S, P.neckX, P.sy, P.sw * 1.1, 12 * k, '#5f7a35', 15) + avFur(S, 100, P.wy + 4, P.ww * 1.2, 8 * k, '#4c6a2c', 12) + avRags(S, '#3e5526');
    return {
        torso: t, bareArms: true, headBack: H.back, head: H.head, headGlow: H.eye(g), crown: H.crown, crownAlways: true,
        chestGlow: avCrack(S, [[P.front - 8 * k, P.sy + 18 * k], [P.front - 2, P.sy + 25 * k], [P.front - 6 * k, P.sy + 33 * k], [P.front + 1, P.sy + 42 * k]], g, 1.8 * k),
        wings: avTaper(S, [P.neckX - 10, P.sy], [P.neckX - 46 * k, P.sy + 50 * k], [P.neckX - 38 * k, P.fy - 26], 44 * k, 30 * k, S.lin('#556e30', '#1e2a14'))
            + [0, 1, 2].map(i => avTaper(S, [P.neckX - (24 + i * 8) * k, P.sy + 34 * k], [P.neckX - (40 + i * 7) * k, P.sy + 80 * k], [P.neckX - (30 + i * 13) * k, P.fy - 8 - i * 9], 7 * k, 1.5 * k, S.lin('#7c9a44', '#2c3c1a'), P.ol * 0.6)).join(''),
        shoulder: (A, worn) => (worn ? '' : avFur(S, A.ax, A.ay, 14 * k * A.f, 11 * k, '#5f7a35', 11) + (A.side === 'R' ? avTaper(S, [A.ax - 2, A.ay - 6], [A.ax - 6 * k, A.ay - 18 * k], [A.ax - 16 * k, A.ay - 24 * k], 5 * k, 1, horn, P.ol * 0.6) : '')),
        arm: A => S.path(avLimbPath(A, 8.4 * k, 7.6 * k, 6.6 * k), S.lin(skin[0], skin[1], true)) + [0.18, 0.36, 0.62, 0.82].map(q => { const [x, y] = avLimbAt(A, q); return S.line(`M${avN(x - 2)} ${avN(y - 5)} Q${avN(x + 2)} ${avN(y)} ${avN(x - 1)} ${avN(y + 6)}`, bark, 1.5 * k, 0.8); }).join(''),
    };
}

// Fire-born: basalt skin split by lava, horns; a great one has wings.
function avHorn(S, p0, p1, p2, w) {
    return avTaper(S, p0, p1, p2, w, w * 0.12, S.lin('#544349', '#120b10', true)) + [0.25, 0.45, 0.65].map(t => { const u = 1 - t, x = u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], y = u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1], q = w * (1 - t * 0.85) * 0.42; return S.line(`M${avN(x - q)} ${avN(y - q * 0.3)} L${avN(x + q)} ${avN(y + q * 0.3)}`, '#8a727a', 1, 0.6); }).join('');
}
function avBatWing(S, x, y, sc, fill) {
    const q = (a, b) => [x + a * sc, y + b * sc], p = v => avN(v[0]) + ' ' + avN(v[1]);
    const tips = [q(-132, -52), q(-142, 18), q(-112, 74), q(-58, 98)], elbow = q(-58, -84);
    let d = `M${p(q(0, 0))} Q${p(q(-24, -54))} ${p(elbow)} Q${p(q(-104, -84))} ${p(tips[0])} `;
    for (let i = 1; i < tips.length; i++) { const a = tips[i - 1], b = tips[i]; d += `Q${avN((a[0] + b[0]) / 2 + 24 * sc)} ${avN((a[1] + b[1]) / 2 - 6 * sc)} ${p(b)} `; }
    let s = S.path(d + `Q${p(q(-26, 56))} ${p(q(0, 34))} Z`, fill);
    tips.forEach(t => { s += avTaper(S, elbow, [(elbow[0] + t[0]) / 2 - 7 * sc, (elbow[1] + t[1]) / 2], t, 6 * sc, 1.4 * sc, S.lin('#8a3a2e', '#2c0f10'), S.P.ol * 0.5); });
    return s + avTaper(S, q(0, 8), q(-22, -50), elbow, 14 * sc, 8 * sc, S.lin('#9a4434', '#35120f')) + avTaper(S, elbow, q(-60, -96), q(-74, -110), 6 * sc, 1, S.lin('#d8c8b0', '#4a3a34'), S.P.ol * 0.5);
}
function avArtFiend(S, spec) {
    const P = S.P, k = P.k, r = P.hr, hx = P.headX, hy = P.hy, skin = spec.skinTone, lava = spec.lava || '#ff8a2a', big = !!spec.great, h = big ? 1.5 : 0.95, fx = P.front;
    const cracks = [[[fx - 15 * k, P.sy + 5], [fx - 9 * k, P.sy + 14 * k], [fx - 12 * k, P.sy + 23 * k], [fx - 4 * k, P.sy + 33 * k], [fx - 8 * k, P.wy - 4]], [[fx + 9 * k, P.sy + 6], [fx + 4 * k, P.sy + 15 * k], [fx + 8 * k, P.sy + 25 * k]], [[fx - 9 * k, P.sy + 14 * k], [fx + 4 * k, P.sy + 15 * k]]];
    return {
        torso: avBareTorso(S, skin) + avRags(S, spec.rags || '#3a1714'), bareArms: true,
        chestGlow: spec.gear.chest ? '' : S.glow(fx - 2, P.sy + 18 * k, 15 * k, lava, 0.35) + cracks.map(c => avCrack(S, c, lava, 1.7 * k)).join(''),
        head: avFace(S, Object.assign({}, spec, { race: null, marks: 'none', brows: 'thick' }))
            // a heavy brow, a pointed ear, fangs, a spur of chin
            + S.path(`M${avN(hx - r * 0.3)} ${avN(hy - r * 0.02)} L${avN(hx - r * 1.35)} ${avN(hy - r * 0.48)} L${avN(hx - r * 0.45)} ${avN(hy + r * 0.48)} Z`, S.lin(skin[0], skin[1], true), P.ol * 0.7)
            + S.path(`M${avN(hx + r * 0.02)} ${avN(hy - r * 0.42)} Q${avN(hx + r * 0.5)} ${avN(hy - r * 0.56)} ${avN(hx + r * 1.06)} ${avN(hy - r * 0.24)} L${avN(hx + r * 0.98)} ${avN(hy - r * 0.02)} Q${avN(hx + r * 0.5)} ${avN(hy - r * 0.24)} ${avN(hx + r * 0.06)} ${avN(hy - r * 0.16)} Z`, S.lin(skin[0], skin[1]), P.ol * 0.6)
            + [[0.6, 1], [0.84, 0.8]].map(([o, q]) => S.path(`M${avN(hx + r * (o - 0.07))} ${avN(hy + r * 0.66)} L${avN(hx + r * (o + 0.07))} ${avN(hy + r * 0.66)} L${avN(hx + r * o)} ${avN(hy + r * (0.66 + 0.26 * q))} Z`, '#f2ead6', P.ol * 0.3)).join('')
            + S.path(`M${avN(hx + r * 0.36)} ${avN(hy + r * 0.98)} L${avN(hx + r * 0.78)} ${avN(hy + r * 0.92)} L${avN(hx + r * 0.72)} ${avN(hy + r * 1.42)} Z`, S.lin(skin[0], skin[1]), P.ol * 0.6),
        headGlow: avEyeLights(S, spec.eyeGlow || '#ffd24a', 1, 0.08),
        headBack: avHorn(S, [hx - r * 0.45, hy - r * 0.75], [hx - r * 1.5 * h, hy - r * 1.1], [hx - r * 1.2 * h, hy - r * 1.75 * h], r * 0.56),
        crown: avHorn(S, [hx + r * 0.42, hy - r * 0.9], [hx + r * 1.15 * h, hy - r * 1.25], [hx + r * 0.95 * h, hy - r * 1.8 * h], r * 0.5), crownAlways: true,
        arm: A => S.path(avLimbPath(A, 8 * k, 7 * k, 6 * k), S.lin(skin[0], skin[1], true)) + (A.side === 'R' ? [[0.16, 0.3], [0.62, 0.78]].map(([a, b]) => { const p = avLimbAt(A, a), q = avLimbAt(A, b); return avCrack(S, [p, [(p[0] + q[0]) / 2 + 2, (p[1] + q[1]) / 2 - 2], q], lava, 1.3 * k); }).join('') : ''),
        wings: big ? avBatWing(S, P.neckX + 20, P.sy + 6, 0.72, S.lin('#5c1c1c', '#1c090d')) + avBatWing(S, P.neckX - 6, P.sy + 8, 0.98, S.lin('#8c2a22', '#2a0d10')) : '',
    };
}

// From the rift: a faceless dark body, crystals, tendrils for a cape.
function avArtVoid(S, spec) {
    const P = S.P, k = P.k, r = P.hr, skin = spec.skinTone, c = spec.eyeGlow || '#c07aff', big = !!spec.great, X = v => avN(P.headX + r * v), Y = v => avN(P.hy + r * v), fx = P.front;
    const eyes = big ? [[0.5, -0.36, 0.13], [0.36, -0.02, 0.17], [0.82, -0.02, 0.12], [0.56, 0.3, 0.1]] : [[0.4, -0.02, 0.19], [0.86, -0.02, 0.12]];
    let wings = '';
    (big ? [[-64, 152, 0], [-92, 108, 1], [-104, 54, 2], [-82, 0, 3], [-26, 168, 4]] : [[-46, 116, 0], [-64, 72, 1], [-24, 130, 2]]).forEach(([dx, dy, i]) => {
        wings += avTaper(S, [P.neckX - 6, P.sy + 8 + i * 4], [P.neckX + dx * 1.15 * k, P.sy + dy * 0.28 * k], [P.neckX + dx * k, Math.min(P.fy - 4, P.sy + dy * k)], (big ? 19 : 14) * k, 2, S.lin(avLight(skin[0], 0.12), avDark(skin[1], 0.3)));
    });
    return {
        torso: avBareTorso(S, skin) + avRags(S, spec.rags || '#24163e'), bareArms: true,
        chestGlow: spec.gear.chest && spec.gear.chest.style !== 'robe' ? '' : S.glow(fx - 2, P.sy + 17 * k, 13 * k, c, 0.6) + S.path(`M${avN(fx - 2)} ${avN(P.sy + 7 * k)} L${avN(fx + 4 * k)} ${avN(P.sy + 17 * k)} L${avN(fx - 2)} ${avN(P.sy + 29 * k)} L${avN(fx - 8 * k)} ${avN(P.sy + 17 * k)} Z`, S.lin(avLight(c, 0.8), avDark(c, 0.35)), P.ol * 0.6),
        headBack: avCrystals(S, P.headX - r * 0.55, P.hy - r * 0.5, big ? [[-62, r * 1.9, r * 0.5], [-34, r * 2.3, r * 0.56], [-84, r * 1.3, r * 0.4]] : [[-56, r * 1.3, r * 0.42], [-26, r * 1.5, r * 0.44]], c),
        head: S.path(`M${X(-0.95)} ${Y(-0.1)} Q${X(-1.0)} ${Y(-1.12)} ${X(0.08)} ${Y(-1.18)} Q${X(1.04)} ${Y(-1.08)} ${X(1.04)} ${Y(-0.1)} Q${X(1.02)} ${Y(0.6)} ${X(0.62)} ${Y(1.36)} Q${X(0.0)} ${Y(1.0)} ${X(-0.4)} ${Y(0.6)} Q${X(-0.8)} ${Y(0.5)} ${X(-0.95)} ${Y(-0.1)} Z`, S.lin(avLight(skin[0], 0.1), avDark(skin[1], 0.4), true))
            + S.flat(`M${X(0.1)} ${Y(-0.62)} Q${X(0.6)} ${Y(-0.82)} ${X(0.98)} ${Y(-0.4)} L${X(0.96)} ${Y(0.3)} L${X(0.62)} ${Y(1.02)} Q${X(0.2)} ${Y(0.6)} ${X(0.1)} ${Y(-0.62)} Z`, '#05030d', 0.72),
        headGlow: eyes.map(([x, y, s]) => S.glow(P.headX + r * x, P.hy + r * y, r * s * 2.4, c, 0.85) + S.ell(P.headX + r * x, P.hy + r * y, r * s, r * s * 0.6, avLight(c, 0.75), 0)).join(''),
        crown: avCrystals(S, P.headX + r * 0.1, P.hy - r * 0.95, big ? [[-12, r * 1.75, r * 0.52], [12, r * 1.4, r * 0.46], [34, r * 1.0, r * 0.38]] : [[4, r * 0.95, r * 0.4]], c), crownAlways: true,
        arm: A => S.path(avLimbPath(A, 7.4 * k, 6.4 * k, 5.4 * k), S.lin(skin[0], skin[1], true)),
        shoulder: (A, worn) => (worn && !big ? '' : avCrystals(S, A.ax, A.ay + 2, big ? [[-34, 25 * k * A.f, 8 * k], [-6, 31 * k * A.f, 9 * k], [22, 20 * k * A.f, 7 * k]] : [[-16, 17 * k * A.f, 6.5 * k], [12, 13 * k * A.f, 6 * k]], c)),
        wings,
    };
}

// The bone king: a skeleton under a spiked crown, in a torn royal cape.
function avArtBoneKing(S, spec) {
    const P = S.P, k = P.k, r = P.hr, X = v => avN(P.headX + r * v), Y = v => avN(P.hy + r * v), c = '#8a1f2a', A = avArtSkeleton(S, spec);
    const x = P.neckX, sy = P.sy, fy = P.fy, w = P.sw;
    A.wings = S.path(`M${avN(x + 6)} ${avN(sy - 8)} Q${avN(100 - w * 1.9)} ${avN((sy + fy) / 2)} ${avN(100 - w * 2.2)} ${avN(fy - 18)} L${avN(100 - w * 1.8)} ${avN(fy - 30)} L${avN(100 - w * 1.5)} ${avN(fy - 4)} L${avN(100 - w * 1.05)} ${avN(fy - 28)} L${avN(100 - w * 0.6)} ${avN(fy - 6)} L${avN(100 - w * 0.2)} ${avN(fy - 30)} L${avN(100 + w * 0.3)} ${avN(fy - 12)} Q${avN(100 + w * 0.3)} ${avN((sy + fy) / 2)} ${avN(x + 8)} ${avN(sy - 8)} Z`, S.cloth(c))
        + [-1.6, -1.1, -0.5].map(u => S.line(`M${avN(100 + w * u * 0.4)} ${avN(sy + 16)} Q${avN(100 + w * u)} ${avN((sy + fy) / 2)} ${avN(100 + w * u * 1.1)} ${avN(fy - 34)}`, avDark(c, 0.6), 2.4 * k, 0.7)).join('');
    // ermine over the shoulders
    let collar = avFur(S, x, sy - 2, w * 1.18, 11 * k, '#e8e0cc', 16);
    for (let i = -2; i <= 2; i++) collar += S.ell(x + i * w * 0.42, sy - 1 + Math.abs(i), 1.5 * k, 3 * k, '#1a1418', 0);
    A.chest = collar;
    A.crown = S.path(`M${X(-1.06)} ${Y(-0.42)} L${X(-1.2)} ${Y(-1.5)} L${X(-0.72)} ${Y(-1.06)} L${X(-0.42)} ${Y(-1.98)} L${X(-0.02)} ${Y(-1.2)} L${X(0.34)} ${Y(-2.08)} L${X(0.6)} ${Y(-1.14)} L${X(1.14)} ${Y(-1.62)} L${X(1.04)} ${Y(-0.52)} Q${X(0)} ${Y(-0.92)} ${X(-1.06)} ${Y(-0.42)} Z`, S.metal('#e0ae45'))
        + [-0.55, 0.12, 0.72].map((u, i) => S.circle(P.headX + r * u, P.hy - r * (0.78 + (i === 1 ? 0.06 : 0)), r * 0.13, S.radial('#ffb0a0', '#a01820'), P.ol * 0.4)).join('');
    A.crownAlways = true;
    return A;
}

const AV_RACE_ART = { skeleton: avArtSkeleton, boneking: avArtBoneKing, forest: avArtForest, fiend: avArtFiend, voidborn: avArtVoid };

// What avPaint adds to a figure. Layers: wings / back (the swinging back
// part), headBack, head, crown, chest, torso, neck (svg); arm, leg, foot,
// shoulder (functions of the limb); *Glow are drawn unlit on top.
function avArtFor(S, spec) {
    if (spec.race) return AV_RACE_ART[spec.race] ? AV_RACE_ART[spec.race](S, spec) : {};
    return Object.prototype.hasOwnProperty.call(AV_CLASS_ART, spec.cls) ? AV_CLASS_ART[spec.cls](S) : {};
}

// --- MONSTERS ------------------------------------------------------------------------------
// Four kinds (normal / armored / swift / drain) and a boss every 5th
// floor. Each place - crypt, moss, ember, abyss, changing every 5 floors
// like the backdrop - has creatures and a boss of its own; every 10 floors
// the gear gets heavier. charKey picks the moves and never changes.
const AV_MONSTER_THEMES = {
    crypt: { cloth: '#5a4a66', metal: '#98a0ac', trim: '#c8a860', glow: '#ff5a3a' },
    moss: { cloth: '#47652f', metal: '#82946a', trim: '#b8b850', glow: '#9aff4a' },
    ember: { cloth: '#7a2f1c', metal: '#8a5444', trim: '#ff9a3a', glow: '#ffb02a' },
    abyss: { cloth: '#40296a', metal: '#6a5a9a', trim: '#b87aff', glow: '#c07aff' },
};
const AV_MONSTER_PLACES = ['crypt', 'moss', 'ember', 'abyss'];
function avMonsterPlace(level) { return AV_MONSTER_PLACES[Math.floor((Math.max(1, level | 0) - 1) / 5) % AV_MONSTER_PLACES.length]; }

const AV_RACE_SKIN = {
    skeleton: ['#f2ead4', '#9a8c6c'], boneking: ['#f6eed8', '#8e7f5c'], orc: ['#8fb062', '#3f5a26'], forest: ['#8a6f4a', '#3a2a1a'],
    fiend: ['#8a4038', '#2c1216'], voidborn: ['#5c4a96', '#1c1440'], undead: ['#d8d2c0', '#8a8270'], ghoul: ['#a6a2b8', '#4e4a60'], lich: ['#b4c2c6', '#52646c'],
};

function avMonsterSpec(type, level) {
    const spec = avMonsterSpecBase(type, level);
    // no two floors' monsters quite alike: build, face, scars / paint and a
    // shade of the race's skin vary with the floor (deterministic)
    const L = Math.max(1, level | 0), v = (L * 37 + type.length * 11 + 7) % 997;
    const builds = type === 'swift' ? ['lean', 'lean', 'average'] : type === 'boss' ? ['broad', 'broad', 'average'] : ['lean', 'average', 'broad'];
    Object.assign(spec, { build: type === 'boss' ? 'broad' : builds[v % 3], face: AV_FACES[(v >> 2) % 3], nose: AV_NOSES[(v >> 3) % 3], brows: AV_BROWS[(v >> 4) % 3],
        marks: ['none', 'scar', 'paint', 'tattoo', 'scar'][(v >> 5) % 5], paint: ['#8e1b1b', '#1a1a1a', '#2a4a8a'][(v >> 6) % 3] });
    if (spec.skinTone) { const k = ((v >> 7) % 3 - 1) * 0.12; spec.skinTone = [k >= 0 ? avLight(spec.skinTone[0], k) : avDark(spec.skinTone[0], -k), k >= 0 ? avLight(spec.skinTone[1], k) : avDark(spec.skinTone[1], -k)]; }
    return spec;
}
function avMonsterSpecBase(type, level) {
    const L = Math.max(1, level | 0), place = avMonsterPlace(L), T = AV_MONSTER_THEMES[place];
    const tier = L <= 10 ? 1 : L <= 25 ? 2 : 3;
    const pick = list => list[Math.min(list.length - 1, Math.floor((L - 1) / 10))];
    const g = (slot, style, color, extra) => Object.assign({ slot, style, tier, color, trim: T.trim, glow: tier >= 2 ? T.glow : undefined }, extra || {});
    const base = (race, cls, extra) => Object.assign({ cls, race, gender: 'm', skinTone: AV_RACE_SKIN[race].slice(), hair: 'shaved', beard: 'none', rags: T.cloth, charKey: 'monster_' + type }, extra);

    if (type === 'armored') {
        // a dead knight: sealed plate, a tower shield, the eye slit burning;
        // each place forges its own helm
        const helm = { crypt: 'greathelm', moss: 'winged', ember: 'horned', abyss: 'greathelm' }[place];
        return base('undead', 'warrior', { eyeGlow: T.glow, gear: {
            helmet: g('helmet', helm, T.metal, { glow: T.glow, plume: T.cloth }), chest: g('chest', 'plate', T.metal, { tabard: T.cloth, cape: place === 'crypt' || L > 10 ? T.cloth : undefined }), shoulders: g('shoulders', place === 'moss' ? 'bone' : place === 'crypt' ? pick(['plate', 'spiked']) : 'spiked', T.metal),
            gloves: g('gloves', 'gauntlet', T.metal), legs: g('legs', 'plate', T.metal), boots: g('boots', 'plate', T.metal), belt: g('belt', 'leather', '#4a3020'),
            weapon: g('weapon', pick(['sword', 'mace', 'sword']), '#c8d0da'), offhand: g('offhand', 'tower', T.metal, { emblem: T.trim }) } });
    }
    if (type === 'swift') {
        // a twin-bladed stalker: a hooded ghoul, a pelt-clad hunter, a
        // bone-masked cutthroat, a hooded shade
        const helm = { crypt: 'hood', moss: 'pelt', ember: 'bonemask', abyss: 'hood' }[place];
        return base('ghoul', 'rogue', { eyeGlow: place === 'crypt' ? '#ffe04a' : T.glow, gear: {
            helmet: g('helmet', helm, place === 'moss' ? '#7a6a52' : T.cloth, { glow: T.glow }), chest: g('chest', place === 'moss' ? 'fur' : 'leather', T.cloth, { cape: place === 'abyss' ? T.cloth : undefined, fur: '#8a7a5a' }), legs: g('legs', 'leather', avDark(T.cloth, 0.35)), boots: g('boots', 'leather', '#3a2a26'),
            gloves: g('gloves', 'leather', '#4a3430'), belt: g('belt', 'sash', T.trim), shoulders: place === 'ember' ? g('shoulders', 'bone', '#4a3028') : undefined,
            weapon: g('weapon', 'dagger', '#d4dce6'), offhand: g('offhand', 'dagger', '#d4dce6') } });
    }
    if (type === 'drain') {
        // a robed soul-eater: a cowled lich, a masked witch, a horned
        // fire priest, a seer from the rift
        const race = { crypt: 'lich', moss: 'lich', ember: 'fiend', abyss: 'voidborn' }[place];
        const helmet = place === 'crypt' ? g('helmet', 'cowl', T.cloth) : place === 'moss' ? g('helmet', 'bonemask', T.cloth, { glow: T.glow }) : undefined;
        return base(race, 'necromancer', { eyeGlow: T.glow, gear: {
            helmet, chest: g('chest', 'robe', T.cloth), shoulders: g('shoulders', place === 'moss' ? 'fur' : 'mantle', avDark(T.cloth, 0.2)), boots: g('boots', 'cloth', '#2a2228'), belt: g('belt', 'sash', T.trim),
            weapon: g('weapon', 'staff', '#5a4258', { glow: T.glow }), offhand: g('offhand', place === 'moss' ? 'skull' : 'lantern', T.metal, { glow: T.glow }), amulet: g('amulet', 'pendant', T.glow, { glow: T.glow }) } });
    }
    if (type === 'boss') {
        const up = { tier: Math.max(2, tier) }, armor = pick([undefined, undefined, 'plate']);
        const common = { sizeBoost: 1.12, great: true, eyeGlow: T.glow };
        // the Bone King: crowned, caped, a two-handed blade overhead
        if (place === 'crypt') return base('boneking', 'berserker', Object.assign(common, { rags: '#6a1c26', gear: {
            shoulders: g('shoulders', 'spiked', '#b89a58', up), gloves: g('gloves', 'gauntlet', '#b89a58', up), belt: g('belt', 'chain', '#c8a860', up),
            weapon: g('weapon', 'sword', '#d4dce6', Object.assign({ glow: T.glow }, up)), amulet: g('amulet', 'pendant', T.glow, { glow: T.glow }) } }));
        // the Antlered Lord of the Wood: a stag's skull, bark and moss, a maul
        if (place === 'moss') return base('forest', 'berserker', Object.assign(common, { rags: '#3e5526', gear: {
            legs: g('legs', 'leather', '#4a3a24', up), boots: g('boots', 'fur', '#4a3420', { fur: '#6f8a3e' }), belt: g('belt', 'leather', '#5a4022', { pouch: true }),
            weapon: g('weapon', 'hammer', '#8a9470', Object.assign({ glow: T.glow }, up)) } }));
        // the Winged Fiend: lava under its skin, a great double axe
        if (place === 'ember') return base('fiend', 'berserker', Object.assign(common, { lava: '#ff9a2a', eyeGlow: '#ffe04a', skinTone: ['#a8463a', '#34121a'], gear: {
            chest: armor ? g('chest', armor, T.metal, up) : undefined, shoulders: g('shoulders', 'spiked', '#5a4a52', up), gloves: g('gloves', 'gauntlet', '#5a4a52', up), legs: g('legs', 'plate', '#5a4a52', up), boots: g('boots', 'plate', '#5a4a52', up), belt: g('belt', 'chain', '#c88a4a', up),
            weapon: g('weapon', 'axe', '#9aa0aa', Object.assign({ double: true, glow: T.glow }, up)) } }));
        // the Void Lord: a crown of crystal, four eyes, tendrils, a staff
        return base('voidborn', 'stormcaller', Object.assign(common, { sizeBoost: 1.16, eyeGlow: '#d49aff', gear: {
            chest: armor ? g('chest', armor, T.metal, up) : undefined, gloves: g('gloves', 'gauntlet', '#5a4a8a', up), legs: g('legs', 'plate', '#4a3d78', up), boots: g('boots', 'plate', '#4a3d78', up), belt: g('belt', 'chain', '#a88ae0', up),
            weapon: g('weapon', 'staff', '#5a4a8a', Object.assign({ glow: T.glow }, up)) } }));
    }

    // the common foe: a skeleton, an orc brute, a fiend, a void-born - with
    // a weapon that gets meaner by floor
    const weapon = g('weapon', pick(['mace', 'axe', 'hammer']), '#a8b0ba'), spiked = L > 10 ? g('shoulders', 'spiked', T.metal) : undefined;
    if (place === 'crypt') return base('skeleton', 'warrior', { eyeGlow: T.glow, gear: { belt: g('belt', 'leather', '#6a4428'), shoulders: spiked || g('shoulders', 'leather', '#7a4e30'), offhand: g('offhand', 'buckler', '#7a5a3a'), weapon } });
    if (place === 'ember') return base('fiend', 'warrior', { eyeGlow: T.glow, lava: T.glow, gear: { legs: g('legs', 'leather', '#4a2c26'), boots: g('boots', 'leather', '#3a2220'), belt: g('belt', 'leather', '#6a3a22', { pouch: true }), gloves: g('gloves', 'leather', '#4a2c26'), shoulders: spiked, weapon } });
    if (place === 'abyss') return base('voidborn', 'warrior', { eyeGlow: T.glow, gear: { legs: g('legs', 'leather', '#34265c'), boots: g('boots', 'leather', '#2a1e4a'), belt: g('belt', 'sash', '#7a5ac0'), weapon } });
    return base('orc', 'warrior', { hair: 'topknot', hairColor: 0, gear: {
        chest: g('chest', pick(['fur', 'leather', 'mail']), '#7a5232', { fur: '#9a8460' }), legs: g('legs', 'leather', '#54402a'), boots: g('boots', 'fur', '#4e3420', { fur: '#8a7450' }),
        belt: g('belt', 'leather', '#6a4428', { pouch: true }), gloves: g('gloves', 'leather', '#5a3c26'), shoulders: spiked || g('shoulders', 'bone', '#6a4a30'), weapon } });
}
