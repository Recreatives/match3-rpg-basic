// --- MOVE LIBRARY -----------------------------------------------------------------
// What every fighter can do, as data. CombatStage._perform (graphics.js)
// runs a move; CombatStage._pickMove chooses one: several moves exist per
// class per action, the same move never plays twice in a row, and the
// match's power picks the tier:
//   tier 1  a 3-match              - light moves (2-3 per action)
//   tier 2  a 4-match / cross / combo - heavy moves
//   tier 3  5+ in a row / big combo - finishers
//
// A move:
//   kind      'melee' (travels to the target and strikes), 'ranged' (fires a
//             projectile from the hand), 'self' (buffs, stays put)
//   rig       jointed pose from CG_RIGS (warped so its blow/release lands on
//             the impact)
//   approach  melee only: 'dash' | 'leap' | 'blink' | 'charge' | 'slide'
//   shot      ranged only: a CG_SHOTS kind (arena.js); color; launchMs
//   pose      extra body curve (CG_POSE, graphics.js) - self moves, flourishes
//   fx        (stage, ctx) => vector effects on the fighter (CG_VFX)
//   onImpact  (stage, ctx) => extras exactly when the blow lands
//
// Timing: every blow lands CG_IMPACT_DELAY_MS after the move starts - the
// moment game.js/pvp.js/coop.js show the damage and the hit reaction.

function cgImpactMs() { return typeof CG_IMPACT_DELAY_MS !== 'undefined' ? CG_IMPACT_DELAY_MS : 480; }

// match multiplier (1 / 2 / 2.5 / 3+) and cascade depth -> move tier
function cgTierFor(power, combo) {
    const p = Number(power) || 1;
    let tier = p >= 3 ? 3 : p >= 2 ? 2 : 1;
    if ((combo || 0) >= 2) tier = Math.min(3, tier + 1);
    return tier;
}

function cgUltName(classKey) {
    if (typeof CLASSES === 'undefined') return '';
    const c = Object.values(CLASSES).find(k => k.name.toLowerCase() === classKey);
    return c ? c.ultName : '';
}

// Body motion over the move: {travel (px toward the foe), dx/dy (pose
// units, ~1/90 of the fighter's box), lift (px, negative = up), rot, sx,
// sy, alpha, run (leg cycle strength)}.
function cgBodyMotion(move, reach, i) {
    const pose = move.pose;
    if ((move.kind || 'self') !== 'melee' || !reach) return t => (pose ? pose(t) : {});
    const E = CG_EASE, seg = E.seg;
    const a = move.approach || 'dash';
    // it arrives as the swing does, so the run's speed goes into the blow
    const go = i * 0.34, arrive = Math.max(0.22, i - 0.04), leave = Math.min(0.8, i + 0.17), home = 0.96;
    const travel = t => {
        const back = E.inOut(seg(t, leave, home));
        if (a === 'blink') return t < 0.22 ? 0 : t < leave + 0.1 ? reach : 0;
        // crouch away first, run through the hit, rock back off it
        const crouch = (a === 'charge' ? 14 : 10) * E.bump(seg(t, 0, go * 1.5)), rock = 5 * E.bump(seg(t, i + 0.01, i + 0.14));
        const g = seg(t, go, arrive);
        const there = a === 'charge' ? g * g * g : a === 'leap' ? g * (1.5 - 0.5 * g) : E.inOut(g);
        return (reach + (a === 'charge' ? 8 * E.bump(seg(t, arrive, arrive + 0.12)) : 0)) * there * (1 - back) - crouch - rock;
    };
    return t => {
        const x = pose ? pose(t) : {};
        const out = { dx: 0, dy: 0, rot: x.rot || 0, sx: x.sx || 1, sy: x.sy || 1, alpha: x.alpha, travel: travel(t), lift: 0, run: 0 };
        if (a === 'blink') {
            // vanish, reappear at the target, strike, vanish, back home
            const inGone = seg(t, 0.1, 0.2), inBack = seg(t, 0.24, 0.34), outGone = seg(t, leave, leave + 0.08), outBack = seg(t, leave + 0.12, home);
            out.alpha = t < 0.22 ? 1 - 0.95 * inGone : t < leave ? 0.05 + 0.95 * inBack : t < leave + 0.1 ? 1 - 0.95 * outGone : 0.05 + 0.95 * outBack;
            out.lift = -6 * E.bump(seg(t, 0.2, 0.4));
            // pulled thin as it goes, snapping back as it returns
            const thin = Math.max(E.bump(seg(t, 0.06, 0.34)), E.bump(seg(t, leave, home)));
            out.sx *= 1 - 0.3 * thin; out.sy *= 1 + 0.12 * thin;
            return out;
        }
        const crouch = E.bump(seg(t, 0, go * 1.5)), running = E.bump(seg(t, go, arrive)), homing = E.bump(seg(t, leave, home));
        out.sy *= 1 - 0.07 * crouch; out.sx *= 1 + 0.05 * crouch;
        // the body leans into its speed, and back as it brakes
        out.rot += Math.max(-0.09, Math.min(0.17, (travel(t) - travel(Math.max(0, t - 0.015))) / 0.015 / reach * 0.02));
        if (a === 'leap') {
            const g = seg(t, go, arrive), since = t - arrive;
            out.lift = -Math.min(70, reach * 0.4) * 4 * g * (1 - g) - 7 * homing;
            out.sy *= 1 + 0.07 * E.bump(Math.min(1, g * 1.6)); out.sx *= 1 - 0.04 * E.bump(Math.min(1, g * 1.6));
            const land = since > 0 ? Math.exp(-since * 20) * Math.cos(since * 40) : 0;
            out.sx *= 1 + 0.13 * land; out.sy *= 1 - 0.13 * land;
        } else if (a === 'slide') {
            out.sy *= 1 - 0.08 * running; out.rot += 0.1 * running;
            out.lift = -5 * homing;
        } else {
            out.run = (a === 'charge' ? 1.2 : 1) * Math.max(running, 0.7 * homing);
        }
        if (x.dx) out.dx = x.dx * 0.3; // a flourish on top, kept small
        return out;
    };
}

// --- small builders -----------------------------------------------------------
// an arc of steel/magic right when the blow lands
function cgSlashAt(color, o) {
    return (s, c) => CG_VFX.slash(s, color, Object.assign({ ms: c.ms, at: Math.max(0, c.impactMs / c.ms - 0.05), cx: 0.66 }, o || {}));
}
function cgAll(...fns) { return (s, c) => fns.forEach(f => f && f(s, c)); }
function cgRingAt(color, o) { return (s, c) => CG_VFX.ring(s, color, Object.assign({ ms: c.ms, at: c.impactMs / c.ms }, o || {})); }
function cgGroundHit(color, n) {
    return (s, c) => { if (!c.foe || !c.arena) return; const p = c.arena.bodyPoint(c.foe, 0); c.arena.dust(p.x, p.y, n || 8); c.arena.impact(p.x, p.y - 6, color, 1); };
}
const CGC = CG_COL;
function cgMelee(id, rig, approach, color, fx, extra) { return Object.assign({ id, kind: 'melee', ms: 1000, rig, approach, color, fx }, extra || {}); }
// a ranged move always gathers a little glow at the caster before the shot
function cgRanged(id, rig, shot, color, fx, extra) {
    const glint = s => CG_VFX.particles(s, color, { n: 5, y: 0.5, rise: 0.12, spread: 0.4, ms: 500 });
    return Object.assign({ id, kind: 'ranged', ms: 1000, rig, shot, color, fx: fx ? cgAll(glint, fx) : glint, launchMs: 230 }, extra || {});
}
function cgSelf(id, rig, pose, fx, extra) { return Object.assign({ id, kind: 'self', ms: 1000, rig, pose, fx }, extra || {}); }

// a potion lifted to the mouth
function cgPotionFx(color) {
    return s => {
        const [w, h] = s.size, f = s.facing;
        const g = new PIXI.Graphics();
        g.roundRect(-4, -9, 8, 12, 3).fill({ color }).rect(-2, -13, 4, 5).fill({ color: 0xd9c6a0 });
        g.circle(-1.5, -5, 1.5).fill({ color: 0xffffff, alpha: 0.7 });
        g.x = w / 2 + f * w * 0.12; g.y = h * 0.62;
        s._vfx(g, 1000, t => { const up = CG_EASE.out(CG_EASE.seg(t, 0.05, 0.35)); g.y = h * (0.62 - 0.3 * up); g.rotation = f * -1.6 * CG_EASE.seg(t, 0.35, 0.6); g.alpha = t > 0.75 ? 1 - CG_EASE.seg(t, 0.75, 1) : 1; });
        CG_VFX.particles(s, CGC.green, { n: 8, at: 0.5 });
    };
}
// several arrows/shots in one move (all arrive together)
function cgExtraShots(n, spread) {
    return (s, c) => {
        if (!c.foe || !c.arena) return;
        for (let i = 1; i <= n; i++) {
            const launch = 230 + i * 45;
            s._after(launch, () => {
                const to = c.arena.bodyPoint(c.foe, 0.5);
                to.y += (i % 2 ? -1 : 1) * spread * i;
                const m = s.lastAction || {};
                c.arena.shoot(m.shot || 'arrow', c.arena.handPoint(s), to, Math.max(60, c.impactMs - launch), m.color || CGC.leaf);
            });
        }
    };
}
function cgOldFx(cls, act) { const A = CG_CLASS_ACTIONS; return (A[cls] && A[cls][act] && A[cls][act].fx) || null; }

// --- HERO CLASSES -----------------------------------------------------------------
const CG_MOVES = {
    warrior: {
        sword: [
            cgMelee('w.overhead', 'overhead', 'dash', CGC.steel, cgSlashAt(CGC.steel, { width: 6 })),
            cgMelee('w.backhand', 'backhand', 'dash', CGC.steel, cgSlashAt(CGC.steel, { a0: 0.4, a1: 2.6, spin: -0.9, width: 6 })),
            cgMelee('w.whirlwind', 'spin', 'charge', CGC.steel, cgSlashAt(CGC.steel, { a0: -Math.PI, a1: Math.PI, r: 0.45, cx: 0.5, spin: 2 }), { tier: 2, pose: CG_POSE.spin(1) }),
            cgMelee('w.thrust', 'thrust', 'dash', CGC.white, cgSlashAt(CGC.white, { a0: -0.35, a1: 0.35, r: 0.5, width: 4 })),
            cgMelee('w.bashcut', 'bash', 'charge', CGC.blue, cgAll(cgRingAt(CGC.blue, { y: 0.5, flat: 1, r1: 0.5 }), cgSlashAt(CGC.steel, { width: 6 })), { tier: 2 }),
            cgMelee('w.leapstrike', 'heavy', 'leap', CGC.white, cgAll(cgSlashAt(CGC.white, { r: 0.55, width: 9 }), cgRingAt(CGC.orange, { r1: 0.9 })), { tier: 3, onImpact: cgGroundHit(CGC.orange, 10) }),
        ],
        skull: [
            cgMelee('w.heavy', 'heavy', 'dash', CGC.red, cgAll(cgSlashAt(CGC.red, { a0: -2.6, a1: 0.2, width: 7 }), cgRingAt(CGC.orange))),
            cgMelee('w.uppercut', 'uppercut', 'dash', CGC.red, cgSlashAt(CGC.red, { a0: 1.2, a1: -1.6, spin: -1.2, width: 7 })),
            cgMelee('w.hammerfall', 'slam', 'leap', CGC.orange, cgAll(cgSlashAt(CGC.orange, { a0: -2.6, a1: 0.4, width: 9 }), cgRingAt(CGC.orange, { r1: 0.9 })), { tier: 2, onImpact: cgGroundHit(CGC.orange, 10) }),
            cgMelee('w.shieldcharge', 'bash', 'charge', CGC.blue, cgAll(s => CG_VFX.dome(s, CGC.blue, { ms: 700 }), cgRingAt(CGC.blue, { r1: 0.8 })), { tier: 2 }),
            cgMelee('w.groundbreaker', 'slam', 'leap', CGC.orange, cgAll(cgSlashAt(CGC.red, { a0: -2.6, a1: 0.4, r: 0.6, width: 10 }), cgRingAt(CGC.orange, { r1: 1.2, width: 6 })), { tier: 3, onImpact: cgGroundHit(CGC.orange, 14) }),
        ],
        shield: [
            cgSelf('w.block', 'block', CG_POSE.brace(0.1), cgOldFx('warrior', 'shield')),
            cgSelf('w.guard', 'guard', CG_POSE.brace(0.06), cgAll(s => CG_VFX.rune(s, CGC.blue, { ms: 1000 }), s => CG_VFX.dome(s, CGC.steel, { ms: 900 }))),
        ],
        heart: [
            cgSelf('w.kneel', 'kneel', CG_POSE.kneel(5), cgOldFx('warrior', 'heart')),
            cgSelf('w.drink', 'drink', CG_POSE.float(3), cgPotionFx(0xe74c3c)),
        ],
        energy: [
            cgSelf('w.roar', 'roar', CG_POSE.roar(), cgOldFx('warrior', 'energy')),
            cgSelf('w.power', 'power', CG_POSE.float(5), cgAll(s => CG_VFX.aura(s, CGC.gold, { pulses: 3 }), s => CG_VFX.particles(s, CGC.gold, { n: 10 }))),
        ],
    },
    berserker: {
        sword: [
            cgMelee('b.whirl', 'spin', 'dash', CGC.red, cgSlashAt(CGC.red, { a0: -Math.PI, a1: Math.PI, r: 0.4, cx: 0.5, spin: 2 }), { pose: CG_POSE.spin(1) }),
            cgMelee('b.chop', 'overhead', 'dash', CGC.red, cgSlashAt(CGC.red, { width: 8 })),
            cgMelee('b.maul', 'backhand', 'dash', CGC.red, cgSlashAt(CGC.red, { a0: 0.4, a1: 2.6, spin: -0.9, width: 7 })),
            cgMelee('b.kick', 'kick', 'dash', CGC.orange, cgRingAt(CGC.orange, { y: 0.6, flat: 1, r1: 0.4 })),
            cgMelee('b.frenzy', 'xslash', 'charge', CGC.red, cgAll(cgSlashAt(CGC.red, { a0: -2.3, a1: -0.3 }), cgSlashAt(CGC.orange, { a0: 0.3, a1: 2.3, spin: -0.9 })), { tier: 2 }),
            cgMelee('b.cleave', 'heavy', 'leap', CGC.red, cgAll(cgSlashAt(CGC.red, { r: 0.6, width: 11 }), cgRingAt(CGC.red, { r1: 1.1, width: 6 })), { tier: 3, onImpact: cgGroundHit(CGC.red, 12) }),
        ],
        skull: [
            cgMelee('b.heavy', 'heavy', 'dash', CGC.red, cgAll(s => CG_VFX.aura(s, CGC.red, { pulses: 3 }), cgSlashAt(CGC.red, { width: 8 }))),
            cgMelee('b.uppercut', 'uppercut', 'dash', CGC.orange, cgSlashAt(CGC.orange, { a0: 1.2, a1: -1.6, spin: -1.2, width: 8 })),
            cgMelee('b.quake', 'slam', 'leap', CGC.orange, cgRingAt(CGC.orange, { r1: 1.1, width: 6 }), { tier: 2, onImpact: cgGroundHit(CGC.orange, 12) }),
            cgRanged('b.axethrow', 'throw', 'pfxaxe', CGC.red, s => CG_VFX.aura(s, CGC.red, { pulses: 2 }), { tier: 2 }),
            cgMelee('b.bloodspin', 'spin', 'charge', CGC.red, cgAll(s => CG_VFX.aura(s, CGC.red, { pulses: 4 }), cgSlashAt(CGC.red, { a0: -Math.PI, a1: Math.PI, r: 0.45, cx: 0.5, spin: 3 })), { tier: 3, pose: CG_POSE.spin(2) }),
        ],
        shield: [
            cgSelf('b.brace', 'roar', CG_POSE.roar(), cgOldFx('berserker', 'shield')),
            cgSelf('b.stance', 'guard', CG_POSE.brace(0.12), cgAll(s => CG_VFX.dome(s, CGC.orange, { ms: 900 }), s => CG_VFX.particles(s, CGC.orange, { n: 6 }))),
        ],
        heart: [
            cgSelf('b.bloodlust', 'roar', CG_POSE.roar(), cgOldFx('berserker', 'heart')),
            cgSelf('b.drink', 'drink', CG_POSE.float(3), cgPotionFx(0xc0392b)),
        ],
        energy: [
            cgSelf('b.power', 'power', CG_POSE.float(5), cgAll(s => CG_VFX.aura(s, CGC.red, { pulses: 3 }), s => CG_VFX.particles(s, CGC.orange, { n: 10 }))),
            cgSelf('b.stomp', 'slam', CG_POSE.slam(8), cgOldFx('berserker', 'energy')),
        ],
    },
    rogue: {
        sword: [
            cgMelee('r.stab', 'stab', 'blink', CGC.purple, cgAll(s => CG_VFX.afterimages(s, CGC.shadow), cgSlashAt(CGC.purple, { width: 3, a0: -1.8, a1: 0.2 }))),
            cgMelee('r.xslash', 'xslash', 'blink', CGC.purple, cgAll(cgSlashAt(CGC.purple, { a0: -2.3, a1: -0.3 }), cgSlashAt(CGC.white, { a0: 0.3, a1: 2.3, spin: -0.9 }))),
            cgMelee('r.vanish', 'stab', 'blink', CGC.purple, cgAll(s => CG_VFX.afterimages(s, CGC.shadow), cgSlashAt(CGC.purple, { width: 3 }))),
            cgRanged('r.daggers', 'throw', 'pfxdagger', CGC.purple, cgExtraShots(1, 8)),
            cgMelee('r.backstab', 'thrust', 'blink', CGC.white, cgAll(s => CG_VFX.afterimages(s, CGC.shadow, { n: 4 }), cgSlashAt(CGC.white, { a0: -0.4, a1: 0.4, r: 0.5 })), { tier: 2 }),
            cgMelee('r.flurry', 'xslash', 'blink', CGC.purple, cgAll(s => CG_VFX.afterimages(s, CGC.shadow, { n: 4 }), ...[0, 1, 2].map(i => cgSlashAt(i % 2 ? CGC.white : CGC.purple, { a0: i % 2 ? 0.3 : -2.3, a1: i % 2 ? 2.3 : -0.3, spin: i % 2 ? -1 : 1 }))), { tier: 3 }),
        ],
        skull: [
            cgMelee('r.gut', 'backhand', 'dash', CGC.purple, cgSlashAt(CGC.purple, { a0: 0.4, a1: 2.6, spin: -0.9 })),
            cgRanged('r.poison', 'throw', 'pfxvenom', CGC.green, s => CG_VFX.particles(s, CGC.green, { n: 5 })),
            cgRanged('r.toxin', 'throw', 'pfxvenom', CGC.green, null, { tier: 2 }),
            cgMelee('r.shadowstep', 'stab', 'blink', CGC.shadow, cgAll(s => CG_VFX.afterimages(s, CGC.shadow, { n: 4 }), cgSlashAt(CGC.purple, { r: 0.5, width: 5 })), { tier: 2 }),
            cgMelee('r.execution', 'uppercut', 'blink', CGC.purple, cgAll(s => CG_VFX.afterimages(s, CGC.shadow, { n: 4 }), cgSlashAt(CGC.white, { a0: 1.2, a1: -1.6, spin: -1.3, r: 0.6, width: 7 }), cgRingAt(CGC.purple, { r1: 1 })), { tier: 3 }),
        ],
        shield: [
            cgSelf('r.dodge', 'dodge', CG_POSE.dodge(18), cgOldFx('rogue', 'shield')),
            cgSelf('r.smoke', 'guard', CG_POSE.float(3), s => CG_VFX.particles(s, 0x8a8a9a, { n: 14, rise: 0.4, spread: 1 })),
        ],
        heart: [
            cgSelf('r.bandage', 'kneel', CG_POSE.kneel(4), cgOldFx('rogue', 'heart')),
            cgSelf('r.drink', 'drink', CG_POSE.float(3), cgPotionFx(0x2ecc71)),
        ],
        energy: [
            cgSelf('r.twirl', 'spin', CG_POSE.spin(1), cgOldFx('rogue', 'energy')),
            cgSelf('r.focus', 'pray', CG_POSE.float(4), s => CG_VFX.orbit(s, CGC.purple, { n: 5, inward: true })),
        ],
    },
    archer: {
        sword: [
            cgRanged('a.shot', 'bow', 'pfxarrow', CGC.leaf, null, { pose: CG_POSE.draw() }),
            cgRanged('a.double', 'bow', 'pfxarrow', CGC.leaf, cgExtraShots(1, 10), { pose: CG_POSE.draw() }),
            cgRanged('a.ricochet', 'bow', 'pfxarrow', CGC.white, null, { pose: CG_POSE.draw() }),
            cgMelee('a.bowbash', 'backhand', 'dash', CGC.leaf, cgSlashAt(CGC.leaf, { a0: 0.4, a1: 2.6, spin: -0.9, width: 4 })),
            cgRanged('a.power', 'bow', 'pfxarrow', CGC.gold, cgAll(s => CG_VFX.rune(s, CGC.leaf, { ms: 1000 }), cgExtraShots(2, 9)), { tier: 2, pose: CG_POSE.draw() }),
            cgRanged('a.volley', 'bow', 'rain', CGC.leaf, s => CG_VFX.rune(s, CGC.gold, { ms: 1000 }), { tier: 3, launchMs: 160, pose: CG_POSE.draw() }),
        ],
        skull: [
            cgRanged('a.redshot', 'bow', 'pfxarrow', CGC.red, s => CG_VFX.rune(s, CGC.leaf, { ms: 900 }), { pose: CG_POSE.draw() }),
            cgRanged('a.snare', 'bow', 'pfxarrow', CGC.leaf, null, { pose: CG_POSE.draw() }),
            cgRanged('a.thorns', 'bow', 'pfxarrow', CGC.leaf, null, { tier: 2, pose: CG_POSE.draw() }),
            cgRanged('a.venom', 'bow', 'pfxarrow', CGC.green, null, { pose: CG_POSE.draw() }),
            cgRanged('a.pierce', 'bow', 'pfxpierce', CGC.leaf, s => CG_VFX.rune(s, CGC.gold, { ms: 1000 }), { tier: 2, pose: CG_POSE.draw() }),
            cgRanged('a.storm', 'bow', 'rain', CGC.red, s => CG_VFX.rune(s, CGC.red, { ms: 1000 }), { tier: 3, launchMs: 160, pose: CG_POSE.draw() }),
        ],
        shield: [
            cgSelf('a.crouch', 'kneel', CG_POSE.kneel(7), cgOldFx('archer', 'shield')),
            cgSelf('a.roll', 'dodge', CG_POSE.dodge(16), s => CG_VFX.particles(s, 0x9a8a6a, { n: 8, y: 0.95, rise: 0.15, spread: 0.8 })),
        ],
        heart: [
            cgSelf('a.herb', 'heal', CG_POSE.float(4), cgOldFx('archer', 'heart')),
            cgSelf('a.drink', 'drink', CG_POSE.float(3), cgPotionFx(0x27ae60)),
        ],
        energy: [
            cgSelf('a.focus', 'power', CG_POSE.float(4), cgOldFx('archer', 'energy')),
            cgSelf('a.wind', 'pray', CG_POSE.float(5), s => CG_VFX.orbit(s, CGC.leaf, { n: 6 })),
        ],
    },
    mage: {
        sword: [
            cgRanged('m.missile', 'cast', 'pfxmissile', CGC.cyan, s => CG_VFX.rune(s, CGC.blue, { ms: 900 }), { pose: CG_POSE.float(5) }),
            cgRanged('m.shard', 'push', 'pfxshard', CGC.cyan, null, { pose: CG_POSE.float(4) }),
            cgRanged('m.spikes', 'push', 'pfxshard', CGC.cyan, null, { tier: 2, pose: CG_POSE.float(6) }),
            cgRanged('m.spark', 'cast', 'bolt', CGC.cyan, s => CG_VFX.orbit(s, CGC.cyan, { n: 3 }), { pose: CG_POSE.float(6) }),
            cgRanged('m.fireball', 'push', 'pfxfireball', CGC.orange, s => CG_VFX.rune(s, CGC.orange, { ms: 900 }), { tier: 2, pose: CG_POSE.float(6) }),
            cgRanged('m.meteor', 'summon', 'meteor', CGC.orange, s => CG_VFX.rune(s, CGC.orange, { ms: 1000, size: 0.65 }), { tier: 3, launchMs: 150, pose: CG_POSE.float(10) }),
        ],
        skull: [
            cgRanged('m.beam', 'cast', 'beam', CGC.cyan, s => CG_VFX.rune(s, CGC.purple, { ms: 900 }), { pose: CG_POSE.float(8) }),
            cgRanged('m.arcane', 'cast', 'orb', CGC.purple, null, { pose: CG_POSE.float(6) }),
            cgRanged('m.starfall', 'summon', 'meteor', CGC.gold, null, { tier: 2, pose: CG_POSE.float(10) }),
            cgRanged('m.fire', 'push', 'pfxfireball', CGC.orange, null, { pose: CG_POSE.float(6) }),
            cgRanged('m.chain', 'cast', 'bolt', CGC.white, cgAll(s => CG_VFX.orbit(s, CGC.cyan, { n: 5 }), s => CG_VFX.flash(s, CGC.cyan, { ms: 400 })), { tier: 2, pose: CG_POSE.float(8) }),
            cgRanged('m.frost', 'push', 'pfxshard', CGC.cyan, cgAll(s => CG_VFX.rune(s, CGC.cyan, { ms: 1000, size: 0.6 }), cgExtraShots(2, 10)), { tier: 3, pose: CG_POSE.float(8) }),
        ],
        shield: [
            cgSelf('m.barrier', 'cast', CG_POSE.float(5), cgOldFx('mage', 'shield')),
            cgSelf('m.ward', 'guard', CG_POSE.float(4), cgAll(s => CG_VFX.rune(s, CGC.cyan, { ms: 1000, size: 0.6, y: 0.5 }), s => CG_VFX.dome(s, CGC.blue, { ms: 900 }))),
        ],
        heart: [
            cgSelf('m.mend', 'heal', CG_POSE.float(6), cgOldFx('mage', 'heart')),
            cgSelf('m.pray', 'pray', CG_POSE.float(5), s => CG_VFX.pillar(s, CGC.cyan, { ms: 1000 })),
        ],
        energy: [
            cgSelf('m.channel', 'power', CG_POSE.float(6), cgOldFx('mage', 'energy')),
            cgSelf('m.gather', 'summon', CG_POSE.float(6), s => CG_VFX.orbit(s, CGC.gold, { n: 6, inward: true })),
        ],
    },
    necromancer: {
        sword: [
            cgRanged('n.shadowbolt', 'cast', 'pfxshadow', CGC.purple, s => CG_VFX.orbit(s, CGC.purple, { n: 3 }), { pose: CG_POSE.float(4) }),
            cgRanged('n.bone', 'throw', 'pfxbone', CGC.bone, null),
            cgRanged('n.tendrils', 'summon', 'graspers', CGC.shadow, null, { tier: 2, pose: CG_POSE.float(8) }),
            cgRanged('n.siphon', 'push', 'drain', CGC.purple, s => CG_VFX.aura(s, CGC.shadow, { pulses: 2 }), { tier: 2, pose: CG_POSE.float(5) }),
            cgRanged('n.grasp', 'summon', 'graspers', CGC.purple, s => CG_VFX.rune(s, CGC.purple, { ms: 1000, size: 0.6 }), { tier: 3, launchMs: 170, pose: CG_POSE.kneel(4) }),
        ],
        skull: [
            cgRanged('n.drain', 'push', 'drain', CGC.shadow, s => CG_VFX.aura(s, CGC.shadow, { pulses: 3 }), { pose: CG_POSE.float(4) }),
            cgRanged('n.curse', 'cast', 'beam', CGC.purple, null, { pose: CG_POSE.float(6) }),
            cgRanged('n.hex', 'cast', 'beam', CGC.purple, s => CG_VFX.rune(s, CGC.purple, { ms: 900 }), { pose: CG_POSE.float(5) }),
            cgRanged('n.graspers', 'summon', 'graspers', CGC.bone, s => CG_VFX.particles(s, CGC.bone, { n: 6, y: 0.9, rise: 0.4 }), { tier: 2, launchMs: 170, pose: CG_POSE.kneel(4) }),
            cgRanged('n.doom', 'summon', 'graspers', CGC.purple, cgAll(s => CG_VFX.aura(s, CGC.shadow, { pulses: 4 }), s => CG_VFX.rune(s, CGC.purple, { ms: 1000, size: 0.7 })), { tier: 3, launchMs: 150, pose: CG_POSE.float(8), onImpact: cgGroundHit(CGC.purple, 10) }),
        ],
        shield: [
            cgSelf('n.bonewall', 'block', CG_POSE.brace(0.06), cgOldFx('necromancer', 'shield')),
            cgSelf('n.veil', 'guard', CG_POSE.float(4), s => CG_VFX.aura(s, CGC.shadow, { pulses: 2 })),
        ],
        heart: [
            cgSelf('n.leech', 'heal', CG_POSE.float(5), cgOldFx('necromancer', 'heart')),
            cgSelf('n.ritual', 'pray', CG_POSE.float(5), s => CG_VFX.rune(s, CGC.green, { ms: 1000 })),
        ],
        energy: [
            cgSelf('n.dark', 'power', CG_POSE.float(5), cgOldFx('necromancer', 'energy')),
            cgSelf('n.souls', 'summon', CG_POSE.float(6), s => CG_VFX.orbit(s, CGC.bone, { n: 6, inward: true })),
        ],
    },
    // Effects roadmap Faz 7 - the druid: nature at range, roots, spores, healing
    druid: {
        sword: [
            cgRanged('d.vine', 'cast', 'orb', CGC.leaf, s => CG_VFX.rune(s, CGC.leaf, { ms: 900 }), { pose: CG_POSE.float(5) }),
            cgRanged('d.thorn', 'push', 'orb', CGC.leaf, null, { pose: CG_POSE.float(4) }),
            cgRanged('d.snare', 'cast', 'orb', CGC.leaf, null, { pose: CG_POSE.float(5) }),
            cgRanged('d.spike', 'summon', 'wave', CGC.leaf, s => CG_VFX.rune(s, CGC.leaf, { ms: 1000, size: 0.6 }), { tier: 2, launchMs: 200, pose: CG_POSE.float(8) }),
            cgRanged('d.tornado', 'summon', 'wave', CGC.leaf, s => CG_VFX.rune(s, CGC.green, { ms: 1000, size: 0.65 }), { tier: 3, launchMs: 150, pose: CG_POSE.float(10) }),
        ],
        skull: [
            cgRanged('d.spores', 'cast', 'orb', CGC.green, s => CG_VFX.particles(s, CGC.green, { n: 8 }), { pose: CG_POSE.float(6) }),
            cgRanged('d.acid', 'push', 'orb', CGC.green, null, { pose: CG_POSE.float(5) }),
            cgRanged('d.quake', 'summon', 'wave', CGC.orange, cgRingAt(CGC.orange, { r1: 1.0, width: 6 }), { tier: 2, launchMs: 200, pose: CG_POSE.float(6) }),
            cgRanged('d.swarm', 'summon', 'wave', CGC.green, s => CG_VFX.rune(s, CGC.green, { ms: 1000, size: 0.65 }), { tier: 3, launchMs: 150, pose: CG_POSE.float(10) }),
        ],
        shield: [
            cgSelf('d.bark', 'guard', CG_POSE.brace(0.06), s => CG_VFX.dome(s, CGC.leaf, { ms: 900 })),
            cgSelf('d.leafguard', 'block', CG_POSE.brace(0.08), s => CG_VFX.orbit(s, CGC.leaf, { n: 6 })),
        ],
        heart: [
            cgSelf('d.bloom', 'heal', CG_POSE.float(6), s => CG_VFX.aura(s, CGC.green)),
            cgSelf('d.rain', 'pray', CG_POSE.float(5), s => CG_VFX.particles(s, CGC.leaf, { n: 10 })),
        ],
        energy: [
            cgSelf('d.leaves', 'power', CG_POSE.float(6), s => CG_VFX.orbit(s, CGC.leaf, { n: 5 })),
            cgSelf('d.commune', 'summon', CG_POSE.float(6), s => CG_VFX.rune(s, CGC.gold, { ms: 900 })),
        ],
    },
    // Effects roadmap - the stormcaller: lightning at range, a charged ult
    stormcaller: {
        sword: [
            cgRanged('st.zap', 'cast', 'bolt', CGC.cyan, s => CG_VFX.orbit(s, CGC.cyan, { n: 3 }), { pose: CG_POSE.float(5) }),
            cgRanged('st.arc', 'cast', 'bolt', CGC.cyan, null, { pose: CG_POSE.float(6) }),
            cgRanged('st.ball', 'push', 'pfxball', CGC.cyan, null, { pose: CG_POSE.float(5) }),
            cgRanged('st.strike', 'summon', 'bolt', CGC.white, s => CG_VFX.flash(s, CGC.cyan, { ms: 400 }), { tier: 2, pose: CG_POSE.float(8) }),
            cgRanged('st.tempest', 'summon', 'bolt', CGC.white, s => CG_VFX.rune(s, CGC.cyan, { ms: 1000, size: 0.65 }), { tier: 3, launchMs: 150, pose: CG_POSE.float(10) }),
        ],
        skull: [
            cgRanged('st.shock', 'cast', 'bolt', CGC.cyan, null, { pose: CG_POSE.float(6) }),
            cgRanged('st.clap', 'push', 'bolt', CGC.white, s => CG_VFX.flash(s, CGC.white, { ms: 300 }), { pose: CG_POSE.float(4) }),
            cgRanged('st.chain', 'cast', 'bolt', CGC.cyan, s => CG_VFX.orbit(s, CGC.cyan, { n: 5 }), { tier: 2, pose: CG_POSE.float(8) }),
            cgRanged('st.storm', 'summon', 'bolt', CGC.white, s => CG_VFX.rune(s, CGC.blue, { ms: 1000, size: 0.65 }), { tier: 3, launchMs: 150, pose: CG_POSE.float(10) }),
        ],
        shield: [
            cgSelf('st.static', 'guard', CG_POSE.brace(0.06), s => CG_VFX.orbit(s, CGC.cyan, { n: 6 })),
            cgSelf('st.ward', 'block', CG_POSE.brace(0.08), s => CG_VFX.dome(s, CGC.cyan, { ms: 900 })),
        ],
        heart: [
            cgSelf('st.rain', 'heal', CG_POSE.float(6), s => CG_VFX.particles(s, CGC.cyan, { n: 10 })),
            cgSelf('st.renew', 'pray', CG_POSE.float(5), s => CG_VFX.aura(s, CGC.blue)),
        ],
        energy: [
            cgSelf('st.charge', 'power', CG_POSE.float(6), s => CG_VFX.orbit(s, CGC.white, { n: 6, inward: true })),
            cgSelf('st.cloud', 'summon', CG_POSE.float(6), s => CG_VFX.rune(s, CGC.cyan, { ms: 900 })),
        ],
    },
    // the alchemist: bombs, acid, smoke and tonics
    alchemist: {
        sword: [
            cgRanged('al.bomb', 'throw', 'pfxbomb', CGC.orange, null),
            cgRanged('al.flask', 'throw', 'pfxacid', CGC.green, null),
            cgMelee('al.stab', 'stab', 'dash', CGC.steel, cgSlashAt(CGC.steel, { width: 3 })),
            cgRanged('al.barrel', 'summon', 'dagger', CGC.orange, cgRingAt(CGC.orange, { r1: 0.9 }), { tier: 2 }),
            cgRanged('al.inferno', 'throw', 'pfxbomb', CGC.orange, s => CG_VFX.aura(s, CGC.orange, { pulses: 2 }), { tier: 3 }),
        ],
        skull: [
            cgRanged('al.acid', 'throw', 'pfxacid', CGC.green, null),
            cgRanged('al.cloud', 'throw', 'dagger', CGC.green, s => CG_VFX.particles(s, CGC.green, { n: 8 })),
            cgRanged('al.puddle', 'throw', 'dagger', CGC.green, null, { tier: 2 }),
            cgRanged('al.cataclysm', 'summon', 'dagger', CGC.orange, s => CG_VFX.aura(s, CGC.green, { pulses: 3 }), { tier: 3 }),
        ],
        shield: [
            cgSelf('al.smoke', 'dodge', CG_POSE.dodge(12), s => CG_VFX.afterimages(s, CGC.leaf)),
            cgSelf('al.tonic', 'drink', CG_POSE.float(4), s => CG_VFX.dome(s, CGC.leaf, { ms: 900 })),
        ],
        heart: [
            cgSelf('al.drink', 'drink', CG_POSE.float(3), cgPotionFx(0x7acf3a)),
            cgSelf('al.elixir', 'heal', CG_POSE.float(6), s => CG_VFX.aura(s, CGC.green)),
        ],
        energy: [
            cgSelf('al.brew', 'power', CG_POSE.float(6), s => CG_VFX.orbit(s, CGC.orange, { n: 5 })),
            cgSelf('al.distill', 'summon', CG_POSE.float(6), s => CG_VFX.particles(s, CGC.green, { n: 10 })),
        ],
    },
    paladin: {
        sword: [
            cgMelee('p.hammer', 'slam', 'dash', CGC.gold, cgAll(cgRingAt(CGC.gold), cgSlashAt(CGC.holy, { width: 6 }))),
            cgMelee('p.swing', 'overhead', 'dash', CGC.holy, cgSlashAt(CGC.holy, { width: 7 })),
            cgMelee('p.radiant', 'overhead', 'dash', CGC.gold, cgSlashAt(CGC.gold, { width: 6 })),
            cgMelee('p.bash', 'bash', 'charge', CGC.gold, s => CG_VFX.dome(s, CGC.gold, { ms: 700 })),
            cgRanged('p.wave', 'slam', 'pfxwave', CGC.gold, s => CG_VFX.pillar(s, CGC.holy, { ms: 700 }), { tier: 2, launchMs: 200 }),
            cgMelee('p.judgement', 'heavy', 'leap', CGC.gold, cgAll(cgSlashAt(CGC.holy, { r: 0.6, width: 10 }), cgRingAt(CGC.gold, { r1: 1.2, width: 6 })), { tier: 3, onImpact: cgGroundHit(CGC.gold, 12) }),
        ],
        skull: [
            cgMelee('p.crush', 'slam', 'dash', CGC.gold, cgAll(s => CG_VFX.pillar(s, CGC.gold, { ms: 900 }), cgRingAt(CGC.holy, { r1: 0.8 }))),
            cgRanged('p.smite', 'cast', 'smite', CGC.holy, null, { pose: CG_POSE.float(4) }),
            cgRanged('p.sunburst', 'cast', 'smite', CGC.holy, null, { tier: 2, pose: CG_POSE.float(8) }),
            cgRanged('p.holywave', 'slam', 'pfxwave', CGC.holy, cgRingAt(CGC.gold, { r1: 1 }), { tier: 2, launchMs: 200 }),
            cgRanged('p.wrath', 'summon', 'smite', CGC.gold, cgAll(s => CG_VFX.pillar(s, CGC.gold, { ms: 1000 }), s => CG_VFX.flash(s, CGC.holy, { ms: 500 })), { tier: 3, launchMs: 160, pose: CG_POSE.float(8) }),
        ],
        shield: [
            cgSelf('p.aegis', 'block', CG_POSE.brace(0.08), cgOldFx('paladin', 'shield')),
            cgSelf('p.guard', 'guard', CG_POSE.brace(0.06), cgAll(s => CG_VFX.rune(s, CGC.gold, { ms: 1000 }), s => CG_VFX.dome(s, CGC.holy, { ms: 900 }))),
        ],
        heart: [
            cgSelf('p.light', 'heal', CG_POSE.float(5), cgOldFx('paladin', 'heart')),
            cgSelf('p.prayer', 'pray', CG_POSE.kneel(3), cgAll(s => CG_VFX.pillar(s, CGC.holy, { ms: 1000 }), s => CG_VFX.particles(s, CGC.holy, { n: 10 }))),
        ],
        energy: [
            cgSelf('p.vow', 'power', CG_POSE.float(4), cgOldFx('paladin', 'energy')),
            cgSelf('p.halo', 'pray', CG_POSE.float(5), s => CG_VFX.ring(s, CGC.gold, { y: 0.12, flat: 0.3, r0: 0.2, r1: 0.7 })),
        ],
    },
};

// The ultimate: one signature move per class, always a finisher.
const CG_ULTS = {
    warrior: cgMelee('w.ult', 'heavy', 'leap', CGC.white, cgAll(s => CG_VFX.afterimages(s, CGC.steel), cgSlashAt(CGC.white, { r: 0.6, width: 11 }), cgRingAt(CGC.blue, { r1: 1.3, width: 7 })), { tier: 3, ms: 1300, onImpact: cgGroundHit(CGC.blue, 16) }),
    berserker: cgMelee('b.ult', 'spin', 'charge', CGC.red, cgAll(s => CG_VFX.aura(s, CGC.red, { ms: 1300, pulses: 5 }), cgSlashAt(CGC.red, { a0: -Math.PI, a1: Math.PI, r: 0.5, cx: 0.5, spin: 3 }), cgSlashAt(CGC.orange, { a0: -Math.PI, a1: Math.PI, r: 0.4, cx: 0.5, spin: -3 })), { tier: 3, ms: 1300, pose: CG_POSE.spin(3), onImpact: cgGroundHit(CGC.red, 14) }),
    rogue: cgMelee('r.ult', 'xslash', 'blink', CGC.purple, cgAll(s => CG_VFX.afterimages(s, CGC.shadow, { n: 5 }), ...[0, 1, 2, 3].map(i => (s, c) => CG_VFX.slash(s, i % 2 ? CGC.white : CGC.purple, { ms: c.ms, at: c.impactMs / c.ms - 0.12 + i * 0.05, a0: i % 2 ? 0.3 : -2.3, a1: i % 2 ? 2.3 : -0.3, spin: i % 2 ? -1 : 1, cx: 0.66 }))), { tier: 3, ms: 1300 }),
    // PIERCING SHOT: one heavy arrow straight through (it rained arrows)
    archer: cgRanged('a.ult', 'bow', 'pfxarrow', CGC.gold, cgAll(s => CG_VFX.rune(s, CGC.gold, { ms: 1300, size: 0.7 }), s => CG_VFX.beam(s, CGC.leaf, { ms: 900 })), { tier: 3, ms: 1300, launchMs: 140, pose: CG_POSE.draw() }),
    // ARCANE BLAST: arcane power gathered and released at the foe (it dropped a meteor)
    mage: cgRanged('m.ult', 'cast', 'pfxmissile', CGC.purple, cgAll(s => CG_VFX.rune(s, CGC.purple, { ms: 1300, size: 0.75 }), s => CG_VFX.orbit(s, CGC.purple, { n: 6, ms: 1300, inward: true })), { tier: 3, ms: 1300, launchMs: 120, pose: CG_POSE.float(12) }),
    necromancer: cgRanged('n.ult', 'summon', 'graspers', CGC.purple, cgAll(s => CG_VFX.aura(s, CGC.shadow, { ms: 1300, pulses: 5 }), s => CG_VFX.rune(s, CGC.purple, { ms: 1300, size: 0.7 })), { tier: 3, ms: 1300, launchMs: 120, pose: CG_POSE.float(10), onImpact: (s, c) => { if (c.foe && c.arena) c.arena.shoot('drain', c.arena.handPoint(s), c.arena.bodyPoint(c.foe, 0.5), 300, CGC.green); } }),
    druid: cgRanged('d.ult', 'summon', 'wave', CGC.leaf, cgAll(s => CG_VFX.rune(s, CGC.leaf, { ms: 1300, size: 0.7 }), s => CG_VFX.pillar(s, CGC.green, { ms: 1300 })), { tier: 3, ms: 1300, launchMs: 150, pose: CG_POSE.float(12) }),
    stormcaller: cgRanged('st.ult', 'summon', 'bolt', CGC.white, cgAll(s => CG_VFX.rune(s, CGC.cyan, { ms: 1300, size: 0.7 }), s => CG_VFX.flash(s, CGC.cyan, { ms: 500 })), { tier: 3, ms: 1300, launchMs: 150, pose: CG_POSE.float(12) }),
    alchemist: cgRanged('al.ult', 'throw', 'pfxbomb', CGC.orange, cgAll(s => CG_VFX.aura(s, CGC.green, { ms: 1300, pulses: 4 }), s => CG_VFX.ring(s, CGC.orange, { r1: 1.0, width: 6 })), { tier: 3, ms: 1300, launchMs: 200 }),
    paladin: cgRanged('p.ult', 'summon', 'smite', CGC.holy, cgAll(s => CG_VFX.pillar(s, CGC.gold, { ms: 1300 }), s => CG_VFX.flash(s, CGC.holy, { ms: 600 })), { tier: 3, ms: 1400, launchMs: 120, pose: CG_POSE.float(10), onImpact: cgGroundHit(CGC.gold, 14) }),
};

// --- SPELL SCHOOL MOVES (spells.js prototype) -------------------------------------------
// The school spells and ults, one move each so the picture matches the name.
// Kept out of CG_MOVES: a tile match never plays them.
const CG_SPELL_MOVES = {
    mage: [
        cgRanged('ms.meteorshower', 'summon', 'meteor', CGC.orange, cgAll(s => CG_VFX.rune(s, CGC.orange, { ms: 1300, size: 0.75 }), cgExtraShots(2, 16)), { tier: 3, ms: 1300, launchMs: 120, pose: CG_POSE.float(12) }),
        cgRanged('ms.spark', 'cast', 'pfxfireball', CGC.orange, s => CG_VFX.particles(s, CGC.orange, { n: 8, y: 0.5, rise: 0.15, spread: 0.4, ms: 500 }), { pose: CG_POSE.float(5) }),
        cgSelf('ms.flamewall', 'guard', CG_POSE.float(5), s => CG_VFX.pillar(s, CGC.orange, { ms: 1000 })),
        cgRanged('ms.firerain', 'summon', 'meteor', CGC.orange, cgAll(s => CG_VFX.rune(s, CGC.orange, { ms: 1100, size: 0.65 }), cgExtraShots(2, 14)), { tier: 2, ms: 1200, launchMs: 140, pose: CG_POSE.float(10) }),
        cgRanged('ms.freeze', 'cast', 'shard', CGC.cyan, s => CG_VFX.rune(s, CGC.cyan, { ms: 900, size: 0.6 }), { pose: CG_POSE.float(6) }),
        cgSelf('ms.icearmor', 'guard', CG_POSE.float(4), s => CG_VFX.dome(s, CGC.cyan, { ms: 900 })),
        cgRanged('ms.blizzard', 'summon', 'shard', CGC.cyan, cgAll(s => CG_VFX.rune(s, CGC.cyan, { ms: 1100, size: 0.65 }), cgExtraShots(2, 12)), { tier: 2, ms: 1200, pose: CG_POSE.float(10) }),
        cgRanged('ms.zero', 'summon', 'shard', CGC.cyan, cgAll(s => CG_VFX.rune(s, CGC.cyan, { ms: 1300, size: 0.75 }), s => CG_VFX.flash(s, CGC.cyan, { ms: 500 })), { tier: 3, ms: 1300, pose: CG_POSE.float(12) }),
        cgSelf('ms.timewarp', 'power', CG_POSE.float(6), s => CG_VFX.orbit(s, CGC.gold, { n: 6, inward: true })),
        cgRanged('ms.timestop', 'summon', 'orb', CGC.gold, cgAll(s => CG_VFX.rune(s, CGC.gold, { ms: 1300, size: 0.75 }), s => CG_VFX.flash(s, CGC.gold, { ms: 500 })), { tier: 3, ms: 1300, pose: CG_POSE.float(12) }),
    ],
};

// --- MONSTERS -----------------------------------------------------------------------
const CG_MONSTER_MOVES = {
    monster_normal: {
        attack: [
            cgMelee('mn.club', 'overhead', 'dash', 0xc9955a, cgSlashAt(0xc9955a, { width: 6 })),
            cgMelee('mn.swipe', 'backhand', 'dash', 0xc9955a, cgSlashAt(0xc9955a, { a0: 0.4, a1: 2.6, spin: -0.9, width: 5 })),
            cgMelee('mn.kick', 'kick', 'dash', CGC.orange, cgRingAt(CGC.orange, { y: 0.6, flat: 1, r1: 0.4 })),
            cgMelee('mn.smash', 'heavy', 'leap', CGC.orange, cgSlashAt(CGC.orange, { r: 0.55, width: 8 }), { tier: 2, onImpact: cgGroundHit(CGC.orange, 8) }),
        ],
        buff: [cgSelf('mn.roar', 'roar', CG_POSE.roar(), s => CG_VFX.aura(s, CGC.leaf)), cgSelf('mn.flex', 'power', CG_POSE.float(4), s => CG_VFX.particles(s, CGC.leaf, { n: 8 }))],
    },
    monster_armored: {
        attack: [
            cgMelee('ma.slam', 'slam', 'dash', 0xaab4c0, cgRingAt(0xaab4c0, { r1: 0.9, width: 6 }), { onImpact: cgGroundHit(0x8a8f96, 8) }),
            cgMelee('ma.bash', 'bash', 'charge', CGC.cyan, s => CG_VFX.dome(s, CGC.cyan, { ms: 700 })),
            cgMelee('ma.quake', 'heavy', 'leap', 0xaab4c0, cgRingAt(0xaab4c0, { r1: 1.2, width: 7 }), { tier: 2, onImpact: cgGroundHit(0x8a8f96, 14) }),
        ],
        buff: [cgSelf('ma.shell', 'block', CG_POSE.brace(0.06), s => CG_VFX.dome(s, CGC.cyan)), cgSelf('ma.guard', 'guard', CG_POSE.brace(0.05), s => CG_VFX.rune(s, CGC.cyan, { ms: 900 }))],
    },
    monster_swift: {
        attack: [
            cgMelee('ms.stab', 'stab', 'blink', CGC.orange, cgAll(s => CG_VFX.afterimages(s, CGC.red), cgSlashAt(CGC.orange, { width: 3 }))),
            cgMelee('ms.slice', 'xslash', 'slide', CGC.orange, cgAll(cgSlashAt(CGC.orange, { a0: -2.3, a1: -0.3 }), cgSlashAt(CGC.red, { a0: 0.3, a1: 2.3, spin: -0.9 }))),
            cgRanged('ms.knife', 'throw', 'pfxdagger', CGC.orange, null),
            cgMelee('ms.flurry', 'xslash', 'blink', CGC.red, cgAll(s => CG_VFX.afterimages(s, CGC.red, { n: 4 }), cgSlashAt(CGC.red, { r: 0.5 }), cgSlashAt(CGC.orange, { a0: 0.3, a1: 2.3, spin: -1 })), { tier: 2 }),
        ],
        buff: [cgSelf('ms.spin', 'spin', CG_POSE.spin(1), s => CG_VFX.particles(s, CGC.orange, { n: 8 })), cgSelf('ms.hop', 'dodge', CG_POSE.dodge(14), s => CG_VFX.afterimages(s, CGC.red))],
    },
    monster_drain: {
        attack: [
            cgRanged('md.orb', 'cast', 'pfxshadow', CGC.purple, s => CG_VFX.orbit(s, CGC.purple, { n: 4 })),
            cgRanged('md.drain', 'push', 'drain', CGC.purple, s => CG_VFX.aura(s, CGC.purple, { pulses: 2 })),
            cgRanged('md.hex', 'cast', 'bolt', CGC.purple, null),
            cgRanged('md.void', 'summon', 'beam', CGC.shadow, s => CG_VFX.rune(s, CGC.purple, { ms: 1000, size: 0.6 }), { tier: 2 }),
        ],
        buff: [cgSelf('md.feed', 'heal', CG_POSE.float(6), s => CG_VFX.aura(s, CGC.purple, { pulses: 3 })), cgSelf('md.gather', 'summon', CG_POSE.float(6), s => CG_VFX.orbit(s, CGC.purple, { n: 6, inward: true }))],
    },
    monster_boss: {
        attack: [
            cgMelee('mb.charge', 'charge', 'charge', CGC.red, cgAll(s => CG_VFX.afterimages(s, CGC.red), cgSlashAt(CGC.red, { r: 0.55, width: 8 }))),
            cgMelee('mb.axe', 'heavy', 'dash', CGC.red, cgAll(cgSlashAt(CGC.red, { r: 0.6, width: 10 }), cgRingAt(CGC.orange, { r1: 0.9 }))),
            cgRanged('mb.fire', 'push', 'pfxfireball', CGC.orange, null),
            cgRanged('mb.quake', 'slam', 'wave', CGC.orange, cgRingAt(CGC.orange, { r1: 1.1, width: 6 }), { tier: 2, launchMs: 200 }),
            cgMelee('mb.crush', 'slam', 'leap', CGC.red, cgAll(cgSlashAt(CGC.red, { r: 0.7, width: 12 }), cgRingAt(CGC.red, { r1: 1.4, width: 8 })), { tier: 3, onImpact: cgGroundHit(CGC.red, 16) }),
        ],
        // an enraged boss (under half HP) also throws meteors
        enraged: [cgRanged('mb.meteor', 'summon', 'meteor', CGC.orange, s => CG_VFX.aura(s, CGC.red, { pulses: 4 }), { tier: 2, launchMs: 150 })],
        buff: [cgSelf('mb.roar', 'roar', CG_POSE.roar(), s => { CG_VFX.aura(s, CGC.red, { pulses: 4 }); CG_VFX.particles(s, CGC.orange, { n: 10 }); }), cgSelf('mb.power', 'power', CG_POSE.float(5), s => CG_VFX.ring(s, CGC.red, { y: 0.45, flat: 1, r1: 0.9 }))],
    },
};

// --- WEAPON-TYPE MOVES ------------------------------------------------------------
// Extra attacks for what's actually in the hand (hero avatars only - see
// playClassMotion): an axe cleaves wide, a mace or hammer smashes the
// ground, a spear lunges from far, daggers flurry, a scythe reaps. They
// join the class's own list, so a warrior with a spear still fights like a
// warrior - just with some spear work mixed in.
const CG_WEAPON_MOVES = {
    axe: {
        sword: [cgMelee('wx.cleave', 'spin', 'charge', CGC.steel, cgSlashAt(CGC.steel, { a0: -2.6, a1: 2.6, spin: 1.4, r: 0.55, width: 8 })),
            cgMelee('wx.chop', 'overhead', 'leap', CGC.orange, cgAll(cgSlashAt(CGC.white, { a0: -1.9, a1: 0.2, width: 9 }), cgRingAt(CGC.orange, { r1: 0.7 })), { tier: 2, onImpact: cgGroundHit(CGC.orange, 8) })],
    },
    mace: {
        sword: [cgMelee('wm.smash', 'heavy', 'dash', CGC.steel, cgRingAt(CGC.white, { r1: 0.6 }), { onImpact: cgGroundHit(0xaab4c0, 8) }),
            cgMelee('wm.crush', 'slam', 'leap', CGC.gold, cgAll(cgRingAt(CGC.gold, { y: 0.5, flat: 1, r1: 0.9 }), cgSlashAt(CGC.gold, { a0: -1.6, a1: 0.4, width: 7 })), { tier: 2, onImpact: cgGroundHit(CGC.gold, 12) })],
    },
    spear: {
        sword: [cgMelee('ws.lunge', 'thrust', 'slide', CGC.white, cgSlashAt(CGC.white, { a0: -0.2, a1: 0.2, r: 0.7, width: 3 })),
            cgMelee('ws.vault', 'thrust', 'leap', CGC.blue, cgAll(cgSlashAt(CGC.white, { a0: -0.5, a1: 0.5, r: 0.6, width: 4 }), cgRingAt(CGC.blue, { r1: 0.5 })), { tier: 2 })],
    },
    dagger: {
        sword: [cgMelee('wd.flurry', 'stab', 'blink', CGC.purple, cgAll(cgSlashAt(CGC.white, { a0: -0.8, a1: 0.6, r: 0.4, width: 3 }), cgSlashAt(CGC.purple, { a0: 0.6, a1: -0.8, r: 0.42, width: 3, at: 0.55 })))],
    },
    scythe: {
        sword: [cgMelee('wy.reap', 'spin', 'slide', CGC.purple, cgSlashAt(CGC.purple, { a0: -2.8, a1: 1.2, spin: 1.1, r: 0.6, width: 7 }))],
        skull: [cgMelee('wy.harvest', 'backhand', 'blink', CGC.bone, cgAll(cgSlashAt(CGC.bone, { a0: 1.2, a1: -2.2, r: 0.6, width: 8 }), cgRingAt(CGC.purple, { r1: 0.6 })), { tier: 2 })],
    },
};
CG_WEAPON_MOVES.hammer = CG_WEAPON_MOVES.mace;
function cgWeaponMoves(style, action) {
    const set = CG_WEAPON_MOVES[style];
    return (set && set[action]) || [];
}

// Every move gets a readable default length: melee/ranged ~1s (impact at
// the midpoint), self moves 1s.
function cgMovesFor(classKey, action) {
    const set = CG_MOVES[classKey];
    return set ? set[action] || null : null;
}
function cgUltMove(classKey) { return CG_ULTS[classKey] || null; }
function cgMonsterMoves(charKey, kind, enraged) {
    const set = CG_MONSTER_MOVES[charKey] || CG_MONSTER_MOVES.monster_normal;
    const list = set[kind] || [];
    return enraged && set.enraged ? list.concat(set.enraged) : list;
}

// --- PIXELFX EFFECTS PER MOVE --------------------------------------------------------
// Effects roadmap Faz 2 (docs/ROADMAP-effects.md). A move listed here plays
// these live-drawn effects (pfx.js, vfx.js) instead of its vector fx/onImpact -
// but only once every sheet it names is loaded; until then (and in
// low-graphics mode) the vector effects above still play. Specs:
//   fx     effect name (vfx-recipes.js)
//   on     'foe' (feet, default) | 'foeBody' | 'self' | 'selfBody' | 'mid'
//   at     'impact' (default: its contact frame meets the game's impact)
//          | 'start' | ms after the move starts
//   scale  x the arena's pixel size (big area effects are drawn for a
//          bigger stage than our ~150px arena, so they run ~0.6)
//   ms     how long a loop (shield, aura) plays
// { noShot: true } in a list: the effect IS the projectile (a falling
// meteor, hands from the ground) - the move's vector shot doesn't fly.
// Sheets a move needs are fetched the first time its class enters a fight.
const CG_PFX_MOVES = (() => {
    const at = (fx, o) => Object.assign({ fx }, o);
    const foe = (fx, scale, o) => at(fx, Object.assign({ on: 'foe', scale }, o));
    const hit = (fx, scale, o) => at(fx, Object.assign({ on: 'foeBody', scale }, o));
    const self = (fx, scale, o) => at(fx, Object.assign({ on: 'self', scale }, o));
    const NOSHOT = { noShot: true };
    const slash = foe('melee-sword-slash'), cleave = foe('melee-heavy-cleave'), thrust = foe('melee-thrust');
    const spark = hit('impacts-hit-spark', 0.9), crit = hit('impacts-crit-hit', 0.7), blunt = hit('impacts-blunt-hit', 0.9);
    const slam = foe('impacts-ground-slam', 0.6);
    const heal = self('holy-heal'), shieldUp = self('holy-divine-shield', 1, { ms: 1100 }), charge = self('lightning-charge-up', 0.8);
    const rage = self('status-rage', 1, { ms: 1000 }), skulls = self('shadow-necro-skulls', 0.9, { ms: 1100 });
    return {
        // what the weapon in the hand adds (CG_WEAPON_MOVES)
        'wx.cleave': [cleave], 'wx.chop': [cleave, spark], 'wm.smash': [foe('melee-hammer-smash')], 'wm.crush': [foe('melee-hammer-smash'), slam],
        'ws.lunge': [thrust], 'ws.vault': [thrust, crit], 'wd.flurry': [foe('melee-dagger-flurry')],
        'wy.reap': [foe('melee-spin-slash'), spark], 'wy.harvest': [foe('melee-spin-slash'), hit('shadow-curse', 0.6)],
        // the arrow storms are their own projectiles
        'a.volley': [foe('projectiles-arrow-rain', 0.8), NOSHOT], 'a.storm': [foe('projectiles-arrow-rain-red', 0.8), NOSHOT],
        'a.crouch': [self('nature-leaf-storm', 0.8, { ms: 900 })], 'a.roll': [self('status-haste', 1, { ms: 800 })], 'a.wind': [self('nature-tornado', 0.7, { ms: 1000 })],
        'r.twirl': [self('status-haste', 1, { ms: 900 })], 'n.bonewall': [self('shadow-grasping-hands', 0.7)], 'n.veil': [self('explosions-smoke-bomb', 0.6)],
        // warrior
        'w.overhead': [slash, spark], 'w.backhand': [slash], 'w.thrust': [thrust],
        'w.bashcut': [slash, blunt], 'w.leapstrike': [cleave, slam],
        'w.heavy': [crit], 'w.uppercut': [foe('melee-uppercut')], 'w.shieldcharge': [blunt, crit],
        'w.groundbreaker': [foe('impacts-ground-slam', 0.75), foe('explosions-dirt-explosion', 0.55)],
        'w.block': [self('impacts-shield-block')], 'w.guard': [shieldUp], 'w.kneel': [heal], 'w.drink': [heal],
        'w.roar': [rage], 'w.power': [charge],
        // SHIELD SLAM: the shield takes the blow, then the ground shakes (it was a sword cleave)
        'w.ult': [at('impacts-shield-block', { on: 'selfBody', scale: 0.6 }), blunt, foe('impacts-ground-slam', 0.8), foe('explosions-dirt-explosion', 0.6)],
        // berserker
        'b.whirl': [foe('melee-spin-slash')], 'b.chop': [cleave], 'b.kick': [blunt], 'b.frenzy': [foe('melee-double-slash')],
        'b.cleave': [cleave, slam], 'b.heavy': [crit], 'b.uppercut': [foe('melee-uppercut')],
        'b.bloodspin': [foe('melee-spin-slash'), self('shadow-life-steal', 0.9)],
        'b.brace': [rage], 'b.stance': [rage], 'b.bloodlust': [rage], 'b.drink': [heal], 'b.power': [charge],
        'b.stomp': [self('impacts-ground-slam', 0.55)],
        'b.ult': [foe('melee-double-slash'), crit, rage, self('shadow-life-steal', 0.9)],
        // rogue
        'r.stab': [thrust], 'r.xslash': [foe('melee-double-slash')], 'r.backstab': [thrust, crit],
        'r.flurry': [foe('melee-dagger-flurry'), crit], 'r.gut': [slash], 'r.poison': [foe('nature-acid-splash', 0.8)],
        'r.shadowstep': [self('arcane-blink-out', 0.9, { at: 'start' }), foe('melee-double-slash')],
        'r.execution': [foe('melee-uppercut'), crit],
        'r.dodge': [self('arcane-blink-out', 0.9)], 'r.smoke': [self('explosions-smoke-bomb', 0.6)],
        'r.bandage': [heal], 'r.drink': [heal], 'r.focus': [charge],
        'r.ult': [self('explosions-smoke-bomb', 0.6, { at: 'start' }), foe('melee-dagger-flurry'), crit],
        // archer (arrows: CG_SHOTS.pfxarrow, pfx.js)
        'a.bowbash': [blunt], 'a.venom': [foe('nature-acid-splash', 0.8)], 'a.pierce': [crit, spark],
        'a.herb': [heal], 'a.drink': [heal], 'a.focus': [charge],
        'a.ult': [self('lightning-charge-up', 0.8, { at: 'start' }), crit, hit('impacts-crit-hit-teal', 0.9), hit('impacts-ricochet', 0.9)],
        // mage (fireballs: pfxfireball, ice lances: pfxshard)
        'm.spark': [at('lightning-chain-lightning', { on: 'selfBody', scale: 0.7 }), hit('lightning-zap-hit', 0.8), NOSHOT],
        'm.meteor': [foe('fire-meteor', 0.6), NOSHOT], 'm.beam': [at('arcane-arcane-beam', { on: 'selfBody', scale: 0.6, ms: 750, at: 360 }), hit('impacts-hit-spark-blue', 1.1), NOSHOT],
        'm.chain': [foe('lightning-lightning-strike', 0.55), NOSHOT], 'm.frost': [foe('ice-frost-nova', 0.6)],
        'm.barrier': [shieldUp], 'm.ward': [shieldUp], 'm.mend': [heal], 'm.pray': [heal],
        'm.channel': [charge], 'm.gather': [self('arcane-magic-circle-cast', 0.55, { at: 'start' })],
        // ARCANE BLAST: power gathers at the caster, an arcane orb flies, it bursts in stars (it dropped a meteor)
        'm.ult': [self('arcane-magic-circle-cast', 0.55, { at: 'start' }), self('arcane-spell-charge', 0.8, { at: 'start', ms: 650 }), hit('arcane-mana-burst', 1.1), foe('arcane-star-fall', 0.45)],
        // necromancer (shadow bolts: pfxshadow)
        'n.siphon': [self('shadow-life-steal', 0.9), NOSHOT], 'n.drain': [self('shadow-life-steal', 0.9), NOSHOT],
        'n.grasp': [foe('shadow-grasping-hands', 0.8), NOSHOT], 'n.graspers': [foe('shadow-grasping-hands', 0.8), NOSHOT],
        'n.doom': [foe('shadow-grasping-hands', 0.8), foe('shadow-dark-explosion', 0.55), NOSHOT],
        'n.hex': [foe('shadow-hex-sigil', 0.8), NOSHOT],
        'n.ritual': [self('shadow-hex-sigil', 0.8)], 'n.dark': [skulls], 'n.souls': [skulls], 'n.leech': [skulls],
        // SOUL SIPHON: the soul is drawn out of the foe and into the caster
        'n.ult': [foe('shadow-hex-sigil', 0.8, { at: 'start' }), at('shadow-soul-drain', { on: 'self', scale: 0.8, ms: 1100 }), self('shadow-life-steal', 0.9), NOSHOT],
        // paladin
        'p.hammer': [blunt], 'p.swing': [slash], 'p.bash': [blunt, spark], 'p.crush': [blunt, slam],
        'p.judgement': [cleave, foe('holy-smite', 0.6)],
        'p.smite': [foe('holy-smite', 0.6), NOSHOT], 'p.wrath': [foe('holy-holy-pillar', 0.6), NOSHOT],
        'p.aegis': [shieldUp], 'p.guard': [shieldUp], 'p.light': [heal], 'p.prayer': [self('holy-heal-aoe', 0.6)],
        'p.vow': [self('holy-blessing', 1, { ms: 1200 })], 'p.halo': [self('holy-blessing', 1, { ms: 1200 })],
        'p.ult': [foe('holy-holy-pillar', 0.7), at('holy-feather-burst', { on: 'selfBody', scale: 0.7 }), NOSHOT],
        // Faz 3 - new moves (visual variety: same damage as the rest of their action)
        'w.whirlwind': [foe('melee-spin-slash'), crit], 'w.hammerfall': [foe('melee-hammer-smash'), foe('impacts-ground-slam', 0.5)],
        'b.maul': [foe('melee-claw-swipe'), spark], 'b.quake': [foe('impacts-ground-slam', 0.6), foe('nature-earth-spike', 0.45)],
        'r.vanish': [self('arcane-blink-out', 0.9, { at: 'start' }), thrust, spark], 'r.toxin': [foe('nature-spore-burst', 0.6)],
        'a.ricochet': [hit('impacts-ricochet', 0.8)], 'a.snare': [foe('nature-root-snare', 0.9)], 'a.thorns': [self('nature-thorns', 0.5), NOSHOT],
        'm.spikes': [self('ice-ice-spikes', 0.45), NOSHOT], 'm.arcane': [self('arcane-arcane-missiles', 0.8), NOSHOT],
        'm.starfall': [foe('arcane-star-fall', 0.6), NOSHOT],
        'n.tendrils': [foe('shadow-shadow-tendrils', 0.6), NOSHOT], 'n.curse': [foe('shadow-curse', 0.9), NOSHOT],
        'p.radiant': [foe('melee-sword-slash-holy'), spark], 'p.sunburst': [at('holy-sunburst', { on: 'foeBody', scale: 0.7, ms: 900 }), NOSHOT],
        // Faz 7 - the druid (its spells grow out of the ground: no projectile flies)
        'd.vine': [self('nature-vine-whip', 0.7), NOSHOT], 'd.thorn': [self('nature-thorns', 0.5), NOSHOT],
        'd.snare': [foe('nature-root-snare', 0.9), NOSHOT], 'd.spike': [foe('nature-earth-spike', 0.5), NOSHOT],
        'd.tornado': [foe('nature-tornado', 0.7, { ms: 1100 }), NOSHOT],
        'd.spores': [foe('nature-spore-burst', 0.6), NOSHOT], 'd.acid': [foe('nature-acid-splash', 0.8), NOSHOT],
        'd.quake': [foe('impacts-ground-slam', 0.6), foe('nature-earth-spike', 0.45), NOSHOT],
        'd.swarm': [foe('nature-tornado', 0.7, { ms: 1000 }), foe('nature-spore-burst', 0.6), NOSHOT],
        'd.bark': [self('holy-divine-shield-bark', 1, { ms: 1100 })], 'd.leafguard': [self('nature-leaf-storm', 1, { ms: 1000 })],
        'd.bloom': [self('nature-healing-bloom', 0.8)], 'd.rain': [heal],
        'd.leaves': [self('nature-leaf-storm', 1, { ms: 1000 })], 'd.commune': [charge],
        'd.ult': [foe('nature-tornado', 0.8, { ms: 1200 }), foe('nature-earth-spike', 0.5), self('nature-healing-bloom', 0.8), NOSHOT],
        // the stormcaller
        'st.zap': [at('lightning-chain-lightning', { on: 'selfBody', scale: 0.7 }), hit('lightning-zap-hit', 0.8), NOSHOT], 'st.arc': [self('lightning-chain-lightning', 0.8), NOSHOT],
        'st.strike': [foe('lightning-lightning-strike', 0.55), NOSHOT],
        'st.tempest': [foe('lightning-storm-cloud', 0.7, { ms: 1100 }), foe('lightning-lightning-strike', 0.6), NOSHOT],
        'st.shock': [at('lightning-chain-lightning', { on: 'selfBody', scale: 0.85 }), hit('lightning-zap-hit', 0.9), NOSHOT], 'st.clap': [self('lightning-thunderclap', 0.7), NOSHOT],
        'st.chain': [self('lightning-chain-lightning', 0.9), hit('lightning-zap-hit', 0.8), NOSHOT],
        'st.storm': [foe('lightning-storm-cloud', 0.7, { ms: 1100 }), foe('lightning-lightning-strike', 0.6), NOSHOT],
        'st.static': [charge], 'st.ward': [shieldUp], 'st.rain': [heal], 'st.renew': [heal],
        'st.charge': [charge], 'st.cloud': [self('lightning-storm-cloud', 0.6, { ms: 1000 })],
        'st.ult': [self('lightning-charge-up', 0.8, { at: 'start' }), foe('lightning-storm-cloud', 0.8, { ms: 1200 }), foe('lightning-lightning-strike', 0.65), NOSHOT],
        // the alchemist (bombs and flasks: CG_SHOTS.pfxbomb / pfxacid)
        'al.stab': [thrust, spark], 'al.barrel': [foe('explosions-barrel-explosion', 0.5), NOSHOT],
        'al.inferno': [foe('explosions-barrel-explosion', 0.5)],
        'al.cloud': [foe('nature-poison-cloud', 0.6, { ms: 1100 }), NOSHOT], 'al.puddle': [foe('nature-toxic-puddle', 0.7, { ms: 1200 }), NOSHOT],
        'al.cataclysm': [foe('explosions-barrel-explosion', 0.55), foe('nature-poison-cloud', 0.6, { ms: 1100 }), NOSHOT],
        'al.smoke': [self('explosions-smoke-bomb', 0.6)], 'al.tonic': [shieldUp],
        'al.drink': [heal], 'al.elixir': [self('nature-healing-bloom', 0.8)],
        'al.brew': [charge], 'al.distill': [self('nature-spore-burst', 0.5)],
        'al.ult': [foe('nature-poison-cloud', 0.7, { ms: 1200 }), heal],
        // spell schools (CG_SPELL_MOVES)
        'ms.meteorshower': [self('arcane-magic-circle-cast', 0.55, { at: 'start' }), foe('fire-meteor', 0.7), foe('fire-meteor', 0.5, { at: 520 }), foe('fire-meteor', 0.55, { at: 760 }), NOSHOT],
        'ms.spark': [hit('impacts-hit-spark-orange', 0.9), hit('status-burning', 1.0, { ms: 900 })],
        'ms.flamewall': [at('fire-flame-pillar', { on: 'mid', scale: 0.5 }), self('fire-fire-ring', 0.6)], // the wall stands between the two
        'ms.firerain': [foe('fire-meteor', 0.5), foe('fire-meteor', 0.45, { at: 480 }), foe('fire-meteor', 0.5, { at: 700 }), NOSHOT],
        'ms.freeze': [hit('ice-freeze', 1.0), NOSHOT],
        'ms.icearmor': [self('ice-ice-crystal', 1.1, { ms: 1000 }), at('impacts-shield-block', { on: 'selfBody', scale: 0.7 })], // a blue ice ward, not the holy gold one
        'ms.blizzard': [foe('ice-blizzard-vortex', 0.9, { ms: 1200 }), foe('ice-icicle-fall', 0.6), NOSHOT],
        'ms.zero': [self('arcane-magic-circle-cast', 0.55, { at: 'start' }), foe('ice-frost-nova', 0.8), hit('ice-freeze', 1.1), foe('ice-icicle-fall', 0.7), NOSHOT],
        'ms.timewarp': [self('arcane-time-stop', 0.7)],
        'ms.timestop': [self('arcane-magic-circle-cast', 0.55, { at: 'start' }), foe('arcane-time-stop', 1.0), hit('arcane-mana-burst', 0.9), NOSHOT],
        // Faz 5 - monsters (they stand on the right: pfx.js mirrors everything for them)
        'mn.club': [foe('melee-heavy-cleave'), blunt], 'mn.swipe': [foe('melee-claw-swipe')], 'mn.kick': [blunt],
        'mn.smash': [foe('melee-hammer-smash'), foe('impacts-ground-slam', 0.5)], 'mn.roar': [rage], 'mn.flex': [charge],
        'ma.slam': [foe('impacts-ground-slam', 0.55)], 'ma.bash': [blunt, foe('impacts-shield-block')],
        'ma.quake': [foe('impacts-ground-slam', 0.7), foe('nature-earth-spike', 0.45)],
        'ma.shell': [shieldUp], 'ma.guard': [self('impacts-shield-block')],
        'ms.stab': [thrust], 'ms.slice': [foe('melee-double-slash')],
        'ms.flurry': [foe('melee-dagger-flurry'), crit], 'ms.spin': [self('status-haste', 1, { ms: 900 })], 'ms.hop': [self('arcane-blink-out', 0.9)],
        'md.drain': [self('shadow-life-steal', 0.9), NOSHOT], 'md.hex': [foe('shadow-curse', 0.9), NOSHOT],
        'md.void': [foe('shadow-shadow-tendrils', 0.6), NOSHOT], 'md.feed': [skulls], 'md.gather': [self('shadow-hex-sigil', 0.8)],
        'mb.charge': [foe('melee-heavy-cleave'), crit], 'mb.axe': [foe('melee-heavy-cleave'), slam],
        'mb.quake': [foe('impacts-ground-slam', 0.75), foe('explosions-dirt-explosion', 0.5), NOSHOT],
        'mb.crush': [foe('melee-hammer-smash'), foe('impacts-ground-slam', 0.8)],
        'mb.meteor': [foe('fire-meteor', 0.65), NOSHOT], 'mb.roar': [rage], 'mb.power': [self('fire-fire-ring', 0.5)],
    };
})();
