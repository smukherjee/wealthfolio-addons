// All fixtures are invented.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { SpendCategory } from "@wealthfolio/addon-sdk";
import { hrefFor } from "./links.ts";
import { categoryTotals } from "./spending.ts";

const period = { start: "2026-12-01", end: "2026-12-26" };

test("spending links carry the report's dates and the row's filter", () => {
  assert.equal(
    hrefFor({ to: "spending", payee: "p1", flows: ["spending"] }, period),
    "/activities?tab=spending&from=2026-12-01&to=2026-12-26&payees=p1&flows=spending",
  );
  assert.match(hrefFor({ to: "spending", payee: null }, period), /status=no_payee/);
  assert.equal(
    hrefFor({ to: "activity", account: "a", date: "2026-12-05", type: "BUY", search: "ABC" }),
    "/activities?account=a&from=2026-12-05&to=2026-12-05&types=BUY&q=ABC",
  );
  assert.equal(hrefFor({ to: "asset", id: "x/y" }), "/holdings/x%2Fy");
});

test("a category opens by id, a subcategory on its own, and uncategorized by status", () => {
  const categories = [["f", "Food"], ["o", "Food / Out"]].map(
    ([categoryId, path]) => ({ categoryId, path, name: path }) as SpendCategory,
  );
  const line = (categoryId: string) => ({ taxonomyId: "t", categoryId, amount: 1, count: 1 });
  const totals = categoryTotals([[line("o"), line("f"), line("__uncategorized__")]], categories);
  const food = totals.find((t) => t.label === "Food")!;
  assert.deepEqual(food.link, { to: "spending", categories: ["f"] });
  assert.deepEqual(food.children.find((c) => c.label === "Out")!.link, { to: "spending", subcategory: "o" });
  assert.deepEqual(totals.find((t) => t.label === "Uncategorized")!.link, { to: "spending", uncategorized: true });
});
