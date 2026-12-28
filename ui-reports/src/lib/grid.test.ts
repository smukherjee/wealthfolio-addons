// All fixtures are invented.
import assert from "node:assert/strict";
import { test } from "node:test";
import { facets, filteredTotals, filterRows, flatten, NEW_GRID, pageOf, sortRows } from "./grid.ts";
import type { ReportData } from "./model.ts";

const data: ReportData = {
  currency: "INR",
  columns: [
    { key: "name", label: "Category", kind: "text" },
    { key: "amount", label: "Amount", kind: "money" },
    { key: "balance", label: "Balance", kind: "money" },
  ],
  sections: [
    {
      rows: [
        { id: "food", cells: { name: "Food", amount: 300, balance: 5 } },
        { id: "out", depth: 1, cells: { name: "Eating out", amount: 100, balance: 5 } },
        { id: "rent", cells: { name: "Rent", amount: -900, balance: 7 } },
      ],
    },
  ],
  total: { id: "total", cells: { name: "Total", amount: -600, balance: 7 } },
  headline: [],
  notes: [],
};

test("children name their parent, and filters combine", () => {
  const { columns, rows } = flatten(data);
  assert.equal(rows[1].values.name, "Food › Eating out");
  assert.deepEqual(facets(columns, rows)[0].values.length, 3);
  const found = (state: Partial<typeof NEW_GRID>) =>
    filterRows(columns, rows, { ...NEW_GRID, ...state }).map((r) => r.id);
  assert.deepEqual(found({ search: "eat" }), ["0:out"]);
  assert.deepEqual(found({ min: 500 }), ["0:rent"]);
  assert.deepEqual(found({ sets: { name: ["Food"], gone: ["x"] } }), ["0:food"]);
});

test("totals count a child once and leave out columns that do not add up", () => {
  const { rows } = flatten(data);
  const totals = (shown: typeof rows) => filteredTotals(data, rows, shown).map((t) => [t.column.key, t.value]);
  assert.deepEqual(totals(rows.slice(0, 2)), [["amount", 300]]);
  assert.deepEqual(totals([rows[1]]), [["amount", 100]]);
});

test("sorting covers every row before it is paged", () => {
  const sorted = sortRows(flatten(data).rows, [{ id: "amount", desc: true }]);
  assert.deepEqual(pageOf(sorted, 5, 2), { rows: [sorted[2]], pageIndex: 1, pageCount: 2 });
  assert.equal(sorted[0].id, "0:food");
});
