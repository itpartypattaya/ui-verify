/*
 * ui-verify · clipped — text that is cut off or spills out of its box.
 *
 * Works from the text itself: the line boxes of every text node (Range rects)
 * are compared with (a) its own block box — text sticking out = "spills"
 * (long word in a narrow button, too much copy in a fixed-height card) — and
 * (b) every ancestor that clips (overflow: hidden/clip) — text beyond it is
 * "clipped", i.e. invisible. Each axis is judged on its own: what a box scrolls
 * is reachable, what it hides is not (overflow-x: hidden with overflow-y: auto).
 * Whole items beside the visible part of a slider (a transformed track in an
 * overflow: hidden box) are listed in offscreen, not reported as cut; without
 * a track the check cannot tell whether anything brings them in — ok null.
 * Intentional truncation (text-overflow: ellipsis, line-clamp) and
 * visually-hidden helpers (.sr-only) are counted separately, not reported.
 *
 * Options: { max = 15, tolerance = 2, limit = 3000 }
 * A limit that was reached is reported (truncated) and never a pass.
 * Returns: { ok, issues[], offscreen[], intentional{}, scannedTextNodes, truncated }
 */
(opts = {}) => {
  // Probe capabilities before measuring or changing the page. Browser-tool
  // evaluation can expose a read-only DOM rather than a complete window.
  const missingCapabilities = [];
  const needs = (api, test) => {
    try { if (test()) return; } catch { /* unavailable in this context */ }
    missingCapabilities.push(api);
  };
  const unsupported = () => ({
    check: 'clipped', ok: null, missingCapabilities,
    error: 'required browser APIs are unavailable: ' + missingCapabilities.join(', '),
    next: 'Run this check in a full page JavaScript context (Playwright/DevTools or Claude browser tools); see references/adapters.md',
  });
  needs('document.body', () => typeof document !== 'undefined' && !!document.body);
  needs('getComputedStyle', () => typeof getComputedStyle === 'function');
  needs('Number.parseFloat', () => typeof Number.parseFloat === 'function');
  needs('document.createTreeWalker', () => typeof document.createTreeWalker === 'function');
  needs('document.createRange', () => typeof document.createRange === 'function');
  if (missingCapabilities.length) return unsupported();
  const parseFloat = Number.parseFloat;

  const { max = 15, tolerance = 2, limit = 3000 } = opts;
  const name = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    const c = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean) : [];
    if (c.length) s += '.' + c.slice(0, 3).join('.') + (c.length > 3 ? '…' : '');
    if (!el.id && !c.length && el.parentElement) { const a = el.parentElement.closest('[id]'); if (a) s = '#' + a.id + ' ' + s; }
    return s;
  };
  // a text sample for the report; what is typed into a field never goes in — the field is named instead
  const FIELD = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
  const words = (n) => (n.nodeType === 3 ? n.nodeValue : n.nodeType === 1 && !n.matches(`${FIELD}, script, style`) ? [...n.childNodes].map(words).join('') : '');
  const text = (el) => {
    const f = el.closest(FIELD);
    const s = !f ? words(el) : /^(submit|button|reset)$/.test(f.type) ? f.value
      : `[${f.type || 'editable text'}] ${f.getAttribute('aria-label') || (f.labels && f.labels[0] && words(f.labels[0])) || f.getAttribute('name') || ''}`;
    return s.trim().replace(/\s+/g, ' ').slice(0, 40);
  };
  if (!innerWidth) return { check: 'clipped', ok: null, error: 'viewport is 0 — set an explicit viewport size first (see settle.js)' };
  const blockOf = (el) => {
    for (let n = el; n; n = n.parentElement) if (!/^(inline|contents)$/.test(getComputedStyle(n).display)) return n;
    return document.body;
  };
  const padBox = (n) => {
    const r = n.getBoundingClientRect();
    const cs = getComputedStyle(n);
    return { l: r.left + parseFloat(cs.borderLeftWidth), r: r.right - parseFloat(cs.borderRightWidth), t: r.top + parseFloat(cs.borderTopWidth), b: r.bottom - parseFloat(cs.borderBottomWidth) };
  };
  const beyond = (rects, box, tolY) => {
    let x = 0;
    let y = 0;
    for (const r of rects) {
      x = Math.max(x, box.l - r.left, r.right - box.r);
      y = Math.max(y, box.t - r.top, r.bottom - box.b);
    }
    return { x: x > tolerance ? Math.round(x) : 0, y: y > tolY ? Math.round(y) : 0 };
  };

  // the track of a slider between the clipper and the text: a transformed (or animated) box
  // whose children stand side by side, the text being in one of them
  const track = (from, clipper) => {
    for (let slide = from, n = from.parentElement; n && n !== clipper; slide = n, n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.transform === 'none' && (cs.translate || 'none') === 'none' && cs.animationName === 'none') continue;
      const s = slide.getBoundingClientRect();
      if (s.width > clipper.getBoundingClientRect().width + tolerance) return false; // never fits: the cut stays in every position
      if ([...n.children].some((c) => c !== slide && Math.abs(c.getBoundingClientRect().left - s.left) >= s.width * 0.5)) return true;
    }
    return false;
  };
  const issues = new Map();
  const offscreen = new Map();
  const intentional = { ellipsis: 0, lineClamp: 0, visuallyHidden: 0 };
  const counted = new Set();
  const walker = document.createTreeWalker(document.body, 4 /* SHOW_TEXT */, { acceptNode: (t) => (t.nodeValue.trim() ? 1 : 3) });
  let n = 0;
  let t;
  for (; (t = walker.nextNode()) && n < limit; n++) {
    const p = t.parentElement;
    if (!p || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|OPTION|TEXTAREA|TITLE)$/.test(p.tagName) || p.namespaceURI === 'http://www.w3.org/2000/svg') continue;
    if (p.checkVisibility && !p.checkVisibility({ visibilityProperty: true, checkVisibilityCSS: true })) continue;
    const range = document.createRange();
    range.selectNodeContents(t);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
    if (!rects.length) continue;
    const fs = parseFloat(getComputedStyle(p).fontSize) || 16;
    const tolY = Math.max(tolerance, fs * 0.3); // glyph boxes exceed tight line-heights a little
    const block = blockOf(p);
    const sample = p.closest(FIELD) ? text(p) : t.nodeValue.trim().replace(/\s+/g, ' ').slice(0, 40);

    // (b) clipping ancestors, nearest first
    let clippedBy = null;
    let live = rects; // the parts of the text that are still reachable on screen
    for (let a = block; a && a !== document.documentElement; a = a.parentElement) {
      const cs = getComputedStyle(a);
      const ox = cs.overflowX;
      const oy = cs.overflowY;
      if (ox === 'visible' && oy === 'visible') {
        if (cs.position === 'fixed') break; // nothing above a fixed box clips it (transformed ancestors aside)
        continue;
      }
      const scrollsX = /auto|scroll/.test(ox);
      const scrollsY = /auto|scroll/.test(oy);
      const ar = a.getBoundingClientRect();
      if (!scrollsX && !scrollsY && (ar.width <= 2 || ar.height <= 2 || cs.clip !== 'auto' || /inset\(50%/.test(cs.clipPath))) {
        if (!counted.has(a)) { counted.add(a); intentional.visuallyHidden++; }
        clippedBy = 'intentional';
        break;
      }
      const pb = padBox(a);
      const o = beyond(live, pb, tolY);
      // only the axis that clips hides anything: a visible one shows it (overflow-x: clip), a scrolling one reaches it
      if (ox === 'visible' || scrollsX) o.x = 0;
      if (oy === 'visible' || scrollsY) o.y = 0;
      if (o.x && !o.y) {
        const slider = track(block, a);
        if (slider || live.every((r) => r.left >= pb.r || r.right <= pb.l)) {
          const k = name(a);
          if (!offscreen.has(k)) offscreen.set(k, { box: k, text: sample, count: 0, slider });
          const e = offscreen.get(k);
          e.count++;
          e.slider = e.slider && slider;
          if (!slider) { clippedBy = a; break; }
          live = []; // the slide as a whole; its own overflow is judged below
          break;
        }
      }
      if (o.x || o.y) {
        // an ellipsis marks a cut at the end of the line, not lines missing below
        const ellipsis = cs.textOverflow === 'ellipsis' && !o.y;
        if (ellipsis || (cs.webkitLineClamp && cs.webkitLineClamp !== 'none')) {
          if (!counted.has(a)) { counted.add(a); intentional[ellipsis ? 'ellipsis' : 'lineClamp']++; }
          clippedBy = 'intentional';
          break;
        }
        const k = 'clipped|' + name(a);
        if (!issues.has(k)) {
          issues.set(k, {
            kind: 'clipped', box: name(a), text: sample, hiddenPx: o,
            boxSize: `${Math.round(ar.width)}×${Math.round(ar.height)}`,
            style: { overflow: `${ox} ${oy}`, height: cs.height, maxHeight: cs.maxHeight, whiteSpace: cs.whiteSpace },
          });
        }
        clippedBy = a;
        break;
      }
      if (cs.position === 'fixed') break; // the fixed box itself was inspected; its ancestors do not clip it
      if (scrollsX || scrollsY) { // only what shows inside a scroller can still be cut by a clipper further out
        live = live
          .map((r) => ({ left: Math.max(r.left, pb.l), right: Math.min(r.right, pb.r), top: Math.max(r.top, pb.t), bottom: Math.min(r.bottom, pb.b) }))
          .filter((r) => r.right > r.left && r.bottom > r.top);
        if (!live.length) break;
      }
    }
    if (clippedBy) continue;

    // (a) spilling out of its own block box, on every axis that does not clip
    // (overflow-x: clip keeps overflow-y visible, so text can still fall out of the bottom)
    const bcs = getComputedStyle(block);
    const scrolls = /auto|scroll/.test(bcs.overflowX) || /auto|scroll/.test(bcs.overflowY);
    if (!scrolls && block !== document.body) {
      const o = beyond(rects, padBox(block), tolY);
      if (bcs.overflowX !== 'visible') o.x = 0;
      if (bcs.overflowY !== 'visible') o.y = 0;
      if (o.x || o.y) {
        const k = 'spills|' + name(block);
        if (!issues.has(k)) {
          const br = block.getBoundingClientRect();
          issues.set(k, {
            kind: 'spills', box: name(block), text: sample, outsidePx: o,
            boxSize: `${Math.round(br.width)}×${Math.round(br.height)}`,
            style: { width: bcs.width, height: bcs.height, whiteSpace: bcs.whiteSpace, overflowWrap: bcs.overflowWrap, wordBreak: bcs.wordBreak },
            hint: o.x ? 'unbreakable word/URL or nowrap — overflow-wrap: anywhere (or min-width: 0 on a flex/grid parent)' : 'fixed height smaller than the text — use min-height, or let it grow',
          });
        }
      }
    }
  }
  const list = [...issues.values()];
  const off = [...offscreen.values()];
  const truncated = !!t; // the walker had more text when the limit was reached
  const out = { check: 'clipped', ok: list.length ? false : truncated || off.some((e) => !e.slider) ? null : true, issues: list.slice(0, max), total: list.length, offscreen: off.slice(0, max), intentional, scannedTextNodes: n, truncated };
  const notes = [];
  if (truncated) notes.push(`limit reached: only the first ${n} text nodes were scanned — re-run with a higher limit`);
  if (off.some((e) => !e.slider)) notes.push('whole items lie outside an overflow: hidden box (offscreen, slider: false) — a carousel driven by scroll or left/right, or content nobody can reach? Try to bring them in');
  if (notes.length) out.notes = notes;
  return out;
}
