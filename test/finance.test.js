import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../public/shared.js';

const S = globalThis.NovaShared;
const goals = {
  basis: 'pre_vat',
  ladder: [{ label: 'ספקים', amount: 200000 }, { label: 'משכורות', amount: 100000 }, { label: 'משכורת לבעלים', amount: 50000 }],
  allocation: 'order',
  savings: [{ label: 'מכונה', target: 100000, saved: 90000, share: 50 }, { label: 'פרסום', target: 50000, saved: 0, share: 50 }]
};
const inc = pre => [{ total: pre * 1.18, pre_vat: pre }];

test('מתחת לנקודת האיזון: כמה נשאר עד המדרגה הבאה', () => {
  const c = S.computeMonth(inc(250000), [], goals);
  assert.equal(c.breakEven, 350000);
  assert.equal(c.ladder[0].done, true);
  assert.equal(c.ladder[1].filled, 50000);
  assert.equal(c.next.label, 'משכורות');
  assert.equal(c.next.remaining, 50000);
  assert.equal(c.excess, 0);
});

test('מעל נקודת האיזון: העודף הולך ליעדים לפי הסדר', () => {
  const c = S.computeMonth(inc(380000), [], goals);
  assert.equal(c.excess, 30000);
  assert.equal(c.savings[0].add, 10000); // משלים את המכונה
  assert.equal(c.savings[1].add, 20000);
  assert.equal(c.next.label, 'פרסום');
  assert.equal(c.next.remaining, 30000);
});

test('חלוקה לפי אחוזים', () => {
  const c = S.computeMonth(inc(370000), [], { ...goals, allocation: 'share' });
  assert.equal(c.savings[0].add, 10000); // 50% = 10,000, ומוגבל לכמה שחסר
  assert.equal(c.savings[1].add, 10000);
});

test('תוכנית תשלומים מתחלקת בדיוק לסכום', () => {
  const p = S.buildPayments(33333);
  assert.equal(p.length, 3);
  assert.equal(Math.round(p.reduce((a, x) => a + x.amount, 0) * 100) / 100, 33333);
});

import { normalizeDbUrl } from '../server/db.js';
test('כתובת מסד מ-Supabase: סוגריים וסלאש בסיסמה', () => {
  assert.equal(normalizeDbUrl('postgresql://postgres.abc:[pa/ss@1]@aws-1-eu-west-1.pooler.supabase.com:6543/postgres'),
    'postgresql://postgres.abc:pa%2Fss%401@aws-1-eu-west-1.pooler.supabase.com:6543/postgres');
  assert.equal(normalizeDbUrl('postgresql://u:simple@h:6543/postgres'), 'postgresql://u:simple@h:6543/postgres');
  assert.equal(normalizeDbUrl('postgresql://u:a%2Fb@h:6543/postgres'), 'postgresql://u:a%2Fb@h:6543/postgres');
});
