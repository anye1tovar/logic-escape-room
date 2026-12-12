const test = require("node:test");
const assert = require("node:assert/strict");
const { calculateEventSettlement, assertEventCanSpend, assertEventCanUpdateExpense } = require("../src/services/eventSettlement");

test("settles individual receipts, visit payments and expenses without counting voided records", () => {
  const result = calculateEventSettlement({
    incomes: [{ amount: 40000, status: "ACTIVE" }, { amount: 80000, status: "ACTIVE" }, { amount: 20000, status: "VOIDED" }],
    payments: [{ amount: 45000, status: "CONFIRMED" }, { amount: 5000, status: "VOIDED" }],
    expenses: [{ amount: 50000, status: "ACTIVE" }, { amount: 10000, status: "VOIDED" }],
  });
  assert.deepEqual(result, { received: 120000, consumed: 45000, spent: 50000, balance: 25000 });
  assert.doesNotThrow(() => assertEventCanSpend({ active: true }, result, 25000));
  assert.throws(() => assertEventCanSpend({ active: true }, result, 25001), /saldo disponible/);
  assert.throws(() => assertEventCanSpend({ active: false }, result, 1), /cerrado/);
});

test("rejects invalid monetary amounts", () => {
  assert.throws(() => calculateEventSettlement({ incomes: [{ status: "ACTIVE", amount: 1.5 }] }), /whole amount/);
  assert.throws(() => calculateEventSettlement({ expenses: [{ status: "ACTIVE", amount: -1 }] }), /whole amount/);
});

test("editing an event expense restores its previous amount when checking the available balance", () => {
  const settlement = { balance: 25000 };
  assert.doesNotThrow(() => assertEventCanUpdateExpense({ active: true }, settlement, 50000, 75000));
  assert.throws(() => assertEventCanUpdateExpense({ active: true }, settlement, 50000, 75001), /saldo disponible/);
  assert.throws(() => assertEventCanUpdateExpense({ active: false }, settlement, 50000, 10000), /cerrado/);
});
