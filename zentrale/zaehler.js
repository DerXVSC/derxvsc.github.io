/* Zentrale – Nutzungszähler für Dominiks Apps.
   Einbinden (eine Zeile, vor </body>):
     <script src="/zentrale/zaehler.js" data-app="meine-app" async></script>
   data-app ist optional (sonst der erste Ordner der Adresse, z. B. /teilen/ → "teilen").
   KI-Aufruf zählen:  window.Zentrale && Zentrale.ki();
   Speichert nur Zahlen (Öffnungen, Geräte, KI-Aufrufe), keine Inhalte und keine Namen. */
(function () {
  if (window.Zentrale) return;
  var PROJECT = 'freshpentry';
  var KEY = 'AIzaSyAOealN0NxXodpTQyJzmodqYePfwytUEWI';
  var BASE = window.ZENTRALE_BASE || 'https://firestore.googleapis.com/v1/';
  var me = document.currentScript;
  var app = ((me && me.getAttribute('data-app')) || location.pathname.split('/')[1] || 'start')
    .toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 40);
  var LSK = 'zentrale:' + app;
  var off = false;
  try { off = localStorage.getItem('zentrale:aus') === '1'; } catch (e) {}

  function load() { try { return JSON.parse(localStorage.getItem(LSK)) || {}; } catch (e) { return {}; } }
  function save(s) { try { localStorage.setItem(LSK, JSON.stringify(s)); } catch (e) {} }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function today() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  // KI-Kontingente zählt Google nach Mitternacht Kalifornien, darum KI-Aufrufe nach diesem Tag ablegen
  function ptDay() { try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date()); } catch (e) { return today(); } }
  function add(s, where, field, n) {
    s.p = s.p || {};
    var w = s.p[where] = s.p[where] || {};
    w[field] = (w[field] || 0) + (n || 1);
  }

  var busy = false, again = false;
  function flush() {
    if (off) return;
    if (busy) { again = true; return; }
    var s = load(), p = s.p || {}, writes = [], sent = {};
    Object.keys(p).forEach(function (where) {
      var doc = 'projects/' + PROJECT + '/databases/(default)/documents/zentrale/' + app + (where === 'total' ? '' : '/tage/' + where);
      var ft = [];
      Object.keys(p[where]).forEach(function (f) {
        var n = Math.min(p[where][f], 100);
        if (n > 0) { ft.push({ fieldPath: f, increment: { integerValue: String(n) } }); (sent[where] = sent[where] || {})[f] = n; }
      });
      if (ft.length) writes.push({ transform: { document: doc, fieldTransforms: ft } });
    });
    if (!writes.length) return;
    busy = true;
    fetch(BASE + 'projects/' + PROJECT + '/databases/(default)/documents:commit?key=' + KEY, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ writes: writes }), keepalive: true
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      var s2 = load();
      Object.keys(sent).forEach(function (w) {
        Object.keys(sent[w]).forEach(function (f) {
          if (s2.p && s2.p[w]) { s2.p[w][f] -= sent[w][f]; if (s2.p[w][f] <= 0) delete s2.p[w][f]; }
        });
        if (s2.p && s2.p[w] && !Object.keys(s2.p[w]).length) delete s2.p[w];
      });
      save(s2);
    }).catch(function () { /* später erneut */ }).then(function () {
      busy = false;
      if (again) { again = false; setTimeout(flush, 500); }
    });
  }

  function open() {
    try { if (sessionStorage.getItem(LSK)) return; sessionStorage.setItem(LSK, '1'); } catch (e) {}
    var s = load(), t = today();
    if (!s.id) { s.id = 1; add(s, 'total', 'devices'); add(s, t, 'newUsers'); }
    if (s.d !== t) { s.d = t; add(s, t, 'users'); }
    add(s, t, 'opens'); add(s, 'total', 'opens');
    save(s); flush();
  }

  window.Zentrale = {
    app: app,
    ki: function () { if (off) return; var s = load(); add(s, ptDay(), 'ai'); add(s, 'total', 'ai'); save(s); flush(); },
    flush: flush
  };
  if (off) return;
  open();
  window.addEventListener('online', flush);
})();
