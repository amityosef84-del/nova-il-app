import { test } from 'node:test';
import assert from 'node:assert/strict';

// בודק את הפונקציה של Netlify עצמה: הקמת מנהל ראשון עם קוד הקמה, כניסה, וליד מהאתר
test('פונקציית Netlify: הקמה ראשונה, כניסה וליד מ-Webhook', async () => {
  delete process.env.DATABASE_URL; delete process.env.PGLITE_DIR;
  process.env.SETUP_KEY = 'setup-test-key';
  process.env.APP_URL = 'https://nova.example';
  process.env.LEADS_WEBHOOK_KEY = 'hook-test-key';
  const { default: handler } = await import('../netlify/functions/api.mjs');
  const base = 'https://nova.example';
  let cookie = '';
  const call = async (method, path, body, type = 'application/json') => {
    const r = await handler(new Request(base + path, { method, headers: { 'content-type': type, cookie, host: 'nova.example' }, body: body == null ? undefined : type === 'application/json' ? JSON.stringify(body) : body }), { ip: '1.1.1.1' });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: r.status, body: await r.json() };
  };
  assert.deepEqual((await call('GET', '/api/setup')).body, { needed: true, enabled: true });
  assert.equal((await call('POST', '/api/setup', { key: 'wrong', username: 'amit', password: 'secret-pass' })).status, 401);
  assert.equal((await call('POST', '/api/setup', { key: ' Setup-Test-Key ', username: 'amit', name: 'עמית', password: 'secret-pass' })).status, 200);
  assert.equal((await call('POST', '/api/setup', { key: 'setup-test-key', username: 'x', password: 'secret-pass' })).status, 409);
  assert.equal((await call('GET', '/api/bootstrap')).body.user.username, 'amit');
  // זיהוי פנים: אפשר לבקש רישום כשמחוברים, ואפשר לבקש כניסה בלי להיות מחובר
  const reg = (await call('POST', '/api/passkey/register/options')).body;
  assert.ok(reg.options.challenge && reg.ticket);
  assert.equal(reg.options.rp.id, 'nova.example');
  assert.equal(reg.options.authenticatorSelection.userVerification, 'required');
  const savedCookie = cookie; cookie = '';
  const lo = (await call('POST', '/api/passkey/login/options')).body;
  assert.ok(lo.options.challenge && lo.ticket);
  assert.equal((await call('POST', '/api/passkey/login/verify', { ticket: lo.ticket, response: { id: 'nope' } })).status, 401);
  assert.equal((await call('POST', '/api/passkey/login/verify', { ticket: lo.ticket, response: { id: 'nope' } })).status, 400); // אותו כרטיס לא עובד פעמיים
  // בלי "זכור אותי" העוגייה נמחקת בסגירת הדפדפן
  const r = await handler(new Request(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json', host: 'nova.example' }, body: JSON.stringify({ username: 'amit', password: 'secret-pass', remember: false }) }), {});
  assert.equal(r.status, 200);
  assert.ok(!/Expires=/.test(r.headers.get('set-cookie')));
  cookie = savedCookie;
  // טופס של אלמנטור נשלח כ-form-urlencoded
  assert.equal((await call('POST', '/api/leads/webhook?key=hook-test-key', 'fields[name][value]=רון&fields[phone][value]=050-1234567&fields[message][value]=שער חשמלי', 'application/x-www-form-urlencoded')).status, 200);
  assert.equal((await call('POST', '/api/leads/webhook?key=bad', 'name=x', 'application/x-www-form-urlencoded')).status, 401);
  const leads = (await call('GET', '/api/leads')).body;
  assert.equal(leads.length, 1);
  assert.equal(leads[0].phone, '050-1234567');
});

import { parseLeadMail, mailText } from '../server/integrations/gmail-leads.js';
test('ליד ממייל של טופס האתר', () => {
  const body = Buffer.from('שם: רונית כהן\nטלפון: 052-7654321\nאימייל: ronit@example.com\nהודעה: מעקה למרפסת').toString('base64url');
  const l = parseLeadMail(mailText({ mimeType: 'multipart/alternative', parts: [{ mimeType: 'text/plain', body: { data: body } }] }));
  assert.equal(l.name, 'רונית כהן');
  assert.equal(l.phone, '052-7654321');
  assert.equal(l.email, 'ronit@example.com');
  assert.equal(l.message, 'מעקה למרפסת');
});
