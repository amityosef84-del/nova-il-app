import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import '../public/xlsx.js';

const { readXlsx, parseNova } = globalThis.NovaXlsx;

test('קורא את מבנה קובץ "הוצאות הכנסות"', async () => {
  const buf = readFileSync(new URL('./fixtures/sample.xlsx', import.meta.url));
  const wb = await readXlsx(buf);
  const p = parseNova(wb);
  assert.equal(p.year, 2027);
  assert.deepEqual(p.months, ['2027-01', '2027-02']);
  assert.equal(p.income.length, 6);
  const first = p.income[0];
  assert.equal(first.client, 'לקוח 1-0');
  assert.equal(first.total, 11800);
  assert.equal(first.pre_vat, 10000);
  assert.equal(first.vat, 1800);
  assert.equal(p.expense.length, 4); // שורת "דרישת תשלום" הריקה לא נספרת
  const alu = p.expense.find(e => e.month === '2027-02' && e.supplier.startsWith('אלומיניום'));
  assert.equal(alu.pre_vat, 20000);
  assert.equal(alu.total, 23600);
  assert.equal(p.expense.find(e => e.supplier === 'צבע').doc_date, '2027-01-15');
  assert.ok(p.notes.length === 1, 'מזהה את נוסחת המע"מ של האקסל');
});
