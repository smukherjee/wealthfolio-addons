import type { AddonContext, CashActivity } from "@wealthfolio/addon-sdk";
import {
  buildCreditCardDebt,
  buildNetWorth,
  buildPortfolioByAccount,
  buildPortfolioByType,
  isInvestmentAccount,
} from "../lib/assets.ts";
import { buildCapitalGains, gainRateRequests, matchSales } from "../lib/gains.ts";
import type { RateFn, ReportData } from "../lib/model.ts";
import {
  addDays,
  addMonths,
  type DateRange,
  localDate,
  monthComparison,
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
  "monthly",
]);

export const last12Months = (today: string): DateRange => ({
  start: addMonths(`${today.slice(0, 7)}-01`, -11),
  end: today,
});

export async function loadReport(
  id: string,
  ctx: AddonContext,
  env: Environment,
  p: ReportParams,
): Promise<ReportData> {
  const { base, timeZone, today } = env;
  const { spending, portfolio, activities } = ctx.api;
  const report = (range: DateRange) => spending.getReport(toInstants(range, timeZone));

  if (NEEDS_SPENDING.has(id) && !(await spending.isEnabled())) {
    return {
      currency: base,
      columns: [],
      sections: [],
      headline: [],
      notes: [],
      empty: "This report needs Spending. Turn it on in Wealthfolio’s settings and choose the accounts to include.",
    };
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
