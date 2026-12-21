// Zentrale – Nutzung & Limits aller Apps (GitHub + Firebase + Gemini). Läuft komplett im Browser, keine Server.
'use strict';
const OWNER = 'DerXVSC';
const PROJECT = 'freshpentry';
const FS = 'https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/';
const SCOPES = 'https://www.googleapis.com/auth/datastore';
const PAGES = 'https://derxvsc.github.io/';
// Gratis-Limits (Stand Dez. 2026). Firebase Spark: https://firebase.google.com/pricing
const L = { reads: 50000, writes: 20000, deletes: 20000, storage: 1024 ** 3, appcheck: 10000, pagesSize: 1024 ** 3, actionsPrivate: 2000 };
// Bekannte Apps (Name, Startadresse). Neue Apps werden automatisch aus GitHub erkannt.
const KNOWN = {
  teilen: { name: 'Teilo', url: PAGES + 'teilen/', icon: PAGES + 'teilen/icon-192.png' },
  freshpentry: { name: 'FreshPantry', url: PAGES + 'FreshPentry/neu/', icon: PAGES + 'FreshPentry/neu/icon-192.png' },
  'derxvsc.github.io': { name: 'Startseite & Zentrale', url: PAGES + 'zentrale/', icon: PAGES + 'zentrale/icon-192.png' }
};

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = new Intl.NumberFormat('de-DE');
const fmt = (n) => (n == null || isNaN(n) ? '–' : nf.format(Math.round(n)));
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
function bytes(b) {
  if (b == null) return '–';
  const u = ['B', 'KB', 'MB', 'GB']; let i = 0;
  while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
  return (b >= 100 || i === 0 ? Math.round(b) : b.toFixed(1).replace('.', ',')) + ' ' + u[i];
}
function ago(iso) {
  if (!iso) return '–';
  const m = (Date.now() - new Date(iso)) / 60000;
  if (m < 60) return 'vor ' + Math.max(1, Math.round(m)) + ' Min.';
  if (m < 1440) return 'vor ' + Math.round(m / 60) + ' Std.';
  const d = Math.round(m / 1440); return d === 1 ? 'gestern' : 'vor ' + d + ' Tagen';
}

// ---------- Einstellungen (nur auf diesem Gerät) ----------
const CFG_KEY = 'zentrale:cfg';
const DEFAULT_CLIENT = '534184294126-dc25b6p2421vfo7vod17pkbklo54o8d3.apps.googleusercontent.com'; // öffentlich, kein Geheimnis
const cfg = Object.assign({ ghToken: '', clientId: DEFAULT_CLIENT, aiLimit: 500, theme: 'dark' }, JSON.parse(localStorage.getItem(CFG_KEY) || '{}'));
const saveCfg = () => localStorage.setItem(CFG_KEY, JSON.stringify(cfg));
const applyTheme = () => { document.documentElement.classList.toggle('lt', cfg.theme === 'light'); document.querySelector('meta[name=theme-color]').content = cfg.theme === 'light' ? '#ffffff' : '#16181d'; };
applyTheme();

// ---------- Google-Anmeldung (nur Lesen: Monitoring + Datenbank) ----------
let tok = JSON.parse(localStorage.getItem('zentrale:tok') || 'null');
const hasTok = () => tok && tok.exp > Date.now();
function loadGsi() {
  if (window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
  return new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client';
    s.onload = res; s.onerror = () => rej(new Error('Google-Anmeldung konnte nicht geladen werden'));
    document.head.appendChild(s);
  });
}
async function googleLogin() {
  if (!cfg.clientId) { openSheet(); return; }
  await loadGsi();
  await new Promise((res, rej) => {
    const tc = google.accounts.oauth2.initTokenClient({
      client_id: cfg.clientId, scope: SCOPES,
      callback: (r) => {
        if (r.error) return rej(new Error(r.error_description || r.error));
        tok = { t: r.access_token, exp: Date.now() + (Number(r.expires_in || 3600) - 60) * 1000 };
        localStorage.setItem('zentrale:tok', JSON.stringify(tok)); res();
      },
      error_callback: (e) => rej(new Error(e && e.message ? e.message : 'Anmeldung abgebrochen'))
    });
    tc.requestAccessToken({ prompt: '' });
  });
}
async function gapi(url, body) {
  const r = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: Object.assign({ Authorization: 'Bearer ' + tok.t }, body ? { 'Content-Type': 'application/json' } : {}),
    body: body ? JSON.stringify(body) : undefined
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401) { tok = null; localStorage.removeItem('zentrale:tok'); }
    const msg = (j.error && j.error.message) || ('HTTP ' + r.status);
    throw new Error(msg);
  }
  return j;
}

// Tageskontingente bei Google laufen nach Mitternacht Pazifikzeit ab
function ptMidnight() {
  const now = new Date();
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(now).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  const offset = asUtc - Math.floor(now.getTime() / 1000) * 1000;
  return new Date(Date.UTC(+p.year, p.month - 1, +p.day) - offset);
}
const ptDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
const hm = (d) => pad(d.getHours()) + ':' + pad(d.getMinutes());
const resetAt = () => hm(new Date(ptMidnight().getTime() + 86400000));
const resetText = () => { const r = new Date(ptMidnight().getTime() + 86400000); return 'setzt sich um ' + pad(r.getHours()) + ':' + pad(r.getMinutes()) + ' Uhr zurück'; };

// Im Gratis-Tarif (Spark) liefert Google Lese-/Schreibzahlen nur in der Konsole, die Monitoring-API verlangt ein Rechnungskonto.
// Deshalb schätzt die Zentrale den Speicher selbst: Anzahl Einträge × Durchschnittsgröße einiger Stichproben.
const SUBS = { teilen: ['bills', 'payments', 'people'], households: ['items', 'products'] }; // bekannte Unter-Sammlungen
const docBytes = (d) => d.name.split('/documents/')[1].length + 32 + JSON.stringify(d.fields || {}).length;
async function countCol(id, all) {
  const r = await gapi(FS + 'documents:runAggregationQuery', { structuredAggregationQuery: { structuredQuery: { from: [{ collectionId: id, allDescendants: !!all }] }, aggregations: [{ alias: 'n', count: {} }] } });
  return +r[0].result.aggregateFields.n.integerValue;
}
async function sampleCol(id, all) {
  const r = await gapi(FS + 'documents:runQuery', { structuredQuery: { from: [{ collectionId: id, allDescendants: !!all }], limit: 10 } });
  return r.filter((x) => x.document).map((x) => x.document);
}
async function loadFirebase() {
  const out = { err: [], cols: [] };
  try {
    const top = ((await gapi(FS + 'documents:listCollectionIds', { pageSize: 100 })).collectionIds || []);
    const subs = new Set();
    const rows = await Promise.all(top.map(async (c) => {
      const [n, sample] = await Promise.all([countCol(c), sampleCol(c)]);
      (SUBS[c] || []).forEach((x) => subs.add(x));
      if (sample[0]) try { ((await gapi(FS + 'documents/' + sample[0].name.split('/documents/')[1] + ':listCollectionIds', { pageSize: 50 })).collectionIds || []).forEach((x) => subs.add(x)); } catch (e) {}
      return { c, n, sub: false, avg: sample.length ? sample.reduce((a, d) => a + docBytes(d), 0) / sample.length : 0 };
    }));
    const subRows = await Promise.all([...subs].filter((c) => !top.includes(c)).map(async (c) => {
      const [n, sample] = await Promise.all([countCol(c, true), sampleCol(c, true)]);
      return { c, n, sub: true, avg: sample.length ? sample.reduce((a, d) => a + docBytes(d), 0) / sample.length : 0 };
    }));
    out.cols = rows.concat(subRows).map((r) => Object.assign(r, { bytes: r.n * r.avg }));
    // + Indexeinträge (grob 30 %)
    out.storage = Math.round(out.cols.reduce((a, r) => a + r.bytes, 0) * 1.3);
  } catch (e) { out.err.push('Speicher: ' + e.message); }
  return out;
}

async function loadDb() {
  const out = { apps: {}, cols: [], err: [] };
  // Zähler der Apps
  try {
    const j = await gapi(FS + 'documents/zentrale?pageSize=100');
    const since = dayKey(new Date(Date.now() - 31 * 86400000));
    await Promise.all((j.documents || []).map(async (d) => {
      const id = d.name.split('/').pop();
      const f = d.fields || {};
      const a = out.apps[id] = { opens: +((f.opens || {}).integerValue || 0), devices: +((f.devices || {}).integerValue || 0), ai: +((f.ai || {}).integerValue || 0), days: {} };
      const t = await gapi(FS + 'documents/zentrale/' + id + '/tage?pageSize=300');
      (t.documents || []).forEach((x) => {
        const k = x.name.split('/').pop(); if (k < since) return;
        const g = x.fields || {}; const v = (n) => +((g[n] || {}).integerValue || 0);
        a.days[k] = { opens: v('opens'), users: v('users'), newUsers: v('newUsers'), ai: v('ai') };
      });
    }));
  } catch (e) { out.err.push('Zähler: ' + e.message); }
  return out;
}

// ---------- GitHub ----------
let ghRate = null;
async function gh(path) {
  const h = { Accept: 'application/vnd.github+json' };
  if (cfg.ghToken) h.Authorization = 'Bearer ' + cfg.ghToken;
  const r = await fetch('https://api.github.com' + path, { headers: h });
  if (r.headers.get('x-ratelimit-limit')) ghRate = { left: +r.headers.get('x-ratelimit-remaining'), lim: +r.headers.get('x-ratelimit-limit'), reset: +r.headers.get('x-ratelimit-reset') * 1000 };
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.message || 'HTTP ' + r.status); }
  return r.json();
}
async function loadGithub() {
  const cacheKey = 'zentrale:ghcache';
  const c = JSON.parse(localStorage.getItem(cacheKey) || 'null');
  if (c && c.tokenSet === !!cfg.ghToken && Date.now() - c.at < 5 * 60000 && !loadGithub.force) { ghRate = c.rate; return c.data; }
  const out = { repos: [], err: [] };
  const m0 = new Date(); m0.setDate(1);
  const monthStr = m0.getFullYear() + '-' + pad(m0.getMonth() + 1) + '-01';
  try {
    const list = await gh(cfg.ghToken ? '/user/repos?per_page=100&affiliation=owner&sort=pushed' : '/users/' + OWNER + '/repos?per_page=100&sort=pushed');
    out.repos = await Promise.all(list.filter((r) => !r.fork && !r.archived).map(async (r) => {
      const o = { name: r.name, full: r.full_name, url: r.html_url, priv: r.private, pages: r.has_pages, size: r.size * 1024, pushed: r.pushed_at };
      try {
        const rel = await gh('/repos/' + r.full_name + '/releases?per_page=30');
        o.apk = 0; o.hasApk = false;
        rel.forEach((x) => x.assets.forEach((a) => { if (/\.apk$/i.test(a.name)) { o.apk += a.download_count; o.hasApk = true; } }));
      } catch (e) { /* keine Releases */ }
      try {
        const runs = await gh('/repos/' + r.full_name + '/actions/runs?per_page=1&created=%3E%3D' + monthStr);
        o.runsMonth = runs.total_count;
        const last = (await gh('/repos/' + r.full_name + '/actions/runs?per_page=1')).workflow_runs[0];
        if (last) o.lastRun = { status: last.status, ok: last.conclusion, name: last.name, at: last.updated_at, url: last.html_url };
      } catch (e) { /* keine Actions */ }
      return o;
    }));
  } catch (e) { out.err.push('GitHub: ' + e.message); }
  if (cfg.ghToken) {
    try {
      const u = await gh('/users/' + OWNER + '/settings/billing/usage?year=' + m0.getFullYear() + '&month=' + (m0.getMonth() + 1));
      out.actionsMin = (u.usageItems || []).filter((i) => i.product === 'actions' && /minute/i.test(i.unitType)).reduce((a, i) => a + i.quantity, 0);
      out.actionsCost = (u.usageItems || []).reduce((a, i) => a + (i.netAmount || 0), 0);
    } catch (e) { /* Abrechnung optional */ }
  }
  localStorage.setItem(cacheKey, JSON.stringify({ at: Date.now(), tokenSet: !!cfg.ghToken, data: out, rate: ghRate }));
  return out;
}

// ---------- Anzeige ----------
const S = { gh: null, fb: null, db: null, busy: false, fbErr: '' };
function level(p) { return p == null ? 'na' : p >= 0.9 ? 'bad' : p >= 0.7 ? 'warn' : ''; }
function bar(title, val, lim, sub, fmtFn) {
  const f = fmtFn || fmt;
  const p = val == null || !lim ? null : val / lim;
  return '<div class="bar"><div class="t"><span>' + esc(title) + '</span><span>' + (val == null ? '<span class="muted">–</span>' : f(val) + ' <span class="muted">/ ' + f(lim) + '</span>') + '</span></div>' +
    '<div class="track"><div class="fill ' + level(p) + '" style="width:' + (p == null ? 0 : Math.min(100, p * 100).toFixed(1)) + '%"></div></div>' +
    (sub ? '<div class="s">' + sub + '</div>' : '') + '</div>';
}
function sumDays(a, key, n) {
  let s = 0; for (let i = 0; i < n; i++) { const d = a.days[dayKey(new Date(Date.now() - i * 86400000))]; if (d) s += d[key] || 0; } return s;
}
function spark(a) {
  const vals = []; for (let i = 13; i >= 0; i--) { const d = a.days[dayKey(new Date(Date.now() - i * 86400000))]; vals.push(d ? d.opens : 0); }
  const mx = Math.max(1, ...vals);
  return '<div class="spark" title="Öffnungen der letzten 14 Tage">' + vals.map((v) => '<i class="' + (v ? '' : 'z') + '" style="height:' + Math.max(4, (v / mx) * 100) + '%"></i>').join('') + '</div><div class="sparkl"><span>vor 14 Tagen</span><span>heute</span></div>';
}
const COL_NAMES = { teilen: 'Teilo: Gruppen', bills: 'Teilo: Rechnungen', payments: 'Teilo: Zahlungen', people: 'Teilo: Personen', households: 'FreshPantry: Haushalte', items: 'FreshPantry: Vorräte', products: 'FreshPantry: gemerkte Produkte', pantry: 'FreshPantry alt: Vorräte', zentrale: 'Zentrale: Zähler', tage: 'Zentrale: Tageszähler' };

function render() {
  const gr = S.gh || { repos: [] }, fb = S.fb, db = S.db;
  const today = dayKey(new Date());
  const counters = (db && db.apps) || {};
  // Apps zusammenführen: GitHub-Repos mit Seite + alle Zähler
  const ids = new Set(Object.keys(counters));
  gr.repos.forEach((r) => { if ((r.pages || r.hasApk) && r.name.toLowerCase() !== 'derxvsc.github.io') ids.add(r.name.toLowerCase()); });
  Object.keys(KNOWN).forEach((k) => { if (k !== 'derxvsc.github.io' && !gr.repos.length && !db) ids.add(k); });
  const apps = [...ids].map((id) => {
    const repo = gr.repos.find((r) => r.name.toLowerCase() === id);
    const k = KNOWN[id] || {};
    const c = counters[id];
    return { id, repo, c, name: k.name || (repo ? repo.name : id), url: k.url || PAGES + (repo ? repo.name : id) + '/', icon: k.icon || PAGES + (repo ? repo.name : id) + '/icon-192.png' };
  }).sort((a, b) => ((b.c && b.c.opens) || 0) - ((a.c && a.c.opens) || 0) || (a.id === 'derxvsc.github.io') - (b.id === 'derxvsc.github.io'));

  let opensT = 0, usersT = 0, aiT = 0;
  const kiDay = ptDay(); // KI zählt nach Googles Tag (Mitternacht Kalifornien)
  Object.values(counters).forEach((a) => { const d = a.days[today]; if (d) { opensT += d.opens; usersT += d.users; } const k = a.days[kiDay]; if (k) aiT += k.ai; });
  const aiLeft = Math.max(0, cfg.aiLimit - aiT);
  const aiSub = (db ? '<b style="color:var(--ink)">Noch ' + fmt(aiLeft) + ' übrig heute.</b> ' : '') + 'Setzt sich täglich um ' + resetAt() + ' Uhr zurück. ';

  // Ampel
  const checks = [];
  if (fb) {
    checks.push(['Speicher', fb.storage, L.storage]);
  }
  if (db) checks.push(['KI-Aufrufe', aiT, cfg.aiLimit]);
  const maxRepo = gr.repos.reduce((m, r) => Math.max(m, r.pages ? r.size : 0), 0);
  checks.push(['Größe einer Seite', maxRepo, L.pagesSize]);
  const worst = checks.filter((c) => c[1] != null).map((c) => [c[0], c[1] / c[2]]).sort((a, b) => b[1] - a[1])[0];
  let hero;
  if (!worst) hero = ['var(--s3)', '…', 'Noch keine Zahlen', 'Verbinde GitHub und Google in den Einstellungen.'];
  else if (worst[1] >= 0.9) hero = ['var(--neg)', '!', worst[0] + ' fast am Limit', Math.round(worst[1] * 100) + ' % des Gratis-Kontingents verbraucht.'];
  else if (worst[1] >= 0.7) hero = ['var(--warn)', '!', 'Im Blick behalten: ' + worst[0], Math.round(worst[1] * 100) + ' % des Gratis-Kontingents verbraucht.'];
  else if (!fb) hero = ['var(--s3)', 'i', 'Nur GitHub geprüft', 'Für Firebase und KI unten „Mit Google verbinden“.'];
  else hero = ['var(--pos)', '✓', 'Alles im grünen Bereich', 'Höchster Wert: ' + worst[0] + ' mit ' + Math.max(0, Math.round(worst[1] * 100)) + ' %.'];

  let h = '<div class="hero"><div class="ic" style="background:' + hero[0] + ';color:' + (hero[0] === 'var(--s3)' ? 'var(--ink)' : '#000') + '">' + hero[1] + '</div><div><b>' + esc(hero[2]) + '</b><span>' + esc(hero[3]) + '</span></div></div>';
  h += '<div class="kpis"><div class="kpi"><div class="v">' + (db ? fmt(opensT) : '–') + '</div><div class="l">App-Öffnungen heute</div></div>' +
    '<div class="kpi"><div class="v">' + (db ? fmt(usersT) : '–') + '</div><div class="l">Nutzer heute</div></div>' +
    '<div class="kpi"><div class="v">' + (db ? fmt(aiLeft) : '–') + '</div><div class="l">KI-Aufrufe übrig</div></div></div>';

  // Limits
  h += '<h2>Gratis-Limits</h2><p class="h2s">Firebase & KI ' + resetText() + ' (Mitternacht in Kalifornien).</p><div class="card">';
  if (!hasTok()) {
    h += '<p style="margin:4px 0 12px">Für den echten Verbrauch bei Firebase und Google brauche ich deine Google-Anmeldung (nur Lesen).</p>' +
      '<button class="btn" id="glogin">' + (cfg.clientId ? 'Mit Google verbinden' : 'Google einrichten') + '</button>' + (S.fbErr ? '<p class="err">' + esc(S.fbErr) + '</p>' : '');
    h += bar('KI-Aufrufe heute', db ? aiT : null, cfg.aiLimit, aiSub + 'Tageslimit stellst du beim Zahnrad ein.');
  } else {
    const f = fb || {};
    h += bar('Datenbank: Speicher (geschätzt)', f.storage, L.storage, 'Hochgerechnet aus Anzahl × Größe einiger Einträge, Fotos zählen mit. Setzt sich nicht zurück, wächst mit den Daten. Neu berechnet bei jedem Aktualisieren.', bytes);
    h += bar('KI-Aufrufe heute', db ? aiT : null, cfg.aiLimit, aiSub + 'Echtes Limit je Modell steht in AI Studio (Link unten), beim Zahnrad anpassen.');
    h += '<div class="bar"><div class="t"><span>Lese-, Schreib- und Löschvorgänge heute</span></div><div class="s">Gratis: 50.000 Lesen, 20.000 Schreiben, 20.000 Löschen pro Tag. Setzen sich täglich um ' + resetAt() + ' Uhr zurück. Diese Zahlen gibt Google im Gratis-Tarif nur in der Firebase-Konsole heraus.</div>' +
      '<a class="btn sec" style="margin-top:10px" href="https://console.firebase.google.com/project/' + PROJECT + '/firestore/databases/-default-/usage" target="_blank" rel="noopener">In Firebase ansehen ↗</a></div>';
    if (f.err && f.err.length) h += '<p class="err">' + esc(f.err.join(' · ')) + '</p>';
  }
  h += bar('Größte App-Seite (GitHub Pages)', gr.repos.length ? maxRepo : null, L.pagesSize, 'Pages erlaubt 1 GB je Seite (setzt sich nicht zurück) und ca. 100 GB Datenverkehr pro Monat (Neustart am Monatsersten).', bytes);
  h += '</div>';

  // Apps
  h += '<h2>Apps</h2><p class="h2s">Neue Apps erscheinen automatisch, sobald sie auf GitHub liegen. Zahlen kommen vom Zähler in der App.</p>';
  apps.forEach((a) => {
    const c = a.c, r = a.repo;
    h += '<div class="card appc"><div class="hd"><img src="' + esc(a.icon) + '" alt="" onerror="this.style.visibility=\'hidden\'"><div style="flex:1"><div class="nm">' + esc(a.name) + '</div><div class="sub">' +
      (r ? (r.lastRun ? '<span class="dot ' + (r.lastRun.status !== 'completed' ? 'run' : r.lastRun.ok === 'success' ? 'ok' : 'bad') + '"></span>' : '') + 'Geändert ' + ago(r.pushed) + (r.priv ? ' · privat' : '') : 'kein GitHub-Repo gefunden') + '</div></div>' +
      '<a class="ib" href="' + esc(a.url) + '" target="_blank" rel="noopener" aria-label="Öffnen"><svg viewBox="0 0 24 24"><path d="M7 17 17 7M8 7h9v9"/></svg></a></div>';
    if (c) {
      h += '<div class="grid">' +
        cell(c.days[today] ? c.days[today].opens : 0, 'Öffnungen heute') + cell(sumDays(c, 'opens', 7), 'Öffnungen 7 Tage') + cell(c.opens, 'Öffnungen gesamt') +
        cell(c.days[today] ? c.days[today].users : 0, 'Nutzer heute') + cell(sumDays(c, 'users', 7), 'Nutzer-Tage 7 T.') + cell(c.devices, 'Geräte gesamt') +
        cell(c.days[kiDay] ? c.days[kiDay].ai : 0, 'KI heute') + cell(c.ai, 'KI gesamt') + cell(r && r.hasApk ? r.apk : null, 'APK-Downloads') + '</div>' + spark(c);
    } else {
      h += '<div class="grid">' + cell(r && r.hasApk ? r.apk : null, 'APK-Downloads') + cell(r ? r.runsMonth : null, 'Builds im Monat') + cell(r ? bytes(r.size) : null, 'Größe', true) + '</div>' +
        '<p class="note">' + (hasTok() ? 'Noch keine Öffnungen gezählt. Der Zähler kommt mit der nächsten App-Version.' : 'Öffnungen und Nutzer siehst du nach „Mit Google verbinden“.') + '</p>';
    }
    h += '</div>';
  });

  // Datenbank
  if (fb && fb.cols.length) {
    h += '<h2>Datenbank</h2><p class="h2s">Einträge je Sammlung und geschätzter Platz.</p><div class="card">' +
      fb.cols.filter((x) => x.c !== 'zentrale' && x.c !== 'tage' && x.n > 0).sort((a, b) => b.bytes - a.bytes).map((x) => '<div class="li"><span>' + esc(COL_NAMES[x.c] || x.c) + '</span><b>' + fmt(x.n) + ' <span class="muted">· ' + bytes(x.bytes) + '</span></b></div>').join('') + '</div>';
  }
  if (db && db.err.length) h += '<p class="err">' + esc(db.err.join(' · ')) + '</p>';

  // GitHub
  const runs = gr.repos.reduce((a, r) => a + (r.runsMonth || 0), 0);
  const anyPriv = gr.repos.some((r) => r.priv);
  h += '<h2>GitHub</h2><p class="h2s">Hochladen, Mergen und neue Versionen haben kein festes Limit.</p><div class="card">' +
    '<div class="li"><span>Builds diesen Monat<br><small class="muted">Neustart am Monatsersten</small></span><b>' + (gr.repos.length ? fmt(runs) : '–') + '</b></div>' +
    '<div class="li"><span>Build-Minuten öffentlicher Repos</span><b>unbegrenzt gratis</b></div>' +
    (anyPriv || gr.actionsMin != null ? '<div class="li"><span>Build-Minuten diesen Monat' + (anyPriv ? ' (privat: 2.000 gratis)' : '') + '</span><b>' + (gr.actionsMin != null ? fmt(gr.actionsMin) : '–') + '</b></div>' : '') +
    (gr.actionsCost != null ? '<div class="li"><span>Kosten diesen Monat</span><b>' + gr.actionsCost.toFixed(2).replace('.', ',') + ' $</b></div>' : '') +
    '<div class="li"><span>GitHub-Abfragen übrig' + (cfg.ghToken ? '' : ' (ohne Schlüssel)') + (ghRate && ghRate.reset ? '<br><small class="muted">wieder voll um ' + hm(new Date(ghRate.reset)) + ' Uhr</small>' : '') + '</span><b>' + (ghRate ? fmt(ghRate.left) + ' / ' + fmt(ghRate.lim) : '–') + '</b></div>' +
    '<div class="li"><span>Repos</span><b>' + fmt(gr.repos.length) + '</b></div></div>';
  if (gr.err && gr.err.length) h += '<p class="err">' + esc(gr.err.join(' · ')) + '</p>';

  // Links
  h += '<h2>Direkt nachsehen</h2><div class="card links">' +
    '<a href="https://console.firebase.google.com/project/' + PROJECT + '/usage" target="_blank" rel="noopener">Firebase: Nutzung & Abrechnung</a>' +
    '<a href="https://console.firebase.google.com/project/' + PROJECT + '/firestore/databases/-default-/usage" target="_blank" rel="noopener">Firestore: Verbrauch</a>' +
    '<a href="https://console.firebase.google.com/project/' + PROJECT + '/authentication/users" target="_blank" rel="noopener">Firebase: angemeldete Nutzer</a>' +
    '<a href="https://aistudio.google.com/rate-limit?timeRange=last-28-days" target="_blank" rel="noopener">AI Studio: KI-Limits & Verbrauch</a>' +
    '<a href="https://github.com/settings/billing" target="_blank" rel="noopener">GitHub: Abrechnung & Kontingente</a></div>';
  h += '<p class="note" style="text-align:center;margin-top:22px">Nutzer = Geräte, auf denen die App geöffnet wurde (App und Browser zählen getrennt).</p>';
  $('#main').innerHTML = h;
  const gl = $('#glogin'); if (gl) gl.onclick = () => connectGoogle();
}
function cell(v, l, raw) { return '<div class="cell"><div class="v">' + (v == null ? '–' : raw ? esc(v) : fmt(v)) + '</div><div class="l">' + esc(l) + '</div></div>'; }

async function connectGoogle() {
  S.fbErr = '';
  try { await googleLogin(); await refresh(true); } catch (e) { S.fbErr = e.message; render(); }
}

async function refresh(force) {
  if (S.busy) return; S.busy = true; $('#reload').classList.add('spin');
  loadGithub.force = !!force;
  const jobs = [loadGithub().then((g) => { S.gh = g; render(); }).catch((e) => { S.gh = { repos: [], err: [e.message] }; })];
  if (hasTok()) {
    jobs.push(loadFirebase().then((f) => { S.fb = f; render(); }).catch((e) => { S.fbErr = e.message; }));
    jobs.push(loadDb().then((d) => { S.db = d; render(); }).catch((e) => { S.fbErr = e.message; }));
  }
  await Promise.all(jobs);
  S.busy = false; $('#reload').classList.remove('spin');
  const n = new Date(); $('#stand').textContent = 'Stand ' + pad(n.getHours()) + ':' + pad(n.getMinutes()) + ' Uhr';
  render();
}

// ---------- Einstellungen ----------
function openSheet() {
  const off = localStorage.getItem('zentrale:aus') === '1';
  $('#sheetIn').innerHTML = '<h2 style="margin-top:0">Einstellungen</h2>' +
    '<div class="fld"><label for="ghT">GitHub-Schlüssel (nur Lesen)</label><input id="ghT" type="password" autocomplete="off" placeholder="github_pat_…" value="' + esc(cfg.ghToken) + '"><p class="note">Optional. Ohne Schlüssel gehen nur öffentliche Repos und 60 Abfragen pro Stunde.</p></div>' +
    '<div class="fld"><label for="cid">Google-Client-ID</label><input id="cid" autocomplete="off" placeholder="….apps.googleusercontent.com" value="' + esc(cfg.clientId) + '"><p class="note">Für den echten Firebase-Verbrauch. Bleibt nur auf diesem Gerät.</p></div>' +
    '<div class="fld"><label for="ail">KI-Tageslimit (Anfragen pro Tag)</label><input id="ail" type="number" inputmode="numeric" min="1" value="' + esc(cfg.aiLimit) + '"><p class="note">Wert aus AI Studio übernehmen, Google ändert ihn ab und zu.</p></div>' +
    '<label class="sw"><span>Helles Design</span><input type="checkbox" id="lt"' + (cfg.theme === 'light' ? ' checked' : '') + '></label>' +
    '<label class="sw"><span>Dieses Gerät in den Apps nicht mitzählen</span><input type="checkbox" id="aus"' + (off ? ' checked' : '') + '></label>' +
    '<div style="display:flex;gap:10px;margin-top:18px"><button class="btn sec" id="gout">Google trennen</button><button class="btn" id="save">Speichern</button></div>';
  $('#sheet').classList.add('on');
  $('#lt').onchange = (e) => { cfg.theme = e.target.checked ? 'light' : 'dark'; applyTheme(); saveCfg(); };
  $('#aus').onchange = (e) => { if (e.target.checked) localStorage.setItem('zentrale:aus', '1'); else localStorage.removeItem('zentrale:aus'); };
  $('#gout').onclick = () => {
    if (tok && window.google && google.accounts) try { google.accounts.oauth2.revoke(tok.t); } catch (e) {}
    tok = null; localStorage.removeItem('zentrale:tok'); S.fb = null; S.db = null; closeSheet(); render();
  };
  $('#save').onclick = () => {
    const gt = $('#ghT').value.trim(), changed = gt !== cfg.ghToken;
    cfg.ghToken = gt; cfg.clientId = $('#cid').value.trim() || DEFAULT_CLIENT; cfg.aiLimit = Math.max(1, +$('#ail').value || 500); saveCfg(); closeSheet();
    refresh(changed);
  };
}
function closeSheet() { $('#sheet').classList.remove('on'); }
$('#sheet').onclick = (e) => { if (e.target.id === 'sheet') closeSheet(); };
$('#opts').onclick = openSheet;
$('#reload').onclick = () => refresh(true);
document.addEventListener('visibilitychange', () => { if (!document.hidden && !hasTok() && S.fb) { S.fb = null; S.db = null; render(); } });

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
render();
refresh(false);
