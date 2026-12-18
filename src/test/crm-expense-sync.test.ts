// @ts-nocheck
// Tests d'origine de l'application (Relooking CRM), repris tels quels.
import assert from "node:assert";
import { test } from "vitest";
import mod_cash_rules from "@/lib/crm/cash-rules";

test("expense-sync (règles d'origine)", async () => {
  // Règles de synchronisation des dépenses : node tests/expense-sync.test.js

  const rules = mod_cash_rules;
  // Modes proposés par l'écran Dépenses : l'aller-retour mode -> libellé -> mode ne perd rien
  for (const label of ['Espèce', 'Chèque', 'TPE', 'Virement']) {
    const m = rules.normalizeMethod(label);
    assert.strictEqual(rules.EXPENSE_METHOD_LABEL[m], label);
  }
  assert.strictEqual(rules.EXPENSE_METHOD_LABEL.carte, 'TPE');
  // Libellé de journal : « Catégorie — libellé », sans doublon de catégorie après modifications successives
  assert.strictEqual(rules.expenseDescription('Transport', 'Taxi client'), 'Transport — Taxi client');
  assert.strictEqual(rules.expenseDescription('Transport', 'Transport — Taxi client'), 'Transport — Taxi client');
  assert.strictEqual(rules.expenseDescription('Transport', rules.expenseDescription('Transport', 'Taxi')), 'Transport — Taxi');
  assert.strictEqual(rules.expenseDescription('Loyer', ''), 'Loyer');
  assert.strictEqual(rules.expenseDescription('', 'Achat divers'), 'Achat divers');
  // Une dépense compte en résultat ; un virement interne non
  assert.ok(rules.RESULT_EXPENSE_KINDS.includes('expense') && !rules.RESULT_EXPENSE_KINDS.includes('transfer'));
  assert.strictEqual(rules.accountCodeFor(rules.normalizeMethod('Espèce')), 'caisse');
  assert.strictEqual(rules.accountCodeFor(rules.normalizeMethod('TPE')), 'banque');

});
