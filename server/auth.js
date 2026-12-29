// כניסה עם שם משתמש וסיסמה. סיסמאות נשמרות כ-scrypt בלבד, הכניסה נשמרת בעוגייה מאובטחת.
import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';

const SESSION_DAYS = 30;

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

export function createSession(db, userId) {
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
  db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(sha(token), userId, expires);
  return { token, expires };
}

export function destroySession(db, token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha(token));
}

export function userFromToken(db, token) {
  if (!token) return null;
  const row = db.prepare(`SELECT u.id,u.username,u.name,u.role,u.active,s.expires_at FROM sessions s
    JOIN users u ON u.id=s.user_id WHERE s.token_hash=?`).get(sha(token));
  if (!row || !row.active || row.expires_at < new Date().toISOString()) return null;
  return { id: row.id, username: row.username, name: row.name, role: row.role };
}

export function sessionCookie(token, expires, secure) {
  return `nova_s=${token}; Path=/; HttpOnly; SameSite=Lax; Expires=${new Date(expires).toUTCString()}${secure ? '; Secure' : ''}`;
}
export const clearCookie = 'nova_s=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0';

export function readCookie(req, name = 'nova_s') {
  const m = (req.headers.cookie || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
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
