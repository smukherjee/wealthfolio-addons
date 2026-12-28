import assert from "node:assert/strict";
import { test } from "node:test";
import type { ActivityDetails } from "@wealthfolio/addon-sdk";
import { gainYears, isLong, realizedSales, treatmentOf, yearLabel } from "./gains.ts";

const act = (date: string, activityType: string, quantity: number, unitPrice: number, rest = {}) =>
  ({ id: date + activityType, accountId: "a", assetId: "x", assetName: "Example", date, activityType, quantity: String(quantity), unitPrice: String(unitPrice), amount: null, fee: null, currency: "INR", status: "POSTED", ...rest }) as unknown as ActivityDetails;
const sell = (...list: ActivityDetails[]) => realizedSales(list, "UTC", "INR").sales;

test("a sale takes the oldest units first, with charges and splits", () => {
  const sales = sell(
    act("2022-01-01", "BUY", 10, 100, { fee: "10" }),
    act("2022-06-01", "SPLIT", 0, 0, { amount: "2" }),
    act("2023-01-10", "BUY", 10, 80),
    act("2023-03-31", "SELL", 25, 90, { fee: "25" }),
  );
  assert.deepEqual(sales.map((s) => [s.bought, s.quantity, s.cost, s.proceeds, s.long, s.year]), [
    ["2022-01-01", 20, 1010, 1780, true, 2022],
    ["2023-01-10", 5, 400, 445, false, 2022],
  ]);
  const [year] = gainYears(sales);
  assert.deepEqual([year.equityLong, year.equityShort, year.total, yearLabel(year.year)], [770, 45, 815, "2022–23"]);
});

test("units without a recorded cost are counted, not taken as free", () => {
  const sales = sell(
    act("2022-01-01", "BUY", 5, 0),
    act("2022-01-02", "TRANSFER_IN", 5, 50, { metadata: { flow: { is_external: false } } }),
    act("2022-01-03", "TRANSFER_IN", 5, 50, { metadata: { flow: { is_external: true } } }),
    act("2024-05-01", "SELL", 20, 60),
  );
  assert.deepEqual(sales.map((s) => s.cost), [null, null, 250, null]);
  assert.equal(sales[2].received, true);
  const [year] = gainYears(sales);
  assert.deepEqual([year.unknown, year.total], [3, 50]);
});

test("accounts keep their own units, and moving out uses the oldest", () => {
  const sales = sell(
    act("2022-01-01", "BUY", 5, 10, { accountId: "b" }),
    act("2022-01-01", "BUY", 5, 20),
    act("2022-02-01", "BUY", 5, 30),
    act("2022-03-01", "TRANSFER_OUT", 5, 0),
    act("2022-04-01", "SELL", 5, 40),
  );
  assert.deepEqual(sales.map((s) => s.cost), [150]);
});

test("the holding period follows the kind and the day of sale", () => {
  assert.equal(isLong("2023-01-10", "2024-01-10", "equity"), false);
  assert.equal(isLong("2023-01-10", "2024-01-11", "equity"), true);
  assert.equal(isLong("2021-01-10", "2023-06-01", "other"), false);
  assert.equal(isLong("2021-01-10", "2024-08-01", "other"), true);
  assert.equal(isLong("2023-04-01", "2026-12-01", "other"), false);
  assert.equal(isLong("2012-01-01", "2013-06-01", "other"), true);
});

test("names tell equity from the rest", () => {
  for (const name of ["Example Industries", "Example Bond Papers Ltd", "Any Flexi Cap Fund Direct Growth", "Any Long Term Advantage Fund - Growth", "Any Banking & Fin Srvs Gr"])
    assert.equal(treatmentOf(name), "equity", name);
  for (const name of ["Any Ultra Short Bond Fund", "Any Dynamic Term Gr", "Any Liquid BeES", "Any Gold ETF", "Any Conservative Hybrid Reg Gr", "Sovereign Gold Bond 2.5%"])
    assert.equal(treatmentOf(name), "other", name);
});
