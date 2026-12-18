/* Belvédère CRM – catalogue des autorisations par employé.
   Un seul fichier, utilisé côté serveur (require) et côté navigateur (window.RELOOKING_PERMS).
   Règle : un employé ne peut accéder qu'aux fonctionnalités explicitement autorisées.
   Un administrateur a toujours tous les droits. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RELOOKING_PERMS = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // def : valeur par défaut si rien n'est enregistré (true, false, ou clé d'une autre autorisation dont on hérite → compatibilité avec l'existant)
  // dep : autorisation parente obligatoire (si elle est refusée, celle-ci l'est aussi)
  // legacy : nom du champ historique dans le formulaire (planning, billing, charts, online)
  // views : écrans de l'application qui exigent cette autorisation
  var CATALOG = [
    { group: 'Planning et rendez-vous', items: [
      { key: 'planning', label: 'Planification RDV', required: true, legacy: 'planning', hint: 'Accès au planning (semaine, liste) et prise de rendez-vous', views: ['ps', 'pl'] },
      { key: 'planning_all', label: 'Voir les agendas de tous les employés', dep: 'planning', def: 'planning', hint: 'Sinon : uniquement son propre agenda', views: ['pj', 'pe'] },
      { key: 'planning_cancel', label: 'Annuler / supprimer un rendez-vous', dep: 'planning', def: 'planning', hint: '', views: [] }
    ] },
    { group: 'Clients', items: [
      { key: 'clients_view', label: 'Consulter les fiches clients', def: true, hint: 'Liste des clients, programme minceur, suivi', views: ['cli', 'cpm', 'csu'] },
      { key: 'clients_edit', label: 'Créer / modifier / fusionner un client', dep: 'clients_view', def: true, hint: '', views: ['ccr', 'cfi', 'cfu'] }
    ] },
    { group: 'Facturation', items: [
      { key: 'billing', label: 'Edition de facture', required: true, legacy: 'billing', hint: 'Créer une facture et encaisser un règlement', views: ['fac', 'fd1', 'fd2', 'fd857', 'fd860'] },
      { key: 'invoices_list', label: 'Liste des factures, impayés et avoirs', dep: 'billing', def: 'billing', hint: '', views: ['lf', 'ns', 'av', 'fxv'] },
      { key: 'invoices_edit', label: 'Modifier / annuler une facture, faire un avoir', dep: 'billing', def: 'billing', hint: '', views: ['fxe', 'fxa', 'fxd'] }
    ] },
    { group: 'Caisse et trésorerie', items: [
      { key: 'cash', label: 'Caisse et trésorerie', dep: 'billing', def: 'billing', hint: 'Caisse du jour/mois, mouvements de caisse et trésorerie', views: ['cj', 'cm', 'dc', 'ca', 'mc', 'de', 'ec'] }
    ] },
    { group: 'Statistiques', items: [
      { key: 'charts', label: 'Affichage des graphiques', required: true, legacy: 'charts', hint: 'Statistiques, analyses et suivis', views: ['sprov', 'sstat', 'sfac', 'senc', 'sana', 'spre', 'semp', 'sca', 'snc', 'scc'] }
    ] },
    { group: 'Marketing et vente internet', items: [
      { key: 'onlineSale', label: 'Vendeur internet Produits', legacy: 'online', hint: 'Produits et promotions', views: ['prd', 'prm'] }
    ] }
  ];

  // Écrans accessibles à tout employé connecté.
  var FREE_VIEWS = ['dash', 'notif', 'fid'];

  // Libellé du sous-menu -> écran (pour masquer les liens interdits).
  var LABEL_VIEW = {
    'planning journee': 'pj', 'planning par employe': 'pe', 'planning semaine': 'ps', 'liste des rendez-vous': 'pl',
    'liste des factures': 'lf', 'facturer': 'fac', 'non soldees': 'ns', 'avoirs': 'av',
    'caisse du jour': 'cj', 'caisse du mois': 'cm', 'detail caisse du mois': 'dc', 'ca du mois': 'ca', 'mouvement caisse': 'mc', 'detail especes': 'de', 'ecritures comptables': 'ec',
    'creer un client': 'ccr', 'liste des clients': 'cli', 'programme minceur': 'cpm', 'suivi de client': 'csu', 'fusion de client': 'cfu',
    'produits': 'prd', 'promotions': 'prm', 'gestion des horaires': 'hor'
  };

  function items() { var a = []; CATALOG.forEach(function (g) { g.items.forEach(function (i) { a.push(i); }); }); return a; }
  function keys() { return items().map(function (i) { return i.key; }); }
  function byKey(k) { return items().filter(function (i) { return i.key === k; })[0]; }

  // Calcule l'objet complet des autorisations à partir de la ligne utilisateur (colonnes historiques + perms_json).
  function resolve(row) {
    row = row || {};
    var stored = {};
    try { stored = typeof row.perms_json === 'string' ? JSON.parse(row.perms_json || '{}') : (row.perms_json || {}); } catch (e) { stored = {}; }
    if (!stored || typeof stored !== 'object') stored = {};
    var out = {
      planning: Boolean(row.can_schedule == null ? true : row.can_schedule),
      billing: Boolean(row.can_bill == null ? false : row.can_bill),
      charts: Boolean(row.can_chart == null ? false : row.can_chart),
      onlineSale: Boolean(row.can_online_sale == null ? false : row.can_online_sale)
    };
    items().forEach(function (i) {
      if (i.legacy) return;
      if (Object.prototype.hasOwnProperty.call(stored, i.key)) out[i.key] = Boolean(stored[i.key]);
      else out[i.key] = i.def === true ? true : (typeof i.def === 'string' ? Boolean(out[i.def]) : false);
    });
    items().forEach(function (i) { if (i.dep && !out[i.dep]) out[i.key] = false; });
    if (row.role === 'admin') keys().forEach(function (k) { out[k] = true; });
    return out;
  }

  // Transforme les données reçues du formulaire en colonnes + JSON. Retourne null si aucune autorisation n'est fournie.
  function fromInput(data) {
    var p = data && data.perms;
    if (!p || typeof p !== 'object') return null;
    var clean = {};
    keys().forEach(function (k) { clean[k] = Boolean(p[k]); });
    items().forEach(function (i) { if (i.dep && !clean[i.dep]) clean[i.key] = false; });
    return {
      can_schedule: clean.planning ? 1 : 0, can_bill: clean.billing ? 1 : 0,
      can_chart: clean.charts ? 1 : 0, can_online_sale: clean.onlineSale ? 1 : 0,
      perms_json: JSON.stringify(clean)
    };
  }

  function canView(view, perms, isAdmin) {
    if (isAdmin) return true;
    if (FREE_VIEWS.indexOf(view) > -1) return true;
    var need = items().filter(function (i) { return i.views.indexOf(view) > -1; });
    if (!need.length) return false; // écrans d'administration : réservés à l'administrateur
    return need.every(function (i) { return Boolean(perms && perms[i.key]); });
  }

  /* ----- Partie navigateur : génération du HTML des formulaires ----- */
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  function radioRow(i, on) {
    var name = 'rh-perm-' + i.key + '-' + Math.random().toString(36).slice(2, 7);
    var legacy = '';
    return '<div class="fr perm-row" data-perm-row="' + i.key + '"><div class="lb">' + esc(i.label) + (i.required ? '<i class="rq">(requis)</i>' : '') +
      (i.hint ? '<small style="display:block;font-weight:400;opacity:.7;font-size:11px;line-height:13px">' + esc(i.hint) + '</small>' : '') + '</div>' +
      '<div class="fd"><label><input type="radio" name="' + name + '" data-perm="' + i.key + '"' + legacy + ' value="0"' + (on ? '' : ' checked') + '>Non</label>' +
      '<label><input type="radio" name="' + name + '" data-perm="' + i.key + '"' + legacy + ' value="1"' + (on ? ' checked' : '') + '>Oui</label></div></div>';
  }

  // HTML complet de la liste des autorisations, groupée. perms : objet actuel (ou défauts pour un nouvel employé).
  function rowsHtml(perms) {
    perms = perms || defaultsForNew();
    var h = '<div class="perm-tools" style="display:flex;gap:6px;flex-wrap:wrap;margin:8px 0;align-items:center"><b style="font-size:12px">Profil rapide :</b>' +
      '<button type="button" class="perm-preset" data-preset="none">Aucun accès</button>' +
      '<button type="button" class="perm-preset" data-preset="reception">Accueil</button>' +
      '<button type="button" class="perm-preset" data-preset="esthe">Esthéticienne</button>' +
      '<button type="button" class="perm-preset" data-preset="all">Tout autoriser</button></div>';
    CATALOG.forEach(function (g) {
      h += '<div class="perm-group" style="margin:10px 0 2px;padding:4px 8px;background:#10303c;color:#cfe8f1;font:700 14px Roboto,Arial;text-transform:uppercase">' + esc(g.group) + '</div>';
      g.items.forEach(function (i) { h += radioRow(i, Boolean(perms[i.key])); });
    });
    return h;
  }

  function defaultsForNew() {
    return { planning: true, planning_all: false, planning_cancel: false, clients_view: true, clients_edit: true, billing: false, invoices_list: false, invoices_edit: false, cash: false, charts: false, onlineSale: false };
  }

  var PRESETS = {
    none: { planning: false, planning_all: false, planning_cancel: false, clients_view: false, clients_edit: false, billing: false, invoices_list: false, invoices_edit: false, cash: false, charts: false, onlineSale: false },
    reception: { planning: true, planning_all: true, planning_cancel: true, clients_view: true, clients_edit: true, billing: true, invoices_list: true, invoices_edit: false, cash: false, charts: false, onlineSale: false },
    esthe: { planning: true, planning_all: false, planning_cancel: false, clients_view: true, clients_edit: false, billing: false, invoices_list: false, invoices_edit: false, cash: false, charts: false, onlineSale: false },
    all: { planning: true, planning_all: true, planning_cancel: true, clients_view: true, clients_edit: true, billing: true, invoices_list: true, invoices_edit: true, cash: true, charts: true, onlineSale: true }
  };

  function apply(container, perms) {
    keys().forEach(function (k) {
      var r = container.querySelector('input[data-perm="' + k + '"][value="' + (perms[k] ? 1 : 0) + '"]');
      if (r) r.checked = true;
    });
    syncDeps(container);
  }

  // Lit l'état des boutons radio -> objet d'autorisations.
  function collect(container) {
    var out = {};
    keys().forEach(function (k) {
      var r = container.querySelector('input[data-perm="' + k + '"]:checked');
      out[k] = Boolean(r && r.value === '1');
    });
    items().forEach(function (i) { if (i.dep && !out[i.dep]) out[i.key] = false; });
    return out;
  }

  // Grise les autorisations dont la parente est refusée.
  function syncDeps(container) {
    var cur = collect(container);
    items().forEach(function (i) {
      if (!i.dep) return;
      var row = container.querySelector('[data-perm-row="' + i.key + '"]');
      if (!row) return;
      var blocked = !cur[i.dep];
      row.style.opacity = blocked ? '.45' : '';
      [].forEach.call(row.querySelectorAll('input'), function (inp) { inp.disabled = blocked; });
      if (blocked) { var no = row.querySelector('input[value="0"]'); if (no) no.checked = true; }
    });
  }

  function bind(container) {
    if (!container || container.__permBound) return;
    container.__permBound = true;
    container.addEventListener('change', function (e) { if (e.target && e.target.matches && e.target.matches('input[data-perm]')) syncDeps(container); });
    container.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('.perm-preset');
      if (!b) return;
      e.preventDefault(); e.stopPropagation();
      apply(container, PRESETS[b.dataset.preset] || PRESETS.none);
    });
    syncDeps(container);
  }

  return {
    CATALOG: CATALOG, FREE_VIEWS: FREE_VIEWS, LABEL_VIEW: LABEL_VIEW, PRESETS: PRESETS,
    keys: keys, byKey: byKey, resolve: resolve, fromInput: fromInput, canView: canView,
    rowsHtml: rowsHtml, collect: collect, apply: apply, bind: bind, syncDeps: syncDeps, defaultsForNew: defaultsForNew
  };
});
