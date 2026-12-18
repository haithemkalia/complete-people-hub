// @ts-nocheck
// Porté tel quel depuis l'application d'origine (Relooking CRM). Ne pas reformater : la logique métier doit rester identique.
// Trésorerie Relooking CRM : migration 7, journal de caisse/banque, avances clients, contrôles du mois.
// Le journal crm_cash_movements est la seule source des soldes (ouverture + somme des lignes signées).
import crypto from 'node:crypto';
import rules from './cash-rules';
import invoiceRules from './invoice-rules';
const { clean, parseAmount, normalizeMethod, accountCodeFor, expenseDescription, EXPENSE_METHOD_LABEL, KIND_SIGN, toMillimes, fromMillimes } = rules;

const METHOD_LABEL = { espece: 'Espèce', carte: 'Carte bancaire', virement: 'Virement', cheque: 'Chèque' };
const WRITABLE_KINDS = ['client_payment', 'expense', 'owner_in', 'owner_out', 'advance_paid'];
const ALL_KINDS = Object.keys(KIND_SIGN);

const fail = (status, code, extra) => Object.assign(new Error(code), { status, code, extra });
const isoDate = v => {
  const s = clean(v);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};
// Date du jour en heure de Tunis (et non UTC) : une opération saisie entre minuit et 1 h ne doit pas être datée de la veille.
const TZ = 'Africa/Tunis';
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const dayOf = v => (v instanceof Date ? v.toISOString().slice(0, 10) : isoDate(v) || today());
const money = v => Math.round(Number(v) * 1000) / 1000;

// ---------------------------------------------------------------------------------------------
// Accès base
// ---------------------------------------------------------------------------------------------
async function withTx(pool, fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const out = await fn(conn);
    await conn.commit();
    return out;
  } catch (e) { try { await conn.rollback(); } catch {} throw e; } finally { conn.release(); }
}
async function accountMap(q) {
  const [rows] = await q.query('SELECT id,code,name,opening_date,opening_balance,opening_set FROM crm_cash_accounts');
  return new Map(rows.map(r => [r.code, r]));
}
async function balanceAt(q, accountId, date) {
  const [rows] = await q.query(`SELECT (CASE WHEN a.opening_date<=? THEN a.opening_balance ELSE 0 END) + COALESCE((SELECT SUM(m.amount) FROM crm_cash_movements m WHERE m.account_id=a.id AND m.voided_at IS NULL AND m.operation_date<=?),0) balance FROM crm_cash_accounts a WHERE a.id=?`, [date, date, accountId]);
  return rows[0] ? Number(rows[0].balance) : 0;
}
async function negativeWarnings(q, accounts, accountIds, date) {
  const warnings = [];
  const byId = new Map([...accounts.values()].map(a => [a.id, a]));
  for (const id of new Set(accountIds)) {
    for (const when of new Set([date, '2999-12-31'])) {
      const b = await balanceAt(q, id, when);
      if (b < -0.0005) { warnings.push({ code: 'negative_balance', account: byId.get(id).code, date: when === '2999-12-31' ? null : when, balance: money(b) }); break; }
    }
  }
  return warnings;
}
async function insertMovement(q, m) {
  const [r] = await q.query(`INSERT INTO crm_cash_movements(source_ref,operation_date,account_id,amount,method,kind,counterparty,description,client_id,invoice_id,payment_id,advance_id,expense_id,transfer_group,cheque_bank,cheque_number,created_by,review_flag,review_reasons) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [m.sourceRef || null, m.date, m.accountId, m.amount, m.method, m.kind, m.counterparty || null, m.description || null, m.clientId || null, m.invoiceId || null, m.paymentId || null, m.advanceId || null, m.expenseId || null, m.transferGroup || null, m.chequeBank || null, m.chequeNumber || null, m.createdBy, m.reviewFlag ? 1 : 0, m.reviewReasons?.length ? m.reviewReasons.join(' ; ').slice(0, 2000) : null]);
  return r.insertId;
}
async function rememberChequeBank(q, bank) {
  if (clean(bank)) await q.query('INSERT IGNORE INTO crm_cheque_banks(name) VALUES(?)', [clean(bank).slice(0, 60)]);
}
async function recomputeInvoice(q, invoiceId) {
  const [[sum]] = await q.query('SELECT COALESCE(SUM(amount_ttc),0) paid FROM crm_payments WHERE invoice_id=?', [invoiceId]);
  const [[inv]] = await q.query('SELECT total_ttc,status FROM crm_invoices WHERE id=?', [invoiceId]);
  if (!inv) return;
  const paid = Number(sum.paid);
  const status = paid >= Number(inv.total_ttc) - 0.0005 && Number(inv.total_ttc) > 0 ? 'paid' : (paid > 0 ? 'partially_paid' : 'issued');
  await q.query('UPDATE crm_invoices SET paid_ttc=?,status=? WHERE id=?', [paid, inv.status === 'draft' ? 'draft' : status, invoiceId]);
}
async function refreshAdvance(q, advanceId) {
  const [[adv]] = await q.query('SELECT amount FROM crm_advances WHERE id=?', [advanceId]);
  if (!adv) return null;
  const [[ap]] = await q.query('SELECT COALESCE(SUM(amount),0) applied FROM crm_advance_applications WHERE advance_id=?', [advanceId]);
  const [[rf]] = await q.query("SELECT COALESCE(-SUM(amount),0) refunded FROM crm_cash_movements WHERE advance_id=? AND kind='refund' AND voided_at IS NULL", [advanceId]);
  const remaining = money(Number(adv.amount) - Number(ap.applied) - Number(rf.refunded));
  const status = remaining <= 0.0005 ? (Number(ap.applied) > 0 ? 'used' : 'refunded') : (Number(ap.applied) > 0 || Number(rf.refunded) > 0 ? 'partial' : 'open');
  await q.query('UPDATE crm_advances SET status=? WHERE id=?', [status, advanceId]);
  return { remaining, status };
}

// Contrôles de saisie communs. Lève une erreur 400/409 ; les alertes confirmables passent par confirmDuplicate.
async function checkEntry(q, e, { confirm }) {
  if (e.method === 'cheque') {
    const errs = rules.validateCheque(e.chequeBank, e.chequeNumber);
    if (errs.length) throw fail(400, errs[0], { errors: errs });
    if (!confirm) {
      const [dup] = await q.query('SELECT id FROM crm_cash_movements WHERE cheque_number=? AND LOWER(cheque_bank)=LOWER(?) AND voided_at IS NULL AND (? IS NULL OR id<>?) LIMIT 1', [e.chequeNumber, e.chequeBank, e.ignoreId || null, e.ignoreId || null]);
      if (dup[0]) throw fail(409, 'cheque_number_used', { movementId: dup[0].id, confirmable: true });
    }
  }
  if (!confirm) {
    const [dup] = await q.query('SELECT id FROM crm_cash_movements WHERE operation_date=? AND amount=? AND method=? AND kind=? AND COALESCE(counterparty,\'\')=? AND voided_at IS NULL AND (? IS NULL OR id<>?) LIMIT 1', [e.date, e.amount, e.method, e.kind, e.counterparty || '', e.ignoreId || null, e.ignoreId || null]);
    if (dup[0]) throw fail(409, 'possible_duplicate', { movementId: dup[0].id, confirmable: true });
  }
}

// Parsing d'une saisie de mouvement (corps JSON → champs validés, montant signé par le type).
function parseEntry(body, kind) {
  const amount = parseAmount(body.amount);
  if (amount === null || amount <= 0) throw fail(400, 'invalid_amount');
  const method = normalizeMethod(body.method);
  if (!method) throw fail(400, 'invalid_method');
  const date = isoDate(body.date) || today();
  const clientId = Number(body.clientId) > 0 ? Number(body.clientId) : null;
  const clientLabel = clean(body.clientLabel) || null;
  const needsClient = kind === 'client_payment' || kind === 'client_advance';
  if (needsClient && !clientId && !(clientLabel && body.clientNotCreated === true)) throw fail(400, 'client_required');
  const counterparty = clean(body.counterparty) || clientLabel || clean(body.beneficiary) || null;
  return { kind, method, date, amount: money(amount * KIND_SIGN[kind]), clientId, clientLabel, counterparty: counterparty && counterparty.slice(0, 160), description: clean(body.description).slice(0, 255) || null, chequeBank: method === 'cheque' ? clean(body.chequeBank).slice(0, 60) : null, chequeNumber: method === 'cheque' ? clean(body.chequeNumber).slice(0, 30) : null, category: clean(body.category) || null };
}

// ---------------------------------------------------------------------------------------------
// Fonctions appelées par les routes existantes (paiements de facture, dépenses)
// ---------------------------------------------------------------------------------------------
async function recordPaymentMovement(conn, p) {
  const method = normalizeMethod(p.method);
  if (!method) throw fail(400, 'unknown_payment_method');
  const accounts = await accountMap(conn);
  return insertMovement(conn, { date: dayOf(p.paidAt), accountId: accounts.get(accountCodeFor(method)).id, amount: money(Math.abs(p.amount)), method, kind: 'client_payment', clientId: p.clientId, invoiceId: p.invoiceId, paymentId: p.paymentId, counterparty: p.counterparty, description: p.description || (p.invoiceId ? `Facture ${p.invoiceNumber || p.invoiceId}` : null), createdBy: p.user });
}
async function recordExpenseMovement(conn, x) {
  const method = normalizeMethod(x.method);
  if (!method) throw fail(400, 'expense_method_required');
  const accounts = await accountMap(conn);
  const id = await insertMovement(conn, { date: dayOf(x.date), accountId: accounts.get(accountCodeFor(method)).id, amount: money(-Math.abs(x.amount)), method, kind: 'expense', expenseId: x.expenseId, counterparty: x.beneficiary, description: expenseDescription(x.category, x.label), chequeBank: x.chequeBank, chequeNumber: x.chequeNumber, createdBy: x.user });
  await conn.query('UPDATE crm_expenses SET movement_id=? WHERE id=?', [id, x.expenseId]);
  return id;
}
async function syncExpenseMovement(conn, x) {
  const [[exp]] = await conn.query('SELECT movement_id FROM crm_expenses WHERE id=?', [x.expenseId]);
  if (!exp) return null;
  const method = normalizeMethod(x.method);
  if (!method) throw fail(400, 'expense_method_required');
  if (!exp.movement_id) return recordExpenseMovement(conn, x);
  const accounts = await accountMap(conn);
  // Les références de chèque suivent le mode : conservées (ou mises à jour si fournies) pour un chèque, effacées sinon.
  const bank = method === 'cheque' ? (clean(x.chequeBank).slice(0, 60) || null) : null;
  const number = method === 'cheque' ? (clean(x.chequeNumber).slice(0, 30) || null) : null;
  await conn.query(`UPDATE crm_cash_movements SET operation_date=?,account_id=?,amount=?,method=?,counterparty=?,description=?,${method === 'cheque' ? 'cheque_bank=COALESCE(?,cheque_bank),cheque_number=COALESCE(?,cheque_number)' : 'cheque_bank=?,cheque_number=?'},voided_at=NULL,voided_by=NULL WHERE id=?`, [dayOf(x.date), accounts.get(accountCodeFor(method)).id, money(-Math.abs(x.amount)), method, x.beneficiary || null, expenseDescription(x.category, x.label), bank, number, exp.movement_id]);
  return exp.movement_id;
}
async function voidExpenseMovement(conn, expenseId, user) {
  await conn.query("UPDATE crm_cash_movements SET voided_at=NOW(),voided_by=? WHERE expense_id=? AND voided_at IS NULL", [user, expenseId]);
}
async function hasMovements(pool) {
  try { const [r] = await pool.query('SELECT 1 FROM crm_cash_movements LIMIT 1'); return r.length > 0; } catch { return false; }
}

// Résultat financier à partir du journal : recettes = règlements + avances clients encaissées (à la date d'encaissement),
// dépenses = dépenses + avances versées. Hors virements internes, apports/retraits de l'associée et remboursements d'avance.
// Les imputations d'avance sur facture ne sont plus ajoutées : l'avance est déjà comptée à l'encaissement (pas de double comptage).
async function resultFromMovements(pool, from, to) {
  const inList = list => list.map(k => `'${k}'`).join(',');
  const [rows] = await pool.query(`SELECT d.date,ROUND(SUM(d.totalTtc),3) totalTtc,ROUND(SUM(d.paidTtc),3) paidTtc,ROUND(SUM(d.expensesTtc),3) expensesTtc,ROUND(SUM(d.clientAdvancesTtc),3) clientAdvancesTtc,ROUND(SUM(d.totalTtc-d.expensesTtc),3) netTurnoverTtc,ROUND(SUM(d.paidTtc-d.expensesTtc),3) netCashTtc FROM (
      SELECT issued_at date,total_ttc totalTtc,0 paidTtc,0 expensesTtc,0 clientAdvancesTtc FROM crm_invoices WHERE issued_at BETWEEN ? AND ? AND status IN ('issued','partially_paid','paid')
      UNION ALL SELECT operation_date,0,amount,0,CASE WHEN kind='client_advance' THEN amount ELSE 0 END FROM crm_cash_movements WHERE kind IN (${inList(rules.RESULT_INCOME_KINDS)}) AND voided_at IS NULL AND operation_date BETWEEN ? AND ?
      UNION ALL SELECT operation_date,0,0,-amount,0 FROM crm_cash_movements WHERE kind IN (${inList(rules.RESULT_EXPENSE_KINDS)}) AND voided_at IS NULL AND operation_date BETWEEN ? AND ?
    ) d GROUP BY d.date ORDER BY d.date`, [from, to, from, to, from, to]);
  const totals = rows.reduce((s, r) => ({ totalTtc: s.totalTtc + Number(r.totalTtc), paidTtc: s.paidTtc + Number(r.paidTtc), expensesTtc: s.expensesTtc + Number(r.expensesTtc), clientAdvancesTtc: s.clientAdvancesTtc + Number(r.clientAdvancesTtc), netTurnoverTtc: s.netTurnoverTtc + Number(r.netTurnoverTtc), netCashTtc: s.netCashTtc + Number(r.netCashTtc) }), { totalTtc: 0, paidTtc: 0, expensesTtc: 0, clientAdvancesTtc: 0, netTurnoverTtc: 0, netCashTtc: 0 });
  for (const k of Object.keys(totals)) totals[k] = money(totals[k]);
  return { from, to, items: rows, totals, source: 'cash-journal' };
}

// ---------------------------------------------------------------------------------------------
// Routes /api/business/...
// ---------------------------------------------------------------------------------------------
function registerCashRoutes(app, { getPool, billing, admin, officialFile }) {
  const route = (method, path, guard, handler) => app[method](`/api/business${path}`, guard, async (req, res) => {
    const pool = getPool();
    if (!pool) return res.status(503).json({ error: 'managed_database_required' });
    try { await handler(req, res, pool); } catch (e) {
      if (e.status) return res.status(e.status).json({ error: e.code, ...(e.extra || {}) });
      console.error('cash route', req.method, req.path, e.message);
      res.status(503).json({ error: 'cash_unavailable' });
    }
  });
  const user = req => req.user.login;


  // Contrôle Facturation ↔ Trésorerie : ce que disent les factures (prestations, mode, total TTC, payé, commentaire interne)
  // face à ce que la trésorerie a réellement enregistré, mois par mois, avec la liste des factures à vérifier.
  // Les faits de facturation sont calculés une fois à partir de la base officielle et rangés dans le stockage privé.
  const loadFacts = async () => { try { return await officialFile.loadFacts(); } catch { return []; } };
  route('get', '/cash/invoice-control', billing, async (req, res, pool) => {
    const month = /^\d{4}-\d{2}$/.test(String(req.query.month || '')) ? req.query.month : today().slice(0, 7);
    const filter = String(req.query.filter || 'issues'); // issues | all | <code de contrôle>
    const q = rules.plain(req.query.q || '');
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 40)), offset = Math.max(0, Number(req.query.offset) || 0);
    const facts = await loadFacts();
    const inv = invoiceRules.summarize(facts, month);
    const [rows] = await pool.query(`SELECT a.code account,m.kind,COALESCE(SUM(m.amount),0) amount,COUNT(*) n FROM crm_cash_movements m JOIN crm_cash_accounts a ON a.id=m.account_id WHERE m.voided_at IS NULL AND m.kind IN ('client_payment','client_advance') AND m.operation_date BETWEEN ? AND LAST_DAY(?) GROUP BY a.code,m.kind`, [`${month}-01`, `${month}-01`]);
    const treasury = { caisse: 0, banque: 0, advances: 0 };
    for (const r of rows) { treasury[r.account] += Number(r.amount); if (r.kind === 'client_advance') treasury.advances += Number(r.amount); }
    const level = k => (invoiceRules.FLAGS[k] || {}).level;
    const matches = f => (filter === 'all' || (filter === 'issues' ? f.flags.some(k => level(k) !== 'info') : f.flags.includes(filter)));
    const list = facts.filter(f => (f.date || '').startsWith(month) && matches(f) && (!q || rules.plain(`${f.number} ${f.lastName} ${f.firstName} ${f.comment}`).includes(q)));
    res.json({
      month, invoices: inv,
      treasury: { caisse: money(treasury.caisse), banque: money(treasury.banque), advances: money(treasury.advances) },
      gap: { caisse: money(treasury.caisse - inv.caisse), banque: money(treasury.banque - inv.banque) },
      codes: Object.fromEntries(Object.entries(invoiceRules.FLAGS).map(([k, v]) => [k, v])),
      total: list.length, limit, offset,
      items: list.slice(offset, offset + limit).map(f => ({
        number: f.number, date: f.date, client: `${f.civility} ${f.lastName} ${f.firstName}`.trim(), employee: f.employee, mode: f.mode,
        lines: f.lines.map(l => ({ label: l.label, quantity: l.quantity, ttc: l.ttc })), totalTtc: f.totalTtc, paidTtc: f.paidTtc, remaining: f.remaining,
        cashPaid: f.cashPaid, bankPaid: f.bankPaid, comment: f.comment, commentKind: f.commentKind, settled: f.settled, flags: f.flags
      }))
    });
  });

  route('get', '/cash/summary', billing, async (req, res, pool) => {
    const date = isoDate(req.query.date) || today();
    const accounts = await accountMap(pool);
    const out = {};
    for (const [code, a] of accounts) out[code] = money(await balanceAt(pool, a.id, date));
    const [adv] = await pool.query(`SELECT COALESCE(SUM(a.amount - COALESCE((SELECT SUM(x.amount) FROM crm_advance_applications x WHERE x.advance_id=a.id AND x.applied_at<=?),0) - COALESCE((SELECT -SUM(m.amount) FROM crm_cash_movements m WHERE m.advance_id=a.id AND m.kind='refund' AND m.voided_at IS NULL AND m.operation_date<=?),0)),0) remaining FROM crm_advances a WHERE a.received_at<=? AND a.status IN ('open','partial')`, [date, date, date]);
    res.json({ date, caisse: out.caisse, banque: out.banque, total: money((out.caisse || 0) + (out.banque || 0)), advancesOpen: money(Number(adv[0].remaining)) });
  });

  route('get', '/cash/movements', billing, async (req, res, pool) => {
    const where = ['1=1']; const args = [];
    const from = isoDate(req.query.from), to = isoDate(req.query.to);
    if (from) { where.push('m.operation_date>=?'); args.push(from); }
    if (to) { where.push('m.operation_date<=?'); args.push(to); }
    if (req.query.account === 'caisse' || req.query.account === 'banque') { where.push('a.code=?'); args.push(req.query.account); }
    if (ALL_KINDS.includes(req.query.kind)) { where.push('m.kind=?'); args.push(req.query.kind); }
    if (normalizeMethod(req.query.method)) { where.push('m.method=?'); args.push(normalizeMethod(req.query.method)); }
    if (clean(req.query.q)) { where.push('(m.counterparty LIKE ? OR m.description LIKE ?)'); args.push(`%${clean(req.query.q)}%`, `%${clean(req.query.q)}%`); }
    if (String(req.query.review) === '1') where.push('m.review_flag=1 AND m.voided_at IS NULL');
    if (String(req.query.includeVoided) === '0') where.push('m.voided_at IS NULL');
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50)), offset = Math.max(0, Number(req.query.offset) || 0);
    const base = `FROM crm_cash_movements m JOIN crm_cash_accounts a ON a.id=m.account_id LEFT JOIN crm_clients c ON c.id=m.client_id LEFT JOIN crm_expenses x ON x.id=m.expense_id WHERE ${where.join(' AND ')}`;
    const [items] = await pool.query(`SELECT m.id,m.operation_date date,a.code account,m.amount,m.method,m.kind,m.counterparty,m.description,m.client_id clientId,TRIM(CONCAT(COALESCE(c.last_name,''),' ',COALESCE(c.first_name,''))) clientName,m.invoice_id invoiceId,m.payment_id paymentId,m.advance_id advanceId,m.expense_id expenseId,x.category expenseCategory,x.label expenseLabel,m.transfer_group transferGroup,m.cheque_bank chequeBank,m.cheque_number chequeNumber,m.created_by createdBy,m.voided_at voidedAt,m.review_flag reviewFlag,m.review_reasons reviewReasons ${base} ORDER BY m.operation_date DESC,m.id DESC LIMIT ? OFFSET ?`, [...args, limit, offset]);
    const [[t]] = await pool.query(`SELECT COUNT(*) total,COALESCE(SUM(CASE WHEN m.voided_at IS NULL AND m.amount<0 THEN m.amount END),0) debit,COALESCE(SUM(CASE WHEN m.voided_at IS NULL AND m.amount>0 THEN m.amount END),0) credit ${base}`, args);
    // Crédits / débits par compte (caisse = espèces, banque = chèque, virement, TPE) sur les mêmes filtres, hors lignes annulées.
    const [agg] = await pool.query(`SELECT a.code account,m.kind,COALESCE(SUM(m.amount),0) amount ${base} AND m.voided_at IS NULL GROUP BY a.code,m.kind,SIGN(m.amount)`, args);
    res.json({ items, total: t.total, limit, offset, totals: { debit: money(Number(t.debit)), credit: money(Number(t.credit)), balance: money(Number(t.debit) + Number(t.credit)) }, byAccount: rules.creditDebitByAccount(agg.map(r => ({ account: r.account, kind: r.kind, amount: Number(r.amount) }))) });
  });

  route('post', '/cash/movements', billing, async (req, res, pool) => {
    const b = req.body || {};
    if (!WRITABLE_KINDS.includes(b.kind)) throw fail(400, 'invalid_kind');
    const e = parseEntry(b, b.kind);
    if (e.kind === 'expense' && !e.category) throw fail(400, 'category_required');
    const result = await withTx(pool, async conn => {
      const accounts = await accountMap(conn);
      const account = accounts.get(accountCodeFor(e.method));
      await checkEntry(conn, e, { confirm: b.confirmDuplicate === true });
      let paymentId = null, invoiceId = null, expenseId = null, clientId = e.clientId;
      if (e.kind === 'client_payment' && Number(b.invoiceId) > 0) {
        const [[inv]] = await conn.query('SELECT id,invoice_number,client_id,total_ttc,paid_ttc FROM crm_invoices WHERE id=? FOR UPDATE', [Number(b.invoiceId)]);
        if (!inv) throw fail(404, 'invoice_not_found');
        if (Number(inv.paid_ttc) + Math.abs(e.amount) > Number(inv.total_ttc) + 0.001) throw fail(400, 'payment_exceeds_balance');
        invoiceId = inv.id; clientId = clientId || inv.client_id;
        const [p] = await conn.query('INSERT INTO crm_payments(invoice_id,paid_at,amount_ttc,method,reference,note,created_by) VALUES(?,?,?,?,?,?,?)', [inv.id, `${e.date} 12:00:00`, Math.abs(e.amount), METHOD_LABEL[e.method], e.chequeNumber, e.description, user(req)]);
        paymentId = p.insertId;
        await recomputeInvoice(conn, inv.id);
      }
      if (e.kind === 'expense') {
        const [x] = await conn.query('INSERT INTO crm_expenses(expense_date,category,label,amount_ttc,payment_method,beneficiary,note,created_by,updated_by) VALUES(?,?,?,?,?,?,?,?,?)', [e.date, e.category, e.description, Math.abs(e.amount), EXPENSE_METHOD_LABEL[e.method], clean(b.beneficiary) || e.counterparty, clean(b.note) || null, user(req), user(req)]);
        expenseId = x.insertId;
      }
      const id = await insertMovement(conn, { date: e.date, accountId: account.id, amount: e.amount, method: e.method, kind: e.kind, counterparty: e.counterparty, description: e.kind === 'expense' ? expenseDescription(e.category, e.description) : e.description, clientId, invoiceId, paymentId, expenseId, chequeBank: e.chequeBank, chequeNumber: e.chequeNumber, createdBy: user(req), reviewFlag: !clientId && e.clientLabel ? 1 : 0 });
      if (expenseId) await conn.query('UPDATE crm_expenses SET movement_id=? WHERE id=?', [id, expenseId]);
      if (e.chequeBank) await rememberChequeBank(conn, e.chequeBank);
      const warnings = e.amount < 0 ? await negativeWarnings(conn, accounts, [account.id], e.date) : [];
      return { id, warnings };
    });
    res.status(201).json(result);
  });

  route('put', '/cash/movements/:id', billing, async (req, res, pool) => {
    const b = req.body || {};
    const result = await withTx(pool, async conn => {
      const [[cur]] = await conn.query('SELECT * FROM crm_cash_movements WHERE id=? FOR UPDATE', [req.params.id]);
      if (!cur) throw fail(404, 'movement_not_found');
      if (cur.voided_at) throw fail(409, 'movement_voided');
      if (cur.kind === 'transfer' || cur.kind === 'refund') throw fail(400, 'edit_not_allowed_for_kind');
      const e = parseEntry({ ...b, kind: undefined }, cur.kind);
      if (cur.advance_id) {
        const [[ap]] = await conn.query('SELECT COUNT(*) n FROM crm_advance_applications WHERE advance_id=?', [cur.advance_id]);
        if (ap.n && Math.abs(e.amount) !== Math.abs(Number(cur.amount))) throw fail(409, 'advance_already_applied');
      }
      await checkEntry(conn, { ...e, ignoreId: cur.id }, { confirm: b.confirmDuplicate === true });
      const accounts = await accountMap(conn);
      const account = accounts.get(accountCodeFor(e.method));
      let description = e.description;
      if (cur.expense_id) {
        const [[ex]] = await conn.query('SELECT category FROM crm_expenses WHERE id=?', [cur.expense_id]);
        description = expenseDescription(e.category || (ex && ex.category), e.description);
      }
      await conn.query('UPDATE crm_cash_movements SET operation_date=?,account_id=?,amount=?,method=?,counterparty=?,description=?,client_id=?,cheque_bank=?,cheque_number=?,review_flag=?,review_reasons=? WHERE id=?', [e.date, account.id, e.amount, e.method, e.counterparty, description, e.clientId, e.chequeBank, e.chequeNumber, e.clientId || !e.clientLabel ? 0 : cur.review_flag, e.clientId ? null : (cur.review_reasons || null), cur.id]);
      if (cur.expense_id) await conn.query('UPDATE crm_expenses SET expense_date=?,category=COALESCE(?,category),label=?,amount_ttc=?,payment_method=?,beneficiary=?,updated_by=? WHERE id=?', [e.date, e.category, e.description, Math.abs(e.amount), EXPENSE_METHOD_LABEL[e.method], e.counterparty, user(req), cur.expense_id]);
      if (cur.payment_id && cur.invoice_id) {
        const [[inv]] = await conn.query('SELECT total_ttc FROM crm_invoices WHERE id=? FOR UPDATE', [cur.invoice_id]);
        const [[others]] = await conn.query('SELECT COALESCE(SUM(amount_ttc),0) paid FROM crm_payments WHERE invoice_id=? AND id<>?', [cur.invoice_id, cur.payment_id]);
        if (inv && Number(others.paid) + Math.abs(e.amount) > Number(inv.total_ttc) + 0.001) throw fail(400, 'payment_exceeds_balance');
      }
      if (cur.payment_id) { await conn.query('UPDATE crm_payments SET paid_at=?,amount_ttc=?,method=? WHERE id=?', [`${e.date} 12:00:00`, Math.abs(e.amount), METHOD_LABEL[e.method], cur.payment_id]); if (cur.invoice_id) await recomputeInvoice(conn, cur.invoice_id); }
      if (cur.advance_id) { await conn.query('UPDATE crm_advances SET amount=?,received_at=?,client_id=?,client_label=? WHERE id=?', [Math.abs(e.amount), e.date, e.clientId, e.clientId ? null : e.clientLabel, cur.advance_id]); await refreshAdvance(conn, cur.advance_id); }
      if (e.chequeBank) await rememberChequeBank(conn, e.chequeBank);
      return { id: cur.id, warnings: e.amount < 0 ? await negativeWarnings(conn, accounts, [account.id], e.date) : [] };
    });
    res.json(result);
  });

  route('delete', '/cash/movements/:id', admin, async (req, res, pool) => {
    await withTx(pool, async conn => {
      const [[cur]] = await conn.query('SELECT * FROM crm_cash_movements WHERE id=? FOR UPDATE', [req.params.id]);
      if (!cur) throw fail(404, 'movement_not_found');
      if (cur.voided_at) return;
      if (cur.advance_id && cur.kind === 'client_advance') {
        const [[ap]] = await conn.query('SELECT COUNT(*) n FROM crm_advance_applications WHERE advance_id=?', [cur.advance_id]);
        if (ap.n) throw fail(409, 'advance_already_applied');
        const [[rf]] = await conn.query("SELECT COUNT(*) n FROM crm_cash_movements WHERE advance_id=? AND kind='refund' AND voided_at IS NULL", [cur.advance_id]);
        if (rf.n) throw fail(409, 'advance_has_refund');
      }
      const ids = [cur.id];
      if (cur.transfer_group) { const [mates] = await conn.query('SELECT id FROM crm_cash_movements WHERE transfer_group=?', [cur.transfer_group]); for (const m of mates) if (!ids.includes(m.id)) ids.push(m.id); }
      await conn.query(`UPDATE crm_cash_movements SET voided_at=NOW(),voided_by=? WHERE id IN (${ids.map(() => '?').join(',')}) AND voided_at IS NULL`, [user(req), ...ids]);
      if (cur.transfer_group) {
        // Les frais d'un virement sont une dépense à part (note = groupe du virement) : elle suit l'annulation du virement.
        const [fees] = await conn.query("SELECT id FROM crm_expenses WHERE note=? AND category='Frais bancaires'", [cur.transfer_group]);
        for (const f of fees) {
          await conn.query('UPDATE crm_cash_movements SET voided_at=COALESCE(voided_at,NOW()),voided_by=COALESCE(voided_by,?) WHERE expense_id=?', [user(req), f.id]);
          await conn.query('DELETE FROM crm_expenses WHERE id=?', [f.id]);
        }
      }
      if (cur.expense_id) await conn.query('UPDATE crm_cash_movements SET voided_at=COALESCE(voided_at,NOW()),voided_by=COALESCE(voided_by,?) WHERE expense_id=?', [user(req), cur.expense_id]);
      if (cur.expense_id) await conn.query('DELETE FROM crm_expenses WHERE id=?', [cur.expense_id]);
      if (cur.payment_id) { await conn.query('DELETE FROM crm_payments WHERE id=?', [cur.payment_id]); if (cur.invoice_id) await recomputeInvoice(conn, cur.invoice_id); }
      // Avance annulée : la fiche avance passe en « void » (sinon elle resterait ouverte et imputable alors qu'aucun argent n'a été encaissé).
      if (cur.advance_id && cur.kind === 'client_advance') await conn.query("UPDATE crm_advances SET status='void' WHERE id=?", [cur.advance_id]);
      else if (cur.advance_id) await refreshAdvance(conn, cur.advance_id);
    });
    res.json({ ok: true });
  });

  route('post', '/cash/transfers', billing, async (req, res, pool) => {
    const b = req.body || {};
    const from = clean(b.from), to = clean(b.to);
    if (!['caisse', 'banque'].includes(from) || !['caisse', 'banque'].includes(to) || from === to) throw fail(400, 'invalid_transfer_accounts');
    const amount = parseAmount(b.amount); if (amount === null || amount <= 0) throw fail(400, 'invalid_amount');
    const fee = b.fee ? parseAmount(b.fee) : 0; if (fee === null || fee < 0) throw fail(400, 'invalid_fee');
    const date = isoDate(b.date) || today();
    const description = clean(b.description).slice(0, 255) || (from === 'caisse' ? 'Versement caisse vers banque' : 'Retrait banque vers caisse');
    const result = await withTx(pool, async conn => {
      const accounts = await accountMap(conn);
      const group = crypto.randomUUID();
      const methodOf = code => (code === 'caisse' ? 'espece' : 'carte');
      const out = await insertMovement(conn, { date, accountId: accounts.get(from).id, amount: money(-amount), method: methodOf(from), kind: 'transfer', transferGroup: group, description, counterparty: clean(b.counterparty) || null, createdBy: user(req) });
      const inn = await insertMovement(conn, { date, accountId: accounts.get(to).id, amount: money(amount), method: methodOf(to), kind: 'transfer', transferGroup: group, description, counterparty: clean(b.counterparty) || null, createdBy: user(req) });
      let feeId = null;
      if (fee > 0) {
        const [x] = await conn.query('INSERT INTO crm_expenses(expense_date,category,label,amount_ttc,payment_method,note,created_by,updated_by) VALUES(?,?,?,?,?,?,?,?)', [date, 'Frais bancaires', `Frais de virement ${from} → ${to}`, fee, EXPENSE_METHOD_LABEL.carte, group, user(req), user(req)]);
        feeId = await insertMovement(conn, { date, accountId: accounts.get('banque').id, amount: money(-fee), method: 'carte', kind: 'expense', expenseId: x.insertId, description: expenseDescription('Frais bancaires', `virement ${group.slice(0, 8)}`), createdBy: user(req) });
        await conn.query('UPDATE crm_expenses SET movement_id=? WHERE id=?', [feeId, x.insertId]);
      }
      return { transferGroup: group, movementIds: [out, inn], feeMovementId: feeId, warnings: await negativeWarnings(conn, accounts, [accounts.get(from).id, accounts.get('banque').id], date) };
    });
    res.status(201).json(result);
  });

  // ----- Avances clients
  const advanceSelect = `SELECT a.id,a.client_id clientId,a.client_label clientLabel,TRIM(CONCAT(COALESCE(c.last_name,''),' ',COALESCE(c.first_name,''))) clientName,a.received_at receivedAt,a.amount,a.status,a.note,
    COALESCE((SELECT SUM(x.amount) FROM crm_advance_applications x WHERE x.advance_id=a.id),0) applied,
    COALESCE((SELECT -SUM(m.amount) FROM crm_cash_movements m WHERE m.advance_id=a.id AND m.kind='refund' AND m.voided_at IS NULL),0) refunded
    FROM crm_advances a LEFT JOIN crm_clients c ON c.id=a.client_id`;
  const shapeAdvance = r => ({ ...r, amount: Number(r.amount), applied: Number(r.applied), refunded: Number(r.refunded), remaining: money(Number(r.amount) - Number(r.applied) - Number(r.refunded)) });

  route('get', '/advances', billing, async (req, res, pool) => {
    const where = ['a.status<>\'void\'']; const args = [];
    if (Number(req.query.clientId) > 0) { where.push('a.client_id=?'); args.push(Number(req.query.clientId)); }
    if (clean(req.query.status)) { where.push('a.status=?'); args.push(clean(req.query.status)); }
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 200));
    const [rows] = await pool.query(`${advanceSelect} WHERE ${where.join(' AND ')} ORDER BY a.received_at DESC,a.id DESC LIMIT ?`, [...args, limit]);
    res.json({ items: rows.map(shapeAdvance) });
  });

  route('post', '/advances', billing, async (req, res, pool) => {
    const b = req.body || {};
    const e = parseEntry(b, 'client_advance');
    const result = await withTx(pool, async conn => {
      const accounts = await accountMap(conn);
      const account = accounts.get(accountCodeFor(e.method));
      await checkEntry(conn, e, { confirm: b.confirmDuplicate === true });
      const [a] = await conn.query('INSERT INTO crm_advances(client_id,client_label,received_at,amount,status,note) VALUES(?,?,?,?,?,?)', [e.clientId, e.clientId ? null : e.clientLabel, e.date, Math.abs(e.amount), 'open', e.description]);
      const id = await insertMovement(conn, { date: e.date, accountId: account.id, amount: e.amount, method: e.method, kind: 'client_advance', clientId: e.clientId, advanceId: a.insertId, counterparty: e.counterparty, description: e.description || 'Avance client', chequeBank: e.chequeBank, chequeNumber: e.chequeNumber, createdBy: user(req), reviewFlag: e.clientId ? 0 : 1 });
      if (e.chequeBank) await rememberChequeBank(conn, e.chequeBank);
      return { id: a.insertId, movementId: id };
    });
    res.status(201).json(result);
  });

  route('post', '/advances/:id/apply', billing, async (req, res, pool) => {
    const b = req.body || {};
    const result = await withTx(pool, async conn => {
      const [[adv]] = await conn.query('SELECT * FROM crm_advances WHERE id=? FOR UPDATE', [req.params.id]);
      if (!adv || adv.status === 'void') throw fail(404, 'advance_not_found');
      const [[inv]] = await conn.query('SELECT id,client_id,total_ttc,paid_ttc FROM crm_invoices WHERE id=? FOR UPDATE', [Number(b.invoiceId)]);
      if (!inv) throw fail(404, 'invoice_not_found');
      if (adv.client_id && inv.client_id && adv.client_id !== inv.client_id) throw fail(400, 'client_mismatch');
      const state = await refreshAdvance(conn, adv.id);
      const balance = money(Number(inv.total_ttc) - Number(inv.paid_ttc));
      const wanted = b.amount == null || b.amount === '' ? Math.min(state.remaining, balance) : parseAmount(b.amount);
      if (wanted === null || wanted <= 0) throw fail(400, 'invalid_amount');
      if (wanted > state.remaining + 0.0005) throw fail(400, 'amount_exceeds_advance');
      if (wanted > balance + 0.0005) throw fail(400, 'payment_exceeds_balance');
      const date = isoDate(b.date) || today();
      // Paiement de mode « Avance » : réduit la facture, ne crée aucun mouvement d'argent.
      const [p] = await conn.query('INSERT INTO crm_payments(invoice_id,paid_at,amount_ttc,method,reference,note,created_by) VALUES(?,?,?,?,?,?,?)', [inv.id, `${date} 12:00:00`, wanted, 'Avance', `AV${adv.id}`, 'Imputation d\'avance', user(req)]);
      await conn.query('INSERT INTO crm_advance_applications(advance_id,invoice_id,payment_id,amount,applied_at) VALUES(?,?,?,?,?)', [adv.id, inv.id, p.insertId, wanted, date]);
      await recomputeInvoice(conn, inv.id);
      const after = await refreshAdvance(conn, adv.id);
      return { ok: true, applied: wanted, remaining: after.remaining, status: after.status, paymentId: p.insertId };
    });
    res.status(201).json(result);
  });

  route('post', '/advances/:id/refund', admin, async (req, res, pool) => {
    const b = req.body || {};
    const result = await withTx(pool, async conn => {
      const [[adv]] = await conn.query('SELECT * FROM crm_advances WHERE id=? FOR UPDATE', [req.params.id]);
      if (!adv || adv.status === 'void') throw fail(404, 'advance_not_found');
      const state = await refreshAdvance(conn, adv.id);
      const amount = b.amount == null || b.amount === '' ? state.remaining : parseAmount(b.amount);
      if (amount === null || amount <= 0) throw fail(400, 'invalid_amount');
      if (amount > state.remaining + 0.0005) throw fail(400, 'amount_exceeds_advance');
      const method = normalizeMethod(b.method) || 'espece';
      const e = { method, chequeBank: clean(b.chequeBank), chequeNumber: clean(b.chequeNumber) };
      if (method === 'cheque') { const errs = rules.validateCheque(e.chequeBank, e.chequeNumber); if (errs.length) throw fail(400, errs[0]); }
      const accounts = await accountMap(conn);
      const account = accounts.get(accountCodeFor(method));
      const date = isoDate(b.date) || today();
      const id = await insertMovement(conn, { date, accountId: account.id, amount: money(-amount), method, kind: 'refund', clientId: adv.client_id, advanceId: adv.id, counterparty: adv.client_label, description: clean(b.description).slice(0, 255) || 'Remboursement d\'avance', chequeBank: method === 'cheque' ? e.chequeBank : null, chequeNumber: method === 'cheque' ? e.chequeNumber : null, createdBy: user(req) });
      const after = await refreshAdvance(conn, adv.id);
      return { movementId: id, remaining: after.remaining, status: after.status, warnings: await negativeWarnings(conn, accounts, [account.id], date) };
    });
    res.status(201).json(result);
  });

  // ----- Contrôle du mois
  route('get', '/cash/reconciliation', billing, async (req, res, pool) => {
    const month = /^\d{4}-\d{2}$/.test(clean(req.query.month)) ? clean(req.query.month) : today().slice(0, 7);
    const first = `${month}-01`;
    const [unpaired] = await pool.query(`SELECT m.id,m.operation_date date,a.code account,m.amount,m.counterparty,m.description FROM crm_cash_movements m JOIN crm_cash_accounts a ON a.id=m.account_id WHERE m.kind='transfer' AND m.transfer_group IS NULL AND m.voided_at IS NULL AND m.operation_date BETWEEN ? AND LAST_DAY(?) ORDER BY m.operation_date,m.id`, [first, first]);
    const [dups] = await pool.query(`SELECT m.operation_date date,m.amount,m.method,m.kind,COALESCE(m.counterparty,'') counterparty,COUNT(*) n,MIN(m.id) firstId FROM crm_cash_movements m WHERE m.voided_at IS NULL AND m.operation_date BETWEEN ? AND LAST_DAY(?) GROUP BY m.operation_date,m.amount,m.method,m.kind,COALESCE(m.counterparty,'') HAVING COUNT(*)>1 ORDER BY m.operation_date`, [first, first]);
    const accounts = await accountMap(pool);
    const [all] = await pool.query('SELECT id,operation_date date,account_id,amount FROM crm_cash_movements WHERE voided_at IS NULL ORDER BY operation_date,id');
    const running = new Map([...accounts.values()].map(a => [a.id, toMillimes(a.opening_balance)]));
    const byId = new Map([...accounts.values()].map(a => [a.id, a.code]));
    // Jours « négatifs » = solde de fin de journée < 0 (ordre date puis numéro) ; minBalance = point bas dans la journée.
    const days = new Map(); const lowest = {};
    for (const r of all) {
      const v = running.get(r.account_id) + toMillimes(r.amount);
      running.set(r.account_id, v);
      const code = byId.get(r.account_id);
      const d = r.date instanceof Date ? r.date.toISOString().slice(0, 10) : String(r.date).slice(0, 10);
      const k = `${code}|${d}`; const cur = days.get(k);
      days.set(k, { account: code, date: d, endBalance: v, minBalance: cur ? Math.min(cur.minBalance, v) : v });
      if (!lowest[code] || v < lowest[code].v) lowest[code] = { date: d, v };
    }
    const negatives = [...days.values()].filter(x => x.endBalance < 0 && x.date.startsWith(month)).map(x => ({ account: x.account, date: x.date, endBalance: fromMillimes(x.endBalance), minBalance: fromMillimes(x.minBalance) }));
    const lowestBalances = Object.fromEntries(Object.entries(lowest).map(([code, x]) => [code, { date: x.date, balance: fromMillimes(x.v) }]));
    const [cheques] = await pool.query(`SELECT cheque_bank bank,cheque_number number,amount FROM crm_cash_movements WHERE method='cheque' AND voided_at IS NULL AND cheque_number IS NOT NULL`);
    const issuedByBank = new Map(); const badLength = []; const used = new Map();
    for (const c of cheques) {
      if (!/^\d{7}$/.test(String(c.number))) badLength.push({ bank: c.bank, number: c.number });
      const key = `${String(c.bank || '').toLowerCase()}|${c.number}`; used.set(key, (used.get(key) || 0) + 1);
      if (Number(c.amount) < 0) { const k = String(c.bank || '').toLowerCase(); if (!issuedByBank.has(k)) issuedByBank.set(k, []); issuedByBank.get(k).push(c.number); }
    }
    const chequeGaps = [...issuedByBank.entries()].map(([bank, nums]) => ({ bank, missing: rules.chequeGaps(nums) })).filter(x => x.missing.length);
    const reused = [...used.entries()].filter(([, n]) => n > 1).map(([k]) => { const [bank, number] = k.split('|'); return { bank, number }; });
    const [closures] = await pool.query('SELECT closure_date date,closed_by closedBy,counted_cash countedCash,theoretical_cash theoreticalCash,gap_amount gap FROM crm_cash_closures WHERE closure_date BETWEEN ? AND LAST_DAY(?) ORDER BY closure_date DESC', [first, first]);
    res.json({ month, unpairedTransfers: unpaired.map(r => ({ ...r, amount: Number(r.amount) })), negativeBalances: negatives, lowestBalances, probableDuplicates: dups.map(r => ({ ...r, amount: Number(r.amount) })), cheques: { gaps: chequeGaps, badLength, reused }, closures });
  });

  route('post', '/cash/close', admin, async (req, res, pool) => {
    const b = req.body || {};
    const date = isoDate(b.date) || today();
    const accounts = await accountMap(pool);
    const theoretical = money(await balanceAt(pool, accounts.get('caisse').id, date));
    const counted = b.countedCash == null || b.countedCash === '' ? null : Number(String(b.countedCash).replace(',', '.'));
    if (counted !== null && !Number.isFinite(counted)) throw fail(400, 'invalid_counted_cash');
    const [[sum]] = await pool.query("SELECT COALESCE(SUM(total_ttc),0) total_ttc FROM crm_invoices WHERE issued_at=? AND status IN ('issued','partially_paid','paid')", [date]);
    const gap = counted === null ? null : money(counted - theoretical);
    await pool.query('INSERT INTO crm_cash_closures(closure_date,closed_by,total_ttc,note,counted_cash,theoretical_cash,gap_amount) VALUES(?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE closed_by=VALUES(closed_by),total_ttc=VALUES(total_ttc),note=VALUES(note),counted_cash=VALUES(counted_cash),theoretical_cash=VALUES(theoretical_cash),gap_amount=VALUES(gap_amount)', [date, user(req), sum.total_ttc, clean(b.note) || null, counted, theoretical, gap]);
    res.json({ ok: true, date, totalTtc: Number(sum.total_ttc), countedCash: counted, theoreticalCash: theoretical, gap });
  });

  route('post', '/cash/opening', admin, async (req, res, pool) => {
    const b = req.body || {};
    const date = isoDate(b.date);
    if (!date) throw fail(400, 'invalid_date');
    const values = { caisse: Number(String(b.caisse ?? '').replace(',', '.')), banque: Number(String(b.banque ?? '').replace(',', '.')) };
    if (!Number.isFinite(values.caisse) || !Number.isFinite(values.banque)) throw fail(400, 'invalid_opening_balance');
    await withTx(pool, async conn => {
      const accounts = await accountMap(conn);
      if ([...accounts.values()].some(a => a.opening_set)) throw fail(409, 'opening_already_set');
      for (const code of ['caisse', 'banque']) await conn.query('UPDATE crm_cash_accounts SET opening_date=?,opening_balance=?,opening_set=1 WHERE code=?', [date, money(values[code]), code]);
    });
    res.status(201).json({ ok: true, date, ...values });
  });

  route('get', '/cash/categories', billing, async (_req, res, pool) => {
    const [cats] = await pool.query('SELECT name FROM crm_expense_categories WHERE active=1 ORDER BY name');
    const [banks] = await pool.query('SELECT name FROM crm_cheque_banks ORDER BY name');
    res.json({ categories: cats.map(c => c.name), banks: banks.map(b => b.name) });
  });

  route('get', '/cash/export', billing, async (req, res, pool) => {
    const from = isoDate(req.query.from) || '1970-01-01', to = isoDate(req.query.to) || '2999-12-31';
    const [rows] = await pool.query(`SELECT m.id,m.operation_date,a.code account,m.kind,m.method,m.amount,m.counterparty,m.description,m.cheque_bank,m.cheque_number,m.created_by,m.voided_at,m.review_flag,m.review_reasons FROM crm_cash_movements m JOIN crm_cash_accounts a ON a.id=m.account_id WHERE m.operation_date BETWEEN ? AND ? ORDER BY m.operation_date,m.id`, [from, to]);
    const cell = v => { let s = v == null ? '' : (v instanceof Date ? v.toISOString().slice(0, 10) : String(v)); if (/^[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
    const head = ['id', 'date', 'compte', 'type', 'mode', 'montant', 'tiers', 'description', 'banque_cheque', 'num_cheque', 'auteur', 'annule_le', 'a_verifier', 'motif_a_verifier'];
    const csv = [head.join(';'), ...rows.map(r => [r.id, r.operation_date, r.account, r.kind, r.method, r.amount, r.counterparty, r.description, r.cheque_bank, r.cheque_number, r.created_by, r.voided_at, r.review_flag, r.review_reasons].map(cell).join(';'))].join('\r\n');
    res.set('Content-Type', 'text/csv; charset=utf-8').set('Content-Disposition', 'attachment; filename="tresorerie.csv"').send('﻿' + csv);
  });
}

export default { registerCashRoutes, recordPaymentMovement, recordExpenseMovement, syncExpenseMovement, voidExpenseMovement, hasMovements, resultFromMovements, refreshAdvance, recomputeInvoice, insertMovement, accountMap };
