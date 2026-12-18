// @ts-nocheck
// Tests d'origine de l'application (Relooking CRM), repris tels quels.
import assert from "node:assert";
import { test } from "vitest";
import mod_client_balance from "@/lib/crm/client-balance";

test("client-balance (règles d'origine)", async () => {

  const { computeBalance, similarity, suggestClients } = mod_client_balance;

  const balance = computeBalance({
    movements: [
      { kind: 'client_payment', amount: 150 },
      { kind: 'client_advance', amount: 50 },
      { kind: 'client_payment', amount: 25, voidedAt: '2026-01-01' },
      { kind: 'refund', amount: -10 },
      { kind: 'expense', amount: -20 }
    ],
    invoices: [
      { status: 'issued', total_ttc: 120 },
      { status: 'paid', total_ttc: 30 },
      { status: 'draft', total_ttc: 900 },
      { status: 'cancelled', total_ttc: 700 }
    ],
    unvaluedAppointments: [{ id: 1 }, { id: 2 }]
  });
  assert.deepStrictEqual(balance, { receipts: 200, invoiced: 150, balance: 50, unvaluedSessions: 2, unvaluedSessionIds: [1, 2] });
  assert.strictEqual(computeBalance({ movements: [{ kind: 'client_advance', amount: 100 }], invoices: [{ status: 'paid', totalTtc: 100 }] }).balance, 0, 'an advance applied to an invoice is counted once as receipt and once as invoice consumption');
  assert.strictEqual(computeBalance({ movements: [{ kind: 'client_advance', amount: 10.125 }], invoices: [] }).receipts, 10.125);
  assert.strictEqual(similarity('Mezghenni Amira', 'Amira Mezghenni'), 1, 'token order is irrelevant');
  const suggestions = suggestClients('Ben Selem Samia', [
    { id: 1, first_name: 'Samia', last_name: 'Ben Salem', phone: '111' },
    { id: 2, first_name: 'Other', last_name: 'Person' }
  ]);
  assert.strictEqual(suggestions[0]?.id, 1, 'spelling variant is suggested');
  assert.strictEqual(suggestions[0]?.score > 78, true);
  assert.strictEqual(suggestions.length, 1);

});
