// Android-widgetarna ritas här, som färdiga SVG-bilder. Appens Java-del hämtar
// prognosen, kör den här filen (tillsammans med forecast-sources.js, core.js,
// warnings.js och meteogram.js) i en JavaScript-motor utan webbsida, och gör
// bilderna till widgetar. Samma kod går att köra i en webbläsare för att se
// widgetarna (se tests/native-widgets.test.js).
//
// SVG:n hålls enkel så att Androids SVG-bibliotek klarar den: färgerna står
// i en <style> med vanliga klasser (inga CSS-variabler), inga filter.
(function (global) {
'use strict';
const WX = global.WX;

// ── Färger ───────────────────────────────────────────────────────────────────
// Tre bakgrundsfärger; genomskinligheten (0–100 %) gäller bara bakgrunden,
// text, symboler och grafer är alltid heltäckande.
const PALETTES = {
  dark: { bg: '#0e1620', ink: '#ffffff', ink2: '#e6ecf2', ink3: '#c9d2dc', line: '#ffffff', lineOp: 0.28,
    warm: '#ffb4a6', cold: '#52b8ff', precip: '#3dafff', band: '#3dafff', bandOp: 0.26, night: '#000000', nightOp: 0.16,
    sun: '#ffc83d', moon: '#ffe9a8', cloud: '#eef2f6', cloudDark: '#b9c4d1', rain: '#52b8ff', snow: '#dcecff', bolt: '#ffc83d', fog: '#c6cfd9',
    wind: '#59dba9', pick: '#ffd24a', cloudFill: '#c3cedb', onPrecip: '#071018',
    YELLOW: '#ffd24a', ORANGE: '#ffa64d', RED: '#ff7b80' },
  grey: { bg: '#76828f', ink: '#ffffff', ink2: '#eef1f5', ink3: '#e0e5eb', line: '#96a1ad', lineOp: 1,
    warm: '#ffd3c8', cold: '#8ed6ff', precip: '#7fd0ff', band: '#8ed6ff', bandOp: 0.26, night: '#141c28', nightOp: 0.13,
    sun: '#ffcf3f', moon: '#e6ecf3', cloud: '#e9eef4', cloudDark: '#b9c4d1', rain: '#8ed6ff', snow: '#e3f0ff', bolt: '#ffcf3f', fog: '#c6cfd9',
    wind: '#9ff0cc', pick: '#ffe17a', cloudFill: '#d5dde6', onPrecip: '#071018',
    YELLOW: '#ffd24a', ORANGE: '#ffa64d', RED: '#ff7b80' },
  light: { bg: '#ffffff', ink: '#142235', ink2: '#46566b', ink3: '#68788b', line: '#dde3ea', lineOp: 1,
    warm: '#d0412e', cold: '#0060e6', precip: '#0a7cf5', band: '#0060e6', bandOp: 0.16, night: '#1c304e', nightOp: 0.06,
    sun: '#f0a500', moon: '#95a7bf', cloud: '#a3b2c4', cloudDark: '#6f8198', rain: '#0a7cf5', snow: '#5d98d6', bolt: '#f0b000', fog: '#98a5b4',
    wind: '#12a06c', pick: '#b86200', cloudFill: '#8a9bb0', onPrecip: '#ffffff',
    YELLOW: '#e9b800', ORANGE: '#ec7a00', RED: '#d2232f' },
};

// Gamla sparade teman (före genomskinlighetsreglaget)
const LEGACY = { clear: { color: 'dark', transparency: 60 }, neutral: { color: 'grey', transparency: 0 },
  dark: { color: 'dark', transparency: 0 }, light: { color: 'light', transparency: 0 } };
// theme: { color: 'dark'|'grey'|'light', transparency: 0–100 } (eller ett gammalt namn)
function resolveTheme(theme) {
  const t = typeof theme === 'string' ? LEGACY[theme] || {} : theme || {};
  const color = PALETTES[t.color] ? t.color : 'dark';
  const tr = Math.max(0, Math.min(100, Math.round(+t.transparency >= 0 ? +t.transparency : 50)));
  const bgOp = Math.round((1 - tr / 100) * 100) / 100;
  return { ...PALETTES[color], color, transparency: tr, bgOp,
    // nedre fältet (meteogrammet) en nyans ljusare/mörkare, som i SMHI:s widget
    shade: bgOp > 0 ? (color === 'light' ? 0.045 : 0.07) : 0,
    // nästan genomskinlig: en svag skugga under texten så att den syns mot ljusa bakgrundsbilder
    halo: tr >= 60 ? (color === 'light' ? '#ffffff' : '#000000') : null };
}
WX.resolveWidgetTheme = resolveTheme;

const FONT = 'sans-serif';
function styleBlock(c) {
  const t = (cls, size, weight, fill) => `.${cls}{font-family:${FONT};font-size:${size}px;font-weight:${weight};fill:${fill}}`;
  return `<style>
.p-night{fill:${c.night};fill-opacity:${c.nightOp}}
.p-band{fill:${c.band};fill-opacity:${c.bandOp}}
.p-zero{stroke:${c.line};stroke-opacity:${c.lineOp};stroke-dasharray:2 3}
.p-base,.p-day{stroke:${c.line};stroke-opacity:${c.lineOp}}
.p-temp{fill:none;stroke-width:2.6;stroke-linejoin:round;stroke-linecap:round}
.p-bar,.p-risk{fill:${c.precip}}
.p-bar-hi{fill:${c.precip};fill-opacity:.22}
.p-arrow{fill:${c.ink2}}
${t('p-lab', 9.5, 700, c.ink2)}${t('p-tick', 9, 500, c.ink3)}${t('p-hr', 8.5, 500, c.ink3)}${t('p-wind', 9, 700, c.ink2)}${t('p-mm', 9, 700, c.precip)}
.p-now{fill:${c.ink};font-weight:700}
.wxi-sun{fill:${c.sun}}.wxi-ray{stroke:${c.sun};stroke-width:2.8;stroke-linecap:round;fill:none}
.wxi-moon{fill:${c.moon}}.wxi-cloud{fill:${c.cloud}}.wxi-cloud-dark{fill:${c.cloudDark}}
.wxi-rain{stroke:${c.rain};stroke-width:3;stroke-linecap:round;fill:none}.wxi-snow{fill:${c.snow}}
.wxi-bolt{fill:${c.bolt}}.wxi-fog{stroke:${c.fog};stroke-width:3;stroke-linecap:round;fill:none}
</style>`;
}

// ── Små hjälpare ─────────────────────────────────────────────────────────────
const esc = s => WX.esc(s);
const n1 = v => Math.round(v * 10) / 10;
const hhmm = d => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
// Ungefärlig textbredd (sans-serif); räcker för att korta av och placera
const textW = (s, size, bold) => String(s).length * size * (bold ? 0.57 : 0.52);
function fit(s, size, maxW, bold) {
  s = String(s);
  if (textW(s, size, bold) <= maxW) return s;
  const n = Math.max(1, Math.floor(maxW / (size * (bold ? 0.57 : 0.52))) - 1);
  return s.slice(0, n).trimEnd() + '…';
}
const text = (x, y, s, size, fill, { weight = 400, anchor = 'start', op } = {}) =>
  `<text x="${n1(x)}" y="${n1(y)}" font-family="${FONT}" font-size="${size}" font-weight="${weight}" fill="${fill}"${op != null ? ` fill-opacity="${op}"` : ''}${anchor !== 'start' ? ` text-anchor="${anchor}"` : ''}>${esc(s)}</text>`;
const icon = (sym, x, y, size) => `<g transform="translate(${n1(x)} ${n1(y)})">${WX.icon(sym, size).replace('<svg ', '<svg x="0" y="0" ')}</g>`;
// Skugga: en mörk kopia av varje text, förskjuten en knapp pixel (AndroidSVG har inga filter)
const withHalo = (svg, c) => !c.halo ? svg : svg.replace(/<text\b([^>]*)>([^<]*)<\/text>/g,
  (m, a, t) => a.includes('class="nh"') ? m : `<g transform="translate(0.6 0.9)"><text${a} style="fill:${c.halo};fill-opacity:.5">${t}</text></g>${m}`);
function frame(W, H, c, inner) {
  inner = withHalo(inner, c);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${styleBlock(c)}`
    + `<rect x="0" y="0" width="${W}" height="${H}" rx="${Math.min(24, H / 4)}" fill="${c.bg}" fill-opacity="${c.bgOp}"/>${inner}</svg>`;
}
function warnChip(w, x, y, maxW, c) {
  if (!w || maxW < 30) return '';
  const col = c[w.code] || c.YELLOW, size = 10.5;
  const label = fit(w.title, size, maxW - 22, true);
  const wd = Math.min(maxW, 20 + textW(label, size, true));
  return `<rect x="${n1(x)}" y="${n1(y - 11)}" width="${n1(wd)}" height="15" rx="7.5" fill="${col}" fill-opacity=".24"/>`
    + `<rect x="${n1(x + 6)}" y="${n1(y - 6.5)}" width="6" height="6" rx="1" fill="${col}" transform="rotate(45 ${n1(x + 9)} ${n1(y - 3.5)})"/>`
    + text(x + 16, y, label, size, c.ink, { weight: 700 });
}
const topWarning = warnings => (warnings || []).find(w => w.code !== 'MESSAGE');
const typeName = (wd, i) => {
  const s = WX.snowShare(wd, i);
  return s >= 0.8 ? 'Snö' : s >= 0.2 ? 'Snöblandat regn' : 'Regn';
};

// ── Stor widget (4x2): nu-läge och meteogram ─────────────────────────────────
function large(ctx, W, H) {
  const { wd, loc, warnings, c, fetchedAt } = ctx, D = wd.data, i = ctx.i;
  const pad = 12;
  let s = '';
  // Översta raden: plats, tid, varning
  const y0 = pad + 11;
  const place = fit(loc.name, 13, W * 0.45, true);
  s += text(pad, y0, place, 13, c.ink, { weight: 700 });
  let x = pad + textW(place, 13, true) + 6;
  if (fetchedAt) { s += text(x, y0, hhmm(fetchedAt), 12, c.ink3); x += textW('00:00', 12) + 8; }
  s += warnChip(topWarning(warnings), x, y0, W - pad - x, c);
  // Nu: symbol, temperatur, spann, beskrivning
  const big = Math.max(30, Math.min(50, Math.round(H * 0.24)));
  const yTop = y0 + 7;
  s += icon(D.symbols[i], pad - 2, yTop, big);
  const tv = D.temp[i], tStr = WX.fmtTemp(tv), tSize = Math.round(big * 0.92);
  const tx = pad + big + 4;
  s += text(tx, yTop + big * 0.5 + tSize * 0.36, tStr, tSize, tv < 0 ? c.cold : tv >= 20 ? c.warm : c.ink, { weight: 700 });
  let dx = tx + textW(tStr, tSize, true) + 8;
  const p10 = D.temp_p10[i], p90 = D.temp_p90[i];
  if (p10 != null && p90 != null && p90 - p10 >= 0.5) {
    s += `<line x1="${n1(dx)}" x2="${n1(dx)}" y1="${n1(yTop + 3)}" y2="${n1(yTop + big - 3)}" stroke="${c.band}" stroke-opacity="${c.bandOp * 2}" stroke-width="1.5"/>`
      + text(dx + 4, yTop + 11, WX.fmt(p90), 10, c.ink3) + text(dx + 4, yTop + big - 4, WX.fmt(p10), 10, c.ink3);
    dx += 26;
  }
  const today = WX.days(wd, loc.lat, loc.lon)[0];
  const lines = [
    [WX.describe(D.symbols[i]), 13, c.ink, 700],
    [`Känns ${WX.fmtTemp(D.feels_like[i])} · ${WX.windDir(D.wind_direction[i])} ${WX.fmt(D.wind[i])} (${WX.fmt(D.gust[i])}) m/s`, 11, c.ink2, 400],
  ];
  if (today) {
    const snow = WX.snowEstimate(wd, today.first, today.last);
    const extra = snow.cm >= 1 ? ` · ≈ ${Math.round(snow.cm)} cm snö`
      : (today.precip ?? 0) >= 0.1 ? ` · ${WX.fmt(today.precip, today.precip < 10 ? 1 : 0)} mm` : '';
    lines.push([`Idag ${WX.fmtTemp(today.hi)} / ${WX.fmtTemp(today.lo)}${extra}${today.risk != null && !extra ? ` · ${today.risk} %` : ''}`, 11, c.ink2, 400]);
  }
  const dW = W - pad - dx;
  if (dW > 60) {
    const ly = yTop + big / 2 - (lines.length - 1) * 7.5 + 4;
    lines.forEach(([t, size, fill, weight], k) => { s += text(dx, ly + k * 15, fit(t, size, dW, weight > 400), size, fill, { weight }); });
  }
  // Meteogram
  const gTop = yTop + big + 6, gH = H - gTop - 6;
  if (gH >= 40) {
    if (c.shade) {
      const y = n1(gTop - 4), r = Math.min(24, H / 4);
      s += `<path d="M0 ${y}H${W}V${n1(H - r)}A${n1(r)} ${n1(r)} 0 0 1 ${n1(W - r)} ${H}H${n1(r)}A${n1(r)} ${n1(r)} 0 0 1 0 ${n1(H - r)}Z" fill="${c.ink}" fill-opacity="${c.shade}"/>`;
    }
    const g = WX.meteogramSvg(wd, i, W >= 480 ? 36 : 24, { W: W - 2 * pad, Hh: gH, loc, warnings, col: { bg: c.bg, warm: c.warm, cold: c.cold, YELLOW: c.YELLOW, ORANGE: c.ORANGE, RED: c.RED } });
    s += `<svg x="${pad}" y="${n1(gTop)}" width="${W - 2 * pad}" height="${n1(gH)}" viewBox="0 0 ${W - 2 * pad} ${n1(gH)}">${g}</svg>`;
  }
  return s;
}

// ── Nederbörd (2x2): när det börjar eller slutar, och hur mycket ─────────────
WX.precipOutlook = (wd, i, horizonH = 48) => {
  const D = wd.data, wet = k => (D.precip[k] ?? 0) >= 0.1;
  const end = wd.ms[i] + horizonH * WX.H;
  if (wet(i)) {
    // Uppehåll: första steget utan nederbörd som följs av ännu ett torrt
    let k = i + 1;
    while (k < wd.n && wd.ms[k] < end && !(!wet(k) && (k + 1 >= wd.n || !wet(k + 1)))) k++;
    const until = k < wd.n && wd.ms[k] < end ? k : null;
    const est = WX.snowEstimate(wd, i, until ?? Math.min(wd.n, i + 24));
    return { now: true, kind: typeName(wd, i), at: until, mm: est.totalMm, cm: est.cm };
  }
  let k = i + 1;
  while (k < wd.n && wd.ms[k] < end && !(wet(k) && (D.precip_prob[k] ?? 100) >= 30)) k++;
  if (k >= wd.n || wd.ms[k] >= end) return { now: false, at: null };
  let e = k; while (e < wd.n && wet(e)) e++;
  const est = WX.snowEstimate(wd, k, e);
  return { now: false, kind: typeName(wd, k), at: k, until: e < wd.n ? e : null, mm: est.totalMm, cm: est.cm, prob: D.precip_prob[k] };
};
const when = (wd, k, nowMs) => {
  const d = wd.times[k], today = WX.dateKey(new Date(nowMs)) === WX.dateKey(d);
  const tomorrow = WX.dateKey(new Date(nowMs + 864e5)) === WX.dateKey(d);
  return `${today ? '' : tomorrow ? 'imorgon ' : WX.WEEKDAYS[d.getDay()] + ' '}${hhmm(d)}`;
};
function precip(ctx, W, H) {
  const { wd, c } = ctx, D = wd.data, i = ctx.i, pad = 14;
  const o = WX.precipOutlook(wd, i);
  let head, sub;
  const amount = o.cm >= 1 ? `≈ ${Math.round(o.cm)} cm snö` : o.mm >= 0.1 ? `≈ ${WX.fmt(o.mm, o.mm < 10 ? 1 : 0)} mm` : '';
  if (o.now) { head = o.at != null ? `Uppehåll ${when(wd, o.at, ctx.nowMs)}` : `${o.kind} hela dygnet`; sub = amount && o.at != null ? `${amount} innan dess` : amount; }
  else if (o.at != null) { head = `${o.kind} ${when(wd, o.at, ctx.nowMs)}`; sub = [amount, o.prob != null ? `risk ${o.prob} %` : ''].filter(Boolean).join(', '); }
  else { head = 'Uppehåll'; sub = 'Ingen nederbörd väntas de närmaste två dygnen'; }
  let s = text(pad, pad + 10, 'Nederbörd', 11, c.ink3);
  // Rubriken på en eller två rader
  const size = W < 150 ? 15 : 17, maxW = W - 2 * pad;
  const words = head.split(' '), rows = [''];
  for (const w of words) { const t = rows[rows.length - 1] ? `${rows[rows.length - 1]} ${w}` : w; if (textW(t, size, true) > maxW && rows[rows.length - 1]) rows.push(w); else rows[rows.length - 1] = t; }
  rows.slice(0, 2).forEach((r, k) => { s += text(pad, pad + 32 + k * (size + 3), r, size, c.ink, { weight: 700 }); });
  let y = pad + 32 + (Math.min(2, rows.length) - 1) * (size + 3) + 17;
  if (sub) {
    const sw = sub.split(' '), srows = [''];
    for (const w of sw) { const t = srows[srows.length - 1] ? `${srows[srows.length - 1]} ${w}` : w; if (textW(t, 11.5) > maxW && srows[srows.length - 1]) srows.push(w); else srows[srows.length - 1] = t; }
    srows.slice(0, 2).forEach((r, k) => { s += text(pad, y + k * 14, r, 11.5, c.ink2); });
    y += Math.min(2, srows.length) * 14;
  }
  // Staplar: närmaste dygnet
  const bTop = y + 8, bH = Math.min(56, H - pad - 12 - bTop);
  if (bH >= 14) {
    const hrs = 24, a = wd.ms[i], bw = (W - 2 * pad) / hrs, base = H - pad - 12;
    let maxR = 0.5;
    for (let k = i; k < wd.n && wd.ms[k] < a + hrs * WX.H; k++) maxR = Math.max(maxR, D.precip_p90[k] ?? 0, D.precip[k] ?? 0);
    for (let k = i; k < wd.n && wd.ms[k] < a + hrs * WX.H; k++) {
      const x = pad + (wd.ms[k] - a) / WX.H * bw, w = Math.max(1, bw * Math.min(wd.step(k), hrs - (wd.ms[k] - a) / WX.H) - 1);
      const r = D.precip[k] ?? 0, hi = D.precip_p90[k] ?? 0;
      if (hi > 0.02) s += `<rect x="${n1(x + 0.5)}" y="${n1(base - hi / maxR * bH)}" width="${n1(w)}" height="${n1(hi / maxR * bH)}" fill="${c.precip}" fill-opacity=".25"/>`;
      if (r > 0.02) s += `<rect x="${n1(x + 0.5)}" y="${n1(base - r / maxR * bH)}" width="${n1(w)}" height="${n1(r / maxR * bH)}" fill="${c.precip}"/>`;
    }
    s += `<line x1="${pad}" x2="${W - pad}" y1="${n1(base + 0.5)}" y2="${n1(base + 0.5)}" stroke="${c.line}" stroke-opacity="${c.lineOp}"/>`;
    s += text(pad, H - pad, 'nu', 9, c.ink, { weight: 700 }) + text(pad + bw * 12, H - pad, WX.hh(new Date(a + 12 * WX.H)), 9, c.ink3, { anchor: 'middle' })
      + text(W - pad, H - pad, WX.hh(new Date(a + 24 * WX.H)), 9, c.ink3, { anchor: 'end' });
  }
  return s;
}

// ── Imorgon (2x2) ────────────────────────────────────────────────────────────
function tomorrow(ctx, W, H) {
  const { wd, loc, c } = ctx, pad = 14;
  const days = WX.days(wd, loc.lat, loc.lon);
  const tk = WX.dateKey(new Date(ctx.nowMs + 864e5));
  const d = days.find(x => x.key === tk);
  let s = text(pad, pad + 10, `Imorgon${d ? ' · ' + WX.WEEKDAYS[d.date.getDay()] : ''}`, 11, c.ink3);
  if (!d) return s + text(pad, pad + 34, 'Ingen prognos', 13, c.ink2);
  const isz = W < 150 ? 32 : 38;
  s += icon(d.symbol, pad - 3, pad + 16, isz);
  s += text(pad + isz + 4, pad + 16 + isz * 0.68, WX.fmtTemp(d.hi), 24, d.hi < 0 ? c.cold : d.hi >= 20 ? c.warm : c.ink, { weight: 700 });
  s += text(pad + isz + 8 + textW(WX.fmtTemp(d.hi), 24, true), pad + 16 + isz * 0.68, `/ ${WX.fmtTemp(d.lo)}`, 14, c.ink3);
  const maxW = W - 2 * pad;
  let y = pad + 16 + isz + 16;
  s += text(pad, y, fit(WX.describe(d.symbol), 12.5, maxW, true), 12.5, c.ink, { weight: 700 });
  y += 15;
  const snow = WX.snowEstimate(wd, d.first, d.last);
  const p = snow.cm >= 1 ? `≈ ${Math.round(snow.cm)} cm snö` : (d.precip ?? 0) >= 0.1 ? `${WX.fmt(d.precip, d.precip < 10 ? 1 : 0)} mm` : 'Uppehåll';
  const risk = d.risk != null && p !== 'Uppehåll' && d.risk < 90 ? `, risk ${d.risk} %` : '';
  s += text(pad, y, fit(p + risk, 11.5, maxW), 11.5, c.ink2);
  const bottom = [];
  if (d.gustMax != null && d.gustMax >= 10) bottom.push(`Byar ${WX.fmt(d.gustMax)} m/s`);
  if (d.sun && (d.sun.rise || d.sun.polar)) bottom.push(d.sun.polar === 'night' ? 'Solen går inte upp' : d.sun.polar === 'day' ? 'Midnattssol' : `Sol ${hhmm(d.sun.rise)}–${hhmm(d.sun.set)}`);
  bottom.slice(-Math.max(0, Math.floor((H - pad - y - 4) / 14))).forEach((t, k, arr) => {
    s += text(pad, H - pad - (arr.length - 1 - k) * 14, fit(t, 11, maxW), 11, c.ink3);
  });
  return s;
}

// ── Kommande timmar (4x1) ────────────────────────────────────────────────────
function hours(ctx, W, H) {
  const { wd, c } = ctx, D = wd.data, pad = 10;
  const cols = Math.max(4, Math.min(8, Math.floor((W - 2 * pad) / 48)));
  const cw = (W - 2 * pad) / cols;
  const isz = Math.max(18, Math.min(26, H * 0.3));
  let s = '';
  const tY = Math.max(pad + 9, H / 2 - isz / 2 - 5), iY = tY + 3, vY = iY + isz + 13;
  for (let k = 0; k < cols; k++) {
    const i = ctx.i + k;
    if (i >= wd.n) break;
    const cx = pad + cw * (k + 0.5);
    s += text(cx, tY, k === 0 ? 'nu' : WX.hh(wd.times[i]), 10.5, k === 0 ? c.ink : c.ink3, { anchor: 'middle', weight: k === 0 ? 700 : 400 });
    s += icon(D.symbols[i], cx - isz / 2, iY, isz);
    const tv = D.temp[i];
    s += text(cx, vY, WX.fmtTemp(tv), 12.5, c.ink, { anchor: 'middle', weight: 700 });
    const mm = D.precip[i] ?? 0;
    if (mm >= 0.1 && vY + 12 <= H - 3) s += text(cx, vY + 12, WX.fmt(mm, mm < 10 ? 1 : 0), 9.5, c.precip, { anchor: 'middle', weight: 700 });
  }
  return s;
}

const KINDS = { large, precip, tomorrow, hours };
// js/native-widgets-large.js lägger till graf-/sifferwidgeten och dagwidgeten
// SOFT: widgetar som får en mjuk skugga i WidgetRenderer.java i stället för den här filens
const SOFT = new Set();
WX.widgetKit = { KINDS, SOFT, text, icon, fit, textW, n1, hhmm, topWarning, typeName, compact: large };

// input: { raw: {met, smhi}, warnings: SMHI:s varnings-JSON eller null,
//   loc: {name, lat, lon}, mode, theme: {color, transparency}, nowMs, fetchedAtMs,
//   themes: { large: {color, transparency}, … } (egna färger per sorts widget, annars theme),
//   sizes: { large: [b, h], precip: [b, h], … } i dp,
//   states: { 'large:12': {view, range, sel, …} } (det man har tryckt fram i widgeten),
//   places: [{name, lat, lon}] (favoriter), others: { nyckel: {raw, fetchedAtMs} } (deras prognoser) }
// Ger { large: '<svg…>', … } för de storlekar som efterfrågas. zones fylls med
// tryckytor i dp: { 'large:12': [{x, y, w, h, set: {ändring av states}, label}] }.
WX.placeKey = p => `${(+p.lat).toFixed(4)},${(+p.lon).toFixed(4)}`;
WX.renderNativeWidgets = (input, zones = {}) => {
  const nowMs = input.nowMs ?? Date.now();
  const main = input.loc, out = {}, made = {};
  const places = [main, ...(input.places || []).filter(p => p && isFinite(p.lat) && isFinite(p.lon) && !(main && WX.distanceKm(main.lat, main.lon, p.lat, p.lon) < 1.5))];
  const context = (loc, raw, fetchedAtMs) => {
    if (!raw || !(raw.met || raw.smhi)) return null;
    let wd = null;
    try { wd = WX.build(raw, input.mode || 'met', nowMs); }
    catch { try { wd = WX.build(raw, 'met', nowMs); } catch { wd = null; } }   // okänt läge eller trasig data
    if (!wd) return null;
    let warnings = [];
    if (input.warnings) { try { warnings = WX.parseWarnings(input.warnings, loc.lat, loc.lon, { nowMs }); } catch { warnings = []; } }
    return { wd, i: WX.nowIndex(wd, nowMs), loc, warnings, nowMs, fetchedAt: fetchedAtMs ? new Date(fetchedAtMs) : null };
  };
  // Nycklar "large" eller "large:12" (en per widget på hemskärmen)
  for (const [key, [W, H]] of Object.entries(input.sizes || {})) {
    const kind = key.split(':')[0];
    if (!KINDS[kind] || !(W > 0 && H > 0)) continue;
    const c = resolveTheme(input.themes?.[kind] ?? input.theme);
    if (SOFT.has(kind)) {
      if (c.halo && c.color !== 'light') c.precip = '#8fdcff';   // ljusare blå syns bättre utan bakgrund
      c.halo = null;
    }
    const state = input.states?.[key] || {}, list = zones[key] = [];
    // Vald plats: 0 är appens plats. En borttagen favorit ger appens plats.
    const pk = state.place?.key, pi = pk ? Math.max(0, places.findIndex((p, k) => k && WX.placeKey(p) === pk)) : 0;
    const loc = places[pi], id = pi ? pk : '';
    if (!(id in made)) made[id] = pi ? context(loc, input.others?.[id]?.raw, input.others?.[id]?.fetchedAtMs) : context(loc, input.raw, input.fetchedAtMs);
    const ctx = made[id], next = places.length > 1 ? places[(pi + 1) % places.length] : null;
    const nextPlace = next && { place: next === main ? null : { key: WX.placeKey(next), name: next.name, lat: +next.lat, lon: +next.lon } };
    let inner;
    if (ctx) inner = KINDS[kind]({ ...ctx, c, state, nextPlace, zone: (x, y, w, h, set, label) => list.push({ x: n1(x), y: n1(y), w: n1(w), h: n1(h), set, label }) }, W, H);
    else {
      inner = text(14, H / 2 - 4, fit(loc?.name || 'Eriks Väder', 13, W - 28, true), 13, c.ink, { weight: 700 })
        + text(14, H / 2 + 13, pi ? 'Hämtar prognos …' : 'Ingen prognos just nu', 11.5, c.ink2);
      if (nextPlace && pi) list.push({ x: 0, y: 0, w: W, h: H, set: nextPlace, label: 'Nästa plats' });
    }
    out[key] = frame(W, H, c, inner);
  }
  return out;
};
WX.WIDGET_COLORS = Object.keys(PALETTES);

})(typeof window !== 'undefined' ? window : globalThis);
