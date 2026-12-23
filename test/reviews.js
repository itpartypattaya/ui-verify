// Regressions from the December 2026 reviews (1.2.1). Each case brings its own small page
// (7th element, loaded from a blob: URL), so one defect cannot hide behind another and
// "nothing to check here" is testable. Pairs: the defect, and the healthy look-alike.
import { hiddenSheet, documentWithout } from './compatibility.js';

const json = (r) => JSON.stringify(r);
const status = (r) => r.results && r.results[0] && r.results[0].status;
const isPass = (r) => [['pass', /^pass/.test(status(r))], ['ok', r.ok === true]];
const isFail = (r) => [['fail', status(r) === 'fail'], ['not ok', r.ok === false]];
const isOpen = (r) => [['inconclusive', status(r) === 'inconclusive'], ['ok null', r.ok === null], ['says why', !!(r.results[0].notes || r.results[0].unknown)]];
const rows = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('');
// a flat light "photo" the canvas can read
const photo = (style, fill = '%23eeeeee') => `<img alt="" style="${style}" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='800' height='400'%3E%3Crect width='800' height='400' fill='${fill}'/%3E%3C/svg%3E">`;
const SECRET = 'S3CRET';
const clean = (r) => ['no secret in the report', !json(r).includes(SECRET)];

export const reviewCases = [
  // ---- secrets: what is typed into a field and what a URL carries stay out of the report
  ['S1 mobile: field values never reported, fields still named', 375, 'mobile.js', {}, (r) => [
    clean(r), ['password field listed', r.smallTargets.some((t) => t.el === 'input#pw' && /password/.test(t.text))],
    ['button label kept', r.smallTargets.some((t) => t.text === 'Go')]],
  null, `<style>input, textarea, button { height: 18px; font-size: 10px; margin: 0; padding: 0; vertical-align: top }</style>
    <input id="pw" type="password" name="pass" value="${SECRET}"><input id="who" value="${SECRET}"><button>Go</button>
    <textarea>${SECRET}</textarea><div contenteditable="true" style="font-size:10px">${SECRET}</div>`],
  ['S2 overflow: a wide form does not quote its textarea', 1280, 'overflow.js', {}, (r) => [
    clean(r), ['culprit found', r.culprits[0].el === 'form#f'], ['its label is quoted', /Your message/.test(r.culprits[0].text)]],
  null, `<form id="f" style="width:3000px">Your message <textarea>${SECRET}</textarea></form>`],
  ['S3 visible: a textarea is named, not quoted', 1280, 'visible.js', { selector: 'textarea' }, (r) => [clean(r), ['measured', r.results[0].verdict === 'visible']],
    null, `<textarea name="note">${SECRET}</textarea>`],
  ['S4 contrast: editable text is measured, not quoted', 1280, 'contrast.js', {}, (r) => [clean(r), ['pale draft found', r.failedTotal === 1]],
    null, `<p>Heading</p><div contenteditable="true" style="color:#ddd">${SECRET}</div>`],
  ['S5 clipped: editable text is found cut, not quoted', 1280, 'clipped.js', {}, (r) => [clean(r), ['cut', r.issues.some((i) => i.box === 'div#e')]],
    null, `<div id="e" contenteditable="true" style="width:60px;height:20px;overflow:hidden;white-space:nowrap">${SECRET} and a lot more text</div>`],
  ['S6 settle: the page address has no query or fragment', 1280, 'settle.js', {}, (r, d) => [
    ['the fixture page really has a query', d.location.search.length > 1], ['path kept', /\/fixtures\.html$/.test(r.context.url)]]],
  ['S7 settle: a failed resource is listed without its signature', 1280, 'settle.js', {}, (r) => [
    clean(r), ['listed', r.failedResources.some((f) => f.status === 404 && /missing-signed\.png$/.test(f.url))]],
  null, `<img alt="" src="${location.origin}/test/missing-signed.png?sig=${SECRET}#${SECRET}">`],
  ['S8 widths: sheet addresses without signatures', 1280, 'widths.js', { listOnly: true }, (r) => [
    clean(r), ['unread sheet named', json(r.unreadableSheets).includes('denied.css')], ['fetched sheet named', json(r.fetchedSheets).includes('cross.css')]],
  (w) => ({ document: documentWithout(w, { styleSheets: [hiddenSheet(w, `denied.css?sig=${SECRET}#${SECRET}`), hiddenSheet(w, `cross.css?sig=${SECRET}`)] }) })],
  ['S9 rules: sheet addresses and url() values without signatures', 1280, 'rules.js', { selector: '#t', props: ['background-image'] }, (r) => [
    clean(r), ['unread sheet named', json(r.unreadableSheets).includes('denied.css')], ['value kept', /url\(.*a\.png/.test(r.candidates['background-image'][0].value)]],
  (w) => ({ document: documentWithout(w, { styleSheets: [...w.document.styleSheets, hiddenSheet({ location: { href: location.href }, DOMException: w.DOMException }, `denied.css?sig=${SECRET}`)] }) }),
  `<style>#t { background-image: url("${location.origin}/test/a.png?sig=${SECRET}") }</style><p id="t">x</p>`],

  // ---- contrast: the selector is an area, limits are visible, nothing measured is not a pass
  ['K1 contrast: every text inside the selected card', 1280, 'contrast.js', { selector: '.card' }, (r) => [
    ['not ok', r.ok === false], ['both measured', r.checked === 2], ['the pale paragraph', r.failed[0].examples[0].includes('p.pale')]],
  null, '<div class="card"><h3>Title</h3><p class="pale" style="color:#ddd">Pale paragraph</p></div>'],
  ['K2 contrast: element limit reached is not a pass', 1280, 'contrast.js', { limit: 50 }, (r) => [
    ['ok null', r.ok === null], ['coverage given', r.checked === 50 && r.truncated && r.truncated.of === 61], ['says so', /limit/.test(json(r.notes))]],
  null, rows(60, (i) => `<p>row ${i}</p>`) + '<p style="color:#ddd">pale last row</p>'],
  ['K3 contrast: the default covers a long page', 1280, 'contrast.js', {}, (r) => [['pale row 901 found', r.ok === false && r.failedTotal === 1], ['all measured', r.checked === 901]],
    null, rows(900, (i) => `<p style="margin:0">row ${i}</p>`) + '<p style="color:#ddd">pale last row</p>'],
  ['K4 contrast: the 9th line of a paragraph counts', 1280, 'contrast.js', { selector: 'p' }, (r) => [...isFail(r), ['12 lines', r.results[0].lines === 12]],
    null, `<div style="position:relative"><div style="position:absolute;left:0;top:0;width:400px;height:160px;background:#111"></div>
      <p style="position:relative;margin:0;line-height:20px;color:#fff">${rows(12, (i) => `line ${i}<br>`)}</p></div>`],
  ['K5 contrast: a selected element that is hidden was not measured', 1280, 'contrast.js', { selector: '#h' }, (r) => [['ok null', r.ok === null], ['nothing checked', r.checked === 0], ['says why', !!r.error]],
    null, '<p id="h" style="opacity:0;color:#ddd">Waiting for a reveal</p>'],
  ['K6 contrast: a selected element without text was not measured', 1280, 'contrast.js', { selector: '#h' }, (r) => [['ok null', r.ok === null], ['says why', !!r.error]],
    null, '<div id="h" style="height:40px"></div><p>text elsewhere</p>'],
  ['K7 contrast: only exempt controls is not a pass', 1280, 'contrast.js', { selector: 'button' }, (r) => [['exempt', /^exempt/.test(status(r))], ['ok null', r.ok === null]],
    null, '<button disabled>Send</button>'],
  ['K8 contrast: the value of a field is text too', 1280, 'contrast.js', {}, (r) => [['pale input found', r.failedTotal === 1 && json(r.failed).includes('input#v')], ['placeholder counted as not covered', r.notCovered.placeholders === 1]],
    null, '<p>Form</p><input id="v" value="pale value" style="color:#ddd;background:#fff"><input placeholder="your name"><input value="dark value" style="color:#111;background:#fff">'],
  ['K9 contrast: the end of a line on another background', 1280, 'contrast.js', { selector: 'p' }, isFail,
    null, '<div style="position:relative;width:600px"><div style="position:absolute;right:0;top:0;width:100px;height:40px;background:#111"></div><p style="position:relative;margin:0;color:#111;font:16px/40px Arial;white-space:nowrap;display:inline-block;width:600px;text-align-last:justify">Dark text that runs into a dark block at its end</p></div>'],

  // ---- contrast: a gradient is judged where it lies
  ['G1 contrast: an underline drawn with a gradient', 1280, 'contrast.js', { selector: 'a' }, isPass,
    null, '<a href="#x" style="color:#0645ad;text-decoration:none;background:linear-gradient(currentColor,currentColor) 0 100%/100% 2px no-repeat">Animated underline</a>'],
  ['G2 contrast: the same on a link wrapped over lines', 1280, 'contrast.js', { selector: 'a' }, (r) => [...isPass(r), ['wrapped', r.results[0].lines >= 2]],
    null, '<p style="width:160px"><a href="#x" style="color:#0645ad;text-decoration:none;background:linear-gradient(currentColor,currentColor) 0 100%/100% 2px no-repeat">Animated underline of a long wrapped link</a></p>'],
  ['G3 contrast: dark text beside a dark accent stripe', 1280, 'contrast.js', { selector: 'p' }, isPass,
    null, '<p style="color:#1a1a2e;padding-left:16px;background:linear-gradient(#1a1a2e,#1a1a2e) 0 0/6px 100% no-repeat #fff">Quote with a stripe</p>'],
  ['G4 contrast: a black stripe does not save white on white', 1280, 'contrast.js', { selector: 'p' }, isFail,
    null, '<p style="color:#f4f4f4;padding-left:16px;background:linear-gradient(#000,#000) 0 0/6px 100% no-repeat #fff">Nearly white text</p>'],
  ['G5 contrast: the scrim from fixes.md under a caption', 1280, 'contrast.js', { selector: '#low' }, (r) => [...isPass(r), ['on pixels', r.results[0].method === 'stack+pixels']],
    null, `<div style="position:relative;width:800px;height:400px">${photo('width:800px;height:400px;display:block')}<div style="position:absolute;inset:0;background:linear-gradient(to top, rgb(0 0 0 / .6), transparent)"></div><p id="low" style="position:absolute;left:20px;bottom:0;margin:0;color:#fff">Caption</p></div>`],
  ['G6 contrast: the same scrim at its transparent end', 1280, 'contrast.js', { selector: '#high' }, isFail,
    null, `<div style="position:relative;width:800px;height:400px">${photo('width:800px;height:400px;display:block')}<div style="position:absolute;inset:0;background:linear-gradient(to top, rgb(0 0 0 / .6), transparent)"></div><p id="high" style="position:absolute;left:20px;top:0;margin:0;color:#fff">Caption</p></div>`],
  ['G7 contrast: white on the black half', 1280, 'contrast.js', { selector: 'p' }, isPass,
    null, '<section style="height:300px;background:linear-gradient(#000 0 50%,#fff 50%)"><p style="margin:0;color:#fff">on the black half</p></section>'],
  ['G8 contrast: white on the white half', 1280, 'contrast.js', { selector: 'p' }, isFail,
    null, '<section style="height:300px;padding-top:200px;box-sizing:border-box;background:linear-gradient(#000 0 50%,#fff 50%)"><p style="margin:0;color:#fff">on the white half</p></section>'],
  ['G9 contrast: a radial gradient is a bound, not a number', 1280, 'contrast.js', { selector: 'p' }, isOpen,
    null, '<section style="background:radial-gradient(#000,#fff)"><p style="margin:0;color:#fff">centre or edge?</p></section>'],
  ['G10 contrast: a radial gradient dark all over passes', 1280, 'contrast.js', { selector: 'p' }, isPass,
    null, '<section style="background:radial-gradient(#1e3a8a,#0f172a)"><p style="margin:0;color:#fff">dark everywhere</p></section>'],
  ['G11 contrast: a rotated gradient is a bound too', 1280, 'contrast.js', { selector: 'p' }, isOpen,
    null, '<section style="width:300px;transform:rotate(180deg);background:linear-gradient(#000 0 50%,#fff 50%)"><p style="margin:0;height:200px;color:#fff">upside down</p></section>'],
  ['G12 contrast: gradient-filled text is judged along the text', 1280, 'contrast.js', { selector: 'h1' }, isFail,
    null, '<h1 style="display:inline-block;color:transparent;background:linear-gradient(90deg,#000,#fff);background-clip:text;-webkit-background-clip:text">Fading headline</h1>'],
  ['G13 contrast: text below a 100%-high dark body', 1280, 'contrast.js', { selector: '#t' }, isPass,
    null, '<style>html, body { height: 100%; margin: 0; background: none } body { background: #111; color: #fff }</style><div style="height:1500px"></div><p id="t">The body colour covers the whole canvas</p>'],
  ['G14 contrast: a small icon beside the text is not under it', 1280, 'contrast.js', { selector: 'p' }, isPass,
    null, `<p style="padding-right:40px;background:#fff url(&quot;data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16'/%3E&quot;) no-repeat right 8px center/16px 16px">Menu item</p>`],

  ['G15 contrast: a dark layer at z-index -1 lies over the page background', 1280, 'contrast.js', { selector: 'p' }, isPass,
    null, '<style>body { background: #fff }</style><div style="position:absolute;inset:0;z-index:-1;background:#111"></div><p style="color:#fff">On the dark layer</p>'],
  ['G16 contrast: white to transparent does not turn grey on the way', 1280, 'contrast.js', { selector: 'p' }, isPass,
    null, '<div style="background:linear-gradient(90deg, #fff, transparent)"><p style="color:#767676;width:400px">Mid-grey on white all along</p></div>'],

  // ---- visible
  ['V1 visible: z-index -1 under the section background', 1280, 'visible.js', { selector: 'h1' }, (r) => [['covered', r.results[0].verdict === 'covered'], ['by the section', json(r.results[0].coveredBy).includes('section')], ['not ok', r.ok === false]],
    null, '<section style="background:#fff;padding:20px"><h1 style="position:relative;z-index:-1">Gone title</h1></section>'],
  ['V2 visible: z-index -1 over the page background is seen', 1280, 'visible.js', { selector: 'h1' }, (r) => [['visible', r.results[0].verdict === 'visible'], ['ok', r.ok === true]],
    null, '<style>body { background: #fafafa }</style><h1 style="position:relative;z-index:-1">Seen title</h1>'],
  ['V3 visible: an opaque gradient on top', 1280, 'visible.js', { selector: 'h1' }, (r) => [['covered', r.results[0].verdict === 'covered'], ['not ok', r.ok === false]],
    null, '<div style="position:relative"><h1>Offer</h1><div style="position:absolute;inset:0;background:linear-gradient(#222,#444)"></div></div>'],
  ['V4 visible: a half-transparent gradient cannot be judged', 1280, 'visible.js', { selector: 'h1' }, (r) => [['possibly covered', r.results[0].verdict === 'possibly-covered'], ['ok null', r.ok === null]],
    null, '<div style="position:relative"><h1>Offer</h1><div style="position:absolute;inset:0;background:linear-gradient(#222,transparent)"></div></div>'],
  ['V5 visible: a filled inline SVG on top', 1280, 'visible.js', { selector: 'h1' }, (r) => [['covered', r.results[0].verdict === 'covered'], ['not ok', r.ok === false]],
    null, '<div style="position:relative;width:300px;height:60px"><h1 style="margin:0">Offer</h1><svg style="position:absolute;inset:0" width="300" height="60"><rect width="300" height="60" fill="#c00"/></svg></div>'],
  ['V6 visible: a transparent ::after of a white section covers nothing', 1280, 'visible.js', { selector: 'h1' }, (r) => [['visible', r.results[0].verdict === 'visible'], ['ok', r.ok === true]],
    null, '<style>section { position: relative; background: #fff } section::after { content: ""; position: absolute; inset: 0; border: 1px solid #ccc }</style><section><h1>Framed</h1></section>'],
  ['V7 visible: an opaque ::after of the section covers', 1280, 'visible.js', { selector: 'h1' }, (r) => [['covered', r.results[0].verdict === 'covered']],
    null, '<style>section { position: relative; background: #fff } section::after { content: ""; position: absolute; inset: 0; background: #333 }</style><section><h1>Buried</h1></section>'],
  ['V8 visible: a disabled button is not clickable', 1280, 'visible.js', { selector: '#b' }, (r) => [['seen', r.results[0].verdict === 'visible'], ['not clickable', r.results[0].clickable === false], ['no pass, no defect', r.ok === null], ['says disabled', /disabled/.test(r.results[0].hint)]],
    null, '<button id="b" disabled>Send</button>'],
  ['V9 visible: disabled through its fieldset', 1280, 'visible.js', { selector: '#b' }, (r) => [['not clickable', r.results[0].clickable === false], ['ok null', r.ok === null]],
    null, '<fieldset disabled><button id="b">Send</button></fieldset>'],
  ['V10 visible: matches beyond max are not passed', 1280, 'visible.js', { selector: '.card' }, (r) => [['ok null', r.ok === null], ['12 matched, 10 checked', r.matched === 12 && r.results.length === 10]],
    null, rows(11, (i) => `<div class="card">card ${i}</div>`) + '<div class="card" style="display:none">hidden</div>'],
  ['V11 visible: a sliver above a fixed bar is scrolled to, not "covered"', 1280, 'visible.js', { selector: '#x' }, (r) => [['visible', r.results[0].verdict === 'visible']],
    null, '<body style="margin:0"><div style="height:780px"></div><div id="x" style="height:200px;background:#eee">Block below the fold</div><div style="height:1500px"></div><div style="position:fixed;left:0;right:0;bottom:0;height:60px;background:#000;color:#fff">cookies</div>'],
  ['V12 visible: a screen-reader-only label is hidden', 1280, 'visible.js', { selector: '#x' }, (r) => [['hidden', r.results[0].verdict === 'hidden'], ['says why', /visually hidden/.test(json(r.results[0].reasons))]],
    null, '<span id="x" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap">Submit form</span><p>text</p>'],

  // ---- rules
  ['U1 rules: a declaration inside a nested @media', 1280, 'rules.js', { selector: '#t', props: ['color'] }, (r) => [
    ['computed blue', r.computed.color === 'rgb(0, 0, 255)'], ['winner is the nested one', r.candidates.color[0].likelyWinner && r.candidates.color[0].value === 'blue' && /@media/.test(r.candidates.color[0].at)], ['the outer one loses', r.candidates.color[1].value === 'red']],
  null, '<style>.card { color: red; @media (min-width: 600px) { color: blue } }</style><p id="t" class="card">x</p>'],
  ['U2 rules: a declaration after a nested rule', 1280, 'rules.js', { selector: '#t', props: ['color'] }, (r) => [['winner blue', r.candidates.color[0].likelyWinner && r.candidates.color[0].value === 'blue']],
    null, '<style>.card { color: red; &:hover { top: 0 } color: blue }</style><p id="t" class="card">x</p>'],
  ['U3 rules: nested declarations keep the specificity of the selector that matched', 1280, 'rules.js', { selector: '#t', props: ['color'] }, (r) => [
    ['computed green', r.computed.color === 'rgb(0, 128, 0)'], ['winner p.card', r.candidates.color[0].likelyWinner && r.candidates.color[0].selector === 'p.card']],
  null, '<style>p.card { color: green } .card, #other { @media (min-width: 600px) { color: red } }</style><p id="t" class="card">x</p>'],
  ['U4 rules: a shorthand set through var()', 1280, 'rules.js', { selector: '#t', props: ['background-color'] }, (r) => [
    ['computed blue', r.computed['background-color'] === 'rgb(0, 0, 255)'], ['winner .card', r.candidates['background-color'][0].likelyWinner && r.candidates['background-color'][0].selector === '.card'], ['its text shown', /background: var\(--bg\)/.test(r.candidates['background-color'][0].value)]],
  null, '<style>:root { --bg: blue } p { background-color: red } .card { background: var(--bg) }</style><p id="t" class="card">x</p>'],
  ['U5 rules: an escaped class name counts once', 1280, 'rules.js', { selector: '#t', props: ['color'] }, (r) => [
    ['computed green', r.computed.color === 'rgb(0, 128, 0)'], ['winner .card.title', r.candidates.color[0].likelyWinner && r.candidates.color[0].selector === '.card.title'],
    ['md:, [#f00] and a comma: 0,1,0 each', r.candidates.color.slice(1).length === 4 && r.candidates.color.slice(1).every((c) => c.specificity === '0,1,0')]],
  null, String.raw`<style>.card.title { color: green } .md\:text-red { color: red } .text-\[\#f00\] { color: red } .text-\[rgb\(1\,2\,3\)\] { color: red } .\31 st { color: red }</style><p id="t" class="card title md:text-red text-[#f00] text-[rgb(1,2,3)] 1st">x</p>`],
  ['U6 rules: @starting-style is not a normal rule', 1280, 'rules.js', { selector: '#t', props: ['opacity'] }, (r) => [['winner is the plain rule', r.candidates.opacity[0].likelyWinner && r.candidates.opacity[0].value === '1'], ['the other inactive', r.candidates.opacity[1].active === false]],
    null, '<style>.a { opacity: 1 } @starting-style { .a { opacity: 0 } }</style><p id="t" class="a">x</p>'],
  ['U7 rules: no winner that contradicts the computed value', 1280, 'rules.js', { selector: '#t', props: ['color'] }, (r) => [
    ['computed blue', r.computed.color === 'rgb(0, 0, 255)'], ['no winner named', !r.candidates.color.some((c) => c.likelyWinner)], ['ok null', r.ok === null], ['says so', /computed/.test(json(r.notes))]],
  null, '<style>@keyframes hold { from, to { color: blue } } #t { color: red; animation: hold 1s infinite }</style><p id="t">x</p>'],

  // ---- grid
  ['L1 grid: a card with one more class does not cancel the check', 1280, 'grid.js', {}, (r) => [['not ok', r.ok === false], ['widths differ', /widths differ/.test(json(r.groups))], ['the featured card named', json(r.groups[0].outliers).includes('featured')]],
    null, `<style>.g { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; width: 1100px } .card { min-height: 160px }</style><div class="g"><div class="card">a</div><div class="card featured">${'A'.repeat(70)}</div><div class="card">c</div></div>`],
  ['L2 grid: a page without repeated cards was not checked', 1280, 'grid.js', {}, (r) => [['ok null', r.ok === null], ['says why', !!r.error]], null, '<p>x</p>'],
  ['L3 grid: even cards, one highlighted by colour', 1280, 'grid.js', {}, (r) => [['ok', r.ok === true], ['counted', r.checkedGroups === 1]],
    null, '<div style="display:grid;grid-template-columns:repeat(3,1fr);width:900px"><div class="card" style="min-height:100px">a</div><div class="card hot" style="min-height:100px">b</div><div class="card" style="min-height:100px">c</div></div>'],
  ['L4 grid: a highlighted card that is taller — a question, not a defect', 1280, 'grid.js', {}, (r) => [['ok null', r.ok === null], ['no defect', r.groups.length === 0], ['listed', json(r.variants).includes('hot')]],
    null, '<style>.card { min-height: 100px } .hot { min-height: 140px }</style><div style="display:grid;grid-template-columns:repeat(3,1fr);width:900px;align-items:center"><div class="card">a</div><div class="card hot">b</div><div class="card">c</div></div>'],
  ['L8 grid: same-class cards, centred, of different height', 1280, 'grid.js', {}, (r) => [['not ok', r.ok === false], ['heights', /heights differ/.test(json(r.groups))]],
    null, '<style>.card { min-height: 100px; background: #eee }</style><div style="display:grid;grid-template-columns:repeat(3,1fr);width:900px;align-items:center"><div class="card">a</div><div class="card">b<br>b<br>b<br>b<br>b<br>b<br>b</div><div class="card">c</div></div>'],
  ['L9 grid: list items, one of them with a class', 1280, 'grid.js', {}, (r) => [['not ok', r.ok === false]],
    null, `<ul style="display:grid;grid-template-columns:repeat(3,1fr);width:900px;padding:0"><li style="min-height:80px">a</li><li class="new" style="min-height:80px">${'A'.repeat(50)}</li><li style="min-height:80px">c</li></ul>`],
  ['L5 grid: columns of a page layout are not cards', 1280, 'grid.js', {}, (r) => [['not a defect', r.ok !== false]],
    null, '<style>.box { min-height: 100px } .side { width: 200px } .main { flex: 1 }</style><div style="display:flex;width:1000px"><div class="box side">menu</div><div class="box main">text</div><div class="box side right">ads</div></div>'],
  ['L6 grid: hidden cells have no size to compare', 1280, 'grid.js', { cells: '.card' }, (r) => [['ok null', r.ok === null], ['says why', !!r.error]], null, '<div style="display:none"><div class="card">a</div><div class="card">b</div></div>'],
  ['L7 grid: one cell is nothing to compare', 1280, 'grid.js', { cells: '.card' }, (r) => [['ok null', r.ok === null]], null, '<div class="card">a</div>'],

  // ---- clipped
  ['X1 clipped: hidden across, scrolling down', 1280, 'clipped.js', {}, (r) => [['cut', r.issues.some((i) => i.kind === 'clipped' && i.box === 'div.list' && i.hiddenPx.x > 0)], ['not ok', r.ok === false]],
    null, '<div class="list" style="width:120px;height:40px;overflow-x:hidden;overflow-y:auto;white-space:nowrap">short<br>short<br>short<br>a long line that is cut on the right far below the fold</div>'],
  ['X2 clipped: hidden down, scrolling across', 1280, 'clipped.js', {}, (r) => [['cut', r.issues.some((i) => i.kind === 'clipped' && i.hiddenPx.y > 0)]],
    null, '<div style="width:120px;height:30px;overflow-x:auto;overflow-y:hidden">several lines of text that need far more height than this box has to give</div>'],
  ['X3 clipped: a real scroller hides nothing', 1280, 'clipped.js', {}, (r) => [['ok', r.ok === true]],
    null, '<div style="width:120px;height:40px;overflow:auto;white-space:nowrap">a long line that can be scrolled to<br>two<br>three<br>and one more</div>'],
  ['X4 clipped: the next slides of a slider', 1280, 'clipped.js', {}, (r) => [['ok', r.ok === true], ['counted apart', r.offscreen.length === 1 && /Slide 2/.test(r.offscreen[0].text)]],
    null, `<div style="width:300px;overflow:hidden"><div style="display:flex;transform:translateX(0)">${[1, 2, 3].map((i) => `<div style="flex:0 0 300px"><h3>Slide ${i} heading</h3></div>`).join('')}</div></div>`],
  ['X5 clipped: a peeking slide is not cut text, a word out of its slide is', 1280, 'clipped.js', {}, (r) => [['one defect', r.total === 1], ['the long word', r.issues[0].box === 'p#long']],
    null, `<div style="width:300px;overflow:hidden"><div style="display:flex;transform:translateX(0)"><div style="flex:0 0 200px;min-width:0"><p id="long">${'W'.repeat(40)}</p></div><div style="flex:0 0 200px"><p>Second slide with some ordinary text in it</p></div><div style="flex:0 0 200px"><p>Third</p></div></div></div>`],
  ['X10 clipped: a slide wider than its window is cut in every position', 1280, 'clipped.js', {}, (r) => [['cut', r.issues.some((i) => i.kind === 'clipped')], ['not ok', r.ok === false]],
    null, `<div style="width:300px;overflow:hidden"><div style="display:flex;transform:translateX(0)"><div style="flex:0 0 300px"><p>${'W'.repeat(40)}</p></div><div style="flex:0 0 300px"><p>Second</p></div></div></div>`],
  ['X6 clipped: whole items out of a plain box — cannot tell', 1280, 'clipped.js', {}, (r) => [['ok null', r.ok === null], ['listed', json(r.offscreen).includes('Third')]],
    null, '<div style="width:200px;overflow:hidden"><div style="display:flex"><div style="flex:0 0 100px">First</div><div style="flex:0 0 100px">Second</div><div style="flex:0 0 100px">Third</div></div></div>'],
  ['X7 clipped: whole paragraphs under a fixed height are lost', 1280, 'clipped.js', {}, (r) => [['cut', r.ok === false && r.issues[0].kind === 'clipped']],
    null, '<div style="height:30px;overflow:hidden"><p style="margin:0;height:30px">First</p><p style="margin:0">Second paragraph nobody sees</p></div>'],
  ['X8 clipped: text-overflow does not excuse a cut in height', 1280, 'clipped.js', {}, (r) => [['cut', r.issues.some((i) => i.kind === 'clipped')]],
    null, '<div style="width:200px;height:22px;overflow:hidden;text-overflow:ellipsis">line one of the text and then the second line and the third that nobody sees</div>'],
  ['X9 clipped: node limit reached is not a pass', 1280, 'clipped.js', { limit: 100 }, (r) => [['ok null', r.ok === null], ['says so', r.truncated === true]],
    null, rows(100, (i) => `<i>t${i} </i>`) + '<div style="width:60px;height:20px;overflow:hidden">very long text that is certainly cut off here</div>'],

  // ---- comments on the pull request
  ['P1 contrast: gradients inside and outside an opacity group meet at the same points', 1280, 'contrast.js', { selector: 'p' }, (r) => [['ok', r.ok === true], ['measured', r.checked === 1]],
    null, '<div style="background:linear-gradient(90deg,#000,#fff);width:600px"><div style="opacity:.99"><p style="margin:0;background:linear-gradient(90deg,#fff,rgba(255,255,255,0));color:#000;font-size:20px">The same white all the way from the left edge to the right one</p></div></div>'],
  ['P2 visible: an opaque ::before lying elsewhere covers nothing', 1280, 'visible.js', { selector: '#t' }, (r) => [['ok', r.ok === true]],
    null, '<style>.c { position: relative; height: 200px } .c::after { content: ""; position: absolute; inset: 0 } .c::before { content: ""; position: absolute; left: 0; bottom: 0; width: 100px; height: 40px; background: #123 }</style><div class="c"><p id="t">Plain text</p></div>'],
  ['P3 visible: the pseudo-element that is over the text does cover it', 1280, 'visible.js', { selector: '#t' }, (r) => [['not ok', r.ok === false], ['covered', /cover/.test(json(r.results))]],
    null, '<style>.c { position: relative; height: 200px } .c::before { content: ""; position: absolute; left: 0; bottom: 0; width: 10px; height: 10px } .c::after { content: ""; position: absolute; inset: 0; background: #123 }</style><div class="c"><p id="t">Plain text</p></div>'],

  // ---- glyphs: the font that draws the text, not the first name in the list
  ['F1 glyphs: a system stack is checked by its first available font', 1280, 'glyphs.js', { selector: 'p' }, (r) => [['ok', r.ok === true], ['Arial or its twin', /Arial|Liberation|DejaVu/.test(r.family)], ['skipped names listed', r.skippedFamilies.includes('No Such Font')]],
    null, '<p style=\'font-family:"No Such Font", Arial, "Liberation Sans", "DejaVu Sans", sans-serif\'>Price 100</p>'],
  ['F2 glyphs: only a generic family — nothing specific to check', 1280, 'glyphs.js', { selector: 'p' }, (r) => [['ok null', r.ok === null], ['says why', !!r.error]], null, '<p style="font-family:sans-serif">Hello</p>'],
  ['F3 glyphs: a declared web font that did not load is still the intended one', 1280, 'glyphs.js', { selector: 'p' }, (r) => [['not ok', r.ok === false], ['the web font', r.family === 'Brand'], ['unavailable', r.familyAvailable === false]],
    null, `<style>@font-face { font-family: Brand; src: url("${location.origin}/test/no-font.woff2") }</style><p style="font-family:Brand, Arial, sans-serif">Hello</p>`],

  // ---- theme
  ['T1 theme: what the app changed meanwhile stays', 1280, 'theme.js', { cycle: true, selectors: ['p'] }, (r, d) => [
    ['cycle ran', r.changed > 0], ['app class on body kept', d.body.classList.contains('modal-open')], ['app class on html kept', d.documentElement.classList.contains('loaded')],
    ['removed class not brought back', !d.body.classList.contains('loading')], ['theme restored', d.documentElement.dataset.theme === 'light']],
  null, `<style>[data-theme="dark"] p { color: #fff }</style><body class="loading"><p>x</p><script>document.documentElement.dataset.theme = 'light';
    new MutationObserver((_, me) => { me.disconnect(); document.body.classList.add('modal-open'); document.body.classList.remove('loading'); document.documentElement.classList.add('loaded'); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })</script>`],
  ['T2 theme: a class theme comes back as it was', 1280, 'theme.js', { cycle: true, selectors: ['p'] }, (r, d) => [['cycle ran', r.changed > 0], ['class attribute identical', d.documentElement.className === 'light no-js wide']],
    null, '<style>.dark p { color: #fff }</style><p>x</p><script>document.documentElement.className = "light no-js wide"</script>'],
  ['T3 theme: { to } hands back a restore that works', 1280, 'theme.js', { to: 'dark', selectors: ['p'] }, (r, d) => {
    const dark = d.documentElement.dataset.theme;
    d.defaultView.eval(r.restore);
    return [['was switched', dark === 'dark'], ['attribute gone again', !d.documentElement.hasAttribute('data-theme')], ['a switch is not a verdict', r.ok === null]];
  }, null, '<style>[data-theme="dark"] p { color: #fff }</style><p>x</p>'],
  ['T4 theme: { to } on a class theme', 1280, 'theme.js', { to: 'dark', selectors: ['p'] }, (r, d) => {
    const dark = d.documentElement.classList.contains('dark');
    d.defaultView.eval(r.restore);
    return [['was switched', dark], ['restored', !d.documentElement.classList.contains('dark') && d.documentElement.classList.contains('wide')]];
  }, null, '<style>.dark p { color: #fff }</style><p>x</p><script>document.documentElement.className = "wide"</script>'],

  // ---- widths, overflow, images, mobile
  ['W1 widths: a fraction of a pixel is not overflow (as in overflow.js)', 1280, 'widths.js', { widths: [375, 1280] }, (r) => [['ok', r.ok === true], ['measured', r.tested >= 2], ['says the page ran again', /scripts/.test(r.sideEffects)]],
    null, '<body style="margin:0"><div style="width:calc(100% + 0.8px);height:10px"></div>'],
  ['W2 widths: { run } on a page that forbids eval', 1280, 'widths.js', { widths: [375], run: '() => ({ ok: true })' }, (r) => [['ok null', r.ok === null], ['says why', /eval|CSP/.test(r.error)]],
    null, '<script>if (parent !== top) document.write(\'<meta http-equiv="Content-Security-Policy" content="script-src &#39;none&#39;">\')</script><p>x</p>'],
  ['O1 overflow: an absolute box out of a static clipper is the culprit', 1280, 'overflow.js', {}, (r) => [['not ok', r.ok === false], ['named', json(r.culprits).includes('div.abs')]],
    null, '<div style="overflow:hidden;width:200px;height:30px"><div class="abs" style="position:absolute;left:0;top:40px;width:3000px;height:10px"></div>clip</div>'],
  ['O2 overflow: a positioned clipper does hold it', 1280, 'overflow.js', {}, (r) => [['ok', r.ok === true], ['nobody named', r.culprits.length === 0]],
    null, '<div style="position:relative;overflow:hidden;width:200px;height:30px"><div class="abs" style="position:absolute;left:0;top:0;width:3000px;height:10px"></div>clip</div>'],
  ['I1 images: a lazy image not loaded yet was not checked', 1280, 'images.js', {}, (r) => [['ok null', r.ok === null], ['pending', r.counts.pending === 1], ['says so', /scroll/.test(r.note)]],
    null, `<div style="height:20000px"></div><img src="${location.origin}/test/nope.png" loading="lazy" width="300" height="200" alt="x">`],
  ['M1 mobile: a checkbox and its label are one target', 375, 'mobile.js', {}, (r) => [['ok', r.ok === true]],
    null, '<p><input type="checkbox" id="a"><label for="a">I agree to the terms</label></p>'],
  ['M2 mobile: targets inside a focusable region', 375, 'mobile.js', {}, (r) => [['both found', r.smallTargetsTotal === 2]],
    null, '<div tabindex="0" role="region" style="overflow:auto"><button style="width:16px;height:16px;padding:0;border:0">a</button><button style="width:16px;height:16px;padding:0;border:0">b</button></div>'],
];
