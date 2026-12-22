// Meteogrammet i widgeten: temperatur med troligt spann, nederbörd med risk,
// natt, varningar, vädersymboler och vind som brytpunkter och en tidsaxel.
// Ger SVG-innehållet (utan yttre <svg>) som en sträng, så att samma kod ritar
// både webbwidgeten (widget.html) och Android-widgetarna.
// Färgerna: CSS-klasserna .p-* sätts av den som visar SVG:n; col ger de få
// färger som skrivs direkt i elementen.
(function (global) {
'use strict';
const WX = global.WX;
const WEB_COL = { bg: 'var(--bg)', warm: 'var(--warm)', cold: 'var(--cold)',
  YELLOW: 'var(--w-yellow)', ORANGE: 'var(--w-orange)', RED: 'var(--w-red)' };

WX.meteogramSvg = (wd, i0, hours, { W, Hh, loc, warnings = [], col = WEB_COL }) => {
  if (W < 60 || Hh < 40) return '';
  const H = WX.H;
  const D = wd.data, a = wd.ms[i0], b = a + hours * H;
  const idx = []; for (let i = i0; i < wd.n && wd.ms[i] < b; i++) idx.push(i);
  const X = t => (t - a) / (b - a) * W;
  const axisH = 11, top = 3;
  // Rader för vädersymboler (överst) och vind (ovanför tidsaxeln), om det finns plats
  const iconH = Hh >= 70 ? 16 : 0, windH = Hh >= 80 ? 13 : 0;
  const tTop = top + iconH + 9, tH = Math.max(12, (Hh - axisH - windH - top - iconH) * 0.55 - 9);
  const pTop = tTop + tH + 5, pH = Math.max(7, Hh - axisH - windH - pTop - 5);
  const wTop = Hh - axisH - windH;
  let s = '';

  // Natt och varningar (bakgrund)
  for (const [n0, n1] of WX.nightIntervals(a, b, loc.lat, loc.lon)) {
    const x0 = Math.max(0, X(n0)), x1 = Math.min(W, X(n1));
    if (x1 > x0) s += `<rect class="p-night" x="${x0.toFixed(1)}" y="0" width="${(x1 - x0).toFixed(1)}" height="${Hh - axisH}"/>`;
  }
  for (const w of warnings) {
    if (w.code === 'MESSAGE') continue;
    const x0 = Math.max(0, X(w.start ? w.start.getTime() : a)), x1 = Math.min(W, X(w.end ? w.end.getTime() : b));
    if (x1 <= x0) continue;
    // Bara en svag ton över varningens timmar (ingen linje); varningen syns i chippet
    s += `<rect x="${x0.toFixed(1)}" y="0" width="${(x1 - x0).toFixed(1)}" height="${Hh - axisH}" fill="${col[w.code]}" opacity=".08"/>`;
  }

  // Temperatur: spann (P10–P90) som band, linjen byter färg vid noll
  const xs = idx.map(i => X(wd.ms[i]));
  const vals = idx.map(i => D.temp[i]), lo = idx.map(i => D.temp_p10[i] ?? D.temp[i]), hi = idx.map(i => D.temp_p90[i] ?? D.temp[i]);
  const all = WX.valid([...vals, ...lo, ...hi]);
  if (all.length) {
    let tmin = Math.min(...all), tmax = Math.max(...all);
    if (tmax - tmin < 3) { const m = (tmax + tmin) / 2; tmin = m - 1.5; tmax = m + 1.5; }
    const Y = v => tTop + (tmax - v) / (tmax - tmin) * tH;
    let band = 'M' + xs.map((x, k) => `${x.toFixed(1)} ${Y(hi[k]).toFixed(1)}`).join('L')
      + 'L' + xs.map((x, k) => `${x.toFixed(1)} ${Y(lo[k]).toFixed(1)}`).reverse().join('L') + 'Z';
    s += `<path class="p-band" d="${band}"/>`;
    if (tmin < 0 && tmax > 0) s += `<line class="p-zero" x1="0" x2="${W}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}"/>`;
    const z = Math.min(1, Math.max(0, (Y(0) - tTop) / tH));
    s += `<defs><linearGradient id="tg" gradientUnits="userSpaceOnUse" x1="0" y1="${tTop}" x2="0" y2="${tTop + tH}">
      <stop offset="${z.toFixed(3)}" stop-color="${col.warm}"/><stop offset="${z.toFixed(3)}" stop-color="${col.cold}"/></linearGradient></defs>`;
    s += `<path class="p-temp" stroke="url(#tg)" d="${'M' + xs.map((x, k) => `${x.toFixed(1)} ${Y(vals[k]).toFixed(1)}`).join('L')}"/>`;
    // Högsta och lägsta temperatur
    const kMax = vals.indexOf(Math.max(...vals)), kMin = vals.indexOf(Math.min(...vals));
    const lab = (k, above) => {
      const x = Math.min(W - 12, Math.max(12, xs[k]));
      return `<circle cx="${xs[k].toFixed(1)}" cy="${Y(vals[k]).toFixed(1)}" r="2.2" fill="${col.bg}" stroke="${vals[k] < 0 ? col.cold : col.warm}" stroke-width="1.5"/>`
        + `<text class="p-lab" x="${x.toFixed(1)}" y="${(above ? Y(vals[k]) - 5 : Y(vals[k]) + 12).toFixed(1)}" text-anchor="middle">${WX.fmtTemp(vals[k])}</text>`;
    };
    s += lab(kMax, true);
    if (kMin !== kMax && Math.abs(vals[kMax] - vals[kMin]) >= 1) s += lab(kMin, false);
  }

  // Nederbörd: staplar (mm/h) med ljus "kan bli upp till", riskremsa under
  const rates = idx.map(i => D.precip[i] ?? 0);
  const pScale = Math.max(1, Math.max(...rates) * 1.25);
  const bw = Math.max(1, W / hours - 1.2);
  s += `<line class="p-base" x1="0" x2="${W}" y1="${pTop + pH}" y2="${pTop + pH}"/>`;
  idx.forEach((i, k) => {
    const x = xs[k] + 0.6, hiR = Math.min(pScale, D.precip_p90[i] ?? 0), r = rates[k];
    if (hiR > 0.02) s += `<rect class="p-bar-hi" x="${x.toFixed(1)}" y="${(pTop + pH - hiR / pScale * pH).toFixed(1)}" width="${bw.toFixed(1)}" height="${(hiR / pScale * pH).toFixed(1)}"/>`;
    if (r > 0.02) s += `<rect class="p-bar" x="${x.toFixed(1)}" y="${(pTop + pH - Math.min(r, pScale) / pScale * pH).toFixed(1)}" width="${bw.toFixed(1)}" height="${(Math.min(r, pScale) / pScale * pH).toFixed(1)}"/>`;
    const p = D.precip_prob[i];
    if (p != null && p >= 5) s += `<rect class="p-risk" x="${x.toFixed(1)}" y="${pTop + pH + 1.5}" width="${bw.toFixed(1)}" height="2.5" opacity="${Math.min(1, .12 + p / 100 * .88).toFixed(2)}"/>`;
  });
  const sum = idx.reduce((acc, i) => acc + (D.precip_step[i] ?? 0), 0);
  if (sum >= 0.1) {
    const label = `${WX.fmt(sum, sum < 10 ? 1 : 0)} mm/${hours} h`, lw = label.length * 5.6;
    // Längst till höger, eller så nära som det går utan att en stapel når upp i texten
    const tallest = right => Math.max(0, ...idx.map((i, k) => xs[k] + bw < right - lw || xs[k] > right ? 0
      : Math.max(rates[k], Math.min(pScale, D.precip_p90[i] ?? 0)) / pScale * pH));
    let right = W - 2, best = tallest(right);
    for (let r = right - 4; r >= lw && best > pH - 10; r -= 4) { const t = tallest(r); if (t < best - 0.5) { best = t; right = r; } }
    s += `<text class="p-mm" x="${right}" y="${pTop + 8}" text-anchor="end">${label}</text>`;
  }

  // Vädersymboler och vind som "brytpunkter": en ny symbol bara där vädret
  // ändras (dag och natt räknas som samma väder) och en ny pil bara där
  // vinden byter riktning eller ändras minst 3 m/s. Kommer en ändring för tätt
  // inpå den förra väntar den tills det finns plats.
  const mid = i => X(wd.ms[i] + Math.min(wd.step(i), 1) * H / 2);
  if (iconH) {
    const kind = sym => sym.replace(/_(day|night|polartwilight)$/, '');
    const sz = 15, gap = 33;   // symbol + klockslag
    let last = null, lastX = -99;
    for (const i of idx) {
      const sym = D.symbols[i];
      if (!sym || sym === 'unknown') continue;
      const cx = mid(i);
      if (cx > W - sz / 2 - 12) break;
      if (kind(sym) === last || cx - lastX < gap) continue;
      const x0 = Math.max(0, cx - sz / 2);
      s += `<g transform="translate(${x0.toFixed(1)} ${top})">${WX.icon(sym, sz).replace('<svg ', '<svg x="0" y="0" ')}</g>`
        + (last === null ? '' : `<text class="p-hr" x="${(x0 + sz + 1).toFixed(1)}" y="${top + 11}">${WX.hh(wd.times[i])}</text>`);
      last = kind(sym); lastX = cx;
    }
  }
  if (windH) {
    const gap = 30;
    let lastDir = null, lastSpd = null, lastX = -99;
    for (const i of idx) {
      const dir = D.wind_direction[i], spd = D.wind[i];
      if (dir == null || spd == null) continue;
      const cx = mid(i);
      if (cx > W - 14) break;
      const d8 = Math.round(dir / 45) % 8;
      const changed = lastDir === null || d8 !== lastDir || Math.abs(spd - lastSpd) >= 3;
      if (!changed || cx - lastX < gap) continue;
      const x0 = Math.max(0, cx - 5);
      s += `<g transform="translate(${x0.toFixed(1)} ${wTop + 2}) rotate(${((dir + 180) % 360).toFixed(0)} 5 5)"><path class="p-arrow" d="M5 .5l3.2 8.5-3.2-1.9-3.2 1.9z"/></g>`
        + `<text class="p-wind" x="${(x0 + 11).toFixed(1)}" y="${wTop + 10}">${Math.round(spd)}</text>`;
      lastDir = d8; lastSpd = spd; lastX = cx;
    }
  }

  // Tidsaxel: var tredje timme om det får plats (annars var sjätte),
  // veckodag vid midnatt och "nu" där grafen börjar
  const every = W / hours * 3 >= 28 ? 3 : 6;
  s += `<text class="p-tick p-now" x="0" y="${Hh - 1}">nu</text>`;
  // Stega timme för timme och välj på lokal tid: att stega 3 h från epoken ger
  // UTC-jämna timmar, som i Sverige (UTC+1/+2) aldrig är delbara med 3.
  const t0 = new Date(a); t0.setMinutes(0, 0, 0);
  for (let t = t0.getTime() < a ? t0.getTime() + H : t0.getTime(); t < b; t += H) {
    const d = new Date(t), h = d.getHours();
    if (h % every) continue;
    const x = X(t);
    if (x < 18 || x > W - 8) continue;
    if (h === 0) s += `<line class="p-day" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="0" y2="${Hh - axisH}"/>`;
    s += `<text class="p-tick" x="${x.toFixed(1)}" y="${Hh - 1}" text-anchor="middle">${h === 0 ? WX.WEEKDAYS[d.getDay()] : String(h).padStart(2, '0')}</text>`;
  }
  return s;
};

})(typeof window !== 'undefined' ? window : globalThis);
