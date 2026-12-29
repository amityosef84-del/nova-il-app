// כניסה בזיהוי פנים (Face ID / טביעת אצבע) עם Passkeys.
// המכשיר שומר את המפתח הפרטי; השרת שומר רק את המפתח הציבורי ובודק חתימה בכל כניסה.
import { randomBytes } from 'node:crypto';
import { generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse } from '@simplewebauthn/server';
import { createSession, sessionCookie, httpError } from './auth.js';
import { audit } from './db.js';

// כתובת האתר: קודם מ-APP_URL, אחרת מהבקשה עצמה
function site(headers) {
  const app = process.env.APP_URL || process.env.URL;
  if (app) { const u = new URL(app); return { rpID: u.hostname, origin: u.origin }; }
  const host = headers['x-forwarded-host'] || headers.host || 'localhost';
  const proto = headers['x-forwarded-proto'] || (host.startsWith('localhost') ? 'http' : 'https');
  return { rpID: host.split(':')[0], origin: `${proto}://${host}` };
}

async function saveChallenge(db, challenge, userId = null) {
  const id = randomBytes(16).toString('base64url');
  await db.run('DELETE FROM webauthn_challenges WHERE expires_at < $1', [new Date().toISOString()]);
  await db.run('INSERT INTO webauthn_challenges(id,challenge,user_id,expires_at) VALUES($1,$2,$3,$4)', [id, challenge, userId, new Date(Date.now() + 5 * 60e3).toISOString()]);
  return id;
}
async function takeChallenge(db, id, userId = null) {
  const c = await db.one('SELECT * FROM webauthn_challenges WHERE id=$1', [String(id || '')]);
  await db.run('DELETE FROM webauthn_challenges WHERE id=$1', [String(id || '')]);
  if (!c || c.expires_at < new Date().toISOString() || (userId && c.user_id !== userId)) throw httpError(400, 'הבקשה פגה. נסו שוב.');
  return c.challenge;
}

export function addPasskeyRoutes({ on, db, secure }) {
  // רישום המכשיר הנוכחי (אחרי כניסה רגילה)
  on('POST', '/api/passkey/register/options', async ({ user, headers }) => {
    const { rpID } = site(headers);
    const existing = await db.query('SELECT id, transports FROM passkeys WHERE user_id=$1', [user.id]);
    const options = await generateRegistrationOptions({
      rpName: 'נובה – מערכת ניהול', rpID, userName: user.username, userDisplayName: user.name,
      attestationType: 'none',
      excludeCredentials: existing.map(c => ({ id: c.id, transports: c.transports ? JSON.parse(c.transports) : undefined })),
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' }
    });
    return { options, ticket: await saveChallenge(db, options.challenge, user.id) };
  });
  on('POST', '/api/passkey/register/verify', async ({ user, body, headers }) => {
    const { rpID, origin } = site(headers);
    const expectedChallenge = await takeChallenge(db, body.ticket, user.id);
    let v;
    try { v = await verifyRegistrationResponse({ response: body.response, expectedChallenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true }); }
    catch (e) { throw httpError(400, 'לא הצלחתי לאמת את המכשיר: ' + e.message); }
    if (!v.verified) throw httpError(400, 'המכשיר לא אומת');
    const c = v.registrationInfo.credential;
    await db.run('INSERT INTO passkeys(id,user_id,public_key,counter,transports,device) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(id) DO NOTHING',
      [c.id, user.id, Buffer.from(c.publicKey).toString('base64url'), c.counter || 0, JSON.stringify(c.transports || body.response?.response?.transports || []), String(body.device || '').slice(0, 80)]);
    await audit(db, user.id, 'passkey.add', c.id.slice(0, 12));
    return { ok: true };
  });
  on('GET', '/api/passkeys', async ({ user }) => db.query('SELECT id, device, created_at, last_used FROM passkeys WHERE user_id=$1 ORDER BY created_at', [user.id]));
  on('DELETE', '/api/passkeys/:id', async ({ user, params }) => {
    await db.run('DELETE FROM passkeys WHERE id=$1 AND user_id=$2', [params.id, user.id]);
    return { ok: true };
  });

  // כניסה: "סקור אותי"
  on('POST', '/api/passkey/login/options', async ({ headers }) => {
    const { rpID } = site(headers);
    const options = await generateAuthenticationOptions({ rpID, userVerification: 'required' });
    return { options, ticket: await saveChallenge(db, options.challenge) };
  }, { public: true });
  on('POST', '/api/passkey/login/verify', async ({ body, headers, out }) => {
    const { rpID, origin } = site(headers);
    const expectedChallenge = await takeChallenge(db, body.ticket);
    const cred = await db.one(`SELECT p.*, u.username, u.name, u.role, u.active FROM passkeys p JOIN users u ON u.id=p.user_id WHERE p.id=$1`, [String(body.response?.id || '')]);
    if (!cred || !cred.active) throw httpError(401, 'זיהוי הפנים לא מוכר במערכת. צריך להיכנס עם סיסמה ולהפעיל אותו מחדש.');
    let v;
    try {
      v = await verifyAuthenticationResponse({
        response: body.response, expectedChallenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
        credential: { id: cred.id, publicKey: new Uint8Array(Buffer.from(cred.public_key, 'base64url')), counter: cred.counter, transports: cred.transports ? JSON.parse(cred.transports) : undefined }
      });
    } catch (e) { throw httpError(401, 'הזיהוי נכשל: ' + e.message); }
    if (!v.verified) throw httpError(401, 'הזיהוי נכשל');
    await db.run('UPDATE passkeys SET counter=$1, last_used=$2 WHERE id=$3', [v.authenticationInfo.newCounter || 0, new Date().toISOString(), cred.id]);
    const s = await createSession(db, cred.user_id, true);
    out.headers['Set-Cookie'] = sessionCookie(s.token, s.expires, secure(), true);
    await audit(db, cred.user_id, 'login.passkey');
    return { user: { id: cred.user_id, username: cred.username, name: cred.name, role: cred.role } };
  }, { public: true });
}
