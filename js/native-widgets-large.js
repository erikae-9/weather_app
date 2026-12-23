// De två stora Android-widgetarna (4×2):
//   large – graf eller siffror för 24 h, 3 dygn eller 10 dygn; ett tryck på en tid visar dess värden
//   days  – veckan, och för vald dag en sammanfattning eller dygnets fyra delar
// Ritas som övriga i js/native-widgets.js (samma regler för SVG:n). Tryckytorna
// läggs till med ctx.zone(x, y, b, h, ändring av widgetens läge, beskrivning).
(function (global) {
'use strict';
const WX = global.WX, H1 = WX.H;
const { KINDS, text, icon, fit, textW, n1, hhmm, topWarning, typeName, compact } = WX.widgetKit;

const HOURS = { 24: 24, 72: 72, 240: 240 };
const SEL_MS = 10 * 60e3, DAY_MS = 60 * 60e3;   // så länge gäller ett tryck på en tid resp. en dag

// ── Hjälpare ─────────────────────────────────────────────────────────────────
const T = (x, y, s, size, fill, o = {}) => {
  const t = text(x, y, s, size, fill, { weight: o.b ? 700 : 400, anchor: o.a || 'start' });
  return o.nh ? t.replace('<text ', '<text class="nh" ') : t;   // nh: ingen skugga (text på färgad yta)
};
const R = (x, y, w, h, fill, op = 1, r = 0) => w > 0 && h > 0
  ? `<rect x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}" fill="${fill}" fill-opacity="${Math.round(op * 100) / 100}" rx="${r}"/>` : '';
const arrow = (x, y, dir, z, fill) =>
  `<g transform="translate(${n1(x)} ${n1(y)}) rotate(${Math.round(((dir ?? 0) + 180) % 360)}) scale(${n1(z / 9)})"><path d="M0 -4.5L3.4 4.5L0 2.5L-3.4 4.5Z" fill="${fill}"/></g>`;
const drop = (x, y, fill) => `<path d="M${n1(x)} ${n1(y)}c2.6 3.4 3.8 5 3.8 6.6a3.8 3.8 0 0 1 -7.6 0c0 -1.6 1.2 -3.2 3.8 -6.6z" fill="${fill}"/>`;
const mm = v => v == null ? '–' : WX.fmt(v, v >= 9.95 ? 0 : 1);
const deg = v => WX.fmtTemp(v), num = v => WX.fmt(v);
const wday = d => WX.WEEKDAYS[d.getDay()];
const has = v => v != null && isFinite(v);
const max = a => a.length ? Math.max(...a) : null, min = a => a.length ? Math.min(...a) : null;
const hiOf = (D, i) => Math.max(D.precip[i] ?? 0, D.precip_p90[i] ?? 0);
const p10 = (D, i) => D.temp_p10[i] ?? D.temp[i], p90 = (D, i) => D.temp_p90[i] ?? D.temp[i];
const tempCol = (v, c) => v < 0 ? c.cold : v >= 20 ? c.warm : c.ink;
// "−11 till −8"; tomt om källan inte anger någon osäkerhet
const range = (lo, hi) => has(lo) && has(hi) && hi - lo >= 0.2 ? `${num(lo)} till ${num(hi)}` : '';
// Osäkerheten åt varje håll för sig, eftersom den ofta är olika stor: +1/−3 (±2 när den är lika).
// Räknad på avrundade tal, så att den stämmer med spannet som visas på andra ställen.
const sides = (t, lo, hi) => {
  if (!has(lo) || !has(hi) || hi - lo < 0.2) return '';
  const q = Math.round(t), up = Math.max(0, Math.round(hi) - q), dn = Math.max(0, q - Math.round(lo));
  if (!up && !dn) return '';
  return up === dn ? `±${up}` : `${up ? '+' + up : 0}/${dn ? '−' + dn : 0}`;
};
WX.tempSides = sides;
// Rutornas färg: djupblått → ljusgrått vid noll → orange
const SCALE = [[-20, [92, 124, 245]], [-10, [66, 146, 248]], [-3, [112, 196, 255]], [0, [214, 226, 236]], [4, [255, 214, 140]], [12, [255, 170, 84]], [22, [255, 112, 90]]];
const scale = v => {
  if (v <= SCALE[0][0]) return `rgb(${SCALE[0][1]})`;
  for (let k = 1; k < SCALE.length; k++) {
    const [b, B] = SCALE[k], [a, A] = SCALE[k - 1];
    if (v <= b) return `rgb(${A.map((n, j) => Math.round(n + (B[j] - n) * (v - a) / (b - a)))})`;
  }
  return `rgb(${SCALE[SCALE.length - 1][1]})`;
};
const mean = (q, wd, a) => {
  let s = 0, w = 0;
  for (const i of q) if (has(a[i])) { s += a[i] * wd.step(i); w += wd.step(i); }
  return w ? s / w : null;
};
const steps = (wd, from, to, first = 0) => { const o = []; for (let i = first; i < wd.n && wd.ms[i] < to; i++) if (wd.ms[i] >= from) o.push(i); return o; };

// Knappar i rad; den valda är fylld
function pills(ctx, x, w, items) {
  const { c, zone } = ctx;
  let s = R(x, 7, w * items.length, 18, c.ink, 0.1, 9);
  items.forEach(({ on, label, draw, set, name }, k) => {
    const q = x + k * w, f = on ? (c.color === 'light' ? '#ffffff' : '#0e1620') : c.ink2;
    if (on) s += R(q, 7, w, 18, c.ink, 0.92, 9);
    s += label ? T(q + w / 2, 20, label, 10.5, f, { a: 'middle', b: on, nh: on }) : draw(q + w / 2, f);
    zone(q, 0, w, 29, set, name || label);
  });
  return s;
}
// Platsen (tryck: nästa favorit), sedan klockslag och varningssymbol
function placeName(ctx, maxW, stamp, picked) {
  const { c, loc, nextPlace, warnings } = ctx, w = topWarning(warnings);
  const extra = (nextPlace ? 16 : 0) + (stamp ? textW(stamp, 12, picked) + 8 : 0) + (w ? 14 : 0);
  const name = fit(loc.name, 13, maxW - extra, true);
  let x = 14 + textW(name, 13, true), s = T(14, 20, name, 13, c.ink, { b: 1 });
  if (nextPlace) {
    s += `<path d="M${n1(x + 5)} 14L${n1(x + 8.5)} 18L${n1(x + 12)} 14" fill="none" stroke="${c.ink3}" stroke-width="1.5"/>`;
    ctx.zone(0, 0, x + 16, 29, nextPlace, 'Byt plats');
    x += 16;
  }
  if (stamp) { s += T(x + 6, 20, stamp, 12, picked ? c.pick : c.ink3, { b: picked }); x += 8 + textW(stamp, 12, picked); }
  if (w) s += `<rect x="${n1(x + 5)}" y="12" width="7.5" height="7.5" rx="1" fill="${c[w.code] || c.YELLOW}" transform="rotate(45 ${n1(x + 8.7)} 15.7)"/>`;
  return s;
}

// ── Graf och siffror ─────────────────────────────────────────────────────────
function large(ctx, W, H) {
  const { wd, c, state, nowMs, zone } = ctx, D = wd.data;
  const view = state.view === 'board' ? 'board' : 'graph', hours = HOURS[state.range] || 24;
  // Vald tid: gäller en stund, annars visar widgeten nuläget igen
  let sel = null;
  if (state.sel && nowMs - (state.at || 0) < SEL_MS) {
    const k = wd.ms.findIndex((t, i) => t <= state.sel && state.sel < wd.end(i));
    if (k > ctx.i) sel = k;
  }
  const i = sel ?? ctx.i, dt = wd.times[i];
  let s = '';
  const vx = W - 12 - 60, rx = vx - 6 - 96;
  s += placeName(ctx, rx - 14 - 4, sel == null ? (ctx.fetchedAt ? hhmm(ctx.fetchedAt) : '') : `${wday(dt)} ${WX.hh(dt)}:00`, sel != null);
  s += pills(ctx, rx, 32, [[24, '24 h'], [72, '3 d'], [240, '10 d']].map(([r, label]) => ({ on: hours === r, label, set: { range: r, sel: null } })));
  s += pills(ctx, vx, 30, [
    { on: view === 'graph', set: { view: 'graph' }, name: 'Graf', draw: (x, f) => `<path d="M${n1(x - 7)} 19L${n1(x - 3)} 14L${n1(x + 1)} 17L${n1(x + 6.5)} 11" fill="none" stroke="${f}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>` },
    { on: view === 'board', set: { view: 'board' }, name: 'Siffror', draw: (x, f) => [0, 1, 2, 3, 4, 5].map(j => R(x - 7 + (j % 3) * 5, 11.5 + (j > 2 ? 5 : 0), 4, 4, f, 1, 1)).join('') },
  ]);
  // Alla värden för nu eller den valda tiden
  const t = deg(D.temp[i]);
  s += icon(D.symbols[i], 10, 27, 32) + T(46, 53, t, 29, tempCol(D.temp[i], c), { b: 1 });
  const x1 = 46 + textW(t, 29, true) + 6, rg = range(D.temp_p10[i], D.temp_p90[i]);
  if (rg) s += T(x1, 41, rg, 10.5, c.ink2);
  if (has(D.feels_like[i])) s += T(x1, rg ? 54 : 48, `känns ${deg(D.feels_like[i])}`, 10.5, rg ? c.ink3 : c.ink2);
  const x2 = Math.max(x1 + 68, 186), room = W - 12 - x2 - 13, risk = D.precip_prob[i];
  const pTxt = hiOf(D, i) >= 0.05
    ? `${mm(D.precip[i])} mm${(D.precip_p90[i] ?? 0) > (D.precip[i] ?? 0) + 0.05 ? `, högst ${mm(D.precip_p90[i])}` : ''}${risk != null ? ` · ${Math.round(risk)} %` : ''}`
    : `uppehåll${risk != null ? ` · risk ${Math.round(risk)} %` : ''}`;
  s += drop(x2 + 4, 32, c.precip) + T(x2 + 13, 41, fit(pTxt, 10.5, room), 10.5, c.ink);
  const gust = has(D.gust[i]) ? ` (${num(D.gust[i])})` : '', cloud = has(D.cloud?.[i]) ? ` · moln ${Math.round(D.cloud[i])} %` : '';
  s += arrow(x2 + 4, 50.5, D.wind_direction[i], 10, c.wind) + T(x2 + 13, 54, fit(`${WX.windDir(D.wind_direction[i])} ${num(D.wind[i])}${gust} m/s${cloud}`, 10.5, room), 10.5, c.ink);
  return s + (view === 'board' ? board : graph)(ctx, W, H, hours, sel);
}

function graph(ctx, W, H, hours, sel) {
  const { wd, c, loc, warnings, zone } = ctx, D = wd.data;
  const a = wd.ms[ctx.i], b = Math.min(a + hours * H1, wd.end(wd.n - 1));
  const idx = steps(wd, a, b, ctx.i), X = t => (t - a) / (b - a) * W;
  const w = i => Math.min(X(wd.end(i)), W) - X(wd.ms[i]), mid = i => X(wd.ms[i]) + w(i) / 2;
  const y0 = 61, wY = y0 + 29, pB = H - 18, tT = wY + 7, room = pB - tT;
  const dry = !idx.some(i => hiOf(D, i) >= 0.05);
  const tB = tT + room * (dry ? 0.86 : 0.52), pT = pB - room * 0.37, pH = pB - pT, r = Math.min(24, H / 4);
  let s = '';
  // Bakgrund: natt och varningar. Nedre hörnen följer widgetens rundning.
  const corner = `M0 ${y0}H${W}V${n1(H - r)}A${n1(r)} ${n1(r)} 0 0 1 ${n1(W - r)} ${H}H${n1(r)}A${n1(r)} ${n1(r)} 0 0 1 0 ${n1(H - r)}Z`;
  if (c.shade) s += `<path d="${corner}" fill="${c.ink}" fill-opacity="${c.shade}"/>`;
  const shadeTo = pB + 4;
  for (const [n0, n1_] of WX.nightIntervals(a, b, loc.lat, loc.lon)) {
    const p = Math.max(0, X(n0)), q = Math.min(W, X(n1_));
    s += R(p, y0, q - p, shadeTo - y0, c.night, c.nightOp);
  }
  for (const v of warnings) {
    if (v.code === 'MESSAGE') continue;
    const p = Math.max(0, X(v.start ? v.start.getTime() : a)), q = Math.min(W, X(v.end ? v.end.getTime() : b));
    s += R(p, y0, q - p, shadeTo - y0, c[v.code] || c.YELLOW, 0.1);
  }
  // Tidsaxel
  const every = hours === 24 ? 3 : hours === 72 ? 12 : 24, t0 = new Date(a).setMinutes(0, 0, 0);
  for (let t = t0; t < b; t += H1) {
    const d = new Date(t), h = d.getHours(), x = X(t);
    if (h % every || x < 4) continue;
    if (h === 0) s += `<path d="M${n1(x)} ${y0}V${n1(pB)}" stroke="${c.line}" stroke-opacity="${c.lineOp}"/>`;
    if (x > 36 && x < W - 14) s += T(x, H - 4, h === 0 ? wday(d) : WX.hh(d), 10, c.ink3, { a: 'middle', b: h === 0 });
  }
  s += T(12, H - 4, 'nu', 10, c.ink, { b: 1 });
  // Vädersymboler och vind i jämna kolumner (10 dygn: en per dag)
  let slots;
  if (hours === 240) {
    slots = WX.days(wd, loc.lat, loc.lon).map(d => {
      const p = Math.max(0, X(d.date.getTime())), q = Math.min(W, X(new Date(d.date).setHours(24)));
      return { x: (p + q) / 2, sym: d.symbol, v: d.windMax, dir: d.windDir };
    }).filter(q => q.x > 14 && q.x < W - 12);
  } else {
    const n = hours === 24 ? 8 : 9;
    slots = Array.from({ length: n }, (_, k) => {
      const x = (k + 0.5) * W / n, i = idx.find(j => X(wd.end(j)) > x) ?? idx[idx.length - 1];
      return { x, sym: D.symbols[i], v: D.wind[i], g: hours === 24 ? D.gust[i] : null, dir: D.wind_direction[i] };   // byar får bara plats i 24 h
    });
  }
  for (const q of slots) {
    s += icon(q.sym || 'unknown', q.x - 10, y0 + 1, 20);
    if (!has(q.v)) continue;
    const v = num(q.v), g = has(q.g) ? `(${num(q.g)})` : '', vw = v.length * 5.8, x = q.x - (9 + vw + (g ? 3 + g.length * 4.6 : 0)) / 2;
    s += arrow(x + 4, wY - 2.5, q.dir, 8, c.wind) + T(x + 10, wY + 1.5, v, 10.5, c.ink, { b: 1 }) + (g ? T(x + 12 + vw, wY + 1.5, g, 9, c.ink2) : '');
  }
  // Nederbörd: helt = väntat, svagt = kan bli, remsan under = risk
  const pm = Math.max(2, ...idx.map(i => hiOf(D, i)));
  s += `<path d="M0 ${n1(pB + 0.5)}H${W}" stroke="${c.ink}" stroke-opacity=".3"/>`;
  for (const i of idx) {
    const g = Math.min(1.4, w(i) * 0.18), x = X(wd.ms[i]) + g / 2, h1 = hiOf(D, i) / pm * pH, h0 = (D.precip[i] ?? 0) / pm * pH, pr = D.precip_prob[i] ?? 0;
    if (h1 > 0.4) s += R(x, pB - h1, w(i) - g, h1, c.precip, 0.32, 1.2);
    if (h0 > 0.4) s += R(x, pB - h0, w(i) - g, h0, c.precip, 1, 1.2);
    if (pr >= 5) s += R(x, pB + 1.5, w(i) - g, 2.5, c.precip, 0.12 + pr / 100 * 0.88);
  }
  // Temperatur: band för troligt spann, linjen byter färg vid noll
  const ti = idx.filter(i => has(D.temp[i]));
  let lowX = -99, lowY = 0;
  if (ti.length > 1) {
    const lo = min(ti.map(i => p10(D, i))), hi = max(ti.map(i => p90(D, i))), pad = Math.max(0, (5 - (hi - lo)) / 2);
    const Y = v => tB - 4 - (v - lo + pad) / (hi - lo + 2 * pad) * (tB - tT - 18), z0 = Y(0), pt = (i, v) => `${n1(mid(i))} ${n1(Y(v))}`;
    s += `<defs><linearGradient id="lg" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${n1(z0 - 0.5)}" y2="${n1(z0 + 0.5)}"><stop offset="0" stop-color="${c.warm}"/><stop offset="1" stop-color="${c.cold}"/></linearGradient></defs>`;
    s += `<path d="M${ti.map(i => pt(i, p90(D, i))).join('L')}L${[...ti].reverse().map(i => pt(i, p10(D, i))).join('L')}Z" fill="${c.band}" fill-opacity="${c.bandOp}"/>`;
    if (lo < 0 && hi > 0) s += `<path d="M0 ${n1(z0)}H${W}" stroke="${c.ink}" stroke-opacity=".4" stroke-dasharray="2 3"/>`;
    // En lodrät toning syns inte på en helt vågrät linje, därför enfärgad när nollan inte passeras
    const all = ti.map(i => D.temp[i]), stroke = max(all) < 0 ? c.cold : min(all) >= 0 ? c.warm : 'url(#lg)';
    s += `<path d="M${ti.map(i => pt(i, D.temp[i])).join('L')}" fill="none" stroke="${stroke}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>`;
    const kMax = ti.reduce((p, i) => D.temp[i] > D.temp[p] ? i : p), kMin = ti.reduce((p, i) => D.temp[i] < D.temp[p] ? i : p);
    [kMax, kMin].forEach((i, k) => {
      if (k && kMin === kMax) return;
      const v = D.temp[i], x = Math.max(14, Math.min(W - 14, mid(i)));
      s += `<circle cx="${n1(mid(i))}" cy="${n1(Y(v))}" r="2.3" fill="${c.bg}" stroke="${v < 0 ? c.cold : c.warm}" stroke-width="1.5"/>` + T(x, k ? Y(v) + 12.5 : Y(v) - 5.5, deg(v), 11, c.ink, { b: 1, a: 'middle' });
      if (k) { lowX = x; lowY = Y(v) + 13; }
    });
  }
  // Summan: så långt till höger som det går utan att en stapel täcker den
  const sum = idx.reduce((q, i) => q + (D.precip_step[i] ?? 0), 0);
  if (sum >= 0.1) {
    const label = `${mm(sum)} mm/${hours === 24 ? '24 h' : hours === 72 ? '3 d' : '10 d'}`, lw = textW(label, 10, true);
    let bx = W - 8 - lw, best = Infinity;
    for (let x = bx; x >= 8; x -= 5) {
      const t = max(idx.map(i => mid(i) > x - 6 && mid(i) < x + lw + 4 ? hiOf(D, i) / pm * pH : 0));
      if (t < best - 0.5) { best = t; bx = x; }
      if (t < pH - 13) break;
    }
    const clash = Math.abs(bx + lw / 2 - lowX) < lw / 2 + 14 && lowY > pT;
    s += T(bx, pT + (clash ? 15 : 9), label, 10, c.cold, { b: 1 });
  }
  if (dry) s += T(W - 10, pB - 5, 'ingen nederbörd', 10, c.ink3, { a: 'end' });
  if (sel != null && idx.includes(sel)) {
    s += R(X(wd.ms[sel]), y0, Math.max(2, w(sel)), pB - y0, c.pick, 0.18) + `<path d="M${n1(mid(sel))} ${y0}V${n1(pB)}" stroke="${c.pick}" stroke-width="1.4"/>`;
  }
  const nz = 24;
  for (let k = 0; k < nz; k++) {
    const x = (k + 0.5) * W / nz, i = idx.find(j => X(wd.end(j)) > x) ?? idx[idx.length - 1];
    zone(k * W / nz, y0, W / nz, H - y0, { sel: i === sel || i === ctx.i ? null : wd.ms[i] }, `${wday(wd.times[i])} ${WX.hh(wd.times[i])}`);
  }
  return s;
}

function board(ctx, W, H, hours, sel) {
  const { wd, c, loc, zone } = ctx, D = wd.data, step = hours === 24 ? 2 : hours === 72 ? 6 : 24;
  let cols = [];
  if (step === 24) cols = WX.days(wd, loc.lat, loc.lon).slice(0, 10).map(d => d.idx.filter(i => i >= ctx.i));
  else {
    let t = wd.ms[ctx.i];
    if (step === 6) t -= (new Date(t).getHours() % 6) * H1;
    for (let k = 0; k < 12; k++) { const q = steps(wd, t + k * step * H1, t + (k + 1) * step * H1, ctx.i); q.start = new Date(t + k * step * H1); cols.push(q); }
  }
  cols = cols.filter(q => q.length && q.some(i => has(D.temp[i])));
  if (!cols.length) return '';
  const x0 = 22, cw = (W - x0 - 8) / cols.length, y0 = 62, cH = 14, g = 1.2;
  const h = (H - y0 - 32 - cH - 8) / 3 - 1.5, yS = y0 + 12, yT = y0 + 32, yP = yT + h + 1.5, yV = yP + h + 1.5, yM = yV + h + 1.5;
  const l1 = h / 2 - 0.3, l2 = h / 2 + 9.7;   // de två textraderna i en ruta
  let s = T(11, yT + h / 2 + 4, '°C', 11, c.ink2, { a: 'middle', b: 1 }) + drop(11, yP + h / 2 - 5, c.precip) + arrow(11, yV + h / 2, 45, 11, c.wind)
    + `<path d="M6.5 ${n1(yM + 11)}a3 3 0 0 1 .4 -6a4 4 0 0 1 7.6 -.6a3.3 3.3 0 0 1 .8 6.6z" fill="${c.cloudFill}"/>`;
  cols.forEach((q, k) => {
    const x = x0 + k * cw, cx = x + cw / 2, d = q.start && k ? q.start : wd.times[q[0]], h0 = d.getHours(), newDay = step < 24 && k > 0 && h0 < step, on = sel != null && q.includes(sel), m = step === 2 ? q[0] : q[Math.floor(q.length / 2)], u = step === 2 ? [q[0]] : q;
    s += T(cx, y0 + 9, step === 24 ? (k ? wday(d) : 'idag') : k === 0 ? 'nu' : newDay ? wday(d) : WX.hh(d), 10, on ? c.pick : c.ink2, { a: 'middle', b: k === 0 || newDay });
    s += icon(D.symbols[m] || 'unknown', cx - 9, yS, 18);
    // 24 h: värdena vid klockslaget (u) och osäkerhet. Längre: högsta och lägsta temperatur, medelvind.
    // Nederbörden är alltid summan för hela kolumnen.
    const temps = q.map(i => D.temp[i]).filter(has), t = mean(u, wd, D.temp), top = step === 2 ? t : max(temps);
    const sub = step === 2 ? sides(t, D.temp_p10[m], D.temp_p90[m]) : deg(min(temps));
    s += R(x + g / 2, yT, cw - g, h, scale(t), 0.92, 3) + T(cx, yT + (sub ? l1 : h / 2 + 4), deg(top), 12, '#071018', { a: 'middle', b: 1, nh: 1 }) + T(cx, yT + l2, sub, 9.5, '#071018', { a: 'middle', nh: 1 });
    // Nederbörd och risk
    const ps = q.reduce((p, i) => p + (D.precip_step[i] ?? 0), 0), pr = max(q.map(i => D.precip_prob[i]).filter(has));
    const op = ps < 0.05 ? 0 : Math.min(0.95, 0.32 + ps / q.reduce((p, i) => p + wd.step(i), 0) * 0.5), pf = op > 0.6 ? c.onPrecip : c.ink, pn = op > 0.6 ? 1 : 0;
    s += R(x + g / 2, yP, cw - g, h, c.ink, 0.07, 3) + (op ? R(x + g / 2, yP, cw - g, h, c.precip, op, 3) : '')
      + T(cx, yP + (pr == null ? h / 2 + 4 : l1), ps < 0.05 ? '–' : mm(ps), 12, pf, { a: 'middle', b: 1, nh: pn }) + (pr == null ? '' : T(cx, yP + l2, `${Math.round(pr)}%`, 9, pf, { a: 'middle', nh: pn }));
    // Vind och byar
    const v = mean(u, wd, D.wind), gu = max(u.map(i => D.gust[i]).filter(has));
    if (has(v)) {
      const vo = Math.min(0.95, v / 16), vf = vo > 0.5 && c.color !== 'light' ? '#071018' : c.ink, vn = vo > 0.5 ? 1 : 0;
      s += R(x + g / 2, yV, cw - g, h, c.ink, 0.07, 3) + R(x + g / 2, yV, cw - g, h, c.wind, vo, 3) + arrow(cx - 7, yV + l1 - 4, D.wind_direction[m], 8, vf)
        + T(cx, yV + l1, num(v), 12, vf, { b: 1, nh: vn }) + (gu == null ? '' : T(cx, yV + l2, `(${num(gu)})`, 9, vf, { a: 'middle', nh: vn }));
    }
    const cl = D.cloud ? mean(u, wd, D.cloud) : null;
    if (has(cl)) {
      const dark = cl > 55 && c.color !== 'light';
      s += R(x + g / 2, yM, cw - g, cH, c.ink, 0.07, 3) + R(x + g / 2, yM, cw - g, cH, c.cloudFill, cl / 100 * 0.85, 3) + T(cx, yM + 10.5, Math.round(cl), 9, dark ? '#071018' : c.ink, { a: 'middle', nh: cl > 55 ? 1 : 0 });
    }
    if (on) s += `<rect x="${n1(x)}" y="${y0 - 1}" width="${n1(cw)}" height="${n1(yM + cH + 2 - y0)}" rx="4" fill="none" stroke="${c.pick}" stroke-width="1.6"/>`;
    zone(x, y0 - 1, cw, H - y0 + 1, { sel: on || m === ctx.i ? null : wd.ms[m] }, `${wday(d)} ${WX.hh(d)}`);
  });
  return s;
}

// ── Dagar ────────────────────────────────────────────────────────────────────
// En mening om nederbörden och en jämförelse med dagen innan
WX.daySummary = (wd, d, prev, from = 0) => {
  const D = wd.data, q = d.idx.filter(i => i >= from), out = [];
  const wet = q.filter(i => (D.precip[i] ?? 0) >= 0.1 && (D.precip_prob[i] ?? 100) >= 30);
  if (!wet.length) out.push((d.risk ?? 0) >= 30 ? `Troligen uppehåll, risk ${Math.round(d.risk)} %` : 'Uppehåll');
  else {
    const snow = WX.snowEstimate(wd, q[0], q[q.length - 1] + 1), share = wet.reduce((p, i) => p + WX.snowShare(wd, i), 0) / wet.length;
    const kind = share > 0.75 ? 'Snö' : share > 0.2 ? 'Regn och snö' : 'Regn';
    const end = new Date(wd.end(wet[wet.length - 1])), h1 = end.getHours() === 0 ? '24' : WX.hh(end);
    const hrs = wet.reduce((p, i) => p + wd.step(i), 0), span = q.reduce((p, i) => p + wd.step(i), 0);
    out.push(`${kind} ${hrs >= 20 && hrs >= span * 0.85 ? 'hela dagen' : `kl ${WX.hh(wd.times[wet[0]])}–${h1}`}${share > 0.2 && snow.cm >= 1 ? `, ≈ ${Math.round(snow.cm)} cm` : ''}`);
  }
  if (prev && !prev.partial) {
    const df = Math.round((d.hi + d.lo) / 2 - (prev.hi + prev.lo) / 2);
    out.push(Math.abs(df) >= 2 ? `${Math.abs(df)}° ${df > 0 ? 'mildare' : 'kallare'} än dagen innan` : 'Ungefär som dagen innan');
  } else out.push(WX.describe(d.symbol));
  return out;
};
const NAMES = ['Söndag', 'Måndag', 'Tisdag', 'Onsdag', 'Torsdag', 'Fredag', 'Lördag'];

function days(ctx, W, H) {
  const { wd, c, loc, state, nowMs, zone } = ctx, D = wd.data;
  const ds = WX.days(wd, loc.lat, loc.lon).slice(0, 7);
  if (!ds.length) return '';
  const k0 = state.day && nowMs - (state.at || 0) < DAY_MS ? Math.max(0, ds.findIndex(d => d.key === state.day)) : 0;
  const d = ds[k0], d0 = d.date.getTime(), parts = state.mode === 'parts', xs = W - 160, tw = 78;
  let s = placeName(ctx, W - 12 - 2 * tw - 14 - 6, '', false);
  s += pills(ctx, W - 12 - 2 * tw, tw, [{ on: !parts, label: 'Hela dagen', set: { mode: 'day' } }, { on: parts, label: 'Dygnets delar', set: { mode: 'parts' } }]);
  const title = `${k0 === 0 ? 'Idag · ' + wday(d.date) : k0 === 1 ? 'Imorgon · ' + wday(d.date) : NAMES[d.date.getDay()]} ${d.date.getDate()} ${WX.MONTHS[d.date.getMonth()]}`;
  s += T(14, 42, title, 11.5, c.ink2, { b: 1 });
  s += parts ? dayParts(ctx, d, d0, xs, H) : dayWhole(ctx, d, ds[k0 - 1], d0, xs, H, k0 === 0);
  // Veckan till höger
  const x0 = xs + 8, xr = W - 12, rh = (H - 31 - 7) / 7;
  ds.forEach((e, k) => {
    const y = 31 + k * rh, m = y + rh / 2, wet = (e.precip ?? 0) >= 0.1;
    if (k === k0) s += R(x0 - 7, y, xr - x0 + 13, rh - 1, c.ink, 0.17, 7);
    s += T(x0, m + 3.5, k ? wday(e.date) : 'idag', 11, c.ink, { b: 1 }) + icon(e.symbol, x0 + 26, m - 9.5, 18)
      + T(x0 + 71, m + 3.5, `${deg(e.hi)}/${num(e.lo)}`, 11, c.ink, { a: 'middle' }) + T(xr, m + 3.5, wet ? `${mm(e.precip)} mm` : '–', 11, wet ? c.precip : c.ink3, { a: 'end', b: wet });
    zone(x0 - 7, y, W - x0 + 7, rh, { day: k ? e.key : null }, wday(e.date));
  });
  return s;
}

function dayWhole(ctx, d, prev, d0, xs, H, today) {
  const { wd, c } = ctx, D = wd.data, q = d.idx.filter(i => i >= ctx.i), t = deg(d.hi), maxW = xs - 22;
  const rg = range(min(q.map(i => D.temp_p10[i]).filter(has)), max(q.map(i => D.temp_p90[i]).filter(has)));
  let s = icon(d.symbol, 10, 47, 38) + T(52, 74, t, 25, tempCol(d.hi, c), { b: 1 }) + T(52 + textW(t, 25, true) + 3, 74, `/ ${deg(d.lo)}`, 14, c.ink2);
  if (rg) s += T(xs - 10, 62, 'troligen', 9.5, c.ink3, { a: 'end' }) + T(xs - 10, 74, rg, 10.5, c.ink2, { a: 'end' });
  const [wet, cmp] = WX.daySummary(wd, d, prev, ctx.i), sun = d.sun;
  const sol = !sun ? '' : sun.polar === 'night' ? 'Solen går inte upp' : sun.polar === 'day' ? 'Midnattssol' : `Sol ${hhmm(sun.rise)}–${hhmm(sun.set)}`;
  s += T(14, 99, fit(wet, 12.5, maxW, true), 12.5, c.ink, { b: 1 }) + T(14, 114, fit(cmp, 11, maxW), 11, c.ink2)
    + T(14, 129, fit([has(d.gustMax) ? `Byar ${num(d.gustMax)} m/s` : '', sol].filter(Boolean).join(' · '), 11, maxW), 11, c.ink2);
  // Dygnets nederbörd
  const gx = 14, gw = xs - 24, gB = H - 17, gH = Math.min(70, gB - 146), end = new Date(d0).setHours(24);
  if (gH < 14) return s;
  const X = t => gx + Math.min(1, Math.max(0, (t - d0) / (end - d0))) * gw, pm = Math.max(2, ...q.map(i => hiOf(D, i)));
  if (today) s += R(gx, gB - gH, X(wd.ms[ctx.i]) - gx, gH, c.ink, 0.06, 2);
  for (const i of q) {
    const x = X(wd.ms[i]), w = X(wd.end(i)) - x - 1, h1 = hiOf(D, i) / pm * gH, h0 = (D.precip[i] ?? 0) / pm * gH;
    if (h1 > 0.4) s += R(x, gB - h1, w, h1, c.precip, 0.32, 1.2);
    if (h0 > 0.4) s += R(x, gB - h0, w, h0, c.precip, 1, 1.2);
  }
  s += `<path d="M${gx} ${n1(gB + 0.5)}H${n1(gx + gw)}" stroke="${c.ink}" stroke-opacity=".35"/>`;
  [0, 6, 12, 18, 24].forEach(h => { s += T(gx + h / 24 * gw, H - 5, String(h).padStart(2, '0'), 9.5, c.ink3, { a: h === 0 ? 'start' : h === 24 ? 'end' : 'middle' }); });
  if ((d.precip ?? 0) >= 0.1) {
    const label = `${mm(d.precip)} mm${d.risk != null ? ` · ${Math.round(d.risk)} %` : ''}`, lw = textW(label, 10, true);
    let bx = gx, best = Infinity;
    for (let x = gx; x <= gx + gw - lw; x += 4) {
      const v = Math.max(0, ...q.map(i => X(wd.end(i)) > x - 2 && X(wd.ms[i]) < x + lw + 2 ? hiOf(D, i) / pm * gH : 0));
      if (v < best - 0.5) { best = v; bx = x; }
    }
    s += T(bx, Math.max(gB - best - 4, 143), label, 10, c.cold, { b: 1 });
  } else if (!q.some(i => hiOf(D, i) >= 0.05)) {   // helt torrt: visa temperaturen över dagen i stället
    const ti = q.filter(i => has(D.temp[i]));
    if (ti.length < 3) return s + T(gx + gw / 2, gB - 8, 'ingen nederbörd', 10, c.ink3, { a: 'middle' });
    const lo = min(ti.map(i => p10(D, i))), hi = max(ti.map(i => p90(D, i))), pad = Math.max(0, (4 - (hi - lo)) / 2);
    const Y = v => gB - 3 - (v - lo + pad) / (hi - lo + 2 * pad) * (gH - 6), M = i => Math.min(gx + gw, (X(wd.ms[i]) + X(wd.end(i))) / 2), P = (i, v) => `${n1(M(i))} ${n1(Y(v))}`;
    const up = ti.reduce((p, i) => D.temp[i] > D.temp[p] ? i : p), v = D.temp[up];
    s += `<path d="M${ti.map(i => P(i, p90(D, i))).join('L')}L${[...ti].reverse().map(i => P(i, p10(D, i))).join('L')}Z" fill="${c.band}" fill-opacity="${c.bandOp}"/>`
      + `<path d="M${ti.map(i => P(i, D.temp[i])).join('L')}" fill="none" stroke="${d.hi < 0 ? c.cold : c.warm}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`
      + T(Math.max(gx + 10, Math.min(gx + gw - 10, M(up))), Math.max(Y(v) - 5, 143), deg(v), 10, c.ink, { a: 'middle', b: 1 });
  }
  return s;
}

function dayParts(ctx, d, d0, xs, H) {
  const { wd, c } = ctx, D = wd.data, pw = (xs - 16) / 4, py = 49, ph = H - py - 8, gap = Math.max(0, (ph - 142) / 4);
  // Nederbörd före kl 6 hör till natten innan och syns inte i kolumnerna: skriv ut den
  const six = new Date(d0).setHours(6), early = d.idx.filter(i => i >= ctx.i && wd.ms[i] < six && wd.end(i) - six < (wd.end(i) - wd.ms[i]) / 2).reduce((p, i) => p + (D.precip_step[i] ?? 0), 0);
  let s = early >= 0.1 ? T(xs - 8, 42, `00–06: ${mm(early)} mm`, 11, c.precip, { a: 'end', b: 1 }) : T(xs - 8, 42, `${deg(d.hi)} / ${deg(d.lo)}`, 11.5, c.ink, { a: 'end', b: 1 });
  // Natten är den som kommer efter dagen, 00–06 nästa dygn
  [['morgon', 6, 12], ['dag', 12, 18], ['kväll', 18, 24], ['natt', 24, 30]].forEach(([label, h0, h1], k) => {
    const x = 10 + k * pw, cx = x + pw / 2, A = new Date(d0).setHours(h0), B = new Date(d0).setHours(h1);
    // Steg som till minst hälften ligger i delen (längre fram är stegen 6 timmar)
    const q = []; for (let i = ctx.i; i < wd.n && wd.ms[i] < B; i++) { const a = wd.ms[i], e = wd.end(i); if (has(D.temp[i]) && Math.min(e, B) - Math.max(a, A) >= Math.min(e - a, B - A) / 2) q.push(i); }
    s += R(x + 1, py, pw - 2, ph, c.ink, 0.07, 7) + T(cx, py + 13, label, 10.5, c.ink2, { a: 'middle', b: 1 });
    if (!q.length) { s += T(cx, py + ph / 2, B <= ctx.nowMs + H1 ? 'förbi' : '–', 10, c.ink3, { a: 'middle' }); return; }
    const m = q[Math.floor(q.length / 2)], t = mean(q, wd, D.temp), ps = q.reduce((p, i) => p + (D.precip_step[i] ?? 0), 0);
    const pr = max(q.map(i => D.precip_prob[i]).filter(has)), v = mean(q, wd, D.wind), gu = max(q.map(i => D.gust[i]).filter(has));
    const y1 = py + gap, y2 = py + 2 * gap, y3 = py + 3 * gap;
    s += icon(D.symbols[m] || 'unknown', cx - 13, y1 + 16, 26) + T(cx, y1 + 59, deg(t), 15, tempCol(t, c), { a: 'middle', b: 1 })
      + T(cx, y1 + 71, sides(t, min(q.map(i => p10(D, i))), max(q.map(i => p90(D, i)))), 10, c.ink2, { a: 'middle' })
      + T(cx, y2 + 91, ps < 0.05 ? '–' : `${mm(ps)} mm`, 11, ps < 0.05 ? c.ink3 : c.precip, { a: 'middle', b: ps >= 0.05 })
      + (pr == null ? '' : T(cx, y2 + 103, `${Math.round(pr)} %`, 10, c.ink2, { a: 'middle' }));
    if (has(v)) {
      const vs = num(v), vx = cx - vs.length * 3.1;
      s += arrow(vx - 4, y3 + 119.5, D.wind_direction[m], 9, c.wind) + T(vx + 3, y3 + 123.5, vs, 11.5, c.ink, { b: 1 }) + (gu == null ? '' : T(cx, y3 + 136, `(${num(gu)})`, 10, c.ink2, { a: 'middle' }));
    }
  });
  return s;
}

// ── Storlek ──────────────────────────────────────────────────────────────────
// Ritas för 372×192 dp eller mer och skalas till widgeten. Är den för liten för
// att texten ska gå att läsa ritas den enklare varianten i stället.
const fitted = (draw, small) => (ctx, W, H) => {
  const k = Math.min(1.15, W / 372, H / 192);
  if (k < 0.72) return small(ctx, W, H);
  const zone = (x, y, w, h, set, label) => ctx.zone(x * k, y * k, w * k, h * k, set, label);
  return `<g transform="scale(${Math.round(k * 1000) / 1000})">${draw({ ...ctx, zone }, W / k, H / k)}</g>`;
};
KINDS.large = fitted(large, compact);
KINDS.days = fitted(days, KINDS.tomorrow);

})(typeof window !== 'undefined' ? window : globalThis);
