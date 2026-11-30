// getElementById, not querySelector('.grid') - pvp-grid/coop-grid share the
// same "grid" class for sizing and both appear earlier in the DOM than the
// solo #grid, so the class selector was silently grabbing pvp-grid instead:
// createBoard() would append the class-selection overlay and all 64 tiles
// into the (hidden, zero-size) PvP modal instead of the visible board.
const gridDisplay = document.getElementById('grid');
const logDisplay = document.getElementById('log');
const turnBanner = document.getElementById('turn-banner');
const aiCursor = document.getElementById('ai-cursor');

const overlay = document.getElementById('game-overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlayBtn = document.getElementById('overlay-btn');
const rewardArea = document.getElementById('reward-area');
const enemySprite = document.getElementById('enemy-sprite');

const width = 8;
const tiles = [];

// --- STATS ---
// teamHeal only ever matters in co-op (coop.js's teamheal tile, never
// spawned in solo or PvP) - kept here anyway since this is the one shared
// stat pool every mode reads, same as every other stat.
let TILE_STATS = {
    sword: 6, heart: 4, shield: 5, energy: 12,
    skull_dmg: 25, skull_self_dmg: 12, ult_dmg: 35, lifeSteal: 0, teamHeal: 6
};

// Rebuilds TILE_STATS from scratch: base numbers, then the selected class's
// passive, then permanent equipped-item bonuses, then this-run-only active
// achievement bonuses. Called at the start of every mode's actual run/match
// (solo's resetGame, the class-selection handler, pvp.js's pvpStartMatch,
// coop.js's coopBeginRun) so a previous run's temporary reward picks
// (REWARD_POOL, further down this file) can never leak into a new one,
// regardless of which mode that new one is - TILE_STATS is one shared pool
// every mode reads, so "the run is over" has to mean the same clean slate
// everywhere, not just in whichever mode happened to build it last.
function rebuildTileStats() {
    TILE_STATS = { sword: 6, heart: 4, shield: 5, energy: 12, skull_dmg: 25, skull_self_dmg: 12, ult_dmg: 35, lifeSteal: 0, teamHeal: 6 };
    if (selectedClass) selectedClass.passive(TILE_STATS);
    // the character's level (characters.js CLASS_GROWTH)
    if (selectedClass && typeof applyCharacterLevelBonuses === 'function') applyCharacterLevelBonuses(TILE_STATS, selectedClass.name.toLowerCase());
    applyEquippedItemBonuses(TILE_STATS, currentOwnedItems);
    applyActiveAchievementBonuses(TILE_STATS, currentActiveAchievements);
    applyLearnedTalentBonuses(TILE_STATS, currentLearnedTalents);
    rewardBase = { ...TILE_STATS };
    rewardGains = {};
}

// What the run started with, and what its picked rewards added to each
// stat so far: { raw: as written on the rewards, real: after softGain }.
let rewardBase = {}, rewardGains = {};

// Talent tree (Phase 1) - permanent, run-independent bonuses spent from
// points earned via PvP wins + daily quests claimed (see
// supabase/schema.sql's get_talent_status/learn_talent - both already
// protected by their own trusted RPCs, so there's nothing new to cheat
// here). Each talent is a single unlock, no multi-rank complexity. Keep
// this catalog's keys in sync with schema.sql's talent_defs table by hand,
// same tradeoff as ITEM_BASES/item_bases.
const TALENT_CATALOG = {
    iron_will:      { name: 'Demir İrade', emoji: '🛡️', desc: '+2 Kalkan (kalıcı)', bonus: (s) => { s.shield += 2; } },
    sharp_blade:    { name: 'Keskin Kılıç', emoji: '⚔️', desc: '+2 Kılıç (kalıcı)', bonus: (s) => { s.sword += 2; } },
    healing_touch:  { name: 'Şifa Dokunuşu', emoji: '💖', desc: '+1 Kalp (kalıcı)', bonus: (s) => { s.heart += 1; } },
    energy_flow:    { name: 'Enerji Akışı', emoji: '⚡', desc: '+2 Enerji (kalıcı)', bonus: (s) => { s.energy += 2; } },
    lethal_strike:  { name: 'Öldürücü Vuruş', emoji: '💀', desc: '+5 Kafatası Hasarı (kalıcı)', bonus: (s) => { s.skull_dmg += 5; } },
    ultimate_power: { name: 'Ultimate Gücü', emoji: '💥', desc: '+5 Ult Gücü (kalıcı)', bonus: (s) => { s.ult_dmg += 5; } }
};
let currentLearnedTalents = [];

function applyLearnedTalentBonuses(stats, learnedIds) {
    (learnedIds || []).forEach(id => {
        let def = TALENT_CATALOG[id];
        if (def && def.bonus) def.bonus(stats);
    });
}

// Enemies used to read the player's own TILE_STATS, so every reward the
// player picked up also buffed enemy tile-match damage/healing. Enemies
// now have their own stat pool that scales with level/boss independently.
let ENEMY_TILE_STATS = { sword: 4, heart: 3, shield: 4, energy: 10, skull_dmg: 15, skull_self_dmg: 8 };

// Minion variety, ported from co-op's COOP_MINION_TYPES (coop.js) so solo
// levels have the same flavor - a minion's actual tile-match damage still
// comes from ENEMY_TILE_STATS/AI move quality (unchanged), these are
// additional twists layered on top: armored starts the fight with a shield
// to break through, swift gets an extra consecutive move each of its turns
// (reuses the same extraTurnTriggered mechanism a 4-match grants the
// player, see endTurnLogic), drain chips the player's own ult charge
// whenever it lands a hit.
const MINION_TYPES = ['normal', 'armored', 'swift', 'drain'];
const MINION_ARMORED_PCT = 0.3; // starting armor as a fraction of the level's max HP
const MINION_DRAIN_AMOUNT = 15; // flat ult-charge % stolen per drain hit
const MINION_LOG = {
    normal: '', boss: '',
    armored: '🛡️ Zırhlı düşman - önce zırhını kırman gerekiyor.',
    swift: '⚡ Hızlı düşman - her turunda bir kez ekstra hamle yapıyor.',
    drain: '🌀 Enerji emen düşman - saldırısı ult şarjını da çalıyor.'
};
function minionTypeForLevel(lvl) {
    return (lvl % 5 === 0) ? 'boss' : MINION_TYPES[(lvl - 1) % MINION_TYPES.length];
}
let currentMinionType = 'normal';
let swiftBonusUsed = false; // one extra move per enemy turn, not per match
// Solo difficulty in one place (tests/balance.html tunes these live, see
// docs/BALANCE-R0.md for how they were chosen).
const BALANCE = {
    enemyHpBase: 140,       // a floor-1 monster's HP (was 50: fights lasted 2-4 turns)
    enemyHpPerLevel: 12,    // + per floor
    bossHpMult: 1.2,        // a boss floor's HP on top
    enemyPower: 0.55,       // every enemy tile's power (x the base numbers below) - longer
                            // fights, so each hit is softer
    enemyStatGrowth: 0.12,  // enemy tile power + per floor (x of floor 1)
    bossStatMult: 1.0,      // a boss hits like a monster of its floor - its edge is its AI
    enrageMult: 1.15,       // ... and this much harder below half HP
    bossCareless: 0.6,      // share of a boss's turns played like a monster's (which errs 30%) -
                            // a boss that always found the best move chained extra turns at will
    // Runs have to end (v1.65, solo and co-op, never PvP; measured with
    // tests/balance-run.html, see docs/BALANCE-R0.md)
    lateFloor: 10,          // after this floor ...
    lateGrowth: 1.05,       // ... enemy HP and power also grow by this factor per floor
    lateGrowthCoop: 1.02,   // softer in co-op: HP stays 100, one reward a floor, enemies x1.5 already
    armorCarry: 0.25,       // share of the armor kept for the next floor
    armorCap: 0.75,         // most armor, x max HP
    energyCap: 30,          // most ult charge (%) a plain match of 3 gives
    gainPower: 0.6,         // picked rewards: past a doubled stat, gains follow this power (softGain)
};
function lateFloorScale(lvl, coop) { return Math.pow(coop ? BALANCE.lateGrowthCoop : BALANCE.lateGrowth, Math.max(0, lvl - BALANCE.lateFloor)); }
// An enemy's HP on a floor (co-op adds its own tax on top).
function enemyMaxHpForLevel(lvl, isBoss, coop) {
    return (BALANCE.enemyHpBase + (lvl - 1) * BALANCE.enemyHpPerLevel) * (isBoss ? BALANCE.bossHpMult : 1) * lateFloorScale(lvl, coop);
}
// Armor after gaining some: never past the cap.
function cappedArmor(armor, gain, maxHP) { return Math.max(armor, Math.min(armor + gain, Math.round(maxHP * BALANCE.armorCap))); }
function getEnemyStatsForLevel(lvl, isBoss, coop) {
    let scale = 1 + (lvl - 1) * BALANCE.enemyStatGrowth;
    if (isBoss) scale *= BALANCE.bossStatMult;
    scale *= BALANCE.enemyPower * lateFloorScale(lvl, coop);
    return {
        sword: Math.round(4 * scale),
        heart: Math.round(3 * scale),
        shield: Math.round(4 * scale),
        energy: Math.round(10 * scale),
        skull_dmg: Math.round(15 * scale),
        skull_self_dmg: Math.round(8 * scale)
    };
}

// Fraction of missing HP restored when moving on to the next level.
const LEVEL_CLEAR_HEAL_PERCENT = 0.5;
// Chance a non-boss floor drops an item (bosses always do).
const LOOT_FLOOR_CHANCE = 0.5;

// --- SPEED BONUS (TIME MULTIPLIER) ---
// Only applies to the player's own moves. The faster you swap after
// regaining control, the bigger the multiplier on that move's effect
// (and any chain reaction it causes). Letting the window expire never
// costs a turn - the bonus just decays back down to a neutral x1.
const SPEED_BONUS_WINDOW_MS = 8000;
const SPEED_BONUS_MAX_MULT = 2.0;
let turnStartTime = null;
let currentMoveTimeMultiplier = 1;
let speedBonusInterval = null;

function getTimeMultiplier() {
    if (!turnStartTime) return 1;
    let elapsed = Date.now() - turnStartTime;
    let ratio = Math.max(0, 1 - elapsed / SPEED_BONUS_WINDOW_MS);
    return 1 + ratio * (SPEED_BONUS_MAX_MULT - 1);
}

function updateSpeedBonusUI() {
    let el = document.getElementById('speed-bonus');
    let mult = getTimeMultiplier();
    // G1 - an idle player gets a gentle hint after a few seconds (see
    // sharedboard.js's sbMaybeShowHint); rides this existing 100ms ticker.
    if (turnStartTime && isPlayerTurn && !isProcessing && currentState === STATE.PLAYING) sbMaybeShowHint(soloBoard, Date.now() - turnStartTime);
    if (!turnStartTime || mult <= 1.02) {
        el.style.display = 'none';
        return;
    }
    el.style.display = 'block';
    el.innerText = `⚡x${mult.toFixed(1)}`;
    // Faz 11 (graphics roadmap, 2nd wave) - depleting progress underline.
    if (typeof cgSetSpeedBonusProgress === 'function') cgSetSpeedBonusProgress('speed-bonus', (mult - 1) / (SPEED_BONUS_MAX_MULT - 1));
}

function startPlayerTimer() {
    if (currentState !== STATE.PLAYING || !isPlayerTurn) return;
    turnStartTime = Date.now();
    clearInterval(speedBonusInterval);
    speedBonusInterval = setInterval(updateSpeedBonusUI, 100);
    updateSpeedBonusUI();
}

function stopPlayerTimer() {
    if (typeof sbClearHint === 'function') sbClearHint(soloBoard);
    clearInterval(speedBonusInterval);
    speedBonusInterval = null;
    turnStartTime = null;
    document.getElementById('speed-bonus').style.display = 'none';
}

// --- HISTORY TRACKING ---
let pickedRewards = [];
let totalStatsGained = {
    sword: 0, shield: 0, heart: 0, energy: 0,
    skull_dmg: 0, skull_self_dmg: 0, ult_dmg: 0, lifeSteal: 0, maxHP: 0
};

const STATE = { START: 0, PLAYING: 1, REWARD: 2, GAMEOVER: 3 };
let currentState = STATE.START;
let rewardPicksLeft = 1;

// --- CLASS DEFINITIONS ---
// Each ultEffect takes a "combat context" (ctx) instead of touching
// playerHP/enemyHP/inflictDamage/log directly, so the exact same class
// definitions work whether the opponent is the local AI (single-player,
// makeSinglePlayerCombatContext) or a real networked player (PvP,
// makePvpCombatContext in pvp.js) - the class doesn't need to know which.
// useUltimate() already handles the post-ult win-check for every class
// uniformly, so no ultEffect needs to call anything win-related itself.
const CLASSES = {
    WARRIOR: {
        name: "Warrior", emoji: "🛡️",
        desc: "<b>Tank:</b> +2 Bonus Zırh kazanır. Ult, Zırhına göre hasar verir.",
        passive: (stats) => { stats.shield += 2; },
        dodgeChance: 0, incomingDmgMult: 1.0,
        ultName: "SHIELD SLAM",
        ultEffect: (ctx) => {
            let dmg = TILE_STATS.ult_dmg + ctx.getSelfArmor();
            ctx.dealDamageToOpponent(dmg);
            ctx.log(tf('ULT: Shield Slam {dmg} hasar verdi!', { dmg }), "log-hit");
            if (ctx.applyStatusToOpponent) ctx.applyStatusToOpponent('stun', 1); // status.js (solo)
        }
    },
    BERSERKER: {
        name: "Berserker", emoji: "🪓",
        desc: "<b>DPS:</b> +5 Kılıç / +15 Kafatası Hasarı, ama <b>%15 DAHA FAZLA HASAR</b> alır.",
        passive: (stats) => { stats.sword += 5; stats.skull_dmg += 15; },
        dodgeChance: 0, incomingDmgMult: 1.15,
        ultName: "BLOOD LUST",
        ultEffect: (ctx) => {
            ctx.dealDirectDamageToSelf(10);
            ctx.dealDamageToOpponent(TILE_STATS.ult_dmg * 2);
            ctx.log(t('ULT: Blood Lust çift hasar verdi!'), "log-crit");
            if (ctx.applyStatusToOpponent) ctx.applyStatusToOpponent('bleed', 3);
        }
    },
    ROGUE: {
        name: "Rogue", emoji: "🗡️",
        desc: "<b>Kombo:</b> Hızlı Enerji kazanır. Ult, <b>EKSTRA TUR</b> verir.",
        passive: (stats) => { stats.energy += 5; },
        dodgeChance: 0.1, incomingDmgMult: 1.0,
        ultName: "ASSASSINATE",
        ultEffect: (ctx) => {
            ctx.dealDamageToOpponent(TILE_STATS.ult_dmg);
            ctx.grantExtraTurn();
            ctx.log(t('ULT: Assassinate! Ekstra Tur!'), "log-match");
            if (ctx.applyStatusToOpponent) ctx.applyStatusToOpponent('poison', 4);
        }
    },
    ARCHER: {
        name: "Archer", emoji: "🏹",
        desc: "<b>Delici:</b> <b>%20 Savuşturma</b>. Ult, Zırhı yok sayıp doğrudan can hasarı verir.",
        passive: (stats) => {},
        dodgeChance: 0.2, incomingDmgMult: 1.0,
        ultName: "PIERCING SHOT",
        ultEffect: (ctx) => {
            let pierceDmg = TILE_STATS.ult_dmg + (TILE_STATS.sword * 2);
            ctx.dealDirectDamageToOpponent(pierceDmg);
            ctx.log(tf('ULT: Piercing Shot zırhı yok saydı! -{pierceDmg} Can', { pierceDmg }), "log-crit");
            if (ctx.applyStatusToOpponent) ctx.applyStatusToOpponent('bleed', 3);
        }
    },
    MAGE: {
        name: "Mage", emoji: "🧙",
        desc: "<b>Ölçeklenme:</b> +10 Enerji, +25 Ult Gücü. Ult her kullanımda <b>+10 Güç</b> kazanır.",
        passive: (stats) => { stats.energy += 10; stats.ult_dmg += 25; },
        dodgeChance: 0.05, incomingDmgMult: 1.0,
        ultName: "ARCANE BLAST",
        ultEffect: (ctx) => {
            ctx.dealDamageToOpponent(TILE_STATS.ult_dmg);
            TILE_STATS.ult_dmg += 10;
            ctx.log(tf("ULT: Güç {val}'e yükseldi!", { val: TILE_STATS.ult_dmg }), "log-match");
            if (ctx.applyStatusToOpponent) ctx.applyStatusToOpponent('burn', 4);
        }
    },
    NECROMANCER: {
        name: "Necromancer", emoji: "🧟",
        desc: "<b>Can Emme:</b> +%3 Can Çalma, +8 Kafatası Hasarı. Ult hasar verir ve yarısını iyileştirir.",
        passive: (stats) => { stats.lifeSteal += 3; stats.skull_dmg += 8; },
        dodgeChance: 0, incomingDmgMult: 1.0,
        ultName: "SOUL SIPHON",
        ultEffect: (ctx) => {
            let dmg = TILE_STATS.ult_dmg;
            let heal = Math.floor(dmg * 0.5);
            ctx.dealDamageToOpponent(dmg);
            ctx.healSelf(heal);
            ctx.log(tf('ULT: Soul Siphon {dmg} hasar verdi, {heal} iyileştirdi!', { dmg, heal }), "log-crit");
            if (ctx.applyStatusToOpponent) ctx.applyStatusToOpponent('poison', 4);
        }
    },
    PALADIN: {
        name: "Paladin", emoji: "⚜️",
        desc: "<b>Kalkan:</b> +3 Zırh, +2 İyileşme, <b>%10 DAHA AZ</b> hasar alır. Ult büyük iyileştirir, biraz hasar verir.",
        passive: (stats) => { stats.shield += 3; stats.heart += 2; },
        dodgeChance: 0, incomingDmgMult: 0.9,
        ultName: "DIVINE JUDGEMENT",
        ultEffect: (ctx) => {
            let heal = Math.floor(TILE_STATS.heart * 3);
            let dmg = Math.floor(TILE_STATS.ult_dmg * 0.6);
            ctx.healSelf(heal);
            ctx.dealDamageToOpponent(dmg);
            ctx.log(tf('ULT: Divine Judgement {heal} iyileştirdi, {dmg} hasar verdi!', { heal, dmg }), "log-heal");
            if (ctx.applyStatusToOpponent) ctx.applyStatusToOpponent('weaken', 2);
        }
    },
    // Effects roadmap Faz 7 - the first new class: nature, healing, poison
    DRUID: {
        name: "Druid", emoji: "🌿",
        desc: "<b>Doğa:</b> +3 İyileşme, +2 Zırh. Ult hasar verir, iyileştirir ve düşmanı <b>ZEHİRLER</b>.",
        passive: (stats) => { stats.heart += 3; stats.shield += 2; },
        dodgeChance: 0.05, incomingDmgMult: 1.0,
        ultName: "WRATH OF NATURE",
        ultEffect: (ctx) => {
            let dmg = Math.floor(TILE_STATS.ult_dmg * 0.8);
            let heal = Math.floor(TILE_STATS.heart * 1.2);
            ctx.dealDamageToOpponent(dmg);
            ctx.healSelf(heal);
            ctx.log(tf('ULT: Wrath of Nature {dmg} hasar verdi, {heal} iyileştirdi!', { dmg, heal }), "log-heal");
            if (ctx.applyStatusToOpponent) ctx.applyStatusToOpponent('poison', 3);
        }
    },
    // the storm: fast energy, chained lightning, an ult that charges the next one
    STORMCALLER: {
        name: "Stormcaller", emoji: "⚡",
        desc: "<b>Fırtına:</b> +6 Enerji, +2 Kılıç. Ult hasar verir, ultun <b>%30'unu geri doldurur</b> ve düşmanı sersemletir.",
        passive: (stats) => { stats.energy += 6; stats.sword += 2; },
        dodgeChance: 0.05, incomingDmgMult: 1.0,
        ultName: "TEMPEST",
        ultEffect: (ctx) => {
            let dmg = TILE_STATS.ult_dmg;
            ctx.dealDamageToOpponent(dmg);
            ctx.addEnergy(30);
            ctx.log(tf('ULT: Tempest {dmg} hasar verdi, ult %30 doldu!', { dmg }), "log-crit");
            if (ctx.applyStatusToOpponent) ctx.applyStatusToOpponent('stun', 1);
        }
    },
    // bombs, acid and tonics: skull damage, a little healing, poison + weakness
    ALCHEMIST: {
        name: "Alchemist", emoji: "⚗️",
        desc: "<b>Simya:</b> +8 Kafatası Hasarı, +2 İyileşme. Ult hasar verir, biraz iyileştirir, düşmanı <b>ZEHİRLER</b> ve <b>ZAYIFLATIR</b>.",
        passive: (stats) => { stats.skull_dmg += 8; stats.heart += 2; },
        dodgeChance: 0.05, incomingDmgMult: 1.0,
        ultName: "GRAND CONCOCTION",
        ultEffect: (ctx) => {
            let dmg = TILE_STATS.ult_dmg;
            let heal = Math.floor(TILE_STATS.heart * 1.5);
            ctx.dealDamageToOpponent(dmg);
            ctx.healSelf(heal);
            ctx.log(tf('ULT: Grand Concoction {dmg} hasar verdi, {heal} iyileştirdi!', { dmg, heal }), "log-crit");
            if (ctx.applyStatusToOpponent) { ctx.applyStatusToOpponent('poison', 3); ctx.applyStatusToOpponent('weaken', 2); }
        }
    }
};
let selectedClass = null;

// The single-player implementation of the combat context described above.
function makeSinglePlayerCombatContext() {
    return {
        dealDamageToOpponent(amount) {
            inflictDamage('enemy', amount);
            if (typeof cgCombatText === 'function') cgCombatText(document.getElementById('enemy-sprite'), '-' + amount, 'crit', CG_IMPACT_DELAY_MS);
        },
        dealDirectDamageToOpponent(amount) {
            if (enemyHP > 0) {
                enemyHP -= amount;
                showFloatingText(`-${amount}`, document.getElementById('enemy-hp-bar'), "#e74c3c");
                gridDisplay.classList.remove('shake');
                void gridDisplay.offsetWidth;
                gridDisplay.classList.add('shake');
            }
        },
        dealDirectDamageToSelf(amount) { playerHP -= amount; },
        healSelf(amount) { playerHP = Math.min(playerHP + amount, maxPlayerHP); },
        getSelfArmor() { return playerArmor; },
        // Added for UNIQUE_PASSIVES (items.js) - the class-ultEffect
        // callers above never needed to READ hp or ADD armor/energy
        // directly, only deal damage/heal, so these didn't exist yet.
        getSelfHP() { return playerHP; },
        getMaxHP() { return maxPlayerHP; },
        addArmor(amount) { playerArmor = cappedArmor(playerArmor, amount, maxPlayerHP); },
        addEnergy(amount) { ultCharge = Math.min(ultCharge + amount, 100); },
        grantExtraTurn() { extraTurnTriggered = true; },
        // status.js - only the solo context has it; the class ults check for it
        applyStatusToOpponent(key, turns) { if (typeof statusApply === 'function') statusApply('enemy', key, turns); },
        log(msg, cls) { log(msg, cls); }
    };
}

let playerHP = 100, maxPlayerHP = 100, playerArmor = 0, ultCharge = 0;
let level = 1, enemyHP = 50, maxEnemyHP = 50, enemyArmor = 0;
let logCounter = 1;

let isProcessing = false;
let isPlayerTurn = true;
let extraTurnTriggered = false;
let isMouseDown = false;
let selectedTile = null;
let touchMoveScheduled = false;

// Without these, isMouseDown never resets after an invalid tap/drag,
// which permanently disabled the "reselect on invalid move" behavior.
document.addEventListener('mouseup', () => { isMouseDown = false; });
document.addEventListener('touchend', () => { isMouseDown = false; });

const tileTypes = [
    { type: 'sword', symbol: '⚔️' },
    { type: 'heart', symbol: '💖' },
    { type: 'shield', symbol: '🛡️' },
    { type: 'energy', symbol: '⚡' },
    { type: 'skull', symbol: '💀' }
];

// --- GAME FLOW ---

// The start screen: the player's characters when the server has them
// (characters.js), otherwise (offline / still loading) a plain class pick.
function renderClassButtons() {
    if (typeof menuShow === 'function') menuShow(); // the main menu (menu.js) holds the list
    if (typeof charactersLoaded !== 'undefined' && charactersLoaded && typeof renderCharacterSelect === 'function') {
        renderCharacterSelect();
        return;
    }
    const container = document.getElementById('class-selection');
    container.innerHTML = '';
    container.style.display = 'flex';
    overlayBtn.style.display = 'none';

    Object.keys(CLASSES).forEach(key => {
        const c = CLASSES[key];
        const btn = document.createElement('button');
        btn.className = 'reward-btn rarity-rare';
        btn.innerHTML = `<b>${c.emoji} ${c.name}</b><small>${t(c.desc)}</small>`;
        btn.onclick = () => pickClass(c);
        container.appendChild(btn);
    });
    if (typeof menuRefresh === 'function') menuRefresh();
}

// Starts playing as a class (the active character's, or a plain pick).
function pickClass(c) {
    if (typeof menuHide === 'function') menuHide();
    selectedClass = c;
    if (typeof trackEvent === 'function') trackEvent('class_selected', { class: c.name.toLowerCase() });
    // getElementById, not querySelector('.stat-box div:first-child') -
    // pvp-modal/coop-modal have their own .stat-box elements earlier in
    // the DOM than the solo HUD, so the class selector was silently
    // writing the class name into a hidden modal instead of the
    // visible "YOU" label (the same class of bug as gridDisplay above).
    const playerBox = document.getElementById('player-class-label');
    playerBox.style.color = 'var(--accent)';
    playerBox.innerHTML = `${c.emoji} ${c.name.toUpperCase()}`;
    if (typeof charUpdateHudLabel === 'function') charUpdateHudLabel();
    setMyPortraitEverywhere(c.name.toLowerCase());
    // Picking a class is also PvP/co-op's own "start of run" moment
    // (they never call resetGame() - that's solo's own start path),
    // so this needs the exact same clean-slate rebuild.
    rebuildTileStats();
    document.getElementById('ult-btn-label').innerText = tf('{name} KULLAN (%100)', { name: c.ultName });
    updateUI();
    document.getElementById('class-selection').style.display = 'none';
    // the town is the hub between adventures (town.js); the old mode picker
    // is the fallback when it isn't there
    if (typeof showTown === 'function') showTown(); else renderModeButtons();
}

// Shown right after a class is picked, before anything actually starts -
// class selection used to fall straight into solo's "READY, X? / START
// BATTLE" prompt, so the only way to reach co-op/PvP was to ignore that
// prompt and dig for the top-bar buttons instead. Now class pick always
// leads here, and this is the one place that decides which mode begins.
function renderModeButtons() {
    const container = document.getElementById('mode-selection');
    container.innerHTML = '';
    container.style.display = 'flex';
    overlayTitle.innerText = t('NASIL OYNAMAK İSTİYORSUN?');

    const modes = [
        { emoji: '⚔️', label: 'Solo', desc: 'Tek başına canavar dalgalarına karşı savaş.', action: () => { container.style.display = 'none'; resetGame(); startLevel(); if (typeof runStart === 'function') runStart(); } },
        { emoji: '🤝', label: 'Co-op', desc: 'Bir arkadaşınla aynı zindanda, paylaşımlı tahtada savaş.', action: () => { overlay.classList.remove('visible'); toggleModal('coop-modal'); } },
        { emoji: '🗡️', label: 'PvP', desc: 'Gerçek zamanlı 1v1 düello.', action: () => { overlay.classList.remove('visible'); toggleModal('pvp-modal'); } }
    ];
    modes.forEach(m => {
        const btn = document.createElement('button');
        btn.className = 'reward-btn rarity-rare';
        btn.innerHTML = `<b>${m.emoji} ${t(m.label)}</b><small>${t(m.desc)}</small>`;
        btn.onclick = () => {
            if (typeof trackEvent === 'function') trackEvent('mode_selected', { mode: m.label.toLowerCase(), class: selectedClass ? selectedClass.name : null });
            m.action();
        };
        container.appendChild(btn);
    });
}

function handleOverlayClick() {
    if (currentState === STATE.START || currentState === STATE.GAMEOVER) {
        if (!selectedClass) {
            renderClassButtons();
            overlayTitle.innerText = t("KAHRAMANINI SEÇ");
            return;
        }
        resetGame();
        startLevel();
    }
}

// Brings the pick-a-mode overlay back after closing PvP/co-op with no solo
// run active - see toggleModal's call site for why this is needed at all.
// A class is always already picked by the time either modal was reachable
// (mode-selection only shows after class selection), so this always goes
// straight to mode-selection, never back to square one at class-selection.
function restoreMainMenuOverlay() {
    if (currentState !== STATE.START) return;
    if (selectedClass && typeof showTown === 'function') { showTown(); return; }
    overlay.classList.add('visible');
    document.getElementById('class-selection').style.display = 'none';
    // the town is the hub between adventures (town.js); the old mode picker
    // is the fallback when it isn't there
    if (typeof showTown === 'function') showTown(); else renderModeButtons();
}

function resetGame() {
    maxPlayerHP = 100 + (typeof characterMaxHpBonus === 'function' ? characterMaxHpBonus() : 0);
    playerHP = maxPlayerHP; playerArmor = 0; ultCharge = 0;
    level = 1; logCounter = 1;
    rebuildTileStats();
    ENEMY_TILE_STATS = getEnemyStatsForLevel(1, false);

    // Reset History
    pickedRewards = [];
    totalStatsGained = {
        sword: 0, shield: 0, heart: 0, energy: 0,
        skull_dmg: 0, skull_self_dmg: 0, ult_dmg: 0, lifeSteal: 0, maxHP: 0
    };

    isProcessing = false;
    extraTurnTriggered = false;
    gridDisplay.classList.remove('shake');
    enemySprite.classList.remove('dying');
    log(t("Oyun sıfırlandı."), "log-turn");
}

function startLevel() {
    if (typeof menuHide === 'function') menuHide();
    currentState = STATE.PLAYING;
    if (typeof statusClear === 'function') statusClear(); // a new fight starts clean (status.js)
    if (typeof spellRefresh === 'function') spellRefresh(); // spell school + empty mana (spells.js)
    if (typeof socialTouch === 'function') socialTouch('dungeon:' + Math.min(999, level));
    overlay.classList.remove('visible');
    rewardArea.style.display = 'none';
    gridDisplay.classList.remove('locked');

    enemySprite.classList.remove('dying');
    enemySprite.classList.add('enemy-display');

    let isBoss = (level % 5 === 0);
    maxEnemyHP = Math.round(enemyMaxHpForLevel(level, isBoss));
    enemyHP = maxEnemyHP;

    currentMinionType = minionTypeForLevel(level);
    swiftBonusUsed = false;
    bossEnraged = false;
    enemySprite.classList.remove('enraged');
    if (typeof cgStageDo === 'function') cgStageDo('enemy-sprite', 'setEnraged', false);
    enemyArmor = currentMinionType === 'armored' ? Math.round(maxEnemyHP * MINION_ARMORED_PCT) : 0;

    let name = isBoss ? tf('BOSS Sv. {level}', { level }) : tf('Canavar Sv. {level}', { level });
    document.getElementById('enemy-name').innerText = name;
    if (typeof cgSetMonster === 'function') cgSetMonster('enemy-sprite', currentMinionType, level);
    ENEMY_TILE_STATS = getEnemyStatsForLevel(level, isBoss);
    // G3 - backdrop changes every 5 floors; the player's portrait stands
    // back up if the last fight ended with it toppled.
    if (typeof cgSetSceneTier === 'function') cgSetSceneTier(document.getElementById('solo-hud'), level);
    if (typeof cgStageDo === 'function') cgStageDo('player-sprite', 'revive');

    if (isBoss) {
        log(t("UYARI: BOSS SAVAŞI!"), "log-crit");
        if (typeof cgBossIntro === 'function') cgBossIntro('enemy-sprite');
    }
    else if (MINION_LOG[currentMinionType]) log(t(MINION_LOG[currentMinionType]), "log-enemy");

    turnBanner.innerText = t("OYUNCU SIRASI");
    turnBanner.className = "turn-indicator turn-player";
    isPlayerTurn = true;
    isProcessing = false;
    extraTurnTriggered = false;
    // A chain cut short by the enemy dying mid-cascade never reaches the
    // engine's "no more matches" reset - without this the next level's very
    // first match would pop a stale "KOMBO x4".
    soloBoard.cascadeDepth = 0;

    createBoard();
    updateUI();
    startPlayerTimer();
    log(tf('SEVİYE {level} BAŞLADI', { level }), "log-turn");
}

function checkWinCondition() {
    if (currentState !== STATE.PLAYING) return;
    if (playerHP <= 0) triggerDeathSequence('player');
    else if (enemyHP <= 0) triggerDeathSequence('enemy');
}

function triggerDeathSequence(who) {
    currentState = STATE.GAMEOVER;
    if (typeof cgStageDo === 'function') cgStageDo(who === 'enemy' ? 'enemy-sprite' : 'player-sprite', 'playDeath');
    isProcessing = true;
    stopPlayerTimer();
    if (who === 'enemy') {
        enemySprite.classList.remove('enemy-display');
        enemySprite.classList.add('dying');
        log(t("DÜŞMAN YENİLDİ!"), "log-crit");
        gridDisplay.classList.add('shake');
        if (typeof playSound === 'function') playSound('victory');
        // Faz 3 - a boss kill (every 5th level) gets a bigger confetti burst
        // than an ordinary minion kill.
        if (typeof cgCelebrate === 'function') cgCelebrate('victory', level % 5 === 0);
        setTimeout(() => { gridDisplay.classList.remove('shake'); winLevel(); }, 1500);
    } else {
        gridDisplay.classList.add('shake');
        if (typeof playSound === 'function') playSound('defeat');
        if (typeof cgCelebrate === 'function') cgCelebrate('defeat');
        setTimeout(() => { gridDisplay.classList.remove('shake'); gameOver(); }, 1500);
    }
}

// Every kill pays out - a boss pays more, and both scale gently with level
// so late-run kills aren't worth the same as level 1's. Not tied to reward
// tier/HP performance (unlike item picks) - gold is just "you fought,
// here's pay," always earned regardless of how clean the win was.
// currentPrestigeLevel (economy.js) - a permanent +5%/level bonus from
// prestige_reset (supabase/schema.sql). Applied here so both solo
// (winLevel) and co-op (coopOnEnemyDefeated) benefit from a single call
// site - PvP's small fixed loyalty-bonus payout deliberately does NOT
// scale with this, that's a flat consolation amount, not a kill reward.
function goldRewardForKill(lvl, isBoss) {
    let base = isBoss ? (20 + lvl * 4) : (8 + lvl * 2);
    let prestigeMult = 1 + (typeof currentPrestigeLevel !== 'undefined' ? currentPrestigeLevel : 0) * 0.05;
    return Math.round(base * prestigeMult);
}

function winLevel() {
    if (currentState === STATE.REWARD) return;
    currentState = STATE.REWARD;
    // loot: a boss always drops, other floors half the time (LOOT_FLOOR_CHANCE);
    // always at the character's own level, depth only nudges the rarity
    if (typeof awardLootDrop === 'function' && (level % 5 === 0 || Math.random() < LOOT_FLOOR_CHANCE)) awardLootDrop({ floor: level, boss: level % 5 === 0 });
    // experience is banked in the run (characters.js), paid out when it ends
    if (typeof runRecordFloor === 'function') runRecordFloor(level, level % 5 === 0 ? 3 : 1);
    if (level % 5 === 0 && typeof claimDailyQuest === 'function') claimDailyQuest('kill_boss');

    let goldReward = goldRewardForKill(level, level % 5 === 0);
    if (typeof adjustWallet === 'function') {
        adjustWallet(goldReward, 0).then(result => {
            if (!result) return;
            log(tf('+{goldReward} 🪙 kazandın!', { goldReward }), 'log-hit');
            if (typeof playSound === 'function') playSound('gold');
        });
    }

    // Calculate Reward Picks
    // NOTE: order matters here - the <=0.01 case must be checked before
    // <=0.10, otherwise it is unreachable (0.01 also satisfies <=0.10).
    let hpPercent = (playerHP / maxPlayerHP);
    if (hpPercent <= 0.01) { rewardPicksLeft = 5; log(t("MUCİZE! 5 Ödül Seç!"), "log-crit"); }
    else if (hpPercent <= 0.10) { rewardPicksLeft = 3; log(t("ÇARESİZ ZAFER! 3 Ödül Seç!"), "log-match"); }
    else if (hpPercent >= 1.0) { rewardPicksLeft = 3; log(t("KUSURSUZ ZAFER! 3 Ödül Seç!"), "log-hit"); unlockAchievement('flawless_victory'); }
    else if (hpPercent >= 0.75) { rewardPicksLeft = 2; log(t("İYİ ZAFER! 2 Ödül Seç!"), "log-match"); }
    else { rewardPicksLeft = 1; log(t("Seviye Tamamlandı! 1 Ödül Seç."), "log-hit"); }

    if (level % 5 === 0) unlockAchievement('boss_slayer');

    // Boss Bonus: an extra pick for clearing a boss level (Lvl 5, 10...)
    if (level % 5 === 0) {
        rewardPicksLeft += 1;
        log(t("BOSS BONUSU! +1 Ödül!"), "log-crit");
    }

    generateRewards();
    updateRewardTitle();
    overlayBtn.style.display = 'none';
    rewardArea.style.display = 'flex';
    overlay.classList.add('visible');
}

// Between two floors: half the missing HP back, and the armor wears down.
function restBeforeNextFloor() {
    let healed = Math.ceil((maxPlayerHP - playerHP) * LEVEL_CLEAR_HEAL_PERCENT);
    if (healed > 0) {
        playerHP = Math.min(playerHP + healed, maxPlayerHP);
        log(tf('Savaş öncesi dinlenme: +{healed} Can', { healed }), 'log-heal');
    }
    let kept = Math.floor(playerArmor * BALANCE.armorCarry);
    if (kept < playerArmor) log(tf('Zırhın yıprandı: {from} → {to}', { from: playerArmor, to: kept }), 'log-armor');
    playerArmor = kept;
}

function updateRewardTitle() {
    if (rewardPicksLeft > 0) {
        overlayTitle.innerText = tf('ZAFER! {n} ÖDÜL SEÇ', { n: rewardPicksLeft });
        return;
    }
    rewardArea.style.display = 'none';
    // Every other level auto-continues (you're still mid-dungeon, no safe
    // moment to shop) - a boss kill is the one checkpoint where continuing
    // is a real choice, since it's also the only point where leaving to
    // spend gold/equip loot actually makes sense (see showBossCheckpoint).
    if (level % 5 === 0) {
        showBossCheckpoint();
        return;
    }
    overlayTitle.innerText = tf('SEVİYE {n} İÇİN HAZIR MISIN?', { n: level + 1 });
    overlayBtn.innerText = t("SONRAKİ SEVİYE");
    overlayBtn.style.display = 'block';
    overlayBtn.onclick = () => {
        restBeforeNextFloor();
        // Faz 11 (graphics roadmap, 2nd wave) - a brief curtain instead of
        // snapping straight to the new board.
        if (typeof cgLevelTransition === 'function') cgLevelTransition();
        level++;
        startLevel();
    };
}

// The one in-dungeon checkpoint: after every boss kill, offer a real choice
// instead of silently auto-continuing. Shop/inventory access is blocked
// everywhere else during a run (see toggleModal's shop-modal guard) - this
// is deliberately the only door back out to spend gold and equip loot
// before the level scaling gets ahead of you.
function showBossCheckpoint() {
    let container = document.getElementById('boss-checkpoint');
    container.innerHTML = '';
    container.style.display = 'flex';
    overlayTitle.innerText = t('BOSS DÜŞTÜ! NE YAPMAK İSTERSİN?');
    overlayBtn.style.display = 'none';

    let continueBtn = document.createElement('button');
    continueBtn.className = 'reward-btn rarity-rare';
    continueBtn.innerHTML = `<b>⚔️ ${t('Zindana Devam Et')}</b><small>${t('Bir sonraki seviyeye geç.')}</small>`;
    continueBtn.onclick = () => {
        if (typeof trackEvent === 'function') trackEvent('boss_checkpoint_choice', { choice: 'continue', level });
        container.style.display = 'none';
        restBeforeNextFloor();
        level++;
        startLevel();
    };
    container.appendChild(continueBtn);

    let returnBtn = document.createElement('button');
    returnBtn.className = 'reward-btn rarity-epic';
    returnBtn.innerHTML = `<b>🏠 ${t('Ana Menüye Dön')}</b><small>${t('Zindandan çık - altının ve eşyaların dükkanda seni bekliyor.')}</small>`;
    returnBtn.onclick = () => {
        if (typeof trackEvent === 'function') trackEvent('boss_checkpoint_choice', { choice: 'menu', level });
        returnToMainMenu();
    };
    container.appendChild(returnBtn);
}

function returnToMainMenu() {
    document.getElementById('boss-checkpoint').style.display = 'none';
    // leaving right after a boss: the run's experience is paid in full
    if (typeof runEnd === 'function') runEnd('exit');
    currentState = STATE.START;
    log(t('Zindandan ayrıldın. Kazandıkların dükkanda seni bekliyor.'), 'log-turn');
    if (typeof showTown === 'function') { showTown(); return; }
    overlay.classList.add('visible');
    renderModeButtons(); // selectedClass is already set - straight to Solo/Co-op/PvP
}

// Turkish label for each REWARD_POOL tier key - used anywhere a tier is
// shown to the player (the raw key was leaking into the UI as literal
// English text, e.g. "(legendary)", in both solo's and co-op's reward-pick
// buttons).
const REWARD_TIER_LABELS = { common: 'Sıradan', uncommon: 'Az Bulunur', rare: 'Nadir', epic: 'Epik', legendary: 'Efsanevi' };

// Shared by solo's between-level reward screen (generateRewards, 3 picks at
// once) and co-op's smaller per-player version (coopShowRewardPick, one at
// a time) - one pool, one tier-weighting rule, instead of two copies that
// could quietly drift apart.
const REWARD_POOL = [
    // === COMMON (40%) - 1 Stat ===
        { tier: 'common', name: 'Bileği Taşı', desc: 'Kılıç +1', fn: () => TILE_STATS.sword += 1 },
        { tier: 'common', name: 'Deri Yama', desc: 'Kalkan +1', fn: () => TILE_STATS.shield += 1 },
        { tier: 'common', name: 'Şifalı Bitki Karışımı', desc: 'İyileşme +1', fn: () => TILE_STATS.heart += 1 },
        { tier: 'common', name: 'Meditasyon', desc: 'Enerji +1', fn: () => TILE_STATS.energy += 1 },
        { tier: 'common', name: 'Kemik Parçası', desc: 'Kafatası Hsr +6 / Öz Hsr +3', fn: () => { TILE_STATS.skull_dmg += 6; TILE_STATS.skull_self_dmg += 3; } },
        { tier: 'common', name: 'Küçük Şarj', desc: 'Ult Hasarı +10', fn: () => TILE_STATS.ult_dmg += 10 },
        { tier: 'common', name: 'Sülük Tohumu', desc: 'Can Çalma +%1', fn: () => TILE_STATS.lifeSteal += 1 },

        // === UNCOMMON (30%) - 1 Stat (Stronger) ===
        { tier: 'uncommon', name: 'Çelik Kılıç', desc: 'Kılıç +2', fn: () => TILE_STATS.sword += 2 },
        { tier: 'uncommon', name: 'Demir Levha', desc: 'Kalkan +2', fn: () => TILE_STATS.shield += 2 },
        { tier: 'uncommon', name: 'İksir', desc: 'İyileşme +2', fn: () => TILE_STATS.heart += 2 },
        { tier: 'uncommon', name: 'Odaklanma', desc: 'Enerji +2', fn: () => TILE_STATS.energy += 2 },
        { tier: 'uncommon', name: 'Kafatası Put', desc: 'Kafatası +10 / Öz Hsr +5', fn: () => { TILE_STATS.skull_dmg += 10; TILE_STATS.skull_self_dmg += 5; } },
        { tier: 'uncommon', name: 'Mana Kristali', desc: 'Ult Hasarı +20', fn: () => TILE_STATS.ult_dmg += 20 },
        { tier: 'uncommon', name: 'Yarasa Kanadı', desc: 'Can Çalma +%2', fn: () => TILE_STATS.lifeSteal += 2 },

        // === RARE (15%) - 1 Stat (Big) ===
        { tier: 'rare', name: 'Elmas Bıçak', desc: 'Kılıç +3', fn: () => TILE_STATS.sword += 3 },
        { tier: 'rare', name: 'Kule Kalkanı', desc: 'Kalkan +3', fn: () => TILE_STATS.shield += 3 },
        { tier: 'rare', name: 'İksir Özü', desc: 'İyileşme +3', fn: () => TILE_STATS.heart += 3 },
        { tier: 'rare', name: 'Derin Odaklanma', desc: 'Enerji +3', fn: () => TILE_STATS.energy += 3 },
        { tier: 'rare', name: 'Lanetli Kafatası', desc: 'Kafatası +14 / Öz Hsr +7', fn: () => { TILE_STATS.skull_dmg += 14; TILE_STATS.skull_self_dmg += 7; } },
        { tier: 'rare', name: 'Büyü Kitabı', desc: 'Ult Hasarı +35', fn: () => TILE_STATS.ult_dmg += 35 },
        { tier: 'rare', name: 'Vampir Dişi', desc: 'Can Çalma +%3', fn: () => TILE_STATS.lifeSteal += 3 },

        // === EPIC (10%) - 2 Stats (Enriched Pool) ===
        { tier: 'epic', name: 'Paladin Takımı', desc: 'Kılıç +3 & Kalkan +3', fn: () => { TILE_STATS.sword += 3; TILE_STATS.shield += 3; } },
        { tier: 'epic', name: 'Kan Büyücüsü', desc: 'Ult +30 & Çalma +%3', fn: () => { TILE_STATS.ult_dmg += 30; TILE_STATS.lifeSteal += 3; } },
        { tier: 'epic', name: 'Berserker Ruhu', desc: 'Kafatası Hsr +20 (Öz Hsr +10) & Kılıç +4', fn: () => { TILE_STATS.skull_dmg += 20; TILE_STATS.skull_self_dmg += 10; TILE_STATS.sword += 4; } },
        { tier: 'epic', name: 'Keşiş Yemini', desc: 'İyileşme +4 & Enerji +4', fn: () => { TILE_STATS.heart += 4; TILE_STATS.energy += 4; } },
        { tier: 'epic', name: 'Taş Deri', desc: 'Kalkan +4 & Can +30', fn: () => { TILE_STATS.shield += 4; maxPlayerHP += 30; playerHP += 30; } },
        { tier: 'epic', name: 'Kızıl Kenar', desc: 'Kılıç +4 & Çalma +%3', fn: () => { TILE_STATS.sword += 4; TILE_STATS.lifeSteal += 3; } },
        { tier: 'epic', name: 'Fırtına Çağırıcı', desc: 'Enerji +4 & Ult +25', fn: () => { TILE_STATS.energy += 4; TILE_STATS.ult_dmg += 25; } },
        { tier: 'epic', name: 'Demir Yürek', desc: 'Kalkan +4 & İyileşme +4', fn: () => { TILE_STATS.shield += 4; TILE_STATS.heart += 4; } },
        { tier: 'epic', name: 'Nekromansi', desc: 'Kafatası Hsr +24 (Öz Hsr +12) & Çalma +%3', fn: () => { TILE_STATS.skull_dmg += 24; TILE_STATS.skull_self_dmg += 12; TILE_STATS.lifeSteal += 3; } },
        { tier: 'epic', name: 'Gladyatör', desc: 'Kılıç +4 & Enerji +3', fn: () => { TILE_STATS.sword += 4; TILE_STATS.energy += 3; } },
        { tier: 'epic', name: 'Dev Gücü', desc: 'Maks Can +40 & Kılıç +3', fn: () => { maxPlayerHP += 40; playerHP += 40; TILE_STATS.sword += 3; } },

        // === LEGENDARY (5%) - 3 Stats ===
        { tier: 'legendary', name: 'Tanrı Katili', desc: 'Kılıç +5, Ult +40, Enerji +3', fn: () => { TILE_STATS.sword += 5; TILE_STATS.ult_dmg += 40; TILE_STATS.energy += 3; } },
        { tier: 'legendary', name: 'Ölümsüzlük', desc: 'Kalkan +5, İyileşme +5, Maks Can +50', fn: () => { TILE_STATS.shield += 5; TILE_STATS.heart += 5; maxPlayerHP+=50; playerHP+=50; } },
        { tier: 'legendary', name: 'İblis Lordu', desc: 'Kafatası Hsr +30 (Öz Hsr +15), Çalma +%5, Kılıç +4', fn: () => { TILE_STATS.skull_dmg += 30; TILE_STATS.skull_self_dmg += 15; TILE_STATS.lifeSteal += 5; TILE_STATS.sword += 4; } },
        { tier: 'legendary', name: 'Baş Büyücü', desc: 'Enerji +5, Ult +30, Kalkan +4', fn: () => { TILE_STATS.energy += 5; TILE_STATS.ult_dmg += 30; TILE_STATS.shield += 4; } },
        { tier: 'legendary', name: 'Üçleme', desc: 'Kılıç +3, Kalkan +3, İyileşme +3', fn: () => { TILE_STATS.sword += 3; TILE_STATS.shield += 3; TILE_STATS.heart += 3; } },
        { tier: 'legendary', name: 'Titan Kanı', desc: 'Maks Can +40, İyileşme +4, Kılıç +3', fn: () => { maxPlayerHP += 40; playerHP += 40; TILE_STATS.heart += 4; TILE_STATS.sword += 3; } },
        { tier: 'legendary', name: 'Vampir Kral', desc: 'Can Çalma +%4, Kafatası Hsr +20 (Öz Hsr +10), Enerji +3', fn: () => { TILE_STATS.lifeSteal += 4; TILE_STATS.skull_dmg += 20; TILE_STATS.skull_self_dmg += 10; TILE_STATS.energy += 3; } },
    { tier: 'legendary', name: 'Ezici Güç', desc: 'Maks Can +60, Kalkan +4, Kılıç +2', fn: () => { maxPlayerHP += 60; playerHP += 60; TILE_STATS.shield += 4; TILE_STATS.sword += 2; } }
];

// --- what a reward really adds ---
// In full until the stat has doubled since the run began; after that the
// total follows start x (gained / start) ^ gainPower, so piling onto one
// stat adds less and less. Still at least +1 a pick: no reward is wasted.
// Life steal and max HP aren't touched.
const SOFT_STATS = ['sword', 'shield', 'heart', 'energy', 'ult_dmg', 'skull_dmg', 'skull_self_dmg'];
function softGain(start, raw) {
    start = Math.max(1, start);
    return raw <= start ? raw : start * Math.pow(raw / start, BALANCE.gainPower);
}

// Runs a reward's fn, then trims what it added. `fixedHp`: co-op, where
// everyone has the same max HP - a reward's HP part does nothing there.
function gainReward(reward, fixedHp) {
    const before = { ...TILE_STATS }, hp = [playerHP, maxPlayerHP];
    reward.fn();
    if (fixedHp) [playerHP, maxPlayerHP] = hp;
    SOFT_STATS.forEach(k => {
        const raw = TILE_STATS[k] - before[k];
        if (raw <= 0) return;
        const g = rewardGains[k] || (rewardGains[k] = { raw: 0, real: 0 });
        g.raw += raw;
        let add = Math.round(softGain(rewardBase[k] || 0, g.raw)) - g.real;
        add = Math.min(raw, Math.max(k === 'skull_self_dmg' ? 0 : 1, add));
        if (k === 'energy') add = Math.min(add, Math.max(0, BALANCE.energyCap - before.energy));
        g.real += add;
        TILE_STATS[k] = before[k] + add;
    });
}

// What picking it would do right now: [{ key, label, from, to, bad }].
// Tries it out and puts everything back.
function rewardEffects(reward, fixedHp) {
    const stats = { ...TILE_STATS }, hp = [playerHP, maxPlayerHP], gains = JSON.parse(JSON.stringify(rewardGains));
    gainReward(reward, fixedHp);
    const list = Object.keys(STAT_DISPLAY_LABELS).filter(k => TILE_STATS[k] !== stats[k])
        .map(k => ({ key: k, label: STAT_DISPLAY_LABELS[k], from: stats[k], to: TILE_STATS[k], bad: k === 'skull_self_dmg' }));
    if (maxPlayerHP !== hp[1]) list.push({ key: 'maxHP', label: '💖 Maks Can', from: hp[1], to: maxPlayerHP, bad: false });
    Object.assign(TILE_STATS, stats);
    [playerHP, maxPlayerHP] = hp;
    rewardGains = gains;
    return list;
}

function rollOneReward(fixedHp) {
    let rand = Math.random();
    let chosenTier = 'common';

    if (rand < 0.05) chosenTier = 'legendary';
    else if (rand < 0.15) chosenTier = 'epic';
    else if (rand < 0.30) chosenTier = 'rare';
    else if (rand < 0.60) chosenTier = 'uncommon';

    // never one that would do nothing (energy, once it's at its cap)
    const useful = r => rewardEffects(r, fixedHp).some(e => !e.bad);
    let pool = REWARD_POOL.filter(r => r.tier === chosenTier && useful(r));
    if (pool.length === 0) pool = REWARD_POOL.filter(r => r.tier === 'common');
    return pool[Math.floor(Math.random() * pool.length)];
}

// Applies one reward's stat bonus and records it in solo's Loot History -
// shared by solo's own reward buttons and (for the TILE_STATS/history side
// of it - co-op keeps its own separate log line) coop.js's per-player picks.
function applyReward(reward, fixedHp) {
    let prevStats = { ...TILE_STATS, maxHP: maxPlayerHP };
    gainReward(reward, fixedHp);
    let newStats = { ...TILE_STATS, maxHP: maxPlayerHP };

    let diff = {};
    for (let key in newStats) {
        let d = newStats[key] - prevStats[key];
        if (d !== 0) diff[key] = d;
    }

    pickedRewards.push({ name: reward.name, tier: reward.tier, desc: reward.desc, diff: diff });
    for (let key in diff) totalStatsGained[key] = (totalStatsGained[key] || 0) + diff[key];
}

// The card for one reward (solo and co-op): painted all over in its
// rarity's color, with a ribbon naming the rarity and one to five stars -
// never color alone. The cards come in one after another (style.css,
// reward-btn-reveal) and a legendary gets a light sweep.
// Under the name: what it does to the hero's numbers right now.
function rewardCard(reward, index, fixedHp) {
    const tiers = Object.keys(REWARD_TIER_LABELS), stars = tiers.indexOf(reward.tier) + 1;
    const btn = document.createElement('button');
    btn.className = `reward-btn reward-card rarity-${reward.tier} reward-btn-reveal${reward.tier === 'legendary' ? ' reward-btn-legendary-reveal' : ''}`;
    btn.style.animationDelay = (index * 0.12) + 's';
    btn.innerHTML = `<span class="reward-ribbon"><span>${t(REWARD_TIER_LABELS[reward.tier])}</span>`
        + `<span class="reward-stars" aria-label="${stars}/${tiers.length}">${'★'.repeat(stars)}<i>${'★'.repeat(tiers.length - stars)}</i></span></span>`
        + `<b>${t(reward.name)}</b><small class="reward-effects">${rewardEffects(reward, fixedHp).map(e => `<span${e.bad ? ' class="bad"' : ''}>${t(e.label)} <strong>${e.from} → ${e.to}</strong></span>`).join('')}</small>`;
    return btn;
}

function generateRewards() {
    rewardArea.innerHTML = '';

    for (let i = 0; i < 3; i++) {
        let reward = rollOneReward();

        let btn = rewardCard(reward, i);
        btn.onclick = () => {
            applyReward(reward);
            log(tf('Seçildi: {name}', { name: t(reward.name) }), "log-heal");
            rewardPicksLeft--;

            updateUI();

            if (rewardPicksLeft > 0) {
                generateRewards();
                updateRewardTitle();
            } else {
                btn.style.display = 'none';
                updateRewardTitle();
            }
        };
        rewardArea.appendChild(btn);
    }
}

function gameOver() {
    if (typeof resetActiveAchievements === 'function') resetActiveAchievements();
    if (typeof trackEvent === 'function') trackEvent('solo_run_ended', { level, class: selectedClass ? selectedClass.name : null });
    // the run ends in death: half the banked experience, 10% of the gold
    // and one worn item (characters.js runEnd -> schema.sql end_run)
    if (typeof runEnd === 'function') runEnd('death');
    currentState = STATE.GAMEOVER;
    overlayTitle.innerText = t("OYUN BİTTİ");
    rewardArea.style.display = 'none';
    overlay.classList.add('visible');
    overlayBtn.style.display = 'block';
    // with a character the hero lives on - back to town; without one, the
    // old "pick a class and try again"
    if (typeof showTown === 'function' && typeof activeCharacter !== 'undefined' && activeCharacter) {
        overlayBtn.innerText = t('KASABAYA DÖN');
        overlayBtn.onclick = () => { overlayBtn.style.display = 'none'; overlay.classList.remove('visible'); showTown(); };
        return;
    }
    overlayBtn.innerText = t("TEKRAR DENE");
    overlayBtn.onclick = handleOverlayClick;
    selectedClass = null;
}

// --- GAME LOGIC ---
function createBoard() {
    gridDisplay.innerHTML = '';
    gridDisplay.appendChild(aiCursor);
    gridDisplay.appendChild(overlay);
    tiles.length = 0;
    for (let i = 0; i < width * width; i++) {
        const tile = document.createElement('div');
        tile.setAttribute('id', i);
        let randomType = Math.floor(Math.random() * tileTypes.length);
        tile.dataset.type = tileTypes[randomType].type;
        tile.innerHTML = tileTypes[randomType].symbol;
        tile.classList.add('tile');
        gridDisplay.appendChild(tile);
        tiles.push(tile);

        tile.addEventListener('mousedown', (e) => { e.preventDefault(); handleInputStart(tile); });
        tile.addEventListener('touchstart', (e) => { e.preventDefault(); handleInputStart(tile); }, {passive: false});
        tile.addEventListener('mouseenter', (e) => { e.preventDefault(); handleInputEnter(tile); });
        tile.addEventListener('touchmove', (e) => {
            e.preventDefault();
            // touchmove can fire much faster than the screen can redraw,
            // especially while it's also busy animating the board. Doing a
            // fresh elementFromPoint() hit-test and swap check on every
            // single one of those events adds up on a slower device -
            // coalesce to at most once per animation frame instead.
            if (touchMoveScheduled) return;
            touchMoveScheduled = true;
            let t = e.touches[0];
            requestAnimationFrame(() => {
                touchMoveScheduled = false;
                let target = document.elementFromPoint(t.clientX, t.clientY);
                if (target && target.classList.contains('tile')) handleInputEnter(target);
            });
        }, {passive: false});
    }
    // Same settle path as every refill (sharedboard.js): initial matches
    // cleaned up silently, and a dead board (no valid move) reshuffled - the
    // opening deal used to skip that check entirely.
    sbDropAndRefill(soloBoard, true);
    extraTurnTriggered = false;
    updateUI();
}

function handleInputStart(tile) {
    if (currentState !== STATE.PLAYING || isProcessing || !isPlayerTurn) return;
    sbClearHint(soloBoard);
    isMouseDown = true;
    if (!selectedTile) {
        selectedTile = tile;
        tile.classList.add('selected');
    } else {
        if (tile !== selectedTile) checkAndSwap(selectedTile, tile, true);
        else {
            selectedTile.classList.remove('selected');
            selectedTile = null;
        }
    }
}

function handleInputEnter(tile) {
    if (!isMouseDown || !selectedTile || isProcessing) return;
    if (tile !== selectedTile) checkAndSwap(selectedTile, tile, false);
}

// allowReselect: only a fresh tap/click (handleInputStart) may jump the
// selection to the tapped tile when the move is invalid; a drag passing
// over a non-adjacent tile (handleInputEnter) should be ignored instead.
function checkAndSwap(tile1, tile2, allowReselect) {
    let id1 = parseInt(tile1.id), id2 = parseInt(tile2.id);
    let r1 = Math.floor(id1 / width), c1 = id1 % width;
    let r2 = Math.floor(id2 / width), c2 = id2 % width;
    let isAdjacent = (r1 === r2 && Math.abs(c1 - c2) === 1) || (c1 === c2 && Math.abs(r1 - r2) === 1);

    if (isAdjacent) {
        attemptSwap(tile1, tile2);
        tile1.classList.remove('selected');
        selectedTile = null;
        isMouseDown = false;
    } else if (allowReselect) {
        tile1.classList.remove('selected');
        selectedTile = tile2;
        tile2.classList.add('selected');
    }
}

// Enemy swaps in a row that made no match (see attemptSwap).
let enemyMisses = 0;
const ENEMY_MISS_LIMIT = 4;

function attemptSwap(tile1, tile2) {
    // Lock in the speed bonus for this move (player only) before anything
    // else happens - the countdown is about how fast the decision was made.
    if (isPlayerTurn) {
        currentMoveTimeMultiplier = getTimeMultiplier();
        stopPlayerTimer();
    }
    isProcessing = true;
    // Slide, commit, resolve (sharedboard.js). A swap that makes no match
    // slides back and doesn't cost the turn - fresh speed-bonus window.
    sbTrySwap(soloBoard, tile1, tile2, () => {
        isProcessing = false;
        if (isPlayerTurn) { startPlayerTimer(); return; }
        // The enemy picks its move 1.6s before making it; the board can
        // still change in between (an ult used while a new floor's board
        // was settling), so its swap may match nothing. Nobody's turn ended
        // then and the fight froze: let it look again, and pass after a few.
        if (currentState !== STATE.PLAYING) return;
        enemyMisses++;
        if (enemyMisses < ENEMY_MISS_LIMIT) setTimeout(enemyPlayTurn, 500);
        else {
            log(t("Düşman hamle bulamadı. Pas geçiyor..."), "log-enemy");
            swiftBonusUsed = true; // no bonus move for passing
            endTurnLogic();
        }
    });
}

// --- NEW MERGE LOGIC ---
function mergeIntersectingMatches(hRuns, vRuns) {
    let allMatches = [];
    let processedV = new Set();

    // 1. Try to merge every Horizontal run with any intersecting Vertical run
    hRuns.forEach(hGroup => {
        let merged = false;
        for (let i = 0; i < vRuns.length; i++) {
            let vGroup = vRuns[i];

            // Check if Same Type AND they share a tile (Intersection)
            if (hGroup.type === vGroup.type && hGroup.indices.some(idx => vGroup.indices.includes(idx))) {
                // Merge indices ensuring no duplicates
                let uniqueIndices = [...new Set([...hGroup.indices, ...vGroup.indices])];

                allMatches.push({
                    indices: uniqueIndices,
                    type: hGroup.type,
                    subShape: 'cross' // Mark as special shape
                });

                processedV.add(i); // Mark vertical as used
                merged = true;
                break;
            }
        }
        // If not merged, keep as standard line
        if (!merged) allMatches.push({...hGroup, subShape: 'line'});
    });

    // 2. Add remaining Vertical runs
    vRuns.forEach((vGroup, i) => {
        if (!processedV.has(i)) allMatches.push({...vGroup, subShape: 'line'});
    });

    return allMatches;
}

// --- SHARED CORE LOGIC ---
// findMatchGroups and getMatchShapeInfo are pure (no game-state globals) so
// PvP mode (pvp.js) can call the exact same match-detection and multiplier
// rules on its own separate board, instead of maintaining a second,
// inevitably-diverging copy of these rules.

// Scans a tile-element array (anything with .dataset.type, any width x width
// board) for horizontal/vertical runs of 3+ and merges any that intersect
// into cross (L/T) shapes. Returns the final list of match groups.
// Shared by every mode (solo, PvP, co-op) - true if ANY adjacent swap on
// this board would produce a match. Checked after every settle (initial
// deal, every refill) so a "stuck" board with no possible move never
// leaves a player unable to act - see reshuffleBoard below for what
// happens when this comes back false. Only ever touches dataset.type
// (never innerHTML), so the temporary swap-and-revert below never causes
// a visible flicker - nothing repaints mid-synchronous-execution.
function boardHasValidMove(tileArray, w) {
    for (let i = 0; i < tileArray.length; i++) {
        let r = Math.floor(i / w), c = i % w;
        let neighbors = [];
        if (c < w - 1) neighbors.push(i + 1);
        if (r < w - 1) neighbors.push(i + w);
        for (let j of neighbors) {
            let t1 = tileArray[i].dataset.type, t2 = tileArray[j].dataset.type;
            tileArray[i].dataset.type = t2; tileArray[j].dataset.type = t1;
            let hasMatch = findMatchGroups(tileArray, w).length > 0;
            tileArray[i].dataset.type = t1; tileArray[j].dataset.type = t2;
            if (hasMatch) return true;
        }
    }
    return false;
}

// Re-randomizes every tile until the result has at least one valid move.
// `pool` defaults to the base tileTypes - co-op passes COOP_TILE_TYPES so a
// reshuffle can still deal its teamheal tile. Doesn't bother rejecting a
// reshuffle that happens to ALSO land some free matches on it - insisting on
// zero matches turned out to need many hundreds of random tries to satisfy
// on a 64-cell board with this few tile types (confirmed while testing:
// even 50 tries reliably wasn't enough), while "at least one valid move"
// is satisfied almost immediately. Any matches the reshuffle happens to
// create just get resolved by the normal match-check pipeline right after
// this returns - the exact same way createBoard()'s own initial random
// fill already lets checkForMatches(true) clean up whatever it landed on,
// instead of trying to avoid matches during generation.
function reshuffleBoard(tileArray, w, pool) {
    pool = pool || tileTypes;
    let attempts = 0;
    do {
        tileArray.forEach(tile => {
            let t = pool[Math.floor(Math.random() * pool.length)];
            tile.dataset.type = t.type;
            tile.innerHTML = t.symbol;
        });
        attempts++;
    } while (!boardHasValidMove(tileArray, w) && attempts < 200);
}

function findMatchGroups(tileArray, w) {
    let hRuns = [], vRuns = [];

    for (let r = 0; r < w; r++) {
        let count = 1;
        for (let c = 0; c < w; c++) {
            let i = r * w + c;
            if (c < w - 1 && tileArray[i].dataset.type !== '' && tileArray[i].dataset.type === tileArray[i + 1].dataset.type) {
                count++;
            } else {
                if (count >= 3) {
                    let indices = [];
                    for (let k = 0; k < count; k++) indices.push(i - k);
                    hRuns.push({ indices: indices, type: tileArray[i].dataset.type });
                }
                count = 1;
            }
        }
    }
    for (let c = 0; c < w; c++) {
        let count = 1;
        for (let r = 0; r < w; r++) {
            let i = r * w + c;
            if (r < w - 1 && tileArray[i].dataset.type !== '' && tileArray[i].dataset.type === tileArray[i + w].dataset.type) {
                count++;
            } else {
                if (count >= 3) {
                    let indices = [];
                    for (let k = 0; k < count; k++) indices.push(i - (k * w));
                    vRuns.push({ indices: indices, type: tileArray[i].dataset.type });
                }
                count = 1;
            }
        }
    }

    return mergeIntersectingMatches(hRuns, vRuns);
}

// Given a match's tile count and whether it's a merged cross shape, returns
// the shape label, effect multiplier, whether it grants an extra turn, and
// how much ult charge it grants (before the isPlayerTurn/speed-bonus scaling
// that callers apply on top). Priority order matters: a >=7 or ===6 run
// always outranks a same-sized cross, checked in this exact order.
function getMatchShapeInfo(count, isCross) {
    if (count >= 7) return { shapeLabel: '7!!', multiplier: 4, extraTurn: true, ultBonus: 90 };
    if (count === 6) return { shapeLabel: '6!', multiplier: 3.5, extraTurn: true, ultBonus: 60 };
    if (count === 5 && !isCross) return { shapeLabel: '5', multiplier: 3, extraTurn: true, ultBonus: 30 };
    if (isCross) return { shapeLabel: 'CROSS', multiplier: 2.5, extraTurn: true, ultBonus: 0 };
    if (count === 4) return { shapeLabel: '4', multiplier: 2, extraTurn: true, ultBonus: 0 };
    return { shapeLabel: '3', multiplier: 1, extraTurn: false, ultBonus: 0 };
}

// --- SOLO BOARD (sharedboard.js's engine) ---
// Everything board-mechanical (pop, gravity, chains, dead-board reshuffle,
// swap animation, KOMBO counter in cascadeDepth) is the shared engine's;
// this object is just what's solo-specific about it.
const soloBoard = {
    tiles, width, pool: tileTypes,
    gridEl: () => gridDisplay,
    clearDelayMs: 560,
    initialDelayMs: 400,
    channel: null,
    cascadeDepth: 0,
    isLive: () => currentState === STATE.PLAYING,
    applyGroup: (group, shape, isInitial, validTiles) => soloApplyGroup(group, shape, isInitial, validTiles),
    onChainEnd: () => endTurnLogic(),
    onNoMatch: () => { isProcessing = false; },
    onReshuffle: () => log(t("Hiç hamle kalmamıştı, tahta karıştırıldı!"), "log-turn"),
    setBusy: (busy) => { isProcessing = busy; }
};

// Kept as thin wrappers - the enemy AI, ultimates and tests reach the
// board through these names.
function checkForMatches(isInitial) { return sbResolveMatches(soloBoard, isInitial); }
function fillBoard(isInitial) { sbDropAndRefill(soloBoard, isInitial); }

// Solo's game effects for one matched group (the engine has already popped
// the tiles).
function soloApplyGroup(group, shape, isInitial, validTiles) {
    // Never for isInitial: the board's own setup cascade can land a 4+/5
    // match by pure chance, and counting it used to hand the player a free
    // extra turn (and +30% ult for a 5) on their first move of the level.
    if (isInitial) return;
    let count = group.indices.length;
    let { shapeLabel, multiplier, extraTurn, ultBonus } = shape;

    if (extraTurn) extraTurnTriggered = true;
    if (ultBonus > 0 && isPlayerTurn) ultCharge = Math.min(ultCharge + ultBonus, 100);

    // Speed Bonus: the player's own moves (and any chain reaction they
    // trigger) are further scaled by how fast the swap was made.
    let finalMultiplier = isPlayerTurn ? multiplier * currentMoveTimeMultiplier : multiplier;

    if (typeof playSound === 'function') playSound(count >= 4 ? 'match_big' : 'match');

    if (finalMultiplier > 1) { // Only log if it's special
        let user = isPlayerTurn ? "Oyuncu" : "Düşman";
        let displayMult = Math.round(finalMultiplier * 10) / 10;
        log(tf('{user}: {shapeLabel} Eşleşme! (x{displayMult})', { user: t(user), shapeLabel, displayMult }), "log-match");
        let centerTile = tiles[group.indices[1]];
        let color = (finalMultiplier >= 3) ? "#f1c40f" : "#e74c3c";
        showFloatingText(`${shapeLabel}x${displayMult}`, centerTile, color);
    }

    // G3 - a shot flies from the matched tiles to whoever this match
    // affects: the opponent for sword/skull, the matcher for everything else.
    if (validTiles > 0 && typeof cgProjectile === 'function') {
        // The tiles' energy flies to whoever matched them; an attack then
        // travels on through the arena (the class/monster move itself).
        let targetId = isPlayerTurn ? 'player-sprite' : 'enemy-sprite';
        cgProjectile(tiles[group.indices[Math.floor(count / 2)]], document.getElementById(targetId), group.type);
    }

    if (validTiles > 0) applyRPGEffects(group.type, finalMultiplier);
}

function showFloatingText(text, tileElement, color) {
    let rect = tileElement.getBoundingClientRect();
    let pop = document.createElement('div');
    pop.classList.add('pop-text');
    pop.innerText = text;
    pop.style.color = color;
    pop.style.left = (rect.left + window.scrollX) + 'px';
    pop.style.top = (rect.top + window.scrollY) + 'px';
    document.body.appendChild(pop);
    setTimeout(() => pop.remove(), 1500);
}

// `selectedClass` is a single global shared across solo/PvP/co-op (see
// CLAUDE.md-adjacent comments elsewhere - there's exactly one "current class"
// no matter which mode ends up being played), so picking a class updates
// every mode's own "my portrait" canvas at once rather than each mode having
// to remember to sync it when its own battle starts.
function setMyPortraitEverywhere(classKey) {
    if (typeof cgGetStage !== 'function' || typeof CHARACTER_SPRITES === 'undefined') return;
    if (!CHARACTER_SPRITES[classKey]) return;
    // the painted hero (hero.js): class, looks and whatever is equipped
    if (typeof refreshMyAvatar === 'function') refreshMyAvatar(true);
    ['player-sprite', 'pvp-my-sprite', 'coop-my-sprite'].forEach(id => {
        // Faz 10 (graphics roadmap, 2nd wave) - class identity glow, synced
        // here alongside the portrait art itself.
        if (typeof cgSetClassGlow === 'function') cgSetClassGlow(id, classKey);
    });
    // A freshly (re)created portrait canvas has no aura yet even if a
    // unique item was already equipped before this class pick - re-sync
    // rather than relying only on equipItem/fetchOwnedItems' own calls.
    if (typeof syncLegendaryAura === 'function') syncLegendaryAura();
}

// Small visual feedback layer (graphics.js) on top of the actual combat math
// above - `actor` is whoever the tile match belongs to (isPlayerTurn ? 'player'
// : 'enemy'), which is the right target for shield/heart/energy (buffs the
// actor) as well as the right target for skull's own recoil half.
function soloPlayHit(sideStr, tileType) {
    if (typeof cgGetStage !== 'function') return;
    let stage = cgGetStage(sideStr === 'player' ? 'player-sprite' : 'enemy-sprite');
    // timed to when the shot from the board lands (graphics.js)
    if (stage) stage.playHit(tileType, typeof CG_IMPACT_DELAY_MS !== 'undefined' ? CG_IMPACT_DELAY_MS : 0);
}

// Combat number + bar pulse over a solo portrait ('player' | 'enemy'),
// landing together with the shot (see graphics.js's cgCombatText).
function soloCombatText(sideStr, text, kind) {
    if (typeof cgCombatText !== 'function') return;
    let portrait = document.getElementById(sideStr === 'player' ? 'player-sprite' : 'enemy-sprite');
    let bar = document.getElementById(sideStr === 'player' ? 'player-hp-bar-container' : 'enemy-hp-bar-container');
    cgCombatText(portrait, text, kind, CG_IMPACT_DELAY_MS);
    if (kind === 'dmg' || kind === 'crit' || kind === 'self') cgBarPulse(bar, 'hit', CG_IMPACT_DELAY_MS);
    if (kind === 'heal') { cgBarPulse(bar, 'heal', CG_IMPACT_DELAY_MS); cgHealSparkles(portrait, CG_IMPACT_DELAY_MS); }
}

// Sword/skull actually damage the receiving side - a real knockback, not
// just the gentle self-buff shake soloPlayHit above plays for shield/heart/
// energy. See graphics.js's playHitReaction for why this needed its own
// method instead of reusing playHit for every tile type.
function soloPlayHitReaction(sideStr, tileType) {
    if (typeof cgGetStage !== 'function') return;
    let stage = cgGetStage(sideStr === 'player' ? 'player-sprite' : 'enemy-sprite');
    if (stage) stage.playHitReaction(tileType, typeof CG_IMPACT_DELAY_MS !== 'undefined' ? CG_IMPACT_DELAY_MS : 0);
}

function applyRPGEffects(type, multiplier) {
    if (currentState !== STATE.PLAYING) return;

    let user = isPlayerTurn ? "Oyuncu" : "Düşman";
    let target = isPlayerTurn ? 'enemy' : 'player';
    let actor = isPlayerTurn ? 'player' : 'enemy';
    let stats = isPlayerTurn ? TILE_STATS : ENEMY_TILE_STATS;

    // Legendary item passives (items.js UNIQUE_PASSIVES) only ever belong
    // to the human player, so every triggerPassiveHook call below is
    // gated on isPlayerTurn - an enemy's own match never checks them.
    let passiveCtx = (isPlayerTurn && typeof triggerPassiveHook === 'function') ? makeSinglePlayerCombatContext() : null;

    // The class-specific "I just did something" motion (graphics.js) plays
    // on every one of the PLAYER's own matches, any tile type - a monster
    // has no class, so the enemy's own turn never triggers this.
    if (isPlayerTurn && selectedClass && typeof cgGetStage === 'function') {
        let stage = cgGetStage('player-sprite');
        if (stage) stage.playClassMotion(selectedClass.name.toLowerCase(), type, multiplier, soloBoard.cascadeDepth);
    }

    // spell schools (spells.js, prototype): mana and the school's tile rule
    let spellBonus = (isPlayerTurn && typeof spellOnPlayerMatch === 'function') ? spellOnPlayerMatch(type, multiplier) : 0;

    if (type === 'sword') {
        let baseVal = Math.floor(stats.sword * multiplier * (1 + spellBonus));
        inflictDamage(target, baseVal);
        soloPlayHitReaction(target, 'sword');
        soloCombatText(target, '-' + baseVal, 'dmg');
        log(tf('{user} Saldırı {val}', { user: t(user), val: baseVal }), isPlayerTurn ? 'log-hit' : 'log-enemy');
        if (passiveCtx) triggerPassiveHook('sword', passiveCtx, { amount: baseVal });
        if (!isPlayerTurn) drainPlayerUltIfNeeded();
        // G3 - a monster's own landed hit gets a visible lunge.
        if (!isPlayerTurn && typeof cgStageDo === 'function') cgStageDo('enemy-sprite', 'playAttack', multiplier);
        if (typeof playSound === 'function') playSound('hit');

    } else if (type === 'heart') {
        let baseVal = Math.floor(stats.heart * multiplier);
        if (isPlayerTurn) playerHP = Math.min(playerHP + baseVal, maxPlayerHP);
        else enemyHP = Math.min(enemyHP + baseVal, maxEnemyHP);
        soloPlayHit(actor, 'heart');
        if (!isPlayerTurn && typeof cgStageDo === 'function') cgStageDo('enemy-sprite', 'playBuff');
        soloCombatText(actor, '+' + baseVal, 'heal');
        log(tf('{user} İyileşme +{val}', { user: t(user), val: baseVal }), 'log-heal');
        if (passiveCtx) triggerPassiveHook('heart', passiveCtx, { amount: baseVal });
        if (isPlayerTurn && typeof playSound === 'function') playSound('heal');

    } else if (type === 'shield') {
        let baseVal = Math.floor(stats.shield * multiplier);
        let gained = baseVal;
        if (isPlayerTurn) {
            gained = cappedArmor(playerArmor, baseVal, maxPlayerHP) - playerArmor;
            playerArmor += gained;
        } else enemyArmor += baseVal;
        soloPlayHit(actor, 'shield');
        if (!isPlayerTurn && typeof cgStageDo === 'function') cgStageDo('enemy-sprite', 'playBuff');
        soloCombatText(actor, '+' + gained, 'armor');
        log(tf('{user} Zırh +{val}', { user: t(user), val: gained }) + (gained < baseVal ? ' ' + t('(zırh dolu)') : ''), 'log-armor');
        if (passiveCtx) triggerPassiveHook('shield', passiveCtx, { amount: baseVal });
        if (isPlayerTurn && typeof playSound === 'function') playSound('shield');

    } else if (type === 'energy') {
        let baseVal = Math.floor((isPlayerTurn ? Math.min(stats.energy, BALANCE.energyCap) : stats.energy) * multiplier);
        soloPlayHit(actor, 'energy');
        if (!isPlayerTurn && typeof cgStageDo === 'function') cgStageDo('enemy-sprite', 'playBuff');
        if (isPlayerTurn) {
            ultCharge = Math.min(ultCharge + baseVal, 100);
            soloCombatText('player', '+' + baseVal + '%', 'energy');
            log(tf('Ult +{val}%', { val: baseVal }), 'log-hit');
            if (passiveCtx) triggerPassiveHook('energy', passiveCtx, { amount: baseVal });
        } else {
            let absorb = Math.floor(baseVal / 2);
            enemyHP = Math.min(enemyHP + absorb, maxEnemyHP);
            soloCombatText('enemy', '+' + absorb, 'heal');
            log(tf('Düşman {val} emdi', { val: absorb }), "log-enemy");
        }

    } else if (type === 'skull') {
        let dmgToOpponent = Math.floor(stats.skull_dmg * multiplier);
        let recoil = Math.floor(stats.skull_self_dmg * multiplier);

        // Own-HP/own-damage conditions only (see UNIQUE_PASSIVES in
        // items.js) - never the opponent's, since PvP intentionally never
        // reveals an opponent's exact HP (pvp.js), and own-state
        // conditions work identically in every mode as a result.
        if (passiveCtx) {
            let payload = { dmgToOpponent, recoil };
            triggerPassiveHook('skull', passiveCtx, payload);
            dmgToOpponent = payload.dmgToOpponent;
            recoil = payload.recoil;
        }

        let self = isPlayerTurn ? 'player' : 'enemy';
        inflictDamage(target, dmgToOpponent);
        inflictDamage(self, recoil);
        soloPlayHitReaction(target, 'skull');
        soloCombatText(target, '-' + dmgToOpponent, 'crit');
        if (recoil > 0) soloCombatText(self, '-' + recoil, 'self');
        log(tf('Kafatası! Hasar: {dmg} / Kendine: {recoil}', { dmg: dmgToOpponent, recoil }), 'log-crit');
        if (!isPlayerTurn) drainPlayerUltIfNeeded();
        // the soul-drainer's skulls poison, an enraged boss's burn (status.js)
        if (!isPlayerTurn && typeof statusApply === 'function') {
            if (currentMinionType === 'drain') statusApply('player', 'poison', 2);
            if (bossEnraged) statusApply('player', 'burn', 2);
        }
        // G3 - a monster's own landed hit gets a visible lunge.
        if (!isPlayerTurn && typeof cgStageDo === 'function') cgStageDo('enemy-sprite', 'playAttack', multiplier);
        if (typeof playSound === 'function') playSound('crit');
    }

    if (isPlayerTurn) checkBossEnrage();
    checkWinCondition();
    updateUI();
}

// A 'drain' minion (see MINION_TYPES) chips the player's ult charge on
// every hit it lands, on top of its normal tile damage - never below 0.
function drainPlayerUltIfNeeded() {
    if (currentMinionType !== 'drain') return;
    let before = ultCharge;
    ultCharge = Math.max(0, ultCharge - MINION_DRAIN_AMOUNT);
    if (ultCharge < before) log(tf('Enerjini emdi: ult -%{val}', { val: before - ultCharge }), 'log-enemy');
}

// Boss phase mechanic: every boss (level % 5 === 0) permanently hits harder
// once its own HP drops to half - a one-time, one-way step change (not a
// gradual scale), so a boss fight has a real "it just got harder" beat
// instead of feeling identical from 100% to 0%. Checked only on the
// player's own damaging matches (the moment that could have crossed the
// threshold) - bossEnraged resets at every startLevel() so each boss fight
// gets its own single enrage.
let bossEnraged = false;
const BOSS_ENRAGE_HP_PCT = 0.5;
function checkBossEnrage() {
    if (level % 5 !== 0 || bossEnraged) return;
    if (enemyHP > 0 && enemyHP <= maxEnemyHP * BOSS_ENRAGE_HP_PCT) {
        bossEnraged = true;
        ENEMY_TILE_STATS.sword = Math.round(ENEMY_TILE_STATS.sword * BALANCE.enrageMult);
        ENEMY_TILE_STATS.skull_dmg = Math.round(ENEMY_TILE_STATS.skull_dmg * BALANCE.enrageMult);
        enemySprite.classList.add('enraged');
        if (typeof cgStageDo === 'function') cgStageDo('enemy-sprite', 'setEnraged', true);
        log(t('⚠️ BOSS ENRAGED! Saldırıları %30 daha güçlü!'), 'log-crit');
        // Faz 8 (graphics roadmap, 2nd wave) - a one-time flash+shake for the
        // TRANSITION itself, on top of the ongoing .enraged pulse this
        // classList.add already started (that pulse alone only communicates
        // "now more dangerous", not the moment it happened).
        if (typeof cgBossEnrageTransition === 'function') cgBossEnrageTransition(gridDisplay);
    }
}

// Shared with PvP (pvp.js): rolls the local player's class-specific defense
// (dodge chance, incoming-damage multiplier) against a hit about to land on
// THEM. Returns null if fully dodged, otherwise the (possibly scaled)
// amount. Only ever applies to damage the local player is receiving - in
// PvP each client is authoritative for its own hp, so this always runs on
// the receiving side, never the attacker's.
function applyDefensiveTraits(amount) {
    if (selectedClass && selectedClass.dodgeChance > 0 && Math.random() < selectedClass.dodgeChance) {
        return null;
    }
    if (selectedClass && selectedClass.incomingDmgMult) {
        amount = Math.floor(amount * selectedClass.incomingDmgMult);
    }
    return amount;
}

function inflictDamage(targetStr, amount) {
    // a weakened enemy hits for less (status.js)
    if (targetStr === 'player' && !isPlayerTurn && typeof statusOutgoingMult === 'function') amount = Math.floor(amount * statusOutgoingMult('enemy'));
    // a school's defensive spell (spells.js): flame wall, mana shield
    if (targetStr === 'player' && !isPlayerTurn && typeof spellIncoming === 'function') amount = spellIncoming(amount);
    if (targetStr === 'player') {
        let afterDefense = applyDefensiveTraits(amount);
        if (afterDefense === null) {
            showFloatingText("DODGE!", document.getElementById('player-hp-bar'), "#2ecc71");
            log(t("SAVUŞTURULDU!"), "log-heal");
            if (typeof playSound === 'function') playSound('dodge');
            return;
        }
        amount = afterDefense;
    }

    // Life Steal
    if (targetStr === 'enemy' && isPlayerTurn && TILE_STATS.lifeSteal > 0) {
        let heal = Math.floor(amount * (TILE_STATS.lifeSteal / 100));
        if (heal > 0) {
            playerHP = Math.min(playerHP + heal, maxPlayerHP);
            log(tf('Can Çalma +{val}', { val: heal }), 'log-heal');
        }
    }

    // Visual Shake
    if (currentState === STATE.PLAYING) {
        gridDisplay.classList.remove('shake');
        void gridDisplay.offsetWidth;
        gridDisplay.classList.add('shake');
    }

    if (targetStr === 'player') {
        if (playerArmor >= amount) playerArmor -= amount;
        else {
            let remainder = amount - playerArmor;
            playerArmor = 0;
            playerHP -= remainder;
        }
    } else {
        if (enemyArmor >= amount) enemyArmor -= amount;
        else {
            let remainder = amount - enemyArmor;
            enemyArmor = 0;
            enemyHP -= remainder;
        }
    }
}

function endTurnLogic() {
    enemyMisses = 0;
    if (currentState !== STATE.PLAYING) return;
    if (enemyHP <= 0 || playerHP <= 0) return;

    // Swift minions get one extra consecutive move per enemy turn - reuses
    // the same extraTurnTriggered mechanism a real 4-match grants, it's just
    // forced here instead of earned. swiftBonusUsed keeps this to exactly
    // once per turn even if the enemy's own move ALSO happens to earn a real
    // extra turn (both would otherwise stack).
    if (!isPlayerTurn && currentMinionType === 'swift' && !swiftBonusUsed && !extraTurnTriggered) {
        swiftBonusUsed = true;
        extraTurnTriggered = true;
    }

    if (extraTurnTriggered) {
        log(isPlayerTurn ? t(">> EKSTRA TUR!") : t(">> DÜŞMANIN EKSTRA TURU!"), "log-turn");
        extraTurnTriggered = false;
        isProcessing = false;
        updateUI();
        if (!isPlayerTurn) setTimeout(enemyPlayTurn, 1000);
        else { gridDisplay.classList.remove('locked'); startPlayerTimer(); }
    } else {
        isPlayerTurn = !isPlayerTurn;
        // Back to the player: clear processing BEFORE updateUI, which
        // derives the ULT button's disabled state from it - the other order
        // left a 100% ult unpressable until something else refreshed the UI.
        if (isPlayerTurn) isProcessing = false;
        // status effects (status.js) at the start of whoever's turn it is now:
        // damage over time can end the fight, a stunned enemy loses its turn
        if (typeof statusTick === 'function') {
            const tick = statusTick(isPlayerTurn ? 'player' : 'enemy');
            if (playerHP <= 0 || enemyHP <= 0) { updateUI(); checkWinCondition(); return; }
            if (!isPlayerTurn && tick.skip) {
                log(tick.frozen ? t('❄️ Düşman dondu, turunu kaçırdı!') : t('💫 Düşman sersemledi, turunu kaçırdı!'), 'log-match');
                isPlayerTurn = true;
                isProcessing = false;
                statusTick('player');
                if (playerHP <= 0) { updateUI(); checkWinCondition(); return; }
            }
        }
        if (isPlayerTurn && typeof spellPlayerTurnStart === 'function') spellPlayerTurnStart();
        updateTurnBanner();
        updateUI();
        if (!isPlayerTurn) {
            swiftBonusUsed = false; // fresh enemy turn starting - it earns its one swift bonus again
            gridDisplay.classList.add('locked');
            setTimeout(enemyPlayTurn, 1500);
        } else {
            gridDisplay.classList.remove('locked');
            startPlayerTimer();
        }
    }
}

function updateTurnBanner() {
    if (isPlayerTurn) {
        turnBanner.innerText = t("OYUNCU SIRASI");
        turnBanner.className = "turn-indicator turn-player";
    } else {
        turnBanner.innerText = t("DÜŞMAN SIRASI");
        turnBanner.className = "turn-indicator turn-enemy";
    }
}

function enemyPlayTurn() {
    if (currentState !== STATE.PLAYING || enemyHP <= 0) return;
    let isBoss = (level % 5 === 0);
    let move = (isBoss && Math.random() >= BALANCE.bossCareless) ? findBestMove() : findMinionMove();

    if (move) {
        let t1 = tiles[move.index];
        let t2 = tiles[move.target];
        // .ai-target outlines both tiles directly (brightness boosted so it
        // still reads clearly through .grid.locked's dimming, which the
        // moving .ai-cursor circle alone doesn't escape - opacity on a
        // parent dims every descendant regardless of the child's own
        // opacity). Slowed to 3 distinct beats (settle on t1, slide to t2,
        // hold before the swap actually lands) instead of one quick blur.
        log(tf('Düşman {a} ↔ {b} hedefliyor...', { a: t1.innerHTML, b: t2.innerHTML }), "log-enemy");
        t1.classList.add('ai-target');
        t2.classList.add('ai-target');
        aiCursor.style.display = 'block';
        aiCursor.style.left = (t1.offsetLeft) + 'px';
        aiCursor.style.top = (t1.offsetTop) + 'px';
        setTimeout(() => {
            aiCursor.style.left = (t2.offsetLeft) + 'px';
            aiCursor.style.top = (t2.offsetTop) + 'px';
        }, 700);
        setTimeout(() => {
            aiCursor.style.display = 'none';
            t1.classList.remove('ai-target');
            t2.classList.remove('ai-target');
            attemptSwap(t1, t2);
        }, 1600);
    } else {
        log(t("Düşman hamle bulamadı. Pas geçiyor..."), "log-enemy");
        isPlayerTurn = true;
        isProcessing = false; // before updateUI - it derives the ULT button's disabled state from this
        updateTurnBanner();
        updateUI();
        gridDisplay.classList.remove('locked');
        startPlayerTimer();
    }
}

function findBestMove() {
    let possibleMoves = [];
    for (let i = 0; i < 64; i++) {
        let r = Math.floor(i / width);
        let c = i % width;
        if (c < width - 1) {
            let score = simulateSwap(i, i + 1);
            if (score > 0) possibleMoves.push({index: i, target: i + 1, score: score});
        }
        if (r < width - 1) {
            let score = simulateSwap(i, i + width);
            if (score > 0) possibleMoves.push({index: i, target: i + width, score: score});
        }
    }
    possibleMoves.sort((a, b) => b.score - a.score);
    return possibleMoves.length > 0 ? possibleMoves[0] : null;
}

function findMinionMove() {
    let makeMistake = Math.random() < 0.30;
    let legalMoves = [];
    for (let i = 0; i < 64; i++) {
        let r = Math.floor(i / width);
        let c = i % width;
        if (c < width - 1) {
            if (simulateSwap(i, i+1) > 0) {
                if (!makeMistake) return {index: i, target: i+1};
                legalMoves.push({index: i, target: i+1});
            }
        }
        if (r < width - 1) {
            if (simulateSwap(i, i+width) > 0) {
                if (!makeMistake) return {index: i, target: i+width};
                legalMoves.push({index: i, target: i+width});
            }
        }
    }
    if (legalMoves.length > 0) return legalMoves[Math.floor(Math.random() * legalMoves.length)];
    return null;
}

function simulateSwap(i1, i2) {
    let tempTypes = tiles.map(t => t.dataset.type);
    let h = tempTypes[i1]; tempTypes[i1] = tempTypes[i2]; tempTypes[i2] = h;
    let score = 0;
    function getMatchLength(types, idx, step) {
        let type = types[idx]; if (!type) return 0;
        let count = 1; let curr = idx + step;
        while(curr >= 0 && curr < 64 && types[curr] === type) {
            if (step === 1 && Math.floor(curr/width) !== Math.floor(idx/width)) break;
            count++; curr += step;
        }
        return count;
    }
    let checkIndices = [i1, i2];
    for (let idx of checkIndices) {
        let r = Math.floor(idx / width), c = idx % width;
        let startC = c; while(startC > 0 && tempTypes[r*width + (startC-1)] === tempTypes[idx]) startC--;
        let hLen = getMatchLength(tempTypes, r*width + startC, 1);
        let startR = r; while(startR > 0 && tempTypes[(startR-1)*width + c] === tempTypes[idx]) startR--;
        let vLen = getMatchLength(tempTypes, startR*width + c, width);
        [hLen, vLen].forEach(len => {
            if (len >= 5) score += 1000;
            else if (len === 4) score += 500;
            else if (len === 3) score += calculateScore(tempTypes[idx]);
        });
    }
    return score;
}

function calculateScore(type) {
    let base = 10;
    if (type === 'skull') base += 25;
    if (type === 'shield' && enemyArmor < 10) base += 20;
    if (type === 'sword') base += 5;
    return base;
}

function useUltimate() {
    if (ultCharge >= 100 && isPlayerTurn && currentState === STATE.PLAYING && !isProcessing) {

        // 1. Lock the game immediately
        isProcessing = true;

        // 2. Apply Effect
        let ultCtx = makeSinglePlayerCombatContext();
        // emptied BEFORE the effect: an ult may refill part of itself (stormcaller)
        ultCharge = 0;
        // a spell school (spells.js) brings its own ult, visual included
        const schoolUlt = typeof spellUltOverride === 'function' && spellUltOverride(ultCtx);
        if (!schoolUlt) selectedClass.ultEffect(ultCtx);

        if (typeof triggerPassiveHook === 'function') triggerPassiveHook('ultimate', ultCtx, {});

        // 3. Visuals
        if (!schoolUlt && typeof cgGetStage === 'function') {
            let stage = cgGetStage('player-sprite');
            if (stage) stage.playUlt(selectedClass.name.toLowerCase());
        }
        log(tf('ULTİMATE! {name} kullanıldı!', { name: typeof spellUltName === 'function' ? spellUltName() : selectedClass.ultName }), "log-hit");
        if (typeof playSound === 'function') playSound('ult');
        if (typeof claimDailyQuest === 'function') claimDailyQuest('use_ultimate');
        updateUI(); // Disables button immediately

        // 4. Check Win Condition
        if (enemyHP <= 0) {
            checkWinCondition();
            // If we won, stop here. Do not pass turn.
            return;
        }

        // 5. Pass Turn Logic
        // We use a small delay to let the user see the damage before the turn ends
        setTimeout(() => {
            endTurnLogic();
        }, 600);
    }
}

function updateUI() {
    const pPct = Math.max(0, (playerHP / maxPlayerHP) * 100);
    const ePct = Math.max(0, (enemyHP / maxEnemyHP) * 100);
    const pArmPct = Math.min(100, (playerArmor / maxPlayerHP) * 100);
    const eArmPct = Math.min(100, (enemyArmor / maxEnemyHP) * 100);

    // Faz 7 (graphics roadmap, 2nd wave) - cgSetBarWithGhost also drives the
    // ghost-trail sibling (see .bar-ghost, style.css); falls back to a
    // plain width set if graphics.js somehow didn't load.
    if (typeof cgSetBarWithGhost === 'function') {
        cgSetBarWithGhost('player-hp-bar', pPct);
        cgSetBarWithGhost('enemy-hp-bar', ePct);
    } else {
        document.getElementById('player-hp-bar').style.width = `${pPct}%`;
        document.getElementById('enemy-hp-bar').style.width = `${ePct}%`;
    }
    document.getElementById('ult-bar').style.width = `${ultCharge}%`;
    document.getElementById('player-armor-bar').style.width = `${pArmPct}%`;
    document.getElementById('enemy-armor-bar').style.width = `${eArmPct}%`;
    if (typeof cgSetLowHpWarning === 'function') {
        cgSetLowHpWarning(document.getElementById('player-hp-bar-container'), pPct > 0 && pPct < 25);
        cgSetLowHpWarning(document.getElementById('enemy-hp-bar-container'), ePct > 0 && ePct < 25);
    }
    if (typeof cgSetUltReady === 'function') cgSetUltReady(document.getElementById('ult-bar-container'), ultCharge >= 100);

    let pArmorText = playerArmor > 0 ? ` <span class="armor-text">[+${playerArmor}]</span>` : "";
    let eArmorText = enemyArmor > 0 ? ` <span class="armor-text">[+${enemyArmor}]</span>` : "";

    document.getElementById('hp-text').innerHTML = `${Math.floor(Math.max(0,playerHP))}/${maxPlayerHP}${pArmorText}`;
    document.getElementById('enemy-hp-text').innerHTML = `${Math.floor(Math.max(0,enemyHP))}/${maxEnemyHP}${eArmorText}`;

    const ultBtn = document.getElementById('ult-btn');
    ultBtn.disabled = ultCharge < 100 || !isPlayerTurn || isProcessing;
    // Re-derived every refresh: the static data-i18n-en text would otherwise
    // replace the class's ult name on a language switch.
    if (selectedClass) document.getElementById('ult-btn-label').innerText = tf('{name} KULLAN (%100)', { name: typeof spellUltName === 'function' ? spellUltName() : selectedClass.ultName });
    if (typeof spellRender === 'function') spellRender();
    if (typeof cgStageDo === 'function') cgStageDo('player-sprite', 'setUltReady', ultCharge >= 100);
    document.getElementById('ult-text').innerText = `${Math.floor(ultCharge)}%`;
    // Stat readout (own + enemy) lives in the hover tooltip now (see
    // renderStatsTooltip) - rendered on demand, not every UI tick.
}

function toggleModal(modalId) {
    let m = document.getElementById(modalId);
    // Checks .visible, not raw display - cgAnimateModal's close path only
    // commits display:none after a 220ms fade (see graphics.js), so
    // display alone would still read 'flex' during that window and a
    // rapid re-toggle would misread "still open" as "needs closing" again
    // instead of reopening. .visible flips synchronously both ways.
    let isOpen = typeof cgAnimateModal === 'function' ? m.classList.contains('visible') : (m.style.display === 'flex');
    if (isOpen) {
        if (typeof cgAnimateModal === 'function') cgAnimateModal(m, false); else m.style.display = 'none';
        // Closing the PvP modal mid-search shouldn't leave the player sitting
        // in the matchmaking queue until the server's 90s staleness cleanup
        // catches up - cancel immediately so a re-open starts fresh.
        if (modalId === 'pvp-modal') {
            if (typeof pvpCancelQuickMatch === 'function') pvpCancelQuickMatch();
            if (typeof pvpStopWatching === 'function') pvpStopWatching();
        }
        if (modalId === 'friends-modal') {
            if (typeof closeConversation === 'function') closeConversation();
            if (typeof closeTradeComposer === 'function') closeTradeComposer();
        }
        // Picking Co-op/PvP from the mode-selection screen hides the solo
        // game-overlay (renderModeButtons' own action callbacks) and NOTHING
        // ever brought it back afterward - only actually starting/ending a
        // SOLO run touches its 'visible' class (startLevel/triggerGameOver/
        // showBossCheckpoint/winLevel). Closing either modal with no solo
        // run in progress is exactly the "stuck with no mode to pick, not
        // even solo" bug - restore the overlay here instead.
        if ((modalId === 'pvp-modal' || modalId === 'coop-modal') && currentState === STATE.START) {
            restoreMainMenuOverlay();
        }
    } else {
        // gear / gold / progress windows only open in town, never mid-fight (town.js)
        if (typeof townModalAllowed === 'function' && !townModalAllowed(modalId)) {
            log(t('Bunu sadece kasabadayken yapabilirsin.'), 'log-turn');
            return;
        }
        // Shop/inventory is a safe-checkpoint thing, not a mid-dungeon
        // thing - you're supposed to be too busy surviving to shop while
        // STATE.PLAYING (fighting) or STATE.REWARD (mid reward-pick / at
        // the boss-checkpoint screen, see showBossCheckpoint). Choosing
        // "Ana Menüye Dön" there sets currentState back to STATE.START,
        // which is what actually unblocks this.
        if (modalId === 'shop-modal' && (currentState === STATE.PLAYING || currentState === STATE.REWARD)) {
            log(t('Dükkana sadece zindan dışındayken girebilirsin.'), 'log-turn');
            return;
        }
        if (typeof cgAnimateModal === 'function') cgAnimateModal(m, true); else m.style.display = 'flex';
        // Only render history if opening history modal
        if(modalId === 'history-modal') {
            renderHistory();
            if (typeof fetchWallet === 'function') fetchWallet();
        }
        if (modalId === 'shop-modal') {
            if (typeof fetchWallet === 'function') fetchWallet();
            if (typeof renderShop === 'function') renderShop();
            if (typeof renderInventory === 'function') renderInventory();
        }
        if (modalId === 'auction-modal' && typeof auctionOpen === 'function') auctionOpen();
        if (modalId === 'achievements-modal' && typeof renderAchievements === 'function') {
            renderAchievements();
        }
        if (modalId === 'leaderboard-modal' && typeof renderLeaderboard === 'function') {
            renderLeaderboard();
            if (typeof renderPvpLeaderboard === 'function') renderPvpLeaderboard();
        }
        if (modalId === 'friends-modal') {
            if (typeof renderSocial === 'function') renderSocial(); else if (typeof renderFriendsList === 'function') renderFriendsList();
        }
        if (modalId === 'clan-modal' && typeof renderClan === 'function') renderClan();
        if (modalId === 'guild-modal' && typeof renderGuildPanel === 'function') {
            renderGuildPanel();
        }
        if (modalId === 'titles-modal' && typeof renderTitlesPanel === 'function') {
            renderTitlesPanel();
        }
        if (modalId === 'trade-modal' && typeof renderTradeOffers === 'function') {
            renderTradeOffers();
        }
        if (modalId === 'talents-modal' && typeof renderTalentsPanel === 'function') {
            renderTalentsPanel();
        }
        if (modalId === 'daily-login-modal' && typeof fetchDailyLoginStatus === 'function') {
            fetchDailyLoginStatus();
            if (typeof fetchDailyQuestStatus === 'function') fetchDailyQuestStatus();
        }
        if (modalId === 'account-modal' && typeof renderAccountStatus === 'function') {
            renderAccountStatus();
        }
    }
}

// Live, absolute TILE_STATS readout - unlike renderHistory()'s "what have I
// gained this run" deltas, this is "what are my numbers right now" (base +
// class passive + equipped items + active achievements, already folded
// together by rebuildTileStats()). TILE_STATS is the one pool solo, PvP and
// co-op all read, so the same renderer is reused from all three - see the
// 📊 buttons in the battle header and in pvp-battle/coop-battle.
//
// This used to be a click-to-open modal (openLiveStats/live-stats-modal) -
// switched to a hover tooltip (.stats-peek-wrap's CSS :hover in style.css)
// after testing showed the deliberate open-read-close cycle was quietly
// costing the speed bonus window just by existing. A hover (or a tap on
// touch, see toggleStatsTooltipTouch) costs nothing - the board's still
// right there the whole time.
const STAT_DISPLAY_LABELS = {
    sword: '⚔️ Kılıç', heart: '💖 İyileşme', shield: '🛡️ Kalkan', energy: '⚡ Ult Şarj',
    skull_dmg: '💀 Kafatası Hsr', skull_self_dmg: '☠️ Öz Hasar', ult_dmg: '✨ Ult Gücü',
    lifeSteal: '🩸 Can Çalma%', teamHeal: '💚 Takım Şifa'
};
const ENEMY_STAT_DISPLAY_LABELS = {
    sword: '⚔️ Kılıç', shield: '🛡️ Kalkan', heart: '💖 İyileşme',
    energy: '⚡ Enerji', skull_dmg: '💀 Kafatası', skull_self_dmg: '☠️ Öz Hasar'
};

// `enemyStats` is optional - PvP has no fixed "enemy" stat block (the
// opponent is a live player using their own hidden TILE_STATS, not a
// monster), so its tooltip only ever passes SEN.
function renderStatsTooltip(container, enemyStats) {
    if (!container) return;
    let ownRows = Object.keys(STAT_DISPLAY_LABELS)
        .map(key => `<div>${t(STAT_DISPLAY_LABELS[key])}: <b>${key === 'energy' && enemyStats ? Math.min(TILE_STATS.energy, BALANCE.energyCap) : TILE_STATS[key]}</b></div>`).join('');
    let html = `<div class="stats-tooltip-col"><h5>${t('SEN')}</h5>${ownRows}</div>`;
    if (enemyStats) {
        let enemyRows = Object.keys(ENEMY_STAT_DISPLAY_LABELS)
            .map(key => `<div>${t(ENEMY_STAT_DISPLAY_LABELS[key])}: <b>${enemyStats[key]}</b></div>`).join('');
        html += `<div class="stats-tooltip-col enemy"><h5>${t('DÜŞMAN')}</h5>${enemyRows}</div>`;
    }
    container.innerHTML = html;
}

// Touch devices don't get a real hover state, so a tap toggles the same
// tooltip open for a few seconds instead - one mechanism, two input types.
// `getEnemyStats` is a zero-arg function (not the stats object itself) so
// each tap re-reads whichever mode's enemy pool is current, not a stale
// snapshot from when the button was first wired up.
function toggleStatsTooltipTouch(tooltipId, getEnemyStats) {
    let el = document.getElementById(tooltipId);
    if (!el) return;
    let wasOpen = el.classList.contains('touch-open');
    document.querySelectorAll('.stats-tooltip.touch-open').forEach(t => t.classList.remove('touch-open'));
    if (!wasOpen) {
        renderStatsTooltip(el, getEnemyStats ? getEnemyStats() : null);
        el.classList.add('touch-open');
        setTimeout(() => el.classList.remove('touch-open'), 4000);
    }
}

function renderHistory() {
    // Persistent equipment (weapon/shield/.../trinket + set-bonus progress)
    // shown right on the stats screen, not just buried in the shop modal -
    // this screen's whole title promises "STATLAR & EŞYALAR" (stats AND
    // items), so it should actually show the items, not just this run's
    // temporary reward picks below.
    if (typeof renderEquippedSlotsInto === 'function') renderEquippedSlotsInto('history-equipped-slots');

    const listContainer = document.getElementById('history-list-container');
    const summaryContainer = document.getElementById('total-stats-summary');

    // 1. Render Summary
    summaryContainer.innerHTML = '';
    const statLabels = {
        sword: t('Kılıç'), shield: t('Kalkan'), heart: t('İyileşme'), energy: t('Enerji'),
        skull_dmg: t('Kafatası'), skull_self_dmg: t('Öz Hasar'), ult_dmg: 'Ult', lifeSteal: t('Çalma %'), maxHP: t('Maks Can')
    };

    let hasStats = false;
    for(let key in totalStatsGained) {
        if(totalStatsGained[key] > 0) {
            hasStats = true;
            let div = document.createElement('div');
            div.innerHTML = `${statLabels[key] || key}: <b>+${totalStatsGained[key]}</b>`;
            summaryContainer.appendChild(div);
        }
    }
    if(!hasStats) summaryContainer.innerHTML = `<div style="grid-column: span 2; text-align:center;">${t('Henüz eşya toplanmadı.')}</div>`;

    // 2. Render List
    listContainer.innerHTML = '';
    if(pickedRewards.length === 0) {
        listContainer.innerHTML = `<div style="color:#777; text-align:center;">${t('Boş')}</div>`;
        return;
    }

    // Reverse order to show newest first
    [...pickedRewards].reverse().forEach(item => {
        let div = document.createElement('div');
        div.className = `history-item rarity-${item.tier}`;
        div.style.borderColor = `var(--${item.tier})`; // Helper color border

        // Format stats string
        let statStr = Object.entries(item.diff)
            .map(([k, v]) => `${statLabels[k] || k} +${v}`)
            .join(', ');

        div.innerHTML = `
            <div class="history-name">${item.name}</div>
            <div class="history-stats">${statStr}</div>
        `;
        listContainer.appendChild(div);
    });
}

const LOG_MAX_ENTRIES = 60;

function log(msg, cls) {
    let div = document.createElement('div');
    div.innerText = `#${logCounter++} > ${msg}`;
    if(cls) div.classList.add(cls);
    logDisplay.prepend(div);
    // Without a cap, a long session leaves thousands of log divs in the DOM
    // (nothing ever removed old ones), which gets slower to lay out/paint
    // the longer you play. logDisplay.lastChild is always the oldest entry
    // here since new ones are always prepended.
    while (logDisplay.children.length > LOG_MAX_ENTRIES) {
        logDisplay.removeChild(logDisplay.lastChild);
    }

    // The log panel is collapsed by default (see toggleLog) - keep a
    // one-line "latest event" ticker updated so there's still live feedback
    // without permanently costing the screen space of the full history.
    let latestEl = document.getElementById('log-latest');
    if (latestEl) latestEl.innerText = msg;
}

function toggleLog() {
    logDisplay.classList.toggle('expanded');
    document.getElementById('log-toggle').classList.toggle('open');
}

const TUTORIAL_SEEN_KEY = 'pd_tutorial_seen_v1';
const TUTORIAL_TOTAL_STEPS = 5;
let tutorialStep = 1;

function showTutorialStep(n) {
    document.querySelectorAll('.tutorial-step').forEach(el => {
        el.style.display = (parseInt(el.dataset.step, 10) === n) ? 'block' : 'none';
    });
    document.getElementById('tutorial-progress').innerText = `${n} / ${TUTORIAL_TOTAL_STEPS}`;
    document.getElementById('tutorial-back-btn').style.visibility = (n === 1) ? 'hidden' : 'visible';
    document.getElementById('tutorial-next-btn').innerText = (n === TUTORIAL_TOTAL_STEPS) ? t('Başlayalım! ✔') : t('İleri ▶');
}

function tutorialNext() {
    if (tutorialStep >= TUTORIAL_TOTAL_STEPS) {
        closeTutorial(true);
        return;
    }
    tutorialStep++;
    showTutorialStep(tutorialStep);
}

function tutorialBack() {
    if (tutorialStep <= 1) return;
    tutorialStep--;
    showTutorialStep(tutorialStep);
}

function tutorialSkip() {
    closeTutorial(false);
}

function closeTutorial(completed) {
    if (typeof cgAnimateModal === 'function') cgAnimateModal(document.getElementById('tutorial-modal'), false);
    else document.getElementById('tutorial-modal').style.display = 'none';
    localStorage.setItem(TUTORIAL_SEEN_KEY, 'true');
    if (typeof trackEvent === 'function') trackEvent('tutorial_closed', { completed });
}

function replayTutorial() {
    toggleModal('info-modal');
    tutorialStep = 1;
    showTutorialStep(1);
    if (typeof cgAnimateModal === 'function') cgAnimateModal(document.getElementById('tutorial-modal'), true);
    else document.getElementById('tutorial-modal').style.display = 'flex';
}

function maybeShowTutorial() {
    if (localStorage.getItem(TUTORIAL_SEEN_KEY) === 'true') return;
    tutorialStep = 1;
    showTutorialStep(1);
    if (typeof cgAnimateModal === 'function') cgAnimateModal(document.getElementById('tutorial-modal'), true);
    else document.getElementById('tutorial-modal').style.display = 'flex';
    if (typeof trackEvent === 'function') trackEvent('tutorial_started', {});
}

// The actual game boot, deferred until the auth gate resolves (see boot()
// below) - this used to just run unconditionally at script-load time.
function bootGame() {
    createBoard();
    renderClassButtons();
    maybeShowTutorial();
    if (typeof initEconomy === 'function') initEconomy();
    if (typeof renderSeasonalEventBanner === 'function') renderSeasonalEventBanner();
    if (typeof fetchTalentStatus === 'function') fetchTalentStatus();
    if (typeof fetchPrestigeLevel === 'function') fetchPrestigeLevel();
}

// A browser that already has ANY session (anonymous or real) skips the
// gate and boots straight in, exactly like before this feature existed -
// only a genuinely first-ever visit (no session at all yet) sees it, so
// a returning player of either kind is never interrupted. This is also
// why the gate has to be checked here, before bootGame()/initEconomy()
// ever runs ensureSession() - once that creates an anonymous session,
// "no session yet" would never be true again and the gate would never show.
(async function boot() {
    const { data: { session } } = await sb.auth.getSession();
    if (session) { bootGame(); return; }
    let gate = document.getElementById('auth-gate');
    if (gate) {
        gate.style.display = 'flex';
        if (typeof sceneryMount === 'function') { sceneryMount(gate, 'title'); sceneryEmbers(gate, 16); }
        if (typeof renderGateCaptcha === 'function') renderGateCaptcha();
    } else {
        bootGame();
    }
})();
