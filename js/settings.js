// ── Inställningar i Android-appen ────────────────────────────────────────────
// Sidan #installningar: följ position, widgetarnas färg och genomskinlighet,
// uppdateringsintervall, källa och notiser. Inställningarna sparas i appens
// Android-del (WidgetBridge), som också frågar om behörigheter.
(function (root) {
'use strict';
const WX = root.WX;
const $ = id => document.getElementById(id);

// Bakgrunder i förhandsvisningen, för att se hur widgeten syns mot olika bakgrundsbilder
const PREVIEW_BG = [
  ['photo', 'linear-gradient(165deg,#2f3c4c 0%,#5d5560 38%,#a8836a 62%,#3f4a33 82%,#2a3324 100%)', 'Mörk bild'],
  ['snow', 'linear-gradient(165deg,#c9d8e8 0%,#eef3f8 45%,#b7c7d6 75%,#8e9fae 100%)', 'Ljus bild'],
  ['black', '#0b0f14', 'Svart'],
];
const WARN = {
  location: 'Appen får inte använda platsen.',
  backgroundLocation: 'Välj "Tillåt hela tiden" under Plats i appens inställningar.',
  notifications: 'Notiser är avstängda för appen.',
};

WX.settingsView = (app, { onFollow } = {}) => {
  const S = app.S;
  let st = null;   // från WidgetBridge.getSettings
  let preview = { color: 'dark', transparency: 50 };
  let bg = WX.store.get('wx.wprevBg', 'photo');

  async function load() {
    try { st = await WX.bridge('getSettings'); } catch { st = null; }
    if (st) preview = { color: st.widgetColor, transparency: st.widgetTransparency };
    paint();
  }
  async function save(partial) {
    if (!st) return;
    Object.assign(st, partial);
    paint();
    try { st = await WX.bridge('setSettings', partial); } catch { /* behåll det visade */ }
    paint();
  }
  async function ask(kind) {
    try { return (await WX.bridge('requestPermission', { kind })).state; } catch { return 'denied'; }
  }
  function warn(kind, on) {
    document.querySelectorAll(`[data-warn="${kind}"]`).forEach(el => {
      el.hidden = !on;
      el.innerHTML = on ? `${WARN[kind]} <button type="button" class="linkbtn" data-open>Öppna appens inställningar</button>` : '';
      el.querySelector('[data-open]')?.addEventListener('click', () => WX.bridge('openAppSettings').catch(() => {}));
    });
  }

  function paintPreview() {
    const box = $('wprev');
    box.style.background = (PREVIEW_BG.find(b => b[0] === bg) || PREVIEW_BG[0])[1];
    if (!S.raw) { box.innerHTML = '<p class="set-note wl" style="color:#fff">Förhandsvisningen syns när prognosen har hämtats.</p>'; return; }
    const sizes = { large: [360, 180], precip: [172, 172], tomorrow: [172, 172], hours: [360, 80] };
    let r;
    try {
      r = WX.renderNativeWidgets({ raw: S.raw, warnings: null, loc: S.loc, mode: S.mode, theme: preview,
        nowMs: Date.now(), fetchedAtMs: S.fetchedAt?.getTime() ?? Date.now(), sizes });
    } catch { box.innerHTML = ''; return; }
    const img = (k, cls = '') => `<img class="${cls}" alt="" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(r[k])}">`;
    box.innerHTML = img('large', 'wl') + img('precip') + img('tomorrow') + img('hours', 'wl');
  }

  function paint() {
    const on = !!st;
    document.querySelectorAll('#view-installningar input, #view-installningar button:not([data-open]), #view-installningar select')
      .forEach(el => { if (!el.closest('#wprevBg')) el.disabled = !on; });
    $('wprevBg').innerHTML = PREVIEW_BG.map(([k, css, label]) =>
      `<button type="button" data-bg="${k}" aria-pressed="${k === bg}" aria-label="${label}" title="${label}" style="background:${css}"></button>`).join('');
    paintPreview();
    $('setSrc').innerHTML = WX.MODES.map(m => `<option value="${m.id}" ${m.id === app.effectiveMode() ? 'selected' : ''} ${app.modeAvailable(m.id) ? '' : 'disabled'}>${m.label}</option>`).join('');
    if (!st) { $('setEngine').hidden = false; $('setEngine').textContent = 'Inställningarna kunde inte läsas från appen.'; return; }
    $('setFollow').checked = st.follow;
    $('setFollowBg').checked = st.follow && st.followBackground;
    $('setFollowBg').disabled = !st.follow;
    $('rowFollowBg').style.opacity = st.follow ? '' : '.55';
    document.querySelectorAll('#setColor button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === preview.color)));
    $('setTransp').value = preview.transparency;
    $('setTranspOut').textContent = `${preview.transparency} %`;
    document.querySelectorAll('#setInterval button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.v === st.interval)));
    document.querySelectorAll('[data-set]').forEach(el => { el.checked = !!st[el.dataset.set]; });
    $('setMorningTime').value = st.morningTime;
    const notes = [];
    if (st.engine === false) notes.push('Widgetarna behöver en nyare Android System WebView. Uppdatera den i Play Butik.');
    if (!st.widgets) notes.push('Inga widgetar på hemskärmen än: håll fingret på hemskärmen, välj Widgetar och sedan Eriks Väder.');
    $('setEngine').hidden = !notes.length;
    $('setEngine').textContent = notes.join(' ');
    const p = st.permissions || {};
    warn('location', st.follow && p.location !== 'granted');
    warn('backgroundLocation', st.follow && st.followBackground && p.backgroundLocation !== 'granted');
    const anyNotice = ['notifyPrecip', 'notifyMorning', 'notifyWarnings', 'statusTemp'].some(k => st[k]);
    warn('notifications', anyNotice && p.notifications !== 'granted');
  }

  // ── Händelser ──
  $('setFollow').addEventListener('change', async e => {
    if (e.target.checked) {
      const state = await ask('location');
      if (state !== 'granted') { e.target.checked = false; warn('location', true); return; }
      await save({ follow: true });
      app.setFollow(true);
    } else {
      await save({ follow: false, followBackground: false });
      app.setFollow(false);
    }
    onFollow?.();
  });
  $('setFollowBg').addEventListener('change', async e => {
    if (e.target.checked) {
      const state = await ask('backgroundLocation');
      await save({ followBackground: true });
      if (state !== 'granted') warn('backgroundLocation', true);
    } else await save({ followBackground: false });
  });
  $('setColor').addEventListener('click', e => {
    const b = e.target.closest('button[data-v]');
    if (!b) return;
    preview.color = b.dataset.v;
    save({ widgetColor: preview.color });
  });
  $('setTransp').addEventListener('input', e => {
    preview.transparency = +e.target.value;
    $('setTranspOut').textContent = `${preview.transparency} %`;
    paintPreview();
  });
  $('setTransp').addEventListener('change', e => save({ widgetTransparency: +e.target.value }));
  $('setInterval').addEventListener('click', e => {
    const b = e.target.closest('button[data-v]');
    if (b) save({ interval: +b.dataset.v });
  });
  $('setSrc').addEventListener('change', e => { app.setMode(e.target.value); paintPreview(); });
  $('setMorningTime').addEventListener('change', e => { if (e.target.value) save({ morningTime: e.target.value }); });
  document.querySelectorAll('[data-set]').forEach(el => el.addEventListener('change', async () => {
    const key = el.dataset.set;
    if (el.checked && st?.permissions?.notifications !== 'granted') {
      const state = await ask('notifications');
      if (st) st.permissions = { ...st.permissions, notifications: state };
      if (state !== 'granted') { el.checked = false; warn('notifications', true); return; }
    }
    save({ [key]: el.checked });
  }));
  $('wprevBg').addEventListener('click', e => {
    const b = e.target.closest('button[data-bg]');
    if (!b) return;
    bg = b.dataset.bg;
    WX.store.set('wx.wprevBg', bg);
    paint();
  });
  // Tillbaka från Androids inställningar: läs behörigheterna igen
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !$('view-installningar').hidden) load();
  });

  return { render: load };
};
})(typeof window !== 'undefined' ? window : globalThis);
