(function () {
  'use strict';

  var DEPART = new Date(2027, 6, 19);

  // Source : §2bis « Tableau des échéances » de content/suivi.md.
  var ECHEANCES = [
    { titre: 'Hébergements Sépaq (Bic, Fjord-du-Saguenay) : vérifier soi-même sur sepaq.com', date: null, urgent: true, confiance: 'preuve directe (réservables depuis le 18/04/2026)' },
    { titre: 'Vérifier la validité des passeports des enfants (avant l’AVE)', date: null, urgent: true, confiance: 'preuve directe' },
    { titre: 'Réserver le véhicule chez un loueur classique', date: new Date(2027, 0, 31), confiance: 'estimation d’expert' },
    { titre: 'Réserver les hébergements (Victoriaville, Charlevoix, Percé, dernière nuit)', date: new Date(2027, 1, 28), confiance: 'estimation d’expert' },
    { titre: 'Déposer un éventuel renouvellement de passeport', date: new Date(2027, 3, 30), confiance: 'estimation d’expert' },
    { titre: 'Vaccins de routine à jour (J-60)', date: new Date(2027, 4, 20), confiance: 'estimation d’expert' },
    { titre: 'Notifier la banque, ordonnances en cabine (J-7)', date: new Date(2027, 6, 12), confiance: 'estimation d’expert' }
  ];

  function today() {
    var d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }
  function joursAvant(date) {
    return Math.round((date - today()) / 86400000);
  }
  function fmt(d) {
    return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // Compte à rebours
  var j = joursAvant(DEPART);
  document.getElementById('j-depart').textContent =
    j > 1 ? 'J-' + j : (j === 1 ? 'Demain' : (j === 0 ? 'Aujourd’hui' : 'Parti !'));

  // Échéances
  var ul = document.getElementById('deadlines');
  ECHEANCES.forEach(function (e) {
    var li = el('li');
    var badge;
    if (e.urgent) {
      badge = el('span', 'badge urgent', 'Urgent');
    } else {
      var n = joursAvant(e.date);
      var cls = n < 0 ? 'past' : (n <= 30 ? 'urgent' : (n <= 60 ? 'soon' : 'ok'));
      badge = el('span', 'badge ' + cls, n < 0 ? 'Dépassée' : 'J-' + n);
    }
    li.appendChild(badge);
    var txt = el('div', 'dl-text');
    txt.appendChild(el('div', 'dl-title', e.titre));
    txt.appendChild(el('div', 'dl-meta', (e.date ? fmt(e.date) + ' · ' : 'sans date fixe · ') + e.confiance));
    li.appendChild(txt);
    ul.appendChild(li);
  });

  // Document de suivi
  function slug(s, used) {
    var base = s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'section';
    var id = base, i = 2;
    while (used[id]) id = base + '-' + (i++);
    used[id] = true;
    return id;
  }

  // Déchiffrement du suivi (AES-256-GCM, clé PBKDF2-SHA256)
  var KEY_STORE = 'voyage-quebec-2027-mdp';
  function b64(s) { return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); }

  function dechiffrer(pack, pwd) {
    var enc = new TextEncoder();
    return crypto.subtle.importKey('raw', enc.encode(pwd), 'PBKDF2', false, ['deriveKey'])
      .then(function (base) {
        return crypto.subtle.deriveKey(
          { name: 'PBKDF2', hash: 'SHA-256', salt: b64(pack.salt), iterations: pack.iter },
          base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
      })
      .then(function (key) {
        return crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(pack.iv) }, key, b64(pack.data));
      })
      .then(function (buf) { return new TextDecoder().decode(buf); });
  }

  function afficher(md, pack) {
    var doc = document.getElementById('doc');
    doc.innerHTML = marked.parse(md, { gfm: true });
    doc.querySelectorAll('table').forEach(function (t) {
      var w = el('div', 'table-wrap');
      t.parentNode.insertBefore(w, t);
      w.appendChild(t);
    });
    var used = {}, toc = document.getElementById('toc');
    toc.textContent = '';
    doc.querySelectorAll('h1, h2, h3').forEach(function (h) {
      h.id = slug(h.textContent, used);
      if (h.tagName === 'H2') {
        var li = el('li'), a = el('a', null, h.textContent);
        a.href = '#' + h.id;
        li.appendChild(a);
        toc.appendChild(li);
      }
    });
    if (pack.maj) document.getElementById('lastmod').textContent = fmt(new Date(pack.maj));
    document.getElementById('lock').hidden = true;
    document.getElementById('main').hidden = false;
    document.getElementById('foot').hidden = false;
    if (location.hash) {
      var t = document.getElementById(decodeURIComponent(location.hash.slice(1)));
      if (t) t.scrollIntoView();
    }
  }

  var packPromise = fetch('/content/suivi.enc.json', { cache: 'no-cache' })
    .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });

  function essayer(pwd, memoriser) {
    var err = document.getElementById('lock-err');
    var btn = document.getElementById('unlock');
    err.textContent = '';
    btn.disabled = true;
    btn.textContent = 'Ouverture…';
    return packPromise
      .then(function (pack) {
        return dechiffrer(pack, pwd).then(function (md) {
          try {
            if (memoriser) localStorage.setItem(KEY_STORE, pwd);
            else localStorage.removeItem(KEY_STORE);
          } catch (e) { /* stockage indisponible */ }
          afficher(md, pack);
        });
      })
      .catch(function (e) {
        try { localStorage.removeItem(KEY_STORE); } catch (x) { /* ignoré */ }
        err.textContent = (e && e.name === 'OperationError') ? 'Mot de passe incorrect.' : 'Chargement impossible (' + (e && e.message) + ').';
      })
      .then(function () { btn.disabled = false; btn.textContent = 'Ouvrir'; });
  }

  document.getElementById('lock-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    essayer(document.getElementById('pwd').value, document.getElementById('remember').checked);
  });
  document.getElementById('logout').addEventListener('click', function (ev) {
    ev.preventDefault();
    try { localStorage.removeItem(KEY_STORE); } catch (e) { /* ignoré */ }
    location.hash = '';
    location.reload();
  });

  var memo = null;
  try { memo = localStorage.getItem(KEY_STORE); } catch (e) { /* ignoré */ }
  if (memo) essayer(memo, true);
  else document.getElementById('pwd').focus();
})();
