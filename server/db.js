// מסד הנתונים: SQLite מובנה ב-Node (node:sqlite), קובץ אחד בתיקיית data.
// כשנעבור לשרת אמיתי אפשר להחליף ל-Postgres בלי לשנות את המסכים.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export function openDb(file = process.env.DB_FILE || 'data/nova.db') {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
  db.exec(SCHEMA);
  return db;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('manager','clerk','accountant')),
  pass_hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')));

CREATE TABLE IF NOT EXISTS sessions(
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL);

-- הצעות מחיר והזמנות באותה טבלה: kind = quote / order
CREATE TABLE IF NOT EXISTS orders(
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'quote' CHECK(kind IN ('quote','order','lost')),
  order_no INTEGER UNIQUE, customer TEXT NOT NULL, phone TEXT, address TEXT, product TEXT,
  total REAL NOT NULL DEFAULT 0,          -- כולל מע"מ
  stage TEXT NOT NULL DEFAULT 'quote',
  notes TEXT, drive_folder_id TEXT, priority_ref TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  ordered_at TEXT, updated_at TEXT NOT NULL DEFAULT (datetime('now')));

CREATE TABLE IF NOT EXISTS payments(
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL, label TEXT NOT NULL, percent REAL, amount REAL NOT NULL,
  trigger_stage TEXT,                      -- באיזה שלב התשלום נדרש
  paid_at TEXT, method TEXT, receipt_no TEXT);

CREATE TABLE IF NOT EXISTS documents(
  id INTEGER PRIMARY KEY, order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
  month TEXT,                              -- YYYY-MM למסמכים חודשיים לרואה החשבון
  doc_type TEXT NOT NULL, filename TEXT NOT NULL, mime TEXT, size INTEGER,
  local_path TEXT, drive_file_id TEXT, drive_status TEXT NOT NULL DEFAULT 'pending',
  uploaded_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now')));

CREATE TABLE IF NOT EXISTS leads(
  id INTEGER PRIMARY KEY, source TEXT NOT NULL DEFAULT 'site', name TEXT, phone TEXT, email TEXT,
  message TEXT, page TEXT, status TEXT NOT NULL DEFAULT 'new', external_id TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')));

-- נתוני הכספים שמגיעים מקובץ האקסל "הוצאות הכנסות" או מוזנים כאן
CREATE TABLE IF NOT EXISTS fin_income(
  id INTEGER PRIMARY KEY, month TEXT NOT NULL, client TEXT, pre_vat REAL, vat REAL, total REAL,
  payment_no TEXT, source TEXT NOT NULL DEFAULT 'app');
CREATE TABLE IF NOT EXISTS fin_expense(
  id INTEGER PRIMARY KEY, month TEXT NOT NULL, supplier TEXT, doc_type TEXT, doc_no TEXT, doc_date TEXT,
  pre_vat REAL, vat REAL, total REAL, due TEXT, method TEXT, receipt_no TEXT, notes TEXT,
  petty_cash REAL, category TEXT, source TEXT NOT NULL DEFAULT 'app');

CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS push_subs(endpoint TEXT PRIMARY KEY, user_id INTEGER, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, user_id INTEGER, action TEXT, detail TEXT,
  at TEXT NOT NULL DEFAULT (datetime('now')));
`;

export function getSetting(db, key, fallback = null) {
  const r = db.prepare('SELECT value FROM settings WHERE key=?').get(key);
  return r ? JSON.parse(r.value) : fallback;
}
export function setSetting(db, key, value) {
  db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
    .run(key, JSON.stringify(value));
}
export function audit(db, userId, action, detail = '') {
  db.prepare('INSERT INTO audit(user_id,action,detail) VALUES(?,?,?)').run(userId ?? null, action, String(detail).slice(0, 500));
}
