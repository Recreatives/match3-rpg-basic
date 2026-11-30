// --- MOTION ---------------------------------------------------------------------------
// How fighters move, on top of the rigs (graphics.js CG_RIGS) and the moves
// (moves.js). A move says WHICH poses; this file gives them weight:
//   cgStrikeMap     time: a slow wind-up, a blow of ~0.1 s that is at its
//                   fastest when it lands, then the follow-through
//   cgMotionFrame   runs on every frame, after the pose is set and before it
//                   is drawn: springs (head, forearms and the weapon lag and
//                   swing past), cross-fades between moves, feet on the floor
//   cgRunCycle      steps tied to the distance covered, so feet don't slide
//   cgIdlePose      breathing, a tired stance at low health, small habits
//   cgHitBody / cgDeathBody / cgEntranceBody   whole-body reactions
// The moment a blow lands never moves: damage, sound and effects hang on
// CG_IMPACT_DELAY_MS. Low graphics plays the plain poses without cgMotionFrame.

// When each rig is fully wound up (its blow is at CG_RIG_KEYS).
const CG_RIG_WIND = { heavy: 0.35, slam: 0.35, summon: 0.35, bow: 0.45, bowA: 0.45, charge: 0.15, spin: 0.15 };

// Rig time over a move's own time (both 0..1), with the blow on `target`.
function cgStrikeMap(rig, target, ms, tier) {
    const a = CG_RIG_KEYS[rig];
    if (target === null || target === undefined || a === undefined || target <= 0 || target >= 1) return t => t;
    const w = Math.min(CG_RIG_WIND[rig] || 0.3, a - 0.02);
    const s = Math.min((tier >= 3 ? 125 : tier === 2 ? 110 : 95) / ms, target * 0.45), start = target - s;
    // undoes the keys' own ease-in-out, so y * y really is the swing: it
    // speeds up all the way into the hit instead of braking before it
    const unease = x => 0.5 - Math.sin(Math.asin(1 - 2 * x) / 3);
    return t => {
        if (t <= 0) return 0;
        if (t < start) return w * (1 - Math.pow(1 - t / start, 1.5));
        if (t < target) { const y = (t - start) / s; return w + (a - w) * unease(y * y); }
        return a + (1 - a) * (t - target) / (1 - target);
    };
}

// --- the weapon arm ------------------------------------------------------------------------
// CG_RIGS turns joints away from the resting pose, but every class rests its
// weapon arm differently (a warrior's elbow is down, a berserker's axe is
// over the shoulder), so the same turn ended anywhere - mostly with the
// blade pointing at the sky when the blow landed. The weapon arm's poses
// are therefore given as they look: [time, upper arm, forearm, blade] in
// degrees, 0 = at the enemy, 90 = down, -90 = up, beyond -90 = behind the
// back. cgArmRig turns them into joint angles for the body at hand.
const CG_ARM_KEYS = {
    overhead: [[.3, -112, -150, -172], [.5, 0, -12, -8], [.62, 34, 16, 40], [.78, 42, 20, 36]],
    heavy: [[.35, -116, -160, -205], [.52, 4, -8, 0], [.64, 38, 24, 52], [.8, 46, 28, 48]],
    slam: [[.35, -112, -150, -190], [.5, 10, 0, 12], [.75, 42, 26, 48]],
    xslash: [[.3, -100, -140, -168], [.5, 8, -4, 4], [.66, 52, 56, 84], [.78, 54, 52, 76]],
    backhand: [[.3, -58, -112, -150], [.5, 4, 0, 6], [.68, 42, 30, 56]],
    uppercut: [[.3, 128, 108, 112], [.5, -8, -22, -18], [.66, -72, -84, -104], [.76, -66, -80, -96]],
    stab: [[.3, 150, 12, -4], [.45, 6, 0, 0], [.7, 12, 4, 4]],
    thrust: [[.3, 152, 14, -2], [.45, 4, 0, 0], [.7, 10, 2, 2]],
    charge: [[.15, 142, 60, -24], [.4, 8, 0, 2], [.65, 16, 6, 6]],
    spin: [[.15, 12, 0, 4], [.85, 12, 0, 4]],
    throw: [[.3, -108, -158, -176], [.47, 2, 0, 24], [.65, 46, 30, 58]],
    cast: [[.3, -64, -84, -100], [.55, 6, -14, -48], [.8, 10, -10, -54]],
    push: [[.3, 142, 40, -82], [.5, 6, -6, -58], [.8, 10, -4, -62]],
    summon: [[.35, -30, -70, -94], [.55, 58, 16, -88], [.75, 60, 18, -88]],
    pray: [[.3, -4, -62, -90], [.75, -6, -64, -90]],
    heal: [[.3, 60, -10, -86], [.75, 60, -10, -86]],
    drink: [[.3, 58, -74, -92], [.7, 54, -80, -100]],
    power: [[.2, 112, 34, -70], [.45, -34, -72, -92], [.8, -32, -72, -91]],
    victory: [[.3, -40, -78, -94], [.8, -38, -76, -90]],
};
function cgArmRig(stage, name) {
    const rig = CG_RIGS[name], keys = CG_ARM_KEYS[name], rest = stage.armRest;
    if (!rig || !keys || !rest) return rig;
    if (!stage.armRigs[name]) {
        const arm = [[0, 0]], fore = [[0, 0]], wrist = [[0, 0]], rad = Math.PI / 180;
        keys.forEach(([t, u, f, b]) => {
            // joints turn on top of the one above them; the torso's own lean stays on top of it all
            const a = (u - rest[0]) * rad, e = (f - rest[1]) * rad - a;
            arm.push([t, a]); fore.push([t, e]); wrist.push([t, (b - rest[2]) * rad - a - e]);
        });
        [arm, fore, wrist].forEach(k => k.push([1, 0]));
        stage.armRigs[name] = Object.assign({}, rig, { armR: cgKeys(arm), foreR: cgKeys(fore), wristR: cgKeys(wrist) });
    }
    return stage.armRigs[name];
}

// --- every frame ------------------------------------------------------------------------
// Each springy joint carries an extra angle. When the bones above it (chain)
// change speed, it keeps some of the old speed: gain = how much, hz = how
// fast it swings back, damp = how soon it settles, max = its largest angle.
const CG_SPRINGS = {
    torso: { chain: ['torso'], gain: 0.04, hz: 4.5, damp: 0.5, max: 0.12 },
    head: { chain: ['torso', 'head'], gain: 0.2, hz: 4.2, damp: 0.36, max: 0.28 },
    armL: { chain: ['torso', 'armL'], gain: 0.05, hz: 5, damp: 0.45, max: 0.22 },
    armR: { chain: ['torso', 'armR'], gain: 0.05, hz: 5, damp: 0.45, max: 0.22 },
    foreL: { chain: ['torso', 'armL', 'foreL'], gain: 0.1, hz: 4.6, damp: 0.36, max: 0.4 },
    foreR: { chain: ['torso', 'armR', 'foreR'], gain: 0.1, hz: 4.6, damp: 0.36, max: 0.4 },
    wristR: { chain: ['torso', 'armR', 'foreR', 'wristR'], gain: 0.13, hz: 3.8, damp: 0.32, max: 0.6 },
};
const CG_BLEND_MS = 130;

// Call right before a new move or reaction takes over: the joints glide
// from where they are now. ms 0: snap (a blow landing must be instant).
function cgBlendPose(stage, ms) {
    const M = stage.motion || (stage.motion = {});
    M.skip = 2; // the jump to the new pose is not a movement: no spring kick
    M.blend = null;
    if (!ms || cgLowGraphics) return;
    const from = {};
    Object.keys(stage.joints || {}).forEach(n => { const j = stage.joints[n]; from[n] = [j.rotation, j.position.y]; });
    M.blend = { at: cgNow(), ms, from };
}

// A shove to the springs themselves (a blow to the head, a hard landing).
function cgKickSprings(stage, power) {
    const M = stage.motion || (stage.motion = {});
    M.kick = (M.kick || 0) + power;
}

// Returns true if it changed the picture.
function cgMotionFrame(stage) {
    const J = stage.joints, M = stage.motion || (stage.motion = {});
    if (!J || !J.torso || !stage.rigInner) return false;
    const names = Object.keys(J);
    // The pose as the move / idle set it. Nobody set a joint since the last
    // frame if it still holds what this function wrote: then its pose is
    // what it was before the springs were added.
    const own = (j, key, value) => {
        const m = j.mo || (j.mo = {});
        if (m[key + 'Out'] !== value) m[key] = value;
        return m[key];
    };
    const pose = {}, poseY = {};
    names.forEach(n => { pose[n] = own(J[n], 'r', J[n].rotation); poseY[n] = own(J[n], 'y', J[n].position.y); });
    const inner = stage.rigInner;

    if (cgLowGraphics) {
        if (M.on) { // just switched: take the extras off once
            names.forEach(n => { J[n].rotation = pose[n]; J[n].position.y = poseY[n]; J[n].mo = null; });
            inner.position.set(stage.rigInnerX, 0);
            stage.motion = {};
            return true;
        }
        return false;
    }
    M.on = true;

    // --- springs (in arena time: a hit-stop holds them too)
    const now = cgNow(), dt = Math.min(0.05, Math.max(0, (now - (M.at === undefined ? now : M.at)) / 1000));
    M.at = now;
    const S = M.springs || (M.springs = {});
    let moving = false;
    if (dt > 0) {
        const last = M.last || pose, speed = {};
        names.forEach(n => { speed[n] = M.skip ? 0 : Math.max(-45, Math.min(45, (pose[n] - (last[n] === undefined ? pose[n] : last[n])) / dt)); });
        Object.keys(CG_SPRINGS).forEach(n => {
            if (!J[n]) return;
            const c = CG_SPRINGS[n], s = S[n] || (S[n] = { x: 0, v: 0, w: 0 });
            let w = 0;
            c.chain.forEach(p => { w += speed[p] || 0; });
            if (M.skip) w = s.w;
            const dw = w - s.w;
            s.w = w;
            // lag while speeding up is kept small: the blade must be on time
            s.v -= dw * c.gain * (Math.abs(w) > Math.abs(w - dw) ? 0.35 : 1) * (c.hz / 4);
            if (M.kick) s.v += M.kick * (n === 'head' ? 1 : n === 'torso' ? 0.15 : 0.5);
            const om = 2 * Math.PI * c.hz, steps = Math.max(1, Math.ceil(dt / 0.008)), h = dt / steps;
            for (let i = 0; i < steps; i++) {
                s.v += (-om * om * s.x - 2 * c.damp * om * s.v) * h;
                s.x += s.v * h;
            }
            if (Math.abs(s.x) + Math.abs(s.v) * 0.02 > 0.002) moving = true;
            else { s.x = 0; s.v = 0; }
        });
        M.last = pose;
        M.kick = 0;
        if (M.skip) M.skip--;
    }

    // --- cross-fade from the pose the last move left
    let k = 1;
    const B = M.blend;
    if (B) {
        const u = Math.min(1, (now - B.at) / B.ms);
        k = u * u * (3 - 2 * u);
        if (u >= 1) M.blend = null;
        moving = true;
    }
    names.forEach(n => {
        const j = J[n], c = CG_SPRINGS[n], s = S[n];
        let r = pose[n] + (c && s ? c.max * Math.tanh(s.x / c.max) : 0), y = poseY[n];
        if (B && B.from[n] && n !== 'cape') { r = B.from[n][0] + (r - B.from[n][0]) * k; y = B.from[n][1] + (y - B.from[n][1]) * k; }
        if (n !== 'cape') { j.rotation = r; j.position.y = y; }
        j.mo.rOut = j.rotation;
        j.mo.yOut = j.position.y;
    });

    // --- feet on the floor, and the tremble of a body caught in a hit-stop
    const real = performance.now(), px = 1 / (stage.portraitBaseScale || 1);
    let x = stage.rigInnerX;
    if (M.shock && typeof cgHitStopUntil !== 'undefined' && real < cgHitStopUntil) {
        x += (Math.floor(real / 24) % 2 ? 1 : -1) * M.shock * px;
        moving = true;
    } else if (M.shock) { M.shock = 0; moving = true; }
    if (stage.shakeX) { x += stage.shakeX * px; moving = true; }
    const dy = cgGroundOffset(stage);
    if (Math.abs(inner.position.x - x) > 0.01 || Math.abs(inner.position.y - dy) > 0.05) { inner.position.set(x, dy); moving = true; }
    return moving;
}

// How far (rig px) the whole figure must move so its lower foot touches the
// floor: legs swung apart used to leave both feet hanging in the air.
function cgGroundOffset(stage) {
    const L = stage.rigLegs, J = stage.joints;
    if (!L || !J.shinL || !J.shinR) return 0;
    let low = -Infinity;
    ['L', 'R'].forEach(sd => {
        const g = L[sd], a = J['leg' + sd].rotation, b = a + J['shin' + sd].rotation;
        const kx = g.knee[0] - g.hip[0], ky = g.knee[1] - g.hip[1], ax = g.ank[0] - g.knee[0], ay = g.ank[1] - g.knee[1];
        const y = J['leg' + sd].position.y + kx * Math.sin(a) + ky * Math.cos(a) + ax * Math.sin(b) + ay * Math.cos(b);
        low = Math.max(low, y - g.ank[1]);
    });
    return Math.max(-8, Math.min(34, -low));
}

// --- running --------------------------------------------------------------------------
// Legs and arms at `phase` (radians; a full turn = two steps), layered over
// the pose. The leg on the floor moves straight back, the other folds its
// knee and comes through. Backwards (the way home) is the same cycle turned
// back, a real back-pedal.
function cgRunCycle(stage, phase, amount) {
    const j = stage.joints;
    const leg = (sd, ph) => {
        if (j['leg' + sd]) j['leg' + sd].rotation += -0.72 * amount * Math.cos(ph);
        if (j['shin' + sd]) j['shin' + sd].rotation += amount * (0.12 + 1.25 * Math.max(0, -Math.sin(ph)));
    };
    leg('R', phase); leg('L', phase + Math.PI);
    if (j.armL) j.armL.rotation += -0.4 * amount * Math.cos(phase);
    if (j.foreL) j.foreL.rotation -= 0.3 * amount;
    if (j.torso) j.torso.rotation += 0.1 * amount;
    if (j.head) j.head.rotation -= 0.06 * amount;
}
// The phase after covering `d` px of a `total` px run: at least one full
// turn, so a short dash still takes its two steps.
function cgRunPhase(stage, d, total) {
    const stride = 200 * (stage.portraitBaseScale || 1) * 0.42;
    return (d / Math.max(1, total)) * Math.max(2 * Math.PI, Math.PI * total / stride);
}

// --- standing -------------------------------------------------------------------------
// Small habits now and then, so nobody stands like a pendulum. Each one
// returns extra angles at t (0..1); `drop` sinks the body.
const CG_HABITS = {
    look: t => { const e = cgHold(t, 0.2, 0.75); return { head: -0.16 * e, torso: -0.03 * e }; },
    nod: t => ({ head: 0.12 * CG_EASE.bump(t) }),
    shift: t => { const e = cgHold(t, 0.3, 0.7); return { torso: 0.07 * e, head: -0.05 * e, drop: 4 * e }; },
    roll: t => ({ armL: -0.22 * CG_EASE.bump(t), armR: 0.16 * CG_EASE.bump(t), head: -0.08 * Math.sin(t * 2 * Math.PI), torso: -0.04 * CG_EASE.bump(t) }),
    ready: t => { const e = cgHold(t, 0.25, 0.7); return { armR: -0.4 * e, foreR: -0.45 * e, wristR: 0.35 * Math.sin(t * 4 * Math.PI) * e, head: 0.05 * e }; },
    twirl: t => ({ armR: -0.35 * cgHold(t, 0.2, 0.8), foreR: -0.5 * cgHold(t, 0.2, 0.8), wristR: 2 * Math.PI * CG_EASE.inOut(CG_EASE.seg(t, 0.2, 0.8)) }),
};
function cgHold(t, a, b) { return CG_EASE.inOut(CG_EASE.seg(t, 0, a)) * (1 - CG_EASE.inOut(CG_EASE.seg(t, b, 1))); }

// Sets the standing pose; k eases it in after a move.
function cgIdlePose(stage, now, k) {
    const j = stage.joints, I = stage.idleStyle, ph = stage.breathPhase, M = stage.motion || (stage.motion = {});
    // low health: hunched, head down, breathing hard (eases in and out)
    const dt = Math.min(0.1, (now - (M.idleAt || now)) / 1000);
    M.idleAt = now;
    const want = stage.lowHp ? 1 : 0, tired = M.tired = (M.tired || 0) + (want - (M.tired || 0)) * Math.min(1, dt * 2.5);
    // the breath's own clock, so a change of pace doesn't make it jump
    M.breath = (M.breath === undefined ? ph : M.breath) + dt * 2 * Math.PI * (I.hz + (0.85 - I.hz) * 0.75 * tired);
    const w = M.breath, half = w * 0.5;
    const b = 0.5 + 0.5 * Math.sin(w);
    // a habit every 5-10 seconds, never while badly hurt
    let h = null;
    if (!cgLowGraphics) {
        if (!M.habitAt) M.habitAt = now + 3000 + cgRand() * 5000;
        if (!M.habit && now > M.habitAt && tired < 0.2 && k >= 1) {
            const list = ['look', 'nod', 'shift', 'roll', 'ready'].concat(stage.weaponStyle === 'dagger' ? ['twirl', 'twirl'] : []);
            const name = list[Math.floor(cgRand() * list.length)];
            M.habit = { f: CG_HABITS[name], at: now, ms: name === 'nod' ? 900 : 1900 };
        }
        if (M.habit) {
            const t = (now - M.habit.at) / M.habit.ms;
            if (t >= 1 || t < 0) { M.habit = null; M.habitAt = now + 5000 + cgRand() * 5000; } else h = M.habit.f(t);
        }
    }
    const x = n => (h && h[n]) || 0;
    stage.portraitSprite.scale.set(stage.portraitBaseScale);
    const set = (n, v) => { if (j[n]) j[n].rotation = k * (v + x(n)); };
    const deep = 1 + 0.8 * tired;
    set('torso', I.torso * Math.sin(half + 1) + tired * (0.13 + 0.03 * b));
    set('head', I.head * Math.sin(half + 2.2) + tired * (0.16 - 0.05 * b));
    set('armR', I.sway * deep * Math.sin(w + 0.9) - tired * 0.06);
    set('foreR', -I.sway * 1.3 * Math.sin(w + 1.6) + tired * 0.12);
    set('armL', -I.sway * 0.8 * deep * Math.sin(w + 0.3) - tired * 0.08);
    set('foreL', I.sway * 1.1 * Math.sin(w + 1.1));
    set('wristR', I.sway * 0.9 * Math.sin(w + 2.3));
    ['legL', 'legR', 'shinL', 'shinR'].forEach(n => { if (j[n]) j[n].rotation = 0; });
    stage._setDrop(Math.max(0, k * (I.bob * deep * b + tired * 7 + x('drop'))));
}

// --- being hit --------------------------------------------------------------------------
// The body after a blow at t (0..1): x (back, 0..1 of the push), y (up is
// negative, 0..1 of the throw), rot (backwards), sx, sy. It is already
// knocked back at t = 0, because the hit-stop freezes exactly that frame.
function cgHitBody(tier, t) {
    const seg = CG_EASE.seg;
    const jolt = Math.exp(-t * 9) * Math.cos(t * 26);
    if (tier < 3) {
        const out = 0.6 + 0.4 * CG_EASE.out(seg(t, 0, 0.1));
        const home = CG_EASE.inOut(seg(t, 0.24, 0.84));
        return { x: out * (1 - home) - 0.07 * CG_EASE.bump(seg(t, 0.74, 1)), y: 0,
            rot: 0.17 * out * (1 - home) - 0.03 * CG_EASE.bump(seg(t, 0.74, 1)), sx: 1 - 0.09 * jolt * (1 - t), sy: 1 + 0.05 * jolt * (1 - t) };
    }
    // thrown back in an arc, a bounce, a moment on the floor, back up
    const fly = 0.14 + 0.86 * CG_EASE.out(seg(t, 0, 0.34)), air = 0.12 + 0.88 * seg(t, 0, 0.32), up = CG_EASE.inOut(seg(t, 0.62, 0.96));
    const bounce = CG_EASE.bump(seg(t, 0.32, 0.46)), land = t > 0.32 ? Math.exp(-(t - 0.32) * 26) : 0;
    return { x: fly * (1 - up), y: -4 * air * (1 - air) - 0.2 * bounce, rot: (1.32 * Math.pow(CG_EASE.seg(air, 0.05, 1), 0.8) - 0.12 * bounce) * (1 - up),
        sx: 1 - 0.1 * land, sy: 1 + 0.06 * land };
}
// A body turned over by `rot` (as set on the sprite, whose pivot is the
// feet): how far to move it so it falls around its own middle, not out of
// the picture, and lies on the floor instead of half under it.
function cgLieOffset(stage, rot) {
    const s = Math.sin(rot), h = 220 * (stage.portraitBaseScale || 1);
    return { x: -s * h * 0.5 * Math.min(1, Math.abs(rot) / 0.6), y: -Math.abs(s) * h * 0.13 * Math.min(1, Math.abs(rot)) };
}
// the key each reaction rig starts from (its hardest pose)
const CG_HIT_PEAK = { flinch: 0.15, recoil: 0.15, stagger: 0.2, knockdown: 0.25 };

// --- going down ---------------------------------------------------------------------------
const CG_DEATH_MS = { monster_boss: 1400, monster_drain: 1300 };
// Same fields as above plus alpha; rot is forwards. fall = the moment (0..1)
// the body hits the floor.
const CG_DEATH_FALL = 0.64;
function cgDeathBody(kind, t) {
    const seg = CG_EASE.seg;
    if (kind === 'monster_drain') { // it was never standing on much: it comes apart upwards
        const e = CG_EASE.inOut(t);
        return { x: 0.25 * Math.sin(t * 9) * (1 - t), y: -e, rot: 0.12 * Math.sin(t * 7), sx: 1 - 0.35 * e, sy: 1 + 0.3 * e, alpha: 1 - CG_EASE.seg(t, 0.35, 1) };
    }
    const reel = CG_EASE.out(seg(t, 0, 0.2)), c = seg(t, 0.46, CG_DEATH_FALL), fall = c * c;
    const bounce = CG_EASE.bump(seg(t, CG_DEATH_FALL, CG_DEATH_FALL + 0.1));
    const shiver = kind === 'monster_boss' ? 0.18 * Math.sin(t * 120) * (1 - fall) * seg(t, 0.1, 0.4) : 0;
    return { x: 0.8 * reel * (1 - 0.6 * fall) + shiver, y: -0.3 * fall - 0.12 * bounce, rot: -0.15 * reel * (1 - c) + 1.42 * fall - 0.09 * bounce,
        sx: 1, sy: 1 - 0.05 * bounce, alpha: 1 - CG_EASE.inOut(seg(t, 0.76, 1)) };
}

// --- walking in -----------------------------------------------------------------------------
// far = how much of the way is still to go (1..0), lift (0..1, up), and how
// hard it runs. Every monster arrives in its own way.
function cgEntranceBody(kind, t) {
    if (kind === 'monster_boss') { // one leap from off screen
        const u = CG_EASE.seg(t, 0, 0.72), land = t > 0.72 ? Math.exp(-(t - 0.72) * 13) * Math.cos((t - 0.72) * 24) : 0;
        return { far: 1 - u, lift: 4 * u * (1 - u), run: 0, sx: 1 + 0.16 * land, sy: 1 - 0.16 * land, landed: t >= 0.72 };
    }
    if (kind === 'monster_swift') { // three quick hops
        const u = t * 3, n = u % 1;
        return { far: 1 - (Math.min(2, Math.floor(u)) + (t >= 1 ? 1 : CG_EASE.inOut(n))) / 3, lift: t >= 1 ? 0 : 0.35 * CG_EASE.bump(n), run: 0, sx: 1, sy: t >= 1 ? 1 : 1 - 0.1 * Math.exp(-n * 14) + 0.06 * CG_EASE.bump(n) };
    }
    if (kind === 'monster_drain') { // drifts in, fading into sight
        return { far: 1 - CG_EASE.out(t), lift: 0.16 * (1 - t) * (1 + Math.sin(t * 9)), run: 0, sx: 1, sy: 1, alpha: 0.15 + 0.85 * CG_EASE.seg(t, 0, 0.7) };
    }
    const stop = 1 - CG_EASE.seg(t, 0.75, 1);
    return { far: 1 - (t < 0.75 ? t * 1.2 : 0.9 + 0.1 * CG_EASE.out(CG_EASE.seg(t, 0.75, 1))), lift: 0, run: (kind === 'monster_armored' ? 0.55 : 0.8) * stop, sx: 1, sy: 1 };
}

// Each class celebrates in its own way (graphics.js playVictory).
const CG_VICTORY = {
    berserker: ['roar', 6], rogue: ['spin', 8], mage: ['summon', 10], necromancer: ['summon', 6], druid: ['pray', 5],
    stormcaller: ['power', 9], paladin: ['pray', 3], alchemist: ['drink', 4],
};
