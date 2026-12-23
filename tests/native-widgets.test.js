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
const FILES = ['forecast-sources.js', 'js/core.js', 'js/warnings.js', 'js/meteogram.js', 'js/native-widgets.js', 'js/native-widgets-large.js', 'js/native-widgets-row.js'];
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const LOC = { name: 'Skråmträsk', lat: 64.662, lon: 20.624 };
const NOW = Date.parse('2026-12-21T08:00:00Z');
const SIZES = { 'large:11': [350, 180], 'precip:12': [170, 170], 'tomorrow:13': [170, 170], 'hours:14': [350, 80], 'days:15': [372, 199], 'sentence:16': [372, 92], 'next:17': [372, 92] };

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

// Som WidgetData.java: bara de första 160 tidsstegen sparas
function trimmed(raw) {
  const r = JSON.parse(JSON.stringify(raw));
  r.met.properties.timeseries = r.met.properties.timeseries.slice(0, 160);
  r.smhi.timeSeries = r.smhi.timeSeries.slice(0, 160);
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

test('alla widgetarna ritas i en tom JavaScript-motor', () => {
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
  const sizes = { 'large:1': [180, 80], 'large:2': [600, 400], 'precip:3': [110, 80], 'tomorrow:4': [110, 80], 'hours:5': [180, 40], 'hours:6': [600, 120], 'days:7': [180, 110], 'days:8': [600, 400], 'large:9': [300, 260], 'days:10': [280, 150], 'sentence:11': [180, 40], 'next:12': [180, 40], 'next:13': [600, 120] };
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

// ── Tryck i de stora widgetarna ──────────────────────────────────────────────
// Som appen: rita, tryck i en punkt (dp), spara ändringen, rita igen
function phone(over = {}) {
  const code = 'var window = globalThis;\n' + FILES.map(read).join('\n;\n');
  const c = vm.createContext({});
  vm.runInContext(code, c);
  const input = { ...base, sizes: { 'large:1': [372, 199], 'days:2': [372, 199] }, states: {}, ...over };
  let last;
  const draw = () => last = JSON.parse(vm.runInContext(`(function (input) { var zones = {}; var widgets = WX.renderNativeWidgets(input, zones); return JSON.stringify({ widgets, zones }); })(${JSON.stringify(input)})`, c));
  const tap = (key, x, y) => {
    const z = last.zones[key].filter(z => x >= z.x && x < z.x + z.w && y >= z.y && y < z.y + z.h).pop();   // den översta
    if (!z) return null;
    const s = { ...input.states[key], at: input.nowMs };
    for (const [k, v] of Object.entries(z.set)) if (v == null) delete s[k]; else s[k] = v;
    input.states[key] = s;
    draw();
    return z;
  };
  draw();
  return { input, draw, tap, svg: key => last.widgets[key], zones: key => last.zones[key], label: (key, l) => last.zones[key].find(z => z.label === l) };
}
const mid = z => [z.x + z.w / 2, z.y + z.h / 2];

test('tryckytorna ligger inom widgeten i alla storlekar och lägen', () => {
  for (const [W, H] of [[372, 199], [300, 160], [411, 230], [600, 400]]) for (const view of ['graph', 'board']) for (const range of [24, 72, 240]) for (const mode of ['day', 'parts']) {
    const p = phone({ sizes: { 'large:1': [W, H], 'days:2': [W, H] }, states: { 'large:1': { view, range }, 'days:2': { mode } } });
    for (const k of ['large:1', 'days:2']) {
      assertSvg(p.svg(k), [W, H]);
      assert.ok(p.zones(k).length >= 9, `${k} ${view} ${range}`);
      for (const z of p.zones(k)) assert.ok(z.x >= 0 && z.y >= 0 && z.w > 0 && z.h > 0 && z.x + z.w <= W + 0.5 && z.y + z.h <= H + 0.5, JSON.stringify([W, H, z]));
    }
  }
});

test('graf och siffror: byta vy, längd och välja en tid', () => {
  const p = phone(), k = 'large:1';
  assert.match(p.svg(k), /mm\/24 h/);
  p.tap(k, ...mid(p.label(k, '3 d')));
  assert.match(p.svg(k), /mm\/3 d/);
  p.tap(k, ...mid(p.label(k, 'Siffror')));
  assert.match(p.svg(k), />°C</);
  assert.equal(p.input.states[k].range, 72);
  // Vald tid syns med gul ram, ett nytt tryck tar bort den, och den släpper av sig själv
  p.tap(k, 200, 150);
  assert.ok(p.input.states[k].sel > NOW);
  assert.match(p.svg(k), /stroke="#ffd24a"/);
  p.tap(k, 200, 150);
  assert.equal(p.input.states[k].sel, undefined);
  p.tap(k, 200, 150);
  p.input.nowMs += 11 * 60e3;
  p.draw();
  assert.doesNotMatch(p.svg(k), /stroke="#ffd24a"/);
  assert.match(p.svg(k), />°C</);   // men vyn ligger kvar
});

test('dagar: välja dag och byta mellan hela dagen och dygnets delar', () => {
  const p = phone(), k = 'days:2';
  assert.match(p.svg(k), />Idag · mån 21 dec</);
  p.tap(k, 300, 199 - 20);
  assert.match(p.svg(k), />Söndag 27 dec</);
  p.tap(k, ...mid(p.label(k, 'Dygnets delar')));
  for (const l of ['morgon', 'dag', 'kväll', 'natt']) assert.match(p.svg(k), new RegExp(`>${l}<`));
  assert.match(p.svg(k), />Söndag 27 dec</);
});

test('platsen går runt bland favoriterna, även när prognosen inte är hämtad än', () => {
  const gbg = { name: 'Göteborg', lat: 57.7089, lon: 11.9746 }, k = 'large:1';
  const p = phone({ places: [LOC, gbg] });   // appens plats är också favorit: visas bara en gång
  p.tap(k, 40, 15);
  assert.match(p.svg(k), /Göteborg/);
  assert.match(p.svg(k), /Hämtar prognos/);
  p.input.others = { [p.input.states[k].place.key]: { raw: base.raw, fetchedAtMs: NOW } };
  p.draw();
  assert.match(p.svg(k), /Göteborg/);
  assert.match(p.svg(k), /24 h/);
  assert.match(p.svg('days:2'), /Skråmträsk/);   // den andra widgeten påverkas inte
  p.tap(k, 40, 15);
  assert.match(p.svg(k), /Skråmträsk/);
  assert.equal(p.input.states[k].place, undefined);
  // Favoriten togs bort medan den var vald: appens plats
  p.tap(k, 40, 15); p.input.places = []; p.draw();
  assert.match(p.svg(k), /Skråmträsk/);
});

test('osäkerheten visas åt varje håll för sig', () => {
  const c = vm.createContext({});
  vm.runInContext('var window = globalThis;\n' + FILES.map(read).join('\n;\n'), c);
  const f = (...a) => vm.runInContext(`WX.tempSides(${a.map(v => JSON.stringify(v ?? null)).join()})`, c);
  assert.equal(f(-7, -10, -6), '+1/−3');
  assert.equal(f(-7, -9, -5), '±2');
  assert.equal(f(-6.9, -11.4, -2.9), '±4');   // avrundat är den jämn
  assert.equal(f(-9.7, -10.6, -9.8), '0/−1');
  assert.equal(f(3, 2.8, 3.2), '');
  assert.equal(f(3, 3, 3), '');
  assert.equal(f(3, null, null), '');
});

test('regn skrivs aldrig i centimeter, även om en liten del faller som snö', () => {
  const c = vm.createContext({});
  vm.runInContext('var window = globalThis;\n' + FILES.map(read).join('\n;\n'), c);
  const line = frozen => vm.runInContext(`(() => {
    const ms = Array.from({ length: 24 }, (_, i) => new Date(2026, 11, 25, i).getTime()), all = v => ms.map(() => v);
    const wd = { n: 24, ms, times: ms.map(t => new Date(t)), end: i => ms[i] + 36e5, step: () => 1,
      data: { precip: all(2), precip_step: all(2), precip_prob: all(90), temp: all(1), frozen: all(${frozen}), symbols: all('rain') } };
    return WX.daySummary(wd, { idx: ms.map((_, i) => i), risk: 90, symbol: 'rain' }, null)[0];
  })()`, c);
  assert.equal(line(10), 'Regn hela dagen');
  assert.match(line(100), /^Snö hela dagen, ≈ \d+ cm$/);
});

// ── Kort sagt och Härnäst: följer dygnet ─────────────────────────────────────
const { raw: dayRaw } = (() => {   // samma prognos hela dygnet, från kl 05
  const c = vm.createContext({}); c.window = c;
  for (const f of ['forecast-sources.js', 'js/core.js', 'js/demo.js']) vm.runInContext(read(f), c);
  return { raw: JSON.parse(vm.runInContext(`JSON.stringify(WXDemo.generate(${LOC.lat}, ${LOC.lon}, ${new Date(2026, 11, 21, 5).getTime()}))`, c)) };
})();
const dry = r => {
  r = JSON.parse(JSON.stringify(r));
  for (const t of r.met.properties.timeseries) for (const k of ['next_1_hours', 'next_6_hours', 'next_12_hours']) {
    const n = t.data[k];
    if (!n) continue;
    if (n.summary) n.summary.symbol_code = 'cloudy';
    for (const d in n.details || {}) if (/precipitation/.test(d)) n.details[d] = 0;
  }
  return r;
};
const texts = svg => [...svg.matchAll(/<text[^>]*>([^<]*)</g)].map(m => m[1]);
const rows = (h, r) => {
  const out = render({ ...base, raw: { met: r.met, smhi: null }, nowMs: new Date(2026, 11, 21, h).getTime(), sizes: { 'sentence:1': [372, 92], 'next:2': [372, 92] } });
  for (const s of Object.values(out)) assertSvg(s, [372, 92]);
  return { a: texts(out['sentence:1']), b: texts(out['next:2']) };
};
test('på dagen bara idag, på kvällen även imorgon, efter midnatt natten och idag', () => {
  for (const r of [dayRaw, dry(dayRaw)]) for (let h = 5; h < 29; h++) {
    const { a, b } = rows(h, r), all = [...a, ...b].join(' | '), hh = h % 24;
    assert.equal(/Imorgon/.test(a.join()) && /Imorgon/.test(b.join()), hh >= 17, `${hh}: ${all}`);
    if (hh < 17) assert.doesNotMatch(all, /Imorgon/);
    if (hh < 5) assert.match(all, /Inatt.*Idag/);
    assert.equal(a.length, 3, `${hh}: ${all}`);
  }
  assert.ok(['Nu', 'Förmiddag', 'Eftermiddag', 'Ikväll'].every(l => rows(7, dayRaw).b.includes(l)));
  assert.ok(!rows(11, dayRaw).b.includes('Förmiddag'));
});
test('utan nederbörd: himlen i ord och vinden i fälten', () => {
  const r = dry(dayRaw);
  assert.equal(rows(7, r).a[1], 'Mulet hela dagen');
  assert.equal(rows(12, r).a[1], 'Mulet resten av dagen');
  assert.match(rows(19, r).a[2], /^Imorgon .*, mulet$/);
  assert.equal(rows(7, r).b.filter(t => /^(vind|byar) \d+ m\/s$/.test(t)).length, 3);
  assert.doesNotMatch([...rows(7, r).a, ...rows(7, r).b].join(), /mm|cm/);
});
