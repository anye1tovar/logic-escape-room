const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeWhatsAppUsername } = require('../src/services/whatsappContact');

test('normalizes an optional username without treating it as a phone', () => {
  assert.equal(normalizeWhatsAppUsername('  @ana.123_  '), 'ana.123_');
  assert.equal(normalizeWhatsAppUsername(null), null);
  assert.equal(normalizeWhatsAppUsername(' '), null);
});

test('rejects malformed usernames', () => {
  for (const value of ['@', '123', '@@ana', 'ana name', 'ana!']) {
    assert.throws(() => normalizeWhatsAppUsername(value), { status: 400 });
  }
});
