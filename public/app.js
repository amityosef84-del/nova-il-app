/* נובה – מערכת ניהול. אפליקציית עמוד אחד, בלי ספריות. */
{
const S = window.NovaShared, X = window.NovaXlsx;
const $ = s => document.querySelector(s);
const app = $('#app');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = S.money;
const LOGO = document.getElementById('logo').innerHTML;
let DEMO = !!window.NOVA_DEMO;
let me = null, boot = null;

// ---------- אייקונים ----------
const I = {
  order: '<path d="M3 7l9-4 9 4-9 4zM3 7v10l9 4 9-4V7M12 11v10"/>',
  quote: '<path d="M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6"/>',
  lead: '<path d="M4 19V9M10 19V5M16 19v-7M22 19H2"/>',
  draw: '<path d="M3 21l3-1 12-12-2-2L4 18zM14 6l2 2M15 3l6 6"/>',
  pay: '<path d="M3 6h18v12H3zM3 10h18M7 15h4"/>',
  doc: '<path d="M4 7h4l2-3h4l2 3h4v12H4zM12 17a4 4 0 100-8 4 4 0 000 8z"/>',
  cash: '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  users: '<path d="M9 11a4 4 0 100-8 4 4 0 000 8zM2 21c0-4 3-6 7-6s7 2 7 6M17 11a3 3 0 100-6M18 15c2 1 4 2 4 6"/>',
  gear: '<path d="M12 15a3 3 0 100-6 3 3 0 000 6zM19 12l2-1-1-3-2 .3-1.4-1.4.3-2-3-1-1 2h-2l-1-2-3 1 .3 2L5.3 7.3 3.3 7 2.3 10l2 1v2l-2 1 1 3 2-.3 1.4 1.4-.3 2 3 1 1-2h2l1 2 3-1-.3-2 1.4-1.4 2 .3 1-3-2-1z"/>',
  face: '<path d="M4 8V5a1 1 0 011-1h3M16 4h3a1 1 0 011 1v3M20 16v3a1 1 0 01-1 1h-3M8 20H5a1 1 0 01-1-1v-3M9 9v1M15 9v1M12 9v4h-1M9 16c2 1.5 4 1.5 6 0"/>',
  out: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>',
  plus: '<path d="M12 5v14M5 12h14"/>'
};
const ic = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[k]}</svg>`;

// ---------- תקשורת עם השרת (או עם מצב התצוגה) ----------
async function api(method, path, body) {
  if (DEMO) return window.NovaDemo.request(method, path, body);
  const r = await fetch(path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'שגיאה'), { status: r.status });
  return j;
}
const GET = p => api('GET', p), POST = (p, b) => api('POST', p, b || {}), PATCH = (p, b) => api('PATCH', p, b), PUT = (p, b) => api('PUT', p, b), DEL = p => api('DELETE', p);

function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 2600); }
async function run(fn, okMsg) {
  try { const r = await fn(); if (okMsg) toast(okMsg); return r; }
  catch (e) { if (e.status === 401) { me = null; go('login'); } toast(e.message || 'שגיאה'); throw e; }
}

// ---------- חלון צף (במקום alert/confirm) ----------
function sheet(html, onMount) {
  const bg = document.createElement('div');
  bg.className = 'sheet-bg';
  bg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><button class="ico-btn x" data-x aria-label="סגירה">✕</button>${html}</div>`;
  document.body.append(bg);
  const close = () => bg.remove();
  bg.addEventListener('click', e => { if (e.target === bg || e.target.closest('[data-x]')) close(); });
  onMount?.(bg.querySelector('.sheet'), close);
  bg.querySelector('input,select,textarea')?.focus();
  return close;
}
function confirmSheet(text, yes = 'כן') {
  return new Promise(res => sheet(`<h2>${esc(text)}</h2><div class="btns"><button class="btn" data-y>${esc(yes)}</button><button class="btn ol" data-x>ביטול</button></div>`,
    (el, close) => { el.querySelector('[data-y]').onclick = () => { close(); res(true); }; el.parentElement.addEventListener('click', e => { if (e.target.closest('[data-x]') || e.target === el.parentElement) res(false); }); }));
}
const formData = f => Object.fromEntries(new FormData(f));

// ---------- ניווט ----------
const ROUTES = {};
function go(r) { if (location.hash !== '#' + r) location.hash = r; else render(); }
addEventListener('hashchange', () => render());

async function render() {
  const h = (location.hash.slice(1) || 'home');
  if (!me && h !== 'login') { const r = await GET('/api/me').catch(() => ({})); me = r.user || null; if (!me) return go('login'); }
  const [name, arg] = h.split('-');
  const view = ROUTES[name] || ROUTES.home;
  window.scrollTo(0, 0);
  try { await view(arg); } catch (e) { if (e.status === 401) { me = null; return go('login'); } app.innerHTML = shell(`<p class="empty">${esc(e.message)}</p>`); }
}

function shell(body, { back = true, title = '' } = {}) {
  return `${DEMO ? '<div class="demo">תצוגה עם נתוני דוגמה. שום דבר כאן לא נשמר בשרת.</div>' : ''}
  <header class="hd"><div data-home aria-label="למסך הבית" role="link" tabindex="0">${LOGO}</div>
  <div class="who"><div data-me role="button" tabindex="0" style="cursor:pointer"><b>${esc(me?.name)}</b>${esc(S.ROLES[me?.role] || '')}</div><button class="ico-btn" data-logout aria-label="יציאה">${ic('out')}</button></div></header>
  ${back ? '<button class="back" data-back>חזרה</button>' : ''}${title ? `<h1>${title}</h1>` : ''}${body}`;
}
app.addEventListener('click', async e => {
  if (e.target.closest('[data-home]')) return go('home');
  if (e.target.closest('[data-back]')) return history.length > 1 ? history.back() : go('home');
  if (e.target.closest('[data-me]')) return accountSheet();
  if (e.target.closest('[data-logout]')) { await POST('/api/logout').catch(() => {}); me = null; return go('login'); }
  const t = e.target.closest('[data-go]'); if (t) go(t.dataset.go);
});

// ---------- כניסה ----------
ROUTES.login = async () => {
  if (!DEMO) { const st = await GET('/api/setup').catch(() => null); if (st?.needed) return setupView(st); }
  app.innerHTML = `<div class="login">${LOGO}<div class="panel">
    <h1 class="center">מערכת <b>ניהול</b></h1>
    <form id="lf"><label for="lu">שם משתמש</label><input id="lu" name="username" autocomplete="username" autocapitalize="none" required>
    <label for="lp">סיסמה</label><input id="lp" name="password" type="password" autocomplete="current-password" required>
    <label class="check" for="lr"><input id="lr" name="remember" type="checkbox" checked> זכור אותי במכשיר הזה</label>
    <div class="btns"><button class="btn wide">כניסה</button></div></form>
    ${passkeySupported() ? `<button class="btn ol wide face" id="faceid" style="margin-top:12px">${ic('face')} סקור אותי</button>
    <p class="note center">כניסה בזיהוי פנים, אחרי שהפעלת אותה פעם אחת במכשיר הזה.</p>` : ''}
    ${DEMO ? `<p class="note center">בתצוגה: שם משתמש amit, benny, hila או nir, וכל סיסמה.</p>` : ''}
  </div><p class="note center">משתמשים נפתחים רק על ידי מנהל.</p></div>`;
  $('#lf').onsubmit = async e => {
    e.preventDefault();
    const r = await run(() => POST('/api/login', { ...formData(e.target), remember: $('#lr').checked }));
    me = r.user; go('home');
  };
  $('#faceid') && ($('#faceid').onclick = passkeyLogin);
};

// ---------- זיהוי פנים (Passkeys) ----------
const b64u = { to: buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  from: s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0)) };
function passkeySupported() { return !DEMO && !!window.PublicKeyCredential && !!navigator.credentials; }
async function passkeyLogin() {
  if (!passkeySupported()) return toast(DEMO ? 'בתצוגה אין זיהוי פנים' : 'המכשיר הזה לא תומך בזיהוי פנים');
  try {
    const { options: o, ticket } = await POST('/api/passkey/login/options');
    const cred = await navigator.credentials.get({ publicKey: { challenge: b64u.from(o.challenge), rpId: o.rpId, timeout: o.timeout, userVerification: o.userVerification, allowCredentials: (o.allowCredentials || []).map(c => ({ ...c, id: b64u.from(c.id) })) } });
    const r = cred.response;
    const response = { id: cred.id, rawId: b64u.to(cred.rawId), type: cred.type, clientExtensionResults: cred.getClientExtensionResults?.() || {}, authenticatorAttachment: cred.authenticatorAttachment || undefined,
      response: { clientDataJSON: b64u.to(r.clientDataJSON), authenticatorData: b64u.to(r.authenticatorData), signature: b64u.to(r.signature), userHandle: r.userHandle ? b64u.to(r.userHandle) : undefined } };
    const res = await run(() => POST('/api/passkey/login/verify', { ticket, response }));
    me = res.user; go('home');
  } catch (e) { if (e?.name === 'NotAllowedError') toast('הזיהוי בוטל. אפשר להיכנס עם סיסמה.'); else if (!e?.status) toast('לא הצלחתי לזהות: ' + (e?.message || '')); }
}
async function passkeyRegister() {
  try {
    const { options: o, ticket } = await POST('/api/passkey/register/options');
    const cred = await navigator.credentials.create({ publicKey: { ...o, challenge: b64u.from(o.challenge), user: { ...o.user, id: b64u.from(o.user.id) }, excludeCredentials: (o.excludeCredentials || []).map(c => ({ ...c, id: b64u.from(c.id) })) } });
    const r = cred.response;
    const response = { id: cred.id, rawId: b64u.to(cred.rawId), type: cred.type, clientExtensionResults: cred.getClientExtensionResults?.() || {}, authenticatorAttachment: cred.authenticatorAttachment || undefined,
      response: { clientDataJSON: b64u.to(r.clientDataJSON), attestationObject: b64u.to(r.attestationObject), transports: r.getTransports?.() || [] } };
    const device = /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : /Android/.test(navigator.userAgent) ? 'Android' : /Mac/.test(navigator.userAgent) ? 'Mac' : 'מחשב';
    await run(() => POST('/api/passkey/register/verify', { ticket, response, device }), 'זיהוי הפנים הופעל במכשיר הזה');
    try { localStorage.setItem('nova-passkey', '1'); } catch {}
    return true;
  } catch (e) {
    if (e?.name === 'InvalidStateError') { try { localStorage.setItem('nova-passkey', '1'); } catch {} toast('זיהוי הפנים כבר פעיל במכשיר הזה'); return true; }
    if (e?.name === 'NotAllowedError') toast('ההפעלה בוטלה'); else if (!e?.status) toast('לא הצלחתי להפעיל: ' + (e?.message || ''));
    return false;
  }
}
const lsGet = k => { try { return localStorage.getItem(k); } catch { return null; } };

// הקמה ראשונה: פתיחת המנהל הראשון עם קוד ההקמה שהוגדר ב-Netlify
function setupView(st) {
  app.innerHTML = `<div class="login">${LOGO}<div class="panel"><h1 class="center">הקמת <b>המערכת</b></h1>
    ${st.enabled ? `<p class="sub center">עוד אין משתמשים. פותחים כאן את המנהל הראשון, ואת השאר מוסיפים אחר כך ממסך ניהול משתמשים.</p>
    <form id="sf"><label for="s0">קוד הקמה (מההגדרות ב-Netlify)</label><input id="s0" name="key" type="text" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" dir="ltr" required>
    <label for="s1">השם שלך</label><input id="s1" name="name" required><label for="s2">שם משתמש (באנגלית)</label><input id="s2" name="username" autocapitalize="none" required pattern="[a-z0-9._-]{3,32}">
    <label for="s3">סיסמה (לפחות 8 תווים)</label><input id="s3" name="password" type="password" autocomplete="new-password" minlength="8" required>
    <div class="btns"><button class="btn wide">פתיחת המנהל הראשון</button></div></form>` : '<p class="sub center">כדי להתחיל צריך להגדיר SETUP_KEY בהגדרות של Netlify.</p>'}</div></div>`;
  $('#sf') && ($('#sf').onsubmit = async e => { e.preventDefault(); const r = await run(() => POST('/api/setup', formData(e.target)), 'המנהל הראשון נפתח'); me = r.user; go('home'); });
}

// "החשבון שלי": זיהוי פנים במכשירים, ויציאה
async function accountSheet() {
  const keys = DEMO ? [] : await GET('/api/passkeys').catch(() => []);
  sheet(`<h2>${esc(me.name)}</h2><p class="sub">${esc(me.username)} · ${esc(S.ROLES[me.role])}</p>
    <h3>כניסה בזיהוי פנים</h3>
    <div class="list">${keys.map(k => `<div class="row"><div class="main"><div class="t">${esc(k.device || 'מכשיר')}</div><div class="s">נוסף ${esc(String(k.created_at).slice(0, 10))}${k.last_used ? ' · שימוש אחרון ' + esc(String(k.last_used).slice(0, 10)) : ''}</div></div><div class="end"><button class="btn ol sm" data-pkdel="${esc(k.id)}">הסרה</button></div></div>`).join('') || '<p class="empty">עוד לא הופעל באף מכשיר</p>'}</div>
    ${passkeySupported() ? '<div class="btns"><button class="btn" id="pkadd">הפעלה במכשיר הזה</button></div>' : '<p class="note">המכשיר הזה לא תומך בזיהוי פנים.</p>'}
    <div class="btns"><button class="btn danger" data-logout2>יציאה מהמערכת</button></div>`, (el, close) => {
    el.querySelector('#pkadd') && (el.querySelector('#pkadd').onclick = async () => { if (await passkeyRegister()) { close(); accountSheet(); } });
    el.querySelectorAll('[data-pkdel]').forEach(b => b.onclick = async () => { await run(() => DEL('/api/passkeys/' + encodeURIComponent(b.dataset.pkdel)), 'הוסר'); try { localStorage.removeItem('nova-passkey'); } catch {} close(); accountSheet(); });
    el.querySelector('[data-logout2]').onclick = async () => { await POST('/api/logout').catch(() => {}); me = null; close(); go('login'); };
  });
}

// ---------- מסך הבית ----------
// ברכה לפי השעה בישראל
function greeting(d = new Date()) {
  const h = +new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Jerusalem' }).format(d);
  return h >= 5 && h < 12 ? 'בוקר טוב' : h >= 12 && h < 17 ? 'צהריים טובים' : 'ערב טוב';
}
ROUTES.home = async () => {
  boot = await GET('/api/bootstrap');
  const c = boot.counts, mgr = me.role === 'manager';
  const tiles = [
    ['orders', 'order', 'הזמנות', `${c.orders} פתוחות · סטטוס לכל פרויקט`, c.orders, true],
    ['quotes', 'quote', 'הצעות מחיר', 'הפיכה להזמנה בלחיצה', c.quotes],
    ['leads', 'lead', 'לידים מהאתר', `${c.leadsToday} היום`, c.leadsNew],
    ['drawings', 'draw', 'שרטוטים', `${c.drafting} בשלב שרטוט`, 0],
    ['payments', 'pay', 'שלבי תשלום', `${c.paymentsOpen} תשלומים פתוחים`, 0],
    ['docs', 'doc', 'מסמכים וקבלות', 'צילום מהטלפון ישר לדרייב', c.docsPending],
    ['finance', 'cash', 'תזרים ויעדים', 'הכנסות, הוצאות ומה נשאר לסגור', 0],
    ['chat', 'chat', "צ'אט עם המערכת", 'לשאול ולקבל הסבר', 0],
    ...(mgr ? [['users', 'users', 'ניהול משתמשים', 'פתיחת משתמש ותפקיד', 0], ['settings', 'gear', 'חיבורים והגדרות', 'דרייב, פריוריטי, אתר', 0]] : [])
  ];
  app.innerHTML = shell(`<h1>${greeting()}, <b>${esc(String(me.name).trim().split(/\s+/)[0])}</b></h1><p class="sub">${new Date().toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
    <div class="hero" data-go="finance" role="link" style="cursor:pointer">
      <div class="stat"><div class="n">${c.orders}</div><div class="t">הזמנות בעבודה</div></div>
      <div class="stat"><div class="n">${c.quotes}</div><div class="t">הצעות פתוחות</div></div>
      <div class="stat"><div class="n">${c.leadsNew}</div><div class="t">לידים חדשים</div></div></div>
    ${passkeySupported() && !lsGet('nova-passkey') && !lsGet('nova-passkey-later') ? `<div class="card stone" id="pkcard"><div class="ttl-row"><h3>כניסה עם זיהוי פנים</h3>${ic('face').replace('<svg', '<svg width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6"')}</div>
      <p class="s">בפעם הבאה נכנסים במבט אחד, בלי סיסמה. באייפון זה עובד הכי טוב מהאפליקציה שעל מסך הבית.</p>
      <div class="btns"><button class="btn sm" id="pkon">הפעלה במכשיר הזה</button><button class="btn ol sm" id="pkno">לא עכשיו</button></div></div>` : ''}
    <div class="grid">${tiles.map(([r, k, t, s, n, main]) => `<button class="tile${main ? ' main' : ''}" data-go="${r}"><div class="ic">${ic(k)}</div><div><b>${t}</b><span>${esc(s)}</span></div>${n ? `<i class="badge">${n}</i>` : ''}</button>`).join('')}</div>
    <div class="ft">נובה · שערים, גדרות ופרגולות</div>`, { back: false });
  $('#pkon') && ($('#pkon').onclick = async () => { if (await passkeyRegister()) $('#pkcard').remove(); });
  $('#pkno') && ($('#pkno').onclick = () => { try { localStorage.setItem('nova-passkey-later', '1'); } catch {} $('#pkcard').remove(); toast('אפשר להפעיל אחר כך בלחיצה על השם שלך למעלה'); });
};

// ---------- הזמנות ----------
const stagePill = o => `<span class="pill${o.stage === 'done' ? '' : ' dark'}">${esc(S.stageLabel(o.stage))}</span>`;
let ordersFilter = '';
ROUTES.orders = async () => {
  const rows = await GET('/api/orders?kind=order' + (ordersFilter ? '&stage=' + ordersFilter : ''));
  const stages = S.STAGES.filter(s => s.key !== 'quote');
  app.innerHTML = shell(`<input class="search" id="q" placeholder="חיפוש לפי לקוח, טלפון או מספר הזמנה" aria-label="חיפוש">
    <div class="chips">${[['', 'הכול'], ...stages.map(s => [s.key, s.label])].map(([k, l]) => `<button data-f="${k}" aria-pressed="${ordersFilter === k}">${l}</button>`).join('')}</div>
    <div class="list" id="ol">${orderRows(rows)}</div>
    <button class="btn fab" id="new">הזמנה חדשה</button>`, { title: 'הזמנות' });
  app.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { ordersFilter = b.dataset.f; ROUTES.orders(); });
  $('#q').oninput = e => { const v = e.target.value.trim(); $('#ol').innerHTML = orderRows(rows.filter(o => !v || `${o.customer} ${o.phone} ${o.order_no}`.includes(v))); };
  $('#new').onclick = () => orderForm('order');
};
function orderRows(rows) {
  if (!rows.length) return '<p class="empty">אין כאן הזמנות</p>';
  return rows.map(o => `<div class="row click" data-go="order-${o.id}"><div class="main"><div class="t">${esc(o.customer)} <span class="s">#${esc(o.order_no)}</span></div>
    <div class="s">${esc(o.product || '')}</div><div class="mini"><i style="width:${o.total ? Math.min(100, Math.round(o.paid / o.total * 100)) : 0}%"></i></div></div>
    <div class="end">${stagePill(o)}<div class="s">${money(o.paid)} / ${money(o.total)}</div></div></div>`).join('');
}
function orderForm(kind, o = {}) {
  sheet(`<h2>${o.id ? 'עריכה' : kind === 'order' ? 'הזמנה חדשה' : 'הצעת מחיר חדשה'}</h2><form id="of">
    <label for="f1">שם הלקוח</label><input id="f1" name="customer" required value="${esc(o.customer)}">
    <div class="two"><div><label for="f2">טלפון</label><input id="f2" name="phone" type="tel" value="${esc(o.phone)}"></div>
    <div><label for="f3">עיר / כתובת</label><input id="f3" name="address" value="${esc(o.address)}"></div></div>
    <label for="f4">מה מזמינים</label><input id="f4" name="product" placeholder="שער, גדר, מעקה, פרגולה…" value="${esc(o.product)}">
    <label for="f5">סכום כולל מע"מ</label><input id="f5" name="total" type="number" inputmode="decimal" min="0" step="1" value="${esc(o.total)}">
    <label for="f6">הערות</label><textarea id="f6" name="notes">${esc(o.notes)}</textarea>
    <div class="btns"><button class="btn wide">שמירה</button></div></form>`, (el, close) => {
    el.querySelector('#of').onsubmit = async e => {
      e.preventDefault();
      const d = formData(e.target);
      const r = o.id ? await run(() => PATCH('/api/orders/' + o.id, d), 'נשמר') : await run(() => POST('/api/orders', { ...d, kind }), kind === 'order' ? 'ההזמנה נפתחה' : 'ההצעה נשמרה');
      close();
      if (o.id) return render();
      go(r.kind === 'order' ? 'order-' + r.id : 'quotes');
    };
  });
}

ROUTES.order = async id => {
  const o = await GET('/api/orders/' + id);
  const si = S.stageIndex(o.stage), next = S.STAGES[si + 1];
  const paid = o.payments.filter(p => p.paid_at).reduce((a, p) => a + p.amount, 0);
  const canEdit = me.role !== 'accountant';
  app.innerHTML = shell(`<h1>${esc(o.customer)}</h1><p class="sub">${o.order_no ? `הזמנה #${esc(o.order_no)} · ` : ''}${esc(o.product || '')}</p>
    <div class="card stone"><div class="ttl-row"><h3>סטטוס הפרויקט</h3><b>${esc(S.stageLabel(o.stage))}</b></div>
      <div class="steps">${S.STAGES.map((s, i) => `<button data-stage="${s.key}" class="${i < si ? 'done' : i === si ? 'cur' : ''}" ${canEdit ? '' : 'disabled'}><i></i>${s.label}</button>`).join('')}</div>
      ${canEdit && next ? `<div class="btns"><button class="btn sm" data-stage="${next.key}">העבר ל${esc(next.label)}</button></div>` : ''}</div>
    <div class="card"><div class="kv"><span>טלפון</span>${o.phone ? `<a href="tel:${esc(o.phone)}">${esc(o.phone)}</a>` : '—'}</div>
      <div class="kv"><span>כתובת</span>${esc(o.address || '—')}</div><div class="kv"><span>סכום כולל מע"מ</span><b>${money(o.total)}</b></div>
      <div class="kv"><span>שולם</span>${money(paid)} (${o.total ? Math.round(paid / o.total * 100) : 0}%)</div>
      ${o.drive_folder_name ? `<div class="kv"><span>תיקייה בדרייב</span>${esc(o.drive_folder_name)}</div>` : ''}
      ${o.notes ? `<p class="s">${esc(o.notes)}</p>` : ''}${canEdit ? '<div class="btns"><button class="btn ol sm" id="edit">עריכת פרטים</button></div>' : ''}</div>
    <div class="ttl-row"><h2>שלבי תשלום</h2>${canEdit ? '<button class="btn ol sm" id="plan">שינוי חלוקה</button>' : ''}</div>
    <div class="list">${o.payments.map(p => payRow(p, o)).join('') || '<p class="empty">אין תשלומים</p>'}</div>
    <div class="ttl-row"><h2>מסמכים ושרטוטים</h2><button class="btn ol sm" id="up">צילום / העלאה</button></div>
    <div class="list">${o.documents.map(docRow).join('') || '<p class="empty">עוד אין מסמכים להזמנה הזו</p>'}</div>`, { title: '' });
  app.querySelectorAll('[data-stage]').forEach(b => b.onclick = async () => { await run(() => PATCH('/api/orders/' + o.id, { stage: b.dataset.stage }), 'הסטטוס עודכן'); ROUTES.order(id); });
  app.querySelectorAll('[data-pay]').forEach(b => b.onclick = () => payForm(o.payments.find(p => p.id === +b.dataset.pay), () => ROUTES.order(id)));
  $('#edit') && ($('#edit').onclick = () => orderForm(o.kind, o));
  $('#plan') && ($('#plan').onclick = () => planForm(o.payments.map(p => ({ label: p.label, percent: p.percent, trigger: p.trigger_stage })), async plan => { await run(() => PUT(`/api/orders/${o.id}/payments`, { plan }), 'החלוקה עודכנה'); ROUTES.order(id); }));
  $('#up').onclick = () => uploadForm({ order_id: o.id, after: () => ROUTES.order(id) });
};
function payDue(p, o) { return !p.paid_at && p.trigger_stage && S.stageIndex(o.stage) >= S.stageIndex(p.trigger_stage); }
function payRow(p, o) {
  const due = payDue(p, o);
  return `<div class="row"><div class="main"><div class="t">${esc(p.seq)}. ${esc(p.label)}</div><div class="s">${p.percent ? esc(p.percent) + '% · ' : ''}${p.trigger_stage ? 'בשלב ' + esc(S.stageLabel(p.trigger_stage)) : ''}${p.paid_at ? ` · שולם ${esc(p.paid_at)}${p.method ? ' · ' + esc(p.method) : ''}` : ''}</div></div>
    <div class="end"><b>${money(p.amount)}</b><div>${me.role === 'accountant' ? (p.paid_at ? '<span class="pill">שולם</span>' : '') : `<button class="btn ${p.paid_at ? 'ol' : ''} sm" data-pay="${p.id}">${p.paid_at ? 'שולם ✓' : due ? 'לסמן ששולם' : 'סימון תשלום'}</button>`}</div>${due ? '<span class="pill warn">נדרש עכשיו</span>' : ''}</div></div>`;
}
function payForm(p, after) {
  const METHODS = ['העברה בנקאית', "צ'ק", 'כרטיס אשראי', 'מזומן', 'אחר'];
  sheet(`<h2>${esc(p.label)} · ${money(p.amount)}</h2>${p.paid_at ? `<p class="sub">סומן כשולם ב־${esc(p.paid_at)}</p><div class="btns"><button class="btn danger" id="unpay">ביטול סימון התשלום</button></div>` : `<form id="pf">
    <div class="two"><div><label for="p1">תאריך תשלום</label><input id="p1" name="paid_at" type="date" value="${new Date().toLocaleDateString('en-CA')}"></div>
    <div><label for="p2">אמצעי תשלום</label><select id="p2" name="method">${METHODS.map(m => `<option>${m}</option>`).join('')}</select></div></div>
    <label for="p3">מספר קבלה (לא חובה)</label><input id="p3" name="receipt_no" inputmode="numeric">
    <div class="btns"><button class="btn wide">סימון ששולם</button></div></form>`}`, (el, close) => {
    el.querySelector('#pf') && (el.querySelector('#pf').onsubmit = async e => { e.preventDefault(); await run(() => PATCH('/api/payments/' + p.id, formData(e.target)), 'התשלום נרשם'); close(); after(); });
    el.querySelector('#unpay') && (el.querySelector('#unpay').onclick = async () => { await run(() => PATCH('/api/payments/' + p.id, { paid: false }), 'הסימון בוטל'); close(); after(); });
  });
}
function planForm(plan, save) {
  const row = (p, i) => `<div class="two" data-r><div><label>שם התשלום ${i + 1}</label><input name="label" value="${esc(p.label)}"></div><div class="two"><div><label>אחוז</label><input name="percent" type="number" min="0" max="100" value="${esc(p.percent)}"></div>
    <div><label>בשלב</label><select name="trigger">${S.STAGES.map(s => `<option value="${s.key}" ${s.key === p.trigger ? 'selected' : ''}>${s.label}</option>`).join('')}</select></div></div></div>`;
  sheet(`<h2>חלוקת התשלומים</h2><p class="sub">ברוב ההזמנות 3 תשלומים. הסכום מתחלק לפי האחוזים, והתשלום מסומן "נדרש עכשיו" כשהפרויקט מגיע לשלב שלו.</p>
    <form id="plf"><div id="rows">${plan.map(row).join('')}</div><div class="btns"><button type="button" class="btn ol sm" id="addr">הוספת תשלום</button><button type="button" class="btn ol sm" id="delr">הסרת האחרון</button></div>
    <div class="btns"><button class="btn wide">שמירה</button></div></form>`, (el, close) => {
    const rows = el.querySelector('#rows');
    el.querySelector('#addr').onclick = () => rows.insertAdjacentHTML('beforeend', row({ label: 'תשלום', percent: 0, trigger: 'install' }, rows.children.length));
    el.querySelector('#delr').onclick = () => rows.children.length > 1 && rows.lastElementChild.remove();
    el.querySelector('#plf').onsubmit = async e => {
      e.preventDefault();
      const p = [...rows.querySelectorAll('[data-r]')].map(r => ({ label: r.querySelector('[name=label]').value, percent: +r.querySelector('[name=percent]').value, trigger: r.querySelector('[name=trigger]').value }));
      if (p.reduce((a, x) => a + x.percent, 0) !== 100) return toast('סכום האחוזים צריך להיות 100');
      await save(p); close();
    };
  });
}

// ---------- הצעות מחיר ----------
ROUTES.quotes = async () => {
  const rows = await GET('/api/orders?kind=quote');
  const total = rows.reduce((a, o) => a + o.total, 0);
  const canEdit = me.role !== 'accountant';
  app.innerHTML = shell(`<p class="sub">${rows.length} הצעות פתוחות בסך ${money(total)}. כשלקוח מאשר, לחיצה אחת הופכת את ההצעה להזמנה עם מספר הזמנה ושלבי תשלום.</p>
    <div class="list">${rows.map(o => `<div class="row"><div class="main"><div class="t">${esc(o.customer)}</div><div class="s">${esc(o.product || '')} · ${esc(String(o.created_at).slice(0, 10))}</div></div>
      <div class="end"><b>${money(o.total)}</b>${canEdit ? `<div class="btns" style="margin-top:6px;justify-content:flex-end"><button class="btn sm" data-conv="${o.id}">הפוך להזמנה</button><button class="btn ol sm" data-lost="${o.id}" aria-label="ההצעה לא נסגרה">לא נסגר</button></div>` : ''}</div></div>`).join('') || '<p class="empty">אין הצעות פתוחות</p>'}</div>
    ${canEdit ? `<button class="btn fab" id="new">הצעת מחיר חדשה</button>` : ''}`, { title: 'הצעות מחיר' });
  app.querySelectorAll('[data-conv]').forEach(b => b.onclick = async () => { const o = await run(() => POST(`/api/orders/${b.dataset.conv}/convert`), 'ההצעה הפכה להזמנה'); go('order-' + o.id); });
  app.querySelectorAll('[data-lost]').forEach(b => b.onclick = async () => { if (await confirmSheet('לסמן שההצעה לא נסגרה?', 'כן, לא נסגר')) { await run(() => POST(`/api/orders/${b.dataset.lost}/lost`)); ROUTES.quotes(); } });
  $('#new') && ($('#new').onclick = () => orderForm('quote'));
};

// ---------- לידים ----------
const LEAD_ST = { new: 'חדש', contacted: 'דיברנו', quoted: 'נשלחה הצעה', closed: 'נסגר', irrelevant: 'לא רלוונטי' };
ROUTES.leads = async () => {
  const [rows, integ] = await Promise.all([GET('/api/leads'), GET('/api/integrations')]);
  const now = new Date(), d0 = now.toLocaleDateString('en-CA');
  const ago = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.toLocaleDateString('en-CA'); };
  const cnt = from => rows.filter(l => l.created_at.slice(0, 10) >= from).length;
  const connected = integ.leads.webhook || integ.leads.wordpress || integ.leads.gmail;
  app.innerHTML = shell(`<div class="hero"><div class="stat"><div class="n">${cnt(d0)}</div><div class="t">היום</div></div><div class="stat"><div class="n">${cnt(ago(6))}</div><div class="t">7 ימים</div></div><div class="stat"><div class="n">${cnt(ago(29))}</div><div class="t">30 יום</div></div></div>
    ${connected ? (integ.leads.gmail ? '<p class="note">לידים מהטופס באתר נמשכים מהמייל כל 15 דקות.</p>' : '') : '<p class="sample">כשחשבון Google יחובר, כל פנייה מהטופס באתר שמגיעה למייל תיכנס לכאן לבד. עד אז אפשר להוסיף ליד ידנית.</p>'}
    <div class="list">${rows.map(l => `<div class="row"><div class="main"><div class="t">${esc(l.name || 'ללא שם')} ${l.phone ? `· <a href="tel:${esc(l.phone)}">${esc(l.phone)}</a>` : ''}</div><div class="s">${esc(l.message || '')}</div><div class="s">${esc(l.created_at.slice(0, 16))} · ${l.source === 'site' ? 'מהאתר' : 'ידני'}</div></div>
      <div class="end"><select data-lead="${l.id}" aria-label="סטטוס">${Object.entries(LEAD_ST).map(([k, v]) => `<option value="${k}" ${k === l.status ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>`).join('') || '<p class="empty">עוד אין לידים</p>'}</div>
    <div class="btns">${connected ? '<button class="btn ol" id="sync">משיכת לידים מהאתר</button>' : ''}</div>
    <button class="btn fab" id="new">ליד חדש</button>`, { title: 'לידים מהאתר' });
  app.querySelectorAll('[data-lead]').forEach(s => s.onchange = () => run(() => PATCH('/api/leads/' + s.dataset.lead, { status: s.value }), 'עודכן'));
  $('#sync') && ($('#sync').onclick = async () => { const r = await run(() => POST('/api/leads/sync')); toast(`נוספו ${r.added} לידים`); ROUTES.leads(); });
  $('#new').onclick = () => sheet(`<h2>ליד חדש</h2><form id="lf2"><label for="l1">שם</label><input id="l1" name="name" required><label for="l2">טלפון</label><input id="l2" name="phone" type="tel">
    <label for="l3">מה ביקש</label><textarea id="l3" name="message"></textarea><div class="btns"><button class="btn wide">שמירה</button></div></form>`, (el, close) => {
    el.querySelector('#lf2').onsubmit = async e => { e.preventDefault(); await run(() => POST('/api/leads', formData(e.target)), 'הליד נשמר'); close(); ROUTES.leads(); };
  });
};

// ---------- שרטוטים ----------
ROUTES.drawings = async () => {
  const rows = (await GET('/api/orders?kind=order')).filter(o => ['order', 'advance', 'drafting'].includes(o.stage));
  app.innerHTML = shell(`<p class="sub">הזמנות שמחכות לשרטוט. שרטוט שמעלים כאן נכנס לתיקיית "שרטוטים" של הלקוח בדרייב.</p>
    <div class="list">${rows.map(o => `<div class="row"><div class="main click" data-go="order-${o.id}"><div class="t">${esc(o.customer)} <span class="s">#${esc(o.order_no)}</span></div><div class="s">${esc(o.product || '')}</div></div>
    <div class="end">${stagePill(o)}<div class="btns" style="justify-content:flex-end;margin-top:6px"><button class="btn ol sm" data-up="${o.id}">העלאת שרטוט</button></div></div></div>`).join('') || '<p class="empty">אין הזמנות שמחכות לשרטוט</p>'}</div>`, { title: 'שרטוטים' });
  app.querySelectorAll('[data-up]').forEach(b => b.onclick = () => uploadForm({ order_id: +b.dataset.up, type: 'שרטוט', after: ROUTES.drawings }));
};

// ---------- תשלומים פתוחים ----------
ROUTES.payments = async () => {
  const rows = await GET('/api/payments/open');
  const due = rows.filter(p => p.trigger_stage && S.stageIndex(p.stage) >= S.stageIndex(p.trigger_stage));
  const later = rows.filter(p => !due.includes(p));
  const sumOf = a => a.reduce((x, p) => x + p.amount, 0);
  const list = a => a.map(p => `<div class="row click" data-go="order-${p.order_id}"><div class="main"><div class="t">${esc(p.customer)} <span class="s">#${esc(p.order_no)}</span></div><div class="s">${esc(p.label)} · הפרויקט בשלב ${esc(S.stageLabel(p.stage))}</div></div><div class="end"><b>${money(p.amount)}</b></div></div>`).join('');
  app.innerHTML = shell(`<div class="hero"><div class="stat"><div class="n">${money(sumOf(due))}</div><div class="t">נדרש עכשיו</div></div><div class="stat"><div class="n">${money(sumOf(later))}</div><div class="t">בהמשך</div></div><div class="stat"><div class="n">${rows.length}</div><div class="t">תשלומים פתוחים</div></div></div>
    <h2>נדרש עכשיו</h2><div class="list">${list(due) || '<p class="empty">אין תשלום שנדרש עכשיו</p>'}</div>
    <h2>בהמשך</h2><div class="list">${list(later) || '<p class="empty">אין</p>'}</div>`, { title: 'שלבי תשלום' });
};

// ---------- מסמכים ----------
const DOC_TYPES = ['קבלה', 'חשבונית מס', 'חשבונית מס/קבלה', 'דרישת תשלום', 'תעודת משלוח', "צ'ק", 'מידות', 'שרטוט', 'תמונת התקנה', 'תמונת סיום פרויקט', 'אחר'];
function docRow(d) {
  const st = d.drive_status === 'uploaded' ? '<span class="pill">בדרייב</span>' : d.drive_status === 'error' ? '<span class="pill bad">שגיאה</span>' : '<span class="pill warn">ממתין לדרייב</span>';
  return `<div class="row"><div class="main"><div class="t">${esc(d.filename)}</div><div class="s">${d.customer ? esc(d.customer) + ' · ' : d.month ? 'חודשי לרו"ח ' + esc(d.month) + ' · ' : ''}${esc(String(d.created_at).slice(0, 16))}</div></div><div class="end">${st}</div></div>`;
}
ROUTES.docs = async () => {
  const [rows, integ] = await Promise.all([GET('/api/documents'), GET('/api/integrations')]);
  app.innerHTML = shell(`<p class="sub">מצלמים קבלה, חשבונית או מידות מהטלפון, והמסמך נכנס לתיקייה הנכונה בדרייב: של הלקוח, או לתיקייה החודשית של רואה החשבון.</p>
    ${integ.drive.connected ? '' : '<p class="sample">הדרייב עוד לא מחובר. מסמכים שמעלים עכשיו נשמרים במערכת ויעלו לדרייב אוטומטית אחרי שבני יאשר את החיבור.</p>'}
    <button class="btn wide" id="up">צילום או העלאת מסמך</button><h2>אחרונים</h2><div class="list">${rows.map(docRow).join('') || '<p class="empty">עוד לא הועלו מסמכים</p>'}</div>`, { title: 'מסמכים וקבלות' });
  $('#up').onclick = () => uploadForm({ after: ROUTES.docs });
};
async function uploadForm({ order_id = null, type = '', after }) {
  const orders = order_id ? [] : await GET('/api/orders?kind=order');
  sheet(`<h2>העלאת מסמך</h2><form id="uf">
    <label for="u1">צילום או קובץ</label><input id="u1" type="file" name="file" accept="image/*,application/pdf" capture="environment" required>
    <label for="u2">סוג המסמך</label><select id="u2" name="doc_type">${DOC_TYPES.map(t => `<option ${t === type ? 'selected' : ''}>${t}</option>`).join('')}</select>
    ${order_id ? '' : `<label for="u3">לאן זה שייך</label><select id="u3" name="target"><option value="month">חודשי לרואה החשבון</option>${orders.map(o => `<option value="${o.id}">${esc(o.customer)} - ${esc(o.order_no)}</option>`).join('')}</select>
    <label for="u4">חודש</label><input id="u4" name="month" type="month" value="${new Date().toLocaleDateString('en-CA').slice(0, 7)}">`}
    <div class="btns"><button class="btn wide" id="ub">העלאה</button></div></form>`, (el, close) => {
    el.querySelector('#uf').onsubmit = async e => {
      e.preventDefault();
      const d = formData(e.target), f = el.querySelector('#u1').files[0];
      if (!f) return;
      if (!f.type.startsWith('image/') && f.size > 4e6) return toast('הקובץ גדול מ-4MB. אפשר לצלם את המסמך במקום.');
      el.querySelector('#ub').disabled = true; el.querySelector('#ub').textContent = 'מעלה…';
      const data = await shrink(f);
      if (data.length * 0.75 > 4.2e6) { el.querySelector('#ub').disabled = false; el.querySelector('#ub').textContent = 'העלאה'; return toast('הקובץ גדול מ-4MB'); }
      const target = order_id || (d.target && d.target !== 'month' ? +d.target : null);
      try { await run(() => POST('/api/documents', { data, filename: f.name, doc_type: d.doc_type, order_id: target, month: target ? null : d.month }), 'המסמך הועלה'); close(); after?.(); }
      catch { el.querySelector('#ub').disabled = false; el.querySelector('#ub').textContent = 'העלאה'; }
    };
  });
}
// מקטין תמונות גדולות לפני העלאה כדי שיעלו מהר גם בסלולר
function shrink(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onerror = reject;
    fr.onload = () => {
      if (!file.type.startsWith('image/') || file.size < 1.5e6) return resolve(fr.result);
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 2400 / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k;
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => resolve(fr.result);
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}

// ---------- כספים, תזרים ויעדים ----------
let finMonth = null, finYear = null;
ROUTES.finance = async () => {
  if (!finYear) { const l = (await GET('/api/finance?year=' + new Date().getFullYear())).import; finYear = l?.months?.length ? +l.months.at(-1).slice(0, 4) : new Date().getFullYear(); }
  const year = finYear;
  const F = await GET('/api/finance?year=' + year);
  const months = S.computeYear(F.income, F.expense, year, F.goals);
  const withData = months.filter(m => m.income || m.expenses).map(m => m.month);
  const cur = `${year}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
  if (!finMonth || !finMonth.startsWith(String(year))) finMonth = withData.includes(cur) || !withData.length ? cur : withData.at(-1);
  const inc = F.income.filter(r => r.month === finMonth), exp = F.expense.filter(r => r.month === finMonth);
  const c = S.computeMonth(inc, exp, F.goals);
  const mgr = me.role === 'manager';
  const basisTxt = F.goals.basis === 'total' ? 'כולל מע"מ' : 'לפני מע"מ';
  const curStep = c.ladder.findIndex(s => !s.done);
  app.innerHTML = shell(`
    ${F.sample ? '<p class="sample">אלה נתוני דוגמה. ייבא את קובץ האקסל "הוצאות הכנסות" כדי לראות את המספרים האמיתיים.</p>' : ''}
    <div class="chips"><button data-y="-1" aria-label="שנה קודמת">‹</button><button aria-pressed="true">${year}</button><button data-y="1" aria-label="שנה הבאה">›</button>${S.HEB_MONTHS.map((m, i) => { const k = `${year}-${String(i + 1).padStart(2, '0')}`; return `<button data-m="${k}" aria-pressed="${k === finMonth}">${m}</button>`; }).join('')}</div>
    <div class="card stone">
      <div class="s">${esc(S.monthLabel(finMonth))} · ${basisTxt}</div>
      ${c.next ? `<div class="big">${money(c.next.remaining)}</div><div>${c.next.saving ? 'עוד ליעד' : 'עוד לסגור עד'}: <b>${esc(c.next.label)}</b></div>` : `<div class="big">✓</div><div>כל היעדים של החודש הושגו</div>`}
      <div class="hero" style="padding:16px 0 0;margin:14px 0 0;background:none;border-top:1px solid var(--line);border-radius:0">
        <div class="stat"><div class="n">${money(c.income)}</div><div class="t">הכנסות</div></div>
        <div class="stat"><div class="n">${money(c.expenses)}</div><div class="t">הוצאות</div></div>
        <div class="stat"><div class="n" style="color:${c.profit < 0 ? 'var(--bad)' : 'inherit'}">${money(c.profit)}</div><div class="t">נשאר</div></div></div>
      ${F.openQuotes?.n ? `<p class="note">יש ${F.openQuotes.n} הצעות מחיר פתוחות בסך ${money(F.openQuotes.s)} שאפשר לסגור.</p>` : ''}
    </div>

    <div class="ttl-row"><h2>מדרגות היעד של החודש</h2>${mgr ? '<button class="btn ol sm" id="eg">עריכת יעדים</button>' : ''}</div>
    <div class="ladder">${c.ladder.map((s, i) => `<div class="stp ${s.done ? 'done' : i === curStep ? 'cur' : ''}"><div class="no">${s.done ? '✓' : i + 1}</div>
      <div><b>${esc(s.label)}</b><div class="s">עד ${money(s.to)} מצטבר</div></div><div class="end">${money(s.filled)} / ${money(s.amount)}</div>
      <div class="bar"><i style="width:${Math.min(100, s.pct)}%"></i></div></div>`).join('')}</div>
    <div class="be">נקודת איזון ${money(c.breakEven)} · מכאן כל שקל הולך ליעדים</div>
    <div class="card"><div class="ttl-row"><h3>עודף החודש ליעדים</h3><b>${money(c.excess)}</b></div>
      ${c.savings.map(s => `<div class="goal"><div class="top"><b>${esc(s.label)}</b><span>${money(s.after)} מתוך ${money(s.target)}${s.add ? ` · +${money(s.add)} החודש` : ''}</span></div>
      <div class="bar" role="img" aria-label="${s.pct}%"><i style="width:${s.target ? Math.min(100, s.saved / s.target * 100) : 0}%"></i><i class="add" style="width:${s.target ? Math.min(100, s.add / s.target * 100) : 0}%"></i></div></div>`).join('')}
      <p class="note">החלוקה: ${F.goals.allocation === 'share' ? 'לפי אחוזים לכל יעד' : 'לפי סדר העדיפות, יעד אחרי יעד'}. החלק הבהיר בפס הוא מה שנכנס החודש.</p></div>

    <h2>הכנסות מול הוצאות השנה</h2>
    <div class="legend"><span><i style="background:var(--ink)"></i>הכנסות</span><span><i style="background:var(--mute)"></i>הוצאות</span><span><i style="background:var(--acc)"></i>נקודת איזון</span></div>
    <svg class="chart" id="yc" height="240" role="img" aria-label="גרף הכנסות והוצאות לפי חודש"></svg>

    <h2>הספקים הגדולים בחודש</h2>
    <div>${(() => { const t = S.topSuppliers(exp, F.goals.basis); const mx = t[0]?.amount || 1; return t.map(s => `<div class="hbar"><span>${esc(s.name)}</span><div class="bar"><i style="width:${s.amount / mx * 100}%"></i></div><span>${money(s.amount)}</span></div>`).join('') || '<p class="empty">אין הוצאות בחודש הזה</p>'; })()}</div>

    <div class="ttl-row"><h2>נתוני החודש</h2></div>
    <div class="card"><div class="btns" style="margin-top:0"><label class="btn" for="xf" style="margin:0;color:var(--bg)">ייבוא קובץ אקסל</label><input id="xf" type="file" accept=".xlsx" hidden>
      <button class="btn ol sm" id="ai">הוספת הכנסה</button><button class="btn ol sm" id="ae">הוספת הוצאה</button></div>
      <p class="note">${F.import ? `ייבוא אחרון: ${esc(new Date(F.import.at).toLocaleString('he-IL'))}${F.import.by ? ' · ' + esc(F.import.by) : ''}${F.import.file ? ' · ' + esc(F.import.file) : ''}` : 'הקובץ "הוצאות הכנסות" נקרא כמו שהוא: גיליון ההכנסות לפי חודשים, וגיליון הוצאות לכל חודש. ייבוא חוזר מעדכן את החודשים שבקובץ.'}</p></div>
    <div class="list">${inc.map(r => finRow(r, 'income')).join('')}${exp.map(r => finRow(r, 'expense')).join('') || ''}${!inc.length && !exp.length ? '<p class="empty">אין נתונים לחודש הזה</p>' : ''}</div>`, { title: 'תזרים ויעדים' });

  app.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { finMonth = b.dataset.m; ROUTES.finance(); });
  app.querySelectorAll('[data-y]').forEach(b => b.onclick = () => { finYear += +b.dataset.y; finMonth = null; ROUTES.finance(); });
  drawYear($('#yc'), months);
  const ro = new ResizeObserver(() => drawYear($('#yc'), months)); ro.observe($('#yc'));
  $('#eg') && ($('#eg').onclick = () => goalsForm(F.goals));
  $('#xf').onchange = e => importExcel(e.target.files[0]);
  $('#ai').onclick = () => sheet(`<h2>הכנסה ב${esc(S.monthLabel(finMonth))}</h2><form id="fi"><label for="i1">לקוח</label><input id="i1" name="client" required><label for="i2">סכום כולל מע"מ</label><input id="i2" name="total" type="number" inputmode="decimal" required>
    <label for="i3">מספר תשלום</label><input id="i3" name="payment_no" inputmode="numeric"><div class="btns"><button class="btn wide">שמירה</button></div></form>`, (el, close) => {
    el.querySelector('#fi').onsubmit = async e => { e.preventDefault(); await run(() => POST('/api/finance/income', { ...formData(e.target), month: finMonth }), 'נשמר'); close(); ROUTES.finance(); };
  });
  $('#ae').onclick = () => sheet(`<h2>הוצאה ב${esc(S.monthLabel(finMonth))}</h2><form id="fe"><label for="e1">ספק</label><input id="e1" name="supplier" required>
    <div class="two"><div><label for="e2">סוג מסמך</label><select id="e2" name="doc_type">${DOC_TYPES.slice(0, 5).map(t => `<option>${t}</option>`).join('')}</select></div><div><label for="e3">סכום לפני מע"מ</label><input id="e3" name="pre_vat" type="number" inputmode="decimal" required></div></div>
    <label for="e4">אמצעי תשלום</label><select id="e4" name="method">${['הוראת קבע', 'כרטיס אשראי', "צ'ק", 'העברה בנקאית', 'מזומן', 'אחר'].map(t => `<option>${t}</option>`).join('')}</select><div class="btns"><button class="btn wide">שמירה</button></div></form>`, (el, close) => {
    el.querySelector('#fe').onsubmit = async e => { e.preventDefault(); await run(() => POST('/api/finance/expense', { ...formData(e.target), month: finMonth }), 'נשמר'); close(); ROUTES.finance(); };
  });
  app.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { if (await confirmSheet('למחוק את השורה?', 'מחיקה')) { await run(() => DEL('/api/finance/' + b.dataset.del)); ROUTES.finance(); } });
};
function finRow(r, t) {
  const v = r.total;
  return `<div class="row"><div class="main"><div class="t">${esc(t === 'income' ? r.client : r.supplier) || '—'}</div><div class="s">${t === 'income' ? 'הכנסה' : esc(r.doc_type || 'הוצאה')}${r.method ? ' · ' + esc(r.method) : ''}${r.source === 'excel' ? ' · מאקסל' : ''}</div></div>
    <div class="end"><b style="color:${t === 'income' ? 'inherit' : 'var(--soft)'}">${t === 'income' ? '+' : '−'}${money(v)}</b><div><button class="btn ol sm" data-del="${t}/${r.id}">מחיקה</button></div></div></div>`;
}
function drawYear(svg, months) {
  if (!svg || !svg.isConnected) return;
  const W = svg.clientWidth || 340, H = 240, pad = { t: 12, b: 26, s: 46 };
  const mx = Math.max(1, ...months.map(m => Math.max(m.income, m.expenses, m.breakEven)));
  const step = Math.pow(10, Math.floor(Math.log10(mx))), top = Math.ceil(mx / step) * step;
  const iw = W - pad.s - 6, ih = H - pad.t - pad.b, gw = iw / 12, bw = Math.max(3, gw * 0.32);
  const y = v => pad.t + ih - v / top * ih;
  const x = i => W - pad.s - (i + 0.5) * gw; // ימין לשמאל
  const k = v => v >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : Math.round(v / 1000) + 'K';
  let s = '';
  for (let t = 0; t <= 4; t++) { const v = top / 4 * t; s += `<line x1="6" x2="${W - pad.s + 4}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${W - pad.s + 8}" y="${y(v) + 4}">${k(v)}</text>`; }
  months.forEach((m, i) => {
    const cx = x(i);
    s += `<rect x="${cx}" y="${y(m.income)}" width="${bw}" height="${ih + pad.t - y(m.income)}" fill="var(--ink)" rx="1"><title>${S.monthLabel(m.month)}: הכנסות ${money(m.income)}</title></rect>`;
    s += `<rect x="${cx - bw - 1}" y="${y(m.expenses)}" width="${bw}" height="${ih + pad.t - y(m.expenses)}" fill="var(--mute)" rx="1"><title>${S.monthLabel(m.month)}: הוצאות ${money(m.expenses)}</title></rect>`;
    s += `<text x="${cx}" y="${H - 8}" text-anchor="middle">${S.HEB_MONTHS[i].slice(0, 3)}</text>`;
  });
  const be = months[0]?.breakEven || 0;
  if (be) s += `<line x1="6" x2="${W - pad.s}" y1="${y(be)}" y2="${y(be)}" stroke="var(--acc)" stroke-width="1.5" stroke-dasharray="5 4"/>`;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = s;
}
async function importExcel(file) {
  if (!file) return;
  try {
    const wb = await X.readXlsx(await file.arrayBuffer());
    const p = X.parseNova(wb, new Date().getFullYear());
    sheet(`<h2>ייבוא ${esc(file.name)}</h2>
      <div class="kv"><span>גיליונות בקובץ</span>${esc(p.sheetNames.join(', '))}</div>
      <div class="kv"><span>שורות הכנסה</span>${p.income.length}</div><div class="kv"><span>שורות הוצאה</span>${p.expense.length}</div>
      <div class="kv"><span>חודשים</span>${p.months.map(m => esc(S.monthLabel(m))).join(', ') || 'אין נתונים'}</div>
      ${p.notes.map(n => `<p class="note">${esc(n)}</p>`).join('')}
      ${p.months.length ? `<div class="btns"><button class="btn wide" id="go">ייבוא ועדכון החודשים האלה</button></div>` : '<p class="sample">הקובץ עוד ריק. כשימלאו בו הכנסות והוצאות, הייבוא יציג אותן כאן.</p>'}`, (el, close) => {
      el.querySelector('#go') && (el.querySelector('#go').onclick = async () => {
        const r = await run(() => POST('/api/finance/import', { filename: file.name, months: p.months, income: p.income, expense: p.expense }));
        toast(`יובאו ${r.income} הכנסות ו־${r.expense} הוצאות`); close(); finMonth = p.months.at(-1); finYear = +finMonth.slice(0, 4); ROUTES.finance();
      });
    });
  } catch (e) { toast('לא הצלחתי לקרוא את הקובץ: ' + e.message); }
}
function goalsForm(goals) {
  const g = JSON.parse(JSON.stringify(goals));
  const draw = el => {
    el.querySelector('#gb').innerHTML = `
      <label for="gbs">חישוב לפי</label><select id="gbs" data-k="basis"><option value="pre_vat" ${g.basis !== 'total' ? 'selected' : ''}>לפני מע"מ (מומלץ, המע"מ לא שלנו)</option><option value="total" ${g.basis === 'total' ? 'selected' : ''}>כולל מע"מ</option></select>
      <h3 style="margin-top:22px">מדרגות חודשיות עד נקודת האיזון</h3><p class="note" style="margin-top:0">בסדר הזה: קודם ספקים, אחר כך משכורות, ובסוף המשכורת שלך. סך הכול: <b>${money(g.ladder.reduce((a, s) => a + (+s.amount || 0), 0))}</b></p>
      ${g.ladder.map((s, i) => `<div class="two"><div><label>מדרגה ${i + 1}</label><input data-l="${i}" data-f="label" value="${esc(s.label)}"></div><div class="two"><div><label>סכום חודשי</label><input data-l="${i}" data-f="amount" type="number" value="${esc(s.amount)}"></div><div><label>&nbsp;</label><button type="button" class="btn ol sm" data-rm-l="${i}" aria-label="הסרה">הסרה</button></div></div></div>`).join('')}
      <div class="btns"><button type="button" class="btn ol sm" id="addl">הוספת מדרגה</button></div>
      <h3 style="margin-top:22px">יעדי חיסכון ורכישה</h3>
      <label for="gal">חלוקת העודף</label><select id="gal" data-k="allocation"><option value="order" ${g.allocation !== 'share' ? 'selected' : ''}>לפי סדר, יעד אחרי יעד</option><option value="share" ${g.allocation === 'share' ? 'selected' : ''}>לפי אחוזים לכל יעד</option></select>
      ${g.savings.map((s, i) => `<div class="card" style="margin-top:12px"><label>יעד ${i + 1}</label><input data-s="${i}" data-f="label" value="${esc(s.label)}">
        <div class="two"><div><label>סכום היעד</label><input data-s="${i}" data-f="target" type="number" value="${esc(s.target)}"></div><div><label>נחסך עד היום</label><input data-s="${i}" data-f="saved" type="number" value="${esc(s.saved)}"></div></div>
        <div class="two"><div><label>אחוז מהעודף</label><input data-s="${i}" data-f="share" type="number" value="${esc(s.share)}"></div><div><label>&nbsp;</label><button type="button" class="btn ol sm" data-rm-s="${i}">הסרה</button></div></div></div>`).join('')}
      <div class="btns"><button type="button" class="btn ol sm" id="adds">הוספת יעד</button></div>`;
  };
  sheet(`<h2>עריכת יעדים</h2><form id="gf"><div id="gb"></div><div class="btns"><button class="btn wide">שמירת היעדים</button></div></form>`, (el, close) => {
    draw(el);
    el.addEventListener('input', e => {
      const t = e.target, f = t.dataset.f, num = ['amount', 'target', 'saved', 'share'].includes(f);
      if (t.dataset.l) g.ladder[+t.dataset.l][f] = num ? +t.value : t.value;
      if (t.dataset.s) g.savings[+t.dataset.s][f] = num ? +t.value : t.value;
      if (t.dataset.k) g[t.dataset.k] = t.value;
    });
    el.addEventListener('click', e => {
      const t = e.target;
      if (t.id === 'addl') g.ladder.push({ id: 'l' + Date.now(), label: 'מדרגה חדשה', amount: 0 });
      else if (t.id === 'adds') g.savings.push({ id: 's' + Date.now(), label: 'יעד חדש', target: 0, saved: 0, share: 0 });
      else if (t.dataset.rmL) g.ladder.splice(+t.dataset.rmL, 1);
      else if (t.dataset.rmS) g.savings.splice(+t.dataset.rmS, 1);
      else return;
      draw(el);
    });
    el.querySelector('#gf').onsubmit = async e => { e.preventDefault(); await run(() => PUT('/api/goals', { goals: g }), 'היעדים נשמרו'); close(); ROUTES.finance(); };
  });
}

// ---------- צ'אט עם המערכת ----------
const chatLog = [];
const HELP = [
  [/הצעה.*הזמנה|להפוך|המר/, 'כדי להפוך הצעת מחיר להזמנה: הצעות מחיר ← "הפוך להזמנה". המערכת נותנת מספר הזמנה, פותחת 3 שלבי תשלום ומכינה תיקייה ללקוח בדרייב.'],
  [/קבלה|חשבונית|לצלם|מסמך|להעלות/, 'כדי להעלות קבלה: מסמכים וקבלות ← "צילום או העלאת מסמך". בוחרים סוג מסמך ולמי הוא שייך: ללקוח (נכנס לתיקייה שלו) או "חודשי לרואה החשבון".'],
  [/שרטוט/, 'שרטוטים: במסך "שרטוטים" רואים את ההזמנות שמחכות לשרטוט, ומעלים את השרטוט לתיקיית הלקוח.'],
  [/סטטוס|שלב/, 'בכל הזמנה יש שורת סטטוס: הצעה, הזמנה, מקדמה, שרטוט, ייצור, צביעה, התקנה, תשלום סופי. לוחצים על השלב או על "העבר ל…".'],
  [/משתמש|סיסמה|הרשאה/, 'רק מנהל פותח משתמשים: ניהול משתמשים ← "משתמש חדש", עם שם, שם משתמש, תפקיד וסיסמה זמנית.'],
  [/יעד|משכורת|איזון|חיסכון/, 'בתזרים ויעדים יש מדרגות: ספקים, משכורות, הוצאות קבועות ומשכורת לבעלים. מעל נקודת האיזון כל שקל מתחלק ליעדי החיסכון. מנהל משנה סכומים ב"עריכת יעדים".'],
  [/אקסל|ייבוא/, 'בתזרים ויעדים ← "ייבוא קובץ אקסל". המערכת קוראת את "הוצאות הכנסות" כמו שהוא ומעדכנת את החודשים שבקובץ.']
];
async function answer(q) {
  const t = q.trim();
  try {
    if (/הכנס|הוצא|רווח|נשאר|יעד הבא|כמה כסף/.test(t) && !/איך/.test(t)) {
      const y = new Date().getFullYear(), F = await GET('/api/finance?year=' + y), m = `${y}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
      const c = S.computeMonth(F.income.filter(r => r.month === m), F.expense.filter(r => r.month === m), F.goals);
      return `${S.monthLabel(m)}${F.sample ? ' (נתוני דוגמה)' : ''}:\nהכנסות ${money(c.income)}\nהוצאות ${money(c.expenses)}\nנשאר ${money(c.profit)}\n${c.next ? `עוד ${money(c.next.remaining)} עד "${c.next.label}".` : 'כל היעדים של החודש הושגו.'}`;
    }
    if (/תשלומ/.test(t) && !/איך/.test(t)) {
      const p = await GET('/api/payments/open');
      const due = p.filter(x => x.trigger_stage && S.stageIndex(x.stage) >= S.stageIndex(x.trigger_stage));
      return due.length ? `יש ${due.length} תשלומים שנדרשים עכשיו בסך ${money(due.reduce((a, x) => a + x.amount, 0))}:\n` + due.slice(0, 6).map(x => `• ${x.customer} #${x.order_no}: ${x.label} ${money(x.amount)}`).join('\n') : 'אין כרגע תשלום שנדרש עכשיו.';
    }
    if (/ליד/.test(t)) {
      const l = await GET('/api/leads'), d = new Date().toLocaleDateString('en-CA');
      return `היום נכנסו ${l.filter(x => x.created_at.startsWith(d)).length} לידים. ${l.filter(x => x.status === 'new').length} לידים עוד מחכים לשיחה.`;
    }
    if (/הזמנ/.test(t) && /פתוח|כמה|בעבודה/.test(t)) {
      const o = await GET('/api/orders?kind=order');
      const by = S.STAGES.map(s => [s.label, o.filter(x => x.stage === s.key).length]).filter(x => x[1] && x[0] !== 'הושלם');
      return 'הזמנות בעבודה לפי שלב:\n' + by.map(([l, n]) => `• ${l}: ${n}`).join('\n');
    }
  } catch (e) { return 'לא הצלחתי לבדוק: ' + e.message; }
  const h = HELP.find(([re]) => re.test(t));
  return h ? h[1] : 'אני יודעת לענות על הכנסות והוצאות, תשלומים פתוחים, לידים, הזמנות בעבודה, ולהסביר איך עושים דברים במערכת. נסה לשאול למשל "כמה נשאר עד היעד?" או "איך מעלים קבלה?".';
}
ROUTES.chat = async () => {
  if (!chatLog.length) chatLog.push(['bot', `היי ${me.name}, אפשר לשאול אותי על המספרים או על איך עושים משהו במערכת.`]);
  const draw = () => { $('#cl').innerHTML = chatLog.map(([w, t]) => `<div class="msg ${w}">${esc(t)}</div>`).join(''); window.scrollTo(0, document.body.scrollHeight); };
  app.innerHTML = shell(`<div class="chips">${['כמה נשאר עד היעד?', 'אילו תשלומים נדרשים?', 'כמה לידים היום?', 'הזמנות בעבודה', 'איך הופכים הצעה להזמנה?', 'איך מעלים קבלה?'].map(q => `<button data-q="${q}">${q}</button>`).join('')}</div>
    <div class="chat" id="cl"></div><div class="composer"><form id="cf"><input id="ci" placeholder="מה תרצה לדעת?" aria-label="שאלה" autocomplete="off"><button class="btn">שליחה</button></form></div>`, { title: "צ'אט עם המערכת" });
  const ask = async q => { if (!q.trim()) return; chatLog.push(['me', q]); draw(); chatLog.push(['bot', await answer(q)]); draw(); };
  app.querySelectorAll('[data-q]').forEach(b => b.onclick = () => ask(b.dataset.q));
  $('#cf').onsubmit = e => { e.preventDefault(); const v = $('#ci').value; $('#ci').value = ''; ask(v); };
  draw();
};

// ---------- ניהול משתמשים ----------
ROUTES.users = async () => {
  if (me.role !== 'manager') return go('home');
  const rows = await GET('/api/users');
  app.innerHTML = shell(`<p class="sub">רק מנהל פותח משתמשים. כרגע כולם רואים הכול, ורק מנהל משנה יעדים ומשתמשים.</p>
    <div class="list">${rows.map(u => `<div class="row"><div class="main"><div class="t">${esc(u.name)} ${u.active ? '' : '<span class="pill bad">מושבת</span>'}</div><div class="s">${esc(u.username)} · ${esc(S.ROLES[u.role])}</div></div>
      <div class="end">${u.id !== me.id ? `<button class="btn ol sm" data-u="${u.id}">עריכה</button>` : '<span class="pill">זה אתה</span>'}</div></div>`).join('')}</div>
    <button class="btn fab" id="new">משתמש חדש</button>`, { title: 'ניהול משתמשים' });
  const form = (u = {}) => sheet(`<h2>${u.id ? 'עריכת ' + esc(u.name) : 'משתמש חדש'}</h2><form id="uf">
    <label for="n1">שם</label><input id="n1" name="name" required value="${esc(u.name)}">
    ${u.id ? '' : '<label for="n2">שם משתמש (באנגלית)</label><input id="n2" name="username" required autocapitalize="none" pattern="[a-z0-9._-]{3,32}">'}
    <label for="n3">תפקיד</label><select id="n3" name="role">${Object.entries(S.ROLES).map(([k, v]) => `<option value="${k}" ${k === u.role ? 'selected' : ''}>${v}</option>`).join('')}</select>
    <label for="n4">${u.id ? 'סיסמה חדשה (רק אם צריך לאפס)' : 'סיסמה זמנית'}</label><input id="n4" name="password" type="password" autocomplete="new-password" minlength="8" ${u.id ? '' : 'required'}>
    <div class="btns"><button class="btn wide">שמירה</button></div>${u.id ? `<div class="btns"><button type="button" class="btn danger" id="tog">${u.active ? 'השבתת המשתמש' : 'הפעלה מחדש'}</button></div>` : ''}</form>`, (el, close) => {
    el.querySelector('#uf').onsubmit = async e => {
      e.preventDefault(); const d = formData(e.target); if (!d.password) delete d.password;
      await run(() => u.id ? PATCH('/api/users/' + u.id, d) : POST('/api/users', d), 'נשמר'); close(); ROUTES.users();
    };
    el.querySelector('#tog') && (el.querySelector('#tog').onclick = async () => { await run(() => PATCH('/api/users/' + u.id, { active: !u.active }), 'עודכן'); close(); ROUTES.users(); });
  });
  app.querySelectorAll('[data-u]').forEach(b => b.onclick = () => form(rows.find(u => u.id === +b.dataset.u)));
  $('#new').onclick = () => form();
};

// ---------- חיבורים והגדרות ----------
ROUTES.settings = async () => {
  if (me.role !== 'manager') return go('home');
  const [i, plan, keys] = await Promise.all([GET('/api/integrations'), GET('/api/settings/payment-plan'), DEMO ? [] : GET('/api/passkeys').catch(() => [])]);
  const card = (title, ok, okTxt, body) => `<div class="card"><div class="ttl-row"><h3>${title}</h3><span class="pill ${ok ? 'dark' : ''}">${ok ? okTxt : 'לא מחובר'}</span></div>${body}</div>`;
  app.innerHTML = shell(`
    ${card('Google: דרייב ומייל', i.drive.connected, 'מחובר', `<p class="s">מסמכים מהטלפון נכנסים ל: לקוחות ← שנה ← "שם לקוח - מספר הזמנה". מסמכים חודשיים לרואה החשבון נכנסים לתיקייה לפי חודש. לידים מהטופס באתר נקראים מהמייל (קריאה בלבד).</p>
      ${i.drive.connected ? `<p class="s">מחובר לחשבון ${esc(i.drive.account || '')}</p><div class="btns"><button class="btn ol sm" id="dsync">העלאת מסמכים שמחכים</button><button class="btn ol sm" id="dimp">ייבוא לקוחות מהדרייב</button></div>` : i.drive.configured ? '<div class="btns"><a class="btn" href="/api/drive/connect">חיבור חשבון Google</a></div>' : '<p class="note">צריך להגדיר פעם אחת חיבור ב-Google Cloud (בחינם), ואז מתחברים מכאן.</p>'}`)}
    ${card('Priority', i.priority.configured, 'מחובר לקריאה', `<p class="s">קריאה בלבד: הצעות מחיר, הזמנות, תעודות משלוח, חשבוניות ולקוחות. המערכת לא כותבת לפריוריטי.</p>
      <p class="note">צריך מהמיישם: כתובת שרת ה־API, קוד החברה, ומשתמש API לקריאה בלבד עם רישיון REST.</p>`)}
    ${card('לידים מהאתר', i.leads.webhook || i.leads.wordpress || i.leads.gmail, 'מחובר', `<p class="s">כל פנייה מהטופס באתר שמגיעה למייל נכנסת לכאן כל 15 דקות, עם שעה, שם וטלפון.</p><p class="note">${i.leads.gmail ? 'מחפש במייל: ' + esc(i.leads.query) : 'יעבוד אחרי חיבור חשבון Google.'}</p>`)}
    ${card('התראות לטלפון', i.push.configured, 'פעיל', `<p class="s">התראה על ליד חדש, הזמנה חדשה ותשלום שנדרש.</p><div class="btns"><button class="btn ol sm" id="push">הפעלת התראות בטלפון הזה</button><button class="btn ol sm" id="ptest">שליחת התראת בדיקה</button></div>
      <p class="note">באייפון: קודם "הוספה למסך הבית" מ-Safari, ונכנסים דרך האייקון. באנדרואיד אפשר ישר מ-Chrome.</p>`)}
    ${card('זיהוי פנים', keys.length > 0, keys.length === 1 ? 'פעיל במכשיר אחד' : `פעיל ב-${keys.length} מכשירים`, `<p class="s">"סקור אותי": כניסה עם Face ID בלי סיסמה. מפעילים פעם אחת בכל מכשיר.</p>
      ${passkeySupported() ? '<div class="btns"><button class="btn ol sm" id="pkset">הפעלה במכשיר הזה</button><button class="btn ol sm" id="pkmine">המכשירים שלי</button></div>' : '<p class="note">המכשיר הזה לא תומך בזיהוי פנים.</p>'}`)}
    <div class="card"><h3>חלוקת תשלומים לברירת מחדל</h3><p class="s">${plan.map(p => `${esc(p.label)} ${esc(p.percent)}%`).join(' · ')}</p><div class="btns"><button class="btn ol sm" id="plan">שינוי</button></div></div>
    ${DEMO ? '<div class="btns"><button class="btn ol sm" id="reset">איפוס נתוני הדוגמה</button></div>' : ''}`, { title: 'חיבורים והגדרות' });
  $('#plan').onclick = () => planForm(plan, async p => { await run(() => PUT('/api/settings/payment-plan', { plan: p }), 'נשמר'); ROUTES.settings(); });
  $('#push').onclick = enablePush;
  $('#ptest').onclick = async () => { if (DEMO) return toast('בתצוגה אין התראות'); const r = await run(() => POST('/api/push/test')); toast(r.sent ? `נשלחה התראה ל-${r.sent} מכשירים` : 'אין עדיין מכשיר עם התראות פעילות'); };
  $('#dimp') && ($('#dimp').onclick = async () => { const r = await run(() => POST('/api/drive/import-customers')); toast(`נוספו ${r.added} הזמנות מהדרייב${r.linked ? `, ${r.linked} חוברו לתיקייה` : ''}`); });
  $('#dsync') && ($('#dsync').onclick = async () => { const r = await run(() => POST('/api/documents/sync')); toast(`הועלו ${r.uploaded} מסמכים${r.left ? `, נשארו ${r.left}` : ''}`); });
  $('#pkset') && ($('#pkset').onclick = async () => { if (await passkeyRegister()) ROUTES.settings(); });
  $('#pkmine') && ($('#pkmine').onclick = accountSheet);
  $('#reset') && ($('#reset').onclick = () => { window.NovaDemo.reset(); toast('נתוני הדוגמה אופסו'); ROUTES.settings(); });
};
async function enablePush() {
  if (DEMO || !('serviceWorker' in navigator) || !('PushManager' in window)) return toast('התראות יעבדו באפליקציה אחרי שתתווסף למסך הבית');
  const { key } = await GET('/api/push/key');
  if (!key) return toast('התראות עוד לא הוגדרו בשרת');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return toast('לא אושרו התראות');
  const reg = await navigator.serviceWorker.ready;
  const raw = atob(key.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((key.length + 3) % 4));
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(raw, c => c.charCodeAt(0)) });
  await run(() => POST('/api/push/subscribe', sub.toJSON()), 'התראות הופעלו');
}

// ---------- הפעלה ----------
(async () => {
  if (!DEMO) {
    try { const r = await fetch('/api/me', { credentials: 'same-origin' }); if (!r.ok && r.status !== 401) throw 0; const j = await r.json().catch(() => { throw 0; }); me = j.user || null; }
    catch { DEMO = true; }
  }
  if (DEMO) { const r = await window.NovaDemo.request('GET', '/api/me'); me = r.user; }
  if (!DEMO && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  render();
})();
}
