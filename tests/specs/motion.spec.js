// motion.js: the weight of the fighters' movement - strike timing, the
// weapon arm, springs and cross-fades, feet on the floor, reactions.

// A fight on a clock of its own: frames exactly 16 ms apart whatever the
// machine is doing (the shared ticker is stopped and driven by hand).
async function motionWorld(ctx, cls) {
    var w = ctx.world;
    w.frame.parentNode.style.left = '0px';
    w.frame.parentNode.style.zIndex = '-1';
    w.g("cgQualitySource = 'manual'; cgLowGraphics = false; cgApplyLowGraphicsState()");
    await startSolo(w, (cls || 'warrior').toUpperCase(), { immortal: true });
    var me = w.g("cgGetStage('player-sprite')"), foe = w.g("cgGetStage('enemy-sprite')");
    await awaitInWorld(w, me.ready);
    await awaitInWorld(w, me.setAvatar(w.g('heroSpecFor')(cls || 'warrior', null, [])));
    await awaitInWorld(w, foe.setMonster('normal', 1));
    // these read poses, not pixels: drawing every frame in software is
    // what takes the CI runner a minute
    me.arena.render = function () {};
    var clock = w.win.performance.now() + 50, ticker = w.g('cgShared.ticker');
    ticker.stop();
    w.win.performance.now = function () { return clock; };
    var run = function (ms, each) {
        for (var t = 0; t < ms; t += 16) { clock += 16; ticker.update(clock); if (each) each(); }
    };
    run(3500);
    return { w: w, me: me, foe: foe, run: run };
}
function motionDone(ctx) { ctx.world.frame.parentNode.style.left = '-10000px'; }

describe('Motion: timing and poses (motion.js)', function () {
    it('a swing winds up slowly, is at its fastest as it lands, and lands on time', function (ctx) {
        var w = ctx.world, keys = w.g('CG_RIG_KEYS'), map = w.g('cgStrikeMap');
        Object.keys(keys).forEach(function (rig) {
            [1, 2, 3].forEach(function (tier) {
                [[1000, 0.48], [1400, 0.343], [1000, 0.23]].forEach(function (c) {
                    var f = map(rig, c[1], c[0], tier), last = -1;
                    for (var t = 0; t <= 1.0001; t += 0.005) {
                        var v = f(Math.min(1, t));
                        if (!(v >= last - 1e-9 && v <= 1 + 1e-9)) throw new Error(rig + ' goes backwards at ' + t + ': ' + last + ' -> ' + v);
                        last = v;
                    }
                    expect(Math.abs(f(c[1]) - keys[rig]) < 1e-6, rig + ' lands on the impact').toBe(true);
                    expect(f(0)).toBe(0);
                    expect(Math.abs(f(1) - 1) < 1e-6, rig + ' ends').toBe(true);
                });
            });
        });
        // the real arm angle, not just the map: the last 16 ms before the
        // hit cover more than any 16 ms of the wind-up
        var arm = w.g('CG_RIGS.heavy.armR'), f = map('heavy', 0.48, 1000, 2), d = function (t) { return Math.abs(arm(f(t)) - arm(f(t - 0.016))); };
        var windUp = 0;
        for (var t = 0.016; t < 0.36; t += 0.008) windUp = Math.max(windUp, d(t));
        expect(d(0.48), 'fastest at the hit').toBeGreaterThan(windUp * 1.5);
    });

    it('in every class the weapon points at the enemy when a blow lands, and starts behind the shoulder', function (ctx) {
        var w = ctx.world, keys = w.g('CG_RIG_KEYS'), classes = ['warrior', 'berserker', 'rogue', 'mage', 'necromancer', 'paladin', 'druid', 'stormcaller', 'alchemist'], checked = 0;
        classes.forEach(function (cls) {
            var rest = w.g('avPaint')(w.g('heroSpecFor')(cls, null, [])).armRest;
            expect(!!rest && rest.length === 3 && rest.every(isFinite), cls + ' resting arm').toBe(true);
            var stage = { armRest: rest, armRigs: {} };
            ['overhead', 'heavy', 'slam', 'xslash', 'backhand', 'stab', 'thrust', 'charge'].forEach(function (name) {
                var r = w.g('cgArmRig')(stage, name), blade = function (t) { return rest[2] + (r.armR(t) + r.foreR(t) + r.wristR(t)) * 180 / Math.PI; };
                var b = blade(keys[name]);
                expect(b > -30 && b < 30, cls + ' ' + name + ' blade at the blow: ' + Math.round(b)).toBe(true);
                if (/overhead|heavy|slam|xslash|backhand/.test(name)) expect(blade(0.33) < -90, cls + ' ' + name + ' wound up behind').toBe(true);
                ['armR', 'foreR', 'wristR'].forEach(function (j) { expect(r[j](0) === 0 && r[j](1) === 0, cls + ' ' + name + ' ' + j + ' rests').toBe(true); });
                checked++;
            });
        });
        expect(checked).toBe(72);
        expect(w.g('avPaint')(w.g('heroSpecFor')('archer', null, [])).armRest, 'a bow is not swung').toBe(null);
    });

    it('a hit body is already knocked back on the frame a hit-stop freezes, and always comes home', function (ctx) {
        var w = ctx.world, hit = w.g('cgHitBody');
        [1, 2, 3].forEach(function (tier) {
            var a = hit(tier, 0), z = hit(tier, 1);
            expect(tier < 3 ? a.x : -a.y, 'tier ' + tier + ' at once').toBeGreaterThan(tier < 3 ? 0.5 : 0.3);
            expect(Math.abs(z.x) + Math.abs(z.y) + Math.abs(z.rot) < 0.02, 'tier ' + tier + ' back home').toBe(true);
            for (var t = 0; t <= 1; t += 0.01) {
                var p = hit(tier, t);
                expect([p.x, p.y, p.rot, p.sx, p.sy].every(isFinite) && p.sx > 0.8 && p.sy > 0.8, 'sane').toBe(true);
            }
        });
        ['monster_normal', 'monster_swift', 'monster_armored', 'monster_drain', 'monster_boss'].forEach(function (k) {
            expect(Math.abs(w.g('cgEntranceBody')(k, 1).far) < 1e-6 && Math.abs(w.g('cgEntranceBody')(k, 1).lift) < 0.01, k + ' arrives').toBe(true);
            expect(w.g('cgEntranceBody')(k, 0).far, k + ' starts outside').toBeGreaterThan(0.99);
            expect(w.g('cgDeathBody')(k, 1).alpha, k + ' is gone').toBe(0);
            // the game moves on 1500 ms after a kill
            expect(w.g('CG_DEATH_MS')[k] || 1250, k + ' in time').toBeLessThan(1500);
        });
    });
});

describe('Motion: in a fight (motion.js)', { isolate: 'each' }, function () {
    afterEach(motionDone);

    it('the lower foot is always on the floor, whatever the legs do', async function (ctx) {
        var m = await motionWorld(ctx), rigs = m.w.g('CG_RIGS'), offset = m.w.g('cgGroundOffset'), worst = 0;
        Object.keys(rigs).forEach(function (n) {
            if (/death|knockdown/.test(n)) return; // not standing
            for (var t = 0; t <= 1; t += 0.05) {
                m.me._applyRig(rigs[n], t);
                worst = Math.max(worst, Math.abs(offset(m.me)));
            }
        });
        expect(worst, 'never at the limit of what it can fix').toBeLessThan(34);
        m.me._applyRig(rigs.heavy, 0.52);
        m.run(16);
        expect(Math.abs(m.me.rigInner.position.y - offset(m.me)), 'and it is applied').toBeLessThan(0.5);
    }, { timeout: 30000 });

    it('a move that interrupts another glides from where the arm is; a blow snaps', async function (ctx) {
        var m = await motionWorld(ctx), J = m.me.joints, find = function (id) { return m.w.g('CG_MOVES').warrior.sword.find(function (x) { return x.id === id; }); };
        m.me._perform(find('w.overhead'));
        m.run(300);
        // what was drawn (a tween sets the raw pose after the frame's picture)
        var before = J.armR.mo.rOut;
        expect(Math.abs(before), 'the arm is up').toBeGreaterThan(1);
        m.me._perform(find('w.thrust'));
        var drawn = before, jump = 0;
        m.run(160, function () { jump = Math.max(jump, Math.abs(J.armR.mo.rOut - drawn)); drawn = J.armR.mo.rOut; });
        expect(Math.abs(m.me.joints.armR.mo.r - before), 'its new pose is far away').toBeGreaterThan(0.5);
        expect(jump, 'but no frame jumps there').toBeLessThan(0.95);
        m.run(3000);
        m.foe.playHitReaction('skull', 0, 2);
        await awaitInWorld(m.w, m.foe.ready);
        m.run(48);
        expect(Math.abs(m.foe.portraitSprite.x - m.foe.baseX), 'pushed at once').toBeGreaterThan(5);
    }, { timeout: 30000 });

    it('the weapon swings on after a blow and settles; nothing is left over at rest', async function (ctx) {
        var m = await motionWorld(ctx), J = m.me.joints, peak = 0;
        expect(!!J.wristR, 'the weapon has its own joint').toBe(true);
        m.me._perform(m.w.g('CG_MOVES').warrior.sword[0]);
        m.run(900, function () { peak = Math.max(peak, Math.abs(m.me.motion.springs.wristR.x)); });
        expect(peak, 'it swung').toBeGreaterThan(0.05);
        m.run(3500);
        expect(Math.abs(m.me.motion.springs.wristR.x), 'settled').toBeLessThan(0.02);
        expect(m.me.portraitSprite.x).toBe(m.me.baseX);
        expect(m.me.activeTweens).toBe(0);
    }, { timeout: 30000 });

    it('low graphics takes the extras off and leaves the plain pose', async function (ctx) {
        var m = await motionWorld(ctx);
        m.me._perform(m.w.g('CG_MOVES').warrior.sword[0]);
        m.run(500);
        m.w.g('cgLowGraphics = true');
        m.run(2500);
        expect(m.me.rigInner.position.y).toBe(0);
        expect(m.me.rigInner.position.x).toBe(m.me.rigInnerX);
        expect(Math.abs(m.me.joints.wristR.rotation)).toBeLessThan(0.2);
        expect(!!m.me.motion.on).toBe(false);
    }, { timeout: 30000 });

    it('low health changes how a fighter stands, and it recovers', async function (ctx) {
        var m = await motionWorld(ctx), head = function () { var s = 0; m.run(1600, function () { s += m.me.joints.head.rotation; }); return s / 100; };
        var fresh = head();
        m.w.g("cgSetLowHpWarning(document.getElementById('player-hp-bar-container'), true)");
        m.run(2500);
        expect(head() - fresh, 'head down').toBeGreaterThan(0.06);
        m.w.g("cgSetLowHpWarning(document.getElementById('player-hp-bar-container'), false)");
        m.run(4000);
        expect(Math.abs(head() - fresh), 'up again').toBeLessThan(0.06);
    }, { timeout: 30000 });

    it('a fallen fighter stays in the picture and fades; the next one stands up straight', async function (ctx) {
        var m = await motionWorld(ctx), a = m.foe.arena, out = 0;
        await awaitInWorld(m.w, m.foe.playDeath());
        m.run(1000, function () {
            var b = m.foe.portraitSprite.getBounds(), mid = b.x + b.width / 2 - a.root.x;
            if (mid < 0 || mid > a.size[0]) out++;
        });
        expect(out, 'frames with its middle outside').toBe(0);
        // a new monster arrives while the old one is still fading
        await awaitInWorld(m.w, m.foe.setMonster('armored', 2));
        m.run(2500);
        expect(m.foe.dead).toBe(false);
        expect(m.foe.portraitSprite.alpha).toBe(1);
        expect(m.foe.portraitSprite.rotation).toBe(0);
        expect(m.foe.portraitSprite.x).toBe(m.foe.baseX);
    }, { timeout: 30000 });
});
