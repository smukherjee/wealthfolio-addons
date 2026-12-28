import assert from "node:assert/strict";
import { test } from "node:test";
import type { ActivityDetails } from "@wealthfolio/addon-sdk";
import { alongside, type Position, rebase } from "./portfolio.ts";
import { buildIncome, buildLedgers, contributors, investmentActivities, portfolioXirr, positionXirr, xirr } from "./returns.ts";

const near = (actual: number | null | undefined, expected: number, by = 1e-6) =>
  assert.ok(actual != null && Math.abs(actual - expected) < by, `${actual} is not near ${expected}`);
const act = (assetId: string, date: string, activityType: string, quantity: number, unitPrice: number, rest = {}) =>
  ({ id: `${assetId}${date}${activityType}`, assetId, assetName: assetId, date, activityType, quantity: String(quantity), unitPrice: String(unitPrice), amount: null, fee: "0", currency: "INR", status: "POSTED", ...rest }) as unknown as ActivityDetails;
const pos = (id: string, quantity: number, value: number, cost: number | null = 100) =>
  ({ id, name: id, symbol: id, currency: "INR", quantity, value, cost, weight: 0, type: "Stock" }) as Position;
const ledgers = (list: ActivityDetails[]) => buildLedgers(list, "UTC", "INR");

test("XIRR solves known rates and refuses what it cannot tell", () => {
  near(xirr([{ date: "2024-01-01", amount: -100 }, { date: "2024-12-31", amount: 110 }]), 0.1);
  near(xirr([{ date: "2023-01-01", amount: -100 }, { date: "2024-01-01", amount: -100 }, { date: "2025-12-31", amount: 100 * 1.2 ** 3 + 100 * 1.2 ** 2 }]), 0.2, 1e-3);
  near(xirr([{ date: "2024-01-01", amount: -100 }, { date: "2024-12-31", amount: 40 }]), -0.6);
  assert.equal(xirr([{ date: "2024-01-01", amount: -100 }]), null);
  assert.equal(xirr([{ date: "2024-01-01", amount: -100 }, { date: "2024-03-01", amount: 120 }]), null);
});

test("a holding's XIRR counts charges, dividends and splits", () => {
  const l = ledgers([
    act("a", "2024-01-01", "BUY", 1, 90, { fee: "10" }),
    act("a", "2024-06-01", "SPLIT", 0, 0, { amount: "10" }),
    act("a", "2024-12-31", "DIVIDEND", 0, 0, { amount: "20", tax: "2" }),
  ]);
  near(positionXirr(l.get("a"), pos("a", 10, 100), "2024-12-31"), 0.2);
});

test("no XIRR when trades do not explain the holding", () => {
  const buy = act("a", "2023-01-01", "BUY", 10, 10);
  assert.equal(positionXirr(ledgers([buy]).get("a"), pos("a", 12, 150), "2025-01-01"), null);
  assert.equal(positionXirr(ledgers([buy, act("a", "2023-02-01", "TRANSFER_IN", 2, 10)]).get("a"), pos("a", 12, 150), "2025-01-01"), null);
  assert.equal(positionXirr(ledgers([{ ...buy, currency: "USD" }]).get("a"), pos("a", 10, 150), "2025-01-01"), null);
  assert.equal(positionXirr(undefined, pos("a", 10, 150), "2025-01-01"), null);
});

test("inherited shares count at their recorded value, moves between accounts do not", () => {
  const received = (is_external: boolean, price = 10) =>
    ledgers([act("a", "2024-01-01", "TRANSFER_IN", 10, price, { metadata: { flow: { is_external } } })]).get("a");
  near(positionXirr(received(true), pos("a", 10, 150), "2024-12-31"), 0.5);
  assert.equal(positionXirr(received(false), pos("a", 10, 150), "2024-12-31"), null);
  assert.equal(positionXirr(received(true, 0), pos("a", 10, 150), "2024-12-31"), null);
});

test("portfolio XIRR reports coverage and adds sold securities only when asked", () => {
  const l = ledgers([
    act("a", "2024-01-01", "BUY", 1, 100),
    act("gone", "2024-01-01", "BUY", 1, 100),
    act("gone", "2024-12-31", "SELL", 1, 50),
  ]);
  const positions = [pos("a", 1, 130), pos("moved", 5, 130)];
  const current = portfolioXirr(l, positions, "2024-12-31", false);
  near(current.rate, 0.3);
  assert.deepEqual([current.coverage, current.sold], [0.5, 0]);
  const all = portfolioXirr(l, positions, "2024-12-31", true);
  near(all.rate, -0.1);
  assert.equal(all.sold, 1);
});

test("a security's dividend counts in a bank account, other bank entries do not", () => {
  const bank = { accountId: "bank" };
  const kept = investmentActivities(
    [
      act("a", "2024-01-01", "BUY", 1, 100, { accountId: "broker" }),
      act("a", "2024-06-01", "DIVIDEND", 0, 0, { ...bank, amount: "5" }),
      act("", "2024-06-01", "INTEREST", 0, 0, { ...bank, amount: "9" }),
      act("", "2024-06-01", "DEPOSIT", 0, 0, { ...bank, amount: "50" }),
    ],
    new Set(["broker"]),
  );
  assert.deepEqual(kept.map((a) => a.activityType), ["BUY", "DIVIDEND"]);
});

test("contributors rank by money, and only losses count as decliners", () => {
  const { up, down } = contributors([pos("a", 1, 150), pos("b", 1, 400, 200), pos("c", 1, 90), pos("d", 1, 999, null), pos("e", 1, 40)]);
  assert.deepEqual(up.map((c) => [c.position.id, c.gain, c.rate]), [["b", 200, 1], ["a", 50, 0.5]]);
  assert.deepEqual(down.map((c) => c.position.id), ["e", "c"]);
});

test("income covers the last year by quarter and remembers the latest payment", () => {
  const pay = (date: string, activityType: string, amount: string, rest = {}) => act("a", date, activityType, 0, 0, { amount, ...rest });
  const income = buildIncome(
    [pay("2025-03-01", "DIVIDEND", "9"), pay("2026-02-01", "DIVIDEND", "100"), pay("2026-05-01", "INTEREST", "40"), pay("2026-05-02", "DIVIDEND", "7", { currency: "USD" })],
    "UTC", "INR", "2026-12-27",
  );
  assert.equal(income.total, 140);
  assert.equal(income.otherCurrency, 1);
  assert.equal(income.latest, "2026-05-02");
  assert.deepEqual(income.quarters.map((q) => [q.label, q.dividend, q.interest]), [
    ["Oct – Dec 2025", 0, 0], ["Jan – Mar 2026", 100, 0], ["Apr – Jun 2026", 0, 40], ["Jul – Sep 2026", 0, 0], ["Oct – Dec 2026", 0, 0],
  ]);
});

test("a later comparison starts level with the portfolio", () => {
  const mine = [["2025-01-01", 100], ["2025-06-01", 120], ["2025-12-01", 150]].map(([time, value]) => ({ time: String(time), value: Number(value) }));
  const shown = rebase(mine, "2025-06-01");
  assert.deepEqual(shown.map((p) => p.value), [10_000, 12_500]);
  assert.deepEqual(alongside(mine, [{ time: "2025-07-01", value: 10 }, { time: "2025-12-01", value: 11 }]).map((p) => Math.round(p.value)), [120, 132]);
  assert.deepEqual(alongside(mine, [{ time: "2020-01-01", value: 10 }]), []);
});
