// כניסה עם שם משתמש וסיסמה. סיסמאות נשמרות כ-scrypt בלבד, הכניסה נשמרת בעוגייה מאובטחת.
import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';

const SESSION_DAYS = 90;

export function hashPassword(pw) {
  if (!pw || String(pw).length < 8) throw httpError(400, 'הסיסמה צריכה להיות לפחות 8 תווים');
  const salt = randomBytes(16);
  const hash = scryptSync(String(pw), salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(pw, stored) {
  const [alg, saltHex, hashHex] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const hash = scryptSync(String(pw), Buffer.from(saltHex, 'hex'), 64);
  return timingSafeEqual(hash, Buffer.from(hashHex, 'hex'));
}

const sha = t => createHash('sha256').update(t).digest('hex');

// remember = "זכור אותי": נשאר מחובר במכשיר 90 יום. בלי זה: עד סגירת הדפדפן, ולכל היותר 12 שעות.
export async function createSession(db, userId, remember = true) {
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + (remember ? SESSION_DAYS * 864e5 : 12 * 3600e3)).toISOString();
  await db.run('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,$3)', [sha(token), userId, expires]);
  await db.run('DELETE FROM sessions WHERE expires_at < $1', [new Date().toISOString()]);
  return { token, expires, remember };
}

export async function destroySession(db, token) {
  if (token) await db.run('DELETE FROM sessions WHERE token_hash=$1', [sha(token)]);
}

export async function userFromToken(db, token) {
  if (!token) return null;
  const row = await db.one(`SELECT u.id,u.username,u.name,u.role,u.active,s.expires_at FROM sessions s
    JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1`, [sha(token)]);
  if (!row || !row.active || row.expires_at < new Date().toISOString()) return null;
  return { id: row.id, username: row.username, name: row.name, role: row.role };
}

export function sessionCookie(token, expires, secure, remember = true) {
  return `nova_s=${token}; Path=/; HttpOnly; SameSite=Lax${remember ? `; Expires=${new Date(expires).toUTCString()}` : ''}${secure ? '; Secure' : ''}`;
}
export const clearCookie = 'nova_s=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0';

export function readCookie(headers, name = 'nova_s') {
  const m = (headers.cookie || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
  return m ? m[1] : null;
}

// הרשאות: כולם רואים הכול כרגע. רק מנהל פותח משתמשים ומשנה יעדים.
export const can = {
  manageUsers: u => u?.role === 'manager',
  editGoals: u => u?.role === 'manager',
  editOrders: u => u && ['manager', 'clerk'].includes(u.role),
  uploadDocs: u => !!u,
  viewFinance: u => !!u
};

export function httpError(status, message) {
  const e = new Error(message); e.status = status; return e;
}
