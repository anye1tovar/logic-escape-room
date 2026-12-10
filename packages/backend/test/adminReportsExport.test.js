const test = require("node:test");
const assert = require("node:assert/strict");
const buildAdminReportsService = require("../src/services/adminReportsService");

test("financial CSV exports all matching movements without report pagination", async () => {
  const movements = Array.from({ length: 120 }, (_, index) => ({
    occurred_at: Date.parse("2026-01-15T12:00:00Z"),
    type: index % 2 ? "EXPENSE" : "INCOME",
    financial_account_name: "Caja",
    amount: index + 1,
  }));
  let receivedFilters;
  const service = buildAdminReportsService({
    async listFinancialMovements(filters) {
      receivedFilters = filters;
      return movements.slice(filters.offset, filters.limit == null ? undefined : filters.offset + filters.limit);
    },
  });

  const file = await service.exportCsv({
    exportType: "financial_movements",
    dateFrom: "2026-01-01",
    dateTo: "2026-12-31",
    page: 2,
    limit: 50,
  });

  assert.equal(receivedFilters.limit, null);
  assert.equal(receivedFilters.offset, 0);
  assert.equal(receivedFilters.dateFrom, "2026-01-01");
  assert.equal(receivedFilters.dateTo, "2026-12-31");
  assert.equal(file.content.split("\r\n").length, 121);
});
