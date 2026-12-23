/*
 * ui-verify · glyphs — are these characters really drawn by the intended font?
 *
 * A missing glyph raises no error: the browser silently borrows it from another
 * font, and it sits off the baseline or looks bolder. Font subsets drop arrows,
 * check marks and currency signs all the time.
 *
 * Method: wait for the font (document.fonts.load with the exact characters, so
 * unicode-range subsets load too), then measure each character in two stacks
 * with different fallbacks ("Family", monospace / "Family", serif). If the
 * family has the glyph both widths are equal; if it does not, each width equals
 * its fallback's. When the two fallbacks happen to agree the answer is
 * "unknown", not a guess.
 *
 * Options: { family, chars = '€£₽₸₺→←↑↓✓✕×≈≠≤≥…«»„“”—–№°±', weight = '400', style = 'normal' }
 *          or { selector } — weight, style and characters taken from that element, and the
 *          family that draws it: the first one of its font-family list that is a declared web
 *          font or is available here (names of other systems' fonts are skipped: skippedFamilies).
 *          ok is null when only a generic family (sans-serif …) is left — the browser picks.
 * Returns: { ok, family, skippedFamilies[], familyAvailable, source ('web font' | 'installed font' | 'unavailable'), faces[], missing[], unknown[], present }
 * The width comparison is a heuristic; the exact answer is in the font file (e.g. fontTools).
 */
async (opts = {}) => {
  // Probe capabilities before measuring or changing the page. Browser-tool
  // evaluation can expose a read-only DOM rather than a complete window.
  const missingCapabilities = [];
  const needs = (api, test) => {
    try { if (test()) return; } catch { /* unavailable in this context */ }
    missingCapabilities.push(api);
  };
  const unsupported = () => ({
    check: 'glyphs', ok: null, missingCapabilities,
    error: 'required browser APIs are unavailable: ' + missingCapabilities.join(', '),
    next: 'Run this check in a full page JavaScript context (Playwright/DevTools or Claude browser tools); see references/adapters.md',
  });
  needs('document.body', () => typeof document !== 'undefined' && !!document.body);
  needs('getComputedStyle', () => typeof getComputedStyle === 'function');
  needs('document.createElement', () => typeof document.createElement === 'function');
  needs('document.fonts iterator', () => !!document.fonts && typeof document.fonts[Symbol.iterator] === 'function');
  needs('document.fonts.load', () => typeof document.fonts.load === 'function');
  needs('Canvas 2D', () => !!document.createElement('canvas').getContext('2d'));
  needs('setTimeout', () => typeof setTimeout === 'function');
  if (missingCapabilities.length) return unsupported();

  let { family = null, chars = null, weight = null, style = null } = opts;
  const { selector = null } = opts;
  let stack = null;
  if (selector) {
    const el = document.querySelector(selector);
    if (!el) return { check: 'glyphs', ok: null, error: `no element matches ${selector}` };
    const cs = getComputedStyle(el);
    if (!family) stack = (cs.fontFamily.match(/"[^"]*"|'[^']*'|[^,]+/g) || []).map((f) => f.trim()).filter(Boolean);
    weight = weight || cs.fontWeight;
    style = style || cs.fontStyle;
    // what is typed into a field stays out of the report: such an element is checked with the default characters
    chars = chars || (el.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])') ? null : el.textContent);
  }
  if (!family && !stack) return { check: 'glyphs', ok: null, error: 'pass { family } or { selector }' };
  weight = weight || '400';
  style = style || 'normal';
  chars = [...new Set([...(chars || '€£₽₸₺→←↑↓✓✕×≈≠≤≥…«»„“”—–№°±')])].filter((c) => c.trim());

  const font = (list) => `${style} ${weight} 72px ${list}`;
  const ctx = document.createElement('canvas').getContext('2d');
  const width = (list, ch) => { ctx.font = font(list); return ctx.measureText(ch).width; };
  const eq = (a, b) => Math.abs(a - b) < 0.01;
  const facesOf = (fam) => [...document.fonts].filter((f) => f.family.replace(/["']/g, '') === fam);
  // `css` is the family as written in a font list: quoted, or a keyword such as system-ui
  const load = async (css, fam) => {
    let loaded = [];
    try {
      loaded = await Promise.race([
        document.fonts.load(font(css), chars.join('')),
        new Promise((r) => setTimeout(() => r([]), 5000)),
      ]);
    } catch { /* invalid family string */ }
    return loaded.length > 0 || facesOf(fam).some((f) => f.status === 'loaded');
  };
  // is the family drawable at all? an installed (local) font is not in document.fonts but still renders
  const SAMPLE = 'mmmmmmmmmmlliI0Oo@WQ';
  const installed = (css) => !eq(width(`${css}, monospace`, SAMPLE), width('monospace', SAMPLE)) || !eq(width(`${css}, serif`, SAMPLE), width('serif', SAMPLE));
  const skippedFamilies = [];
  let quoted = `"${family}"`;
  if (stack) {
    for (const f of stack) {
      const fam = f.replace(/^["']|["']$/g, '');
      if (f === fam && /^(serif|sans-serif|monospace|cursive|fantasy|math|emoji|fangsong)$/i.test(f)) break; // the browser's choice from here on
      if (facesOf(fam).length || installed(f)) { family = fam; quoted = f; break; }
      skippedFamilies.push(fam);
    }
    if (!family) return { check: 'glyphs', ok: null, skippedFamilies, error: `no named family of "${stack.join(', ')}" is available here — a generic font chosen by the browser draws the text, there is no intended font to check` };
  }
  const webLoaded = await load(quoted, family);
  const faces = facesOf(family).map((f) => ({ status: f.status, weight: f.weight, style: f.style, unicodeRange: f.unicodeRange }));
  const familyAvailable = webLoaded || installed(quoted);
  const source = webLoaded ? 'web font' : familyAvailable ? 'installed font' : 'unavailable';
  const absent = `"__ui_verify_absent_${Math.random().toString(36).slice(2)}__"`;
  const missing = [];
  const unknown = [];
  let present = 0;
  for (const ch of chars) {
    const a1 = width(`${quoted}, monospace`, ch);
    const a2 = width(`${quoted}, serif`, ch);
    const b1 = width(`${absent}, monospace`, ch);
    const b2 = width(`${absent}, serif`, ch);
    if (eq(a1, b1) && eq(a2, b2)) {
      if (eq(b1, b2)) unknown.push(ch);
      else missing.push(ch);
    } else if (eq(a1, a2)) present++;
    else unknown.push(ch);
  }
  const out = {
    check: 'glyphs',
    ok: missing.length ? false : unknown.length ? null : true,
    family, weight, style,
    skippedFamilies: stack ? skippedFamilies : undefined,
    familyAvailable,
    source,
    faces,
    missing,
    unknown,
    present,
  };
  if (!familyAvailable) out.note = 'the family is not available at all (wrong name, failed web-font file, not installed) — every character is drawn by a fallback';
  else if (source === 'installed font') out.note = 'installed (local) font: other visitors may not have it — check the @font-face/web-font setup if that matters';
  if (unknown.length) out.unknownNote = 'both fallbacks draw these at the same width — cannot tell; check the font file (e.g. fontTools) or a zoomed screenshot';
  return out;
}
