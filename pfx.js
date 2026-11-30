// --- EFFECTS IN THE ARENA ------------------------------------------------------------
// Puts the live-drawn effects (vfx.js draws them, vfx-recipes.js says what
// each looks like) into the combat arena (arena.js): moves, projectiles,
// statuses, gear, loot, deaths, level-ups. Until v1.65 the same names
// played baked pixel-art sheets (assets/fx/, tools/make_pixelfx.mjs - kept
// as a backup, the game no longer loads them).
//
// Never in the way of the game: if a device can't run the shaders
// (VFX.broken), and in low-graphics mode, pfxPlay returns null and callers
// do their old vector effect or nothing. Timing runs on the arena's
// tweens, so a hit-stop freezes these too.

// Contacts show this many ms before the game's impact: the impact freezes
// the picture (hit-stop), and it must freeze ON the explosion.
const PFX_LEAD = 45;

const PFX = { on: {} }; // on: effects a test world switched on (see pfxReady)

// px per unit: an effect is drawn for a fighter 48 units tall; ours fill
// the arena slot (~120 px on a phone, ~150 on a desktop) - match them.
function pfxScale(arena) {
    const f = arena && arena.fighters && arena.fighters[0];
    const h = (f && f.size && f.size[1]) || 120;
    return Math.max(1.5, Math.min(5, h / 48)); // up to 5 on the wide-screen arena
}

// Test worlds set PFX_NO_PRELOAD (tests/world-prelude.js): they play the
// light vector effects except those a test asks for with pfxLoad - dozens
// of worlds each running heavy shaders in software made the CI runner crawl.
function pfxReady(name) {
    return vfxHas(name) && (!(typeof window !== 'undefined' && window.PFX_NO_PRELOAD) || !!PFX.on[name]);
}
function pfxLoad(name) {
    if (vfxHas(name)) PFX.on[name] = true;
    return Promise.resolve(vfxHas(name));
}

// The arena's layer behind the fighters (smoke columns, ground fire).
function pfxBackLayer(arena) {
    if (!arena.pfxBack) {
        arena.pfxBack = new PIXI.Container();
        arena.root.addChildAt(arena.pfxBack, arena.root.getChildIndex(arena.fighterLayer));
    }
    return arena.pfxBack;
}

// Plays effect `name` at (x, y) in arena space. o: { ms (default: its own
// length), flip, scale (x pfxScale), body ((x, y) is mid-body, not the
// feet), reach (px to the foe, for effects that run across the arena),
// skipMs, color (cast-* effects), onT(t, inst) each frame, onDone }.
// Returns the instance ({ front, back } containers), or null if it can't
// play right now - the caller then does its old effect instead.
function pfxPlay(arena, name, x, y, o) {
    o = o || {};
    if (!arena || !pfxReady(name) || !cgEffectsEnabled()) return null;
    const d = VFX_TIMES[name], scale = o.scale || 1, k = pfxScale(arena) * scale;
    // skipMs: start this far into the effect (its contact comes later than
    // the game's impact - play it from where it lines up)
    const skip = Math.min(d.ms * 0.5, Math.max(0, o.skipMs || 0)); // never more than half of it
    const ms = o.ms || Math.max(1, d.ms - skip);
    const inst = vfxBuild(name, {
        // a loop is drawn for as long as it plays, the rest keep their own pace
        ms: d.loop ? ms + skip : d.ms, hit: d.hit, loop: d.loop, tx: d.tx,
        scale, body: !!o.body, reach: o.reach ? o.reach / k : 0, color: o.color,
    });
    if (!inst) return null;
    inst.name = name;
    for (const c of [inst.front, inst.back]) { c.position.set(x, y); c.scale.set(o.flip ? -k : k, k); }
    arena.pfxLive = (arena.pfxLive || 0) + 1; // effects playing right now (tests, debugging)
    if (inst.back.children.length) pfxBackLayer(arena).addChild(inst.back);
    arena.fxLayer.addChild(inst.front);
    inst.frame(skip);
    arena._tween(ms, t => { vfxGauge(); inst.frame(t * ms + skip); if (o.onT) o.onT(t, inst); arena.dirty = true; }, () => {
        inst.destroy();
        arena.pfxLive--;
        if (o.onDone) o.onDone();
    });
    return inst;
}

// Where the ground is under a point: the feet of the fighter nearest to it.
function pfxGroundUnder(arena, pt) {
    let best = null, bd = Infinity;
    (arena.fighters || []).forEach(f => {
        if (!f.portraitSprite) return;
        const p = arena.bodyPoint(f, 0), dd = Math.abs(p.x - pt.x);
        if (dd < bd) { bd = dd; best = p; }
    });
    return best ? { x: pt.x, y: best.y } : pt;
}

// --- moves -------------------------------------------------------------------------
// Which move plays which effects is data: moves.js CG_PFX_MOVES maps a move
// id to a list of specs { fx: effect name, on: 'foe' | 'self' | 'foeBody' |
// 'selfBody' | 'mid', at: 'impact' (default: the effect's own contact
// lands on the game's impact) | 'start' | ms, ms (how long a loop plays),
// scale }. CombatStage._perform (graphics.js) plays them INSTEAD of the
// move's vector fx, and keeps the vector fx when they can't run (a shader
// problem; low graphics plays neither).

function pfxSpecsFor(move) {
    return (move && typeof CG_PFX_MOVES !== 'undefined' && CG_PFX_MOVES[move.id]) || null;
}
function pfxNamesOf(specs) { return (specs || []).filter(s => s.fx).map(s => s.fx); }
// the move's effect is its own projectile (meteor, hands from the ground)
function pfxNoShot(move) { return (pfxSpecsFor(move) || []).some(s => s.noShot); }

function pfxMoveReady(move) {
    const specs = pfxSpecsFor(move);
    return !!specs && pfxNamesOf(specs).every(pfxReady);
}

function pfxPointFor(stage, ctx, on) {
    const arena = ctx.arena, foe = ctx.foe || stage;
    switch (on) {
        case 'self': return arena.bodyPoint(stage, 0);
        case 'selfBody': return arena.bodyPoint(stage, 0.5);
        case 'foeBody': return arena.bodyPoint(foe, 0.5);
        case 'mid': { const a = arena.bodyPoint(stage, 0), b = arena.bodyPoint(foe, 0); return { x: (a.x + b.x) / 2, y: Math.max(a.y, b.y) }; }
        default: return arena.bodyPoint(foe, 0);
    }
}

// Plays a move's specs (see above). Returns false if it couldn't.
function pfxRunMove(move, stage, ctx) {
    const arena = ctx.arena;
    if (!arena || !cgEffectsEnabled() || !pfxMoveReady(move)) return false;
    const f = stage.facing || 1, k = pfxScale(arena);
    pfxSpecsFor(move).forEach(spec => {
        if (!spec.fx) return;
        const d = VFX_TIMES[spec.fx], on = spec.on || 'foe', hitMs = d.hit || 0;
        const at = spec.at === 'start' ? 0 : typeof spec.at === 'number' ? spec.at : Math.max(0, ctx.impactMs - PFX_LEAD - hitMs);
        const skipMs = spec.at === undefined || spec.at === 'impact' ? Math.max(0, hitMs - ctx.impactMs + PFX_LEAD) : 0;
        arena.pfxLive = (arena.pfxLive || 0) + 1; // scheduled counts as playing
        arena.after(Math.max(1, at), () => {
            arena.pfxLive--;
            if (stage.dead && !on.startsWith('foe')) return;
            const p = pfxPointFor(stage, ctx, on), foeAt = ctx.foe ? arena.bodyPoint(ctx.foe, 0) : null;
            let x = p.x;
            // a caster->target effect (a slash): put its target on the foe
            if (d.tx && on.startsWith('foe')) x -= d.tx * k * (spec.scale || 1) * f;
            pfxPlay(arena, spec.fx, x, p.y, {
                flip: f < 0, scale: spec.scale, ms: spec.ms, skipMs, body: on.endsWith('Body'),
                // one that starts on the caster reaches all the way to the foe
                reach: on.startsWith('self') && foeAt ? Math.abs(foeAt.x - p.x) : 0,
            });
        });
    });
    return true;
}

// A caster's circle / light / aura in the move's own color (graphics.js
// CG_VFX.rune, pillar, aura). False: they draw their vector version.
function pfxCast(stage, name, color, ms, scale) {
    if (!stage.arena || !stage.portraitSprite) return false;
    const p = stage.arena.bodyPoint(stage, 0);
    return !!pfxPlay(stage.arena, name, p.x, p.y, { color, scale, flip: (stage.facing || 1) < 0 });
}

// --- projectiles --------------------------------------------------------------------
// A projectile: `ball` (a loop facing right, its middle on the flight
// path) flies from -> to on an arc, turned along its path, and `blast`
// plays where it lands ('ground': at the target's feet, 'hit': on the
// point itself). Same contract as every CG_SHOTS kind (arena.js): arrive in
// `ms`, then onHit. Falls back to the vector shot `fallback` (arena.js).
const PFX_SHOT_FX = {}; // the effects each kind needs

function pfxShot(kind, o) {
    PFX_SHOT_FX[kind] = [o.ball, o.blast];
    CG_SHOTS[kind] = function (arena, from, to, ms, color, onHit) {
        if (!pfxReady(o.ball) || !pfxReady(o.blast) || !cgEffectsEnabled()) {
            return CG_SHOTS[o.fallback](arena, from, to, ms, color, onHit);
        }
        const flip = to.x < from.x;
        let prev = from;
        const ball = pfxPlay(arena, o.ball, from.x, from.y, {
            ms, flip, body: true, scale: o.ballScale || 1,
            onT: (t, inst) => {
                const p = cgArc(from, to, t, o.arc === undefined ? 20 : o.arc);
                const a = Math.atan2(p.y - prev.y, p.x - prev.x);
                if (t > 0 && o.turn !== false) inst.front.rotation = inst.back.rotation = flip ? a - Math.PI : a;
                inst.front.position.set(p.x, p.y); inst.back.position.set(p.x, p.y);
                prev = p;
            },
        });
        if (!ball) return CG_SHOTS[o.fallback](arena, from, to, ms, color, onHit);
        arena.after(Math.max(1, ms - PFX_LEAD), () => {
            const g = o.blastAt === 'hit' ? to : pfxGroundUnder(arena, to);
            if (!pfxPlay(arena, o.blast, g.x, g.y, { flip, scale: o.blastScale || 1, body: o.blastAt === 'hit' })) arena.impact(to.x, to.y, color, 1);
        });
        arena.after(ms, () => {
            if (o.shake) arena.shake(o.shake, 250);
            if (onHit) onHit();
        });
    };
}

if (typeof CG_SHOTS !== 'undefined') {
    pfxShot('pfxfireball', { ball: 'fire-fireball', blast: 'explosions-small-explosion', fallback: 'fireball', ballScale: 0.75, blastScale: 0.65, shake: 5 });
    pfxShot('pfxmissile', { ball: 'arcane-missile', blast: 'arcane-mana-burst', fallback: 'orb', arc: 16, blastAt: 'hit', ballScale: 0.85, blastScale: 0.5 });
    pfxShot('pfxdagger', { ball: 'projectiles-dagger', blast: 'impacts-hit-spark', fallback: 'dagger', arc: 6, blastAt: 'hit', ballScale: 0.9, blastScale: 0.8 });
    pfxShot('pfxvenom', { ball: 'projectiles-dagger-venom', blast: 'impacts-hit-spark-green', fallback: 'dagger', arc: 6, blastAt: 'hit', ballScale: 0.9, blastScale: 0.8 });
    pfxShot('pfxbone', { ball: 'projectiles-bone', blast: 'impacts-blunt-hit', fallback: 'dagger', arc: 26, turn: false, blastAt: 'hit', ballScale: 0.9, blastScale: 0.7 });
    pfxShot('pfxaxe', { ball: 'projectiles-axe', blast: 'impacts-crit-hit', fallback: 'dagger', arc: 24, turn: false, blastAt: 'hit', blastScale: 0.6, shake: 4 });
    pfxShot('pfxpierce', { ball: 'projectiles-arrow', blast: 'impacts-hit-spark-green', fallback: 'beam', arc: 0, blastAt: 'hit', ballScale: 1.4, blastScale: 1.1 });
    pfxShot('pfxwave', { ball: 'holy-wave', blast: 'impacts-hit-spark-yellow', fallback: 'wave', arc: 0, turn: false, blastAt: 'hit', blastScale: 1.3, shake: 3 });
    pfxShot('pfxarrow', { ball: 'projectiles-arrow', blast: 'impacts-hit-spark', fallback: 'arrow', arc: 14, blastAt: 'hit', ballScale: 0.9, blastScale: 0.8 });
    pfxShot('pfxshard', { ball: 'ice-ice-lance', blast: 'ice-ice-shatter', fallback: 'shard', arc: 0, blastAt: 'hit', ballScale: 0.7, blastScale: 0.6 });
    pfxShot('pfxball', { ball: 'lightning-ball-lightning', blast: 'lightning-zap-hit', fallback: 'bolt', arc: 10, turn: false, ballScale: 0.5, blastAt: 'hit', blastScale: 0.8 });
    pfxShot('pfxbomb', { ball: 'pickups-potion', blast: 'explosions-small-explosion', fallback: 'fireball', arc: 40, turn: false, ballScale: 0.6, blastScale: 0.55, shake: 4 });
    pfxShot('pfxacid', { ball: 'pickups-potion-acid', blast: 'nature-acid-splash', fallback: 'orb', arc: 40, turn: false, ballScale: 0.6, blastScale: 0.8 });
    pfxShot('pfxshadow', { ball: 'shadow-void-orb', blast: 'shadow-dark-explosion', fallback: 'orb', arc: 16, turn: false, ballScale: 0.4, blastScale: 0.5, shake: 3 });
}

// --- rare gear and loot (effects roadmap Faz 4) ---------------------------------------
// Every hit of a weapon better than white throws sparks in its rarity's
// color; a unique's passive (items.js triggerPassiveHook -> cgGearProc)
// plays its own signature effect on the wearer; a loot drop gets a chest
// and a beam in the item's rarity color (confetti for the legendaries).

const PFX_RARITY_SPARK = {
    blue: ['impacts-hit-spark-blue'], yellow: ['impacts-hit-spark-yellow'], green: ['impacts-hit-spark-green'],
    orange: ['impacts-hit-spark-orange'], red: ['impacts-hit-spark-red', 'impacts-crit-hit'], teal: ['impacts-hit-spark-teal', 'impacts-crit-hit-teal'],
};

// Signature effect per unique item (items.js UNIQUE_LEGENDARIES ids); any
// other unique falls back to its rarity's default.
const PFX_UNIQUE_FX = {
    uniq_nights_lament: ['shadow-life-steal', 0.8], uniq_shield_of_eternity: ['holy-divine-shield', 1], uniq_oracles_crown: ['arcane-mana-burst', 0.45],
    uniq_dragonheart_plate: ['fire-fire-ring', 0.5], uniq_storm_eagle_pauldrons: ['lightning-charge-up', 0.7], uniq_butchers_claws: ['shadow-life-steal', 0.8],
    uniq_windwalkers: ['status-haste', 1], uniq_ring_of_ancient_wisdom: ['arcane-magic-circle-cast', 0.45],
    uniq_world_eater: ['shadow-dark-explosion', 0.4], uniq_the_last_wall: ['holy-divine-shield', 1.1], uniq_starfall_helm: ['arcane-star-fall', 0.45],
    uniq_titans_hide: ['impacts-shield-block', 1], uniq_doomwings: ['fire-fire-ring', 0.55], uniq_the_throatreaver: ['impacts-crit-hit', 0.7],
    uniq_timestep_striders: ['status-haste', 1], uniq_eternity_core: ['arcane-mana-burst', 0.5],
    uniq_whisper_of_the_void: ['shadow-hex-sigil', 0.6], uniq_shattered_time_aegis: ['holy-divine-shield', 1], uniq_astral_sight: ['arcane-star-fall', 0.45],
    uniq_shroud_of_shadows: ['explosions-smoke-bomb', 0.5], uniq_cosmic_wings: ['holy-feather-burst', 0.6], uniq_soul_rending_claws: ['shadow-life-steal', 0.8],
    uniq_voidstep: ['arcane-blink-out', 0.9], uniq_eye_of_infinity: ['arcane-magic-circle-cast', 0.45],
};
const PFX_UNIQUE_DEFAULT = { orange: ['holy-feather-burst', 0.5], red: ['impacts-crit-hit', 0.7], teal: ['arcane-mana-burst', 0.45], green: ['holy-heal', 1] };
function pfxUniqueFx(item) {
    if (!item) return null;
    return PFX_UNIQUE_FX[item.base_id || item.baseId] || PFX_UNIQUE_DEFAULT[item.rarity] || null;
}

// On impact of a hero's weapon blow (graphics.js _perform).
function pfxRaritySpark(stage, foe) {
    const list = PFX_RARITY_SPARK[stage.weaponRarity];
    if (!list || !foe || !stage.arena) return;
    const p = stage.arena.bodyPoint(foe, 0.55);
    list.forEach((name, i) => pfxPlay(stage.arena, name, p.x - (stage.facing || 1) * 6, p.y, { flip: (stage.facing || 1) < 0, scale: i ? 0.55 : 0.8, body: true }));
}

// A unique's passive fired: its signature on my fighter (graphics.js cgGearProc).
function pfxGearProc(stage, item) {
    const sig = pfxUniqueFx(item);
    if (!sig || !stage || !stage.arena) return false;
    if (!pfxReady(sig[0])) return false;
    const a = stage.arena, body = sig[0] === 'holy-feather-burst', p = a.bodyPoint(stage, body ? 0.5 : 0);
    const foe = (a.fighters || []).find(f => f !== stage && f.portraitSprite && (f.facing || 1) !== (stage.facing || 1));
    return !!pfxPlay(a, sig[0], p.x, p.y, {
        flip: (stage.facing || 1) < 0, scale: sig[1], body, ms: VFX_TIMES[sig[0]].loop ? 1000 : undefined,
        reach: foe ? Math.abs(a.bodyPoint(foe, 0).x - p.x) : 0,
    });
}

// A loot drop where the foe stood (graphics.js cgLootBeam). False:
// the vector beam plays instead.
function pfxLootBeam(stage, rarityKey) {
    const beam = 'pickups-loot-beam-' + rarityKey;
    if (!stage || !stage.arena || !vfxHas(beam)) return false;
    const big = ['orange', 'red', 'teal', 'green'].indexOf(rarityKey) !== -1;
    const need = [beam, 'pickups-chest-open'].concat(big ? ['ui-confetti'] : []);
    if (!need.every(pfxReady)) return false;
    const a = stage.arena, p = a.bodyPoint(stage, 0);
    pfxPlay(a, 'pickups-chest-open', p.x, p.y, { scale: 0.6 });
    a.after(500, () => pfxPlay(a, beam, p.x, p.y, { scale: big ? 0.9 : 0.75, ms: 2200 }));
    if (big) a.after(650, () => pfxPlay(a, 'ui-confetti', p.x, p.y - 20, { scale: 0.6 }));
    return true;
}

// --- monsters, deaths, level-ups (effects roadmap Faz 5) ------------------------------

// How each kind of fighter goes down (graphics.js playDeath): a cartoon
// poof for the beasts, the drainer's soul leaving, a blast for the boss.
const PFX_DEATH = { monster_normal: 'spawn-poof', monster_swift: 'spawn-poof', monster_armored: 'spawn-poof', monster_drain: 'spawn-soul-rise', monster_boss: 'explosions-small-explosion', hero: 'spawn-soul-rise' };
function pfxDeath(stage) {
    if (!stage || !stage.arena || !cgEffectsEnabled()) return;
    const name = PFX_DEATH[stage.charKey] || PFX_DEATH.hero;
    if (!pfxReady(name)) return;
    const p = stage.arena.bodyPoint(stage, 0);
    // as the body lands; the soul leaves while it is still falling
    stage.arena.after(name === 'spawn-soul-rise' ? 620 : stage.charKey === 'monster_boss' ? 880 : 800, () => pfxPlay(stage.arena, name, p.x, p.y, { scale: name === 'explosions-small-explosion' ? 0.6 : 1 }));
}

// The boss lands at the end of its entrance (graphics.js playEntrance).
function pfxBossLanding(stage) {
    if (!stage || !stage.arena || !cgEffectsEnabled() || !pfxReady('impacts-ground-slam')) return;
    const p = stage.arena.bodyPoint(stage, 0);
    pfxPlay(stage.arena, 'impacts-ground-slam', p.x, p.y, { scale: 0.6 });
}

// My hero levelled up (characters.js charLevelUpToast): a pillar of gold
// on my fighter in the mode on screen.
function pfxLevelUp() {
    if (typeof cgGetStage !== 'function' || !cgEffectsEnabled()) return;
    if (!pfxReady('ui-level-up')) return;
    ['player-sprite', 'pvp-my-sprite', 'coop-my-sprite'].forEach(id => {
        const el = document.getElementById(id);
        if (!el || el.offsetParent === null) return;
        const st = cgGetStage(id);
        if (!st || !st.arena || !st.portraitSprite) return;
        const p = st.arena.bodyPoint(st, 0);
        pfxPlay(st.arena, 'ui-level-up', p.x, p.y, { scale: 0.75 });
    });
}

// --- town ambience (effects roadmap Faz 5) ----------------------------------------
// Fireflies drifting over the town scene (town.js #town-svg): a canvas laid
// over it, drawn through the shared renderer at ~15 fps and only while the
// town is on screen - the town has no running animation loop otherwise,
// and this one stops by itself when the town closes or low graphics is on.
const PFX_AMB = { name: 'weather-fireflies', timer: null, canvas: null, fx: null, box: null, start: 0 };

function pfxAmbientTown() {
    if (typeof PIXI === 'undefined' || typeof cgInitShared !== 'function' || !cgEffectsEnabled()) return;
    if (!document.getElementById('town-svg')) return;
    if (!pfxReady(PFX_AMB.name)) return;
    cgInitShared().then(() => {
        if (PFX_AMB.timer || !cgShared.renderer) return;
        PFX_AMB.start = performance.now();
        PFX_AMB.timer = setInterval(pfxAmbientTick, 66);
        pfxAmbientTick();
    });
}

function pfxAmbientStop() {
    clearInterval(PFX_AMB.timer);
    PFX_AMB.timer = null;
    if (PFX_AMB.canvas && PFX_AMB.canvas.parentNode) PFX_AMB.canvas.parentNode.removeChild(PFX_AMB.canvas);
}

function pfxAmbientTick() {
    const svg = document.getElementById('town-svg'), r = cgShared.renderer;
    if (!svg || svg.offsetParent === null || !cgEffectsEnabled() || !r || cgShared.lost || document.hidden) { pfxAmbientStop(); return; }
    const host = svg.parentElement;
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    let cv = PFX_AMB.canvas;
    if (!cv) {
        cv = PFX_AMB.canvas = document.createElement('canvas');
        cv.id = 'town-fx-canvas';
        cv.style.cssText = 'position:absolute; pointer-events:none; border-radius:12px;';
    }
    if (cv.parentNode !== host) host.appendChild(cv);
    const W = Math.round(svg.clientWidth), H = Math.round(svg.clientHeight), res = cgShared.resolution || 1;
    if (!W || !H) return;
    cv.style.left = svg.offsetLeft + 'px'; cv.style.top = svg.offsetTop + 'px';
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    if (cv.width !== Math.round(W * res) || cv.height !== Math.round(H * res)) { cv.width = Math.round(W * res); cv.height = Math.round(H * res); }
    if (!PFX_AMB.fx) {
        // one long loop: it never reaches its fade-out while the town is open
        PFX_AMB.fx = vfxBuild(PFX_AMB.name, { ms: 1e9, loop: true });
        if (!PFX_AMB.fx) { pfxAmbientStop(); return; }
        PFX_AMB.box = new PIXI.Container();
        PFX_AMB.box.addChild(PFX_AMB.fx.back, PFX_AMB.fx.front);
    }
    // the effect is a 320 x 180 strip along the bottom: stretched across a
    // phone, repeated side by side on a wide screen (one huge strip made
    // fireflies the size of houses)
    const copies = Math.max(1, Math.round(W / 420)), SW = Math.ceil(W / copies), k = SW / 320, box = PFX_AMB.box;
    box.scale.set(k); box.position.set(SW / 2, H - 10 * k);
    PFX_AMB.fx.frame(performance.now() - PFX_AMB.start);
    if (r.width !== SW || r.height !== H) r.resize(SW, H);
    r.render({ container: box, clear: true });
    const ctx = cv.getContext('2d'), cw = cv.width / copies;
    ctx.clearRect(0, 0, cv.width, cv.height);
    for (let n = 0; n < copies; n++) ctx.drawImage(r.canvas, n * cw, (n % 2) * -cv.height * 0.12, cw, cv.height);
}

// --- status effects (effects roadmap Faz 6, status.js) --------------------------------
// A status landing on / ticking on a fighter: its loop for a beat.
function pfxStatus(stageId, name) {
    if (typeof cgGetStage !== 'function' || !cgEffectsEnabled() || !pfxReady(name)) return;
    const el = document.getElementById(stageId);
    if (!el || el.offsetParent === null) return;
    const st = cgGetStage(stageId);
    if (!st || !st.arena || !st.portraitSprite) return;
    const p = st.arena.bodyPoint(st, 0);
    pfxPlay(st.arena, name, p.x, p.y, { scale: 1.1, ms: 900, flip: (st.facing || 1) < 0 });
}

// --- the ultimate fills up -------------------------------------------------------------
// The ultimate just became ready (graphics.js setUltReady): the board's
// five runes gather on the hero and burst.
function pfxRuneAwaken(stage) {
    if (!stage || !stage.arena || !stage.portraitSprite || !cgEffectsEnabled()) return;
    if (!pfxReady('own-rune-awaken')) return;
    const p = stage.arena.bodyPoint(stage, 0);
    pfxPlay(stage.arena, 'own-rune-awaken', p.x, p.y, { scale: 0.6 });
}
