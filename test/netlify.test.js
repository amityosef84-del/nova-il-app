import { test } from 'node:test';
import assert from 'node:assert/strict';

// בודק את הפונקציה של Netlify עצמה: הקמת מנהל ראשון עם קוד הקמה, כניסה, וליד מהאתר
test('פונקציית Netlify: הקמה ראשונה, כניסה וליד מ-Webhook', async () => {
  delete process.env.DATABASE_URL; delete process.env.PGLITE_DIR;
  process.env.SETUP_KEY = 'setup-test-key';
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
  assert.equal((await call('POST', '/api/setup', { key: 'setup-test-key', username: 'amit', name: 'עמית', password: 'secret-pass' })).status, 200);
  assert.equal((await call('POST', '/api/setup', { key: 'setup-test-key', username: 'x', password: 'secret-pass' })).status, 409);
  assert.equal((await call('GET', '/api/bootstrap')).body.user.username, 'amit');
  // טופס של אלמנטור נשלח כ-form-urlencoded
  assert.equal((await call('POST', '/api/leads/webhook?key=hook-test-key', 'fields[name][value]=רון&fields[phone][value]=050-1234567&fields[message][value]=שער חשמלי', 'application/x-www-form-urlencoded')).status, 200);
  assert.equal((await call('POST', '/api/leads/webhook?key=bad', 'name=x', 'application/x-www-form-urlencoded')).status, 401);
  const leads = (await call('GET', '/api/leads')).body;
  assert.equal(leads.length, 1);
  assert.equal(leads[0].phone, '050-1234567');
});
