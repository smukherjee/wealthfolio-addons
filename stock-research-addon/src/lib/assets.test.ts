import assert from "node:assert/strict";
import { test } from "node:test";
import { buildAsset, eventsByAsset, totals } from "./assets.ts";

const holding = (name: string, extra = {}) => ({ id: name, name, kind: "property", marketValue: "200", ...extra }) as never;
const event = (id: string, name: string) => ({ id, name }) as never;
const category = (categoryId: string, path: string) => ({ categoryId, name: path.split(" / ").at(-1), path }) as never;
const activity = (id: string, date: string, netAmount: number, extra = {}) =>
  ({ id, accountId: "a", eventId: "e", activityDate: `${date}T12:00:00Z`, netAmount, notes: "", assignments: [], splits: [], ...extra }) as never;

test("events go to the asset they name, or to a sold property with its own category", () => {
  const groups = eventsByAsset(
    [holding("Emaar")],
    [event("e1", "Emaar Palm Gardens"), event("e2", "Old Flat"), event("e3", "Goa trip")],
    [category("c", "Old Flat"), category("d", "Travel / Goa trip")],
  );
  assert.deepEqual(groups.map((g) => [g.name, g.events]), [["Emaar", ["e1"]], ["Old Flat", ["e2"]]]);
});

const group = { id: "Flat", name: "Flat", holding: holding("Flat"), events: ["e"] };

test("adds up paid and received, leaving out deposits and repeated imports", () => {
  const rent = { notes: "UPI/P2A/111111111111/A" };
  const asset = buildAsset(
    group,
    [
      activity("1", "2020-01-01", -100),
      activity("2", "2021-01-01", 10, rent),
      activity("3", "2021-01-01", 10, rent),
      activity("4", "2021-02-01", 30, { splits: [{ taxonomyId: "income_sources", categoryId: "rent", amount: "20" }, { taxonomyId: "income_sources", categoryId: "91536116-f791-43af-8f40-ecc30d909498", amount: "10" }] }),
      activity("5", "2021-03-01", 50, { assignments: [{ categoryId: "91536116-f791-43af-8f40-ecc30d909498" }] }),
      activity("6", "2021-03-01", -999, { eventId: "other" }),
    ],
    [],
    new Map(),
    "Asia/Kolkata",
    "2022-01-01",
  );
  assert.equal(asset.paid, 100);
  assert.equal(asset.received, 30);
  assert.equal(asset.gain, 130);
  assert.equal(asset.repeated, 1);
  assert.equal(asset.purchased, "2020-01-01");
  assert.ok(asset.rate! > 0);
  assert.deepEqual(totals(asset.entries, (e) => e.date.slice(0, 4)), [
    { name: "2020", paid: 100, received: 0 },
    { name: "2021", paid: 0, received: 30 },
  ]);
});

test("without payments uses the purchase price, and without either gives no return", () => {
  const priced = buildAsset({ ...group, holding: holding("Flat", { purchasePrice: "100", purchaseDate: "2020-01-01" }), events: [] }, [], [], new Map(), "Asia/Kolkata", "2022-01-01");
  assert.equal(priced.gain, 100);
  assert.ok(Math.abs(priced.rate! - 0.41) < 0.01);
  const bare = buildAsset({ ...group, events: [] }, [], [], new Map(), "Asia/Kolkata", "2022-01-01");
  assert.equal(bare.gain, null);
  assert.equal(bare.rate, null);
});

test("adds the purchase price when the tagged payments start long after the purchase", () => {
  const paid = (bought: string) =>
    buildAsset(
      { ...group, holding: holding("Flat", { purchasePrice: "100", purchaseDate: bought }) },
      [activity("1", "2020-01-01", -5)],
      [],
      new Map(),
      "Asia/Kolkata",
      "2022-01-01",
    ).paid;
  assert.equal(paid("1985-08-28"), 105);
  // Bought within a year of the first payment: that payment may be the purchase.
  assert.equal(paid("2019-06-01"), 5);
  assert.equal(paid("2020-01-01"), 5);
});
