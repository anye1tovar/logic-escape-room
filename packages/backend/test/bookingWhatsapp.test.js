const test = require('node:test');
const assert = require('node:assert/strict');
const dbPath = require.resolve('../src/db/initDb');
let captured;
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { query: async (sql, params) => { captured = { sql, params }; return { rows: [{ id: 1 }] }; } } };
const initConsumer = require('../src/consumers/bookingConsumer');

test('persists a username separately from the telephone', async () => {
  const consumer = await initConsumer();
  await consumer.createBooking({ date: '2027-01-01', whatsappUsername: 'ana.123' });
  assert.match(captured.sql, /whatsapp_username/);
  assert.equal(captured.params[7], null);
  assert.equal(captured.params[26], 'ana.123');
});

test('keeps existing phone-only bookings compatible', async () => {
  const consumer = await initConsumer();
  await consumer.createBooking({ date: '2027-01-01', whatsapp: '+573001234567' });
  assert.equal(captured.params[7], '+573001234567');
  assert.equal(captured.params[26], null);
});
