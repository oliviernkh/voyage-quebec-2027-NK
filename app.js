(function () {
  'use strict';

  var DEPART = new Date(2027, 7, 8); // remplacé par la date lue dans le tableau de bord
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
      var li = el('li', v._modifie ? 'modifie' : '');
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
      var li = el('li', 'leg' + (leg._modifie ? ' modifie' : ''));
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
      var tr = trajet(leg.id);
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
  var ETAPES_INITIALES = ['leg-victo', 'leg-charlevoix', 'leg-tadoussac', 'leg-ferry', 'leg-perce', 'leg-retour-bsl', 'leg-derniere-nuit'];
  var ARRETS = { 'leg-victo': 'vds', 'leg-charlevoix': 'sf', 'leg-tadoussac': 'tad', 'leg-ferry': 'rdl', 'leg-perce': 'perce', 'leg-retour-bsl': 'bic', 'leg-derniere-nuit': 'yqb' };
  var routePromise = fetch('/content/route.json').then(function (r) { return r.ok ? r.json() : null; })
    .then(function (r) { ROUTE = r; return r; }).catch(function () { return null; });

  function trajet(legId) {
    if (!ROUTE) return '';
    var idx = ETAPES_INITIALES.indexOf(legId);
    if (idx < 0) return '';
    var km = 0, h = 0, ferry = false;
    ROUTE.legs.forEach(function (l) {
      if (l.etape !== idx) return;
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

  function couleurEtape(id) {
    var i = (DATA.planning || []).map(function (x) { return x.id; }).indexOf(id);
    return couleur(i < 0 ? ETAPES_INITIALES.indexOf(id) : i);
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
      L.polyline(l.coords, { color: couleurEtape(ETAPES_INITIALES[l.etape]), weight: l.ferry ? 4 : 5, opacity: .9, dashArray: l.ferry ? '2 9' : null, lineCap: 'round' }).addTo(CARTE);
    });
    var p = ROUTE.points;
    (DATA.planning || []).forEach(function (leg, i) {
      var cle = ARRETS[leg.id];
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
        var row = el('label', 'task' + (estFait(it.id) ? ' done' : '') + (it._modifie ? ' modifie' : ''));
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
      add(ol, add(el('li', x._modifie ? 'modifie' : ''), el('div', 'd', x.date), el('div', null, x.texte)));
    });
  }

  /* Onglets */
  var TABS = ['essentiel', 'itineraire', 'prix', 'a-faire', 'sieges', 'journal', 'propositions'];
  function montrerOnglet() {
    var t = location.hash.slice(1);
    if (TABS.indexOf(t) < 0) t = 'essentiel';
    TABS.forEach(function (n) { $('tab-' + n).hidden = n !== t; });
    if (t === 'itineraire') safely(rendreCarte);
    if (t === 'sieges') safely(chargerSieges);
    document.querySelectorAll('.tabs a').forEach(function (a) {
      if (a.dataset.tab === t) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }
  window.addEventListener('hashchange', function () { montrerOnglet(); window.scrollTo({ top: document.querySelector('.tabs').offsetTop }); });

  var DATA = {};
  var BASE = null, MDP = null;
  function demarrer(html) {
    var md = /new Date\("(\d{4})-(\d{2})-(\d{2})/.exec(html);
    if (md) DEPART = new Date(+md[1], +md[2] - 1, +md[3]);
    var mr = /·\s*([^·<]*\d{4})\s*·\s*(\d+)\s*nuits/.exec(html);
    if (mr) { var dt = document.querySelector('.hero .dates'); if (dt) dt.textContent = 'Du ' + mr[1].trim() + ', ' + mr[2] + ' nuits, 5 voyageurs.'; }
    BASE = lire(html);
    DATA = appliquer(BASE, []);
    return routePromise.then(function () { afficherTout(); chargerPropositions(); chargerComparatif(); chargerBudget(); });
  }
  function afficherTout() {
    if (CARTE) { CARTE.remove(); CARTE = null; }
    [rendreEnTete, rendreMaintenant, rendreItineraire, rendrePrix, rendreAFaire, rendreJournal, rendrePropositions, ajouterCommentaires].forEach(function (f) { safely(function () { f(DATA); }); });
    $('lock').hidden = true;
    $('app').hidden = false;
    montrerOnglet();
  }


  /* ---------- Propositions validées à deux ---------- */
  var PROPS = [], VALIDEURS = [];
  var LIB_CHAMP = { dates: 'dates', etape: 'nom de l’étape', hebergement: 'hébergement', repas: 'repas', note: 'note', nights: 'nombre de nuits', label: 'intitulé', detail: 'détail', deadlineLabel: 'échéance', deadlineDate: 'date limite' };

  function cloner(o) { return JSON.parse(JSON.stringify(o)); }

  function appliquer(base, props) {
    var d = cloner(base);
    d.planning = d.planning || []; d.checklist = d.checklist || []; d.vigilance = d.vigilance || []; d.decisions = d.decisions || []; d.pack = d.pack || [];
    props.forEach(function (p) {
      var quand = p.valideeLe ? fmtIso(p.valideeLe.slice(0, 10)) : '';
      p.changements.forEach(function (c, k) {
        var liste = c.cible === 'planning' ? d.planning : (c.cible === 'checklist' ? d.checklist : null);
        if (c.op === 'modifier' && liste) {
          var x = liste.filter(function (y) { return y.id === c.id; })[0];
          if (!x) return;
          x[c.champ] = c.champ === 'nights' ? parseInt(c.valeur, 10) : c.valeur;
          if (c.cible === 'checklist' && c.champ === 'deadlineDate') x.urgent = false;
          x._modifie = true;
        } else if (c.op === 'supprimer' && liste) {
          var i = liste.map(function (y) { return y.id; }).indexOf(c.id);
          if (i >= 0) liste.splice(i, 1);
        } else if (c.op === 'ajouter') {
          var it = cloner(c.item), id = 'prop-' + p.id.slice(0, 8) + '-' + k;
          if (c.cible === 'checklist') {
            d.checklist.push({ id: id, cat: it.cat || 'Ajouts validés', order: 900 + k, label: it.label, detail: it.detail || null, deadlineDate: it.deadlineDate || null, deadlineLabel: it.deadlineLabel || '', _modifie: true });
          } else if (c.cible === 'planning') {
            var pos = d.planning.map(function (y) { return y.id; }).indexOf(it.apres);
            var leg = { id: id, dates: it.dates || '', nights: parseInt(it.nights, 10) || 1, etape: it.etape, hebergement: it.hebergement || 'À définir', repas: it.repas || 'À définir', mealRisk: 'muted', note: it.note || '', status: 'brouillon', _modifie: true };
            if (pos < 0) d.planning.push(leg); else d.planning.splice(pos + 1, 0, leg);
            d.planning.forEach(function (y, n) { y.order = n + 1; });
          } else if (c.cible === 'vigilance') {
            d.vigilance.push({ titre: it.titre || '', texte: it.texte, _modifie: true });
          } else if (c.cible === 'decision') {
            d.decisions.push({ date: quand, texte: it.texte, _modifie: true });
          } else if (c.cible === 'pack') {
            d.pack.push({ id: id, label: it.label });
          }
        }
      });
      d.decisions.push({ date: quand, texte: 'Modification validée par ' + noms(p) + ' : ' + p.titre + '.', _modifie: true });
    });
    return d;
  }

  function noms(p) {
    return VALIDEURS.filter(function (v) { return p.validations && p.validations[v.id]; }).map(function (v) { return v.nom; }).join(' et ');
  }

  function decrire(c) {
    var liste = c.cible === 'planning' ? (DATA.planning || []) : (DATA.checklist || []);
    var cible = liste.filter(function (y) { return y.id === c.id; })[0];
    var nom = cible ? (cible.etape || cible.label) : c.id;
    if (c.op === 'modifier') {
      var v = c.champ === 'deadlineDate' && /^\d{4}-/.test(c.valeur) ? fmtIso(c.valeur) : c.valeur;
      return (c.cible === 'planning' ? 'Itinéraire' : 'À faire') + ', « ' + nom + ' » : ' + (LIB_CHAMP[c.champ] || c.champ) + ' → ' + v;
    }
    if (c.op === 'supprimer') return 'Retirer ' + (c.cible === 'planning' ? 'l’étape' : 'la tâche') + ' « ' + nom + ' »';
    var i = c.item || {};
    return {
      checklist: 'Nouvelle tâche : ' + i.label + (i.deadlineDate ? ' (avant le ' + fmtIso(i.deadlineDate) + ')' : ''),
      planning: 'Nouvelle étape : ' + i.etape + (i.dates ? ', ' + i.dates : ''),
      vigilance: 'Nouveau point de vigilance : ' + (i.titre ? i.titre + ', ' : '') + i.texte,
      decision: 'Nouvelle décision : ' + i.texte,
      pack: 'À emporter : ' + i.label
    }[c.cible] || '';
  }

  function api(chemin, corps) {
    corps.motDePasse = MDP;
    return fetch(chemin, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (!r.ok) throw new Error(j.erreur || ('Erreur ' + r.status));
          return j;
        });
      });
  }

  function chargerPropositions() {
    return api('/api/propositions', { action: 'lister' }).then(function (j) {
      PROPS = j.propositions || []; VALIDEURS = j.valideurs || [];
      var validees = PROPS.filter(function (p) { return p.statut === 'validee'; })
        .sort(function (x, y) { return (x.valideeLe || '').localeCompare(y.valideeLe || ''); });
      DATA = appliquer(BASE, validees);
      afficherTout();
    }).catch(function (e) {
      $('props-etat').textContent = 'Les propositions n’ont pas pu être chargées : ' + e.message;
    });
  }

  function rendrePropositions() {
    var enAttente = PROPS.filter(function (p) { return p.statut === 'en_attente'; });
    var badge = $('props-badge');
    badge.textContent = enAttente.length ? String(enAttente.length) : '';
    badge.hidden = !enAttente.length;
    var box = $('props-attente'); box.textContent = '';
    if (!enAttente.length) box.appendChild(el('p', 'vide', 'Aucune proposition en attente. Posez une question à l’assistant ou touchez la bulle d’un élément pour proposer un changement.'));
    enAttente.forEach(function (p) { box.appendChild(carteProposition(p, true)); });
    var hist = $('props-historique'); hist.textContent = '';
    PROPS.filter(function (p) { return p.statut !== 'en_attente'; }).slice(-15).reverse().forEach(function (p) { hist.appendChild(carteProposition(p, false)); });
    $('props-historique-titre').hidden = !hist.childNodes.length;
  }

  function carteProposition(p, actif) {
    var c = el('article', 'prop ' + p.statut);
    var etat = { en_attente: 'En attente', validee: 'Validée, en ligne', integree: 'Validée et reportée dans le tableau de bord', refusee: 'Refusée' + (p.refusePar ? ' par ' + p.refusePar : ''), annulee: 'Soumission annulée' + (p.annulePar ? ' par ' + p.annulePar : '') }[p.statut];
    add(c, add(el('div', 'prop-top'), el('h3', null, p.titre), el('span', 'pill ' + (p.statut === 'refusee' || p.statut === 'annulee' ? 'warn' : (p.statut === 'en_attente' ? 'soon' : 'ok')), etat)));
    if (p.resume) c.appendChild(el('p', 'prop-resume', p.resume));
    var ul = el('ul', 'prop-changes');
    p.changements.forEach(function (ch) { ul.appendChild(el('li', null, decrire(ch))); });
    c.appendChild(ul);
    if (actif) { var ctrl = controleNuits(p); if (ctrl) c.appendChild(ctrl); }
    c.appendChild(el('p', 'prop-meta', 'Proposée le ' + fmtIso(p.creeLe.slice(0, 10)) + (p.auteur ? ' par ' + p.auteur : '')));
    if (!actif) return c;
    var zone = el('div', 'prop-actions');
    VALIDEURS.forEach(function (v) {
      if (p.validations[v.id]) { zone.appendChild(el('span', 'pill ok', 'Validé par ' + v.nom)); return; }
      var b = el('button', 'btn', 'Valider (' + v.nom + ')');
      b.type = 'button';
      b.addEventListener('click', function () { demanderCode(c, p, v, 'valider'); });
      zone.appendChild(b);
    });
    var r = el('button', 'btn ghost', 'Refuser');
    r.type = 'button';
    r.addEventListener('click', function () { demanderCode(c, p, null, 'refuser'); });
    zone.appendChild(r);
    var an = el('button', 'btn ghost', 'Annuler la soumission');
    an.type = 'button';
    an.title = 'Retire la proposition sans la refuser, par exemple après une erreur de saisie.';
    an.addEventListener('click', function () { demanderCode(c, p, null, 'annuler'); });
    zone.appendChild(an);
    c.appendChild(zone);
    return c;
  }

  function demanderCode(carte, p, v, action) {
    var ancien = carte.querySelector('.code-form');
    if (ancien) ancien.remove();
    var f = el('form', 'code-form');
    var choix = null;
    if (!v) {
      choix = el('select');
      VALIDEURS.forEach(function (x) { var o = el('option', null, x.nom); o.value = x.id; choix.appendChild(o); });
      f.appendChild(choix);
    }
    var qui = function () { return v || VALIDEURS.filter(function (x) { return x.id === choix.value; })[0]; };
    var cle = function () { return 'voyage-quebec-2027-code-' + qui().id; };
    var inp = el('input'); inp.type = 'password'; inp.inputMode = 'numeric'; inp.autocomplete = 'off'; inp.placeholder = 'Code personnel';
    inp.setAttribute('aria-label', 'Code personnel');
    try { inp.value = localStorage.getItem(cle()) || ''; } catch (e) { /* ignoré */ }
    if (choix) choix.addEventListener('change', function () { try { inp.value = localStorage.getItem(cle()) || ''; } catch (e) { /* ignoré */ } });
    var ok = el('button', 'btn', { valider: 'Confirmer ma validation', refuser: 'Confirmer le refus', annuler: 'Confirmer l’annulation' }[action]); ok.type = 'submit';
    var msg = el('p', 'err');
    add(f, inp, ok, msg);
    f.addEventListener('submit', function (ev) {
      ev.preventDefault();
      ok.disabled = true;
      var personne = qui();
      api('/api/propositions', { action: action, id: p.id, qui: personne.id, code: inp.value }).then(function () {
        try { localStorage.setItem(cle(), inp.value); } catch (e) { /* ignoré */ }
        f.replaceWith(el('p', 'prop-ok', { valider: 'Validation enregistrée.', refuser: 'Proposition refusée.', annuler: 'Soumission annulée : la proposition est retirée.' }[action]));
        carte.querySelectorAll('.prop-actions button, .msg.draft > button').forEach(function (x) { x.disabled = true; });
        return chargerPropositions();
      }).catch(function (e) { msg.textContent = e.message; ok.disabled = false; });
    });
    carte.appendChild(f);
    inp.focus();
  }

  /* ---------- Assistant (bulle de chat) ---------- */
  var CONV = [], A_PROPOS = null;

  function carnetCompact() {
    var d = DATA;
    return {
      maj: d.maj, enBref: d.bref,
      planning: (d.planning || []).map(function (l) { return { id: l.id, dates: l.dates, nights: l.nights, etape: l.etape, hebergement: l.hebergement, repas: l.repas, note: l.note }; }),
      checklist: (d.checklist || []).map(function (t) { return { id: t.id, cat: t.cat, label: t.label, detail: t.detail, deadlineDate: t.deadlineDate, deadlineLabel: t.deadlineLabel, urgent: !!t.urgent, fait: estFait(t.id) }; }),
      prix: (d.prix || []).map(function (p) { return { poste: p.poste, option: p.option, prix: p.prix, releve: p.date, evolution: p.evol }; }),
      vigilance: d.vigilance, decisions: (d.decisions || []).map(function (x) { return x.date + ' : ' + x.texte; }),
      aEmporter: (d.pack || []).map(function (x) { return x.label; }),
      comparatifVols: COMPARATIF, budgetEvolutif: BUDGET
    };
  }
  function idsConnus() {
    return { planning: (DATA.planning || []).map(function (x) { return x.id; }), checklist: (DATA.checklist || []).map(function (x) { return x.id; }) };
  }

  function ouvrirChat(aPropos) {
    A_PROPOS = aPropos || null;
    $('chat').hidden = false;
    $('chat-fab').hidden = true;
    var ctx = $('chat-ctx');
    ctx.hidden = !A_PROPOS;
    $('chat-ctx-txt').textContent = A_PROPOS ? 'À propos de : ' + A_PROPOS : '';
    if (!CONV.length && !$('chat-log').childNodes.length) bulle('assistant', 'Bonjour ! Posez une question sur le voyage, ou demandez un changement : je prépare une proposition que vous validerez tous les deux.');
    $('chat-input').focus();
  }
  function fermerChat() { $('chat').hidden = true; $('chat-fab').hidden = false; }

  /* Markdown simple (titres, listes, tableaux, gras, liens) : le texte est échappé avant toute balise. */
  function md(texte) {
    function esc(x) { return x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
    function inl(x) {
      return esc(x).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
        .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    }
    var out = [], liste = false, table = null, para = [];
    function fin() {
      if (para.length) { out.push('<p>' + para.join('<br>') + '</p>'); para = []; }
      if (liste) { out.push('</ul>'); liste = false; }
      if (table) { out.push('<table>' + table.join('') + '</table>'); table = null; }
    }
    String(texte || '').split(/\r?\n/).forEach(function (l) {
      var t = l.trim(), m;
      if (/^\|.*\|$/.test(t)) {
        if (/^\|[\s:|-]+\|$/.test(t)) return;
        if (!table) { fin(); table = []; }
        var cel = t.slice(1, -1).split('|').map(function (c) { return inl(c.trim()); });
        var tag = table.length ? 'td' : 'th';
        table.push('<tr>' + cel.map(function (c) { return '<' + tag + '>' + c + '</' + tag + '>'; }).join('') + '</tr>');
      } else if ((m = /^(#{1,3})\s+(.*)$/.exec(t))) { fin(); out.push('<h' + (m[1].length + 2) + '>' + inl(m[2]) + '</h' + (m[1].length + 2) + '>'); }
      else if ((m = /^(?:[-*•])\s+(.*)$/.exec(t))) {
        if (para.length || table) fin();
        if (!liste) { out.push('<ul>'); liste = true; }
        out.push('<li>' + inl(m[1]) + '</li>');
      } else if (!t) fin();
      else { if (liste || table) fin(); para.push(inl(t)); }
    });
    fin();
    return out.join('');
  }

  /* Enregistrer une réponse en PDF : document mis en page, ouvert dans un onglet, puis « Imprimer → Enregistrer en PDF ». */
  function enImpression(titre, texte, sources) {
    var w = window.open('', '_blank');
    if (!w) { alert('Autorisez l’ouverture d’un nouvel onglet pour créer le PDF.'); return; }
    var esc = function (x) { return String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
    var src = (sources || []).map(function (x) { return '<li><a href="' + esc(x.url) + '">' + esc(x.titre || x.url) + '</a><br><span class="u">' + esc(x.url) + '</span></li>'; }).join('');
    var date = new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
    w.document.write('<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(titre) + '</title><style>' +
      '@page{size:A4;margin:16mm 14mm}body{-webkit-print-color-adjust:exact;print-color-adjust:exact;font:11pt/1.45 -apple-system,"Segoe UI",Roboto,sans-serif;color:#10222F;max-width:760px;margin:0 auto;padding:16px}' +
      'header{border-bottom:3px solid #0D3B5E;padding-bottom:8px;margin-bottom:14px}header h1{margin:0;font-size:19pt;color:#0D3B5E}header p{margin:4px 0 0;color:#4A5D6B;font-size:9.5pt}' +
      'h3{font-size:14pt;color:#0D3B5E;margin:18px 0 6px}h4{font-size:12pt;color:#164E78;margin:14px 0 4px}h5{font-size:11pt;margin:12px 0 4px}' +
      'table{border-collapse:collapse;width:100%;margin:8px 0;font-size:10pt;page-break-inside:auto}th{background:#0D3B5E;color:#fff;text-align:left}th,td{padding:5px 7px;border:1px solid #D6E3EC;vertical-align:top}tr{page-break-inside:avoid}tr:nth-child(even) td{background:#EEF5F9}' +
      'ul{padding-left:20px}a{color:#164E78}.src{margin-top:20px;font-size:9pt;border-top:1px solid #D6E3EC}.u{color:#4A5D6B;word-break:break-all}footer{margin-top:16px;font-size:8.5pt;color:#4A5D6B}' +
      '.bar{position:sticky;top:0;background:#fff;padding:8px 0;text-align:right}.bar button{font:inherit;background:#0D3B5E;color:#fff;border:0;border-radius:8px;padding:8px 14px}@media print{.bar{display:none}}' +
      '</style></head><body><div class="bar"><button onclick="print()">Enregistrer en PDF</button></div><header><h1>' + esc(titre) + '</h1><p>Voyage au Québec, août 2027 · document créé le ' + date + ' par l’assistant du carnet</p></header>' +
      md(texte) + (src ? '<section class="src"><h4>Sources</h4><ul>' + src + '</ul></section>' : '') +
      '<footer>Informations trouvées en ligne ou tirées du carnet, à confirmer avant toute réservation. Rien n’est réservé.</footer>' +
      '<script>setTimeout(function(){print()},400)<\/script></body></html>');
    w.document.close();
  }

  /* PDF en un clic : html2pdf (chargé à la demande) produit un vrai fichier ; repli sur la fenêtre d'impression. */
  var H2P = null;
  function chargerH2p() {
    if (!H2P) H2P = new Promise(function (ok, ko) {
      var sc = document.createElement('script');
      sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
      sc.onload = function () { window.html2pdf ? ok(window.html2pdf) : ko(new Error('html2pdf absent')); };
      sc.onerror = function () { H2P = null; ko(new Error('chargement impossible')); };
      document.head.appendChild(sc);
    });
    return H2P;
  }
  function enPdf(titre, texte, sources, bouton) {
    var esc = function (x) { return String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
    var src = (sources || []).map(function (x) { return '<li>' + esc(x.titre || x.url) + '<br><span class="u">' + esc(x.url) + '</span></li>'; }).join('');
    var date = new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
    var d = document.createElement('div');
    d.className = 'pdf-doc';
    d.innerHTML = '<header><h1>' + esc(titre) + '</h1><p>Voyage au Québec, août 2027 · document créé le ' + date + ' par l’assistant du carnet</p></header>' +
      md(texte) + (src ? '<section class="src"><h4>Sources</h4><ul>' + src + '</ul></section>' : '') +
      '<footer>Informations trouvées en ligne ou tirées du carnet, à confirmer avant toute réservation. Rien n’est réservé.</footer>';
    var libelle = bouton ? bouton.textContent : '';
    if (bouton) { bouton.disabled = true; bouton.textContent = 'Création du PDF…'; }
    var fin = function () { d.remove(); if (bouton) { bouton.disabled = false; bouton.textContent = libelle; } };
    var nom = (titre || 'document').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) + '.pdf';
    chargerH2p().then(function (h2p) {
      return h2p().set({ margin: [12, 10, 12, 10], filename: nom, image: { type: 'jpeg', quality: 0.95 }, html2canvas: { scale: 2, backgroundColor: '#ffffff' },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }, pagebreak: { mode: ['css', 'legacy'], avoid: ['tr', 'h3', 'h4', 'li'] } }).from(d).save();
    }).then(fin, function (e) { console.error('PDF', e); fin(); enImpression(titre, texte, sources); });
  }

  function bulle(role, texte) {
    var b = el('div', 'msg ' + role, texte);
    $('chat-log').appendChild(b);
    $('chat-log').scrollTop = $('chat-log').scrollHeight;
    return b;
  }

  /* Pièce jointe : image réduite dans le navigateur, PDF ou texte, envoyée avec un seul message */
  var PIECE = null;
  function montrerPiece() {
    $('chat-piece').hidden = !PIECE;
    $('chat-piece-nom').textContent = PIECE ? '📎 ' + PIECE.nom : '';
  }
  function lireFichier(f) {
    return new Promise(function (ok, ko) {
      var lec = new FileReader();
      lec.onerror = function () { ko(new Error('Lecture du fichier impossible.')); };
      if (/^image\//.test(f.type)) {
        lec.onload = function () {
          var img = new Image();
          img.onload = function () {
            var k = Math.min(1, 1600 / Math.max(img.width, img.height));
            var cv = document.createElement('canvas');
            cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
            cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
            ok({ nom: f.name, type: 'image', donnees: cv.toDataURL('image/jpeg', 0.85) });
          };
          img.onerror = function () { ko(new Error('Image illisible.')); };
          img.src = lec.result;
        };
        lec.readAsDataURL(f);
      } else if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
        if (f.size > 3000000) return ko(new Error('Le PDF dépasse 3 Mo.'));
        lec.onload = function () { ok({ nom: f.name, type: 'pdf', donnees: String(lec.result).replace(/^data:[^;]*;/, 'data:application/pdf;') }); };
        lec.readAsDataURL(f);
      } else if (/^text\//.test(f.type) || /\.(txt|csv|md)$/i.test(f.name)) {
        lec.onload = function () { ok({ nom: f.name, type: 'texte', donnees: String(lec.result).slice(0, 100000) }); };
        lec.readAsText(f);
      } else ko(new Error('Format non pris en charge : image, PDF ou texte.'));
    });
  }

  function envoyer(ev) {
    ev.preventDefault();
    var t = $('chat-input').value.trim();
    if (!t && PIECE) t = 'Voici une pièce jointe.';
    if (!t) return;
    $('chat-input').value = '';
    var piece = PIECE; PIECE = null; montrerPiece();
    var bu = bulle('user', t);
    if (piece) bu.appendChild(el('div', 'piece-jointe', '📎 ' + piece.nom));
    CONV.push({ role: 'user', content: piece ? t + ' [pièce jointe : ' + piece.nom + ']' : t });
    var attente = bulle('assistant attente', piece ? 'Je lis la pièce jointe…' : 'Je réfléchis (et je cherche sur le web si besoin)…');
    $('chat-send').disabled = true;
    api('/api/chat', { messages: CONV, carnet: carnetCompact(), ids: idsConnus(), aPropos: A_PROPOS, piece: piece }).then(function (j) {
      attente.remove();
      var rep = bulle('assistant', '');
      rep.classList.add('md'); rep.innerHTML = md(j.reponse || '…');
      var srcs = (j.sources || []).filter(function (x) { return x && safeUrl(x.url); });
      var pdf = el('button', j.document ? 'btn pdf' : 'pdf-lien', j.document ? 'Télécharger le PDF' : 'Enregistrer en PDF');
      pdf.type = 'button';
      pdf.addEventListener('click', function () { enPdf(j.document || 'Réponse de l’assistant', j.reponse || '', srcs, pdf); });
      if (srcs.length) {
        var ul = el('ul', 'sources');
        srcs.forEach(function (x) { ul.appendChild(add(el('li'), link(x.url, x.titre || x.url))); });
        add(rep, el('p', 'sources-titre', 'Sources trouvées sur le web (à vérifier) :'), ul);
      }
      rep.appendChild(pdf);
      $('chat-log').scrollTop = $('chat-log').scrollHeight;
      CONV.push({ role: 'assistant', content: j.reponse || '' });
      if (j.proposition) carteBrouillon(j.proposition);
    }).catch(function (e) {
      attente.remove();
      bulle('assistant erreur', /load failed|failed to fetch|networkerror/i.test(e.message) ? 'La connexion a été coupée avant la réponse (réseau ou délai trop long). Réessayez ; avec une pièce jointe, la lecture peut prendre jusqu’à 2 minutes.' : e.message);
      CONV.pop();
    }).then(function () { $('chat-send').disabled = false; });
  }

  /* Contrôle du total des nuits après une proposition */
  function totalNuits(d) { return (d.planning || []).reduce(function (s, l) { return s + (parseInt(l.nights, 10) || 0); }, 0); }
  function controleNuits(prop) {
    var avant = totalNuits(DATA), apres;
    try { apres = totalNuits(appliquer(DATA, [{ changements: prop.changements, titre: prop.titre, validations: {} }])); } catch (e) { return null; }
    if (apres === avant) return el('p', 'prop-ok', 'Total : ' + apres + ' nuits, inchangé.');
    return el('p', 'prop-alerte', 'Attention : le total passe de ' + avant + ' à ' + apres + ' nuits. Demandez à l’assistant de corriger avant de soumettre.');
  }

  function carteBrouillon(prop) {
    var c = el('div', 'msg draft');
    add(c, el('b', null, prop.titre), prop.resume ? el('p', null, prop.resume) : null);
    var ul = el('ul');
    prop.changements.forEach(function (ch) { ul.appendChild(el('li', null, decrire(ch))); });
    c.appendChild(ul);
    var ctrl = controleNuits(prop); if (ctrl) c.appendChild(ctrl);
    var actions = el('div', 'prop-actions');
    var b = el('button', 'btn', 'Soumettre à la validation');
    b.type = 'button';
    var ec = el('button', 'btn ghost', 'Écarter la proposition');
    ec.type = 'button';
    ec.addEventListener('click', function () {
      c.classList.add('ecartee');
      actions.textContent = '';
      actions.appendChild(el('p', 'prop-meta', 'Proposition écartée : rien n’a été envoyé.'));
    });
    b.addEventListener('click', function () {
      b.disabled = true; b.textContent = 'Envoi…'; ec.remove();
      api('/api/propositions', { action: 'creer', proposition: prop, ids: idsConnus() }).then(function (j) {
        b.textContent = 'Envoyée';
        if (j && j.proposition) {
          var an = el('button', 'btn ghost', 'Annuler la soumission');
          an.type = 'button';
          an.addEventListener('click', function () { demanderCode(c, j.proposition, null, 'annuler'); });
          b.insertAdjacentElement('afterend', an);
        }
        bulle('assistant', 'Proposition envoyée. Elle s’appliquera au carnet dès que ' + VALIDEURS.map(function (v) { return v.nom; }).join(' et ') + ' l’auront validée dans l’onglet Propositions.');
        chargerPropositions();
      }).catch(function (e) { b.disabled = false; b.textContent = 'Soumettre à la validation'; actions.appendChild(ec); bulle('assistant erreur', e.message); });
    });
    add(actions, b, ec);
    c.appendChild(actions);
    $('chat-log').appendChild(c);
    $('chat-log').scrollTop = $('chat-log').scrollHeight;
  }

  /* Bulles « commenter » sur les éléments du carnet */
  function bouton(label, inline) {
    var etiquette = function () { return typeof label === 'function' ? label() : label; };
    var b = el('button', 'comment' + (inline ? ' inline' : ''));
    b.type = 'button';
    b.setAttribute('aria-label', 'Commenter : ' + (typeof label === 'function' ? 'cet élément' : label));
    b.title = 'Commenter cet élément';
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
    b.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); ouvrirChat(etiquette()); });
    return b;
  }
  function ajouterCommentaires() {
    var cibles = [
      ['#now li', function (n) { return txt(n.querySelector('.what')); }],
      ['.leg', function (n) { return 'Étape ' + txt(n.querySelector('h3')) + ' (' + txt(n.querySelector('.when')) + ')'; }],
      ['.price', function (n) { return 'Prix ' + txt(n.querySelector('.poste')) + ' : ' + txt(n.querySelector('.opt')); }],
      ['.task', function (n) { return 'Tâche : ' + txt(n.querySelector('.lbl')); }],
      ['#watch li', function (n) { return 'Vigilance : ' + txt(n).slice(0, 160); }],
      ['#decisions li', function (n) { return 'Décision : ' + txt(n).slice(0, 160); }],
      ['.hero-in', function () { return 'En-tête du carnet : dates, compte à rebours et étapes'; }],
      ['#brief', function (n) { return 'En bref : ' + txt(n).slice(0, 200); }],
      ['#map', function () { return 'Carte de l’itinéraire'; }],
      ['.cat', function (n) { return 'Catégorie de tâches « ' + txt(n.querySelector('h3')) + ' »'; }],
      ['#pack li', function (n) { return 'Valise : ' + txt(n); }],
      ['.hist li', function (n) { return 'Relevé de prix : ' + txt(n).slice(0, 200); }, true],
      ['.bud-resume', function () { return 'Budget évolutif : total et budget restant'; }],
      ['.bud-poste', function (n) { return function () { var s = n.querySelector('select'); return 'Budget, poste « ' + txt(n.querySelector('.bud-nom')) + ' » : ' + (s ? s.options[s.selectedIndex].text : txt(n.querySelector('.bud-unique'))); }; }],
      ['.comp-reco', function (n) { return 'Comparatif des vols, ' + txt(n).slice(0, 200); }],
      ['#comparatif tbody tr', function (n) { var td = n.querySelectorAll('td'); return 'Comparatif des vols : ' + txt(td[0]) + ' (' + txt(td[1]) + ', ' + txt(td[2]) + ')'; }, true, 'td'],
      ['#billet tbody tr, #billet-type tbody tr, #billet-couts tbody tr', function (n) { var td = n.querySelectorAll('td'); return 'Prix d’un billet : ' + txt(td[0]) + ' (' + txt(td[1]) + ')'; }, true, 'td'],
      ['.comp-reserves li', function (n) { return 'Comparatif des vols, réserve : ' + txt(n).slice(0, 200); }, true],
      ['.prop', function (n) { return 'Proposition « ' + txt(n.querySelector('h3')) + ' »'; }],
      ['.tab > h2', function (n) { return 'Rubrique « ' + txt(n) + ' »'; }, true],
      ['#budget > h2, #comparatif > h2, .comp-groupe > h3, .bud-groupe', function (n) { return 'Rubrique « ' + txt(n) + ' »'; }, true]
    ];
    cibles.forEach(function (c) {
      document.querySelectorAll(c[0]).forEach(function (n) {
        var hote = c[3] ? n.querySelector(c[3]) : n;
        if (!hote || hote.querySelector(':scope > .comment')) return;
        n.classList.add('commentable');
        hote.appendChild(bouton(c[1](n), c[2]));
      });
    });
  }

  $('chat-fab').addEventListener('click', function () { ouvrirChat(null); });
  $('chat-close').addEventListener('click', fermerChat);
  $('chat-ctx-x').addEventListener('click', function () { A_PROPOS = null; $('chat-ctx').hidden = true; });
  $('chat-form').addEventListener('submit', envoyer);
  $('chat-joindre').addEventListener('click', function () { $('chat-fichier').click(); });
  $('chat-fichier').addEventListener('change', function () {
    var f = this.files && this.files[0]; this.value = '';
    if (!f) return;
    lireFichier(f).then(function (p) { PIECE = p; montrerPiece(); $('chat-input').focus(); })
      .catch(function (e) { bulle('assistant erreur', e.message); });
  });
  $('chat-piece-x').addEventListener('click', function () { PIECE = null; montrerPiece(); });
  $('chat-input').addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); $('chat-form').requestSubmit(); }
  });

  /* ---------- Comparatif des vols (contenu chiffré séparé, facultatif) ---------- */
  var COMPARATIF = null;
  function chargerComparatif() {
    return fetch('/content/comparatif.enc.json', { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('absent'); return r.json(); })
      .then(function (pack) { return dechiffrer(pack, MDP); })
      .then(function (t) { COMPARATIF = JSON.parse(t); safely(function () { rendreComparatif(COMPARATIF); }); })
      .catch(function () { /* pas de comparatif publié */ });
  }
  function rendreComparatif(c) {
    var box = $('comparatif');
    box.textContent = '';
    add(box, el('h2', null, c.titre || 'Comparatif des vols'));
    var meta = el('p', 'lede');
    meta.textContent = 'Aller-retour pour 2 adultes et 3 enfants, ' + (c.dates || '') + '. Relevé le ' + (c.releve || '?') + '.';
    box.appendChild(meta);
    if (c.avertissement) box.appendChild(el('p', 'comp-avert', c.avertissement));
    if (c.recommandation) box.appendChild(add(el('div', 'comp-reco'), el('b', null, 'Recommandation : '), document.createTextNode(c.recommandation)));
    (c.groupes || []).forEach(function (g) {
      var sec = add(el('section', 'comp-groupe'), el('h3', null, g.nom));
      if (g.criteres) sec.appendChild(el('p', 'comp-criteres', g.criteres));
      var wrap = el('div', 'comp-table');
      var t = el('table');
      var cols = g.colonnes || ['Compagnie et cabine', 'Trajet', 'Total 5 pers.', 'Bagage', 'Sièges', 'Flexibilité', 'Embarquement prioritaire', 'Fiabilité'];
      var tr = el('tr'); cols.forEach(function (x) { tr.appendChild(el('th', null, x)); });
      add(t, add(el('thead'), tr));
      var tb = el('tbody');
      (g.lignes || []).forEach(function (l) {
        var r = el('tr', l.best ? 'best' : null);
        [l.offre, l.trajet, l.total, l.bagage, l.sieges, l.flexibilite, l.prioritaire, l.fiabilite].forEach(function (v, i) {
          r.appendChild(el('td', i === 2 ? 'num' : null, v == null ? '—' : String(v)));
        });
        tb.appendChild(r);
      });
      t.appendChild(tb); wrap.appendChild(t); sec.appendChild(wrap);
      box.appendChild(sec);
    });
    if ((c.reserves || []).length) {
      var ul = el('ul', 'comp-reserves');
      c.reserves.forEach(function (x) { ul.appendChild(el('li', null, x)); });
      add(box, el('h3', null, 'Réserves'), ul);
    }
    var srcs = (c.sources || []).filter(function (x) { return x && safeUrl(x.url); });
    if (srcs.length) {
      var p = el('p', 'comp-sources', 'Sources : ');
      srcs.forEach(function (x, i) { if (i) p.appendChild(document.createTextNode(', ')); p.appendChild(link(x.url, x.titre || x.url)); });
      box.appendChild(p);
    }
    box.hidden = false;
    ajouterCommentaires();
  }

  /* ---------- Plan des sièges (page autonome chiffrée, affichée dans un cadre) ---------- */
  var SIEGES = false;
  function chargerSieges() {
    if (SIEGES || !MDP) return; SIEGES = true;
    var box = $('sieges');
    fetch('/content/sieges.enc.json', { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('absent'); return r.json(); })
      .then(function (pack) { return dechiffrer(pack, MDP); })
      .then(function (t) {
        var f = el('iframe', 'sieges-cadre');
        f.title = 'Plan des sièges';
        f.setAttribute('allow', 'clipboard-write');
        f.srcdoc = JSON.parse(t).html;
        // même origine (srcdoc) : la hauteur suit le contenu, sans double barre de défilement
        f.addEventListener('load', function () {
          var d = f.contentDocument, ajuste = function () { f.style.height = d.documentElement.scrollHeight + 'px'; };
          ajuste(); if (window.ResizeObserver) new ResizeObserver(ajuste).observe(d.body);
        });
        box.textContent = ''; box.appendChild(f);
      })
      .catch(function () { SIEGES = false; box.textContent = ''; box.appendChild(el('p', 'err', 'Le plan des sièges n’a pas pu être chargé.')); });
  }

  /* ---------- Budget évolutif (contenu chiffré séparé, facultatif) ---------- */
  var BUDGET = null, CLE_BUDGET = 'budget-choix-v1';
  function chargerBudget() {
    return fetch('/content/budget.enc.json', { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('absent'); return r.json(); })
      .then(function (pack) { return dechiffrer(pack, MDP); })
      .then(function (t) { BUDGET = JSON.parse(t); safely(function () { rendreBudget(BUDGET); }); })
      .catch(function () { /* pas de budget publié */ });
  }
  function euros(n) { return Math.round(n).toLocaleString('fr-FR').replace(/\u202f/g, '\u00a0') + '\u00a0€'; }
  function enEuros(o, taux) {
    if (o.montant == null) return null;
    var f = o.devise && o.devise !== 'EUR' ? 1 / (taux[o.devise] || NaN) : 1;
    return { v: o.montant * f, min: (o.min != null ? o.min : o.montant) * f, max: (o.max != null ? o.max : o.montant) * f };
  }
  function choixBudget() { try { return JSON.parse(localStorage.getItem(CLE_BUDGET)) || {}; } catch (e) { return {}; } }
  function rendreBudget(b) {
    var box = $('budget'); box.textContent = '';
    var choix = choixBudget(), taux = b.taux || {};
    add(box, el('h2', null, b.titre || 'Budget évolutif'));
    box.appendChild(el('p', 'lede', 'Plafond ' + euros(b.plafond) + ' tout compris pour 5. Prix relevés au ' + (b.releve || '?') + '.'));
    if (b.avertissement) box.appendChild(el('p', 'comp-avert', b.avertissement));
    var resume = el('div', 'bud-resume'); box.appendChild(resume);
    var liste = el('div', 'bud-liste'); box.appendChild(liste);
    var lignes = [], groupe = null;
    b.postes.forEach(function (p) {
      if (p.groupe !== groupe) { groupe = p.groupe; liste.appendChild(el('h3', 'bud-groupe', groupe)); }
      var row = el('div', 'bud-poste');
      var tete = el('div', 'bud-tete');
      var nom = el('label', 'bud-nom', p.nom);
      var mt = el('span', 'bud-montant');
      add(tete, nom, mt); row.appendChild(tete);
      var sel = null, opt = function () { return p.options.filter(function (o) { return o.id === (sel ? sel.value : p.options[0].id); })[0] || p.options[0]; };
      if (p.options.length > 1) {
        sel = el('select', 'bud-select'); sel.id = 'bud-' + p.id; nom.htmlFor = sel.id;
        p.options.forEach(function (o) { var x = el('option', null, o.label); x.value = o.id; sel.appendChild(x); });
        sel.value = choix[p.id] && p.options.some(function (o) { return o.id === choix[p.id]; }) ? choix[p.id] : (p.defaut || p.options[0].id);
        sel.addEventListener('change', function () { var c = choixBudget(); c[p.id] = sel.value; try { localStorage.setItem(CLE_BUDGET, JSON.stringify(c)); } catch (e) {} maj(); });
        row.appendChild(sel);
      } else row.appendChild(el('p', 'bud-unique', p.options[0].label));
      var note = el('p', 'bud-note'); row.appendChild(note);
      liste.appendChild(row);
      lignes.push({ p: p, opt: opt, mt: mt, note: note, row: row });
    });
    var reset = el('button', 'btn ghost', 'Revenir aux choix de référence'); reset.type = 'button';
    reset.addEventListener('click', function () { try { localStorage.removeItem(CLE_BUDGET); } catch (e) {} rendreBudget(b); });
    box.appendChild(reset);
    if (taux.source) box.appendChild(el('p', 'comp-sources', 'Conversion : ' + taux.source + '.'));
    function maj() {
      var tot = 0, tmin = 0, tmax = 0, nc = [], paye = 0;
      lignes.forEach(function (l) {
        var o = l.opt(), e = enEuros(o, taux);
        l.row.classList.toggle('nc', !e);
        if (e) {
          tot += e.v; tmin += e.min; tmax += e.max;
          if (o.paye) paye += e.v;
          l.mt.textContent = (e.min !== e.max ? euros(e.min) + ' – ' + euros(e.max) : (o.devise && o.devise !== 'EUR' ? '≈\u00a0' : '') + euros(e.v));
        } else { l.mt.textContent = 'Non chiffré'; nc.push(l.p.nom); }
        if (o.incomplet) nc.push(o.incomplet[0].toUpperCase() + o.incomplet.slice(1));
        var t = [];
        if (o.devise && o.devise !== 'EUR' && o.montant != null) t.push(o.montant.toLocaleString('fr-FR', { minimumFractionDigits: 2 }) + '\u00a0' + o.devise + '.');
        if (o.note) t.push(o.note);
        if (o.fiabilite) t.push('Fiabilité : ' + o.fiabilite + '.');
        l.note.textContent = t.join(' ');
      });
      resume.textContent = '';
      var reste = b.plafond - tot, rmin = b.plafond - tmax, rmax = b.plafond - tmin;
      var fourch = function (a, z) { return Math.round(a) === Math.round(z) ? euros(a) : euros(a) + ' – ' + euros(z); };
      add(resume,
        add(el('div', 'bud-kpi'), el('span', null, 'Total chiffré'), el('b', null, fourch(tmin, tmax))),
        paye ? add(el('div', 'bud-kpi'), el('span', null, 'dont déjà payé'), el('b', null, euros(paye))) : null,
        paye ? add(el('div', 'bud-kpi'), el('span', null, 'dont estimé'), el('b', null, fourch(tmin - paye, tmax - paye))) : null,
        add(el('div', 'bud-kpi ' + (rmin < 0 ? 'neg' : 'pos')), el('span', null, nc.length ? 'Budget restant, avant les postes non chiffrés' : 'Budget restant'), el('b', null, fourch(rmin, rmax))));
      if (nc.length) {
        var p = el('div', 'bud-nc');
        add(p, el('b', null, nc.length + ' poste' + (nc.length > 1 ? 's' : '') + ' non chiffré' + (nc.length > 1 ? 's' : '') + ', à déduire encore : '));
        p.appendChild(document.createTextNode(nc.join(' ; ') + '.'));
        resume.appendChild(p);
      }
      var bar = el('div', 'bud-barre'); var fill = el('span');
      fill.style.width = Math.min(100, Math.max(0, tot / b.plafond * 100)) + '%'; if (reste < 0) fill.className = 'neg';
      bar.appendChild(fill); resume.appendChild(bar);
    }
    maj();
    box.hidden = false;
    ajouterCommentaires();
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
        MDP = pwd;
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
