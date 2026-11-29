// --- THE TOWN ---------------------------------------------------------------------------
// The hub between adventures: a painted night square (scenery.js) with the
// active hero standing in the middle and a building for everything that
// isn't fighting - the smithy (shop), the storehouse (bag / stash), the
// auction hall, the tavern (co-op), the arena (PvP), the sage's tower
// (talents), the post tower (friends / messages / party), the clan hall
// and the dungeon gate (a solo run). Profile, daily reward and the
// notifications bell sit in the header.
//
// Everything that changes gear, gold or progress is only reachable here:
// while a dungeon run or a PvP / co-op match is on, those windows stay
// shut (see townModalAllowed / toggleModal) - no shopping, re-gearing or
// trading in the middle of a fight.

const TOWN_ONLY_MODALS = ['shop-modal', 'daily-login-modal', 'profile-modal', 'leaderboard-modal', 'friends-modal', 'trade-modal',
    'guild-modal', 'clan-modal', 'titles-modal', 'talents-modal', 'achievements-modal', 'history-modal', 'auction-modal', 'account-modal'];

// The town's buildings and what each opens. Where they stand is the
// painting's business (scenery.js SCN_TOWN / scnTownLayout).
const TOWN_BUILDINGS = [
    { id: 'tower', label: 'Bilge Kulesi', sub: 'Yetenekler', open: () => toggleModal('talents-modal') },
    { id: 'auction', label: 'Müzayede Salonu', sub: 'Al - Sat', open: () => toggleModal('auction-modal') },
    { id: 'arena', label: 'Arena', sub: 'PvP', open: () => townEnterMatch('pvp-modal') },
    { id: 'smithy', label: 'Demirci', sub: 'Dükkan', open: () => { toggleModal('shop-modal'); if (typeof switchShopTab === 'function') switchShopTab('shop'); } },
    { id: 'tavern', label: 'Meyhane', sub: 'Co-op', open: () => townEnterMatch('coop-modal') },
    { id: 'store', label: 'Ambar', sub: 'Çanta & Depo', open: () => { toggleModal('shop-modal'); if (typeof switchShopTab === 'function') switchShopTab('inventory'); } },
    { id: 'post', label: 'Posta Kulesi', sub: 'Arkadaşlar', open: () => toggleModal('friends-modal') },
    { id: 'clan', label: 'Klan Salonu', sub: 'Klan', open: () => toggleModal('clan-modal') },
    { id: 'gate', label: 'Zindan Kapısı', sub: 'Solo', main: true, open: () => townEnterDungeon() },
];

// A red count bubble over a building (social.js fills it in).
function townBadge(id, x, y, r) {
    return `<g id="town-badge-${id}" style="display:none" pointer-events="none"><circle cx="${x}" cy="${y}" r="${r}" fill="#d63a2e" stroke="#16080a" stroke-width="${r * 0.16}"/>`
        + `<text x="${x}" y="${y + r * 0.36}" text-anchor="middle" font-size="${r * 1.1}" font-weight="700" fill="#fff">0</text></g>`;
}

// Breathing light on a building's own fire or crystal: [dx, dy, r, color]
const TOWN_LIGHTS = {
    tower: [0, -342, 70, '#7fdcff'], smithy: [-46, -36, 110, '#ff8a2a'], gate: [0, -60, 150, '#ff7a2a'],
    arena: [0, -70, 80, '#ff9a4a'], tavern: [0, -70, 120, '#ffb860'],
};

// The live layer over the painting, in the painting's own units: lights,
// the hero, a tap area and a sign for every building. px = units per
// screen pixel (signs keep a readable size at any scale).
function townSceneSvg(heroSrc, L, px) {
    const name = 14.5 * px, sub = 11.5 * px, pad = 8 * px;
    const lights = Object.keys(TOWN_LIGHTS).map(id => {
        const [dx, dy, r] = TOWN_LIGHTS[id], [x, y, s] = L.b[id];
        return `<circle class="town-glow" cx="${x + dx * s}" cy="${y + dy * s}" r="${r * s}" fill="url(#tl-${id})"/>`;
    }).join('');
    const defs = Object.keys(TOWN_LIGHTS).map(id => `<radialGradient id="tl-${id}"><stop offset="0" stop-color="${TOWN_LIGHTS[id][3]}" stop-opacity=".75"/><stop offset="1" stop-color="${TOWN_LIGHTS[id][3]}" stop-opacity="0"/></radialGradient>`).join('')
        + '<radialGradient id="tl-hover"><stop offset="0" stop-color="#ffd890" stop-opacity=".6"/><stop offset="1" stop-color="#ffd890" stop-opacity="0"/></radialGradient>'
        + '<linearGradient id="tl-sign" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b2233"/><stop offset="1" stop-color="#110e19"/></linearGradient>'
        + '<linearGradient id="tl-sign-main" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b8502a"/><stop offset="1" stop-color="#5c1a14"/></linearGradient>';
    const [sx, sy, ss] = L.b.smithy;
    const smoke = [0, 1, 2].map(i => `<circle class="town-smoke" style="animation-delay:${-i * 1.5}s" cx="${sx + 80 * ss}" cy="${sy - 244 * ss}" r="${(9 + i * 4) * ss}" fill="#a9adc4"/>`).join('');
    const [hx, hy, hh] = L.hero;
    const hero = heroSrc ? `<ellipse cx="${hx}" cy="${hy - hh * 0.02}" rx="${hh * 0.3}" ry="${hh * 0.05}" fill="#04050c" opacity=".6"/><image id="town-hero" href="${heroSrc}" x="${hx - hh * 0.48}" y="${hy - hh}" width="${hh * 0.96}" height="${hh}"/>` : '';
    const buildings = TOWN_BUILDINGS.map(b => {
        const [x, y, s] = L.b[b.id], [w0, h0] = SCN_TOWN_SIZE[b.id], w = w0 * s, h = h0 * s;
        const label = t(b.label), subLabel = t(b.sub), wide = Math.max(label.length * name * 0.5, subLabel.length * sub * 0.48) + pad * 2, tall = name + sub + pad * 1.5;
        const cx = Math.max(wide / 2 + 2 * px, Math.min(L.w - wide / 2 - 2 * px, x)), top = Math.min(y - pad, L.h - tall - 3 * px);
        return `<g class="town-bldg${b.main ? ' main' : ''}" id="town-b-${b.id}" data-b="${b.id}" role="button" tabindex="0" aria-label="${label} - ${subLabel}">`
            + `<ellipse class="town-hover" cx="${x}" cy="${y - h * 0.4}" rx="${w * 0.72}" ry="${h * 0.7}" fill="url(#tl-hover)"/>`
            + `<rect class="town-hit" x="${x - w / 2}" y="${y - h}" width="${w}" height="${h + tall * 0.6}" fill="transparent"/>`
            + `<g class="town-label"><rect x="${cx - wide / 2}" y="${top}" width="${wide}" height="${tall}" rx="${5 * px}" fill="url(#tl-sign${b.main ? '-main' : ''})" fill-opacity=".94" stroke="#c99a4a" stroke-width="${1.3 * px}"/>`
            + `<text class="town-label-name" x="${cx}" y="${top + pad * 0.5 + name}" text-anchor="middle" font-size="${name}">${label}</text>`
            + `<text class="town-label-sub" x="${cx}" y="${top + pad * 0.75 + name + sub}" text-anchor="middle" font-size="${sub}">${subLabel}</text></g></g>`
            + (b.id === 'post' || b.id === 'clan' ? townBadge(b.id, x + w * 0.46, y - h * 0.62, 10 * px) : '');
    }).join('');
    return `<svg id="town-svg" viewBox="0 0 ${L.w} ${L.h}" xmlns="http://www.w3.org/2000/svg"><defs>${defs}</defs>${lights}${smoke}${hero}${buildings}</svg>`;
}

// Fits the scene to the space it has: picks the tall or the wide town and
// its exact proportions, then draws the painting and the layer on top.
let townHeroSrc = null, townFitKey = '';
function townFit(force) {
    const scene = document.getElementById('town-scene'), stage = document.getElementById('town-stage');
    if (!scene || !stage) return;
    const W = scene.clientWidth, H = scene.clientHeight;
    if (!W || !H) return;
    const key = W + 'x' + H;
    if (!force && key === townFitKey) return;
    townFitKey = key;
    const L = scnTownLayout(W / H >= 1.1 ? 'wide' : 'tall', W / H);
    const w = Math.floor(Math.min(W, H * L.ratio)), h = Math.floor(w / L.ratio);
    stage.style.width = w + 'px';
    stage.style.height = h + 'px';
    document.getElementById('town-layer').innerHTML = townSceneSvg(townHeroSrc, L, L.w / w);
    sceneryMount(stage, 'town-' + L.shape);
    TOWN_BUILDINGS.forEach(b => {
        const el = document.getElementById('town-b-' + b.id);
        const go = () => { if (typeof playSound === 'function') playSound('click'); b.open(); };
        el.addEventListener('click', go);
        el.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); go(); } });
    });
    if (typeof socialUpdateBadges === 'function') socialUpdateBadges();
}
window.addEventListener('resize', () => { if (townIsOpen()) townFit(); });

function townIsOpen() { const el = document.getElementById('town-screen'); return !!el && el.style.display !== 'none' && el.style.display !== ''; }

// Gear / gold / progress windows only open outside of a fight: not during
// a dungeon run (playing, picking a reward, at the boss checkpoint), and
// not while a PvP or co-op match is on.
function townInFight() {
    if (typeof currentState !== 'undefined' && typeof STATE !== 'undefined' && (currentState === STATE.PLAYING || currentState === STATE.REWARD)) return true;
    if (typeof dungeonRun !== 'undefined' && dungeonRun) return true;
    const pb = document.getElementById('pvp-battle'), cb = document.getElementById('coop-battle');
    return !!((pb && pb.style.display === 'block') || (cb && cb.style.display === 'block'));
}
function townModalAllowed(modalId) { return TOWN_ONLY_MODALS.indexOf(modalId) === -1 || !townInFight(); }

function renderTown() {
    const root = document.getElementById('town-screen');
    if (!root) return;
    const c = typeof activeCharacter !== 'undefined' ? activeCharacter : null;
    let heroSrc = null;
    if (typeof charPortraitImg === 'function') {
        const cls = (typeof selectedClass !== 'undefined' && selectedClass) ? selectedClass.name.toLowerCase() : (c ? c.class_key : 'warrior');
        const worn = typeof heroEquippedItems === 'function' ? heroEquippedItems() : [];
        heroSrc = charPortraitImg(cls, typeof heroCurrentLook === 'function' ? heroCurrentLook() : null, worn, 'char-preview-img').getAttribute('src');
    }
    const prog = c && typeof characterLevelProgress === 'function' ? characterLevelProgress(c) : null;
    const gold = typeof currentWallet !== 'undefined' && currentWallet ? currentWallet.gold : 0;
    root.innerHTML = `<div class="town-head">
            <div class="town-who"><b id="town-name">${townClanTag()}${c ? c.name : t('Kahraman')}</b>
                ${typeof socialMe !== 'undefined' && socialMe.handle ? `<small id="town-handle" class="town-handle" title="${t('Kopyala')}">${socialEsc(socialMe.handle)} 📋</small>` : ''}<span>${c ? tf('Sv. {n}', { n: c.level }) : ''} · 🪙 <span id="town-gold">${gold}</span></span>
                ${prog ? `<div class="town-xp"><i style="width:${prog.pct}%"></i></div>` : ''}</div>
            <div class="town-tools">
                <button class="help-btn town-bell" id="town-bell-btn" title="${t('Bildirimler')}" aria-label="${t('Bildirimler')}">${uiIcon('bell')}<span id="town-bell-count" class="town-bell-count" style="display:none">0</span></button>
                <button class="help-btn" id="town-profile-btn" title="${t('Profil')}" aria-label="${t('Profil')}">${uiIcon('medal')}</button>
                <button class="help-btn" id="town-daily-btn" title="${t('Günlük Ödül')}" aria-label="${t('Günlük Ödül')}">${uiIcon('gift')}</button>
                <button class="help-btn" id="town-chars-btn" title="${t('Karakterler')}" aria-label="${t('Karakterler')}">${uiIcon('heroes')}</button>
                <button class="help-btn" onclick="toggleSoundMute()" title="${t('Ses')}" aria-label="${t('Ses')}">${uiIcon('sound')}</button>
                <button class="help-btn" onclick="toggleLanguage()" title="Türkçe / English" aria-label="Türkçe / English">${uiIcon('globe')}</button>
                <button class="help-btn" onclick="toggleModal('info-modal')" title="${t('Yardım')}" aria-label="${t('Yardım')}">${uiIcon('help')}</button>
            </div>
        </div>
        <div class="town-scene" id="town-scene"><div class="town-stage" id="town-stage"><div class="town-layer" id="town-layer"></div></div></div>
        <p class="town-hint">${t('Bir binaya dokun. Zindanda ve maçlarda dükkan, envanter ve takas kapalıdır.')}</p>`;
    townHeroSrc = heroSrc;
    townFit(true);
    const cb = document.getElementById('town-chars-btn');
    if (cb) cb.onclick = () => townToCharacters();
    document.getElementById('town-bell-btn').onclick = () => { if (typeof openNotifications === 'function') openNotifications(); };
    document.getElementById('town-profile-btn').onclick = () => toggleModal('profile-modal');
    document.getElementById('town-daily-btn').onclick = () => toggleModal('daily-login-modal');
    const hb = document.getElementById('town-handle');
    if (hb) hb.onclick = () => socialCopyHandle();
    if (typeof socialUpdateBadges === 'function') socialUpdateBadges();
}
function townClanTag() {
    const tag = typeof socialNotes !== 'undefined' && socialNotes && socialNotes.clan_tag;
    return tag ? `<span class="soc-tag">[${String(tag).replace(/[^A-Z0-9]/g, '')}]</span> ` : '';
}

function showTown() {
    const root = document.getElementById('town-screen');
    if (!root) return;
    if (typeof currentState !== 'undefined' && typeof STATE !== 'undefined') currentState = STATE.START;
    if (typeof menuHide === 'function') menuHide();
    root.style.display = 'flex'; // before drawing: the scene is fitted to its real size
    renderTown();
    document.body.classList.add('in-town');
    if (typeof pfxAmbientTown === 'function') pfxAmbientTown(); // fireflies over the scene (pfx.js)
    if (typeof socialTouch === 'function') socialTouch('town');
}
function hideTown() {
    const root = document.getElementById('town-screen');
    if (root) root.style.display = 'none';
    document.body.classList.remove('in-town');
    if (typeof pfxAmbientStop === 'function') pfxAmbientStop();
}

// The dungeon gate: a fresh solo run.
function townEnterDungeon() {
    hideTown();
    const ov = document.getElementById('game-overlay');
    if (ov) ov.classList.remove('visible');
    ['class-selection', 'mode-selection', 'reward-area', 'boss-checkpoint'].forEach(id => { const el = document.getElementById(id); if (el) el.style.display = 'none'; });
    if (typeof resetGame === 'function') resetGame();
    if (typeof startLevel === 'function') startLevel();
    if (typeof runStart === 'function') runStart();
}

// The arena / the tavern: the PvP or co-op window over the game (the town
// comes back when it closes - toggleModal).
function townEnterMatch(modalId) {
    hideTown();
    if (typeof socialTouch === 'function') socialTouch(modalId === 'pvp-modal' ? 'pvp' : 'coop');
    toggleModal(modalId);
}

// Back to the character list (switch hero).
function townToCharacters() {
    hideTown();
    if (typeof selectedClass !== 'undefined') selectedClass = null;
    const ov = document.getElementById('game-overlay');
    if (ov) ov.classList.add('visible');
    ['mode-selection', 'reward-area', 'boss-checkpoint'].forEach(id => { const el = document.getElementById(id); if (el) el.style.display = 'none'; });
    if (typeof renderClassButtons === 'function') renderClassButtons();
}
