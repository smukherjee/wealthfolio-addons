import assert from "node:assert/strict";
import { test } from "node:test";
import { filterRows, isFiltered, NO_FILTERS } from "./filters.ts";
import type { Filters } from "./filters.ts";

const rows = [
  { mode: "UPI", date: "2026-01-05", account: "Savings", amount: -250, payee: "Store", narration: "UPI/1" },
  { mode: "NEFT", date: "2026-02-10", account: "Salary", amount: 900, narration: "NEFT-ABC" },
  { mode: "UPI", date: "2026-03-15", account: "Salary", payee: "Cafe", narration: "UPI/2" },
];

const dates = (filters: Partial<Filters>) =>
  filterRows(rows, { ...NO_FILTERS, ...filters }).map((row) => row.date.slice(5, 7));

test("each filter narrows the rows, and they combine", () => {
  assert.deepEqual(dates({}), ["01", "02", "03"]);
  assert.deepEqual(dates({ from: "2026-02-10", to: "2026-02-10" }), ["02"]);
  assert.deepEqual(dates({ accounts: new Set(["Salary"]), modes: new Set(["UPI"]) }), ["03"]);
  assert.deepEqual(dates({ payees: new Set(["Store"]) }), ["01"]);
  assert.deepEqual(dates({ noPayee: true }), ["02"]);
  assert.deepEqual(dates({ search: "abc" }), ["02"]);
});

test("an amount range ignores the sign and leaves out rows with no amount", () => {
  assert.deepEqual(dates({ min: 200, max: 300 }), ["01"]);
  assert.deepEqual(dates({ min: 0 }), ["01", "02"]);
});

test("filters are active only when something is set", () => {
  assert.equal(isFiltered({ ...NO_FILTERS, accounts: new Set() }), false);
  assert.equal(isFiltered({ ...NO_FILTERS, min: 0 }), true);
});
