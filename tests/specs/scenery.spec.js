// The painted places (scenery.js), the main menu (menu.js) and how the
// town's live layer sits on its painting. Worlds paint nothing unless they
// ask ({ scenery: true }) - it would only slow the other suites down.

function paintedColors(cv) {
    var d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data, seen = {}, clear = 0;
    for (var i = 0; i < d.length; i += 4 * 97) {
        if (d[i + 3] < 250) clear++;
        seen[(d[i] >> 4) + ',' + (d[i + 1] >> 4) + ',' + (d[i + 2] >> 4)] = 1;
    }
    return { colors: Object.keys(seen).length, clear: clear };
}

describe('Scenery (scenery.js)', { world: { pixi: false, scenery: true } }, function () {
    ['title', 'crypt', 'moss', 'ember', 'abyss', 'town-tall', 'town-wide'].forEach(function (kind) {
        it(kind + ': covers its whole box, with real detail', function (ctx) {
            var w = ctx.world, cv = w.doc.createElement('canvas'), wide = kind !== 'town-tall';
            expect(w.g('sceneryPaint')(cv, kind, wide ? 400 : 200, wide ? 200 : 320)).toBe(true);
            var r = paintedColors(cv);
            expect(r.clear, 'see-through spots').toBe(0);
            expect(r.colors, 'different colors').toBeGreaterThan(25);
        }, { timeout: 45000 });
    });

    it('painting never touches the game\'s own random numbers', function (ctx) {
        var w = ctx.world, calls = 0, real = w.win.Math.random;
        w.win.Math.random = function () { calls++; return real(); };
        try { w.g('sceneryPaint')(w.doc.createElement('canvas'), 'moss', 200, 120); } finally { w.win.Math.random = real; }
        expect(calls).toBe(0);
    }, { timeout: 45000 });

    it('the arena has one backdrop behind the fighters, repainted only when the place changes', async function (ctx) {
        var w = ctx.world;
        await startSolo(w, 'WARRIOR', { level: 1 });
        var hud = w.$('solo-hud'), cv = hud.firstElementChild;
        expect(cv.className).toBe('scenery-canvas');
        expect(cv.dataset.key).toContain('crypt:');
        var key = cv.dataset.key;
        w.g("cgSetSceneTier(document.getElementById('solo-hud'), 4)");
        expect(cv.dataset.key, 'same place, same size: not repainted').toBe(key);
        w.g("cgSetSceneTier(document.getElementById('solo-hud'), 6)");
        expect(cv.dataset.key).toContain('moss:');
        expect(hud.getElementsByClassName('scenery-canvas').length).toBe(1);
        expect(w.win.getComputedStyle(cv).pointerEvents).toBe('none');
    }, { timeout: 45000 });

    it('an unknown scene, or a box that is not on screen, is simply skipped', function (ctx) {
        var w = ctx.world, box = w.doc.createElement('div');
        expect(w.g('sceneryMount')(box, 'nowhere')).toBe(null);
        var cv = w.g('sceneryMount')(box, 'crypt');
        expect(cv.dataset.key === undefined, 'nothing painted off screen').toBe(true);
    });
});

describe('Main menu (menu.js)', { world: false }, function () {
    it('opens with the hero list, its title, a play button and the hero in full', async function () {
        var w = await createWorld({ pixi: false });
        try {
            expect(w.g('menuIsOpen()')).toBe(true);
            expect(w.$('class-selection').closest('#main-menu') !== null, 'the list is in the menu').toBe(true);
            expect(w.$('menu-title').textContent).toBe('KAHRAMANINI SEÇ');
            expect(w.$('menu-play').style.display).toBe('block');
            expect(w.$('menu-play').textContent).toContain('Tester');
            expect(decodeURIComponent(w.$('menu-hero').firstChild.src), 'the whole body, not the list bust').not.toContain('viewBox="5 -5 190 190"');
        } finally { w.destroy(); }
    });

    it('the play button goes to town; switching heroes brings the menu back; English too', async function () {
        var w = await createWorld({ pixi: false });
        try {
            w.$('menu-play').click();
            await w.settle(500);
            expect(w.g('townIsOpen()')).toBe(true);
            expect(w.g('menuIsOpen()')).toBe(false);
            w.$('town-chars-btn').click();
            expect(w.g('menuIsOpen()')).toBe(true);
            expect(w.g('townIsOpen()')).toBe(false);
            w.$('menu-lang').click();
            expect(w.$('menu-play').textContent).toBe('Play as Tester');
            w.g("setLanguage('tr')");
        } finally { w.destroy(); }
    });

    it('a fight never starts under the menu', async function () {
        var w = await createWorld({ pixi: false });
        try {
            expect(w.g('menuIsOpen()')).toBe(true);
            await startSolo(w, 'WARRIOR');
            expect(w.g('menuIsOpen()')).toBe(false);
        } finally { w.destroy(); }
    });

    it('a new player (no hero yet) gets no play button', async function () {
        var w = await createWorld({ pixi: false, noCharacter: true });
        try {
            expect(w.g('menuIsOpen()')).toBe(true);
            expect(w.$('menu-play').style.display).toBe('none');
        } finally { w.destroy(); }
    });

    it('server down: the message and the retry button show in the menu', async function () {
        var w = await createWorld({ pixi: false, serverDown: true, allowBootErrors: true });
        try {
            await w.settle(3000);
            if (!w.$('server-retry-btn')) w.g('charShowServerDown()');
            expect(w.g('menuIsOpen()')).toBe(true);
            expect(w.$('main-menu').contains(w.$('server-retry-btn'))).toBe(true);
            expect(w.$('menu-title').textContent).toBe('SUNUCUYA BAĞLANILAMIYOR');
            expect(w.$('menu-play').style.display).toBe('none');
        } finally { w.destroy(); }
    });

    [[360, 640], [390, 844], [640, 360], [768, 1024], [1280, 720], [1920, 1080]].forEach(function (vp) {
        it('menu and login fit ' + vp.join('x'), async function () {
            var w = await createWorld({ pixi: false, viewport: { width: vp[0], height: vp[1] } });
            try {
                w.$('auth-gate').style.display = 'flex';
                ['menu-panel', 'menu-play', 'auth-panel'].forEach(function (id) {
                    var b = w.$(id).getBoundingClientRect();
                    expect(b.width > 0 && b.left >= -0.5 && b.top >= -0.5 && b.right <= vp[0] + 0.5 && b.bottom <= vp[1] + 0.5, id + ' ' + JSON.stringify(b)).toBe(true);
                });
                ['menu-panel', 'auth-panel'].forEach(function (id) { expect(w.$(id).scrollWidth - w.$(id).clientWidth, id + ' sideways').toBe(0); });
            } finally { w.destroy(); }
        });
    });
});

describe('Town layout (scenery.js + town.js)', { world: false }, function () {
    // tall and wide towns: on every screen the scene fits, each sign stays
    // inside it and no sign covers another one
    [[360, 640], [375, 812], [640, 360], [768, 1024], [1024, 768], [1440, 810], [1920, 1080]].forEach(function (vp) {
        it('signs stay apart and on screen at ' + vp.join('x'), async function () {
            var w = await createWorld({ pixi: false, viewport: { width: vp[0], height: vp[1] } });
            try {
                w.$('menu-play').click();
                await w.settle(500);
                var signs = w.g('TOWN_BUILDINGS').map(function (b) {
                    var r = w.$('town-b-' + b.id).getElementsByClassName('town-label')[0].getBoundingClientRect();
                    expect(r.left >= -1 && r.right <= vp[0] + 1 && r.top >= 0 && r.bottom <= vp[1] + 1, b.id + ' ' + JSON.stringify(r)).toBe(true);
                    return { id: b.id, r: r };
                });
                signs.forEach(function (a, i) {
                    signs.slice(i + 1).forEach(function (b) {
                        var x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), y = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
                        expect(x > 1 && y > 1, a.id + ' sign over ' + b.id).toBe(false);
                    });
                });
            } finally { w.destroy(); }
        });
    });

    it('turning the screen switches between the tall and the wide town', async function () {
        var w = await createWorld({ pixi: false, viewport: { width: 390, height: 844 } });
        try {
            w.$('menu-play').click();
            await w.settle(500);
            expect(w.$('town-stage')._sceneryKind).toBe('town-tall');
            w.frame.style.width = '844px'; w.frame.style.height = '390px';
            w.win.dispatchEvent(new w.win.Event('resize'));
            expect(w.$('town-stage')._sceneryKind).toBe('town-wide');
            w.$('town-b-store').dispatchEvent(new w.win.MouseEvent('click', { bubbles: true }));
            expect(w.$('shop-modal').classList.contains('visible'), 'buildings still open').toBe(true);
        } finally { w.destroy(); }
    });
});
