// All fixtures are invented.
import assert from "node:assert/strict";
import { test } from "node:test";
import { removeView, type SavedView, saveView } from "./views.ts";

const view = (id: string, name: string, period: "this-month" | "this-year" = "this-month"): SavedView => ({
  id,
  name,
  report: "spending-by-category",
  filters: { period },
});

test("a new name adds a view and the same name replaces it in place", () => {
  const two = saveView(saveView([], view("1", "Food")), view("2", "Travel"));
  assert.deepEqual(two.map((v) => v.id), ["1", "2"]);
  const again = saveView(two, view("3", "food", "this-year"));
  assert.deepEqual(again.map((v) => [v.id, v.name, v.filters.period]), [
    ["1", "food", "this-year"],
    ["2", "Travel", "this-month"],
  ]);
  assert.deepEqual(removeView(again, "1").map((v) => v.name), ["Travel"]);
});
