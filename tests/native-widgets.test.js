// Kör: node --test tests/*.test.js
// Android-widgetarnas ritkod körs i appen i en tom JavaScript-motor (ingen
// webbsida, ingen console). Här körs den på samma sätt, i en tom V8-kontext.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
// Samma filer och ordning som WidgetRenderer.java
const FILES = ['forecast-sources.js', 'js/core.js', 'js/warnings.js', 'js/meteogram.js', 'js/native-widgets.js'];
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const LOC = { name: 'Skråmträsk', lat: 64.662, lon: 20.624 };
const NOW = Date.parse('2026-12-21T08:00:00Z');
const SIZES = { 'large:11': [350, 180], 'precip:12': [170, 170], 'tomorrow:13': [170, 170], 'hours:14': [350, 80] };

function demo() {
  const c = vm.createContext({});
  c.window = c;
  for (const f of ['forecast-sources.js', 'js/core.js', 'js/demo.js']) vm.runInContext(read(f), c);
  const json = expr => JSON.parse(vm.runInContext(`JSON.stringify(${expr})`, c));
  return { raw: json(`WXDemo.generate(${LOC.lat}, ${LOC.lon}, ${NOW})`), warnings: json(`WXDemo.warnings(${LOC.lat}, ${LOC.lon}, ${NOW})`) };
}

// Som appen: skripten plus ett anrop, i en kontext utan något utöver JavaScript
function render(input) {
  const code = 'var window = globalThis;\n' + FILES.map(read).join('\n;\n')
    + `\n(function (input) { return JSON.stringify(WX.renderNativeWidgets(input)); })(${JSON.stringify(input)});`;
  return JSON.parse(vm.runInContext(code, vm.createContext({}), { timeout: 5000 }));
}

// Som WidgetData.java: bara de första 72 tidsstegen sparas
function trimmed(raw) {
  const r = JSON.parse(JSON.stringify(raw));
  r.met.properties.timeseries = r.met.properties.timeseries.slice(0, 72);
  r.smhi.timeSeries = r.smhi.timeSeries.slice(0, 72);
  return r;
}

const { raw, warnings } = demo();
const base = { raw: trimmed(raw), warnings, loc: LOC, mode: 'met', theme: { color: 'dark', transparency: 50 }, nowMs: NOW, fetchedAtMs: NOW, sizes: SIZES };

function assertSvg(s, [W, H]) {
  assert.match(s, new RegExp(`^<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`));
  assert.ok(s.endsWith('</svg>'));
  // Saker som Androids SVG-bibliotek inte klarar
  assert.doesNotMatch(s, /var\(|rgba\(|paint-order|filter=|NaN|undefined/);
}

test('alla fyra widgetarna ritas i en tom JavaScript-motor', () => {
  const out = render(base);
  assert.deepEqual(Object.keys(out).sort(), Object.keys(SIZES).sort());
  for (const [k, s] of Object.entries(out)) assertSvg(s, SIZES[k]);
  assert.ok(out['large:11'].includes('Skråmträsk'));
});

test('alla teman och alla lägen', () => {
  const themes = ['dark', 'grey', 'light'].flatMap(color => [0, 50, 100].map(transparency => ({ color, transparency })));
  for (const theme of [...themes, 'clear', 'neutral', 'dark', 'light', null, { color: 'lila', transparency: 'x' }]) {
    for (const mode of ['met', 'smhi', 'blend']) {
      const out = render({ ...base, theme, mode });
      for (const [k, s] of Object.entries(out)) assertSvg(s, SIZES[k]);
    }
  }
});

test('okänt läge eller trasig data: ingen krasch', () => {
  for (const s of Object.values(render({ ...base, mode: 'median' }))) assert.doesNotMatch(s, /Ingen prognos/);
  const out = render({ ...base, raw: { met: { nonsens: 1 }, smhi: null } });
  for (const [k, s] of Object.entries(out)) { assertSvg(s, SIZES[k]); assert.ok(s.includes('Ingen prognos just nu')); }
});

test('genomskinligheten gäller bara bakgrunden', () => {
  const bg = s => s.match(/<rect x="0" y="0" width="350" height="180" rx="[\d.]+" fill="([^"]+)" fill-opacity="([\d.]+)"/);
  const at = transparency => render({ ...base, theme: { color: 'dark', transparency }, sizes: { 'large:1': [350, 180] } })['large:1'];
  assert.deepEqual(bg(at(0)).slice(1), ['#0e1620', '1']);
  assert.deepEqual(bg(at(50)).slice(1), ['#0e1620', '0.5']);
  assert.deepEqual(bg(at(100)).slice(1), ['#0e1620', '0']);
  // nästan genomskinlig: texten får en skugga; heltäckande: ingen
  assert.match(at(80), /style="fill:#000000;fill-opacity:.5"/);
  assert.doesNotMatch(at(20), /style="fill:#000000/);
});

test('en källa saknas: den andra används', () => {
  const out = render({ ...base, mode: 'met', raw: { met: null, smhi: base.raw.smhi } });
  for (const [k, s] of Object.entries(out)) assertSvg(s, SIZES[k]);
  assert.doesNotMatch(out['large:11'], /Ingen prognos/);
});

test('ingen prognos: widgetarna säger det i stället för att krascha', () => {
  const out = render({ ...base, raw: { met: null, smhi: null }, warnings: null, fetchedAtMs: null });
  for (const [k, s] of Object.entries(out)) {
    assertSvg(s, SIZES[k]);
    assert.ok(s.includes('Ingen prognos just nu'));
  }
});

test('okänd widgettyp och orimliga storlekar hoppas över', () => {
  const out = render({ ...base, sizes: { 'large:1': [350, 180], 'okänd:2': [100, 100], 'hours:3': [0, 80] } });
  assert.deepEqual(Object.keys(out), ['large:1']);
});

test('små och stora storlekar ger giltig SVG', () => {
  const sizes = { 'large:1': [180, 80], 'large:2': [600, 400], 'precip:3': [110, 80], 'tomorrow:4': [110, 80], 'hours:5': [180, 40], 'hours:6': [600, 120] };
  const out = render({ ...base, sizes });
  for (const [k, s] of Object.entries(out)) assertSvg(s, sizes[k]);
});

test('varje sorts widget kan ha egen färg och genomskinlighet', () => {
  const themes = { large: { color: 'light', transparency: 0 }, hours: { color: 'dark', transparency: 100 } };
  const out = render({ ...base, themes });
  const only = (key, theme) => render({ ...base, theme, sizes: { [key]: SIZES[key] } })[key];
  for (const [key, svg] of Object.entries(out)) {
    assert.equal(svg, only(key, themes[key.split(':')[0]] ?? base.theme), key);
  }
});
