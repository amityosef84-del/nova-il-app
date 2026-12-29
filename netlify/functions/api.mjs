// ה-API של האפליקציה כפונקציה של Netlify. כל בקשה ל-/api/* מגיעה לכאן.
import { getDb } from '../../server/db.js';
import { makeApi } from '../../server/api.js';
import { parseBody } from '../../server/body.js';

let api = null;

export default async (req, context) => {
  try {
    api ??= makeApi(await getDb());
  } catch (e) {
    console.error('DB connect failed:', e.code || e.name); // בלי פרטי החיבור, כדי שהסיסמה לא תופיע ביומן
    return Response.json({ error: 'אין חיבור למסד הנתונים. צריך לבדוק את DATABASE_URL בהגדרות של Netlify.' }, { status: 503 });
  }
  const url = new URL(req.url);
  const headers = Object.fromEntries(req.headers);
  let body = null;
  if (['POST', 'PUT', 'PATCH'].includes(req.method)) {
    try { body = parseBody(await req.text(), headers['content-type'] || ''); }
    catch (e) { return Response.json({ error: e.message }, { status: 400 }); }
  }
  const out = await api({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), headers, body, ip: context.ip || '' });
  const h = new Headers({ 'Cache-Control': 'no-store', ...out.headers });
  if (out.status === 302) return new Response(null, { status: 302, headers: h });
  h.set('Content-Type', 'application/json; charset=utf-8');
  return new Response(JSON.stringify(out.json ?? null), { status: out.status, headers: h });
};

export const config = { path: '/api/*' };
