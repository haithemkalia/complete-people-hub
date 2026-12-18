// @ts-nocheck
// Porté tel quel depuis l'application d'origine (Relooking CRM). Ne pas reformater : la logique métier doit rester identique.
// Règles pures « facture → trésorerie » (aucun accès base) : partagées par l'import, l'API de contrôle et les tests.
// Sources du CRM d'origine (data/official-db.json) :
//   LF   = liste des factures   [soldé, date, ?, n°, civilité, nom, prénom, [prestations], mode, total TTC, commentaire interne, employé]
//   NS   = factures non soldées [date, n°, nom, prénom, tél, employé, total TTC, déjà payé, reste, commentaire]
//   INVL = détail des lignes    { n° : [[libellé, séances, quantité, remise %, TTC remisé], …] }
//   KM   = journal de caisse    [date heure, solde, montant, libellé « … ref n°N », mode, employé]
import cashRulesModule from './cash-rules';
const { clean, toMillimes, fromMillimes } = cashRulesModule;

const num = v => {
  const s = String(v == null ? '' : v).replace(/[\s\u00a0\u202f]/g, '').replace(/DT/i, '').replace(',', '.');
  const n = parseFloat(s.replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const money = v => fromMillimes(toMillimes(v));
const frDate = v => { const m = String(v || '').match(/(\d{2})\/(\d{2})\/(\d{4})(?:\D+(\d{2}):(\d{2}):(\d{2}))?/); return m ? { date: `${m[3]}-${m[2]}-${m[1]}`, time: m[4] ? `${m[4]}:${m[5]}:${m[6]}` : '12:00:00' } : null; };

// Mode de paiement affiché dans la liste des factures → clé de trésorerie.
const MODE_KEYS = { 'espece': 'espece', 'cheque': 'cheque', 'cheque differe': 'cheque', 'tpe': 'carte', 'carte': 'carte', 'virement': 'virement', 'mixte': 'mixte', 'aucun': 'aucun', 'offert': 'offert', 'autre': 'autre' };
const plainMode = v => clean(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const modeKey = v => MODE_KEYS[plainMode(v)] || 'autre';
const NO_CASH = new Set(['aucun', 'offert']);
const BANK_ONLY = new Set(['carte', 'virement']); // jamais dans la caisse espèces/chèques du CRM
const ACCOUNT = { espece: 'caisse', cheque: 'banque', carte: 'banque', virement: 'banque', mixte: 'banque', autre: 'banque' };

// Le commentaire interne dit pourquoi la facture est dans cet état ; il ne change pas le montant encaissé.
function commentKind(c) {
  const s = plainMode(c);
  if (!s) return 'vide';
  if (/offert|anniversaire|gratuit/.test(s)) return 'offert';
  if (/avance|tranche|versement|acompte/.test(s)) return 'avance';
  if (/ouverture/.test(s)) return 'ouverture';
  if (/pay[ee]|paiement|solde/.test(s)) return 'payee';
  return 'autre';
}

// Encaissements du journal de caisse par facture. Les suppressions annulent le paiement correspondant ;
// les « Dépôt du chèque » déplacent un chèque déjà encaissé vers la banque : ce n'est pas un paiement.
function paymentEvents(km) {
  const rows = (km || []).map((r, i) => ({ r, i, at: frDate(r[0]) })).filter(x => x.at);
  rows.sort((a, b) => (a.at.date + a.at.time).localeCompare(b.at.date + b.at.time) || b.i - a.i);
  const byRef = new Map();
  for (const { r, at } of rows) {
    const label = clean(r[3]);
    const ref = (label.match(/ref n°\s*(\d+)/) || [])[1];
    if (!ref || /^D[ée]p[oô]t/i.test(label)) continue;
    const s = clean(r[2]).replace(/[\s\u00a0\u202f]/g, '').replace(/DT/i, '').replace(',', '.');
    const amount = money((s.split('-').length - 1) % 2 ? -num(s.replace(/-/g, '')) : num(s.replace(/-/g, '')));
    const method = /cheque/i.test(plainMode(r[4])) ? 'cheque' : 'espece';
    const list = byRef.get(ref) || byRef.set(ref, []).get(ref);
    if (/^Suppression/i.test(label)) {
      let k = -1;
      for (let j = list.length - 1; j >= 0; j -= 1) if (list[j].method === method && Math.abs(list[j].amount + amount) < 0.0005) { k = j; break; }
      if (k >= 0) list.splice(k, 1); else list.push({ ref, date: at.date, time: at.time, amount, method, by: clean(r[5]), label });
    } else {
      const enc = (label.match(/date encaissement\s*:\s*(\d{4}-\d{2}-\d{2})/) || [])[1];
      list.push({ ref, date: enc || at.date, time: at.time, amount, method, by: clean(r[5]), label });
    }
  }
  return byRef;
}


// Libellé et gravité de chaque point de contrôle (error = argent qui ne colle pas, warn = à confirmer, info = simple remarque).
const FLAGS = {
  paiement_absent_de_la_caisse: { level: 'error', label: 'Payé sur la facture mais absent de la caisse' },
  caisse_superieure_a_la_facture: { level: 'error', label: 'Caisse supérieure au payé de la facture' },
  mode_aucun_mais_encaissement: { level: 'error', label: 'Mode Aucun/Offert mais de l’argent encaissé' },
  soldee_sans_mode_de_paiement: { level: 'error', label: 'Facture soldée sans mode de paiement' },
  non_soldee_introuvable: { level: 'error', label: 'Non soldée absente de la liste Non soldées' },
  non_soldee_incoherente: { level: 'warn', label: 'Non soldée : total ≠ payé + reste' },
  mixte_part_banque_a_confirmer: { level: 'warn', label: 'Mixte : part banque déduite, à confirmer' },
  lignes_differentes_du_total: { level: 'warn', label: 'Somme des prestations ≠ total TTC' },
  commentaire_payee_mais_reste_a_payer: { level: 'warn', label: 'Commentaire « payée » mais reste à payer' },
  paye_en_banque: { level: 'info', label: 'Payé par carte/virement (banque)' },
  commentaire_avance_mais_soldee: { level: 'info', label: 'Commentaire « avance » sur facture soldée' }
};

// Faits normalisés de chaque facture + écart avec la caisse. Aucun montant n'est inventé :
// - soldée → payé = total TTC ; non soldée → payé = « déjà payé » de la liste Non soldées ;
// - Aucun / Offert → rien à encaisser ;
// - ce que la caisse (espèces + chèques) ne couvre pas est de la banque (TPE, virement, mixte) ou un écart à vérifier.
function buildInvoiceFacts({ LF = [], NS = [], INVL = {}, KM = [] }) {
  const events = paymentEvents(KM);
  const ns = new Map(NS.map(r => [clean(r[1]), r]));
  const out = [];
  for (const [idx, row] of LF.entries()) {
    const number = clean(row[3]);
    if (!number) continue;
    const d = frDate(row[1]);
    const settled = Number(row[0]) === 1;
    const mk = modeKey(row[8]);
    const total = money(num(row[9]));
    const nsRow = ns.get(number) || null;
    const flags = [];

    const lines = (INVL[number] || []).map(l => ({ label: clean(l[0]), sessions: num(l[1]) || 1, quantity: num(l[2]) || 1, discountPct: num(l[3]), ttc: money(num(l[4])) }));
    const linesTotal = money(lines.reduce((s, l) => s + l.ttc * (l.quantity || 1), 0));
    if (lines.length && Math.abs(linesTotal - total) > 0.01) flags.push('lignes_differentes_du_total');

    let expectedPaid;
    if (NO_CASH.has(mk)) expectedPaid = 0;
    else if (settled) expectedPaid = total;
    else if (nsRow) {
      expectedPaid = money(num(nsRow[7]));
      if (Math.abs(num(nsRow[6]) - num(nsRow[7]) - num(nsRow[8])) > 0.01) flags.push('non_soldee_incoherente');
    } else { expectedPaid = null; flags.push('non_soldee_introuvable'); }

    const evs = events.get(number) || [];
    const cashPaid = money(evs.reduce((s, e) => s + e.amount, 0));
    if (expectedPaid == null) expectedPaid = cashPaid;
    const gap = money(expectedPaid - cashPaid);
    let bankPaid = 0;
    if (Math.abs(gap) >= 0.01) {
      if (gap > 0 && (BANK_ONLY.has(mk) || mk === 'mixte')) { bankPaid = gap; flags.push(mk === 'mixte' ? 'mixte_part_banque_a_confirmer' : 'paye_en_banque'); }
      else if (gap > 0) flags.push('paiement_absent_de_la_caisse');
      else flags.push('caisse_superieure_a_la_facture');
    }
    if (NO_CASH.has(mk) && cashPaid !== 0) flags.push('mode_aucun_mais_encaissement');
    if (settled && total > 0 && mk === 'aucun') flags.push('soldee_sans_mode_de_paiement');
    const ck = commentKind(row[10]);
    const remaining = settled ? 0 : money(nsRow ? num(nsRow[8]) : total - expectedPaid);
    if (ck === 'payee' && remaining > 0) flags.push('commentaire_payee_mais_reste_a_payer');
    if (ck === 'avance' && settled) flags.push('commentaire_avance_mais_soldee');

    out.push({
      lfIndex: idx + 1, number, date: d && d.date, settled, civility: clean(row[4]), lastName: clean(row[5]), firstName: clean(row[6]), employee: clean(row[11]),
      mode: clean(row[8]), modeKey: mk, lines, totalTtc: total, paidTtc: money(cashPaid + bankPaid), expectedPaid, remaining,
      comment: clean(row[10]), commentKind: ck, cashPaid, bankPaid, bankMethod: bankPaid ? (mk === 'mixte' ? 'virement' : mk) : null,
      gap, events: evs, flags
    });
  }
  return out;
}

// Écritures de trésorerie attendues pour une facture (compte, mode, montant, date).
function expectedMovements(f) {
  const res = f.events.filter(e => e.amount > 0).map(e => ({ date: e.date, account: ACCOUNT[e.method], method: e.method, amount: e.amount, source: 'caisse_crm' }));
  if (f.bankPaid > 0) res.push({ date: f.date, account: 'banque', method: f.bankMethod, amount: f.bankPaid, source: 'banque_deduit' });
  return res;
}

function summarize(facts, month) {
  const sel = month ? facts.filter(f => (f.date || '').startsWith(month)) : facts;
  const s = { invoices: sel.length, totalTtc: 0, paid: 0, remaining: 0, caisse: 0, banque: 0, withFlags: 0, byFlag: {} };
  for (const f of sel) {
    s.totalTtc += f.totalTtc; s.paid += f.paidTtc; s.remaining += f.remaining;
    for (const m of expectedMovements(f)) s[m.account] += m.amount;
    if (f.flags.some(k => (FLAGS[k] || {}).level !== 'info')) s.withFlags += 1;
    for (const k of f.flags) s.byFlag[k] = (s.byFlag[k] || 0) + 1;
  }
  for (const k of ['totalTtc', 'paid', 'remaining', 'caisse', 'banque']) s[k] = money(s[k]);
  return s;
}

export default { FLAGS, num, money, frDate, modeKey, commentKind, paymentEvents, buildInvoiceFacts, expectedMovements, summarize, ACCOUNT };
