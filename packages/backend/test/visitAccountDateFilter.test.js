const test = require('node:test');
const assert = require('node:assert/strict');
const buildService = require('../src/services/adminVisitAccountsService');

test('visit account dates filter complete Bogota opening days', async () => {
  let received;
  const service = buildService({ listVisitAccounts: async filters => { received = filters; return []; } });
  await service.listVisitAccounts({status:'CLOSED', dateFrom:'2026-12-01', dateTo:'2026-12-11'});
  assert.equal(received.status, 'CLOSED');
  assert.equal(received.dateFromMs, Date.parse('2026-12-01T00:00:00-05:00'));
  assert.equal(received.dateToMs, Date.parse('2026-12-11T23:59:59.999-05:00'));
  await assert.rejects(service.listVisitAccounts({dateFrom:'2026-12-12', dateTo:'2026-12-11'}), /fecha inicial/);
  await assert.rejects(service.listVisitAccounts({dateFrom:'2026-02-30'}), /Fecha inválida/);
});

test('visit account query combines status and opening date filters', async () => {
  const dbPath = require.resolve('../src/db/initDb');
  let query;
  require.cache[dbPath] = {id:dbPath, filename:dbPath, loaded:true, exports:{query: async (sql, values) => { query = {sql, values}; return {rows:[]}; }}};
  const consumer = await require('../src/consumers/adminVisitAccountsConsumer')();
  await consumer.listVisitAccounts({status:'CLOSED', dateFromMs:100, dateToMs:200});
  assert.match(query.sql, /visit\.status = \$1/);
  assert.match(query.sql, /visit\.opened_at >= \$2/);
  assert.match(query.sql, /visit\.opened_at <= \$3/);
  assert.deepEqual(query.values, ['CLOSED', 100, 200]);
});
