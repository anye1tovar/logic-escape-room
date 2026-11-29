const test = require('node:test');
const assert = require('node:assert/strict');
const dbPath = require.resolve('../src/db/initDb');
const db = { pool: {} };
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: db };
const initConsumer = require('../src/consumers/adminFinancialAccountsConsumer');

function mockDatabase({ kind = 'REIMBURSABLE', paid = 40 } = {}) {
  const calls = [];
  const client = {
    release() {},
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.includes('SELECT * FROM expenses WHERE id')) return { rows: [{ status: 'ACTIVE' }] };
      if (sql.includes('SELECT * FROM expense_funding_allocations')) return { rows: [{ source_type: 'OWNER_PERSONAL_FUNDS', contribution_kind: kind, amount: 100, owner_name: 'Ana' }] };
      if (sql.includes('SELECT * FROM owner_contributions')) return { rows: [{ status: 'ACTIVE', contribution_kind: kind, amount: 100, owner_name: 'Ana' }] };
      if (sql.includes('SUM(p.total_amount)')) return { rows: [{ total: paid }] };
      if (sql.includes('SELECT id, active FROM financial_accounts')) return { rows: [{ id: 2, active: true }] };
      if (sql.includes('SUM(amount)')) return { rows: [{ balance: 500 }] };
      if (sql.includes('INSERT INTO expenses')) return { rows: [{ id: 12 }] };
      if (sql.includes('INSERT INTO financial_movements')) return { rows: [{ id: 13 }] };
      return { rows: [] };
    },
  };
  db.pool.connect = async () => client;
  return calls;
}
const payload = { sourceType: 'CONTRIBUTION', sourceId: 1, accountId: 2, amount: 60, occurredAt: 1, createdAt: 1, createdBy: 1 };

test('creates a linked payment for the remaining balance', async () => {
  const calls = mockDatabase();
  const consumer = await initConsumer();
  await consumer.createReimbursement(payload);
  assert.ok(calls.some(c => c.sql.includes('INSERT INTO owner_reimbursements') && c.params[0] === 12 && c.params[3] === 1));
  assert.ok(calls.some(c => c.sql === 'COMMIT'));
});

test('rejects overpayment and rolls back', async () => {
  const calls = mockDatabase();
  const consumer = await initConsumer();
  await assert.rejects(consumer.createReimbursement({ ...payload, amount: 61 }), /saldo pendiente/);
  assert.ok(calls.some(c => c.sql === 'ROLLBACK'));
  assert.ok(!calls.some(c => c.sql.includes('INSERT INTO expenses')));
});

test('rejects non-reimbursable contributions', async () => {
  mockDatabase({ kind: 'NON_REIMBURSABLE' });
  const consumer = await initConsumer();
  await assert.rejects(consumer.createReimbursement(payload), /no es reembolsable/);
});

test('links a payment to the owner-funded portion of an expense', async () => {
  const calls = mockDatabase();
  const consumer = await initConsumer();
  await consumer.createReimbursement({ ...payload, sourceType: 'EXPENSE', sourceId: 8, allocationId: 9 });
  assert.ok(calls.some(c => c.sql.includes('INSERT INTO owner_reimbursements') && c.params[1] === 8 && c.params[2] === 9 && c.params[3] === null));
});
