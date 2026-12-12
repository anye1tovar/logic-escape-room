// Amounts are stored as whole pesos. Only active records affect settlement.
function money(value, label) {
  const amount = Number(value);
  if (!Number.isSafeInteger(amount) || amount < 0) {
    throw new Error(`${label} must be a non-negative whole amount`);
  }
  return amount;
}

function total(records, activeStatus, label) {
  return records.reduce((sum, record) => {
    if (record.status !== activeStatus) return sum;
    const next = sum + money(record.amount, label);
    if (!Number.isSafeInteger(next)) throw new Error(`${label} total is too large`);
    return next;
  }, 0);
}

function calculateEventSettlement({ incomes = [], payments = [], expenses = [] }) {
  const received = total(incomes, "ACTIVE", "income");
  const consumed = total(payments, "CONFIRMED", "payment");
  const spent = total(expenses, "ACTIVE", "expense");
  const balance = received - consumed - spent;
  if (!Number.isSafeInteger(balance)) throw new Error("Event balance is too large");
  return { received, consumed, spent, balance };
}

function assertEventCanSpend(event, settlement, amount) {
  if (!event.active) {
    const error = new Error("El evento está cerrado");
    error.status = 409;
    throw error;
  }
  const requested = money(amount, "amount");
  if (requested === 0 || requested > settlement.balance) {
    const error = new Error("El valor supera el saldo disponible del evento");
    error.status = 409;
    throw error;
  }
}

function assertEventCanUpdateExpense(event, settlement, previousAmount, amount) {
  const previous = money(previousAmount, 'previous expense');
  assertEventCanSpend(event, { ...settlement, balance: settlement.balance + previous }, amount);
}

module.exports = { calculateEventSettlement, assertEventCanSpend, assertEventCanUpdateExpense };
