/* מצב תצוגה: כשאין שרת (בתצוגה המקדימה), האפליקציה עובדת מול נתוני דוגמה שנשמרים בדפדפן בלבד.
   כל המספרים כאן הם דוגמה, לא נתונים אמיתיים של נובה. */
(function (g) {
  const S = g.NovaShared;
  const KEY = 'nova-demo-v1';
  const today = new Date();
  const ym = (d = today) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const iso = d => d.toISOString();
  const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return d; };
  const sql = d => iso(d).replace('T', ' ').slice(0, 19);

  function seed() {
    const users = [
      { id: 1, username: 'amit', name: 'עמית', role: 'manager', active: 1 },
      { id: 2, username: 'benny', name: 'בני', role: 'manager', active: 1 },
      { id: 3, username: 'hila', name: 'הילה', role: 'clerk', active: 1 },
      { id: 4, username: 'nir', name: 'ניר', role: 'accountant', active: 1 }
    ];
    const raw = [
      ['אורן שלום', 'שער חשמלי + גדר חזית', 68000, 'production', 'ראשון לציון'],
      ['משפחת כהן', 'מעקה זכוכית למרפסת', 42000, 'drafting', 'נס ציונה'],
      ['דוד לוי', 'פרגולה אלומיניום 5x4', 56000, 'paint', 'רחובות'],
      ['רונית אברהם', 'גדר היקפית 40 מטר', 91000, 'install', 'מודיעין'],
      ['אבי מזרחי', 'שער כניסה + פשפש', 38000, 'advance', 'חולון'],
      ['שירן ביטון', 'מעקה מדרגות פנים', 24000, 'order', 'ראשון לציון'],
      ['משה פרץ', 'פרגולה + הצללה', 73000, 'final', 'גדרה'],
      ['נועה שמעוני', 'שער הזזה חשמלי', 47000, 'done', 'יבנה']
    ];
    const orders = [], payments = [];
    raw.forEach((r, i) => {
      const id = i + 1, stage = r[3];
      const o = { id, kind: 'order', order_no: 190 + i, customer: r[0], phone: '05' + (2 + i) + '-' + (1234567 + i * 1111), address: r[4], product: r[1], total: r[2], stage, notes: '', created_at: sql(daysAgo(40 - i * 4)), ordered_at: iso(daysAgo(38 - i * 4)), updated_at: sql(daysAgo(8 - i)), drive_folder_id: null };
      orders.push(o);
      S.buildPayments(o.total).forEach(p => {
        const si = S.stageIndex(stage), ti = S.stageIndex(p.trigger_stage);
        const paid = si > ti || stage === 'done' || (stage === 'final' && p.seq < 3);
        payments.push({ id: payments.length + 1, order_id: id, ...p, paid_at: paid ? iso(daysAgo(20 - p.seq * 5)).slice(0, 10) : null, method: paid ? 'העברה בנקאית' : null, receipt_no: paid ? String(5000 + payments.length) : null });
      });
    });
    [['גלית רוזן', 'פרגולה לגינה', 52000, 2], ['עומר נחום', 'גדר + שער לחניה', 61000, 1], ['ליאת שגיא', 'מעקות למרפסות (3)', 33000, 5], ['יוסי דהן', 'שער חשמלי', 29000, 9]].forEach((q, i) => {
      orders.push({ id: 20 + i, kind: 'quote', order_no: null, customer: q[0], phone: '054-77' + (10000 + i * 37), address: '', product: q[1], total: q[2], stage: 'quote', notes: '', created_at: sql(daysAgo(q[3])), updated_at: sql(daysAgo(q[3])), ordered_at: null });
    });
    const leads = [
      ['ענבל', '050-1112233', 'מבקשת הצעה לפרגולה', 0], ['רועי', '052-4445566', 'שער חשמלי לחניה', 0], ['אורלי', '053-7778899', 'מעקה לבית פרטי', 1],
      ['קובי', '054-2223344', 'גדר אלומיניום 30 מטר', 3], ['מיכל', '058-9990011', 'שער כניסה', 6], ['אלון', '050-6667788', 'הצללה למרפסת', 12]
    ].map((l, i) => ({ id: i + 1, source: 'site', name: l[0], phone: l[1], email: '', message: l[2], page: '', status: i < 3 ? 'new' : i < 5 ? 'contacted' : 'quoted', created_at: sql(daysAgo(l[3])) }));
    // נתוני כספים לדוגמה לשנה הנוכחית, עד החודש הנוכחי
    const income = [], expense = [];
    const sup = [['אלומיניום ישראל', .42], ['צבעי אבקה בע"מ', .1], ['ברגים ופרזול', .05], ['הובלות דרום', .04], ['חשמל ומנועים', .06], ['שכירות מפעל', .05]];
    for (let m = 0; m <= today.getMonth(); m++) {
      const key = `${today.getFullYear()}-${String(m + 1).padStart(2, '0')}`;
      const base = 300000 + Math.round(Math.sin(m * 1.3) * 60000 + m * 9000);
      const partial = m === today.getMonth() ? Math.min(1, today.getDate() / 28) * 0.9 : 1;
      const n = 8;
      for (let k = 0; k < n; k++) {
        const total = Math.round(base * 1.18 / n * partial * (0.7 + ((k * 37 + m * 13) % 60) / 100) / 100) * 100;
        income.push({ id: income.length + 1, month: key, client: raw[(k + m) % raw.length][0], pre_vat: S.round(total / 1.18), vat: S.round(total - total / 1.18), total, payment_no: String((k % 3) + 1), source: 'demo' });
      }
      sup.forEach(([name, share], k) => {
        const pre = Math.round(base * share * partial * (0.9 + (k % 3) / 10) / 10) * 10;
        expense.push({ id: expense.length + 1, month: key, supplier: name, doc_type: 'חשבונית מס', doc_no: String(1000 + expense.length), pre_vat: pre, vat: S.round(pre * .18), total: S.round(pre * 1.18), method: k % 2 ? 'הוראת קבע' : 'העברה בנקאית', source: 'demo' });
      });
    }
    return { users, orders, payments, documents: [], leads, income, expense, goals: S.DEFAULT_GOALS, plan: S.DEFAULT_PAYMENT_PLAN, me: null, next: 1000, sample: true };
  }

  let st;
  try { st = JSON.parse(localStorage.getItem(KEY)); } catch { st = null; }
  if (!st) st = seed();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} };
  const nid = () => ++st.next;
  const err = (status, message) => Object.assign(new Error(message), { status });
  const find = (arr, id) => { const x = arr.find(x => x.id === +id); if (!x) throw err(404, 'לא נמצא'); return x; };
  const full = id => {
    const o = { ...find(st.orders, id) };
    o.payments = st.payments.filter(p => p.order_id === o.id).sort((a, b) => a.seq - b.seq);
    o.documents = st.documents.filter(d => d.order_id === o.id);
    o.drive_folder_name = o.order_no ? S.driveFolderName(o) : null;
    return o;
  };
  const nextNo = () => Math.max(189, ...st.orders.map(o => o.order_no || 0)) + 1;
  const setPayments = (o, plan) => {
    st.payments = st.payments.filter(p => p.order_id !== o.id || p.paid_at);
    S.buildPayments(o.total, plan).forEach(p => st.payments.push({ id: nid(), order_id: o.id, ...p, paid_at: null }));
  };
  const counts = () => ({
    orders: st.orders.filter(o => o.kind === 'order' && o.stage !== 'done').length,
    quotes: st.orders.filter(o => o.kind === 'quote').length,
    leadsNew: st.leads.filter(l => l.status === 'new').length,
    leadsToday: st.leads.filter(l => l.created_at.slice(0, 10) === sql(today).slice(0, 10)).length,
    drafting: st.orders.filter(o => o.kind === 'order' && o.stage === 'drafting').length,
    paymentsOpen: st.payments.filter(p => !p.paid_at && st.orders.find(o => o.id === p.order_id)?.kind === 'order').length,
    docsPending: st.documents.filter(d => d.drive_status !== 'uploaded').length
  });
  const integ = { drive: { configured: false, connected: false }, priority: { configured: false }, leads: { webhook: false, wordpress: false, gmail: false }, push: { configured: false } };

  const R = [];
  const on = (m, p, f) => R.push([m, new RegExp('^' + p.replace(/:(\w+)/g, '([^/]+)') + '$'), f]);

  on('POST', '/api/login', b => {
    const u = st.users.find(u => u.username === String(b.username || '').trim().toLowerCase() && u.active);
    if (!u || !b.password) throw err(401, 'שם המשתמש או הסיסמה לא נכונים');
    st.me = u.id; return { user: u };
  });
  on('POST', '/api/logout', () => { st.me = null; return { ok: true }; });
  on('GET', '/api/me', () => ({ user: st.users.find(u => u.id === st.me) || null }));
  on('GET', '/api/bootstrap', () => ({ user: st.users.find(u => u.id === st.me), counts: counts(), integrations: integ, demo: true }));
  on('GET', '/api/integrations', () => integ);
  on('GET', '/api/users', () => st.users);
  on('POST', '/api/users', b => {
    if (!/^[a-z0-9._-]{3,32}$/.test(b.username || '')) throw err(400, 'שם משתמש באנגלית, 3–32 תווים');
    if (st.users.some(u => u.username === b.username)) throw err(409, 'שם המשתמש כבר קיים');
    if (!b.password || b.password.length < 8) throw err(400, 'הסיסמה צריכה להיות לפחות 8 תווים');
    const u = { id: nid(), username: b.username, name: b.name, role: b.role, active: 1 }; st.users.push(u); return { id: u.id };
  });
  on('PATCH', '/api/users/:id', (b, [id]) => { const u = find(st.users, id); if ('active' in b) u.active = b.active ? 1 : 0; if (b.role) u.role = b.role; if (b.name) u.name = b.name; return { ok: true }; });
  on('GET', '/api/orders', (b, p, q) => st.orders.filter(o => (!q.kind || o.kind === q.kind) && (!q.stage || o.stage === q.stage) && (!q.q || (o.customer + o.phone + o.order_no).includes(q.q)))
    .map(o => ({ ...o, paid: st.payments.filter(p => p.order_id === o.id && p.paid_at).reduce((a, p) => a + p.amount, 0) })).sort((a, b) => b.updated_at.localeCompare(a.updated_at)));
  on('POST', '/api/orders', b => {
    if (!String(b.customer || '').trim()) throw err(400, 'חסר שם לקוח');
    const kind = b.kind === 'order' ? 'order' : 'quote';
    const o = { id: nid(), kind, order_no: kind === 'order' ? nextNo() : null, customer: b.customer.trim(), phone: b.phone, address: b.address, product: b.product, total: +b.total || 0, stage: kind === 'order' ? 'order' : 'quote', notes: b.notes, created_at: sql(new Date()), updated_at: sql(new Date()), ordered_at: kind === 'order' ? iso(new Date()) : null };
    st.orders.push(o); if (kind === 'order') setPayments(o, st.plan); return full(o.id);
  });
  on('GET', '/api/orders/:id', (b, [id]) => full(id));
  on('PATCH', '/api/orders/:id', (b, [id]) => {
    const o = find(st.orders, id), old = o.total;
    for (const f of ['customer', 'phone', 'address', 'product', 'notes', 'stage']) if (f in b) o[f] = b[f];
    if ('total' in b) { o.total = +b.total || 0; if (o.kind === 'order' && o.total !== old) setPayments(o, st.plan); }
    o.updated_at = sql(new Date()); return full(id);
  });
  on('POST', '/api/orders/:id/convert', (b, [id]) => {
    const o = find(st.orders, id);
    if (o.kind !== 'order') { Object.assign(o, { kind: 'order', order_no: nextNo(), stage: 'order', ordered_at: iso(new Date()), updated_at: sql(new Date()) }); setPayments(o, b.plan || st.plan); }
    return full(id);
  });
  on('POST', '/api/orders/:id/lost', (b, [id]) => { find(st.orders, id).kind = 'lost'; return { ok: true }; });
  on('PUT', '/api/orders/:id/payments', (b, [id]) => {
    if (Math.round(b.plan.reduce((a, p) => a + (+p.percent || 0), 0)) !== 100) throw err(400, 'סכום האחוזים צריך להיות 100');
    setPayments(find(st.orders, id), b.plan); return full(id);
  });
  on('PATCH', '/api/payments/:id', (b, [id]) => {
    const p = find(st.payments, id);
    if (b.paid === false) Object.assign(p, { paid_at: null, method: null, receipt_no: null });
    else Object.assign(p, { paid_at: b.paid_at || iso(new Date()).slice(0, 10), method: b.method, receipt_no: b.receipt_no });
    return full(p.order_id);
  });
  on('GET', '/api/payments/open', () => st.payments.filter(p => !p.paid_at).map(p => { const o = st.orders.find(o => o.id === p.order_id); return o && o.kind === 'order' ? { ...p, customer: o.customer, order_no: o.order_no, stage: o.stage } : null; }).filter(Boolean));
  on('GET', '/api/documents', (b, p, q) => st.documents.filter(d => !q.order_id || d.order_id === +q.order_id).map(d => { const o = st.orders.find(o => o.id === d.order_id); return { ...d, customer: o?.customer, order_no: o?.order_no }; }).reverse());
  on('POST', '/api/documents', b => {
    const o = b.order_id ? find(st.orders, b.order_id) : null;
    const d = { id: nid(), order_id: o?.id || null, month: o ? null : b.month, doc_type: b.doc_type, filename: `${iso(new Date()).slice(0, 10)} ${b.doc_type}${o ? ' - ' + o.customer : ''}`, size: Math.round((b.data || '').length * .75), drive_status: 'pending', created_at: sql(new Date()) };
    st.documents.push(d); return d; // בתצוגה לא שומרים את הקובץ עצמו
  });
  on('GET', '/api/leads', () => [...st.leads].sort((a, b) => b.created_at.localeCompare(a.created_at)));
  on('POST', '/api/leads', b => { st.leads.push({ id: nid(), source: b.source || 'phone', name: b.name, phone: b.phone, message: b.message, status: 'new', created_at: sql(new Date()) }); return { ok: true }; });
  on('PATCH', '/api/leads/:id', (b, [id]) => { find(st.leads, id).status = b.status; return { ok: true }; });
  on('POST', '/api/leads/sync', () => { throw err(503, 'חיבור האתר יוגדר אחרי המעבר לשרת החדש'); });
  on('GET', '/api/finance', (b, p, q) => {
    const y = String(q.year || today.getFullYear());
    const quotes = st.orders.filter(o => o.kind === 'quote');
    return { year: y, income: st.income.filter(r => r.month.startsWith(y)), expense: st.expense.filter(r => r.month.startsWith(y)), goals: st.goals, openQuotes: { s: quotes.reduce((a, o) => a + o.total, 0), n: quotes.length }, import: st.importInfo || null, sample: st.sample };
  });
  on('POST', '/api/finance/import', b => {
    if (st.sample) { st.income = []; st.expense = []; st.sample = false; }
    st.income = st.income.filter(r => !(b.months.includes(r.month) && r.source === 'excel')).concat(b.income.map(r => ({ ...r, id: nid(), source: 'excel' })));
    st.expense = st.expense.filter(r => !(b.months.includes(r.month) && r.source === 'excel')).concat(b.expense.map(r => ({ ...r, id: nid(), source: 'excel' })));
    st.importInfo = { at: iso(new Date()), file: b.filename, months: b.months, by: st.users.find(u => u.id === st.me)?.name };
    return { ok: true, income: b.income.length, expense: b.expense.length };
  });
  on('POST', '/api/finance/income', b => { const t = +b.total || 0; st.income.push({ id: nid(), month: b.month, client: b.client, total: t, pre_vat: S.round(t / 1.18), vat: S.round(t - t / 1.18), payment_no: b.payment_no, source: 'app' }); return { ok: true }; });
  on('POST', '/api/finance/expense', b => { const pre = +b.pre_vat || 0; st.expense.push({ id: nid(), month: b.month, supplier: b.supplier, doc_type: b.doc_type, pre_vat: pre, vat: S.round(pre * .18), total: S.round(pre * 1.18), method: b.method, source: 'app' }); return { ok: true }; });
  on('DELETE', '/api/finance/:type/:id', (b, [t, id]) => { const k = t === 'income' ? 'income' : 'expense'; st[k] = st[k].filter(r => r.id !== +id); return { ok: true }; });
  on('PUT', '/api/goals', b => { st.goals = b.goals; return { ok: true }; });
  on('GET', '/api/settings/payment-plan', () => st.plan);
  on('PUT', '/api/settings/payment-plan', b => { st.plan = b.plan; return { ok: true }; });
  on('POST', '/api/push/subscribe', () => ({ ok: true }));

  async function request(method, path, body) {
    const u = new URL(path, 'http://demo');
    const r = R.find(([m, re]) => m === method && re.test(u.pathname));
    if (!r) throw err(404, 'לא זמין בתצוגה');
    const user = st.users.find(x => x.id === st.me);
    if (!user && !/login|me$/.test(u.pathname)) throw err(401, 'צריך להתחבר');
    await new Promise(res => setTimeout(res, 60));
    const out = r[2](body || {}, u.pathname.match(r[1]).slice(1), Object.fromEntries(u.searchParams));
    save();
    return JSON.parse(JSON.stringify(out ?? null));
  }
  g.NovaDemo = { request, reset() { st = seed(); save(); } };
})(typeof globalThis !== 'undefined' ? globalThis : window);
