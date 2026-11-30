// Combat math: class passives/ults, defense, life steal, enemy scaling,
// minion twists, boss enrage, rewards. Table-driven wherever the game itself
// is table-driven (CLASSES, REWARD_POOL), so adding a class or a reward
// automatically gets covered.

var BASE_STATS = { sword: 6, heart: 4, shield: 5, energy: 12, skull_dmg: 25, skull_self_dmg: 12, ult_dmg: 35, lifeSteal: 0, teamHeal: 6 };

// What each class's passive is documented to add on top of BASE_STATS
// (CLASSES[..].desc / the help modal). Changing a class's balance means
// updating this table on purpose - that's the point.
var EXPECTED_PASSIVES = {
    WARRIOR: { shield: 2 },
    BERSERKER: { sword: 5, skull_dmg: 15 },
    ROGUE: { energy: 5 },
    ARCHER: {},
    MAGE: { energy: 10, ult_dmg: 25 },
    NECROMANCER: { lifeSteal: 3, skull_dmg: 8 },
    PALADIN: { shield: 3, heart: 2 },
    DRUID: { heart: 3, shield: 2 },
    STORMCALLER: { energy: 6, sword: 2 },
    ALCHEMIST: { skull_dmg: 8, heart: 2 }
};

function statsWithPassive(key) {
    var s = Object.assign({}, BASE_STATS);
    Object.keys(EXPECTED_PASSIVES[key]).forEach(function (k) { s[k] += EXPECTED_PASSIVES[key][k]; });
    return s;
}

describe('Classes', { isolate: 'each' }, function () {
    it('there are exactly 10 classes, each with passive/ultEffect/ultName', function (ctx) {
        var C = ctx.world.g('CLASSES');
        expect(Object.keys(C).sort()).toEqual(Object.keys(EXPECTED_PASSIVES).sort());
        Object.keys(C).forEach(function (k) {
            expect(typeof C[k].passive, k + '.passive').toBe('function');
            expect(typeof C[k].ultEffect, k + '.ultEffect').toBe('function');
            expect(!!C[k].ultName, k + '.ultName').toBe(true);
        });
    });

    Object.keys(EXPECTED_PASSIVES).forEach(function (key) {
        it(key + ' passive produces the documented TILE_STATS', async function (ctx) {
            await startSolo(ctx.world, key);
            expect(ctx.world.g('TILE_STATS')).toEqual(statsWithPassive(key));
        });
    });

    // The class description is the only place a player learns these
    // numbers - it silently said +35% for Berserker while the code applied
    // +25% (fixed alongside this test).
    it('every class desc states its real incoming-damage and dodge numbers', function (ctx) {
        var C = ctx.world.g('CLASSES');
        Object.keys(C).forEach(function (k) {
            var c = C[k], desc = c.desc;
            if (c.incomingDmgMult > 1) expect(desc, k).toContain('%' + Math.round((c.incomingDmgMult - 1) * 100));
            if (c.incomingDmgMult < 1) expect(desc, k).toContain('%' + Math.round((1 - c.incomingDmgMult) * 100));
            if (c.dodgeChance >= 0.2) expect(desc, k).toContain('%' + Math.round(c.dodgeChance * 100));
        });
    });
});

describe('Ultimates (solo combat context)', { isolate: 'each' }, function () {
    async function ultWith(ctx, key, setup) {
        var w = ctx.world;
        await startSolo(w, key, { level: 4 });
        w.g('enemyHP = maxEnemyHP = 500; enemyArmor = 0; playerHP = 50; maxPlayerHP = 100; playerArmor = 0; ultCharge = 100; isProcessing = false');
        if (setup) w.g(setup);
        var before = { enemyHP: w.g('enemyHP'), playerHP: w.g('playerHP'), ult: w.g('TILE_STATS.ult_dmg') };
        w.g('useUltimate()');
        return before;
    }

    it('WARRIOR: ult_dmg + current armor', async function (ctx) {
        await ultWith(ctx, 'WARRIOR', 'playerArmor = 20');
        expect(ctx.world.g('enemyHP')).toBe(500 - (35 + 20));
    });
    it('BERSERKER: double ult_dmg, costs 10 own HP', async function (ctx) {
        await ultWith(ctx, 'BERSERKER');
        expect(ctx.world.g('enemyHP')).toBe(500 - 70);
        expect(ctx.world.g('playerHP')).toBe(40);
    });
    it('ROGUE: ult_dmg + an extra turn', async function (ctx) {
        await ultWith(ctx, 'ROGUE');
        expect(ctx.world.g('enemyHP')).toBe(500 - 35);
        await ctx.world.settle(2000);
        expect(ctx.world.g('isPlayerTurn')).toBe(true);
    });
    it('ARCHER: ignores armor (ult_dmg + 2x sword)', async function (ctx) {
        await ultWith(ctx, 'ARCHER', 'enemyArmor = 1000');
        expect(ctx.world.g('enemyHP')).toBe(500 - (35 + 12));
        expect(ctx.world.g('enemyArmor')).toBe(1000);
    });
    it('MAGE: permanently grows ult_dmg by 10 per cast', async function (ctx) {
        await ultWith(ctx, 'MAGE');
        expect(ctx.world.g('enemyHP')).toBe(500 - 60); // 35 + the mage's own +25
        expect(ctx.world.g('TILE_STATS.ult_dmg')).toBe(70);
    });
    it('NECROMANCER: heals half of the damage dealt (plus life steal on it)', async function (ctx) {
        await ultWith(ctx, 'NECROMANCER');
        expect(ctx.world.g('enemyHP')).toBe(500 - 35);
        // 17 from the ult itself + floor(35 * 3%) = 1 life steal
        expect(ctx.world.g('playerHP')).toBe(50 + 17 + 1);
    });
    it('PALADIN: heals 3x heart, deals 60% ult_dmg', async function (ctx) {
        await ultWith(ctx, 'PALADIN');
        expect(ctx.world.g('playerHP')).toBe(50 + 6 * 3);
        expect(ctx.world.g('enemyHP')).toBe(500 - Math.floor(35 * 0.6));
    });
    it('DRUID: deals 80% ult_dmg and heals 1.2x heart', async function (ctx) {
        await ultWith(ctx, 'DRUID');
        expect(ctx.world.g('enemyHP')).toBe(500 - Math.floor(35 * 0.8));
        expect(ctx.world.g('playerHP')).toBe(50 + Math.floor(ctx.world.g('TILE_STATS.heart') * 1.2));
    });
    it('STORMCALLER: ult_dmg, and 30% of the ult comes straight back', async function (ctx) {
        await ultWith(ctx, 'STORMCALLER');
        expect(ctx.world.g('enemyHP')).toBe(500 - 35);
        expect(ctx.world.g('ultCharge')).toBeGreaterThanOrEqual(30);
    });
    it('ALCHEMIST: ult_dmg, heals 1.5x heart, poisons and weakens', async function (ctx) {
        await ultWith(ctx, 'ALCHEMIST');
        expect(ctx.world.g('enemyHP')).toBe(500 - 35);
        expect(ctx.world.g('playerHP')).toBe(50 + Math.floor(ctx.world.g('TILE_STATS.heart') * 1.5));
        expect(ctx.world.g('statusHas("enemy", "poison") && statusHas("enemy", "weaken")')).toBe(true);
    });
    it('ult is refused below 100% charge', async function (ctx) {
        await ultWith(ctx, 'WARRIOR', 'ultCharge = 99');
        expect(ctx.world.g('enemyHP')).toBe(500);
    });
    it('an ult that kills ends the level without passing the turn', async function (ctx) {
        await ultWith(ctx, 'BERSERKER', 'enemyHP = 10');
        expect(ctx.world.g('currentState')).toBe(ctx.world.g('STATE.GAMEOVER'));
        await ctx.world.settle(5000);
        expect(ctx.world.g('currentState')).toBe(ctx.world.g('STATE.REWARD'));
    });
});

describe('Status effects (status.js, solo)', { isolate: 'each' }, function () {
    async function fight(w, key) {
        await startSolo(w, key, { level: 4 });
        w.g('enemyHP = maxEnemyHP = 500; enemyArmor = 0; playerHP = maxPlayerHP = 200; playerArmor = 0; ultCharge = 100; isProcessing = false; currentMinionType = "normal"');
    }

    it('every class ult leaves its status on the enemy, shown as a badge', async function (ctx) {
        var w = ctx.world, want = { WARRIOR: 'stun', BERSERKER: 'bleed', ROGUE: 'poison', ARCHER: 'bleed', MAGE: 'burn', NECROMANCER: 'poison', PALADIN: 'weaken', DRUID: 'poison', STORMCALLER: 'stun', ALCHEMIST: 'weaken' };
        for (var key in want) {
            await fight(w, key);
            freezeEnemyTurn(w);
            w.g('useUltimate()');
            expect(w.g('statusHas("enemy", "' + want[key] + '")'), key + ' -> ' + want[key]).toBe(true);
            expect(w.$('enemy-status-badges').querySelectorAll('[data-status="' + want[key] + '"]').length, key + ' badge').toBe(1);
        }
    }, { timeout: 60000 }); // one fight per class (10)

    it('burning hurts the enemy at the start of its turn, through armor, and counts down', async function (ctx) {
        var w = ctx.world;
        await fight(w, 'MAGE');
        w.g('enemyArmor = 999; statusApply("enemy", "burn", 3); isPlayerTurn = true');
        w.g('endTurnLogic()');
        expect(w.g('enemyHP'), '4% of 500 through 999 armor').toBe(480);
        expect(w.g('soloStatus.enemy.burn')).toBe(2);
        expect(w.g('enemyArmor')).toBe(999);
    });

    it('a stunned enemy loses its turn: it comes straight back to the player', async function (ctx) {
        var w = ctx.world;
        await fight(w, 'WARRIOR');
        var played = 0;
        w.win.enemyPlayTurn = function () { played++; };
        w.g('statusApply("enemy", "stun", 1); isPlayerTurn = true');
        w.g('endTurnLogic()');
        await w.tick(2000);
        expect(played, 'enemy never moved').toBe(0);
        expect(w.g('isPlayerTurn')).toBe(true);
        expect(w.g('statusHas("enemy", "stun")'), 'used up').toBe(false);
    });

    it('a weakened enemy hits for a quarter less', async function (ctx) {
        var w = ctx.world;
        await fight(w, 'WARRIOR');
        w.g('statusApply("enemy", "weaken", 2); isPlayerTurn = false');
        w.g('inflictDamage("player", 100)');
        expect(w.g('playerHP')).toBe(200 - 75);
    });

    it("the soul-drainer's skulls poison you; damage over time can end the fight", async function (ctx) {
        var w = ctx.world;
        await fight(w, 'WARRIOR');
        w.g('currentMinionType = "drain"; isPlayerTurn = false; applyRPGEffects("skull", 1)');
        expect(w.g('soloStatus.player.poison')).toBe(2);
        expect(w.$('player-status-badges').querySelectorAll('[data-status="poison"]').length).toBe(1);
        w.g('enemyHP = 5; statusApply("enemy", "bleed", 3); isPlayerTurn = true; isProcessing = true');
        w.g('endTurnLogic()');
        expect(w.g('enemyHP') <= 0, 'bled out').toBe(true);
        expect(w.g('currentState')).toBe(w.g('STATE.GAMEOVER'));
    });

    it('a new fight starts clean', async function (ctx) {
        var w = ctx.world;
        await fight(w, 'WARRIOR');
        w.g('statusApply("enemy", "burn", 3); statusApply("player", "poison", 2)');
        w.g('level = 5; startLevel()');
        await w.settle(500);
        expect(w.g('Object.keys(soloStatus.enemy).length + Object.keys(soloStatus.player).length')).toBe(0);
        expect(w.$('enemy-status-badges').textContent).toBe('');
    });
});

describe('Spell schools (spells.js, prototype)', { isolate: 'each' }, function () {
    async function mage(w, school) {
        await startSolo(w, 'MAGE', { level: 4 });
        w.g('enemyHP = maxEnemyHP = 1000; enemyArmor = 0; playerHP = maxPlayerHP = 300; playerArmor = 0; isProcessing = false; isPlayerTurn = true; currentMinionType = "normal"'); w.g('selectedClass.dodgeChance = 0'); // no lucky dodge in the sums below
        if (school !== undefined) w.g('spellSetSchool(' + JSON.stringify(school) + ')');
    }

    it('without a school nothing changes: no spell bar, the class ult', async function (ctx) {
        var w = ctx.world;
        await mage(w);
        expect(w.$('spell-bar').hidden).toBe(true);
        expect(w.g('spellSchool')).toBe(null);
        w.g('updateUI()');
        expect(w.$('ult-btn').textContent).toContain('ARCANE BLAST');
        expect(w.g('spellOnPlayerMatch("sword", 1)')).toBe(0);
    });

    it('every school spell and ult plays a move of its own, with its effects baked', function (ctx) {
        var w = ctx.world, S = w.g('SPELL_SCHOOLS.MAGE'), D = w.g('VFX_RECIPES'), T = w.g('CG_PFX_MOVES'), seen = {};
        Object.keys(S).forEach(function (k) {
            S[k].spells.concat([S[k].ult]).forEach(function (sp) {
                var m = w.g('spellMoveById(' + JSON.stringify(sp.move) + ')');
                expect(!!m, k + ' ' + sp.name + ' -> ' + sp.move).toBe(true);
                (T[sp.move] || []).forEach(function (s) { if (s.fx) expect(!!D[s.fx], sp.move + ' sheet ' + s.fx).toBe(true); });
                seen[sp.move] = (seen[sp.move] || 0) + 1;
            });
        });
        // the school ults have their own picture (ARCANE BLAST's meteor was the bug)
        ['ms.meteorshower', 'ms.zero', 'ms.timestop'].forEach(function (id) { expect(seen[id], id).toBe(1); });
    });

    it('only the mage has the prototype schools', async function (ctx) {
        var w = ctx.world;
        await startSolo(w, 'WARRIOR');
        w.g('spellSetSchool("ates")');
        expect(w.g('spellSchool')).toBe(null);
        expect(w.$('spell-bar').hidden).toBe(true);
    });

    it('matches fill mana (3 / 6 / 9), the bar shows it, a spell lights up when affordable', async function (ctx) {
        var w = ctx.world;
        await mage(w, 'ates');
        expect(w.$('spell-bar').hidden).toBe(false);
        expect(w.$('spell-btn-0').disabled, 'fireball 30 - no mana yet').toBe(true);
        w.g('spellOnPlayerMatch("heart", 1); spellOnPlayerMatch("heart", 2); spellOnPlayerMatch("heart", 3)');
        expect(w.g('spellState.mana')).toBe(18);
        w.g('spellState.mana = 30; spellRender()');
        expect(w.$('spell-btn-0').disabled).toBe(false);
        expect(w.$('spell-mana-text').textContent).toContain('30');
    });

    it('Fire: a fireball hits, costs mana and ends the turn; a quick spark does not', async function (ctx) {
        var w = ctx.world;
        await mage(w, 'ates');
        freezeEnemyTurn(w);
        w.g('spellState.mana = 100; spellRender()');
        var u = w.g('TILE_STATS.ult_dmg');
        w.$('spell-btn-1').click(); // spark: quick
        expect(w.g('statusHas("enemy", "burn")')).toBe(true);
        expect(w.g('isProcessing'), 'quick - still my turn').toBe(false);
        w.$('spell-btn-0').click(); // fireball
        expect(w.g('enemyHP')).toBe(1000 - Math.round(u * 0.7));
        expect(w.g('spellState.mana')).toBe(100 - 15 - 30);
        expect(w.g('isProcessing'), 'turn is ending').toBe(true);
    });

    it('Fire: swords hit a burning enemy 20% harder; the school ult replaces the class ult', async function (ctx) {
        var w = ctx.world;
        await mage(w, 'ates');
        freezeEnemyTurn(w);
        var sword = w.g('TILE_STATS.sword');
        w.g('statusApply("enemy", "burn", 3); applyRPGEffects("sword", 1)');
        expect(w.g('enemyHP')).toBe(1000 - Math.floor(sword * 1.2));
        w.g('enemyHP = 1000; ultCharge = 100; isProcessing = false; updateUI()');
        expect(w.$('ult-btn').textContent).toContain('METEOR SHOWER');
        var u = w.g('TILE_STATS.ult_dmg');
        w.g('useUltimate()');
        expect(w.g('enemyHP')).toBe(1000 - Math.round(u * 1.8));
        expect(w.g('TILE_STATS.ult_dmg'), 'the class ult (which grows) did not run').toBe(u);
    });

    it('Fire: the flame wall softens the next two enemy hits and burns the attacker', async function (ctx) {
        var w = ctx.world;
        await mage(w, 'ates');
        w.g('spellState.flameWall = 2; isPlayerTurn = false');
        w.g('inflictDamage("player", 100)');
        expect(w.g('playerHP')).toBe(300 - 60);
        expect(w.g('statusHas("enemy", "burn")')).toBe(true);
        w.g('inflictDamage("player", 100); inflictDamage("player", 100)');
        expect(w.g('playerHP'), 'two softened, the third lands whole').toBe(300 - 60 - 60 - 100);
    });

    it('Frost: freeze makes the enemy lose its turn', async function (ctx) {
        var w = ctx.world;
        await mage(w, 'buz');
        var played = 0;
        w.win.enemyPlayTurn = function () { played++; };
        w.g('spellState.mana = 50; spellRender()');
        w.$('spell-btn-1').click();
        expect(w.g('statusHas("enemy", "freeze")')).toBe(true);
        await w.tick(3000);
        expect(played, 'enemy never moved').toBe(0);
        expect(w.g('isPlayerTurn')).toBe(true);
        expect(w.g('isProcessing')).toBe(false);
    });

    it('Frost: a slowed enemy hits 15% softer (stacks with weakness)', async function (ctx) {
        var w = ctx.world;
        await mage(w, 'buz');
        w.g('statusApply("enemy", "slow", 2); isPlayerTurn = false; inflictDamage("player", 100)');
        expect(w.g('playerHP')).toBe(300 - 85);
        w.g('playerHP = 300; statusApply("enemy", "weaken", 2); inflictDamage("player", 100)');
        expect(w.g('playerHP')).toBe(300 - Math.floor(100 * 0.85 * 0.75));
    });

    it('Arcane: energy gives extra mana, every third spell is free, time warp is quick and costs the enemy a turn', async function (ctx) {
        var w = ctx.world;
        await mage(w, 'arkan');
        var played = 0;
        w.win.enemyPlayTurn = function () { played++; };
        w.g('spellOnPlayerMatch("energy", 1)');
        expect(w.g('spellState.mana')).toBe(3 + 5);
        w.g('spellState.mana = 100; spellState.casts = 2; spellRender()');
        expect(w.$('spell-btn-2').textContent, 'the third cast shows 0').toContain('0');
        w.$('spell-btn-2').click(); // time warp, free
        expect(w.g('spellState.mana')).toBe(100);
        expect(w.g('isProcessing'), 'quick - still my turn').toBe(false);
        expect(w.g('statusHas("enemy", "stun")'), 'the enemy will lose its next turn').toBe(true);
        w.g('endTurnLogic()');
        await w.tick(3000);
        expect(played, 'the enemy waits').toBe(0);
        expect(w.g('isPlayerTurn')).toBe(true);
    });

    it('Arcane: the mana shield pays half of a hit with mana, for two enemy turns', async function (ctx) {
        var w = ctx.world;
        await mage(w, 'arkan');
        w.g('spellState.manaShield = 2; spellState.mana = 30; isPlayerTurn = false; inflictDamage("player", 40)');
        expect(w.g('playerHP')).toBe(300 - 20);
        expect(w.g('spellState.mana')).toBe(10);
        w.g('spellPlayerTurnStart(); spellPlayerTurnStart()');
        expect(w.g('spellState.manaShield')).toBe(0);
    });

    it('a new fight starts with empty mana; a spell can end the fight', async function (ctx) {
        var w = ctx.world;
        await mage(w, 'ates');
        w.g('spellState.mana = 80; level = 5; startLevel()');
        await w.settle(500);
        expect(w.g('spellState.mana')).toBe(0);
        expect(w.g('spellSchool && spellSchool.name')).toBe('Ateş');
        w.g('enemyHP = 5; enemyArmor = 0; isPlayerTurn = true; isProcessing = false; currentState = STATE.PLAYING; spellState.mana = 30; spellRender()');
        w.$('spell-btn-0').click();
        expect(w.g('currentState')).toBe(w.g('STATE.GAMEOVER'));
    });
});

describe('Damage, armor, defense', { isolate: 'each' }, function () {
    beforeEach(async function (ctx) { await startSolo(ctx.world, 'WARRIOR'); ctx.world.g('enemyHP = maxEnemyHP = 200; playerHP = maxPlayerHP = 100'); });

    it('armor absorbs damage before HP', function (ctx) {
        var w = ctx.world;
        w.g("enemyArmor = 10; inflictDamage('enemy', 25)");
        expect(w.g('enemyArmor')).toBe(0);
        expect(w.g('enemyHP')).toBe(185);
    });
    it('armor larger than the hit takes all of it', function (ctx) {
        var w = ctx.world;
        w.g("playerArmor = 30; inflictDamage('player', 25)");
        expect(w.g('playerArmor')).toBe(5);
        expect(w.g('playerHP')).toBe(100);
    });
    it('BERSERKER takes +15% incoming damage, PALADIN -10%', function (ctx) {
        var w = ctx.world;
        w.g("selectedClass = CLASSES.BERSERKER; playerArmor = 0; inflictDamage('player', 20)");
        expect(w.g('playerHP')).toBe(77);
        w.g("playerHP = 100; selectedClass = CLASSES.PALADIN; inflictDamage('player', 20)");
        expect(w.g('playerHP')).toBe(82);
    });
    it('ARCHER dodges roughly 20% of hits (seeded, 2000 rolls)', function (ctx) {
        var w = ctx.world;
        w.g('selectedClass = CLASSES.ARCHER');
        var dodged = 0;
        for (var i = 0; i < 2000; i++) if (w.g('applyDefensiveTraits(10)') === null) dodged++;
        expect(dodged / 2000).toBeGreaterThan(0.17);
        expect(dodged / 2000).toBeLessThan(0.23);
    });
    it('life steal heals a % of damage dealt on the player turn only', function (ctx) {
        var w = ctx.world;
        w.g("TILE_STATS.lifeSteal = 10; playerHP = 50; isPlayerTurn = true; inflictDamage('enemy', 40)");
        expect(w.g('playerHP')).toBe(54);
        w.g("isPlayerTurn = false; inflictDamage('enemy', 40)");
        expect(w.g('playerHP')).toBe(54);
    });
    it('heal never exceeds max HP', function (ctx) {
        var w = ctx.world;
        w.g("playerHP = 98; isPlayerTurn = true; applyRPGEffects('heart', 5)");
        expect(w.g('playerHP')).toBe(100);
    });
    it('energy match caps ult charge at 100', function (ctx) {
        var w = ctx.world;
        w.g("ultCharge = 95; isPlayerTurn = true; applyRPGEffects('energy', 3)");
        expect(w.g('ultCharge')).toBe(100);
    });
    it('enemy energy match heals the enemy by half its energy stat', function (ctx) {
        var w = ctx.world;
        w.g("enemyHP = 100; isPlayerTurn = false; applyRPGEffects('energy', 1)");
        expect(w.g('enemyHP')).toBe(100 + Math.floor(w.g('ENEMY_TILE_STATS.energy') / 2));
    });
    it('skull deals skull_dmg and recoils skull_self_dmg', function (ctx) {
        var w = ctx.world;
        w.g("enemyArmor = 0; playerArmor = 0; isPlayerTurn = true; applyRPGEffects('skull', 1)");
        expect(w.g('enemyHP')).toBe(200 - 25);
        expect(w.g('playerHP')).toBe(100 - 12);
    });
    it('match multiplier scales the effect (floor)', function (ctx) {
        var w = ctx.world;
        w.g("enemyArmor = 0; isPlayerTurn = true; applyRPGEffects('sword', 2.5)");
        expect(w.g('enemyHP')).toBe(200 - Math.floor(6 * 2.5));
    });
});

describe('Enemy scaling & minions', { isolate: 'each' }, function () {
    it('enemy stats follow BALANCE: base x power, growth per floor, the boss multiplier', function (ctx) {
        var f = ctx.world.g('getEnemyStatsForLevel'), B = ctx.world.g('BALANCE');
        var base = { sword: 4, heart: 3, shield: 4, energy: 10, skull_dmg: 15, skull_self_dmg: 8 }, want = {};
        Object.keys(base).forEach(function (k) { want[k] = Math.round(base[k] * B.enemyPower); });
        expect(f(1, false)).toEqual(want);
        expect(f(5, true).sword).toBe(Math.round(4 * (1 + 4 * B.enemyStatGrowth) * B.bossStatMult * B.enemyPower));
        for (var l = 1; l < 30; l++) expect(f(l + 1, false).skull_dmg).toBeGreaterThanOrEqual(f(l, false).skull_dmg);
    });
    it('minion types cycle normal/armored/swift/drain and every 5th level is a boss', function (ctx) {
        var f = ctx.world.g('minionTypeForLevel');
        expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(f)).toEqual(['normal', 'armored', 'swift', 'drain', 'boss', 'armored', 'swift', 'drain', 'normal', 'boss']);
    });
    it('solo and co-op use the same minion cycle', function (ctx) {
        for (var l = 1; l <= 25; l++) {
            if (l % 5 === 0) continue;
            expect(ctx.world.g('coopMinionTypeForLevel(' + l + ')'), 'level ' + l).toBe(ctx.world.g('minionTypeForLevel(' + l + ')'));
        }
    });
    it('armored minions start with 30% of max HP as armor', async function (ctx) {
        await startSolo(ctx.world, 'WARRIOR', { level: 2 });
        expect(ctx.world.g('enemyArmor')).toBe(Math.round(ctx.world.g('maxEnemyHP') * 0.3));
    });
    it('drain minions steal 15 ult charge per hit, never below 0', async function (ctx) {
        var w = ctx.world;
        await startSolo(w, 'WARRIOR', { level: 4 });
        w.g('ultCharge = 40; drainPlayerUltIfNeeded()');
        expect(w.g('ultCharge')).toBe(25);
        w.g('ultCharge = 5; drainPlayerUltIfNeeded()');
        expect(w.g('ultCharge')).toBe(0);
    });
    it('swift minions get exactly one bonus move per enemy turn', async function (ctx) {
        var w = ctx.world;
        await startSolo(w, 'WARRIOR', { level: 3 });
        var enemyMoves = 0;
        w.win.enemyPlayTurn = function () { enemyMoves++; w.g('endTurnLogic()'); };
        w.g('isPlayerTurn = true; isProcessing = true; endTurnLogic()'); // player turn ends
        await w.settle(10000);
        expect(enemyMoves).toBe(2);
        expect(w.g('isPlayerTurn')).toBe(true);
    });
    it('boss enrages exactly once at 50% HP (BALANCE.enrageMult on sword/skull)', async function (ctx) {
        var w = ctx.world;
        await startSolo(w, 'WARRIOR', { level: 5 });
        var sword = w.g('ENEMY_TILE_STATS.sword'), skull = w.g('ENEMY_TILE_STATS.skull_dmg');
        w.g('enemyHP = Math.floor(maxEnemyHP * 0.51); checkBossEnrage()');
        expect(w.g('bossEnraged')).toBe(false);
        w.g('enemyHP = Math.floor(maxEnemyHP * 0.5); checkBossEnrage(); checkBossEnrage()');
        expect(w.g('bossEnraged')).toBe(true);
        var m = w.g('BALANCE.enrageMult');
        expect(m, 'enraging makes it stronger').toBeGreaterThan(1);
        expect(w.g('ENEMY_TILE_STATS.sword')).toBe(Math.round(sword * m));
        expect(w.g('ENEMY_TILE_STATS.skull_dmg')).toBe(Math.round(skull * m));
        w.g('startLevel()');
        expect(w.g('bossEnraged')).toBe(false);
    });
    it('enemy max HP = base + per floor (BALANCE); a boss floor has its own multiplier', async function (ctx) {
        var w = ctx.world, B = w.g('BALANCE');
        await startSolo(w, 'WARRIOR', { level: 7 });
        expect(w.g('maxEnemyHP')).toBe(B.enemyHpBase + 6 * B.enemyHpPerLevel);
        await startSolo(w, 'WARRIOR', { level: 10 });
        expect(w.g('maxEnemyHP')).toBe(Math.round((B.enemyHpBase + 9 * B.enemyHpPerLevel) * B.bossHpMult));
    });
});

describe('Runs come to an end (BALANCE, v1.65)', { isolate: 'each' }, function () {
    it('past floor 10 enemies also grow by a factor, in HP and in power; co-op has its own, softer one', function (ctx) {
        var w = ctx.world, B = w.g('BALANCE'), hp = w.g('enemyMaxHpForLevel'), st = w.g('getEnemyStatsForLevel');
        expect(hp(10, false)).toBe(B.enemyHpBase + 9 * B.enemyHpPerLevel);
        expect(hp(30, false)).toBeCloseTo((B.enemyHpBase + 29 * B.enemyHpPerLevel) * Math.pow(B.lateGrowth, 20), 0.001);
        expect(st(30, false).skull_dmg).toBe(Math.round(15 * (1 + 29 * B.enemyStatGrowth) * B.enemyPower * Math.pow(B.lateGrowth, 20)));
        var tax = w.g('COOP_DIFFICULTY_MULT');
        expect(w.g('coopComputeEnemyMaxHP(10, true)')).toBe(Math.round(hp(10, true) * tax));
        expect(w.g('coopComputeEnemyMaxHP(30, false)')).toBe(Math.round((B.enemyHpBase + 29 * B.enemyHpPerLevel) * Math.pow(B.lateGrowthCoop, 20) * tax));
        expect(w.g('coopComputeEnemyStats(30, false)').sword).toBe(Math.round(st(30, false, true).sword * tax));
        expect(B.lateGrowthCoop < B.lateGrowth).toBe(true);
    });

    it('armor stops at its cap from every source, and only a share reaches the next floor', async function (ctx) {
        var w = ctx.world, B = w.g('BALANCE');
        await startSolo(w, 'WARRIOR');
        w.g('maxPlayerHP = playerHP = 200; playerArmor = 0; isPlayerTurn = true; TILE_STATS.shield = 100');
        var cap = Math.round(200 * B.armorCap);
        w.g("applyRPGEffects('shield', 1)");
        expect(w.g('playerArmor')).toBe(100);
        w.g("applyRPGEffects('shield', 4)");
        expect(w.g('playerArmor')).toBe(cap);
        w.g('makeSinglePlayerCombatContext().addArmor(500)');
        expect(w.g('playerArmor')).toBe(cap);
        w.g('playerHP = 100; restBeforeNextFloor()');
        expect(w.g('playerArmor')).toBe(Math.floor(cap * B.armorCarry));
        expect(w.g('playerHP'), 'still rests').toBe(150);
        // the enemy's armor has no cap
        w.g("isPlayerTurn = false; enemyArmor = 0; ENEMY_TILE_STATS.shield = 5000; applyRPGEffects('shield', 1)");
        expect(w.g('enemyArmor')).toBe(5000);
    });

    it('both ways to the next floor wear the armor down, once', async function (ctx) {
        var w = ctx.world, B = w.g('BALANCE');
        await startSolo(w, 'WARRIOR', { level: 2 });
        w.g('playerArmor = 40; rewardPicksLeft = 0; updateRewardTitle()');
        w.$('overlay-btn').click();
        await w.settle(5000);
        expect(w.g('level')).toBe(3);
        expect(w.g('playerArmor')).toBe(Math.floor(40 * B.armorCarry));
        w.g('level = 5; playerArmor = 40; rewardPicksLeft = 0; updateRewardTitle()');
        w.$('boss-checkpoint').querySelector('.reward-btn').click();
        await w.settle(5000);
        expect(w.g('level')).toBe(6);
        expect(w.g('playerArmor')).toBe(Math.floor(40 * B.armorCarry));
    });

    it('a plain energy match gives at most the cap; the enemy and PvP are left alone', async function (ctx) {
        var w = ctx.world, B = w.g('BALANCE');
        await startSolo(w, 'WARRIOR');
        w.g("TILE_STATS.energy = 90; ultCharge = 0; isPlayerTurn = true; applyRPGEffects('energy', 1)");
        expect(w.g('ultCharge')).toBe(B.energyCap);
        w.g("applyRPGEffects('energy', 2)");
        expect(w.g('ultCharge')).toBe(Math.min(100, 3 * B.energyCap));
        w.g("isPlayerTurn = false; enemyHP = 1; maxEnemyHP = 999; ENEMY_TILE_STATS.energy = 90; applyRPGEffects('energy', 1)");
        expect(w.g('enemyHP')).toBe(46);
        var pvp = await readSource('pvp.js');
        ['energyCap', 'armorCap', 'cappedArmor', 'armorCarry'].forEach(function (x) { expect(pvp.indexOf(x), x).toBe(-1); });
    });

    it('rewards count in full until a stat has doubled, then less and less - but never nothing', async function (ctx) {
        var w = ctx.world;
        await startSolo(w, 'WARRIOR');
        var start = w.g('TILE_STATS.sword'), r = w.g('REWARD_POOL').find(function (x) { return x.name === 'Elmas Bıçak'; }), gains = [], now = start;
        for (var i = 0; i < 40; i++) {
            w.g('applyReward')(r);
            gains.push(w.g('TILE_STATS.sword') - now);
            now = w.g('TILE_STATS.sword');
        }
        var full = Math.floor(start / 3);
        expect(gains.slice(0, full)).toEqual(gains.slice(0, full).map(function () { return 3; }));
        expect(Math.min.apply(null, gains), 'never a wasted pick').toBe(1);
        expect(Math.max.apply(null, gains.slice(10))).toBeLessThan(3);
        expect(now).toBeLessThan(start + 40 * 3 / 2);
        // a new run starts over
        w.g('resetGame()');
        expect(w.g('TILE_STATS.sword')).toBe(start);
        w.g('applyReward')(r);
        expect(w.g('TILE_STATS.sword')).toBe(start + 3);
    });

    it("the mage's own ult growth isn't mistaken for a reward", async function (ctx) {
        var w = ctx.world;
        await startSolo(w, 'MAGE');
        w.g('TILE_STATS.ult_dmg += 500');
        var before = w.g('TILE_STATS.ult_dmg');
        w.g('applyReward')(w.g('REWARD_POOL').find(function (x) { return x.name === 'Küçük Şarj'; }));
        expect(w.g('TILE_STATS.ult_dmg')).toBe(before + 10);
    });

    it('the card shows exactly what picking it does, early and late, and looking changes nothing', async function (ctx) {
        var w = ctx.world;
        await startSolo(w, 'WARRIOR');
        var pool = w.g('REWARD_POOL'), all = function () { return w.g('JSON.stringify([TILE_STATS, playerHP, maxPlayerHP, rewardGains])'); };
        for (var round = 0; round < 4; round++) pool.forEach(function (r) {
            var before = all(), effects = w.g('rewardEffects')(r), card = w.g('rewardCard')(r, 0);
            expect(all(), r.name + ': only looking').toBe(before);
            effects.forEach(function (e) { expect(card.querySelector('.reward-effects').textContent).toContain(e.from + ' → ' + e.to); });
            expect(card.querySelectorAll('.reward-effects > span').length).toBe(effects.length);
            w.g('applyReward')(r);
            effects.forEach(function (e) { expect(e.key === 'maxHP' ? w.g('maxPlayerHP') : w.g('TILE_STATS')[e.key], r.name + ' ' + e.key).toBe(e.to); });
        });
        expect(w.g('TILE_STATS.energy')).toBe(w.g('BALANCE.energyCap'));
    });

    it('at the energy cap, rewards that only give energy are no longer offered', async function (ctx) {
        var w = ctx.world;
        await startSolo(w, 'WARRIOR');
        w.g('TILE_STATS.energy = BALANCE.energyCap');
        for (var i = 0; i < 600; i++) {
            var r = w.g('rollOneReward()');
            if (r.name === 'Meditasyon' || r.name === 'Odaklanma' || r.name === 'Derin Odaklanma') throw new Error('offered ' + r.name);
        }
        // above it (from gear): nothing is taken away
        w.g('TILE_STATS.energy = 50');
        w.g('applyReward')(w.g('REWARD_POOL').find(function (x) { return x.name === 'Gladyatör'; }));
        expect(w.g('TILE_STATS.energy')).toBe(50);
    });
});

describe('Speed bonus', { isolate: 'each' }, function () {
    it('x2 at the start of the turn, decays linearly to x1 over 8s', async function (ctx) {
        var w = ctx.world;
        await startSolo(w, 'WARRIOR');
        w.g('startPlayerTimer()');
        expect(w.g('getTimeMultiplier()')).toBeCloseTo(2, 0.001);
        await w.tick(4000);
        expect(w.g('getTimeMultiplier()')).toBeCloseTo(1.5, 0.02);
        await w.tick(5000);
        expect(w.g('getTimeMultiplier()')).toBe(1);
    });
});

describe('Rewards & gold', { isolate: 'each' }, function () {
    // Parses a REWARD_POOL desc ("Kafatası Hsr +20 (Öz Hsr +10) & Kılıç +4")
    // into the stat diff it promises the player.
    var LABELS = [
        ['Kafatası Hsr', 'skull_dmg'], ['Kafatası', 'skull_dmg'], ['Öz Hsr', 'skull_self_dmg'],
        ['Ult Hasarı', 'ult_dmg'], ['Ult', 'ult_dmg'], ['Maks Can', 'maxHP'], ['Can Çalma', 'lifeSteal'],
        ['Çalma', 'lifeSteal'], ['Can', 'maxHP'], ['Kılıç', 'sword'], ['Kalkan', 'shield'],
        ['İyileşme', 'heart'], ['Enerji', 'energy']
    ];
    function parseDesc(desc) {
        var out = {};
        desc.split(/,|&|\/|\(|\)/).map(function (s) { return s.trim(); }).filter(Boolean).forEach(function (part) {
            var m = part.match(/^(.*?)\s*\+%?(\d+)$/);
            if (!m) throw new Error('unparseable reward desc part: "' + part + '" in "' + desc + '"');
            var label = LABELS.find(function (l) { return l[0] === m[1]; });
            if (!label) throw new Error('unknown stat label "' + m[1] + '" in "' + desc + '"');
            out[label[1]] = (out[label[1]] || 0) + Number(m[2]);
        });
        return out;
    }

    it('every REWARD_POOL entry does exactly what its description says', async function (ctx) {
        var w = ctx.world;
        await startSolo(w, 'WARRIOR');
        var pool = w.g('REWARD_POOL');
        expect(pool.length).toBeGreaterThan(20);
        pool.forEach(function (r) {
            // as written, before softGain (which only trims past a doubled stat)
            w.g('rebuildTileStats()');
            var before = w.g('Object.assign({ maxHP: maxPlayerHP }, TILE_STATS)'), diff = {};
            r.fn();
            var after = w.g('Object.assign({ maxHP: maxPlayerHP }, TILE_STATS)');
            Object.keys(after).forEach(function (k) { if (after[k] !== before[k]) diff[k] = after[k] - before[k]; });
            expect(diff, r.name + ' ("' + r.desc + '")').toEqual(parseDesc(r.desc));
        });
    });

    it('reward tier odds: ~5% legendary, 10% epic, 15% rare, 30% uncommon, 40% common', function (ctx) {
        var counts = {}, N = 5000;
        for (var i = 0; i < N; i++) { var t = ctx.world.g('rollOneReward()').tier; counts[t] = (counts[t] || 0) + 1; }
        var expected = { legendary: 0.05, epic: 0.10, rare: 0.15, uncommon: 0.30, common: 0.40 };
        Object.keys(expected).forEach(function (t) { expect((counts[t] || 0) / N, t).toBeCloseTo(expected[t], 0.02); });
    });

    it('every reward tier label has a Turkish display name', function (ctx) {
        var labels = ctx.world.g('REWARD_TIER_LABELS');
        ctx.world.g('REWARD_POOL').forEach(function (r) { expect(!!labels[r.tier], r.tier).toBe(true); });
    });

    var PICK_CASES = [[0.005, 5], [0.05, 3], [1.0, 3], [0.8, 2], [0.5, 1]];
    PICK_CASES.forEach(function (c) {
        it('winning at ' + (c[0] * 100) + '% HP grants ' + c[1] + ' pick(s)', async function (ctx) {
            var w = ctx.world;
            await startSolo(w, 'WARRIOR', { level: 2 });
            w.g('maxPlayerHP = 1000; playerHP = ' + Math.round(1000 * c[0]) + '; winLevel()');
            expect(w.g('rewardPicksLeft')).toBe(c[1]);
        });
    });

    it('a boss kill adds +1 pick on top', async function (ctx) {
        var w = ctx.world;
        await startSolo(w, 'WARRIOR', { level: 5 });
        w.g('maxPlayerHP = 1000; playerHP = 500; winLevel()');
        expect(w.g('rewardPicksLeft')).toBe(2);
    });

    it('gold per kill: minion 8+2L, boss 20+4L, +5%/prestige level', function (ctx) {
        var w = ctx.world;
        expect(w.g('goldRewardForKill(1, false)')).toBe(10);
        expect(w.g('goldRewardForKill(5, true)')).toBe(40);
        w.g('currentPrestigeLevel = 2');
        expect(w.g('goldRewardForKill(10, false)')).toBe(Math.round(28 * 1.1));
        w.g('currentPrestigeLevel = 0');
    });

    it('winning a level asks the server for exactly the kill gold (earn_currency RPC)', async function (ctx) {
        var w = ctx.world;
        await startSolo(w, 'WARRIOR', { level: 3 });
        w.g('winLevel()');
        await w.settle(3000);
        var call = w.stub.calls.filter(function (c) { return c.fn === 'earn_currency'; }).pop();
        expect(call.args).toEqual({ p_gold: 14, p_materials: 0 });
        expect(w.stub.db.wallets[0].gold).toBe(114);
    });

    it('next level heals 50% of missing HP', async function (ctx) {
        var w = ctx.world;
        await startSolo(w, 'WARRIOR');
        w.g('playerHP = 40; maxPlayerHP = 100; rewardPicksLeft = 0; updateRewardTitle()');
        w.g('overlayBtn.onclick()');
        expect(w.g('playerHP')).toBe(70);
        expect(w.g('level')).toBe(2);
    });

    it('rebuildTileStats wipes a previous run\'s temporary rewards', async function (ctx) {
        var w = ctx.world;
        await startSolo(w, 'ROGUE');
        w.g('TILE_STATS.sword += 50');
        w.g('rebuildTileStats()');
        expect(w.g('TILE_STATS')).toEqual(statsWithPassive('ROGUE'));
    });

    it('talents and active achievements stack on top of the class passive', async function (ctx) {
        var w = ctx.world;
        await startSolo(w, 'WARRIOR');
        w.g("currentLearnedTalents = ['sharp_blade', 'lethal_strike']; currentActiveAchievements = ['flawless_victory']; rebuildTileStats()");
        var s = w.g('TILE_STATS');
        expect(s.sword).toBe(6 + 2);
        expect(s.skull_dmg).toBe(25 + 5);
        expect(s.shield).toBe(5 + 2 + 5);
        w.g('currentLearnedTalents = []; currentActiveAchievements = []');
    });
});

// A seeded, fully scripted solo run (the player always takes the enemy AI's
// own "best move" suggestion and the first reward offered). Any change to
// combat math, AI, board generation, rewards or turn flow changes this
// fingerprint - which is exactly what it's for: a balance change should be
// deliberate, noticed, and the snapshot updated in the same commit. The
// failure message prints the new fingerprint to paste in.
describe('Golden master (seeded solo run)', { isolate: 'each', world: { seed: 20260925, pixi: false } }, function () {
    // (loot now rolls at the active character's level, which rises during
    // the run as cleared levels award experience - a different loot pool
    // consumes the seeded RNG differently from then on)
    // (v1.38: slower levelling changes the character's level mid-run, so
    // the loot level - and the RNG it consumes - changes with it)
    // (v1.39: non-boss floors drop loot half the time, at the character's
    // own level from the 10-tier catalog - a different RNG path from there)
    // (v1.56: a chain resolves once the tiles have landed - its refill
    // draws from the RNG later, interleaved differently with other timers)
    // (v1.57: the R1 balance pass - tougher, softer-hitting enemies, see docs/BALANCE-R0.md)
    // (v1.65: a quarter of the armor reaches the next floor; with the old
    // BALANCE numbers the run is still 25/bb637458/7:46:-31:100 to the byte)
    var EXPECTED = '25/db7dc2a5/7:45:-31:100';

    it('40 scripted player moves produce the recorded fingerprint', async function (ctx) {
        var w = ctx.world, trace = [];
        await startSolo(w, 'NECROMANCER');
        for (var move = 0; move < 40; move++) {
            var state = w.g('currentState'), S = w.g('STATE');
            if (state === S.REWARD) {
                // Click only what a player could actually see/click.
                var area = w.$('reward-area'), checkpoint = w.$('boss-checkpoint');
                if (area.style.display !== 'none' && area.querySelector('button')) area.querySelector('button').click();
                else if (checkpoint.style.display === 'flex') checkpoint.querySelector('button').click();
                else w.g('overlayBtn.onclick()');
                await w.settle(10000);
                continue;
            }
            if (state !== S.PLAYING) break;
            var m = w.g('findBestMove()');
            if (!m) break;
            var tiles = w.g('tiles');
            w.g('handleInputStart')(tiles[m.index]);
            w.g('handleInputStart')(tiles[m.target]);
            await w.settle(30000);
            trace.push([w.g('level'), w.g('playerHP'), w.g('enemyHP'), w.g('ultCharge')].join(':'));
        }
        var fp = trace.join('|');
        var hash = 0;
        for (var i = 0; i < fp.length; i++) hash = (hash * 31 + fp.charCodeAt(i)) | 0;
        var got = trace.length + '/' + (hash >>> 0).toString(16) + '/' + trace[trace.length - 1];
        expect(got, 'fingerprint changed (if this balance change is intended, set EXPECTED = ' + JSON.stringify(got) + ')').toBe(EXPECTED);
    }, { timeout: 60000 });
});
