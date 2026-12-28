import type { Account, AddonContext, PerformanceResult } from "@wealthfolio/addon-sdk";
import { type Analysis, analyse, type Fundamentals, fundamentalsOf } from "../lib/analysis";
import { toBars } from "../lib/bars";
import { localDate, monthsBefore, resolveTimeZone } from "../lib/dates";
import { buildPortfolio, growthOf10000, type Position, weeklyCloses } from "../lib/portfolio";
import { buildIncome, buildLedgers, investmentActivities, portfolioXirr } from "../lib/returns";
import { accountsInScope, isIndex } from "../lib/scope";

export async function loadInvestments(ctx: AddonContext, accounts: Account[], chosen: string[]) {
  const scope = accountsInScope(accounts, chosen);
  const accountIds = scope.map((a) => a.id);
  const [settings, activities, holdings] = await Promise.all([
    ctx.api.settings.get(),
    ctx.api.activities.getAll(),
    accountIds.length ? ctx.api.portfolio.getHoldings({ type: "accounts", accountIds }) : [],
  ]);
  const investing = new Set(accountsInScope(accounts, []).map((a) => a.id));
  const held = holdings.flatMap((h) => h.instrument?.id ?? []);
  const timeZone = resolveTimeZone(settings.timezone);
  return {
    timeZone,
    activities: investmentActivities(activities, investing, new Set(accountIds), held),
    accountIds,
    some: accountIds.length < investing.size,
    /** Accounts that record only what they hold have no time-weighted return of their own. */
    holdingsOnly: scope.filter((a) => a.trackingMode === "HOLDINGS").map((a) => a.name),
    base: settings.baseCurrency,
    today: localDate(new Date().toISOString(), timeZone),
    holdings,
  };
}
export type Investments = Awaited<ReturnType<typeof loadInvestments>>;

/** Every price of an index or a holding, as dated values. Wealthfolio fetches an index's prices from its provider. */
export async function loadComparison(ctx: AddonContext, id: string, today: string): Promise<{ time: string; value: number }[]> {
  if (!isIndex(id)) return toBars(await ctx.api.quotes.getHistory(id)).map((b) => ({ time: b.time, value: b.close }));
  // Without a start, Wealthfolio gives one year.
  const { twr } = (await ctx.api.performance.calculateHistory("symbol", id, "2000-01-01", today)).returns;
  if (!twr.series?.length) throw new Error(twr.unavailableReason ?? "no prices found");
  return growthOf10000(twr.series);
}

export const PERIODS = [
  { label: "1 month", months: 1 },
  { label: "3 months", months: 3 },
  { label: "6 months", months: 6 },
  { label: "1 year", months: 12 },
  { label: "3 years", months: 36 },
  { label: "5 years", months: 60 },
  { label: "10 years", months: 120 },
  { label: "All", months: null },
] as const;

async function tryPerformance(ctx: AddonContext, task: () => Promise<PerformanceResult>) {
  try {
    return await task();
  } catch (error) {
    ctx.api.logger.warn(`Performance unavailable: ${String(error)}`);
    return null;
  }
}

export interface AccountCard {
  id: string;
  name: string;
  value: number;
  xirr: number | null;
  /** Share of the invested value the XIRR covers. */
  coverage: number;
  income: number;
  /** Growth of 10,000; empty without a time-weighted return. */
  points: { time: string; value: number }[];
  fall: number | null;
}

/** Each investment account on its own, one after another. */
export async function loadScorecard(ctx: AddonContext, accounts: Account[], { today, timeZone, base }: Investments): Promise<AccountCard[]> {
  const activities = await ctx.api.activities.getAll();
  const investing = new Set(accounts.map((a) => a.id));
  const cards: AccountCard[] = [];
  for (const { id, name } of accounts) {
    const scope = { type: "accounts" as const, accountIds: [id] };
    const holdings = await ctx.api.portfolio.getHoldings(scope);
    const portfolio = buildPortfolio(holdings);
    const held = holdings.flatMap((h) => h.instrument?.id ?? []);
    const own = investmentActivities(activities, investing, new Set([id]), held);
    const xirr = portfolioXirr(buildLedgers(own, timeZone, base), portfolio.positions, today, false, portfolio.unpricedIds);
    const history = await tryPerformance(ctx, () => ctx.api.performance.calculateHistory("account", scope, undefined, today));
    const summary = await tryPerformance(ctx, () => ctx.api.performance.calculateSummary({ itemType: "account", scope, endDate: today }));
    const points = growthOf10000(history?.returns.twr.series ?? []);
    cards.push({
      id,
      name,
      value: portfolio.total,
      xirr: xirr.rate,
      coverage: xirr.coverage,
      income: buildIncome(own, timeZone, base, today).total,
      points,
      fall: points.length ? (summary?.risk.maxDrawdown ?? null) : null,
    });
  }
  return cards;
}

/** Wealthfolio's own figures for each period; one that fails is left blank. */
export async function loadPerformance(ctx: AddonContext, { accountIds, today }: Investments) {
  const scope = { type: "accounts" as const, accountIds };
  const attempt = (task: () => Promise<PerformanceResult>) => tryPerformance(ctx, task);
  const history = await attempt(() => ctx.api.performance.calculateHistory("account", scope, undefined, today));
  const first = history?.returns.twr.series?.[0]?.date.slice(0, 10) ?? history?.period.startDate?.slice(0, 10);
  const periods = [];
  for (const { label, months } of PERIODS) {
    const startDate = months === null ? undefined : monthsBefore(today, months);
    // A period reaching back before the portfolio began would repeat "All" under a wrong name.
    const tooEarly = startDate !== undefined && first != null && startDate < first;
    const result = tooEarly
      ? null
      : await attempt(() => ctx.api.performance.calculateSummary({ itemType: "account", scope, startDate, endDate: today }));
    periods.push({ label, yearly: months === null || months > 12, result });
  }
  return { history, periods };
}

export interface Studied {
  facts: Map<string, Fundamentals>;
  analyses: Map<string, Analysis>;
  weekly: Map<string, Map<number, number>>;
  failed: string[];
}

/** Reads every holding's profile and prices a few at a time, keeping only the results. */
export async function studyHoldings(
  ctx: AddonContext,
  positions: Position[],
  today: string,
  onProgress: (done: number) => void,
): Promise<Studied> {
  const studied: Studied = { facts: new Map(), analyses: new Map(), weekly: new Map(), failed: [] };
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < positions.length) {
      const { id, name } = positions[next++];
      const [profile, quotes] = await Promise.allSettled([ctx.api.assets.getProfile(id), ctx.api.quotes.getHistory(id)]);
      if (profile.status === "fulfilled") studied.facts.set(id, fundamentalsOf(profile.value));
      if (quotes.status === "fulfilled") {
        const bars = toBars(quotes.value);
        const analysis = analyse(bars, today);
        if (analysis) studied.analyses.set(id, analysis);
        studied.weekly.set(id, weeklyCloses(bars, today));
      }
      if (profile.status === "rejected" || quotes.status === "rejected") studied.failed.push(name);
      onProgress(++done);
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  return studied;
}
