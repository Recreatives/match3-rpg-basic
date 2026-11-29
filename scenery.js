// --- SCENERY ----------------------------------------------------------------------------
// The painted places of the game, drawn in code onto a plain 2D canvas:
// the title / main menu vista, the town square and the four arena
// backdrops (crypt, moss, ember, abyss). No image files: each scene is
// composed for the shape of the box it fills (phone, tablet, desktop) and
// stays sharp at any pixel ratio.
//
//   sceneryMount(host, kind)   a canvas behind host's own content; painted
//                              once, again only when the box changes size
//                              or the kind changes. Nothing runs per frame.
//   sceneryEmbers(host, n)     a few drifting sparks (CSS animation only),
//                              none in low graphics / reduced motion.
//
// A painter gets (g, W, H): H is always SCN_H units, W follows the box.
// Randomness is seeded (scnRng), never Math.random - the game's own random
// numbers must not depend on what was painted.

const SCN_H = 900;
const SCN_MAX_PX = 2600000; // canvas pixels: a 4K window doesn't need a 4K backdrop

function scnRng(seed) {
    let a = seed >>> 0;
    return function () {
        a = (a + 0x6D2B79F5) >>> 0;
        let x = Math.imul(a ^ (a >>> 15), 1 | a);
        x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
        return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
}

// --- brushes ----------------------------------------------------------------------------

function scnGrad(g, x0, y0, x1, y1, stops) {
    const l = g.createLinearGradient(x0, y0, x1, y1);
    stops.forEach((c, i) => Array.isArray(c) ? l.addColorStop(c[0], c[1]) : l.addColorStop(i / (stops.length - 1), c));
    return l;
}

// A soft pool of light. `rgb` is 'r,g,b'.
function scnGlow(g, x, y, r, rgb, a, squash) {
    g.save();
    g.globalCompositeOperation = 'screen';
    g.translate(x, y);
    g.scale(1, squash || 1);
    const l = g.createRadialGradient(0, 0, 0, 0, 0, r);
    l.addColorStop(0, `rgba(${rgb},${a})`);
    l.addColorStop(0.35, `rgba(${rgb},${a * 0.45})`);
    l.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = l;
    g.fillRect(-r, -r, r * 2, r * 2);
    g.restore();
}

// A bank of mist: overlapping flat ellipses.
function scnFog(g, W, y, h, rgb, a, seed) {
    const R = scnRng(seed), n = Math.ceil(W / 110);
    for (let i = 0; i < n; i++) {
        const x = R() * W, r = 120 + R() * 200, yy = y + (R() - 0.5) * h;
        g.save();
        g.translate(x, yy);
        g.scale(1, 0.2 + R() * 0.12);
        const l = g.createRadialGradient(0, 0, 0, 0, 0, r);
        l.addColorStop(0, `rgba(${rgb},${a * (0.5 + R() * 0.5)})`);
        l.addColorStop(1, `rgba(${rgb},0)`);
        g.fillStyle = l;
        g.fillRect(-r, -r, r * 2, r * 2);
        g.restore();
    }
}

// A jagged skyline from midpoint displacement; returns its heights.
function scnRidgeLine(W, base, amp, rough, seed) {
    const R = scnRng(seed), n = 128, y = new Array(n + 1).fill(0);
    y[0] = R() - 0.5; y[n] = R() - 0.5;
    let k = 1;
    for (let step = n; step > 1; step /= 2, k *= rough) {
        for (let i = step / 2; i < n; i += step) y[i] = (y[i - step / 2] + y[i + step / 2]) / 2 + (R() - 0.5) * k;
    }
    return y.map((v, i) => [i / n * W, base - v * amp]);
}
function scnRidge(g, W, H, base, amp, rough, seed, top, bottom, rim) {
    const line = scnRidgeLine(W, base, amp, rough, seed);
    g.beginPath();
    g.moveTo(0, H);
    line.forEach(p => g.lineTo(p[0], p[1]));
    g.lineTo(W, H);
    g.closePath();
    g.fillStyle = scnGrad(g, 0, base - amp, 0, base + amp, [top, bottom]);
    g.fill();
    if (rim) {
        g.beginPath();
        line.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]));
        g.strokeStyle = rim;
        g.lineWidth = 2;
        g.stroke();
    }
    return line;
}

function scnPine(g, x, y, h, color, R) {
    const w = h * 0.2;
    g.fillStyle = color;
    g.fillRect(x - h * 0.014, y - h * 0.16, h * 0.028, h * 0.17);
    g.beginPath();
    g.moveTo(x, y - h);
    const tiers = 8;
    for (let i = 1; i <= tiers; i++) {
        const t = i / tiers, yy = y - h + t * h * 0.92, ww = w * t * (0.85 + R() * 0.3);
        g.lineTo(x + ww, yy + h * 0.018);
        g.lineTo(x + ww * 0.5, yy - h * 0.012);
    }
    for (let i = tiers; i >= 1; i--) {
        const t = i / tiers, yy = y - h + t * h * 0.92, ww = w * t * (0.85 + R() * 0.3);
        g.lineTo(x - ww * 0.5, yy - h * 0.012);
        g.lineTo(x - ww, yy + h * 0.018);
    }
    g.closePath();
    g.fill();
}

function scnPoly(g, pts) {
    g.beginPath();
    pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]));
    g.closePath();
}

// A rock mass: base tone, chiselled facets lit from the upper left, cracks.
function scnRock(g, pts, light, dark, seed, size) {
    const R = scnRng(seed), xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    g.save();
    scnPoly(g, pts);
    g.fillStyle = scnGrad(g, x0, y0, x1, y1, [light, dark]);
    g.fill();
    g.clip();
    const s = size || 46, n = Math.min(900, Math.ceil((x1 - x0) * (y1 - y0) / (s * s) * 2.2));
    for (let i = 0; i < n; i++) {
        const x = x0 + R() * (x1 - x0), y = y0 + R() * (y1 - y0), r = s * (0.4 + R() * 0.9), a0 = R() * 6.28;
        const lit = Math.cos(a0 + 2.3) > 0;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + Math.cos(a0) * r, y + Math.sin(a0) * r * 1.3);
        g.lineTo(x + Math.cos(a0 + 0.9 + R()) * r, y + Math.sin(a0 + 0.9 + R()) * r * 1.3);
        g.closePath();
        g.fillStyle = lit ? `rgba(190,205,235,${0.02 + R() * 0.07})` : `rgba(0,2,10,${0.05 + R() * 0.16})`;
        g.fill();
    }
    g.restore();
}

// Coursed masonry, kept inside its own box (clip to a shape first for more).
// tone: [r, g, b] of the middle stone.
function scnMasonry(g, x, y, w, h, rowH, tone, seed, gap) {
    const R = scnRng(seed), m = gap === undefined ? Math.max(1, rowH * 0.06) : gap;
    g.save();
    g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.fillStyle = `rgb(${tone.map(c => Math.round(c * 0.36)).join(',')})`;
    g.fillRect(x, y, w, h);
    for (let yy = y, row = 0; yy < y + h; yy += rowH, row++) {
        let xx = x - (row % 2 ? rowH * 0.9 : 0) - R() * rowH * 0.3;
        while (xx < x + w) {
            const bw = rowH * (1.3 + R() * 1.1), k = 0.74 + R() * 0.5, c = tone.map(v => Math.min(255, Math.round(v * k)));
            const bx = xx + m, by = yy + m, ww = bw - m * 2, hh = rowH - m * 2;
            g.fillStyle = scnGrad(g, bx, by, bx, by + hh, [`rgb(${c.join(',')})`, `rgb(${c.map(v => Math.round(v * 0.72)).join(',')})`]);
            g.fillRect(bx, by, ww, hh);
            g.fillStyle = 'rgba(255,245,225,0.13)';
            g.fillRect(bx, by, ww, Math.max(1, hh * 0.09));
            g.fillStyle = 'rgba(0,0,0,0.24)';
            g.fillRect(bx, by + hh * 0.89, ww, hh * 0.11);
            for (let k2 = 0; k2 < 3; k2++) { // chips and stains
                g.fillStyle = R() < 0.5 ? `rgba(0,0,0,${R() * 0.18})` : `rgba(255,240,215,${R() * 0.08})`;
                g.fillRect(bx + R() * ww * 0.8, by + R() * hh * 0.8, ww * 0.06 + R() * ww * 0.18, hh * 0.05 + R() * hh * 0.1);
            }
            xx += bw;
        }
    }
    g.restore();
}

// Boards standing side by side.
function scnPlanks(g, x, y, w, h, pw, tone, seed) {
    const R = scnRng(seed);
    for (let xx = x; xx < x + w; xx += pw) {
        const k = 0.78 + R() * 0.42, c = tone.map(v => Math.min(255, Math.round(v * k)));
        g.fillStyle = scnGrad(g, xx, 0, xx + pw, 0, [`rgb(${c.join(',')})`, `rgb(${c.map(v => Math.round(v * 0.7)).join(',')})`]);
        g.fillRect(xx, y, pw, h);
        g.fillStyle = 'rgba(0,0,0,0.5)';
        g.fillRect(xx, y, Math.max(1, pw * 0.07), h);
        g.strokeStyle = 'rgba(0,0,0,0.16)';
        g.lineWidth = Math.max(0.6, pw * 0.04);
        for (let i = 0; i < 2; i++) {
            const gx = xx + pw * (0.25 + R() * 0.6);
            g.beginPath();
            g.moveTo(gx, y);
            g.bezierCurveTo(gx + pw * 0.15, y + h * 0.3, gx - pw * 0.15, y + h * 0.6, gx, y + h);
            g.stroke();
        }
    }
}

// Overlapping roof tiles filling a shape.
function scnShingles(g, pts, rowH, tone, seed) {
    const R = scnRng(seed), xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    g.save();
    scnPoly(g, pts);
    g.fillStyle = `rgb(${tone.map(v => Math.round(v * 0.4)).join(',')})`;
    g.fill();
    g.clip();
    const tw = rowH * 1.15;
    for (let yy = y1, row = 0; yy > y0 - rowH; yy -= rowH * 0.78, row++) {
        for (let xx = x0 - (row % 2 ? tw / 2 : 0); xx < x1 + tw; xx += tw) {
            const lit = 1.22 - (xx - x0) / (x1 - x0 || 1) * 0.62, k = (0.8 + R() * 0.34) * lit, c = tone.map(v => Math.min(255, Math.round(v * k)));
            g.beginPath();
            g.moveTo(xx, yy - rowH);
            g.lineTo(xx + tw * 0.94, yy - rowH);
            g.lineTo(xx + tw * 0.94, yy - rowH * 0.24);
            g.quadraticCurveTo(xx + tw * 0.47, yy + rowH * 0.12, xx, yy - rowH * 0.24);
            g.closePath();
            g.fillStyle = scnGrad(g, 0, yy - rowH, 0, yy, [`rgb(${c.map(v => Math.round(v * 0.6)).join(',')})`, `rgb(${c.join(',')})`]);
            g.fill();
        }
    }
    g.restore();
    g.strokeStyle = 'rgba(8,8,14,0.85)';
    g.lineWidth = Math.max(1.5, rowH * 0.13);
    g.lineJoin = 'round';
    scnPoly(g, pts);
    g.stroke();
}

// A lit window with a wooden cross and the glow it throws.
function scnWindow(g, x, y, w, h, arched) {
    g.save();
    const shape = () => {
        g.beginPath();
        if (arched) { g.moveTo(x, y + h); g.lineTo(x, y + w / 2); g.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0); g.lineTo(x + w, y + h); g.closePath(); } else g.rect(x, y, w, h);
    };
    shape();
    const l = g.createRadialGradient(x + w / 2, y + h * 0.6, 0, x + w / 2, y + h * 0.6, h);
    l.addColorStop(0, '#fff0b8'); l.addColorStop(0.4, '#ffc058'); l.addColorStop(1, '#b4521c');
    g.fillStyle = l;
    g.fill();
    g.strokeStyle = '#1c120c';
    g.lineWidth = Math.max(1.5, w * 0.13);
    g.stroke();
    g.lineWidth = Math.max(1, w * 0.07);
    g.beginPath();
    g.moveTo(x + w / 2, y); g.lineTo(x + w / 2, y + h);
    g.moveTo(x, y + h * 0.5); g.lineTo(x + w, y + h * 0.5);
    g.stroke();
    g.restore();
    scnGlow(g, x + w / 2, y + h / 2, Math.max(w, h) * 1.9, '255,170,80', 0.34);
}

// An open archway; returns nothing. inner: fill for the opening.
function scnArchPath(g, cx, base, w, h) {
    g.beginPath();
    g.moveTo(cx - w / 2, base);
    g.lineTo(cx - w / 2, base - h + w / 2);
    g.arc(cx, base - h + w / 2, w / 2, Math.PI, 0);
    g.lineTo(cx + w / 2, base);
    g.closePath();
}
// Wedge stones around an arch.
function scnVoussoirs(g, cx, base, w, h, thick, tone, seed) {
    const R = scnRng(seed), r = w / 2, cy = base - h + r, n = 13;
    const block = (pts, k) => {
        const c = tone.map(v => Math.min(255, Math.round(v * k)));
        scnPoly(g, pts);
        g.fillStyle = `rgb(${c.join(',')})`;
        g.fill();
        g.strokeStyle = 'rgba(5,5,10,0.75)';
        g.lineWidth = Math.max(1.2, thick * 0.07);
        g.stroke();
        g.beginPath();
        g.moveTo(pts[0][0], pts[0][1]); g.lineTo(pts[1][0], pts[1][1]);
        g.strokeStyle = 'rgba(255,235,200,0.2)';
        g.stroke();
    };
    for (let i = 0; i < n; i++) {
        const a0 = Math.PI + i / n * Math.PI, a1 = Math.PI + (i + 1) / n * Math.PI, key = i === (n - 1) / 2, o = r + thick * (key ? 1.3 : 1);
        block([[cx + Math.cos(a0) * o, cy + Math.sin(a0) * o], [cx + Math.cos(a1) * o, cy + Math.sin(a1) * o],
            [cx + Math.cos(a1) * r, cy + Math.sin(a1) * r], [cx + Math.cos(a0) * r, cy + Math.sin(a0) * r]], (key ? 1.3 : 0.85) + R() * 0.28);
    }
    const rows = Math.max(2, Math.round((h - r) / (thick * 0.95))), rh = (h - r) / rows;
    [-1, 1].forEach(s => {
        for (let i = 0; i < rows; i++) {
            const xa = cx + s * r, xb = cx + s * (r + thick * (i % 2 ? 1.12 : 0.94)), ya = cy + i * rh;
            block([[xa, ya], [xb, ya], [xb, ya + rh], [xa, ya + rh]], 0.8 + R() * 0.34);
        }
    });
}

// A flame with its glow; s = its height.
function scnFlame(g, x, y, s, rgb) {
    scnGlow(g, x, y - s * 0.4, s * 5.5, rgb || '255,140,50', 0.5);
    [[1, '#e2551c'], [0.74, '#ff9a34'], [0.44, '#ffe9a0']].forEach(([k, c]) => {
        const h = s * k, w = s * 0.34 * k;
        g.beginPath();
        g.moveTo(x, y - h);
        g.bezierCurveTo(x + w * 0.3, y - h * 0.65, x + w * 1.5, y - h * 0.4, x + w * 0.7, y);
        g.quadraticCurveTo(x, y + h * 0.12, x - w * 0.7, y);
        g.bezierCurveTo(x - w * 1.4, y - h * 0.35, x - w * 0.15, y - h * 0.6, x, y - h);
        g.fillStyle = c;
        g.fill();
    });
}
function scnTorch(g, x, y, s) {
    g.fillStyle = scnGrad(g, x - s * 0.1, 0, x + s * 0.1, 0, ['#6a4526', '#22140b']);
    scnPoly(g, [[x - s * 0.12, y], [x + s * 0.12, y], [x + s * 0.05, y + s * 1.15], [x - s * 0.05, y + s * 1.15]]);
    g.fill();
    g.fillStyle = '#33323a';
    g.fillRect(x - s * 0.18, y - s * 0.02, s * 0.36, s * 0.17);
    scnFlame(g, x, y, s);
}
function scnBrazier(g, x, y, s) { // y = the ground
    g.strokeStyle = '#15141b';
    g.lineWidth = s * 0.07;
    g.beginPath();
    g.moveTo(x - s * 0.34, y); g.lineTo(x, y - s * 0.7); g.lineTo(x + s * 0.34, y);
    g.moveTo(x, y - s * 0.7); g.lineTo(x, y);
    g.stroke();
    scnFlame(g, x, y - s * 0.86, s * 0.85);
    g.beginPath();
    g.moveTo(x - s * 0.46, y - s * 0.95);
    g.lineTo(x + s * 0.46, y - s * 0.95);
    g.quadraticCurveTo(x + s * 0.32, y - s * 0.58, x, y - s * 0.56);
    g.quadraticCurveTo(x - s * 0.32, y - s * 0.58, x - s * 0.46, y - s * 0.95);
    g.fillStyle = scnGrad(g, x - s * 0.46, 0, x + s * 0.46, 0, ['#6b5844', '#2a2226', '#141218']);
    g.fill();
    scnGlow(g, x, y, s * 2.6, '255,130,50', 0.28, 0.25);
}

function scnBanner(g, x, y, w, h, color, trim) {
    scnPoly(g, [[x, y], [x + w, y], [x + w, y + h], [x + w / 2, y + h - w * 0.4], [x, y + h]]);
    g.fillStyle = scnGrad(g, x, 0, x + w, 0, [color, '#14101a']);
    g.fill();
    g.strokeStyle = trim || '#a8843c';
    g.lineWidth = Math.max(1, w * 0.07);
    g.stroke();
    g.beginPath(); // a plain diamond crest
    g.moveTo(x + w / 2, y + h * 0.22); g.lineTo(x + w * 0.76, y + h * 0.42); g.lineTo(x + w / 2, y + h * 0.62); g.lineTo(x + w * 0.24, y + h * 0.42);
    g.closePath();
    g.fillStyle = trim || '#a8843c';
    g.fill();
}

// Flagstones running to a vanishing point, from y0 (far) to y1 (near).
function scnFloor(g, W, y0, y1, vx, tone, seed) {
    const R = scnRng(seed), rows = 8, vy = y0 - (y1 - y0) * 0.9;
    g.fillStyle = `rgb(${tone.map(v => Math.round(v * 0.3)).join(',')})`;
    g.fillRect(0, y0, W, y1 - y0);
    const yAt = t => y0 + (y1 - y0) * Math.pow(t, 1.7), xAt = (u, y) => vx + (u - vx) * (y - vy) / (y1 - vy);
    const span = W * 2.4, cell = 150;
    for (let r = 0; r < rows; r++) {
        const a = yAt(r / rows), b = yAt((r + 1) / rows), off = (r % 2) * cell * 0.5;
        for (let u = vx - span / 2 - off; u < vx + span / 2; u += cell) {
            const k = (0.62 + R() * 0.5) * (0.68 + r / rows * 0.4), c = tone.map(v => Math.min(255, Math.round(v * k))), e = 3;
            const p = [[xAt(u + e, a), a + 1], [xAt(u + cell - e, a), a + 1], [xAt(u + cell - e, b), b - 1], [xAt(u + e, b), b - 1]];
            if (p[1][0] < 0 && p[2][0] < 0 || p[0][0] > W && p[3][0] > W) continue;
            scnPoly(g, p);
            g.fillStyle = `rgb(${c.join(',')})`;
            g.fill();
            g.beginPath();
            g.moveTo(p[0][0], p[0][1]); g.lineTo(p[1][0], p[1][1]);
            g.strokeStyle = 'rgba(255,240,215,0.1)';
            g.lineWidth = 1.2;
            g.stroke();
        }
    }
}

// The last coat over a whole scene: canvas-like strokes and a vignette.
function scnFinish(g, W, H, seed, vignette) {
    const R = scnRng(seed);
    g.save();
    g.lineCap = 'round';
    for (let i = 0, n = Math.round(W * H / 1900); i < n; i++) {
        const x = R() * W, y = R() * H, l = 6 + R() * 22, a = -0.35 + R() * 0.3;
        g.strokeStyle = R() < 0.5 ? `rgba(255,236,205,${R() * 0.03})` : `rgba(0,4,16,${R() * 0.055})`;
        g.lineWidth = 1 + R() * 2.6;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
        g.stroke();
    }
    const v = vignette === undefined ? 0.6 : vignette, l = g.createRadialGradient(W / 2, H * 0.48, Math.min(W, H) * 0.3, W / 2, H * 0.5, Math.hypot(W, H) * 0.58);
    l.addColorStop(0, 'rgba(3,5,12,0)');
    l.addColorStop(1, `rgba(3,5,12,${v})`);
    g.fillStyle = l;
    g.fillRect(0, 0, W, H);
    g.restore();
}

function scnSky(g, W, H, stops, seed, starsTo, n) {
    const R = scnRng(seed);
    g.fillStyle = scnGrad(g, 0, 0, 0, H, stops);
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < n; i++) {
        const y = Math.pow(R(), 1.5) * starsTo, r = 0.5 + R() * R() * 1.8;
        g.fillStyle = `rgba(225,236,255,${0.2 + R() * 0.65})`;
        g.beginPath();
        g.arc(R() * W, y, r, 0, 6.29);
        g.fill();
    }
}
function scnMoon(g, x, y, r) {
    scnGlow(g, x, y, r * 7, '140,180,255', 0.34);
    scnGlow(g, x, y, r * 2.6, '225,235,255', 0.5);
    const l = g.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
    l.addColorStop(0, '#fffdf0'); l.addColorStop(0.7, '#e9e6d2'); l.addColorStop(1, '#b3b8c4');
    g.fillStyle = l;
    g.beginPath(); g.arc(x, y, r, 0, 6.29); g.fill();
    g.fillStyle = 'rgba(140,146,164,0.28)';
    [[0.25, -0.2, 0.22], [-0.3, 0.25, 0.28], [0.2, 0.42, 0.14], [-0.15, -0.45, 0.12]].forEach(c => { g.beginPath(); g.arc(x + c[0] * r, y + c[1] * r, c[2] * r, 0, 6.29); g.fill(); });
}

// --- the title / main menu ------------------------------------------------------------------
// A dungeon gate cut into a cliff, its fire the only warm light for miles.
// Wide screens keep the gate left of center (the menu panel sits on the
// right); tall ones put it in the upper half (the panel sits below).
function scnTitle(g, W, H) {
    const wide = W > H, cx = wide ? W * 0.34 : W * 0.5, gy = wide ? 700 : 400, s = wide ? 1 : Math.min(0.7, W / 600), R = scnRng(11);
    scnSky(g, W, H, [[0, '#070b1c'], [0.3, '#14224a'], [0.55, '#34456f'], [0.72, '#7a5a68'], [0.85, '#a5623f'], [1, '#2a1a1c']], 3, gy * 0.8, Math.round(W / 6));
    scnMoon(g, wide ? W * 0.74 : W * 0.8, wide ? 170 : 110, wide ? 54 : 38);
    scnFog(g, W, gy * 0.38, 120, '150,175,225', 0.12, 8);
    scnRidge(g, W, H, gy - 220 * s, 300 * s, 0.56, 21, '#4b5d8c', '#6f5f78', 'rgba(190,210,255,0.22)');
    scnFog(g, W, gy - 190 * s, 80, '170,160,190', 0.2, 12);
    scnRidge(g, W, H, gy - 110 * s, 250 * s, 0.55, 34, '#2c3a62', '#47425e', 'rgba(160,185,240,0.16)');
    scnFog(g, W, gy - 90 * s, 70, '150,130,150', 0.22, 15);
    // a far forest line
    for (let x = -10; x < W; x += 9 + R() * 13) scnPine(g, x, gy - 8 + R() * 16, (48 + R() * 60) * s, '#141c36', R);

    // the cliff the gate is cut into
    const c = (dx, y) => [cx + dx * s, gy + y * s];
    scnRock(g, [c(-470, 40), c(-440, -120), c(-372, -205), c(-345, -330), c(-262, -402), c(-205, -520), c(-118, -560), c(-40, -640), c(48, -612), c(112, -548), c(196, -520), c(236, -410), c(318, -352), c(340, -224), c(420, -140), c(470, 40)],
        '#46527c', '#12152a', 5, 52 * s);
    // moonlit edge
    g.beginPath();
    [c(-40, -640), c(48, -612), c(112, -548), c(196, -520), c(236, -410), c(318, -352), c(340, -224), c(420, -140)].forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]));
    g.strokeStyle = 'rgba(175,200,255,0.4)';
    g.lineWidth = 3.5 * s;
    g.lineJoin = 'round';
    g.stroke();

    // the carved front: pillars, lintel, gate
    const gw = 210 * s, gh = 330 * s, base = gy;
    g.save();
    scnPoly(g, [c(-232, 0), c(-218, -392), c(-150, -456), c(150, -456), c(218, -392), c(232, 0)]);
    g.clip();
    scnMasonry(g, cx - 240 * s, base - 460 * s, 480 * s, 470 * s, 34 * s, [84, 88, 116], 9);
    g.restore();
    scnArchPath(g, cx, base, gw, gh);
    g.fillStyle = '#090407';
    g.fill();
    g.save();
    scnArchPath(g, cx, base, gw, gh);
    g.clip();
    const deep = g.createRadialGradient(cx, base - 70 * s, 0, cx, base - 90 * s, gh * 0.95);
    deep.addColorStop(0, '#fff0b0'); deep.addColorStop(0.14, '#ffb648'); deep.addColorStop(0.42, '#c5471a'); deep.addColorStop(0.8, '#43120f'); deep.addColorStop(1, '#130609');
    g.fillStyle = deep;
    g.fillRect(cx - gw, base - gh, gw * 2, gh);
    // receding inner arches, then the raised portcullis
    [0.8, 0.6].forEach((k, i) => { scnArchPath(g, cx, base, gw * k, gh * (k + 0.06)); g.strokeStyle = `rgba(36,10,8,${0.6 - i * 0.18})`; g.lineWidth = 12 * s * k; g.stroke(); });
    g.fillStyle = '#0c090d';
    for (let i = -3; i <= 3; i++) scnPoly(g, [[cx + i * 30 * s - 5 * s, base - gh], [cx + i * 30 * s + 5 * s, base - gh], [cx + i * 30 * s + 5 * s, base - gh * 0.66], [cx + i * 30 * s, base - gh * 0.6], [cx + i * 30 * s - 5 * s, base - gh * 0.66]]), g.fill();
    g.fillRect(cx - gw, base - gh * 0.79, gw * 2, 9 * s);
    g.restore();
    scnVoussoirs(g, cx, base, gw, gh, 36 * s, [126, 120, 130], 17);
    [-1, 1].forEach(k => {
        const px = cx + k * 192 * s - 29 * s;
        scnMasonry(g, px, base - 392 * s, 58 * s, 392 * s, 49 * s, [112, 112, 132], 40 + k, 2 * s);
        g.fillStyle = scnGrad(g, px, 0, px + 58 * s, 0, ['rgba(255,170,90,0.12)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.5)']);
        g.fillRect(px, base - 392 * s, 58 * s, 392 * s);
        g.fillStyle = '#6f6d84';
        g.fillRect(px - 11 * s, base - 414 * s, 80 * s, 24 * s);
        g.fillStyle = '#30303f';
        g.fillRect(px - 11 * s, base - 396 * s, 80 * s, 6 * s);
        g.fillRect(px - 9 * s, base - 22 * s, 76 * s, 22 * s);
        scnBanner(g, px + 9 * s, base - 362 * s, 40 * s, 150 * s, k < 0 ? '#8e2626' : '#8e2626');
    });
    // five runes over the arch, one per kind of tile
    ['#e6edf5', '#ff5c8a', '#ffe24a', '#4f9dff', '#ff4a3a'].forEach((col, i) => {
        const x = cx + (i - 2) * 58 * s, y = base - 424 * s;
        g.save();
        g.shadowColor = col; g.shadowBlur = 18 * s;
        g.strokeStyle = col; g.lineWidth = 3.4 * s;
        scnPoly(g, [[x, y - 15 * s], [x + 12 * s, y], [x, y + 15 * s], [x - 12 * s, y]]);
        g.stroke();
        g.beginPath(); g.moveTo(x, y - 6 * s); g.lineTo(x, y + 6 * s); g.stroke();
        g.restore();
    });

    // ground, stairs and the light spilling down them
    const ground = scnRidgeLine(W, gy + 8, 16, 0.6, 77);
    g.beginPath(); g.moveTo(0, H); ground.forEach(p => g.lineTo(p[0], p[1])); g.lineTo(W, H); g.closePath();
    g.fillStyle = scnGrad(g, 0, gy, 0, H, ['#2b2a3c', '#14131f', '#08080f']);
    g.fill();
    for (let i = 0; i < 9; i++) {
        const t0 = i / 9, y = gy + Math.pow(t0, 1.25) * (H - gy), y2 = gy + Math.pow((i + 1) / 9, 1.25) * (H - gy), w = gw * (0.62 + t0 * 1.35), w2 = gw * (0.62 + (i + 1) / 9 * 1.35), mid = y + (y2 - y) * 0.6;
        scnPoly(g, [[cx - w, y], [cx + w, y], [cx + w2, mid], [cx - w2, mid]]);
        g.fillStyle = scnGrad(g, cx - w, 0, cx + w, 0, ['#2f2d3f', '#8a5f48', '#c98a52', '#8a5f48', '#2f2d3f']);
        g.fill();
        g.fillStyle = scnGrad(g, cx - w, 0, cx + w, 0, ['#12111b', '#39231f', '#12111b']);
        g.fillRect(cx - w2, mid, w2 * 2, y2 - mid + 1);
        g.fillStyle = 'rgba(0,0,0,0.3)';
        for (let k = -3; k <= 3; k++) g.fillRect(cx + k * w * 0.29 + (i % 2) * w * 0.12, y, 1.6, mid - y);
    }
    g.fillStyle = scnGrad(g, 0, gy, 0, H, ['rgba(6,6,14,0)', 'rgba(6,6,14,0.62)']);
    g.fillRect(0, gy, W, H - gy);
    scnGlow(g, cx, base - 60 * s, 430 * s, '255,130,50', 0.5);
    scnGlow(g, cx, gy + 60 * s, 520 * s, '255,120,50', 0.34, 0.3);
    [-1, 1].forEach(k => scnBrazier(g, cx + k * 290 * s, gy + 26 * s, 74 * s));
    scnFog(g, W, gy + 40 * s, 60, '170,130,120', 0.13, 31);

    // near pines frame the view
    const frame = wide ? [[-20, 560], [66, 470], [150, 330], [W - 10, 640], [W - 110, 500], [W - 205, 370], [W - 290, 270]] : [[-8, 430], [48, 300], [W + 6, 450], [W - 52, 310]];
    frame.forEach(([x, h], i) => scnPine(g, x, wide ? H - 40 + (i % 3) * 18 : gy + 150 + (i % 2) * 30, h, i % 2 ? '#0a0e1e' : '#070a16', R));
    if (!wide) { g.fillStyle = scnGrad(g, 0, gy + 100, 0, H, ['rgba(7,8,16,0)', 'rgba(7,8,16,0.9)']); g.fillRect(0, gy + 100, W, H); }
    scnFinish(g, W, H, 5, 0.55);
}

// --- arena backdrops -------------------------------------------------------------------------
// The horizon sits at 62%: fighters stand on the lower band, the top strip
// (names and HP bars) is kept dark.
function scnArenaShade(g, W, H, seed) {
    g.fillStyle = scnGrad(g, 0, 0, 0, H, [[0, 'rgba(4,6,12,0.8)'], [0.2, 'rgba(4,6,12,0.38)'], [0.36, 'rgba(4,6,12,0)'], [0.85, 'rgba(4,6,12,0)'], [1, 'rgba(4,6,12,0.5)']]);
    g.fillRect(0, 0, W, H);
    scnFinish(g, W, H, seed, 0.5);
}

function scnCrypt(g, W, H) { // a vaulted hall, torches on its pillars
    const hz = H * 0.66, n = Math.max(2, Math.round(W / 520)), bay = W / n;
    scnMasonry(g, 0, 0, W, hz, 50, [74, 88, 112], 4);
    for (let i = 0; i < n; i++) {
        const cx = bay * (i + 0.5), aw = bay * 0.56, ah = hz * 0.8;
        scnArchPath(g, cx, hz, aw, ah);
        g.fillStyle = scnGrad(g, 0, hz - ah, 0, hz, ['#070b16', '#16243c', '#2c4663']);
        g.fill();
        g.save(); // a second, smaller hall seen through the arch
        scnArchPath(g, cx, hz, aw, ah);
        g.clip();
        [0.72, 0.46].forEach((k, j) => { scnArchPath(g, cx, hz, aw * k, ah * (k + 0.08)); g.fillStyle = j ? '#4a6c8c' : '#1a2b45'; g.fill(); g.strokeStyle = 'rgba(8,12,22,0.8)'; g.lineWidth = 9; g.stroke(); });
        scnGlow(g, cx, hz - 60, aw * 0.62, '120,185,235', 0.5);
        g.restore();
        scnVoussoirs(g, cx, hz, aw, ah, 34, [104, 116, 138], 60 + i);
    }
    for (let i = 0; i <= n; i++) {
        const x = bay * i, pw = 84;
        scnMasonry(g, x - pw / 2, 0, pw, hz, 70, [112, 122, 142], 80 + i, 3);
        g.fillStyle = scnGrad(g, x - pw / 2, 0, x + pw / 2, 0, ['rgba(0,0,0,0.15)', 'rgba(255,190,120,0.12)', 'rgba(0,0,0,0.6)']);
        g.fillRect(x - pw / 2, 0, pw, hz);
        g.fillStyle = '#3c4658';
        g.fillRect(x - pw / 2 - 12, hz - 34, pw + 24, 34);
    }
    scnFloor(g, W, hz, H, W / 2, [92, 102, 124], 6);
    for (let i = 0; i <= n; i++) {
        const x = i === 0 ? 78 : i === n ? W - 78 : bay * i;
        scnTorch(g, x, H * 0.42, 62);
        scnGlow(g, x, H * 0.4, 330, '255,150,60', 0.4);
        scnGlow(g, x, hz + 60, 340, '255,140,60', 0.26, 0.28);
    }
    scnFog(g, W, hz + 10, 50, '120,160,205', 0.14, 14);
    scnArenaShade(g, W, H, 61);
}

function scnMoss(g, W, H) { // a temple the forest took back
    const hz = H * 0.64, R = scnRng(19);
    g.fillStyle = scnGrad(g, 0, 0, 0, hz, ['#123229', '#3d7a55', '#a8c976']);
    g.fillRect(0, 0, W, hz);
    scnGlow(g, W * 0.56, hz * 0.62, 620, '225,255,160', 0.55);
    for (let layer = 0; layer < 3; layer++) { // trunks, far to near
        const col = ['#4f8560', '#2a5a45', '#12302a'][layer];
        for (let x = R() * 60; x < W; x += 110 + R() * 130 - layer * 10) {
            const w = 12 + layer * 13 + R() * 10, lean = (R() - 0.5) * 60;
            g.fillStyle = col;
            scnPoly(g, [[x + lean, 0], [x + lean + w * 0.75, 0], [x + w, hz], [x + w * 1.8, hz + 14], [x - w * 0.8, hz + 14], [x, hz]]);
            g.fill();
        }
        scnFog(g, W, hz - 40, 130, '180,225,150', 0.12, 40 + layer);
    }
    // broken columns and a fallen lintel
    [[0.07, 0.74], [0.25, 0.4], [0.74, 0.52], [0.94, 0.8]].forEach(([fx, fh], i) => {
        const x = W * fx, w = 70, top = hz - hz * fh;
        g.save();
        scnPoly(g, [[x - w / 2, hz + 6], [x - w / 2, top + 22], [x - w / 5, top], [x + w / 8, top + 30], [x + w / 2, top + 8], [x + w / 2, hz + 6]]);
        g.clip();
        scnMasonry(g, x - w / 2, top, w, hz - top + 8, 78, [134, 146, 118], 20 + i, 2);
        g.fillStyle = scnGrad(g, x - w / 2, 0, x + w / 2, 0, ['rgba(235,255,190,0.2)', 'rgba(0,0,0,0)', 'rgba(5,25,18,0.66)']);
        g.fillRect(x - w, top, w * 2, hz);
        g.restore();
        for (let k = 0; k < 26; k++) { // moss cushions and hanging vines
            g.fillStyle = `rgba(${70 + R() * 50},${130 + R() * 60},${50 + R() * 30},0.8)`;
            g.beginPath(); g.ellipse(x + (R() - 0.5) * w * 1.1, top + 18 + R() * R() * hz * fh, 5 + R() * 13, 4 + R() * 6, 0, 0, 6.29); g.fill();
        }
    });
    g.lineCap = 'round';
    for (let i = 0; i < W / 42; i++) { // vines from above
        const x = R() * W, l = 60 + R() * hz * 0.4;
        g.strokeStyle = `rgba(20,${58 + R() * 40},42,0.9)`;
        g.lineWidth = 2 + R() * 3;
        g.beginPath(); g.moveTo(x, 0); g.quadraticCurveTo(x + (R() - 0.5) * 60, l / 2, x + (R() - 0.5) * 34, l); g.stroke();
    }
    g.save(); // shafts of light
    g.globalCompositeOperation = 'screen';
    [0.4, 0.52, 0.66].forEach((fx, i) => { scnPoly(g, [[W * fx, 0], [W * fx + 60 + i * 14, 0], [W * fx - 110 + i * 30, H * 0.9], [W * fx - 270 + i * 30, H * 0.9]]); g.fillStyle = scnGrad(g, 0, 0, 0, H * 0.9, ['rgba(235,255,170,0.3)', 'rgba(200,255,150,0)']); g.fill(); });
    g.restore();
    scnFloor(g, W, hz, H, W / 2, [98, 116, 84], 16);
    for (let i = 0; i < W / 9; i++) { // grass between the stones
        const x = R() * W, y = hz + Math.pow(R(), 0.8) * (H - hz), s = 7 + (y - hz) / (H - hz) * 22;
        g.strokeStyle = `rgba(${40 + R() * 50},${96 + R() * 70},44,0.85)`;
        g.lineWidth = 1.5 + s * 0.06;
        for (let k = -1; k <= 1; k++) { g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + k * s * 0.2, y - s * 0.6, x + k * s * 0.5, y - s); g.stroke(); }
    }
    scnFog(g, W, hz + 10, 50, '190,230,150', 0.15, 51);
    scnArenaShade(g, W, H, 62);
}

function scnEmber(g, W, H) { // a cavern over a river of fire
    const hz = H * 0.64, R = scnRng(29);
    g.fillStyle = scnGrad(g, 0, 0, 0, hz, ['#14070b', '#4c1612', '#b5411a']);
    g.fillRect(0, 0, W, hz);
    scnGlow(g, W * 0.5, hz, W * 0.5 + 200, '255,120,40', 0.6, 0.6);
    scnRidge(g, W, H, hz - 110, 250, 0.6, 71, '#5e2219', '#8a3018', 'rgba(255,150,70,0.4)');
    scnRidge(g, W, H, hz - 40, 190, 0.62, 72, '#2c1014', '#4e1b15', 'rgba(255,120,50,0.45)');
    for (let x = -20; x < W; x += 54 + R() * 70) { // stalactites
        const l = 70 + R() * R() * 300, w = 24 + R() * 40;
        scnRock(g, [[x, -4], [x + w, -4], [x + w * 0.62, l * 0.6], [x + w * 0.5, l], [x + w * 0.3, l * 0.5]], '#4a2327', '#16090d', Math.round(x) + 99, 18);
    }
    // the lava fall and its pool
    const lx = W * 0.5, lw = 64;
    const fall = [[lx - lw * 0.45, 0], [lx + lw * 0.45, 0], [lx + lw * 0.6, hz], [lx - lw * 0.6, hz]];
    scnPoly(g, fall);
    g.fillStyle = scnGrad(g, lx - lw * 0.6, 0, lx + lw * 0.6, 0, ['#b02a0c', '#ff8a24', '#fff0a0', '#ff9a2c', '#b02a0c']);
    g.fill();
    g.save(); scnPoly(g, fall); g.clip();
    for (let i = 0; i < 26; i++) { g.strokeStyle = R() < 0.5 ? 'rgba(255,250,190,0.5)' : 'rgba(150,30,8,0.5)'; g.lineWidth = 2 + R() * 4; const x = lx + (R() - 0.5) * lw, y = R() * hz; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (R() - 0.5) * 8, y + 60 + R() * 90); g.stroke(); }
    g.restore();
    scnGlow(g, lx, hz * 0.6, 380, '255,140,50', 0.5);
    scnFloor(g, W, hz, H, W / 2, [112, 72, 64], 26);
    for (let i = 0; i < 12; i++) { // glowing cracks
        let x = R() * W, y = hz + 14 + R() * (H - hz) * 0.8;
        const pts = [[x, y]];
        for (let k = 0; k < 6; k++) { x += (R() - 0.35) * 64; y += (R() - 0.4) * 17; pts.push([x, y]); }
        [['rgba(255,90,20,0.3)', 11], ['rgba(255,130,40,0.75)', 4.5], ['#ffe08a', 1.6]].forEach(([c, w]) => { g.beginPath(); pts.forEach((p, j) => j ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.strokeStyle = c; g.lineWidth = w; g.lineJoin = 'round'; g.stroke(); });
    }
    [0, 1].forEach(k => { // black rock at both edges
        const e = k ? W : 0, d = k ? -1 : 1;
        scnRock(g, [[e, hz + 60], [e, 130], [e + d * 66, 210], [e + d * 92, 350], [e + d * 152, 430], [e + d * 168, hz + 50]], '#48262a', '#12070b', 90 + k, 34);
    });
    for (let i = 0; i < W / 14; i++) { g.fillStyle = `rgba(255,${150 + R() * 90},${60 + R() * 60},${0.3 + R() * 0.6})`; g.beginPath(); g.arc(R() * W, H * 0.2 + R() * H * 0.6, 0.8 + R() * 2.2, 0, 6.29); g.fill(); }
    scnFog(g, W, hz, 70, '255,130,70', 0.16, 63);
    scnArenaShade(g, W, H, 63);
}

function scnAbyss(g, W, H) { // a shattered terrace around a rift in the dark
    const hz = H * 0.66, R = scnRng(39), cx = W / 2, cy = hz * 0.54;
    scnSky(g, W, H, ['#070415', '#1d1046', '#4b2380', '#2a1650'], 9, hz, Math.round(W / 5));
    scnFog(g, W, hz * 0.5, 330, '150,80,235', 0.22, 70);
    scnFog(g, W, hz * 0.34, 220, '70,130,240', 0.16, 71);
    scnGlow(g, cx, cy, 480, '180,90,255', 0.75);
    g.save(); // the rift
    g.translate(cx, cy);
    const rift = k => { g.beginPath(); g.moveTo(0, -250 * k); g.bezierCurveTo(52 * k, -120 * k, 12 * k, -50 * k, 58 * k, 12 * k); g.bezierCurveTo(22 * k, 70 * k, 34 * k, 140 * k, 0, 250 * k); g.bezierCurveTo(-46 * k, 130 * k, -12 * k, 60 * k, -52 * k, -16 * k); g.bezierCurveTo(-16 * k, -80 * k, -40 * k, -150 * k, 0, -250 * k); };
    g.shadowColor = '#c07bff'; g.shadowBlur = 40;
    [[1, '#7a2fe0'], [0.82, '#c78bff'], [0.58, '#f6ecff']].forEach(([k, c]) => { rift(k); g.fillStyle = c; g.fill(); });
    g.restore();
    for (let i = 0; i < 12 + W / 130; i++) { // floating rocks
        const x = R() * W, y = 70 + R() * (hz - 190), s = 14 + R() * 46;
        if (Math.abs(x - cx) < 110) continue;
        scnRock(g, [[x - s, y], [x - s * 0.5, y - s * 0.45], [x + s * 0.5, y - s * 0.4], [x + s, y - s * 0.05], [x + s * 0.35, y + s * 0.8], [x - s * 0.1, y + s * 1.25], [x - s * 0.5, y + s * 0.6]], '#6f58a6', '#150d2e', i * 7 + 3, 16);
    }
    scnRidge(g, W, H, hz - 10, 90, 0.64, 75, '#2d1d58', '#1a1038', 'rgba(200,150,255,0.45)');
    scnFloor(g, W, hz, H, cx, [94, 80, 138], 36);
    [[0.05, 1.25], [0.13, 0.7], [0.2, 0.46], [0.82, 0.5], [0.88, 0.8], [0.955, 1.3]].forEach(([fx, k]) => { // crystals
        const x = W * fx, y = hz + 34, h = 180 * k, w = 34 * k + 8;
        scnGlow(g, x, y - h * 0.4, h * 1.1, '170,110,255', 0.5);
        [[-0.75, 0.6, -0.3], [0.8, 0.5, 0.3], [0, 1, 0]].forEach(([dx, hh, lean]) => {
            const bx = x + dx * w, tx = bx + lean * w * 2, ty = y - h * hh, ww = w * (0.4 + hh * 0.3);
            scnPoly(g, [[bx - ww / 2, y], [tx - ww / 2, ty + h * 0.16], [tx, ty], [tx, y]]); g.fillStyle = scnGrad(g, 0, ty, 0, y, ['#f1e2ff', '#a561f2', '#48209a']); g.fill();
            scnPoly(g, [[tx, ty], [tx + ww / 2, ty + h * 0.16], [bx + ww / 2, y], [tx, y]]); g.fillStyle = scnGrad(g, 0, ty, 0, y, ['#c48dff', '#6a2fc0', '#260f5c']); g.fill();
        });
    });
    scnGlow(g, cx, hz + 60, 520, '180,100,255', 0.36, 0.28);
    scnFog(g, W, hz + 8, 50, '180,130,255', 0.18, 79);
    scnArenaShade(g, W, H, 64);
}

// --- the town --------------------------------------------------------------------------------
// Where everything stands in a design box: tall for phones and narrow
// windows, wide for desktops. x = center, y = the ground line, s = scale.
// scnTownLayout stretches it to the real shape; town.js reads the same
// result for its tap areas and signs, so they always sit on the painting.
const SCN_TOWN = {
    tall: { w: 800, h: 1240, hero: [400, 792, 280], b: {
        tower: [128, 452, 1], auction: [398, 478, 1], arena: [668, 462, 1],
        smithy: [146, 748, 1], tavern: [644, 748, 1],
        post: [278, 1008, 0.84], clan: [500, 1012, 0.84], store: [116, 1136, 0.88], gate: [676, 1146, 1] } },
    wide: { w: 1800, h: 900, hero: [890, 816, 330], b: {
        tower: [164, 520, 1.18], auction: [520, 506, 1.12], arena: [1210, 506, 1.12], gate: [1600, 552, 1.28],
        post: [866, 480, 0.98], clan: [1530, 818, 1], smithy: [208, 806, 1.12], store: [566, 806, 1.02], tavern: [1214, 806, 1.02] } },
};
const SCN_TOWN_RATIO = { tall: [0.46, 1], wide: [1.1, 2.9] }; // width / height each shape can take
function scnTownLayout(shape, ratio) {
    const L = SCN_TOWN[shape], [lo, hi] = SCN_TOWN_RATIO[shape], r = Math.max(lo, Math.min(hi, ratio));
    // only ever stretched, never squeezed (buildings keep their size)
    const higher = r < L.w / L.h;
    const w = higher ? L.w : L.h * r, h = higher ? L.w / r : L.h, kx = w / L.w, ky = h / L.h;
    const b = {};
    Object.keys(L.b).forEach(id => { b[id] = [L.b[id][0] * kx, L.b[id][1] * ky, L.b[id][2]]; });
    return { shape, ratio: r, w, h, hero: [L.hero[0] * kx, L.hero[1] * ky, L.hero[2]], b };
}
// each building's drawn size at scale 1 (tap areas, shadows)
const SCN_TOWN_SIZE = {
    tower: [150, 330], auction: [260, 250], arena: [250, 210], smithy: [250, 220], tavern: [256, 226],
    store: [226, 186], post: [120, 226], clan: [172, 204], gate: [236, 236],
};

// Every building is painted around (0, 0) = the middle of its ground line.
function scnOutline(g, pts, w) { scnPoly(g, pts); g.strokeStyle = 'rgba(8,8,14,0.9)'; g.lineWidth = w || 3; g.lineJoin = 'round'; g.stroke(); }
function scnStoneBox(g, x, y, w, h, row, tone, seed) {
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    scnMasonry(g, x, y, w, h, row, tone, seed);
    g.fillStyle = scnGrad(g, x, 0, x + w, 0, ['rgba(255,225,180,0.1)', 'rgba(0,0,0,0)', 'rgba(4,6,20,0.46)']);
    g.fillRect(x, y, w, h);
    g.restore();
    scnOutline(g, [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
}
function scnPlaster(g, x, y, w, h, seed) { // half-timbered wall
    const R = scnRng(seed);
    g.fillStyle = scnGrad(g, x, y, x + w, y + h, ['#cdb78e', '#9c8360', '#665239']);
    g.fillRect(x, y, w, h);
    for (let i = 0; i < 70; i++) { g.fillStyle = R() < 0.5 ? `rgba(60,40,20,${R() * 0.13})` : `rgba(255,240,205,${R() * 0.13})`; g.fillRect(x + R() * w * 0.94, y + R() * h * 0.94, 4 + R() * 20, 2 + R() * 7); }
    g.strokeStyle = '#3a2415';
    g.lineWidth = 7;
    const beam = (a, b, c, d) => { g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke(); };
    beam(x, y + h * 0.5, x + w, y + h * 0.5);
    for (let i = 0; i <= 4; i++) beam(x + w * i / 4, y, x + w * i / 4, y + h);
    beam(x, y + h * 0.5, x + w * 0.25, y); beam(x + w, y + h * 0.5, x + w * 0.75, y);
    scnOutline(g, [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
}
function scnDoor(g, cx, w, h, glow) {
    scnArchPath(g, cx, 0, w, h);
    g.save(); g.clip();
    scnPlanks(g, cx - w / 2, -h, w, h, w / 5, [112, 70, 38], 7);
    g.fillStyle = '#25252d';
    g.fillRect(cx - w / 2, -h * 0.68, w, h * 0.06); g.fillRect(cx - w / 2, -h * 0.28, w, h * 0.06);
    g.restore();
    scnArchPath(g, cx, 0, w, h);
    g.strokeStyle = '#17100b'; g.lineWidth = w * 0.11; g.stroke();
    g.fillStyle = '#d4a84a'; g.beginPath(); g.arc(cx + w * 0.28, -h * 0.4, w * 0.06, 0, 6.29); g.fill();
    if (glow !== false) scnGlow(g, cx, 4, w * 2.2, '255,160,70', 0.34, 0.35);
}

const SCN_BUILD = {
    tower(g) {
        scnStoneBox(g, -56, -196, 112, 196, 20, [120, 124, 150], 101);
        scnStoneBox(g, -66, -214, 132, 22, 22, [140, 142, 164], 102);
        scnShingles(g, [[-82, -212], [0, -332], [82, -212]], 15, [72, 104, 176], 103);
        scnWindow(g, -14, -178, 28, 42, true); scnWindow(g, -40, -112, 20, 32, true); scnWindow(g, 20, -112, 20, 32, true);
        scnDoor(g, 0, 40, 62);
        scnGlow(g, 0, -340, 90, '110,210,255', 0.85);
        scnPoly(g, [[0, -366], [13, -342], [0, -318], [-13, -342]]);
        g.fillStyle = scnGrad(g, -13, 0, 13, 0, ['#f2fdff', '#74d6ff', '#2478c8']); g.fill();
    },
    auction(g) {
        scnStoneBox(g, -122, -130, 244, 130, 22, [160, 140, 108], 111);
        [-98, -52, 34, 80].forEach(x => { g.fillStyle = scnGrad(g, x, 0, x + 18, 0, ['#e8d8b2', '#a58e66', '#5e4c36']); g.fillRect(x, -124, 18, 124); g.fillStyle = '#cdb98e'; g.fillRect(x - 4, -130, 26, 10); g.fillRect(x - 4, -9, 26, 9); });
        scnShingles(g, [[-142, -128], [0, -236], [142, -128]], 16, [152, 58, 44], 112);
        scnPoly(g, [[-64, -138], [0, -190], [64, -138]]); g.fillStyle = scnGrad(g, 0, -190, 0, -138, ['#e8d5a4', '#8d7448']); g.fill(); scnOutline(g, [[-64, -138], [0, -190], [64, -138]], 2.5);
        scnGlow(g, 0, -154, 44, '255,210,90', 0.6);
        g.fillStyle = '#ffd65c'; g.beginPath(); g.arc(0, -154, 13, 0, 6.29); g.fill(); g.strokeStyle = '#7a5314'; g.lineWidth = 3; g.stroke();
        scnWindow(g, -76, -104, 18, 46, true); scnWindow(g, 58, -104, 18, 46, true);
        scnDoor(g, 0, 56, 94);
        scnBanner(g, -121, -108, 20, 66, '#93292c'); scnBanner(g, 101, -108, 20, 66, '#2a4a94');
    },
    arena(g) {
        scnStoneBox(g, -120, -156, 240, 156, 21, [142, 136, 146], 121);
        for (let i = 0; i < 9; i++) scnStoneBox(g, -120 + i * 27.6, -174, 18, 20, 20, [158, 150, 158], 122 + i);
        for (let i = 0; i < 5; i++) { if (i === 2) continue; const x = -92 + i * 46; scnArchPath(g, x, -14, 28, 66); g.fillStyle = scnGrad(g, 0, -80, 0, -14, ['#0b0910', '#3a1f1c']); g.fill(); scnVoussoirs(g, x, -14, 28, 66, 6, [156, 148, 152], 130 + i); }
        for (let i = 0; i < 6; i++) scnWindow(g, -104 + i * 38.6, -136, 14, 24, true);
        scnArchPath(g, 0, 0, 60, 98); g.fillStyle = scnGrad(g, 0, -98, 0, 0, ['#1b0d10', '#a3481e']); g.fill();
        scnVoussoirs(g, 0, 0, 60, 98, 12, [172, 160, 156], 140);
        g.strokeStyle = '#15131a'; g.lineWidth = 3;
        [-16, 0, 16].forEach(x => { g.beginPath(); g.moveTo(x, -92); g.lineTo(x, -54); g.stroke(); });
        [-1, 1].forEach(k => { g.strokeStyle = '#241a14'; g.lineWidth = 4; g.beginPath(); g.moveTo(k * 98, -174); g.lineTo(k * 98, -234); g.stroke(); scnPoly(g, [[k * 98, -234], [k * 98 + 44, -222], [k * 98, -208]]); g.fillStyle = scnGrad(g, k * 98, 0, k * 98 + 44, 0, ['#d64536', '#6e1717']); g.fill(); });
        scnTorch(g, -48, -78, 20); scnTorch(g, 48, -78, 20);
    },
    smithy(g) {
        scnStoneBox(g, 62, -236, 34, 120, 16, [116, 106, 108], 151);
        g.save(); g.beginPath(); g.rect(-112, -120, 224, 120); g.clip(); scnPlanks(g, -112, -120, 224, 120, 17, [124, 82, 48], 152); g.restore();
        scnOutline(g, [[-112, -120], [112, -120], [112, 0], [-112, 0]]);
        scnStoneBox(g, -112, -28, 224, 28, 14, [106, 102, 112], 153);
        scnShingles(g, [[-134, -114], [-60, -208], [60, -208], [134, -114]], 16, [116, 80, 52], 154);
        g.fillStyle = scnGrad(g, 0, -100, 0, 0, ['#3a0d08', '#e0521a', '#ffc860']); g.fillRect(-92, -96, 92, 96); // the forge's open front
        scnOutline(g, [[-92, -96], [0, -96], [0, 0], [-92, 0]], 6);
        scnFlame(g, -62, -14, 44); scnFlame(g, -40, -12, 32);
        scnGlow(g, -46, -30, 190, '255,130,40', 0.6); scnGlow(g, -46, 14, 200, '255,130,40', 0.5, 0.3);
        scnWindow(g, 34, -88, 46, 34);
        scnPoly(g, [[-22, -32], [26, -32], [16, -20], [6, -18], [10, 0], [-14, 0], [-9, -18], [-20, -24]]); g.fillStyle = scnGrad(g, -22, 0, 26, 0, ['#9aa2b4', '#3c4150', '#1b1d27']); g.fill(); scnOutline(g, [[-22, -32], [26, -32], [16, -20], [6, -18], [10, 0], [-14, 0], [-9, -18], [-20, -24]], 2);
    },
    tavern(g) {
        scnStoneBox(g, -112, -46, 224, 46, 15, [116, 110, 118], 161);
        scnPlaster(g, -116, -140, 232, 96, 162);
        scnShingles(g, [[-138, -136], [-72, -222], [72, -222], [138, -136]], 16, [146, 62, 44], 163);
        scnPoly(g, [[-26, -150], [0, -196], [26, -150]]); g.fillStyle = '#5a3a22'; g.fill(); scnOutline(g, [[-30, -148], [0, -198], [30, -148]], 5);
        scnWindow(g, -9, -174, 18, 20);
        [-98, -44, 18, 72].forEach(x => scnWindow(g, x, -126, 26, 32));
        scnWindow(g, -88, -40, 34, 26); scnWindow(g, 54, -40, 34, 26);
        scnDoor(g, 0, 46, 76);
        g.strokeStyle = '#17131a'; g.lineWidth = 5; g.beginPath(); g.moveTo(112, -102); g.lineTo(150, -102); g.stroke();
        scnPlanks(g, 118, -96, 34, 36, 8, [150, 104, 60], 165); scnOutline(g, [[118, -96], [152, -96], [152, -60], [118, -60]], 3);
        g.fillStyle = '#ffd24a'; g.fillRect(127, -86, 12, 17); g.strokeStyle = '#ffd24a'; g.lineWidth = 2.5; g.beginPath(); g.arc(140, -78, 5, -1.5, 1.5); g.stroke(); g.fillStyle = '#fff6dc'; g.fillRect(126, -90, 14, 5);
    },
    store(g) {
        g.save(); scnPoly(g, [[-100, 0], [-100, -96], [-66, -140], [66, -140], [100, -96], [100, 0]]); g.clip(); scnPlanks(g, -102, -150, 204, 150, 15, [136, 92, 54], 171); g.restore();
        scnOutline(g, [[-100, 0], [-100, -96], [-66, -140], [66, -140], [100, -96], [100, 0]]);
        scnShingles(g, [[-122, -90], [-72, -184], [72, -184], [122, -90], [100, -90], [58, -150], [-58, -150], [-100, -90]], 14, [112, 78, 54], 172);
        g.save(); g.beginPath(); g.rect(-46, -86, 92, 86); g.clip(); scnPlanks(g, -46, -86, 92, 86, 12, [88, 56, 32], 173); g.restore();
        g.strokeStyle = '#a87a48'; g.lineWidth = 7; [[-46, -86, 46, 0], [46, -86, -46, 0]].forEach(p => { g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[2], p[3]); g.stroke(); }); g.strokeRect(-46, -86, 92, 84);
        scnWindow(g, -13, -126, 26, 24, true);
        [[-92, 34], [60, 30], [78, 26]].forEach(([x, s], i) => { const y = i === 2 ? -30 : 0; scnPlanks(g, x, y - s, s, s, s / 4, [158, 112, 64], 180 + i); scnOutline(g, [[x, y - s], [x + s, y - s], [x + s, y], [x, y]], 2.5); });
    },
    post(g) {
        scnStoneBox(g, -38, -140, 76, 140, 17, [132, 124, 128], 181);
        scnStoneBox(g, -48, -154, 96, 18, 18, [152, 142, 142], 182);
        scnShingles(g, [[-60, -150], [0, -236], [60, -150]], 14, [148, 64, 46], 183);
        scnWindow(g, -13, -130, 26, 34, true);
        g.fillStyle = scnGrad(g, 0, -88, 0, -62, ['#fff3d6', '#c8b184']); g.fillRect(-22, -88, 44, 28); g.strokeStyle = '#3a2818'; g.lineWidth = 2.5; g.strokeRect(-22, -88, 44, 28); g.beginPath(); g.moveTo(-22, -88); g.lineTo(0, -70); g.lineTo(22, -88); g.stroke();
        g.fillStyle = '#b3261e'; g.beginPath(); g.arc(0, -70, 5, 0, 6.29); g.fill();
        scnDoor(g, 0, 30, 50);
    },
    clan(g) {
        scnStoneBox(g, -78, -118, 156, 118, 19, [118, 122, 144], 191);
        [-1, 1].forEach(k => { scnStoneBox(g, k * 72 - 17, -146, 34, 146, 18, [134, 136, 158], 192 + k); scnShingles(g, [[k * 72 - 26, -144], [k * 72, -194], [k * 72 + 26, -144]], 12, [66, 94, 160], 195 + k); });
        scnShingles(g, [[-60, -114], [0, -178], [60, -114]], 14, [66, 94, 160], 198);
        scnPoly(g, [[-20, -104], [20, -104], [20, -76], [0, -58], [-20, -76]]); g.fillStyle = scnGrad(g, -20, 0, 20, 0, ['#ffe08a', '#b78528', '#6e4a12']); g.fill(); scnOutline(g, [[-20, -104], [20, -104], [20, -76], [0, -58], [-20, -76]], 3);
        scnBanner(g, -52, -104, 22, 72, '#93292c'); scnBanner(g, 30, -104, 22, 72, '#93292c');
        scnDoor(g, 0, 36, 52);
    },
    gate(g) {
        scnRock(g, [[-128, 4], [-122, -96], [-92, -150], [-70, -206], [-22, -240], [30, -232], [74, -196], [104, -134], [124, -88], [130, 4]], '#6b6a8a', '#17162a', 201, 26);
        scnArchPath(g, 0, 0, 108, 162);
        g.save(); g.clip();
        const l = g.createRadialGradient(0, -34, 0, 0, -44, 150);
        l.addColorStop(0, '#ffe08a'); l.addColorStop(0.2, '#f07a24'); l.addColorStop(0.6, '#5a1512'); l.addColorStop(1, '#0e0609');
        g.fillStyle = l; g.fillRect(-60, -170, 120, 170);
        g.restore();
        scnVoussoirs(g, 0, 0, 108, 162, 20, [144, 138, 150], 202);
        g.strokeStyle = '#0d0b10'; g.lineWidth = 6;
        [-36, -18, 0, 18, 36].forEach(x => { g.beginPath(); g.moveTo(x, -158 + Math.abs(x) * 0.6); g.lineTo(x, -92); g.stroke(); });
        g.beginPath(); g.moveTo(-52, -116); g.lineTo(52, -116); g.stroke();
        scnGlow(g, 0, -30, 210, '255,110,40', 0.6); scnGlow(g, 0, 16, 220, '255,120,50', 0.5, 0.3);
        scnTorch(g, -86, -86, 30); scnTorch(g, 86, -86, 30);
    },
};

function scnTown(g, W, H, shape) {
    const L = scnTownLayout(shape, W / H), R = scnRng(55), wide = shape === 'wide', hz = wide ? 400 * H / 900 : 350 * H / 1240;
    scnSky(g, W, H, [[0, '#070c1f'], [0.22, '#172850'], [0.36, '#3d4778'], [0.46, '#8a6070'], [1, '#1a1724']], 13, hz * 0.8, Math.round(W / 6));
    scnMoon(g, wide ? W * 0.395 : W * 0.75, wide ? 112 : 108, wide ? 46 : 42);
    scnRidge(g, W, H, hz - 70, 220, 0.56, 15, '#4a5688', '#75627e', 'rgba(190,210,255,0.2)');
    scnFog(g, W, hz - 50, 70, '190,160,180', 0.2, 16);
    scnRidge(g, W, H, hz - 10, 120, 0.56, 18, '#26325a', '#3c3a58', 'rgba(150,175,235,0.14)');
    for (let x = -10; x < W; x += 12 + R() * 18) scnPine(g, x, hz + 26 + R() * 18, 50 + R() * 74, '#131a33', R);
    // the hillside and the square
    const line = scnRidgeLine(W, hz + 30, 22, 0.6, 43);
    g.beginPath(); g.moveTo(0, H); line.forEach(p => g.lineTo(p[0], p[1])); g.lineTo(W, H); g.closePath();
    g.fillStyle = scnGrad(g, 0, hz, 0, H, ['#33405a', '#3b3c4e', '#24222f']);
    g.fill();
    // paving: rounded stones, smaller with distance
    for (let y = hz + 74; y < H + 20;) {
        const t = (y - hz) / (H - hz), rw = 17 + t * 25, rh = rw * 0.48;
        for (let x = -rw * R(); x < W + rw; x += rw * 1.06) {
            const k = 0.66 + R() * 0.5, c = [86, 86, 106].map(v => Math.round(v * k * (0.8 + t * 0.2)));
            g.fillStyle = `rgb(${c.join(',')})`;
            g.beginPath(); g.ellipse(x, y, rw * 0.5, rh * 0.5, 0, 0, 6.29); g.fill();
            g.fillStyle = 'rgba(255,240,215,0.07)';
            g.beginPath(); g.ellipse(x - rw * 0.06, y - rh * 0.14, rw * 0.36, rh * 0.22, 0, 0, 6.29); g.fill();
        }
        y += rh * 0.92;
    }
    const [hx, hy] = L.hero;
    scnGlow(g, hx, hy - 10, wide ? 520 : 330, '255,165,85', 0.46, 0.36);
    // buildings, far to near, each with its shadow and the light at its feet
    Object.keys(L.b).sort((a, b) => L.b[a][1] - L.b[b][1]).forEach(id => {
        const [x, y, s] = L.b[id], w = SCN_TOWN_SIZE[id][0];
        g.save();
        g.translate(x, y);
        g.scale(s, s);
        g.fillStyle = 'rgba(3,4,12,0.55)';
        g.beginPath(); g.ellipse(14, 4, w * 0.6, w * 0.085, 0, 0, 6.29); g.fill();
        SCN_BUILD[id](g);
        g.restore();
    });
    scnFog(g, W, hz + 60, 60, '170,165,205', 0.1, 47);
    scnFinish(g, W, H, 57, 0.5);
}

// --- putting a scene behind something ----------------------------------------------------------

const SCN_PAINT = {
    title: scnTitle, crypt: scnCrypt, moss: scnMoss, ember: scnEmber, abyss: scnAbyss,
    'town-tall': (g, W, H) => scnTown(g, W, H, 'tall'), 'town-wide': (g, W, H) => scnTown(g, W, H, 'wide'),
};

// Paints `kind` into `cv` at w x h css px.
function sceneryPaint(cv, kind, w, h) {
    const paint = SCN_PAINT[kind];
    if (!paint || !(w > 0) || !(h > 0)) return false;
    let k = Math.min(window.devicePixelRatio || 1, 2);
    k = Math.min(k, Math.sqrt(SCN_MAX_PX / (w * h)));
    cv.width = Math.max(1, Math.round(w * k));
    cv.height = Math.max(1, Math.round(h * k));
    const g = cv.getContext && cv.getContext('2d');
    if (!g) return false;
    const town = kind.indexOf('town-') === 0 ? scnTownLayout(kind.slice(5), w / h) : null;
    const H = town ? town.h : SCN_H, W = town ? town.w : SCN_H * w / h;
    g.setTransform(cv.width / W, 0, 0, cv.height / H, 0, 0);
    paint(g, W, H);
    return true;
}

// A backdrop canvas as host's first child. Call again with another kind to
// repaint; it repaints itself when the host's size really changes.
function sceneryMount(host, kind) {
    if (!host || !SCN_PAINT[kind]) return null;
    let cv = host._scenery;
    if (!cv || cv.parentNode !== host) {
        cv = document.createElement('canvas');
        cv.className = 'scenery-canvas';
        cv.setAttribute('aria-hidden', 'true');
        host.insertBefore(cv, host.firstChild);
        host._scenery = cv;
        if (typeof ResizeObserver === 'function' && !host._sceneryWatch) {
            let timer = null;
            host._sceneryWatch = new ResizeObserver(() => {
                clearTimeout(timer);
                timer = setTimeout(() => sceneryRefresh(host), 120);
            });
            host._sceneryWatch.observe(host);
        }
    }
    host._sceneryKind = kind;
    sceneryRefresh(host);
    return cv;
}
function sceneryRefresh(host) {
    const cv = host._scenery, w = host.clientWidth, h = host.clientHeight;
    // not on screen: painted when it opens (test worlds: only on request)
    if (!cv || !w || !h || window.SCENERY_OFF) return;
    const key = host._sceneryKind + ':' + w + 'x' + h + ':' + (window.devicePixelRatio || 1);
    if (cv.dataset.key === key) return;
    if (sceneryPaint(cv, host._sceneryKind, w, h)) cv.dataset.key = key;
}

// Sparks rising over a scene - plain elements moved by CSS (theme.css).
function sceneryEmbers(host, n) {
    if (!host || host._embers) return;
    const box = document.createElement('div'), R = scnRng(7);
    box.className = 'scenery-embers';
    box.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < n; i++) {
        const e = document.createElement('i');
        e.style.cssText = `left:${(R() * 100).toFixed(1)}%;--s:${(2 + R() * 3).toFixed(1)}px;--dx:${((R() - 0.5) * 120).toFixed(0)}px;animation-duration:${(7 + R() * 8).toFixed(1)}s;animation-delay:-${(R() * 14).toFixed(1)}s`;
        box.appendChild(e);
    }
    host._embers = box;
    if (host._scenery && host._scenery.parentNode === host) host._scenery.after(box); else host.insertBefore(box, host.firstChild);
}
