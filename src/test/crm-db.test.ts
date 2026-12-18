import { describe, expect, it } from "vitest";

import { translate } from "@/lib/crm/db.server";

// Traduction du SQL d'origine : chaque règle ci-dessous protège une différence entre l'ancienne base et la nouvelle.
describe("translate", () => {
  it("inlines parameters as safely quoted literals", () => {
    const out = translate("SELECT * FROM crm_clients WHERE last_name=? AND id=? AND active=? AND notes=?", ["O'Brien", 12, true, null]);
    expect(out).toEqual({ k: "q", sql: "SELECT * FROM crm_clients WHERE last_name='O''Brien' AND id=12 AND active=1 AND notes=NULL" });
  });
  it("leaves question marks inside string literals alone", () => {
    const out = translate("SELECT id FROM t WHERE a='?' AND b=?", ["x"]);
    expect(out.sql).toBe("SELECT id FROM t WHERE a='?' AND b='x'");
  });
  it("keeps camelCase aliases and drops FOR UPDATE", () => {
    const out = translate("SELECT m.client_id clientId,voided_at voidedAt FROM crm_cash_movements m WHERE id=? FOR UPDATE", [3]);
    expect(out.sql).toBe('SELECT m.client_id "clientId",voided_at "voidedAt" FROM crm_cash_movements m WHERE id=3');
  });
  it("makes LIKE insensitive to case and accents", () => {
    const out = translate("SELECT id FROM crm_clients WHERE last_name LIKE ? OR source_ref LIKE 'LF:%'", ["%bén%"]);
    expect(out.sql).toBe(
      "SELECT id FROM crm_clients WHERE public.crm_fold(last_name) COLLATE \"C\" LIKE public.crm_fold('%bén%') COLLATE \"C\" OR public.crm_fold(source_ref) COLLATE \"C\" LIKE public.crm_fold('LF:%') COLLATE \"C\"",
    );
  });
  it("turns INSERT IGNORE and ON DUPLICATE KEY into ON CONFLICT", () => {
    expect(translate("INSERT IGNORE INTO crm_cheque_banks(name) VALUES(?)", ["BIAT"])).toEqual({
      k: "i",
      sql: "INSERT INTO crm_cheque_banks(name) VALUES('BIAT') ON CONFLICT DO NOTHING",
    });
    expect(
      translate("INSERT INTO relooking_state(state_key,state_json) VALUES(?,?) ON DUPLICATE KEY UPDATE state_json=VALUES(state_json),updated_at=CURRENT_TIMESTAMP", ["k", "1"]),
    ).toEqual({
      k: "x",
      sql: "INSERT INTO relooking_state(state_key,state_json) VALUES('k','1') ON CONFLICT (state_key) DO UPDATE SET state_json=EXCLUDED.state_json,updated_at=CURRENT_TIMESTAMP",
    });
  });
  it("pins the id of a replayed insert", () => {
    const out = translate("INSERT INTO crm_payments(invoice_id,amount_ttc) VALUES(?,?)", [7, 12.5], 4121);
    expect(out.sql).toBe("INSERT INTO crm_payments(id,invoice_id,amount_ttc) VALUES(4121,7,12.5)");
  });
  it("formats dates in UTC without a timezone", () => {
    const out = translate("UPDATE crm_payments SET paid_at=? WHERE id=?", [new Date("2026-12-18T09:30:05.123Z"), 1]);
    expect(out).toEqual({ k: "x", sql: "UPDATE crm_payments SET paid_at='2026-12-18 09:30:05' WHERE id=1" });
  });
});
