(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root && root.document) api.install(root);
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const ACTIONS = [
    'À relancer', 'RDV confirmé', 'Terminé', 'Message vocal', 'Appel en absence',
    'SMS envoyé', 'Email envoyé', 'Pas venu RDV', 'Pas intéressé', 'Contact erroné',
    'Ne répond plus', 'Ne répond jamais'
  ];
  const TYPES = ['Échange client', 'Contact formulaire'];
  const RELIABILITY = ['Non renseigné', 'Pas fiable', 'Moyennement fiable', 'Très fiable'];
  const VACCINATION = ['Non renseigné', 'Oui', 'Non'];
  const PAGE_SIZE = 30;
  const normalize = value => String(value == null ? '' : value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘`´]/g, "'").toLocaleLowerCase().trim();
  const escapeHtml = value => String(value == null ? '' : value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

  function toIsoDate(value) {
    const text = String(value == null ? '' : value).trim();
    let match = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) return `${match[1]}-${match[2]}-${match[3]}`;
    match = text.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (match) return `${match[3]}-${match[2]}-${match[1]}`;
    return '';
  }

  function clientFollowup(followups, client) {
    return (followups || {})[`client:${client && client.id}`] || {};
  }

  function filterClients(clients, filters, followups) {
    const f = filters || {};
    const query = normalize(f.search);
    return (clients || []).filter(client => {
      const followup = clientFollowup(followups, client);
      const created = toIsoDate(client.created_at || client.createdAt);
      const searchable = normalize([
        client.civility, client.last_name, client.first_name, client.phone, client.email,
        client.city, client.origin, client.kind, followup.action, followup.type
      ].join(' '));
      if (query && !searchable.includes(query)) return false;
      if (f.from && (!created || created < f.from)) return false;
      if (f.to && (!created || created > f.to)) return false;
      if (f.provenance && String(client.origin || '') !== f.provenance) return false;
      if (f.kind && String(client.kind || '') !== f.kind) return false;
      if (f.type && String(followup.type || '') !== f.type) return false;
      if (f.action && String(followup.action || '') !== f.action) return false;
      return true;
    });
  }

  function install(win) {
    if (!win || win.__relookingCrmWorkflowInstalled) return;
    const doc = win.document;
    const state = {
      clients: [],
      followups: {},
      provenances: [],
      clientFilters: { search: '', from: '', to: '', provenance: '', kind: '', type: '', action: '' },
      clientPage: 0,
      followupRows: [],
      followupFilters: { search: '', from: '', to: '', provenance: '', type: '', action: '' },
      followupPage: 0,
      provenanceQuery: '',
      initialized: false
    };

    function notify(message, isError) {
      let box = doc.getElementById('crm-wf-toast');
      if (!box) {
        box = doc.createElement('div');
        box.id = 'crm-wf-toast';
        box.setAttribute('role', 'status');
        doc.body.appendChild(box);
      }
      box.textContent = message;
      box.className = isError ? 'error' : '';
      box.style.opacity = '1';
      clearTimeout(box._timer);
      box._timer = setTimeout(() => { box.style.opacity = '0'; }, 3000);
    }

    function installStyles() {
      if (doc.getElementById('crm-wf-style')) return;
      const style = doc.createElement('style');
      style.id = 'crm-wf-style';
      style.textContent = `
        .crm-wf{margin:18px 17px 24px;color:#ddd;font:13px Roboto,Arial,sans-serif}
        .crm-wf-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px}
        .crm-wf-head h2{margin:0;color:inherit;font-size:18px}
        .crm-wf-actions{display:flex;gap:8px;flex-wrap:wrap}
        .crm-wf button,.crm-wf .crm-wf-link{min-height:36px;padding:7px 12px;border:1px solid #2a5a70;background:#0f3447;color:#fff;font:700 14px Roboto,Arial,sans-serif;cursor:pointer;text-decoration:none}
        .crm-wf button:hover,.crm-wf .crm-wf-link:hover{filter:brightness(1.2)}
        .crm-wf-filters{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:9px;padding:12px;background:#1b1d1a;border:1px solid #444;margin-bottom:12px;align-items:end}
        .crm-wf-filters label{display:block;color:#ccc;font-size:13px;font-weight:700}
        .crm-wf input,.crm-wf select,.crm-wf textarea{box-sizing:border-box;width:100%;min-height:36px;margin-top:5px;padding:6px 8px;border:1px solid #555;border-radius:2px;background:#2a2a2a;color:#eee;font:13px Roboto,Arial,sans-serif;color-scheme:dark}
        .crm-wf select option{background:#2a2a2a;color:#eee}
        .crm-wf-table-wrap{overflow:auto;border:1px solid #444}
        .crm-wf-table{width:100%;border-collapse:collapse;background:#1b1d1a;color:inherit;font-size:12px}
        .crm-wf-table th{position:sticky;top:0;background:#0c2834;color:#fff;text-align:left;font-size:11px;padding:9px 7px;border:1px solid #1d4a5a;white-space:nowrap}
        .crm-wf-table td{padding:7px;border:1px solid #343434;vertical-align:top;min-width:90px}
        .crm-wf-table td:first-child{min-width:180px}
        .crm-wf-table .crm-wf-row-control{min-width:135px}
        .crm-wf-count{margin:8px 0;color:#aaa;font-size:12px}
        .crm-wf-pager{display:flex;justify-content:flex-end;align-items:center;gap:8px;margin-top:10px}
        .crm-wf-pager button:disabled{opacity:.45;cursor:default}
        .crm-wf-empty{text-align:center;color:#aaa;padding:24px!important}
        .crm-wf-radio{display:flex;align-items:center;gap:12px;flex-wrap:wrap;color:#333;font-size:11px}
        .crm-wf-radio label{display:inline-flex;align-items:center;gap:4px;white-space:nowrap;cursor:pointer}
        #v-ccr .crm-wf-radio input[type=radio]{width:14px;height:14px;min-height:0;margin:0;accent-color:#167da0}
        #v-ccr .crm-wf-input{width:100%;height:26px;min-height:26px;margin:0;padding:3px 7px;border:1px solid #c5c5c5;background:#fff;color:#333;font:11px Roboto,Arial,sans-serif;box-sizing:border-box}
        #v-ccr textarea.crm-wf-input{height:60px;resize:vertical}
        #v-ccr .crm-wf-radio{padding:0 7px}
        #crm-provenance-tools{display:flex;align-items:center;gap:10px;margin:12px 17px 0;flex-wrap:wrap}
        #crm-provenance-search{max-width:360px}
        #crm-wf-toast{position:fixed;left:50%;bottom:72px;transform:translateX(-50%);z-index:100000;max-width:90vw;padding:10px 16px;background:#1f7a3a;color:#fff;border:1px solid #2fa356;font:700 14px Roboto,Arial,sans-serif;opacity:0;transition:opacity .2s;pointer-events:none;text-align:center}
        #crm-wf-toast.error{background:#9d1d1d;border-color:#c04a4a}
        html[data-theme="light"] .crm-wf{color:#263238}html[data-theme="light"] .crm-wf-filters{background:#fff;border-color:#d1d5db}
        html[data-theme="light"] .crm-wf input,html[data-theme="light"] .crm-wf select,html[data-theme="light"] .crm-wf textarea{background:#fff!important;color:#333!important;border-color:#c5c5c5!important;color-scheme:light}
        html[data-theme="light"] .crm-wf-table{background:#fff;color:#333}html[data-theme="light"] .crm-wf-table td{border-color:#ddd}
        @media(max-width:700px){.crm-wf{margin:12px 8px}.crm-wf-head{align-items:flex-start;flex-direction:column}.crm-wf-filters{grid-template-columns:1fr 1fr}.crm-wf-table{min-width:900px}#crm-provenance-tools{margin:10px 8px}}
      `;
      doc.head.appendChild(style);
    }

    function rowFor(rootElement, label) {
      const wanted = normalize(label);
      return [...rootElement.querySelectorAll('.ccr-main .fr, .ccr-main > div > .fr')].find(row => {
        const label = normalize(row.querySelector('.lb')?.textContent);
        return label.startsWith(wanted) || wanted.startsWith(label);
      });
    }

    function replaceField(rootElement, label, name, type, placeholder, required) {
      const row = rowFor(rootElement, label);
      const field = row && row.querySelector('.fd');
      if (!field) return null;
      const input = doc.createElement(type === 'textarea' ? 'textarea' : 'input');
      if (type !== 'textarea') input.type = type;
      input.className = 'crm-wf-input';
      input.dataset.ccr = name;
      input.placeholder = placeholder || '';
      if (required) input.required = true;
      if (type === 'email') input.autocomplete = 'email';
      if (type === 'tel') { input.autocomplete = 'tel'; input.inputMode = 'tel'; }
      if (name === 'lastName') input.autocomplete = 'family-name';
      if (name === 'firstName') input.autocomplete = 'given-name';
      field.replaceChildren(input);
      return input;
    }

    function radioField(rootElement, label, name, options, selected) {
      const row = rowFor(rootElement, label);
      const field = row && row.querySelector('.fd');
      if (!field) return;
      const group = doc.createElement('div');
      group.className = 'crm-wf-radio';
      group.setAttribute('role', 'radiogroup');
      group.setAttribute('aria-label', label);
      options.forEach((value, index) => {
        const item = doc.createElement('label');
        const input = doc.createElement('input');
        const inputId = `crm-${name}-${index}`;
        input.type = 'radio';
        input.id = inputId;
        input.name = `crm-${name}`;
        input.value = value;
        input.dataset.ccrRadio = name;
        input.setAttribute('aria-label', value);
        input.checked = value === selected || (selected == null && index === 0 && name !== 'civility');
        item.htmlFor = inputId;
        item.style.cursor = 'pointer';
        item.append(input, doc.createTextNode(` ${value}`));
        group.appendChild(item);
      });
      field.replaceChildren(group);
    }

    function installCreateForm() {
      const form = doc.getElementById('v-ccr');
      if (!form || form.dataset.crmWorkflowReady) return;
      replaceField(form, 'Nom', 'lastName', 'text', 'Entrer son nom', true);
      replaceField(form, 'Prénom', 'firstName', 'text', 'Entrer son prénom', true);
      replaceField(form, 'Adresse', 'address', 'text', 'Ex : 15 rue des lilas', false);
      replaceField(form, 'E-mail', 'email', 'Entrer son adresse email', false);
      replaceField(form, 'Téléphone', 'phone', 'tel', 'Entrer le numéro de téléphone', false);
      replaceField(form, 'Date d’anniversaire', 'birthDate', 'date', '', false);
      replaceField(form, 'Commentaires', 'notes', 'textarea', 'Entrer un commentaire', false);
      const postalRow = rowFor(form, 'Code postal et ville');
      const postalField = postalRow && postalRow.querySelector('.fd');
      if (postalField) {
        const wrap = doc.createElement('div');
        wrap.style.cssText = 'display:flex;gap:3px;width:100%';
        [['postalCode', 'text', 'Code postal'], ['city', 'text', 'Ville']].forEach(([name, type, placeholder]) => {
          const input = doc.createElement('input');
          input.type = type;
          input.className = 'crm-wf-input';
          input.dataset.ccr = name;
          input.placeholder = placeholder;
          wrap.appendChild(input);
        });
        postalField.replaceChildren(wrap);
      }
      const mobileRow = rowFor(form, 'Mobile');
      const mobile = mobileRow && mobileRow.querySelector('input');
      if (mobile) { mobile.dataset.ccr = 'mobile'; mobile.type = 'tel'; mobile.classList.add('crm-wf-input'); }
      const provenance = [...form.querySelectorAll('select')].find(select => normalize(select.getAttribute('aria-label')).includes('provenance'));
      if (provenance) { provenance.dataset.ccr = 'origin'; provenance.required = true; }
      radioField(form, 'Civilité', 'civility', ['Mlle', 'Mr', 'Mme'], null);
      radioField(form, 'Fiabilité du client', 'reliability', RELIABILITY, RELIABILITY[0]);
      radioField(form, 'Vaccination du client', 'vaccination', VACCINATION, VACCINATION[0]);

      // Ne pas verrouiller l’installation si le gabarit legacy n’était pas encore présent.
      // Cela permet une seconde installation après une navigation ou un rerender.
      if (!form.querySelector('input[data-ccr-radio="civility"]') ||
          !form.querySelector('input[data-ccr-radio="reliability"]') ||
          !form.querySelector('input[data-ccr-radio="vaccination"]')) return;
      form.dataset.crmWorkflowReady = '1';

      // Certains anciens styles de l’écran recouvrent visuellement les libellés.
      // Cette délégation garantit qu’un clic sur le texte sélectionne bien la radio.
      if (!form.dataset.crmRadioClickReady) {
        form.dataset.crmRadioClickReady = '1';
        form.addEventListener('click', event => {
          const label = event.target.closest('label');
          const input = label?.querySelector('input[data-ccr-radio]');
          if (!input || input.disabled) return;
          input.checked = true;
          input.dispatchEvent(new win.Event('change', { bubbles: true }));
        });
      }

      const buttons = form.querySelector('.ccr-actions');
      const save = buttons && buttons.querySelector('.bn:not(.ccr-billing):not(.ccr-quote)');
      if (save) {
        save.setAttribute('role', 'button');
        save.setAttribute('tabindex', '0');
        save.setAttribute('aria-label', 'Enregistrer le client');
        const submit = async event => {
          event.preventDefault();
          event.stopPropagation();
          if (save.dataset.saving === '1') return;
          const get = name => form.querySelector(`[data-ccr="${name}"]`)?.value.trim() || '';
          const radio = name => form.querySelector(`input[data-ccr-radio="${name}"]:checked`)?.value || '';
          const client = {
            civ: radio('civility'), nom: get('lastName'), prenom: get('firstName'),
            adr: get('address'), cp: get('postalCode'), ville: get('city'), pays: 'TUNISIE',
            mail: get('email'), tel: get('mobile') || get('phone'), ann: get('birthDate'), prov: get('origin'),
            com: get('notes'), reliability: radio('reliability'), vaccination: radio('vaccination')
          };
          if (!client.nom || !client.prenom) return notify('Le nom et le prénom sont obligatoires.', true);
          if (!client.civ) return notify('Choisissez la civilité du client.', true);
          if (!client.prov) return notify('Choisissez la provenance du client.', true);
          if (!win.businessCreateClient) return notify('Le service métier n’est pas disponible.', true);
          save.dataset.saving = '1';
          save.style.opacity = '.55';
          try {
            await win.businessCreateClient(client);
            form.querySelectorAll('[data-ccr]').forEach(input => { if (input.tagName === 'SELECT') input.selectedIndex = 0; else input.value = ''; });
            form.querySelectorAll('input[data-ccr-radio="civility"]').forEach(input => { input.checked = false; });
            form.querySelectorAll('input[data-ccr-radio="reliability"]').forEach((input, index) => { input.checked = index === 0; });
            form.querySelectorAll('input[data-ccr-radio="vaccination"]').forEach((input, index) => { input.checked = index === 0; });
            notify('Client enregistré dans le CRM.');
          } catch (error) {
            notify(`Création impossible : ${error.message || 'erreur serveur'}`, true);
          } finally {
            delete save.dataset.saving;
            save.style.opacity = '';
          }
        };
        save.addEventListener('click', submit);
        save.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') submit(event); });
      }
    }

    function provenanceNames() {
      const ref = win.RelookingReferences?.provenances;
      if (Array.isArray(ref) && ref.length) return [...new Set(ref.map(item => typeof item === 'string' ? item : item?.name).filter(Boolean))];
      return [...new Set(state.provenances)];
    }

    function selectOptions(values, placeholder, selected) {
      return `<option value="">${escapeHtml(placeholder)}</option>${values.map(value => `<option value="${escapeHtml(value)}"${value === selected ? ' selected' : ''}>${escapeHtml(value)}</option>`).join('')}`;
    }

    function currentClients() {
      const available = win.RelookingBusiness?.state?.clients;
      return state.clients.length ? state.clients : (Array.isArray(available) ? available : []);
    }

    function updateClientFilterOptions() {
      const host = doc.getElementById('v-cli');
      if (!host) return;
      const provenance = host.querySelector('[data-crm-client-filter="provenance"]');
      const kind = host.querySelector('[data-crm-client-filter="kind"]');
      const type = host.querySelector('[data-crm-client-filter="type"]');
      if (provenance) {
        const old = provenance.value;
        const options = [...new Set(provenanceNames().concat(currentClients().map(client => client.origin).filter(Boolean)))].sort((a, b) => a.localeCompare(b, 'fr'));
        provenance.innerHTML = selectOptions(options, 'Toutes les provenances', old);
      }
      if (kind) {
        const old = kind.value;
        const options = [...new Set(currentClients().map(client => String(client.kind || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
        kind.innerHTML = selectOptions(options, 'Tous les types de client', old);
      }
      if (type) type.innerHTML = selectOptions(TYPES, 'Tous les types de suivi', type.value);
    }

    function buildClientDirectory() {
      const host = doc.getElementById('v-cli');
      if (!host || host.dataset.crmDirectoryReady) return;
      host.dataset.crmDirectoryReady = '1';
      host.innerHTML = `<section class="crm-wf" aria-label="Liste des clients">
        <div class="crm-wf-head"><h2>Liste des clients</h2><div class="crm-wf-actions"><button type="button" data-crm-goto="ccr">+ Créer un client</button><button type="button" data-crm-goto="pro">Gérer les Provenances</button></div></div>
        <div class="crm-wf-filters">
          <label>Recherche<input type="search" data-crm-client-filter="search" placeholder="Nom, téléphone, e-mail, action…" autocomplete="off"></label>
          <label>Créé à partir du<input type="date" data-crm-client-filter="from"></label>
          <label>Créé jusqu’au<input type="date" data-crm-client-filter="to"></label>
          <label>Provenance<select data-crm-client-filter="provenance"></select></label>
          <label>Type de client<select data-crm-client-filter="kind"></select></label>
          <label>Type de suivi<select data-crm-client-filter="type"></select></label>
          <label>Action<select data-crm-client-filter="action">${selectOptions(ACTIONS, 'Toutes les actions', '')}</select></label>
        </div>
        <div class="crm-wf-count" data-crm-client-count role="status">Chargement des clients…</div>
        <div class="crm-wf-table-wrap"><table class="crm-wf-table"><thead><tr><th>Statut</th><th>Civilité</th><th>Nom</th><th>Prénom</th><th>Provenance</th><th>Ville</th><th>Téléphone</th><th>SMS</th><th>Newsletter</th><th>Action de suivi</th><th>Créé le</th></tr></thead><tbody data-crm-client-rows></tbody></table></div>
        <div class="crm-wf-pager" data-crm-client-pager></div>
      </section>`;
      host.addEventListener('input', event => {
        const input = event.target.closest('[data-crm-client-filter]');
        if (!input) return;
        state.clientFilters[input.dataset.crmClientFilter] = input.value;
        state.clientPage = 0;
        renderClientRows();
      });
      host.addEventListener('change', event => {
        const input = event.target.closest('[data-crm-client-filter]');
        if (input) {
          state.clientFilters[input.dataset.crmClientFilter] = input.value;
          state.clientPage = 0;
          renderClientRows();
          return;
        }
        const action = event.target.closest('[data-client-action]');
        if (action) saveClientAction(action);
      });
      host.addEventListener('click', event => {
        const nav = event.target.closest('[data-crm-goto]');
        if (nav) { if (typeof win.go === 'function') win.go(nav.dataset.crmGoto); return; }
        const page = event.target.closest('[data-client-page]');
        if (page) { state.clientPage = Number(page.dataset.clientPage) || 0; renderClientRows(); }
      });
      updateClientFilterOptions();
      renderClientRows();
    }

    function renderClientRows() {
      const host = doc.getElementById('v-cli');
      if (!host?.dataset.crmDirectoryReady) return;
      const body = host.querySelector('[data-crm-client-rows]');
      const count = host.querySelector('[data-crm-client-count]');
      const pager = host.querySelector('[data-crm-client-pager]');
      if (!body || !count || !pager) return;
      const clients = currentClients();
      const filtered = filterClients(clients, state.clientFilters, state.followups).sort((a, b) => `${a.last_name || ''} ${a.first_name || ''}`.localeCompare(`${b.last_name || ''} ${b.first_name || ''}`, 'fr'));
      const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
      state.clientPage = Math.min(state.clientPage, pages - 1);
      const rows = filtered.slice(state.clientPage * PAGE_SIZE, (state.clientPage + 1) * PAGE_SIZE);
      body.innerHTML = rows.length ? rows.map(client => {
        const followup = clientFollowup(state.followups, client);
        const actionOptions = selectOptions(ACTIONS, '— Choisir une action —', followup.action || '');
        const fullName = `${client.civility ? `${client.civility} ` : ''}${client.last_name || ''} ${client.first_name || ''}`.trim();
        const created = toIsoDate(client.created_at || client.createdAt);
        return `<tr><td>${escapeHtml(client.kind || (client.active === false ? 'Inactif' : 'Client'))}</td><td>${escapeHtml(client.civility || '—')}</td><td><b>${escapeHtml(client.last_name || '—')}</b></td><td>${escapeHtml(client.first_name || '—')}</td><td>${escapeHtml(client.origin || '—')}</td><td>${escapeHtml(client.city || '—')}</td><td>${escapeHtml(client.phone || '—')}</td><td>—</td><td>—</td><td><select class="crm-wf-row-control" data-client-action="${escapeHtml(client.id)}" aria-label="Action de suivi pour ${escapeHtml(fullName)}">${actionOptions}</select></td><td>${escapeHtml(created || '—')}</td></tr>`;
      }).join('') : `<tr><td class="crm-wf-empty" colspan="11">${clients.length ? 'Aucun client ne correspond aux filtres.' : 'Aucun client chargé. Vérifiez la connexion au serveur CRM.'}</td></tr>`;
      count.textContent = `${filtered.length.toLocaleString('fr-FR')} client(s) · page ${state.clientPage + 1} / ${pages}`;
      pager.innerHTML = `<button type="button" data-client-page="${Math.max(0, state.clientPage - 1)}" ${state.clientPage === 0 ? 'disabled' : ''}>‹ Précédent</button><span>${state.clientPage + 1} / ${pages}</span><button type="button" data-client-page="${Math.min(pages - 1, state.clientPage + 1)}" ${state.clientPage >= pages - 1 ? 'disabled' : ''}>Suivant ›</button>`;
    }

    async function saveClientAction(select) {
      const client = currentClients().find(item => String(item.id) === String(select.dataset.clientAction));
      if (!client || !win.RelookingBusiness?.saveFollowup) return notify('Le service de suivi n’est pas disponible.', true);
      const key = `client:${client.id}`;
      const previous = state.followups[key] || {};
      const payload = { ...previous, action: select.value, provenance: client.origin || previous.provenance || '' };
      select.disabled = true;
      try {
        await win.RelookingBusiness.saveFollowup(key, payload, client.id);
        state.followups[key] = payload;
        notify('Action de suivi enregistrée.');
        renderClientRows();
      } catch (error) {
        notify(`Enregistrement impossible : ${error.message || 'erreur serveur'}`, true);
      } finally {
        select.disabled = false;
      }
    }

    function captureLegacyFollowups() {
      const host = doc.getElementById('v-csu');
      const grid = host?.querySelector('.gt');
      if (!grid) return [];
      const children = [...grid.children];
      const headerCount = children.filter(child => child.tagName === 'B').length || 11;
      const firstRow = children.findIndex(child => child.tagName !== 'B');
      if (firstRow < 0 || headerCount < 5) return [];
      const rows = [];
      for (let start = firstRow, index = 0; start + headerCount <= children.length; start += headerCount, index += 1) {
        const cells = children.slice(start, start + headerCount);
        if (cells.length !== headerCount) break;
        const values = cells.map(cell => cell.textContent.trim());
        if (!values.some(Boolean)) continue;
        rows.push({
          key: `lead:${index}`,
          created: values[0] || '',
          nextContact: toIsoDate(values[1]) || '',
          client: values[2] || '',
          info: values[4] || '',
          provenance: values[5] || '',
          service: values[6] || '',
          action: ACTIONS.includes(values[9]) ? values[9] : '',
          clientId: null
        });
      }
      return rows;
    }

    function buildFollowupView() {
      const host = doc.getElementById('v-csu');
      if (!host || host.dataset.crmFollowupReady) return;
      state.followupRows = captureLegacyFollowups();
      host.dataset.crmFollowupReady = '1';
      host.innerHTML = `<section class="crm-wf" aria-label="Suivi des clients et prospects">
        <div class="crm-wf-head"><h2>Suivi des clients et prospects</h2><div class="crm-wf-actions"><button type="button" data-crm-goto="cli">Liste des clients</button><button type="button" data-crm-goto="pro">Gérer les Provenances</button></div></div>
        <p>Filtrez les prochaines prises de contact, choisissez un type et une action, puis enregistrez la date de relance et le commentaire.</p>
        <div class="crm-wf-filters">
          <label>Recherche<input type="search" data-crm-followup-filter="search" placeholder="Client, information, provenance…" autocomplete="off"></label>
          <label>Prochain contact à partir du<input type="date" data-crm-followup-filter="from"></label>
          <label>Prochain contact jusqu’au<input type="date" data-crm-followup-filter="to"></label>
          <label>Provenance<select data-crm-followup-filter="provenance"></select></label>
          <label>Type<select data-crm-followup-filter="type">${selectOptions(TYPES, 'Tous les types', '')}</select></label>
          <label>Action<select data-crm-followup-filter="action">${selectOptions(ACTIONS, 'Toutes les actions', '')}</select></label>
        </div>
        <div class="crm-wf-count" data-crm-followup-count role="status"></div>
        <div class="crm-wf-table-wrap"><table class="crm-wf-table"><thead><tr><th>Créé le</th><th>Prochain contact</th><th>Client / prospect</th><th>Information</th><th>Provenance</th><th>Type</th><th>Action</th><th>Commentaire</th></tr></thead><tbody data-crm-followup-rows></tbody></table></div>
        <div class="crm-wf-pager" data-crm-followup-pager></div>
      </section>`;
      host.addEventListener('input', event => {
        const filter = event.target.closest('[data-crm-followup-filter]');
        if (!filter) return;
        state.followupFilters[filter.dataset.crmFollowupFilter] = filter.value;
        state.followupPage = 0;
        renderFollowupRows();
      });
      host.addEventListener('change', event => {
        const filter = event.target.closest('[data-crm-followup-filter]');
        if (filter) {
          state.followupFilters[filter.dataset.crmFollowupFilter] = filter.value;
          state.followupPage = 0;
          renderFollowupRows();
          return;
        }
        const control = event.target.closest('[data-followup-key][data-followup-field]');
        if (control) saveProspectFollowup(control);
      });
      host.addEventListener('click', event => {
        const nav = event.target.closest('[data-crm-goto]');
        if (nav && typeof win.go === 'function') win.go(nav.dataset.crmGoto);
        const page = event.target.closest('[data-followup-page]');
        if (page) { state.followupPage = Number(page.dataset.followupPage) || 0; renderFollowupRows(); }
      });
      renderFollowupRows();
    }

    function followupPayload(row) {
      return state.followups[row.key] || {};
    }

    function filteredFollowups() {
      const f = state.followupFilters;
      const q = normalize(f.search);
      return state.followupRows.map(row => ({ ...row, ...followupPayload(row), key: row.key, clientId: row.clientId }))
        .filter(row => {
          const nextDate = toIsoDate(row.nextContact);
          if (q && !normalize([row.client, row.info, row.provenance, row.service, row.comment, row.action, row.type].join(' ')).includes(q)) return false;
          if (f.from && (!nextDate || nextDate < f.from)) return false;
          if (f.to && (!nextDate || nextDate > f.to)) return false;
          if (f.provenance && String(row.provenance || '') !== f.provenance) return false;
          if (f.type && String(row.type || '') !== f.type) return false;
          if (f.action && String(row.action || '') !== f.action) return false;
          return true;
        });
    }

    function updateFollowupFilterOptions() {
      const host = doc.getElementById('v-csu');
      const select = host?.querySelector('[data-crm-followup-filter="provenance"]');
      if (!select) return;
      const old = select.value;
      const values = [...new Set(provenanceNames().concat(state.followupRows.map(row => row.provenance).filter(Boolean)))].sort((a, b) => a.localeCompare(b, 'fr'));
      select.innerHTML = selectOptions(values, 'Toutes les provenances', old);
    }

    function renderFollowupRows() {
      const host = doc.getElementById('v-csu');
      if (!host?.dataset.crmFollowupReady) return;
      const body = host.querySelector('[data-crm-followup-rows]');
      const count = host.querySelector('[data-crm-followup-count]');
      const pager = host.querySelector('[data-crm-followup-pager]');
      if (!body || !count || !pager) return;
      updateFollowupFilterOptions();
      const filtered = filteredFollowups();
      const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
      state.followupPage = Math.min(state.followupPage, pages - 1);
      const rows = filtered.slice(state.followupPage * PAGE_SIZE, (state.followupPage + 1) * PAGE_SIZE);
      body.innerHTML = rows.length ? rows.map(row => {
        const type = TYPES.includes(row.type) ? row.type : '';
        const action = ACTIONS.includes(row.action) ? row.action : '';
        return `<tr><td>${escapeHtml(row.created || '—')}</td><td><input type="date" class="crm-wf-row-control" data-followup-key="${escapeHtml(row.key)}" data-followup-field="nextContact" value="${escapeHtml(toIsoDate(row.nextContact))}" aria-label="Prochain contact pour ${escapeHtml(row.client)}"></td><td><b>${escapeHtml(row.client || '—')}</b>${row.service ? `<br><small>${escapeHtml(row.service)}</small>` : ''}</td><td>${escapeHtml(row.info || '—')}</td><td>${escapeHtml(row.provenance || '—')}</td><td><select class="crm-wf-row-control" data-followup-key="${escapeHtml(row.key)}" data-followup-field="type" aria-label="Type pour ${escapeHtml(row.client)}">${selectOptions(TYPES, 'Type non renseigné', type)}</select></td><td><select class="crm-wf-row-control" data-followup-key="${escapeHtml(row.key)}" data-followup-field="action" aria-label="Action pour ${escapeHtml(row.client)}">${selectOptions(ACTIONS, 'Choisir une action', action)}</select></td><td><input type="text" class="crm-wf-row-control" data-followup-key="${escapeHtml(row.key)}" data-followup-field="comment" value="${escapeHtml(row.comment || '')}" placeholder="Commentaire" aria-label="Commentaire pour ${escapeHtml(row.client)}"></td></tr>`;
      }).join('') : `<tr><td class="crm-wf-empty" colspan="8">Aucun suivi ne correspond aux filtres.</td></tr>`;
      count.textContent = `${filtered.length.toLocaleString('fr-FR')} suivi(s) · page ${state.followupPage + 1} / ${pages}`;
      pager.innerHTML = `<button type="button" data-followup-page="${Math.max(0, state.followupPage - 1)}" ${state.followupPage === 0 ? 'disabled' : ''}>‹ Précédent</button><span>${state.followupPage + 1} / ${pages}</span><button type="button" data-followup-page="${Math.min(pages - 1, state.followupPage + 1)}" ${state.followupPage >= pages - 1 ? 'disabled' : ''}>Suivant ›</button>`;
    }

    async function saveProspectFollowup(control) {
      const row = state.followupRows.find(item => item.key === control.dataset.followupKey);
      if (!row || !win.RelookingBusiness?.saveFollowup) return notify('Le service de suivi n’est pas disponible.', true);
      const previous = followupPayload(row);
      const field = control.dataset.followupField;
      const value = control.value;
      const payload = {
        ...previous,
        type: field === 'type' ? value : (previous.type || ''),
        action: field === 'action' ? value : (previous.action || row.action || ''),
        nextContact: field === 'nextContact' ? value : (previous.nextContact || row.nextContact || ''),
        comment: field === 'comment' ? value : (previous.comment || ''),
        provenance: previous.provenance || row.provenance || ''
      };
      control.disabled = true;
      try {
        await win.RelookingBusiness.saveFollowup(row.key, payload, row.clientId);
        state.followups[row.key] = payload;
        notify('Suivi enregistré dans le CRM.');
        renderFollowupRows();
      } catch (error) {
        notify(`Enregistrement impossible : ${error.message || 'erreur serveur'}`, true);
      } finally {
        control.disabled = false;
      }
    }

    function installProvenanceSearch() {
      const host = doc.getElementById('v-pro');
      const grid = host?.querySelector('.gt');
      if (!host || !grid) return;
      if (!host.querySelector('#crm-provenance-tools')) {
        const tools = doc.createElement('div');
        tools.id = 'crm-provenance-tools';
        const search = doc.createElement('input');
        search.type = 'search';
        search.id = 'crm-provenance-search';
        search.placeholder = 'Rechercher une provenance…';
        search.value = state.provenanceQuery;
        search.setAttribute('aria-label', 'Rechercher une provenance');
        const back = doc.createElement('button');
        back.type = 'button';
        back.className = 'bn';
        back.textContent = 'Retour à la liste des clients';
        back.addEventListener('click', () => { if (typeof win.go === 'function') win.go('cli'); });
        search.addEventListener('input', () => { state.provenanceQuery = search.value; applyProvenanceSearch(); });
        tools.append(search, back);
        host.insertBefore(tools, grid);
      }
      applyProvenanceSearch();
    }

    function applyProvenanceSearch() {
      const host = doc.getElementById('v-pro');
      const grid = host?.querySelector('.gt');
      if (!grid) return;
      const children = [...grid.children];
      const headers = children.filter(child => child.tagName === 'B').length || 2;
      const q = normalize(state.provenanceQuery);
      let visible = 0;
      for (let i = headers; i < children.length; i += 2) {
        const nameCell = children[i];
        const actionCell = children[i + 1];
        if (!actionCell) break;
        const match = !q || normalize(nameCell.textContent).includes(q);
        nameCell.style.display = match ? '' : 'none';
        actionCell.style.display = match ? '' : 'none';
        if (match) visible += 1;
      }
      let count = host.querySelector('#crm-provenance-count');
      if (!count) {
        count = doc.createElement('span');
        count.id = 'crm-provenance-count';
        count.className = 'crm-wf-count';
        host.querySelector('#crm-provenance-tools')?.appendChild(count);
      }
      count.textContent = `${visible.toLocaleString('fr-FR')} provenance(s)`;
    }

    function listen() {
      win.addEventListener('business-clients', event => {
        state.clients = Array.isArray(event.detail?.items) ? event.detail.items : [];
        buildClientDirectory();
        updateClientFilterOptions();
        renderClientRows();
      });
      win.addEventListener('business-followups', event => {
        state.followups = event.detail && typeof event.detail === 'object' ? event.detail : {};
        renderClientRows();
        renderFollowupRows();
      });
      win.addEventListener('business-provenances', event => {
        state.provenances = Array.isArray(event.detail) ? event.detail.slice() : [];
        updateClientFilterOptions();
        updateFollowupFilterOptions();
      });
      win.addEventListener('business-ready', () => {
        const available = win.RelookingBusiness?.state?.clients;
        if (Array.isArray(available)) state.clients = available;
        const followups = win.RelookingBusiness?.state?.followups;
        if (followups && typeof followups === 'object') state.followups = followups;
        buildClientDirectory();
        renderClientRows();
      });
      win.addEventListener('business-error', event => {
        if (doc.getElementById('v-cli')?.dataset.crmDirectoryReady) notify(`CRM indisponible : ${event.detail || 'erreur serveur'}`, true);
      });
    }

    function installObservers() {
      const host = doc.getElementById('v-pro');
      if (host && typeof win.MutationObserver === 'function') {
        const observer = new win.MutationObserver(() => installProvenanceSearch());
        observer.observe(host, { childList: true });
        installProvenanceSearch();
      }
      const formHost = doc.getElementById('v-ccr');
      if (formHost && typeof win.MutationObserver === 'function') {
        const observer = new win.MutationObserver(() => installCreateForm());
        observer.observe(formHost, { childList: true });
        installCreateForm();
      }
      win.addEventListener('hashchange', () => win.setTimeout(installCreateForm, 0));
    }

    installStyles();
    installCreateForm();
    buildClientDirectory();
    buildFollowupView();
    listen();
    installObservers();
    state.initialized = true;
    win.__relookingCrmWorkflowInstalled = true;
  }

  const api = { ACTIONS, TYPES, RELIABILITY, VACCINATION, normalize, toIsoDate, filterClients, install };
  const browserRoot = typeof window !== 'undefined' ? window : null;
  if (browserRoot && browserRoot.document) {
    browserRoot.RelookingCrmWorkflows = api;
    browserRoot.addEventListener('auth-ready', () => setTimeout(() => api.install(browserRoot), 0));
  }
  return api;
});
