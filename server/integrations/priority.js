// מתאם קריאה בלבד ל-Priority (REST / OData).
// כתובת: {PRIORITY_URL}/odata/Priority/{tabula.ini}/{COMPANY}/{ENTITY}
// כבוי עד שממלאים את ההגדרות בקובץ .env. אין כאן שום פעולת כתיבה.

// הישויות שנקרא. השמות הם השמות הסטנדרטיים של פריוריטי; המיישם יכול לאשר או לתקן.
export const ENTITIES = {
  quotes: { name: 'CPROF', label: 'הצעות מחיר', select: 'CPROFNUM,CDES,PDATE,STATDES,QPRICE,TOTPRICE' },
  orders: { name: 'ORDERS', label: 'הזמנות לקוח', select: 'ORDNAME,CDES,CURDATE,ORDSTATUSDES,QPRICE,TOTPRICE' },
  deliveries: { name: 'DOCUMENTS_D', label: 'תעודות משלוח', select: 'DOCNO,CDES,CURDATE,STATDES,TOTPRICE' },
  invoices: { name: 'CINVOICES', label: 'חשבוניות', select: 'IVNUM,CDES,IVDATE,STATDES,TOTPRICE' },
  customers: { name: 'CUSTOMERS', label: 'לקוחות', select: 'CUSTNAME,CUSTDES,PHONE,ADDRESS' }
};

export function priorityConfig() {
  const { PRIORITY_URL: url, PRIORITY_TABULA: tabula = 'tabula.ini', PRIORITY_COMPANY: company, PRIORITY_USER: user, PRIORITY_PASSWORD: pass } = process.env;
  return { configured: !!(url && company && user), url, tabula, company, user, pass };
}

export function priorityStatus() {
  const c = priorityConfig();
  return { configured: c.configured, server: c.configured ? new URL(c.url).host : null, company: c.company || null, entities: Object.fromEntries(Object.entries(ENTITIES).map(([k, v]) => [k, v.label])) };
}

// קריאה בלבד: GET עם $top / $filter / $orderby
export async function readEntity(key, { top = 50, filter, orderby } = {}) {
  const c = priorityConfig();
  if (!c.configured) throw Object.assign(new Error('פריוריטי עוד לא מחובר. צריך כתובת שרת, קוד חברה ומשתמש API מהמיישם.'), { status: 503 });
  const ent = ENTITIES[key];
  if (!ent) throw Object.assign(new Error('ישות לא מוכרת'), { status: 400 });
  const base = `${c.url.replace(/\/$/, '')}/odata/Priority/${encodeURIComponent(c.tabula)}/${encodeURIComponent(c.company)}/${ent.name}`;
  const p = new URLSearchParams({ $top: String(Math.min(+top || 50, 500)), $select: ent.select });
  if (filter) p.set('$filter', filter);
  if (orderby) p.set('$orderby', orderby);
  const r = await fetch(`${base}?${p}`, {
    method: 'GET',
    headers: { Accept: 'application/json', Authorization: 'Basic ' + Buffer.from(`${c.user}:${c.pass || ''}`).toString('base64') }
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error('Priority: ' + (j.error?.message || j['odata.error']?.message?.value || r.status)), { status: 502 });
  return j.value || [];
}
