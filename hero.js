// --- THE PLAYER'S OWN HERO (avatar glue) -------------------------------------------
// Builds the painted avatar spec (avatar.js) for "me" - class, body,
// appearance and what I'm wearing - puts it on every one of my fighter
// slots (solo / PvP / co-op), and hands a compact copy to the other side of
// a PvP / co-op match so they see my actual gear. Remote fighters sent by
// an older client (no avatar in their presence) fall back to a starter
// look for their class.

// What a class wears when a slot is empty: plain class clothing and a
// starter weapon (not an item - it has no stats), so a new hero still
// looks like who they are.
const HERO_STARTER = {
    warrior: { chest: ['leather', '#8a5632'], legs: ['cloth', '#4c5a72'], boots: ['leather', '#7a4c2a'], belt: ['leather', '#5c3a22'], gloves: ['leather', '#6e4426'], weapon: ['sword', '#d4dce6'], offhand: ['kite', '#8e2f2a'] },
    paladin: { chest: ['leather', '#cfc5ae'], legs: ['cloth', '#5a6e9a'], boots: ['leather', '#8a6a42'], belt: ['leather', '#6e4a28'], gloves: ['leather', '#9a7c52'], weapon: ['hammer', '#d8c08a'], offhand: ['kite', '#3a5a9e'] },
    berserker: { chest: ['fur', '#5a3424'], legs: ['leather', '#8a3226'], boots: ['fur', '#54361f'], belt: ['leather', '#3c2418'], gloves: ['leather', '#5c3820'], weapon: ['axe', '#c4ccd6'] },
    rogue: { chest: ['leather', '#4a4262'], legs: ['leather', '#37324a'], boots: ['leather', '#3c3038'], belt: ['sash', '#7a3fa8'], gloves: ['leather', '#3a3348'], weapon: ['dagger', '#d4dce6'], offhand: ['dagger', '#d4dce6'] },
    archer: { chest: ['leather', '#6a7a3c'], legs: ['leather', '#54482e'], boots: ['leather', '#704a2a'], belt: ['leather', '#6a4426'], gloves: ['leather', '#7a5430'], weapon: ['bow', '#9a6a3c'], offhand: ['quiver', '#7a4c2c'] },
    mage: { chest: ['robe', '#5a4aa0'], boots: ['cloth', '#3c3460'], belt: ['sash', '#c8963c'], weapon: ['staff', '#8a5e38'] },
    necromancer: { chest: ['robe', '#37443c'], boots: ['cloth', '#2a2a2c'], belt: ['sash', '#6e7a3c'], weapon: ['scythe', '#aab4be'], offhand: ['lantern', '#6a7078'] },
    druid: { chest: ['robe', '#7a6238'], boots: ['cloth', '#4e3820'], belt: ['sash', '#5f9a35'], weapon: ['staff', '#7c5430'], offhand: ['tome', '#5a7a2e'] },
    stormcaller: { chest: ['robe', '#5c7896'], boots: ['cloth', '#34405a'], belt: ['sash', '#c8dcea'], weapon: ['staff', '#7088a0'] },
    alchemist: { chest: ['leather', '#8a7440'], legs: ['leather', '#4e4a3a'], boots: ['leather', '#6a4a2a'], belt: ['leather', '#7c5426'], gloves: ['leather', '#5e7a34'], weapon: ['dagger', '#d4dce6'], offhand: ['lantern', '#7a9a42'] },
};
const HERO_CLASS_GLOW = { warrior: '#ff7a2a', paladin: '#ffe08a', berserker: '#ff4a1a', rogue: '#b05cff', archer: '#9aff6a', mage: '#5fd8ff', necromancer: '#7dff7a', druid: '#9aff5a', stormcaller: '#7fe8ff', alchemist: '#c8ff5a' };

// rarity -> how ornate the piece looks, and the color its gems/eyes glow
const HERO_RARITY_LOOK = {
    grey: { tier: 1 }, white: { tier: 1 }, blue: { tier: 2, glow: '#5fa8ff' }, yellow: { tier: 2, glow: '#ffd24a' },
    green: { tier: 3, glow: '#3dff8a' }, orange: { tier: 3, glow: '#ff8a2a' }, red: { tier: 3, glow: '#ff3a2a' }, teal: { tier: 3, glow: '#3fe0c0' },
};

// How an owned item looks when worn: its avatar slot, painter style and
// colors. The catalog (catalog.js) describes this per base; anything it
// doesn't know falls back to a sensible look for the slot.
function heroItemVisual(item) {
    if (!item) return null;
    const vis = (typeof catalogVisual === 'function') ? catalogVisual(item) : null;
    if (!vis) return null;
    const look = HERO_RARITY_LOOK[item.rarity] || HERO_RARITY_LOOK.white;
    // rarity + baseId: the arena plays rarity sparks and unique signatures (pfx.js)
    return Object.assign({ tier: look.tier, glow: look.glow, rarity: item.rarity, baseId: item.base_id }, vis);
}

// My appearance until characters carry their own (then the active
// character's appearance wins - see characters.js's heroLook).
function heroLookDefault() {
    return { gender: 'm', skin: 1, hair: 'short', hairColor: 1, beard: 'full' };
}
function heroCurrentLook() {
    if (typeof activeCharacter !== 'undefined' && activeCharacter && activeCharacter.appearance) {
        const a = activeCharacter.appearance;
        return Object.assign(heroLookDefault(), a, { gender: activeCharacter.gender || a.gender || 'm' });
    }
    return heroLookDefault();
}

// The avatar spec for a class wearing a set of item rows. Empty slots show
// the class's starter clothing / weapon.
function heroSpecFor(cls, look, equippedItems) {
    const gear = {};
    const starter = HERO_STARTER[cls] || HERO_STARTER.warrior;
    Object.keys(starter).forEach(slot => {
        const [style, color] = starter[slot];
        gear[slot] = { slot, style, tier: 1, color, trim: '#8a7a5a' };
    });
    (equippedItems || []).forEach(it => {
        const v = heroItemVisual(it);
        if (v && v.slot) gear[v.slot] = v;
    });
    // an off-hand that doesn't fit the weapon (a shield with a bow, anything
    // with a two-handed axe) is simply not shown
    const w = gear.weapon && gear.weapon.style;
    if (w === 'bow' && gear.offhand && gear.offhand.style !== 'quiver') delete gear.offhand;
    if (w === 'axe' && cls === 'berserker') delete gear.offhand;
    const lk = look || heroLookDefault();
    return Object.assign({ cls, gender: lk.gender === 'f' ? 'f' : 'm', skin: lk.skin | 0, hair: lk.hair, hairColor: lk.hairColor | 0, beard: lk.beard || 'none', gear }, heroFeatures(lk));
}

// Body build and face details (avatar.js AV_BUILDS / AV_FACES / ...), kept
// to the known values - a look also arrives from other players.
function heroFeatures(lk) {
    const pick = (v, list, d) => (list.indexOf(v) !== -1 ? v : d);
    return {
        build: pick(lk && lk.build, ['lean', 'average', 'broad'], 'average'),
        face: pick(lk && lk.face, ['oval', 'square', 'angular'], 'oval'),
        nose: pick(lk && lk.nose, ['straight', 'hooked', 'broad'], 'straight'),
        brows: pick(lk && lk.brows, ['stern', 'thick', 'arched'], 'stern'),
        eyes: Math.max(0, Math.min(4, (lk && lk.eyes) | 0)),
        marks: pick(lk && lk.marks, ['none', 'scar', 'paint', 'tattoo', 'freckles'], 'none'),
    };
}

function heroEquippedItems() {
    if (typeof currentOwnedItems === 'undefined' || !Array.isArray(currentOwnedItems)) return [];
    const activeId = (typeof activeCharacter !== 'undefined' && activeCharacter) ? activeCharacter.id : null;
    return currentOwnedItems.filter(it => it.equipped_slot && (!activeId || !('character_id' in it) || it.character_id === activeId));
}

function myAvatarSpec() {
    const cls = selectedClass ? selectedClass.name.toLowerCase() : ((typeof activeCharacter !== 'undefined' && activeCharacter) ? activeCharacter.class_key : 'warrior');
    const worn = heroEquippedItems();
    const spec = heroSpecFor(cls, heroCurrentLook(), worn);
    // every piece of a set worn: the set aura (graphics.js cgGearFxFrom)
    if (typeof getSetProgress === 'function' && Object.values(getSetProgress(worn)).some(p => p.isActive)) spec.setAura = '#22c55e';
    // my clan's crest on the tabard and the shield (social.js)
    if (typeof socialClanCrestCache !== 'undefined' && socialClanCrestCache && typeof avCrestClean === 'function') spec.crest = avCrestClean(socialClanCrestCache);
    return spec;
}

const HERO_MY_SLOTS = ['player-sprite', 'pvp-my-sprite', 'coop-my-sprite'];
let heroLastSpecJson = null;
// Repaints my hero everywhere (class pick, equip / unequip, appearance).
function refreshMyAvatar(force) {
    if (typeof cgGetStage !== 'function' || typeof avPaint !== 'function') return;
    const spec = myAvatarSpec();
    const json = JSON.stringify(spec);
    if (!force && json === heroLastSpecJson) return;
    heroLastSpecJson = json;
    HERO_MY_SLOTS.forEach(id => {
        const stage = cgGetStage(id);
        if (stage) stage.setAvatar(spec);
    });
}

// A remote fighter's look: their own spec if their client sent one,
// otherwise a starter look for their class.
function heroRemoteSpec(payload, clsFallback) {
    const cls = (payload && payload.cls) || clsFallback || 'warrior';
    if (payload && payload.gear && typeof payload.gear === 'object') {
        // only keep fields the painter understands (it's another client's data)
        const gear = {};
        Object.keys(payload.gear).forEach(slot => {
            const g = payload.gear[slot];
            if (!g || typeof g !== 'object' || typeof AV_PAINT === 'undefined' || !AV_PAINT[slot]) return;
            gear[slot] = { slot, style: String(g.style || ''), tier: Math.max(1, Math.min(3, g.tier | 0)), color: heroSafeColor(g.color), trim: heroSafeColor(g.trim), glow: g.glow ? heroSafeColor(g.glow) : undefined,
                cape: g.cape ? heroSafeColor(g.cape) : undefined, tabard: g.tabard ? heroSafeColor(g.tabard) : undefined, plume: g.plume ? heroSafeColor(g.plume) : undefined, double: !!g.double, feathers: !!g.feathers, pouch: !!g.pouch,
                fx: ['blood', 'ember', 'stars', 'void', 'spark'].indexOf(g.fx) !== -1 ? g.fx : undefined };
        });
        return Object.assign({ cls, gender: payload.gender === 'f' ? 'f' : 'm', skin: Math.max(0, Math.min(4, payload.skin | 0)), hair: String(payload.hair || 'short'), hairColor: Math.max(0, Math.min(5, payload.hairColor | 0)), beard: String(payload.beard || 'none'), gear,
            setAura: payload.setAura ? '#22c55e' : undefined, crest: payload.crest && typeof avCrestClean === 'function' ? avCrestClean(payload.crest) : undefined }, heroFeatures(payload));
    }
    return heroSpecFor(cls, heroLookDefault(), []);
}
function heroSafeColor(c) { return typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c) ? c : '#888888'; }

// The copy of my look that rides along on PvP / co-op presence.
function myAvatarPayload() { return myAvatarSpec(); }
