// כל נתיבי ה-API של האפליקציה
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import '../public/shared.js';
import { getSetting, setSetting, audit } from './db.js';
import { hashPassword, verifyPassword, createSession, destroySession, userFromToken, readCookie, sessionCookie, clearCookie, can, httpError } from './auth.js';
import * as drive from './integrations/drive.js';
import * as priority from './integrations/priority.js';
import * as leads from './integrations/leads.js';

const S = globalThis.NovaShared;
const UPLOAD_DIR = process.env.UPLOAD_DIR || 'data/uploads';

export function makeApi(db) {
  const routes = [];
  const on = (method, path, handler, opts = {}) => {
    const keys = [];
    const re = new RegExp('^' + path.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$');
    routes.push({ method, re, keys, handler, ...opts });
  };
  const need = (ok, msg = 'אין הרשאה לפעולה הזו') => { if (!ok) throw httpError(403, msg); };

  // ---------- כניסה ----------
  const attempts = new Map();
  on('POST', '/api/login', ({ body, req, res }) => {
    const ip = req.socket.remoteAddress || '';
    const a = attempts.get(ip) || { n: 0, t: Date.now() };
    if (Date.now() - a.t > 15 * 60e3) { a.n = 0; a.t = Date.now(); }
    if (a.n >= 10) throw httpError(429, 'יותר מדי ניסיונות. נסו שוב בעוד רבע שעה.');
    const u = db.prepare('SELECT * FROM users WHERE username=? AND active=1').get(String(body.username || '').trim().toLowerCase());
    if (!u || !verifyPassword(body.password || '', u.pass_hash)) { a.n++; attempts.set(ip, a); throw httpError(401, 'שם המשתמש או הסיסמה לא נכונים'); }
    attempts.delete(ip);
    const s = createSession(db, u.id);
    res.setHeader('Set-Cookie', sessionCookie(s.token, s.expires, (process.env.APP_URL || '').startsWith('https')));
    audit(db, u.id, 'login');
    return { user: { id: u.id, username: u.username, name: u.name, role: u.role } };
  }, { public: true });

  on('POST', '/api/logout', ({ req, res }) => {
    destroySession(db, readCookie(req));
    res.setHeader('Set-Cookie', clearCookie);
    return { ok: true };
  }, { public: true });

  on('GET', '/api/me', ({ user }) => ({ user }));

  on('GET', '/api/bootstrap', ({ user }) => {
    const c = sql => db.prepare(sql).get().n;
    return {
      user,
      counts: {
        orders: c("SELECT COUNT(*) n FROM orders WHERE kind='order' AND stage<>'done'"),
        quotes: c("SELECT COUNT(*) n FROM orders WHERE kind='quote'"),
        leadsNew: c("SELECT COUNT(*) n FROM leads WHERE status='new'"),
        leadsToday: c("SELECT COUNT(*) n FROM leads WHERE date(created_at)=date('now','localtime')"),
        drafting: c("SELECT COUNT(*) n FROM orders WHERE kind='order' AND stage='drafting'"),
        paymentsOpen: c("SELECT COUNT(*) n FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.paid_at IS NULL AND o.kind='order'"),
        docsPending: c("SELECT COUNT(*) n FROM documents WHERE drive_status<>'uploaded'")
      },
      integrations: integrations()
    };
  });

  const integrations = () => ({
    drive: drive.driveStatus(db), priority: priority.priorityStatus(),
    leads: { webhook: leads.leadsConfig().webhook, wordpress: leads.leadsConfig().wp },
    push: { configured: !!process.env.VAPID_PUBLIC_KEY }
  });
  on('GET', '/api/integrations', () => integrations());

  // ---------- משתמשים (מנהל בלבד) ----------
  on('GET', '/api/users', ({ user }) => {
    need(can.manageUsers(user));
    return db.prepare('SELECT id,username,name,role,active,created_at FROM users ORDER BY role,name').all();
  });
  on('POST', '/api/users', ({ user, body }) => {
    need(can.manageUsers(user));
    const username = String(body.username || '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,32}$/.test(username)) throw httpError(400, 'שם משתמש באנגלית, 3–32 תווים');
    if (!S.ROLES[body.role]) throw httpError(400, 'תפקיד לא תקין');
    if (!String(body.name || '').trim()) throw httpError(400, 'חסר שם');
    try {
      const r = db.prepare('INSERT INTO users(username,name,role,pass_hash) VALUES(?,?,?,?)').run(username, body.name.trim(), body.role, hashPassword(body.password));
      audit(db, user.id, 'user.create', username);
      return { id: Number(r.lastInsertRowid) };
    } catch (e) { if (/UNIQUE/.test(e.message)) throw httpError(409, 'שם המשתמש כבר קיים'); throw e; }
  });
  on('PATCH', '/api/users/:id', ({ user, body, params }) => {
    need(can.manageUsers(user));
    const id = +params.id;
    if (id === user.id && (body.active === false || (body.role && body.role !== 'manager'))) throw httpError(400, 'אי אפשר להוריד הרשאת מנהל מעצמך');
    if (body.name) db.prepare('UPDATE users SET name=? WHERE id=?').run(String(body.name).trim(), id);
    if (body.role) { if (!S.ROLES[body.role]) throw httpError(400, 'תפקיד לא תקין'); db.prepare('UPDATE users SET role=? WHERE id=?').run(body.role, id); }
    if (typeof body.active === 'boolean') { db.prepare('UPDATE users SET active=? WHERE id=?').run(body.active ? 1 : 0, id); if (!body.active) db.prepare('DELETE FROM sessions WHERE user_id=?').run(id); }
    if (body.password) { db.prepare('UPDATE users SET pass_hash=? WHERE id=?').run(hashPassword(body.password), id); db.prepare('DELETE FROM sessions WHERE user_id=?').run(id); }
    audit(db, user.id, 'user.update', id);
    return { ok: true };
  });

  // ---------- הזמנות והצעות מחיר ----------
  const orderRow = id => db.prepare('SELECT * FROM orders WHERE id=?').get(id);
  const fullOrder = id => {
    const o = orderRow(id);
    if (!o) throw httpError(404, 'לא נמצא');
    o.payments = db.prepare('SELECT * FROM payments WHERE order_id=? ORDER BY seq').all(id);
    o.documents = db.prepare('SELECT id,doc_type,filename,drive_status,drive_file_id,created_at FROM documents WHERE order_id=? ORDER BY id DESC').all(id);
    o.drive_folder_name = o.order_no ? S.driveFolderName(o) : null;
    return o;
  };
  const nextOrderNo = () => {
    const max = db.prepare('SELECT MAX(order_no) m FROM orders').get().m;
    return Math.max(max || 0, getSetting(db, 'order_no_last', 189)) + 1;
  };
  const planFor = () => getSetting(db, 'payment_plan', S.DEFAULT_PAYMENT_PLAN);
  const insertPayments = (orderId, total, plan) => {
    db.prepare('DELETE FROM payments WHERE order_id=? AND paid_at IS NULL').run(orderId);
    const ins = db.prepare('INSERT INTO payments(order_id,seq,label,percent,amount,trigger_stage) VALUES(?,?,?,?,?,?)');
    for (const p of S.buildPayments(total, plan)) ins.run(orderId, p.seq, p.label, p.percent, p.amount, p.trigger_stage);
  };

  on('GET', '/api/orders', ({ query }) => {
    const where = [], args = [];
    if (query.kind) { where.push('kind=?'); args.push(query.kind); }
    if (query.stage) { where.push('stage=?'); args.push(query.stage); }
    if (query.q) { where.push('(customer LIKE ? OR phone LIKE ? OR CAST(order_no AS TEXT) LIKE ?)'); args.push(...Array(3).fill(`%${query.q}%`)); }
    const rows = db.prepare(`SELECT o.*, (SELECT COALESCE(SUM(amount),0) FROM payments WHERE order_id=o.id AND paid_at IS NOT NULL) paid
      FROM orders o ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY updated_at DESC LIMIT 500`).all(...args);
    return rows;
  });
  on('POST', '/api/orders', ({ user, body }) => {
    need(can.editOrders(user));
    if (!String(body.customer || '').trim()) throw httpError(400, 'חסר שם לקוח');
    const kind = body.kind === 'order' ? 'order' : 'quote';
    const total = Number(body.total) || 0;
    const r = db.prepare(`INSERT INTO orders(kind,order_no,customer,phone,address,product,total,stage,notes,created_by,ordered_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(kind, kind === 'order' ? nextOrderNo() : null, body.customer.trim(), body.phone || null, body.address || null,
      body.product || null, total, kind === 'order' ? 'order' : 'quote', body.notes || null, user.id, kind === 'order' ? new Date().toISOString() : null);
    const id = Number(r.lastInsertRowid);
    if (kind === 'order') insertPayments(id, total, planFor());
    audit(db, user.id, kind + '.create', id);
    return fullOrder(id);
  });
  on('GET', '/api/orders/:id', ({ params }) => fullOrder(+params.id));
  on('PATCH', '/api/orders/:id', ({ user, body, params }) => {
    need(can.editOrders(user));
    const id = +params.id, o = orderRow(id);
    if (!o) throw httpError(404, 'לא נמצא');
    const fields = ['customer', 'phone', 'address', 'product', 'notes', 'total', 'stage'];
    for (const f of fields) if (f in body) {
      if (f === 'stage' && S.stageIndex(body.stage) < 0) throw httpError(400, 'שלב לא תקין');
      db.prepare(`UPDATE orders SET ${f}=?, updated_at=datetime('now') WHERE id=?`).run(f === 'total' ? Number(body.total) || 0 : body[f], id);
    }
    if ('total' in body && o.kind === 'order' && Number(body.total) !== o.total) insertPayments(id, Number(body.total), planFor());
    if (body.stage) audit(db, user.id, 'order.stage', `${id}:${body.stage}`);
    return fullOrder(id);
  });
  // הצעה מאושרת -> הזמנה בלחיצה אחת
  on('POST', '/api/orders/:id/convert', ({ user, params, body }) => {
    need(can.editOrders(user));
    const id = +params.id, o = orderRow(id);
    if (!o) throw httpError(404, 'לא נמצא');
    if (o.kind === 'order') return fullOrder(id);
    db.prepare(`UPDATE orders SET kind='order', order_no=?, stage='order', ordered_at=?, updated_at=datetime('now') WHERE id=?`).run(nextOrderNo(), new Date().toISOString(), id);
    insertPayments(id, o.total, body.plan || planFor());
    audit(db, user.id, 'quote.convert', id);
    return fullOrder(id);
  });
  on('POST', '/api/orders/:id/lost', ({ user, params }) => {
    need(can.editOrders(user));
    db.prepare(`UPDATE orders SET kind='lost', updated_at=datetime('now') WHERE id=? AND kind='quote'`).run(+params.id);
    return { ok: true };
  });
  on('PUT', '/api/orders/:id/payments', ({ user, params, body }) => {
    need(can.editOrders(user));
    const o = orderRow(+params.id);
    if (!o) throw httpError(404, 'לא נמצא');
    const plan = (body.plan || []).map(p => ({ label: String(p.label || 'תשלום'), percent: Number(p.percent) || 0, trigger: p.trigger || null }));
    if (Math.round(plan.reduce((a, p) => a + p.percent, 0)) !== 100) throw httpError(400, 'סכום האחוזים צריך להיות 100');
    insertPayments(o.id, o.total, plan);
    return fullOrder(o.id);
  });
  on('PATCH', '/api/payments/:id', ({ user, params, body }) => {
    need(can.editOrders(user));
    const p = db.prepare('SELECT * FROM payments WHERE id=?').get(+params.id);
    if (!p) throw httpError(404, 'לא נמצא');
    if (body.paid === false) db.prepare('UPDATE payments SET paid_at=NULL,method=NULL,receipt_no=NULL WHERE id=?').run(p.id);
    else db.prepare('UPDATE payments SET paid_at=?,method=?,receipt_no=? WHERE id=?').run(body.paid_at || new Date().toISOString().slice(0, 10), body.method || null, body.receipt_no || null, p.id);
    audit(db, user.id, 'payment', `${p.id}:${body.paid === false ? 'unpaid' : 'paid'}`);
    return fullOrder(p.order_id);
  });
  on('GET', '/api/payments/open', () => db.prepare(`SELECT p.*, o.customer, o.order_no, o.stage FROM payments p JOIN orders o ON o.id=p.order_id
    WHERE p.paid_at IS NULL AND o.kind='order' ORDER BY o.order_no, p.seq`).all());

  // ---------- מסמכים: צילום מהטלפון -> תיקיית הלקוח בדרייב ----------
  on('GET', '/api/documents', ({ query }) => {
    if (query.order_id) return db.prepare('SELECT * FROM documents WHERE order_id=? ORDER BY id DESC').all(+query.order_id);
    if (query.month) return db.prepare('SELECT * FROM documents WHERE month=? ORDER BY id DESC').all(query.month);
    return db.prepare(`SELECT d.*, o.customer, o.order_no FROM documents d LEFT JOIN orders o ON o.id=d.order_id ORDER BY d.id DESC LIMIT 200`).all();
  });
  on('POST', '/api/documents', async ({ user, body }) => {
    need(can.uploadDocs(user));
    const m = String(body.data || '').match(/^data:([\w.+/-]+);base64,(.+)$/);
    if (!m) throw httpError(400, 'לא התקבל קובץ');
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > 20e6) throw httpError(413, 'הקובץ גדול מ-20MB');
    const order = body.order_id ? orderRow(+body.order_id) : null;
    const month = order ? null : (body.month || new Date().toISOString().slice(0, 7));
    const ext = (String(body.filename || '').match(/\.\w{2,5}$/) || ['.jpg'])[0].toLowerCase();
    const filename = `${new Date().toISOString().slice(0, 10)} ${body.doc_type || 'מסמך'}${order ? ` - ${order.customer}` : ''}${ext}`;
    mkdirSync(UPLOAD_DIR, { recursive: true });
    const local = join(UPLOAD_DIR, randomBytes(12).toString('hex') + ext);
    writeFileSync(local, buf);
    const r = db.prepare('INSERT INTO documents(order_id,month,doc_type,filename,mime,size,local_path,uploaded_by) VALUES(?,?,?,?,?,?,?,?)')
      .run(order?.id ?? null, month, body.doc_type || 'מסמך', filename, m[1], buf.length, local, user.id);
    const id = Number(r.lastInsertRowid);
    await pushToDrive(id).catch(e => db.prepare("UPDATE documents SET drive_status='error' WHERE id=?").run(id) && console.error(e.message));
    return db.prepare('SELECT * FROM documents WHERE id=?').get(id);
  });
  on('POST', '/api/documents/:id/retry', async ({ params }) => { await pushToDrive(+params.id); return { ok: true }; });

  async function pushToDrive(docId) {
    if (!drive.driveStatus(db).connected) return; // נשאר "ממתין" עד שבני יחבר את הדרייב
    const d = db.prepare('SELECT * FROM documents WHERE id=?').get(docId);
    let folder;
    if (d.order_id) {
      const o = orderRow(d.order_id);
      folder = await drive.customerFolder(db, o);
      if (!o.drive_folder_id) db.prepare('UPDATE orders SET drive_folder_id=? WHERE id=?').run(folder, o.id);
      if (d.doc_type === 'שרטוט') folder = await drive.findOrCreateFolder(db, 'שרטוטים', folder);
    } else folder = await drive.accountingFolder(db, d.month);
    const f = await drive.uploadFile(db, folder, d.filename, d.mime, readFileSync(d.local_path));
    db.prepare("UPDATE documents SET drive_file_id=?, drive_status='uploaded' WHERE id=?").run(f.id, docId);
  }

  // ---------- לידים ----------
  on('GET', '/api/leads', () => db.prepare('SELECT * FROM leads ORDER BY created_at DESC LIMIT 300').all());
  on('POST', '/api/leads', ({ user, body }) => {
    const l = leads.normalizeLead(body);
    const r = db.prepare('INSERT INTO leads(source,name,phone,email,message) VALUES(?,?,?,?,?)').run(body.source || 'phone', l.name, l.phone, l.email, l.message);
    audit(db, user.id, 'lead.create', r.lastInsertRowid);
    return { id: Number(r.lastInsertRowid) };
  });
  on('PATCH', '/api/leads/:id', ({ body, params }) => {
    if (!['new', 'contacted', 'quoted', 'closed', 'irrelevant'].includes(body.status)) throw httpError(400, 'סטטוס לא תקין');
    db.prepare('UPDATE leads SET status=? WHERE id=?').run(body.status, +params.id);
    return { ok: true };
  });
  on('POST', '/api/leads/webhook', ({ body, query }) => {
    const c = leads.leadsConfig();
    if (!c.webhook || query.key !== c.key) throw httpError(401, 'unauthorized');
    const l = leads.normalizeLead(body);
    db.prepare('INSERT INTO leads(source,name,phone,email,message,page) VALUES(?,?,?,?,?,?)').run('site', l.name, l.phone, l.email, l.message, l.page);
    return { ok: true };
  }, { public: true });
  on('POST', '/api/leads/sync', async () => ({ added: await leads.pullElementor(db) }));

  // ---------- כספים ויעדים ----------
  on('GET', '/api/finance', ({ query }) => {
    const year = String(query.year || new Date().getFullYear());
    return {
      year,
      income: db.prepare("SELECT * FROM fin_income WHERE month LIKE ? ORDER BY month,id").all(year + '%'),
      expense: db.prepare("SELECT * FROM fin_expense WHERE month LIKE ? ORDER BY month,id").all(year + '%'),
      goals: getSetting(db, 'goals', S.DEFAULT_GOALS),
      openQuotes: db.prepare("SELECT COALESCE(SUM(total),0) s, COUNT(*) n FROM orders WHERE kind='quote'").get(),
      import: getSetting(db, 'finance_import', null)
    };
  });
  // ייבוא מקובץ האקסל: מחליף את החודשים שהגיעו בקובץ (רק שורות שהגיעו מאקסל)
  on('POST', '/api/finance/import', ({ user, body }) => {
    const months = (body.months || []).filter(m => /^\d{4}-\d{2}$/.test(m));
    db.exec('BEGIN');
    try {
      for (const m of months) {
        db.prepare("DELETE FROM fin_income WHERE month=? AND source='excel'").run(m);
        db.prepare("DELETE FROM fin_expense WHERE month=? AND source='excel'").run(m);
      }
      const ii = db.prepare("INSERT INTO fin_income(month,client,pre_vat,vat,total,payment_no,source) VALUES(?,?,?,?,?,?,'excel')");
      for (const r of body.income || []) ii.run(r.month, r.client, r.pre_vat, r.vat, r.total, r.payment_no || null);
      const ie = db.prepare("INSERT INTO fin_expense(month,supplier,doc_type,doc_no,doc_date,pre_vat,vat,total,due,method,receipt_no,notes,petty_cash,source) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'excel')");
      for (const r of body.expense || []) ie.run(r.month, r.supplier, r.doc_type, r.doc_no, r.doc_date, r.pre_vat, r.vat, r.total, r.due, r.method, r.receipt_no, r.notes, r.petty_cash ?? null);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    setSetting(db, 'finance_import', { at: new Date().toISOString(), by: user.name, file: body.filename || null, months });
    audit(db, user.id, 'finance.import', months.join(','));
    return { ok: true, income: (body.income || []).length, expense: (body.expense || []).length };
  });
  on('POST', '/api/finance/income', ({ body }) => {
    const total = Number(body.total) || 0, pre = S.round(total / (1 + S.VAT));
    db.prepare('INSERT INTO fin_income(month,client,pre_vat,vat,total,payment_no) VALUES(?,?,?,?,?,?)').run(body.month, body.client || '', pre, S.round(total - pre), total, body.payment_no || null);
    return { ok: true };
  });
  on('POST', '/api/finance/expense', ({ body }) => {
    const pre = Number(body.pre_vat) || 0, vat = S.round(pre * S.VAT);
    db.prepare('INSERT INTO fin_expense(month,supplier,doc_type,doc_no,doc_date,pre_vat,vat,total,due,method,notes) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
      .run(body.month, body.supplier || '', body.doc_type || null, body.doc_no || null, body.doc_date || null, pre, vat, S.round(pre + vat), body.due || null, body.method || null, body.notes || null);
    return { ok: true };
  });
  on('DELETE', '/api/finance/:type/:id', ({ params }) => {
    const t = params.type === 'income' ? 'fin_income' : params.type === 'expense' ? 'fin_expense' : null;
    if (!t) throw httpError(400, 'סוג לא תקין');
    db.prepare(`DELETE FROM ${t} WHERE id=?`).run(+params.id);
    return { ok: true };
  });
  on('PUT', '/api/goals', ({ user, body }) => {
    need(can.editGoals(user), 'רק מנהל יכול לשנות יעדים');
    const g = body.goals;
    if (!g || !Array.isArray(g.ladder) || !Array.isArray(g.savings)) throw httpError(400, 'מבנה יעדים לא תקין');
    setSetting(db, 'goals', g);
    audit(db, user.id, 'goals.update');
    return { ok: true };
  });
  on('GET', '/api/settings/payment-plan', () => planFor());
  on('PUT', '/api/settings/payment-plan', ({ user, body }) => {
    need(can.editGoals(user));
    setSetting(db, 'payment_plan', body.plan);
    return { ok: true };
  });

  // ---------- דרייב ----------
  on('GET', '/api/drive/connect', ({ user, res }) => {
    need(can.manageUsers(user));
    if (!drive.driveConfig().configured) throw httpError(503, 'חסרות הגדרות Google בקובץ .env');
    const state = randomBytes(16).toString('hex');
    setSetting(db, 'drive_oauth_state', state);
    res.writeHead(302, { Location: drive.authUrl(state) }).end();
  });
  on('GET', '/api/drive/callback', async ({ query, res }) => {
    if (!query.state || query.state !== getSetting(db, 'drive_oauth_state')) throw httpError(400, 'state');
    await drive.handleCallback(db, query.code);
    setSetting(db, 'drive_oauth_state', null);
    res.writeHead(302, { Location: '/#settings' }).end();
  });
  on('GET', '/api/drive/order/:id', async ({ params }) => {
    const o = orderRow(+params.id);
    if (!o?.order_no) throw httpError(404, 'לא נמצא');
    const folder = await drive.customerFolder(db, o);
    if (!o.drive_folder_id) db.prepare('UPDATE orders SET drive_folder_id=? WHERE id=?').run(folder, o.id);
    return { folder, link: drive.folderLink(folder), files: await drive.listFolder(db, folder) };
  });

  // ---------- פריוריטי (קריאה בלבד) ----------
  on('GET', '/api/priority/:entity', ({ params, query }) => priority.readEntity(params.entity, { top: query.top }));

  // ---------- התראות ----------
  on('GET', '/api/push/key', () => ({ key: process.env.VAPID_PUBLIC_KEY || null }));
  on('POST', '/api/push/subscribe', ({ user, body }) => {
    if (!body?.endpoint) throw httpError(400, 'חסר endpoint');
    db.prepare('INSERT OR REPLACE INTO push_subs(endpoint,user_id,data) VALUES(?,?,?)').run(body.endpoint, user.id, JSON.stringify(body));
    return { ok: true };
  });

  // ---------- הרצת בקשה ----------
  return async function handle(req, res, url, body) {
    const route = routes.find(r => r.method === req.method && r.re.test(url.pathname));
    if (!route) throw httpError(404, 'לא נמצא');
    const m = url.pathname.match(route.re);
    const params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    const user = userFromToken(db, readCookie(req));
    if (!route.public && !user) throw httpError(401, 'צריך להתחבר');
    if (!route.public && req.method !== 'GET' && !sameOrigin(req)) throw httpError(403, 'בקשה ממקור לא מוכר');
    return route.handler({ req, res, body: body || {}, query: Object.fromEntries(url.searchParams), params, user });
  };
}

// הגנה מ-CSRF: בקשות כתיבה רק מאותו אתר
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}
