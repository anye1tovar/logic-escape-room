const test = require('node:test');
const assert = require('node:assert/strict');
const dbPath = require.resolve('../src/db/initDb');
const db = {pool:{}};
require.cache[dbPath] = {id:dbPath, filename:dbPath, loaded:true, exports:db};
const initVisits = require('../src/consumers/adminVisitAccountsConsumer');
const initAccounts = require('../src/consumers/adminFinancialAccountsConsumer');

function mock(balance = 100, existingExpense = null, closedEvents = []) {
  const calls = [];
  const client = { release() {}, async query(sql, params) {
    calls.push({sql,params});
    if (sql.includes('SELECT id, status FROM visit_accounts')) return {rows:[{id:1,status:'OPEN'}]};
    if (sql.includes('SELECT * FROM expenses WHERE id')) return {rows: existingExpense ? [existingExpense] : []};
    if (sql.includes('UPDATE expenses') && sql.includes('RETURNING *')) return {rows: [{id:8}]};
    if (sql.includes('SELECT * FROM cultural_events')) return {rows:[{id:params[0],active:!closedEvents.includes(Number(params[0]))}]};
    if (sql.includes('AS received')) return {rows:[{received:balance,consumed:0,spent:0}]};
    if (sql.includes('AS pending_amount') && sql.includes('FROM visit_accounts')) return {rows:[{pending_amount:100}]};
    if (sql.includes('INSERT INTO visit_payments')) return {rows:[{id:7}]};
    if (sql.includes('INSERT INTO expenses')) return {rows:[{id:8}]};
    if (sql.includes('SELECT id, active FROM financial_accounts')) return {rows:[{id:2,active:true}]};
    if (sql.includes('SUM(amount)') && sql.includes('financial_movements')) return {rows:[{balance:1000}]};
    if (sql.includes('INSERT INTO financial_movements')) return {rows:[{id:9}]};
    return {rows:[]};
  }};
  db.pool.connect = async () => client;
  return calls;
}

const payment = {visitAccountId:1,amount:60,eventId:4,financialAccountId:null,paidAt:1,createdAt:1,createdBy:1,allocations:[]};
test('event-funded visit payment locks the event and does not create a second cash movement', async () => {
  const calls=mock();
  await (await initVisits()).createVisitPayment(payment);
  assert.ok(calls.some(c => c.sql.includes('cultural_events') && c.sql.includes('FOR UPDATE')));
  assert.ok(!calls.some(c => c.sql.includes('INSERT INTO financial_movements')));
  assert.ok(calls.some(c => c.sql === 'COMMIT'));
});
test('insufficient event funds roll back a visit payment', async () => {
  const calls=mock(50);
  await assert.rejects((await initVisits()).createVisitPayment(payment), /saldo disponible/);
  assert.ok(calls.some(c => c.sql === 'ROLLBACK'));
  assert.ok(!calls.some(c => c.sql.includes('INSERT INTO visit_payments')));
});
test('event expense validates funds and records one real outgoing movement', async () => {
  const calls=mock();
  await (await initAccounts()).createExpense({category:'EVENT_SETTLEMENT',costCenter:'ADMINISTRATION',allocationMode:'DIRECT',allocationSource:'DIRECT',description:'Organizador',totalAmount:60,eventId:4,occurredAt:1,createdAt:1,createdBy:1,allocations:[{sourceType:'FINANCIAL_ACCOUNT',financialAccountId:2,amount:60}]});
  assert.equal(calls.filter(c => c.sql.includes('INSERT INTO financial_movements')).length,1);
  assert.ok(calls.some(c => c.sql === 'COMMIT'));
});
test('event expense edits replace the movement and check the remaining balance', async () => {
  const calls = mock(20, {id:8, status:'ACTIVE', event_id:4, total_amount:60});
  const payload = {category:'EVENT_SETTLEMENT',costCenter:'ADMINISTRATION',allocationMode:'DIRECT',allocationSource:'DIRECT',description:'Organizador',totalAmount:80,eventId:4,occurredAt:1,createdAt:1,createdBy:1,allocations:[{sourceType:'FINANCIAL_ACCOUNT',financialAccountId:2,amount:80}]};
  await (await initAccounts()).updateExpense(8, payload);
  assert.ok(calls.some(c => c.sql.includes('cultural_events') && c.sql.includes('FOR UPDATE')));
  assert.ok(calls.some(c => c.sql.includes("SET status = 'VOIDED'")));
  assert.ok(calls.some(c => c.sql === 'COMMIT'));
  const rejectedCalls = mock(20, {id:8, status:'ACTIVE', event_id:4, total_amount:60});
  await assert.rejects((await initAccounts()).updateExpense(8, {...payload, totalAmount:81}), /saldo disponible/);
  assert.ok(rejectedCalls.some(c => c.sql === 'ROLLBACK'));
  assert.ok(!rejectedCalls.some(c => c.sql.includes('UPDATE financial_movements')));
});
test('editing can attach, move or detach an expense while protecting closed events', async () => {
  const base = {category:'SUPPLIES',costCenter:'ADMINISTRATION',allocationMode:'DIRECT',allocationSource:'DIRECT',description:'Gasto',totalAmount:60,occurredAt:1,createdAt:1,createdBy:1,allocations:[{sourceType:'FINANCIAL_ACCOUNT',financialAccountId:2,amount:60}]};
  let calls = mock(100, {id:8, status:'ACTIVE', event_id:null, total_amount:60});
  await (await initAccounts()).updateExpense(8, {...base, eventId:4});
  assert.equal(calls.find(c => c.sql.includes('UPDATE expenses') && c.sql.includes('RETURNING *')).params[14], 4);
  calls = mock(100, {id:8, status:'ACTIVE', event_id:4, total_amount:60});
  await (await initAccounts()).updateExpense(8, {...base, eventId:5});
  assert.deepEqual(calls.filter(c => c.sql.includes('SELECT * FROM cultural_events')).map(c => c.params[0]), [4, 5]);
  calls = mock(100, {id:8, status:'ACTIVE', event_id:4, total_amount:60});
  await (await initAccounts()).updateExpense(8, {...base, eventId:null});
  assert.equal(calls.find(c => c.sql.includes('UPDATE expenses') && c.sql.includes('RETURNING *')).params[14], null);
  calls = mock(100, {id:8, status:'ACTIVE', event_id:4, total_amount:60}, [4]);
  await assert.rejects((await initAccounts()).updateExpense(8, {...base, eventId:null}), /cerrado/);
  assert.ok(calls.some(c => c.sql === 'ROLLBACK'));
  calls = mock(50, {id:8, status:'ACTIVE', event_id:4, total_amount:60});
  await assert.rejects((await initAccounts()).updateExpense(8, {...base, eventId:5}), /saldo disponible/);
  assert.ok(calls.some(c => c.sql === 'ROLLBACK'));
});
