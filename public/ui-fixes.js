/* Belvédère CRM – corrections d'interface : sélecteurs, agendas, dates, recherches et filtres.
   Chargé en dernier dans app.html. Idempotent : peut être exécuté plusieurs fois sans effet de bord. */
(function () {
  'use strict';

  /* ---------- Données de référence ---------- */
  // Tous les agendas (employés) du centre.
  var AGENDAS = ['FAT Fat', 'JENDOUBI Raoua', 'KALIA Haithem', 'MEZGHENNI Oumayma', 'SOMAI Myriam', 'ZARAI Nour'];
  var MODES = ['Espèce', 'Chèque', 'Chèque différé', 'TPE', 'Virement', 'CB', 'Avoir comptable', 'Bon', 'Offert'];
  var JOURS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
  var TVA = ['19,00%', '19,60%', '5,50%'];
  var CABINES = ['Presso', 'Thermosudation', '4 en 1', 'Cryo + bilan', 'Depil / radio fréquence/ cavitation'];
  var PAYS = ['Tunisie', 'France', 'Algérie', 'Maroc', 'Libye', 'Italie', 'Allemagne', 'Belgique', 'Canada', 'Autre'];
  var INDICATIFS = ['+216 Tunisie', '+33 France', '+213 Algérie', '+212 Maroc', '+218 Libye', '+39 Italie', '+49 Allemagne', '+32 Belgique', '+1 Canada'];
  var PROVENANCES = ['connaissance', 'Convention BH bank', 'convention MAE', 'convention OACA', 'Facebook', 'Foire', 'Formulaire Site Internet', 'Google', 'Google Ads', 'Instagram', 'Média Radio', 'Non définit', 'Parrainage', 'Passager', 'Pub presse', 'Réabonnement', 'recommandation', 'rencontre évènement', 'Télémarketing'];
  var AGES = (function () { var a = []; for (var i = 18; i <= 89; i++) a.push(i + ' ans'); a.push('90 ans et +'); return a; })();
  var TAILLES = (function () { var a = []; for (var i = 140; i <= 190; i++) a.push(String(i)); a.push('190+'); return a; })();
  var HORAIRES = (function () { var a = []; for (var h = 7; h <= 21; h++) { a.push(p2(h) + ':00'); a.push(p2(h) + ':30'); } return a; })();
  var DUREES = (function () { var a = []; for (var m = 5; m <= 240; m += 5) a.push(m < 60 ? m + ' min' : Math.floor(m / 60) + 'h' + (m % 60 ? p2(m % 60) : '')); return a; })();

  function p2(n) { return n < 10 ? '0' + n : String(n); }
  function norm(s) { return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ''); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  /* ---------- Listes d'options selon le libellé du champ ---------- */
  // Retourne la liste d'options (sans le texte d'invite) ou null si le libellé n'est pas reconnu.
  function optionsFor(label) {
    var l = String(label || '').toLowerCase();
    var plural = /^(tous|toutes)\b/.test(l.trim());
    if (/collaborateur|employ|agenda|praticien/.test(l)) return AGENDAS;
    if (/indicatif/.test(l)) return INDICATIFS;
    if (/provenance|instagram/.test(l)) return PROVENANCES;
    if (/^tunisie$|pays/.test(l.trim())) return PAYS;
    if (/\btva\b|taux de tva/.test(l)) return TVA;
    if (/a appliquer|uniquement pour les prestations/.test(l)) return ['Aux produits et prestations', 'Uniquement aux produits', 'Uniquement pour les prestations'];
    if (/type de notification/.test(l)) return ['Information', 'Alerte', 'Promotion', 'Rappel'];
    if (/durée d.affichage/.test(l)) return ['5 secondes', '10 secondes', '30 secondes', '1 minute', '1 jour', '1 semaine'];
    if (/durée/.test(l) && !/réelle/.test(l)) return DUREES;
    if (/paiement|règlement|mode/.test(l) && !/modif/.test(l)) return MODES;
    if (/cabine/.test(l)) return CABINES;
    if (/horaire|heure/.test(l)) return HORAIRES;
    if (/semaine commence|^lundi$|jour/.test(l)) return JOURS;
    if (/âge du client|age du client/.test(l)) return AGES;
    if (/tranche d.âge|tranche d.age|non défini$|non definit/.test(l)) return ['Non définit', '18 à 29 ans', '30 à 39 ans', '40 à 49 ans', '50 à 59 ans', '60 ans et +'];
    if (/taille du client/.test(l)) return TAILLES;
    if (/activité/.test(l)) return ['Travail debout', 'Travail assis', 'Inactive', 'En arrêt', 'Enceinte', 'Etudiante'];
    if (/envie de mincir|objectif minceur/.test(l)) return ['Immédiate', 'En moins de 3 mois', 'De 3 à 6 mois', 'Plus de 6 mois'];
    if (/objectif taille/.test(l)) return ['- 1 taille', '- 2 tailles', '- 3 tailles', '- 4 tailles'];
    if (/objectif poids/.test(l)) return ['- 5 Kg', '- 10 Kg', '- 15 Kg', '- 20 Kg', '- 25 Kg', '- 30 Kg'];
    if (/objectif silhouette/.test(l)) return ['Haut du corps', 'Bas du corps', 'Les 2'];
    if (/objectif peau/.test(l)) return ['Fermeté', 'Cellulite', 'Volume'];
    if (/^client$|statut/.test(l.trim())) return ['Prospect'];
    if (/niveau|rôle|accréditation/.test(l)) return ['Employé', 'Marketing', 'Administrateur'];
    void plural;
    return null;
  }

  function labelOf(sel) {
    var a = sel.getAttribute('aria-label');
    if (a && a.trim()) return a.replace(/<[^>]*>/g, '').trim();
    var o = sel.options[0];
    return o ? (o.textContent || o.value || '').trim() : '';
  }

  /* ---------- 1. Sélecteurs vides ---------- */
  function fillSelects(root) {
    $$('select', root).forEach(function (sel) {
      if (sel.dataset.uifx === '1') return;
      if (/^(cli|fu)-origin$/.test(sel.id) || sel.id === 'fp_pres' || sel.id === 'fac_employee') return; // remplis par leur propre logique
      if (sel.options.length > 1) { ensureAgendas(sel); sel.dataset.uifx = '1'; return; }
      var label = labelOf(sel);
      var list = optionsFor(label);
      if (!list) return;
      var first = sel.options[0];
      var placeholder = first ? (first.textContent || '').trim() : '';
      if (!placeholder || /instagram/i.test(label)) placeholder = '-- Sélectionner --';
      var current = /instagram/i.test(label) ? 'Instagram' : '';
      var prefix = /^(tous|toutes)\b/i.test(placeholder) ? [] : [];
      sel.innerHTML = '';
      [placeholder].concat(prefix, list).forEach(function (t, i) {
        var o = document.createElement('option');
        o.value = i === 0 && /^--/.test(t) ? '' : t; o.textContent = t; sel.appendChild(o);
      });
      if (current) sel.value = current;
      sel.dataset.uifx = '1';
    });
  }

  // Si une liste d'employés existe déjà mais n'a pas tous les agendas, on complète.
  function ensureAgendas(sel) {
    var texts = [].map.call(sel.options, function (o) { return o.textContent.trim(); });
    var isAgenda = /employ|collaborateur|agenda/i.test(sel.getAttribute('aria-label') || sel.id || '') ||
      (texts.some(function (t) { return AGENDAS.indexOf(t) > -1; }) && texts.length <= 9 && !texts.some(function (t) { return /prestation|produit/i.test(t); }));
    if (!isAgenda) return;
    AGENDAS.forEach(function (n) {
      if (texts.indexOf(n) === -1) { var o = document.createElement('option'); o.value = n; o.textContent = n; sel.appendChild(o); }
    });
  }

  /* ---------- 2. Faux sélecteurs (div) -> vrais <select> ---------- */
  function realizeFakeSelects(root) {
    $$('div.in.sl', root).forEach(function (d) {
      if (d.children.length || d.dataset.uifx === '1') return;
      var txt = (d.textContent || '').trim();
      if (!/^--|^Toutes? |^Tous |^Uniquement/.test(txt)) return;
      var list = optionsFor(txt);
      if (!list) return;
      var sel = document.createElement('select');
      sel.className = 'in sl legacy-select';
      sel.setAttribute('aria-label', txt);
      var o0 = document.createElement('option'); o0.value = ''; o0.textContent = txt; sel.appendChild(o0);
      list.forEach(function (t) { var o = document.createElement('option'); o.value = t; o.textContent = t; sel.appendChild(o); });
      sel.dataset.uifx = '1';
      d.replaceWith(sel);
    });
  }

  /* ---------- 3. Champs de date ---------- */
  var DATE_PLACEHOLDER = /date au format|jj\/mm\/aaaa/i;
  function realizeDateInputs(root) {
    $$('input[type="text"],input:not([type])', root).forEach(function (i) {
      if (i.dataset.uifx === '1' || i.id === 'fac_date') return;
      if (DATE_PLACEHOLDER.test(i.placeholder || '') && !/^Date JJ/.test(i.placeholder)) {
        i.type = 'date'; i.placeholder = ''; i.dataset.uifx = '1';
        i.style.colorScheme = 'dark';
      }
    });
  }
  function frToIso(s) { var m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s); return m ? m[3] + '-' + m[2] + '-' + m[1] : ''; }
  function isoToFr(s) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; }
  function dateInput(iso, key) {
    var i = document.createElement('input');
    i.type = 'date'; i.value = iso; i.dataset.uifx = '1';
    if (key) i.setAttribute('data-audit-filter', key);
    i.style.cssText = 'background:#2a2a2a;border:1px solid #555;color:#eee;padding:6px;color-scheme:dark;font:inherit;height:32px;box-sizing:border-box';
    return i;
  }
  function realizeFakeDates(root) {
    // a) paires  .kl "▦ Période du" + .kv "dd/mm/yyyy"  (en-têtes de listes)
    $$('.kv', root).forEach(function (kv) {
      if (kv.children.length || kv.dataset.uifx === '1') return;
      var iso = frToIso((kv.textContent || '').trim());
      var prev = kv.previousElementSibling;
      if (!iso || !prev || !/▦/.test(prev.textContent || '')) return;
      var isTo = /\bAu\b/.test(prev.textContent);
      var inView = kv.closest('#v-lf');
      kv.textContent = '';
      kv.appendChild(dateInput(iso, inView ? (isTo ? 'to' : 'from') : ''));
      kv.dataset.uifx = '1';
      kv.style.padding = '0';
    });
    // b) pastilles  "▦ Période du   dd/mm/yyyy"
    $$('span.in', root).forEach(function (sp) {
      if (sp.children.length || sp.dataset.uifx === '1') return;
      var m = /^▦\s*(Période du|Au|Du)?\s*(\d{2}\/\d{2}\/\d{4})$/.exec((sp.textContent || '').replace(/\u00a0/g, ' ').trim());
      if (!m) return;
      sp.textContent = '';
      var lab = document.createElement('span'); lab.textContent = (m[1] || '') + ' ';
      sp.appendChild(lab);
      var inp = dateInput(frToIso(m[2]), '');
      inp.style.height = '28px';
      sp.appendChild(inp);
      sp.dataset.uifx = '1';
    });
    // c) filtre texte "Date JJ/MM/AAAA" -> vrai champ date
    $$('input[data-audit-filter="date"]', root).forEach(function (i) {
      if (i.dataset.uifx === '1') return;
      i.type = 'date'; i.placeholder = ''; i.dataset.uifx = '1'; i.style.colorScheme = 'dark';
    });
  }

  /* ---------- 4. Filtres de la liste des factures / planning ---------- */
  function swapFilterInputForSelect(root, key, placeholder, list) {
    $$('input[data-audit-filter="' + key + '"]', root).forEach(function (inp) {
      if (inp.dataset.uifx === '1') return;
      var sel = document.createElement('select');
      sel.setAttribute('data-audit-filter', key);
      sel.setAttribute('aria-label', placeholder);
      sel.style.cssText = inp.style.cssText;
      var o0 = document.createElement('option'); o0.value = ''; o0.textContent = placeholder; sel.appendChild(o0);
      list.forEach(function (t) { var o = document.createElement('option'); o.value = t; o.textContent = t; sel.appendChild(o); });
      sel.dataset.uifx = '1';
      inp.replaceWith(sel);
    });
  }
  function upgradeAuditFilters(root) {
    swapFilterInputForSelect(root, 'employee', 'Tous les employés (agendas)', AGENDAS);
    swapFilterInputForSelect(root, 'payment', 'Tous les paiements', MODES);
    swapFilterInputForSelect(root, 'status', 'Tous les statuts', ['Soldé', 'Impayé']);
    // Champ « FACTURE N° » éditable en div -> vrai champ de recherche
    $$('.v .in[contenteditable="true"]', root).forEach(function (d) {
      if (d.dataset.uifx === '1' || d.children.length) return;
      var t = (d.textContent || '').trim();
      if (!/^Entrez le numéro de référence/.test(t)) return;
      var i = document.createElement('input');
      i.type = 'search'; i.className = 'in'; i.placeholder = t; i.dataset.uifx = '1';
      i.setAttribute('data-audit-filter', 'invoice2');
      i.style.cssText = d.style.cssText + ';color:#eee;background:#2a2a2a;border:1px solid #555;padding:0 10px;min-height:34px';
      d.replaceWith(i);
    });
  }

  function parseFrDates(text) {
    var out = [], re = /(\d{2})\/(\d{2})\/(\d{4})/g, m;
    while ((m = re.exec(text))) out.push(m[3] + '-' + m[2] + '-' + m[1]);
    return out;
  }

  // Remplace auditApplyFilters (qui ne gérait que <table>) par une version qui gère aussi les listes en grille.
  function applyFilters() {
    var root = document.querySelector('.v.on') || document;
    var fs = $$('[data-audit-filter]', root);
    if (!fs.length) return;
    var f = {};
    fs.forEach(function (x) { f[x.getAttribute('data-audit-filter')] = (x.value || '').trim(); });

    var rows = [];
    var table = root.querySelector('table');
    if (table) {
      $$('tbody tr', table).forEach(function (tr) { rows.push({ text: tr.innerText || '', els: [tr] }); });
    } else {
      var grid = $$('.gt', root).sort(function (a, b) { return b.children.length - a.children.length; })[0];
      if (!grid) return;
      var cols = getComputedStyle(grid).gridTemplateColumns.split(/\s+/).filter(Boolean).length || 1;
      var kids = [].slice.call(grid.children);
      for (var i = cols; i + cols <= kids.length + 0; i += cols) {
        var cells = kids.slice(i, i + cols);
        rows.push({ text: cells.map(function (c) { return c.innerText || c.textContent || ''; }).join(' | '), els: cells });
      }
    }

    var q1 = norm(f.invoice), q2 = norm(f.invoice2), emp = norm(f.employee), pay = norm(f.payment), cli = norm(f.client);
    var st = norm(f.status), dEq = f.date || '', dFrom = f.from || '', dTo = f.to || '';
    rows.forEach(function (r) {
      var t = norm(r.text), ok = true;
      if (q1 && t.indexOf(q1) < 0) ok = false;
      if (q2 && t.indexOf(q2) < 0) ok = false;
      if (emp && t.indexOf(emp) < 0) ok = false;
      if (pay && t.indexOf(pay) < 0) ok = false;
      if (cli && t.indexOf(cli) < 0) ok = false;
      if (st) {
        var solde = r.text.indexOf('✔') > -1 || /sold[eé]e?\b|pay[ée]e/i.test(r.text);
        var impaye = r.text.indexOf('⊗') > -1 || /impay/i.test(r.text);
        if (/^sold/.test(st) && !(solde && !impaye)) ok = false;
        else if (/^impay/.test(st) && !impaye) ok = false;
        else if (!/^sold|^impay/.test(st) && t.indexOf(st) < 0) ok = false;
      }
      if (dEq || dFrom || dTo) {
        var ds = parseFrDates(r.text), d0 = ds[0] || '';
        if (dEq && ds.indexOf(dEq) < 0) ok = false;
        if (dFrom && (!d0 || d0 < dFrom)) ok = false;
        if (dTo && (!d0 || d0 > dTo)) ok = false;
      }
      r.els.forEach(function (e) { e.style.display = ok ? '' : 'none'; });
    });
  }
  window.auditApplyFilters = applyFilters;
  ['input', 'change'].forEach(function (ev) {
    document.addEventListener(ev, function (e) {
      if (e.target && e.target.matches && e.target.matches('[data-audit-filter]')) applyFilters();
    });
  });


  /* ---------- 4 bis. Filtre « Type prestation » de la liste des prestations ---------- */
  var PR_TYPES = ['Epilation radicale', 'Esthetique', 'Minceur', 'Rejuvenation', 'Silhouette', 'Visage'];
  var PR_ALL = 'Tout les types';
  var prType = '', prQuery = '';
  var PR_SEARCH = 'Entrer un mot clé et choisissez dans la liste';
  function prSearchInput() { return document.querySelector('#v-pr input[data-pr-search]'); }
  function prTypeSelect() { return document.querySelector('#v-pr select[aria-label="' + PR_ALL + '"]'); }
  function prTypeList() {
    var list = PR_TYPES.slice(), seen = list.map(norm);
    var items = window.PRM && window.PRM.items;
    (Array.isArray(items) ? items : []).forEach(function (x) {
      var t = String((x && x.type) || '').trim();
      if (t && seen.indexOf(norm(t)) < 0) { seen.push(norm(t)); list.push(t); }
    });
    return list;
  }
  // Affiche uniquement les prestations du type choisi (toutes si « Tout les types »).
  function applyPrestationFilter() {
    var grid = document.querySelector('#v-pr .gt');
    if (!grid) return;
    var kids = [].slice.call(grid.children);
    var cols = kids.filter(function (k) { return k.tagName === 'B'; }).length;
    if (!cols) return;
    var want = norm(prType), words = String(prQuery).split(/\s+/).map(norm).filter(Boolean);
    for (var i = cols; i + cols <= kids.length; i += cols) {
      var show = !want || norm(kids[i + 1].textContent) === want;
      // Recherche rapide : mot clé cherché dans le type, le libellé, la durée, le nombre de séances et le prix.
      if (show && words.length) {
        var hay = norm(kids.slice(i + 1, i + 6).map(function (c) { return c.textContent; }).join(' '));
        show = words.every(function (w) { return hay.indexOf(w) > -1; });
      }
      for (var j = i; j < i + cols; j++) kids[j].style.display = show ? '' : 'none';
    }
  }
  // Le bandeau « RECHERCHE RAPIDE » (simple texte à l'origine) devient un vrai champ de saisie.
  function fixPrestationSearch() {
    $$('#v-pr div.in').forEach(function (d) {
      if (d.children.length || (d.textContent || '').trim() !== PR_SEARCH) return;
      var i = document.createElement('input');
      i.type = 'search'; i.className = 'in legacy-input'; i.placeholder = PR_SEARCH; i.autocomplete = 'off';
      i.setAttribute('data-pr-search', '1'); i.setAttribute('aria-label', 'Recherche rapide');
      i.style.cssText = d.style.cssText;
      i.value = prQuery;
      d.replaceWith(i);
    });
  }
  document.addEventListener('input', function (e) {
    if (e.target && e.target === prSearchInput()) { prQuery = e.target.value; applyPrestationFilter(); }
  });
  function fixPrestationFilter() {
    fixPrestationSearch();
    var sel = prTypeSelect();
    if (!sel) return;
    var list = prTypeList();
    if (sel.dataset.prTypes !== list.join('|')) {
      sel.innerHTML = '';
      [PR_ALL].concat(list).forEach(function (t, i) {
        var o = document.createElement('option');
        o.value = i === 0 ? '' : t; o.textContent = t; sel.appendChild(o);
      });
      sel.dataset.prTypes = list.join('|');
      sel.dataset.uifx = '1';
      sel.value = list.indexOf(prType) > -1 ? prType : '';
      prType = sel.value;
    }
    applyPrestationFilter();
  }
  document.addEventListener('change', function (e) {
    if (e.target && e.target === prTypeSelect()) { prType = e.target.value; applyPrestationFilter(); }
  });
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('#v-pr .bn');
    var sel = b && /Filtrer la recherche/.test(b.textContent || '') ? prTypeSelect() : null;
    if (sel) { prType = sel.value; applyPrestationFilter(); }
  });

  /* ---------- 6. Autorisations des employés ---------- */
  var styleTag = document.createElement('style');
  styleTag.textContent =
    '.perm-preset{background:#1b4a5a;border:1px solid #3a8ea3;color:#fff;padding:4px 10px;cursor:pointer;font:12px Roboto,Arial}' +
    '.perm-preset:hover{background:#25677c}' +
    '.perm-row .fd label{margin-right:16px;cursor:pointer}' +
    '.perm-no-invoices_edit .kic[data-ic="1"],.perm-no-invoices_edit .kic[data-ic="2"]{display:none!important}' +
    '.perm-hidden{display:none!important}';
  document.head.appendChild(styleTag);

  function PERMS() { return window.RELOOKING_PERMS; }
  function me() { var u = window.RELOOKING_USER; return u && u.role !== 'admin' ? u : null; }

  // Active les profils rapides et la logique « parent refusé → enfant refusé » sur les formulaires d'employé.
  function bindPermForms() {
    if (!PERMS()) return;
    $$('#rh-modal, #v-rh section.p').forEach(function (c) { if (c.querySelector('.perm-row')) PERMS().bind(c); });
  }

  // Employé sans « agendas de tous » : il ne voit que son agenda.
  function lockAgendas() {
    var u = me(); if (!u || !u.permissions || u.permissions.planning_all) return;
    var sel = document.getElementById('ps-emp');
    if (!sel) return;
    [].slice.call(sel.options).forEach(function (o) { if (o.value !== u.employeeName) o.remove(); });
    if (sel.options.length && sel.value !== u.employeeName) sel.value = u.employeeName;
    sel.disabled = true;
  }

  // Cache les liens de sous-menu vers des écrans non autorisés.
  function hideForbiddenLinks() {
    var u = me(); if (!u || !PERMS()) return;
    $$('#tb3 a').forEach(function (a) {
      var key = norm((a.textContent || '').replace(/^[^A-Za-zÀ-ÿ]+/, '')).replace(/[^a-z\-]/g, ' ');
      var label = (a.textContent || '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^[^a-z]+/, '');
      var view = PERMS().LABEL_VIEW[label];
      void key;
      a.classList.toggle('perm-hidden', Boolean(view) && !PERMS().canView(view, u.permissions || {}, false));
    });
  }

  // Le bouton « Enregistrer » du formulaire d'ajout (page Ressources humaines) enregistre vraiment l'employé.
  document.addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('.rh-create');
    var sec = btn && btn.closest('#v-rh section.p');
    if (!sec || typeof window.api !== 'function' || !PERMS()) return;
    e.stopImmediatePropagation(); e.preventDefault();
    var lines = $$('.fr', sec);
    function row(label) {
      return lines.filter(function (r) {
        var lb = r.querySelector('.lb'); if (!lb) return false;
        return lb.textContent.replace('(requis)', '').trim().toLowerCase().indexOf(label.toLowerCase()) === 0 && !r.classList.contains('perm-row');
      })[0];
    }
    function val(label, exact) {
      var r = lines.filter(function (x) {
        var lb = x.querySelector('.lb'); if (!lb || x.classList.contains('perm-row')) return false;
        var t = lb.textContent.replace('(requis)', '').trim().toLowerCase();
        return exact ? t === label.toLowerCase() : t.indexOf(label.toLowerCase()) === 0;
      })[0];
      var i = r && r.querySelector('input:not([type=radio]),select');
      return i ? String(i.value || '').trim() : '';
    }
    void row;
    var role = val('Niveau'), perms = PERMS().collect(sec);
    var sexeChecked = sec.querySelector('input[data-emp-sex]:checked');
    var colorHex = sec.querySelector('[data-emp-color-hex]'), colorPick = sec.querySelector('[data-emp-color]');
    var colorVal = colorHex && /^#[0-9a-fA-F]{6}$/.test(colorHex.value.trim()) ? colorHex.value.trim() : (colorPick ? colorPick.value : '');
    var body = {
      name: (val('Nom', true) + ' ' + val('Prénom', true)).trim(),
      login: val('Login', true), password: val('Mot de passe', true),
      role: /^(Employé|Marketing|Administrateur)$/.test(role) ? role : 'Employé',
      color: colorVal || val('Couleur') || '#1a2fa0', sex: sexeChecked ? sexeChecked.value : '', end: val('Date de fin'),
      planning: perms.planning, billing: perms.billing, charts: perms.charts, online: perms.onlineSale, perms: perms
    };
    if (!body.name || !body.login || body.password.length < 8) { alert('Le nom, le prénom, le login et un mot de passe de 8 caractères minimum sont obligatoires.'); return; }
    window.api('/api/auth/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function () { alert('Employé enregistré.'); location.reload(); })
      .catch(function () { alert('Impossible d’enregistrer cet employé ou login déjà utilisé.'); });
  }, true);

  /* ---------- 5. Orchestration ---------- */
  function enhance() {
    var root = document.getElementById('a') || document.body;
    try { realizeFakeSelects(root); } catch (e) { console.warn('ui-fixes fake selects', e); }
    try { fillSelects(root); } catch (e) { console.warn('ui-fixes selects', e); }
    try { realizeDateInputs(root); } catch (e) { console.warn('ui-fixes dates', e); }
    try { realizeFakeDates(root); } catch (e) { console.warn('ui-fixes fake dates', e); }
    try { upgradeAuditFilters(root); } catch (e) { console.warn('ui-fixes filters', e); }
    try { fixPrestationFilter(); } catch (e) { console.warn('ui-fixes prestations', e); }
    try { bindPermForms(); lockAgendas(); hideForbiddenLinks(); } catch (e) { console.warn('ui-fixes perms', e); }
    // La fonction filtre ne doit pas masquer les lignes déjà filtrées après re-rendu : on réapplique.
    var any = document.querySelector('.v.on [data-audit-filter]');
    if (any) applyFilters();
  }
  var timer = null;
  function schedule() { clearTimeout(timer); timer = setTimeout(enhance, 80); }

  function start() {
    enhance();
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
    var g = window.go;
    if (typeof g === 'function' && !g.__uifx) {
      var wrapped = function () { var r = g.apply(this, arguments); schedule(); return r; };
      wrapped.__uifx = true;
      window.go = wrapped;
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
