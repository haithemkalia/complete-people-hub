// @ts-nocheck
// Tests d'origine de l'application (Relooking CRM), repris tels quels.
import assert from "node:assert";
import { test } from "vitest";
import mod_permissions from "@/lib/crm/permissions";
import mod_business from "@/lib/crm/business.server";

test("permissions (règles d'origine)", async () => {
  // Vérifie que chaque route métier refuse un employé qui n'a pas l'autorisation correspondante.

  const PERMS = mod_permissions;
  const business = mod_business;

  const routes = [];
  const app = {};
  ['get', 'post', 'put', 'delete'].forEach(m => { app[m] = (path, ...handlers) => routes.push({ method: m.toUpperCase(), path, handlers }); });
  app.use = () => {};

  let user = null;
  const requireAuth = (req, _res, next) => { req.user = user; next(); };
  const requireAdmin = (req, res, next) => (user.role === 'admin' ? (req.user = user, next()) : res.status(403).json({ error: 'admin_required' }));
  const queries = [];
  const pool = { query: async (sql, params) => { queries.push({ sql, params }); return [[{ employee_name: 'AUTRE Employé' }]]; } };
  business.registerBusinessRoutes(app, { getPool: () => pool, requireAuth, requireAdmin, officialFile: '' });

  function makeUser(row) {
    return { id: 'u', login: 'u', role: row.role || 'employee', employeeName: 'MOI Employé', permissions: PERMS.resolve(row) };
  }
  // Exécute la chaîne de middlewares jusqu'au premier qui répond (403) ou jusqu'au dernier (handler métier non exécuté).
  async function probe(method, path, row, body = {}, params = {}) {
    user = makeUser(row);
    const r = routes.find(x => x.method === method && x.path === path);
    assert(r, `route absente ${method} ${path}`);
    let status = null, reached = false;
    const res = { status(c) { status = c; return this; }, json() { return this; } };
    const req = { user: null, body, params, query: {}, method };
    const chain = r.handlers.slice(0, -1); // tous sauf le handler final
    for (const mw of chain) {
      let called = false;
      await new Promise(resolve => {
        const done = () => { called = true; resolve(); };
        const out = mw(req, res, done);
        Promise.resolve(out).then(() => { if (!called) resolve(); });
        setTimeout(resolve, 20);
      });
      if (!called) break;
    }
    reached = status === null;
    return { status, reached };
  }

  await (async () => {
    const none = { can_schedule: 0, can_bill: 0, perms_json: JSON.stringify({ clients_view: false, clients_edit: false }) };
    const reception = { can_schedule: 1, can_bill: 1 };

    // Employé sans aucune autorisation
    for (const [m, p] of [['GET', '/api/business/clients'], ['POST', '/api/business/clients'], ['GET', '/api/business/appointments'], ['POST', '/api/business/appointments'], ['GET', '/api/business/invoices'], ['POST', '/api/business/invoices'], ['GET', '/api/business/expenses'], ['GET', '/api/business/stats/turnover']]) {
      const r = await probe(m, p, none);
      assert.strictEqual(r.status, 403, `${m} ${p} doit être refusé (obtenu ${r.status})`);
    }

    // Facturation seule : pas de caisse/dépenses ne doit pas être le cas par défaut (hérite de billing) → accepté ; mais on peut le couper
    assert.strictEqual((await probe('GET', '/api/business/expenses', reception)).reached, true);
    const noCash = { ...reception, perms_json: JSON.stringify({ cash: false }) };
    assert.strictEqual((await probe('GET', '/api/business/expenses', noCash)).status, 403, 'dépenses refusées sans autorisation caisse');

    // Modifier une facture : refusé sans invoices_edit, accepté avec
    const noEdit = { ...reception, perms_json: JSON.stringify({ invoices_edit: false }) };
    assert.strictEqual((await probe('PUT', '/api/business/invoices/by-number/:number', noEdit)).status, 403);
    assert.strictEqual((await probe('PUT', '/api/business/invoices/by-number/:number', reception)).reached, true);

    // Annulation de RDV : refusée sans planning_cancel
    const noCancel = { can_schedule: 1, perms_json: JSON.stringify({ planning_cancel: false }) };
    assert.strictEqual((await probe('DELETE', '/api/business/appointments/:id', noCancel, {}, { id: 1 })).status, 403);

    // Agenda des autres : sans planning_all, créer/modifier/annuler le RDV d'un autre est refusé
    const own = { can_schedule: 1, perms_json: JSON.stringify({ planning_all: false }) };
    assert.strictEqual((await probe('POST', '/api/business/appointments', own, { employeeName: 'AUTRE Employé', startsAt: 'x', endsAt: 'y' })).status, 403);
    assert.strictEqual((await probe('POST', '/api/business/appointments', own, { employeeName: 'MOI Employé', startsAt: 'x', endsAt: 'y' })).reached, true);
    assert.strictEqual((await probe('PUT', '/api/business/appointments/:id', own, { employeeName: 'MOI Employé' }, { id: 5 })).status, 403, 'RDV existant appartenant à un autre employé');
    assert.strictEqual((await probe('DELETE', '/api/business/appointments/:id', { ...own }, {}, { id: 5 })).status, 403);
    const all = { can_schedule: 1, perms_json: JSON.stringify({ planning_all: true }) };
    assert.strictEqual((await probe('POST', '/api/business/appointments', all, { employeeName: 'AUTRE Employé', startsAt: 'x', endsAt: 'y' })).reached, true);

    // Administrateur : tout passe
    assert.strictEqual((await probe('GET', '/api/business/expenses', { role: 'admin' })).reached, true);

    // Catalogue : dépendances
    const p = PERMS.resolve({ can_schedule: 1, can_bill: 0, perms_json: JSON.stringify({ invoices_list: true, cash: true }) });
    assert.strictEqual(p.invoices_list, false); assert.strictEqual(p.cash, false);
  })();

});
