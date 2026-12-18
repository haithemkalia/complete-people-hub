// Couche d'accès à la base : expose l'interface utilisée par le serveur d'origine
// (pool.query / getConnection / beginTransaction / commit / rollback) au-dessus de Lovable Cloud.
// Le SQL d'origine (MySQL) est traduit ici ; les transactions sont rejouées puis validées en un seul lot.
import crypto from "node:crypto";

type Kind = "q" | "i" | "x";
type Stmt = { k: Kind; sql: string };
type Param = unknown;

const CONFLICT_TARGET: Record<string, string> = {
  crm_client_followups: "row_key",
  crm_cash_closures: "closure_date",
  relooking_state: "state_key",
};
const NO_ID_TABLES = new Set(["relooking_state", "relooking_official", "crm_migrations", "crm_tx_lock"]);
const TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?$/;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function literal(value: Param): string {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "NULL";
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "boolean") return value ? "1" : "0";
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return "NULL";
    const d = value;
    return `'${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}'`;
  }
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return `'${text.replace(/\0/g, "").replace(/'/g, "''")}'`;
}

function splitSegments(sql: string): Array<{ code: boolean; text: string }> {
  const out: Array<{ code: boolean; text: string }> = [];
  let i = 0;
  let start = 0;
  while (i < sql.length) {
    if (sql[i] === "'") {
      if (i > start) out.push({ code: true, text: sql.slice(start, i) });
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === "'") {
          if (sql[j + 1] === "'") {
            j += 2;
            continue;
          }
          break;
        }
        j += 1;
      }
      out.push({ code: false, text: sql.slice(i, j + 1) });
      i = j + 1;
      start = i;
      continue;
    }
    i += 1;
  }
  if (start < sql.length) out.push({ code: true, text: sql.slice(start) });
  return out;
}

export function translate(source: string, params: Param[] = [], explicitId?: number): Stmt {
  let sql = source.trim().replace(/;\s*$/, "");
  const head = sql.slice(0, 24).toUpperCase();
  const isSelect = head.startsWith("SELECT");
  const isInsert = head.startsWith("INSERT");
  let table = "";
  let ignore = false;
  if (isInsert) {
    const m = sql.match(/^INSERT\s+(IGNORE\s+)?INTO\s+([A-Za-z_][A-Za-z0-9_]*)/i);
    if (m) {
      ignore = Boolean(m[1]);
      table = (m[2] ?? "").toLowerCase();
      if (ignore) sql = sql.replace(/^INSERT\s+IGNORE\s+INTO/i, "INSERT INTO");
    }
  }
  // Comparaisons LIKE : sans casse ni accents, comme dans la base d'origine.
  sql = sql.replace(/([A-Za-z_][\w.]*)\s+LIKE\s+(\?|'(?:[^']|'')*')/g, 'public.crm_fold($1) COLLATE "C" LIKE public.crm_fold($2) COLLATE "C"');
  let upsert = "";
  const dup = sql.search(/\sON\s+DUPLICATE\s+KEY\s+UPDATE\s/i);
  if (dup >= 0) {
    const target = CONFLICT_TARGET[table];
    if (!target) throw new Error(`upsert_target_unknown:${table}`);
    upsert = sql.slice(dup).replace(/^\sON\s+DUPLICATE\s+KEY\s+UPDATE\s/i, "").replace(/VALUES\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)/g, "EXCLUDED.$1");
    sql = sql.slice(0, dup);
    upsert = ` ON CONFLICT (${target}) DO UPDATE SET ${upsert}`;
  }
  if (isInsert && explicitId !== undefined) {
    sql = sql.replace(/^(INSERT\s+INTO\s+[A-Za-z_][A-Za-z0-9_]*\s*)\(/i, "$1(id,").replace(/\bVALUES\s*\(/i, `VALUES(${explicitId},`);
  }
  sql += upsert;
  if (ignore) sql += " ON CONFLICT DO NOTHING";
  let index = 0;
  let out = "";
  for (const segment of splitSegments(sql)) {
    if (!segment.code) {
      out += segment.text;
      continue;
    }
    const code = segment.text
      .replace(/\s+FOR\s+UPDATE\b/gi, "")
      // Les alias en camelCase doivent être cités pour conserver leur casse.
      .replace(/(?<![\w"])([a-z][a-z0-9_]*[A-Z][A-Za-z0-9_]*)\b(?!")/g, '"$1"');
    out += code.replace(/\?/g, () => {
      const value = params[index];
      index += 1;
      return literal(value);
    });
  }
  const kind: Kind = isSelect ? "q" : isInsert && !NO_ID_TABLES.has(table) ? "i" : "x";
  return { k: kind, sql: out };
}

type DbError = Error & { code?: string; pgCode?: string };

function mapError(error: { code?: string; message?: string; details?: string }): DbError {
  const out: DbError = new Error(error.message || "database_error");
  out.pgCode = error.code ?? "";
  out.code = error.code === "23505" ? "ER_DUP_ENTRY" : error.code === "23503" ? "ER_NO_REFERENCED_ROW_2" : (error.code ?? "");
  return out;
}

async function rpc(stmts: Stmt[], commit: boolean): Promise<{ rows?: Array<Record<string, unknown>>; id?: string | null; n?: number } | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.rpc("crm_exec", { stmts: stmts as never, do_commit: commit });
  if (error) throw mapError(error);
  return data as never;
}

function shapeRows(rows: Array<Record<string, unknown>> | undefined): Array<Record<string, unknown>> {
  const list = rows ?? [];
  for (const row of list) {
    for (const key of Object.keys(row)) {
      const value = row[key];
      if (typeof value === "string" && value.length >= 19 && value.length <= 26 && TIMESTAMP_RE.test(value)) {
        row[key] = value.slice(0, 19).replace("T", " ");
      }
    }
  }
  return list;
}

function shapeResult(stmt: Stmt, data: Awaited<ReturnType<typeof rpc>>): [unknown, unknown] {
  if (stmt.k === "q") return [shapeRows(data?.rows), []];
  const insertId = stmt.k === "i" && data?.id != null && /^\d+$/.test(String(data.id)) ? Number(data.id) : 0;
  return [{ insertId, affectedRows: Number(data?.n ?? 0) }, undefined];
}

// Une valeur non numérique comparée à un identifiant ne correspond à aucune ligne (comportement d'origine).
function emptyResult(stmt: Stmt): [unknown, unknown] {
  return stmt.k === "q" ? [[], []] : [{ insertId: 0, affectedRows: 0 }, undefined];
}

async function run(stmts: Stmt[], last: Stmt, commit: boolean): Promise<[unknown, unknown]> {
  try {
    return shapeResult(last, await rpc(stmts, commit));
  } catch (error) {
    if ((error as DbError).pgCode === "22P02" && last.k !== "i") return emptyResult(last);
    throw error;
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

class Connection {
  private writes: Stmt[] = [];
  private holder: string | null = null;
  private active = false;

  async beginTransaction(): Promise<void> {
    const holder = crypto.randomUUID();
    const acquire: Stmt = {
      k: "x",
      sql: `UPDATE crm_tx_lock SET holder='${holder}',expires_at=now()+interval '30 seconds' WHERE id=1 AND (holder IS NULL OR expires_at<now())`,
    };
    for (let attempt = 0; attempt < 60; attempt += 1) {
      const data = await rpc([acquire], true);
      if (Number(data?.n ?? 0) === 1) {
        this.holder = holder;
        this.active = true;
        this.writes = [];
        return;
      }
      await sleep(200);
    }
    throw new Error("transaction_lock_timeout");
  }

  private releaseStmt(): Stmt {
    return { k: "x", sql: `UPDATE crm_tx_lock SET holder=NULL,expires_at=NULL WHERE id=1 AND holder='${this.holder}'` };
  }

  async query(sql: string, params: Param[] = []): Promise<[unknown, unknown]> {
    const stmt = translate(sql, params);
    if (!this.active) return run([stmt], stmt, true);
    if (stmt.k === "q") return this.writes.length ? run([...this.writes, stmt], stmt, false) : run([stmt], stmt, true);
    // Écriture : exécutée à blanc après les écritures précédentes (puis annulée), et mémorisée pour le lot final.
    const result = await run([...this.writes, stmt], stmt, false);
    const info = result[0] as { insertId: number; affectedRows: number };
    if (stmt.k === "i") {
      if (info.insertId > 0 && info.affectedRows > 0) this.writes.push({ k: "x", sql: translate(sql, params, info.insertId).sql });
      else if (info.affectedRows > 0) this.writes.push({ k: "x", sql: stmt.sql });
    } else {
      this.writes.push(stmt);
    }
    return result;
  }

  async commit(): Promise<void> {
    if (!this.active) return;
    const batch = [...this.writes, this.releaseStmt()];
    this.active = false;
    this.writes = [];
    try {
      await rpc(batch, true);
      this.holder = null;
    } catch (error) {
      await this.unlock();
      throw error;
    }
  }

  private async unlock(): Promise<void> {
    if (!this.holder) return;
    const stmt = this.releaseStmt();
    this.holder = null;
    try {
      await rpc([stmt], true);
    } catch {
      /* le verrou expire seul */
    }
  }

  async rollback(): Promise<void> {
    this.active = false;
    this.writes = [];
    await this.unlock();
  }

  release(): void {
    if (this.holder) {
      this.active = false;
      this.writes = [];
      void this.unlock();
    }
  }
}

export const pool = {
  async query(sql: string, params: Param[] = []): Promise<[unknown, unknown]> {
    const stmt = translate(sql, params);
    return run([stmt], stmt, true);
  },
  async getConnection(): Promise<Connection> {
    return new Connection();
  },
};

export type Pool = typeof pool;
