/*
 * ui-verify · contrast — WCAG 2 contrast of text against what is really under it.
 *
 * Not "first non-transparent background of a parent": the check hit-tests each
 * line of the text (document.elementsFromPoint), walks every layer beneath it —
 * siblings, overlays, translucent panels, gradients, image pixels — and
 * composites them back together, including group opacity of ancestors.
 * Any CSS colour works (oklch, lab, color-mix, color(srgb …)): colours are
 * normalised through a 1×1 canvas instead of a regex.
 *
 * - A linear gradient is computed where the text lies: its angle, stops,
 *   background-size/-position/-repeat. An underline or an accent stripe drawn
 *   with a gradient is not "under" the text; a scrim is as dark as it is there.
 *   Other gradients (radial, conic, fixed, rotated) give a bound over all their
 *   colours: pass or fail only when every colour agrees, else inconclusive.
 * - Over an <img>/<video> (same-origin or CORS) the pixels under each line are
 *   read, about one per CSS pixel (up to 256×16, nearest-neighbour, so thin
 *   details are not averaged away); transparent pixels show the layers below.
 * - Pixels and gradients are sampled between cap height and baseline, position
 *   by position: pass = every sample passes, fail = more than 10 % of them
 *   fail, in between = inconclusive.
 * - When the pixels cannot be read (cross-origin, CSS background image,
 *   canvas), the bound over ANY colour underneath is computed — exactly for
 *   opaque text, in steps of 5 grey levels for translucent text: if even the
 *   worst case passes, the overlay guarantees legibility; otherwise the
 *   answer is "inconclusive" with a range — never a made-up number.
 * - Effects the maths does not model (filter, mix-blend-mode, backdrop-filter,
 *   large positioned ::before/::after overlays, transparent text fill) make the
 *   answer inconclusive; the estimate is still reported.
 *
 * Options: { selector = null (scan the whole page; a selector is an area — all
 *            the text inside its matches is measured), level = 'AA' | 'AAA',
 *            max = 15, scroll = true (scroll each element into view; window and
 *            inner scrollers are restored), limit = 2000 (max elements),
 *            lines = 200 (max line boxes measured per element) }
 * A limit that was reached is reported (truncated, notes) and never a pass.
 * The value of a filled field is measured but not quoted. Placeholders, SVG
 * text and ::before/::after text are not measured (the first two are counted
 * in notCovered). ok is null when nothing could be measured.
 * Returns: { ok, checked, passed, failed[] (grouped), inconclusive[], skipped, notCovered, truncated, notes }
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
    check: 'contrast', ok: null, missingCapabilities,
    error: 'required browser APIs are unavailable: ' + missingCapabilities.join(', '),
    next: 'Run this check in a full page JavaScript context (Playwright/DevTools or Claude browser tools); see references/adapters.md',
  });
  needs('document.body', () => typeof document !== 'undefined' && !!document.body);
  needs('getComputedStyle', () => typeof getComputedStyle === 'function');
  needs('Number.parseFloat', () => typeof Number.parseFloat === 'function');
  needs('document.createElement', () => typeof document.createElement === 'function');
  needs('Canvas 2D', () => !!document.createElement('canvas').getContext('2d'));
  needs('document.createTreeWalker', () => typeof document.createTreeWalker === 'function');
  needs('document.createRange', () => typeof document.createRange === 'function');
  needs('document.elementsFromPoint', () => typeof document.elementsFromPoint === 'function');
  needs('scrollTo', () => typeof scrollTo === 'function');
  needs('matchMedia', () => typeof matchMedia === 'function');
  if (missingCapabilities.length) return unsupported();
  const parseFloat = Number.parseFloat;

  const { selector = null, level = 'AA', max = 15, scroll = true, limit = 2000, lines = 200 } = opts;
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

  // ---- colour: any CSS colour string → [r, g, b, a] (straight alpha), sRGB 0–255
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const viaCanvas = (s) => {
    // two sentinels, so a colour equal to one of them is not mistaken for "not understood"
    for (const sentinel of ['#010203', '#030201']) {
      ctx.fillStyle = sentinel;
      ctx.fillStyle = s;
      if (ctx.fillStyle !== sentinel) {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillRect(0, 0, 1, 1);
        const d = ctx.getImageData(0, 0, 1, 1).data;
        return [d[0], d[1], d[2], d[3] / 255];
      }
    }
    return null;
  };
  const rgba = (s) => {
    s = (s || '').trim();
    if (!s || s === 'transparent' || s === 'none') return [0, 0, 0, 0];
    let m = s.match(/^rgba?\(([^)]*)\)$/i);
    if (m) {
      const p = m[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat);
      return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
    }
    let a = 1;
    const am = s.match(/\/\s*([\d.]+)(%?)\s*\)$/);
    if (am) { a = parseFloat(am[1]) / (am[2] ? 100 : 1); s = s.slice(0, am.index).trimEnd() + ')'; }
    m = s.match(/^color\(srgb\s+([-\d.e]+)\s+([-\d.e]+)\s+([-\d.e]+)\)$/i);
    if (m) return [m[1], m[2], m[3]].map((v) => Math.min(255, Math.max(0, v * 255))).concat(a);
    const c = viaCanvas(s);
    return c ? [c[0], c[1], c[2], a * c[3]] : null;
  };
  const COLOR = /(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\((?:[^()]|\([^()]*\))*\)|#[\da-f]{3,8}\b|\btransparent\b/gi;
  const splitTop = (s) => {
    const out = [];
    let depth = 0;
    let cur = '';
    for (const ch of s || '') {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && !depth) { out.push(cur.trim()); cur = ''; } else cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  };
  // premultiplied compositing
  const pm = (c) => [c[0] * c[3], c[1] * c[3], c[2] * c[3], c[3]];
  // gradients interpolate premultiplied colours (white → transparent does not pass through grey)
  const mix = (a, b, t) => {
    const p = pm(a);
    const q = pm(b);
    const m = p.map((v, k) => v + (q[k] - v) * t);
    return m[3] > 0 ? [m[0] / m[3], m[1] / m[3], m[2] / m[3], m[3]] : [0, 0, 0, 0];
  };
  // any gradient → its stop colours plus 5 interpolated colours between each pair (a bound, no positions)
  const gradientColors = (img) => {
    const cs = (img.match(COLOR) || []).map(rgba).filter(Boolean);
    return cs.flatMap((c, i) => (i ? [1, 2, 3, 4, 5].map((t) => mix(cs[i - 1], c, t / 6)).concat([c]) : [c]));
  };
  // linear-gradient on a w×h tile → (x, y) => colour; null for other gradients and syntax not modelled (calc(), hints)
  const COLOR_AT = new RegExp(`^(?:${COLOR.source})`, 'i');
  const linear = (img, w, h) => {
    const m = img.match(/^(repeating-)?linear-gradient\((.*)\)$/);
    if (!m) return null;
    const parts = splitTop(m[2]);
    let dx = 0;
    let dy = 1;
    let space = null;
    if (!COLOR_AT.test(parts[0])) {
      const head = parts.shift();
      space = (head.match(/\bin ([\w-]+(?: \w+ hue)?)/) || [])[1] || null;
      const turn = head.match(/(-?[\d.]+)(deg|grad|rad|turn)/);
      const to = (head.match(/\bto (\w+(?: (?:top|bottom|left|right))?)/) || [])[1];
      if (turn) {
        const a = parseFloat(turn[1]) * { deg: Math.PI / 180, grad: Math.PI / 200, rad: 1, turn: 2 * Math.PI }[turn[2]];
        dx = Math.sin(a);
        dy = -Math.cos(a);
      } else if (to) {
        dx = /left/.test(to) ? -1 : /right/.test(to) ? 1 : 0;
        dy = /top/.test(to) ? -1 : /bottom/.test(to) ? 1 : 0;
        if (dx && dy) { // to a corner: the 50 % line runs through the two other corners
          const d = Math.hypot(w, h);
          dx *= h / d;
          dy *= w / d;
        }
      }
    }
    const L = Math.abs(w * dx) + Math.abs(h * dy);
    const stops = [];
    for (const part of parts) {
      const c = part.match(COLOR_AT);
      const at = c ? part.slice(c[0].length).trim().split(/\s+/).filter(Boolean) : [];
      if (!c || !rgba(c[0]) || !at.every((v) => /^-?[\d.]+(%|px)$/.test(v))) return null;
      for (const v of at.length ? at : [null]) {
        stops.push({ s: c[0], c: rgba(c[0]), p: v === null ? null : /%$/.test(v) ? parseFloat(v) / 100 : parseFloat(v) / L });
      }
    }
    if (stops.length < 2 || !L) return null;
    stops[0].p ??= 0;
    stops[stops.length - 1].p ??= 1;
    for (let i = 1, top = stops[0].p; i < stops.length; i++) if (stops[i].p !== null) top = stops[i].p = Math.max(top, stops[i].p);
    for (let i = 1; i < stops.length; i++) {
      if (stops[i].p !== null) continue;
      let j = i;
      while (stops[j].p === null) j++;
      stops[i].p = stops[i - 1].p + (stops[j].p - stops[i - 1].p) / (j - i + 1);
    }
    // rgb()/hex stops blend in sRGB; as soon as one stop is oklch()/lab()/… the default is oklab — let the browser mix those
    if (!space && !stops.every((s) => /^(rgb|hsl|hwb|#|transparent)/i.test(s.s))) space = 'oklab';
    const table = space && stops.map((s, i) => (i ? Array.from({ length: 17 }, (_, t) => viaCanvas(`color-mix(in ${space}, ${s.s} ${(t * 100) / 16}%, ${stops[i - 1].s})`)) : []));
    if (table && table.some((t) => t.includes(null))) return null;
    const from = stops[0].p;
    const span = stops[stops.length - 1].p - from;
    return (x, y) => {
      let t = ((x - w / 2) * dx + (y - h / 2) * dy) / L + 0.5;
      if (m[1] && span > 0) t = from + ((((t - from) % span) + span) % span);
      const i = stops.findIndex((s) => s.p > t);
      if (i === 0) return stops[0].c;
      if (i < 0) return stops[stops.length - 1].c;
      const f = (t - stops[i - 1].p) / (stops[i].p - stops[i - 1].p);
      return table ? table[i][Math.round(f * 16)] : mix(stops[i - 1].c, stops[i].c, f);
    };
  };
  const over = (top, bot) => top.map((v, i) => v + (1 - top[3]) * bot[i]);
  const scale = (p, k) => p.map((v) => v * k);
  const straight = (p) => (p[3] > 0 ? [p[0] / p[3], p[1] / p[3], p[2] / p[3], 1] : [0, 0, 0, 0]);
  const css = (p) => `rgb(${straight(p).slice(0, 3).map(Math.round).join(', ')})`;
  const lum = (p) => {
    const [r, g, b] = straight(p).slice(0, 3).map((v) => {
      v /= 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  // too many colour combinations: keep evenly spaced quantiles of the background luminance,
  // so the darkest and the brightest (a thin bright line) survive and shares stay representative
  const cap = (list, n = 4096) => {
    if (list.length <= n) return list;
    const s = list.map((p) => [lum(p.B), p]).sort((a, b) => a[0] - b[0]);
    return Array.from({ length: n }, (_, i) => s[Math.round((i * (s.length - 1)) / (n - 1))][1]);
  };
  const own = (n) => parseFloat(getComputedStyle(n).opacity);
  const canvasColor = (() => {
    const d = document.createElement('div');
    d.style.backgroundColor = 'Canvas';
    de.appendChild(d);
    const c = rgba(getComputedStyle(d).backgroundColor);
    d.remove();
    return c && c[3] ? [c[0], c[1], c[2], 1] : [255, 255, 255, 1];
  })();
  const MEDIA = /^(IMG|VIDEO|CANVAS|IFRAME|OBJECT|EMBED|PICTURE)$/;
  const BLACK = [0, 0, 0, 1];
  const WHITE = [255, 255, 255, 1];

  // effects the compositing maths does not model
  const effectsOf = (n) => {
    const cs = getComputedStyle(n);
    const out = [];
    const f = cs.filter.replace(/drop-shadow\((?:[^()]|\([^()]*\))*\)/g, '').trim(); // shadows alone keep colours
    if (f && f !== 'none') out.push(`filter: ${cs.filter.slice(0, 40)}`);
    if (cs.mixBlendMode !== 'normal') out.push(`mix-blend-mode: ${cs.mixBlendMode}`);
    if (cs.backdropFilter && cs.backdropFilter !== 'none') out.push('backdrop-filter');
    const r = n.getBoundingClientRect();
    for (const p of ['::before', '::after']) {
      const ps = getComputedStyle(n, p);
      if (ps.content === 'none' || !/absolute|fixed/.test(ps.position) || parseFloat(ps.opacity) === 0) continue;
      const bg = rgba(ps.backgroundColor);
      if (!((bg && bg[3] > 0) || ps.backgroundImage !== 'none')) continue;
      if (parseFloat(ps.width) >= r.width * 0.5 && parseFloat(ps.height) >= r.height * 0.5) out.push(`${p} overlay with a background`);
    }
    return out.map((e) => `${name(n)}: ${e}`);
  };

  // the real pixels of an <img>/<video> under a rect (same-origin or CORS), straight alpha
  // object-position → offset of the drawn image inside the content box ("free" = box − drawn size)
  const len = (v, free) => (/%$/.test(v) ? (free * parseFloat(v)) / 100 : parseFloat(v));
  const one = (t, free) => {
    if (/^(left|top)$/.test(t)) return 0;
    if (t === 'center') return free / 2;
    if (/^(right|bottom)$/.test(t)) return free;
    const c = t.match(/^calc\(\s*([-\d.]+)%\s*([+-])\s*([-\d.]+)px\s*\)$/);
    if (c) return (free * parseFloat(c[1])) / 100 + (c[2] === '+' ? 1 : -1) * parseFloat(c[3]);
    return len(t, free);
  };
  const objectOffset = (s, fx, fy) => {
    const t = s.match(/calc\([^)]*\)|\S+/g) || [];
    if (t.length === 4) {
      const a = [t[0], t[1]];
      const b = [t[2], t[3]];
      const [xp, yp] = /^(top|bottom)$/.test(t[0]) ? [b, a] : [a, b];
      const edge = ([kw, off], free) => (/^(right|bottom)$/.test(kw) ? free - len(off, free) : len(off, free));
      return [edge(xp, fx), edge(yp, fy)];
    }
    return [one(t[0] || 'center', fx), one(t[1] || 'center', fy)];
  };
  const pixels = (m, rect, cw, ch) => {
    const nw = m.naturalWidth || m.videoWidth;
    const nh = m.naturalHeight || m.videoHeight;
    if (!nw || !nh || (m.tagName === 'IMG' && !m.complete)) return { why: 'image not loaded yet' };
    const cs = getComputedStyle(m);
    if (cs.transform !== 'none') return { why: 'transformed image — pixel mapping not modelled' };
    const b = m.getBoundingClientRect();
    const px = (k) => parseFloat(cs[k]) || 0;
    const r = {
      left: b.left + px('borderLeftWidth') + px('paddingLeft'),
      top: b.top + px('borderTopWidth') + px('paddingTop'),
      width: b.width - px('borderLeftWidth') - px('borderRightWidth') - px('paddingLeft') - px('paddingRight'),
      height: b.height - px('borderTopWidth') - px('borderBottomWidth') - px('paddingTop') - px('paddingBottom'),
    };
    let sx = r.width / nw;
    let sy = r.height / nh;
    if (cs.objectFit === 'cover') sx = sy = Math.max(sx, sy);
    else if (cs.objectFit === 'contain') sx = sy = Math.min(sx, sy);
    else if (cs.objectFit === 'none') sx = sy = 1;
    else if (cs.objectFit === 'scale-down') sx = sy = Math.min(1, sx, sy);
    let [ox, oy] = objectOffset(cs.objectPosition, r.width - nw * sx, r.height - nh * sy);
    if (Number.isNaN(ox)) ox = (r.width - nw * sx) / 2;
    if (Number.isNaN(oy)) oy = (r.height - nh * sy) / 2;
    // the canvas is the rect: cw×ch samples of it; where the image does not reach, they stay transparent.
    // Nearest-neighbour, so thin bright details are sampled instead of being averaged away by downscaling
    const kx = cw / rect.width;
    const ky = ch / rect.height;
    const cx = (x) => Math.round((x - rect.left) * kx);
    const cy = (y) => Math.round((y - rect.top) * ky);
    const c = document.createElement('canvas');
    c.width = cw;
    c.height = ch;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingEnabled = false;
    try {
      g.beginPath();
      g.rect(cx(r.left), cy(r.top), cx(r.left + r.width) - cx(r.left), cy(r.top + r.height) - cy(r.top));
      g.clip();
      g.drawImage(m, (r.left + ox - rect.left) * kx, (r.top + oy - rect.top) * ky, nw * sx * kx, nh * sy * ky);
      const d = g.getImageData(0, 0, cw, ch).data;
      const out = [];
      for (let i = 0; i < d.length; i += 4) out.push([d[i], d[i + 1], d[i + 2], d[i + 3] / 255]);
      return { colors: out };
    } catch {
      return { why: 'cross-origin image without CORS — its pixels cannot be read' };
    }
  };

  // ---- where a background layer lies
  // scale of the element on screen, [x, y]; null when it is rotated, skewed or mirrored
  const scales = new Map();
  const scaleOf = (n) => {
    if (!n) return [1, 1];
    if (!scales.has(n)) {
      const cs = getComputedStyle(n);
      const up = scaleOf(n.parentElement);
      const m = cs.transform === 'none' ? [1, 0, 0, 1] : (cs.transform.match(/^matrix\(([^)]*)\)$/) || ['', ''])[1].split(',').map(Number);
      const plain = m.length >= 4 && m[0] > 0 && m[3] > 0 && !m[1] && !m[2] && (cs.rotate || 'none') === 'none' && (cs.scale || 'none') === 'none';
      scales.set(n, up && plain ? [up[0] * m[0], up[1] * m[3]] : null);
    }
    return scales.get(n);
  };
  // the background of <body> is painted on the whole canvas (sized by <html>) unless <html> has its own
  const deBg = getComputedStyle(de);
  const bodyIsCanvas = deBg.backgroundImage === 'none' && !(rgba(deBg.backgroundColor) || [0, 0, 0, 1])[3];
  // tile of the i-th background layer in viewport coordinates; null = not modelled
  const tileOf = (n, cs, i, rect, isImage) => {
    const pick = (k) => { const l = splitTop(cs[k]); return l[i % l.length]; };
    const k = scaleOf(n);
    const repeat = pick('backgroundRepeat');
    if (!k || pick('backgroundAttachment') !== 'scroll' || /round|space/.test(repeat)) return null;
    const host = n === document.body && bodyIsCanvas ? de : n;
    const hs = host === n ? cs : deBg;
    // an inline box broken over lines has one background, cut into the lines one after another
    const boxes = [...host.getClientRects()];
    let at = boxes.findIndex((b) => b.top < rect.bottom && b.bottom > rect.top && b.left < rect.right && b.right > rect.left);
    if (at < 0) at = 0;
    const box = boxes[at];
    if (!box || (boxes.length > 1 && (cs.display !== 'inline' || cs.direction === 'rtl'))) return null;
    const whole = boxes.length > 1 && (cs.boxDecorationBreak || cs.webkitBoxDecorationBreak) !== 'clone';
    const width = (list) => list.reduce((sum, b) => sum + b.width, 0);
    const origin = pick('backgroundOrigin');
    const inset = (side) => (origin === 'border-box' ? 0 : parseFloat(hs[`border${side}Width`]) + (origin === 'content-box' ? parseFloat(hs[`padding${side}`]) : 0));
    const area = {
      x: box.left - (whole ? width(boxes.slice(0, at)) : 0) + inset('Left') * k[0],
      y: box.top + inset('Top') * k[1],
      w: (whole ? width(boxes) : box.width) - (inset('Left') + inset('Right')) * k[0],
      h: box.height - (inset('Top') + inset('Bottom')) * k[1],
    };
    const size = pick('backgroundSize').split(' ');
    if (isImage && /auto|cover|contain/.test(size.join(' '))) return null; // depends on the file's own size
    const [w, h] = [[size[0], area.w, k[0]], [size[1] || 'auto', area.h, k[1]]].map(([v, full, f]) => (
      /^(auto|cover|contain)$/.test(v) ? full : /^[\d.]+%$/.test(v) ? (full * parseFloat(v)) / 100 : /^[\d.]+px$/.test(v) ? parseFloat(v) * f : NaN));
    const [ox, oy] = objectOffset(pick('backgroundPosition').replace(/(-?[\d.]+)px/g, (_, v) => `${v * k[0]}px`), area.w - w, area.h - h);
    if ([w, h, ox, oy].some(Number.isNaN)) return null;
    const [rx, ry] = repeat === 'repeat-x' ? [true, false] : repeat === 'repeat-y' ? [false, true] : [!/^no-/.test(repeat), !/no-repeat$/.test(repeat)];
    return { x: area.x + ox, y: area.y + oy, w, h, rx, ry };
  };
  // colours of the i-th layer (a gradient) at each point; null = position not modelled
  const gradientAt = (n, cs, i, img, rect, pts) => {
    const t = tileOf(n, cs, i, rect);
    if (!t) return null;
    if (t.w <= 0 || t.h <= 0) return pts.map(() => [0, 0, 0, 0]);
    const [kx, ky] = scaleOf(n);
    const colour = linear(img, t.w / kx, t.h / ky);
    return colour && pts.map(([px, py]) => {
      let x = px - t.x;
      let y = py - t.y;
      if (t.rx) x = ((x % t.w) + t.w) % t.w;
      if (t.ry) y = ((y % t.h) + t.h) % t.h;
      return x < 0 || y < 0 || x >= t.w || y >= t.h ? [0, 0, 0, 0] : colour(x / kx, y / ky);
    });
  };
  const isMedia = (n, el) => !n.contains(el) && (MEDIA.test(n.tagName) || n.namespaceURI === 'http://www.w3.org/2000/svg');
  // the text and everything under it at a point; null when the text is not hit there
  const stackAt = (el, x, y) => {
    const stack = document.elementsFromPoint(x, y);
    const i = stack.indexOf(el);
    return i < 0 ? null : { under: stack.slice(i), above: stack.slice(0, i).filter((n) => !el.contains(n)) };
  };

  // ---- one line box of the text, at one spot of it
  const measureAt = (el, rect, fgs, x) => {
    const notes = [];
    const unsure = [];
    const y = rect.top + rect.height / 2;
    let method = 'stack';
    let chain = null;
    if (x >= 0 && y >= 0 && x < innerWidth && y < innerHeight) {
      const hit = stackAt(el, x, y);
      if (hit) {
        chain = hit.under;
        if (hit.above.length) notes.push(`something lies above the text: ${hit.above.slice(0, 2).map(name).join(', ')} — check visible.js`);
      } else notes.push('text is not hit-testable at its own position (clipped or covered) — used ancestors');
    } else notes.push('outside the viewport — used ancestors only; siblings/overlays beneath are not seen');
    if (!chain) {
      method = 'ancestors';
      chain = [];
      for (let n = el; n; n = n.parentElement) chain.push(n);
    }
    // the canvas background is under everything, also where the box of <body> does not reach
    chain = chain.filter((n) => n !== de && !(bodyIsCanvas && n === document.body));
    if (bodyIsCanvas) chain.push(document.body);
    chain.push(de);

    // sample points between cap height and baseline: an underline is not under the letters
    const upright = !/^vertical|^sideways/.test(getComputedStyle(el).writingMode);
    const ink = upright ? { left: rect.left, right: rect.right, width: rect.width, top: rect.top + rect.height * 0.18, bottom: rect.top + rect.height * 0.8, height: rect.height * 0.62 } : rect;
    const photo = chain.some((n) => isMedia(n, el));
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.ceil(v)));
    const cols = photo ? clamp(ink.width, 4, 256) : clamp(ink.width / 8, 4, 64);
    const rows = photo ? clamp(ink.height, 2, 16) : 4;
    const pts = Array.from({ length: cols * rows }, (_, i) => [ink.left + (((i % cols) + 0.5) * ink.width) / cols, ink.top + ((Math.floor(i / cols) + 0.5) * ink.height) / rows]);

    // opacity groups: the text's ancestors with opacity < 1, inner → outer
    const groups = [];
    for (let n = el; n; n = n.parentElement) if (own(n) < 0.999) groups.push(n);
    const k = groups.length;
    const levelOf = (n) => groups.filter((g) => g.contains(n)).length;
    const factorOf = (n) => {
      let f = 1;
      for (let m = n; m && !m.contains(el); m = m.parentElement) f *= own(m);
      return f;
    };
    const cs0 = getComputedStyle(el);

    const layers = [];
    let ended = false;
    let unknown = null;
    let pixelMode = false;
    let bound = false;
    const note = (n) => { bound = true; notes.push(`the gradient on ${name(n)} is not computed at the text (radial/conic, fixed, rotated or calc() stops) — judged by all its colours`); };
    // sampled: one colour per sample point; otherwise every colour may be anywhere
    const push = (colors, n, sampled) => {
      const f = factorOf(n);
      layers.push({ sampled, colors: colors.map((c) => pm([c[0], c[1], c[2], c[3] * f])), level: levelOf(n), opaque: f >= 0.999 && colors.every((c) => c[3] >= 0.999) });
      const L = layers[layers.length - 1];
      return L.opaque && L.level === 0;
    };
    for (const n of chain) {
      if (isMedia(n, el)) {
        if (/^(IMG|VIDEO)$/.test(n.tagName)) {
          const p = pixels(n, ink, cols, rows);
          if (p.colors) {
            pixelMode = true;
            unsure.push(...effectsOf(n));
            if (push(p.colors, n, true)) { ended = true; break; }
            continue; // transparent pixels: keep walking to what is below
          }
          notes.push(p.why);
        }
        unknown = `<${n.tagName.toLowerCase()}> ${name(n)} under the text`;
        break;
      }
      unsure.push(...effectsOf(n));
      const cs = getComputedStyle(n);
      if (/text/.test(cs.backgroundClip || cs.webkitBackgroundClip || '')) continue; // painted inside letters only
      let stop = false;
      for (const [i, img] of splitTop(cs.backgroundImage).entries()) {
        if (img === 'none') continue;
        if (!/gradient/.test(img)) {
          const t = tileOf(n, cs, i, ink, true);
          if (t && !t.rx && !t.ry && (t.x >= ink.right || t.x + t.w <= ink.left || t.y >= ink.bottom || t.y + t.h <= ink.top)) continue; // an icon beside the text
          unknown = `background image on ${name(n)}`;
          stop = true;
          break;
        }
        const g = gradientAt(n, cs, i, img, ink, pts);
        if (g) {
          if (push(g, n, true)) { ended = stop = true; break; } // nothing below an opaque gradient shows
          continue;
        }
        const all = gradientColors(img);
        if (!all.length) continue;
        if (!/^(?:(?:auto|cover|contain|100%)[ ,]*)+$/.test(cs.backgroundSize)) all.push([0, 0, 0, 0]); // may not reach the text
        note(n);
        if (push(all, n)) { ended = stop = true; break; }
      }
      if (stop) break;
      const bc = rgba(cs.backgroundColor);
      if (bc && bc[3] > 0.001 && push([bc], n)) { ended = true; break; }
    }

    // composite top → bottom, leaving opacity groups as we pass below them
    // gradient-filled text (background-clip: text) has its own colour at each point too
    const NONE = [0, 0, 0, 0];
    let pairs;
    if (fgs) pairs = fgs.map((c) => ({ T: pm(c), B: NONE }));
    else {
      const imgs = splitTop(cs0.backgroundImage);
      const g = imgs.length === 1 && gradientAt(el, cs0, 0, imgs[0], ink, pts);
      if (!g) note(el);
      pairs = g ? g.map((c, i) => ({ T: pm(c), B: NONE, i })) : imgs.flatMap(gradientColors).map((c) => ({ T: pm(c), B: NONE }));
    }
    let cur = k;
    const exitTo = (lv) => {
      while (cur > lv) {
        const op = own(groups[k - cur]);
        pairs = pairs.map((p) => ({ T: scale(p.T, op), B: scale(p.B, op), i: p.i }));
        cur--;
      }
    };
    for (const L of layers) {
      exitTo(L.level);
      if (L.sampled) {
        if (pairs[0].i === undefined) pairs = pairs.flatMap((p) => pts.map((_, i) => ({ ...p, i })));
        pairs = pairs.map((p) => ({ T: over(p.T, L.colors[p.i]), B: over(p.B, L.colors[p.i]), i: p.i }));
      } else pairs = cap(pairs.flatMap((p) => L.colors.map((c) => ({ T: over(p.T, c), B: over(p.B, c), i: p.i }))));
    }
    exitTo(0);

    const out = [];
    if (unknown) {
      // anything can be underneath: extremes black and white bound the background luminance exactly
      for (const p of cap(pairs, 512)) {
        if (p.T[3] >= 0.999) {
          const T = over(p.T, BLACK);
          const Bb = over(p.B, BLACK);
          const Bw = over(p.B, WHITE);
          const rb = ratio(T, Bb);
          const rw = ratio(T, Bw);
          const crosses = (lum(T) - lum(Bb)) * (lum(T) - lum(Bw)) <= 0;
          out.push({ r: crosses ? 1 : Math.min(rb, rw), T, B: rb <= rw ? Bb : Bw, crosses });
          out.push({ r: Math.max(rb, rw), T, B: rb > rw ? Bb : Bw });
        } else {
          for (let g = 0; g <= 255; g += 5) {
            const base = [g, g, g, 1];
            const T = over(p.T, base);
            const B = over(p.B, base);
            out.push({ r: ratio(T, B), T, B });
          }
        }
      }
    } else {
      for (const p of pairs) {
        const T = ended ? p.T : over(p.T, canvasColor);
        const B = ended ? p.B : over(p.B, canvasColor);
        out.push({ r: ratio(T, B), T, B });
      }
    }
    out.sort((a, b) => a.r - b.r);
    return { out, method, notes, unsure, unknown, pixelMode, bound, sampled: pairs[0].i !== undefined };
  };

  const measure = (el) => {
    const cs = getComputedStyle(el);
    const size = parseFloat(cs.fontSize);
    const weight = parseFloat(cs.fontWeight) || 400;
    const large = size >= 24 || (size >= 18.665 && weight >= 700); // 18pt, or 14pt bold
    const required = level === 'AAA' ? (large ? 4.5 : 7) : (large ? 3 : 4.5);
    const base = { el: name(el), text: text(el), required, large, fontSize: cs.fontSize, fontWeight: cs.fontWeight };
    if (el.closest(':disabled, [aria-disabled="true"]')) return { ...base, status: 'exempt (disabled)' };

    // text painted in an opaque colour covers a background clipped to its letters
    const clipText = /text/.test(cs.backgroundClip || cs.webkitBackgroundClip || '');
    const c = rgba(cs.webkitTextFillColor) || rgba(cs.color);
    let fgs = c && c[3] > 0 ? [c] : [];
    if (clipText && !(c && c[3] >= 0.999)) fgs = splitTop(cs.backgroundImage).every((i) => /gradient/.test(i)) ? null : [];
    if (fgs && !fgs.length) {
      return { ...base, status: 'inconclusive', notes: [clipText ? 'text is painted with an image (background-clip: text) — colour unknown' : 'text fill is transparent (stroke/outline-only text?) — not measurable as colour'] };
    }

    const lineRects = () => {
      const px = (k) => parseFloat(cs[k]) || 0;
      if (el.matches(FIELD) && !el.isContentEditable) { // the value of a field: its content box (an arrow or icon sits in the padding)
        const b = el.getBoundingClientRect();
        const left = b.left + px('borderLeftWidth') + px('paddingLeft');
        const top = b.top + px('borderTopWidth') + px('paddingTop');
        const right = b.right - px('borderRightWidth') - px('paddingRight');
        const bottom = b.bottom - px('borderBottomWidth') - px('paddingBottom');
        return right > left && bottom > top ? [{ left, top, right, bottom, width: right - left, height: bottom - top }] : [];
      }
      const out = [];
      for (const tn of el.childNodes) {
        if (tn.nodeType !== 3 || !tn.nodeValue.trim()) continue;
        const rg = document.createRange();
        rg.selectNodeContents(tn);
        for (const r of rg.getClientRects()) if (r.width > 0 && r.height > 0) out.push(r);
      }
      return out;
    };
    let rects = lineRects();
    if (!rects.length) return { ...base, status: 'inconclusive', notes: ['the text has no line boxes (zero size) — nothing to measure'] };
    const count = Math.min(rects.length, lines);

    const rank = { fail: 0, inconclusive: 1, pass: 2 };
    let worst = null;
    for (let li = 0; li < count; li++) {
      const mid = rects[li].top + rects[li].height / 2;
      if (scroll && innerHeight && (mid < 0 || mid >= innerHeight)) { // a long paragraph: bring this line on screen
        scrollBy({ top: mid - innerHeight / 2, behavior: 'instant' });
        rects = lineRects();
      }
      const rect = rects[li];
      if (!rect) break;
      // the middle of the line, and its ends where something else lies under them
      const y = rect.top + rect.height / 2;
      const inset = Math.min(4, rect.width / 4);
      const centre = rect.left + rect.width / 2;
      const seen = [stackAt(el, centre, y)];
      const spots = [centre];
      for (const x of [rect.left + inset, rect.right - inset]) {
        const s = stackAt(el, x, y);
        if (!s || seen.some((o) => o && o.under.length === s.under.length && o.under.every((n, i) => n === s.under[i]))) continue;
        seen.push(s);
        spots.push(x);
      }
      for (const spot of spots) {
        const m = measureAt(el, rect, fgs, spot);
        const lo = m.out[0];
        const hi = m.out[m.out.length - 1];
        const failShare = m.out.filter((o) => o.r < required).length / m.out.length;
        const notes = [...m.notes];
        let status;
        if (m.unknown) status = lo.r >= required ? 'pass' : 'inconclusive';
        else if (m.bound) status = lo.r >= required ? 'pass' : hi.r < required ? 'fail' : 'inconclusive';
        else if (m.sampled) {
          status = failShare === 0 ? 'pass' : failShare > 0.1 ? 'fail' : 'inconclusive';
          if (m.pixelMode || failShare) notes.push(`${m.pixelMode ? 'image pixels' : 'gradient'} under the text: ${Math.round(failShare * 100)} % of the sampled area fails`);
        } else status = lo.r >= required ? 'pass' : 'fail';
        if (m.unsure.length) {
          if (status !== 'inconclusive') notes.push(`would be "${status}" without the unmodelled effects`);
          status = 'inconclusive';
        }
        const res = {
          ...base,
          status: m.unknown && status === 'pass' ? 'pass (guaranteed by the overlay, whatever is underneath)' : status,
          ratio: +lo.r.toFixed(2),
          fg: css(lo.T),
          bg: lo.crosses ? 'any — the background can match the text' : css(lo.B),
          method: m.pixelMode ? 'stack+pixels' : m.method,
        };
        if (m.out.length > 1) res.range = [+lo.r.toFixed(2), +hi.r.toFixed(2)];
        if (m.unknown) res.unknown = m.unknown;
        if (m.unsure.length) res.unmodelled = [...new Set(m.unsure)];
        if (cs.textShadow !== 'none' || parseFloat(cs.webkitTextStrokeWidth) > 0) notes.push('text-shadow/stroke present — may read better than the number says');
        if (notes.length) res.notes = [...new Set(notes)];
        const s = res.status.split(' ')[0];
        if (!worst || rank[s] < rank[worst.status.split(' ')[0]] || (rank[s] === rank[worst.status.split(' ')[0]] && res.ratio < worst.ratio)) worst = res;
      }
    }
    if (rects.length > 1) worst.lines = count;
    if (rects.length > count && worst.status !== 'fail') {
      worst = { ...worst, status: 'inconclusive', notes: [...(worst.notes || []), `only ${count} of ${rects.length} lines measured (option lines)`] };
    }
    return worst;
  };

  // ---- targets
  const roots = selector ? [...document.querySelectorAll(selector)] : [document.body];
  if (!roots.length) return { check: 'contrast', ok: null, error: `no element matches ${selector}` };
  const targets = new Set();
  const notCovered = { placeholders: 0, svgText: 0 };
  for (const root of roots) {
    const w = document.createTreeWalker(root, 4 /* SHOW_TEXT */, { acceptNode: (t) => (t.nodeValue.trim() ? 1 : 3) });
    for (let t; (t = w.nextNode());) {
      const p = t.parentElement;
      if (!p || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|OPTION|TEXTAREA|TITLE)$/.test(p.tagName)) continue;
      if (p.namespaceURI === 'http://www.w3.org/2000/svg') { if (/^(text|tspan|textPath)$/.test(p.tagName)) notCovered.svgText++; } else targets.add(p);
    }
    // the value of a filled field is text as well
    const FILLED = 'input:not([type="hidden"], [type="checkbox"], [type="radio"], [type="range"], [type="color"], [type="file"], [type="image"]), textarea, select';
    for (const f of [...(root.matches(FILLED) ? [root] : []), ...root.querySelectorAll(FILLED)]) {
      if (f.tagName === 'SELECT' ? f.selectedIndex >= 0 : f.value) targets.add(f);
      else if (f.getAttribute('placeholder')) notCovered.placeholders++;
    }
  }
  if (!targets.size) return { check: 'contrast', ok: null, error: selector ? `no measurable text inside ${selector}` : 'no text found', notCovered };

  // scroll positions of the window and of every scroller we may move, restored at the end
  const saved = new Map();
  const remember = (el) => {
    for (let n = el.parentElement; n; n = n.parentElement) {
      if (!saved.has(n) && (n.scrollHeight > n.clientHeight || n.scrollWidth > n.clientWidth)) saved.set(n, [n.scrollLeft, n.scrollTop]);
    }
  };
  const sx = scrollX;
  const sy = scrollY;
  const force = document.createElement('style');
  force.textContent = '*, *::before, *::after { pointer-events: auto !important }'; // elementsFromPoint skips pointer-events: none
  const results = [];
  const skipped = { invisible: 0, examples: [] };
  let visited = 0;
  document.head.appendChild(force);
  try {
    for (const el of targets) {
      if (results.length >= limit) break;
      visited++;
      const vis = el.checkVisibility
        ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true, checkOpacity: true, checkVisibilityCSS: true })
        : el.getClientRects().length > 0;
      if (!vis) {
        skipped.invisible++;
        if (skipped.examples.length < 5) skipped.examples.push(name(el));
        continue;
      }
      if (scroll && innerHeight) {
        const r = el.getBoundingClientRect();
        if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) {
          remember(el);
          el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        }
      }
      results.push(measure(el));
    }
  } finally {
    force.remove();
    for (const [n, [l, t]] of saved) { n.scrollLeft = l; n.scrollTop = t; }
    scrollTo({ left: sx, top: sy, behavior: 'instant' });
  }

  const group = (list) => {
    const m = new Map();
    for (const r of list) {
      const k = [r.ratio, r.fg, r.bg, r.fontSize, r.fontWeight].join('|');
      if (!m.has(k)) m.set(k, { ...r, count: 0, examples: [] });
      const g = m.get(k);
      g.count++;
      if (g.examples.length < 3) g.examples.push(`${r.el} "${r.text}"`);
    }
    return [...m.values()].map(({ el, text: _t, ...g }) => g).sort((a, b) => a.ratio - b.ratio);
  };
  const failed = results.filter((r) => r.status === 'fail');
  const inconclusive = results.filter((r) => r.status === 'inconclusive');
  const measured = results.filter((r) => !r.status.startsWith('exempt')).length;
  const truncated = visited < targets.size;
  const out = {
    check: 'contrast',
    ok: failed.length ? false : inconclusive.length || truncated || !measured ? null : true,
    level,
    theme: (de.dataset.theme || de.className || (matchMedia('(prefers-color-scheme: dark)').matches ? 'prefers dark' : 'prefers light')).toString().slice(0, 60),
    checked: results.length,
    passed: results.filter((r) => r.status.startsWith('pass')).length,
    failed: group(failed).slice(0, max),
    failedTotal: failed.length,
    inconclusive: inconclusive.slice(0, max),
    skipped,
    notCovered,
  };
  const notes = [];
  if (selector) out.results = results.slice(0, max);
  if (!measured) out.error = results.length ? 'only disabled controls here (exempt from WCAG 1.4.3) — nothing was measured' : 'every text here is invisible (opacity 0 / visibility hidden / not rendered) — nothing was measured';
  if (truncated) {
    out.truncated = { checked: results.length, of: targets.size };
    notes.push(`limit reached: ${targets.size - visited} of ${targets.size} text elements were not measured — re-run with a selector or a higher limit`);
  }
  if (skipped.invisible) notes.push('invisible elements were skipped (opacity 0 / visibility hidden) — reveal-on-scroll content: scroll through the page first, then re-run');
  if (notes.length) out.notes = notes;
  return out;
}
