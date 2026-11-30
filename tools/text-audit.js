// Dev tool: paste into the console of tests/screens.html (or run it there).
// textAudit(world.win) lists every visible text smaller than 12 px, and
// every box whose one-line text is cut off - on the screen as it is now.
function textAudit(win, min) {
    const doc = win.document, small = {}, cut = {};
    const walk = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const el = n.parentElement, text = n.nodeValue.trim();
        if (!text || !el || /^(SCRIPT|STYLE|OPTION)$/.test(el.tagName) || !/[\p{L}\p{N}]/u.test(text)) continue;
        const r = el.getBoundingClientRect(), cs = win.getComputedStyle(el);
        if (!r.width || !r.height || cs.visibility === 'hidden' || r.bottom < 0 || r.top > win.innerHeight) continue;
        // an SVG's text shrinks and grows with its picture
        const svg = el.ownerSVGElement, k = svg && el.getScreenCTM ? el.getScreenCTM().a : 1;
        const px = parseFloat(cs.fontSize) * k, id = el.tagName.toLowerCase() + '.' + String((el.className && el.className.baseVal) || el.className || '').split(' ')[0] + (el.parentElement ? ' < ' + (el.parentElement.id || String(el.parentElement.className).split(' ')[0]) : '');
        if (px < (min || 12)) small[id] = px.toFixed(1) + ' ' + text.slice(0, 18);
        if (!svg && el.scrollWidth > el.clientWidth + 1 && cs.overflowX !== 'visible' && el.clientWidth) cut[id] = text.slice(0, 24);
    }
    return { small, cut };
}
