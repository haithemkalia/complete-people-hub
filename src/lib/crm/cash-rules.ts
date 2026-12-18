// @ts-nocheck
// Porté tel quel depuis l'application d'origine (Relooking CRM). Ne pas reformater : la logique métier doit rester identique.
// Règles pures de la trésorerie (aucun accès base) : partagées par l'API, la reprise et les tests.
import crypto from 'node:crypto';

// Signe imposé par le type de mouvement. 0 = le sens est donné par la ligne (virement interne).
const KIND_SIGN = { client_payment: 1, client_advance: 1, expense: -1, owner_in: 1, owner_out: -1, advance_paid: -1, refund: -1, transfer: 0 };
// Résultat : recettes = règlements + avances clients encaissées ; dépenses = dépenses + avances versées.
// Virements internes, apports et retraits de l'associée et remboursements d'avance restent hors résultat.
const RESULT_INCOME_KINDS = ['client_payment', 'client_advance'];
const RESULT_EXPENSE_KINDS = ['expense', 'advance_paid'];
const METHODS = ['espece', 'carte', 'virement', 'cheque'];
// Libellés du mode de paiement tels que l'écran Dépenses les propose (crm_expenses.payment_method).
// Le mode « carte » s'y appelle TPE : écrire « Carte bancaire » ferait perdre le mode à la prochaine modification.
const EXPENSE_METHOD_LABEL = { espece: 'Espèce', carte: 'TPE', virement: 'Virement', cheque: 'Chèque' };
const DEFAULT_EXPENSE_CATEGORIES = ['Salaires', 'Loyer', 'CNSS et fiscalité', 'Énergie et télécom', 'Consommables et matériel', 'Marketing', 'Transport', 'Courses et ménage', 'Frais bancaires', 'Fournisseurs', 'Autre'];
const DEFAULT_CHEQUE_BANKS = ['UIB', 'BIAT', 'BNA', 'BTK', 'Amen Bank', 'Zitouna'];

const clean = v => String(v == null ? '' : v).trim();
const plain = v => clean(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Montants en millimes entiers pour éviter toute dérive des flottants.
const toMillimes = v => Math.round(Number(v) * 1000);
const fromMillimes = m => Math.round(m) / 1000;
function parseAmount(value) {
  const n = Number(String(value == null ? '' : value).replace(/\s/g, '').replace(',', '.'));
  if (!Number.isFinite(n) || n === 0) return null;
  if (Math.abs(n * 1000 - Math.round(n * 1000)) > 1e-6) return null; // plus de trois décimales
  return Math.round(n * 1000) / 1000;
}

function normalizeMethod(value) {
  const s = plain(value);
  if (!s) return null;
  if (/^esp|espece/.test(s) || s.includes('espece')) return 'espece';
  if (s.includes('cheque')) return 'cheque';
  if (s.includes('virement')) return 'virement';
  if (s.includes('carte') || s.includes('bancaire') || /(^| )(tpe|cb)( |$)/.test(s)) return 'carte'; // TPE = terminal de paiement par carte (« Paiement par TPE », « TPE visa »…)
  return null;
}
// Libellé d'une ligne de journal pour une dépense : « Catégorie — libellé » (même forme partout, sans doublon de catégorie).
function expenseDescription(category, label) {
  const cat = clean(category);
  let lbl = clean(label);
  if (cat && lbl.toLowerCase().startsWith(`${cat.toLowerCase()} — `)) lbl = lbl.slice(cat.length + 3).trim();
  return [cat, lbl].filter(Boolean).join(' — ').slice(0, 255);
}
const accountCodeFor = method => (method === 'espece' ? 'caisse' : 'banque');

function validateCheque(bank, number) {
  const errors = [];
  if (!clean(bank)) errors.push('cheque_bank_required');
  if (!/^\d{7}$/.test(clean(number))) errors.push('cheque_number_must_have_7_digits');
  return errors;
}

// Trous dans une série de chèques émis (même banque) : renvoie les numéros manquants entre le min et le max.
function chequeGaps(numbers) {
  const nums = [...new Set(numbers.map(n => clean(n)).filter(n => /^\d{7}$/.test(n)).map(Number))].sort((a, b) => a - b);
  const gaps = [];
  for (let i = 1; i < nums.length; i += 1) for (let n = nums[i - 1] + 1; n < nums[i]; n += 1) gaps.push(String(n));
  return gaps;
}

// Identifiant déterministe pour un groupe de virement de la reprise (rejouable).
function groupUuid(code) {
  const h = crypto.createHash('md5').update(`relooking-transfer:${code}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

// Solde par compte à une date : ouverture + somme des mouvements non annulés datés jusque-là.
function balancesAt(accounts, movements, date) {
  const out = {};
  for (const a of accounts) out[a.code] = a.openingDate <= date ? toMillimes(a.openingBalance) : 0;
  for (const m of movements) if (!m.voided && m.date <= date && out[m.account] != null) out[m.account] += toMillimes(m.amount);
  const res = {};
  for (const k of Object.keys(out)) res[k] = fromMillimes(out[k]);
  res.total = fromMillimes(Object.values(out).reduce((s, v) => s + v, 0));
  return res;
}

// Crédits / débits par compte à partir de lignes { account, amount, kind } non annulées.
// Crédit = entrées (montant > 0), débit = sorties (montant < 0, rendu positif). Les virements internes sont isolés :
// ils sortent d'un compte et entrent dans l'autre, donc ils ne comptent pas dans le total général.
function creditDebitByAccount(rows) {
  const zero = () => ({ credit: 0, debit: 0 });
  const acc = { caisse: zero(), banque: zero() }, transfers = zero(), all = zero();
  for (const r of rows) {
    const m = toMillimes(r.amount);
    const side = m > 0 ? 'credit' : 'debit';
    const v = Math.abs(m);
    if (r.kind === 'transfer') { transfers[side] += v; continue; }
    if (!acc[r.account]) continue;
    acc[r.account][side] += v;
    all[side] += v;
  }
  const out = x => ({ credit: fromMillimes(x.credit), debit: fromMillimes(x.debit), balance: fromMillimes(x.credit - x.debit) });
  return { caisse: out(acc.caisse), banque: out(acc.banque), total: out(all), transfers: out(transfers) };
}

// Nom de client : comparaison sans accents ni ponctuation, dans les deux ordres (NOM Prénom / Prénom NOM).
function nameKeys(a, b) {
  return [plain(`${a} ${b}`), plain(`${b} ${a}`)];
}

export default { EXPENSE_METHOD_LABEL, expenseDescription, RESULT_INCOME_KINDS, RESULT_EXPENSE_KINDS, KIND_SIGN, METHODS, DEFAULT_EXPENSE_CATEGORIES, DEFAULT_CHEQUE_BANKS, clean, plain, toMillimes, fromMillimes, parseAmount, normalizeMethod, accountCodeFor, validateCheque, chequeGaps, groupUuid, balancesAt, creditDebitByAccount, nameKeys };
