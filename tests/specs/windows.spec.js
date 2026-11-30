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

describe('Colors that have to be told apart', { world: { pixi: false } }, function () {
    function lin(c) { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
    function lab(v) {
        var f = function (t) { return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116; };
        var x = f((0.4124 * v[0] + 0.3576 * v[1] + 0.1805 * v[2]) / 0.95047), y = f(0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]), z = f((0.0193 * v[0] + 0.1192 * v[1] + 0.9505 * v[2]) / 1.08883);
        return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
    }
    function apart(a, b) { return Math.sqrt(a.reduce(function (n, v, i) { return n + (v - b[i]) * (v - b[i]); }, 0)); }

    // the same measure as tools/tile-contrast.html (v1.62's worst pair was 7)
    it('no two tiles look alike at phone size, and every tile stands out from its socket', async function (ctx) {
        var w = ctx.world, css = await readSource('style.css'), kinds = w.g('COOP_TILE_TYPES').map(function (t) { return t.type; }), seen = {}, bad = [];
        for (var k = 0; k < kinds.length; k++) {
            var img = new Image();
            img.src = css.match(new RegExp('\\.tile\\[data-type="' + kinds[k] + '"\\] \\{ background-image: url\\("([^"]+)"'))[1];
            await img.decode();
            var c = document.createElement('canvas'), g = c.getContext('2d'), sum = [0, 0, 0];
            c.width = c.height = 40;
            g.fillStyle = '#12141c';
            g.fillRect(0, 0, 40, 40);
            g.drawImage(img, 0, 0, 40, 40);
            var d = g.getImageData(0, 0, 40, 40).data;
            for (var i = 0; i < d.length; i += 4) for (var j = 0; j < 3; j++) sum[j] += lin(d[i + j]) / 1600;
            seen[kinds[k]] = lab(sum);
        }
        var socket = lab([lin(0x12), lin(0x14), lin(0x1c)]);
        kinds.forEach(function (a, i) {
            if (apart(seen[a], socket) < 40) bad.push(a + ' sinks into the board');
            kinds.slice(i + 1).forEach(function (b) { var v = apart(seen[a], seen[b]); if (v < 24) bad.push(a + '-' + b + ' ' + v.toFixed(1)); });
        });
        expect(bad).toEqual([]);
    });

    var TIERS = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
    function deal(w, tiers) {
        var area = w.$('reward-area');
        w.$('game-overlay').classList.add('visible');
        w.$('overlay-btn').style.display = 'none';
        w.$('overlay-title').innerText = 'ZAFER! 5 \u00d6D\u00dcL SE\u00c7';
        area.style.display = 'flex';
        area.innerHTML = '';
        return tiers.map(function (t) {
            // the longest text of its rarity
            var r = w.g('REWARD_POOL').filter(function (x) { return x.tier === t; }).sort(function (a, b) { return b.desc.length - a.desc.length; })[0];
            var card = w.g('rewardCard')(r, 0);
            card.style.animation = 'none';
            area.appendChild(card);
            return card;
        });
    }
    function rgbs(text) { return (text.match(/rgba?\([^)]+\)/g) || []).map(function (m) { return m.match(/[\d.]+/g).slice(0, 3).map(Number); }); }
    function lum(c) { return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]); }
    function ratio(a, b) { var x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }

    it('each rarity paints its whole reward card in its own color, names itself and has its own number of stars', function (ctx) {
        var w = ctx.world, cards = deal(w, TIERS), bodies = [], ribbons = [], bad = [];
        cards.forEach(function (card, i) {
            var cs = w.win.getComputedStyle(card), rib = card.querySelector('.reward-ribbon'), rs = w.win.getComputedStyle(rib);
            var body = rgbs(cs.backgroundImage), ribbon = rgbs(rs.backgroundColor)[0];
            expect(body.length, TIERS[i] + ' has a gradient of its own').toBe(2);
            bodies.push(body[0]);
            ribbons.push(ribbon);
            body.forEach(function (c) { if (ratio(rgbs(cs.color)[0], c) < 4.5) bad.push(TIERS[i] + ' text ' + ratio(rgbs(cs.color)[0], c).toFixed(1)); });
            if (ratio(rgbs(rs.color)[0], ribbon) < 4.5) bad.push(TIERS[i] + ' ribbon text');
            expect(rib.firstChild.textContent).toBe(w.g('REWARD_TIER_LABELS')[TIERS[i]]);
            expect(rib.querySelector('.reward-stars').firstChild.nodeValue.length, TIERS[i] + ' stars').toBe(i + 1);
        });
        [bodies, ribbons].forEach(function (list, part) {
            list.forEach(function (a, i) {
                list.slice(i + 1).forEach(function (b, j) {
                    var v = apart(lab(a.map(lin)), lab(b.map(lin)));
                    if (v < 25) bad.push((part ? 'ribbon ' : 'card ') + TIERS[i] + '-' + TIERS[i + 1 + j] + ' ' + v.toFixed(1));
                });
            });
        });
        expect(bad).toEqual([]);
    });

    it('three reward cards can be read in full on every screen', function (ctx) {
        var w = ctx.world, bad = [];
        [[320, 568], [360, 640], [375, 667], [390, 701], [360, 740], [320, 781], [360, 781], [412, 781], [412, 915], [480, 900], [481, 900], [568, 320], [600, 781], [700, 900], [701, 900], [701, 781], [701, 961], [900, 781], [1000, 960], [1000, 961], [1001, 781], [1001, 960], [844, 390], [768, 1024], [1280, 800]].forEach(function (s) {
            w.frame.style.width = s[0] + 'px';
            w.frame.style.height = s[1] + 'px';
            deal(w, ['epic', 'legendary', 'legendary']).forEach(function (card, i) {
                var area = w.$('reward-area').getBoundingClientRect(), c = card.getBoundingClientRect(), text = card.querySelector('small').getBoundingClientRect(), tag = s.join('x') + ' card ' + (i + 1);
                if (text.height < 8 || text.bottom > c.bottom) bad.push(tag + ': its text is cut');
                if (c.bottom > Math.min(area.bottom, s[1]) + 1 || c.top < Math.max(area.top, 0) - 1) bad.push(tag + ': out of view (' + Math.round(c.top) + '-' + Math.round(c.bottom) + ')');
                if (c.left < -1 || c.right > s[0] + 1) bad.push(tag + ': too wide');
            });
        });
        expect(bad).toEqual([]);
    });

    it('co-op deals the same cards, translated', async function (ctx) {
        var w = ctx.world;
        w.g("setLanguage('en')");
        w.g("rollOneReward = function () { return REWARD_POOL.find(function (r) { return r.tier === 'epic'; }); }");
        w.g('coopShowRewardPick()');
        var cards = w.$('coop-reward-options').querySelectorAll('.reward-card.rarity-epic');
        expect(cards.length).toBe(3);
        expect(cards[0].querySelector('.reward-ribbon').textContent).toContain('Epic');
        expect(cards[0].querySelector('b').textContent).toBe(w.g("t(REWARD_POOL.find(function (r) { return r.tier === 'epic'; }).name)"));
        w.g("setLanguage('tr')");
    });

    it('the list of picked rewards keeps the rarity colors', function (ctx) {
        var w = ctx.world, box = w.doc.createElement('div'), seen = {};
        box.innerHTML = TIERS.map(function (t) { return '<div class="history-item rarity-' + t + '">x</div>'; }).join('');
        w.doc.body.appendChild(box);
        Array.prototype.forEach.call(box.children, function (el) { seen[w.win.getComputedStyle(el).borderLeftColor] = 1; });
        box.remove();
        expect(Object.keys(seen).length).toBe(5);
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
