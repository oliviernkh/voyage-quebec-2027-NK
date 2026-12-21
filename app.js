(function () {
  'use strict';

  var DEPART = new Date(2027, 6, 19);
  var KEY_PWD = 'voyage-quebec-2027-mdp';
  var KEY_DONE = 'voyage-quebec-2027-fait';
  var COULEURS = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)', 'var(--c6)', 'var(--c7)'];

  /* ---------- Outils ---------- */
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function add(parent) {
    for (var i = 1; i < arguments.length; i++) if (arguments[i]) parent.appendChild(arguments[i]);
    return parent;
  }
  function txt(node) { return node ? node.textContent.replace(/\s+/g, ' ').trim() : ''; }
  function lines(node) {
    if (!node) return '';
    var c = node.cloneNode(true);
    c.querySelectorAll('br').forEach(function (b) { b.replaceWith('\n'); });
    return c.textContent.split('\n').map(function (s) { return s.replace(/\s+/g, ' ').trim(); }).filter(Boolean).join('\n');
  }
  function safeUrl(u) { return /^https?:\/\//i.test(u || '') ? u : null; }
  function link(url, label) {
    var a = el('a', null, label);
    a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
    return a;
  }
  function today() { var d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function daysTo(iso) {
    var p = iso.split('-');
    return Math.round((new Date(+p[0], +p[1] - 1, +p[2]) - today()) / 86400000);
  }
  function fmtIso(iso) { var p = iso.split('-'); return p[2] + '/' + p[1] + '/' + p[0]; }
  function tagClass(node) {
    if (!node) return 'muted';
    if (node.classList.contains('warn')) return 'warn';
    if (node.classList.contains('ok')) return 'ok';
    return 'muted';
  }
  function safely(fn) { try { fn(); } catch (e) { console.error(e); } }

  /* ---------- Lecture du tableau de bord ---------- */
  function extraireTableau(script, nom) {
    var m = script.match(new RegExp('var ' + nom + '\\s*=\\s*(\\[[\\s\\S]*?\\n\\s*\\]);'));
    return m ? JSON.parse(m[1]) : [];
  }
  function extrairePenseBete(script) {
    var m = script.match(/var PENSEBETE\s*=\s*\[([\s\S]*?)\];/);
    if (!m) return [];
    var out = [], re = /\{\s*id\s*:\s*"([^"]+)"[^}]*?label\s*:\s*"([^"]*)"/g, r;
    while ((r = re.exec(m[1]))) out.push({ id: r[1], label: r[2] });
    return out;
  }
  function sectionParTitre(doc, debut) {
    var found = null;
    doc.querySelectorAll('section').forEach(function (s) {
      var h = s.querySelector('h2');
      if (!found && h && txt(h).indexOf(debut) === 0) found = s;
    });
    return found;
  }

  function lire(html) {
    var doc = new DOMParser().parseFromString(html, 'text/html');
    var script = Array.prototype.map.call(doc.querySelectorAll('script'), function (s) { return s.textContent; }).join('\n');
    var d = { maj: txt(doc.getElementById('maj')), prochain: txt(doc.getElementById('prochain')) };

    safely(function () { d.planning = extraireTableau(script, 'PLANNING').sort(function (a, b) { return a.order - b.order; }); });
    safely(function () { d.checklist = extraireTableau(script, 'CHECKLIST'); });
    safely(function () { d.pack = extrairePenseBete(script); });

    safely(function () {
      var s = sectionParTitre(doc, 'Repères de prix');
      d.prix = Array.prototype.map.call(s.querySelectorAll('tbody tr'), function (tr) {
        var td = tr.querySelectorAll('td'), opt = td[1].cloneNode(true), ev = opt.querySelector('.evol');
        if (ev) ev.remove();
        return { poste: txt(td[0]), option: txt(opt), evol: txt(td[1].querySelector('.evol')), prix: lines(td[2]), best: td[2].classList.contains('best'), date: txt(td[3]) };
      });
    });

    safely(function () {
      var v = doc.getElementById('veille');
      d.bref = txt(v.querySelector('.section-note'));
      d.histo = [['veille-vols', 'Vols Paris ↔ Québec'], ['veille-vehicule', 'Véhicule à Québec'], ['veille-hebergement', 'Hébergements']].map(function (p) {
        var tb = doc.getElementById(p[0]);
        var titre = tb && tb.closest('.price-table-wrap') && tb.closest('.price-table-wrap').previousElementSibling;
        return {
          titre: titre && titre.tagName === 'H3' ? txt(titre) : p[1],
          lignes: tb ? Array.prototype.map.call(tb.querySelectorAll('tr'), function (tr) {
            var td = tr.querySelectorAll('td'), t = td[3] && td[3].querySelector('.tag');
            return { date: txt(td[0]), offre: txt(td[1]), prix: lines(td[2]), tag: txt(t), cls: tagClass(t) };
          }) : []
        };
      });
    });

    safely(function () {
      d.decisions = Array.prototype.map.call(doc.querySelectorAll('.decision'), function (x) {
        var spans = x.querySelectorAll('span');
        return { date: txt(x.querySelector('.d-date')), texte: txt(spans[spans.length - 1]) };
      });
    });

    safely(function () {
      var s = sectionParTitre(doc, 'Points de vigilance');
      d.vigilance = Array.prototype.map.call(s.querySelectorAll('li'), function (li) {
        var b = li.querySelector('strong'), titre = txt(b);
        var reste = txt(li);
        if (titre && reste.indexOf(titre) === 0) reste = reste.slice(titre.length).replace(/^\s*[:—-]?\s*/, '');
        return { titre: titre.replace(/\s*:\s*$/, ''), texte: reste };
      });
    });
    return d;
  }

  /* ---------- Affichage ---------- */
  function nomCourt(etape) {
    return etape.split(/\s[(/]|,/)[0].replace(/^Retour via le /, '').replace(/^Traversée vers la /, 'Traversée, ').trim();
  }

  function rendreEnTete(d) {
    var j = Math.round((DEPART - today()) / 86400000);
    $('count-num').textContent = j > 0 ? j : '';
    $('count-txt').textContent = j > 1 ? 'jours avant le départ' : (j === 1 ? 'jour avant le départ' : (j === 0 ? 'C’est le jour du départ' : 'Bon voyage'));
    $('maj-line').textContent = 'Carnet mis à jour le ' + (d.maj || '—') + (d.prochain ? ', prochain point complet vers le ' + d.prochain : '');
    var rb = $('ribbon');
    rb.textContent = '';
    (d.planning || []).forEach(function (leg, i) {
      var li = el('li');
      li.style.flex = String(leg.nights || 1);
      var bar = el('span', 'bar');
      bar.style.background = COULEURS[i % COULEURS.length];
      bar.style.setProperty('--i', i);
      var lbl = el('span', 'lbl');
      add(lbl, el('b', null, nomCourt(leg.etape)), document.createTextNode(leg.nights + (leg.nights > 1 ? ' nuits' : ' nuit')));
      li.title = leg.etape + ' (' + leg.dates + ')';
      add(rb, add(li, bar, lbl));
    });
  }

  function rendreMaintenant(d) {
    var ul = $('now');
    ul.textContent = '';
    var items = (d.checklist || []).map(function (it) {
      var n = it.urgent ? -1 : (it.deadlineDate ? daysTo(it.deadlineDate) : null);
      return { it: it, n: n };
    }).filter(function (x) { return x.n !== null && x.n <= 90 && !estFait(x.it.id); })
      .sort(function (a, b) { return a.n - b.n; });
    items.forEach(function (x) {
      var it = x.it, li = el('li', x.n > 60 ? 'soon' : '');
      var when = el('div', 'when', it.urgent ? 'Vite' : (x.n < 0 ? 'Passé' : 'J-' + x.n));
      when.appendChild(el('small', null, it.urgent ? 'sans attendre' : fmtIso(it.deadlineDate)));
      var how = el('div', 'how', it.deadlineLabel || '');
      var u = safeUrl(it.url);
      if (u) { how.appendChild(document.createTextNode(' ')); how.appendChild(link(u, 'Voir le site')); }
      add(ul, add(li, when, el('div', 'what', it.label), how));
    });
    if (!items.length) ul.appendChild(el('li', 'soon', 'Rien d’urgent pour le moment.'));
    $('brief').textContent = d.bref || '';

    var w = $('watch');
    w.textContent = '';
    (d.vigilance || []).forEach(function (v) {
      var li = el('li');
      if (v.titre) { li.appendChild(el('b', null, v.titre + ' : ')); }
      li.appendChild(document.createTextNode(v.texte));
      w.appendChild(li);
    });
  }

  function rendreItineraire(d) {
    var ol = $('legs');
    ol.textContent = '';
    var LABEL = { ok: 'Cuisine', warn: 'Restaurant à repérer', muted: 'À vérifier' };
    (d.planning || []).forEach(function (leg, i) {
      var li = el('li', 'leg');
      li.style.setProperty('--c', COULEURS[i % COULEURS.length]);
      var body = el('div', 'body');
      var top = add(el('div', 'top'), el('h3', null, leg.etape), el('span', 'when', leg.dates + ', ' + leg.nights + (leg.nights > 1 ? ' nuits' : ' nuit')),
        el('span', 'pill ' + (leg.status === 'confirme' ? 'ok' : 'muted'), leg.status === 'confirme' ? 'Confirmé' : 'Brouillon'));
      var dl = el('dl');
      var heb = el('dd', null, leg.hebergement + ' ');
      var u = safeUrl(leg.url);
      if (u) heb.appendChild(link(u, 'Voir le site'));
      var rep = el('dd', null, leg.repas + ' ');
      var mr = LABEL[leg.mealRisk] ? leg.mealRisk : 'muted';
      rep.appendChild(el('span', 'pill ' + mr, LABEL[mr]));
      add(dl, el('dt', null, 'Où dormir'), heb, el('dt', null, 'Repas'), rep);
      var tr = trajet(i);
      add(body, top, dl, tr ? el('p', 'drive', tr) : null, leg.note ? el('p', 'note', leg.note) : null);
      li.id = 'etape-' + (i + 1);
      add(ol, add(li, el('div', 'stripe'), body));
    });
  }

  function rendrePrix(d) {
    var box = $('prices');
    box.textContent = '';
    (d.prix || []).forEach(function (p) {
      var c = el('article', 'price' + (p.best ? ' best' : ''));
      var amount = el('div', 'amount');
      p.prix.split('\n').forEach(function (l, i) { if (i) amount.appendChild(el('br')); amount.appendChild(document.createTextNode(l)); });
      add(c, el('div', 'poste', p.poste), amount, el('div', 'opt', p.option), p.evol ? el('div', 'evol', p.evol) : null, el('div', 'date', 'Relevé du ' + p.date));
      box.appendChild(c);
    });
    var h = $('history');
    h.textContent = '';
    (d.histo || []).forEach(function (g, gi) {
      var det = el('details', 'hist');
      if (gi === 0) det.open = true;
      det.appendChild(el('summary', null, g.titre + ' (' + g.lignes.length + ' relevés)'));
      var ol = el('ol');
      g.lignes.slice().reverse().forEach(function (l) {
        var li = el('li');
        add(li, el('span', 'd', l.date), el('span', 'o', l.offre), el('span', 'p', l.prix.replace(/\n/g, ' · ')),
          add(el('span', 't'), el('span', 'pill ' + l.cls, l.tag)));
        ol.appendChild(li);
      });
      add(h, add(det, ol));
    });
  }

  /* Carte */
  var ROUTE = null, CARTE = null;
  var ARRETS = ['vds', 'sf', 'tad', 'rdl', 'perce', 'bic', 'yqb'];
  var routePromise = fetch('/content/route.json').then(function (r) { return r.ok ? r.json() : null; })
    .then(function (r) { ROUTE = r; return r; }).catch(function () { return null; });

  function trajet(i) {
    if (!ROUTE) return '';
    var km = 0, h = 0, ferry = false;
    ROUTE.legs.forEach(function (l) {
      if (l.etape !== i) return;
      if (l.ferry) ferry = true; else { km += l.km; h += l.h; }
    });
    if (!km && !ferry) return '';
    var hh = Math.floor(h), mm = Math.round((h - hh) * 60 / 5) * 5;
    var duree = hh ? hh + ' h' + (mm ? ' ' + (mm < 10 ? '0' : '') + mm : '') : mm + ' min';
    return 'Pour y arriver : ' + km + ' km, environ ' + duree + ' de route' + (ferry ? ', plus le traversier' : '') + '.';
  }

  function couleur(i) {
    return getComputedStyle(document.documentElement).getPropertyValue('--c' + (i % 7 + 1)).trim();
  }

  function rendreCarte() {
    if (CARTE || !ROUTE || typeof L === 'undefined' || $('tab-itineraire').hidden) return;
    CARTE = L.map('map', { scrollWheelZoom: false, zoomSnap: 0.25 });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '&copy; contributeurs <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }).addTo(CARTE);
    var tout = [];
    ROUTE.legs.forEach(function (l) {
      tout = tout.concat(l.coords);
      L.polyline(l.coords, { color: couleur(l.etape), weight: l.ferry ? 4 : 5, opacity: .9, dashArray: l.ferry ? '2 9' : null, lineCap: 'round' }).addTo(CARTE);
    });
    var p = ROUTE.points;
    (DATA.planning || []).forEach(function (leg, i) {
      var cle = ARRETS[i];
      if (!cle || !p[cle]) return;
      var pos = p[cle];
      var icon = L.divIcon({ className: '', html: '<div class="pin" style="--c:' + couleur(i) + '">' + (i + 1) + '</div>', iconSize: [30, 30], iconAnchor: [15, 15] });
      var pop = el('div');
      add(pop, el('b', null, leg.etape), el('div', null, leg.dates + ', ' + leg.nights + (leg.nights > 1 ? ' nuits' : ' nuit')));
      var a = el('a', null, 'Voir la fiche');
      a.href = '#etape-' + (i + 1);
      a.addEventListener('click', function (ev) {
        ev.preventDefault();
        var f = $('etape-' + (i + 1));
        f.scrollIntoView({ behavior: 'smooth', block: 'center' });
        f.classList.add('flash');
        setTimeout(function () { f.classList.remove('flash'); }, 1600);
      });
      pop.appendChild(a);
      L.marker(pos, { icon: icon, title: leg.etape }).addTo(CARTE).bindPopup(pop);
    });
    CARTE.fitBounds(L.latLngBounds(tout), { padding: [24, 24] });
    $('map-note').textContent = 'Tracés routiers calculés avec OpenStreetMap (service OSRM), sans pauses. Pointillés : traversier Saint-Siméon – Rivière-du-Loup. Le point 4 marque Rivière-du-Loup, l’hébergement de cette nuit n’étant pas encore choisi.';
  }

  /* Cases cochées, gardées sur l'appareil */
  var fait = {};
  try { fait = JSON.parse(localStorage.getItem(KEY_DONE) || '{}') || {}; } catch (e) { fait = {}; }
  function estFait(id) { return !!fait[id]; }
  function marquer(id, v) {
    if (v) fait[id] = 1; else delete fait[id];
    try { localStorage.setItem(KEY_DONE, JSON.stringify(fait)); } catch (e) { /* ignoré */ }
  }

  function rendreAFaire(d) {
    var box = $('checklist');
    box.textContent = '';
    var cats = [], par = {};
    (d.checklist || []).forEach(function (it) {
      if (!par[it.cat]) { par[it.cat] = []; cats.push(it.cat); }
      par[it.cat].push(it);
    });
    cats.forEach(function (cat) {
      var list = par[cat].sort(function (a, b) { return a.order - b.order; });
      var wrap = el('div', 'cat');
      var meter = el('div', 'meter'), bar = el('span'), fill = el('i'), count = el('b');
      add(meter, add(bar, fill), count);
      function maj() {
        var n = list.filter(function (it) { return estFait(it.id); }).length;
        count.textContent = n + ' / ' + list.length;
        fill.style.width = (100 * n / list.length) + '%';
      }
      add(wrap, add(el('div', 'cat-head'), el('h3', null, cat), meter));
      list.forEach(function (it) {
        var row = el('label', 'task' + (estFait(it.id) ? ' done' : ''));
        var cb = el('input'); cb.type = 'checkbox'; cb.checked = estFait(it.id);
        cb.addEventListener('change', function () {
          marquer(it.id, cb.checked);
          row.classList.toggle('done', cb.checked);
          maj(); rendreMaintenant(DATA);
        });
        var lbl = el('span', 'lbl', it.label + ' ');
        var pill = pastille(it);
        if (pill) lbl.appendChild(pill);
        var sub = el('span', 'sub');
        var parts = [it.detail, it.deadlineLabel].filter(Boolean).join(' ');
        sub.textContent = parts;
        var u = safeUrl(it.url);
        if (u) { sub.appendChild(document.createTextNode(' ')); sub.appendChild(link(u, 'Voir le site')); }
        add(wrap, add(row, cb, lbl, sub));
      });
      maj();
      box.appendChild(wrap);
    });

    var pk = $('pack');
    pk.textContent = '';
    (d.pack || []).forEach(function (it) {
      var lab = el('label'), cb = el('input'), sp = el('span', estFait(it.id) ? 'done' : '', it.label);
      cb.type = 'checkbox'; cb.checked = estFait(it.id);
      cb.addEventListener('change', function () { marquer(it.id, cb.checked); sp.className = cb.checked ? 'done' : ''; });
      add(pk, add(el('li'), add(lab, cb, sp)));
    });
  }

  function pastille(it) {
    if (it.urgent) return el('span', 'pill warn', 'Maintenant');
    if (!it.deadlineDate) return null;
    var n = daysTo(it.deadlineDate);
    if (n < 0) return el('span', 'pill warn', 'Dépassé');
    if (n <= 60) return el('span', 'pill warn', 'J-' + n);
    if (n <= 150) return el('span', 'pill soon', 'J-' + n);
    return el('span', 'pill muted', 'J-' + n);
  }

  function rendreJournal(d) {
    var ol = $('decisions');
    ol.textContent = '';
    (d.decisions || []).slice().reverse().forEach(function (x) {
      add(ol, add(el('li'), el('div', 'd', x.date), el('div', null, x.texte)));
    });
  }

  /* Onglets */
  var TABS = ['essentiel', 'itineraire', 'prix', 'a-faire', 'journal'];
  function montrerOnglet() {
    var t = location.hash.slice(1);
    if (TABS.indexOf(t) < 0) t = 'essentiel';
    TABS.forEach(function (n) { $('tab-' + n).hidden = n !== t; });
    if (t === 'itineraire') safely(rendreCarte);
    document.querySelectorAll('.tabs a').forEach(function (a) {
      if (a.dataset.tab === t) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }
  window.addEventListener('hashchange', function () { montrerOnglet(); window.scrollTo({ top: document.querySelector('.tabs').offsetTop }); });

  var DATA = {};
  function demarrer(html) {
    DATA = lire(html);
    return routePromise.then(function () { afficherTout(); });
  }
  function afficherTout() {
    [rendreEnTete, rendreMaintenant, rendreItineraire, rendrePrix, rendreAFaire, rendreJournal].forEach(function (f) { safely(function () { f(DATA); }); });
    $('lock').hidden = true;
    $('app').hidden = false;
    montrerOnglet();
  }

  /* ---------- Déchiffrement ---------- */
  function b64(s) { return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); }
  function dechiffrer(pack, pwd) {
    return crypto.subtle.importKey('raw', new TextEncoder().encode(pwd), 'PBKDF2', false, ['deriveKey'])
      .then(function (base) {
        return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: b64(pack.salt), iterations: pack.iter },
          base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
      })
      .then(function (key) { return crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(pack.iv) }, key, b64(pack.data)); })
      .then(function (buf) { return new TextDecoder().decode(buf); });
  }
  var packPromise = fetch('/content/dashboard.enc.json', { cache: 'no-cache' })
    .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });

  function essayer(pwd, memoriser) {
    var err = $('lock-err'), btn = $('unlock');
    err.textContent = ''; btn.disabled = true; btn.textContent = 'Ouverture…';
    return packPromise.then(function (pack) {
      return dechiffrer(pack, pwd).then(function (html) {
        try { if (memoriser) localStorage.setItem(KEY_PWD, pwd); else localStorage.removeItem(KEY_PWD); } catch (e) { /* ignoré */ }
        demarrer(html);
      });
    }).catch(function (e) {
      try { localStorage.removeItem(KEY_PWD); } catch (x) { /* ignoré */ }
      err.textContent = (e && e.name === 'OperationError') ? 'Mot de passe incorrect.' : 'Le carnet n’a pas pu être chargé. Vérifiez la connexion puis réessayez.';
    }).then(function () { btn.disabled = false; btn.textContent = 'Ouvrir le carnet'; });
  }

  $('lock-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    essayer($('pwd').value, $('remember').checked);
  });
  $('logout').addEventListener('click', function (ev) {
    ev.preventDefault();
    try { localStorage.removeItem(KEY_PWD); } catch (e) { /* ignoré */ }
    location.hash = '';
    location.reload();
  });

  var memo = null;
  try { memo = localStorage.getItem(KEY_PWD); } catch (e) { /* ignoré */ }
  if (memo) essayer(memo, true); else $('pwd').focus();
})();
