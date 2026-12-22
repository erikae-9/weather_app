// ── WX.createApp: tillstånd och beteende som utkasten delar ──────────────────
// Plats, prognoskälla, vald period, favoriter, senaste platser, sökning och
// position. Utkasten ritar själva; appen anropar deras callbacks.

(function (root) {
'use strict';
const WX = root.WX, H = WX.H;

WX.createApp = ({ prefix, onData, onPeriod, onLoading, onError, onWarnings }) => {
  const S = {
    loc: WX.store.get(`${prefix}.loc`, WX.PRESETS[0]),
    mode: WX.store.get(`${prefix}.mode`, 'met'),
    favs: WX.store.get(`${prefix}.favs`, WX.PRESETS.slice()),
    recent: WX.store.get(`${prefix}.recent`, []),
    raw: null, live: true, wd: null, days: [], night: [],
    warnings: [], warningsOk: null,   // SMHI-varningar för platsen; warningsOk: null = ej hämtat än
    period: null,          // { start, end } index, end exklusivt
    sel: new Set(),        // valda dygn (dateKey)
    periodKind: 'days',    // 'days' | 'all' | 'custom' | 'pan'
    fetchedAt: null,
  };
  const app = { S };

  const sameLoc = (a, b) => a && b && Math.abs(a.lat - b.lat) < 1e-4 && Math.abs(a.lon - b.lon) < 1e-4;

  // Engångsflytt (nov 2026): Sjungande dalen var tidigare förvald plats och
  // favorit. Sparad som senaste plats → nya förvalet (Skråmträsk); som
  // favorit → Skellefteå.
  const OLD_DEFAULT = { lat: 64.762528, lon: 20.923429 };
  const SKELLEFTEA = WX.PRESETS.find(p => p.name === 'Skellefteå');
  if (sameLoc(S.loc, OLD_DEFAULT)) { S.loc = WX.PRESETS[0]; WX.store.set(`${prefix}.loc`, S.loc); }
  if (S.favs.some(f => sameLoc(f, OLD_DEFAULT))) {
    S.favs = S.favs.map(f => sameLoc(f, OLD_DEFAULT) ? SKELLEFTEA : f)
      .filter((f, i, a) => a.findIndex(g => sameLoc(g, f)) === i);
    WX.store.set(`${prefix}.favs`, S.favs);
  }
  S.recent = S.recent.filter(r => !sameLoc(r, OLD_DEFAULT));

  function rebuild() {
    S.wd = WX.build(S.raw, S.mode);
    S.days = WX.days(S.wd, S.loc.lat, S.loc.lon);
    S.night = WX.nightIntervals(S.wd.ms[0] - 24 * H, S.wd.end(S.wd.n - 1) + 24 * H, S.loc.lat, S.loc.lon);
  }

  // I Android-appen: widgetar och notiser visar samma plats och källa som
  // appen. Med "Följ min position" bara positionen, inte platser du söker fram.
  app.follow = false;
  const syncWidgets = (here = null) => {   // here: ny position medan en annan plats visas i appen
    if (!WX.native || WX.wantsDemo()) return;
    const args = { mode: S.mode, places: S.favs.map(f => ({ name: f.name, lat: f.lat, lon: f.lon })) };
    const p = here || (!app.follow || S.loc.position ? S.loc : null);
    if (p) Object.assign(args, { name: p.name, lat: p.lat, lon: p.lon, position: !!p.position });
    WX.bridge('configure', args).catch(() => {});
  };
  app.syncWidgets = syncWidgets;

  app.load = async (loc) => {
    S.loc = { name: loc.name, detail: loc.detail || '', lat: +loc.lat, lon: +loc.lon, ...(loc.position ? { position: true } : {}) };
    WX.store.set(`${prefix}.loc`, S.loc);
    syncWidgets();
    if (!S.loc.position) S.recent = [S.loc, ...S.recent.filter(r => !sameLoc(r, S.loc))].slice(0, 6);
    WX.store.set(`${prefix}.recent`, S.recent);
    onLoading?.(true);
    const token = ++loadSeq;
    // Varningar hämtas parallellt och får aldrig fördröja eller stoppa prognosen
    S.warnings = []; S.warningsOk = null;
    const warnP = WX.fetchWarnings
      ? WX.fetchWarnings(S.loc.lat, S.loc.lon, { demo: WX.wantsDemo(), all: WX.wantsAllWarnings() })
        .catch(e => { console.warn('SMHI-varningar kunde inte hämtas:', e); return null; })
      : null;
    warnP?.then(r => {
      if (token !== loadSeq) return;            // en annan plats har valts under tiden
      S.warnings = r ? r.list : []; S.warningsOk = !!r;
      onWarnings?.();
    });
    try {
      const r = await WX.fetchForecast(S.loc.lat, S.loc.lon, { demo: WX.wantsDemo() });
      if (token !== loadSeq) return;
      S.raw = r.raw; S.live = r.live; S.fetchedAt = new Date();
      rebuild();
      app.setDefaultPeriod(true);
      onData?.();
    } catch (e) {
      onError?.(`Kunde inte hämta prognosen: ${e.message}`);
    } finally { onLoading?.(false); }
  };

  let loadSeq = 0;

  app.reloadIfStale = () => {
    if (S.fetchedAt && Date.now() - S.fetchedAt > 30 * 60e3) app.load(S.loc);
  };

  app.setMode = (mode) => {
    S.mode = mode;
    WX.store.set(`${prefix}.mode`, mode);
    syncWidgets();
    if (!S.raw) return;
    // Tidsaxeln kan skilja mellan källorna: behåll perioden som tider
    const keep = S.period ? [S.wd.ms[S.period.start], S.wd.end(S.period.end - 1)] : null;
    rebuild();
    if (keep) S.period = clampPeriod(WX.indexRange(S.wd, keep[0], keep[1]));
    onData?.();
  };
  app.effectiveMode = () => S.raw ? WX.effectiveMode(S.raw, S.mode) : S.mode;
  app.modeAvailable = (m) => !S.raw || ((m === 'met' || S.raw.smhi) && (m === 'smhi' || S.raw.met));

  // ── PERIOD ──
  function clampPeriod(p) {
    const n = S.wd.n;
    let start = Math.max(0, Math.min(p.start, n - 1));
    let end = Math.max(start + 1, Math.min(p.end, n));
    return { start, end };
  }
  function syncSelFromPeriod() {
    S.sel = new Set();
    for (let i = S.period.start; i < S.period.end; i++) S.sel.add(WX.dateKey(S.wd.times[i]));
  }
  app.setDefaultPeriod = (silent) => {
    const keys = S.days.slice(0, 2).map(d => d.key);
    S._userPicked = false;
    app.setDays(keys, silent);
  };
  app.setDays = (keys, silent) => {
    if (!keys.length) return app.setDefaultPeriod(silent);
    const sorted = keys.slice().sort();
    const a = WX.keyToDate(sorted[0]).getTime();
    const b2 = WX.keyToDate(sorted[sorted.length - 1]);
    const b = new Date(b2.getFullYear(), b2.getMonth(), b2.getDate() + 1).getTime();
    S.period = clampPeriod(WX.indexRange(S.wd, a, b));
    S.periodKind = 'days';
    syncSelFromPeriod();
    if (!silent) onPeriod?.('days');
  };
  app.toggleDay = (key) => {
    // Första klicket efter standardvalet väljer bara den dagen
    if (S.periodKind !== 'days' || S.sel.size > 1 && !S._userPicked) {
      S._userPicked = true;
      return app.setDays([key]);
    }
    const sel = new Set(S.sel);
    if (sel.has(key) && sel.size > 1) sel.delete(key); else sel.add(key);
    S._userPicked = true;
    app.setDays([...sel]);
  };
  app.setAll = () => {
    S.period = { start: 0, end: S.wd.n };
    S.periodKind = 'all';
    syncSelFromPeriod();
    onPeriod?.('all');
  };
  app.setRange = (a, b, kind = 'custom') => {
    const p = WX.indexRange(S.wd, a, b);
    if (p.end <= p.start) { onError?.('Det finns ingen prognos i det valda tidsintervallet.'); return false; }
    S.period = clampPeriod(p);
    S.periodKind = kind;
    syncSelFromPeriod();
    onPeriod?.(kind);
    return true;
  };
  app.periodRange = () => S.period ? [S.wd.ms[S.period.start], S.wd.end(S.period.end - 1)] : null;
  app.extent = () => [S.wd.ms[0], S.wd.end(S.wd.n - 1)];
  app.stats = () => WX.periodStats(S.wd, S.period.start, S.period.end);
  app.periodLabel = () => {
    const [a, b] = app.periodRange();
    const A = new Date(a), B = new Date(b - 1);
    const d = x => `${WX.WEEKDAYS[x.getDay()]} ${x.getDate()} ${WX.MONTHS[x.getMonth()]}`;
    if (WX.dateKey(A) === WX.dateKey(B)) return `${d(A)} ${WX.hh(A)}–${WX.hh(new Date(b))}`;
    return `${d(A)} ${WX.hh(A)}:00 – ${d(new Date(b))} ${WX.hh(new Date(b))}:00`;
  };

  // ── FAVORITER ──
  app.isFav = (loc = S.loc) => S.favs.some(f => sameLoc(f, loc));
  app.toggleFav = (loc = S.loc) => {
    S.favs = app.isFav(loc) ? S.favs.filter(f => !sameLoc(f, loc)) : [...S.favs, { name: loc.name, detail: loc.detail, lat: loc.lat, lon: loc.lon }];
    WX.store.set(`${prefix}.favs`, S.favs);
    syncWidgets();
    return app.isFav(loc);
  };
  app.sameLoc = sameLoc;

  // ── POSITION ──
  // quiet: inga felmeddelanden (automatiskt när appen öppnas med "Följ min position")
  let lastGeo = 0;
  // En plats man själv väljer ligger kvar: positionen som kommer senare, eller
  // när man är tillbaka i appen, flyttar då bara widgetarna. Efter en längre
  // paus, eller med positionsknappen, följer appen positionen igen.
  let picked = false, pickSeq = 0, hiddenAt = 0;
  app.choose = loc => { picked = true; pickSeq++; return app.load(loc); };
  const near = (a, b) => a && b && WX.distanceKm(a.lat, a.lon, b.lat, b.lon) < 1.5;
  app.geolocate = ({ quiet = false } = {}) => new Promise(resolve => {
    if (!navigator.geolocation) { if (!quiet) onError?.('Din webbläsare kan inte dela position. Sök efter platsen i stället.'); return resolve(false); }
    const seq = pickSeq;
    const keep = () => pickSeq !== seq || (quiet && picked);   // en annan plats har valts
    navigator.geolocation.getCurrentPosition(
      async pos => {
        lastGeo = Date.now();
        const lat = pos.coords.latitude, lon = pos.coords.longitude;
        // Samma ställe som nyss: behåll namn och prognos
        if (S.loc.position && !keep() && near(S.loc, { lat, lon })) { syncWidgets(); app.reloadIfStale(); return resolve(true); }
        const place = await Promise.race([WX.reverseGeocode(lat, lon), new Promise(r => setTimeout(() => r(null), 3500))]);
        const here = { name: place?.name || 'Min position', detail: place?.detail || `${lat.toFixed(3)}, ${lon.toFixed(3)}`, lat, lon, position: true };
        if (keep()) { if (app.follow) syncWidgets(here); app.reloadIfStale(); return resolve(false); }
        picked = false;
        app.load(here);
        resolve(true);
      },
      err => {
        if (quiet) app.reloadIfStale();
        if (!quiet) onError?.(err.code === 1 ? (WX.native ? 'Appen får inte använda platsen. Tillåt det under Inställningar, eller sök efter platsen.' : 'Positionen är blockerad. Tillåt platsåtkomst i webbläsaren, eller sök efter platsen.') : `Kunde inte hämta positionen (${err.message}).`);
        resolve(false);
      },
      { timeout: 10000, maximumAge: 300000 });
  });

  // Start: senaste platsen direkt, och med "Följ min position" positionen när den kommer
  app.start = async () => {
    // Inställningen läses före första laddningen, annars byter widgetarna plats till den senast sökta
    if (WX.native && !WX.wantsDemo()) {
      try { WX.nativeSettings = await WX.bridge('getSettings'); } catch { WX.nativeSettings = null; }
      app.follow = !!WX.nativeSettings?.follow;
    }
    app.load(S.loc);
    if (app.follow) app.geolocate({ quiet: true });
  };
  app.setFollow = on => {
    app.follow = on;
    if (on) return app.geolocate();
    syncWidgets();
  };

  // ── SÖKRUTA MED FÖRSLAG ──
  // input: <input>, pop: behållare för listan. Tom ruta visar favoriter och
  // senaste. Pil upp/ned + Enter fungerar. Koordinater ("64.7, 20.9") går också.
  app.bindSearch = (input, pop, { onPick } = {}) => {
    let items = [], active = -1, timer = null, seq = 0;
    const pick = (loc) => { close(); input.value = ''; input.blur(); onPick?.(loc); app.choose(loc); };
    const close = () => { pop.hidden = true; input.setAttribute('aria-expanded', 'false'); active = -1; };
    const row = (loc, k, tag) => `<li role="option" id="${pop.id}-o${k}" class="sp-item" data-k="${k}" aria-selected="${k === active}">
        <span class="sp-name">${WX.esc(loc.name)}</span><span class="sp-detail">${WX.esc(loc.detail || `${loc.lat.toFixed(3)}, ${loc.lon.toFixed(3)}`)}</span>${tag ? `<span class="sp-tag">${tag}</span>` : ''}</li>`;
    const render = (groups, note) => {
      items = groups.flatMap(g => g.items);
      let k = 0, html = '';
      for (const g of groups) {
        if (!g.items.length) continue;
        html += `<li class="sp-head" role="presentation">${g.title}</li>` + g.items.map(l => row(l, k++, g.tag)).join('');
      }
      if (note) html += `<li class="sp-note" role="presentation">${note}</li>`;
      pop.innerHTML = html || '<li class="sp-note" role="presentation">Inga träffar. Prova en större ort eller ange koordinater, t.ex. 64.76, 20.92.</li>';
      pop.hidden = false;
      input.setAttribute('aria-expanded', 'true');
    };
    const showDefault = () => render([
      { title: 'Mina platser', items: S.favs },
      { title: 'Senast visade', items: S.recent.filter(r => !app.isFav(r)).slice(0, 4) },
    ]);
    const query = async () => {
      const q = input.value.trim();
      if (q.length < 2) return showDefault();
      const my = ++seq;
      pop.hidden = false;
      const res = await WX.geocode(q);
      if (my !== seq) return;
      render([{ title: 'Sökträffar', items: res.results }],
        res.offline ? 'Sökningen är inte nåbar härifrån. Visar platser från en inbyggd lista.' : '');
    };
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', pop.id);
    input.setAttribute('aria-expanded', 'false');
    pop.setAttribute('role', 'listbox');
    input.addEventListener('focus', () => { if (!input.value.trim()) showDefault(); else query(); });
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(query, 280); });
    input.addEventListener('keydown', e => {
      if (e.key === 'Escape') { close(); input.blur(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (pop.hidden || !items.length) return;
        active = (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        pop.querySelectorAll('.sp-item').forEach(li => li.setAttribute('aria-selected', String(+li.dataset.k === active)));
        input.setAttribute('aria-activedescendant', `${pop.id}-o${active}`);
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        clearTimeout(timer);
        if (items.length && !pop.hidden) pick(items[Math.max(0, active)]);
        else query().then(() => { if (items.length) pick(items[0]); });
      }
    });
    pop.addEventListener('pointerdown', e => {
      const li = e.target.closest('.sp-item');
      if (!li) return;
      e.preventDefault();
      pick(items[+li.dataset.k]);
    });
    document.addEventListener('pointerdown', e => {
      if (!pop.hidden && !pop.contains(e.target) && e.target !== input) close();
    });
  };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') { hiddenAt = Date.now(); return; }
    if (hiddenAt && Date.now() - hiddenAt > 30 * 60e3) picked = false;
    if (app.follow && (Date.now() - lastGeo > 10 * 60e3 || (!picked && !S.loc.position))) app.geolocate({ quiet: true });
    else app.reloadIfStale();
  });
  return app;
};

// Tema: sparat val, annars systemets. Sätter data-theme på <html>.
// I Android-appen: ljusa eller mörka ikoner i statusfältet efter sidans tema.
WX.native = !!globalThis.Capacitor?.isNativePlatform?.();
// Anrop till Android-delen (android/…/widget/WidgetBridge.java)
WX.bridge = (method, args = {}) => {
  const p = WX.native && globalThis.Capacitor.nativePromise?.('WidgetBridge', method, args);
  return p || Promise.reject(new Error('Inte i appen'));
};
if (WX.native && typeof document !== 'undefined') document.documentElement.classList.add('native');
WX.theme = {
  init(key) {
    const saved = WX.store.get(key, null);
    if (saved) document.documentElement.dataset.theme = saved;
    WX.theme.syncBars();
  },
  syncBars() {
    if (!WX.native) return;
    const t = document.documentElement.dataset.theme;
    globalThis.Capacitor.nativePromise?.('SystemBars', 'setStyle', { style: t === 'dark' ? 'DARK' : t === 'light' ? 'LIGHT' : 'DEFAULT' })
      .catch(() => {});
  },
  current() {
    const t = document.documentElement.dataset.theme;
    if (t) return t;
    return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  },
  toggle(key) {
    const next = WX.theme.current() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    WX.store.set(key, next);
    WX.theme.syncBars();
    return next;
  },
};

// Enkel hash-router: #oversikt, #timmar … (inga snedstreck)
WX.router = (views, onChange) => {
  const cur = () => { const h = location.hash.replace(/^#\/?/, ''); return views.includes(h) ? h : views[0]; };
  const apply = () => onChange(cur());
  window.addEventListener('hashchange', apply);
  return { current: cur, go: v => { if (cur() === v) apply(); else location.hash = v; }, apply };
};

})(typeof window !== 'undefined' ? window : globalThis);
