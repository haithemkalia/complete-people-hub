// @ts-nocheck
// Porté tel quel depuis l'application d'origine (Relooking CRM). Ne pas reformater : la logique métier doit rester identique.
import invoiceRules from './invoice-rules';
import cash from './cash.server';
import cashRules from './cash-rules';
import clientBalance from './client-balance';

const DEFAULT_PROVENANCES = ['connaissance','Convention BH bank','convention MAE','convention OACA','Facebook','Foire','Formulaire Site Internet','Google','Google Ads','Instagram','Média Radio','Parrainage','Passager','Pub presse','Réabonnement','recommandation','rencontre évènement','Télémarketing'];

function clean(value) {
  return String(value == null ? '' : value).trim();
}

function parseMoney(value) {
  const n = Number(String(value == null ? '' : value).replace(/\s/g, '').replace(',', '.').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 1000) / 1000 : 0; // dinar tunisien : 3 décimales (millimes)
}

function parseDate(value) {
  const s = clean(value);
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

function dateTime(date, time = '09:00:00') {
  const d = parseDate(date) || new Date().toISOString().slice(0, 10);
  const t = /^(\d{1,2}):(\d{2})/.test(clean(time)) ? clean(time).slice(0, 5) + ':00' : '09:00:00';
  return `${d} ${t}`;
}

function splitName(row) {
  return { lastName: clean(row?.[2]), firstName: clean(row?.[3]) };
}

// Garde la colonne employee_id synchronisée avec employee_name après chaque écriture.
async function syncEmployee(pool, table, id) {
  if (!['crm_appointments', 'crm_invoices'].includes(table)) return;
  try { await pool.query(`UPDATE ${table} t SET employee_id=(SELECT u.id FROM relooking_auth_users u WHERE LOWER(TRIM(u.employee_name))=LOWER(TRIM(t.employee_name)) LIMIT 1) WHERE t.id=?`, [id]); } catch {}
}

function requirePool(getPool, res) {
  const pool = getPool();
  if (!pool) { res.status(503).json({ error: 'managed_database_required' }); return null; }
  return pool;
}

function registerBusinessRoutes(app, { getPool, requireAuth, requireAdmin, officialFile }) {
  const auth = requireAuth;
  const admin = requireAdmin;
  const permission = name => (req, res, next) => auth(req, res, () => {
    if (req.user?.role === 'admin' || req.user?.permissions?.[name]) return next();
    return res.status(403).json({ error: 'permission_denied', permission: name });
  });
  const billing = permission('billing');
  const planning = permission('planning');
  const charts = permission('charts');
  // Autorisations détaillées : chaque employé n'accède qu'à ce qui lui est explicitement accordé.
  const anyOf = (...names) => (req, res, next) => auth(req, res, () => {
    if (req.user?.role === 'admin' || names.some(n => req.user?.permissions?.[n])) return next();
    return res.status(403).json({ error: 'permission_denied', permission: names.join('|') });
  });
  const clientsRead = anyOf('clients_view', 'billing', 'planning');
  const clientsEdit = permission('clients_edit');
  const planningCancel = permission('planning_cancel');
  const invoicesEdit = permission('invoices_edit');
  const invoicesRead = anyOf('billing', 'invoices_list');
  const cashAccess = permission('cash');
  const sameEmployee = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  const ownOnly = req => req.user?.role !== 'admin' && !req.user?.permissions?.planning_all;
  // Sans « agendas de tous les employés » : seulement ses propres rendez-vous (création, modification, annulation).
  const apptScope = async (req, res, next) => {
    if (!ownOnly(req)) return next();
    const me = req.user?.employeeName;
    if ((req.method === 'POST' || req.method === 'PUT') && !sameEmployee((req.body || {}).employeeName, me)) return res.status(403).json({ error: 'permission_denied', permission: 'planning_all' });
    if ((req.method === 'PUT' || req.method === 'DELETE') && req.params.id) {
      const pool = getPool();
      if (!pool) return next();
      try {
        const [rows] = await pool.query('SELECT employee_name FROM crm_appointments WHERE id=?', [req.params.id]);
        if (rows[0] && !sameEmployee(rows[0].employee_name, me)) return res.status(403).json({ error: 'permission_denied', permission: 'planning_all' });
      } catch { return res.status(503).json({ error: 'appointments_unavailable' }); }
    }
    next();
  };

  app.get('/api/business/clients', clientsRead, async (req, res) => {
    const pool = requirePool(getPool, res); if (!pool) return;
    try {
      const q = `%${clean(req.query.q)}%`; const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50)); const offset = Math.max(0, Number(req.query.offset) || 0);
      const [rows] = await pool.query(`SELECT id,source_ref,kind,civility,last_name,first_name,email,phone,origin,address,postal_code,city,country,notes,birth_date,reliability,vaccination,active,created_at,updated_at FROM crm_clients WHERE active=1 AND (?='' OR last_name LIKE ? OR first_name LIKE ? OR phone LIKE ? OR email LIKE ?) ORDER BY last_name,first_name LIMIT ? OFFSET ?`, [clean(req.query.q), q, q, q, q, limit, offset]);
      res.json({ items: rows, limit, offset });
    } catch { res.status(503).json({ error: 'clients_unavailable' }); }
  });

  app.post('/api/business/clients', clientsEdit, async (req, res) => {
    const pool = requirePool(getPool, res); if (!pool) return;
    const b = req.body || {}; if (!clean(b.lastName) || !clean(b.firstName)) return res.status(400).json({ error: 'name_required' });
    try { const [r] = await pool.query(`INSERT INTO crm_clients(kind,civility,last_name,first_name,email,phone,origin,address,postal_code,city,country,notes,birth_date,reliability,vaccination) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [clean(b.kind) || 'Client', clean(b.civility), clean(b.lastName), clean(b.firstName), clean(b.email) || null, clean(b.phone) || null, clean(b.origin) || null, clean(b.address) || null, clean(b.postalCode) || null, clean(b.city) || null, clean(b.country) || null, clean(b.notes) || null, parseDate(b.birthDate), clean(b.reliability) || null, clean(b.vaccination) || null]); const [rows] = await pool.query('SELECT * FROM crm_clients WHERE id=?', [r.insertId]); res.status(201).json(rows[0]); } catch (e) { res.status(e.code === 'ER_DUP_ENTRY' ? 409 : 503).json({ error: 'client_create_failed' }); }
  });

  app.get('/api/business/clients/:id/history', clientsRead, async (req, res) => {
    const pool = requirePool(getPool, res); if (!pool) return;
    const clientId = Number(req.params.id); if (!Number.isInteger(clientId) || clientId <= 0) return res.status(400).json({ error: 'invalid_client_id' });
    try {
      const [clients] = await pool.query('SELECT * FROM crm_clients WHERE id=? AND active=1', [clientId]);
      if (!clients[0]) return res.status(404).json({ error: 'client_not_found' });
      const [appointments] = await pool.query(`SELECT a.id,a.starts_at,a.ends_at,a.status,a.room,a.notes,a.employee_name,a.created_by,a.service_id,s.name service_name,s.duration_minutes,s.sessions FROM crm_appointments a LEFT JOIN crm_services s ON s.id=a.service_id WHERE a.client_id=? ORDER BY a.starts_at DESC`, [clientId]);
      const [invoiceRows] = await pool.query('SELECT * FROM crm_invoices WHERE client_id=? ORDER BY issued_at DESC,id DESC', [clientId]);
      const invoiceIds = invoiceRows.map(row => row.id);
      let items = []; let payments = [];
      if (invoiceIds.length) {
        const marks = invoiceIds.map(() => '?').join(',');
        [items] = await pool.query(`SELECT * FROM crm_invoice_items WHERE invoice_id IN (${marks}) ORDER BY id`, invoiceIds);
        [payments] = await pool.query(`SELECT * FROM crm_payments WHERE invoice_id IN (${marks}) ORDER BY paid_at DESC,id DESC`, invoiceIds);
      }
      const [cashMovements] = await pool.query(`SELECT id,operation_date,kind,amount,voided_at voidedAt FROM crm_cash_movements WHERE client_id=? AND kind IN ('client_payment','client_advance') ORDER BY operation_date,id`, [clientId]);
      const unvaluedAppointments = appointments.filter(item => item.status === 'Présent');
      const balance = clientBalance.computeBalance({ movements: cashMovements, invoices: invoiceRows, unvaluedAppointments });
      const [unassigned] = await pool.query(`SELECT counterparty,kind,ROUND(SUM(amount),3) amount,COUNT(*) movements FROM crm_cash_movements WHERE client_id IS NULL AND voided_at IS NULL AND kind IN ('client_payment','client_advance') AND amount>0 AND counterparty IS NOT NULL AND TRIM(counterparty)<>'' GROUP BY counterparty,kind ORDER BY MAX(operation_date) DESC LIMIT 1000`);
      const [activeClients] = await pool.query('SELECT id,last_name,first_name,phone FROM crm_clients WHERE active=1 AND id<>?', [clientId]);
      const clientSuggestions = clientBalance.suggestClients(`${clients[0].last_name} ${clients[0].first_name}`, activeClients).slice(0, 8);
      const matchSuggestions = unassigned.map(row => {
        const candidates = clientBalance.suggestClients(row.counterparty, [clients[0]]);
        const candidate = candidates.find(item => Number(item.id) === clientId);
        return candidate ? { label: row.counterparty, kind: row.kind, amount: Number(row.amount), movements: Number(row.movements), candidate } : null;
      }).filter(Boolean).sort((a, b) => b.candidate.score - a.candidate.score);
      const invoices = invoiceRows.map(invoice => ({ ...invoice, items: items.filter(item => item.invoice_id === invoice.id), payments: payments.filter(payment => payment.invoice_id === invoice.id) }));
      res.json({ client: clients[0], appointments, invoices, balance, balancePolicy: 'receipts-minus-issued-invoices; attended-session-pricing-unavailable', clientSuggestions, matchSuggestions, generatedAt: new Date().toISOString() });
    } catch { res.status(503).json({ error: 'client_history_unavailable' }); }
  });

  app.get('/api/business/clients/:id', clientsRead, async (req, res) => { const pool = requirePool(getPool, res); if (!pool) return; try { const [rows] = await pool.query('SELECT * FROM crm_clients WHERE id=? AND active=1', [req.params.id]); if (!rows[0]) return res.status(404).json({ error: 'client_not_found' }); res.json(rows[0]); } catch { res.status(503).json({ error: 'client_unavailable' }); } });
  app.put('/api/business/clients/:id', clientsEdit, async (req, res) => { const pool = requirePool(getPool, res); if (!pool) return; const b = req.body || {}; try { const [r] = await pool.query(`UPDATE crm_clients SET civility=?,last_name=?,first_name=?,email=?,phone=?,origin=?,address=?,postal_code=?,city=?,country=?,notes=?,birth_date=?,reliability=?,vaccination=? WHERE id=? AND active=1`, [clean(b.civility), clean(b.lastName), clean(b.firstName), clean(b.email) || null, clean(b.phone) || null, clean(b.origin) || null, clean(b.address) || null, clean(b.postalCode) || null, clean(b.city) || null, clean(b.country) || null, clean(b.notes) || null, parseDate(b.birthDate), clean(b.reliability) || null, clean(b.vaccination) || null, req.params.id]); if (!r.affectedRows) return res.status(404).json({ error: 'client_not_found' }); const [rows] = await pool.query('SELECT * FROM crm_clients WHERE id=?', [req.params.id]); res.json(rows[0]); } catch { res.status(503).json({ error: 'client_update_failed' }); } });
  app.delete('/api/business/clients/:id', admin, async (req, res) => { const pool = requirePool(getPool, res); if (!pool) return; try { const [r] = await pool.query('UPDATE crm_clients SET active=0 WHERE id=? AND active=1', [req.params.id]); if (!r.affectedRows) return res.status(404).json({ error: 'client_not_found' }); res.json({ ok: true }); } catch { res.status(503).json({ error: 'client_delete_failed' }); } });

  app.get('/api/business/services', auth, async (req, res) => { const pool = requirePool(getPool, res); if (!pool) return; try { const [rows] = await pool.query('SELECT * FROM crm_services WHERE active=1 ORDER BY category,name'); res.json({ items: rows }); } catch { res.status(503).json({ error: 'services_unavailable' }); } });
  app.post('/api/business/services', admin, async (req, res) => { const pool = requirePool(getPool, res); if (!pool) return; const b=req.body||{}; if(!clean(b.name))return res.status(400).json({error:'service_name_required'}); try { const [r]=await pool.query('INSERT INTO crm_services(name,category,duration_minutes,sessions,price_ttc) VALUES(?,?,?,?,?)',[clean(b.name),clean(b.category)||'Autre',Number(b.durationMinutes)||60,Number(b.sessions)||1,parseMoney(b.priceTtc)]); const [rows]=await pool.query('SELECT * FROM crm_services WHERE id=?',[r.insertId]); res.status(201).json(rows[0]); } catch(e){res.status(e.code==='ER_DUP_ENTRY'?409:503).json({error:'service_create_failed'});} });
  app.put('/api/business/services/:id', admin, async (req,res)=>{const pool=requirePool(getPool,res);if(!pool)return;const b=req.body||{};try{const [r]=await pool.query('UPDATE crm_services SET name=?,category=?,duration_minutes=?,sessions=?,price_ttc=?,active=? WHERE id=?',[clean(b.name),clean(b.category)||'Autre',Number(b.durationMinutes)||60,Number(b.sessions)||1,parseMoney(b.priceTtc),b.active===false?0:1,req.params.id]);if(!r.affectedRows)return res.status(404).json({error:'service_not_found'});const [rows]=await pool.query('SELECT * FROM crm_services WHERE id=?',[req.params.id]);res.json(rows[0]);}catch{res.status(503).json({error:'service_update_failed'});}});

  app.get('/api/business/appointments', planning, async (req,res)=>{const pool=requirePool(getPool,res);if(!pool)return;try{const from=parseDate(req.query.from),to=parseDate(req.query.to);const own=ownOnly(req)?(req.user.employeeName||'__aucun__'):null;const [rows]=await pool.query(`SELECT a.*,c.last_name,c.first_name,s.name service_name FROM crm_appointments a LEFT JOIN crm_clients c ON c.id=a.client_id LEFT JOIN crm_services s ON s.id=a.service_id WHERE (? IS NULL OR DATE(a.starts_at)>=?) AND (? IS NULL OR DATE(a.starts_at)<=?) AND (? IS NULL OR a.employee_name=?) ORDER BY a.starts_at,a.id`,[from,from,to,to,own,own]);res.json({items:rows});}catch{res.status(503).json({error:'appointments_unavailable'});}});
  app.post('/api/business/appointments', planning, apptScope, async (req,res)=>{
    const pool=requirePool(getPool,res);if(!pool)return;const b=req.body||{};
    if(!b.startsAt||!b.endsAt)return res.status(400).json({error:'appointment_fields_required'});
    const sourceRef=clean(b.sourceRef).slice(0,80)||null;
    try{
      const [r]=await pool.query(`INSERT INTO crm_appointments(source_ref,client_id,service_id,employee_name,starts_at,ends_at,status,room,notes,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)`,[sourceRef,b.clientId||null,b.serviceId||null,clean(b.employeeName)||null,clean(b.startsAt),clean(b.endsAt),clean(b.status)||'planned',clean(b.room)||null,clean(b.notes)||null,req.user.login]);
      await syncEmployee(pool,'crm_appointments',r.insertId);const [rows]=await pool.query('SELECT * FROM crm_appointments WHERE id=?',[r.insertId]);res.status(201).json(rows[0]);
    }catch(e){
      if(e.code==='ER_DUP_ENTRY'&&sourceRef){
        try{const [rows]=await pool.query('SELECT * FROM crm_appointments WHERE source_ref=?',[sourceRef]);if(rows[0])return res.status(200).json(rows[0]);}catch{}
      }
      res.status(e.code==='ER_DUP_ENTRY'?409:503).json({error:'appointment_create_failed'});
    }
  });
  app.put('/api/business/appointments/:id', planning, apptScope, async (req,res)=>{const pool=requirePool(getPool,res);if(!pool)return;const b=req.body||{};try{const [r]=await pool.query('UPDATE crm_appointments SET client_id=?,service_id=?,employee_name=?,starts_at=?,ends_at=?,status=?,room=?,notes=? WHERE id=?',[b.clientId||null,b.serviceId||null,clean(b.employeeName)||null,clean(b.startsAt),clean(b.endsAt),clean(b.status)||'planned',clean(b.room)||null,clean(b.notes)||null,req.params.id]);if(!r.affectedRows)return res.status(404).json({error:'appointment_not_found'});await syncEmployee(pool,'crm_appointments',req.params.id);const [rows]=await pool.query('SELECT * FROM crm_appointments WHERE id=?',[req.params.id]);res.json(rows[0]);}catch{res.status(503).json({error:'appointment_update_failed'});}});
  app.delete('/api/business/appointments/:id', planningCancel, apptScope, async (req,res)=>{const pool=requirePool(getPool,res);if(!pool)return;try{const [r]=await pool.query("UPDATE crm_appointments SET status='cancelled' WHERE id=?",[req.params.id]);if(!r.affectedRows)return res.status(404).json({error:'appointment_not_found'});res.json({ok:true});}catch{res.status(503).json({error:'appointment_cancel_failed'});}});

  app.get('/api/business/invoices', invoicesRead, async (req,res)=>{const pool=requirePool(getPool,res);if(!pool)return;try{
    if(req.query.full==='1'){
      const [all]=await pool.query(`SELECT i.*,c.last_name,c.first_name,c.phone,c.civility FROM crm_invoices i LEFT JOIN crm_clients c ON c.id=i.client_id ORDER BY i.issued_at DESC,i.id DESC`);
      const [lines]=await pool.query('SELECT invoice_id,label,quantity,unit_price_ttc,discount_ttc FROM crm_invoice_items ORDER BY id');
      const by=new Map();for(const l of lines){if(!by.has(l.invoice_id))by.set(l.invoice_id,[]);by.get(l.invoice_id).push(l);}
      return res.json({items:all.map(i=>({...i,lines:by.get(i.id)||[]}))});
    }const from=parseDate(req.query.from),to=parseDate(req.query.to);const [rows]=await pool.query(`SELECT i.*,c.last_name,c.first_name FROM crm_invoices i LEFT JOIN crm_clients c ON c.id=i.client_id WHERE (? IS NULL OR i.issued_at>=?) AND (? IS NULL OR i.issued_at<=?) ORDER BY i.issued_at DESC,i.id DESC LIMIT 500`,[from,from,to,to]);res.json({items:rows});}catch{res.status(503).json({error:'invoices_unavailable'});}});
  app.post('/api/business/invoices', billing, async (req,res)=>{const pool=requirePool(getPool,res);if(!pool)return;const b=req.body||{},items=Array.isArray(b.items)?b.items:[];if(!b.clientId||!items.length)return res.status(400).json({error:'invoice_fields_required'});const conn=await pool.getConnection();try{await conn.beginTransaction();const [n]=await conn.query("SELECT COALESCE(MAX(CAST(invoice_number AS bigint)),0)+1 next_number FROM crm_invoices WHERE invoice_number COLLATE \"C\" ~ '^[0-9]+$'");const number=clean(b.invoiceNumber)||String(n[0].next_number);let total=0;for(const item of items)total+=Math.max(0,parseMoney(item.unitPriceTtc)*Math.max(0,Number(item.quantity)||1)-parseMoney(item.discountTtc));const ht=Math.round((total/1.19)*1000)/1000;const [r]=await conn.query(`INSERT INTO crm_invoices(invoice_number,client_id,issued_at,employee_name,status,subtotal_ht,tax_amount,total_ttc,paid_ttc,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)`,[number,b.clientId,parseDate(b.issuedAt)||new Date().toISOString().slice(0,10),clean(b.employeeName)||null,'issued',ht,total-ht,total,0,req.user.login]);for(const item of items)await conn.query(`INSERT INTO crm_invoice_items(invoice_id,service_id,label,quantity,unit_price_ttc,discount_ttc,tax_rate) VALUES(?,?,?,?,?,?,?)`,[r.insertId,item.serviceId||null,clean(item.label)||'Prestation',Number(item.quantity)||1,parseMoney(item.unitPriceTtc),parseMoney(item.discountTtc),Number(item.taxRate)||19]);await conn.commit();await syncEmployee(pool,'crm_invoices',r.insertId);const [rows]=await pool.query('SELECT * FROM crm_invoices WHERE id=?',[r.insertId]);res.status(201).json(rows[0]);}catch(e){await conn.rollback();res.status(e.code==='ER_DUP_ENTRY'?409:503).json({error:'invoice_create_failed'});}finally{conn.release();}});
  app.post('/api/business/invoices/:id/payments', billing, async (req,res)=>{const pool=requirePool(getPool,res);if(!pool)return;const amount=parseMoney(req.body?.amountTtc);if(amount<=0)return res.status(400).json({error:'payment_amount_required'});const conn=await pool.getConnection();try{await conn.beginTransaction();const payMethod=clean(req.body?.method)||'Espèce';if(payMethod.toLowerCase()==='avance'){await conn.rollback();return res.status(400).json({error:'use_advance_apply'});}if(!cashRules.normalizeMethod(payMethod)){await conn.rollback();return res.status(400).json({error:'unknown_payment_method'});}const [inv]=await conn.query('SELECT total_ttc,paid_ttc,client_id,invoice_number FROM crm_invoices WHERE id=? FOR UPDATE',[req.params.id]);if(!inv[0]){await conn.rollback();return res.status(404).json({error:'invoice_not_found'});}if(Number(inv[0].paid_ttc)+amount>Number(inv[0].total_ttc)+0.01){await conn.rollback();return res.status(400).json({error:'payment_exceeds_balance'});}const [pr]=await conn.query('INSERT INTO crm_payments(invoice_id,paid_at,amount_ttc,method,reference,note,created_by) VALUES(?,?,?,?,?,?,?)',[req.params.id,clean(req.body.paidAt)||new Date(),amount,payMethod,clean(req.body.reference)||null,clean(req.body.note)||null,req.user.login]);await cash.recordPaymentMovement(conn,{paymentId:pr.insertId,invoiceId:Number(req.params.id),invoiceNumber:inv[0].invoice_number,clientId:inv[0].client_id,method:payMethod,amount,paidAt:clean(req.body.paidAt)||new Date(),description:clean(req.body.note)||null,user:req.user.login});await conn.query("UPDATE crm_invoices SET paid_ttc=paid_ttc+?,status=CASE WHEN paid_ttc+? >= total_ttc THEN 'paid' ELSE 'partially_paid' END WHERE id=?",[amount,amount,req.params.id]);await conn.commit();res.status(201).json({ok:true,amountTtc:amount});}catch(e){try{await conn.rollback();}catch{}res.status(e.status||503).json({error:e.status?e.code:'payment_create_failed'});}finally{conn.release();}});

  // Pont Factures (écran navigateur) -> base : la facture saisie à l'écran est enregistrée dans crm_invoices et chaque encaissement
  // supplémentaire crée le paiement ET son mouvement de trésorerie, dans la même transaction. Un montant versé qui diminue n'est pas
  // appliqué automatiquement (il faudrait annuler un mouvement de caisse, réservé à l'administrateur) : la réponse le signale.
  app.put('/api/business/invoices/by-number/:number', invoicesEdit, async (req,res)=>{
    const pool=requirePool(getPool,res);if(!pool)return;
    const number=clean(req.params.number),b=req.body||{},items=Array.isArray(b.items)?b.items:[];
    if(!number||number.length>80||!items.length)return res.status(400).json({error:'invoice_fields_required'});
    const total=parseMoney(b.totalTtc),stamp=Math.max(0,Math.min(total,parseMoney(b.stampTtc))),paidWanted=Math.min(Math.max(0,parseMoney(b.paidTtc)),total);
    if(total<0)return res.status(400).json({error:'invoice_total_invalid'});
    const payMethod=clean(b.method),wantsCash=paidWanted>0.0004;
    const conn=await pool.getConnection();
    try{
      await conn.beginTransaction();
      const last=clean(b.client?.lastName).toUpperCase(),first=clean(b.client?.firstName);
      let clientId=null;
      if(b.clientId!=null&&b.clientId!==''){
        const id=Number(b.clientId);if(!Number.isSafeInteger(id)||id<=0){await conn.rollback();return res.status(400).json({error:'invalid_client_id'});}
        const [selected]=await conn.query('SELECT id FROM crm_clients WHERE active=1 AND id=?',[id]);if(!selected[0]){await conn.rollback();return res.status(404).json({error:'client_not_found'});}clientId=selected[0].id;
      }else if(last){const [c]=await conn.query('SELECT id FROM crm_clients WHERE active=1 AND UPPER(TRIM(last_name))=? AND LOWER(TRIM(first_name))=LOWER(?) LIMIT 2',[last,first]);if(c.length===1)clientId=c[0].id;}
      const issuedAt=parseDate(b.issuedAt)||new Date().toISOString().slice(0,10),taxable=Math.max(0,total-stamp),ht=Math.round((taxable/1.19)*1000)/1000,tax=Math.round((taxable-ht)*1000)/1000,employee=clean(b.employeeName)||null;
      let [inv]=await conn.query('SELECT id,paid_ttc,client_id FROM crm_invoices WHERE invoice_number=? FOR UPDATE',[number]);
      let invoiceId,created=false;
      if(!inv.length){
        const [r]=await conn.query(`INSERT INTO crm_invoices(source_ref,invoice_number,client_id,issued_at,employee_name,status,subtotal_ht,tax_amount,total_ttc,paid_ttc,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,[`FRONT:${number}`,number,clientId,issuedAt,employee,'issued',ht,tax,total,0,req.user.login]);
        invoiceId=r.insertId;created=true;
      }else{
        invoiceId=inv[0].id;
        await conn.query('UPDATE crm_invoices SET client_id=COALESCE(?,client_id),issued_at=?,employee_name=?,subtotal_ht=?,tax_amount=?,total_ttc=? WHERE id=?',[clientId,issuedAt,employee,ht,tax,total,invoiceId]);
        await conn.query('DELETE FROM crm_invoice_items WHERE invoice_id=?',[invoiceId]);
      }
      for(const item of items){
        const qty=Math.max(0,Number(String(item.quantity).replace(',','.'))||1),unit=parseMoney(item.unitPriceTtc),discount=Math.min(parseMoney(item.discountTtc),unit*qty);
        const [svc]=await conn.query('SELECT id FROM crm_services WHERE LOWER(TRIM(name))=LOWER(TRIM(?)) LIMIT 1',[clean(item.label)]);
        await conn.query('INSERT INTO crm_invoice_items(invoice_id,service_id,label,quantity,unit_price_ttc,discount_ttc,tax_rate) VALUES(?,?,?,?,?,?,?)',[invoiceId,svc[0]?.id||null,clean(item.label).slice(0,255)||'Prestation',qty,unit,discount,Number(item.taxRate)===0?0:19]);
      }
      await syncEmployee(conn,'crm_invoices',invoiceId);
      const [[sum]]=await conn.query('SELECT COALESCE(SUM(amount_ttc),0) paid FROM crm_payments WHERE invoice_id=?',[invoiceId]);
      const delta=Math.round((paidWanted-Number(sum.paid))*1000)/1000,warnings=[];
      if(delta>0.0004){
        if(!cashRules.normalizeMethod(payMethod)){await conn.rollback();return res.status(400).json({error:'unknown_payment_method',method:payMethod});}
        const paidAt=new Date();
        const [pr]=await conn.query('INSERT INTO crm_payments(invoice_id,paid_at,amount_ttc,method,note,created_by) VALUES(?,?,?,?,?,?)',[invoiceId,paidAt,delta,payMethod,clean(b.note)||null,req.user.login]);
        await cash.recordPaymentMovement(conn,{paymentId:pr.insertId,invoiceId,invoiceNumber:number,clientId,method:payMethod,amount:delta,paidAt,description:`Facture ${number}`,user:req.user.login});
      }else if(delta<-0.0004)warnings.push('payment_decrease_requires_cash_correction');
      await cash.recomputeInvoice(conn,invoiceId);
      await conn.commit();
      const [rows]=await pool.query('SELECT id,invoice_number,client_id,total_ttc,paid_ttc,status FROM crm_invoices WHERE id=?',[invoiceId]);
      res.status(created?201:200).json({...rows[0],warnings});
    }catch(e){
      try{await conn.rollback();}catch{}
      console.error('invoice sync',e.message);
      res.status(e.status||503).json({error:e.status?e.code:'invoice_sync_failed'});
    }finally{conn.release();}
  });

  const expenseBody = body => ({
    sourceRef: clean(body?.sourceRef).slice(0,120) || null,
    date: parseDate(body?.date),
    category: clean(body?.category),
    label: clean(body?.label) || null,
    amount: parseMoney(body?.amountTtc),
    method: clean(body?.paymentMethod) || 'Espèce',
    beneficiary: clean(body?.beneficiary) || null,
    note: clean(body?.note) || null
  });
  app.get('/api/business/expenses', cashAccess, async (req,res)=>{
    const pool=requirePool(getPool,res);if(!pool)return;
    const from=parseDate(req.query.from),to=parseDate(req.query.to);
    try{const [rows]=await pool.query(`SELECT * FROM crm_expenses WHERE (? IS NULL OR expense_date>=?) AND (? IS NULL OR expense_date<=?) ORDER BY expense_date DESC,id DESC LIMIT 2000`,[from,from,to,to]);res.json({items:rows});}catch{res.status(503).json({error:'expenses_unavailable'});}
  });
  const chequeFields = body => ({ chequeBank: clean(body?.chequeBank) || null, chequeNumber: clean(body?.chequeNumber) || null });
  // Chaque dépense crée, modifie ou annule son mouvement de trésorerie dans la même transaction : le mode de paiement détermine caisse ou banque.
  app.post('/api/business/expenses', cashAccess, async (req,res)=>{
    const pool=requirePool(getPool,res);if(!pool)return;const b=expenseBody(req.body);
    if(!b.date||!b.category||b.amount<=0)return res.status(400).json({error:'expense_fields_required'});
    if(!cashRules.normalizeMethod(b.method))return res.status(400).json({error:'expense_method_required'});
    const conn=await pool.getConnection();
    try{
      await conn.beginTransaction();
      const [r]=await conn.query(`INSERT INTO crm_expenses(source_ref,expense_date,category,label,amount_ttc,payment_method,beneficiary,note,created_by,updated_by) VALUES(?,?,?,?,?,?,?,?,?,?)`,[b.sourceRef,b.date,b.category,b.label,b.amount,b.method,b.beneficiary,b.note,req.user.login,req.user.login]);
      await cash.recordExpenseMovement(conn,{expenseId:r.insertId,date:b.date,amount:b.amount,method:b.method,category:b.category,label:b.label,beneficiary:b.beneficiary,user:req.user.login,...chequeFields(req.body)});
      await conn.commit();
      const [rows]=await pool.query('SELECT * FROM crm_expenses WHERE id=?',[r.insertId]);res.status(201).json(rows[0]);
    }catch(e){
      try{await conn.rollback();}catch{}
      if(e.code==='ER_DUP_ENTRY'&&b.sourceRef){
        try{const [rows]=await pool.query('SELECT * FROM crm_expenses WHERE source_ref=?',[b.sourceRef]);if(rows[0])return res.status(200).json(rows[0]);}catch{}
      }
      res.status(e.status||(e.code==='ER_DUP_ENTRY'?409:503)).json({error:e.status?e.code:'expense_create_failed'});
    }finally{conn.release();}
  });
  app.put('/api/business/expenses/:id', cashAccess, async (req,res)=>{
    const pool=requirePool(getPool,res);if(!pool)return;const b=expenseBody(req.body);
    if(!b.date||!b.category||b.amount<=0)return res.status(400).json({error:'expense_fields_required'});
    if(!cashRules.normalizeMethod(b.method))return res.status(400).json({error:'expense_method_required'});
    const conn=await pool.getConnection();
    try{
      await conn.beginTransaction();
      const [r]=await conn.query(`UPDATE crm_expenses SET expense_date=?,category=?,label=?,amount_ttc=?,payment_method=?,beneficiary=?,note=?,updated_by=? WHERE id=?`,[b.date,b.category,b.label,b.amount,b.method,b.beneficiary,b.note,req.user.login,req.params.id]);
      if(!r.affectedRows){await conn.rollback();return res.status(404).json({error:'expense_not_found'});}
      await cash.syncExpenseMovement(conn,{expenseId:Number(req.params.id),date:b.date,amount:b.amount,method:b.method,category:b.category,label:b.label,beneficiary:b.beneficiary,user:req.user.login,...chequeFields(req.body)});
      await conn.commit();
      const [rows]=await pool.query('SELECT * FROM crm_expenses WHERE id=?',[req.params.id]);res.json(rows[0]);
    }catch(e){try{await conn.rollback();}catch{}res.status(e.status||503).json({error:e.status?e.code:'expense_update_failed'});}finally{conn.release();}
  });
  app.delete('/api/business/expenses/:id', cashAccess, async (req,res)=>{
    const pool=requirePool(getPool,res);if(!pool)return;
    const conn=await pool.getConnection();
    try{
      await conn.beginTransaction();
      await cash.voidExpenseMovement(conn,Number(req.params.id),req.user.login);
      const [r]=await conn.query('DELETE FROM crm_expenses WHERE id=?',[req.params.id]);
      if(!r.affectedRows){await conn.rollback();return res.status(404).json({error:'expense_not_found'});}
      await conn.commit();res.json({ok:true});
    }catch(e){try{await conn.rollback();}catch{}res.status(503).json({error:'expense_delete_failed'});}finally{conn.release();}
  });

  app.get('/api/business/follow-ups', charts, async (req,res)=>{
    const pool=requirePool(getPool,res);if(!pool)return;
    try{const [rows]=await pool.query('SELECT * FROM crm_client_followups ORDER BY row_key');const items=rows.map(row=>{let payload={};try{payload=typeof row.payload_json==='string'?JSON.parse(row.payload_json):row.payload_json;}catch{}return{...row,payload};});res.json({items});}catch{res.status(503).json({error:'followups_unavailable'});}
  });
  app.put('/api/business/follow-ups/:rowKey', charts, async (req,res)=>{
    const pool=requirePool(getPool,res);if(!pool)return;const rowKey=clean(req.params.rowKey).slice(0,80),payload=req.body?.payload;
    if(!rowKey||!payload||typeof payload!=='object'||Array.isArray(payload))return res.status(400).json({error:'followup_fields_required'});
    try{await pool.query(`INSERT INTO crm_client_followups(row_key,client_id,payload_json,created_by,updated_by) VALUES(?,?,?,?,?) ON DUPLICATE KEY UPDATE client_id=VALUES(client_id),payload_json=VALUES(payload_json),updated_by=VALUES(updated_by)`,[rowKey,Number(req.body?.clientId)||null,JSON.stringify(payload),req.user.login,req.user.login]);const [rows]=await pool.query('SELECT * FROM crm_client_followups WHERE row_key=?',[rowKey]);res.json(rows[0]);}catch{res.status(503).json({error:'followup_save_failed'});}
  });
  app.delete('/api/business/follow-ups/:rowKey', charts, async (req,res)=>{
    const pool=requirePool(getPool,res);if(!pool)return;
    try{const [r]=await pool.query('DELETE FROM crm_client_followups WHERE row_key=?',[req.params.rowKey]);if(!r.affectedRows)return res.status(404).json({error:'followup_not_found'});res.json({ok:true});}catch{res.status(503).json({error:'followup_delete_failed'});}
  });

  app.get('/api/business/stats/result', charts, async (req,res)=>{
    const pool=requirePool(getPool,res);if(!pool)return;const from=parseDate(req.query.from)||'1970-01-01',to=parseDate(req.query.to)||'2999-12-31';
    try{
      if(await cash.hasMovements(pool))return res.json(await cash.resultFromMovements(pool,from,to));
      const [rows]=await pool.query(`SELECT d.date,ROUND(SUM(d.totalTtc),2) totalTtc,ROUND(SUM(d.paidTtc),2) paidTtc,ROUND(SUM(d.expensesTtc),2) expensesTtc,ROUND(SUM(d.totalTtc-d.expensesTtc),2) netTurnoverTtc,ROUND(SUM(d.paidTtc-d.expensesTtc),2) netCashTtc FROM (
        SELECT issued_at date,total_ttc totalTtc,0 paidTtc,0 expensesTtc FROM crm_invoices WHERE issued_at BETWEEN ? AND ? AND status IN ('issued','partially_paid','paid')
        UNION ALL
        SELECT DATE(p.paid_at) date,0 totalTtc,p.amount_ttc paidTtc,0 expensesTtc FROM crm_payments p JOIN crm_invoices i ON i.id=p.invoice_id WHERE DATE(p.paid_at) BETWEEN ? AND ? AND i.status IN ('issued','partially_paid','paid')
        UNION ALL
        SELECT expense_date date,0 totalTtc,0 paidTtc,amount_ttc expensesTtc FROM crm_expenses WHERE expense_date BETWEEN ? AND ?
      ) d GROUP BY d.date ORDER BY d.date`,[from,to,from,to,from,to]);
      const totals=rows.reduce((sum,row)=>({totalTtc:sum.totalTtc+Number(row.totalTtc),paidTtc:sum.paidTtc+Number(row.paidTtc),expensesTtc:sum.expensesTtc+Number(row.expensesTtc),netTurnoverTtc:sum.netTurnoverTtc+Number(row.netTurnoverTtc),netCashTtc:sum.netCashTtc+Number(row.netCashTtc)}),{totalTtc:0,paidTtc:0,expensesTtc:0,netTurnoverTtc:0,netCashTtc:0});
      for(const key of Object.keys(totals))totals[key]=Math.round(totals[key]*100)/100;
      res.json({from,to,items:rows,totals});
    }catch{res.status(503).json({error:'result_stats_unavailable'});}
  });

  // Trésorerie : /cash/*, /advances/* (dont la clôture de caisse étendue).
  cash.registerCashRoutes(app,{getPool,billing,admin,officialFile});
  app.get('/api/business/stats/turnover', charts, async (req,res)=>{const pool=requirePool(getPool,res);if(!pool)return;try{const from=parseDate(req.query.from)||'1970-01-01',to=parseDate(req.query.to)||'2999-12-31';const [rows]=await pool.query(`SELECT issued_at date,COUNT(*) invoices,ROUND(SUM(subtotal_ht),2) subtotalHt,ROUND(SUM(tax_amount),2) taxAmount,ROUND(SUM(total_ttc),2) totalTtc,ROUND(SUM(paid_ttc),2) paidTtc FROM crm_invoices WHERE issued_at BETWEEN ? AND ? GROUP BY issued_at ORDER BY issued_at`,[from,to]);res.json({from,to,items:rows});}catch{res.status(503).json({error:'stats_unavailable'});}});
}

export default { registerBusinessRoutes, DEFAULT_PROVENANCES };
