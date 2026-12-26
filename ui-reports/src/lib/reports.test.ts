// All fixtures are invented.
import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  Account, AccountValuation, ActivityDetails, AlternativeAssetHolding, CashActivity, Holding, SpendCategory, SpendingReport,
} from "@wealthfolio/addon-sdk";
import { buildCreditCardDebt, buildNetWorth, buildPortfolioByAccount, buildPortfolioByType } from "./assets.ts";
import { buildCapitalGains, matchSales } from "./gains.ts";
import { addMonths, comparisonRanges, localDate, monthComparison, monthsIn, periodRange, toInstants } from "./periods.ts";
import {
  buildCategoryByMonth, buildComparison, buildSpendingByCategory, buildSpendingByPayee, categoryTotals, defaultCategories, payeeTotals,
} from "./spending.ts";
import { buildTaxTransactions } from "./taxes.ts";

const near = (a: unknown, b: number) => assert.ok(Math.abs(Number(a) - b) < 1e-6, `${a} is not ${b}`);
const inr = (c: string) => (c === "INR" ? 1 : c === "USD" ? 80 : null);

const categories = [
  ["bills", "Bills & Utilities", "expense"],
  ["power", "Bills & Utilities / Electricity", "expense"],
  ["food", "Food", "expense"],
  ["cash", "Cash", "expense"],
  ["tax", "Taxes / Income Tax", "expense"],
  ["taxi", "Transport / Taxi", "expense"],
  ["int", "Interest", "income"],
].map(([categoryId, path, kind]) => ({
  categoryId, path, kind, key: categoryId, taxonomyId: "t", name: path.split(" / ").at(-1),
})) as SpendCategory[];

const line = (categoryId: string, amount: number) => ({ taxonomyId: "t", categoryId, amount, count: 1 });
const report = (rows: ReturnType<typeof line>[], days: SpendingReport["byDayByCategory"] = []) =>
  ({
    baseCurrency: "INR",
    current: { income: 0, outflow: 0, saved: 0, net: 0, count: 1 },
    prior: { income: 0, outflow: 0, saved: 0, net: 0, count: 0 },
    spendingBreakdown: rows, incomeBreakdown: [], savingsBreakdown: [], byDay: [], byDayByCategory: days,
  }) as SpendingReport;

test("months clamp to the last day, and cross years both ways", () => {
  assert.equal(addMonths("2026-03-31", -1), "2026-02-28");
  assert.equal(addMonths("2026-01-15", -1), "2025-12-15");
  assert.equal(addMonths("2025-12-31", 2), "2026-02-28");
});

test("the financial year follows its start month", () => {
  assert.deepEqual(periodRange("this-year", "2026-12-26", 4), { start: "2026-04-01", end: "2026-12-26" });
  assert.deepEqual(periodRange("this-year", "2026-02-10", 4), { start: "2025-04-01", end: "2026-02-10" });
  assert.deepEqual(periodRange("last-year", "2026-12-26", 4), { start: "2025-04-01", end: "2026-03-31" });
  assert.deepEqual(periodRange("last-year", "2026-12-26", 1), { start: "2025-01-01", end: "2025-12-31" });
});

test("part periods are compared with the same part of the one before", () => {
  assert.deepEqual(comparisonRanges("month-to-date", "2026-12-26", 4).previous, { start: "2026-11-01", end: "2026-11-26" });
  assert.deepEqual(comparisonRanges("last-month", "2026-12-26", 4).previous, { start: "2026-10-01", end: "2026-10-31" });
  assert.deepEqual(comparisonRanges("last-year", "2026-12-26", 4).previous, { start: "2024-04-01", end: "2025-03-31" });
  assert.deepEqual(monthComparison("2026-11", "2026-12-26").current, { start: "2026-11-01", end: "2026-11-30" });
});

test("ranges become instants in the user's time zone", () => {
  assert.deepEqual(toInstants({ start: "2026-12-01", end: "2026-12-31" }, "Asia/Kolkata"), {
    startDate: "2026-11-30T18:30:00.000Z",
    endDate: "2026-12-31T18:29:59.999Z",
  });
  // Clocks change on 8 March 2026 in New York.
  assert.deepEqual(toInstants({ start: "2026-03-08", end: "2026-03-08" }, "America/New_York"), {
    startDate: "2026-03-08T05:00:00.000Z",
    endDate: "2026-03-09T03:59:59.999Z",
  });
  assert.equal(localDate("2026-11-30T18:30:00Z", "Asia/Kolkata"), "2026-12-01");
  assert.equal(monthsIn({ start: "2025-11-01", end: "2026-01-05" }).join(), "2025-11,2025-12,2026-01");
});

test("subcategories add up under their parent without being counted twice", () => {
  const data = buildSpendingByCategory(report([line("power", 60), line("bills", 40), line("food", 50), line("__uncategorized__", 10)]), categories);
  assert.equal(data.total?.cells.amount, 160);
  assert.deepEqual(data.sections[0].rows.map((r) => [r.depth, r.cells.name, r.cells.amount]), [
    [0, "Bills & Utilities", 100], [1, "Electricity", 60], [1, "Bills & Utilities (general)", 40],
    [0, "Food", 50], [0, "Uncategorized", 10],
  ]);
});

test("a category comparison lines both periods up", () => {
  const totals = categoryTotals([[line("food", 50)], [line("food", 40), line("cash", 20)]], categories);
  const data = buildComparison("Category", totals, "INR", { current: "Now", previous: "Before" }, 0);
  assert.deepEqual(data.sections[0].rows.map((r) => [r.cells.name, r.cells.change, r.cells.changePct]), [["Food", 10, 0.25], ["Cash", -20, -1]]);
  assert.equal(data.total?.cells.change, -10);
});

const cash = (id: string, spent: number, extra: Partial<CashActivity> = {}) =>
  ({
    id, accountId: "bank", currency: "INR", activityDate: "2026-12-05T00:00:00Z", cashFlowBucket: "spending",
    visibleSpendingAmount: spent, netAmount: -spent, netAmountBase: -spent, assignments: [], splits: [],
    payee: { id: "shop", name: "Corner Shop" }, ...extra,
  }) as unknown as CashActivity;

test("payees net off refunds, convert currencies and count what cannot be converted", () => {
  const data = buildSpendingByPayee(
    [
      cash("1", 100), cash("2", -30),
      cash("3", 2, { currency: "USD", netAmountBase: -160, payee: null }),
      cash("4", 5, { currency: "USD", netAmountBase: null }),
      cash("5", 0),
    ],
    "INR",
  );
  assert.deepEqual(data.sections[0].rows.map((r) => [r.cells.name, r.cells.count, r.cells.amount]), [["No payee", 1, 160], ["Corner Shop", 2, 70]]);
  assert.equal(data.total?.cells.amount, 230);
  assert.ok(data.notes.some((n) => n.startsWith("1 transaction is left out")));
  assert.deepEqual(payeeTotals([[cash("1", 10)], [cash("2", 7)]], "INR").totals[0].values, [10, 7]);
});

test("category by month includes subcategories and empty months", () => {
  const day = (date: string, categoryId: string, amount: number) => ({ date, taxonomyId: "t", categoryId, amount, count: 1 });
  assert.deepEqual(defaultCategories(categories, /\bbills?\b|electric/i), ["bills"]);
  const data = buildCategoryByMonth(
    report([], [day("2026-10-02", "power", 30), day("2026-12-03", "bills", 20), day("2026-12-03", "food", 99)]),
    categories, ["bills"], { start: "2026-10-01", end: "2026-12-26" }, (m) => m,
  );
  assert.deepEqual(data.chart?.items.map((i) => i.values[0]), [30, 0, 20]);
  assert.equal(data.total?.cells.amount, 50);
});

const account = (id: string, accountType: string, extra: Partial<Account> = {}) =>
  ({ id, name: id, accountType, currency: "INR", isArchived: false, ...extra }) as Account;
const valuation = (accountId: string, cashValue: number, invested = 0, cost = 0) =>
  ({
    accountId, valuationDate: "2026-12-25", cashBalance: cashValue, cashBalanceBase: cashValue, investmentMarketValueBase: invested,
    totalValueBase: cashValue + invested, costBasisBase: cost, valueStatus: "complete", basisStatus: "complete",
  }) as AccountValuation;

const accounts = [
  account("bank", "CASH"), account("overdrawn", "CASH"), account("card", "CREDIT_CARD"), account("broker", "SECURITIES"),
  account("old", "CASH", { isArchived: true }), account("new", "CASH"),
];
const valuations = [valuation("bank", 1000), valuation("overdrawn", -100), valuation("card", -200), valuation("broker", 50, 5000, 4000), valuation("old", 9999)];

test("net worth counts negative cash, cards and loans as liabilities", () => {
  const other = [
    { id: "home", kind: "property", name: "Home", currency: "INR", marketValue: "10000" },
    { id: "loan", kind: "liability", name: "Home loan", currency: "INR", marketValue: "3000" },
    { id: "far", kind: "vehicle", name: "Car", currency: "XYZ", marketValue: "5" },
  ] as AlternativeAssetHolding[];
  const data = buildNetWorth(accounts, valuations, other, "INR", inr, "2026-12-26");
  assert.deepEqual(data.headline.map((h) => h.value), [16050, 3300, 12750]);
  assert.ok(data.notes.some((n) => n.startsWith("1 account has no calculated balance")));
  assert.ok(data.notes.some((n) => n.startsWith("1 other asset is left out")));
});

test("credit card debt lists only cards", () => {
  const data = buildCreditCardDebt(accounts, valuations, "INR");
  assert.deepEqual(data.sections[0].rows.map((r) => [r.cells.name, r.cells.amount]), [["card", 200]]);
});

test("portfolio by account and by type agree on value and gain", () => {
  const byAccount = buildPortfolioByAccount(accounts, valuations, "INR");
  assert.equal(byAccount.total?.cells.value, 5050);
  assert.equal(byAccount.total?.cells.gain, 1000);
  const holding = (id: string, type: string | null, value: number | null, cost: number | null) =>
    ({
      id, holdingType: "security", localCurrency: "INR", marketValue: { base: value, local: value }, costBasis: { base: cost, local: cost },
      instrument: { id, name: id, symbol: id, classifications: { assetType: type ? { name: type } : null } },
    }) as Holding;
  const cashHolding = { id: "c", holdingType: "cash", localCurrency: "INR", marketValue: { base: 50, local: 50 } } as Holding;
  const byType = buildPortfolioByType([holding("a", "Stock", 3000, 2500), holding("b", "Fund", 2000, 1500), holding("n", null, null, 1), cashHolding], "INR");
  assert.equal(byType.total?.cells.value, 5050);
  assert.equal(byType.total?.cells.gain, 1000);
  const unknownCost = buildPortfolioByType([holding("a", "Stock", 3000, null)], "INR");
  assert.equal(unknownCost.total?.cells.gain, null);
});

let serial = 0;
const act = (activityType: string, date: string, quantity: number, amount: number, extra: Partial<ActivityDetails> = {}) =>
  ({
    id: `x${++serial}`, activityType, date, quantity: String(quantity), unitPrice: null, amount: String(amount), fee: "0", currency: "INR",
    accountId: "broker", accountName: "Broker", assetId: "ACME", assetSymbol: "ACME", createdAt: "2026-01-01", status: "POSTED", ...extra,
  }) as ActivityDetails;
const dateOf = (a: ActivityDetails) => a.date;

test("sales use the oldest lots, across a split", () => {
  const sales = matchSales([
    act("SELL", "2026-06-01", 30, 900),
    act("BUY", "2024-01-01", 10, 200),
    act("SPLIT", "2025-01-01", 0, 2),
    act("BUY", "2026-01-01", 20, 400),
    act("SELL", "2026-05-01", 5, 1, { status: "VOID" }),
  ], dateOf);
  assert.deepEqual(sales.map((s) => [s.quantity, s.proceeds, s.lot?.cost, s.lot?.date]), [[20, 600, 200, "2024-01-01"], [10, 300, 200, "2026-01-01"]]);
  const data = buildCapitalGains(sales, { start: "2026-04-01", end: "2027-03-31" }, "INR", inr, 12, 500);
  assert.deepEqual(data.headline.map((h) => h.value), [100, 400, 500]);
  assert.equal(data.total?.cells.gain, 500);
});

test("held exactly the threshold is still short-term", () => {
  const sales = matchSales([act("BUY", "2025-05-01", 1, 10), act("SELL", "2026-05-01", 1, 15)], dateOf);
  const data = buildCapitalGains(sales, { start: "2026-04-01", end: "2027-03-31" }, "INR", inr, 12, null);
  assert.deepEqual(data.headline.map((h) => h.value), [5, 0, null]);
});

test("a transfer between accounts keeps the purchase date and cost", () => {
  const other = { accountId: "second", accountName: "Second" };
  const sales = matchSales([
    act("BUY", "2020-01-01", 10, 100), act("TRANSFER_OUT", "2025-01-01", 10, 0), act("TRANSFER_IN", "2025-01-03", 10, 0, other),
    act("SELL", "2026-05-01", 10, 300, other),
  ], dateOf);
  assert.deepEqual(sales.map((s) => [s.lot?.date, s.lot?.cost, s.lot?.fromTransfer]), [["2020-01-01", 100, false]]);
});

test("a sale without a purchase never reports a gain", () => {
  const sales = matchSales([act("BUY", "2026-01-01", 4, 40), act("SELL", "2026-05-01", 10, 200)], dateOf);
  const data = buildCapitalGains(sales, { start: "2026-04-01", end: "2027-03-31" }, "INR", inr, 12, null);
  assert.equal(data.total?.cells.gain, 40);
  const unknown = data.sections.at(-1);
  assert.equal(unknown?.title, "Purchase not found");
  assert.deepEqual([unknown?.rows[0].cells.proceeds, unknown?.rows[0].cells.gain], [120, null]);
});

test("foreign gains convert each side at its own date, and are left out without a rate", () => {
  const usd = { currency: "USD" };
  const sales = matchSales([act("BUY", "2026-01-01", 1, 10, usd), act("SELL", "2026-05-01", 1, 10, usd)], dateOf);
  const range = { start: "2026-04-01", end: "2027-03-31" };
  near(buildCapitalGains(sales, range, "INR", (_, d) => (d < "2026-02-01" ? 80 : 90), 12, null).total?.cells.gain, 100);
  const none = buildCapitalGains(sales, range, "INR", () => null, 12, null);
  assert.equal(none.total, undefined);
  assert.ok(none.notes.some((n) => n.startsWith("1 line is left out")));
});

test("tax report groups income before tax, bank categories and refunds, once each", () => {
  const assign = (categoryId: string) => [{ categoryId }] as unknown as CashActivity["assignments"];
  const data = buildTaxTransactions({
    activities: [
      act("DIVIDEND", "2026-05-01", 0, 90, { id: "d1", tax: "10" }),
      act("INTEREST", "2026-05-02", 0, 40, { accountId: "card" }),
      act("INTEREST", "2026-05-02", 0, 25, { id: "i1" }),
      act("CREDIT", "2026-05-03", 0, 5, { subtype: "TAX_REFUND" }),
      act("SELL", "2026-05-03", 1, 5),
    ],
    cash: [
      cash("t1", 200, { assignments: assign("tax") }),
      cash("t2", 50, { assignments: assign("taxi") }),
      cash("i1", 0, { cashFlowBucket: "income", netAmount: 25, assignments: assign("int") }),
      cash("i2", 0, { cashFlowBucket: "income", netAmount: 60, assignments: assign("int") }),
    ],
    categories, cardAccounts: new Set(["card"]), accountNames: new Map([["bank", "Bank"]]), base: "INR", rate: inr, dateOf: (d) => d.slice(0, 10),
  });
  assert.deepEqual(data.headline.map((h) => h.value), [100, 85, 205]);
  assert.deepEqual(data.sections.map((s) => s.rows.length), [1, 2, 2]);
});
