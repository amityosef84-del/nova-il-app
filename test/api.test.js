import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { hashPassword } from '../server/auth.js';
import { createApp } from '../server/index.js';

process.env.ORDER_NO_START = '189';

test('זרימה מלאה: כניסה, הצעה, הפיכה להזמנה, תשלום, משתמשים, יעדים', async () => {
  const db = await openDb({ url: '', dataDir: '' });
  await db.run('INSERT INTO users(username,name,role,pass_hash) VALUES($1,$2,$3,$4)', ['amit', 'עמית', 'manager', hashPassword('secret-pass')]);
  const srv = (await createApp(db)).listen(0);
  const base = `http://localhost:${srv.address().port}`;
  let cookie = '';
  const call = async (method, path, body) => {
    const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body && JSON.stringify(body) });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: r.status, body: await r.json() };
  };
  try {
    assert.equal((await call('GET', '/api/bootstrap')).status, 401);
    assert.equal((await call('POST', '/api/login', { username: 'amit', password: 'wrong-pass' })).status, 401);
    assert.equal((await call('POST', '/api/login', { username: 'amit', password: 'secret-pass' })).status, 200);

    const q = (await call('POST', '/api/orders', { customer: 'אורן שלום', product: 'שער', total: 10000 })).body;
    assert.equal(q.kind, 'quote');
    const o = (await call('POST', `/api/orders/${q.id}/convert`)).body;
    assert.equal(o.kind, 'order');
    assert.equal(o.order_no, 190);
    assert.equal(o.drive_folder_name, 'אורן שלום - 190');
    assert.equal(o.payments.length, 3);
    assert.equal(o.payments.reduce((a, p) => a + p.amount, 0), 10000);
    const paid = (await call('PATCH', `/api/payments/${o.payments[0].id}`, { method: 'העברה בנקאית' })).body;
    assert.ok(paid.payments[0].paid_at);
    assert.equal((await call('PATCH', `/api/orders/${o.id}`, { stage: 'production' })).body.stage, 'production');
    assert.equal((await call('PATCH', `/api/orders/${o.id}`, { stage: 'nope' })).status, 400);

    assert.equal((await call('POST', '/api/users', { username: 'hila', name: 'הילה', role: 'clerk', password: 'temp-pass-1' })).status, 200);
    assert.equal((await call('GET', '/api/users')).body.length, 2);

    const doc = (await call('POST', '/api/documents', { data: 'data:image/jpeg;base64,' + Buffer.from('x').toString('base64'), filename: 'a.jpg', doc_type: 'קבלה', order_id: o.id })).body;
    assert.equal(doc.drive_status, 'pending'); // הדרייב עוד לא מחובר

    const imp = await call('POST', '/api/finance/import', { months: ['2027-01'], income: [{ month: '2027-01', client: 'x', pre_vat: 100, vat: 18, total: 118 }], expense: [] });
    assert.equal(imp.body.income, 1);
    const f = (await call('GET', '/api/finance?year=2027')).body;
    assert.equal(f.income.length, 1);
    assert.equal(f.goals.ladder.length, 4);

    // הילה (פקידה) לא יכולה לשנות יעדים או לפתוח משתמשים
    await call('POST', '/api/logout');
    await call('POST', '/api/login', { username: 'hila', password: 'temp-pass-1' });
    assert.equal((await call('PUT', '/api/goals', { goals: f.goals })).status, 403);
    assert.equal((await call('GET', '/api/users')).status, 403);
    assert.equal((await call('GET', '/api/priority/orders')).status, 503); // פריוריטי כבוי עד שיש פרטים
  } finally { srv.close(); await db.close(); }
});
