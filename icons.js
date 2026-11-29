// --- ICONS ------------------------------------------------------------------------------
// The game's own icon set, instead of emoji (which look different - and
// out of place - on every phone). Each icon is drawn on a 24x24 box as a
// line in the current text color; class="d" also fills a shape softly.
//
// uiIcon(name)      the svg as a string
// uiIconize(el)     draws every known emoji in el's text as its icon
//
// The texts themselves (and their translations) keep their emoji: windows
// are watched, and whatever is written into them is redrawn before the
// browser paints it. On the battle screens everything is watched but the
// boards (their tiles change all the time); what players type is never
// touched (UI_ICON_SKIP).

const UI_ICONS = {
    // menu and town
    bell: '<path class="d" d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
    medal: '<path d="M8 3l4 6 4-6"/><circle class="d" cx="12" cy="15" r="6"/><path d="M12 12l1 2 2 .3-1.500 1.500.4 2.200-1.900-1-1.900 1 .4-2.200L9 14.300l2-.3z"/>',
    gift: '<path class="d" d="M4 11h16v10H4zM3 7h18v4H3z"/><path d="M12 7v14"/><path d="M12 7C9 7 7 6 7 4.500S9.500 2 12 7c2.500-5 5-4 5-2.500S15 7 12 7z"/>',
    heroes: '<circle class="d" cx="9" cy="8" r="3.500"/><path class="d" d="M2.500 20c0-4 3-6.500 6.500-6.500s6.500 2.500 6.500 6.500"/><path d="M15.500 5a3.500 3.500 0 0 1 0 6.500M18 14c2.200.8 3.500 3 3.500 6"/>',
    sound: '<path class="d" d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.500 8.500a5 5 0 0 1 0 7M19 6a8.500 8.500 0 0 1 0 12"/>',
    globe: '<circle class="d" cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3.800 6 3.800 9S15 18 12 21c-3-3-3.800-6-3.800-9S9 6 12 3z"/>',
    help: '<circle class="d" cx="12" cy="12" r="9"/><path d="M9.500 9.500a2.500 2.500 0 1 1 3.600 2.200c-.8.4-1.100.9-1.100 1.800M12 17v.1"/>',
    // money
    coin: '<circle class="d" cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="6"/><path d="M12 9l2.200 3-2.200 3-2.200-3z"/>',
    ore: '<path class="d" d="M4 16l3-8 6-4 6 5 1.500 7-5.500 4H8z"/><path d="M7 8l5 4 7-3M12 12l-2 8M12 12l3.500 8"/>',
    purse: '<path class="d" d="M8 8c-4 3-5 6-5 8.500C3 19.500 5.500 21 12 21s9-1.500 9-4.500C21 14 20 11 16 8z"/><path d="M8 8L6.500 4l3 1L12 3l2.500 2 3-1L16 8zM8 8h8"/>',
    gem: '<path class="d" d="M7 4h10l4 5-9 11L3 9z"/><path d="M3 9h18M9 9l3 11 3-11-3-5z"/>',
    // stats
    sword: '<path class="d" d="M20.500 3.500L19 9l-8.500 8.500-4-4L15 5z"/><path d="M4 13l7 7M7.500 16.500L3.500 20.500M18 6l-8 8"/>',
    swords: '<path d="M4 3l13 13M20 3L7 16M4 3v3l11 12M20 3v3L9 18M3.500 14.500l6 6M20.500 14.500l-6 6M6.500 17.500L3.500 20.500M17.500 17.500l3 3"/>',
    shield: '<path class="d" d="M12 3l8 2.500V11c0 5-3.500 8.500-8 10-4.500-1.500-8-5-8-10V5.500z"/><path d="M12 6.500v11M7.500 10.500h9"/>',
    heart: '<path class="d" d="M12 20.500C5 15.500 3 12 3 8.500A4.500 4.500 0 0 1 12 7a4.500 4.500 0 0 1 9 1.500c0 3.500-2 7-9 12z"/><path d="M6.500 8.500c0-1 .8-1.800 1.800-1.800"/>',
    heal: '<path class="d" d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>',
    bolt: '<path class="d" d="M13.500 2L5 13.500h6L9.500 22 19 10h-6.500z"/>',
    skull: '<path class="d" d="M12 3c-5 0-8 3.200-8 7.500 0 2.800 1.200 4.500 3 5.500v4h10v-4c1.800-1 3-2.700 3-5.500C20 6.200 17 3 12 3z"/><circle cx="8.800" cy="11" r="1.700"/><circle cx="15.200" cy="11" r="1.700"/><path d="M12 14v1.500M10 17.500V20M14 17.500V20"/>',
    bones: '<path class="d" d="M12 2.500c-3.500 0-5.500 2.200-5.500 5 0 2 .8 3.200 2 4V14h7v-2.500c1.200-.8 2-2 2-4 0-2.800-2-5-5.500-5z"/><path d="M10 8v.1M14 8v.1M4 15.500l16 5M20 15.500l-16 5"/>',
    burst: '<path class="d" d="M12 2l2 5.500L19.500 5 17 10.500 22 13l-5.500 1.500L18 20l-5-3-3 5-1-5.500L3 18l3-5-4-3.500 6-1L7 3l4 3.500z"/>',
    drop: '<path class="d" d="M12 3c4 5 6.500 8 6.500 11.500a6.500 6.500 0 0 1-13 0C5.500 11 8 8 12 3z"/><path d="M9 15a3 3 0 0 0 3 3"/>',
    star: '<path class="d" d="M12 2.500l2.900 6.100 6.600.9-4.800 4.600 1.200 6.600L12 17.500l-5.900 3.200 1.200-6.600L2.500 9.500l6.600-.9z"/>',
    spark: '<path class="d" d="M11 3l1.800 6.200L19 11l-6.200 1.800L11 19l-1.800-6.200L3 11l6.200-1.800z"/><path d="M19 3v4M17 5h4M19 17v4M17 19h4"/>',
    chart: '<path class="d" d="M4 13h4v7H4zM10 8h4v12h-4zM16 4h4v16h-4z"/>',
    // things
    shop: '<path class="d" d="M4 4h16l1.500 5a3 3 0 0 1-4.750 1.500A3 3 0 0 1 12 10.500a3 3 0 0 1-4.750 0A3 3 0 0 1 2.500 9z"/><path d="M4.500 12v8h15v-8M9 20v-5h6v5"/>',
    bag: '<path class="d" d="M6 10c0-3 2-5 6-5s6 2 6 5v10H6z"/><path d="M9.500 5V3h5v2M9 20v-5h6v5M6 12H3.500v6H6M18 12h2.500v6H18M9 10h6"/>',
    chest: '<path class="d" d="M3 11V9a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v2zM3 11h18v8H3z"/><path d="M10 11v3.500h4V11M7 5v6M17 5v6"/>',
    lock: '<path class="d" d="M5 11h14v10H5z"/><path d="M8 11V7.500a4 4 0 0 1 8 0V11M12 15v2"/>',
    unlock: '<path class="d" d="M5 11h14v10H5z"/><path d="M8 11V6.500a4 4 0 0 1 7.600-1.700M12 15v2"/>',
    anvil: '<path class="d" d="M8 12h13c0 3-3 4.500-6 4.500V18l2 3H8l2-3v-1.500c-4 0-7-1.500-7-4.500z"/><path d="M5 8l7-4M10 2l3.500 5"/>',
    up: '<path class="d" d="M12 3l8 9h-4.500v9h-7v-9H4z"/>',
    scroll: '<path class="d" d="M7 4h11v13H7z"/><path d="M7 4a2.500 2.500 0 0 0-3 2.500V8h3M18 17h2.500a3 3 0 0 1-3 3.500H8A2.500 2.500 0 0 1 7 17M10 8h5M10 11.500h5"/>',
    list: '<path class="d" d="M5 5h14v16H5z"/><path d="M9 5V3h6v2M8.500 10h7M8.500 13.500h7M8.500 17h4"/>',
    tag: '<path class="d" d="M3 4h8l10 10-7 7L4 11z"/><circle cx="7.500" cy="8" r="1.300"/>',
    letter: '<path class="d" d="M3 5.500h18v13H3z"/><path d="M3 6l9 7 9-7"/><circle cx="12" cy="14" r="2"/>',
    inbox: '<path class="d" d="M3 13h5l1.500 3h5L16 13h5v7H3z"/><path d="M12 3v8M8.500 7.500L12 11l3.500-3.500"/>',
    outbox: '<path class="d" d="M3 13h5l1.500 3h5L16 13h5v7H3z"/><path d="M12 11V3M8.500 6.500L12 3l3.500 3.500"/>',
    pencil: '<path class="d" d="M4 20l1-5L16 4l4 4L9 19z"/><path d="M13.500 6.500l4 4"/>',
    key: '<circle class="d" cx="7.500" cy="8" r="4.500"/><path d="M11 11l9 9M16.500 16.500l2.500-2.500M19 19l2-2"/>',
    trash: '<path class="d" d="M6 8h12l-1 13H7z"/><path d="M4 7.500h16M9.500 7V4h5v3M10 11.500v6M14 11.500v6"/>',
    flag: '<path d="M5 3v18"/><path class="d" d="M5 4c5-2 8 3 14 0v9c-6 3-9-2-14 0z"/>',
    map: '<path class="d" d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/>',
    horn: '<path class="d" d="M4 10v4l3 .5L18 19V5L7 9.500z"/><path d="M8 15l1.500 5h3L11 15.700M20.500 10v4"/>',
    ballot: '<path class="d" d="M4 12h16v9H4z"/><path d="M8.500 12V3h7v9M8.500 15.500h7M10.500 7.500l1.200 1.200 2-2.500"/>',
    flame: '<path class="d" d="M12 2c1 4 6 6.500 6 12a6 6 0 0 1-12 0c0-3 2-4 2.500-7 1.500 1 2 2 2.200 3.500C12 8 12.500 5 12 2z"/><path d="M12 20c-1.700 0-2.500-1.200-2.500-2.500S11 15.500 12 14c1 1.500 2.500 2 2.500 3.500S13.700 20 12 20z"/>',
    snow: '<path d="M12 2v20M3.500 7l17 10M20.500 7l-17 10M9 3.500l3 2.500 3-2.500M9 20.500l3-2.500 3 2.500"/>',
    moon: '<path class="d" d="M19 14.500A8 8 0 0 1 9.500 5a8 8 0 1 0 9.500 9.500z"/>',
    flask: '<path d="M9 3h6M10 3v6L4.500 18.500A1.700 1.700 0 0 0 6 21h12a1.700 1.700 0 0 0 1.500-2.500L14 9V3"/><path class="d" d="M7 15h10l2.500 3.500A1.700 1.700 0 0 1 18 21H6a1.700 1.700 0 0 1-1.500-2.500z"/>',
    tree: '<path class="d" d="M12 2c-4 0-6 2.500-5.500 5C4 8 3 10 3.500 12c.7 2.500 3 3.500 8.500 3.500s7.800-1 8.500-3.500c.5-2-.5-4-3-5C18 4.500 16 2 12 2z"/><path d="M12 10v12M12 15l3.500-3.500M12 13L9 10.500M9 22h6"/>',
    leaf: '<path class="d" d="M20 4C10 4 5 8 5 14c0 2 1 4 3 4.500C15 20 20 14 20 4z"/><path d="M3.500 21C6 15 10 11 15 9"/>',
    brain: '<path class="d" d="M12 5a3.500 3.500 0 0 0-6.500 1.500A4 4 0 0 0 4 13a4 4 0 0 0 4 6.500 3 3 0 0 0 4 0 3 3 0 0 0 4 0A4 4 0 0 0 20 13a4 4 0 0 0-1.500-6.500A3.500 3.500 0 0 0 12 5z"/><path d="M12 5v14.500M8 10c1.500 0 2 1 2 2M16 10c-1.500 0-2 1-2 2"/>',
    swirl: '<path d="M12 12a1.500 1.500 0 1 1 2 1.500c-2.500 1-5.500-1-5-4.500s5-5 8.500-3 4 7 1 10.500-9 3.500-12 0-3-8-.5-11"/>',
    eye: '<path class="d" d="M2 12c3-5 6-7 10-7s7 2 10 7c-3 5-6 7-10 7s-7-2-10-7z"/><circle cx="12" cy="12" r="3"/>',
    chat: '<path class="d" d="M3 4h18v12H11l-5 4.500V16H3z"/><path d="M7.500 8.500h9M7.500 12h6"/>',
    swap: '<path d="M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4"/>',
    // people and beasts
    user: '<circle class="d" cx="12" cy="8" r="4.500"/><path class="d" d="M4 21c0-5 3.500-7.500 8-7.500s8 2.500 8 7.500"/>',
    crown: '<path class="d" d="M3 7l4.500 4L12 4l4.500 7L21 7l-2 11H5z"/><path d="M5 21h14"/>',
    trophy: '<path class="d" d="M7 3h10v6a5 5 0 0 1-10 0z"/><path d="M7 5H3.500c0 4 1.500 5.500 4 6M17 5h3.500c0 4-1.500 5.500-4 6M12 14v4M8 21h8M9.500 18h5v3h-5z"/>',
    demon: '<path class="d" d="M6 9L3.500 2.500 9 5.500h6l5.500-3L18 9c1.500 6-1.500 11-6 12.500C7.500 20 4.500 15 6 9z"/><path d="M8.500 11l2 1.500M15.500 11l-2 1.500M9 16.500l1.500-1 1.500 1 1.500-1 1.500 1"/>',
    dragon: '<path class="d" d="M3 14l8-9 1.500-3L15 5l5 2-1 3 2.500 3.500L15 15l-3 6H5c3-2 4-4 4-6z"/><path d="M15.500 9v.1M15 15l1-3"/>',
    handshake: '<path class="d" d="M2 8l4-2 5 1.500L9 11c1 1.500 3 1 4-.5L19 16l-2.500 3-3 1.500L4 14.500 2 15z"/><path d="M11 7.500L14 6l4 1 4 1v7h-2.500M11 15l2.500 2.500M13.500 13.500L16 16"/>',
    bandage: '<path class="d" d="M3.500 14L14 3.500l6.500 6.500L10 20.500z"/><path d="M8 9.500l6.500 6.500M11 12v.1M13 10v.1M11 14v.1M13 12v.1"/>',
    axe: '<path d="M5 21L16 6"/><path class="d" d="M12.500 4.500C15 2 19 2 21.500 5c-1 4-3 6-6 7.500l-.5-4z"/>',
    bow: '<path d="M6 3c10 0 15 5 15 15M6 3l15 15M3 21L15 9M15 9h-4M15 9v4M3 21v-3M3 21h3"/>',
    staff: '<path d="M4 21L13 10"/><circle class="d" cx="16" cy="7" r="3"/><path d="M12 5c1-3 5-4 8-1.500M11.500 9c2 4 7 4 9 .5"/>',
    lily: '<path class="d" d="M12 2c3 3.500 3 7 0 11-3-4-3-7.500 0-11z"/><path d="M12 13c1-5 4-7 7-6 2 1.500 1 5-2 5M12 13c-1-5-4-7-7-6-2 1.500-1 5 2 5M7.500 14.500h9M12 14.500V21M12 21l-3-3M12 21l3-3"/>',
    // gear slots
    helmet: '<path class="d" d="M4 18v-5c0-5.500 3.500-9 8-9s8 3.500 8 9v5h-5v-5h-2v7h-2v-7H9v5z"/>',
    shoulder: '<path class="d" d="M3 17c0-7 4-11 10-11 5 0 8 3 8 8-3-1.500-5-1-7 1-3-1-5-.5-7 2z"/><path d="M7 11c3-2 8-2 12 0"/>',
    amulet: '<path d="M5 3c0 6 3 10 7 10s7-4 7-10"/><path class="d" d="M12 13l3.500 4-3.500 4.500L8.500 17z"/>',
    armor: '<path class="d" d="M8 3L3 6l1.500 5H7v10h10V11h2.500L21 6l-5-3c0 2.500-1.500 4-4 4S8 5.500 8 3z"/><path d="M12 7v14"/>',
    gloves: '<path class="d" d="M7 21v-7l-2.500-4 2-1.500L9 11V4h2.500v6V3H14v7-6h2.500v7-4.500H19V15l-2 3v3z"/><path d="M7 18h10"/>',
    belt: '<path class="d" d="M2 9h20v6H2z"/><path d="M8.500 7h7v10h-7zM12 12h6"/>',
    legs: '<path class="d" d="M6 3h12l1.500 18h-5L12 10 9.500 21h-5z"/><path d="M5.800 6.500h12.400"/>',
    boots: '<path class="d" d="M8 3h7v10l5 3c1.500 1 1.500 2.500 1.500 4.500h-14z"/><path d="M8 6.500h7M7.500 18h14"/>',
    ring: '<circle class="d" cx="12" cy="15" r="6.500"/><circle cx="12" cy="15" r="4"/><path d="M9.500 3h5l1.500 2.500-4 3.500-4-3.500z"/>',
    // battle screen
    mute: '<path class="d" d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.500 9.500l5 5M21.500 9.500l-5 5"/>',
    palette: '<path class="d" d="M12 3a9 9 0 1 0 0 18c2 0 2.500-1.500 1.700-3-.8-1.600.2-3 2-3H18c2 0 3-1.300 3-3.500C21 6.500 17 3 12 3z"/><path d="M7.500 12.500v.1M9.500 8v.1M14.500 7.500v.1"/>',
    gauge: '<path class="d" d="M3 17a9 9 0 1 1 18 0z"/><path d="M12 16l-5-4M6 17v.1M18 17v.1M12 9.500V9"/>',
    home: '<path class="d" d="M3 11.500L12 4l9 7.500h-2.500V20h-13v-8.500z"/><path d="M10 20v-5.500h4V20"/>',
    door: '<path class="d" d="M6 21V7a6 6 0 0 1 12 0v14z"/><path d="M3.500 21h17M14.500 13v1.500"/>',
    wall: '<path class="d" d="M3 5h18v14H3z"/><path d="M3 9.700h18M3 14.300h18M9 5v4.700M15.500 9.700v4.600M8 9.700v4.600M13 14.300V19M17 5v4.700"/>',
    orb: '<circle class="d" cx="12" cy="10.500" r="7.500"/><path d="M6 21h12l-2-3.500H8zM8 9.500a4 4 0 0 1 3.500-3.200"/>',
    down: '<path class="d" d="M12 21l-8-9h4.500V3h7v9H20z"/>',
    // signs
    check: '<path d="M4 13l5 5L20 6"/>',
    cross: '<path d="M6 6l12 12M18 6L6 18"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    warn: '<path class="d" d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.1"/>',
    ban: '<circle class="d" cx="12" cy="12" r="9"/><path d="M5.700 5.700l12.600 12.600"/>',
    hourglass: '<path class="d" d="M7 3h10c0 5-3 6.500-3.500 9 .5 2.500 3.500 4 3.500 9H7c0-5 3-6.500 3.500-9C10 9.500 7 8 7 3z"/><path d="M5.500 3h13M5.500 21h13"/>',
    dot: '<circle class="d" cx="12" cy="12" r="5"/>'
};

// Which color family an icon has where it isn't inside a title or a button
// (theme.css: .ui-icon.t-*; no entry = the color of the text around it).
const UI_ICON_TONE = {
    orb: 'blue', down: 'red', wall: 'ember', hourglass: 'bone',
    coin: 'gold', purse: 'gold', star: 'gold', crown: 'gold', trophy: 'gold', medal: 'gold', gift: 'gold', key: 'gold', spark: 'gold', bolt: 'gold', warn: 'gold',
    sword: 'steel', swords: 'steel', axe: 'steel', bow: 'steel', ore: 'steel', skull: 'bone', bones: 'bone',
    shield: 'blue', gem: 'blue', snow: 'blue', letter: 'blue', chat: 'blue', staff: 'blue', swirl: 'blue',
    heart: 'red', drop: 'red', burst: 'ember', flame: 'ember', demon: 'red', dragon: 'red', ban: 'red', cross: 'red', flag: 'red', bandage: 'red',
    heal: 'green', leaf: 'green', tree: 'green', check: 'green', up: 'green', plus: 'green', dot: 'green', flask: 'green'
};

// The emoji each icon stands in for (written without their variation mark).
const UI_EMOJI = {
    '🔔': 'bell', '🏅': 'medal', '🎖': 'medal', '🎁': 'gift', '👥': 'heroes', '🤝': 'handshake', '🔊': 'sound',
    '🪙': 'coin', '🪨': 'ore', '💰': 'purse', '💎': 'gem', '💠': 'gem',
    '🗡': 'sword', '⚔': 'swords', '🛡': 'shield', '💖': 'heart', '❤': 'heart', '🙏': 'heart', '💚': 'heal', '⚡': 'bolt', '💀': 'skull', '☠': 'bones', '💥': 'burst',
    '🩸': 'drop', '🧛': 'drop', '🌟': 'star', '⭐': 'star', '✨': 'spark', '🎉': 'spark', '💫': 'spark', '☄': 'burst', '📊': 'chart', '💯': 'star',
    '🛒': 'shop', '🎒': 'bag', '🏛': 'chest', '🔒': 'lock', '🔓': 'unlock', '♻': 'anvil', '⬆': 'up', '📜': 'scroll', '📋': 'list', '🏷': 'tag',
    '📮': 'letter', '📥': 'inbox', '📤': 'outbox', '✎': 'pencil', '🔑': 'key', '🗑': 'trash', '🚩': 'flag', '🏁': 'flag', '🗺': 'map', '📣': 'horn', '🗳': 'ballot',
    '🔥': 'flame', '❄': 'snow', '🧊': 'snow', '🌑': 'moon', '🧪': 'flask', '⚗': 'flask', '🌳': 'tree', '🌿': 'leaf', '🧠': 'brain', '🌀': 'swirl', '💨': 'swirl', '👁': 'eye', '💬': 'chat', '🔄': 'swap',
    '👤': 'user', '🦸': 'user', '👋': 'user', '👑': 'crown', '🏆': 'trophy', '👹': 'demon', '👾': 'demon', '🐉': 'dragon', '🩹': 'bandage',
    '🪓': 'axe', '🏹': 'bow', '🧙': 'staff', '🧟': 'skull', '⚜': 'lily', '🔰': 'shoulder',
    '🪖': 'helmet', '📿': 'amulet', '🥋': 'armor', '🧤': 'gloves', '🥊': 'gloves', '🎗': 'belt', '👖': 'legs', '🦿': 'legs', '🥾': 'boots', '💍': 'ring',
    '🔇': 'mute', '🎨': 'palette', '🐢': 'gauge', '🌐': 'globe', '🏠': 'home', '🚪': 'door', '🧱': 'wall', '🌋': 'flame', '🌨': 'snow', '🔮': 'orb', '🔻': 'down', '🐌': 'hourglass',
    '✅': 'check', '✔': 'check', '✖': 'cross', '✕': 'cross', '➕': 'plus', '➖': 'minus', '⚠': 'warn', '🚫': 'ban', '⛔': 'ban', '⏳': 'hourglass', '🟢': 'dot'
};

function uiIcon(name, cssClass) {
    const tone = UI_ICON_TONE[name] ? ' t-' + UI_ICON_TONE[name] : '';
    return `<svg class="ui-icon${cssClass ? ' ' + cssClass + tone : ''}" viewBox="0 0 24 24" aria-hidden="true">${UI_ICONS[name] || ''}</svg>`;
}

const UI_EMOJI_RE = new RegExp('(' + Object.keys(UI_EMOJI).join('|') + ')️?', 'g');
// what players write stays as they wrote it; so do fields and the tiles
const UI_ICON_SKIP = 'svg, script, style, textarea, select, .chat-line, #chat-messages, .clan-chat, .clan-motd, .tile';

function uiIconize(root) {
    if (!root) return;
    if (root.nodeType === 3 ? !root.parentElement || root.parentElement.closest(UI_ICON_SKIP) : !root.closest || root.closest(UI_ICON_SKIP)) return;
    const found = [];
    const visit = node => {
        if (node.nodeType === 3) {
            UI_EMOJI_RE.lastIndex = 0;
            if (UI_EMOJI_RE.test(node.nodeValue)) found.push(node);
        } else if (node.nodeType === 1 && !node.matches(UI_ICON_SKIP)) {
            node.childNodes.forEach(visit);
        }
    };
    visit(root);
    found.forEach(node => {
        const text = node.nodeValue, frag = document.createDocumentFragment();
        let at = 0;
        text.replace(UI_EMOJI_RE, (all, emoji, pos) => {
            if (pos > at) frag.appendChild(document.createTextNode(text.slice(at, pos)));
            const holder = document.createElement('template');
            holder.innerHTML = uiIcon(UI_EMOJI[emoji], 'in-text');
            frag.appendChild(holder.content.firstChild);
            at = pos + all.length;
            return all;
        });
        if (at < text.length) frag.appendChild(document.createTextNode(text.slice(at)));
        node.replaceWith(frag);
    });
}

// Watches every window, the town, the menus and what surrounds a battle.
// Anything that holds a board is watched part by part, around the board.
const UI_ICON_WATCH = ['auth-gate', 'town-screen', 'main-menu', 'game-overlay', 'solo-hud', 'log', 'log-toggle', 'spell-bar',
    'stats-tooltip-solo', 'speed-bonus', 'sound-mute-btn', 'low-graphics-btn'];
function uiIconsStart() {
    const observer = new MutationObserver(records => {
        records.forEach(r => r.addedNodes.forEach(n => { if (n.isConnected) uiIconize(n); }));
    });
    const watch = el => {
        if (el.classList.contains('grid')) return;
        if (el.querySelector('.grid')) Array.from(el.children).forEach(watch);
        else observer.observe(el, { childList: true, subtree: true });
    };
    const roots = Array.from(document.querySelectorAll('.modal-overlay, .battle-header, .top-bar'))
        .concat(UI_ICON_WATCH.map(id => document.getElementById(id)).filter(Boolean));
    roots.forEach(el => { uiIconize(el); watch(el); });
    observer.observe(document.body, { childList: true }); // the toasts
    document.querySelectorAll('[data-ico]').forEach(el => { el.innerHTML = uiIcon(el.dataset.ico); });
}

uiIconsStart();
