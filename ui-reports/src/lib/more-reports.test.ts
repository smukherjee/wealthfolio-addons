// All fixtures are invented.
import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  Account, AccountValuation, ActivityDetails, BudgetSnapshot, CashActivity, Holding, Quote, SpendCategory, SpendingReport,
} from "@wealthfolio/addon-sdk";
import { buildBudget, buildIncomeExpenseByMonth, buildIncomeSpendingOverTime } from "./flows.ts";
import { buildAccountBalances, buildBalanceHistory, buildNetWorthOverTime, buildPriceHistory } from "./history.ts";
import { buildAllocation, buildPerformanceByAccount, buildPerformanceByType } from "./investments.ts";
import { buildAccountTransactions, buildInvestmentTransactions, buildTransactions, cashEffect } from "./transactions.ts";

const near = (a: unknown, b: number) => assert.ok(Math.abs(Number(a) - b) < 1e-6, `${a} is not ${b}`);
const label = (s: string) => s;

const categories = [["food", "Food", "expense"], ["out", "Food / Out", "expense"], ["skip", "Skipped", "expense"], ["pay", "Salary", "income"]]
  .map(([categoryId, path, kind]) => ({ categoryId, path, kind, name: path, key: categoryId, taxonomyId: "t" })) as SpendCategory[];

const month = (name: string, income: number, spending: number) => ({
  month: name,
  report: {
    baseCurrency: "INR",
    current: { income, outflow: spending, saved: 0, net: income - spending, count: 2 },
    incomeBreakdown: [{ taxonomyId: "t", categoryId: "pay", amount: income, count: 1 }],
    spendingBreakdown: [{ taxonomyId: "t", categoryId: "out", amount: spending, count: 1 }],
  } as SpendingReport,
});

test("months become columns, and over time they carry a running figure", () => {
  const months = [month("2026-01", 100, 40), month("2026-02", 100, 130)];
  const matrix = buildIncomeExpenseByMonth(months, categories, label);
  near(matrix.total?.cells["2026-02"], -30);
  near(matrix.total?.cells.total, 30);
  const time = buildIncomeSpendingOverTime(months, label);
  near(time.sections[0].rows[1].cells.running, 30);
});

test("budget groups keep their own totals", () => {
  const row = { taxonomyId: "t", categoryId: "food", name: "Food", target: 100, actual: 25, remaining: 75 };
  const data = buildBudget({
    computed: {
      currency: "INR", ungroupedRows: [], incomeRows: [],
      groupRows: [{ group: { id: "g", name: "Needs" }, plannedTotal: 100, actual: 25, remaining: 75, categories: [row] }],
      totals: { spendingPlanned: 100, spendingActual: 25, spendingRemaining: 75 },
    },
  } as unknown as BudgetSnapshot);
  near(data.sections[0].rows[0].cells.used, 0.25);
  near(data.total?.cells.remaining, 75);
});

const cash = (id: string, extra: Partial<CashActivity>) =>
  ({ id, accountId: "a", currency: "INR", activityDate: "2026-01-05", cashFlowBucket: "spending", splits: [], assignments: [], netAmount: -100, visibleSpendingAmount: 100, ...extra }) as CashActivity;

test("transactions are grouped, and excluded split parts are left out", () => {
  const data = buildTransactions("category", {
    activities: [
      cash("1", {
        visibleSpendingAmount: 60,
        splits: [{ categoryId: "out", amount: "60" }, { categoryId: "skip", amount: "40" }] as CashActivity["splits"],
      }),
      cash("2", { cashFlowBucket: "income", netAmount: 500, visibleSpendingAmount: 0 }),
      cash("3", { cashFlowBucket: "neutral" }),
    ],
    categories, excluded: ["skip"], accountNames: new Map([["a", "Bank"]]), base: "INR", dateOf: label,
  });
  assert.deepEqual(data.sections.map((s) => s.title), ["Spending: Food", "Income: Uncategorized"]);
  near(data.headline[0].value, 60);
  near(data.headline[1].value, 500);
});

const activity = (activityType: string, extra: Partial<ActivityDetails> = {}) =>
  ({ id: activityType, accountId: "a", accountName: "Broker", activityType, date: "2026-01-05", createdAt: "2026-01-05", amount: "100", quantity: "2", unitPrice: "50", currency: "INR", assetSymbol: "", status: "POSTED", ...extra }) as ActivityDetails;

test("cash direction follows the transaction type", () => {
  near(cashEffect(activity("BUY"), false), -100);
  near(cashEffect(activity("INTEREST"), true), -100);
  near(cashEffect(activity("TRANSFER_IN", { assetSymbol: "ABC" }), false), 0);
  near(cashEffect(activity("TRANSFER_IN", { assetSymbol: "$CASH-INR" }), false), 100);
  const account = { id: "a", accountType: "CASH", currency: "INR" } as Account;
  const data = buildAccountTransactions(account, [activity("DEPOSIT"), activity("WITHDRAWAL", { amount: "30" })], label);
  near(data.headline[2].value, 70);
});

test("investment transactions list securities only", () => {
  const data = buildInvestmentTransactions({
    activities: [activity("BUY", { assetSymbol: "ABC" }), activity("DEPOSIT")],
    accounts: new Set(["a"]), base: "INR", rate: () => 1, dateOf: label,
  });
  assert.equal(data.sections[0].rows.length, 1);
  near(data.headline[0].value, 100);
});

const valuation = (date: string, cashBalance: number, invested = 0) =>
  ({ accountId: "a", valuationDate: date, cashBalance, cashBalanceBase: cashBalance, investmentMarketValue: invested, investmentMarketValueBase: invested, totalValue: cashBalance + invested, totalValueBase: cashBalance + invested }) as AccountValuation;
const quote = (date: string, close: number) => ({ timestamp: `${date}T12:00:00Z`, close, currency: "INR" }) as Quote;
const account = { id: "a", name: "Broker", accountType: "SECURITIES", currency: "INR" } as Account;
const range = { start: "2026-01-01", end: "2026-03-15" };

test("month ends carry the last known balance and value forward", () => {
  const data = buildNetWorthOverTime({
    accounts: [account], histories: [[valuation("2026-02-10", -50, 200), valuation("2025-12-31", 10, 100)]],
    alternatives: [{ asset: { kind: "property" } as never, quotes: [quote("2026-02-01", 1000)] }],
    base: "INR", rate: () => 1, range, monthLabel: label,
  });
  assert.deepEqual(data.sections[0].rows.map((r) => r.cells.net), [110, 1150, 1150]);
  near(data.sections[0].rows[1].cells.liabilities, 50);
});

test("balances and price history", () => {
  near(buildAccountBalances([account], [valuation("2026-01-01", 5, 10)], "INR").total?.cells.value, 15);
  const history = buildBalanceHistory(account, [valuation("2026-01-20", 5), valuation("2026-03-01", 25)], range, label, label);
  near(history.headline[1].value, 20);
  const prices = buildPriceHistory("ABC", [quote("2026-03-10", 15), quote("2026-01-02", 10), quote("2026-01-30", 12)], { start: "2025-10-01", end: "2026-03-15" }, label);
  assert.deepEqual(prices.sections[0].rows.map((r) => r.cells.close), [12, 15]);
  near(prices.headline[3].value, 0.5);
});

const holding = (type: string, value: number, cost: number) =>
  ({
    holdingType: "security", marketValue: { base: value }, costBasis: { base: cost }, income: { base: 5 },
    instrument: { classifications: { assetType: { name: type }, assetClasses: [{ topLevelCategory: { name: "Equity" }, weight: 6000 }] } },
  }) as unknown as Holding;

test("allocation splits by weight and performance adds up by type", () => {
  const allocation = buildAllocation([holding("Stock", 100, 80)], "assetClasses", "INR");
  assert.deepEqual(allocation.sections[0].rows.map((r) => [r.cells.name, r.cells.value]), [["Equity", 60], ["Not classified", 40]]);
  const performance = buildPerformanceByType([holding("Stock", 100, 80), holding("Stock", 50, 60)], "INR");
  near(performance.total?.cells.unrealized, 10);
  near(performance.total?.cells.total, 20);
  const byAccount = buildPerformanceByAccount([{ account, result: null }], null, "INR");
  assert.equal(byAccount.total, undefined);
});
