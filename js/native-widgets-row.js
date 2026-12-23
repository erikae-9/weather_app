// Två genomskinliga Android-widgetar på en rad (4×1) som följer dygnet:
//   sentence – "Kort sagt": temperaturen nu och resten i ord
//   next     – "Härnäst": nu och det som kommer, i tre eller fyra fält
// 05–17 visas bara idag, från 17 kvällen och imorgon, efter midnatt natten och idag.
// Texten får en mjuk skugga i WidgetRenderer.java (därför ingen skugga här).
(function (global) {
'use strict';
const WX = global.WX, H1 = WX.H;
const { KINDS, SOFT, text, icon, textW, n1 } = WX.widgetKit;

const has = v => v != null && isFinite(v);
const deg = v => WX.fmtTemp(v), num = v => WX.fmt(v), mm = v => WX.fmt(v, v >= 9.95 ? 0 : 1);
const T = (x, y, s, size, fill, o = {}) => text(x, y, s, size, fill, { weight: o.b ? 700 : 500, anchor: o.a || 'start' });
const shrink = (s, size, maxW, bold) => Math.round(Math.min(size, size * maxW / textW(s, size, bold)) * 10) / 10;
const cap = s => s[0].toUpperCase() + s.slice(1);

// Det som båda widgetarna behöver: perioder av dygnet och deras väder
function day(ctx) {
  const { wd, nowMs } = ctx, D = wd.data, now = new Date(nowMs), h = now.getHours();
  const at = (d, x) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + d, x).getTime();
  const part = (label, a, b, full) => {
    const q = [];
    // Steg som till minst hälften ligger i perioden (längre fram är stegen 6 timmar)
    for (let i = ctx.i; i < wd.n && wd.ms[i] < b; i++) {
      const s = wd.ms[i], e = wd.end(i);
      if (has(D.temp[i]) && (Math.min(e, b) - Math.max(s, a) >= Math.min(e - s, b - a) / 2 || (i === ctx.i && e > a))) q.push(i);
    }
    if (!q.length) return null;
    const t = q.map(i => D.temp[i]), hours = q.reduce((p, i) => p + wd.step(i), 0);
    const wet = q.filter(i => (D.precip[i] ?? 0) >= 0.1 && (D.precip_prob[i] ?? 100) >= 30);
    const p = { label, q, full, wet, hi: Math.max(...t), lo: Math.min(...t), mean: q.reduce((s, i) => s + D.temp[i] * wd.step(i), 0) / hours, symbol: D.symbols[q[Math.floor(q.length / 2)]] };
    p.temp = full ? `${deg(p.hi)}/${num(p.lo)}` : deg(p.mean);
    const g = q.map(i => D.gust[i]).filter(has), r = q.map(i => D.precip_prob[i]).filter(has);
    p.gust = g.length ? Math.max(...g) : null;
    p.risk = r.length ? Math.max(...r) : 0;
    p.wind = q.reduce((s, i) => s + (D.wind[i] ?? 0) * wd.step(i), 0) / hours;
    if (wet.length) {
      const share = wet.reduce((s, i) => s + WX.snowShare(wd, i), 0) / wet.length, cm = WX.snowEstimate(wd, wet[0], wet[wet.length - 1] + 1).cm;
      p.kind = share > 0.75 ? 'Snö' : share > 0.2 ? 'Snöblandat' : 'Regn';
      p.amount = share > 0.2 && cm >= 1 ? `≈ ${Math.round(cm)} cm` : `${mm(wet.reduce((s, i) => s + (D.precip_step[i] ?? 0), 0))} mm`;
    } else {
      // Himlen den större delen av tiden: "Mulet", "Halvklart" …
      const n = {};
      for (const i of q) if (WX.parseSymbol(D.symbols[i]).cover != null && !WX.parseSymbol(D.symbols[i]).type) { const s = WX.describe(D.symbols[i]); n[s] = (n[s] || 0) + wd.step(i); }
      p.sky = Object.keys(n).sort((a, b) => n[b] - n[a])[0] || 'Uppehåll';
    }
    return p;
  };
  return { D, h, at, part, phase: h < 5 ? 'night' : h < 17 ? 'day' : 'evening' };
}
// Kvällen/natten och dagen efter
function tonight({ h, at, part, phase }, nowMs) {
  if (phase === 'night') return [part('Inatt', nowMs, at(0, 6)), part('Idag', at(0, 6), at(1, 0), true)];
  return h >= 22 ? [part('Inatt', nowMs, at(1, 6)), part('Imorgon', at(1, 6), at(2, 0), true)]
    : [part('Ikväll', nowMs, at(1, 0)), part('Imorgon', at(1, 0), at(2, 0), true)];
}

// ── Kort sagt ────────────────────────────────────────────────────────────────
function lines(ctx) {
  const d = day(ctx), { D, h, at, part } = d, { wd, i, nowMs } = ctx;
  if (d.phase !== 'day') return tonight(d, nowMs).filter(Boolean).map(p => `${p.label} ${p.temp}, ${p.wet.length ? `${p.kind.toLowerCase()} ${p.amount}` : p.sky.toLowerCase()}`);
  const p = part('', nowMs, at(1, 0));
  if (!p) return [];
  const { q, wet } = p, last = q[q.length - 1];
  let a;
  if (wet.length) {
    const from = WX.hh(wd.times[wet[0]]), to = WX.hh(new Date(wd.end(wet[wet.length - 1]))), first = wet[0] === q[0], end = wet[wet.length - 1] === last;
    a = `${p.kind} ${first && end ? 'resten av dagen' : first ? `till ${to}` : end ? `från ${from}` : `${from}–${to}`}, ${p.amount}`;
  } else a = p.sky === 'Uppehåll' ? `Uppehåll ${h < 10 ? 'hela' : 'resten av'} dagen` : `${p.sky} ${h < 10 ? 'hela' : 'resten av'} dagen`;
  const top = q.reduce((m, k) => D.temp[k] > D.temp[m] ? k : m), eve = part('', at(0, 18), at(1, 0)), b = [];
  if (!wet.length && p.risk >= 30) b.push(`risk för nederbörd ${Math.round(p.risk)} %`);
  else if (top > i + 1 && D.temp[top] - D.temp[i] >= 0.8) b.push(`varmast ${deg(D.temp[top])} kl ${WX.hh(wd.times[top])}`);
  else if (p.gust >= 14) b.push(`byar ${num(p.gust)} m/s`);
  else if (has(D.feels_like[i])) b.push(`känns ${deg(D.feels_like[i])}`);
  if (eve) b.push(`ikväll ${eve.temp}`);
  return [a, cap(b.join(' · '))];
}
function sentence(ctx, W) {
  const { wd, i, c } = ctx, t = deg(wd.data.temp[i]), x = 60 + textW(t, 33, true) + 11, room = W - 8 - x;
  const L = lines(ctx), big = new Date(ctx.nowMs).getHours(), even = big < 5 || big >= 17;   // kväll: båda raderna är lika viktiga
  let s = icon(wd.data.symbols[i], 10, 24, 44) + T(60, 57, t, 33, c.ink, { b: 1 });
  if (L[0]) s += T(x, L[1] ? 42 : 52, L[0], shrink(L[0], even ? 14.5 : 16, room, true), c.ink, { b: 1 });
  if (L[1]) s += T(x, 62, L[1], shrink(L[1], even ? 14.5 : 13, room, even), c.ink, { b: even });
  return s;
}

// ── Härnäst ──────────────────────────────────────────────────────────────────
function fields(ctx) {
  const d = day(ctx), { h, at, part } = d, { nowMs } = ctx;
  if (d.phase !== 'day') return tonight(d, nowMs).filter(Boolean);
  // Delar av dagen som har minst två timmar kvar
  const f = [['Förmiddag', 6, 12], ['Eftermiddag', 12, 18], ['Ikväll', 18, 24]].filter(([, a, b]) => b - Math.max(h, a) >= 2)
    .map(([l, a, b]) => part(l, Math.max(nowMs, at(0, a)), at(0, b))).filter(Boolean);
  if (f.length < 2) { const n = part('Inatt', at(1, 0), at(1, 6)); if (n) f.push(n); }
  return f;
}
function next(ctx, W) {
  const { wd, i, c, loc } = ctx, D = wd.data, f = fields(ctx), n = f.length + 1, cw = W / n, size = n > 3 ? 18 : 19, iz = n > 3 ? 28 : 32;
  const col = (k, label, symbol, t, sub, wet) => {
    const cx = (k + 0.5) * cw, w = iz + 4 + textW(t, size, true), x = Math.max(k * cw + 1, cx - w / 2 - 1);
    return (k ? `<path d="M${n1(k * cw)} 16V74" stroke="${c.ink}" stroke-opacity=".45"/>` : '')
      + T(cx, 20, label, 12, c.ink, { a: 'middle' }) + icon(symbol || 'unknown', x, 44 - iz / 2, iz) + T(x + iz + 4, 50, t, size, c.ink, { b: 1 })
      + T(cx, 74, sub, shrink(sub, 12.5, cw - 8, wet), wet ? c.precip : c.ink, { a: 'middle', b: wet });
  };
  const days = WX.days(wd, loc.lat, loc.lon);
  return col(0, 'Nu', D.symbols[i], deg(D.temp[i]), has(D.feels_like[i]) ? `känns ${deg(D.feels_like[i])}` : '', false)
    + f.map((p, k) => {
      const wet = p.wet.length > 0, symbol = p.full ? days.find(d => d.idx.includes(p.q[0]))?.symbol || p.symbol : p.symbol;
      const sub = wet ? `${p.kind} ${p.amount}` : p.risk >= 30 ? `risk ${Math.round(p.risk)} %` : p.gust >= 12 ? `byar ${num(p.gust)} m/s` : `vind ${num(p.wind)} m/s`;
      return col(k + 1, p.label, symbol, p.temp, sub, wet);
    }).join('');
}

// Ritas 92 dp höga, mitt i widgeten, och skalas till dess storlek
const fitted = draw => (ctx, W, H) => {
  const k = Math.max(0.4, Math.min(1.25, W / 350, H / 74));
  return `<g transform="translate(0 ${n1((H - 92 * k) / 2)}) scale(${Math.round(k * 1000) / 1000})">${draw(ctx, W / k)}</g>`;
};
KINDS.sentence = fitted(sentence);
KINDS.next = fitted(next);
SOFT.add('sentence').add('next');

})(typeof window !== 'undefined' ? window : globalThis);
