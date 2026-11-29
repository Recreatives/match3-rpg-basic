// --- PVP (real-time 1v1) ---
// Started as a prototype validating the hardest technical piece of the
// betrayal system - two real browsers seeing each other's moves live -
// before the betrayal vote, Kibir Laneti, and currency stakes got layered on
// top (see the "İhanet Protokolü" design doc). Those are all here now, gated
// behind pvpBetrayalMode (see "BETRAYAL MODE" below) - manually joining a
// room via the normal PvP screen leaves that null and behaves exactly as
// before. It has
// its own state and its own board, entirely separate from game.js's single-
// player globals (isPlayerTurn, currentState, etc.) - the two modes never
// touch the same variables, so nothing here can destabilize single-player.
//
// Match detection, the multiplier/extra-turn/ult-charge rules per match
// size, class passives, and ultimates are all the SAME code single-player
// uses (findMatchGroups, getMatchShapeInfo, applyDefensiveTraits, the
// CLASSES definitions) - only reached through a "combat context"
// (makePvpCombatContext) instead of game.js's single-player one, so an
// ultimate doesn't need to know whether it's fighting an AI or a real
// networked opponent. Keeping one copy of these rules is the whole point:
// two independently-maintained copies already found a way to disagree once
// (the turn-deadlock bug from the first real test).
//
// Networking model: each client is authoritative for its OWN hp/armor.
// "I matched sword tiles, here's how much damage that is" gets broadcast to
// the opponent; the RECEIVING client applies that amount to its own local
// hp/armor (using its own armor-absorption math and its own class's dodge/
// vulnerability) and reports back if it died.
//
// The BOARD, unlike hp, is a single shared thing both players look at (see
// sharedboard.js) - not two independently-randomized copies. Since only one
// player can ever act at a time, only the active mover's client ever runs
// match-detection or touches randomness; every visual step of their turn
// gets broadcast as a full tile snapshot and the opponent's client just
// paints it. Board-creation authority is a one-time question per match -
// whoever moves first (pvpMyTurn at pvpStartMatch) randomizes and resolves
// the very first board; the other side just waits for that broadcast.
//
// Turn order: whoever's presence timestamp is earliest goes first - UNLESS
// coop.js started this match as a betrayal duel, in which case it forces the
// betrayer to move first (pvpForcedFirstMoverId) instead. See "BETRAYAL MODE"
// below for that and the rest of what coop.js's hidden vote can trigger.

const PVP_WIDTH = 8;
const PVP_MAX_HP = 100;

let pvpStatusMe = {}, pvpStatusOpp = {}; // status effects (status.js), see pvpStatusRender
let pvpChannel = null;
let pvpRoomCode = null;
let pvpMyId = null;
let pvpOpponentId = null;
let pvpOpponentClassName = null; // lowercase class key read off their presence payload - see pvpCheckPresence
let pvpTiles = [];
let pvpStarted = false;
let pvpMyTurn = false;
let pvpProcessing = false;
let pvpSelectedTile = null;
let pvpMyHP = PVP_MAX_HP;
let pvpMyArmor = 0;
let pvpMatchOver = false;
let pvpThinkingInterval = null;
let pvpUltCharge = 0;
let pvpExtraTurnTriggered = false;
// Last condition tier (see sbHealthTier, sharedboard.js) broadcast to the
// opponent - dedups pvpUpdateUI()'s status-update send so it only actually
// goes out when the tier itself changes, not on every UI refresh (ult
// charge ticking up, etc. call pvpUpdateUI() far more often than pvpMyHP
// actually changes).
let pvpLastBroadcastTier = null;

// --- SPEED BONUS (TIME MULTIPLIER) ---
// Same mechanic single-player uses (game.js's SPEED_BONUS_WINDOW_MS/
// SPEED_BONUS_MAX_MULT, reused here rather than redeclared) - the faster you
// swap after regaining control, the bigger the multiplier on that move (and
// any chain it causes). Only ever runs while it's MY turn; letting the
// window expire never costs the turn, the bonus just decays to a neutral x1.
let pvpTurnStartTime = null;
let pvpMoveTimeMultiplier = 1;
let pvpSpeedBonusInterval = null;

function pvpGetTimeMultiplier() {
    if (!pvpTurnStartTime) return 1;
    let elapsed = Date.now() - pvpTurnStartTime;
    let ratio = Math.max(0, 1 - elapsed / SPEED_BONUS_WINDOW_MS);
    return 1 + ratio * (SPEED_BONUS_MAX_MULT - 1);
}

function pvpUpdateSpeedBonusUI() {
    let el = document.getElementById('pvp-speed-bonus');
    if (!el) return;
    let mult = pvpGetTimeMultiplier();
    if (pvpTurnStartTime && pvpMyTurn && !pvpProcessing && !pvpMatchOver) sbMaybeShowHint(pvpBoard, Date.now() - pvpTurnStartTime);
    if (!pvpTurnStartTime || mult <= 1.02) { el.style.display = 'none'; return; }
    el.style.display = 'block';
    el.innerText = `⚡x${mult.toFixed(1)}`;
    if (typeof cgSetSpeedBonusProgress === 'function') cgSetSpeedBonusProgress('pvp-speed-bonus', (mult - 1) / (SPEED_BONUS_MAX_MULT - 1));
}

function pvpStartSpeedTimer() {
    if (!pvpMyTurn || pvpMatchOver) return;
    pvpTurnStartTime = Date.now();
    clearInterval(pvpSpeedBonusInterval);
    pvpSpeedBonusInterval = setInterval(pvpUpdateSpeedBonusUI, 100);
    pvpUpdateSpeedBonusUI();
}

function pvpStopSpeedTimer() {
    if (typeof sbClearHint === 'function') sbClearHint(pvpBoard);
    clearInterval(pvpSpeedBonusInterval);
    pvpSpeedBonusInterval = null;
    pvpTurnStartTime = null;
    let el = document.getElementById('pvp-speed-bonus');
    if (el) el.style.display = 'none';
}

// --- BETRAYAL MODE ------------------------------------------------------------
// Set only when coop.js routes a betrayal-vote outcome into a PvP duel
// (pvpJoinBetrayalRoom) - null for every ordinary PvP match, which keeps
// all of this completely inert for manual testing.
//   isBetrayer: am I the one who chose ihanet (only meaningful when !isMutual)
//   isMutual:   both players chose ihanet - fair fight, no curse, higher stakes
let pvpBetrayalMode = null;
let pvpForcedFirstMoverId = null; // betrayer's uid, one-sided betrayal only
let pvpCurseTurnCount = 0; // counts MY OWN turns; Kibir Laneti bites from turn 2
let pvpBetrayalResolved = false; // guards the currency RPC against double-firing

// Effects accumulate here across a whole turn (including any cascade) and
// get flushed as ONE log line when the turn actually ends, instead of one
// line per individual match - with a big cascade the old per-match logging
// scrolled by too fast to read.
let pvpMyTurnStats = { damage: 0, heal: 0, armor: 0, selfDamage: 0, ultGain: 0 };
let pvpIncomingStats = { damage: 0 };

function pvpLog(msg) {
    let el = document.getElementById('pvp-log');
    if (!el) return;
    let div = document.createElement('div');
    div.innerText = msg;
    el.prepend(div);
}

function pvpSetStatus(text) {
    let el1 = document.getElementById('pvp-status');
    let el2 = document.getElementById('pvp-status-battle');
    if (el1) el1.innerText = text;
    if (el2) el2.innerText = text;
}

// A static "Rakibin sırası…" gave no sense that a real person was on the
// other end - this keeps the status line visibly alive while waiting.
function pvpStartThinkingAnimation() {
    let dots = 0;
    clearInterval(pvpThinkingInterval);
    pvpThinkingInterval = setInterval(() => {
        dots = (dots + 1) % 4;
        pvpSetStatus(t('Rakip oynuyor') + '.'.repeat(dots));
    }, 400);
}

function pvpStopThinkingAnimation() {
    clearInterval(pvpThinkingInterval);
    pvpThinkingInterval = null;
}

// --- ROOM JOINING -----------------------------------------------------------

async function pvpJoinRoom() {
    if (!selectedClass) { pvpSetStatus(t('Önce ana menüden bir sınıf seç.')); return; }
    let input = document.getElementById('pvp-room-input');
    let code = input ? input.value.trim().toUpperCase() : '';
    if (!code) { pvpSetStatus(t('Önce bir oda kodu yaz.')); return; }

    pvpBetrayalMode = null;
    pvpForcedFirstMoverId = null;
    await pvpConnectChannel(code);
    pvpSetStatus(tf('Oda "{code}" - rakip bekleniyor…', { code: pvpRoomCode }));
}

// --- QUICK MATCH (matchmaking queue) -----------------------------------------
// Polls find_pvp_match (supabase/schema.sql) every 2s instead of requiring
// two players to coordinate a room code out of band. Once matched, both
// clients independently receive the SAME generated code and each just calls
// the existing pvpJoinRoom() flow with it - matchmaking only replaces how the
// code is agreed on, not the connection itself.
let pvpMatchmakingPoll = null;

async function pvpStartQuickMatch() {
    if (!selectedClass) { pvpSetStatus(t('Önce ana menüden bir sınıf seç.')); return; }
    if (pvpMatchmakingPoll) return;

    document.getElementById('pvp-quickmatch-btn').disabled = true;
    document.getElementById('pvp-cancel-quickmatch-btn').style.display = 'block';
    pvpSetStatus(t('Rakip aranıyor…'));

    const poll = async () => {
        const { data, error } = await sb.rpc('find_pvp_match');
        if (error) {
            console.error('find_pvp_match failed:', error.message);
            pvpCancelQuickMatch();
            pvpSetStatus(t('Eşleştirme başarısız oldu, tekrar dene.'));
            return;
        }
        if (data) {
            pvpStopQuickMatchPolling();
            document.getElementById('pvp-cancel-quickmatch-btn').style.display = 'none';
            let input = document.getElementById('pvp-room-input');
            if (input) input.value = data;
            pvpBetrayalMode = null;
            pvpForcedFirstMoverId = null;
            await pvpConnectChannel(data);
            pvpSetStatus(tf('Eşleşme bulundu! Oda "{code}" - rakip bekleniyor…', { code: pvpRoomCode }));
        }
    };

    pvpMatchmakingPoll = setInterval(poll, 2000);
    poll();
}

function pvpStopQuickMatchPolling() {
    if (pvpMatchmakingPoll) { clearInterval(pvpMatchmakingPoll); pvpMatchmakingPoll = null; }
    let btn = document.getElementById('pvp-quickmatch-btn');
    if (btn) btn.disabled = false;
}

function pvpCancelQuickMatch() {
    pvpStopQuickMatchPolling();
    document.getElementById('pvp-cancel-quickmatch-btn').style.display = 'none';
    sb.rpc('leave_pvp_queue').then(() => {}, () => {});
    pvpSetStatus('');
}

// --- SPECTATOR MODE -----------------------------------------------------------
// Joins the SAME realtime channel a live match already broadcasts on
// (board-sync from sbBroadcastStep, status-update from pvpUpdateUI) instead
// of needing any new backend at all - Realtime broadcasts go to every
// subscriber of a channel, not just the two players who started it. A
// spectator never calls .track() on the channel, so it never appears in
// presenceState() - completely invisible to pvpCheckPresence, which is the
// only thing that would otherwise get confused by a third participant.
// Both sides' health tiers are told apart by the `from` field added to
// status-update above; "OYUNCU 1"/"OYUNCU 2" is just whichever id's tier
// arrived first, not a real ordering, since a spectator has no presence-
// based way to know who joined the match first without tracking itself.
let pvpSpectateChannel = null;
let pvpSpectateTiles = [];
let pvpSpectateStatus = {};

async function pvpWatchRoom() {
    let input = document.getElementById('pvp-room-input');
    let code = input ? input.value.trim().toUpperCase() : '';
    if (!code) { pvpSetStatus(t('Önce bir oda kodu yaz.')); return; }

    if (pvpSpectateChannel) await pvpSpectateChannel.unsubscribe();
    pvpSpectateStatus = {};

    document.getElementById('pvp-setup').style.display = 'none';
    document.getElementById('pvp-spectate-view').style.display = 'block';
    sbCreateBoardDOM('pvp-spectate-grid', 'pvp-spectate-tile-', pvpSpectateTiles, () => {});

    pvpSpectateChannel = sb.channel(`pvp-room-${code}`, { config: { broadcast: { self: false } } });
    pvpSpectateChannel.on('broadcast', { event: 'board-sync' }, ({ payload }) => sbApplySnapshot(pvpSpectateTiles, payload));
    pvpSpectateChannel.on('broadcast', { event: 'status-update' }, ({ payload }) => {
        pvpSpectateStatus[payload.from] = payload;
        pvpRenderSpectateStatus();
    });
    pvpSpectateChannel.subscribe();
    pvpRenderSpectateStatus();
}

function pvpRenderSpectateStatus() {
    let container = document.getElementById('pvp-spectate-status');
    if (!container) return;
    let ids = Object.keys(pvpSpectateStatus);
    if (ids.length === 0) {
        container.innerHTML = '<p style="color:var(--text-faint); font-size:0.8rem; text-align:center;">' + t('Maç bekleniyor…') + '</p>';
        return;
    }
    container.innerHTML = ids.map((id, i) => {
        let tier = pvpSpectateStatus[id];
        return `<div class="stat-box" style="width:100%; margin-bottom:10px;">
            <div>${tf('OYUNCU {n}', { n: i + 1 })}</div>
            <div class="bar-container"><div class="bar" style="background-color:${tier.color}; width:${tier.barPct}%;"></div></div>
            <span class="hp-text">${t(tier.text)}</span>
        </div>`;
    }).join('');
}

function pvpStopWatching() {
    if (pvpSpectateChannel) { pvpSpectateChannel.unsubscribe(); pvpSpectateChannel = null; }
    pvpSpectateStatus = {};
    let view = document.getElementById('pvp-spectate-view');
    let setup = document.getElementById('pvp-setup');
    if (view) view.style.display = 'none';
    if (setup) setup.style.display = 'block';
}

// Entry point coop.js calls once its hidden betrayal vote resolves to
// anything other than both-loyal - skips the manual room-code screen
// entirely since both players already know the room (derived from the
// co-op room they're already in) and each other's identity.
async function pvpJoinBetrayalRoom(code, opts) {
    pvpBetrayalMode = { isBetrayer: !!opts.isBetrayer, isMutual: !!opts.isMutual };
    pvpForcedFirstMoverId = opts.firstMoverId || null;
    await pvpConnectChannel(code);
    pvpSetStatus(pvpBetrayalMode.isMutual ? t('İhanet düellosu hazırlanıyor…') : (pvpBetrayalMode.isBetrayer ? t('İlk vuruş senin - düello hazırlanıyor…') : t('İhanete uğradın - düello hazırlanıyor…')));
}

// Rejoining a different room code in the same tab without reloading the
// page used to leave every flag below at whatever a PREVIOUS match had set
// it to (pvpMatchOver stuck true silently blocked all interaction, a stale
// pvpBetrayalMode/pvpForcedFirstMoverId could leak into what should be a
// plain manual test match, etc.) - this is the fix.
function pvpResetSessionState() {
    pvpStarted = false;
    pvpMyTurn = false;
    pvpProcessing = false;
    pvpSelectedTile = null;
    pvpMyHP = PVP_MAX_HP;
    pvpMyArmor = 0;
    pvpMatchOver = false;
    pvpStopThinkingAnimation();
    pvpStopSpeedTimer();
    pvpMoveTimeMultiplier = 1;
    pvpUltCharge = 0;
    pvpExtraTurnTriggered = false;
    pvpBoard.cascadeDepth = 0; // see startLevel's cascadeDepth reset (game.js)
    pvpMyTurnStats = { damage: 0, heal: 0, armor: 0, selfDamage: 0, ultGain: 0 };
    pvpIncomingStats = { damage: 0 };
    pvpOpponentId = null;
    pvpCurseTurnCount = 0;
    pvpBetrayalResolved = false;
    pvpStatusMe = {}; pvpStatusOpp = {};
    pvpStatusRender();
}

// --- status effects (status.js) ---------------------------------------------------
// Each client keeps ITS OWN statuses - it owns its HP, so it is the one
// that ticks them. An ult sends 'status-apply' to the victim; whenever my
// statuses change I broadcast them ('status-sync') so the opponent can
// draw my badges, and their copy of mine is display-only.
function pvpStatusRender() {
    if (typeof statusBadges !== 'function') return;
    statusBadges(statusHudOf('pvp-my-hp-bar-container'), 'pvp-my-status-badges', pvpStatusMe);
    statusBadges(statusHudOf('pvp-opp-status-bar'), 'pvp-opp-status-badges', pvpStatusOpp);
}
function pvpStatusSync() {
    if (pvpChannel) pvpChannel.send({ type: 'broadcast', event: 'status-sync', payload: { map: pvpStatusMe } });
    pvpStatusRender();
}
function pvpReceiveStatusApply(payload) {
    if (pvpMatchOver || typeof statusAdd !== 'function' || !statusAdd(pvpStatusMe, payload.key, payload.turns)) return;
    pvpLog(statusLogText(false, payload.key, payload.turns));
    statusFx('pvp-my-sprite', payload.key);
    pvpStatusSync();
}
function pvpReceiveStatusSync(payload) {
    pvpStatusOpp = (payload && payload.map) || {};
    pvpStatusRender();
}
// my outgoing damage, weakened or not
function pvpOutgoing(amount) {
    return typeof statusMultOf === 'function' ? Math.floor(amount * statusMultOf(pvpStatusMe)) : amount;
}
// The start of my turn: my statuses tick. Returns true when a stun ate it
// (the turn has already been handed back) or the damage beat me.
function pvpTickMyStatus() {
    if (typeof statusTickMap !== 'function' || !Object.keys(pvpStatusMe).length) return false;
    const r = statusTickMap(pvpStatusMe, PVP_MAX_HP);
    r.keys.forEach(k => statusFx('pvp-my-sprite', k));
    if (r.dmg) {
        pvpMyHP -= r.dmg; // through armor, like every damage over time
        pvpLog(tf('Durum etkileri: -{n} can', { n: r.dmg }));
        pvpCombatText('me', '-' + r.dmg, 'self', false);
    }
    pvpStatusSync();
    pvpUpdateUI();
    if (pvpMyHP <= 0 && !pvpMatchOver) {
        pvpMatchOver = true;
        pvpStopThinkingAnimation();
        pvpChannel.send({ type: 'broadcast', event: 'defeated', payload: {} });
        pvpSetStatus(t('KAYBETTİN'));
        pvpOnDefeat();
        pvpUpdateUI();
        return true;
    }
    if (r.skip) {
        pvpLog(t('💫 Sersemledin, bu turu kaçırdın!'));
        pvpMyTurn = false;
        pvpStartThinkingAnimation();
        pvpChannel.send({ type: 'broadcast', event: 'turn-end', payload: {} });
        pvpUpdateUI();
        return true;
    }
    return false;
}

async function pvpConnectChannel(code) {
    const { data: { user } } = await sb.auth.getUser();
    if (!user) { pvpSetStatus(t('Giriş yapılamadı, sayfayı yenile.')); return; }
    pvpMyId = user.id;
    pvpRoomCode = code;
    pvpResetSessionState();

    if (pvpChannel) await pvpChannel.unsubscribe();

    pvpChannel = sb.channel(`pvp-room-${pvpRoomCode}`, {
        config: { presence: { key: pvpMyId }, broadcast: { self: false } }
    });

    pvpChannel.on('broadcast', { event: 'attack' }, ({ payload }) => pvpReceiveAttack(payload));
    pvpChannel.on('broadcast', { event: 'defeated' }, () => pvpOnOpponentDefeated());
    pvpChannel.on('broadcast', { event: 'turn-end' }, () => pvpReceiveTurnEnd());
    pvpChannel.on('broadcast', { event: 'status-apply' }, ({ payload }) => pvpReceiveStatusApply(payload));
    pvpChannel.on('broadcast', { event: 'status-sync' }, ({ payload }) => pvpReceiveStatusSync(payload));
    pvpChannel.on('broadcast', { event: 'status-update' }, ({ payload }) => pvpApplyOpponentStatus(payload));
    // The winner's resolve_betrayal already moved the row server-side - this
    // is purely so the LOSER's own log can name what was taken instead of
    // just noticing a smaller inventory next time they open it.
    pvpChannel.on('broadcast', { event: 'betrayal-item-stolen' }, ({ payload }) => {
        if (typeof fetchOwnedItems === 'function') fetchOwnedItems();
        if (payload.item && typeof itemDisplayInfo === 'function') {
            let info = itemDisplayInfo(payload.item);
            pvpLog(tf('Rakibin kuşandığın bir eşyanı da aldı: {name}', { name: `${info.emoji} ${info.name}` }));
        }
    });
    // One shared board now (sharedboard.js) - this only ever fires on the
    // PASSIVE side, since broadcast self:false means the active mover never
    // gets its own step back.
    pvpChannel.on('broadcast', { event: 'board-sync' }, ({ payload }) => sbApplySnapshot(pvpTiles, payload));
    pvpChannel.on('presence', { event: 'sync' }, () => pvpCheckPresence());

    await new Promise(resolve => {
        pvpChannel.subscribe(async (status) => {
            if (status === 'SUBSCRIBED') {
                // className rides along on presence (not a dedicated broadcast) -
                // it's exactly the kind of small, persistent-for-the-session fact
                // presence already exists for, and it means pvpCheckPresence can
                // read the opponent's class off the same state it already uses to
                // find them, rather than adding a second handshake.
                await pvpChannel.track({ joined_at: Date.now(), className: selectedClass ? selectedClass.name.toLowerCase() : null, avatar: typeof myAvatarPayload === 'function' ? myAvatarPayload() : null });
                resolve();
            }
        });
    });
}

function pvpCheckPresence() {
    if (pvpStarted) return;
    const state = pvpChannel.presenceState();
    const keys = Object.keys(state);
    if (keys.length < 2) return;

    let entries = keys.map(k => ({ key: k, joinedAt: state[k][0].joined_at }));
    entries.sort((a, b) => a.joinedAt - b.joinedAt);
    let opponent = entries.find(e => e.key !== pvpMyId);
    pvpOpponentId = opponent ? opponent.key : null;

    if (typeof cgGetStage === 'function' && typeof CHARACTER_SPRITES !== 'undefined' && opponent) {
        pvpOpponentClassName = state[opponent.key][0].className;
        let url = pvpOpponentClassName && CHARACTER_SPRITES[pvpOpponentClassName];
        let stage = cgGetStage('pvp-opp-sprite');
        // Falls back to a random class portrait if the opponent's client is
        // an older cached build that never tracked className - still shows
        // SOMETHING rather than an empty canvas for that mismatch window.
        // their painted hero, with their real gear (hero.js); an older client
        // that sends no avatar gets a starter look for its class
        if (stage && typeof heroRemoteSpec === 'function' && typeof avPaint === 'function') stage.setAvatar(heroRemoteSpec(state[opponent.key][0].avatar, pvpOpponentClassName));
        else if (stage) stage.setPortrait(url || CHARACTER_SPRITES.warrior);
    }

    pvpStarted = true;
    pvpMyTurn = pvpForcedFirstMoverId ? (pvpForcedFirstMoverId === pvpMyId) : (entries[0].key === pvpMyId);
    pvpStartMatch();
}

// --- MATCH LIFECYCLE ---------------------------------------------------------

function pvpStartMatch() {
    // A previous run's temporary reward picks must never leak into a FRESH
    // match - rebuilt clean (base + class passive + equipped items + active
    // achievements), same as every other mode's own run-start. NOT for a
    // betrayal duel though (pvpBetrayalMode already set by the time this
    // runs) - that's a continuation of the co-op run already in progress,
    // and should keep whatever temporary power-ups that run has earned so
    // far, not reset them the moment a betrayal vote fires.
    if (!pvpBetrayalMode) rebuildTileStats();
    pvpMyHP = PVP_MAX_HP;
    pvpMyArmor = 0;
    pvpUltCharge = 0;
    pvpExtraTurnTriggered = false;
    pvpMatchOver = false;
    pvpProcessing = false;
    pvpCurseTurnCount = 0;
    pvpBetrayalResolved = false;
    pvpMyTurnStats = { damage: 0, heal: 0, armor: 0, selfDamage: 0, ultGain: 0 };
    pvpIncomingStats = { damage: 0 };

    document.getElementById('pvp-setup').style.display = 'none';
    document.getElementById('pvp-battle').style.display = 'block';
    if (typeof sceneryMount === 'function') sceneryMount(document.getElementById('pvp-arena'), 'ember');
    pvpLastBroadcastTier = null; // fresh match, fresh dedup - re-sends SAĞLAM even on a rematch
    pvpApplyOpponentStatus(sbHealthTier(100));

    // One shared board for the whole duel - whoever moves first is also the
    // one-time authority for its very first state (randomizes + resolves any
    // initial matches + broadcasts the result). The other side just builds
    // the same empty grid and waits for that broadcast - see sharedboard.js.
    sbCreateBoardDOM('pvp-grid', 'pvp-tile-', pvpTiles, pvpHandleTap);
    pvpSelectedTile = null;
    pvpBoard.cascadeDepth = 0;
    if (typeof cgStageDo === 'function') { cgStageDo('pvp-my-sprite', 'revive'); cgStageDo('pvp-opp-sprite', 'revive'); }
    if (pvpMyTurn) sbDealBoard(pvpBoard);
    pvpUpdateUI();
    pvpLog(pvpBetrayalMode ? t('⚔️ İhanet düellosu başladı.') : t('🟢 Rakip bağlı - eşleşme başladı.'));
    if (pvpMyTurn) {
        pvpStopThinkingAnimation();
        pvpSetStatus(t('Senin sıran!'));
        pvpBeginMyTurn(); // counts as my turn 1 - Kibir Laneti only bites from turn 2
    } else pvpStartThinkingAnimation();
}

// Kibir Laneti: only the betrayer in a one-sided duel carries this. Their
// free first strike is turn 1 (no curse); from turn 2 on, self-damage that
// ignores armor escalates fast enough to force them to end things quickly
// rather than coast on the first-strike advantage forever.
const PVP_CURSE_PERCENTS = [3, 5, 8, 13, 21, 34];

function pvpBeginMyTurn() {
    if (pvpTickMyStatus()) return; // burned / poisoned / bled out, or stunned (status.js)
    pvpCurseTurnCount++;
    pvpStartSpeedTimer(); // a fresh speed-bonus window for every new turn, curse or not
    if (!pvpBetrayalMode || pvpBetrayalMode.isMutual || !pvpBetrayalMode.isBetrayer) return;
    if (pvpCurseTurnCount < 2) return;

    let pct = PVP_CURSE_PERCENTS[Math.min(pvpCurseTurnCount - 2, PVP_CURSE_PERCENTS.length - 1)];
    let dmg = Math.max(1, Math.round(PVP_MAX_HP * pct / 100));
    pvpMyHP -= dmg; // ignores armor - Kibir Laneti punishes arrogance directly
    pvpLog(tf('Kibir Laneti: kendine %{pct} ({dmg}) hasar verdin.', { pct, dmg }));
    showFloatingText(`-${dmg}`, document.getElementById('pvp-my-hp-bar'), '#9b59b6');
    pvpUpdateUI();

    if (pvpMyHP <= 0 && !pvpMatchOver) {
        pvpMatchOver = true;
        pvpStopThinkingAnimation();
        pvpChannel.send({ type: 'broadcast', event: 'defeated', payload: {} });
        pvpSetStatus(t('KAYBETTİN'));
        pvpLog(t('Kibir Laneti seni yendi.'));
        pvpOnDefeat();
        pvpUpdateUI();
    }
}

// Applies an incoming hit to MY OWN hp/armor - used both for regular tile
// damage and for ultimate damage aimed at me. `direct` bypasses armor
// (an ability that "ignores armor" still respects dodge, since dodge and
// armor are different defensive layers - only armor is what "ignores armor"
// refers to).
function pvpApplyIncomingDamage(amount, direct) {
    let afterDefense = applyDefensiveTraits(amount);
    if (afterDefense === null) {
        showFloatingText("DODGE!", document.getElementById('pvp-my-hp-bar'), "#2ecc71");
        pvpLog(t('Rakibin saldırısını savuşturdun!'));
        return;
    }
    amount = afterDefense;

    let before = pvpMyHP;
    if (direct) {
        pvpMyHP -= amount;
    } else if (pvpMyArmor >= amount) {
        pvpMyArmor -= amount;
    } else {
        let remainder = amount - pvpMyArmor;
        pvpMyArmor = 0;
        pvpMyHP -= remainder;
    }
    pvpIncomingStats.damage += amount;
    pvpCombatText('me', '-' + amount, 'dmg', false);
    pvpUpdateUI();

    if (pvpMyHP <= 0 && before > 0) {
        pvpMatchOver = true;
        pvpStopThinkingAnimation();
        pvpChannel.send({ type: 'broadcast', event: 'defeated', payload: {} });
        pvpSetStatus(t('KAYBETTİN'));
        pvpLog(tf('Rakip bu turda toplam {dmg} hasar verdi ve seni yendi.', { dmg: pvpIncomingStats.damage }));
        pvpOnDefeat();
    }
}

// Mirrors game.js's soloPlayHit for the two-canvas PvP layout - 'me' is
// always pvp-my-sprite, 'opp' is always pvp-opp-sprite, regardless of who
// actually dealt the hit (each client only ever renders its own two slots).
// Combat number over a PvP portrait ('me' | 'opp'); `delay` false for
// things that arrive over the network (no shot to wait for).
function pvpCombatText(side, text, kind, delay) {
    if (typeof cgCombatText !== 'function') return;
    let d = delay === false ? 0 : CG_IMPACT_DELAY_MS;
    let portrait = document.getElementById(side === 'me' ? 'pvp-my-sprite' : 'pvp-opp-sprite');
    cgCombatText(portrait, text, kind, d);
    if (side === 'me') {
        let bar = document.getElementById('pvp-my-hp-bar-container');
        if (kind === 'heal') { cgBarPulse(bar, 'heal', d); cgHealSparkles(portrait, d); }
        else if (kind === 'dmg' || kind === 'crit' || kind === 'self') cgBarPulse(bar, 'hit', d);
    }
}

function pvpPlayHit(side, tileType) {
    if (typeof cgGetStage !== 'function') return;
    let stage = cgGetStage(side === 'me' ? 'pvp-my-sprite' : 'pvp-opp-sprite');
    if (stage) stage.playHit(tileType, typeof CG_IMPACT_DELAY_MS !== 'undefined' ? CG_IMPACT_DELAY_MS : 0);
}

// Sword/skull actually damage the receiving side - see game.js's
// soloPlayHitReaction for why this needs its own (knockback) method rather
// than reusing pvpPlayHit's gentle self-buff shake.
function pvpPlayHitReaction(side, tileType) {
    if (typeof cgGetStage !== 'function') return;
    let stage = cgGetStage(side === 'me' ? 'pvp-my-sprite' : 'pvp-opp-sprite');
    if (stage) stage.playHitReaction(tileType, typeof CG_IMPACT_DELAY_MS !== 'undefined' ? CG_IMPACT_DELAY_MS : 0);
}

function pvpReceiveAttack(payload) {
    if (pvpMatchOver) return;
    if (payload.type === 'ult') {
        // the opponent casts it (on their side of the arena); it lands on me
        let oppStage = typeof cgGetStage === 'function' ? cgGetStage('pvp-opp-sprite') : null;
        if (oppStage) oppStage.playUlt(pvpOpponentClassName || 'warrior'); // its impact makes me react
    } else {
        pvpPlayHitReaction('me', payload.type || 'sword');
        // The opponent's own class motion, played on THEIR portrait (as I see
        // it) - the only signal I get of their own matches at all is this
        // attack broadcast, so this is the one place it can fire.
        let oppStage = typeof cgGetStage === 'function' ? cgGetStage('pvp-opp-sprite') : null;
        if (oppStage && pvpOpponentClassName) oppStage.playClassMotion(pvpOpponentClassName, payload.type || 'sword', payload.power || 1);
    }
    pvpApplyIncomingDamage(payload.amount || 0, !!payload.direct);
    // Turn handoff does NOT happen here - see pvpReceiveTurnEnd. It used to
    // be granted on taking damage, which meant a turn that only matched
    // shield/heart (no attack broadcast at all) never told the opponent it
    // was over - both sides ended up stuck waiting on each other. Turn
    // passing is now its own explicit, unconditional message.
}

function pvpReceiveTurnEnd() {
    if (pvpMatchOver) return;
    pvpStopThinkingAnimation();
    if (pvpIncomingStats.damage > 0) pvpLog(tf('Rakip bu turda toplam {dmg} hasar verdi.', { dmg: pvpIncomingStats.damage }));
    else pvpLog(t('Rakip bu tur hasar vermedi.'));
    pvpIncomingStats = { damage: 0 };

    pvpMyTurn = true;
    pvpSetStatus(t('Senin sıran!'));
    pvpUpdateUI();
    pvpBeginMyTurn();
}

function pvpOnOpponentDefeated() {
    if (pvpMatchOver) return;
    pvpMatchOver = true;
    if (typeof cgStageDo === 'function') cgStageDo('pvp-opp-sprite', 'playDeath');
    pvpStopThinkingAnimation();
    pvpSetStatus(t('KAZANDIN!'));
    pvpLog(t('Rakip yenildi - kazandın!'));
    if (typeof playSound === 'function') playSound('victory');
    if (typeof cgCelebrate === 'function') cgCelebrate('victory');
    if (typeof trackEvent === 'function') trackEvent('pvp_match_ended', { outcome: 'win', betrayal: !!pvpBetrayalMode });
    if (typeof claimDailyQuest === 'function') claimDailyQuest('win_pvp');
    // Ranked rating - same "only the winner calls it" rule as the betrayal
    // payout below, so the match is never scored twice.
    if (typeof resolvePvpMatch === 'function' && pvpOpponentId) {
        resolvePvpMatch(pvpOpponentId).then(result => {
            if (result) pvpLog(tf('Derecen: {rating} (+{delta})', { rating: result.new_winner_rating, delta: result.rating_delta }));
        });
    }
    // Belt-and-braces: the opponent's own client already broadcasts BAYILDI
    // via pvpUpdateUI() the instant their HP hits 0 (before they send this
    // 'defeated' event), but force it here too in case that status-update
    // message got reordered or dropped.
    pvpApplyOpponentStatus(sbHealthTier(0));
    pvpUpdateUI();
    // a won duel is worth about a cleared dungeon level at your own level
    if (typeof awardRunXp === 'function' && typeof activeCharacter !== 'undefined' && activeCharacter) awardRunXp(activeCharacter.level, 2);
    if (pvpBetrayalMode) pvpResolveBetrayalPayoutIfNeeded().then(() => pvpShowBetrayalSummary(true));
    // Betrayal duels already have their own currency-stakes reward (steal %
    // or the small loyal-survivor bonus) - loot drops are only for a
    // straightforward ordinary PvP win, to keep that reward model unmuddied.
    else if (typeof awardLootDrop === 'function') awardLootDrop();
}

// --- BETRAYAL CURRENCY STAKES --------------------------------------------------
// Only the WINNING client ever calls the RPC (resolveBetrayal, economy.js) -
// the loser's client just observes the resulting balance next time it fetches
// its own wallet, same "one authoritative caller" rule the rest of this file
// uses for shared state. See supabase/schema.sql's resolve_betrayal for why a
// client can't just write the other player's wallet row directly.
function pvpBetrayalLossPercent() {
    if (!pvpBetrayalMode) return 0;
    return 0.4;
}

function pvpResolveBetrayalPayoutIfNeeded() {
    if (!pvpBetrayalMode || pvpBetrayalResolved) return Promise.resolve();
    pvpBetrayalResolved = true;

    if (pvpBetrayalMode.isMutual) {
        unlockAchievement('mutual_destruction');
    } else if (pvpBetrayalMode.isBetrayer) {
        unlockAchievement('cursed_but_victorious');
    } else {
        unlockAchievement('loyal_survivor');
    }

    if (pvpBetrayalMode.isMutual || pvpBetrayalMode.isBetrayer) {
        // Mutual winner either way, or the betrayer winning their one-sided
        // duel: steal currency AND one random equipped item from the loser
        // (resolve_betrayal, supabase/schema.sql).
        let pct = pvpBetrayalLossPercent();
        return resolveBetrayal(pvpMyId, pvpOpponentId, pct).then(result => {
            if (!result) { pvpLog(t('Ödül aktarımı başarısız oldu.')); return; }
            pvpLog(tf('Rakibinden %{pct} çaldın.', { pct: Math.round(pct * 100) }));
            if (result.stolen_item && typeof itemDisplayInfo === 'function') {
                let info = itemDisplayInfo(result.stolen_item);
                pvpLog(tf('Ayrıca rakibinin kuşandığı bir eşyayı da aldın: {name}', { name: `${info.emoji} ${info.name}` }));
                // The loser has no other way to find out WHICH item - they
                // never call this RPC themselves, only see the aftermath.
                if (pvpChannel) pvpChannel.send({ type: 'broadcast', event: 'betrayal-item-stolen', payload: { item: result.stolen_item } });
            }
        });
    } else {
        // The loyal player winning against a betrayer - deliberately tiny,
        // no steal from the betrayer's wallet (see the design doc: this
        // reward is intentionally small so loyalty isn't a free win).
        return adjustWallet(10, 5).then(result => { if (result) pvpLog(t('Sadakatinin küçük bir ödülü: +10 altın, +5 hammadde.')); });
    }
}

// Called from every "I lost this duel" path - betrayal-specific bookkeeping
// plus the one thing every defeat has in common regardless of mode: this
// run's achievement buffs are gone (see achievements.js's "ACTIVE" vs
// "lifetime" split).
function pvpOnDefeat() {
    if (typeof cgStageDo === 'function') cgStageDo('pvp-my-sprite', 'playDeath');
    if (typeof resetActiveAchievements === 'function') resetActiveAchievements();
    if (typeof playSound === 'function') playSound('defeat');
    if (typeof cgCelebrate === 'function') cgCelebrate('defeat');
    if (typeof trackEvent === 'function') trackEvent('pvp_match_ended', { outcome: 'loss', betrayal: !!pvpBetrayalMode });
    // The winner's resolve_pvp_match call needs a moment to land server-side
    // before this fetch would see the updated row - same timing concern as
    // the wallet re-fetch in pvpLogBetrayalLossIfNeeded below.
    if (typeof fetchMyPvpRating === 'function') {
        setTimeout(() => fetchMyPvpRating().then(r => { if (r) pvpLog(tf('Derecen: {rating} ({wins}G/{losses}K)', { rating: r.rating, wins: r.wins, losses: r.losses })); }), 1200);
    }
    pvpLogBetrayalLossIfNeeded();
    // the death penalty (a betrayal duel's loser already loses a worn item
    // to the winner - resolve_betrayal - so that one isn't doubled)
    if (!pvpBetrayalMode && typeof loseItemOnDeath === 'function') loseItemOnDeath('pvp', msg => pvpLog(msg));
}

function pvpLogBetrayalLossIfNeeded() {
    if (!pvpBetrayalMode) return;
    if (pvpBetrayalMode.isMutual || !pvpBetrayalMode.isBetrayer) {
        let pct = pvpBetrayalLossPercent();
        pvpLog(tf("Cüzdanının %{pct}'i rakibine geçti.", { pct: Math.round(pct * 100) }));
    } else {
        pvpLog(t('İhanetin sana kazandırmadı ama cüzdanın güvende.'));
    }
    // Give the WINNER's resolve_betrayal RPC a moment to actually land server-
    // side before we fetch our own wallet for the summary screen - I have no
    // way to await it directly since I (the loser) never call it myself.
    setTimeout(() => pvpShowBetrayalSummary(false), 1200);
}

// --- BETRAYAL RESULT SCREEN -----------------------------------------------------
// A recap replacing the plain "KAZANDIN!"/"KAYBETTİN" text with the context
// that actually made a betrayal duel dramatic: who broke the deal, what it
// cost, and (since PvP intentionally hides your opponent's hp for the whole
// fight) the first real look at how the currency stakes landed.
async function pvpShowBetrayalSummary(iWon) {
    if (!pvpBetrayalMode) return;

    let title = pvpBetrayalMode.isMutual ? t('💀 KARŞILIKLI İHANET')
        : (pvpBetrayalMode.isBetrayer ? t('🗡️ İHANET ETTİN') : t('🩹 İHANETE UĞRADIN'));

    let detail;
    if (iWon) {
        detail = (pvpBetrayalMode.isMutual || pvpBetrayalMode.isBetrayer)
            ? tf("Rakibinin cüzdanının %{pct}'ini çaldın.", { pct: Math.round(pvpBetrayalLossPercent() * 100) })
            : t('Sadakatinin küçük bir ödülünü aldın (+10 altın, +5 hammadde) - rakibinin cüzdanına dokunmadın.');
    } else {
        detail = (pvpBetrayalMode.isMutual || !pvpBetrayalMode.isBetrayer)
            ? tf("Cüzdanının %{pct}'i rakibine geçti.", { pct: Math.round(pvpBetrayalLossPercent() * 100) })
            : t('İhanetin sana kazandırmadı ama cüzdanın güvende kaldı.');
    }

    await fetchWallet();
    let walletLine = currentWallet ? tf('Güncel cüzdanın: 🪙 {gold}  🪨 {materials}', { gold: currentWallet.gold, materials: currentWallet.materials }) : '';

    document.getElementById('betrayal-summary-title').innerText = title;
    let outcomeEl = document.getElementById('betrayal-summary-outcome');
    outcomeEl.innerText = iWon ? t('KAZANDIN') : t('KAYBETTİN');
    outcomeEl.style.color = iWon ? '#2ecc71' : '#e74c3c';
    document.getElementById('betrayal-summary-detail').innerText = detail;
    document.getElementById('betrayal-summary-wallet').innerText = walletLine;
    if (typeof cgAnimateModal === 'function') cgAnimateModal(document.getElementById('betrayal-summary-modal'), true);
    else document.getElementById('betrayal-summary-modal').style.display = 'flex';
}

function pvpCloseBetrayalSummary() {
    if (typeof cgAnimateModal === 'function') {
        cgAnimateModal(document.getElementById('betrayal-summary-modal'), false);
        cgAnimateModal(document.getElementById('pvp-modal'), false);
    } else {
        document.getElementById('betrayal-summary-modal').style.display = 'none';
        document.getElementById('pvp-modal').style.display = 'none';
    }
    pvpBetrayalMode = null;
    pvpForcedFirstMoverId = null;
    // This closes pvp-modal directly (not via toggleModal), so it needs the
    // same overlay-restoration toggleModal's own pvp-modal/coop-modal branch
    // does - otherwise "Ana Menüye Dön" from a betrayal duel is exactly the
    // same "stuck, no mode to pick" bug the co-op modal had.
    if (typeof restoreMainMenuOverlay === 'function' && typeof currentState !== 'undefined' && currentState === STATE.START) {
        restoreMainMenuOverlay();
    }
}

// --- ULTIMATE ----------------------------------------------------------------
// PvP's implementation of the same combat-context interface game.js's
// makeSinglePlayerCombatContext implements - the CLASSES ultEffect
// definitions are unaware which one they're given.
function makePvpCombatContext() {
    return {
        dealDamageToOpponent(amount) {
            amount = pvpOutgoing(amount);
            pvpMyTurnStats.damage += amount;
            pvpChannel.send({ type: 'broadcast', event: 'attack', payload: { amount, type: 'ult' } });
        },
        dealDirectDamageToOpponent(amount) {
            amount = pvpOutgoing(amount);
            pvpMyTurnStats.damage += amount;
            pvpChannel.send({ type: 'broadcast', event: 'attack', payload: { amount, type: 'ult', direct: true } });
        },
        dealDirectDamageToSelf(amount) {
            pvpMyHP -= amount;
            pvpMyTurnStats.selfDamage += amount;
        },
        healSelf(amount) { pvpMyHP = Math.min(pvpMyHP + amount, PVP_MAX_HP); },
        getSelfArmor() { return pvpMyArmor; },
        // Added for UNIQUE_PASSIVES (items.js) - see game.js's copy for why.
        getSelfHP() { return pvpMyHP; },
        getMaxHP() { return PVP_MAX_HP; },
        addArmor(amount) { pvpMyArmor += amount; },
        addEnergy(amount) { pvpUltCharge = Math.min(pvpUltCharge + amount, 100); },
        grantExtraTurn() { pvpExtraTurnTriggered = true; },
        // status.js - the victim owns it: sent over, ticked on their side
        applyStatusToOpponent(key, turns) {
            if (typeof statusAdd !== 'function' || !statusAdd(pvpStatusOpp, key, turns)) return;
            pvpChannel.send({ type: 'broadcast', event: 'status-apply', payload: { key, turns } });
            pvpLog(statusLogText(true, key, turns));
            statusFx('pvp-opp-sprite', key);
            pvpStatusRender();
        },
        log(msg) { pvpLog(msg); }
    };
}

function pvpUseUltimate() {
    if (pvpMatchOver || pvpProcessing || !pvpMyTurn || pvpUltCharge < 100 || !selectedClass) return;

    pvpProcessing = true;
    if (typeof cgGetStage === 'function') {
        let stage = cgGetStage('pvp-my-sprite');
        if (stage) stage.playUlt(selectedClass.name.toLowerCase());
    }
    let ultCtx = makePvpCombatContext();
    pvpUltCharge = 0; // before the effect: an ult may refill part of itself (stormcaller)
    selectedClass.ultEffect(ultCtx);

    if (typeof triggerPassiveHook === 'function') triggerPassiveHook('ultimate', ultCtx, {});

    pvpUpdateUI();
    if (typeof playSound === 'function') playSound('ult');
    if (typeof claimDailyQuest === 'function') claimDailyQuest('use_ultimate');

    if (pvpMyHP <= 0) {
        pvpMatchOver = true;
        pvpChannel.send({ type: 'broadcast', event: 'defeated', payload: {} });
        pvpSetStatus(t('KAYBETTİN'));
        pvpOnDefeat();
        pvpUpdateUI();
        return;
    }

    // Mirrors single-player's useUltimate(): using the ult ends your turn
    // unless it granted an extra one (Rogue).
    setTimeout(() => {
        pvpProcessing = false;
        if (pvpExtraTurnTriggered) {
            pvpExtraTurnTriggered = false;
            pvpLog(t('>> Ekstra tur!'));
        } else {
            pvpMyTurn = false;
            pvpStartThinkingAnimation();
            pvpChannel.send({ type: 'broadcast', event: 'turn-end', payload: {} });
        }
        pvpUpdateUI();
    }, 500);
}

// --- BOARD -------------------------------------------------------------------

function pvpHandleTap(tile) {
    if (pvpMatchOver || pvpProcessing || !pvpMyTurn) return;
    if (!pvpSelectedTile) {
        pvpSelectedTile = tile;
        tile.classList.add('selected');
        return;
    }
    if (tile === pvpSelectedTile) {
        tile.classList.remove('selected');
        pvpSelectedTile = null;
        return;
    }
    let id1 = parseInt(pvpSelectedTile.id.replace('pvp-tile-', ''));
    let id2 = parseInt(tile.id.replace('pvp-tile-', ''));
    let r1 = Math.floor(id1 / PVP_WIDTH), c1 = id1 % PVP_WIDTH;
    let r2 = Math.floor(id2 / PVP_WIDTH), c2 = id2 % PVP_WIDTH;
    let adjacent = (r1 === r2 && Math.abs(c1 - c2) === 1) || (c1 === c2 && Math.abs(r1 - r2) === 1);

    if (adjacent) {
        pvpAttemptSwap(pvpSelectedTile, tile);
        pvpSelectedTile.classList.remove('selected');
        pvpSelectedTile = null;
    } else {
        pvpSelectedTile.classList.remove('selected');
        pvpSelectedTile = tile;
        tile.classList.add('selected');
    }
}

function pvpAttemptSwap(tile1, tile2) {
    // Lock in the speed bonus for this move before anything else happens -
    // the countdown is about how fast the decision was made.
    pvpMoveTimeMultiplier = pvpGetTimeMultiplier();
    pvpStopSpeedTimer();
    pvpProcessing = true;
    // Slide, commit, broadcast, resolve (sharedboard.js). An invalid swap
    // slides back and doesn't cost the turn - fresh speed-bonus window.
    sbTrySwap(pvpBoard, tile1, tile2, () => {
        pvpProcessing = false;
        pvpStartSpeedTimer();
    });
}

// --- PVP BOARD (sharedboard.js's engine) ---
// Only the active mover's client ever runs this; every step is broadcast
// (channel) so the other client paints the same board.
const pvpBoard = {
    tiles: pvpTiles, width: PVP_WIDTH, pool: tileTypes,
    gridEl: () => document.getElementById('pvp-grid'),
    clearDelayMs: 520,
    initialDelayMs: 0,
    channel: () => pvpChannel,
    cascadeDepth: 0,
    isLive: () => !pvpMatchOver,
    applyGroup: (group, shape, isInitial) => pvpApplyGroupEffect(group, shape, isInitial),
    onChainEnd: () => pvpOnChainEnd(),
    onNoMatch: () => { pvpProcessing = false; },
    onReshuffle: () => pvpLog(t('Hiç hamle kalmamıştı, tahta karıştırıldı!')),
    setBusy: (busy) => { pvpProcessing = busy; }
};

// PvP's game effects for one matched group (the engine has already popped
// the tiles). Same size/shape -> multiplier/extra-turn/ult-charge rules as
// single-player (getMatchShapeInfo); the speed bonus scales the tile EFFECT,
// ultBonus stays a flat add (matching game.js's soloApplyGroup).
function pvpApplyGroupEffect(group, shape, isInitial) {
    if (isInitial) return;
    let count = group.indices.length;
    let { extraTurn, ultBonus } = shape;
    let multiplier = shape.multiplier * pvpMoveTimeMultiplier;
    if (typeof playSound === 'function') playSound(count >= 4 ? 'match_big' : 'match');
    // G3 - shot from the matched tiles to the opponent (attack) or to me.
    if (typeof cgProjectile === 'function') {
        let targetId = 'pvp-my-sprite'; // charges me; my attack then crosses the arena
        cgProjectile(pvpTiles[group.indices[Math.floor(count / 2)]], document.getElementById(targetId), group.type);
    }

    if (extraTurn) pvpExtraTurnTriggered = true;
    if (ultBonus > 0) {
        pvpUltCharge = Math.min(pvpUltCharge + ultBonus, 100);
        pvpMyTurnStats.ultGain += ultBonus;
    }

    // Legendary item passives (items.js UNIQUE_PASSIVES) only ever read the
    // CASTER's own state (own HP, own damage dealt) - PvP deliberately
    // never reveals an opponent's exact HP, so no passive is allowed to
    // condition on it - meaning one context safely covers every branch.
    let passiveCtx = (typeof triggerPassiveHook === 'function') ? makePvpCombatContext() : null;

    if (selectedClass && typeof cgGetStage === 'function') {
        let stage = cgGetStage('pvp-my-sprite');
        if (stage) stage.playClassMotion(selectedClass.name.toLowerCase(), group.type, shape.multiplier, pvpBoard.cascadeDepth);
    }

    if (group.type === 'sword' || group.type === 'skull') {
        let base = group.type === 'sword' ? TILE_STATS.sword : TILE_STATS.skull_dmg;
        let amount = Math.floor(base * multiplier);

        if (group.type === 'skull') {
            let recoil = Math.floor(TILE_STATS.skull_self_dmg * multiplier);
            // The boosted amount/recoil below is what actually gets
            // broadcast, so the opponent correctly takes the passive-
            // modified hit on their own side.
            if (passiveCtx) {
                let payload = { dmgToOpponent: amount, recoil };
                triggerPassiveHook('skull', passiveCtx, payload);
                amount = payload.dmgToOpponent;
                recoil = payload.recoil;
            }
            amount = pvpOutgoing(amount); // weakened? (status.js)
            pvpMyTurnStats.damage += amount;
            pvpChannel.send({ type: 'broadcast', event: 'attack', payload: { amount, type: group.type, power: shape.multiplier } });
            pvpPlayHitReaction('opp', 'skull');
            pvpCombatText('opp', '-' + amount, 'crit');
            if (recoil > 0) pvpCombatText('me', '-' + recoil, 'self');
            if (pvpMyArmor >= recoil) pvpMyArmor -= recoil; else { pvpMyHP -= (recoil - pvpMyArmor); pvpMyArmor = 0; }
            pvpMyTurnStats.selfDamage += recoil;
        } else {
            amount = pvpOutgoing(amount); // weakened? (status.js)
            pvpMyTurnStats.damage += amount;
            pvpChannel.send({ type: 'broadcast', event: 'attack', payload: { amount, type: group.type, power: shape.multiplier } });
            pvpPlayHitReaction('opp', 'sword');
            pvpCombatText('opp', '-' + amount, 'dmg');
            if (passiveCtx) triggerPassiveHook('sword', passiveCtx, { amount });
        }
    } else if (group.type === 'heart') {
        let heal = Math.floor(TILE_STATS.heart * multiplier);
        pvpMyHP = Math.min(pvpMyHP + heal, PVP_MAX_HP);
        pvpMyTurnStats.heal += heal;
        pvpPlayHit('me', 'heart');
        pvpCombatText('me', '+' + heal, 'heal');
        if (passiveCtx) triggerPassiveHook('heart', passiveCtx, { amount: heal });
    } else if (group.type === 'shield') {
        let gain = Math.floor(TILE_STATS.shield * multiplier);
        pvpMyArmor += gain;
        pvpMyTurnStats.armor += gain;
        pvpPlayHit('me', 'shield');
        pvpCombatText('me', '+' + gain, 'armor');
        if (passiveCtx) triggerPassiveHook('shield', passiveCtx, { amount: gain });
    } else if (group.type === 'energy') {
        let gain = Math.floor(TILE_STATS.energy * multiplier);
        pvpUltCharge = Math.min(pvpUltCharge + gain, 100);
        pvpMyTurnStats.ultGain += gain;
        pvpPlayHit('me', 'energy');
        pvpCombatText('me', '+' + gain + '%', 'energy');
        if (passiveCtx) triggerPassiveHook('energy', passiveCtx, { amount: gain });
    }

    pvpUpdateUI();

    if (pvpMyHP <= 0) {
        pvpMatchOver = true;
        pvpStopThinkingAnimation();
        pvpChannel.send({ type: 'broadcast', event: 'defeated', payload: {} });
        pvpSetStatus(t('KAYBETTİN'));
        pvpLogTurnSummary();
        pvpLog(t('Kendi hasarınla yenildin.'));
        pvpOnDefeat();
    }
}

function pvpLogTurnSummary() {
    let parts = [];
    if (pvpMyTurnStats.damage > 0) parts.push(tf('{val} hasar verdin', { val: pvpMyTurnStats.damage }));
    if (pvpMyTurnStats.heal > 0) parts.push(tf('{val} can iyileştin', { val: pvpMyTurnStats.heal }));
    if (pvpMyTurnStats.armor > 0) parts.push(tf('{val} zırh kazandın', { val: pvpMyTurnStats.armor }));
    if (pvpMyTurnStats.ultGain > 0) parts.push(tf('ult +%{val}', { val: pvpMyTurnStats.ultGain }));
    if (pvpMyTurnStats.selfDamage > 0) parts.push(tf('kendine {val} hasar verdin', { val: pvpMyTurnStats.selfDamage }));
    pvpLog(parts.length > 0 ? tf('Hamlen: {parts}.', { parts: parts.join(', ') }) : t('Hamlen bir etki yaratmadı.'));
    pvpMyTurnStats = { damage: 0, heal: 0, armor: 0, selfDamage: 0, ultGain: 0 };
}

// The whole move (including cascades) has resolved and the fight is still
// on: extra turn, or hand the turn over.
function pvpOnChainEnd() {
    pvpLogTurnSummary();
    pvpProcessing = false;

    if (pvpExtraTurnTriggered) {
        // A 4+/cross match grants another turn immediately, same as
        // single-player - stay pvpMyTurn=true, no turn-end broadcast.
        pvpExtraTurnTriggered = false;
        pvpLog(t('>> Ekstra tur!'));
        pvpUpdateUI();
        pvpStartSpeedTimer(); // fresh speed-bonus window for the extra turn
    } else {
        pvpMyTurn = false;
        pvpStartThinkingAnimation();
        pvpUpdateUI();
        // Unconditional - sent whether or not this turn dealt any damage, so
        // a shield/heart-only turn still hands control back to the opponent.
        pvpChannel.send({ type: 'broadcast', event: 'turn-end', payload: {} });
    }
}

// Renders the opponent's self-reported condition tier (see pvpUpdateUI's
// status-update send and sbHealthTier in sharedboard.js) - never an exact
// number, just a 5-step read of how banged-up they look.
function pvpApplyOpponentStatus(tier) {
    let oppBar = document.getElementById('pvp-opp-status-bar');
    let oppText = document.getElementById('pvp-opp-status-text');
    if (oppBar) { oppBar.style.width = tier.barPct + '%'; oppBar.style.backgroundColor = tier.color; }
    if (oppText) oppText.innerText = t(tier.text);
}

function pvpUpdateUI() {
    let hpPct = Math.max(0, (pvpMyHP / PVP_MAX_HP) * 100);
    let hpText = document.getElementById('pvp-my-hp-text');
    // Faz 7 (graphics roadmap, 2nd wave) - ghost-trail + low-HP pulse, same
    // helpers game.js's updateUI uses (see graphics.js).
    if (typeof cgSetBarWithGhost === 'function') cgSetBarWithGhost('pvp-my-hp-bar', hpPct);
    else { let hpBar = document.getElementById('pvp-my-hp-bar'); if (hpBar) hpBar.style.width = hpPct + '%'; }
    if (typeof cgSetLowHpWarning === 'function') cgSetLowHpWarning(document.getElementById('pvp-my-hp-bar-container'), hpPct > 0 && hpPct < 25);
    if (hpText) hpText.innerText = `${Math.max(0, Math.floor(pvpMyHP))}/${PVP_MAX_HP}` + (pvpMyArmor > 0 ? ` [+${pvpMyArmor}]` : '');

    // Tell the opponent how banged-up I am (see sbHealthTier) - my own HP
    // never gets shared as a number, only this coarse condition, and only
    // when it actually changes tier (a heal can walk it back down in
    // severity just as damage walks it up, same as sizing someone up in
    // person would).
    let myTier = sbHealthTier(hpPct);
    if (pvpChannel && myTier.text !== pvpLastBroadcastTier) {
        pvpLastBroadcastTier = myTier.text;
        // `from` is new but harmless to the other real player -
        // pvpApplyOpponentStatus only ever reads text/color/barPct off this
        // object. It exists purely for spectator mode (below), which has no
        // "my HP" of its own and needs to tell the two sides' broadcasts
        // apart since both fire the same event shape.
        pvpChannel.send({ type: 'broadcast', event: 'status-update', payload: { ...myTier, from: pvpMyId } });
    }

    let ultBar = document.getElementById('pvp-ult-bar');
    let ultText = document.getElementById('pvp-ult-text');
    if (ultBar) ultBar.style.width = pvpUltCharge + '%';
    if (ultText) ultText.innerText = `${Math.floor(pvpUltCharge)}%`;
    if (typeof cgSetUltReady === 'function') cgSetUltReady(document.getElementById('pvp-ult-bar-container'), pvpUltCharge >= 100);

    let ultBtn = document.getElementById('pvp-ult-btn');
    if (ultBtn) {
        ultBtn.disabled = pvpUltCharge < 100 || !pvpMyTurn || pvpMatchOver || pvpProcessing || !selectedClass;
        document.getElementById('pvp-ult-btn-label').innerText = selectedClass ? selectedClass.ultName : t('ULT (sınıf seçilmedi)');
        if (typeof cgStageDo === 'function') cgStageDo('pvp-my-sprite', 'setUltReady', pvpUltCharge >= 100);
    }

    let grid = document.getElementById('pvp-grid');
    if (grid) grid.classList.toggle('locked', !pvpMyTurn || pvpMatchOver);
}
