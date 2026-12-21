// Texterna till Android-appens notiser. Körs, som js/native-widgets.js, i
// appens JavaScript-motor utan webbsida; Java-delen visar notiserna.
// Testas i tests/native-notices.test.js.
(function (global) {
'use strict';
const WX = global.WX;

const hhmm = d => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const dayName = (d, nowMs) => {
  const k = WX.dateKey(d);
  if (k === WX.dateKey(new Date(nowMs))) return 'idag';
  if (k === WX.dateKey(new Date(nowMs + 864e5))) return 'imorgon';
  return `${WX.WEEKDAYS[d.getDay()]} ${d.getDate()} ${WX.MONTHS[d.getMonth()]}`;
};
// "idag 06:00–18:00", "imorgon 06:00 – fre 13 nov 00:00", "från idag 06:00"
function span(w, nowMs) {
  if (!w.start && !w.end) return '';
  if (!w.end) return `från ${dayName(w.start, nowMs)} ${hhmm(w.start)}`;
  if (!w.start) return `till ${dayName(w.end, nowMs)} ${hhmm(w.end)}`;
  const endT = w.end.getHours() === 0 && w.end.getMinutes() === 0 ? '24:00' : hhmm(w.end);
  return WX.dateKey(w.start) === WX.dateKey(new Date(w.end.getTime() - 1))
    ? `${dayName(w.start, nowMs)} ${hhmm(w.start)}–${endT}`
    : `${dayName(w.start, nowMs)} ${hhmm(w.start)} – ${dayName(w.end, nowMs)} ${hhmm(w.end)}`;
}
const mm = v => WX.fmt(v, v < 10 ? 1 : 0);

// Temperaturen i statusfältet (en tyst notis som alltid ligger kvar)
function statusTemp(wd, i, loc, today) {
  const D = wd.data, t = D.temp[i];
  const parts = [`Känns ${WX.fmtTemp(D.feels_like[i])}`, `${WX.windDir(D.wind_direction[i])} ${WX.fmt(D.wind[i])} (${WX.fmt(D.gust[i])}) m/s`];
  if (today) parts.push(`Idag ${WX.fmtTemp(today.hi)} / ${WX.fmtTemp(today.lo)}`);
  return {
    temp: Math.round(t),
    title: `${WX.fmtTemp(t)} · ${WX.describe(D.symbols[i])}`,
    text: `${loc.name} · ${parts.join(' · ')}`,
  };
}

// Morgonprognosen: dagens väder i en mening eller två
function morning(wd, i, loc, today, warnings, nowMs) {
  if (!today) return null;
  const D = wd.data;
  const title = `Idag ${WX.fmtTemp(today.hi)} / ${WX.fmtTemp(today.lo)}, ${WX.describe(today.symbol).toLowerCase()}`;
  const lines = [];
  const o = WX.precipOutlook(wd, i, Math.max(1, (wd.ms[today.last - 1] + wd.step(today.last - 1) * WX.H - wd.ms[i]) / WX.H));
  const est = WX.snowEstimate(wd, today.first, today.last);
  const amount = est.cm >= 1 ? `≈ ${Math.round(est.cm)} cm snö` : (today.precip ?? 0) >= 0.1 ? `${mm(today.precip)} mm` : '';
  if (o.now) lines.push(`${o.kind} nu${o.at != null ? `, uppehåll ${hhmm(wd.times[o.at])}` : ''}${amount ? ` (${amount} under dagen)` : ''}.`);
  else if (o.at != null) lines.push(`${o.kind} från ${hhmm(wd.times[o.at])}${amount ? `, ${amount}` : ''}${o.prob != null && o.prob < 90 ? ` (risk ${o.prob} %)` : ''}.`);
  else lines.push('Uppehåll hela dagen.');
  if (today.gustMax != null && today.gustMax >= 10) lines.push(`Byar upp till ${WX.fmt(today.gustMax)} m/s.`);
  const feels = Math.min(...today.idx.map(k => D.feels_like[k]).filter(v => v != null));
  if (Number.isFinite(feels) && feels <= today.lo - 4) lines.push(`Känns som ner mot ${WX.fmtTemp(feels)}.`);
  if (today.sun) {
    if (today.sun.polar === 'night') lines.push('Solen går inte upp.');
    else if (today.sun.polar !== 'day' && today.sun.rise) lines.push(`Sol ${hhmm(today.sun.rise)}–${hhmm(today.sun.set)}.`);
  }
  const w = (warnings || []).find(x => x.code !== 'MESSAGE' && WX.warningForDay([x], new Date(nowMs)));
  if (w) lines.unshift(`${w.level}: ${w.title}.`);
  return { title: `${loc.name}: ${title}`, text: lines.join(' ') };
}

// Varningar för platsen och favoriterna. Nyckeln ändras om nivån höjs, så
// att en uppgradering ger en ny notis.
function warningNotices(json, places, nowMs) {
  const byId = new Map();
  for (const p of places) {
    if (!(Number.isFinite(+p.lat) && Number.isFinite(+p.lon))) continue;
    let list = [];
    try { list = WX.parseWarnings(json, +p.lat, +p.lon, { nowMs }); } catch { list = []; }
    for (const w of list) {
      if (w.code === 'MESSAGE') continue;
      const e = byId.get(w.id) || { w, places: [] };
      if (!e.places.includes(p.name)) e.places.push(p.name);
      byId.set(w.id, e);
    }
  }
  return [...byId.values()].sort((a, b) => b.w.rank - a.w.rank).map(({ w, places: names }) => ({
    key: `${w.id}:${w.code}`,
    code: w.code,
    title: `${w.level}: ${w.title}`,
    text: [names.join(', '), span(w, nowMs), w.area].filter(Boolean).join(' · '),
    detail: w.texts.map(t => (t.title ? `${t.title}: ` : '') + t.text).join('\n'),
  }));
}

// input: som WX.renderNativeWidgets, plus places: [{name, lat, lon}] (favoriter)
// Ger { temp, morning, warnings } eller null om prognos saknas.
WX.nativeNotices = input => {
  const nowMs = input.nowMs ?? Date.now(), loc = input.loc;
  const out = { temp: null, morning: null, warnings: [] };
  const places = [loc, ...(input.places || [])]
    .filter((p, k, a) => p && a.findIndex(q => q && Math.abs(q.lat - p.lat) < 1e-3 && Math.abs(q.lon - p.lon) < 1e-3) === k);
  if (input.warnings) out.warnings = warningNotices(input.warnings, places, nowMs);
  if (!input.raw || !(input.raw.met || input.raw.smhi)) return out;
  let wd;
  try { wd = WX.build(input.raw, input.mode || 'met', nowMs); } catch { try { wd = WX.build(input.raw, 'met', nowMs); } catch { return out; } }
  const i = WX.nowIndex(wd, nowMs);
  const today = WX.days(wd, loc.lat, loc.lon).find(d => d.key === WX.dateKey(new Date(nowMs)));
  let hereWarnings = [];
  if (input.warnings) { try { hereWarnings = WX.parseWarnings(input.warnings, loc.lat, loc.lon, { nowMs }); } catch { hereWarnings = []; } }
  out.temp = statusTemp(wd, i, loc, today);
  out.morning = morning(wd, i, loc, today, hereWarnings, nowMs);
  return out;
};
})(typeof window !== 'undefined' ? window : globalThis);
