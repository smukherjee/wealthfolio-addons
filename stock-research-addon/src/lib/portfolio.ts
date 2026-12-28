// Portfolio make-up, in the manner of an X-ray report.
import type { Account, CategoryWithWeight, Holding } from "@wealthfolio/addon-sdk";
import type { Fundamentals } from "./analysis.ts";
import type { Bar } from "./bars.ts";
import { daysBetween, monthsBefore } from "./dates.ts";

export const isInvestmentAccount = (a: Account) =>
  !a.isArchived && (a.accountType === "SECURITIES" || a.accountType === "CRYPTOCURRENCY");

export interface Position {
  id: string;
  name: string;
  symbol: string;
  currency: string;
  quantity: number;
  /** In the base currency. */
  value: number;
  cost: number | null;
  /** Share of the whole portfolio, cash included. */
  weight: number;
  type: string;
}

export interface Portfolio {
  positions: Position[];
  cash: number;
  total: number;
  /** Holdings with no price, which no figure here can include. */
  unpriced: string[];
  unpricedIds: Set<string>;
}

const NOT_CLASSIFIED = "Not classified";

/** Each security once with its holdings in all accounts added up, largest first. */
export function buildPortfolio(holdings: Holding[]): Portfolio {
  const positions = new Map<string, Position>();
  const unpriced = new Set<string>();
  const unpricedIds = new Set<string>();
  let cash = 0;
  for (const h of holdings) {
    const value = h.marketValue.base;
    if (h.holdingType === "cash") {
      cash += value ?? 0;
      continue;
    }
    if (!h.instrument) continue;
    const { id, name, symbol, currency, classifications } = h.instrument;
    if (value === null || value === undefined) {
      unpriced.add(name || symbol);
      unpricedIds.add(id);
      continue;
    }
    const cost = h.costBasis?.base ?? null;
    const known = positions.get(id);
    if (known) {
      known.value += value;
      known.quantity += h.quantity;
      known.cost = known.cost === null || cost === null ? null : known.cost + cost;
    } else {
      const type = classifications?.assetType?.name ?? NOT_CLASSIFIED;
      positions.set(id, { id, name: name || symbol, symbol, currency, quantity: h.quantity, value, cost, weight: 0, type });
    }
  }
  const list = [...positions.values()].sort((a, b) => b.value - a.value);
  const total = cash + list.reduce((sum, p) => sum + p.value, 0);
  for (const p of list) p.weight = total > 0 ? p.value / total : 0;
  return { positions: list, cash, total, unpriced: [...unpriced], unpricedIds };
}

export interface Slice {
  name: string;
  share: number;
}

const toSlices = (values: Map<string, number>): Slice[] => {
  const total = [...values.values()].reduce((a, b) => a + b, 0);
  if (!(total > 0)) return [];
  return [...values].map(([name, value]) => ({ name, share: value / total })).sort((a, b) => b.share - a.share);
};

/** Weights are in hundredths of a percent: 10000 is the whole holding. */
const WHOLE = 10_000;

/** Shares of the portfolio by a classification set in Wealthfolio. Cash counts only for asset class. */
export function allocation(holdings: Holding[], by: "assetClasses" | "sectors" | "regions"): Slice[] {
  const values = new Map<string, number>();
  const add = (name: string, value: number) => values.set(name, (values.get(name) ?? 0) + value);
  for (const h of holdings) {
    const value = h.marketValue.base ?? 0;
    if (h.holdingType === "cash") {
      if (by === "assetClasses" && value) add("Cash", value);
      continue;
    }
    if (!h.instrument || !value) continue;
    const weights: CategoryWithWeight[] = h.instrument.classifications?.[by] ?? [];
    let assigned = 0;
    for (const w of weights) {
      add(w.topLevelCategory.name, (value * w.weight) / WHOLE);
      assigned += w.weight;
    }
    if (assigned < WHOLE) add(NOT_CLASSIFIED, (value * (WHOLE - assigned)) / WHOLE);
  }
  return toSlices(values);
}

export function byType(portfolio: Portfolio): Slice[] {
  const values = new Map<string, number>();
  for (const p of portfolio.positions) values.set(p.type, (values.get(p.type) ?? 0) + p.value);
  if (portfolio.cash > 0) values.set("Cash", portfolio.cash);
  return toSlices(values);
}

export interface Concentration {
  largest: number;
  top5: number;
  top10: number;
  /** How many equal holdings would be as spread out as these. */
  effective: number;
}

/** Of the invested part, without cash. */
export function concentration({ positions }: Portfolio): Concentration | null {
  const total = positions.reduce((sum, p) => sum + p.value, 0);
  if (!(total > 0)) return null;
  const shares = positions.map((p) => p.value / total);
  const top = (n: number) => shares.slice(0, n).reduce((a, b) => a + b, 0);
  return { largest: top(1), top5: top(5), top10: top(10), effective: 1 / shares.reduce((a, s) => a + s * s, 0) };
}

export interface Averages {
  /** Price of the portfolio over its share of earnings, so a harmonic mean. */
  peRatio: number | null;
  peCoverage: number;
  dividendYield: number | null;
  yieldCoverage: number;
}

/** Value-weighted figures over the holdings that have them; coverage is their share of invested value. */
export function averages({ positions }: Portfolio, facts: Map<string, Fundamentals>): Averages {
  const total = positions.reduce((sum, p) => sum + p.value, 0);
  let peValue = 0;
  let earnings = 0;
  let yieldValue = 0;
  let dividends = 0;
  for (const p of positions) {
    const f = facts.get(p.id);
    if (f?.peRatio != null) {
      peValue += p.value;
      earnings += p.value / f.peRatio;
    }
    if (f?.dividendYield != null) {
      yieldValue += p.value;
      dividends += p.value * f.dividendYield;
    }
  }
  return {
    peRatio: earnings > 0 ? peValue / earnings : null,
    peCoverage: total > 0 ? peValue / total : 0,
    dividendYield: yieldValue > 0 ? dividends / yieldValue : null,
    yieldCoverage: total > 0 ? yieldValue / total : 0,
  };
}

/** Near the cut-offs India's fund body AMFI's lists work out to; the real lists go by rank. */
export const SIZES = [
  ["Large", 1e12],
  ["Mid", 3.3e11],
  ["Small", 0],
] as const;
export const VALUATIONS = [
  ["P/E below 20", 20],
  ["P/E 20 to 40", 40],
  ["P/E above 40", Infinity],
] as const;

export interface SizeBox {
  /** Rows are SIZES, columns VALUATIONS; shares of the holdings counted. */
  cells: number[][];
  /** Share of invested value counted. */
  coverage: number;
}

/** Shares by company size and price to earnings. Only rupee holdings with both figures count. */
export function sizeBox({ positions }: Portfolio, facts: Map<string, Fundamentals>): SizeBox | null {
  const cells = SIZES.map(() => VALUATIONS.map(() => 0));
  let counted = 0;
  for (const p of positions) {
    const f = facts.get(p.id);
    if (p.currency !== "INR" || f?.marketCap == null || f.peRatio == null) continue;
    const { marketCap, peRatio } = f;
    cells[SIZES.findIndex(([, least]) => marketCap >= least)][VALUATIONS.findIndex(([, most]) => peRatio < most)] += p.value;
    counted += p.value;
  }
  if (!counted) return null;
  const total = positions.reduce((sum, p) => sum + p.value, 0);
  return { cells: cells.map((row) => row.map((v) => v / counted)), coverage: counted / total };
}

/** The last close of each week of the year up to `today`, by the week's number. */
export function weeklyCloses(bars: Bar[], today: string): Map<number, number> {
  const from = monthsBefore(today, 12);
  const weeks = new Map<number, number>();
  // 1970-01-01 was a Thursday, so shifting by 3 starts weeks on Monday.
  for (const b of bars) if (b.time >= from) weeks.set(Math.floor((Date.parse(b.time) / 86_400_000 + 3) / 7), b.close);
  return weeks;
}

/** Correlation of weekly moves, or null with under half a year in common. */
export function correlation(a: Map<number, number>, b: Map<number, number>): number | null {
  const pairs: [number, number][] = [];
  for (const [week, close] of a) {
    const [a0, b0, b1] = [a.get(week - 1), b.get(week - 1), b.get(week)];
    if (a0 && b0 && b1) pairs.push([close / a0 - 1, b1 / b0 - 1]);
  }
  if (pairs.length < 26) return null;
  const mean = (i: 0 | 1) => pairs.reduce((sum, p) => sum + p[i], 0) / pairs.length;
  const [ma, mb] = [mean(0), mean(1)];
  let [ab, aa, bb] = [0, 0, 0];
  for (const [x, y] of pairs) {
    ab += (x - ma) * (y - mb);
    aa += (x - ma) ** 2;
    bb += (y - mb) ** 2;
  }
  return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : null;
}

/** Dated values from a day on, scaled so the first is `start`. */
export function rebase(points: { time: string; value: number }[], from: string, start = 10_000) {
  const shown = points.filter((p) => p.time >= from);
  const first = shown[0]?.value ?? 0;
  return first > 0 ? shown.map((p) => ({ time: p.time, value: (p.value / first) * start })) : [];
}

/** A comparison that begins later than the portfolio's curve starts level with it on that day. */
export function alongside(points: { time: string; value: number }[], other: { time: string; value: number }[]) {
  if (!points.length) return [];
  const from = other.find((p) => p.time >= points[0].time)?.time;
  if (!from) return [];
  const level = points.filter((p) => p.time <= from).at(-1)!.value;
  return rebase(other, from, level);
}

/** A comparison's return since the portfolio's curve began: a yearly rate, from a year on. */
export function sinceStart(points: { time: string; value: number }[], other: { time: string; value: number }[]): number | null {
  const same = alongside(points, other);
  const last = same.at(-1);
  // One that begins later covers another period, so it is no comparison.
  if (!last || daysBetween(points[0].time, same[0].time) > 10) return null;
  const days = daysBetween(same[0].time, last.time);
  return days < 365 ? null : (last.value / same[0].value) ** (365 / days) - 1;
}

/** A cumulative return curve as the worth of 10,000 put in at its start. */
export function growthOf10000(series: { date: string; value: number }[]): { time: string; value: number }[] {
  const base = 1 + (series[0]?.value ?? 0);
  if (!(base > 0)) return [];
  const days = new Map(series.map((p) => [p.date.slice(0, 10), (10_000 * (1 + p.value)) / base]));
  return [...days].map(([time, value]) => ({ time, value })).sort((a, b) => (a.time < b.time ? -1 : 1));
}
