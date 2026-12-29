// כל נתיבי ה-API. לא תלוי בשרת מסוים: רץ גם כפונקציה ב-Netlify וגם בשרת מקומי.
// handle({ method, path, query, headers, body, ip }) -> { status, headers, json } או { status, redirect }
import { randomBytes } from 'node:crypto';
import '../public/shared.js';
import { getSetting, setSetting, audit, NOW } from './db.js';
import { hashPassword, verifyPassword, createSession, destroySession, userFromToken, readCookie, sessionCookie, clearCookie, can, httpError } from './auth.js';
import * as drive from './integrations/drive.js';
import * as priority from './integrations/priority.js';
import * as leads from './integrations/leads.js';
import { pullGmailLeads, leadsQuery } from './integrations/gmail-leads.js';
import { notify } from './push.js';
import { addPasskeyRoutes } from './passkeys.js';

const S = globalThis.NovaShared;
const MAX_DOC = 4.2e6; // פונקציות של Netlify מקבלות עד 6MB לבקשה; תמונות מוקטנות בטלפון לפני ההעלאה

export function makeApi(db) {
  const routes = [];
  const on = (method, path, handler, opts = {}) => {
    const keys = [];
    const re = new RegExp('^' + path.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$');
    routes.push({ method, re, keys, handler, ...opts });
  };
  const need = (ok, msg = 'אין הרשאה לפעולה הזו') => { if (!ok) throw httpError(403, msg); };
  const secure = () => (process.env.APP_URL || process.env.URL || '').startsWith('https');

  // ---------- כניסה ----------
  const attempts = new Map();
  on('POST', '/api/login', async ({ body, ip, out }) => {
    const a = attempts.get(ip) || { n: 0, t: Date.now() };
    if (Date.now() - a.t > 15 * 60e3) { a.n = 0; a.t = Date.now(); }
    if (a.n >= 10) throw httpError(429, 'יותר מדי ניסיונות. נסו שוב בעוד רבע שעה.');
    const u = await db.one('SELECT * FROM users WHERE username=$1 AND active', [String(body.username || '').trim().toLowerCase()]);
    if (!u || !verifyPassword(body.password || '', u.pass_hash)) { a.n++; attempts.set(ip, a); throw httpError(401, 'שם המשתמש או הסיסמה לא נכונים'); }
    attempts.delete(ip);
    const remember = body.remember !== false && body.remember !== 'false';
    const s = await createSession(db, u.id, remember);
    out.headers['Set-Cookie'] = sessionCookie(s.token, s.expires, secure(), remember);
    await audit(db, u.id, 'login');
    return { user: { id: u.id, username: u.username, name: u.name, role: u.role } };
  }, { public: true });

  on('POST', '/api/logout', async ({ headers, out }) => {
    await destroySession(db, readCookie(headers));
    out.headers['Set-Cookie'] = clearCookie;
    return { ok: true };
  }, { public: true });

  // פתיחת המנהל הראשון: רק כשאין עדיין משתמשים, ורק עם קוד ההקמה מההגדרות של Netlify
  on('GET', '/api/setup', async () => ({ needed: !(await db.one('SELECT 1 FROM users LIMIT 1')), enabled: !!process.env.SETUP_KEY }), { public: true });
  on('POST', '/api/setup', async ({ body, out }) => {
    if (!process.env.SETUP_KEY) throw httpError(503, 'קוד ההקמה (SETUP_KEY) עוד לא הוגדר ב-Netlify');
    if (await db.one('SELECT 1 FROM users LIMIT 1')) throw httpError(409, 'כבר יש משתמשים במערכת');
    // השוואה סלחנית: בלי רווחים, מרכאות או הבדל באותיות גדולות (הטלפון לפעמים מוסיף אות גדולה או רווח)
    const norm = v => String(v ?? '').normalize('NFC').trim().replace(/^["'“”]+|["'“”]+$/g, '').trim().toLowerCase();
    if (!norm(body.key) || norm(body.key) !== norm(process.env.SETUP_KEY)) throw httpError(401, 'קוד ההקמה לא נכון. צריך להקליד בדיוק את הערך של SETUP_KEY ב-Netlify.');
    const username = String(body.username || '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,32}$/.test(username)) throw httpError(400, 'שם משתמש באנגלית, 3–32 תווים');
    const r = await db.one('INSERT INTO users(username,name,role,pass_hash) VALUES($1,$2,$3,$4) RETURNING id', [username, String(body.name || username).trim(), 'manager', hashPassword(body.password)]);
    const s = await createSession(db, r.id);
    out.headers['Set-Cookie'] = sessionCookie(s.token, s.expires, secure());
    return { user: { id: r.id, username, name: body.name, role: 'manager' } };
  }, { public: true });

  on('GET', '/api/me', ({ user }) => ({ user }));

  const count = async sql => Number((await db.one(sql)).n);
  on('GET', '/api/bootstrap', async ({ user }) => ({
    user,
    counts: {
      orders: await count("SELECT COUNT(*) n FROM orders WHERE kind='order' AND stage<>'done'"),
      quotes: await count("SELECT COUNT(*) n FROM orders WHERE kind='quote'"),
      leadsNew: await count("SELECT COUNT(*) n FROM leads WHERE status='new'"),
      leadsToday: await count(`SELECT COUNT(*) n FROM leads WHERE left(created_at,10)=left(${NOW},10)`),
      drafting: await count("SELECT COUNT(*) n FROM orders WHERE kind='order' AND stage='drafting'"),
      paymentsOpen: await count("SELECT COUNT(*) n FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.paid_at IS NULL AND o.kind='order'"),
      docsPending: await count("SELECT COUNT(*) n FROM documents WHERE drive_status<>'uploaded'")
    },
    integrations: await integrations()
  }));

  const integrations = async () => ({
    drive: await drive.driveStatus(db), priority: priority.priorityStatus(),
    leads: { webhook: leads.leadsConfig().webhook, wordpress: leads.leadsConfig().wp, gmail: (await drive.driveStatus(db)).connected, query: leadsQuery() },
    push: { configured: !!process.env.VAPID_PUBLIC_KEY }
  });
  on('GET', '/api/integrations', () => integrations());

  // ---------- משתמשים (מנהל בלבד) ----------
  on('GET', '/api/users', ({ user }) => {
    need(can.manageUsers(user));
    return db.query('SELECT id,username,name,role,active,created_at FROM users ORDER BY role,name');
  });
  on('POST', '/api/users', async ({ user, body }) => {
    need(can.manageUsers(user));
    const username = String(body.username || '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,32}$/.test(username)) throw httpError(400, 'שם משתמש באנגלית, 3–32 תווים');
    if (!S.ROLES[body.role]) throw httpError(400, 'תפקיד לא תקין');
    if (!String(body.name || '').trim()) throw httpError(400, 'חסר שם');
    if (await db.one('SELECT 1 FROM users WHERE username=$1', [username])) throw httpError(409, 'שם המשתמש כבר קיים');
    const r = await db.one('INSERT INTO users(username,name,role,pass_hash) VALUES($1,$2,$3,$4) RETURNING id', [username, body.name.trim(), body.role, hashPassword(body.password)]);
    await audit(db, user.id, 'user.create', username);
    return { id: r.id };
  });
  on('PATCH', '/api/users/:id', async ({ user, body, params }) => {
    need(can.manageUsers(user));
    const id = +params.id;
    if (id === user.id && (body.active === false || (body.role && body.role !== 'manager'))) throw httpError(400, 'אי אפשר להוריד הרשאת מנהל מעצמך');
    if (body.name) await db.run('UPDATE users SET name=$1 WHERE id=$2', [String(body.name).trim(), id]);
    if (body.role) { if (!S.ROLES[body.role]) throw httpError(400, 'תפקיד לא תקין'); await db.run('UPDATE users SET role=$1 WHERE id=$2', [body.role, id]); }
    if (typeof body.active === 'boolean') { await db.run('UPDATE users SET active=$1 WHERE id=$2', [body.active, id]); if (!body.active) await db.run('DELETE FROM sessions WHERE user_id=$1', [id]); }
    if (body.password) { await db.run('UPDATE users SET pass_hash=$1 WHERE id=$2', [hashPassword(body.password), id]); await db.run('DELETE FROM sessions WHERE user_id=$1', [id]); }
    await audit(db, user.id, 'user.update', id);
    return { ok: true };
  });

  // ---------- הזמנות והצעות מחיר ----------
  const orderRow = id => db.one('SELECT * FROM orders WHERE id=$1', [id]);
  const fullOrder = async id => {
    const o = await orderRow(id);
    if (!o) throw httpError(404, 'לא נמצא');
    o.payments = await db.query('SELECT * FROM payments WHERE order_id=$1 ORDER BY seq', [id]);
    o.documents = await db.query('SELECT id,doc_type,filename,drive_status,drive_file_id,created_at FROM documents WHERE order_id=$1 ORDER BY id DESC', [id]);
    o.drive_folder_name = o.order_no ? S.driveFolderName(o) : null;
    return o;
  };
  const nextOrderNo = async () => {
    const max = (await db.one('SELECT MAX(order_no) m FROM orders')).m;
    return Math.max(max || 0, await getSetting(db, 'order_no_last', 0), Number(process.env.ORDER_NO_START || 0)) + 1;
  };
  const planFor = () => getSetting(db, 'payment_plan', S.DEFAULT_PAYMENT_PLAN);
  const insertPayments = async (orderId, total, plan) => {
    await db.run('DELETE FROM payments WHERE order_id=$1 AND paid_at IS NULL', [orderId]);
    for (const p of S.buildPayments(total, plan))
      await db.run('INSERT INTO payments(order_id,seq,label,percent,amount,trigger_stage) VALUES($1,$2,$3,$4,$5,$6)', [orderId, p.seq, p.label, p.percent, p.amount, p.trigger_stage]);
  };

  on('GET', '/api/orders', ({ query }) => {
    const where = [], args = [];
    if (query.kind) { args.push(query.kind); where.push(`kind=$${args.length}`); }
    if (query.stage) { args.push(query.stage); where.push(`stage=$${args.length}`); }
    if (query.q) { args.push(`%${query.q}%`); where.push(`(customer ILIKE $${args.length} OR phone ILIKE $${args.length} OR order_no::text LIKE $${args.length})`); }
    return db.query(`SELECT o.*, (SELECT COALESCE(SUM(amount),0) FROM payments WHERE order_id=o.id AND paid_at IS NOT NULL) paid
      FROM orders o ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY updated_at DESC LIMIT 500`, args);
  });
  on('POST', '/api/orders', async ({ user, body }) => {
    need(can.editOrders(user));
    if (!String(body.customer || '').trim()) throw httpError(400, 'חסר שם לקוח');
    const kind = body.kind === 'order' ? 'order' : 'quote';
    const total = Number(body.total) || 0;
    const r = await db.one(`INSERT INTO orders(kind,order_no,customer,phone,address,product,total,stage,notes,created_by,ordered_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`, [kind, kind === 'order' ? await nextOrderNo() : null, body.customer.trim(), body.phone || null, body.address || null,
      body.product || null, total, kind === 'order' ? 'order' : 'quote', body.notes || null, user.id, kind === 'order' ? new Date().toISOString() : null]);
    if (kind === 'order') {
      await insertPayments(r.id, total, await planFor());
      await notify(db, { title: 'הזמנה חדשה', body: `${body.customer.trim()} · ${S.money(total)}`, url: '/#order-' + r.id });
    }
    await audit(db, user.id, kind + '.create', r.id);
    return fullOrder(r.id);
  });
  on('GET', '/api/orders/:id', ({ params }) => fullOrder(+params.id));
  on('PATCH', '/api/orders/:id', async ({ user, body, params }) => {
    need(can.editOrders(user));
    const id = +params.id, o = await orderRow(id);
    if (!o) throw httpError(404, 'לא נמצא');
    for (const f of ['customer', 'phone', 'address', 'product', 'notes', 'total', 'stage']) if (f in body) {
      if (f === 'stage' && S.stageIndex(body.stage) < 0) throw httpError(400, 'שלב לא תקין');
      await db.run(`UPDATE orders SET ${f}=$1, updated_at=${NOW} WHERE id=$2`, [f === 'total' ? Number(body.total) || 0 : body[f], id]);
    }
    if ('total' in body && o.kind === 'order' && Number(body.total) !== o.total) await insertPayments(id, Number(body.total), await planFor());
    if (body.stage && body.stage !== o.stage) {
      await audit(db, user.id, 'order.stage', `${id}:${body.stage}`);
      const due = await db.query('SELECT label, amount FROM payments WHERE order_id=$1 AND trigger_stage=$2 AND paid_at IS NULL', [id, body.stage]);
      for (const p of due) await notify(db, { title: 'תשלום נדרש', body: `${o.customer} #${o.order_no}: ${p.label} ${S.money(p.amount)}`, url: '/#order-' + id });
      if (body.stage === 'drafting') await notify(db, { title: 'הזמנה מחכה לשרטוט', body: `${o.customer} #${o.order_no}`, url: '/#drawings' });
    }
    return fullOrder(id);
  });
  // הצעה מאושרת -> הזמנה בלחיצה אחת
  on('POST', '/api/orders/:id/convert', async ({ user, params, body }) => {
    need(can.editOrders(user));
    const id = +params.id, o = await orderRow(id);
    if (!o) throw httpError(404, 'לא נמצא');
    if (o.kind === 'order') return fullOrder(id);
    await db.run(`UPDATE orders SET kind='order', order_no=$1, stage='order', ordered_at=$2, updated_at=${NOW} WHERE id=$3`, [await nextOrderNo(), new Date().toISOString(), id]);
    await insertPayments(id, o.total, body.plan || await planFor());
    await audit(db, user.id, 'quote.convert', id);
    await notify(db, { title: 'הצעה הפכה להזמנה', body: `${o.customer} · ${S.money(o.total)}`, url: '/#order-' + id });
    return fullOrder(id);
  });
  on('POST', '/api/orders/:id/lost', async ({ user, params }) => {
    need(can.editOrders(user));
    await db.run(`UPDATE orders SET kind='lost', updated_at=${NOW} WHERE id=$1 AND kind='quote'`, [+params.id]);
    return { ok: true };
  });
  on('PUT', '/api/orders/:id/payments', async ({ user, params, body }) => {
    need(can.editOrders(user));
    const o = await orderRow(+params.id);
    if (!o) throw httpError(404, 'לא נמצא');
    const plan = (body.plan || []).map(p => ({ label: String(p.label || 'תשלום'), percent: Number(p.percent) || 0, trigger: p.trigger || null }));
    if (Math.round(plan.reduce((a, p) => a + p.percent, 0)) !== 100) throw httpError(400, 'סכום האחוזים צריך להיות 100');
    await insertPayments(o.id, o.total, plan);
    return fullOrder(o.id);
  });
  on('PATCH', '/api/payments/:id', async ({ user, params, body }) => {
    need(can.editOrders(user));
    const p = await db.one('SELECT * FROM payments WHERE id=$1', [+params.id]);
    if (!p) throw httpError(404, 'לא נמצא');
    if (body.paid === false) await db.run('UPDATE payments SET paid_at=NULL,method=NULL,receipt_no=NULL WHERE id=$1', [p.id]);
    else await db.run('UPDATE payments SET paid_at=$1,method=$2,receipt_no=$3 WHERE id=$4', [body.paid_at || new Date().toISOString().slice(0, 10), body.method || null, body.receipt_no || null, p.id]);
    await audit(db, user.id, 'payment', `${p.id}:${body.paid === false ? 'unpaid' : 'paid'}`);
    return fullOrder(p.order_id);
  });
  on('GET', '/api/payments/open', () => db.query(`SELECT p.*, o.customer, o.order_no, o.stage FROM payments p JOIN orders o ON o.id=p.order_id
    WHERE p.paid_at IS NULL AND o.kind='order' ORDER BY o.order_no, p.seq`));

  // ---------- מסמכים: צילום מהטלפון -> תיקיית הלקוח בדרייב ----------
  const DOC_COLS = 'd.id,d.order_id,d.month,d.doc_type,d.filename,d.mime,d.size,d.drive_file_id,d.drive_status,d.uploaded_by,d.created_at';
  on('GET', '/api/documents', ({ query }) => {
    if (query.order_id) return db.query(`SELECT ${DOC_COLS} FROM documents d WHERE order_id=$1 ORDER BY id DESC`, [+query.order_id]);
    if (query.month) return db.query(`SELECT ${DOC_COLS} FROM documents d WHERE month=$1 ORDER BY id DESC`, [query.month]);
    return db.query(`SELECT ${DOC_COLS}, o.customer, o.order_no FROM documents d LEFT JOIN orders o ON o.id=d.order_id ORDER BY d.id DESC LIMIT 200`);
  });
  on('POST', '/api/documents', async ({ user, body }) => {
    need(can.uploadDocs(user));
    const m = String(body.data || '').match(/^data:([\w.+/-]+);base64,(.+)$/);
    if (!m) throw httpError(400, 'לא התקבל קובץ');
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > MAX_DOC) throw httpError(413, 'הקובץ גדול מ-4MB. אפשר לצלם שוב או לשלוח PDF קטן יותר.');
    const order = body.order_id ? await orderRow(+body.order_id) : null;
    const month = order ? null : (body.month || new Date().toISOString().slice(0, 7));
    const ext = (String(body.filename || '').match(/\.\w{2,5}$/) || ['.jpg'])[0].toLowerCase();
    const filename = `${new Date().toISOString().slice(0, 10)} ${body.doc_type || 'מסמך'}${order ? ` - ${order.customer}` : ''}${ext}`;
    const r = await db.one('INSERT INTO documents(order_id,month,doc_type,filename,mime,size,content,uploaded_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',
      [order?.id ?? null, month, body.doc_type || 'מסמך', filename, m[1], buf.length, buf, user.id]);
    await pushToDrive(r.id).catch(async e => { console.error(e.message); await db.run("UPDATE documents SET drive_status='error' WHERE id=$1", [r.id]); });
    return db.one(`SELECT ${DOC_COLS} FROM documents d WHERE id=$1`, [r.id]);
  });
  on('POST', '/api/documents/:id/retry', async ({ params }) => { await pushToDrive(+params.id); return { ok: true }; });
  // אחרי שבני מחבר את הדרייב: מעלה את כל מה שחיכה
  async function syncDocs() {
    if (!(await drive.driveStatus(db)).connected) return { uploaded: 0, left: Number((await db.one("SELECT COUNT(*) n FROM documents WHERE drive_status<>'uploaded'")).n) };
    const pend = await db.query("SELECT id FROM documents WHERE drive_status<>'uploaded' ORDER BY id LIMIT 10");
    let ok = 0;
    for (const d of pend) { try { await pushToDrive(d.id); ok++; } catch (e) { console.error(e.message); } }
    return { uploaded: ok, left: Number((await db.one("SELECT COUNT(*) n FROM documents WHERE drive_status<>'uploaded'")).n) };
  }
  on('POST', '/api/documents/sync', () => syncDocs());

  async function pushToDrive(docId) {
    if (!(await drive.driveStatus(db)).connected) return; // נשאר "ממתין" עד שבני יחבר את הדרייב
    const d = await db.one('SELECT * FROM documents WHERE id=$1', [docId]);
    if (!d?.content) return;
    let folder;
    if (d.order_id) {
      const o = await orderRow(d.order_id);
      folder = await drive.customerFolder(db, o);
      if (!o.drive_folder_id) await db.run('UPDATE orders SET drive_folder_id=$1 WHERE id=$2', [folder, o.id]);
      if (d.doc_type === 'שרטוט') folder = await drive.findOrCreateFolder(db, 'שרטוטים', folder);
    } else folder = await drive.accountingFolder(db, d.month);
    const f = await drive.uploadFile(db, folder, d.filename, d.mime, Buffer.from(d.content));
    await db.run("UPDATE documents SET drive_file_id=$1, drive_status='uploaded', content=NULL WHERE id=$2", [f.id, docId]);
  }

  // ---------- לידים ----------
  on('GET', '/api/leads', () => db.query('SELECT * FROM leads ORDER BY created_at DESC LIMIT 300'));
  on('POST', '/api/leads', async ({ user, body }) => {
    const l = leads.normalizeLead(body);
    const r = await db.one('INSERT INTO leads(source,name,phone,email,message) VALUES($1,$2,$3,$4,$5) RETURNING id', [body.source || 'phone', l.name, l.phone, l.email, l.message]);
    await audit(db, user.id, 'lead.create', r.id);
    return { id: r.id };
  });
  on('PATCH', '/api/leads/:id', async ({ body, params }) => {
    if (!['new', 'contacted', 'quoted', 'closed', 'irrelevant'].includes(body.status)) throw httpError(400, 'סטטוס לא תקין');
    await db.run('UPDATE leads SET status=$1 WHERE id=$2', [body.status, +params.id]);
    return { ok: true };
  });
  on('POST', '/api/leads/webhook', async ({ body, query }) => {
    const c = leads.leadsConfig();
    if (!c.webhook || query.key !== c.key) throw httpError(401, 'unauthorized');
    const l = leads.normalizeLead(body);
    await db.run('INSERT INTO leads(source,name,phone,email,message,page) VALUES($1,$2,$3,$4,$5,$6)', ['site', l.name, l.phone, l.email, l.message, l.page]);
    await notify(db, { title: 'ליד חדש מהאתר', body: [l.name, l.phone].filter(Boolean).join(' · ') || 'פנייה חדשה', url: '/#leads' });
    return { ok: true };
  }, { public: true });
  on('POST', '/api/leads/sync', async () => {
    if ((await drive.driveStatus(db)).connected) return { added: await pullGmailLeads(db) };
    return { added: await leads.pullElementor(db) };
  });

  // ---------- כספים ויעדים ----------
  on('GET', '/api/finance', async ({ query }) => {
    const year = String(query.year || new Date().getFullYear());
    const q = await db.one("SELECT COALESCE(SUM(total),0) s, COUNT(*) n FROM orders WHERE kind='quote'");
    return {
      year,
      income: await db.query('SELECT * FROM fin_income WHERE month LIKE $1 ORDER BY month,id', [year + '%']),
      expense: await db.query('SELECT * FROM fin_expense WHERE month LIKE $1 ORDER BY month,id', [year + '%']),
      goals: await getSetting(db, 'goals', S.DEFAULT_GOALS),
      openQuotes: { s: Number(q.s), n: Number(q.n) },
      import: await getSetting(db, 'finance_import', null)
    };
  });
  // ייבוא מקובץ האקסל: מחליף את החודשים שהגיעו בקובץ (רק שורות שהגיעו מאקסל)
  on('POST', '/api/finance/import', async ({ user, body }) => {
    const months = (body.months || []).filter(m => /^\d{4}-\d{2}$/.test(m));
    await db.tx(async t => {
      for (const m of months) {
        await t.run("DELETE FROM fin_income WHERE month=$1 AND source='excel'", [m]);
        await t.run("DELETE FROM fin_expense WHERE month=$1 AND source='excel'", [m]);
      }
      for (const r of body.income || [])
        await t.run("INSERT INTO fin_income(month,client,pre_vat,vat,total,payment_no,source) VALUES($1,$2,$3,$4,$5,$6,'excel')", [r.month, r.client, r.pre_vat, r.vat, r.total, r.payment_no || null]);
      for (const r of body.expense || [])
        await t.run("INSERT INTO fin_expense(month,supplier,doc_type,doc_no,doc_date,pre_vat,vat,total,due,method,receipt_no,notes,petty_cash,source) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'excel')",
          [r.month, r.supplier, r.doc_type, r.doc_no, r.doc_date, r.pre_vat, r.vat, r.total, r.due, r.method, r.receipt_no, r.notes, r.petty_cash ?? null]);
    });
    await setSetting(db, 'finance_import', { at: new Date().toISOString(), by: user.name, file: body.filename || null, months });
    await audit(db, user.id, 'finance.import', months.join(','));
    return { ok: true, income: (body.income || []).length, expense: (body.expense || []).length };
  });
  on('POST', '/api/finance/income', async ({ body }) => {
    const total = Number(body.total) || 0, pre = S.round(total / (1 + S.VAT));
    await db.run('INSERT INTO fin_income(month,client,pre_vat,vat,total,payment_no) VALUES($1,$2,$3,$4,$5,$6)', [body.month, body.client || '', pre, S.round(total - pre), total, body.payment_no || null]);
    return { ok: true };
  });
  on('POST', '/api/finance/expense', async ({ body }) => {
    const pre = Number(body.pre_vat) || 0, vat = S.round(pre * S.VAT);
    await db.run('INSERT INTO fin_expense(month,supplier,doc_type,doc_no,doc_date,pre_vat,vat,total,due,method,notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
      [body.month, body.supplier || '', body.doc_type || null, body.doc_no || null, body.doc_date || null, pre, vat, S.round(pre + vat), body.due || null, body.method || null, body.notes || null]);
    return { ok: true };
  });
  on('DELETE', '/api/finance/:type/:id', async ({ params }) => {
    const t = params.type === 'income' ? 'fin_income' : params.type === 'expense' ? 'fin_expense' : null;
    if (!t) throw httpError(400, 'סוג לא תקין');
    await db.run(`DELETE FROM ${t} WHERE id=$1`, [+params.id]);
    return { ok: true };
  });
  on('PUT', '/api/goals', async ({ user, body }) => {
    need(can.editGoals(user), 'רק מנהל יכול לשנות יעדים');
    const g = body.goals;
    if (!g || !Array.isArray(g.ladder) || !Array.isArray(g.savings)) throw httpError(400, 'מבנה יעדים לא תקין');
    await setSetting(db, 'goals', g);
    await audit(db, user.id, 'goals.update');
    return { ok: true };
  });
  on('GET', '/api/settings/payment-plan', () => planFor());
  on('PUT', '/api/settings/payment-plan', async ({ user, body }) => {
    need(can.editGoals(user));
    await setSetting(db, 'payment_plan', body.plan);
    return { ok: true };
  });

  // ---------- דרייב ----------
  on('GET', '/api/drive/connect', async ({ user }) => {
    need(can.manageUsers(user));
    if (!drive.driveConfig().configured) throw httpError(503, 'חסרות הגדרות Google ב-Netlify');
    const state = randomBytes(16).toString('hex');
    await setSetting(db, 'drive_oauth_state', state);
    return { redirect: drive.authUrl(state) };
  });
  on('GET', '/api/drive/callback', async ({ query }) => {
    if (!query.state || query.state !== await getSetting(db, 'drive_oauth_state')) throw httpError(400, 'state');
    await drive.handleCallback(db, query.code);
    await setSetting(db, 'drive_oauth_state', null);
    return { redirect: '/#settings' };
  }, { public: true });
  on('GET', '/api/drive/order/:id', async ({ params }) => {
    const o = await orderRow(+params.id);
    if (!o?.order_no) throw httpError(404, 'לא נמצא');
    const folder = await drive.customerFolder(db, o);
    if (!o.drive_folder_id) await db.run('UPDATE orders SET drive_folder_id=$1 WHERE id=$2', [folder, o.id]);
    return { folder, link: drive.folderLink(folder), files: await drive.listFolder(db, folder) };
  });

  // ייבוא תיקיות הלקוחות שכבר קיימות בדרייב ("שם - מספר הזמנה") כהזמנות, כדי שאפשר יהיה להעלות אליהן מסמכים
  on('POST', '/api/drive/import-customers', async ({ user }) => {
    need(can.manageUsers(user));
    if (!(await drive.driveStatus(db)).connected) throw httpError(503, 'קודם צריך לחבר את חשבון Google');
    let added = 0, linked = 0;
    for (const f of await drive.existingCustomerFolders(db)) {
      const ex = await db.one('SELECT id, drive_folder_id FROM orders WHERE order_no=$1', [f.order_no]);
      if (ex) { if (!ex.drive_folder_id) { await db.run('UPDATE orders SET drive_folder_id=$1 WHERE id=$2', [f.folder_id, ex.id]); linked++; } continue; }
      await db.run(`INSERT INTO orders(kind,order_no,customer,stage,total,drive_folder_id,notes,created_by,ordered_at) VALUES('order',$1,$2,'order',0,$3,$4,$5,$6)`,
        [f.order_no, f.customer, f.folder_id, 'יובא מהדרייב. צריך להשלים סכום ושלב.', user.id, `${f.year}-01-01T00:00:00Z`]);
      added++;
    }
    await audit(db, user.id, 'drive.import', `${added}/${linked}`);
    return { added, linked };
  });

  // ---------- פריוריטי (קריאה בלבד) ----------
  on('GET', '/api/priority/:entity', ({ params, query }) => priority.readEntity(params.entity, { top: query.top }));

  // ---------- התראות ----------
  on('GET', '/api/push/key', () => ({ key: process.env.VAPID_PUBLIC_KEY || null }));
  on('POST', '/api/push/subscribe', async ({ user, body }) => {
    if (!body?.endpoint) throw httpError(400, 'חסר endpoint');
    await db.run('INSERT INTO push_subs(endpoint,user_id,data) VALUES($1,$2,$3) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id, data=excluded.data', [body.endpoint, user.id, JSON.stringify(body)]);
    return { ok: true };
  });
  on('POST', '/api/push/test', async ({ user }) => ({ sent: await notify(db, { title: 'בדיקת התראה', body: `שלום ${user.name}, ההתראות עובדות`, url: '/' }) }));

  addPasskeyRoutes({ on, db, secure, need });

  // ---------- הרצת בקשה ----------
  handle.syncDocs = syncDocs;
  return handle;
  async function handle({ method, path, query = {}, headers = {}, body = null, ip = '' }) {
    const out = { status: 200, headers: {} };
    try {
      const route = routes.find(r => r.method === method && r.re.test(path));
      if (!route) throw httpError(404, 'לא נמצא');
      const m = path.match(route.re);
      const params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
      const user = await userFromToken(db, readCookie(headers));
      if (!route.public && !user) throw httpError(401, 'צריך להתחבר');
      if (!route.public && method !== 'GET' && !sameOrigin(headers)) throw httpError(403, 'בקשה ממקור לא מוכר');
      const res = await route.handler({ body: body || {}, query, params, user, headers, ip, out });
      if (res && res.redirect && method === 'GET') { out.status = 302; out.headers.Location = res.redirect; return out; }
      out.json = res ?? null;
    } catch (e) {
      if (!e.status) console.error(e);
      out.status = e.status || 500;
      out.json = { error: e.status ? e.message : 'שגיאה בשרת' };
    }
    return out;
  };
}

// הגנה מ-CSRF: בקשות כתיבה רק מאותו אתר
function sameOrigin(headers) {
  const origin = headers.origin;
  if (!origin) return true;
  try { return new URL(origin).host === (headers['x-forwarded-host'] || headers.host); } catch { return false; }
}
