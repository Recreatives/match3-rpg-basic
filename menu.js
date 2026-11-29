// --- THE MAIN MENU ----------------------------------------------------------------------
// A full-screen title page of its own (#main-menu): the painted gate
// (scenery.js), the chosen hero standing in front of it, and the panel
// with the hero list (#class-selection - characters.js / game.js fill it)
// and one big button into the town. It opens whenever the list is drawn
// (renderClassButtons) and closes when a class is picked or a fight starts.

// Line icons drawn in the current text color, instead of emoji.
const UI_ICONS = {
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
    medal: '<path d="M8 3l4 6 4-6"/><circle cx="12" cy="15" r="6"/><path d="M12 12l1 2 2 .3-1.500 1.500.4 2.200-1.900-1-1.900 1 .4-2.200L9 14.300l2-.3z"/>',
    gift: '<path d="M4 11h16v10H4zM3 7h18v4H3zM12 7v14"/><path d="M12 7C9 7 7 6 7 4.500S9.500 2 12 7c2.500-5 5-4 5-2.500S15 7 12 7z"/>',
    heroes: '<circle cx="9" cy="8" r="3.500"/><path d="M2.500 20c0-4 3-6.500 6.500-6.500s6.500 2.500 6.500 6.500"/><path d="M15.500 5a3.500 3.500 0 0 1 0 6.500M18 14c2.200.8 3.500 3 3.500 6"/>',
    sound: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.500 8.500a5 5 0 0 1 0 7M19 6a8.500 8.500 0 0 1 0 12"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3.800 6 3.800 9S15 18 12 21c-3-3-3.800-6-3.800-9S9 6 12 3z"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.500 9.500a2.500 2.500 0 1 1 3.600 2.200c-.8.4-1.100.9-1.100 1.800M12 17v.1"/>',
};
function uiIcon(name) {
    return `<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true">${UI_ICONS[name] || ''}</svg>`;
}

let menuHeroId = null; // whose picture stands in front of the gate

function menuIsOpen() {
    const el = document.getElementById('main-menu');
    return !!el && el.style.display !== 'none';
}

function menuShow() {
    const root = document.getElementById('main-menu');
    if (!root) return;
    root.style.display = 'flex';
    document.body.classList.add('in-menu');
    if (typeof sceneryMount === 'function') {
        sceneryMount(root, 'title');
        sceneryEmbers(root, 18);
    }
    menuRefresh();
}

function menuHide() {
    const root = document.getElementById('main-menu');
    if (!root || root.style.display === 'none') return;
    root.style.display = 'none';
    document.body.classList.remove('in-menu');
}

// The hero the big button plays: the active one, else the first in the list.
function menuMainHero() {
    if (typeof myCharacters === 'undefined' || !myCharacters.length) return null;
    const id = typeof activeCharacter !== 'undefined' && activeCharacter ? activeCharacter.id : null;
    return myCharacters.find(c => c.id === id) || myCharacters[0];
}

// Title, buttons and hero, after the list was (re)drawn.
function menuRefresh() {
    const title = document.getElementById('menu-title'), from = document.getElementById('overlay-title');
    if (!title || !from) return;
    title.textContent = from.textContent;
    const version = document.getElementById('app-version');
    document.getElementById('menu-version').textContent = version ? version.textContent : '';

    const tools = document.getElementById('menu-tools');
    tools.innerHTML = `<button class="icon-btn" id="menu-sound" title="${t('Ses')}" aria-label="${t('Ses')}">${uiIcon('sound')}</button>`
        + `<button class="icon-btn" id="menu-lang" title="Türkçe / English" aria-label="Türkçe / English">${uiIcon('globe')}</button>`
        + `<button class="icon-btn" id="menu-help" title="${t('Yardım')}" aria-label="${t('Yardım')}">${uiIcon('help')}</button>`;
    document.getElementById('menu-sound').onclick = () => toggleSoundMute();
    document.getElementById('menu-lang').onclick = () => toggleLanguage();
    document.getElementById('menu-help').onclick = () => toggleModal('info-modal');

    const main = menuMainHero(), play = document.getElementById('menu-play');
    play.style.display = main && document.getElementById('char-list') ? 'block' : 'none';
    if (main) {
        play.textContent = main.needs_setup ? t('Kahramanı hazırla') : tf('{name} ile oyna', { name: main.name });
        play.onclick = () => charPlay(main);
    }
    menuPreview(main);
}

// Shows a hero in front of the gate (the main one, or the card under the pointer).
function menuPreview(c) {
    const box = document.getElementById('menu-hero');
    if (!box || typeof charPortraitImg !== 'function') return;
    const key = c ? c.id + ':' + c.class_key + ':' + JSON.stringify(c.appearance || {}) : '';
    if (key === menuHeroId && box.firstChild) return;
    menuHeroId = key;
    box.innerHTML = '';
    if (!c || c.needs_setup) return;
    box.appendChild(charPortraitImg(c.class_key, charLookOf(c), charEquippedOf(c), 'menu-hero-img'));
}
