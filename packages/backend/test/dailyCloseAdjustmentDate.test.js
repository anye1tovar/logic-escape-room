const test = require('node:test');
const assert = require('node:assert/strict');

const dbPath = require.resolve('../src/db/initDb');
const calls = [];
const client = {
  release() {},
  async query(sql, params) {
    calls.push({ sql, params });
    if (sql.includes('INSERT INTO daily_closes')) return { rows: [{ id: 1 }] };
    if (sql.includes('INSERT INTO financial_movements')) return { rows: [{ id: 2 }] };
    return { rows: [] };
  },
};
const db = {
  pool: { connect: async () => client },
  async query(sql) {
    if (sql.includes('account.reconciliation_enabled = TRUE')) {
      return { rows: [{ financial_account_id: 7, expected_balance: 100 }] };
    }
    return { rows: [{}] };
  },
};
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: db };
const initConsumer = require('../src/consumers/adminDailyClosesConsumer');

test('adjustment belongs to the selected business date, while creation keeps the actual time', async () => {
  const endMs = Date.parse('2026-01-10T23:59:59.999-05:00');
  const closedAt = Date.parse('2026-01-12T10:00:00-05:00');
  const consumer = await initConsumer();
  await consumer.createDailyClose({
    businessDate: '2026-01-10', range: { startMs: endMs - 86399999, endMs },
    closedAt, closedBy: 1, allowOpenBalances: true, allowDifferences: true,
    reconciliations: [{ financialAccountId: 7, realBalance: 120, createAdjustment: true, adjustmentReason: 'Diferencia' }],
  });
  const movement = calls.find(call => call.sql.includes('INSERT INTO financial_movements'));
  assert.equal(movement.params[2], endMs);
  assert.equal(movement.params[6], closedAt);
});
