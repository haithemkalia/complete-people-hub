/* Vues Caisse et statistiques du Relooking CRM. Les mouvements et factures viennent des API protégées. */
(function () {
  'use strict';
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const n = v => Number(v) || 0;
  const dt = v => n(v).toLocaleString('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 }) + ' DT';
  const day = v => String(v || '').slice(0, 10).split('-').reverse().join('/');
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tunis', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const monthStart = m => `${m}-01`;
  const monthEnd = m => { const [y, mo] = m.split('-').map(Number); return iso(new Date(y, mo, 0)); };
  const shiftYear = d => `${Number(d.slice(0, 4)) - 1}${d.slice(4)}`;
  const plusDays = (d, amount) => { const x = new Date(`${d}T12:00:00`); x.setDate(x.getDate() + amount); return iso(x); };
  const total = (list, f) => list.reduce((s, x) => s + n(f(x)), 0);
  const group = (list, key) => list.reduce((m, x) => { const k = key(x); (m.get(k) || m.set(k, []).get(k)).push(x); return m; }, new Map());
  const api = (url, options) => window.api(url, options);
  const labelMethod = m => ({ espece: 'Espèce', cheque: 'Chèque', carte: 'TPE', virement: 'Virement' })[String(m || '').toLowerCase()] || String(m || 'Autre');
  const modeGroup = m => ({ espece: 'Espèce', cheque: 'Chèque', carte: 'TPE', virement: 'Autre' })[String(m || '').toLowerCase()] || 'Autre';
  const kindLabel = k => ({ client_payment: 'Règlement client', client_advance: 'Avance client', expense: 'Dépense', owner_in: 'Entrée manuelle', owner_out: 'Sortie manuelle', advance_paid: 'Avance versée', refund: 'Remboursement', transfer: 'Virement interne' })[k] || k || 'Mouvement';
  const css = `
  .cv-cash{margin:8px 5px 18px;color:#ddd;font:12px Roboto,Arial,sans-serif}
  .cv-cash *{box-sizing:border-box}.cv-cash .cv-toolbar{display:flex;align-items:center;gap:5px;flex-wrap:wrap;min-height:38px;padding:5px;background:#161716;border:1px solid #3c3c3c}
  .cv-cash .cv-title{background:#a0004c;color:#fff;font-weight:700;text-transform:uppercase;padding:9px 12px;min-width:138px;text-align:center;letter-spacing:.2px}
  .cv-cash label.cv-date{display:flex;align-items:center;gap:6px;padding:0 7px;height:30px;background:#242524;color:#ddd;border:1px solid #414141;white-space:nowrap}
  .cv-cash input,.cv-cash select,.cv-cash textarea{background:#292a29;color:#eee;border:1px solid #525452;border-radius:0;padding:5px 7px;min-height:30px;font:12px Roboto,Arial,sans-serif;color-scheme:dark}
  .cv-cash input[type=date],.cv-cash input[type=month]{min-width:128px}.cv-cash select{min-width:145px}
  .cv-cash .cv-spacer{flex:1}.cv-cash .cv-btn{min-height:31px;border:1px solid #616161;background:#2b2c2b;color:#eee;padding:6px 10px;font:700 13px Roboto,Arial;cursor:pointer;text-align:center}
  .cv-cash .cv-btn:hover{filter:brightness(1.18)}.cv-cash .cv-btn.teal{background:#075b68;border-color:#187988}.cv-cash .cv-btn.green{background:#174617;border-color:#367a31}.cv-cash .cv-btn.red{background:#670b2d;border-color:#971243}.cv-cash .cv-btn.blue{background:#163744;border-color:#2c6475}
  .cv-cash .cv-note{margin:4px 0;padding:5px 3px;color:#df9aa9;font-size:10px}.cv-cash .cv-summary{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));margin:0;border:1px solid #454545;border-top:0}
  .cv-cash .cv-stat{min-height:31px;padding:7px 9px;background:#202120;border-bottom:1px solid #454545;color:#e5e5e5;display:flex;justify-content:space-between;gap:10px}.cv-cash .cv-stat:nth-child(even){background:#780b32}.cv-cash .cv-stat strong{font-weight:700;text-align:right}
  .cv-cash .cv-total{background:#850b3a;color:#fff;padding:8px 10px;margin-top:5px;font-weight:700;text-transform:uppercase;display:flex;justify-content:space-between;gap:8px}
  .cv-cash .cv-panels{display:grid;grid-template-columns:repeat(4,minmax(190px,1fr));gap:7px;margin:7px 0}.cv-cash .cv-panel{border:1px solid #3e4140;background:#1c1e1d;min-width:0}.cv-cash .cv-panel h3{margin:0;background:#050505;color:#fff;padding:7px 9px;font-size:13px;text-transform:uppercase}.cv-cash .cv-panel .cv-panel-body{max-height:280px;overflow:auto}.cv-cash .cv-panel .cv-line{display:grid;grid-template-columns:minmax(90px,1fr) auto auto;gap:7px;padding:6px 7px;border-bottom:1px solid #363836;align-items:center}.cv-cash .cv-panel .cv-line:nth-child(even){background:#222422}.cv-cash .cv-panel .cv-panel-foot{background:#005c6a;color:#fff;padding:7px 8px;font-weight:700;display:flex;justify-content:space-between}
  .cv-cash .cv-table-wrap{width:100%;overflow:auto;border:1px solid #505250;margin-top:6px}.cv-cash table{border-collapse:collapse;width:100%;min-width:800px;background:#1c1d1c;color:#ddd;font-size:12px}.cv-cash table.wide{min-width:1780px}.cv-cash th{position:sticky;top:0;background:#050505;color:#fff;padding:7px 6px;border:1px solid #4b4b4b;text-align:center;white-space:nowrap;font-size:12px}.cv-cash td{padding:6px 7px;border:1px solid #414341;vertical-align:top}.cv-cash tr:nth-child(even) td{background:#202220}.cv-cash tr.good td{background:#173812}.cv-cash tr.bad td{background:#3a0c0d}.cv-cash .cv-empty{text-align:center;color:#aaa;padding:18px!important}.cv-cash .cv-action{display:flex;gap:4px;white-space:nowrap}.cv-cash .cv-mini{padding:3px 6px;min-height:25px;font-size:12px}
  .cv-cash .cv-entry{display:flex;align-items:stretch;gap:5px;flex-wrap:wrap;background:#1b1d1c;border:1px solid #414341;margin:6px 0;padding:5px}.cv-cash .cv-entry .cv-field{flex:1 1 150px;text-align:center;padding:5px;color:#ddd;font-weight:700}.cv-cash .cv-entry .cv-field label{display:block;margin-bottom:5px}.cv-cash .cv-entry input,.cv-cash .cv-entry select,.cv-cash .cv-entry textarea{width:100%}.cv-cash .cv-denoms{display:grid;grid-template-columns:repeat(8,minmax(70px,1fr));gap:4px;padding:7px;background:#1c1d1c}.cv-cash .cv-denom{display:flex;align-items:center;justify-content:space-between;gap:4px;padding:4px;background:#252725;border:1px solid #3e403e}.cv-cash .cv-denom input{width:44px;min-width:44px;text-align:center;padding:3px}.cv-cash .cv-pagination{display:flex;align-items:center;justify-content:flex-end;gap:6px;padding:7px;color:#bbb}.cv-cash .cv-modal{position:fixed;inset:0;z-index:1800;background:#000b;display:flex;align-items:center;justify-content:center;padding:16px}.cv-cash .cv-modal-card{width:min(720px,100%);max-height:90vh;overflow:auto;background:#1c1d1c;border:1px solid #777;box-shadow:0 12px 35px #000;padding:14px}.cv-cash .cv-modal-card h3{margin:0 0 12px;background:#080808;padding:10px;color:#fff}.cv-cash .cv-modal-card .cv-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.cv-cash .cv-modal-card label{display:block;color:#ddd}.cv-cash .cv-modal-card label input{width:100%;margin-top:4px}.cv-cash .cv-modal-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:12px}
  html[data-theme=light] .cv-cash{color:#263238}html[data-theme=light] .cv-cash .cv-toolbar,html[data-theme=light] .cv-cash .cv-panel,html[data-theme=light] .cv-cash .cv-entry{background:#f4f5f5;color:#263238}html[data-theme=light] .cv-cash .cv-stat,html[data-theme=light] .cv-cash .cv-panel .cv-line,html[data-theme=light] .cv-cash td{background:#fff;color:#263238}html[data-theme=light] .cv-cash input,html[data-theme=light] .cv-cash select,html[data-theme=light] .cv-cash textarea{background:#fff;color:#263238;color-scheme:light}
  @media(max-width:900px){.cv-cash .cv-panels{grid-template-columns:repeat(2,minmax(155px,1fr))}.cv-cash .cv-denoms{grid-template-columns:repeat(4,minmax(65px,1fr))}.cv-cash .cv-title{min-width:112px}}
  @media(max-width:520px){.cv-cash .cv-panels{grid-template-columns:1fr}.cv-cash .cv-toolbar{align-items:stretch}.cv-cash .cv-toolbar>*{flex:1 1 auto}.cv-cash .cv-toolbar .cv-spacer{display:none}.cv-cash .cv-summary{grid-template-columns:1fr 1fr}.cv-cash .cv-denoms{grid-template-columns:repeat(3,minmax(65px,1fr))}}
  @media print{body>*{visibility:hidden!important}.cv-cash,.cv-cash *{visibility:visible!important}.cv-cash{position:absolute;left:0;top:0;width:100%;margin:0;color:#111;background:#fff}.cv-cash .cv-toolbar .cv-btn,.cv-cash input,.cv-cash select{display:none!important}.cv-cash table{color:#111;background:#fff}.cv-cash th{position:static;background:#ddd;color:#111}}
  `;
  if (!document.getElementById('cv-cash-style')) { const s = document.createElement('style'); s.id = 'cv-cash-style'; s.textContent = css; document.head.appendChild(s); }

  async function movements(from, to, includeVoided = false) {
    const all = [];
    for (let offset = 0; ; offset += 200) {
      const p = new URLSearchParams({ from, to, limit: '200', offset: String(offset), includeVoided: includeVoided ? '1' : '0' });
      const d = await api(`/api/business/cash/movements?${p}`);
      all.push(...(d.items || []));
      if (!d.items?.length || all.length >= n(d.total)) return all;
    }
  }
  let invoiceCache = { at: 0, rows: null };
  async function invoices() {
    if (invoiceCache.rows && Date.now() - invoiceCache.at < 30000) return invoiceCache.rows;
    invoiceCache.rows = (await api('/api/business/invoices?full=1')).items || [];
    invoiceCache.at = Date.now();
    return invoiceCache.rows;
  }
  const eligibleInvoices = (list, from, to) => list.filter(i => String(i.issued_at).slice(0, 10) >= from && String(i.issued_at).slice(0, 10) <= to && !['cancelled', 'draft'].includes(i.status));
  const isReceipt = m => ['client_payment', 'client_advance'].includes(m.kind) && n(m.amount) > 0;
  const isLive = m => !m.voidedAt && m.kind !== 'transfer';
  const sums = list => ({ in: total(list.filter(m => n(m.amount) > 0), m => m.amount), out: -total(list.filter(m => n(m.amount) < 0), m => m.amount), net: total(list, m => m.amount) });
  const movementName = m => m.clientName || m.counterparty || (m.expenseLabel || '') || '—';
  const button = (action, text, kind = 'blue') => `<button type="button" class="cv-btn ${kind}" data-action="${esc(action)}">${text}</button>`;
  const dateField = (label, name, value) => `<label class="cv-date">${label}<input type="date" data-field="${name}" value="${esc(value)}"></label>`;
  const monthField = (label, name, value) => `<label class="cv-date">${label}<input type="month" data-field="${name}" value="${esc(value)}"></label>`;
  const table = (headers, rows, cls = '') => `<div class="cv-table-wrap"><table class="${cls}"><thead><tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.join('') : `<tr><td colspan="${headers.length}" class="cv-empty">Aucune donnée sur cette période</td></tr>`}</tbody></table></div>`;
  const statbar = pairs => `<div class="cv-summary">${pairs.map(([k, v]) => `<div class="cv-stat"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`).join('')}</div>`;
  const totalbar = (label, value) => `<div class="cv-total"><span>${esc(label)}</span><span>${esc(value)}</span></div>`;
  const toolbar = (title, parts) => `<div class="cv-toolbar"><div class="cv-title">${esc(title)}</div>${parts.join('')}<span class="cv-spacer"></span></div>`;
  const monthList = (from, to) => { const out = []; let [y, m] = from.slice(0, 7).split('-').map(Number); const last = to.slice(0, 7); for (let i = 0; i < 80; i++) { const v = `${y}-${String(m).padStart(2, '0')}`; out.push(v); if (v >= last) break; if (++m > 12) { y++; m = 1; } } return out; };
  const csv = (name, rows) => {
    const text = '\ufeff' + rows.map(r => r.map(c => `"${String(c ?? '').replace(/^[=+@]/, "'$&").replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })); a.download = `${name}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const invoiceTax = (inv, rate) => total((inv.lines || []).filter(l => Math.abs(n(l.tax_rate) - rate) < .01), l => {
    const ttc = Math.max(0, n(l.quantity) * n(l.unit_price_ttc) - n(l.discount_ttc));
    return ttc / (1 + rate / 100);
  });
  const invoiceAmount = i => n(i.total_ttc);
  const state = {
    cj: { date: today() }, cm: { month: today().slice(0, 7) },
    dc: { from: monthStart(today().slice(0, 7)), to: today(), employee: '', item: '' },
    ca: { from: monthStart(today().slice(0, 7)), to: today() },
    mc: { from: monthStart(today().slice(0, 7)), to: today(), q: '', method: '', page: 1, pageSize: 15, rows: [] },
    de: { from: monthStart(today().slice(0, 7)), to: today(), closeDate: today(), counts: {} },
    ec: { from: monthStart(today().slice(0, 7)), to: today() }
  };
  const exports = {};

  function dailyMovementRows(rows) {
    return rows.slice().sort((a, b) => String(a.operation_date || a.date).localeCompare(String(b.operation_date || b.date))).map(m => `<tr class="${n(m.amount) >= 0 ? 'good' : 'bad'}"><td>${day(m.date)}</td><td>${esc(labelMethod(m.method))}</td><td>${esc(movementName(m))}</td><td>${esc(kindLabel(m.kind))}</td><td>${esc(m.description || '—')}</td><td style="text-align:right">${dt(m.amount)}</td></tr>`);
  }
  const modePanels = rows => ['Espèce', 'Chèque', 'Autre', 'TPE'].map(mode => {
    const list = rows.filter(m => modeGroup(m.method) === mode);
    return `<section class="cv-panel"><h3>${mode}</h3><div class="cv-panel-body">${list.length ? list.map(m => `<div class="cv-line"><span>${esc(movementName(m))}</span><span>${day(m.date)}</span><b>${dt(m.amount)}</b></div>`).join('') : '<div class="cv-line"><span>Pas de paiement pour ce mode de règlement</span><span></span><b></b></div>'}</div><div class="cv-panel-foot"><span>Total ${mode.toLowerCase()}</span><span>${dt(total(list, m => m.amount))}</span></div></section>`;
  }).join('');

  async function viewDay() {
    const s = state.cj, date = s.date, month = date.slice(0, 7), [dayRows, monthRows, prevRows, balance] = await Promise.all([
      movements(date, date), movements(monthStart(month), date), movements(shiftYear(monthStart(month)), shiftYear(date)), api(`/api/business/cash/summary?date=${encodeURIComponent(date)}`)
    ]);
    const live = dayRows.filter(isLive), monthLive = monthRows.filter(isLive), prevLive = prevRows.filter(isLive);
    const currentSum = total(monthLive, m => m.amount), prevSum = total(prevLive, m => m.amount);
    const delta = prevSum ? `${((currentSum - prevSum) / Math.abs(prevSum) * 100).toFixed(1).replace('.', ',')} %` : '—';
    exports.cj = [['Date', 'Mode', 'Tiers', 'Nature', 'Commentaire', 'Montant'], ...live.map(m => [day(m.date), labelMethod(m.method), movementName(m), kindLabel(m.kind), m.description || '', m.amount])];
    const parts = [dateField('Caisse du jour', 'date', date), button('pay', 'Créer les modes de paiement', 'blue'), button('print', '▣ Imprimer le ticket Z en PDF', 'red'), button('to-treasury', 'Ouvrir Trésorerie', 'teal')];
    return toolbar('Caisse du jour', parts) + statbar([
      [`Total caisse du mois au ${day(date)}`, dt(currentSum)], ['Total caisse du jour', dt(total(live, m => m.amount))],
      [`Comparatif au ${day(shiftYear(date))} · ${delta}`, dt(prevSum)], ['Total caisse du mois', dt(total(monthLive, m => m.amount))],
      ['Solde caisse (espèces)', dt(balance.caisse)], ['Solde banque', dt(balance.banque)]
    ]) + `<div class="cv-panels">${modePanels(live)}</div>` + totalbar('Total des caisses du jour', dt(total(live, m => m.amount))) +
      table(['Date', 'Mode', 'Client / tiers', 'Nature', 'Commentaire', 'Montant'], dailyMovementRows(live));
  }
  async function viewMonth() {
    const s = state.cm, month = s.month, from = monthStart(month), to = monthEnd(month), prev = shiftYear(month), [rows, prior] = await Promise.all([
      movements(from, to), movements(monthStart(prev), monthEnd(prev))
    ]);
    const live = rows.filter(isLive), prevLive = prior.filter(isLive), a = sums(live), b = sums(prevLive);
    exports.cm = [['Date', 'Mode', 'Tiers', 'Nature', 'Commentaire', 'Montant'], ...live.map(m => [day(m.date), labelMethod(m.method), movementName(m), kindLabel(m.kind), m.description || '', m.amount])];
    const parts = [monthField('Caisse du mois', 'month', month), button('pay', 'Gérer les modes de paiement', 'blue'), button('print', '▣ Imprimer le ticket Z en PDF', 'red'), button('csv', '✕ Exporter au format Excel', 'green'), button('monthly-close', 'Dé-clôturer et re-clôturer la caisse du mois', 'red')];
    const byDay = [...group(live, m => String(m.date).slice(0, 10))].sort(([x], [y]) => x.localeCompare(y)).map(([d, list]) => `<tr><td>${day(d)}</td><td>${dt(total(list.filter(m => m.amount > 0), m => m.amount))}</td><td>${dt(-total(list.filter(m => m.amount < 0), m => m.amount))}</td><td>${dt(total(list, m => m.amount))}</td><td>${list.length}</td></tr>`);
    return toolbar('Caisse du mois', parts) + statbar([['Total des caisses du mois', dt(a.net)], ['Entrées', dt(a.in)], ['Sorties', dt(a.out)], [`Comparatif ${prev}`, dt(b.net)], ['Écart à N-1', b.net ? `${((a.net - b.net) / Math.abs(b.net) * 100).toFixed(1).replace('.', ',')} %` : '—']]) +
      `<div class="cv-panels">${modePanels(live)}</div>` + totalbar('Total des caisses du mois', dt(a.net)) + table(['Date', 'Entrées', 'Sorties', 'Solde', 'Opérations'], byDay);
  }
  async function viewInvoiceDetail() {
    const s = state.dc, [raw, all] = await Promise.all([invoices(), movements(s.from, s.to)]);
    let list = eligibleInvoices(raw, s.from, s.to);
    if (s.employee) list = list.filter(i => (i.employee_name || '') === s.employee);
    if (s.item) list = list.filter(i => (i.lines || []).some(l => l.label === s.item));
    const employees = [...new Set(eligibleInvoices(raw, s.from, s.to).map(i => i.employee_name).filter(Boolean))].sort();
    const items = [...new Set(eligibleInvoices(raw, s.from, s.to).flatMap(i => (i.lines || []).map(l => l.label)).filter(Boolean))].sort();
    const details = list.slice().sort((a, b) => String(b.issued_at).localeCompare(String(a.issued_at)) || n(b.id) - n(a.id));
    const rowData = details.map(i => {
      const t5 = invoiceTax(i, 5.5), t19 = invoiceTax(i, 19), ht = n(i.subtotal_ht) || t5 + t19;
      const paid = all.filter(m => Number(m.invoiceId) === Number(i.id) && isReceipt(m));
      const method = [...new Set(paid.map(m => labelMethod(m.method)))].join(' + ') || i.payment_mode || '—';
      const client = `${i.last_name || ''} ${i.first_name || ''}`.trim() || 'Client non lié';
      const lines = (i.lines || []).map(l => `${l.label} (${n(l.quantity) || 1}) · ${dt((n(l.quantity) * n(l.unit_price_ttc)) - n(l.discount_ttc))}`).join('<br>');
      return `<tr><td>${day(i.issued_at)}</td><td><span style="color:#7fd36a">${esc(i.invoice_number)}</span></td><td>${esc(client)}</td><td>${esc(i.employee_name || '—')}</td><td>${esc(method)}</td><td>${dt(t5)}</td><td>${dt(t19)}</td><td>${dt(ht)}</td><td>${dt(invoiceAmount(i))}</td><td>${lines || '—'}</td></tr>`;
    });
    exports.dc = [['Date', 'N°', 'Client', 'Employé', 'Paiement', 'HT 5,5 %', 'HT 19 %', 'Total HT', 'Total TTC', 'Prestations / produits'], ...details.map(i => [day(i.issued_at), i.invoice_number, `${i.last_name || ''} ${i.first_name || ''}`.trim(), i.employee_name || '', i.payment_mode || '', invoiceTax(i, 5.5), invoiceTax(i, 19), i.subtotal_ht, i.total_ttc, (i.lines || []).map(l => `${l.label} (${l.quantity})`).join(', ')])];
    const parts = [dateField('Du', 'from', s.from), dateField('Au', 'to', s.to), `<select data-field="employee"><option value="">— Trier par employé —</option>${employees.map(x => `<option ${s.employee === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`, `<select data-field="item"><option value="">— Trier par produit/prestation —</option>${items.map(x => `<option ${s.item === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`, button('print', '▣ Imprimer le format PDF', 'red'), button('csv', '✕ Exporter au format Excel', 'green')];
    return toolbar('Détail caisse', parts) + '<div class="cv-note">(Mode facture) · Les lignes sont lues depuis les factures enregistrées dans le CRM.</div>' +
      statbar([['Factures', String(details.length)], ['Total HT', dt(total(details, i => i.subtotal_ht))], ['Total TTC', dt(total(details, invoiceAmount))], ['Encaissé sur la période', dt(total(all.filter(isReceipt), m => m.amount))]]) +
      table(['Date ▴', 'N° ▾', 'Client ▾', 'Employé ▾', 'Paiement', 'HT 5.50 % ▾', 'HT 19.00 % ▾', 'Total HT ▾', 'Total TTC ▾', 'Prestations / Produits'], rowData);
  }
  async function viewRevenue() {
    const s = state.ca, [raw, all] = await Promise.all([invoices(), movements(s.from, s.to)]);
    const invoicesInRange = eligibleInvoices(raw, s.from, s.to);
    const days = new Set([...invoicesInRange.map(i => String(i.issued_at).slice(0, 10)), ...all.filter(isLive).map(m => String(m.date).slice(0, 10))]);
    const rows = [...days].sort().map(d => {
      const inv = invoicesInRange.filter(i => String(i.issued_at).slice(0, 10) === d);
      const mov = all.filter(m => isLive(m) && String(m.date).slice(0, 10) === d);
      const byRate = (rate, predicate) => total(inv.flatMap(i => (i.lines || []).filter(l => Math.abs(n(l.tax_rate) - rate) < .01 && predicate(l)).map(l => ({ l }))), x => {
        const ttc = Math.max(0, n(x.l.quantity) * n(x.l.unit_price_ttc) - n(x.l.discount_ttc)); return ttc / (1 + rate / 100);
      });
      const tax = (rate, predicate) => byRate(rate, predicate) * rate / 100;
      const products = l => !l.service_id;
      const services = l => Boolean(l.service_id);
      const p55 = byRate(5.5, products), v55 = tax(5.5, products), p19 = byRate(19, products), v19 = tax(19, products);
      const s19 = byRate(19, services), sv19 = tax(19, services);
      const cash = total(mov.filter(m => m.method === 'espece' && m.amount > 0 && isReceipt(m)), m => m.amount);
      const cheque = total(mov.filter(m => m.method === 'cheque' && m.amount > 0 && isReceipt(m)), m => m.amount);
      const tpe = total(mov.filter(m => m.method === 'carte' && m.amount > 0 && isReceipt(m)), m => m.amount);
      const other = total(mov.filter(m => !['espece', 'cheque', 'carte'].includes(m.method) && m.amount > 0 && isReceipt(m)), m => m.amount);
      const sales = total(inv, invoiceAmount), paid = total(inv, i => i.paid_ttc), open = Math.max(0, sales - paid);
      const outCash = -total(mov.filter(m => m.method === 'espece' && m.amount < 0 && m.kind === 'expense'), m => m.amount);
      const outCheque = -total(mov.filter(m => m.method === 'cheque' && m.amount < 0 && m.kind === 'expense'), m => m.amount);
      const ht = p55 + p19 + s19, vat = v55 + v19 + sv19;
      const vals = [day(d), p55, v55, p19, v19, s19, sv19, 0, 0, ht, sales, cash, cheque, other, tpe, open, outCash, outCheque];
      const collection = cash + cheque + other + tpe;
      return { d, inv, vals, collection, sales };
    });
    const format = (v, idx) => idx === 0 ? v : n(v).toLocaleString('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
    exports.ca = [['Date', 'Produits HT 5.50 %', 'TVA 5.50 %', 'Produits HT 19 %', 'TVA 19 %', 'Prestation HT 19 %', 'TVA prestation', 'Bon HT 19 %', 'TVA bon', 'Journée HT', 'Journée TTC', 'Espèce', 'Chèque', 'Autre', 'TPE', 'À régler', 'Sortie espèce', 'Sortie chèque'], ...rows.map(r => r.vals.map(format))];
    const parts = [dateField('Du', 'from', s.from), dateField('Au', 'to', s.to), button('print', '▣ Imprimer le format PDF', 'red'), button('csv', '✕ Exporter au format Excel', 'green')];
    const body = rows.map(r => `<tr class="${r.collection + .005 >= r.sales ? 'good' : 'bad'}">${r.vals.map((v, idx) => `<td style="text-align:${idx ? 'right' : 'center'}">${idx ? esc(format(v, idx)) : esc(v)}</td>`).join('')}</tr>`);
    const totals = new Array(18).fill(0); totals[0] = 'Total'; rows.forEach(r => r.vals.forEach((v, i) => { if (i) totals[i] += n(v); }));
    body.push(`<tr>${totals.map((v, i) => `<td style="background:#720a32;font-weight:700;text-align:${i ? 'right' : 'center'}">${i ? esc(format(v, i)) : 'Total'}</td>`).join('')}</tr>`);
    return toolbar('Chiffre d’affaires', parts) + '<div class="cv-note"><span style="background:#173812;padding:2px 5px">Mode encaissement</span> et <span style="background:#3a0c0d;padding:2px 5px">Mode facturé</span></div>' +
      statbar([['Factures émises', String(invoicesInRange.length)], ['Journée TTC', dt(total(invoicesInRange, invoiceAmount))], ['Encaissé', dt(total(all.filter(isReceipt), m => m.amount))], ['Reste à payer', dt(total(invoicesInRange, i => Math.max(0, n(i.total_ttc) - n(i.paid_ttc))))]]) +
      table(['Date', 'Produits HT<br>5.50 %', 'Produits TVA<br>5.50 %', 'Produits HT<br>19.00 %', 'Produits TVA<br>19.00 %', 'Prestation HT<br>19.00 %', 'Prestation TVA<br>19.00 %', 'Bon HT<br>19.00 %', 'Bon TVA<br>19.00 %', 'Journée HT', 'Journée TTC', 'Espèce', 'Chèque', 'Autre', 'TPE', 'À régler', 'Sortie<br>espèce', 'Sortie<br>chèque'], body, 'wide');
  }

  function movementRow(m) {
    const status = m.voidedAt ? 'Annulé' : m.reviewFlag ? 'À vérifier' : kindLabel(m.kind);
    const actions = `<div class="cv-action">${!m.voidedAt && !['transfer', 'refund'].includes(m.kind) ? `<button class="cv-btn cv-mini blue" data-action="edit-movement" data-id="${esc(m.id)}">Modifier</button>` : ''}${!m.voidedAt && window.RELOOKING_USER?.role === 'admin' ? `<button class="cv-btn cv-mini red" data-action="void-movement" data-id="${esc(m.id)}">Annuler</button>` : ''}</div>`;
    return `<tr class="${m.voidedAt ? 'bad' : n(m.amount) >= 0 ? 'good' : 'bad'}"><td>${day(m.date)}</td><td>${esc(labelMethod(m.method))}</td><td>${esc(movementName(m))}</td><td style="text-align:right">${dt(m.amount)}</td><td>${esc(status)}</td><td>${esc(m.createdBy || '—')}</td><td>${esc(m.description || '—')}</td><td>${actions}</td></tr>`;
  }
  async function viewMovements() {
    const s = state.mc, all = await movements(s.from, s.to, true);
    let filtered = all;
    if (s.method) filtered = filtered.filter(m => m.method === s.method);
    if (s.q) { const q = s.q.toLowerCase(); filtered = filtered.filter(m => `${movementName(m)} ${m.description || ''} ${m.kind || ''}`.toLowerCase().includes(q)); }
    s.rows = all;
    const pages = Math.max(1, Math.ceil(filtered.length / s.pageSize)); s.page = Math.min(s.page, pages);
    const pageRows = filtered.slice((s.page - 1) * s.pageSize, s.page * s.pageSize);
    const live = all.filter(isLive), sumsNow = sums(live);
    exports.mc = [['Date', 'Mode', 'Tiers', 'Montant', 'Nature', 'Auteur', 'Commentaire', 'Annulé le'], ...filtered.map(m => [day(m.date), labelMethod(m.method), movementName(m), m.amount, kindLabel(m.kind), m.createdBy, m.description, m.voidedAt || ''])];
    const parts = [dateField('Du', 'from', s.from), dateField('Au', 'to', s.to), `<input type="search" data-field="q" value="${esc(s.q)}" placeholder="Rechercher client / commentaire">`, `<select data-field="method"><option value="">Tous les moyens</option>${['espece', 'cheque', 'carte', 'virement'].map(m => `<option value="${m}" ${s.method === m ? 'selected' : ''}>${labelMethod(m)}</option>`).join('')}</select>`, button('csv', '✕ Exporter au format Excel', 'green')];
    const entry = `<form class="cv-entry" data-form="movement"><div class="cv-field"><label>Je souhaite</label><select name="direction"><option value="in">Ajouter</option><option value="out">Enlever</option></select></div><div class="cv-field"><label>Montant <i>(requis)</i></label><input name="amount" type="number" min="0.001" step="0.001" placeholder="0,000" required></div><div class="cv-field"><label>Moyen <i>(requis)</i></label><select name="method"><option value="espece">Espèce</option><option value="cheque">Chèque</option></select></div><div class="cv-field"><label>Commentaire / motif</label><input name="description" maxlength="255" placeholder="Motif obligatoire"></div><div class="cv-field cv-cheque-fields" hidden><label>Banque du chèque</label><input name="chequeBank" maxlength="60"><label>N° du chèque</label><input name="chequeNumber" inputmode="numeric" maxlength="7"></div><div class="cv-field" style="flex:0 0 110px;align-self:center">${button('submit-movement', 'VALIDER', 'teal')}</div></form>`;
    return toolbar('Mouvement caisse', parts) + statbar([['Espèces', dt(total(live.filter(m => m.account === 'caisse'), m => m.amount))], ['Chèque / banque', dt(total(live.filter(m => m.account === 'banque'), m => m.amount))], ['Entrées de la période', dt(sumsNow.in)], ['Sorties de la période', dt(sumsNow.out)]]) + entry +
      `<div class="cv-pagination"><span>${filtered.length} transaction(s)</span><span>Page ${s.page} / ${pages}</span><button class="cv-btn cv-mini" data-action="page-prev" ${s.page <= 1 ? 'disabled' : ''}>‹</button><button class="cv-btn cv-mini" data-action="page-next" ${s.page >= pages ? 'disabled' : ''}>›</button><label>Afficher <select data-field="pageSize"><option ${s.pageSize === 15 ? 'selected' : ''}>15</option><option ${s.pageSize === 30 ? 'selected' : ''}>30</option><option ${s.pageSize === 50 ? 'selected' : ''}>50</option></select></label></div>` +
      table(['Date', 'Moyen', 'Tiers', 'Mouvement de caisse', 'Nature / état', 'Modifié par', 'Commentaire', 'Action'], pageRows.map(movementRow));
  }
  const denominations = [500, 200, 100, 50, 20, 10, 5, 2, 1, .5, .2, .1, .05, .02, .01];
  async function viewClosures() {
    const s = state.de, months = monthList(s.from, s.to);
    const reconciliations = await Promise.all(months.map(m => api(`/api/business/cash/reconciliation?month=${m}`)));
    const closures = reconciliations.flatMap(x => x.closures || []).filter(c => String(c.date).slice(0, 10) >= s.from && String(c.date).slice(0, 10) <= s.to);
    exports.de = [['Date clôture', 'Espèces comptées', 'Espèces théoriques', 'Écart', 'Clôturé par'], ...closures.map(c => [day(c.date), c.countedCash, c.theoreticalCash, c.gap, c.closedBy])];
    const denom = denominations.map((d, i) => `<label class="cv-denom"><span>${d.toLocaleString('fr-FR')} DT</span><input type="number" min="0" step="1" value="${esc(s.counts[i] || 0)}" data-denom="${i}" aria-label="Nombre de billets ou pièces de ${d} DT"></label>`).join('');
    const counted = denominations.reduce((sum, d, i) => sum + d * n(s.counts[i]), 0);
    const admin = window.RELOOKING_USER?.role === 'admin';
    const closeForm = `<form class="cv-entry" data-form="closure"><div class="cv-field"><label>Caisse du jour</label><input type="date" name="date" value="${esc(s.closeDate)}" required></div><div class="cv-field"><label>Total espèces comptées</label><input data-count-total type="number" readonly value="${counted.toFixed(3)}"></div><div class="cv-field"><label>Note</label><input name="note" maxlength="255" placeholder="Commentaire sur la clôture"></div><div class="cv-field" style="flex:0 0 150px">${admin ? button('save-closure', 'VALIDER LA CLÔTURE', 'teal') : '<span>Clôture réservée à l’administrateur</span>'}</div></form><div class="cv-denoms">${denom}</div>`;
    const rows = closures.sort((a, b) => String(b.date).localeCompare(String(a.date))).map(c => `<tr><td>${day(c.date)}</td><td>${c.countedCash == null ? '—' : dt(c.countedCash)}</td><td>${c.theoreticalCash == null ? '—' : dt(c.theoreticalCash)}</td><td>${c.gap == null ? '—' : dt(c.gap)}</td><td>${esc(c.closedBy || '—')}</td><td>${admin ? `<div class="cv-action"><button class="cv-btn cv-mini blue" data-action="load-closure" data-date="${esc(String(c.date).slice(0, 10))}" data-count="${esc(c.countedCash ?? '')}">Modifier</button><button class="cv-btn cv-mini red" data-action="reopen-closure" data-date="${esc(String(c.date).slice(0, 10))}">Dé-clôturer</button></div>` : '—'}</td></tr>`);
    const parts = [dateField('Période du', 'from', s.from), dateField('Au', 'to', s.to), button('csv', '✕ Exporter au format Excel', 'green'), button('print', '▣ Imprimer', 'red')];
    return toolbar('Détail espèces', parts) + '<div class="cv-note">Comptage des billets et pièces · le total est comparé au solde théorique de caisse.</div>' + closeForm + totalbar('Clôtures de caisse', `${closures.length}`) + table(['Date clôture', 'Espèces comptées', 'Espèces théoriques', 'Écart', 'Clôturé par', 'Actions'], rows);
  }
  const accountFields = [
    ['caisse', 'Compte de caisse (espèces)'], ['banque', 'Compte de banque (chèque, carte, virement)'],
    ['recette', 'Compte de recettes clients'], ['avance', 'Compte des avances clients'], ['depense', 'Compte de dépenses'],
    ['apport', 'Compte des apports'], ['retrait', 'Compte des retraits'], ['remboursement', 'Compte des remboursements']
  ];
  async function loadCodes() {
    try { const data = await api('/api/state'); return data.relooking_cash_accounting_codes_v1 || {}; } catch { return {}; }
  }
  async function viewAccounting() {
    const s = state.ec, [rows, codes] = await Promise.all([movements(s.from, s.to, true), loadCodes()]);
    const labels = { client_payment: 'recette', client_advance: 'avance', expense: 'depense', advance_paid: 'depense', owner_in: 'apport', owner_out: 'retrait', refund: 'remboursement', transfer: 'banque' };
    const ledger = rows.filter(m => !m.voidedAt && m.kind !== 'transfer').map(m => {
      const debit = n(m.amount) >= 0 ? (m.account === 'caisse' ? 'caisse' : 'banque') : (labels[m.kind] || 'depense');
      const credit = n(m.amount) >= 0 ? (labels[m.kind] || 'recette') : (m.account === 'caisse' ? 'caisse' : 'banque');
      return { m, debit, credit, amount: Math.abs(n(m.amount)) };
    });
    exports.ec = [['Date', 'Pièce', 'Libellé', 'Compte débit', 'Compte crédit', 'Débit', 'Crédit', 'Mode'], ...ledger.map(x => [day(x.m.date), x.m.invoiceId || x.m.id, movementName(x.m), codes[x.debit] || '', codes[x.credit] || '', x.amount, x.amount, labelMethod(x.m.method)])];
    const parts = [dateField('Du', 'from', s.from), dateField('Au', 'to', s.to), button('csv', '✕ Exporter au format Excel', 'green'), window.RELOOKING_USER?.role === 'admin' ? button('account-codes', 'Gérer les numéros de comptes', 'red') : ''];
    const tableRows = ledger.slice().sort((a, b) => String(b.m.date).localeCompare(String(a.m.date))).map(x => `<tr><td>${day(x.m.date)}</td><td>${esc(x.m.invoiceId || x.m.id)}</td><td>${esc(movementName(x.m))} · ${esc(kindLabel(x.m.kind))}</td><td>${esc(codes[x.debit] || 'À configurer')}</td><td>${esc(codes[x.credit] || 'À configurer')}</td><td style="text-align:right">${dt(x.amount)}</td><td style="text-align:right">${dt(x.amount)}</td><td>${esc(labelMethod(x.m.method))}</td></tr>`);
    return toolbar('Écritures comptables', parts) + '<div class="cv-note">Journal calculé à partir des mouvements de trésorerie non annulés. Les numéros de comptes sont configurés par l’administrateur.</div>' +
      statbar([['Écritures', String(ledger.length)], ['Total mouvements', dt(total(ledger, x => x.amount))], ['Comptes sans numéro', String(accountFields.filter(([k]) => !codes[k]).length)]]) +
      table(['Date', 'N° pièce', 'Libellé', 'Compte débit', 'Compte crédit', 'Débit', 'Crédit', 'Mode'], tableRows);
  }

  async function paint(host, id, run) {
    const renderers = { cj: viewDay, cm: viewMonth, dc: viewInvoiceDetail, ca: viewRevenue, mc: viewMovements, de: viewClosures, ec: viewAccounting };
    host.innerHTML = `<div class="cv-cash"><div class="cv-toolbar"><div class="cv-title">${esc(({ cj: 'Caisse du jour', cm: 'Caisse du mois', dc: 'Détail caisse', ca: 'Chiffre d’affaires', mc: 'Mouvement caisse', de: 'Détail espèces', ec: 'Écritures comptables' })[id])}</div><span>Chargement des données enregistrées…</span></div></div>`;
    try {
      const content = await renderers[id]();
      if (host.dataset.cvRun !== String(run)) return;
      host.innerHTML = `<div class="cv-cash">${content}</div>`;
      bind(host, id);
    } catch (error) {
      if (host.dataset.cvRun === String(run)) host.innerHTML = `<div class="cv-cash"><div class="cv-toolbar"><div class="cv-title">${esc(({ cj: 'Caisse du jour', cm: 'Caisse du mois', dc: 'Détail caisse', ca: 'Chiffre d’affaires', mc: 'Mouvement caisse', de: 'Détail espèces', ec: 'Écritures comptables' })[id])}</div></div><p class="cv-note">Lecture impossible : ${esc(error.message || 'erreur de service')}</p></div>`;
    }
  }
  function bind(host, id) {
    host.querySelectorAll('[data-field]').forEach(el => {
      el.addEventListener('change', () => {
        const k = el.dataset.field, s = state[id];
        s[k] = el.value;
        if (id === 'mc') s.page = 1;
        const run = Number(host.dataset.cvRun) + 1; host.dataset.cvRun = String(run); paint(host, id, run);
      });
      if (el.dataset.field === 'q') el.addEventListener('input', () => { state.mc.q = el.value; state.mc.page = 1; clearTimeout(host._cvSearchTimer); host._cvSearchTimer = setTimeout(() => { const run = Number(host.dataset.cvRun) + 1; host.dataset.cvRun = String(run); paint(host, id, run); }, 240); });
    });
    host.querySelectorAll('[data-denom]').forEach(el => el.addEventListener('input', () => {
      state.de.counts[Number(el.dataset.denom)] = el.value;
      const sum = denominations.reduce((t, d, i) => t + d * n(state.de.counts[i]), 0);
      const target = host.querySelector('[data-count-total]'); if (target) target.value = sum.toFixed(3);
    }));
    host.querySelector('[data-field="method"]')?.addEventListener('change', () => {});
    host.querySelector('[data-field="q"]')?.addEventListener('input', () => {});
    host.querySelector('[data-form="movement"] select[name="method"]')?.addEventListener('change', e => {
      const holder = host.querySelector('.cv-cheque-fields'); if (holder) holder.hidden = e.target.value !== 'cheque';
    });
    host.querySelector('[data-form="movement"]')?.addEventListener('submit', async e => {
      e.preventDefault();
      const f = new FormData(e.currentTarget), direction = f.get('direction'), method = f.get('method'), amount = String(f.get('amount') || '').replace(',', '.');
      const description = String(f.get('description') || '').trim();
      if (!description) { alert('Saisissez un motif pour cette entrée ou sortie.'); return; }
      if (!confirm(`${direction === 'in' ? 'Ajouter' : 'Enlever'} ${amount} DT ${method === 'cheque' ? 'par chèque' : 'en espèces'} au journal de trésorerie ?`)) return;
      const body = { kind: direction === 'in' ? 'owner_in' : 'owner_out', amount, method, date: today(), description, counterparty: 'Ajustement de caisse', chequeBank: f.get('chequeBank'), chequeNumber: f.get('chequeNumber') };
      try { await api('/api/business/cash/movements', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); state.mc.page = 1; const run = Number(host.dataset.cvRun) + 1; host.dataset.cvRun = String(run); paint(host, id, run); }
      catch (error) { if (error.data?.confirmable && confirm('Une opération similaire existe déjà. Confirmer l’ajout ?')) { try { await api('/api/business/cash/movements', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, confirmDuplicate: true }) }); const run = Number(host.dataset.cvRun) + 1; host.dataset.cvRun = String(run); paint(host, id, run); } catch (e2) { alert(e2.message); } } else alert(error.message); }
    });
    host.querySelectorAll('[data-action]').forEach(el => el.addEventListener('click', async () => {
      const action = el.dataset.action;
      if (action === 'print') { window.print(); return; }
      if (action === 'csv') { csv(id, exports[id] || []); return; }
      if (action === 'pay') { window.go?.('pay'); return; }
      if (action === 'to-treasury') { location.href = '/tresorerie'; return; }
      if (action === 'monthly-close') { window.go?.('de'); return; }
      if (action === 'page-prev' || action === 'page-next') { state.mc.page += action === 'page-next' ? 1 : -1; const run = Number(host.dataset.cvRun) + 1; host.dataset.cvRun = String(run); paint(host, id, run); return; }
      if (action === 'edit-movement') { const m = state.mc.rows.find(x => String(x.id) === String(el.dataset.id)); if (m) editMovement(host, id, m); return; }
      if (action === 'void-movement') {
        if (window.RELOOKING_USER?.role !== 'admin' || !confirm('Annuler ce mouvement dans le journal ? Il restera conservé avec son statut annulé.')) return;
        try { await api(`/api/business/cash/movements/${encodeURIComponent(el.dataset.id)}`, { method: 'DELETE' }); const run = Number(host.dataset.cvRun) + 1; host.dataset.cvRun = String(run); paint(host, id, run); } catch (error) { alert(error.message); }
        return;
      }
      if (action === 'load-closure') { state.de.closeDate = el.dataset.date; state.de.counts = {}; const input = host.querySelector('[data-form="closure"] [name="date"]'); if (input) input.value = state.de.closeDate; const totalInput = host.querySelector('[data-count-total]'); if (totalInput) totalInput.value = el.dataset.count || ''; return; }
      if (action === 'reopen-closure') {
        if (window.RELOOKING_USER?.role !== 'admin' || !confirm(`Supprimer la clôture du ${day(el.dataset.date)} ? Les mouvements de trésorerie ne seront pas modifiés.`)) return;
        try { await api(`/api/business/cash/close/${encodeURIComponent(el.dataset.date)}`, { method: 'DELETE' }); const run = Number(host.dataset.cvRun) + 1; host.dataset.cvRun = String(run); paint(host, id, run); } catch (error) { alert(error.message); }
        return;
      }
      if (action === 'save-closure') {
        const form = host.querySelector('[data-form="closure"]'); if (!form) return;
        const fd = new FormData(form), countedCash = host.querySelector('[data-count-total]')?.value || '0';
        if (!confirm(`Enregistrer la clôture du ${day(fd.get('date'))} pour ${dt(countedCash)} ?`)) return;
        try { await api('/api/business/cash/close', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date: fd.get('date'), countedCash, note: fd.get('note') }) }); const run = Number(host.dataset.cvRun) + 1; host.dataset.cvRun = String(run); paint(host, id, run); }
        catch (error) { alert(error.message); }
        return;
      }
      if (action === 'account-codes') { configureCodes(host, id); }
    }));
  }
  function editMovement(host, id, m) {
    const holder = document.createElement('div'); holder.className = 'cv-modal';
    holder.innerHTML = `<div class="cv-modal-card"><h3>Modifier un mouvement de caisse</h3><form data-edit-form><div class="cv-form-grid"><label>Date<input name="date" type="date" value="${esc(String(m.date).slice(0, 10))}" required></label><label>Montant<input name="amount" type="number" step="0.001" min="0.001" value="${Math.abs(n(m.amount))}" required></label><label>Moyen<select name="method"><option value="espece" ${m.method === 'espece' ? 'selected' : ''}>Espèce</option><option value="cheque" ${m.method === 'cheque' ? 'selected' : ''}>Chèque</option><option value="carte" ${m.method === 'carte' ? 'selected' : ''}>TPE / carte</option><option value="virement" ${m.method === 'virement' ? 'selected' : ''}>Virement</option></select></label><label>Tiers<input name="counterparty" value="${esc(m.counterparty || m.clientName || '')}"></label><label>Commentaire<input name="description" value="${esc(m.description || '')}"></label><label>Catégorie (dépense)<input name="category" value="${esc(m.expenseCategory || '')}"></label><label>Banque du chèque<input name="chequeBank" value="${esc(m.chequeBank || '')}"></label><label>Numéro du chèque<input name="chequeNumber" value="${esc(m.chequeNumber || '')}" maxlength="7"></label></div><div class="cv-modal-actions"><button type="button" class="cv-btn" data-cancel>Annuler</button><button type="submit" class="cv-btn teal">Enregistrer</button></div></form></div>`;
    holder.addEventListener('click', e => { if (e.target === holder || e.target.closest('[data-cancel]')) holder.remove(); });
    holder.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault(); const f = new FormData(e.currentTarget);
      const body = Object.fromEntries(f.entries()); body.amount = Math.abs(n(body.amount)); if (n(m.amount) < 0) body.amount = -body.amount;
      try { await api(`/api/business/cash/movements/${encodeURIComponent(m.id)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); holder.remove(); const run = Number(host.dataset.cvRun) + 1; host.dataset.cvRun = String(run); paint(host, id, run); }
      catch (error) { alert(error.message); }
    });
    host.appendChild(holder);
  }
  function configureCodes(host, id) {
    const holder = document.createElement('div'); holder.className = 'cv-modal';
    loadCodes().then(codes => {
      holder.innerHTML = `<div class="cv-modal-card"><h3>Gérer les numéros de comptes</h3><form data-codes><div class="cv-form-grid">${accountFields.map(([k, label]) => `<label>${esc(label)}<input name="${k}" value="${esc(codes[k] || '')}" maxlength="32" placeholder="Numéro de compte"></label>`).join('')}</div><div class="cv-modal-actions"><button type="button" class="cv-btn" data-cancel>Annuler</button><button type="submit" class="cv-btn teal">Enregistrer les comptes</button></div></form></div>`;
      holder.addEventListener('click', e => { if (e.target === holder || e.target.closest('[data-cancel]')) holder.remove(); });
      holder.querySelector('form').addEventListener('submit', async e => {
        e.preventDefault(); const value = Object.fromEntries(new FormData(e.currentTarget).entries());
        try { await api('/api/state/relooking_cash_accounting_codes_v1', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ value }) }); holder.remove(); const run = Number(host.dataset.cvRun) + 1; host.dataset.cvRun = String(run); paint(host, id, run); }
        catch (error) { alert('Enregistrement impossible : ' + error.message); }
      });
      host.appendChild(holder);
    }).catch(error => alert(error.message));
  }
  const C_VIEWS = ['cj', 'cm', 'dc', 'ca', 'mc', 'de', 'ec'];
  C_VIEWS.forEach(id => {
    const host = document.getElementById('v-' + id);
    if (!host) return;
    let shown = false;
    const check = () => {
      const on = host.classList.contains('on');
      if (on && !shown) { const run = Number(host.dataset.cvRun || 0) + 1; host.dataset.cvRun = String(run); paint(host, id, run); }
      shown = on;
    };
    new MutationObserver(check).observe(host, { attributes: true, attributeFilter: ['class'] });
    window.addEventListener('business-ready', () => { if (host.classList.contains('on')) { const run = Number(host.dataset.cvRun || 0) + 1; host.dataset.cvRun = String(run); paint(host, id, run); } });
    check();
  });

  // Vues non-Caisse qui conservent leurs filtres et exports mais lisent toujours les API.
  async function loadMovementsView(from, to) { return movements(from, to, false); }
  const receipts = rows => rows.filter(m => ['client_payment', 'client_advance', 'refund'].includes(m.kind));
  const client = i => `${i.last_name || ''} ${i.first_name || ''}`.trim() || 'Client non lié';
  const moveTable = list => [['Date', 'Compte', 'Mode', 'Type', 'Tiers', 'Description', 'Montant'], list.map(m => [day(m.date), m.account, labelMethod(m.method), kindLabel(m.kind), m.clientName || m.counterparty, m.description, dt(m.amount)])];
  const cashCards = list => { const real = list.filter(m => m.kind !== 'transfer'); return [['Entrées', dt(total(real.filter(m => n(m.amount) > 0), m => m.amount))], ['Sorties', dt(-total(real.filter(m => n(m.amount) < 0), m => m.amount))], ['Solde de la période', dt(total(real, m => m.amount))]]; };
  const invoiceStats = (label, key) => async (from, to) => {
    const list = eligibleInvoices(await invoices(), from, to);
    return { cards: [['Factures', list.length], ['Total facturé', dt(total(list, i => i.total_ttc))], ['Encaissé sur ces factures', dt(total(list, i => i.paid_ttc))]], table: [[label, 'Factures', 'Facturé', 'Encaissé', 'Reste'], [...group(list, key)].sort().map(([k, l]) => [k, l.length, dt(total(l, i => i.total_ttc)), dt(total(l, i => i.paid_ttc)), dt(total(l, i => n(i.total_ttc) - n(i.paid_ttc)))])] };
  };
  const VIEWS = {
    pl: ['Liste des rendez-vous', 'month', async (from, to) => { const l = (await api(`/api/business/appointments?from=${from}&to=${to}`)).items.filter(a => a.status !== 'cancelled'); return { cards: [['Rendez-vous et plannings', l.length]], table: [['Date', 'Heure', 'Employé', 'Client', 'Prestation', 'Cabine', 'Statut'], l.map(a => [day(a.starts_at), String(a.starts_at).slice(11, 16), a.employee_name, `${a.last_name || ''} ${a.first_name || ''}`.trim(), a.service_name, a.room, a.status])] }; }],
    sfac: ['Statistiques facturées (par mois)', 'year', invoiceStats('Mois', i => String(i.issued_at).slice(0, 7))],
    semp: ['Statistiques par employé', 'month', invoiceStats('Employé', i => i.employee_name || 'Non renseigné')],
    sca: ['Chiffre d’affaires par client', 'year', invoiceStats('Client', client)],
    senc: ['Statistiques encaissées', 'year', async (from, to) => { const l = receipts(await loadMovementsView(from, to)); return { cards: [['Total encaissé', dt(total(l, m => m.amount))]], table: [['Mois', 'Mode', 'Opérations', 'Montant'], [...group(l, m => `${String(m.date).slice(0, 7)}|${m.method}`)].sort().map(([k, x]) => [...k.split('|'), x.length, dt(total(x, m => m.amount))])] }; }],
    spre: ['Statistiques des prestations', 'month', async (from, to) => { const lines = eligibleInvoices(await invoices(), from, to).flatMap(i => i.lines).filter(l => l.label !== 'Droit de timbre'); const amount = l => n(l.quantity) * n(l.unit_price_ttc) - n(l.discount_ttc); return { cards: [['Total des lignes', dt(total(lines, amount))]], table: [['Prestation', 'Quantité', 'Montant'], [...group(lines, l => l.label)].sort().map(([k, x]) => [k, total(x, l => l.quantity), dt(total(x, amount))])] }; }],
    sprov: ['Provenances des clients (toutes périodes)', null, async () => { const l = window.RelookingBusiness?.state?.clients || []; return { cards: [['Clients', l.length]], table: [['Provenance', 'Clients'], [...group(l, c => c.origin || 'Non renseignée')].sort((a, b) => b[1].length - a[1].length).map(([k, x]) => [k, x.length])] }; }]
  };
  function install(id, [title, period, load]) {
    const host = document.getElementById('v-' + id); if (!host) return;
    const range = () => { const now = new Date(`${today()}T12:00:00`), first = new Date(now.getFullYear(), period === 'year' ? 0 : now.getMonth(), 1); return [iso(period === 'day' ? now : first), today()]; };
    let from, to, run = 0, rows = [];
    async function show() {
      if (!from) [from, to] = range(); const mine = ++run;
      const field = 'style="background:#2a2a2a;border:1px solid #555;color:#eee;padding:6px;color-scheme:dark"';
      host.innerHTML = `<section class="p" data-live style="margin:21px 17px"><div class="ph">${esc(title)}</div><div style="display:flex;gap:10px;flex-wrap:wrap;padding:10px;align-items:center">${period ? `<label>Du <input type="date" data-from value="${from}" ${field}></label><label>Au <input type="date" data-to value="${to}" ${field}></label>` : ''}<button type="button" data-go ${field}>Actualiser</button><button type="button" data-csv ${field}>Exporter CSV</button></div><div data-body style="padding:10px">Chargement…</div></section>`;
      host.querySelector('[data-go]').onclick = () => { if (period) { from = host.querySelector('[data-from]').value || from; to = host.querySelector('[data-to]').value || to; } show(); };
      host.querySelector('[data-csv]').onclick = () => csv(id, rows);
      const body = () => mine === run && host.querySelector('[data-body]');
      try { const { cards, table: [head, list] } = await load(from, to); if (!body()) return; rows = [head, ...list]; body().innerHTML = `<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px">${cards.map(([k, v]) => `<div style="border:1px solid #444;padding:8px 14px"><small>${esc(k)}</small><br><b>${esc(v)}</b></div>`).join('')}</div><div style="overflow:auto"><table class="dpt" style="width:100%;margin:0"><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${list.map(r => `<tr>${r.map(c => `<td>${esc(c ?? '—')}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${head.length}">Aucune donnée sur cette période</td></tr>`}</tbody></table></div>`; }
      catch (error) { if (body()) body().textContent = 'Lecture impossible : ' + error.message; }
    }
    let shown = false; const check = () => { const on = host.classList.contains('on'); if (on && (!shown || !host.querySelector('[data-live]'))) show(); shown = on; };
    new MutationObserver(check).observe(host, { attributes: true, attributeFilter: ['class'], childList: true });
    window.addEventListener('business-ready', () => { if (host.classList.contains('on')) show(); }); check();
  }
  Object.entries(VIEWS).forEach(([id, view]) => install(id, view));
  ['ec', 'sstat', 'sana', 'snc', 'scc'].forEach(id => { if (C_VIEWS.includes(id)) return; const host = document.getElementById('v-' + id); if (!host) return; const add = () => { if (!host.querySelector('[data-demo]')) host.insertAdjacentHTML('afterbegin', '<div data-demo style="margin:12px 17px;padding:10px;border:1px solid #c98a1a;background:#3a2a08;color:#ffd98a">Données d’exemple : cet écran n’est pas encore relié à la base.</div>'); }; new MutationObserver(add).observe(host, { childList: true }); add(); });
})();
