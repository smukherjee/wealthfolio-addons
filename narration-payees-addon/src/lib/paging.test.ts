import assert from "node:assert/strict";
import { test } from "node:test";
import { pageOf, sortRows } from "./paging.ts";

test("amounts sort as numbers across all rows, blanks last both ways", () => {
  const rows = [{ amount: 9 }, { amount: undefined }, { amount: 100 }, { amount: 20 }];
  const amounts = (desc: boolean) => sortRows(rows, [{ id: "amount", desc }]).map((r) => r.amount);
  assert.deepEqual(amounts(false), [9, 20, 100, undefined]);
  assert.deepEqual(amounts(true), [100, 20, 9, undefined]);
});

test("a page is a slice, and an index past the end falls back to the last page", () => {
  const rows = Array.from({ length: 120 }, (_, i) => i);
  assert.deepEqual(pageOf(rows, 1, 50).rows.slice(0, 2), [50, 51]);
  const last = pageOf(rows, 9, 50);
  assert.equal(last.pageIndex, 2);
  assert.equal(last.pageCount, 3);
  assert.equal(last.rows.length, 20);
  assert.equal(pageOf([], 0, 50).pageCount, 1);
});
