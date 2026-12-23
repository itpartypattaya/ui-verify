/*
 * ui-verify · grid — repeated items (cards, tiles, covers) that should be the
 * same size and are not.
 *
 * Two modes:
 *  - { cells: '.card', inner: '.card img' } — sizes of exactly these elements;
 *  - no selectors — auto: every grid/flex container with ≥ 3 card-like children
 *    (≥ 100×60, not bare images/controls) that share a class (.card and
 *    .card.featured count together) or have none is checked for differing widths, differing heights within a row, and
 *    differing media (first img/video) sizes. Widths of content-sized flex items
 *    (flex: 0 1 auto: pills, tags) are not compared — they differ on purpose;
 *    use selector mode when such items are meant to be equal. Widths that stay
 *    the same with every item emptied (a 1.5fr 1fr 1fr template, flex-grow
 *    ratios) are by design: listed in byDesign, not reported as a defect.
 * One size per list = even. Several = defect, and the outliers are named. When
 * only an item with other classes differs (a highlighted card that is taller),
 * that may be intended: listed in variants, ok null. Nothing to compare is ok
 * null as well; containers whose children have nothing in common are named in
 * notCompared.
 *
 * Options: { cells, inner, tolerance = 1, max = 10, minW = 100, minH = 60 }
 * Returns: { ok, checkedGroups, groups[], variants[], byDesign[], notCompared[] } (auto)
 *       or { ok, cells[], inner[], hidden } (selectors)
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
    check: 'grid', ok: null, missingCapabilities,
    error: 'required browser APIs are unavailable: ' + missingCapabilities.join(', '),
    next: 'Run this check in a full page JavaScript context (Playwright/DevTools or Claude browser tools); see references/adapters.md',
  });
  needs('document.body', () => typeof document !== 'undefined' && !!document.body);
  needs('getComputedStyle', () => typeof getComputedStyle === 'function');
  needs('Number.parseFloat', () => typeof Number.parseFloat === 'function');
  if (missingCapabilities.length) return unsupported();
  const parseFloat = Number.parseFloat;

  const { cells = null, inner = null, tolerance = 1, max = 10, minW = 100, minH = 60 } = opts;
  const name = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    const c = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean) : [];
    if (c.length) s += '.' + c.slice(0, 3).join('.') + (c.length > 3 ? '…' : '');
    if (!el.id && !c.length && el.parentElement) { const a = el.parentElement.closest('[id]'); if (a) s = '#' + a.id + ' ' + s; }
    return s;
  };
  if (!innerWidth) return { check: 'grid', ok: null, error: 'viewport is 0 — set an explicit viewport size first (see settle.js)' };
  const box = (el) => {
    const r = el.getBoundingClientRect();
    return { el, w: r.width, h: r.height, top: Math.round(r.top + scrollY), mid: Math.round(r.top + scrollY + r.height / 2) };
  };
  const same = (a, b) => Math.abs(a - b) <= tolerance;
  // cluster numbers within tolerance → [{ value, count, els }], most common first
  const cluster = (items, key) => {
    const out = [];
    for (const it of items) {
      const c = out.find((o) => same(o.value, it[key]));
      if (c) { c.count++; c.els.push(it.el); } else out.push({ value: it[key], count: 1, els: [it.el] });
    }
    return out.sort((a, b) => b.count - a.count);
  };
  // groups of equal size, within the tolerance on both axes
  const sizes = (els) => {
    const groups = [];
    for (const el of els) {
      const b = box(el);
      const g = groups.find((x) => same(x.w, b.w) && same(x.h, b.h));
      if (g) g.list.push(el); else groups.push({ w: b.w, h: b.h, list: [el] });
    }
    return groups
      .map((g) => ({ size: `${Math.round(g.w)}×${Math.round(g.h)}`, count: g.list.length, examples: g.list.slice(0, 3).map(name) }))
      .sort((a, b) => b.count - a.count);
  };
  const hint = (el) => {
    const cs = getComputedStyle(el);
    const wider = el.scrollWidth > el.clientWidth + 1;
    return {
      minWidth: cs.minWidth,
      contentWiderThanBox: wider,
      fix: cs.minWidth === 'auto' ? 'grid/flex items default to min-width: auto (= min-content). Set min-width: 0 on the item — and on nested flex/grid children if the wide content is deeper' : null,
    };
  };

  if (cells || inner) {
    const pick = (s) => {
      try { return [...document.querySelectorAll(s)]; } catch { return null; }
    };
    const ce = cells ? pick(cells) : [];
    const ie = inner ? pick(inner) : [];
    if (ce === null || ie === null) return { check: 'grid', ok: null, error: 'invalid selector' };
    const empty = [cells && !ce.length && cells, inner && !ie.length && inner].filter(Boolean);
    if (empty.length) return { check: 'grid', ok: null, error: `nothing matches ${empty.join(', ')}` };
    const shown = (els) => els.filter((el) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0; });
    const c = sizes(shown(ce));
    const i = sizes(shown(ie));
    const hidden = ce.length + ie.length - shown(ce).length - shown(ie).length;
    const few = [cells && shown(ce).length < 2 && cells, inner && shown(ie).length < 2 && inner].filter(Boolean);
    const uneven = c.length > 1 || i.length > 1;
    const out = { check: 'grid', ok: uneven ? false : few.length ? null : true, cells: c, inner: i, hidden };
    if (few.length && !uneven) out.error = `fewer than two visible elements match ${few.join(', ')} — nothing to compare`;
    return out;
  }

  // Uneven widths are by design when the container lays the items out the same way with all of
  // them emptied (an explicit 1.5fr 1fr 1fr template, flex-grow ratios); a content blowout (a long
  // word under min-width: auto) disappears with the content. Probe: a hidden copy of the
  // container with shallow item clones, measured and removed in the same task (never painted).
  const widthsByDesign = (parent, items) => {
    let copy = null;
    try {
      copy = parent.cloneNode(false);
      for (const ch of parent.children) copy.appendChild(ch.cloneNode(false));
      const pcs = getComputedStyle(parent);
      copy.style.setProperty('position', 'absolute', 'important');
      copy.style.setProperty('visibility', 'hidden', 'important');
      copy.style.setProperty('width', pcs.width, 'important');
      parent.after(copy);
      const at = [...parent.children];
      return items.every((it) => {
        const c = copy.children[at.indexOf(it.el)];
        return !!c && Math.abs(c.getBoundingClientRect().width - it.w) <= Math.max(2, tolerance);
      });
    } catch {
      return false; // cannot tell (read-only DOM) — keep reporting it
    } finally {
      if (copy) copy.remove();
    }
  };
  const byDesign = [];
  const variants = [];
  const notCompared = [];
  let checkedGroups = 0;
  const sig = (el) => el.tagName + '.' + [...el.classList].sort().join('.');
  const groups = [];
  const inspect = (parent, d, items) => {
    const problems = [];
    const outliers = new Set();
    let widthsOff = false;
    // content-sized flex items (flex: 0 1 auto — pills, tags, nav links) differ in width on purpose
    const contentSized = d.includes('flex') && items.every((it) => {
      const ics = getComputedStyle(it.el);
      return ics.flexBasis === 'auto' && parseFloat(ics.flexGrow) === 0;
    });
    const widths = cluster(items, 'w');
    if (widths.length > 1 && !contentSized && widthsByDesign(parent, items)) {
      const pcs = getComputedStyle(parent);
      byDesign.push({ container: name(parent), template: d.includes('grid') ? pcs.gridTemplateColumns : `${pcs.flexDirection} ${pcs.flexWrap}`, widths: widths.map((w) => Math.round(w.value)) });
    } else if (widths.length > 1 && !contentSized) {
      widthsOff = true;
      problems.push(`widths differ: ${widths.map((w) => `${Math.round(w.value)}px ×${w.count}`).join(', ')}`);
      widths.slice(1).forEach((w) => w.els.forEach((e) => outliers.add(e)));
    }
    // a row = items with a common top edge, or a common middle (align-items: center)
    for (const line of ['top', 'mid']) {
      const before = problems.length;
      for (const row of cluster(items, line)) {
        const inRow = items.filter((it) => row.els.includes(it.el));
        const hs = cluster(inRow, 'h');
        if (hs.length > 1) {
          problems.push(`heights differ in the row at y=${Math.round(Math.min(...inRow.map((it) => it.top)))}: ${hs.map((h) => `${Math.round(h.value)}px ×${h.count}`).join(', ')}`);
          hs.slice(1).forEach((h) => h.els.forEach((e) => outliers.add(e)));
        }
      }
      if (problems.length > before) break;
    }
    const media = items
      .map((it) => ({ it, m: it.el.querySelector('img, video, picture, svg') }))
      .filter((x) => x.m)
      .map((x) => ({ ...box(x.m), card: x.it.el }));
    if (media.length >= 3) {
      const mw = cluster(media, 'w');
      const mh = cluster(media, 'h');
      if (mw.length > 1 || mh.length > 1) {
        problems.push(`media sizes differ: ${[...new Set(media.map((m) => `${Math.round(m.w)}×${Math.round(m.h)}`))].join(', ')}`);
        [...mw.slice(1), ...mh.slice(1)].forEach((g) => g.els.forEach((e) => outliers.add(media.find((m) => m.el === e).card)));
      }
    }
    if (!problems.length) return null;
    const pcs = getComputedStyle(parent);
    return {
      widthsOff,
      report: {
        container: name(parent),
        display: d,
        template: d.includes('grid') ? pcs.gridTemplateColumns : `${pcs.flexDirection} ${pcs.flexWrap}`,
        items: items.length,
        item: name(items[0].el),
        problems,
        outliers: [...outliers].slice(0, 5).map((el) => ({ el: name(el), size: `${Math.round(box(el).w)}×${Math.round(box(el).h)}`, ...hint(el) })),
      },
    };
  };
  const group = (items, key) => {
    const m = new Map();
    for (const it of items) for (const k of key(it.el)) m.set(k, [...(m.get(k) || []), it]);
    return [...m.values()].sort((x, y) => y.length - x.length);
  };
  for (const parent of document.body.querySelectorAll('*')) {
    if (groups.length >= max) break;
    const d = getComputedStyle(parent).display;
    if (!/grid|flex/.test(d)) continue;
    // bare images/media in a row are usually a gallery of mixed sizes on purpose; cards are what should match
    const kids = [...parent.children]
      .filter((el) => !/^(IMG|PICTURE|VIDEO|CANVAS|SVG|IFRAME|INPUT|BUTTON|SELECT|TEXTAREA)$/i.test(el.tagName))
      .map(box)
      .filter((b) => b.w >= minW && b.h >= minH);
    if (kids.length < 3) continue;
    const alike = group(kids, (el) => [sig(el)]).filter((g) => g.length >= 3);
    // cards with an extra class on some of them: the largest set sharing a class (or a tag, when most have no class)
    const plain = kids.filter((k) => !k.el.classList.length);
    const mixed = [
      ...group(kids, (el) => [...el.classList].map((c) => `${el.tagName}.${c}`)),
      ...(plain.length >= 2 ? [kids.filter((k) => k.el.tagName === plain[0].el.tagName)] : []),
    ].filter((g) => g.length >= 3 && new Set(g.map((k) => sig(k.el))).size > 1).sort((x, y) => y.length - x.length)[0];
    if (!alike.length && !mixed) { notCompared.push(name(parent)); continue; }
    const found = alike.map((g) => inspect(parent, d, g)).filter(Boolean);
    checkedGroups += alike.length;
    if (mixed && !found.length) {
      checkedGroups++;
      const all = inspect(parent, d, mixed);
      const main = group(mixed, (el) => [sig(el)])[0];
      // a blowout among mostly identical cards, or a difference between the identical ones, is a defect;
      // a difference only the odd card shows may be its design
      if (all && ((all.widthsOff && main.length * 2 > mixed.length) || (main.length === 2 && inspect(parent, d, main)))) found.push(all);
      else if (all) variants.push(all.report);
    }
    groups.push(...found.map((f) => f.report));
  }
  const out = { check: 'grid', ok: groups.length ? false : variants.length || !checkedGroups ? null : true, checkedGroups, groups, variants: variants.slice(0, max), byDesign: byDesign.slice(0, max), notCompared: notCompared.slice(0, max) };
  if (!checkedGroups) out.error = 'no grid/flex container with three or more comparable cards — nothing was checked; name the cards with { cells, inner }';
  else if (variants.length && !groups.length) out.note = 'cards differ only where one of them has other classes (see variants) — intended highlight or defect? Compare with the design, or use { cells }';
  return out;
}
