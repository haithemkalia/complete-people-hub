// @ts-nocheck
// Serveur CRM porté depuis l'application d'origine (server.js) : mêmes routes, mêmes réponses, mêmes règles d'accès.
import crypto from "node:crypto";
import business from "./business.server";
import PERMS from "./permissions";
import { pool } from "./db.server";
import { CrmApp } from "./http.server";
import { LOGIN_PAGE_HTML } from "./login-page.server";

const PRIVATE_BUCKET = "crm-private";

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  return new Promise((resolve, reject) => crypto.scrypt(String(password), salt, 64, { N: 16384, r: 8, p: 1 }, (e, key) => (e ? reject(e) : resolve(`${salt}:${key.toString("hex")}`))));
}
async function verifyPassword(password, stored) {
  if (!stored || !stored.includes(":")) return false;
  const [salt, expected] = stored.split(":");
  const actual = await hashPassword(password, salt);
  const a = Buffer.from(actual.split(":")[1], "hex"), b = Buffer.from(expected, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function normalizeLogin(v) { return String(v || "").trim().toLowerCase(); }
function safeUser(row) { return { id: row.id, login: row.login, displayName: row.display_name, role: row.role, employeeName: row.employee_name, color: row.color || "#1a2fa0", sex: row.sex || "", mustSetPassword: !row.password_hash, legacyRole: row.legacy_role || row.role, permissions: PERMS.resolve(row), contractEnd: row.contract_end || "" }; }

async function findUser(login) { const [rows] = await pool.query("SELECT * FROM relooking_auth_users WHERE login=? AND active=1", [normalizeLogin(login)]); return rows[0] || null; }
async function listUsers() { const [rows] = await pool.query("SELECT * FROM relooking_auth_users WHERE active=1 ORDER BY role DESC,display_name"); return rows; }
async function setUserPassword(id, password) { const h = await hashPassword(password); const [r] = await pool.query("UPDATE relooking_auth_users SET password_hash=? WHERE id=? AND active=1", [h, id]); return r.affectedRows > 0; }
function contractDate(v) { const s = String(v || "").trim(); if (!s) return null; const m = s.match(/^(\d{2})[\/-](\d{2})[\/-](\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}` : s; }
async function createUser(data) {
  const login = normalizeLogin(data.login), name = String(data.name || "").trim(), password = String(data.password || "");
  if (!name || !login || password.length < 8) return { error: "invalid_user_fields" };
  const id = `employee-${crypto.randomBytes(8).toString("hex")}`, legacyRole = String(data.role || "Employé").trim(), role = /^(?:admin|administrateur)$/i.test(String(data.role || "").trim()) ? "admin" : "employee", hash = await hashPassword(password);
  const p = { can_schedule: data.planning ? 1 : 0, can_bill: data.billing ? 1 : 0, can_chart: data.charts ? 1 : 0, can_online_sale: data.online ? 1 : 0, contract_end: contractDate(data.end), color: String(data.color || "#1a2fa0").slice(0, 30), sex: ["Homme", "Femme"].includes(data.sex) ? data.sex : "" };
  { const extra = PERMS.fromInput(data); if (extra) Object.assign(p, extra); }
  try { await pool.query("INSERT INTO relooking_auth_users(id,login,display_name,employee_name,role,legacy_role,can_schedule,can_bill,can_chart,can_online_sale,contract_end,color,sex,password_hash,perms_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", [id, login, name, name, role, legacyRole, p.can_schedule, p.can_bill, p.can_chart, p.can_online_sale, p.contract_end, p.color, p.sex, hash, p.perms_json || null]); return { user: (await pool.query("SELECT * FROM relooking_auth_users WHERE id=?", [id]))[0][0] }; } catch (e) { if (e.code === "ER_DUP_ENTRY") return { error: "login_exists" }; throw e; }
}
async function updateUser(id, data) { const name = String(data.name || "").trim(), login = normalizeLogin(data.login), legacyRole = String(data.role || "Employé").trim(), role = /^(?:admin|administrateur)$/i.test(String(data.role || "").trim()) ? "admin" : "employee", p = { can_schedule: data.planning ? 1 : 0, can_bill: data.billing ? 1 : 0, can_chart: data.charts ? 1 : 0, can_online_sale: data.online ? 1 : 0, contract_end: contractDate(data.end), color: String(data.color || "#1a2fa0").slice(0, 30), sex: ["Homme", "Femme"].includes(data.sex) ? data.sex : "" }; { const extra = PERMS.fromInput(data); if (extra) Object.assign(p, extra); } if (!name || !login) return false; try { const [r] = await pool.query("UPDATE relooking_auth_users SET login=?,display_name=?,employee_name=?,role=?,legacy_role=?,can_schedule=?,can_bill=?,can_chart=?,can_online_sale=?,contract_end=?,color=?,sex=?,perms_json=COALESCE(?,perms_json) WHERE id=? AND active=1", [login, name, name, role, legacyRole, p.can_schedule, p.can_bill, p.can_chart, p.can_online_sale, p.contract_end, p.color, p.sex, p.perms_json || null, id]); return r.affectedRows > 0; } catch (e) { if (e.code === "ER_DUP_ENTRY") return false; throw e; } }
async function deleteUser(id) { const [r] = await pool.query("UPDATE relooking_auth_users SET active=0 WHERE id=? AND id<>'admin-fat'", [id]); return r.affectedRows > 0; }

function sessionSecret() { const s = process.env["RELOOKING_SESSION_SECRET"]; if (!s) throw new Error("Session secret is not configured"); return s; }
function sessionToken(user) { const session = { ...user, exp: Date.now() + 8 * 60 * 60 * 1000 }; const payload = Buffer.from(JSON.stringify(session)).toString("base64url"); const sig = crypto.createHmac("sha256", sessionSecret()).update(payload).digest("base64url"); return `${payload}.${sig}`; }
function requestToken(req) { return req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1] || req.headers.cookie?.match(/(?:^|; )relooking_session=([^;]+)/)?.[1] || req.query?.session_token; }
function sessionUser(req) { const token = requestToken(req); if (!token) return null; const [payload, sig] = String(token).split("."); if (!payload || !sig) return null; const expected = crypto.createHmac("sha256", sessionSecret()).update(payload).digest("base64url"); if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null; try { const user = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")); if (!user?.id || !user?.role || (user.exp && user.exp < Date.now())) return null; return user; } catch { return null; } }
function localHost(req) { const host = String(req.headers.host || "").toLowerCase(); return host.startsWith("localhost") || host.startsWith("127.0.0.1"); }
function setSessionCookie(res, sid, maxAge = 28800) { const crossSite = !localHost(res.req); res.setHeader("Set-Cookie", `relooking_session=${sid}; Path=/; HttpOnly; SameSite=${crossSite ? "None" : "Lax"}${crossSite ? "; Secure" : ""}; Max-Age=${maxAge}`); }
async function activeSessionUser(req) { const tokenUser = sessionUser(req); if (!tokenUser) return null; const row = await findUser(tokenUser.login); return row && row.id === tokenUser.id ? safeUser(row) : null; }
function requireAuth(req, res, next) { let tokenUser = null; try { tokenUser = sessionUser(req); } catch { return res.status(503).json({ error: "auth_unavailable" }); } if (!tokenUser) return res.status(401).json({ error: "authentication_required" }); Promise.resolve(findUser(tokenUser.login)).then(row => { if (!row || row.id !== tokenUser.id) return res.status(401).json({ error: "authentication_required" }); req.user = safeUser(row); next(); }).catch(() => res.status(503).json({ error: "auth_unavailable" })); }
function requireAdmin(req, res, next) { requireAuth(req, res, () => req.user.role === "admin" ? next() : res.status(403).json({ error: "admin_required" })); }

async function readState() { const [rows] = await pool.query("SELECT state_key,state_json FROM relooking_state"); const result = {}; for (const row of rows) { if (row.state_key === "relooking_session_token") continue; try { result[row.state_key] = JSON.parse(row.state_json); } catch { result[row.state_key] = null; } } return result; }
async function writeState(key, value) { const s = JSON.stringify(value ?? null); await pool.query("INSERT INTO relooking_state(state_key,state_json) VALUES(?,?) ON DUPLICATE KEY UPDATE state_json=VALUES(state_json),updated_at=CURRENT_TIMESTAMP", [key, s]); }
async function deleteState(key) { await pool.query("DELETE FROM relooking_state WHERE state_key=?", [key]); }
function validKey(key) { return typeof key === "string" && key !== "relooking_session_token" && /^relooking_[A-Za-z0-9_.:-]{1,110}$/.test(key); }

// Fichiers protégés (écrans de l'application et base officielle) : rangés dans le stockage privé, servis uniquement après connexion.
async function privateFile(name) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.storage.from(PRIVATE_BUCKET).download(name);
  if (error || !data) throw new Error(`private_file_unavailable:${name}`);
  return data;
}
const officialSource = { async loadFacts() { return JSON.parse(await (await privateFile("invoice-facts.json")).text()); } };

function buildApp() {
  const app = new CrmApp();
  app.get("/api/health", async (_req, res) => { try { await pool.query("SELECT 1"); res.json({ ok: true, ready: true, persistence: "managed-mysql" }); } catch { res.status(503).json({ ok: false, ready: false, error: "database_unavailable" }); } });
  app.post("/api/auth/login", async (req, res) => {
    try {
      const u = await findUser(req.body?.login);
      let ok = Boolean(u && u.password_hash && (await verifyPassword(req.body?.password, u.password_hash)));
      // Premier accès de l'administrateur : le mot de passe initial vient du secret RELOOKING_ADMIN_PASSWORD, puis son hachage est enregistré.
      if (!ok && u && u.id === "admin-fat" && !u.password_hash) {
        const initial = process.env["RELOOKING_ADMIN_PASSWORD"] || "", given = String(req.body?.password || "");
        const a = crypto.createHash("sha256").update(initial).digest(), b = crypto.createHash("sha256").update(given).digest();
        if (initial.length >= 8 && crypto.timingSafeEqual(a, b)) { await setUserPassword(u.id, given); ok = true; }
      }
      if (!ok) return res.status(401).json({ error: "invalid_credentials" });
      const user = safeUser({ ...u, password_hash: u.password_hash || "set" }); const token = sessionToken(user); setSessionCookie(res, token); res.json({ user, token });
    } catch { res.status(503).json({ error: "auth_unavailable" }); }
  });
  app.get("/api/auth/session", async (req, res) => { try { const u = await activeSessionUser(req); const sid = requestToken(req); if (u && sid) setSessionCookie(res, sid); res.json({ authenticated: Boolean(u), user: u || null }); } catch { res.status(503).json({ authenticated: false, error: "auth_unavailable" }); } });
  app.post("/api/auth/logout", (req, res) => { setSessionCookie(res, "", 0); res.json({ ok: true }); });
  app.get("/api/auth/users", requireAdmin, async (_req, res) => res.json((await listUsers()).map(safeUser)));
  app.post("/api/auth/users", requireAdmin, async (req, res) => { try { const r = await createUser(req.body || {}); if (r.error) return res.status(r.error === "login_exists" ? 409 : 400).json({ error: r.error }); res.status(201).json(safeUser(r.user)); } catch { res.status(503).json({ error: "user_create_failed" }); } });
  app.put("/api/auth/users/:id", requireAdmin, async (req, res) => { try { if (!(await updateUser(req.params.id, req.body || {}))) return res.status(404).json({ error: "user_not_found_or_login_exists" }); const u = (await listUsers()).find(x => x.id === req.params.id); res.json(safeUser(u)); } catch { res.status(503).json({ error: "user_update_failed" }); } });
  app.delete("/api/auth/users/:id", requireAdmin, async (req, res) => { try { if (!(await deleteUser(req.params.id))) return res.status(404).json({ error: "user_not_found" }); res.json({ ok: true }); } catch { res.status(503).json({ error: "user_delete_failed" }); } });
  app.put("/api/auth/users/:id/password", requireAdmin, async (req, res) => { const p = String(req.body?.password || ""); if (p.length < 8) return res.status(400).json({ error: "password_too_short" }); if (!(await setUserPassword(req.params.id, p))) return res.status(404).json({ error: "user_not_found" }); res.json({ ok: true }); });

  // Références partagées : les formulaires clients lisent les mêmes sources que les pages de gestion.
  app.get("/api/business/employees", requireAuth, async (_req, res) => { try { const items = (await listUsers()).map(u => ({ id: u.id, name: u.employee_name || u.display_name, displayName: u.display_name, role: u.legacy_role || u.role, color: u.color || "#1a2fa0", planning: Boolean(u.can_schedule ?? true) })); res.json({ items }); } catch { res.status(503).json({ error: "employees_unavailable" }); } });
  const PROVENANCE_STATE_KEY = "relooking_provenances_v1";
  async function listProvenances() { const [rows] = await pool.query("SELECT id,name FROM crm_provenances WHERE active=1 ORDER BY name"); return rows; }
  function provenanceName(value) { const name = String(value || "").trim(); return name && name.length <= 120 ? name : ""; }
  app.get("/api/business/provenances", requireAuth, async (_req, res) => { try { res.json({ items: await listProvenances() }); } catch { res.status(503).json({ error: "provenances_unavailable" }); } });
  app.post("/api/business/provenances", requireAdmin, async (req, res) => {
    const name = provenanceName(req.body?.name); if (!name) return res.status(400).json({ error: "provenance_name_required" });
    try { const [r] = await pool.query("INSERT INTO crm_provenances(name) VALUES(?)", [name]); const [rows] = await pool.query("SELECT id,name FROM crm_provenances WHERE id=?", [r.insertId]); return res.status(201).json(rows[0]); } catch (e) { return res.status(e.code === "ER_DUP_ENTRY" ? 409 : 503).json({ error: e.code === "ER_DUP_ENTRY" ? "provenance_exists" : "provenance_create_failed" }); }
  });
  app.put("/api/business/provenances/:id", requireAdmin, async (req, res) => {
    const name = provenanceName(req.body?.name); if (!name) return res.status(400).json({ error: "provenance_name_required" });
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [current] = await conn.query("SELECT id,name FROM crm_provenances WHERE id=? AND active=1 FOR UPDATE", [req.params.id]);
      if (!current[0]) { await conn.rollback(); return res.status(404).json({ error: "provenance_not_found" }); }
      const oldName = String(current[0].name || "");
      if (oldName !== name) {
        await conn.query("UPDATE crm_provenances SET name=? WHERE id=? AND active=1", [name, req.params.id]);
        await conn.query("UPDATE crm_clients SET origin=? WHERE origin=?", [name, oldName]);
        const [followups] = await conn.query("SELECT row_key,payload_json FROM crm_client_followups");
        for (const row of followups) {
          let payload; try { payload = typeof row.payload_json === "string" ? JSON.parse(row.payload_json) : row.payload_json; } catch { continue; }
          if (!payload || typeof payload !== "object" || Array.isArray(payload)) continue;
          let changed = false;
          for (const key of ["origin", "provenance", "prov"]) if (payload[key] === oldName) { payload[key] = name; changed = true; }
          if (changed) await conn.query("UPDATE crm_client_followups SET payload_json=? WHERE row_key=?", [JSON.stringify(payload), row.row_key]);
        }
      }
      await conn.commit();
      const [rows] = await pool.query("SELECT id,name FROM crm_provenances WHERE id=? AND active=1", [req.params.id]);
      return res.json({ ...rows[0], previous_name: oldName });
    } catch (e) { try { await conn.rollback(); } catch {} return res.status(e.code === "ER_DUP_ENTRY" ? 409 : 503).json({ error: e.code === "ER_DUP_ENTRY" ? "provenance_exists" : "provenance_update_failed" }); }
    finally { conn.release(); }
  });
  app.delete("/api/business/provenances/:id", requireAdmin, async (req, res) => {
    try { const [r] = await pool.query("UPDATE crm_provenances SET active=0 WHERE id=? AND active=1", [req.params.id]); if (!r.affectedRows) return res.status(404).json({ error: "provenance_not_found" }); return res.json({ ok: true }); } catch { return res.status(503).json({ error: "provenance_delete_failed" }); }
  });
  const SERVER_FIRST_STATE_KEYS = new Set(["relooking_depenses_v1", "relooking_pm_v1", "relooking_rdv_v1", "relooking_newclients_v1", "relooking_business_links_v1", PROVENANCE_STATE_KEY]);
  function statePermission(key) { if (key === "relooking_factures_v1") return "billing"; return null; }
  function canUseState(u, key) { if (u.role === "admin") return true; const permission = statePermission(key); return Boolean(permission && u.permissions?.[permission]); }
  app.get("/api/state", requireAuth, async (req, res) => { try { const all = await readState(); for (const key of SERVER_FIRST_STATE_KEYS) delete all[key]; if (req.user.role === "admin") return res.json(all); const allowed = {}; for (const [key, value] of Object.entries(all)) if (canUseState(req.user, key)) allowed[key] = value; res.json(allowed); } catch { res.status(503).json({ error: "state_unavailable" }); } });
  app.put("/api/state/:key", requireAuth, async (req, res) => { if (SERVER_FIRST_STATE_KEYS.has(req.params.key)) return res.status(410).json({ error: "use_dedicated_business_api" }); if (!validKey(req.params.key)) return res.status(400).json({ error: "invalid_state_key" }); if (!canUseState(req.user, req.params.key)) return res.status(403).json({ error: "permission_denied" }); try { await writeState(req.params.key, Object.prototype.hasOwnProperty.call(req.body || {}, "value") ? req.body.value : req.body); res.status(204).end(); } catch { res.status(503).json({ error: "state_write_failed" }); } });
  app.delete("/api/state/:key", requireAuth, async (req, res) => { if (SERVER_FIRST_STATE_KEYS.has(req.params.key)) return res.status(410).json({ error: "use_dedicated_business_api" }); if (!validKey(req.params.key)) return res.status(400).json({ error: "invalid_state_key" }); if (!canUseState(req.user, req.params.key)) return res.status(403).json({ error: "permission_denied" }); try { await deleteState(req.params.key); res.status(204).end(); } catch { res.status(503).json({ error: "state_delete_failed" }); } });
  business.registerBusinessRoutes(app, { getPool: () => pool, requireAuth, requireAdmin, officialFile: officialSource });
  return app;
}

let appInstance = null;
function getApp() { if (!appInstance) appInstance = buildApp(); return appInstance; }

function requestShape(request) { const headers = {}; request.headers.forEach((value, key) => { headers[key.toLowerCase()] = value; }); const url = new URL(request.url); return { headers, query: Object.fromEntries(url.searchParams) }; }
async function requestUser(request) { try { return await activeSessionUser(requestShape(request)); } catch { return null; } }

const HTML_HEADERS = { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" };
function loginPage() { return new Response(LOGIN_PAGE_HTML, { headers: HTML_HEADERS }); }
async function privatePage(name) { const file = await privateFile(name); return new Response(file.stream(), { headers: HTML_HEADERS }); }
function redirectHome() { return new Response(null, { status: 302, headers: { Location: "/", "Cache-Control": "no-store" } }); }

// /api/* : routes du CRM ; toute route inconnue répond en JSON (jamais avec la page de l'application).
export async function handleApi(request) {
  const url = new URL(request.url);
  if (url.pathname === "/api/official") {
    const shape = requestShape(request);
    let user = null; try { user = await activeSessionUser(shape); } catch { return Response.json({ error: "auth_unavailable" }, { status: 503 }); }
    if (!user) return Response.json({ error: "authentication_required" }, { status: 401 });
    try { const file = await privateFile("official-db.json"); return new Response(file.stream(), { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store" } }); } catch { return Response.json({ error: "official_dataset_unavailable" }, { status: 503 }); }
  }
  const response = await getApp().handle(request);
  return response ?? Response.json({ error: "not_found", path: url.pathname }, { status: 404, headers: { "Cache-Control": "no-store" } });
}
// "/" et chemins sans extension : application si la session est valide, sinon page de connexion.
export async function handleAppShell(request) { const user = await requestUser(request); return user ? privatePage("app.html") : loginPage(); }
export async function handleAppHtml(request) { const user = await requestUser(request); return user ? privatePage("app.html") : redirectHome(); }
// Sans session par cookie, la page de connexion reçoit « next=tresorerie » pour rouvrir la trésorerie avec le jeton de session.
export async function handleTresorerie(request) { const user = await requestUser(request); return user ? privatePage("tresorerie.html") : new Response(null, { status: 302, headers: { Location: "/?next=tresorerie", "Cache-Control": "no-store" } }); }
export async function handleFallback(request) {
  const path = new URL(request.url).pathname;
  if (/\.[A-Za-z0-9]+$/.test(path)) return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  return handleAppShell(request);
}
