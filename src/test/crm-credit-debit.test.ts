// @ts-nocheck
// Tests d'origine de l'application (Relooking CRM), repris tels quels.
import assert from "node:assert";
import { test } from "vitest";
import mod_cash_rules from "@/lib/crm/cash-rules";

test("credit-debit (règles d'origine)", async () => {
  // Classement caisse / banque et totaux crédit / débit : node tests/credit-debit.test.js

  const R = mod_cash_rules;
  const mv = (kind, label, amount) => {
    const method = R.normalizeMethod(label);
    return { kind, method, account: R.accountCodeFor(method), amount: R.fromMillimes(R.toMillimes(amount) * R.KIND_SIGN[kind]) };
  };
  // Modes saisis dans l'écran (y compris variantes)
  for (const [label, m, acc] of [['Espèce', 'espece', 'caisse'], ['Espèces', 'espece', 'caisse'], ['Chèque', 'cheque', 'banque'], ['Virement', 'virement', 'banque'], ['Virement bancaire', 'virement', 'banque'], ['TPE', 'carte', 'banque'], ['Paiement par TPE', 'carte', 'banque'], ['TPE visa', 'carte', 'banque'], ['Carte bancaire', 'carte', 'banque']]) {
    assert.strictEqual(R.normalizeMethod(label), m, label);
    assert.strictEqual(R.accountCodeFor(m), acc, label);
  }
  assert(R.RESULT_INCOME_KINDS.includes('client_advance'), 'encaissées client advances are income even before invoice attribution');
  assert(!R.RESULT_EXPENSE_KINDS.includes('client_advance'), 'client advances are not expenses');

  const rows = [
    // Crédits : prestations et avances, tous modes
    mv('client_payment', 'Espèce', 100), mv('client_payment', 'Chèque', 200), mv('client_payment', 'TPE', 300), mv('client_payment', 'Virement', 400),
    mv('client_advance', 'Espèce', 50), mv('client_advance', 'Chèque', 60), mv('client_advance', 'Carte bancaire', 70), mv('client_advance', 'Virement bancaire', 80),
    // Débits : dépenses, tous modes
    mv('expense', 'Espèce', 30), mv('expense', 'Chèque', 40), mv('expense', 'TPE', 20), mv('expense', 'Virement', 10),
    // Virement interne caisse -> banque 500 : ne change pas le total
    { kind: 'transfer', account: 'caisse', amount: -500 }, { kind: 'transfer', account: 'banque', amount: 500 }
  ];
  const s = R.creditDebitByAccount(rows);
  assert.deepStrictEqual(s.caisse, { credit: 150, debit: 30, balance: 120 });
  assert.deepStrictEqual(s.banque, { credit: 1110, debit: 70, balance: 1040 });
  assert.deepStrictEqual(s.total, { credit: 1260, debit: 100, balance: 1160 });
  assert.deepStrictEqual(s.transfers, { credit: 500, debit: 500, balance: 0 });
  // Le solde du journal (ouverture + lignes) donne le même total
  const b = R.balancesAt([{ code: 'caisse', openingDate: '2026-01-01', openingBalance: 1000 }, { code: 'banque', openingDate: '2026-01-01', openingBalance: 2000 }], rows.map(r => ({ ...r, date: '2026-12-01', voided: false })), '2026-12-31');
  assert.deepStrictEqual(b, { caisse: 620, banque: 3540, total: 4160 }); // 1000+120-500 ; 2000+1040+500
  assert.strictEqual(b.total, 3000 + s.total.balance);

});
