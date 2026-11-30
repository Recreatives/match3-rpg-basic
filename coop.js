// --- CO-OP DUNGEON (2 real players vs. shared minions/bosses) ---
// Builds on the co-op prototype (which proved two real browsers can fight
// the SAME enemy HP pool with a down/revive mechanic) by turning that one
// fixed boss fight into an actual level-by-level dungeon run: minions on
// most levels, a boss every 5th, healing between levels - the same shape
// single-player's own run already has (see game.js's startLevel/winLevel).
// Right before every boss level (5, 10, 15...), a hidden vote decides what
// happens next - see "BETRAYAL VOTE" below. Answer loyal/loyal and the co-op
// boss fight above proceeds exactly as always. Answer anything else and the
// boss is skipped entirely: both players get routed into a real-time PvP
// duel instead (pvp.js's pvpJoinBetrayalRoom), and the run ends once that
// resolves - win or lose. That's the actual "İhanet Protokolü" the whole
// multiplayer side of this project was built toward.
//
// Reuses the exact same match rules single-player and PvP already share
// (findMatchGroups, getMatchShapeInfo, applyDefensiveTraits, CLASSES) via
// its own combat context.
//
// The BOARD is a single shared thing both players look at (see
// sharedboard.js), not two independent per-player copies - see the "BOARD"
// section below for how that's split into "authoring a fresh level's board"
// (always the host) versus "whoever's turn it currently is" (the ongoing
// writer during play). Ally hp is intentionally hidden in the UI (only a
// down/alive indicator shows) - same reasoning PvP already used for hiding
// an opponent's hp, now applied here too: reviving your teammate should be
// an instinct call, not a number you're just reacting to.
//
// Networking model: each player is authoritative for their OWN hp/armor/
// down-state (same rule PvP uses). The shared enemy HP has no single
// natural owner, so whichever player joins the room FIRST becomes "host"
// and is the one authoritative source for it - a non-host player's damage
// is broadcast to the host ("enemy-damage"); the host applies it and
// broadcasts the result back out ("enemy-hp-sync"). The host also decides
// when a level is cleared and what the next one looks like ("level-start").
//
// Turn order: player A moves -> enemy counter-attacks A -> player B moves
// -> enemy counter-attacks B -> repeat (mirrors single-player's player-
// then-enemy rhythm). The one exception: a killing blow does NOT get
// countered - the player who landed it keeps the turn into the next level,
// same as single-player always handing the very next turn back to the
// player after a win. Only the HOST decides turn order and enemy attacks,
// since only the host can see both players' down-state reliably. When the
// enemy's target is the host's own player, the outcome is known
// synchronously; when the target is the remote player, the host must wait
// for that player's own hp-sync (armor/dodge is THEIRS to resolve) before
// deciding what happens next - see coopPendingResolution below. Skipping
// that wait was the PvP turn-deadlock bug's cousin and is guarded against
// on purpose.

const COOP_WIDTH = 8;
const COOP_MAX_HP = 100;
const COOP_REVIVE_PCT = 0.3;
// Applied on top of single-player's own level scaling (getEnemyStatsForLevel
// in game.js) so two players sharing one enemy pool don't trivialize it.
const COOP_DIFFICULTY_MULT = 1.5;

// Minion variety: every non-boss level cycles through these four flavors
// (by level number, so it's always the same for a given level - both
// players derive the same type without the host needing to randomize and
// broadcast a choice). Boss levels always stay 'boss' - untouched by any of
// these gimmicks.
const COOP_MINION_TYPES = ['normal', 'armored', 'swift', 'drain'];
const COOP_ARMORED_PCT = 0.3; // starting armor as a fraction of the level's max HP
const COOP_DRAIN_AMOUNT = 15; // flat ult-charge % stolen per drain hit

function coopMinionTypeForLevel(level) {
    return coopIsBoss(level) ? 'boss' : COOP_MINION_TYPES[(level - 1) % COOP_MINION_TYPES.length];
}

// Co-op's tile pool adds one tile solo/PvP never see: a heal-your-TEAMMATE
// tile. Doesn't belong in tileTypes (game.js) itself since it would make no
// sense on a solo board or in a 1v1 duel where there's no teammate to heal -
// kept as co-op's own extended pool instead, passed explicitly to
// sbRandomizeBoard/used for refills so solo and PvP are entirely unaffected.
const COOP_TILE_TYPES = tileTypes.concat([{ type: 'teamheal', symbol: '💚' }]);

const COOP_MINION_ICON = { normal: '👾', armored: '🛡️', swift: '⚡', drain: '🌀', boss: '👹' };
const COOP_MINION_LOG = {
    normal: '',
    armored: '🛡️ Zırhlı düşman - önce zırhını kırman gerekiyor.',
    swift: '⚡ Hızlı düşman - karşı saldırısı iki kat sert vuruyor.',
    drain: '🌀 Enerji emen düşman - saldırısı ult şarjını da çalıyor.'
};

let coopEnemyStatus = {}; // the enemy's status effects (status.js) - the host's, see coopEnemyStatusApply
let coopChannel = null;
let coopRoomCode = null;
let coopMyId = null;
let coopAllyId = null;
let coopAllyClassName = null; // lowercase class key read off their presence payload - see coopCheckPresence
let coopIsHost = false;
let coopRole = null; // 'host' | 'guest'
let coopTiles = [];
let coopStarted = false; // presence/role already resolved for this room
let coopRunBegun = false; // the very first level-start has been applied
let coopMyTurn = false;
let coopProcessing = false;
let coopSelectedTile = null;
// True while no board interaction should happen: either the whole run has
// ended (party wipe) or a level is mid-transition (enemy just died, next
// level hasn't started yet).
let coopMatchOver = false;
let coopThinkingInterval = null;

let coopMyHP = COOP_MAX_HP, coopMyArmor = 0, coopMyDown = false;
let coopAllyHP = COOP_MAX_HP, coopAllyArmor = 0, coopAllyDown = false;
let coopLevel = 1, coopIsBossLevel = false;
let coopEnemyHP = 0, coopEnemyMaxHP = 0, coopEnemyStats = null;
let coopMinionType = 'normal', coopEnemyArmor = 0;
let coopUltCharge = 0;
let coopExtraTurnTriggered = false;
// Set by the host between firing an enemy-attack at the remote player and
// hearing that player's own hp-sync report back - see file header.
let coopPendingResolution = null;

let coopMyTurnStats = { damage: 0, heal: 0, armor: 0, selfDamage: 0, ultGain: 0, teamHeal: 0 };

// --- SPEED BONUS (TIME MULTIPLIER) -----------------------------------------------
// Same mechanic single-player and pvp.js use (game.js's SPEED_BONUS_WINDOW_MS/
// SPEED_BONUS_MAX_MULT, reused here) - only ever runs on MY turn.
let coopTurnStartTime = null;
let coopMoveTimeMultiplier = 1;
let coopSpeedBonusInterval = null;

function coopGetTimeMultiplier() {
    if (!coopTurnStartTime) return 1;
    let elapsed = Date.now() - coopTurnStartTime;
    let ratio = Math.max(0, 1 - elapsed / SPEED_BONUS_WINDOW_MS);
    return 1 + ratio * (SPEED_BONUS_MAX_MULT - 1);
}

function coopUpdateSpeedBonusUI() {
    let el = document.getElementById('coop-speed-bonus');
    if (!el) return;
    let mult = coopGetTimeMultiplier();
    if (coopTurnStartTime && coopMyTurn && !coopProcessing && !coopMatchOver) sbMaybeShowHint(coopBoard, Date.now() - coopTurnStartTime);
    if (!coopTurnStartTime || mult <= 1.02) { el.style.display = 'none'; return; }
    el.style.display = 'block';
    el.innerText = `⚡x${mult.toFixed(1)}`;
    if (typeof cgSetSpeedBonusProgress === 'function') cgSetSpeedBonusProgress('coop-speed-bonus', (mult - 1) / (SPEED_BONUS_MAX_MULT - 1));
}

function coopStartSpeedTimer() {
    if (!coopMyTurn || coopMatchOver) return;
    coopTurnStartTime = Date.now();
    clearInterval(coopSpeedBonusInterval);
    coopSpeedBonusInterval = setInterval(coopUpdateSpeedBonusUI, 100);
    coopUpdateSpeedBonusUI();
}

function coopStopSpeedTimer() {
    if (typeof sbClearHint === 'function') sbClearHint(coopBoard);
    clearInterval(coopSpeedBonusInterval);
    coopSpeedBonusInterval = null;
    coopTurnStartTime = null;
    let el = document.getElementById('coop-speed-bonus');
    if (el) el.style.display = 'none';
}

// --- HIDDEN VOTE STATE -----------------------------------------------------------
let coopVoteKind = null; // 'betrayal' | 'exit' - which question is currently open
let coopVoteOpen = false; // true strictly between coopOpenVote and coopApplyVoteResult
let coopVoteChoice = null; // my own answer for the CURRENT vote, until resolved
let coopVotes = {}; // {host, guest} choices - only ever fully populated on the host
let coopPendingVoteContext = null; // kind-specific data threaded through to resolution

function coopLog(msg) {
    let el = document.getElementById('coop-log');
    if (!el) return;
    let div = document.createElement('div');
    div.innerText = msg;
    el.prepend(div);
}

function coopSetStatus(text) {
    let el1 = document.getElementById('coop-status');
    let el2 = document.getElementById('coop-status-battle');
    if (el1) el1.innerText = text;
    if (el2) el2.innerText = text;
}

function coopStartThinkingAnimation() {
    let dots = 0;
    clearInterval(coopThinkingInterval);
    coopThinkingInterval = setInterval(() => {
        dots = (dots + 1) % 4;
        coopSetStatus(t('Takım arkadaşın oynuyor') + '.'.repeat(dots));
    }, 400);
}

function coopStopThinkingAnimation() {
    clearInterval(coopThinkingInterval);
    coopThinkingInterval = null;
}

function coopIsRoleDown(role) {
    return role === coopRole ? coopMyDown : coopAllyDown;
}

function coopIsBoss(level) {
    return level % 5 === 0;
}

// Rejoining a different room code in the same tab without reloading the
// page used to leave every flag below at whatever a PREVIOUS match had set
// it to (coopStarted stuck true blocked presence detection from ever
// running again, coopMatchOver stuck true silently blocked all board
// interaction, etc.) - this is the fix, called at the very start of joining
// any room so a fresh room code always starts from a truly clean slate.
function coopResetSessionState() {
    clearTimeout(coopSessionSaveTimer);
    coopIsHost = false;
    coopRole = null;
    coopAllyId = null;
    coopStarted = false;
    coopRunBegun = false;
    coopMyTurn = false;
    coopProcessing = false;
    coopSelectedTile = null;
    coopMatchOver = false;
    coopStopThinkingAnimation();
    coopStopSpeedTimer();
    coopMoveTimeMultiplier = 1;
    coopMyHP = COOP_MAX_HP; coopMyArmor = 0; coopMyDown = false;
    coopAllyHP = COOP_MAX_HP; coopAllyArmor = 0; coopAllyDown = false;
    coopLevel = 1; coopIsBossLevel = false;
    coopEnemyHP = 0; coopEnemyMaxHP = 0; coopEnemyStats = null;
    coopMinionType = 'normal'; coopEnemyArmor = 0;
    coopUltCharge = 0;
    coopExtraTurnTriggered = false;
    coopPendingResolution = null;
    coopMyTurnStats = { damage: 0, heal: 0, armor: 0, selfDamage: 0, ultGain: 0, teamHeal: 0 };
    coopVoteKind = null;
    coopVoteOpen = false;
    coopVoteChoice = null;
    coopVotes = {};
    coopPendingVoteContext = null;
    coopEnemyStatus = {};
    coopStatusRender();
}

// --- status effects on the enemy (status.js) ----------------------------------------
// The host resolves the enemy's turns, so the host owns its statuses: an
// ult sends them there ('enemy-status'), the host ticks them when the enemy
// is about to strike back and broadcasts the result ('enemy-status-sync').
function coopStatusRender() {
    if (typeof statusBadges === 'function') statusBadges(statusHudOf('coop-boss-hp-bar-container'), 'coop-enemy-status-badges', coopEnemyStatus);
}
function coopEnemyStatusApply(key, turns) {
    if (typeof statusAdd !== 'function' || !statusAdd(coopEnemyStatus, key, turns)) return;
    coopChannel.send({ type: 'broadcast', event: 'enemy-status-sync', payload: { map: coopEnemyStatus, applied: key, turns } });
    coopLog(statusLogText(true, key, turns));
    statusFx('coop-enemy-sprite', key);
    coopStatusRender();
}
function coopOnEnemyStatusSync(payload) {
    coopEnemyStatus = (payload && payload.map) || {};
    if (payload.applied) { coopLog(statusLogText(true, payload.applied, payload.turns)); statusFx('coop-enemy-sprite', payload.applied); }
    if (payload.dmg) coopLog(tf('Düşmana durum etkileri: -{n} can', { n: payload.dmg }));
    if (payload.skip) coopLog(t('💫 Düşman sersemledi, turunu kaçırdı!'));
    (payload.ticked || []).forEach(k => statusFx('coop-enemy-sprite', k));
    coopStatusRender();
}
// Host: the enemy is about to strike back. Returns 'dead' (the damage over
// time finished it), 'skip' (stunned) or null (it attacks as usual).
function coopHostTickEnemyStatus(moverRole) {
    if (typeof statusTickMap !== 'function' || !Object.keys(coopEnemyStatus).length) return null;
    const r = statusTickMap(coopEnemyStatus, coopEnemyMaxHP);
    coopChannel.send({ type: 'broadcast', event: 'enemy-status-sync', payload: { map: coopEnemyStatus, dmg: r.dmg, skip: r.skip, ticked: r.keys } });
    r.keys.forEach(k => statusFx('coop-enemy-sprite', k));
    if (r.dmg) coopLog(tf('Düşmana durum etkileri: -{n} can', { n: r.dmg }));
    coopStatusRender();
    if (r.dmg) {
        coopApplyEnemyDamage(r.dmg, moverRole);
        if (coopEnemyHP <= 0) return 'dead';
    }
    if (r.skip) { coopLog(t('💫 Düşman sersemledi, turunu kaçırdı!')); return 'skip'; }
    return null;
}

// --- ROOM JOINING ------------------------------------------------------------

async function coopJoinRoom() {
    if (!selectedClass) { coopSetStatus(t('Önce ana menüden bir sınıf seç.')); return; }
    let input = document.getElementById('coop-room-input');
    let code = input ? input.value.trim().toUpperCase() : '';
    if (!code) { coopSetStatus(t('Önce bir oda kodu yaz.')); return; }

    const { data: { user } } = await sb.auth.getUser();
    if (!user) { coopSetStatus(t('Giriş yapılamadı, sayfayı yenile.')); return; }
    coopMyId = user.id;
    coopRoomCode = code;
    coopResetSessionState();

    if (coopChannel) await coopChannel.unsubscribe();

    coopChannel = sb.channel(`coop-room-${coopRoomCode}`, {
        config: { presence: { key: coopMyId }, broadcast: { self: false } }
    });

    coopChannel.on('broadcast', { event: 'level-start' }, ({ payload }) => coopOnLevelStart(payload));
    coopChannel.on('broadcast', { event: 'enemy-defeated' }, ({ payload }) => coopOnEnemyDefeated(payload));
    coopChannel.on('broadcast', { event: 'enemy-damage' }, ({ payload }) => { if (coopIsHost) coopApplyEnemyDamage(payload.amount || 0, payload.from); });
    coopChannel.on('broadcast', { event: 'enemy-hp-sync' }, ({ payload }) => { coopEnemyHP = payload.hp; coopEnemyArmor = payload.armor || 0; coopUpdateUI(); });
    coopChannel.on('broadcast', { event: 'enemy-status' }, ({ payload }) => { if (coopIsHost) coopEnemyStatusApply(payload.key, payload.turns); });
    coopChannel.on('broadcast', { event: 'enemy-status-sync' }, ({ payload }) => coopOnEnemyStatusSync(payload));
    coopChannel.on('broadcast', { event: 'enemy-attack' }, ({ payload }) => coopOnEnemyAttack(payload));
    coopChannel.on('broadcast', { event: 'hp-sync' }, ({ payload }) => coopOnAllyHpSync(payload));
    coopChannel.on('broadcast', { event: 'turn-set' }, ({ payload }) => coopOnTurnSet(payload));
    coopChannel.on('broadcast', { event: 'turn-done' }, ({ payload }) => { if (coopIsHost) coopHostResolveTurnEnd(payload.role); });
    coopChannel.on('broadcast', { event: 'revive' }, ({ payload }) => coopOnRevive(payload));
    coopChannel.on('broadcast', { event: 'ally-heal' }, ({ payload }) => coopOnAllyHeal(payload));
    coopChannel.on('broadcast', { event: 'ally-move' }, ({ payload }) => coopOnAllyMove(payload));
    coopChannel.on('broadcast', { event: 'party-wiped' }, () => coopOnPartyWiped());
    coopChannel.on('broadcast', { event: 'vote-open' }, ({ payload }) => coopOpenVote(payload.kind, payload.context));
    coopChannel.on('broadcast', { event: 'vote-choice' }, ({ payload }) => coopOnAllyVote(payload));
    coopChannel.on('broadcast', { event: 'vote-result' }, ({ payload }) => coopApplyVoteResult(payload));
    coopChannel.on('broadcast', { event: 'session-resume' }, ({ payload }) => coopApplySessionResume(payload));
    // One shared board now (sharedboard.js) - only ever fires on whichever
    // side isn't currently the mover, since broadcast self:false means the
    // active player never gets its own step back.
    coopChannel.on('broadcast', { event: 'board-sync' }, ({ payload }) => sbApplySnapshot(coopTiles, payload));
    coopChannel.on('presence', { event: 'sync' }, () => coopCheckPresence());

    coopChannel.subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
            // className rides along on presence the same way pvp.js's does -
            // coopCheckPresence reads it straight off the same state it
            // already uses to find the ally, no separate handshake needed.
            await coopChannel.track({ joined_at: Date.now(), className: selectedClass ? selectedClass.name.toLowerCase() : null, avatar: typeof myAvatarPayload === 'function' ? myAvatarPayload() : null });
            coopSetStatus(tf('Oda "{code}" - takım arkadaşı bekleniyor…', { code: coopRoomCode }));
        }
    });
}

async function coopCheckPresence() {
    if (coopStarted) return;
    const state = coopChannel.presenceState();
    const keys = Object.keys(state);
    if (keys.length < 2) return;

    let entries = keys.map(k => ({ key: k, joinedAt: state[k][0].joined_at }));
    entries.sort((a, b) => a.joinedAt - b.joinedAt);
    let ally = entries.find(e => e.key !== coopMyId);
    coopAllyId = ally ? ally.key : null;

    if (typeof cgGetStage === 'function' && typeof CHARACTER_SPRITES !== 'undefined' && ally) {
        coopAllyClassName = state[ally.key][0].className;
        let url = coopAllyClassName && CHARACTER_SPRITES[coopAllyClassName];
        let stage = cgGetStage('coop-ally-sprite');
        // their painted hero, with their real gear (hero.js); an older client
        // that sends no avatar gets a starter look for its class
        if (stage && typeof heroRemoteSpec === 'function' && typeof avPaint === 'function') stage.setAvatar(heroRemoteSpec(state[ally.key][0].avatar, coopAllyClassName));
        else if (stage) stage.setPortrait(url || CHARACTER_SPRITES.warrior);
    }

    coopStarted = true;
    coopIsHost = entries[0].key === coopMyId;
    coopRole = coopIsHost ? 'host' : 'guest';

    if (coopIsHost) {
        // Same room code as an earlier, unfinished run? Resume it instead of
        // starting over - see "RECONNECTION" below. Only the host looks this
        // up and tells the guest what it found, same "one authoritative
        // decision-maker" rule everything else in this file follows.
        let resumeState = await coopTryResumeSession();
        if (resumeState) {
            coopChannel.send({ type: 'broadcast', event: 'session-resume', payload: resumeState });
            coopApplySessionResume(resumeState);
        } else {
            coopBeginRun();
            let payload = coopBuildLevelPayload(1, 'host');
            coopChannel.send({ type: 'broadcast', event: 'level-start', payload });
            coopOnLevelStart(payload);
        }
    } else {
        coopSetStatus(t('Takım arkadaşın bulundu, savaş hazırlanıyor…'));
    }
}

// --- ENEMY CONFIG (scales exactly like single-player, plus a co-op tax) -----

function coopComputeEnemyStats(level, isBoss) {
    let stats = getEnemyStatsForLevel(level, isBoss, true);
    Object.keys(stats).forEach(k => stats[k] = Math.round(stats[k] * COOP_DIFFICULTY_MULT));
    return stats;
}

function coopComputeEnemyMaxHP(level, isBoss) {
    // the same curve as solo (game.js BALANCE), then the co-op tax
    return Math.round(enemyMaxHpForLevel(level, isBoss, true) * COOP_DIFFICULTY_MULT);
}

// Host-only: packages up everything the guest needs to render a level
// without computing it independently (guest never calls this itself).
function coopBuildLevelPayload(level, continuingRole) {
    let isBoss = coopIsBoss(level);
    let maxHP = coopComputeEnemyMaxHP(level, isBoss);
    let minionType = coopMinionTypeForLevel(level);
    let startingArmor = minionType === 'armored' ? Math.round(maxHP * COOP_ARMORED_PCT) : 0;
    return {
        level, isBoss, minionType,
        enemyHP: maxHP, enemyMaxHP: maxHP, enemyArmor: startingArmor,
        enemyStats: coopComputeEnemyStats(level, isBoss), continuingRole
    };
}

// --- RUN / LEVEL LIFECYCLE ----------------------------------------------------

// Full reset - only ever runs once, right before level 1 starts.
function coopBeginRun() {
    coopRunBegun = true;
    // A previous run's temporary reward picks (this run's own coopShowRewardPick
    // choices, or a leftover solo pick) must never leak into a new co-op run.
    rebuildTileStats();
    coopMyHP = COOP_MAX_HP; coopMyArmor = 0; coopMyDown = false;
    coopAllyHP = COOP_MAX_HP; coopAllyArmor = 0; coopAllyDown = false;
    coopUltCharge = 0;
    coopExtraTurnTriggered = false;
    coopMatchOver = false;
    coopProcessing = false;
    coopPendingResolution = null;
    coopMyTurnStats = { damage: 0, heal: 0, armor: 0, selfDamage: 0, ultGain: 0, teamHeal: 0 };

    document.getElementById('coop-setup').style.display = 'none';
    document.getElementById('coop-battle').style.display = 'block';
    coopLog(t('🐉 Takım tamamlandı - zindan yürüyüşü başladı.'));
}

// Reused between EVERY level after the first: the "rest before battle" heal
// single-player applies in winLevel() (LEVEL_CLEAR_HEAL_PERCENT lives in
// game.js), extended so a downed player instead gets back on their feet.
function coopApplyLevelClearHeal() {
    let wasDown = coopMyDown;
    let missing = wasDown ? COOP_MAX_HP : (COOP_MAX_HP - coopMyHP);
    let healed = Math.ceil(missing * LEVEL_CLEAR_HEAL_PERCENT);
    if (wasDown) { coopMyHP = 0; coopMyDown = false; }
    if (healed > 0) {
        coopMyHP = Math.min(coopMyHP + healed, COOP_MAX_HP);
        coopLog(wasDown ? tf('Ayağa kalktın: +{val} HP', { val: healed }) : tf('Dinlenme: +{val} HP', { val: healed }));
    }
    coopMyArmor = Math.floor(coopMyArmor * BALANCE.armorCarry); // it wears down between floors, as in solo
    coopSyncSelfState();
}

function coopOnLevelStart(payload) {
    if (!coopRunBegun) coopBeginRun();
    else coopApplyLevelClearHeal();

    coopLevel = payload.level;
    if (typeof cgSetSceneTier === 'function') cgSetSceneTier(document.getElementById('coop-battle'), payload.level);
    coopBoard.cascadeDepth = 0; // see startLevel's cascadeDepth reset (game.js)
    coopIsBossLevel = payload.isBoss;
    coopEnemyHP = payload.enemyHP;
    coopEnemyMaxHP = payload.enemyMaxHP;
    coopEnemyArmor = payload.enemyArmor || 0;
    coopEnemyStatus = {}; // a new enemy starts clean
    coopStatusRender();
    coopEnemyStats = payload.enemyStats;
    coopMinionType = payload.minionType || 'normal';
    coopMatchOver = false;
    coopProcessing = false;
    coopMyTurn = (payload.continuingRole === coopRole);

    if (typeof cgSetMonster === 'function') cgSetMonster('coop-enemy-sprite', coopMinionType, coopLevel);
    // Faz 8 (graphics roadmap, 2nd wave) - same boss-entrance beat solo gets
    // (game.js's startLevel), mirrored here since co-op has boss levels too.
    // Only here, not in the resync/rejoin path below - that's an existing
    // player reconnecting to state that's already in progress, not a fresh
    // boss appearing.
    if (payload.isBoss && typeof cgBossIntro === 'function') cgBossIntro('coop-enemy-sprite');

    // One shared board per level (see sharedboard.js) - the host is always
    // the one-time authority for a fresh level's board (randomizes +
    // resolves any initial matches + broadcasts the result), regardless of
    // whose TURN goes first in that level. The guest just builds the same
    // empty grid and waits for that broadcast.
    sbCreateBoardDOM('coop-grid', 'coop-tile-', coopTiles, coopHandleTap);
    coopSelectedTile = null;
    if (coopIsHost) sbDealBoard(coopBoard);
    coopUpdateUI();
    coopLog(payload.isBoss ? tf('⚠️ BOSS - Lvl {level} başlıyor!', { level: payload.level }) : tf('Lvl {level} başlıyor. {minion}', { level: payload.level, minion: t(COOP_MINION_LOG[coopMinionType]) }));
    if (coopMyTurn) { coopStopThinkingAnimation(); coopSetStatus(t('Senin sıran!')); coopStartSpeedTimer(); }
    else coopStartThinkingAnimation();
    coopSaveSessionSnapshot();
}

// --- RECONNECTION (co-op only - see schema.sql's coop_sessions table) --------
// Deliberately narrow: persists level/enemy/hp state so reloading the page
// or a dropped connection can resume roughly where it left off, NOT mid-
// turn/mid-cascade detail, the betrayal vote, or PvP duels (those are short
// enough that losing one to a disconnect costs far less than losing a co-op
// run that might be many levels deep). A save is fire-and-forget and
// debounced - losing the very last save to a crash just means resuming one
// step earlier, never anything worse.
let coopSessionSaveTimer = null;

function coopSaveSessionSnapshot() {
    // Nothing worth persisting while paused for a vote or after the run's
    // already over - coopMarkSessionFinished (not this) owns that case.
    if (!coopChannel || !coopRoomCode || coopMatchOver) return;
    clearTimeout(coopSessionSaveTimer);
    coopSessionSaveTimer = setTimeout(async () => {
        let hostId = coopIsHost ? coopMyId : coopAllyId;
        let guestId = coopIsHost ? coopAllyId : coopMyId;
        let mySlot = { hp: coopMyHP, armor: coopMyArmor, down: coopMyDown };
        let allySlot = { hp: coopAllyHP, armor: coopAllyArmor, down: coopAllyDown };
        let state = {
            level: coopLevel, isBossLevel: coopIsBossLevel, minionType: coopMinionType,
            enemyHP: coopEnemyHP, enemyMaxHP: coopEnemyMaxHP, enemyArmor: coopEnemyArmor, enemyStats: coopEnemyStats,
            hostId, guestId,
            host: coopIsHost ? mySlot : allySlot,
            guest: coopIsHost ? allySlot : mySlot,
            finished: false
        };
        const { error } = await sb.from('coop_sessions').upsert({ room_code: coopRoomCode, state });
        if (error) console.error('Co-op session save failed:', error.message);
    }, 400);
}

function coopMarkSessionFinished() {
    if (!coopRoomCode) return;
    clearTimeout(coopSessionSaveTimer);
    sb.from('coop_sessions').update({ state: { finished: true } }).eq('room_code', coopRoomCode).then(({ error }) => {
        if (error) console.error('Co-op session finish-mark failed:', error.message);
    });
}

async function coopTryResumeSession() {
    const { data, error } = await sb.from('coop_sessions').select('state').eq('room_code', coopRoomCode).maybeSingle();
    if (error) { console.error('Co-op session lookup failed:', error.message); return null; }
    if (!data || !data.state || data.state.finished) return null;
    return data.state;
}

function coopApplySessionResume(state) {
    coopRunBegun = true; // skip coopBeginRun's full fresh reset
    coopMatchOver = false;
    coopProcessing = false;
    coopUltCharge = 0; // not persisted (see file header) - a neutral, safe default
    coopExtraTurnTriggered = false;
    coopPendingResolution = null;
    coopMyTurnStats = { damage: 0, heal: 0, armor: 0, selfDamage: 0, ultGain: 0, teamHeal: 0 };

    coopLevel = state.level;
    coopIsBossLevel = state.isBossLevel;
    coopMinionType = state.minionType;
    if (typeof cgSetMonster === 'function') cgSetMonster('coop-enemy-sprite', coopMinionType, coopLevel);
    coopEnemyHP = state.enemyHP;
    coopEnemyMaxHP = state.enemyMaxHP;
    coopEnemyArmor = state.enemyArmor;
    coopEnemyStats = state.enemyStats;

    // Matched by uid, not by "am I host now" - a reconnect can land either
    // player in either role depending on who tracks presence first this
    // time, so the saved host/guest slot has to be resolved back to a
    // specific PERSON, not whichever role they happen to hold now.
    let mySlot = (state.hostId === coopMyId) ? state.host : state.guest;
    let allySlot = (state.hostId === coopMyId) ? state.guest : state.host;
    coopMyHP = mySlot.hp; coopMyArmor = mySlot.armor; coopMyDown = mySlot.down;
    coopAllyHP = allySlot.hp; coopAllyArmor = allySlot.armor; coopAllyDown = allySlot.down;

    document.getElementById('coop-setup').style.display = 'none';
    document.getElementById('coop-battle').style.display = 'block';
    coopLog(t('🔄 Kaldığınız yerden devam ediyorsunuz!'));

    // Board state isn't persisted (see file header) - a resumed session
    // just gets a fresh board, authored by the host same as any other level.
    sbCreateBoardDOM('coop-grid', 'coop-tile-', coopTiles, coopHandleTap);
    coopSelectedTile = null;
    if (coopIsHost) sbDealBoard(coopBoard);
    // Whose turn it was isn't persisted either - the host simply takes the
    // next turn after a resume, the same simple default this file already
    // uses whenever turn continuity doesn't matter enough to track.
    coopMyTurn = coopIsHost;
    coopUpdateUI();
    if (coopMyTurn) { coopStopThinkingAnimation(); coopSetStatus(t('Senin sıran!')); coopStartSpeedTimer(); }
    else coopStartThinkingAnimation();

    coopSaveSessionSnapshot();
}

function coopOnEnemyDefeated(payload) {
    if (typeof cgStageDo === 'function') cgStageDo('coop-enemy-sprite', 'playDeath');
    coopLog(payload.isBoss ? tf('Boss (Lvl {level}) yenildi!', { level: payload.level }) : tf('Minion (Lvl {level}) yenildi!', { level: payload.level }));
    if (typeof playSound === 'function') playSound('victory');
    if (typeof cgCelebrate === 'function') cgCelebrate('victory', payload.isBoss);
    // Only ever reached via the loyal path (a betrayal vote skips the boss
    // fight entirely), so this always means it was won together.
    if (payload.isBoss) unlockAchievement('dungeon_boss_5');
    if (payload.isBoss && typeof claimDailyQuest === 'function') claimDailyQuest('kill_boss');
    // Fires identically on BOTH clients (host calls this directly, the
    // guest via the 'enemy-defeated' broadcast) - each player rolls their
    // OWN drop against their OWN wallet/inventory, not a shared roll. Same
    // reasoning for gold (goldRewardForKill, game.js) - each player earns
    // their own pay for the kill, not a shared pot split between them.
    if (typeof awardLootDrop === 'function' && (payload.isBoss || Math.random() < LOOT_FLOOR_CHANCE)) awardLootDrop({ floor: payload.level, boss: payload.isBoss });
    if (typeof awardRunXp === 'function') awardRunXp(payload.level, payload.isBoss ? 3 : 1);
    if (typeof adjustWallet === 'function' && typeof goldRewardForKill === 'function') {
        let goldReward = goldRewardForKill(payload.level, payload.isBoss);
        adjustWallet(goldReward, 0).then(result => { if (result) coopLog(tf('+{val} 🪙 kazandın!', { val: goldReward })); });
    }
    // Same for the between-level power pick (solo's REWARD_POOL, game.js) -
    // purely local, no networking needed: each player picks their own boost
    // for their own TILE_STATS, so there's nothing to coordinate with the
    // other player or wait on.
    coopShowRewardPick();
}

// One personal, temporary stat boost per level clear - same pool and tier
// odds solo's own reward screen uses (REWARD_POOL/rollOneReward, game.js),
// just one pick instead of three. Temporary on purpose: rebuildTileStats()
// wipes it the moment a NEW co-op run begins (coopBeginRun), so it can never
// make a fresh run's early levels trivially easy.
function coopShowRewardPick() {
    let modal = document.getElementById('coop-reward-modal');
    let container = document.getElementById('coop-reward-options');
    if (!modal || !container) return;
    container.innerHTML = '';

    for (let i = 0; i < 3; i++) {
        let reward = rollOneReward(true); // true: max HP is fixed in co-op
        let btn = rewardCard(reward, i, true); // game.js: the same card as solo
        btn.onclick = () => {
            let does = rewardEffects(reward, true).map(e => `${t(e.label)} ${e.from} → ${e.to}`).join(', ');
            applyReward(reward, true);
            coopLog(tf('Güç seçildi: {name} ({desc}) - sadece bu run için.', { name: t(reward.name), desc: does }));
            if (typeof cgAnimateModal === 'function') cgAnimateModal(modal, false); else modal.style.display = 'none';
        };
        container.appendChild(btn);
    }
    if (typeof cgAnimateModal === 'function') cgAnimateModal(modal, true); else modal.style.display = 'flex';
}

// --- SELF STATE SYNC -----------------------------------------------------------

// Broadcasts MY current hp/armor/down state so my teammate's (and, if I'm
// not the host, the host's) copy of it stays live. Called after every self
// hp/armor change - damage taken, healing, armor gained, skull recoil.
function coopSyncSelfState() {
    let wasDown = coopMyDown;
    if (coopMyHP <= 0 && !coopMyDown) {
        coopMyHP = 0;
        coopMyDown = true;
        coopLog(t('Bayıldın! Takım arkadaşın seni ayağa kaldırana kadar bekle.'));
    }
    coopChannel.send({ type: 'broadcast', event: 'hp-sync', payload: { role: coopRole, hp: coopMyHP, armor: coopMyArmor, down: coopMyDown } });
    coopUpdateUI();
    coopSaveSessionSnapshot();
}

// Applies an incoming hit to MY OWN hp/armor (enemy attack aimed at me).
// drainUlt (only ever set by a 'drain'-type minion, see COOP_MINION_TYPES)
// also steals a flat chunk of my ult charge - still applies even on a
// dodge, since dodging is about the hit itself, not whatever's siphoning
// energy alongside it.
function coopApplyIncomingDamage(amount, drainUlt) {
    if (drainUlt) {
        coopUltCharge = Math.max(0, coopUltCharge - drainUlt);
        coopLog(tf('Enerjini emdi: ult -%{val}', { val: drainUlt }));
    }

    let afterDefense = applyDefensiveTraits(amount);
    if (afterDefense === null) {
        showFloatingText("DODGE!", document.getElementById('coop-my-hp-bar'), "#2ecc71");
        coopLog(t('Saldırıyı savuşturdun!'));
        // nothing changed, but the host is waiting for this answer to end the
        // turn (coopPendingResolution): without it a guest's dodge froze the run
        coopSyncSelfState();
        return;
    }
    amount = afterDefense;

    if (coopMyArmor >= amount) coopMyArmor -= amount;
    else { coopMyHP -= (amount - coopMyArmor); coopMyArmor = 0; }

    coopPlayHitReaction('me', 'sword');
    coopCombatText('me', '-' + amount, 'dmg', false);
    coopLog(tf('Düşman sana {val} hasar verdi.', { val: amount }));
    coopSyncSelfState();
}

function coopOnEnemyAttack(payload) {
    if (coopMatchOver) return;
    // the enemy runs at whichever hero it actually hit
    if (typeof cgStageDo === 'function') cgStageDo('coop-enemy-sprite', 'playAttack', 1, payload.role === coopRole ? 'coop-my-sprite' : 'coop-ally-sprite');
    if (payload.role === coopRole) coopApplyIncomingDamage(payload.amount || 0, payload.drainUlt || 0);
    else coopLog(tf('Düşman takım arkadaşına {val} hasar verdi.', { val: payload.amount }));
}

// My teammate matched something: their fighter performs the move in the
// arena, and the enemy flinches if it was an attack. Purely visual - the
// real damage arrives through enemy-damage / enemy-hp-sync.
function coopOnAllyMove(payload) {
    if (coopMatchOver || typeof cgGetStage !== 'function' || !payload) return;
    let ally = cgGetStage('coop-ally-sprite');
    if (ally && payload.cls) ally.playClassMotion(payload.cls, payload.type, payload.power || 1);
    if (payload.type === 'sword' || payload.type === 'skull') coopPlayHitReaction('enemy', payload.type);
}

function coopOnAllyHpSync(payload) {
    coopAllyHP = payload.hp;
    coopAllyArmor = payload.armor;
    coopAllyDown = payload.down;
    coopUpdateUI();
    if (coopIsHost) coopSaveSessionSnapshot(); // only the host's snapshot is ever read back on resume

    if (coopIsHost && coopPendingResolution && payload.role !== coopRole) {
        let { moverRole } = coopPendingResolution;
        coopPendingResolution = null;
        coopFinishHostTurnResolution(moverRole);
    }
}

// --- HOST-ONLY: ENEMY BRAIN ----------------------------------------------------

function coopApplyEnemyDamage(amount, fromRole) {
    if (coopMatchOver) return;
    // Armored minions (see COOP_MINION_TYPES) start a level with a chunk of
    // armor that has to be broken through first - same absorb-then-hp order
    // every armor pool in this game uses.
    if (coopEnemyArmor >= amount) coopEnemyArmor -= amount;
    else { coopEnemyHP = Math.max(0, coopEnemyHP - (amount - coopEnemyArmor)); coopEnemyArmor = 0; }
    coopChannel.send({ type: 'broadcast', event: 'enemy-hp-sync', payload: { hp: coopEnemyHP, armor: coopEnemyArmor } });
    coopUpdateUI();
    if (coopEnemyHP <= 0) coopBeginLevelTransition(fromRole || coopRole);
    else coopSaveSessionSnapshot();
}

// A killing blow isn't countered - the player who landed it carries their
// turn straight into the next level, same as single-player always handing
// the very next turn back to the player after a win. Two hidden votes can
// gate what happens next - see "HIDDEN VOTES" below: a boss just cleared
// asks "continue or leave"; the level right before the NEXT boss asks
// "loyal or betray".
function coopBeginLevelTransition(continuingRole) {
    coopMatchOver = true; // pause all board interaction until the next level-start
    coopStopThinkingAnimation();
    if (continuingRole === coopRole) coopLogTurnSummary();

    let clearedLevel = coopLevel, clearedIsBoss = coopIsBossLevel;
    coopChannel.send({ type: 'broadcast', event: 'enemy-defeated', payload: { level: clearedLevel, isBoss: clearedIsBoss } });
    coopOnEnemyDefeated({ level: clearedLevel, isBoss: clearedIsBoss });

    let nextLevel = clearedLevel + 1;
    setTimeout(() => {
        if (clearedIsBoss) {
            // Only reachable via the loyal path - a betrayal vote skips the
            // boss fight entirely, so clearing one always means it was won
            // together. Ask whether to keep going before revealing what's next.
            coopOpenVoteAndBroadcast('exit', { level: clearedLevel, nextLevel, continuingRole });
        } else if (coopIsBoss(nextLevel)) {
            coopOpenVoteAndBroadcast('betrayal', { level: nextLevel, continuingRole });
        } else {
            let payload = coopBuildLevelPayload(nextLevel, continuingRole);
            coopChannel.send({ type: 'broadcast', event: 'level-start', payload });
            coopOnLevelStart(payload);
        }
    }, 1500);
}

// --- HIDDEN VOTES ---------------------------------------------------------------
// One generic mechanism backs both hidden votes in the game: both players
// answer without seeing the other's choice until both are in (see
// coopMaybeResolveVotes - only the host ever actually decides/broadcasts the
// outcome, same "one authoritative caller" rule used everywhere in this
// file). What a given answer MEANS is entirely up to coopApplyVoteResult's
// per-kind branch below.
function coopOpenVoteAndBroadcast(kind, context) {
    coopChannel.send({ type: 'broadcast', event: 'vote-open', payload: { kind, context } });
    coopOpenVote(kind, context);
}

const COOP_VOTE_COPY = {
    betrayal: {
        title: '🗳️ GİZLİ OY',
        desc: "Boss'a girmeden önce: yoldaşına sadık mı kalacaksın, yoksa ilk vuruşu sen yapıp anlaşmayı mı bozacaksın? Cevabın, karşı taraf cevaplayana kadar gizli kalır.",
        choiceA: 'loyal', labelA: '🤝 SADIK KAL', colorA: '#2ecc71',
        choiceB: 'betray', labelB: '🗡️ İHANET ET', colorB: '#c0392b'
    },
    exit: {
        title: '🗳️ GİZLİ OY',
        desc: 'Boss düştü! Zindanda devam mı edeceksin, yoksa burada mı bırakacaksın?  Cevabın, karşı taraf cevaplayana kadar gizli kalır.',
        choiceA: 'continue', labelA: '⚔️ DEVAM ET', colorA: '#2ecc71',
        choiceB: 'leave', labelB: '🚪 ÇIK', colorB: '#7f8c8d'
    }
};

function coopOpenVote(kind, context) {
    coopVoteKind = kind;
    coopVoteOpen = true;
    coopPendingVoteContext = context;
    coopVoteChoice = null;
    coopVotes = {};

    let copy = COOP_VOTE_COPY[kind];
    document.getElementById('hidden-vote-title').innerText = t(copy.title);
    document.getElementById('hidden-vote-desc').innerText = t(copy.desc);
    let btnA = document.getElementById('hidden-vote-btn-a');
    let btnB = document.getElementById('hidden-vote-btn-b');
    btnA.innerText = t(copy.labelA); btnA.dataset.choice = copy.choiceA; btnA.style.background = copy.colorA; btnA.style.color = '';
    btnB.innerText = t(copy.labelB); btnB.dataset.choice = copy.choiceB; btnB.style.background = copy.colorB; btnB.style.color = '#fff';
    [btnA, btnB].forEach(b => b.disabled = false);
    document.getElementById('hidden-vote-status').innerText = '';

    document.getElementById('coop-battle').style.display = 'none';
    if (typeof cgAnimateModal === 'function') cgAnimateModal(document.getElementById('hidden-vote-modal'), true);
    else document.getElementById('hidden-vote-modal').style.display = 'flex';

    coopLog(kind === 'betrayal'
        ? tf('⚠️ Lvl {level} BOSS öncesi gizli oy zamanı!', { level: context.level })
        : tf("🏁 Lvl {level} boss'u yenildi - devam/çık oyu zamanı!", { level: context.level }));
}

function coopSubmitVote(choice) {
    // Guards against more than just a genuine double-click: without
    // coopVoteOpen, a call arriving in the gap between one vote resolving
    // and the next one opening (both momentarily leave coopVoteChoice
    // falsy) would silently corrupt whichever vote opens next.
    if (!coopVoteOpen || coopVoteChoice) return;
    coopVoteChoice = choice;
    coopVotes[coopRole] = choice;
    document.getElementById('hidden-vote-status').innerText = t('Cevabın gönderildi. Takım arkadaşın bekleniyor…');
    document.querySelectorAll('#hidden-vote-modal button').forEach(b => b.disabled = true);
    coopChannel.send({ type: 'broadcast', event: 'vote-choice', payload: { role: coopRole, choice } });
    coopMaybeResolveVotes();
}

function coopOnAllyVote(payload) {
    coopVotes[payload.role] = payload.choice;
    coopMaybeResolveVotes();
}

function coopMaybeResolveVotes() {
    if (!coopIsHost) return;
    if (!coopVotes.host || !coopVotes.guest) return;
    let result = { kind: coopVoteKind, hostChoice: coopVotes.host, guestChoice: coopVotes.guest, context: coopPendingVoteContext };
    coopChannel.send({ type: 'broadcast', event: 'vote-result', payload: result });
    coopApplyVoteResult(result);
}

function coopApplyVoteResult(result) {
    if (typeof cgAnimateModal === 'function') cgAnimateModal(document.getElementById('hidden-vote-modal'), false);
    else document.getElementById('hidden-vote-modal').style.display = 'none';
    coopVoteOpen = false;
    coopVotes = {};
    if (result.kind === 'exit') coopApplyExitVoteResult(result);
    else coopApplyBetrayalResult(result);
}

// Both continue -> the dungeon proceeds exactly as it always has. Both
// leave -> the run ends cleanly, nothing lost (no run-completion currency
// exists yet to protect). A mismatch is simplified from the design doc's
// literal rule (the one wanting to leave must solo one more boss to
// actually exit) to "keep going together for now" - a true solo-splinter
// continuation would need an entirely separate single-player-style co-op
// engine, which felt like the wrong scope to bolt on here; the same
// question gets asked again at the next boss instead of leaving a
// leave-leaning player stuck forever.
function coopApplyExitVoteResult(result) {
    let { level, nextLevel, continuingRole } = result.context;
    let bothLeave = (result.hostChoice === 'leave' && result.guestChoice === 'leave');

    if (bothLeave) {
        coopMatchOver = true;
        coopLog(tf("🏁 İkiniz de zindandan çıkmayı seçtiniz. Lvl {level}'e kadar temiz bir koşu!", { level }));
        coopSetStatus(tf('ZİNDANDAN ÇIKTINIZ - Lvl {level}', { level }));
        coopMarkSessionFinished();
        return;
    }

    let bothContinue = (result.hostChoice === 'continue' && result.guestChoice === 'continue');
    coopLog(bothContinue ? t('🏁 İkiniz de devam kararı verdiniz!') : t('🏁 Biri çıkmak istedi, diğeri devam - şimdilik birlikte bir tur daha gidiyorsunuz.'));

    document.getElementById('coop-battle').style.display = 'block';
    if (coopIsHost) {
        let payload = coopBuildLevelPayload(nextLevel, continuingRole);
        coopChannel.send({ type: 'broadcast', event: 'level-start', payload });
        coopOnLevelStart(payload);
    }
}

function coopApplyBetrayalResult(result) {
    let { level, continuingRole } = result.context;
    let bothLoyal = (result.hostChoice === 'loyal' && result.guestChoice === 'loyal');
    if (bothLoyal) {
        document.getElementById('coop-battle').style.display = 'block';
        coopLog(t('İkiniz de sadık kaldınız - boss karşınızda!'));
        if (coopIsHost) {
            let payload = coopBuildLevelPayload(level, continuingRole);
            coopChannel.send({ type: 'broadcast', event: 'level-start', payload });
            coopOnLevelStart(payload);
        }
        return;
    }

    let isMutual = (result.hostChoice === 'betray' && result.guestChoice === 'betray');
    let betrayerRole = isMutual ? null : (result.hostChoice === 'betray' ? 'host' : 'guest');
    let iAmBetrayer = (betrayerRole === coopRole);
    if (iAmBetrayer || isMutual) unlockAchievement('first_betrayal');

    coopLog(isMutual ? t('💀 İKİNİZ DE İHANET ETTİNİZ! 1v1 düellosu başlıyor…')
        : (iAmBetrayer ? t('🗡️ İHANET ETTİN! İlk vuruş senin, ama Kibir Laneti seni bekliyor.')
        : t('🗡️ TAKIM ARKADAŞIN İHANET ETTİ! 1v1 düellosuna sürükleniyorsun…')));

    // Each client derives host/guest uids from its OWN coopIsHost/coopMyId/
    // coopAllyId, so this comes out identical on both machines without any
    // extra round trip.
    let hostId = coopIsHost ? coopMyId : coopAllyId;
    let guestId = coopIsHost ? coopAllyId : coopMyId;
    let firstMoverId = isMutual ? null : (betrayerRole === 'host' ? hostId : guestId);

    coopMatchOver = true;
    coopMarkSessionFinished();
    toggleModal('coop-modal');
    toggleModal('pvp-modal');
    pvpJoinBetrayalRoom(`${coopRoomCode}-B${level}`, { isBetrayer: iAmBetrayer, isMutual, firstMoverId });
}

// Called (host only) once a player's turn (theirs or the remote player's)
// has fully resolved: the enemy counter-attacks the mover, then turn/
// revival is decided. See file header for why the remote-target case has
// to wait. Never runs for a killing blow - see coopBeginLevelTransition.
function coopHostResolveTurnEnd(moverRole) {
    if (coopMatchOver) return;

    if (coopIsRoleDown(moverRole)) {
        // Downed themselves with their own move (e.g. ult recoil) - the
        // enemy has nothing left to hit, skip straight to revival/next-turn.
        coopFinishHostTurnResolution(moverRole);
        return;
    }

    // its statuses first (status.js): damage over time may finish it, a
    // stun skips its attack, weakness softens it
    const st = coopHostTickEnemyStatus(moverRole);
    if (st === 'dead') return;
    if (st === 'skip') { coopFinishHostTurnResolution(moverRole); return; }
    const weak = typeof statusMultOf === 'function' ? statusMultOf(coopEnemyStatus) : 1;
    let rollHit = () => Math.round(coopEnemyStats.sword * (1 + Math.random() * 0.6) * weak);
    // Swift minions (see COOP_MINION_TYPES) hit twice as often as they get a
    // turn - modeled as two independent rolls summed into one attack message
    // rather than two separate ones, so the remote-target wait below still
    // only ever has to happen once per turn.
    let dmg = coopMinionType === 'swift' ? rollHit() + rollHit() : rollHit();
    let drainUlt = coopMinionType === 'drain' ? COOP_DRAIN_AMOUNT : 0;

    if (moverRole === coopRole) {
        coopApplyIncomingDamage(dmg, drainUlt);
        coopChannel.send({ type: 'broadcast', event: 'enemy-attack', payload: { role: moverRole, amount: dmg, drainUlt } });
        coopFinishHostTurnResolution(moverRole);
    } else {
        coopPendingResolution = { moverRole };
        coopChannel.send({ type: 'broadcast', event: 'enemy-attack', payload: { role: moverRole, amount: dmg, drainUlt } });
        // Waits for that player's own hp-sync (see coopOnAllyHpSync) before continuing.
    }
}

function coopFinishHostTurnResolution(moverRole) {
    if (coopMatchOver) return;

    if (coopMyDown && coopAllyDown) {
        coopChannel.send({ type: 'broadcast', event: 'party-wiped', payload: {} });
        coopOnPartyWiped();
        return;
    }

    let otherRole = moverRole === 'host' ? 'guest' : 'host';
    if (coopIsRoleDown(otherRole) && !coopIsRoleDown(moverRole)) {
        coopReviveRole(otherRole);
    }

    let nextRole = !coopIsRoleDown(otherRole) ? otherRole : moverRole;
    coopChannel.send({ type: 'broadcast', event: 'turn-set', payload: { role: nextRole } });
    coopApplyTurnSet(nextRole);
}

function coopReviveRole(role) {
    let reviveHP = Math.round(COOP_MAX_HP * COOP_REVIVE_PCT);
    if (role === coopRole) {
        coopMyHP = reviveHP; coopMyArmor = 0; coopMyDown = false;
        coopLog(t('Takım arkadaşın seni ayağa kaldırdı!'));
        unlockAchievement('down_and_up');
    } else {
        coopAllyHP = reviveHP; coopAllyArmor = 0; coopAllyDown = false;
        coopLog(t('Takım arkadaşını ayağa kaldırdın!'));
    }
    coopChannel.send({ type: 'broadcast', event: 'revive', payload: { role } });
    coopUpdateUI();
}

function coopOnRevive(payload) {
    let reviveHP = Math.round(COOP_MAX_HP * COOP_REVIVE_PCT);
    if (payload.role === coopRole) {
        coopMyHP = reviveHP; coopMyArmor = 0; coopMyDown = false;
        coopLog(t('Takım arkadaşın seni ayağa kaldırdı!'));
        coopChannel.send({ type: 'broadcast', event: 'hp-sync', payload: { role: coopRole, hp: coopMyHP, armor: coopMyArmor, down: false } });
        unlockAchievement('down_and_up');
    } else {
        coopAllyHP = reviveHP; coopAllyArmor = 0; coopAllyDown = false;
        coopLog(t('Takım arkadaşını ayağa kaldırdın!'));
    }
    coopUpdateUI();
}

function coopOnTurnSet(payload) {
    if (coopMatchOver) return;
    coopApplyTurnSet(payload.role);
}

function coopApplyTurnSet(role) {
    coopMyTurn = (role === coopRole);
    if (coopMyTurn) { coopStopThinkingAnimation(); coopSetStatus(t('Senin sıran!')); coopStartSpeedTimer(); }
    else coopStartThinkingAnimation();
    coopUpdateUI();
}

function coopOnPartyWiped() {
    if (typeof resetActiveAchievements === 'function') resetActiveAchievements();
    if (typeof playSound === 'function') playSound('defeat');
    if (typeof cgCelebrate === 'function') cgCelebrate('defeat');
    coopMatchOver = true;
    coopStopThinkingAnimation();
    coopSetStatus(tf("İKİNİZ DE DÜŞTÜNÜZ - Lvl {level}'de YENİLGİ", { level: coopLevel }));
    coopLog(t('İkiniz de aynı anda düştünüz. Zindan yürüyüşü bitti.'));
    coopUpdateUI();
    coopMarkSessionFinished();
}

// --- ULTIMATE ------------------------------------------------------------------

function makeCoopCombatContext() {
    return {
        dealDamageToOpponent(amount) { coopApplyDamageToEnemy(amount); },
        dealDirectDamageToOpponent(amount) { coopApplyDamageToEnemy(amount); },
        dealDirectDamageToSelf(amount) {
            coopMyHP -= amount;
            coopMyTurnStats.selfDamage += amount;
            coopSyncSelfState();
        },
        healSelf(amount) {
            coopMyHP = Math.min(coopMyHP + amount, COOP_MAX_HP);
            coopSyncSelfState();
        },
        getSelfArmor() { return coopMyArmor; },
        // Added for UNIQUE_PASSIVES (items.js) - see game.js's copy for why.
        getSelfHP() { return coopMyHP; },
        getMaxHP() { return COOP_MAX_HP; },
        addArmor(amount) { coopMyArmor = cappedArmor(coopMyArmor, amount, COOP_MAX_HP); coopSyncSelfState(); },
        addEnergy(amount) { coopUltCharge = Math.min(coopUltCharge + amount, 100); },
        grantExtraTurn() { coopExtraTurnTriggered = true; },
        // status.js - the enemy's statuses live with the host
        applyStatusToOpponent(key, turns) {
            if (coopIsHost) coopEnemyStatusApply(key, turns);
            else coopChannel.send({ type: 'broadcast', event: 'enemy-status', payload: { key, turns } });
        },
        log(msg) { coopLog(msg); }
    };
}

function coopApplyDamageToEnemy(amount) {
    coopMyTurnStats.damage += amount;
    if (coopIsHost) coopApplyEnemyDamage(amount, coopRole);
    else coopChannel.send({ type: 'broadcast', event: 'enemy-damage', payload: { amount, from: coopRole } });
}

function coopUseUltimate() {
    if (coopMatchOver || coopProcessing || !coopMyTurn || coopUltCharge < 100 || !selectedClass) return;

    coopProcessing = true;
    if (typeof cgGetStage === 'function') {
        let stage = cgGetStage('coop-my-sprite');
        if (stage) stage.playUlt(selectedClass.name.toLowerCase());
    }
    let ultCtx = makeCoopCombatContext();
    coopUltCharge = 0; // before the effect: an ult may refill part of itself (stormcaller)
    selectedClass.ultEffect(ultCtx);

    if (typeof triggerPassiveHook === 'function') triggerPassiveHook('ultimate', ultCtx, {});

    coopUpdateUI();
    if (typeof playSound === 'function') playSound('ult');
    if (typeof claimDailyQuest === 'function') claimDailyQuest('use_ultimate');

    setTimeout(() => {
        coopProcessing = false;
        coopEndOwnTurn();
    }, 500);
}

// --- BOARD ---------------------------------------------------------------------

function coopHandleTap(tile) {
    if (coopMatchOver || coopProcessing || !coopMyTurn) return;
    if (!coopSelectedTile) {
        coopSelectedTile = tile;
        tile.classList.add('selected');
        return;
    }
    if (tile === coopSelectedTile) {
        tile.classList.remove('selected');
        coopSelectedTile = null;
        return;
    }
    let id1 = parseInt(coopSelectedTile.id.replace('coop-tile-', ''));
    let id2 = parseInt(tile.id.replace('coop-tile-', ''));
    let r1 = Math.floor(id1 / COOP_WIDTH), c1 = id1 % COOP_WIDTH;
    let r2 = Math.floor(id2 / COOP_WIDTH), c2 = id2 % COOP_WIDTH;
    let adjacent = (r1 === r2 && Math.abs(c1 - c2) === 1) || (c1 === c2 && Math.abs(r1 - r2) === 1);

    if (adjacent) {
        coopAttemptSwap(coopSelectedTile, tile);
        coopSelectedTile.classList.remove('selected');
        coopSelectedTile = null;
    } else {
        coopSelectedTile.classList.remove('selected');
        coopSelectedTile = tile;
        tile.classList.add('selected');
    }
}

function coopAttemptSwap(tile1, tile2) {
    // Lock in the speed bonus for this move before anything else happens -
    // the countdown is about how fast the decision was made.
    coopMoveTimeMultiplier = coopGetTimeMultiplier();
    coopStopSpeedTimer();
    coopProcessing = true;
    // Slide, commit, broadcast, resolve (sharedboard.js). An invalid swap
    // slides back and doesn't cost the turn - fresh speed-bonus window.
    sbTrySwap(coopBoard, tile1, tile2, () => {
        coopProcessing = false;
        coopStartSpeedTimer();
    });
}

// Mirrors game.js's soloPlayHit for co-op's three-canvas layout. 'ally'
// is used by coopOnAllyHeal below, not by coopApplyGroupEffect - a teamheal
// match only ever benefits the ally once THEIR client applies the broadcast.
// Combat number over a co-op portrait ('me' | 'ally' | 'enemy').
function coopCombatText(side, text, kind, delay) {
    if (typeof cgCombatText !== 'function') return;
    let d = delay === false ? 0 : CG_IMPACT_DELAY_MS;
    let portrait = document.getElementById(side === 'me' ? 'coop-my-sprite' : side === 'ally' ? 'coop-ally-sprite' : 'coop-enemy-sprite');
    cgCombatText(portrait, text, kind, d);
    if (side === 'me') {
        let bar = document.getElementById('coop-my-hp-bar-container');
        if (kind === 'heal') { cgBarPulse(bar, 'heal', d); cgHealSparkles(portrait, d); }
        else if (kind === 'dmg' || kind === 'crit' || kind === 'self') cgBarPulse(bar, 'hit', d);
    } else if (kind === 'heal') cgHealSparkles(portrait, d);
}

function coopPlayHit(side, tileType) {
    if (typeof cgGetStage !== 'function') return;
    let id = side === 'me' ? 'coop-my-sprite' : side === 'ally' ? 'coop-ally-sprite' : 'coop-enemy-sprite';
    let stage = cgGetStage(id);
    if (stage) stage.playHit(tileType, typeof CG_IMPACT_DELAY_MS !== 'undefined' ? CG_IMPACT_DELAY_MS : 0);
}

// Sword/skull actually damage the shared enemy - see game.js's
// soloPlayHitReaction for why this needs its own (knockback) method rather
// than reusing coopPlayHit's gentle self-buff shake.
function coopPlayHitReaction(side, tileType) {
    if (typeof cgGetStage !== 'function') return;
    let id = side === 'me' ? 'coop-my-sprite' : side === 'ally' ? 'coop-ally-sprite' : 'coop-enemy-sprite';
    let stage = cgGetStage(id);
    if (stage) stage.playHitReaction(tileType, typeof CG_IMPACT_DELAY_MS !== 'undefined' ? CG_IMPACT_DELAY_MS : 0);
}

// --- CO-OP BOARD (sharedboard.js's engine) ---
// Only the current mover's client runs this; every step is broadcast so the
// teammate paints the same board. The host deals each level's board.
const coopBoard = {
    tiles: coopTiles, width: COOP_WIDTH, pool: COOP_TILE_TYPES,
    gridEl: () => document.getElementById('coop-grid'),
    clearDelayMs: 520,
    initialDelayMs: 0,
    channel: () => coopChannel,
    cascadeDepth: 0,
    isLive: () => !coopMatchOver,
    applyGroup: (group, shape, isInitial) => coopApplyGroupEffect(group, shape, isInitial),
    onChainEnd: () => { coopLogTurnSummary(); coopProcessing = false; coopEndOwnTurn(); },
    onNoMatch: () => { coopProcessing = false; },
    onReshuffle: () => coopLog(t('Hiç hamle kalmamıştı, tahta karıştırıldı!')),
    setBusy: (busy) => { coopProcessing = busy; }
};

// Co-op's game effects for one matched group (the engine has already
// popped the tiles). The speed bonus scales the tile EFFECT the same way
// single-player does (game.js's soloApplyGroup) - ultBonus stays a flat add.
function coopApplyGroupEffect(group, shape, isInitial) {
    if (isInitial) return;
    if (coopMatchOver) return;
    let count = group.indices.length;
    let { extraTurn, ultBonus } = shape;
    let multiplier = shape.multiplier * coopMoveTimeMultiplier;
    if (typeof playSound === 'function') playSound(count >= 4 ? 'match_big' : 'match');
    // G3 - shot from the matched tiles to the enemy (attack), my teammate
    // (teamheal) or me (everything else).
    if (typeof cgProjectile === 'function') {
        let targetId = group.type === 'teamheal' ? 'coop-ally-sprite' : 'coop-my-sprite';
        cgProjectile(coopTiles[group.indices[Math.floor(count / 2)]], document.getElementById(targetId), group.type);
    }

    if (extraTurn) coopExtraTurnTriggered = true;
    if (ultBonus > 0) {
        coopUltCharge = Math.min(coopUltCharge + ultBonus, 100);
        coopMyTurnStats.ultGain += ultBonus;
    }

    // Legendary item passives (items.js UNIQUE_PASSIVES) act on the
    // CASTER's own state only (own HP, own damage dealt) - never a
    // teammate's or the enemy's - so this one context serves every branch.
    let passiveCtx = (typeof triggerPassiveHook === 'function') ? makeCoopCombatContext() : null;

    if (selectedClass && typeof cgGetStage === 'function') {
        let stage = cgGetStage('coop-my-sprite');
        if (stage) stage.playClassMotion(selectedClass.name.toLowerCase(), group.type, shape.multiplier, coopBoard.cascadeDepth);
        // cosmetic only: lets my teammate see my move on their screen too
        if (coopChannel) coopChannel.send({ type: 'broadcast', event: 'ally-move', payload: { cls: selectedClass.name.toLowerCase(), type: group.type, power: shape.multiplier } });
    }

    if (group.type === 'sword' || group.type === 'skull') {
        let base = group.type === 'sword' ? TILE_STATS.sword : TILE_STATS.skull_dmg;
        let amount = Math.floor(base * multiplier);

        if (group.type === 'skull') {
            let recoil = Math.floor(TILE_STATS.skull_self_dmg * multiplier);
            if (passiveCtx) {
                let payload = { dmgToOpponent: amount, recoil };
                triggerPassiveHook('skull', passiveCtx, payload);
                amount = payload.dmgToOpponent;
                recoil = payload.recoil;
            }
            coopApplyDamageToEnemy(amount);
            coopPlayHitReaction('enemy', 'skull');
            coopCombatText('enemy', '-' + amount, 'crit');
            if (recoil > 0) coopCombatText('me', '-' + recoil, 'self');
            if (coopMyArmor >= recoil) coopMyArmor -= recoil; else { coopMyHP -= (recoil - coopMyArmor); coopMyArmor = 0; }
            coopMyTurnStats.selfDamage += recoil;
            coopSyncSelfState();
        } else {
            coopApplyDamageToEnemy(amount);
            coopPlayHitReaction('enemy', 'sword');
            coopCombatText('enemy', '-' + amount, 'dmg');
            if (passiveCtx) triggerPassiveHook('sword', passiveCtx, { amount });
        }
    } else if (group.type === 'heart') {
        let heal = Math.floor(TILE_STATS.heart * multiplier);
        coopMyHP = Math.min(coopMyHP + heal, COOP_MAX_HP);
        coopMyTurnStats.heal += heal;
        coopPlayHit('me', 'heart');
        coopCombatText('me', '+' + heal, 'heal');
        if (passiveCtx) triggerPassiveHook('heart', passiveCtx, { amount: heal });
        coopSyncSelfState();
    } else if (group.type === 'shield') {
        let gain = cappedArmor(coopMyArmor, Math.floor(TILE_STATS.shield * multiplier), COOP_MAX_HP) - coopMyArmor;
        coopMyArmor += gain;
        coopMyTurnStats.armor += gain;
        coopPlayHit('me', 'shield');
        coopCombatText('me', '+' + gain, 'armor');
        if (passiveCtx) triggerPassiveHook('shield', passiveCtx, { amount: gain });
        coopSyncSelfState();
    } else if (group.type === 'energy') {
        let gain = Math.floor(Math.min(TILE_STATS.energy, BALANCE.energyCap) * multiplier);
        coopUltCharge = Math.min(coopUltCharge + gain, 100);
        coopMyTurnStats.ultGain += gain;
        coopPlayHit('me', 'energy');
        coopCombatText('me', '+' + gain + '%', 'energy');
        if (passiveCtx) triggerPassiveHook('energy', passiveCtx, { amount: gain });
    } else if (group.type === 'teamheal') {
        // Heals the ALLY, not me - only ever appears on a co-op board
        // (COOP_TILE_TYPES). I'm authoritative for MY OWN hp, not theirs, so
        // this is a request they apply to themselves, same pattern
        // enemy-attack already uses for "here's what happens to you."
        let heal = Math.floor(TILE_STATS.teamHeal * multiplier);
        let allyRole = coopRole === 'host' ? 'guest' : 'host';
        coopChannel.send({ type: 'broadcast', event: 'ally-heal', payload: { targetRole: allyRole, amount: heal } });
        coopMyTurnStats.teamHeal += heal;
        coopCombatText('ally', '+' + heal, 'heal');
        coopLog(tf('Takım arkadaşını {val} can iyileştirdin.', { val: heal }));
    }

    coopUpdateUI();
}

function coopOnAllyHeal(payload) {
    if (payload.targetRole !== coopRole) return; // only the target applies this
    coopMyHP = Math.min(coopMyHP + payload.amount, COOP_MAX_HP);
    coopPlayHit('me', 'heart'); // this is MY OWN client - I'm the one being healed here
    coopLog(tf('Takım arkadaşın seni {val} can iyileştirdi!', { val: payload.amount }));
    coopSyncSelfState();
}

function coopLogTurnSummary() {
    let parts = [];
    if (coopMyTurnStats.damage > 0) parts.push(tf('düşmana {val} hasar verdin', { val: coopMyTurnStats.damage }));
    if (coopMyTurnStats.heal > 0) parts.push(tf('{val} can iyileştin', { val: coopMyTurnStats.heal }));
    if (coopMyTurnStats.armor > 0) parts.push(tf('{val} zırh kazandın', { val: coopMyTurnStats.armor }));
    if (coopMyTurnStats.ultGain > 0) parts.push(tf('ult +%{val}', { val: coopMyTurnStats.ultGain }));
    if (coopMyTurnStats.selfDamage > 0) parts.push(tf('kendine {val} hasar verdin', { val: coopMyTurnStats.selfDamage }));
    if (coopMyTurnStats.teamHeal > 0) parts.push(tf('takım arkadaşını {val} can iyileştirdin', { val: coopMyTurnStats.teamHeal }));
    coopLog(parts.length > 0 ? tf('Hamlen: {parts}.', { parts: parts.join(', ') }) : t('Hamlen bir etki yaratmadı.'));
    coopMyTurnStats = { damage: 0, heal: 0, armor: 0, selfDamage: 0, ultGain: 0, teamHeal: 0 };
}

// Common "my move is fully done" tail, reached both from a normal cascade
// settling and from finishing an ultimate. A no-op if the move that just
// finished was a killing blow - coopBeginLevelTransition already owns what
// happens next in that case (coopMatchOver guards it out below).
function coopEndOwnTurn() {
    if (coopMatchOver) return;

    // knocked out by my own move (skull recoil): no extra turn, or the turn
    // stays with someone who was just told to wait for their teammate
    if (coopMyDown) coopExtraTurnTriggered = false;
    if (coopExtraTurnTriggered) {
        coopExtraTurnTriggered = false;
        coopLog(t('>> Ekstra tur!'));
        coopUpdateUI();
        coopStartSpeedTimer(); // fresh speed-bonus window for the extra turn
        return;
    }

    coopMyTurn = false;
    coopStartThinkingAnimation();
    coopUpdateUI();

    if (coopIsHost) coopHostResolveTurnEnd(coopRole);
    else coopChannel.send({ type: 'broadcast', event: 'turn-done', payload: { role: coopRole } });
}

// --- UI --------------------------------------------------------------------------

function coopUpdateUI() {
    let hpPct = Math.max(0, (coopMyHP / COOP_MAX_HP) * 100);
    let hpText = document.getElementById('coop-my-hp-text');
    // Faz 7 (graphics roadmap, 2nd wave) - ghost-trail + low-HP pulse, same
    // helpers game.js's updateUI uses (see graphics.js).
    if (typeof cgSetBarWithGhost === 'function') cgSetBarWithGhost('coop-my-hp-bar', hpPct);
    else { let hpBar = document.getElementById('coop-my-hp-bar'); if (hpBar) hpBar.style.width = hpPct + '%'; }
    if (typeof cgSetLowHpWarning === 'function') cgSetLowHpWarning(document.getElementById('coop-my-hp-bar-container'), hpPct > 0 && hpPct < 25 && !coopMyDown);
    if (hpText) hpText.innerText = coopMyDown
        ? 'BAYILDIN'
        : `${Math.max(0, Math.floor(coopMyHP))}/${COOP_MAX_HP}` + (coopMyArmor > 0 ? ` [+${coopMyArmor}]` : '');

    // Ally hp is intentionally never shown as a number or an exact bar fill
    // (see file header) - but coopAllyHP is already the real, synced value
    // (coopOnAllyHpSync), so a 5-step condition read (sbHealthTier,
    // sharedboard.js) is free: reviving stays an instinct call, just informed
    // by "how badly hurt are they" instead of only "are they down or not".
    let allyBar = document.getElementById('coop-ally-hp-bar');
    let allyText = document.getElementById('coop-ally-hp-text');
    let allyTier = sbHealthTier(coopAllyDown ? 0 : Math.max(0, (coopAllyHP / COOP_MAX_HP) * 100));
    if (allyBar) { allyBar.style.width = allyTier.barPct + '%'; allyBar.style.backgroundColor = allyTier.color; }
    if (allyText) allyText.innerText = coopAllyDown ? t('BAYILDI - KURTAR!') : t(allyTier.text);

    let enemyPct = coopEnemyMaxHP > 0 ? Math.max(0, (coopEnemyHP / coopEnemyMaxHP) * 100) : 0;
    let enemyText = document.getElementById('coop-boss-hp-text');
    if (typeof cgSetBarWithGhost === 'function') cgSetBarWithGhost('coop-boss-hp-bar', enemyPct);
    else { let enemyBar = document.getElementById('coop-boss-hp-bar'); if (enemyBar) enemyBar.style.width = enemyPct + '%'; }
    if (enemyText) enemyText.innerText = `${Math.max(0, Math.floor(coopEnemyHP))}/${coopEnemyMaxHP}` + (coopEnemyArmor > 0 ? ` [+${coopEnemyArmor}]` : '');

    let levelLabel = document.getElementById('coop-level-label');
    if (levelLabel) levelLabel.innerText = coopIsBossLevel
        ? `Lvl ${coopLevel} 👹 BOSS`
        : `Lvl ${coopLevel} ${COOP_MINION_ICON[coopMinionType] || ''}`;

    let ultBar = document.getElementById('coop-ult-bar');
    let ultText = document.getElementById('coop-ult-text');
    if (ultBar) ultBar.style.width = coopUltCharge + '%';
    if (ultText) ultText.innerText = `${Math.floor(coopUltCharge)}%`;
    if (typeof cgSetUltReady === 'function') cgSetUltReady(document.getElementById('coop-ult-bar-container'), coopUltCharge >= 100);

    let ultBtn = document.getElementById('coop-ult-btn');
    if (ultBtn) {
        ultBtn.disabled = coopUltCharge < 100 || !coopMyTurn || coopMatchOver || coopProcessing || !selectedClass || coopMyDown;
        document.getElementById('coop-ult-btn-label').innerText = selectedClass ? selectedClass.ultName : t('ULT (sınıf seçilmedi)');
        if (typeof cgStageDo === 'function') cgStageDo('coop-my-sprite', 'setUltReady', coopUltCharge >= 100);
    }

    let grid = document.getElementById('coop-grid');
    if (grid) grid.classList.toggle('locked', !coopMyTurn || coopMatchOver || coopMyDown);
}
