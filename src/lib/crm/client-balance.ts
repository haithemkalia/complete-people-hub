// @ts-nocheck
// Porté tel quel depuis l'application d'origine (Relooking CRM). Ne pas reformater : la logique métier doit rester identique.
'use strict';

const INCOME_KINDS = new Set(['client_payment', 'client_advance']);
const VALID_INVOICE_STATUSES = new Set(['issued', 'partially_paid', 'paid']);
const cents = value => Math.round((Number(value) || 0) * 1000) / 1000;

function computeBalance({ movements = [], invoices = [], unvaluedAppointments = [] } = {}) {
  const receipts = cents(movements.reduce((sum, row) => {
    if (row.voidedAt || !INCOME_KINDS.has(row.kind)) return sum;
    return sum + Math.max(0, Number(row.amount) || 0);
  }, 0));
  const invoiced = cents(invoices.reduce((sum, row) => {
    if (!VALID_INVOICE_STATUSES.has(String(row.status))) return sum;
    return sum + Math.max(0, Number(row.totalTtc ?? row.total_ttc) || 0);
  }, 0));
  return {
    receipts,
    invoiced,
    balance: cents(receipts - invoiced),
    unvaluedSessions: unvaluedAppointments.length,
    unvaluedSessionIds: unvaluedAppointments.map(row => row.id)
  };
}

function normalizeName(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('fr').replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean).sort().join(' ');
}

function editDistance(a, b) {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = prev[0]; prev[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const old = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = old;
    }
  }
  return prev[b.length];
}

function similarity(left, right) {
  const a = normalizeName(left).split(' ').filter(Boolean), b = normalizeName(right).split(' ').filter(Boolean);
  if (!a.length || !b.length) return 0;
  const unused = new Set(b.map((_, index) => index));
  let score = 0;
  for (const token of a) {
    let best = -1, bestIndex = -1;
    for (const index of unused) {
      const other = b[index];
      const current = 1 - editDistance(token, other) / Math.max(token.length, other.length);
      if (current > best) { best = current; bestIndex = index; }
    }
    if (bestIndex >= 0) { score += best; unused.delete(bestIndex); }
  }
  return score / Math.max(a.length, b.length);
}

// Suggestions only; no caller may treat these candidates as an attribution or merge.
function suggestClients(label, clients, threshold = 0.78) {
  return clients.map(client => {
    const name = `${client.last_name || client.lastName || ''} ${client.first_name || client.firstName || ''}`.trim();
    const score = similarity(label, name);
    return { id: client.id, name, phone: client.phone || null, score: Math.round(score * 100) };
  }).filter(item => item.score / 100 >= threshold)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'fr'));
}

export default { computeBalance, normalizeName, similarity, suggestClients };
