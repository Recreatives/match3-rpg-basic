// The Diablo-style inventory (inventory.js) and drawn item icons (avItemIcon).

function invWorld(opts) {
    return createWorld(Object.assign({ pixi: false }, opts || {})).then(function (w) {
        w.g("(function(){ var n=0; var mk=function(slot,r,o){ var it=generateItem(slot,r,Object.assign({level:1,cls:'warrior'},o||{})); it.id='t'+(n++); it.character_id='char-1'; it.player_id='test-user'; it.equipped_slot=null; it.locked=false; return it; };"
            + "currentOwnedItems=[mk('weapon','white'), mk('weapon','blue'), mk('chest','white'), mk('helmet','blue',{cls:'mage'}), mk('ring','white'), mk('ring','blue'), mk('boots','grey',{level:40})];"
            + "currentOwnedItems[0].equipped_slot='weapon'; __stub.db.player_items = JSON.parse(JSON.stringify(currentOwnedItems)); selectedClass=CLASSES.WARRIOR; })()");
        w.g("toggleModal('shop-modal'); switchShopTab('inventory')");
        return w;
    });
}

describe('Inventory', { world: false }, function () {
    it('shows the paper doll, stats and the bag grid; worn items are not in the bag', async function () {
        var w = await invWorld();
        try {
            expect(w.$('inv-slot-weapon').className).toContain('filled');
            expect(w.$('inv-slot-helmet').className).not.toContain('filled');
            expect(w.$('inv-grid').querySelectorAll('.inv-cell').length).toBe(6);
            expect(w.$('inv-stats').textContent.length).toBeGreaterThan(0);
            // unusable: a mage helmet and a level 40 pair of boots
            expect(w.$('inv-grid').querySelectorAll('.inv-cell.unusable').length).toBe(2);
            // drawn icons, not emoji
            expect(w.$('inv-grid').querySelectorAll('img.inv-icon').length).toBe(6);
        } finally { w.destroy(); }
    });

    it('selecting an item opens its sheet with a try-on figure and a compare', async function () {
        var w = await invWorld();
        try {
            var cell = w.$('inv-grid').querySelector('[data-item-id="t1"]');
            var before = w.$('inv-figure').querySelector('img').src;
            cell.click();
            expect(w.$('inv-detail').style.display).not.toBe('none');
            expect(w.$('inv-detail').querySelector('.inv-tryon-img')).toBeTruthy();
            // the big figure wears the selected weapon too
            expect(w.$('inv-figure').querySelector('img').src).not.toBe(before);
            // the compare against the worn weapon is shown
            expect(w.$('inv-detail').textContent).toContain(w.g("itemDisplayInfo(currentOwnedItems[0]).name"));
            expect(w.$('inv-act-equip').disabled).toBe(false);
        } finally { w.destroy(); }
    });

    it('equip, stash, bag and lock all go through the server functions', async function () {
        var w = await invWorld();
        try {
            w.$('inv-grid').querySelector('[data-item-id="t2"]').click();
            w.$('inv-act-stash').click();
            await w.settle(500);
            expect(w.g("currentOwnedItems.find(function(i){return i.id==='t2'}).character_id")).toBe(null);
            w.$('inv-tab-stash').click();
            expect(w.$('inv-grid').querySelectorAll('.inv-cell').length).toBe(1);
            w.$('inv-grid').querySelector('[data-item-id="t2"]').click();
            w.$('inv-act-lock').click();
            await w.settle(500);
            expect(w.g("currentOwnedItems.find(function(i){return i.id==='t2'}).locked")).toBe(true);
            // a locked item offers no sell / scrap
            expect(w.$('inv-act-sell')).toBe(null);
            w.$('inv-act-bag').click();
            await w.settle(500);
            expect(w.g("currentOwnedItems.find(function(i){return i.id==='t2'}).character_id")).toBe('char-1');
            var fns = w.stub.calls.filter(function (c) { return c.type === 'rpc'; }).map(function (c) { return c.fn + ':' + (c.args && (c.args.p_to || c.args.p_locked)); });
            expect(fns).toContain('move_item:stash');
            expect(fns).toContain('move_item:bag');
            expect(fns).toContain('lock_item:true');
        } finally { w.destroy(); }
    });

    it('two rings go into ring1 then ring2', async function () {
        var w = await invWorld();
        try {
            await awaitInWorld(w, w.g("equipItem('t4')"));
            await awaitInWorld(w, w.g("equipItem('t5')"));
            expect(w.g("currentOwnedItems.find(function(i){return i.id==='t4'}).equipped_slot")).toBe('ring1');
            expect(w.g("currentOwnedItems.find(function(i){return i.id==='t5'}).equipped_slot")).toBe('ring2');
            w.g('renderInventory()');
            expect(w.$('inv-slot-ring1').className).toContain('filled');
            expect(w.$('inv-slot-ring2').className).toContain('filled');
        } finally { w.destroy(); }
    });

    [[360, 640], [640, 360]].forEach(function (vp) {
        it('fits a small phone ' + vp[0] + 'x' + vp[1] + ' without sideways scrolling', async function () {
            var w = await invWorld({ viewport: { width: vp[0], height: vp[1] } });
            try {
                await w.tick(500);
                var content = w.$('shop-modal').querySelector('.modal-content');
                expect(content.scrollWidth - content.clientWidth, 'modal overflow').toBe(0);
                expect(noHorizontalScroll(w)).toBe(0);
                var doll = w.$('inv-doll').getBoundingClientRect(), box = content.getBoundingClientRect();
                expect(doll.right <= box.right + 0.5 && doll.left >= box.left - 0.5, 'doll inside the modal').toBe(true);
                ['inv-slot-helmet', 'inv-slot-boots', 'inv-slot-weapon', 'inv-slot-ring2'].forEach(function (id) {
                    var r = w.$(id).getBoundingClientRect();
                    expect(r.width >= 40 && r.height >= 40, id + ' tappable').toBe(true);
                });
            } finally { w.destroy(); }
        });
    });
});

describe('Inventory: sell or recycle many at once', { world: false }, function () {
    // a bag with everything that must never be sold by accident
    async function bulkWorld(opts) {
        var w = await createWorld(Object.assign({ pixi: false }, opts || {}));
        w.g("(function(){ var n=0; var mk=function(slot,r,o,x){ var it=generateItem(slot,r,Object.assign({level:1,cls:'warrior'},o||{})); it.id='b'+(n++); it.character_id=activeCharacter ? activeCharacter.id : 'char-1'; it.player_id='test-user'; return Object.assign(it, x||{}); };"
            + "currentOwnedItems=[mk('weapon','blue',null,{equipped_slot:'weapon',rolled_stats:{sword:20}}), mk('weapon','grey',null,{rolled_stats:{sword:1}}), mk('weapon','white',null,{rolled_stats:{sword:60}}), mk('chest','grey'), mk('helmet','white',null,{locked:true}),"
            + " mk('ring','blue'), mk('ring','yellow'), mk('boots','grey',null,{req_level:60}), mk('chest','white',null,{listed:true}), mk('chest','white',null,{character_id:null})];"
            + "__stub.db.player_items = JSON.parse(JSON.stringify(currentOwnedItems)); selectedClass=CLASSES.WARRIOR; })()");
        w.g("toggleModal('shop-modal'); switchShopTab('inventory'); renderInventory()");
        return w;
    }
    function picked(w) { return Array.from(w.g('invBulk').ids).sort(); }
    function ids(w) { return w.g('currentOwnedItems').map(function (i) { return i.id; }).sort(); }

    it('only what may be sold can be picked; groups pick and let go in one tap', async function () {
        var w = await bulkWorld();
        try {
            expect(w.$('inv-bulk-grey')).toBe(null);
            w.$('inv-bulk-toggle').click();
            ['b4', 'b7'].forEach(function (id) { expect(w.$('inv-grid').querySelector('[data-item-id="' + id + '"]').disabled, id).toBe(true); });
            expect(w.$('inv-grid').querySelector('[data-item-id="b0"]'), 'worn').toBe(null);
            expect(w.$('inv-grid').querySelector('[data-item-id="b8"]'), 'on auction').toBe(null);
            expect(w.$('inv-bulk-sell').disabled).toBe(true);
            w.$('inv-bulk-grey').click();
            expect(picked(w), 'the level 60 boots stay out').toEqual(['b1', 'b3']);
            w.$('inv-bulk-grey').click();
            expect(picked(w)).toEqual([]);
            // weaker than the worn weapon, not the stronger one; nothing is worn to beat elsewhere
            w.$('inv-bulk-weak').click();
            expect(picked(w)).toEqual(['b1']);
            w.$('inv-grid').querySelector('[data-item-id="b5"]').click();
            expect(picked(w)).toEqual(['b1', 'b5']);
            // a filter lets go of what it hides; so does the other tab
            w.$('inv-filter').value = 'ring';
            w.$('inv-filter').onchange();
            expect(picked(w)).toEqual(['b5']);
            w.$('inv-tab-stash').click();
            expect(picked(w)).toEqual([]);
            w.$('inv-bulk-toggle').click();
            expect(w.g('invBulk')).toBe(null);
            expect(w.$('inv-bulk-sell')).toBe(null);
        } finally { w.destroy(); }
    });

    it('selling asks first with the total and a warning, then sells exactly those', async function () {
        var w = await bulkWorld();
        try {
            w.$('inv-bulk-toggle').click();
            w.$('inv-bulk-grey').click();
            w.$('inv-bulk-yellow').click();
            var total = w.g("['b1','b3','b6'].reduce(function (n, id) { return n + invSellValue(currentOwnedItems.find(function (i) { return i.id === id; })); }, 0)");
            var before = w.g('__stub.db.wallets[0].gold'), all = ids(w);
            w.$('inv-bulk-sell').click();
            expect(w.$('inv-detail').textContent).toContain('+' + total);
            expect(w.$('inv-detail').textContent).toContain('Geri alınamaz');
            expect(w.$('inv-detail').querySelector('.bad').textContent).toContain('1 eşya Nadir');
            expect(ids(w), 'nothing sold before the yes').toEqual(all);
            w.$('inv-bulk-cancel').click();
            expect(picked(w)).toEqual(['b1', 'b3', 'b6']);
            // a changed pick takes the question back
            w.$('inv-bulk-sell').click();
            w.$('inv-grid').querySelector('[data-item-id="b6"]').click();
            expect(w.$('inv-bulk-ok')).toBe(null);
            w.$('inv-grid').querySelector('[data-item-id="b6"]').click();
            w.$('inv-bulk-sell').click();
            w.$('inv-bulk-ok').click();
            await w.settle(1000);
            expect(ids(w)).toEqual(all.filter(function (id) { return ['b1', 'b3', 'b6'].indexOf(id) === -1; }));
            expect(w.g('__stub.db.player_items').length).toBe(all.length - 3);
            expect(w.g('__stub.db.wallets[0].gold')).toBe(before + total);
            expect(w.g('currentWallet.gold')).toBe(before + total);
            expect(w.$('shop-status').textContent).toContain('3 eşya satıldı, +' + total);
            expect(picked(w), 'ready for the next round').toEqual([]);
        } finally { w.destroy(); }
    });

    it('recycling pays materials; one refused or failing item never stops the rest', async function () {
        var w = await bulkWorld();
        try {
            w.$('inv-bulk-toggle').click();
            w.$('inv-bulk-grey').click();
            w.$('inv-bulk-blue').click();
            // b1 got locked on another device; the answer for b3 gets lost after the server did it
            w.g("__stub.db.player_items.find(function (i) { return i.id === 'b1'; }).locked = true");
            w.g("(function () { var rpc = sb.rpc; sb.rpc = function (fn, a) { var r = rpc.call(sb, fn, a); if (a && a.p_item_id === 'b3') return Promise.resolve(r).then(function () { throw new Error('offline'); }); return r; }; })()");
            var ore = w.g('__stub.db.wallets[0].materials') || 0;
            w.$('inv-bulk-scrap').click();
            w.$('inv-bulk-ok').click();
            await w.settle(1000);
            expect(ids(w).indexOf('b1') !== -1, 'the locked one is still there').toBe(true);
            expect(ids(w).indexOf('b3'), 'gone on the server, so gone here').toBe(-1);
            expect(ids(w).indexOf('b5')).toBe(-1);
            expect(w.g('__stub.db.wallets[0].materials') > ore).toBe(true);
            expect(w.g('currentWallet.materials')).toBe(w.g('__stub.db.wallets[0].materials'));
            expect(w.$('shop-status').textContent).toContain('1 eşya geri dönüştürüldü');
            expect(w.$('shop-status').textContent).toContain('2 eşyada sorun');
            expect(w.g('invBulk.busy')).toBe(null);
        } finally { w.destroy(); }
    });

    it('a double tap on yes sells once, and nothing can be changed meanwhile', async function () {
        var w = await bulkWorld();
        try {
            w.g("window.calls = 0; (function () { var rpc = sb.rpc; sb.rpc = function (fn, a) { if (fn === 'sell_item') window.calls++; return rpc.call(sb, fn, a); }; })()");
            w.$('inv-bulk-toggle').click();
            w.$('inv-bulk-grey').click();
            w.$('inv-bulk-sell').click();
            var yes = w.$('inv-bulk-ok');
            yes.click();
            yes.click();
            expect(w.$('inv-bulk-progress').textContent).toContain('/2');
            expect(w.$('inv-bulk-toggle').disabled && w.$('inv-tab-stash').disabled && w.$('inv-filter').disabled).toBe(true);
            await w.settle(1000);
            expect(w.g('window.calls')).toBe(2);
            expect(w.$('inv-bulk-toggle').disabled).toBe(false);
        } finally { w.destroy(); }
    });

    it('fits a small phone', async function () {
        var w = await bulkWorld({ viewport: { width: 320, height: 568 } });
        try {
            w.$('inv-bulk-toggle').click();
            w.$('inv-bulk-grey').click();
            w.$('inv-bulk-yellow').click();
            w.$('inv-bulk-sell').click();
            var box = w.$('shop-modal').querySelector('.modal-content'), b = box.getBoundingClientRect();
            expect(box.scrollWidth <= box.clientWidth + 1).toBe(true);
            ['inv-bulk-toggle', 'inv-bulk-grey', 'inv-bulk-ok', 'inv-bulk-cancel'].forEach(function (id) {
                var r = w.$(id).getBoundingClientRect();
                expect(r.left >= b.left && r.right <= b.right, id).toBe(true);
            });
        } finally { w.destroy(); }
    });
});

describe('Item icons', function () {
    it('every catalog base and fixed item draws an icon', function (ctx) {
        var w = ctx.world;
        var missing = w.g("(function(){ var bad=[]; Object.keys(CATALOG_BASES).forEach(function(id){ var b=CATALOG_BASES[id]; var it={ base_id:id, slot:b.slot, rarity:'blue', rolled_stats:{} }; if (!avItemIcon(it)) bad.push(id); }); Object.keys(CATALOG_FIXED).forEach(function(id){ var f=CATALOG_FIXED[id]; var it={ base_id:id, slot:f.slot, rarity:f.rarity||'orange', rolled_stats:{} }; if (!avItemIcon(it)) bad.push(id); }); return bad; })()");
        expect(missing).toEqual([]);
    });

    it('a two-cell item gets a tall icon, and the paper doll a square one', function (ctx) {
        var w = ctx.world;
        var tall = w.g("avItemIcon({ base_id: Object.keys(CATALOG_BASES).find(function(id){ return CATALOG_BASES[id].size === 2; }), slot: 'weapon', rarity: 'white', rolled_stats: {} })");
        expect(tall).toContain('width="48"');
        var sq = w.g("avItemIcon({ base_id: Object.keys(CATALOG_BASES).find(function(id){ return CATALOG_BASES[id].size === 2; }), slot: 'weapon', rarity: 'white', rolled_stats: {} }, { square: true })");
        expect(sq).toContain('width="96"');
    });
});

describe('Gear effects', function () {
    it('worn uniques carry their idle effect to the body part wearing them; a full set adds the set aura', function (ctx) {
        var w = ctx.world;
        var fx = w.g("cgGearFxFrom(heroSpecFor('warrior', null, ['uniq_starfall_helm','uniq_the_throatreaver','uniq_shattered_time_aegis'].map(function(id){ var f=CATALOG_FIXED[id]; return { base_id:id, slot:f.slot, rarity:'red', rolled_stats:{}, equipped_slot:f.slot }; })))");
        var at = {}; fx.forEach(function (f) { at[f.fx] = f.at; });
        expect(at).toEqual({ stars: 'head', blood: 'hand', void: 'offhand' });
        var withSet = w.g("cgGearFxFrom({ gear: {}, setAura: '#22c55e' })");
        expect(withSet.map(function (f) { return f.fx; })).toEqual(['set']);
        // another client's payload can't smuggle in an unknown effect
        var remote = w.g("heroRemoteSpec({ cls: 'warrior', gear: { helmet: { style: 'circlet', color: '#ffffff', fx: 'nuke' } } })");
        expect(remote.gear.helmet.fx).toBe(undefined);
    });
});

describe('Item animation', function () {
    it('the weapon in hand adds its own moves to the attack pool', function (ctx) {
        var w = ctx.world;
        expect(w.g("cgWeaponMoves('spear', 'sword').map(function(m){ return m.id; })")).toContain('ws.lunge');
        expect(w.g("cgWeaponMoves('hammer', 'sword').length")).toBeGreaterThan(0);
        expect(w.g("cgWeaponMoves('bow', 'sword').length")).toBe(0);
    });

    it("a unique's passive firing shows a proc on the hero", async function (ctx) {
        var w = ctx.world;
        await startSolo(w, 'WARRIOR');
        w.g("window.__procs = []; var orig = cgGearProc; cgGearProc = function (it, label) { __procs.push(it.base_id + '|' + label); };");
        w.g("currentOwnedItems = [{ id: 'p1', base_id: 'uniq_titans_hide', slot: 'chest', rarity: 'red', rolled_stats: {}, equipped_slot: 'chest', character_id: 'char-1' }]");
        w.g("triggerPassiveHook('sword', makeSinglePlayerCombatContext(), { amount: 40 })");
        expect(w.g('__procs')).toEqual(['uniq_titans_hide|Titan Zırhı']);
        // another character's worn item never fires
        w.g("__procs = []; currentOwnedItems[0].character_id = 'someone-else'; triggerPassiveHook('sword', makeSinglePlayerCombatContext(), { amount: 40 })");
        expect(w.g('__procs')).toEqual([]);
    });

    it('a rare drop plays a loot beam; common drops do not', async function (ctx) {
        var w = ctx.world;
        await startSolo(w, 'WARRIOR');
        w.g("window.__beams = []; var st = cgGetStage('enemy-sprite'); var o = st.playLootBeam.bind(st); st.playLootBeam = function (c, big) { __beams.push(big); o(c, big); };");
        w.g("cgLootBeam('white'); cgLootBeam('blue'); cgLootBeam('red')");
        expect(w.g('__beams')).toEqual([false, true]);
    });
});

describe('Painted monsters', function () {
    it('every monster type paints at every floor, keeping its move set key', function (ctx) {
        var w = ctx.world;
        var bad = w.g("(function(){ var out=[]; ['normal','armored','swift','drain','boss'].forEach(function(t){ [1,6,11,16,26,41,50].forEach(function(L){ var sp=avMonsterSpec(t,L); var p=avPaint(sp); if (!p.parts.torso || !p.parts.head || sp.charKey !== 'monster_'+t) out.push(t+'@'+L); }); }); return out; })()");
        expect(bad).toEqual([]);
        // the floor theme changes its colors, deeper floors its gear
        expect(w.g("JSON.stringify(avMonsterSpec('normal',1)) !== JSON.stringify(avMonsterSpec('normal',6))")).toBe(true);
        expect(w.g("avMonsterSpec('normal',1).gear.weapon.style + '/' + avMonsterSpec('normal',15).gear.weapon.style")).toBe('mace/axe');
        expect(w.g("avMonsterSpec('boss',5).sizeBoost")).toBeGreaterThan(1);
    });

    it('a solo floor puts its painted monster on the enemy stage', async function (ctx) {
        var w = ctx.world;
        await startSolo(w, 'WARRIOR', { level: 5 });
        var st = w.g("cgGetStage('enemy-sprite')");
        await awaitInWorld(w, st.ready);
        for (var i = 0; i < 40 && st.charKey !== 'monster_boss'; i++) { await w.tick(50); await new Promise(function (r) { setTimeout(r, 20); }); }
        expect(st.charKey).toBe('monster_boss');
        expect(st.isAvatar).toBe(true);
    });
});

describe('Class marks and creatures (avatar-art.js)', function () {
    var CLASSES = ['warrior', 'paladin', 'berserker', 'rogue', 'archer', 'mage', 'necromancer', 'druid', 'stormcaller', 'alchemist'];

    it('every class has a mark of its own, on men and women, with nothing broken in the drawing', function (ctx) {
        var w = ctx.world, seen = {};
        expect(Object.keys(w.g('AV_CLASS_ART')).sort()).toEqual(CLASSES.slice().sort());
        CLASSES.forEach(function (c) {
            ['m', 'f'].forEach(function (g) {
                var spec = w.g('heroSpecFor')(c, { gender: g, skin: 1, hair: 'long', hairColor: 1, beard: 'none' }, []);
                var svg = w.g('avPaint')(spec).portrait;
                expect(/NaN|undefined|\[object/.test(svg), c + ' ' + g).toBe(false);
                expect(new w.win.DOMParser().parseFromString(svg, 'image/svg+xml').getElementsByTagName('parsererror').length, c + ' ' + g + ' is valid svg').toBe(0);
                // the same clothes on another class paint differently: the mark
                var bare = w.g('avPaint')(Object.assign({}, spec, { cls: c, gear: {} })).parts.torso;
                if (g === 'm') { expect(seen[bare], c + ' looks like ' + seen[bare]).toBe(undefined); seen[bare] = c; }
            });
        });
    });

    it('gear always wins over a mark: a helmet hides the antlers, a worn cape the class cape', function (ctx) {
        var w = ctx.world, paint = w.g('avPaint'), hero = w.g('heroSpecFor');
        var druid = hero('druid', null, []), helm = { slot: 'helmet', style: 'nasal', tier: 1, color: '#888888', trim: '#888888' };
        var crown = w.g("(function(){ var sp=heroSpecFor('druid', null, []); var P=avGeom(avBodyKey(sp), 'druid'); return avArtFor(avSession(P), sp).crown; })()");
        expect(paint(druid).parts.head.indexOf(crown) >= 0, 'bare head: the crown shows').toBe(true);
        expect(paint(Object.assign({}, druid, { gear: Object.assign({}, druid.gear, { helmet: helm }) })).parts.head.indexOf(crown) >= 0, 'under a helmet').toBe(false);
        var back = w.g("(function(){ var sp=heroSpecFor('druid', null, []); var P=avGeom(avBodyKey(sp), 'druid'); return avArtFor(avSession(P), sp).headBack; })()");
        expect(paint(Object.assign({}, druid, { gear: Object.assign({}, druid.gear, { helmet: helm }) })).parts.head.indexOf(back) >= 0, 'no lone antler behind a helmet').toBe(false);
        var pal = hero('paladin', null, []), caped = Object.assign({}, pal, { gear: Object.assign({}, pal.gear, { chest: { slot: 'chest', style: 'plate', tier: 1, color: '#888888', trim: '#888888', cape: '#228822' } }) });
        var cape = w.g("(function(){ var sp=heroSpecFor('paladin', null, []); return avArtFor(avSession(avGeom(avBodyKey(sp), 'paladin')), sp).back; })()");
        expect(paint(pal).parts.back.indexOf(cape) >= 0, 'nothing worn: the class cape').toBe(true);
        expect(paint(caped).parts.back.indexOf(cape) >= 0, 'under a worn cape').toBe(false);
    });

    it('each place has its own common foe and its own boss', function (ctx) {
        var w = ctx.world, spec = w.g('avMonsterSpec');
        var races = function (type, levels) { return levels.map(function (L) { return spec(type, L).race; }); };
        expect(races('normal', [1, 6, 11, 16, 21])).toEqual(['skeleton', 'orc', 'fiend', 'voidborn', 'skeleton']);
        expect(races('boss', [5, 10, 15, 20, 25])).toEqual(['boneking', 'forest', 'fiend', 'voidborn', 'boneking']);
        // same places as the painted backdrops
        [1, 5, 6, 10, 11, 15, 16, 20, 21].forEach(function (L) {
            var el = w.doc.createElement('div');
            w.g('cgSetSceneTier')(el, L);
            expect(w.g('avMonsterPlace')(L), 'floor ' + L).toBe(el.dataset.floor);
        });
    });

    it('every monster on floors 1-60 is valid svg and inside the painter box', function (ctx) {
        var w = ctx.world, bad = [];
        var kinds = ['normal', 'armored', 'swift', 'drain', 'boss'];
        for (var L = 1; L <= 60; L += 1) kinds.forEach(function (k) {
            if (L > 20 && L % 7) return; // every floor of the first lap, then samples
            var p = w.g('avPaint')(w.g('avMonsterSpec')(k, L));
            if (/NaN|undefined|\[object/.test(p.portrait)) bad.push(k + '@' + L + ' numbers');
            else if (new w.win.DOMParser().parseFromString(p.portrait, 'image/svg+xml').getElementsByTagName('parsererror').length) bad.push(k + '@' + L + ' svg');
        });
        expect(bad).toEqual([]);
        // nothing a boss wears or grows is cut off by the edge of its texture
        [5, 10, 15, 20].forEach(function (L) {
            var p = w.g('avPaint')(w.g('avMonsterSpec')('boss', L)), B = p.box;
            ['back', 'head', 'foreR'].forEach(function (part) {
                if (!p.parts[part]) return;
                var host = w.doc.createElement('div');
                host.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden';
                host.innerHTML = p.parts[part].replace(/filter="[^"]*"/g, '').replace(/clip-path="[^"]*"/g, '').replace(/mask="[^"]*"/g, '');
                w.doc.body.appendChild(host);
                var svg = host.firstChild;
                Array.prototype.forEach.call(svg.querySelectorAll('path'), function (el) {
                    if (el.closest('defs')) return;
                    var b = el.getBBox(), m = el.getCTM(), s = svg.getScreenCTM && svg.viewBox.baseVal, k = svg.width.baseVal.value / s.width;
                    var ys = [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]].map(function (q) { return (m.b * q[0] + m.d * q[1] + m.f) / k; });
                    if (Math.min.apply(null, ys) < -14) bad.push('boss ' + L + ' ' + part + ' above the box by ' + Math.round(-Math.min.apply(null, ys)));
                });
                host.remove();
            });
        });
        expect(bad).toEqual([]);
    }, { timeout: 60000 });

    it('figures are lit, except in low graphics; another player can never send a monster race', function (ctx) {
        var w = ctx.world;
        w.g('cgLowGraphics = false');
        expect(w.g("avPaint(heroSpecFor('warrior', null, [])).parts.torso")).toContain('filter="url(#avlit)"');
        w.g('cgLowGraphics = true');
        var low = w.g("avPaint(heroSpecFor('warrior', null, [])).parts.torso");
        w.g('cgLowGraphics = false');
        expect(low.indexOf('filter="url(#avlit)"')).toBe(-1);
        expect(w.g("heroRemoteSpec({ cls: 'rogue', race: 'boneking', gear: {} }).race")).toBe(undefined);
        expect(w.g("JSON.stringify(avArtFor(avSession(avGeom('heavy_m', 'x')), { cls: 'constructor' }))"), 'an unknown class has no mark').toBe('{}');
    });
});

describe('Every item on every body', function () {
    it('each catalog piece paints on each body that may wear it (male and female), inside the painter box', function (ctx) {
        var w = ctx.world;
        var res = w.g("(function(){ var bad=[], n=0, byBody={};"
            + "Object.keys(AV_CLASS_BODY).forEach(function(c){ var b=AV_CLASS_BODY[c]; if(!byBody[b]) byBody[b]=c; });"
            + "var all = Object.keys(CATALOG_BASES).map(function(id){ return [id, CATALOG_BASES[id]]; }).concat(Object.keys(CATALOG_FIXED).map(function(id){ return [id, CATALOG_FIXED[id]]; }));"
            + "all.forEach(function(e){ var id=e[0], d=e[1]; if (!d.vis) return; var bodies={}; (d.cls||[]).forEach(function(c){ bodies[AV_CLASS_BODY[c]] = bodies[AV_CLASS_BODY[c]] || c; });"
            + "  Object.keys(bodies).forEach(function(b){ ['m','f'].forEach(function(g){ n++; try { var it={ base_id:id, slot:d.slot, rarity: d.rarity || 'blue', rolled_stats:{}, equipped_slot: d.slot };"
            + "    var p = avPaint(heroSpecFor(bodies[b], { gender:g, skin:1, hair: g==='f'?'long':'short', hairColor:1, beard:'none' }, [it]));"
            + "    if (!p.parts.torso || /NaN|undefined/.test(p.portrait)) bad.push(id+'@'+b+g); } catch(err) { bad.push(id+'@'+b+g+': '+err.message); } }); }); });"
            + "return { n: n, bad: bad }; })()");
        expect(res.bad).toEqual([]);
        expect(res.n).toBeGreaterThan(400);
    }, { timeout: 60000 });
});
