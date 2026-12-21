// Kör: node --test tests/*.test.js
// Notistexterna (js/native-notices.js) körs i appen i samma tomma
// JavaScript-motor som widgetarna; här i en tom V8-kontext.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const FILES = ['forecast-sources.js', 'js/core.js', 'js/warnings.js', 'js/meteogram.js', 'js/native-widgets.js', 'js/native-notices.js'];
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const LOC = { name: 'Östra Skråmträsk', lat: 64.662, lon: 20.624 };
const NOW = Date.parse('2026-12-21T06:00:00Z');

function demo() {
  const c = vm.createContext({});
  c.window = c;
  for (const f of ['forecast-sources.js', 'js/core.js', 'js/demo.js']) vm.runInContext(read(f), c);
  const json = expr => JSON.parse(vm.runInContext(`JSON.stringify(${expr})`, c));
  return { raw: json(`WXDemo.generate(${LOC.lat}, ${LOC.lon}, ${NOW})`), warnings: json(`WXDemo.warnings(${LOC.lat}, ${LOC.lon}, ${NOW})`) };
}
function notices(input) {
  const code = 'var window = globalThis;\n' + FILES.map(read).join('\n;\n')
    + `\n(function (input) { return JSON.stringify(WX.nativeNotices(input)); })(${JSON.stringify(input)});`;
  return JSON.parse(vm.runInContext(code, vm.createContext({}), { timeout: 5000 }));
}
const { raw, warnings } = demo();
const base = { raw, warnings, loc: LOC, mode: 'met', nowMs: NOW };

test('temperatur, morgonprognos och varningar', () => {
  const n = notices(base);
  assert.equal(typeof n.temp.temp, 'number');
  assert.match(n.temp.title, /^[−\d].*° · /);
  assert.ok(n.temp.text.startsWith('Östra Skråmträsk · Känns '));
  assert.match(n.morning.title, /^Östra Skråmträsk: Idag .+° \/ .+°, /);
  assert.ok(n.morning.text.length > 10);
  assert.ok(n.warnings.length >= 1);
  for (const w of n.warnings) {
    assert.match(w.key, /:(YELLOW|ORANGE|RED)$/);
    assert.match(w.title, /varning: /);
    assert.ok(w.text.includes('Östra Skråmträsk'));
  }
  assert.ok(n.warnings[0].code === 'RED' || n.warnings.every(w => w.code !== 'RED'));   // högst nivå först
});

test('varningar för favoriter samlas per varning', () => {
  const near = { name: 'Skellefteå', lat: 64.75, lon: 20.95 }, far = { name: 'Malmö', lat: 55.6, lon: 13.0 };
  const n = notices({ ...base, places: [near, far, LOC] });
  for (const w of n.warnings) {
    assert.ok(!w.text.includes('Malmö'));
    assert.equal(w.text.split('Östra Skråmträsk').length, 2);   // samma plats bara en gång
  }
  assert.equal(new Set(n.warnings.map(w => w.key)).size, n.warnings.length);
});

test('utan prognos eller varningar: inga notiser, ingen krasch', () => {
  const n = notices({ ...base, raw: { met: null, smhi: null }, warnings: null });
  assert.deepEqual(n, { temp: null, morning: null, warnings: [] });
  const m = notices({ ...base, mode: 'okänt', warnings: { nonsens: true } });
  assert.ok(m.temp && m.morning);
  assert.deepEqual(m.warnings, []);
});
