/*
 * ui-verify · overflow — does the page scroll sideways, and who is pushing it?
 *
 * Lists the OUTERMOST elements that stick out of the viewport. Elements inside
 * a legitimate scroller or clipper (carousel, table wrapper, overflow: hidden)
 * and fixed-position layers are ignored — they do not widen the page.
 * Run it at the width where it breaks; overflow often lives between breakpoints
 * (widths.js finds those widths).
 *
 * Options: { max = 10, tolerance = 1 }
 * Only the side that scrolls counts (right in LTR, left in RTL); boxes sticking
 * out of the other side are cut off without a scrollbar and are listed in
 * offscreenOtherSide instead.
 *
 * Returns: { ok, scrollWidth, clientWidth, overflowPx, masked, culprits[], offscreenOtherSide[] }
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
    check: 'overflow', ok: null, missingCapabilities,
    error: 'required browser APIs are unavailable: ' + missingCapabilities.join(', '),
    next: 'Run this check in a full page JavaScript context (Playwright/DevTools or Claude browser tools); see references/adapters.md',
  });
  needs('document.body', () => typeof document !== 'undefined' && !!document.body);
  needs('getComputedStyle', () => typeof getComputedStyle === 'function');
  if (missingCapabilities.length) return unsupported();

  const { max = 10, tolerance = 1 } = opts;
  const de = document.documentElement;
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
  if (!innerWidth) return { check: 'overflow', ok: null, error: 'viewport is 0 — set an explicit viewport size first (see settle.js)' };

  const vw = de.clientWidth;
  // does this box contain absolutely positioned descendants?
  const holds = (cs) => cs.position !== 'static' || cs.willChange !== 'auto' || (cs.containerType && cs.containerType !== 'normal')
    || [cs.transform, cs.translate, cs.rotate, cs.scale, cs.perspective, cs.filter, cs.backdropFilter, cs.contain].some((v) => v && v !== 'none');
  // a clipper or scroller holds only what is laid out through it: an absolute box escapes static ones
  const ignored = (el) => {
    let free = getComputedStyle(el).position === 'absolute';
    if (getComputedStyle(el).position === 'fixed') return true;
    for (let n = el.parentElement; n && n !== de; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (free && !holds(cs)) continue;
      if (n !== document.body && cs.overflowX !== 'visible') return true;
      if (cs.position === 'fixed') return true;
      free = cs.position === 'absolute';
    }
    return false;
  };

  // only the inline-end side scrolls (right in LTR, left in RTL); sticking out of the start side
  // cuts content off without a scrollbar, so it is listed separately, not called overflow
  const rtl = getComputedStyle(de).direction === 'rtl';
  const d = de.getBoundingClientRect();
  const out = [];
  const other = [];
  for (const el of document.body.querySelectorAll('*')) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const left = r.left - d.left;
    const right = r.right - d.left;
    const pastEnd = rtl ? left < -tolerance : right > vw + tolerance;
    const pastStart = rtl ? right > vw + tolerance : left < -tolerance;
    if (!pastEnd && !pastStart) continue;
    if (ignored(el)) continue;
    (pastEnd ? out : other).push({ el, left, right, width: r.width });
  }
  const outermost = (list) => {
    const set = new Set(list.map((o) => o.el));
    return list.filter((o) => {
      for (let p = o.el.parentElement; p; p = p.parentElement) if (set.has(p)) return false;
      return true;
    });
  };
  const outer = outermost(out);

  const culprits = outer.slice(0, max).map((o) => {
    const cs = getComputedStyle(o.el);
    const parent = o.el.parentElement;
    const pw = parent ? parent.clientWidth : vw;
    const inner = out
      .filter((d) => d.el !== o.el && o.el.contains(d.el) && d.width > o.el.clientWidth + tolerance)
      .slice(0, 3)
      .map((d) => ({ el: name(d.el), width: Math.round(d.width) }));
    return {
      el: name(o.el),
      text: text(o.el),
      side: rtl ? 'left' : 'right',
      left: Math.round(o.left),
      right: Math.round(o.right),
      width: Math.round(o.width),
      parentWidth: pw,
      why: o.width > pw + tolerance
        ? 'wider than its container (fixed width, min-content of a long word/table/pre/image, or a grid/flex item without min-width: 0)'
        : 'shifted out (left/right offset, transform, negative margin, 100vw with a scrollbar)',
      style: { width: cs.width, minWidth: cs.minWidth, maxWidth: cs.maxWidth, position: cs.position, transform: cs.transform, whiteSpace: cs.whiteSpace },
      widerChildren: inner,
    };
  });

  const bodyX = getComputedStyle(document.body).overflowX;
  const htmlX = getComputedStyle(de).overflowX;
  const masked = htmlX !== 'visible' ? `html { overflow-x: ${htmlX} }` : bodyX !== 'visible' ? `body { overflow-x: ${bodyX} }` : null;

  const overflowPx = Math.max(0, de.scrollWidth - vw);
  return {
    check: 'overflow',
    ok: de.scrollWidth <= vw + tolerance && culprits.length === 0,
    viewport: innerWidth,
    clientWidth: vw,
    scrollWidth: de.scrollWidth,
    overflowPx,
    masked: masked && culprits.length ? `${masked} hides the scrollbar, but the culprits below are cut off, not fixed` : masked,
    culprits,
    note: overflowPx > tolerance && !culprits.length ? 'the page is wider than the viewport, but no element box sticks out — look for overflowing text (clipped.js), ::before/::after, margins or shadow DOM' : undefined,
    total: outer.length,
    offscreenOtherSide: outermost(other).slice(0, max).map((o) => ({ el: name(o.el), left: Math.round(o.left), right: Math.round(o.right), note: 'sticks out of the non-scrolling side — cut off, no scrollbar (fine for decorations)' })),
  };
}
