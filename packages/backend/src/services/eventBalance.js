// Call inside a transaction. The event row serializes all balance-changing operations.
async function lockEvent(client, id) {
  const result = await client.query('SELECT * FROM cultural_events WHERE id = $1 FOR UPDATE', [id]);
  if (!result.rows[0]) { const error = new Error('Evento no encontrado'); error.status = 404; throw error; }
  return result.rows[0];
}

async function balance(client, id) {
  const result = await client.query(`SELECT
    COALESCE((SELECT SUM(amount) FROM event_incomes WHERE event_id = $1 AND status = 'ACTIVE'), 0) AS received,
    COALESCE((SELECT SUM(amount) FROM visit_payments WHERE event_id = $1 AND status = 'CONFIRMED'), 0) AS consumed,
    COALESCE((SELECT SUM(total_amount) FROM expenses WHERE event_id = $1 AND status = 'ACTIVE'), 0) AS spent`, [id]);
  const row = result.rows[0];
  const received = Number(row.received), consumed = Number(row.consumed), spent = Number(row.spent);
  return { received, consumed, spent, balance: received - consumed - spent };
}

async function assertAvailable(client, id, amount) {
  const event = await lockEvent(client, id);
  const settlement = await balance(client, id);
  require('./eventSettlement').assertEventCanSpend(event, settlement, amount);
  return settlement;
}

module.exports = { lockEvent, balance, assertAvailable };
