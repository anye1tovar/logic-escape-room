const test = require('node:test');
const assert = require('node:assert/strict');
const dbPath = require.resolve('../src/db/initDb');
const db = { pool: {} };
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: db };
const initVisits = require('../src/consumers/adminVisitAccountsConsumer');

function mock({ voucherAmount = 150, used = 30, pending = 120, status = 'ACTIVE' } = {}) {
  const calls = [];
  const client = { release() {}, async query(sql, params) {
    calls.push({ sql, params });
    if (sql.includes('SELECT id, status FROM visit_accounts')) return { rows: [{ id: 1, status: 'OPEN' }] };
    if (sql.includes('AS pending_amount') && sql.includes('FROM visit_accounts')) return { rows: [{ pending_amount: pending }] };
    if (sql.includes('SELECT id, amount, status FROM gift_vouchers')) return { rows: [{ id: 5, amount: voucherAmount, status }] };
    if (sql.includes('SUM(amount)') && sql.includes('gift_voucher_id')) return { rows: [{ total: used }] };
    if (sql.includes('INSERT INTO visit_payments')) return { rows: [{ id: 7 }] };
    return { rows: [] };
  } };
  db.pool.connect = async () => client;
  return calls;
}
const payment = { visitAccountId: 1, amount: 100, giftVoucherId: 5, financialAccountId: null, paidAt: 1, createdAt: 1, createdBy: 1, allocations: [] };
test('gift redemption locks the voucher and never creates a financial movement', async () => {
  const calls = mock();
  await (await initVisits()).createVisitPayment(payment);
  assert.ok(calls.some(c => c.sql.includes('gift_vouchers') && c.sql.includes('FOR UPDATE')));
  assert.ok(!calls.some(c => c.sql.includes('INSERT INTO financial_movements')));
  assert.ok(calls.some(c => c.sql === 'COMMIT'));
});
test('redemption above remaining voucher balance rolls back', async () => {
  const calls = mock({ used: 60 });
  await assert.rejects((await initVisits()).createVisitPayment(payment), /saldo disponible/);
  assert.ok(calls.some(c => c.sql === 'ROLLBACK'));
  assert.ok(!calls.some(c => c.sql.includes('INSERT INTO visit_payments')));
});
test('redemption above visit balance rolls back', async () => {
  const calls = mock({ pending: 50 });
  await assert.rejects((await initVisits()).createVisitPayment(payment), /exceeds visit pending/);
  assert.ok(calls.some(c => c.sql === 'ROLLBACK'));
});
