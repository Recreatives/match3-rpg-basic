// --- THE MAIN MENU ----------------------------------------------------------------------
// A full-screen title page of its own (#main-menu): the painted gate
// (scenery.js), the chosen hero standing in front of it, and the panel
// with the hero list (#class-selection - characters.js / game.js fill it)
// and one big button into the town. It opens whenever the list is drawn
// (renderClassButtons) and closes when a class is picked or a fight starts.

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
