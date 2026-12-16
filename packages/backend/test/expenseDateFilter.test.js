const test = require('node:test');
const assert = require('node:assert/strict');
const buildService = require('../src/services/adminFinancialAccountsService');

test('expense date filters cover complete Bogota days and validate the range', async () => {
  let filters;
  const service = buildService({ listExpenses: async value => { filters = value; return {rows: [], total: 0}; } });
  await service.listExpenses({dateFrom:'2026-12-01', dateTo:'2026-12-11', page:2, pageSize:10});
  assert.equal(filters.dateFromMs, Date.parse('2026-12-01T00:00:00-05:00'));
  assert.equal(filters.dateToMs, Date.parse('2026-12-11T23:59:59.999-05:00'));
  assert.equal(filters.offset, 10);
  await assert.rejects(service.listExpenses({dateFrom:'2026-12-12', dateTo:'2026-12-11'}), /dateFrom must be <= dateTo/);
  await assert.rejects(service.listExpenses({dateFrom:'invalid'}), /YYYY-MM-DD/);
});

test('expense count and page queries both use the date filters', async () => {
  const dbPath = require.resolve('../src/db/initDb');
  const calls = [];
  require.cache[dbPath] = {id:dbPath, filename:dbPath, loaded:true, exports:{query: async (sql, values) => {
    calls.push({sql, values});
    return {rows: sql.includes('COUNT(*)') ? [{total: 1}] : [{id: 1}]};
  }}};
  const consumer = await require('../src/consumers/adminFinancialAccountsConsumer')();
  const result = await consumer.listExpenses({dateFromMs:100, dateToMs:200, limit:10, offset:10});
  assert.equal(result.total, 1);
  for (const call of calls) {
    assert.match(call.sql, /expense\.occurred_at >= \$1/);
    assert.match(call.sql, /expense\.occurred_at <= \$2/);
    assert.deepEqual(call.values.slice(0, 2), [100, 200]);
  }
  assert.deepEqual(calls[1].values, [100, 200, 10, 10]);
});
