import type { AddonContext, CashActivity } from "@wealthfolio/addon-sdk";
import {
  buildCreditCardDebt,
  buildNetWorth,
  buildPortfolioByAccount,
  buildPortfolioByType,
  isInvestmentAccount,
} from "../lib/assets.ts";
import {
  buildBudget,
  buildIncomeExpenseByMonth,
  buildIncomeSpendingComparison,
  buildIncomeSpendingOverTime,
  type MonthReport,
} from "../lib/flows.ts";
import {
  buildAccountBalances,
  buildBalanceHistory,
  buildNetWorthOverTime,
  buildPriceHistory,
  monthEnds,
} from "../lib/history.ts";
import {
  ALLOCATIONS,
  type AllocationId,
  buildAllocation,
  buildPerformanceByAccount,
  buildPerformanceByType,
} from "../lib/investments.ts";
import { buildAccountTransactions, buildInvestmentTransactions, buildTransactions } from "../lib/transactions.ts";
import { buildCapitalGains, gainRateRequests, matchSales } from "../lib/gains.ts";
import type { RateFn, ReportData } from "../lib/model.ts";
import {
  addDays,
  addMonths,
  type DateRange,
  localDate,
  monthComparison,
  monthsIn,
  monthRange,
  resolveTimeZone,
  toInstants,
} from "../lib/periods.ts";
import {
  buildCategoryByMonth,
  buildComparison,
  buildMonthly,
  buildSpendingByCategory,
  buildSpendingByPayee,
  categoryTotals,
  payeeTotals,
} from "../lib/spending.ts";
import { activityTaxGroup, buildTaxTransactions } from "../lib/taxes.ts";

export interface Environment {
  base: string;
  timeZone: string;
  today: string;
}

export interface ReportParams {
  range: DateRange;
  previous: DateRange;
  labels: { current: string; previous: string };
  month: string;
  categories: string[];
  longTermMonths: number;
  monthLabel: (month: string) => string;
  dayLabel: (date: string) => string;
  /** The chosen account, security or way of splitting. */
  choice: string;
}

/** The longest run of months that month-by-month reports ask Spending for. */
const MAX_MONTHS = 36;
const MATRIX_MONTHS = 12;

export interface Option {
  id: string;
  label: string;
}

/** What a report's second choice offers. */
export async function loadOptions(pick: "account" | "security" | "allocation", ctx: AddonContext): Promise<Option[]> {
  if (pick === "allocation") return Object.entries(ALLOCATIONS).map(([id, label]) => ({ id, label }));
  const accounts = (await ctx.api.accounts.getAll()).filter((a) => !a.isArchived);
  const byLabel = (a: Option, b: Option) => a.label.localeCompare(b.label);
  if (pick === "account") return accounts.map((a) => ({ id: a.id, label: a.name })).sort(byLabel);
  const securities = new Map(
    (await investmentHoldings(ctx)).flatMap((h) =>
      h.holdingType !== "cash" && h.instrument
        ? [[h.instrument.id, h.instrument.name || h.instrument.symbol] as const]
        : [],
    ),
  );
  return [...securities].map(([id, label]) => ({ id, label })).sort(byLabel);
}

async function investmentHoldings(ctx: AddonContext) {
  const accountIds = (await ctx.api.accounts.getAll()).filter(isInvestmentAccount).map((a) => a.id);
  return accountIds.length ? ctx.api.portfolio.getHoldings({ type: "accounts", accountIds }) : [];
}

/** Runs `task` over `items` a few at a time, keeping their order. */
async function inBatches<T, R>(items: T[], task: (item: T) => Promise<R>, size = 6): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += size) results.push(...(await Promise.all(items.slice(i, i + size).map(task))));
  return results;
}

export async function loadEnvironment(ctx: AddonContext): Promise<Environment> {
  const settings = await ctx.api.settings.get();
  const timeZone = resolveTimeZone(settings.timezone);
  return { base: settings.baseCurrency, timeZone, today: localDate(new Date().toISOString(), timeZone) };
}

const PAGE = 1000;

async function cashActivities(ctx: AddonContext, range: DateRange, timeZone: string): Promise<CashActivity[]> {
  const items = new Map<string, CashActivity>();
  for (let offset = 0; ; offset += PAGE) {
    const page = await ctx.api.spending.searchCashActivities({
      ...toInstants(range, timeZone),
      sortBy: "date",
      sortDir: "asc",
      offset,
      limit: PAGE,
    });
    for (const item of page.items) if (item.status === "POSTED") items.set(item.id, item);
    if (page.items.length === 0 || offset + page.items.length >= page.totalCount) return [...items.values()];
  }
}

async function loadRates(
  ctx: AddonContext,
  base: string,
  requests: { currency: string; date: string }[],
): Promise<RateFn> {
  const wanted = new Map(
    requests.filter((r) => r.currency !== base).map((r) => [`${r.currency}|${r.date}`, r]),
  );
  const rates = new Map<string, number>();
  const pairs = [...wanted.values()].map((r) => ({ fromCurrency: r.currency, toCurrency: base, date: r.date }));
  for (let i = 0; i < pairs.length; i += 500) {
    for (const r of await ctx.api.exchangeRates.getRatesForDates(pairs.slice(i, i + 500))) {
      if (r.rate !== null) rates.set(`${r.fromCurrency}|${r.date}`, r.rate);
    }
  }
  return (currency, date) => (currency === base ? 1 : (rates.get(`${currency}|${date}`) ?? null));
}

async function accountsWithValuations(ctx: AddonContext) {
  const accounts = (await ctx.api.accounts.getAll()).filter((a) => !a.isArchived);
  const valuations = accounts.length
    ? await ctx.api.portfolio.getLatestValuations(accounts.map((a) => a.id))
    : [];
  return { accounts, valuations };
}

const NEEDS_SPENDING = new Set([
  "bills-per-month",
  "cash-per-month",
  "spending-by-category",
  "spending-by-payee",
  "compare-categories",
  "compare-payees",
  "compare-income",
  "monthly",
  "monthly-income-expenses",
  "income-spending-time",
  "transactions-by-category",
  "transactions-by-payee",
  "budget",
]);

const nothing = (currency: string, empty: string): ReportData => ({
  currency,
  columns: [],
  sections: [],
  headline: [],
  notes: [],
  empty,
});

export const last12Months = (today: string): DateRange => ({
  start: addMonths(`${today.slice(0, 7)}-01`, -11),
  end: today,
});

/** Loads a report and records the dates its row links should use. */
export async function loadReport(
  id: string,
  ctx: AddonContext,
  env: Environment,
  p: ReportParams,
): Promise<ReportData> {
  const data = await buildReport(id, ctx, env, p);
  const period = id === "budget" ? monthRange(p.month) : id === "monthly" ? monthComparison(p.month, env.today).current : p.range;
  return { ...data, period };
}

async function buildReport(
  id: string,
  ctx: AddonContext,
  env: Environment,
  p: ReportParams,
): Promise<ReportData> {
  const { base, timeZone, today } = env;
  const { spending, portfolio, activities } = ctx.api;
  const report = (range: DateRange) => spending.getReport(toInstants(range, timeZone));

  if (NEEDS_SPENDING.has(id) && !(await spending.isEnabled())) {
    return nothing(base, "This report needs Spending. Turn it on in Wealthfolio’s settings and choose the accounts to include.");
  }

  switch (id) {
    case "bills-per-month":
    case "cash-per-month": {
      const range = last12Months(today);
      const [data, categories] = await Promise.all([report(range), spending.getCategories("expense")]);
      return buildCategoryByMonth(data, categories, p.categories, range, p.monthLabel);
    }
    case "spending-by-category": {
      const [data, categories] = await Promise.all([report(p.range), spending.getCategories("expense")]);
      return buildSpendingByCategory(data, categories);
    }
    case "spending-by-payee":
      return buildSpendingByPayee(await cashActivities(ctx, p.range, timeZone), base);
    case "compare-categories": {
      const [now, before, categories] = await Promise.all([
        report(p.range),
        report(p.previous),
        spending.getCategories("expense"),
      ]);
      const missing = [now, before].reduce(
        (n, r) => n + (r.current.calculationQuality?.missingFxTransactions ?? 0),
        0,
      );
      const totals = categoryTotals([now.spendingBreakdown, before.spendingBreakdown], categories);
      return buildComparison("Category", totals, now.baseCurrency, p.labels, missing);
    }
    case "compare-payees": {
      const periods = await Promise.all([p.range, p.previous].map((r) => cashActivities(ctx, r, timeZone)));
      const { totals, unconverted } = payeeTotals(periods, base);
      return buildComparison("Payee", totals, base, p.labels, unconverted);
    }
    case "monthly": {
      const { current, previous, inProgress } = monthComparison(p.month, today);
      const [now, before, categories, ...periods] = await Promise.all([
        report(current),
        report(previous),
        spending.getCategories(),
        cashActivities(ctx, current, timeZone),
        cashActivities(ctx, previous, timeZone),
      ]);
      const labels = { current: p.monthLabel(p.month), previous: p.monthLabel(previous.start.slice(0, 7)) };
      return buildMonthly(now, before, categories, payeeTotals(periods, base), labels, inProgress);
    }
    case "monthly-income-expenses":
    case "income-spending-time": {
      const limit = id === "monthly-income-expenses" ? MATRIX_MONTHS : MAX_MONTHS;
      const all = monthsIn(p.range);
      const months: MonthReport[] = await inBatches(all.slice(-limit), async (month) => {
        const whole = monthRange(month);
        const range = {
          start: whole.start > p.range.start ? whole.start : p.range.start,
          end: whole.end < p.range.end ? whole.end : p.range.end,
        };
        return { month, report: await report(range) };
      });
      const data =
        id === "income-spending-time"
          ? buildIncomeSpendingOverTime(months, p.monthLabel)
          : buildIncomeExpenseByMonth(months, await spending.getCategories(), p.monthLabel);
      if (all.length > limit) data.notes.push(`Shows the last ${limit} months of the period.`);
      return data;
    }
    case "compare-income": {
      const [now, before, categories] = await Promise.all([
        report(p.range),
        report(p.previous),
        spending.getCategories(),
      ]);
      return buildIncomeSpendingComparison(now, before, categories, p.labels);
    }
    case "transactions-by-category":
    case "transactions-by-payee": {
      const [list, categories, context, accounts] = await Promise.all([
        cashActivities(ctx, p.range, timeZone),
        spending.getCategories(),
        spending.getContext(),
        ctx.api.accounts.getAll(),
      ]);
      return buildTransactions(id === "transactions-by-category" ? "category" : "payee", {
        activities: list,
        categories,
        excluded: context.excludedCategoryIds,
        accountNames: new Map(accounts.map((a) => [a.id, a.name])),
        base,
        dateOf: (timestamp) => localDate(timestamp, timeZone),
      });
    }
    case "budget":
      return buildBudget(await spending.getBudget(p.month));
    case "account-transactions": {
      const [all, accounts] = await Promise.all([activities.getAll(), ctx.api.accounts.getAll()]);
      const account = accounts.find((a) => a.id === p.choice);
      if (!account) return nothing(base, "Choose an account.");
      const dateOf = (timestamp: string) => localDate(timestamp, timeZone);
      const inRange = all.filter((a) => dateOf(a.date) >= p.range.start && dateOf(a.date) <= p.range.end);
      return buildAccountTransactions(account, inRange, dateOf);
    }
    case "investment-transactions": {
      const [all, accounts] = await Promise.all([activities.getAll(), ctx.api.accounts.getAll()]);
      const dateOf = (timestamp: string) => localDate(timestamp, timeZone);
      const inRange = all.filter((a) => dateOf(a.date) >= p.range.start && dateOf(a.date) <= p.range.end);
      const investing = new Set(accounts.filter(isInvestmentAccount).map((a) => a.id));
      const rate = await loadRates(
        ctx,
        base,
        inRange.filter((a) => investing.has(a.accountId)).map((a) => ({ currency: a.currency, date: dateOf(a.date) })),
      );
      return buildInvestmentTransactions({ activities: inRange, accounts: investing, base, rate, dateOf });
    }
    case "account-balances": {
      const { accounts, valuations } = await accountsWithValuations(ctx);
      return buildAccountBalances(accounts, valuations, base);
    }
    case "balance-history": {
      const account = (await ctx.api.accounts.getAll()).find((a) => a.id === p.choice);
      if (!account) return nothing(base, "Choose an account.");
      // Starting earlier gives the first month a balance to carry forward.
      const history = await portfolio.getHistoricalValuations(account.id, addDays(p.range.start, -45), p.range.end);
      return buildBalanceHistory(account, history, p.range, p.monthLabel, p.dayLabel);
    }
    case "net-worth-over-time": {
      const [all, other] = await Promise.all([ctx.api.accounts.getAll(), ctx.api.alternativeAssets.getAll()]);
      const accounts = all.filter((a) => !a.isArchived);
      const [histories, alternatives] = await Promise.all([
        inBatches(accounts, (a) =>
          portfolio.getHistoricalValuations(a.id, addDays(p.range.start, -45), p.range.end),
        ),
        inBatches(other, async (asset) => ({ asset, quotes: await ctx.api.quotes.getHistory(asset.id) })),
      ]);
      const rate = await loadRates(
        ctx,
        base,
        other.flatMap((a) => monthEnds(p.range).map(({ date }) => ({ currency: a.currency, date }))),
      );
      return buildNetWorthOverTime({
        accounts,
        histories,
        alternatives,
        base,
        rate,
        range: p.range,
        monthLabel: p.monthLabel,
      });
    }
    case "performance-by-account": {
      const accounts = (await ctx.api.accounts.getAll()).filter(isInvestmentAccount);
      const summary = async (accountIds: string[]) => {
        try {
          return await ctx.api.performance.calculateSummary({
            itemType: "account",
            scope: { type: "accounts", accountIds },
            // A performance period opens on the close of its first day.
            startDate: addDays(p.range.start, -1),
            endDate: p.range.end,
          });
        } catch (error) {
          ctx.api.logger.warn(`Performance unavailable: ${String(error)}`);
          return null;
        }
      };
      const lines = await inBatches(accounts, async (account) => ({ account, result: await summary([account.id]) }));
      const overall = accounts.length ? await summary(accounts.map((a) => a.id)) : null;
      return buildPerformanceByAccount(lines, overall, base);
    }
    case "performance-by-type":
      return buildPerformanceByType(await investmentHoldings(ctx), base);
    case "asset-allocation":
      return buildAllocation(await investmentHoldings(ctx), p.choice as AllocationId, base);
    case "price-history": {
      if (!p.choice) return nothing(base, "You hold no securities with a price history.");
      const [quotes, options] = await Promise.all([ctx.api.quotes.getHistory(p.choice), loadOptions("security", ctx)]);
      const name = options.find((o) => o.id === p.choice)?.label ?? "Security";
      return buildPriceHistory(name, quotes, p.range, p.dayLabel);
    }
    case "net-worth": {
      const [{ accounts, valuations }, other] = await Promise.all([
        accountsWithValuations(ctx),
        ctx.api.alternativeAssets.getAll(),
      ]);
      const rate = await loadRates(ctx, base, other.map((a) => ({ currency: a.currency, date: today })));
      return buildNetWorth(accounts, valuations, other, base, rate, today);
    }
    case "credit-card-debt": {
      const { accounts, valuations } = await accountsWithValuations(ctx);
      return buildCreditCardDebt(accounts, valuations, base);
    }
    case "portfolio-by-type": {
      const accountIds = (await ctx.api.accounts.getAll()).filter(isInvestmentAccount).map((a) => a.id);
      const holdings = accountIds.length ? await portfolio.getHoldings({ type: "accounts", accountIds }) : [];
      return buildPortfolioByType(holdings, base);
    }
    case "portfolio-by-account": {
      const { accounts, valuations } = await accountsWithValuations(ctx);
      return buildPortfolioByAccount(accounts, valuations, base);
    }
    case "tax-transactions": {
      const [all, accounts, enabled] = await Promise.all([
        activities.getAll(),
        ctx.api.accounts.getAll(),
        spending.isEnabled(),
      ]);
      const dateOf = (timestamp: string) => localDate(timestamp, timeZone);
      const inRange = all.filter((a) => {
        const date = dateOf(a.date);
        return date >= p.range.start && date <= p.range.end;
      });
      const [cash, categories] = enabled
        ? await Promise.all([cashActivities(ctx, p.range, timeZone), spending.getCategories()])
        : [[], []];
      const cardAccounts = new Set(accounts.filter((a) => a.accountType === "CREDIT_CARD").map((a) => a.id));
      const rate = await loadRates(
        ctx,
        base,
        inRange
          .filter((a) => activityTaxGroup(a, cardAccounts.has(a.accountId)))
          .map((a) => ({ currency: a.currency, date: dateOf(a.date) })),
      );
      return buildTaxTransactions({
        activities: inRange,
        cash,
        categories,
        cardAccounts,
        accountNames: new Map(accounts.map((a) => [a.id, a.name])),
        base,
        rate,
        dateOf,
      });
    }
    case "capital-gains": {
      const [all, accounts] = await Promise.all([activities.getAll(), ctx.api.accounts.getAll()]);
      const sales = matchSales(all, (a) => localDate(a.date, timeZone)).filter(
        (s) => s.sold >= p.range.start && s.sold <= p.range.end,
      );
      const accountIds = accounts.filter(isInvestmentAccount).map((a) => a.id);
      const [rate, realized] = await Promise.all([
        loadRates(ctx, base, gainRateRequests(sales)),
        appRealizedGain(ctx, accountIds, p.range),
      ]);
      return buildCapitalGains(sales, p.range, base, rate, p.longTermMonths, realized);
    }
    default:
      throw new Error(`Unknown report: ${id}`);
  }
}

/** Only a cross-check, so the report still opens when it is unavailable. */
async function appRealizedGain(ctx: AddonContext, accountIds: string[], range: DateRange) {
  if (!accountIds.length) return null;
  try {
    const result = await ctx.api.performance.calculateSummary({
      itemType: "account",
      scope: { type: "accounts", accountIds },
      // A performance period opens on the close of its first day.
      startDate: addDays(range.start, -1),
      endDate: range.end,
    });
    return result.attribution.realizedPnl;
  } catch (error) {
    ctx.api.logger.warn(`Realized gain check unavailable: ${String(error)}`);
    return null;
  }
}
