// Windows: the icon set (icons.js), the shop cards, the shared frame.
describe('Icons instead of emoji (icons.js)', { world: { pixi: false } }, function () {
    it('every icon is valid svg and every emoji points at a real one', function (ctx) {
        var w = ctx.world, icons = w.g('UI_ICONS'), map = w.g('UI_EMOJI'), tone = w.g('UI_ICON_TONE'), bad = [];
        Object.keys(icons).forEach(function (k) {
            var doc = new w.win.DOMParser().parseFromString('<svg xmlns="http://www.w3.org/2000/svg">' + icons[k] + '</svg>', 'image/svg+xml');
            if (doc.getElementsByTagName('parsererror').length) bad.push(k);
        });
        Object.keys(map).forEach(function (e) { if (!icons[map[e]]) bad.push(e + ' -> ' + map[e]); });
        Object.keys(tone).forEach(function (k) { if (!icons[k]) bad.push('tone ' + k); });
        Array.prototype.forEach.call(w.doc.querySelectorAll('[data-ico]'), function (el) { if (!icons[el.dataset.ico]) bad.push('data-ico ' + el.dataset.ico); });
        expect(bad).toEqual([]);
    });

    // every picture-emoji left as text in a window (the battle views aside)
    function leftovers(w) {
        var out = [], re = /[\u{1F300}-\u{1FAFF}⚔⚡☠✨✅]/u;
        Array.prototype.forEach.call(w.doc.querySelectorAll('.modal-overlay'), function (m) {
            var walk = w.doc.createTreeWalker(m, 4), n;
            while ((n = walk.nextNode())) if (re.test(n.nodeValue) && !n.parentElement.closest(w.g('UI_ICON_SKIP'))) out.push(m.id + ': ' + n.nodeValue.trim().slice(0, 40));
        });
        return out;
    }

    it('no window shows an emoji, in either language', async function (ctx) {
        var w = ctx.world;
        w.g('updateDailyQuestUI(); renderAchievements(); renderShop(); renderInventory(); renderPrestigePanel(); renderTalentsPanel()');
        await w.settle();
        expect(leftovers(w)).toEqual([]);
        w.g("setLanguage('en')");
        await w.settle();
        expect(leftovers(w)).toEqual([]);
        expect(w.$('shop-tab-btn').textContent.trim()).toBe('Shop');
        expect(w.$('shop-tab-btn').querySelectorAll('svg').length).toBe(1);
        w.g("setLanguage('tr')");
        await w.settle();
        expect(w.$('shop-tab-btn').textContent.trim()).toBe('Dükkan');
        expect(w.$('shop-tab-btn').querySelectorAll('svg').length).toBe(1);
    });

    it('text written into a window later is drawn too; what players type is not', async function (ctx) {
        var w = ctx.world;
        w.$('daily-login-status').innerText = '+20 🪙 kazandın! <b>';
        w.$('chat-messages').innerHTML = '<div>selam ⚔️</div>';
        await w.settle();
        expect(w.$('daily-login-status').querySelectorAll('svg').length).toBe(1);
        expect(w.$('daily-login-status').textContent).toBe('+20  kazandın! <b>');
        expect(w.$('chat-messages').textContent).toBe('selam ⚔️');
    });
});

describe('Board tiles and battle icons', { world: { pixi: false } }, function () {
    it('every tile type is a valid drawing with a silhouette of its own', async function (ctx) {
        var css = await readSource('style.css'), w = ctx.world, shapes = {};
        w.g('COOP_TILE_TYPES').forEach(function (x) {
            var m = css.match(new RegExp('\\.tile\\[data-type="' + x.type + '"\\] \\{ background-image: url\\("data:image/svg\\+xml,([^"]+)"'));
            var doc = new w.win.DOMParser().parseFromString(decodeURIComponent(m[1]), 'image/svg+xml');
            expect(doc.getElementsByTagName('parsererror').length, x.type).toBe(0);
            var outline = doc.querySelector('clipPath path').getAttribute('d');
            expect(/NaN|undefined/.test(m[1]), x.type).toBe(false);
            expect(shapes[outline], x.type + ' has the outline of ' + shapes[outline]).toBe(undefined);
            shapes[outline] = x.type;
        });
        expect(Object.keys(shapes).length).toBe(6);
    });

    it('the battle HUD draws icons; the tiles keep their symbol in the page', async function (ctx) {
        var w = ctx.world;
        w.g("statusBadges(statusHudOf('enemy-hp-bar-container'), 'enemy-status-badges', { burn: 2, weaken: 3 })");
        w.g("renderStatsTooltip(document.getElementById('stats-tooltip-solo'), ENEMY_TILE_STATS)");
        w.g("log('⚠️ deneme', 'log-hit')");
        w.$('grid').insertAdjacentHTML('beforeend', '<div class="tile" id="probe-tile">⚔️</div>');
        await w.settle();
        expect(w.$('enemy-status-badges').querySelectorAll('svg').length).toBe(2);
        expect(w.$('enemy-status-badges').textContent).toBe('23');
        expect(w.$('stats-tooltip-solo').querySelectorAll('svg').length > 10).toBe(true);
        expect(w.$('log').querySelectorAll('svg').length > 0).toBe(true);
        expect(w.$('sound-mute-btn').querySelectorAll('svg').length).toBe(1);
        expect(w.$('probe-tile').textContent).toBe('⚔️');
        w.$('probe-tile').remove();
        // every status has an icon of its own to show
        var map = w.g('UI_EMOJI'), defs = w.g('STATUS_DEFS');
        Object.keys(defs).forEach(function (k) { expect(!!map[defs[k].icon.replace('\uFE0F', '')], k).toBe(true); });
    });
});

describe('Shop and bag windows', { world: { pixi: false } }, function () {
    it('one card per slot with its picture; prices match, and what the purse cannot pay is dimmed', function (ctx) {
        var w = ctx.world;
        w.g('currentWallet = { gold: 20, materials: 0 }; renderShop()');
        var cards = w.$('shop-items').querySelectorAll('.shop-card');
        expect(cards.length > 5).toBe(true);
        Array.prototype.forEach.call(cards, function (c) {
            expect(c.querySelectorAll('.shop-art img').length, c.textContent).toBe(1);
            expect(c.querySelectorAll('.shop-buy').length).toBe(3);
        });
        var poor = function (r) { return w.$('shop-buy-helmet-' + r).classList.contains('poor'); };
        var level = w.g("typeof activeCharacter !== 'undefined' && activeCharacter ? activeCharacter.level : 1");
        ['grey', 'white', 'blue'].forEach(function (r) {
            var price = Math.round(20 * w.g('RARITY_DEFS')[r].costMult * (1 + (level - 1) * 0.05));
            expect(+w.$('shop-buy-helmet-' + r).dataset.price).toBe(price);
            expect(poor(r), r).toBe(price > 20);
        });
        w.g('currentWallet = { gold: 9999, materials: 0 }; markShopPrices()');
        expect(poor('blue')).toBe(false);
        w.g("window.bought = null; purchaseItem = function (s, r) { window.bought = s + ' ' + r; }");
        w.$('shop-buy-helmet-white').click();
        expect(w.g('window.bought')).toBe('helmet white');
    });

    it('the tabs show one panel at a time', function (ctx) {
        var w = ctx.world;
        [['inventory', 'inventory-tab-btn', 'inventory-list'], ['prestige', 'prestige-tab-btn', 'prestige-panel'], ['shop', 'shop-tab-btn', 'shop-items']].forEach(function (x) {
            w.g('switchShopTab')(x[0]);
            expect(w.doc.querySelectorAll('#shop-modal .win-sticky .inv-tab.on').length).toBe(1);
            expect(w.$(x[1]).classList.contains('on')).toBe(true);
            expect(w.$(x[2]).style.display).toBe('block');
        });
    });

    it('the close button stays in the corner of a long window, and nothing spills sideways', function (ctx) {
        var w = ctx.world, bad = [];
        [[320, 568], [360, 640], [768, 1024], [1280, 800]].forEach(function (s) {
            w.frame.style.width = s[0] + 'px';
            w.frame.style.height = s[1] + 'px';
            ['shop-modal', 'profile-modal', 'info-modal', 'auction-modal'].forEach(function (id) {
                var m = w.$(id), box = m.querySelector('.modal-content'), x = m.querySelector('.close-modal');
                m.style.display = 'flex';
                box.style.transition = 'none';
                m.classList.add('visible');
                if (id === 'shop-modal') w.g('renderShop()');
                box.scrollTop = 400;
                var b = box.getBoundingClientRect(), c = x.getBoundingClientRect(), tag = id + '@' + s[0];
                if (c.top < b.top - 1 || c.top > b.top + 30 || c.right > b.right + 1 || c.right < b.right - 40) bad.push(tag + ' close at ' + Math.round(c.top - b.top) + ',' + Math.round(b.right - c.right));
                if (box.scrollWidth > box.clientWidth + 1) bad.push(tag + ' spills ' + (box.scrollWidth - box.clientWidth));
                Array.prototype.forEach.call(box.querySelectorAll('.shop-buy, .hub-tile'), function (el) {
                    if (el.offsetWidth && el.scrollWidth > el.clientWidth + 1) bad.push(tag + ' "' + el.textContent.trim() + '" cut');
                });
                box.scrollTop = 0;
                m.style.display = 'none';
                m.classList.remove('visible');
            });
        });
        expect(bad).toEqual([]);
    });
});
