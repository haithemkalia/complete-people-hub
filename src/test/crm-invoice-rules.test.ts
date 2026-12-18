// @ts-nocheck
// Tests d'origine de l'application (Relooking CRM), repris tels quels.
import assert from "node:assert";
import { test } from "vitest";
import mod_invoice_rules from "@/lib/crm/invoice-rules";

test("invoice-rules (règles d'origine)", async () => {
  // Tests synthétiques des règles de facturation, sans données clientelles issues des exports.

  const R = mod_invoice_rules;
  const facts = R.buildInvoiceFacts({
    LF: [
      [1, '14/12/2026', '', '501', '', 'Smith', 'Jane', [], 'Espèce', '75', '', 'Equipe'],
      [0, '14/12/2026', '', '502', '', 'Doe', 'Jane', [], 'TPE', '200', 'avance', 'Equipe'],
      [1, '14/12/2026', '', '503', '', '', '', [], 'Offert', '0', 'offert', 'Equipe']
    ],
    NS: [['14/12/2026', '502', 'Doe', 'Jane', '', 'Equipe', '200', '80', '120', 'avance']],
    INVL: {
      '501': [['Prestation', 1, 1, 0, 75]],
      '502': [['Prestation', 1, 1, 0, 200]]
    },
    KM: [
      ['14/12/2026 10:00:00', '0', '75', 'Paiement ref n°501', 'Espèce', 'Equipe'],
      ['14/12/2026 10:10:00', '0', '20', 'Paiement ref n°502', 'Espèce', 'Equipe'],
      ['14/12/2026 10:30:00', '0', '30', 'Dépôt chèque ref n°502', 'Chèque', 'Equipe']
    ]
  });
  const by = Object.fromEntries(facts.map(f => [f.number, f]));
  assert.strictEqual(facts.length, 3);
  assert.deepStrictEqual([by['501'].totalTtc, by['501'].paidTtc, by['501'].remaining], [75, 75, 0]);
  assert.deepStrictEqual(R.expectedMovements(by['501']).map(m => [m.account, m.method, m.amount]), [['caisse', 'espece', 75]]);
  assert.deepStrictEqual([by['502'].cashPaid, by['502'].bankPaid, by['502'].paidTtc, by['502'].remaining], [20, 60, 80, 120]);
  assert.deepStrictEqual(R.expectedMovements(by['502']).map(m => [m.account, m.method, m.amount]), [['caisse', 'espece', 20], ['banque', 'carte', 60]]);
  assert.deepStrictEqual(R.expectedMovements(by['503']), []);
  assert.deepStrictEqual([by['503'].totalTtc, by['503'].paidTtc, by['503'].remaining], [0, 0, 0]);
  assert.strictEqual(R.commentKind('1ere avance'), 'avance');
  assert.strictEqual(R.commentKind('payée dans une autre facture archivée'), 'payee');
  assert.strictEqual(R.commentKind('offert à l’occasion'), 'offert');
  assert.strictEqual(R.commentKind(''), 'vide');
  assert.deepStrictEqual(['Espèce', 'Chèque Différé', 'TPE', 'Virement', 'Mixte', 'Aucun', 'Offert'].map(R.modeKey), ['espece', 'cheque', 'carte', 'virement', 'mixte', 'aucun', 'offert']);

});
