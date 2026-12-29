// מסד הנתונים: Postgres של Supabase באוויר (DATABASE_URL), ו-PGlite (Postgres שרץ בתוך Node) במחשב ובבדיקות.
// לכל המערכת יש ממשק אחד: query / one / run / tx.

const NOW = `to_char(now() at time zone 'Asia/Jerusalem','YYYY-MM-DD HH24:MI:SS')`;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users(
  id serial PRIMARY KEY, username text UNIQUE NOT NULL, name text NOT NULL,
  role text NOT NULL CHECK(role IN ('manager','clerk','accountant')),
  pass_hash text NOT NULL, active boolean NOT NULL DEFAULT true,
  created_at text NOT NULL DEFAULT ${NOW});

CREATE TABLE IF NOT EXISTS sessions(
  token_hash text PRIMARY KEY, user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at text NOT NULL);

CREATE TABLE IF NOT EXISTS orders(
  id serial PRIMARY KEY, kind text NOT NULL DEFAULT 'quote' CHECK(kind IN ('quote','order','lost')),
  order_no int UNIQUE, customer text NOT NULL, phone text, address text, product text,
  total double precision NOT NULL DEFAULT 0,
  stage text NOT NULL DEFAULT 'quote', notes text, drive_folder_id text, priority_ref text,
  created_by int REFERENCES users(id), created_at text NOT NULL DEFAULT ${NOW},
  ordered_at text, updated_at text NOT NULL DEFAULT ${NOW});

CREATE TABLE IF NOT EXISTS payments(
  id serial PRIMARY KEY, order_id int NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  seq int NOT NULL, label text NOT NULL, percent double precision, amount double precision NOT NULL,
  trigger_stage text, paid_at text, method text, receipt_no text);

CREATE TABLE IF NOT EXISTS documents(
  id serial PRIMARY KEY, order_id int REFERENCES orders(id) ON DELETE SET NULL,
  month text, doc_type text NOT NULL, filename text NOT NULL, mime text, size int,
  content bytea,                         -- נשמר רק עד שהקובץ עולה לדרייב
  drive_file_id text, drive_status text NOT NULL DEFAULT 'pending',
  uploaded_by int REFERENCES users(id), created_at text NOT NULL DEFAULT ${NOW});

CREATE TABLE IF NOT EXISTS leads(
  id serial PRIMARY KEY, source text NOT NULL DEFAULT 'site', name text, phone text, email text,
  message text, page text, status text NOT NULL DEFAULT 'new', external_id text UNIQUE,
  created_at text NOT NULL DEFAULT ${NOW});

CREATE TABLE IF NOT EXISTS fin_income(
  id serial PRIMARY KEY, month text NOT NULL, client text, pre_vat double precision, vat double precision,
  total double precision, payment_no text, source text NOT NULL DEFAULT 'app');
CREATE TABLE IF NOT EXISTS fin_expense(
  id serial PRIMARY KEY, month text NOT NULL, supplier text, doc_type text, doc_no text, doc_date text,
  pre_vat double precision, vat double precision, total double precision, due text, method text,
  receipt_no text, notes text, petty_cash double precision, category text, source text NOT NULL DEFAULT 'app');

-- כניסה בזיהוי פנים / טביעת אצבע (Passkeys). נשמר רק המפתח הציבורי של המכשיר.
CREATE TABLE IF NOT EXISTS passkeys(
  id text PRIMARY KEY, user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key text NOT NULL, counter int NOT NULL DEFAULT 0, transports text, device text,
  created_at text NOT NULL DEFAULT ${NOW}, last_used text);
CREATE TABLE IF NOT EXISTS webauthn_challenges(
  id text PRIMARY KEY, challenge text NOT NULL, user_id int, expires_at text NOT NULL);

CREATE TABLE IF NOT EXISTS settings(key text PRIMARY KEY, value text NOT NULL);
CREATE TABLE IF NOT EXISTS push_subs(endpoint text PRIMARY KEY, user_id int, data text NOT NULL);
CREATE TABLE IF NOT EXISTS audit(id serial PRIMARY KEY, user_id int, action text, detail text,
  at text NOT NULL DEFAULT ${NOW});
`;

export { NOW };

// Postgres אמיתי (Supabase). מומלץ ה-Transaction pooler (פורט 6543) כי Netlify מריץ פונקציות קצרות.
// מתקן כתובת שהודבקה מ-Supabase: מוריד סוגריים מרובעים סביב הסיסמה ומקודד בה תווים כמו / או @
export function normalizeDbUrl(u) {
  const m = String(u || '').trim().match(/^(postgres(?:ql)?:\/\/)([^:/@]+):(.*)@([^@]+)$/);
  if (!m) return String(u || '').trim();
  let [, proto, user, pass, rest] = m;
  pass = pass.replace(/^\[(.*)\]$/, '$1');
  try { pass = decodeURIComponent(pass); } catch {}
  return `${proto}${user}:${encodeURIComponent(pass)}@${rest}`;
}

async function pgAdapter(url) {
  url = normalizeDbUrl(url);
  const { default: postgres } = await import('postgres');
  const sql = postgres(url, { prepare: false, max: 1, idle_timeout: 20, connect_timeout: 10, ssl: url.includes('localhost') ? false : 'require' });
  const make = conn => ({
    async query(text, params = []) { return [...await conn.unsafe(text, params)]; },
    async run(text, params = []) { const r = await conn.unsafe(text, params); return { rows: [...r], count: r.count }; },
    async exec(text) { await conn.unsafe(text); }
  });
  const base = make(sql);
  return { ...base, one: async (t, p) => (await base.query(t, p))[0] || null, tx: fn => sql.begin(t => fn(withOne(make(t)))), close: () => sql.end() };
}

// PGlite: Postgres בתוך Node, לפיתוח ולבדיקות. בלי dataDir = בזיכרון.
async function liteAdapter(dataDir) {
  const mod = '@electric-sql/pglite'; // שם במשתנה כדי שלא ייארז לתוך הפונקציה של Netlify
  const { PGlite } = await import(mod);
  const pg = dataDir ? new PGlite(dataDir) : new PGlite();
  const make = conn => ({
    async query(text, params = []) { return (await conn.query(text, params)).rows; },
    async run(text, params = []) { const r = await conn.query(text, params); return { rows: r.rows, count: r.affectedRows ?? 0 }; },
    async exec(text) { await conn.exec(text); }
  });
  const base = make(pg);
  return { ...base, one: async (t, p) => (await base.query(t, p))[0] || null, tx: fn => pg.transaction(t => fn(withOne(make(t)))), close: () => pg.close() };
}

const withOne = a => ({ ...a, one: async (t, p) => (await a.query(t, p))[0] || null });

let shared = null;
// פותח חיבור אחד לכל מופע של השרת/הפונקציה ומוודא שהטבלאות קיימות
export async function openDb({ url = process.env.DATABASE_URL, dataDir = process.env.PGLITE_DIR } = {}) {
  const db = url ? await pgAdapter(url) : await liteAdapter(dataDir);
  await db.exec(SCHEMA);
  return db;
}
export async function getDb() {
  if (!shared) shared = openDb().catch(e => { shared = null; throw e; });
  return shared;
}

export async function getSetting(db, key, fallback = null) {
  const r = await db.one('SELECT value FROM settings WHERE key=$1', [key]);
  return r ? JSON.parse(r.value) : fallback;
}
export async function setSetting(db, key, value) {
  await db.run('INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=excluded.value', [key, JSON.stringify(value)]);
}
export async function audit(db, userId, action, detail = '') {
  await db.run('INSERT INTO audit(user_id,action,detail) VALUES($1,$2,$3)', [userId ?? null, action, String(detail).slice(0, 500)]);
}
