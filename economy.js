// --- PERSISTENT ECONOMY (Supabase) ---
// Foundation for the multiplayer betrayal system's shared wallet (gold +
// materials survive between runs - see supabase/schema.sql). Kept in its own
// file, separate from game.js, since it's a different concern (persistence)
// from the match-3/combat logic.
//
// Identity uses Supabase Anonymous Auth: no signup screen, each browser gets
// a real auth.uid() the first time it loads, and Supabase remembers the
// session in localStorage on its own after that. A database trigger
// (handle_new_user in schema.sql) creates the matching players + wallets
// rows automatically the moment that identity is created.

const SUPABASE_URL = 'https://quvwzyrfpsmgwxecwuzo.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_yZKlVLpQq41mWwiLdSadgw_xtgqBe36';

// `supabase` (lowercase, global) is the CDN library's own namespace - our
// client instance is named `sb` so the two don't collide.
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

let currentWallet = null; // { gold, materials } once loaded
let currentOwnedItems = []; // array of item ids, see items.js for what they mean

// `captchaToken` is only ever provided by the gate's guest button
// (gateContinueAsGuest, the sole place this actually calls
// signInAnonymously in practice - by the time bootGame()'s own
// ensureSession() call runs, the gate has already resolved one way or
// another, so a session already exists and this returns early above).
async function ensureSession(captchaToken) {
    const { data: { session } } = await sb.auth.getSession();
    if (session) return session;

    const { data, error } = await sb.auth.signInAnonymously({ options: { captchaToken } });
    if (error) {
        console.error('Anonymous sign-in failed:', error.message);
        setWalletStatus(t('Bağlantı hatası'));
        return null;
    }
    return data.session;
}

// --- ACCOUNT (email/password) -------------------------------------------------
// Every session still starts anonymous (ensureSession() above, unchanged) -
// this layer only decides whether that identity LATER gets a real email and
// password attached. Supabase's own identity-linking is the mechanism:
// calling auth.updateUser({email}) on an anonymous session turns the SAME
// auth.uid() into a permanent one in place, so every row already written
// under that id (wallets, player_items, pvp_ratings...) carries over
// untouched - no manual data migration, no "copy everything to a new row"
// script. A brand-new auth.signUp() would instead mint a DIFFERENT uid and
// orphan all of that, which is why upgrade and fresh-signup are NOT the same
// call below (in practice the signUp() branch is a defensive fallback -
// ensureSession() means every visitor already has an anonymous session
// before they ever see this UI, so the upgrade branch is the one that
// actually runs).
//
// Per Supabase's own anonymous-linking flow, email and password can NOT be
// set in the same updateUser() call for an anonymous user - the account's
// email has to be verified FIRST, and only THEN does Supabase accept a
// password on it (https://supabase.com/docs/guides/auth/auth-anonymous).
// So the upgrade path is three steps: updateUser({email}) -> verifyOtp
// confirms it -> updateUser({password}) sets the password the player
// already typed (kept in memory only, in pendingAccountPassword, between
// those two calls).
//
// Email delivery has to be a typed numeric CODE (Supabase's default OTP is
// 6 digits, but this project's instance sends 8 - length isn't something
// the client should assume, hence the generous maxlength on the code
// inputs in index.html), not Supabase's default
// magic link - this requires manually editing email templates in the
// Supabase Dashboard to include {{ .Token }} (see the project's setup
// notes for the exact steps): "Confirm signup" for a fresh signUp(),
// "Change Email Address" for the updateUser({email}) upgrade path (a
// different template - it's an email CHANGE from Supabase's point of view,
// even though the anonymous user never had an old one), and "Reset
// Password" for the forgot-password flow. Without that edit the emails
// still send, but they only contain a link and verifyOtp() below will
// never see a valid code.
//
// This whole path also requires "Allow manual linking" to be turned ON in
// Supabase Dashboard > Authentication > Sign In / Providers - without it,
// updateUser({email}) on an anonymous session fails outright.

let pendingAccountEmail = null;
let pendingAccountPassword = null;
let pendingAccountIsUpgrade = false;
let pendingResetEmail = null;

// `captchaToken` is only meaningful on the signUp() branch - Supabase's
// documented captcha support covers signUp/signInWithPassword/
// resetPasswordForEmail, not updateUser(), and the upgrade branch below
// already required passing through signInAnonymously's own captcha check
// (gateContinueAsGuest) to get an anonymous session in the first place.
async function accountRegisterOrUpgrade(email, password, captchaToken) {
    email = (email || '').trim();
    if (!email || !password || password.length < 6) return { ok: false, reason: 'invalid' };

    const { data: { user } } = await sb.auth.getUser();
    const isUpgrade = !!(user && user.is_anonymous);

    // Upgrade path: email only for now - password follows in
    // accountFinishUpgradePassword(), after the code is verified.
    const { error } = isUpgrade
        ? await sb.auth.updateUser({ email })
        : await sb.auth.signUp({ email, password, options: { captchaToken } });

    if (error) {
        console.error('Account register/upgrade failed:', error.message);
        const taken = /already registered|already been registered|already exists/i.test(error.message);
        return { ok: false, reason: taken ? 'taken' : 'error' };
    }
    return { ok: true, isUpgrade };
}

async function accountVerifySignupCode(email, token, wasUpgrade) {
    const { error } = await sb.auth.verifyOtp({
        email: (email || '').trim(), token: (token || '').trim(),
        type: wasUpgrade ? 'email_change' : 'signup'
    });
    if (error) { console.error('verifyOtp (signup) failed:', error.message); return 'error'; }
    return 'ok';
}

// Second half of the upgrade path (see the big comment above) - only
// called when accountVerifySignupCode() just confirmed an upgrade, never
// for a fresh signUp() (which already got its password in one call).
async function accountFinishUpgradePassword(password) {
    const { error } = await sb.auth.updateUser({ password });
    if (error) { console.error('Setting password after upgrade failed:', error.message); return 'error'; }
    return 'ok';
}

async function accountLogin(email, password, captchaToken) {
    const { error } = await sb.auth.signInWithPassword({ email: (email || '').trim(), password, options: { captchaToken } });
    if (error) { console.error('Login failed:', error.message); return 'error'; }
    return 'ok';
}

async function accountLogout() {
    await sb.auth.signOut();
    // A fresh anonymous session so the player can keep playing immediately -
    // same bootstrap ensureSession() already does on first-ever load.
    await ensureSession();
    return 'ok';
}

// Deletes the CURRENT auth.uid()'s auth.users row via a security-definer RPC
// (supabase/schema.sql's delete_own_account) - every other table cascades
// from that one delete (see the schema comment), so nothing else needs
// cleaning up here. Does not reload the page itself - the caller (UI glue
// below) does that, since a full reload is the simplest way to reset every
// piece of in-memory client state (currentWallet, currentOwnedItems, the
// whole game.js module state) back to a clean slate afterward.
async function deleteOwnAccount() {
    const { error } = await sb.rpc('delete_own_account');
    if (error) { console.error('delete_own_account failed:', error.message); return 'error'; }
    await sb.auth.signOut();
    return 'ok';
}

async function accountRequestPasswordReset(email, captchaToken) {
    const { error } = await sb.auth.resetPasswordForEmail((email || '').trim(), { captchaToken });
    if (error) { console.error('resetPasswordForEmail failed:', error.message); return 'error'; }
    return 'ok';
}

async function accountConfirmPasswordReset(email, token, newPassword) {
    if (!newPassword || newPassword.length < 6) return 'invalid';
    const { error: otpError } = await sb.auth.verifyOtp({ email: (email || '').trim(), token: (token || '').trim(), type: 'recovery' });
    if (otpError) { console.error('verifyOtp (recovery) failed:', otpError.message); return 'error'; }
    const { error: pwError } = await sb.auth.updateUser({ password: newPassword });
    if (pwError) { console.error('password update failed:', pwError.message); return 'error'; }
    return 'ok';
}

// --- ACCOUNT UI glue -----------------------------------------------------------
function showAccountView(view) {
    ['status', 'register', 'verify', 'login', 'forgot', 'reset'].forEach(v => {
        let el = document.getElementById('account-view-' + v);
        if (el) el.style.display = (v === view) ? 'block' : 'none';
    });
    let msg = document.getElementById('account-status-msg');
    if (msg) msg.innerText = '';
}

async function renderAccountStatus() {
    const { data: { user } } = await sb.auth.getUser();
    let detail = document.getElementById('account-status-detail');
    let upgradeBtn = document.getElementById('account-upgrade-btn');
    let switchBtn = document.getElementById('account-switch-btn');
    let logoutBtn = document.getElementById('account-logout-btn');
    if (!detail) return;

    if (user && !user.is_anonymous) {
        detail.innerText = tf('Giriş yapılan email: {email}', { email: user.email });
        if (upgradeBtn) upgradeBtn.style.display = 'none';
        if (switchBtn) switchBtn.style.display = 'block';
        if (logoutBtn) logoutBtn.style.display = 'block';
    } else {
        detail.innerText = t('Şu an misafir olarak oynuyorsun. İlerlemeni (altın, eşyalar, PvP derecen) kaybetmemek için bir hesap oluştur.');
        if (upgradeBtn) upgradeBtn.style.display = 'block';
        if (switchBtn) switchBtn.style.display = 'block';
        if (logoutBtn) logoutBtn.style.display = 'none';
    }
    showAccountView('status');
}

async function handleAccountRegister() {
    let email = document.getElementById('account-register-email').value;
    let password = document.getElementById('account-register-password').value;
    let msg = document.getElementById('account-status-msg');
    let result = await accountRegisterOrUpgrade(email, password);
    if (!result.ok) {
        const messages = { invalid: 'Geçerli bir email ve en az 6 karakterli bir şifre gir.', taken: 'Bu email zaten kayıtlı - Giriş Yap\'ı dene.', error: 'Bir şeyler ters gitti, tekrar dene.' };
        if (msg) msg.innerText = t(messages[result.reason] || messages.error);
        return;
    }
    pendingAccountEmail = email.trim();
    // Only needed for the upgrade path's second call (accountFinishUpgradePassword) -
    // a fresh signUp() already set its password in accountRegisterOrUpgrade above.
    pendingAccountPassword = result.isUpgrade ? password : null;
    pendingAccountIsUpgrade = result.isUpgrade;
    showAccountView('verify');
}

async function handleAccountVerify() {
    let code = document.getElementById('account-verify-code').value;
    let msg = document.getElementById('account-status-msg');
    let result = await accountVerifySignupCode(pendingAccountEmail, code, pendingAccountIsUpgrade);
    if (result !== 'ok') { if (msg) msg.innerText = t('Kod hatalı ya da süresi dolmuş.'); return; }

    if (pendingAccountIsUpgrade && pendingAccountPassword) {
        let pwResult = await accountFinishUpgradePassword(pendingAccountPassword);
        pendingAccountPassword = null;
        if (pwResult !== 'ok') {
            if (msg) msg.innerText = t('Email doğrulandı ama şifre kaydedilemedi - Giriş Yap ekranından "Şifremi Unuttum" ile bir şifre belirleyebilirsin.');
            renderAccountStatus();
            return;
        }
    }
    if (msg) msg.innerText = t('Hesap doğrulandı!');
    renderAccountStatus();
}

async function handleAccountLogin() {
    let email = document.getElementById('account-login-email').value;
    let password = document.getElementById('account-login-password').value;
    let msg = document.getElementById('account-status-msg');
    let result = await accountLogin(email, password);
    if (result !== 'ok') { if (msg) msg.innerText = t('Email veya şifre hatalı.'); return; }
    renderAccountStatus();
    if (typeof fetchWallet === 'function') fetchWallet();
}

async function handleAccountLogout() {
    await accountLogout();
    renderAccountStatus();
    if (typeof fetchWallet === 'function') fetchWallet();
}

async function handleDeleteAccount() {
    if (!confirm(t('Hesabını KALICI olarak silmek üzeresin. Altının, eşyaların, arkadaşların, PvP derecen - hepsi geri dönüşsüz şekilde silinecek. Emin misin?'))) return;
    let msg = document.getElementById('account-status-msg');
    let result = await deleteOwnAccount();
    if (result !== 'ok') { if (msg) msg.innerText = 'Hesap silinemedi, tekrar dene.'; return; }
    // Full reload, not just re-rendering - resets every in-memory module's
    // state (wallet, items, game state...) to a clean slate in one step,
    // and drops back to the auth gate exactly like a first-ever visit.
    location.reload();
}

async function handleAccountForgotPassword() {
    let email = document.getElementById('account-forgot-email').value;
    let msg = document.getElementById('account-status-msg');
    let result = await accountRequestPasswordReset(email);
    if (result !== 'ok') { if (msg) msg.innerText = t('Kod gönderilemedi, email adresini kontrol et.'); return; }
    pendingResetEmail = email.trim();
    showAccountView('reset');
}

async function handleAccountResetPassword() {
    let code = document.getElementById('account-reset-code').value;
    let newPassword = document.getElementById('account-reset-password').value;
    let msg = document.getElementById('account-status-msg');
    let result = await accountConfirmPasswordReset(pendingResetEmail, code, newPassword);
    const messages = { invalid: 'Şifre en az 6 karakter olmalı.', error: 'Kod hatalı ya da süresi dolmuş.' };
    if (result !== 'ok') { if (msg) msg.innerText = t(messages[result] || messages.error); return; }
    if (msg) msg.innerText = t('Şifren değişti, giriş yapabilirsin.');
    showAccountView('login');
}

// --- AUTH GATE ------------------------------------------------------------
// A returning player opening the game on a fresh browser/device used to be
// silently handed a brand-new, empty anonymous account before ever being
// asked "do you already have one?" - by the time they noticed (mid-game,
// digging through Profile > Account), logging in properly meant abandoning
// whatever they'd already done in that throwaway session. This gate runs
// once at boot, BEFORE any anonymous session gets created (see game.js's
// boot()), and only for a genuinely first-ever visit - a browser that
// already has a session (anonymous or real) skips straight to bootGame()
// as before, so returning players of either kind are never interrupted.
//
// Deliberately a separate, minimal set of views/handlers from the
// account-modal ones above, even though the underlying account*()/
// accountConfirmPasswordReset() calls are identical - the two contexts
// have different "what happens after success" behavior (this one has to
// dismiss itself and boot the game; the modal one just refreshes its own
// status view) and different back-navigation targets, so sharing one set
// of view divs between them would mean threading a "came from the gate"
// flag through every account-modal handler instead of keeping that
// concern contained to the handful of small functions below.

// Cloudflare Turnstile ("Managed" mode - invisible for most visitors,
// challenges only suspicious traffic) protects the gate's three
// session-creating actions (guest/register/forgot-password all mint a new
// Supabase auth event; login doesn't create anything new but shares the
// same widget for simplicity). Explicit render (index.html loads api.js
// with ?render=explicit) because the widget's container lives inside
// #auth-gate, which starts out display:none - rendered here, the moment
// boot() actually shows the gate, not any earlier.
let gateCaptchaToken = null;
let gateCaptchaWidgetId = null;

// index.html loads Turnstile's script with async/defer, so it's a real
// race whether `turnstile` is already defined the instant the gate first
// shows (game.js's boot() runs as soon as getSession() resolves, which is
// often faster than a script tag on a slow connection). A few retries
// covers that without holding up the gate itself - it's still shown and
// usable immediately either way, just without a token until this resolves.
function renderGateCaptcha(attemptsLeft) {
    if (attemptsLeft === undefined) attemptsLeft = 10;
    if (typeof turnstile === 'undefined') {
        // Genuinely blocked/offline (ad-blocker, no network) rather than
        // just slow to arrive - degrade to "no token" permanently rather
        // than soft-locking the gate. Supabase's own server-side captcha
        // check (once enabled in the Dashboard) is the real enforcement;
        // a missing token there just fails that one request with a normal,
        // retryable error, same as any other failed sign-in/sign-up.
        if (attemptsLeft <= 0) return;
        setTimeout(() => renderGateCaptcha(attemptsLeft - 1), 200);
        return;
    }
    gateCaptchaWidgetId = turnstile.render('#gate-turnstile', {
        sitekey: '0x4AAAAAAEprMTaCsFnqMQ65',
        callback: (token) => { gateCaptchaToken = token; },
        'expired-callback': () => { gateCaptchaToken = null; },
        'error-callback': () => { gateCaptchaToken = null; }
    });
}

// Turnstile tokens are single-use - call after every attempt (success or
// failure) so a retry gets a fresh one instead of silently reusing a
// spent/expired token.
function resetGateCaptcha() {
    gateCaptchaToken = null;
    if (typeof turnstile !== 'undefined' && gateCaptchaWidgetId !== null) turnstile.reset(gateCaptchaWidgetId);
}

function showGateView(view) {
    ['choice', 'login', 'register', 'verify', 'forgot', 'reset'].forEach(v => {
        let el = document.getElementById('gate-view-' + v);
        if (el) el.style.display = (v === view) ? 'block' : 'none';
    });
    let msg = document.getElementById('gate-status-msg');
    if (msg) msg.innerText = '';
}

function dismissGateAndBoot() {
    let gate = document.getElementById('auth-gate');
    if (gate) gate.style.display = 'none';
    if (typeof bootGame === 'function') bootGame();
}

async function gateContinueAsGuest() {
    await ensureSession(gateCaptchaToken);
    resetGateCaptcha();
    dismissGateAndBoot();
}

async function handleGateLogin() {
    let email = document.getElementById('gate-login-email').value;
    let password = document.getElementById('gate-login-password').value;
    let msg = document.getElementById('gate-status-msg');
    let result = await accountLogin(email, password, gateCaptchaToken);
    resetGateCaptcha();
    if (result !== 'ok') { if (msg) msg.innerText = t('Email veya şifre hatalı.'); return; }
    dismissGateAndBoot();
}

async function handleGateRegister() {
    let email = document.getElementById('gate-register-email').value;
    let password = document.getElementById('gate-register-password').value;
    let msg = document.getElementById('gate-status-msg');
    // No anonymous session exists yet at the gate, so accountRegisterOrUpgrade
    // takes its signUp() branch here, not the upgrade one - there's no prior
    // progress to preserve, so no anonymous account needs to be created at all.
    let result = await accountRegisterOrUpgrade(email, password, gateCaptchaToken);
    resetGateCaptcha();
    if (!result.ok) {
        const messages = { invalid: 'Geçerli bir email ve en az 6 karakterli bir şifre gir.', taken: 'Bu email zaten kayıtlı - Giriş Yap\'ı dene.', error: 'Bir şeyler ters gitti, tekrar dene.' };
        if (msg) msg.innerText = t(messages[result.reason] || messages.error);
        return;
    }
    pendingAccountEmail = email.trim();
    pendingAccountPassword = result.isUpgrade ? password : null;
    pendingAccountIsUpgrade = result.isUpgrade;
    showGateView('verify');
}

async function handleGateVerify() {
    let code = document.getElementById('gate-verify-code').value;
    let msg = document.getElementById('gate-status-msg');
    let result = await accountVerifySignupCode(pendingAccountEmail, code, pendingAccountIsUpgrade);
    if (result !== 'ok') { if (msg) msg.innerText = t('Kod hatalı ya da süresi dolmuş.'); return; }

    if (pendingAccountIsUpgrade && pendingAccountPassword) {
        let pwResult = await accountFinishUpgradePassword(pendingAccountPassword);
        pendingAccountPassword = null;
        if (pwResult !== 'ok') { if (msg) msg.innerText = t('Email doğrulandı ama şifre kaydedilemedi - Giriş Yap ekranından "Şifremi Unuttum" ile bir şifre belirleyebilirsin.'); return; }
    }
    dismissGateAndBoot();
}

async function handleGateForgotPassword() {
    let email = document.getElementById('gate-forgot-email').value;
    let msg = document.getElementById('gate-status-msg');
    let result = await accountRequestPasswordReset(email, gateCaptchaToken);
    resetGateCaptcha();
    if (result !== 'ok') { if (msg) msg.innerText = t('Kod gönderilemedi, email adresini kontrol et.'); return; }
    pendingResetEmail = email.trim();
    showGateView('reset');
}

async function handleGateResetPassword() {
    let code = document.getElementById('gate-reset-code').value;
    let newPassword = document.getElementById('gate-reset-password').value;
    let msg = document.getElementById('gate-status-msg');
    let result = await accountConfirmPasswordReset(pendingResetEmail, code, newPassword);
    const messages = { invalid: 'Şifre en az 6 karakter olmalı.', error: 'Kod hatalı ya da süresi dolmuş.' };
    if (result !== 'ok') { if (msg) msg.innerText = t(messages[result] || messages.error); return; }
    // verifyOtp('recovery') inside accountConfirmPasswordReset already
    // signs the player in with a real session - nothing left to log into.
    dismissGateAndBoot();
}

async function fetchWallet() {
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return null;

    const { data, error } = await sb
        .from('wallets')
        .select('gold, materials')
        .eq('player_id', user.id)
        .maybeSingle();
    // the wallet is the active character's purse (schema.sql section 30) -
    // no character yet means no purse yet, not an error
    if (!error && !data) {
        currentWallet = { gold: 0, materials: 0 };
        updateWalletUI();
        setWalletStatus('');
        return currentWallet;
    }

    if (error) {
        console.error('Wallet fetch failed:', error.message);
        setWalletStatus(t('Yüklenemedi'));
        return null;
    }

    currentWallet = data;
    updateWalletUI();
    setWalletStatus('');
    return data;
}

// Grants gold/materials - only ever positive amounts now (kill rewards,
// PvP's small loyal_survivor bonus). Purchases and betrayal payouts have
// their own dedicated functions below/in schema.sql. This used to be a
// plain `.update()` the client fully controlled (any player could set their
// own gold to anything non-negative via devtools, since RLS only checked
// row ownership, not the value); it's now the earn_currency() security
// definer RPC (supabase/schema.sql), which enforces a hard ceiling per call
// server-side regardless of what the client claims it earned.
async function adjustWallet(goldDelta, materialsDelta) {
    const { data, error } = await sb.rpc('earn_currency', {
        p_gold: goldDelta || 0, p_materials: materialsDelta || 0
    });
    if (error) {
        console.error('earn_currency failed:', error.message);
        return null;
    }

    currentWallet = data[0];
    updateWalletUI();
    return currentWallet;
}

// Betrayal PvP currency + item steal (see supabase/schema.sql's
// resolve_betrayal). Called ONLY by the winning client - the loser's client
// never calls this, it just sees the resulting balance/inventory next time
// it fetches them (or via pvp.js's own betrayal-item-stolen broadcast for
// the exact item). A security definer Postgres function does the actual
// transfer since RLS correctly blocks a client from writing to someone
// else's wallet/item rows. Returns the RPC's {lost_gold, lost_materials,
// stolen_item} payload (or null on failure) rather than a bare boolean, so
// the caller can log/broadcast exactly what was taken.
async function resolveBetrayal(winnerId, loserId, lossPercent) {
    const { data, error } = await sb.rpc('resolve_betrayal', {
        winner_id: winnerId, loser_id: loserId, loss_percent: lossPercent
    });
    if (error) { console.error('resolve_betrayal failed:', error.message); return null; }
    await fetchWallet();
    if (data && data.stolen_item && typeof fetchOwnedItems === 'function') await fetchOwnedItems();
    return data;
}

// currentOwnedItems holds full row objects now (id, base_id, slot, rarity,
// rolled_stats, set_key, equipped_slot) - a rarity/loot system means two
// items can share a base_id but have completely different rolled stats, so
// "which ids I own" (the old shape) isn't enough anymore.
async function fetchOwnedItems() {
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return [];

    const { data, error } = await sb.from('player_items').select('*').eq('player_id', user.id);
    if (error) { console.error('Owned items fetch failed:', error.message); return currentOwnedItems; }

    currentOwnedItems = data;
    if (typeof renderShop === 'function') renderShop();
    if (typeof renderInventory === 'function') renderInventory();
    if (typeof syncLegendaryAura === 'function') syncLegendaryAura();
    if (typeof refreshMyAvatar === 'function') refreshMyAvatar();
    return currentOwnedItems;
}

// Only grey/white/blue are ever shop-purchasable (RARITY_DEFS.shopAvailable,
// items.js) - yellow/green/orange/red/teal only ever come from
// awardLootDrop. Rolls a brand new instance on every purchase, same item
// bought twice will NOT be identical.
//
// This used to be three separate client-driven steps (roll the item, deduct
// gold, insert the row) - nothing actually forced them to happen together,
// so a client could just insert the item directly and skip the deduction
// entirely (RLS only checked "is this my row," never "did they pay").
// purchase_item() (supabase/schema.sql) now does the cost lookup, gold
// deduction and item roll atomically server-side - the client only ever
// gets back the finished row or an error, never a chance to supply its own
// stats or skip payment.
async function purchaseItem(slot, rarityKey) {
    let rarity = RARITY_DEFS[rarityKey];
    if (!rarity || !rarity.shopAvailable) return false;

    const { data, error } = await sb.rpc('purchase_item', { p_slot: slot, p_rarity: rarityKey });
    if (error) {
        console.error('purchase_item failed:', error.message);
        setShopStatus(error.message.includes('insufficient gold') ? t('Yeterli altının yok.') : t('Satın alma başarısız oldu.'));
        return false;
    }

    currentOwnedItems.push(data);
    await fetchWallet();
    if (typeof trackEvent === 'function') trackEvent('item_purchased', { slot, rarity: rarityKey });
    let info = typeof itemDisplayInfo === 'function' ? itemDisplayInfo(data) : { name: data.base_id, emoji: '' };
    // Says how much gold is left, not just "purchased!" - the balance
    // display above is sticky now (index.html) so it's always visible too,
    // but repeating it right in the status line means a player scrolled
    // deep into a long list doesn't have to look up to confirm it landed.
    let remainingGold = currentWallet ? currentWallet.gold : '?';
    setShopStatus(tf('{emoji} {name} satın alındı! Kalan: {gold} 🪙', { emoji: info.emoji, name: info.name, gold: remainingGold }));
    if (typeof renderShop === 'function') renderShop();
    if (typeof renderInventory === 'function') renderInventory();
    return true;
}

// Puts an item in its slot, bumping out whatever was equipped there before
// (only one item per slot). Not atomic across two tabs, same rigor level as
// the rest of this prototype's economy calls.
async function equipItem(itemRowId) {
    let item = currentOwnedItems.find(it => it.id === itemRowId);
    if (!item) return false;
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return false;

    // class and level gate (the server checks the same - see equip_item)
    const cls = selectedClass ? selectedClass.name.toLowerCase() : ((typeof activeCharacter !== 'undefined' && activeCharacter) ? activeCharacter.class_key : null);
    const lvl = (typeof activeCharacter !== 'undefined' && activeCharacter) ? activeCharacter.level : undefined;
    if (typeof itemUsableBy === 'function' && !itemUsableBy(item, cls, lvl)) {
        setShopStatus(itemReqLevel(item) > (lvl || 99) ? tf('Bunun için seviye {n} gerekiyor.', { n: itemReqLevel(item) }) : t('Sınıfın bunu kullanamaz.'));
        return false;
    }
    // which slot: its own, or a free ring slot (else the first one)
    const itemSlot = typeof itemSlotOf === 'function' ? itemSlotOf(item) : item.slot;
    const targets = typeof equipSlotsFor === 'function' ? equipSlotsFor(itemSlot) : [itemSlot];
    const worn = typeof activeEquippedItems === 'function' ? activeEquippedItems() : currentOwnedItems.filter(it => it.equipped_slot);
    let target = targets.find(sl => !worn.some(it => it.equipped_slot === sl)) || targets[0];

    // equip_item (security definer) checks class, level and slot again,
    // takes the item out of the stash if it was there, and puts whatever
    // was in that slot back in the bag
    const { data, error } = await sb.rpc('equip_item', { p_item_id: itemRowId, p_slot: target });
    if (error) {
        console.error('Equip failed:', error.message);
        setShopStatus(/requires level/.test(error.message) ? tf('Bunun için seviye {n} gerekiyor.', { n: itemReqLevel(item) }) : /class cannot/.test(error.message) ? t('Sınıfın bunu kullanamaz.') : t('Kuşanılamadı.'));
        return false;
    }
    const placed = (data && data.equipped_slot) || target;
    worn.forEach(it => { if (it.equipped_slot === placed && it.id !== itemRowId) it.equipped_slot = null; });
    if (data && data.character_id) item.character_id = data.character_id;
    target = placed;
    item.equipped_slot = target;
    if (typeof renderInventory === 'function') renderInventory();
    if (typeof syncLegendaryAura === 'function') syncLegendaryAura();
    if (typeof refreshMyAvatar === 'function') refreshMyAvatar();
    // the equip flourish: on the inventory figure and on my fighter
    const rc = RARITY_DEFS[item.rarity] ? RARITY_DEFS[item.rarity].color : '#ffffff';
    const fig = document.getElementById('inv-figure');
    if (fig) { fig.classList.remove('flourish'); void fig.offsetWidth; fig.style.setProperty('--fc', rc); fig.classList.add('flourish'); }
    if (typeof cgStageDo === 'function') ['player-sprite', 'pvp-my-sprite', 'coop-my-sprite'].forEach(id => cgStageDo(id, 'playFlourish', parseInt(rc.replace('#', ''), 16)));
    if (typeof playSound === 'function') playSound('gold');
    return true;
}

async function unequipItem(itemRowId) {
    let item = currentOwnedItems.find(it => it.id === itemRowId);
    if (!item) return false;
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return false;

    const { error } = await sb.rpc('unequip_item', { p_item_id: itemRowId });
    if (error) { console.error('Unequip failed:', error.message); return false; }
    item.equipped_slot = null;
    if (typeof renderInventory === 'function') renderInventory();
    if (typeof syncLegendaryAura === 'function') syncLegendaryAura();
    if (typeof refreshMyAvatar === 'function') refreshMyAvatar();
    return true;
}

// Bag <-> shared stash (move_item) and lock / unlock (lock_item) - both
// security definer, supabase/schema.sql section 30.
async function moveItem(itemId, to) {
    const { data, error } = await sb.rpc('move_item', { p_item_id: itemId, p_to: to });
    if (error) {
        console.error('move_item failed:', error.message);
        setShopStatus(/full/.test(error.message) ? (to === 'stash' ? t('Ortak depo dolu.') : t('Çantan dolu.')) : t('Taşınamadı.'));
        return false;
    }
    const item = currentOwnedItems.find(it => it.id === itemId);
    if (item && data) item.character_id = data.character_id;
    setShopStatus(to === 'stash' ? t('🏛️ Ortak depoya kondu.') : t('🎒 Çantaya alındı.'));
    return true;
}

async function lockItem(itemId, locked) {
    const { data, error } = await sb.rpc('lock_item', { p_item_id: itemId, p_locked: !!locked });
    if (error) { console.error('lock_item failed:', error.message); return false; }
    const item = currentOwnedItems.find(it => it.id === itemId);
    if (item) item.locked = data ? !!data.locked : !!locked;
    return true;
}

// Death penalty (v1.38, lose_item_on_death): dying in a solo run or losing
// a PvP match destroys one random worn item. `mode` is 'solo' | 'pvp';
// `logFn` writes the line into that mode's log. Returns the lost row.
async function loseItemOnDeath(mode, logFn) {
    if (typeof activeCharacter === 'undefined' || !activeCharacter) return null;
    const { data, error } = await sb.rpc('lose_item_on_death', { p_mode: mode });
    if (error) { console.warn('lose_item_on_death:', error.message); return null; }
    if (!data) { if (logFn) logFn(t('💀 Öldün ama üzerinde kaybedecek eşya yoktu.')); return null; }
    const lost = currentOwnedItems.find(it => it.id === data.id) || data;
    currentOwnedItems = currentOwnedItems.filter(it => it.id !== data.id);
    const info = typeof itemDisplayInfo === 'function' ? itemDisplayInfo(lost) : { name: lost.base_id, emoji: '' };
    const rarity = typeof RARITY_DEFS !== 'undefined' ? RARITY_DEFS[lost.rarity] : null;
    const msg = tf('💀 Ölümün bedeli: {emoji} {name} kayboldu.', { emoji: info.emoji, name: info.name });
    if (logFn) logFn(msg);
    const el = document.createElement('div');
    el.className = 'achievement-toast';
    if (rarity) el.style.borderColor = rarity.color;
    const b = document.createElement('b');
    b.textContent = t('💀 EŞYA KAYBEDİLDİ');
    if (rarity) b.style.color = rarity.color;
    el.append(b, document.createElement('br'), document.createTextNode(`${info.name}${rarity ? ' (' + t(rarity.label) + ')' : ''}`));
    document.body.appendChild(el);
    setTimeout(() => el.classList.add('visible'), 10);
    setTimeout(() => { el.classList.remove('visible'); setTimeout(() => el.remove(), 400); }, 4000);
    if (typeof renderInventory === 'function') renderInventory();
    if (typeof syncLegendaryAura === 'function') syncLegendaryAura();
    if (typeof refreshMyAvatar === 'function') refreshMyAvatar();
    return lost;
}

// --- SCRAP & UPGRADE ---------------------------------------------------------
// Materials had no real source or sink before this - scrapping an unwanted,
// unequipped item is now the main way to earn them (scrap_item, security
// definer - see supabase/schema.sql for why this can't just be a client
// DELETE: there's no DELETE policy on player_items at all).
async function scrapItem(itemId) {
    const { data, error } = await sb.rpc('scrap_item', { p_item_id: itemId });
    if (error) {
        console.error('scrap_item failed:', error.message);
        setShopStatus(error.message.includes('unequip it first') ? t('Önce çıkarman lazım.') : error.message.includes('locked') ? t('Kilitli eşya.') : t('Hurdaya çevrilemedi.'));
        return false;
    }
    currentOwnedItems = currentOwnedItems.filter(it => it.id !== itemId);
    await fetchWallet();
    setShopStatus(tf('🪨 +{val} hammadde kazandın.', { val: data }));
    if (typeof renderInventory === 'function') renderInventory();
    return true;
}

// Same idea as scrapItem, just paying gold (sell_item, security definer)
// instead of materials - see items.js's Sat button.
async function sellItem(itemId) {
    const { data, error } = await sb.rpc('sell_item', { p_item_id: itemId });
    if (error) {
        console.error('sell_item failed:', error.message);
        setShopStatus(error.message.includes('unequip it first') ? t('Önce çıkarman lazım.') : error.message.includes('locked') ? t('Kilitli eşya.') : t('Satılamadı.'));
        return false;
    }
    currentOwnedItems = currentOwnedItems.filter(it => it.id !== itemId);
    await fetchWallet();
    setShopStatus(tf('🪙 +{val} altın kazandın.', { val: data }));
    if (typeof renderInventory === 'function') renderInventory();
    return true;
}

// Sells or scraps many items (inventory.js's bulk mode): one sell_item /
// scrap_item call per item, so the server checks every single one (worn,
// locked, listed, level), a few at a time. One that fails doesn't stop the
// rest; the list is then read again, since a call whose answer got lost
// may still have gone through. Returns { done, failed, gained }.
async function disposeItems(kind, ids, onProgress) {
    const fn = kind === 'scrap' ? 'scrap_item' : 'sell_item';
    const queue = ids.slice(), gone = [], out = { done: 0, failed: 0, gained: 0 };
    const worker = async () => {
        while (queue.length) {
            const id = queue.shift();
            try {
                const { data, error } = await sb.rpc(fn, { p_item_id: id });
                if (error) throw new Error(error.message);
                gone.push(id);
                out.done++;
                out.gained += data || 0;
            } catch (e) {
                console.error(fn + ' failed:', e.message);
                out.failed++;
            }
            if (onProgress) onProgress(out.done + out.failed, ids.length);
        }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    currentOwnedItems = currentOwnedItems.filter(it => gone.indexOf(it.id) === -1);
    try {
        await fetchWallet();
        if (out.failed) await fetchOwnedItems();
    } catch (e) { console.error('refresh after ' + fn + ':', e.message); }
    return out;
}

// Rerolls a procedural item (grey/white/blue only) one rarity tier up -
// same reasoning as purchase_item for why this rolls server-side
// (upgrade_item, security definer) rather than the client supplying its own
// "upgraded" stats.
async function upgradeItem(itemId) {
    const { data, error } = await sb.rpc('upgrade_item', { p_item_id: itemId });
    if (error) {
        console.error('upgrade_item failed:', error.message);
        setShopStatus(error.message.includes('insufficient') ? t('Yeterli altın/hammadde yok.') : t('Geliştirilemedi.'));
        return false;
    }
    let idx = currentOwnedItems.findIndex(it => it.id === itemId);
    if (idx !== -1) currentOwnedItems[idx] = data;
    await fetchWallet();
    let rarity = typeof RARITY_DEFS !== 'undefined' ? RARITY_DEFS[data.rarity] : null;
    setShopStatus(rarity ? tf('{mark} {name} seviyesine yükseltildi!', { mark: rarity.mark, name: t(rarity.name) }) : t('Yükseltildi!'));
    if (typeof renderInventory === 'function') renderInventory();
    return true;
}

// Called after a solo/PvP/co-op victory - rolls one random item (any
// rarity, including the ones the shop never sells) and adds it straight to
// the inventory, unequipped. Shows a toast the same way an achievement does.
// A post-battle drop for the active character: always at its own level (so
// it can always wear what it finds - since v1.39), the floor's depth and a
// boss only nudge the rarity odds. opts: { floor, boss }.
async function awardLootDrop(opts) {
    opts = opts || {};
    const lvl = (typeof activeCharacter !== 'undefined' && activeCharacter) ? activeCharacter.level : 1;
    const cls = selectedClass ? selectedClass.name.toLowerCase() : ((typeof activeCharacter !== 'undefined' && activeCharacter) ? activeCharacter.class_key : null);
    let item = rollLootDrop(currentOwnedItems, { level: lvl, cls, floor: opts.floor || 1, boss: !!opts.boss });
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return null;

    const { data, error } = await sb.from('player_items').insert({
        player_id: user.id, character_id: (typeof activeCharacter !== 'undefined' && activeCharacter) ? activeCharacter.id : null,
        base_id: item.base_id, slot: item.slot,
        rarity: item.rarity, rolled_stats: item.rolled_stats, set_key: item.set_key,
        item_level: item.item_level || 1, req_level: item.req_level || 1
    }).select().single();

    if (error) { console.error('Loot drop insert failed:', error.message); return null; }
    currentOwnedItems.push(data);
    if (typeof renderInventory === 'function') renderInventory();
    if (typeof showLootToast === 'function') showLootToast(item);
    if (typeof cgLootBeam === 'function') cgLootBeam(item.rarity);
    return data;
}

function setShopStatus(text) {
    let el = document.getElementById('shop-status');
    if (el) el.innerText = text;
}

// Top players by gold, via the get_leaderboard security definer function
// (see supabase/schema.sql) - RLS alone would only ever let a client read
// its OWN wallet, so comparing across players needs that one trusted,
// narrowly-scoped read path (display name + gold only, nothing else).
async function fetchLeaderboard(limit) {
    const { data, error } = await sb.rpc('get_leaderboard', { limit_count: limit || 10 });
    if (error) { console.error('Leaderboard fetch failed:', error.message); return []; }
    return data;
}

// The nickname is the account's handle now ("Name#1234", schema.sql
// section 35): set_handle picks the tag and keeps display_name in step.
// There is no client UPDATE policy on players any more.
async function setDisplayName(name) {
    const trimmed = (name || '').trim().replace(/#\d{0,4}$/, '').slice(0, 16);
    if (!trimmed) return 'empty';
    const { error } = await sb.rpc('set_handle', { p_name: trimmed, p_pay: false });
    if (error) {
        console.error('set_handle failed:', error.message);
        if (/invalid/.test(error.message)) return 'inappropriate';
        if (/full/.test(error.message)) return 'taken';
        if (/next free/.test(error.message)) return 'cooldown';
        return 'error';
    }
    if (typeof socialFetchMe === 'function') await socialFetchMe();
    return 'ok';
}

// Shared by every place a player's name is shown alongside their cosmetic
// title (leaderboard, PvP leaderboard, friends list) - see the titles
// section further down for how equipped_title actually gets set.
function titleBadge(equippedTitle) {
    return equippedTitle ? ` <span style="color:var(--accent); font-size:0.75rem;">«${equippedTitle}»</span>` : '';
}

async function renderLeaderboard() {
    let container = document.getElementById('leaderboard-list');
    if (!container) return;
    container.innerHTML = '<p style="color:var(--text-faint); font-size:0.8rem;">' + t('Yükleniyor…') + '</p>';

    let rows = await fetchLeaderboard(10);
    if (rows.length === 0) {
        container.innerHTML = '<p style="color:var(--text-faint); font-size:0.8rem;">' + t('Henüz kimse altın kazanmadı.') + '</p>';
        return;
    }

    container.innerHTML = '';
    rows.forEach((row, i) => {
        let div = document.createElement('div');
        div.className = 'history-item';
        div.innerHTML = `<span class="history-name">#${i + 1} ${row.display_name}${titleBadge(row.equipped_title)}</span><span class="history-stats">🪙 ${row.gold}</span>`;
        container.appendChild(div);
    });
}

// PvP ranked rating (ELO) - see supabase/schema.sql's pvp_ratings table and
// resolve_pvp_match/get_pvp_leaderboard functions for why this needs its own
// security-definer read path, same reasoning as get_leaderboard above.
// Direct select, not the leaderboard RPC - "read own pvp rating" RLS policy
// already allows a client to read its own row, same as fetchWallet.
// Friends list - see supabase/schema.sql's friendships table and
// send_friend_request/respond_friend_request/get_friends_list functions.
// A client can only ever SELECT its own player row, so resolving a typed
// display name into a target player id has to happen inside the trusted
// function, not here.
async function sendFriendRequest(displayName) {
    const trimmed = (displayName || '').trim();
    if (!trimmed) return 'empty';
    const { data, error } = await sb.rpc('send_friend_request', { p_display_name: trimmed });
    if (error) { console.error('send_friend_request failed:', error.message); return 'error'; }
    return data;
}

async function respondFriendRequest(requesterId, accept) {
    const { error } = await sb.rpc('respond_friend_request', { p_requester_id: requesterId, p_accept: accept });
    if (error) { console.error('respond_friend_request failed:', error.message); return false; }
    return true;
}

async function fetchFriendsList() {
    const { data, error } = await sb.rpc('get_friends_list');
    if (error) { console.error('get_friends_list failed:', error.message); return []; }
    return data;
}

async function renderFriendsList() {
    let container = document.getElementById('friends-list');
    if (!container) return;
    container.innerHTML = '<p style="color:var(--text-faint); font-size:0.8rem;">' + t('Yükleniyor…') + '</p>';

    let rows = await fetchFriendsList();
    if (rows.length === 0) {
        container.innerHTML = '<p style="color:var(--text-faint); font-size:0.8rem;">' + t('Henüz arkadaşın yok. Yukarıdan bir takma ad yazıp istek gönder.') + '</p>';
        return;
    }

    container.innerHTML = '';
    rows.forEach(row => {
        let div = document.createElement('div');
        div.className = 'history-item';
        if (row.status === 'accepted') {
            div.innerHTML = `<span class="history-name">${row.display_name}${titleBadge(row.equipped_title)}</span><span class="history-stats"></span>`;
            let chatBtn = document.createElement('button');
            chatBtn.className = 'action-btn';
            chatBtn.style.cssText = 'width:auto; margin:0; padding:4px 10px; font-size:0.75rem;';
            chatBtn.innerText = '💬';
            chatBtn.onclick = () => openConversation(row.friend_id, row.display_name);
            let tradeBtn = document.createElement('button');
            tradeBtn.className = 'action-btn';
            tradeBtn.style.cssText = 'width:auto; margin:0 0 0 4px; padding:4px 10px; font-size:0.75rem;';
            tradeBtn.innerText = '🔄';
            tradeBtn.onclick = () => openTradeComposer(row.friend_id, row.display_name);
            let reportBtn = document.createElement('button');
            reportBtn.className = 'action-btn danger';
            reportBtn.style.cssText = 'width:auto; margin:0 0 0 4px; padding:4px 10px; font-size:0.75rem;';
            reportBtn.innerText = '🚩';
            reportBtn.onclick = () => openReportModal(row.friend_id, row.display_name, 'arkadaş');
            div.querySelector('.history-stats').appendChild(chatBtn);
            div.querySelector('.history-stats').appendChild(tradeBtn);
            div.querySelector('.history-stats').appendChild(reportBtn);
        } else if (row.is_incoming_request) {
            div.innerHTML = `<span class="history-name">${row.display_name}${titleBadge(row.equipped_title)}</span><span class="history-stats"></span>`;
            let acceptBtn = document.createElement('button');
            acceptBtn.className = 'action-btn';
            acceptBtn.style.cssText = 'width:auto; margin:0 0 0 6px; padding:4px 10px; font-size:0.75rem;';
            acceptBtn.innerText = '✔ Kabul Et';
            acceptBtn.onclick = () => respondFriendRequest(row.friend_id, true).then(ok => { if (ok) renderFriendsList(); });
            let declineBtn = document.createElement('button');
            declineBtn.className = 'action-btn quiet';
            declineBtn.style.cssText = 'width:auto; margin:0 0 0 4px; padding:4px 10px; font-size:0.75rem;';
            declineBtn.innerText = '✕';
            declineBtn.onclick = () => respondFriendRequest(row.friend_id, false).then(ok => { if (ok) renderFriendsList(); });
            div.querySelector('.history-stats').appendChild(acceptBtn);
            div.querySelector('.history-stats').appendChild(declineBtn);
        } else {
            div.innerHTML = `<span class="history-name">${row.display_name}${titleBadge(row.equipped_title)}</span><span class="history-stats" style="color:var(--text-faint);">${t('İstek gönderildi…')}</span>`;
        }
        container.appendChild(div);
    });
}

async function submitFriendRequest() {
    let input = document.getElementById('friend-request-input');
    if (!input) return;
    let status = document.getElementById('friends-status');
    let result = await sendFriendRequest(input.value);
    const messages = {
        sent: t('İstek gönderildi!'),
        already_exists: t('Zaten arkadaşsınız ya da istek beklemede.'),
        not_found: t('Bu takma adla bir oyuncu bulunamadı.'),
        empty: t('Önce bir takma ad yaz.'),
        error: 'Bir hata oldu, tekrar dene.'
    };
    if (status) status.innerText = t(messages[result] || messages.error);
    if (result === 'sent') { input.value = ''; renderFriendsList(); }
}

// Guilds - see supabase/schema.sql's guilds/guild_members tables and
// create_guild/join_guild/leave_guild/get_my_guild_roster/get_guild_list
// functions. A player can only ever join/create through those, never a raw
// insert - guild_members has no client insert policy at all.
async function createGuild(name) {
    const trimmed = (name || '').trim().slice(0, 30);
    if (!trimmed) return 'empty';
    const { error } = await sb.rpc('create_guild', { p_name: trimmed });
    if (error) {
        console.error('create_guild failed:', error.message);
        if (error.code === '23505') return 'name_taken';
        if (error.message.includes('already in a guild')) return 'already_in_guild';
        if (error.message.includes('inappropriate')) return 'inappropriate';
        return 'error';
    }
    return 'ok';
}

async function joinGuild(guildId) {
    const { error } = await sb.rpc('join_guild', { p_guild_id: guildId });
    if (error) { console.error('join_guild failed:', error.message); return false; }
    return true;
}

async function leaveGuild() {
    const { error } = await sb.rpc('leave_guild');
    if (error) { console.error('leave_guild failed:', error.message); return false; }
    return true;
}

async function fetchMyGuildRoster() {
    const { data, error } = await sb.rpc('get_my_guild_roster');
    if (error) { console.error('get_my_guild_roster failed:', error.message); return []; }
    return data;
}

async function fetchGuildList() {
    const { data, error } = await sb.rpc('get_guild_list', { limit_count: 20 });
    if (error) { console.error('get_guild_list failed:', error.message); return []; }
    return data;
}

// Reporting - see supabase/schema.sql's reports table and report_player()
// function. Write-only from here on purpose (same as client_errors) - no
// in-app admin view yet, reports are reviewed straight from the Supabase
// dashboard until this project has an actual moderation workflow worth
// building.
let reportTargetId = null;
let reportContext = null;

function openReportModal(targetId, targetName, context) {
    reportTargetId = targetId;
    reportContext = context || null;
    let label = document.getElementById('report-target-label');
    if (label) label.innerText = tf('{name} kullanıcısını şikayet ediyorsun.', { name: targetName });
    let status = document.getElementById('report-status');
    if (status) status.innerText = '';
    let detail = document.getElementById('report-detail-input');
    if (detail) detail.value = '';
    toggleModal('report-modal');
}

async function reportPlayer(targetId, reason, context) {
    const { error } = await sb.rpc('report_player', { p_target_id: targetId, p_reason: reason, p_context: context || null });
    if (error) { console.error('report_player failed:', error.message); return 'error'; }
    return 'ok';
}

async function submitReport() {
    if (!reportTargetId) return;
    let category = document.getElementById('report-reason-select').value;
    let detail = document.getElementById('report-detail-input').value.trim();
    let reason = detail ? `${category}: ${detail}` : category;
    let status = document.getElementById('report-status');
    let result = await reportPlayer(reportTargetId, reason, reportContext);
    if (status) status.innerText = result === 'ok' ? t('Şikayetin alındı, teşekkürler.') : t('Bir hata oldu, tekrar dene.');
    if (result === 'ok') setTimeout(() => toggleModal('report-modal'), 1200);
}

async function renderGuildPanel() {
    let container = document.getElementById('guild-panel');
    if (!container) return;
    container.innerHTML = '<p style="color:var(--text-faint); font-size:0.8rem;">' + t('Yükleniyor…') + '</p>';

    let roster = await fetchMyGuildRoster();
    if (roster.length > 0) {
        const { data: { user } } = await sb.auth.getUser();
        container.innerHTML = `
            <h4 style="margin:0 0 4px;">${roster[0].guild_name}</h4>
            <p style="font-size:0.8rem; color:var(--text-dim);">${tf('{n} üye', { n: roster.length })}</p>
            <div id="guild-roster-rows"></div>
            <button class="action-btn danger" style="width:100%; margin-top:10px;" onclick="handleLeaveGuild()">${t('Loncadan Ayrıl')}</button>
        `;
        let rowsContainer = document.getElementById('guild-roster-rows');
        roster.forEach(r => {
            let div = document.createElement('div');
            div.className = 'history-item';
            div.innerHTML = `<span class="history-name">${r.role === 'owner' ? '👑 ' : ''}${r.display_name}</span><span class="history-stats"></span>`;
            if (user && r.player_id !== user.id) {
                let reportBtn = document.createElement('button');
                reportBtn.className = 'action-btn danger';
                reportBtn.style.cssText = 'width:auto; margin:0; padding:4px 10px; font-size:0.75rem;';
                reportBtn.innerText = '🚩';
                reportBtn.onclick = () => openReportModal(r.player_id, r.display_name, 'lonca');
                div.querySelector('.history-stats').appendChild(reportBtn);
            }
            rowsContainer.appendChild(div);
        });
        return;
    }

    let guilds = await fetchGuildList();
    container.innerHTML = `
        <div style="display:flex; gap:6px; margin-bottom:10px;">
            <input id="guild-name-input" type="text" placeholder="${t('Yeni lonca adı')}" maxlength="30" style="flex:1; box-sizing:border-box; padding:8px; border-radius:6px; border:1px solid #555; background:rgba(0,0,0,0.3); color:#fff;">
            <button class="action-btn" style="width:auto; margin:0;" onclick="handleCreateGuild()">${t('Kur')}</button>
        </div>
        <p id="guild-status" style="font-size:0.75rem; color:var(--accent); min-height:1.1em;"></p>
        <p style="font-size:0.8rem; color:var(--text-dim); margin-top:10px;">${t('— veya mevcut bir loncaya katıl —')}</p>
        <div id="guild-browse-list"></div>
    `;
    let browseList = document.getElementById('guild-browse-list');
    if (guilds.length === 0) {
        browseList.innerHTML = '<p style="color:var(--text-faint); font-size:0.8rem;">' + t('Henüz hiç lonca kurulmamış.') + '</p>';
    } else {
        guilds.forEach(g => {
            let div = document.createElement('div');
            div.className = 'history-item';
            div.innerHTML = `<span class="history-name">${g.name}</span><span class="history-stats"></span>`;
            let joinBtn = document.createElement('button');
            joinBtn.className = 'action-btn';
            joinBtn.style.cssText = 'width:auto; margin:0; padding:4px 10px; font-size:0.75rem;';
            joinBtn.innerText = tf('Katıl ({n})', { n: g.member_count });
            joinBtn.onclick = () => joinGuild(g.guild_id).then(ok => { if (ok) renderGuildPanel(); });
            div.querySelector('.history-stats').appendChild(joinBtn);
            browseList.appendChild(div);
        });
    }
}

async function handleCreateGuild() {
    let input = document.getElementById('guild-name-input');
    if (!input) return;
    let status = document.getElementById('guild-status');
    let result = await createGuild(input.value);
    const messages = {
        ok: 'Lonca kuruldu!',
        name_taken: t('Bu isim zaten alınmış.'),
        already_in_guild: t('Zaten bir loncadasın.'),
        empty: t('Önce bir isim yaz.'),
        inappropriate: t('Bu isim kullanılamaz, başka bir isim dene.'),
        error: 'Bir hata oldu, tekrar dene.'
    };
    if (status) status.innerText = t(messages[result] || messages.error);
    if (result === 'ok') renderGuildPanel();
}

async function handleLeaveGuild() {
    let ok = await leaveGuild();
    if (ok) renderGuildPanel();
}

// Direct messages, friends-only - see supabase/schema.sql's direct_messages
// table and send_direct_message/get_conversation functions. Polled every 3s
// while a conversation is open (same "simple polling over Realtime infra"
// choice as PvP quick match) rather than a postgres_changes subscription,
// which would need the user to separately enable replication on this table
// in the Supabase dashboard - not worth that extra manual step for a first
// cut.
let dmActiveFriendId = null;
let dmPollInterval = null;

async function sendDirectMessage(receiverId, body) {
    const trimmed = (body || '').trim().slice(0, 500);
    if (!trimmed) return false;
    const { error } = await sb.rpc('send_direct_message', { p_receiver_id: receiverId, p_body: trimmed });
    if (error) { console.error('send_direct_message failed:', error.message); return false; }
    return true;
}

async function fetchConversation(friendId) {
    const { data, error } = await sb.rpc('get_conversation', { p_friend_id: friendId, limit_count: 50 });
    if (error) { console.error('get_conversation failed:', error.message); return []; }
    return data;
}

function openConversation(friendId, displayName) {
    dmActiveFriendId = friendId;
    document.getElementById('friends-roster-view').style.display = 'none';
    document.getElementById('friend-chat-view').style.display = 'block';
    document.getElementById('friend-chat-name').innerText = displayName;

    renderConversation();
    if (dmPollInterval) clearInterval(dmPollInterval);
    dmPollInterval = setInterval(renderConversation, 3000);
}

function closeConversation() {
    dmActiveFriendId = null;
    if (dmPollInterval) { clearInterval(dmPollInterval); dmPollInterval = null; }
    document.getElementById('friend-chat-view').style.display = 'none';
    document.getElementById('friends-roster-view').style.display = 'block';
}

async function renderConversation() {
    if (!dmActiveFriendId) return;
    let container = document.getElementById('chat-messages');
    if (!container) return;

    let { data: { user } } = await sb.auth.getUser();
    let myId = user ? user.id : null;

    let messages = await fetchConversation(dmActiveFriendId);
    if (messages.length === 0) {
        container.innerHTML = '<p style="color:var(--text-faint); font-size:0.8rem; text-align:center;">' + t('Henüz mesaj yok - ilk mesajı sen gönder.') + '</p>';
        return;
    }

    // get_conversation returns newest-first (for the limit to keep the most
    // RECENT 50, not the oldest 50) - reversed here so the chat reads
    // top-to-bottom in the order it was actually written.
    container.innerHTML = [...messages].reverse().map(m => {
        let mine = m.sender_id === myId;
        return `<div style="text-align:${mine ? 'right' : 'left'}; margin-bottom:6px;">
            <span style="display:inline-block; max-width:80%; padding:6px 10px; border-radius:10px; font-size:0.85rem; background:${mine ? '#2980b9' : '#444'}; color:#fff;">${m.body.replace(/</g, '&lt;')}</span>
        </div>`;
    }).join('');
    container.scrollTop = container.scrollHeight;
}

async function submitChatMessage() {
    let input = document.getElementById('chat-input');
    if (!input || !dmActiveFriendId) return;
    let ok = await sendDirectMessage(dmActiveFriendId, input.value);
    if (ok) { input.value = ''; renderConversation(); }
}

// Cosmetic titles - see supabase/schema.sql's get_available_titles/
// set_equipped_title functions. Eligibility is computed server-side off
// data that already exists (PvP rating, gold, friendships, guild
// ownership) - nothing here tracks "unlocked" state itself, it's always
// re-derived live, so a title that becomes newly available (or newly
// unavailable, if that ever mattered) just shows up correctly next time
// this list is fetched.
async function fetchAvailableTitles() {
    const { data, error } = await sb.rpc('get_available_titles');
    if (error) { console.error('get_available_titles failed:', error.message); return []; }
    return data;
}

async function setEquippedTitle(title) {
    const { error } = await sb.rpc('set_equipped_title', { p_title: title });
    if (error) { console.error('set_equipped_title failed:', error.message); return false; }
    return true;
}

async function renderTitlesPanel() {
    let container = document.getElementById('titles-list');
    if (!container) return;
    container.innerHTML = '<p style="color:var(--text-faint); font-size:0.8rem;">' + t('Yükleniyor…') + '</p>';

    let titles = await fetchAvailableTitles();
    if (titles.length === 0) {
        container.innerHTML = '<p style="color:var(--text-faint); font-size:0.8rem;">' + t('Unvanlar yüklenemedi.') + '</p>';
        return;
    }

    container.innerHTML = '';
    let noneDiv = document.createElement('div');
    noneDiv.className = 'history-item';
    noneDiv.innerHTML = `<span class="history-name">${t('Yok (unvansız)')}</span><span class="history-stats"></span>`;
    let noneBtn = document.createElement('button');
    noneBtn.className = 'action-btn';
    noneBtn.style.cssText = 'width:auto; margin:0; padding:4px 10px; font-size:0.75rem;';
    noneBtn.innerText = t('Kaldır');
    noneBtn.onclick = () => setEquippedTitle(null).then(ok => { if (ok) renderTitlesPanel(); });
    noneDiv.querySelector('.history-stats').appendChild(noneBtn);
    container.appendChild(noneDiv);

    titles.forEach(t => {
        let div = document.createElement('div');
        div.className = 'history-item';
        div.innerHTML = `<span class="history-name">${t.unlocked ? t.title : `🔒 ${t.title}`}</span><span class="history-stats" style="color:var(--text-faint); font-size:0.75rem;">${t.description}</span>`;
        if (t.unlocked) {
            let equipBtn = document.createElement('button');
            equipBtn.className = 'action-btn';
            equipBtn.style.cssText = 'width:auto; margin:0; padding:4px 10px; font-size:0.75rem;';
            equipBtn.innerText = t('Kuşan');
            equipBtn.onclick = () => setEquippedTitle(t.title).then(ok => { if (ok) renderTitlesPanel(); });
            div.querySelector('.history-stats').replaceWith(equipBtn);
        }
        container.appendChild(div);
    });
}

async function fetchMyPvpRating() {
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return null;
    const { data, error } = await sb.from('pvp_ratings').select('rating, wins, losses').eq('player_id', user.id).maybeSingle();
    if (error) { console.error('PvP rating fetch failed:', error.message); return null; }
    return data || { rating: 1000, wins: 0, losses: 0 };
}

async function fetchPvpLeaderboard(limit) {
    const { data, error } = await sb.rpc('get_pvp_leaderboard', { limit_count: limit || 10 });
    if (error) { console.error('PvP leaderboard fetch failed:', error.message); return []; }
    return data;
}

// Called only by the WINNING client right after a match ends (pvp.js) - the
// same "one authoritative caller" rule already used for the betrayal
// currency steal (pvpResolveBetrayalPayoutIfNeeded). Never called by the
// loser, so there's no risk of the same match being scored twice.
async function resolvePvpMatch(loserId) {
    const { data, error } = await sb.rpc('resolve_pvp_match', { p_loser_id: loserId });
    if (error) { console.error('resolve_pvp_match failed:', error.message); return null; }
    return data[0];
}

async function renderPvpLeaderboard() {
    let container = document.getElementById('pvp-leaderboard-list');
    if (!container) return;
    container.innerHTML = '<p style="color:var(--text-faint); font-size:0.8rem;">' + t('Yükleniyor…') + '</p>';

    let rows = await fetchPvpLeaderboard(10);
    if (rows.length === 0) {
        container.innerHTML = '<p style="color:var(--text-faint); font-size:0.8rem;">' + t('Henüz derecelendirilmiş bir PvP maçı oynanmadı.') + '</p>';
        return;
    }

    container.innerHTML = '';
    rows.forEach((row, i) => {
        let div = document.createElement('div');
        div.className = 'history-item';
        div.innerHTML = `<span class="history-name">#${i + 1} ${row.display_name}${titleBadge(row.equipped_title)}</span><span class="history-stats">🎖️ ${row.rating} (${row.wins}G/${row.losses}K)</span>`;
        container.appendChild(div);
    });
}

async function submitDisplayName() {
    let input = document.getElementById('display-name-input');
    if (!input) return;
    let result = await setDisplayName(input.value);
    let status = document.getElementById('leaderboard-name-status');
    const messages = { ok: t('Kaydedildi!'), taken: t('Bu isim zaten alınmış, başka bir isim dene.'), empty: t('Önce bir isim yaz.'), inappropriate: t('Bu isim kullanılamaz, başka bir isim dene.'), cooldown: t('Adını 30 günde bir ücretsiz değiştirebilirsin (Posta Kulesi\'nden altınla da olur).'), error: t('Kaydedilemedi.') };
    if (status) status.innerText = t(messages[result] || messages.error);
    if (result === 'ok') renderLeaderboard();
}

function updateWalletUI() {
    if (!currentWallet) return;
    // Two separate displays (Loot/Stats modal, Shop modal) show the same
    // numbers under different element ids - update whichever are present.
    ['wallet-gold', 'wallet-gold-shop'].forEach(id => { let el = document.getElementById(id); if (el) el.innerText = currentWallet.gold; });
    if (typeof markShopPrices === 'function') markShopPrices();
    ['wallet-materials', 'wallet-materials-shop'].forEach(id => { let el = document.getElementById(id); if (el) el.innerText = currentWallet.materials; });
}

function setWalletStatus(text) {
    let el = document.getElementById('wallet-status');
    if (el) el.innerText = text;
}

// --- ANALYTICS ---------------------------------------------------------------
// Write-only, best-effort - never awaited by a caller and never allowed to
// throw into gameplay code (see the try/catch below). Exists purely so
// future roadmap decisions (which class/mode gets played, where a run
// tends to end, which items get bought) can be based on real player
// behavior - see supabase/schema.sql's analytics_events, which has no
// SELECT policy at all (dashboard/service-role read only, same as
// client_errors).
function trackEvent(eventName, eventData) {
    if (typeof sb === 'undefined') return;
    try {
        sb.auth.getUser().then(({ data }) => {
            sb.from('analytics_events').insert({
                player_id: data && data.user ? data.user.id : null,
                event_name: eventName,
                event_data: eventData || {}
            }).then(() => {}, () => {});
        }, () => {});
    } catch (e) { /* telemetry is never worth breaking gameplay over */ }
}

// --- DAILY LOGIN REWARD ----------------------------------------------------
// Read-only fetch for "can I claim today" UI state - claim_daily_reward()
// (supabase/schema.sql) is the only thing that ever actually writes
// last_claim_date/streak_count, this just informs the button's label before
// the player clicks it. Comparing against the CLIENT's own local date is an
// approximation (a player exactly at midnight in a timezone that disagrees
// with the server's could see a stale "claim" button for a few minutes) -
// acceptable for a casual reward, and claim_daily_reward() itself is the
// real source of truth regardless (a stale button just means the RPC call
// fails with "already claimed today" instead of the button never appearing).
let currentDailyLogin = null;

async function fetchDailyLoginStatus() {
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return null;

    const { data, error } = await sb.from('daily_login').select('last_claim_date, streak_count').eq('player_id', user.id).maybeSingle();
    if (error) { console.error('Daily login fetch failed:', error.message); return null; }

    currentDailyLogin = data; // null if never claimed before - that's a valid "claim available" state
    if (typeof updateDailyLoginUI === 'function') updateDailyLoginUI();
    return data;
}

async function claimDailyReward() {
    const { data, error } = await sb.rpc('claim_daily_reward');
    if (error) {
        console.error('claim_daily_reward failed:', error.message);
        return { ok: false, alreadyClaimed: error.message.includes('already claimed') };
    }

    const result = data[0];
    currentWallet = currentWallet ? { ...currentWallet, gold: result.new_gold } : { gold: result.new_gold, materials: 0 };
    updateWalletUI();
    await fetchDailyLoginStatus();
    return { ok: true, streak: result.new_streak, reward: result.reward_gold };
}

function dailyLoginCanClaimToday() {
    if (!currentDailyLogin || !currentDailyLogin.last_claim_date) return true;
    let todayStr = new Date().toISOString().slice(0, 10);
    return currentDailyLogin.last_claim_date !== todayStr;
}

function updateDailyLoginUI() {
    let canClaim = dailyLoginCanClaimToday();
    let streak = currentDailyLogin ? currentDailyLogin.streak_count : 0;
    let streakEl = document.getElementById('daily-login-streak');
    let btn = document.getElementById('daily-login-claim-btn');
    let topBarBtn = document.getElementById('daily-login-btn');
    if (streakEl) streakEl.innerText = tf('Seri: {n} gün', { n: streak });
    if (btn) {
        btn.disabled = !canClaim;
        btn.innerText = canClaim ? t('Ödülü Al') : t('Bugün zaten aldın, yarın gel!');
        btn.style.opacity = canClaim ? '1' : '0.6';
    }
    // A quiet dot on the top-bar button so a claimable reward is noticeable
    // without having to open the modal first.
    if (topBarBtn) topBarBtn.innerHTML = canClaim ? t('🎁 Günlük Ödül') + ' <span style="color:#e74c3c;">●</span>' : t('🎁 Günlük Ödül');
}

// --- DAILY QUESTS ------------------------------------------------------------
// Three fixed quests (same for everyone, no rotation), each a single
// real-gameplay-event claim rather than a tracked counter - see
// supabase/schema.sql's claim_daily_quest for why. Trigger call sites live
// in game.js (boss kill, useUltimate), pvp.js (match win, pvpUseUltimate)
// and coop.js (boss kill, coopUseUltimate) - all three modes share the same
// three quest keys, so winning any of them (or using any class's ult in any
// mode) can complete a quest.
const DAILY_QUEST_DEFS = {
    kill_boss: { label: 'Bir boss öldür', emoji: '👹' },
    win_pvp: { label: 'Bir PvP maçı kazan', emoji: '🗡️' },
    use_ultimate: { label: 'Bir Ultimate kullan', emoji: '✨' }
};
let currentDailyQuests = {}; // { quest_key: true } for ones already claimed today

async function fetchDailyQuestStatus() {
    // Render the static quest list immediately from whatever
    // currentDailyQuests already holds (empty on first call, meaning "all
    // pending") - the list showing up right away, correct or not yet
    // confirmed, beats staying blank while the network round trip is in
    // flight or if it fails outright.
    if (typeof updateDailyQuestUI === 'function') updateDailyQuestUI();

    const { data: { user } } = await sb.auth.getUser();
    if (!user) return;
    let todayStr = new Date().toISOString().slice(0, 10);

    const { data, error } = await sb.from('daily_quests').select('quest_key').eq('player_id', user.id).eq('quest_date', todayStr);
    if (error) { console.error('Daily quest fetch failed:', error.message); return; }

    currentDailyQuests = {};
    (data || []).forEach(row => { currentDailyQuests[row.quest_key] = true; });
    if (typeof updateDailyQuestUI === 'function') updateDailyQuestUI();
}

// Called from the actual gameplay moment (boss kill / PvP win / ult use) in
// all three modes - silent and best-effort. A player who already claimed
// today just sees nothing happen, which is correct; the local
// currentDailyQuests check skips the round trip entirely once claimed this
// session, same as economy.js's other "don't bother the network for
// something we already know" checks.
async function claimDailyQuest(questKey) {
    if (currentDailyQuests[questKey]) return;
    const { data, error } = await sb.rpc('claim_daily_quest', { p_quest_key: questKey });
    if (error) { console.error('claim_daily_quest failed:', error.message); return; }

    const result = data[0];
    currentDailyQuests[questKey] = true;
    if (typeof updateDailyQuestUI === 'function') updateDailyQuestUI();

    if (!result.already_claimed) {
        await fetchWallet();
        let def = DAILY_QUEST_DEFS[questKey];
        let el = document.createElement('div');
        el.className = 'achievement-toast';
        el.innerHTML = tf('<b>{emoji} {title}</b><br>{label} (+{gold} 🪙)', { emoji: def.emoji, title: t('GÖREV TAMAMLANDI'), label: t(def.label), gold: result.quest_gold });
        document.body.appendChild(el);
        setTimeout(() => el.classList.add('visible'), 10);
        setTimeout(() => { el.classList.remove('visible'); setTimeout(() => el.remove(), 400); }, 3500);
    }
}

function updateDailyQuestUI() {
    let container = document.getElementById('daily-quest-list');
    if (!container) return;
    container.innerHTML = Object.keys(DAILY_QUEST_DEFS).map(key => {
        let def = DAILY_QUEST_DEFS[key];
        let done = !!currentDailyQuests[key];
        return `<div class="manual-tile" style="opacity:${done ? '0.6' : '1'};">
            <span class="manual-icon">${done ? '✅' : def.emoji}</span>
            <div class="manual-desc"><b>${t(def.label)}</b>${done ? t('Tamamlandı (+15 🪙)') : t('Beklemede')}</div>
        </div>`;
    }).join('');
}

async function handleClaimDailyReward() {
    let result = await claimDailyReward();
    let status = document.getElementById('daily-login-status');
    if (!result.ok) {
        if (status) status.innerText = result.alreadyClaimed ? t('Bugün zaten aldın, yarın tekrar gel!') : t('Bir hata oldu, tekrar dene.');
        return;
    }
    if (status) status.innerText = tf('+{gold} 🪙 kazandın! ({streak}. gün serisi)', { gold: result.reward, streak: result.streak });
}

async function initEconomy() {
    setWalletStatus(t('Bağlanıyor…'));
    const session = await ensureSession();
    // Flush whatever logClientError (index.html) queued before `sb` existed -
    // that queue is the only reason any error from before this point isn't
    // already lost. Runs regardless of whether the session succeeded, since
    // a failed session is itself exactly the kind of thing worth reporting.
    if (window.__pendingClientErrors && window.__pendingClientErrors.length) {
        const pending = window.__pendingClientErrors;
        window.__pendingClientErrors = [];
        pending.forEach(entry => sb.from('client_errors').insert(entry).then(() => {}, () => {}));
    }
    if (!session) { if (typeof charShowServerDown === 'function') charShowServerDown(); return; }
    // characters first: the wallet, items and talents are the active one's
    if (typeof initCharacters === 'function') await initCharacters();
    await fetchWallet();
    await fetchOwnedItems();
    await fetchDailyLoginStatus();
    await fetchDailyQuestStatus();
    if (typeof fetchAchievements === 'function') await fetchAchievements();
    if (typeof socialInit === 'function') socialInit();
}

// Item trading (friends only) - see supabase/schema.sql's trade_offers
// table and create_trade_offer/respond_trade_offer/cancel_trade_offer/
// get_my_trade_offers/get_friend_items functions. Every mutation goes
// through one of those (never a raw client insert/update on trade_offers
// or player_items.player_id) since accepting a trade has to atomically
// move state between TWO different players' rows - exactly the kind of
// thing this codebase's RLS can only ever reason about one row at a time.
let tradeTargetFriendId = null;

function tradeItemLabel(item) {
    if (!item) return null;
    let info = itemDisplayInfo(item);
    let rarity = RARITY_DEFS[item.rarity];
    return `${info.emoji} ${info.name} <span style="color:${rarity ? rarity.color : '#fff'}">(${rarity ? rarity.label : item.rarity})</span> · 💎${itemPower(item)}`;
}

async function fetchFriendItems(friendId) {
    const { data, error } = await sb.rpc('get_friend_items', { p_friend_id: friendId });
    if (error) { console.error('get_friend_items failed:', error.message); return []; }
    return data;
}

async function createTradeOffer(toPlayer, offerItemId, requestItemId, offerGold, requestGold) {
    const { data, error } = await sb.rpc('create_trade_offer', {
        p_to_player: toPlayer,
        p_offer_item_id: offerItemId || null,
        p_request_item_id: requestItemId || null,
        p_offer_gold: offerGold || 0,
        p_request_gold: requestGold || 0
    });
    if (error) { console.error('create_trade_offer failed:', error.message); return null; }
    return data;
}

async function respondTradeOffer(offerId, accept) {
    const { error } = await sb.rpc('respond_trade_offer', { p_offer_id: offerId, p_accept: accept });
    if (error) { console.error('respond_trade_offer failed:', error.message); return { ok: false, message: error.message }; }
    return { ok: true };
}

async function cancelTradeOffer(offerId) {
    const { error } = await sb.rpc('cancel_trade_offer', { p_offer_id: offerId });
    if (error) { console.error('cancel_trade_offer failed:', error.message); return false; }
    return true;
}

async function fetchMyTradeOffers() {
    const { data, error } = await sb.rpc('get_my_trade_offers');
    if (error) { console.error('get_my_trade_offers failed:', error.message); return []; }
    return data;
}

function openTradeComposer(friendId, friendName) {
    tradeTargetFriendId = friendId;
    document.getElementById('friends-roster-view').style.display = 'none';
    document.getElementById('trade-compose-view').style.display = 'block';
    document.getElementById('trade-compose-name').innerText = friendName;
    document.getElementById('trade-compose-status').innerText = '';
    renderTradeComposer();
}

function closeTradeComposer() {
    tradeTargetFriendId = null;
    document.getElementById('trade-compose-view').style.display = 'none';
    document.getElementById('friends-roster-view').style.display = 'block';
}

async function renderTradeComposer() {
    let myItems = currentOwnedItems.filter(i => !i.equipped_slot);
    let theirItems = await fetchFriendItems(tradeTargetFriendId);

    let myOptions = '<option value="">' + t('— eşya yok, sadece altın —') + '</option>' +
        myItems.map(i => `<option value="${i.id}">${itemDisplayInfo(i).emoji} ${itemDisplayInfo(i).name} (${RARITY_DEFS[i.rarity] ? RARITY_DEFS[i.rarity].label : i.rarity}) 💎${itemPower(i)}</option>`).join('');
    let theirOptions = '<option value="">' + t('— eşya yok, sadece altın —') + '</option>' +
        theirItems.map(i => `<option value="${i.id}">${itemDisplayInfo(i).emoji} ${itemDisplayInfo(i).name} (${RARITY_DEFS[i.rarity] ? RARITY_DEFS[i.rarity].label : i.rarity}) 💎${itemPower(i)}</option>`).join('');

    document.getElementById('trade-my-item-select').innerHTML = myOptions;
    document.getElementById('trade-their-item-select').innerHTML = theirOptions;
}

async function submitTradeOffer() {
    let myItemId = document.getElementById('trade-my-item-select').value || null;
    let theirItemId = document.getElementById('trade-their-item-select').value || null;
    let myGold = parseInt(document.getElementById('trade-my-gold-input').value, 10) || 0;
    let theirGold = parseInt(document.getElementById('trade-their-gold-input').value, 10) || 0;
    let status = document.getElementById('trade-compose-status');

    if (!myItemId && myGold <= 0) {
        if (status) status.innerText = t('En az bir eşya ya da altın teklif etmelisin.');
        return;
    }

    let offerId = await createTradeOffer(tradeTargetFriendId, myItemId, theirItemId, myGold, theirGold);
    if (offerId) {
        if (status) status.innerText = t('Teklif gönderildi!');
        setTimeout(closeTradeComposer, 1000);
    } else {
        if (status) status.innerText = t('Teklif gönderilemedi, tekrar dene.');
    }
}

async function renderTradeOffers() {
    let container = document.getElementById('trade-offers-list');
    if (!container) return;
    container.innerHTML = '<p style="color:var(--text-faint); font-size:0.8rem;">' + t('Yükleniyor…') + '</p>';

    let offers = await fetchMyTradeOffers();
    if (offers.length === 0) {
        container.innerHTML = '<p style="color:var(--text-faint); font-size:0.8rem;">Bekleyen bir takas teklifin yok.</p>';
        return;
    }

    container.innerHTML = '';
    offers.forEach(o => {
        let offerSide = o.offer_item_id
            ? tradeItemLabel({ base_id: o.offer_base_id, slot: o.offer_slot, rarity: o.offer_rarity, rolled_stats: o.offer_rolled_stats, set_key: o.offer_set_key })
            : null;
        let requestSide = o.request_item_id
            ? tradeItemLabel({ base_id: o.request_base_id, slot: o.request_slot, rarity: o.request_rarity, rolled_stats: o.request_rolled_stats, set_key: o.request_set_key })
            : null;
        let offerText = [offerSide, o.offer_gold > 0 ? `🪙 ${o.offer_gold}` : null].filter(Boolean).join(' + ') || '—';
        let requestText = [requestSide, o.request_gold > 0 ? `🪙 ${o.request_gold}` : null].filter(Boolean).join(' + ') || '—';

        let div = document.createElement('div');
        div.className = 'history-item';
        div.style.cssText = 'flex-direction:column; align-items:flex-start; gap:4px;';
        div.innerHTML = `
            <span class="history-name">${o.direction === 'incoming' ? '📥' : '📤'} ${o.counterparty_name}</span>
            <span style="font-size:0.75rem; color:var(--text-dim);">${tf('Verilen: {offer} → İstenen: {request}', { offer: offerText, request: requestText })}</span>
        `;
        let btnRow = document.createElement('div');
        btnRow.style.cssText = 'display:flex; gap:6px; margin-top:4px;';
        if (o.direction === 'incoming') {
            let acceptBtn = document.createElement('button');
            acceptBtn.className = 'action-btn';
            acceptBtn.style.cssText = 'width:auto; margin:0; padding:4px 10px; font-size:0.75rem;';
            acceptBtn.innerText = '✔ Kabul Et';
            acceptBtn.onclick = () => respondTradeOffer(o.id, true).then(result => {
                if (result.ok) { renderTradeOffers(); if (typeof fetchOwnedItems === 'function') fetchOwnedItems(); if (typeof fetchWallet === 'function') fetchWallet(); }
                else alert(t('Takas başarısız: ') + result.message);
            });
            let declineBtn = document.createElement('button');
            declineBtn.className = 'action-btn quiet';
            declineBtn.style.cssText = 'width:auto; margin:0; padding:4px 10px; font-size:0.75rem;';
            declineBtn.innerText = 'Reddet';
            declineBtn.onclick = () => respondTradeOffer(o.id, false).then(() => renderTradeOffers());
            btnRow.appendChild(acceptBtn);
            btnRow.appendChild(declineBtn);
        } else {
            let cancelBtn = document.createElement('button');
            cancelBtn.className = 'action-btn danger';
            cancelBtn.style.cssText = 'width:auto; margin:0; padding:4px 10px; font-size:0.75rem;';
            cancelBtn.innerText = t('İptal Et');
            cancelBtn.onclick = () => cancelTradeOffer(o.id).then(ok => { if (ok) renderTradeOffers(); });
            btnRow.appendChild(cancelBtn);
        }
        div.appendChild(btnRow);
        container.appendChild(div);
    });
}

// Seasonal events - see supabase/schema.sql's seasonal_event_claims table
// and claim_seasonal_event/get_active_seasonal_events functions. An
// event's actual window is a hardcoded date check server-side (this file
// has no admin/config mechanism), so this banner is a display convenience
// only - hiding it a day early or showing it a day late would be a UI bug,
// never a way to claim outside the real window, since claim_seasonal_event
// re-checks the same dates itself.
async function fetchActiveSeasonalEvents() {
    const { data, error } = await sb.rpc('get_active_seasonal_events');
    if (error) { console.error('get_active_seasonal_events failed:', error.message); return []; }
    return data;
}

async function claimSeasonalEvent(eventKey) {
    const { data, error } = await sb.rpc('claim_seasonal_event', { p_event_key: eventKey });
    if (error) { console.error('claim_seasonal_event failed:', error.message); return null; }
    return data;
}

async function renderSeasonalEventBanner() {
    let container = document.getElementById('seasonal-event-banner');
    if (!container) return;

    let events = await fetchActiveSeasonalEvents();
    if (events.length === 0) { container.style.display = 'none'; container.innerHTML = ''; return; }

    let ev = events[0];
    container.style.display = 'flex';
    if (ev.already_claimed) {
        container.innerHTML = tf('<span>🎉 {name} - katıldın!</span>', { name: ev.name });
    } else {
        container.innerHTML = `
            <span>🎉 ${ev.name}: ${ev.description}</span>
            <button class="action-btn" style="width:auto; margin:0; padding:4px 10px; font-size:0.75rem;" onclick="handleClaimSeasonalEvent('${ev.event_key}')">${t('Katıl')}</button>
        `;
    }
}

async function handleClaimSeasonalEvent(eventKey) {
    let gold = await claimSeasonalEvent(eventKey);
    if (gold !== null) {
        if (typeof fetchWallet === 'function') await fetchWallet();
        if (typeof log === 'function') log(tf('Etkinliğe katıldın! +{gold} altın kazandın.', { gold }), 'log-turn');
    }
    renderSeasonalEventBanner();
}

// Talent tree - see supabase/schema.sql's player_talents/talent_defs
// tables and get_talent_status/learn_talent functions. currentLearnedTalents
// (game.js) is what rebuildTileStats() actually reads - this fetch is what
// keeps it in sync with the server.
async function fetchTalentStatus() {
    const { data, error } = await sb.rpc('get_talent_status');
    if (error) { console.error('get_talent_status failed:', error.message); return null; }
    let row = data[0];
    if (typeof currentLearnedTalents !== 'undefined') {
        currentLearnedTalents = row.learned_ids || [];
        if (typeof rebuildTileStats === 'function') rebuildTileStats();
    }
    return row;
}

async function learnTalent(talentId) {
    const { error } = await sb.rpc('learn_talent', { p_talent_id: talentId });
    if (error) { console.error('learn_talent failed:', error.message); return false; }
    return true;
}

async function renderTalentsPanel() {
    let container = document.getElementById('talents-list');
    if (!container) return;
    container.innerHTML = '<p style="color:var(--text-faint); font-size:0.8rem;">' + t('Yükleniyor…') + '</p>';

    let status = await fetchTalentStatus();
    if (!status) { container.innerHTML = '<p style="color:var(--text-faint); font-size:0.8rem;">' + t('Yüklenemedi.') + '</p>'; return; }

    let available = status.earned_points - status.spent_points;
    container.innerHTML = '';
    let header = document.createElement('p');
    header.style.cssText = 'font-size:0.85rem; color:var(--accent); margin-bottom:8px;';
    header.innerText = tf('Kullanılabilir Puan: {n} (bu karakterin her 5 seviyesinde 1 puan, 50. seviyeden sonra her ustalık puanında 1 puan)', { n: available });
    container.appendChild(header);

    Object.entries(TALENT_CATALOG).forEach(([id, def]) => {
        let learned = (status.learned_ids || []).includes(id);
        let div = document.createElement('div');
        div.className = 'history-item';
        div.innerHTML = `<span class="history-name">${def.emoji} ${def.name}${learned ? ' ✅' : ''}</span><span class="history-stats" style="color:var(--text-faint); font-size:0.75rem;">${def.desc}</span>`;
        if (!learned && available > 0) {
            let learnBtn = document.createElement('button');
            learnBtn.className = 'action-btn';
            learnBtn.style.cssText = 'width:auto; margin:0; padding:4px 10px; font-size:0.75rem;';
            learnBtn.innerText = t('Öğren (1 puan)');
            learnBtn.onclick = () => learnTalent(id).then(ok => { if (ok) renderTalentsPanel(); });
            div.querySelector('.history-stats').replaceWith(learnBtn);
        }
        container.appendChild(div);
    });
}

// Prestige - see supabase/schema.sql's prestige_reset function and
// players.prestige_level column. currentPrestigeLevel is what
// goldRewardForKill (game.js) actually reads; "read own player row"
// (players' existing RLS policy) is enough to fetch it directly, no new
// RPC needed for that half.
let currentPrestigeLevel = 0;
const PRESTIGE_GOLD_THRESHOLD = 1000;

async function fetchPrestigeLevel() {
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return currentPrestigeLevel;
    const { data, error } = await sb.from('players').select('prestige_level').eq('id', user.id).maybeSingle();
    if (error) { console.error('Prestige level fetch failed:', error.message); return currentPrestigeLevel; }
    currentPrestigeLevel = (data && data.prestige_level) || 0;
    return currentPrestigeLevel;
}

async function doPrestige() {
    const { data, error } = await sb.rpc('prestige_reset');
    if (error) { console.error('prestige_reset failed:', error.message); return null; }
    currentPrestigeLevel = data;
    return data;
}

async function renderPrestigePanel() {
    let container = document.getElementById('prestige-panel');
    if (!container) return;

    await fetchPrestigeLevel();
    let gold = (currentWallet && currentWallet.gold) || 0;
    let bonusPct = Math.round(currentPrestigeLevel * 5);
    let canPrestige = gold >= PRESTIGE_GOLD_THRESHOLD;

    container.innerHTML = `
        <p style="font-size:0.8rem; color:var(--text-dim); margin:0 0 6px;">${tf('Prestij Seviyesi: <b style="color:var(--accent);">{level}</b> (+%{pct} kalıcı altın kazanımı)', { level: currentPrestigeLevel, pct: bonusPct })}</p>
        <p style="font-size:0.75rem; color:var(--text-faint); margin:0 0 8px;">${tf('{threshold} altına ulaşınca altınını sıfırlayıp kalıcı bir bonus kazanabilirsin.', { threshold: PRESTIGE_GOLD_THRESHOLD })}</p>
        <button class="action-btn" style="width:100%; margin:0;" ${canPrestige ? '' : 'disabled'} onclick="handlePrestige()">🌟 Prestij Yap (${gold}/${PRESTIGE_GOLD_THRESHOLD} 🪙)</button>
    `;
}

async function handlePrestige() {
    if (!confirm(t("Prestij yaparsan altının 0'a sıfırlanacak ama kalıcı olarak +%5 daha fazla altın kazanacaksın. Devam etmek istiyor musun?"))) return;
    let newLevel = await doPrestige();
    if (newLevel !== null) {
        if (typeof fetchWallet === 'function') await fetchWallet();
        if (typeof log === 'function') log(tf('Prestij {level}. seviyeye ulaştın! Artık +%{pct} kalıcı altın kazanıyorsun.', { level: newLevel, pct: newLevel * 5 }), 'log-turn');
        renderPrestigePanel();
    } else {
        alert(t('Prestij yapılamadı - yeterli altının olmayabilir.'));
    }
}

// Session-dependent bootstrap (initEconomy + these three) used to run
// unconditionally right here, the moment this script loaded - meaning a
// brand new browser got a throwaway anonymous account before ever being
// asked "do you already have one?". Now deferred to bootGame() (game.js),
// called only once the auth gate resolves (existing session found, guest
// chosen, or login/registration completes) - see game.js's boot().
