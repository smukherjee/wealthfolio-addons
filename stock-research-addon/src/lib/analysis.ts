// Figures for one security, all worked out from its stored daily prices.
import type { Asset } from "@wealthfolio/addon-sdk";
import { type Bar, movingAverage } from "./bars.ts";
import { daysBetween, monthsBefore } from "./dates.ts";

/** A price this many days before the wanted date still stands for it. */
const MAX_GAP_DAYS = 10;
const TRADING_DAYS = 252;

type Close = Pick<Bar, "time" | "close">;

/** Index of the last bar on or before a date, or -1. */
export function barAt(bars: { time: string }[], date: string): number {
  let low = 0;
  let high = bars.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (bars[middle].time <= date) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

export const TRAILING = [
  ["1 month", 1],
  ["3 months", 3],
  ["6 months", 6],
  ["1 year", 12],
  ["3 years", 36],
  ["5 years", 60],
  ["10 years", 120],
] as const;

export interface TrailingReturn {
  label: string;
  /** Over a year this is a yearly rate. Null without a price near the start. */
  value: number | null;
  yearly: boolean;
}

/** Price change up to the last price, without dividends. */
export function trailingReturns(bars: Close[]): TrailingReturn[] {
  const last = bars[bars.length - 1];
  return TRAILING.map(([label, months]) => {
    const yearly = months > 12;
    const from = last && monthsBefore(last.time, months);
    const start = from ? bars[barAt(bars, from)] : undefined;
    if (!last || !start || daysBetween(start.time, from) > MAX_GAP_DAYS) return { label, value: null, yearly };
    const growth = last.close / start.close;
    return { label, value: (yearly ? growth ** (12 / months) : growth) - 1, yearly };
  });
}

export interface YearReturn {
  year: string;
  value: number;
  /** The year has not ended, or prices began during it. */
  partial: boolean;
}

/** Change over each calendar year, newest first. `points` are any dated values, oldest first. */
export function yearReturns(points: { time: string; value: number }[], count = 10): YearReturn[] {
  const ends = new Map<string, { time: string; value: number }>();
  for (const point of points) ends.set(point.time.slice(0, 4), point);
  const years = [...ends.keys()];
  return years
    .flatMap((year, i) => {
      const end = ends.get(year)!;
      const previous = ends.get(String(+year - 1));
      // Without the year before, the first price of the year is the best start there is.
      const start = previous ?? points.find((p) => p.time.startsWith(year))!;
      if (start === end || !(start.value > 0)) return [];
      return [{ year, value: end.value / start.value - 1, partial: !previous || (i === years.length - 1 && end.time < `${year}-12-28`) }];
    })
    .reverse()
    .slice(0, count);
}

/** Wilder's relative strength index of the last close. */
export function rsi(bars: Bar[], length = 14): number | null {
  if (bars.length <= length) return null;
  let up = 0;
  let down = 0;
  for (let i = 1; i < bars.length; i += 1) {
    const change = bars[i].close - bars[i - 1].close;
    const [gain, loss] = [Math.max(change, 0), Math.max(-change, 0)];
    if (i <= length) {
      up += gain / length;
      down += loss / length;
    } else {
      up = (up * (length - 1) + gain) / length;
      down = (down * (length - 1) + loss) / length;
    }
  }
  if (up + down === 0) return null;
  return (100 * up) / (up + down);
}

/** Yearly standard deviation of daily moves. */
export function volatility(bars: Bar[]): number | null {
  if (bars.length < 61) return null;
  const moves = bars.slice(1).map((b, i) => Math.log(b.close / bars[i].close));
  const mean = moves.reduce((a, b) => a + b, 0) / moves.length;
  const variance = moves.reduce((a, b) => a + (b - mean) ** 2, 0) / (moves.length - 1);
  return Math.sqrt(variance * TRADING_DAYS);
}

export interface Drawdown {
  /** Zero or below. */
  depth: number;
  peak: string;
  trough: string;
}

export function maxDrawdown(bars: Bar[]): Drawdown | null {
  if (bars.length < 2) return null;
  let peak = bars[0];
  let worst: Drawdown = { depth: 0, peak: bars[0].time, trough: bars[0].time };
  for (const bar of bars) {
    if (bar.close > peak.close) peak = bar;
    const depth = bar.close / peak.close - 1;
    if (depth < worst.depth) worst = { depth, peak: peak.time, trough: bar.time };
  }
  return worst;
}

export interface Crossover {
  date: string;
  /** Golden: the 50-day average rose above the 200-day one. */
  kind: "golden" | "bearish";
  sessionsAgo: number;
}

/** The latest time the 50-day average crossed the 200-day one. */
export function lastCrossover(bars: Bar[]): Crossover | null {
  const slow = movingAverage(bars, 200);
  const fast = movingAverage(bars, 50).slice(150);
  for (let i = slow.length - 1; i > 0; i -= 1) {
    const now = fast[i].value - slow[i].value;
    const before = fast[i - 1].value - slow[i - 1].value;
    if (now > 0 !== before > 0) {
      return { date: slow[i].time, kind: now > 0 ? "golden" : "bearish", sessionsAgo: slow.length - 1 - i };
    }
  }
  return null;
}

export interface Fundamentals {
  peRatio: number | null;
  marketCap: number | null;
  /** 0.02 is 2%. */
  dividendYield: number | null;
  industry: string | null;
}

/** What Wealthfolio's price provider said about the company when it last filled in the profile. */
export function fundamentalsOf(asset: Pick<Asset, "metadata">): Fundamentals {
  const profile = (asset.metadata?.profile ?? {}) as Record<string, unknown>;
  const above = (value: unknown, least: number) =>
    typeof value === "number" && Number.isFinite(value) && value >= least ? value : null;
  return {
    peRatio: above(profile.peRatio, Number.MIN_VALUE),
    marketCap: above(profile.marketCap, Number.MIN_VALUE),
    dividendYield: above(profile.dividendYield, 0),
    industry: typeof profile.industry === "string" && profile.industry ? profile.industry : null,
  };
}

export interface Analysis {
  price: number;
  asOf: string;
  /** Prices stopped over a month ago, so they say nothing about now. */
  stale: boolean;
  trailing: TrailingReturn[];
  years: YearReturn[];
  /** Null when prices do not go back a year. */
  yearHigh: number | null;
  yearLow: number | null;
  average50: number | null;
  average200: number | null;
  crossover: Crossover | null;
  rsi: number | null;
  /** The last five sessions' volume over the usual five sessions' before them. */
  volumeRatio: number | null;
  lastVolume: number;
  volatility: number | null;
  drawdown1: Drawdown | null;
  drawdown5: Drawdown | null;
}

const STALE_DAYS = 30;

export function analyse(bars: Bar[], today: string): Analysis | null {
  const last = bars[bars.length - 1];
  if (!last) return null;
  const since = (months: number) => {
    const from = monthsBefore(last.time, months);
    const covered = daysBetween(from, bars[0].time) <= MAX_GAP_DAYS;
    return { covered, bars: bars.filter((b) => b.time >= from) };
  };
  const year = since(12);
  const five = since(60);
  // A handful of hand-entered prices does not make a yearly range.
  const fullYear = year.covered && year.bars.length >= 100;
  const average = (length: number) => movingAverage(bars.slice(-length), length)[0]?.value ?? null;
  const recent = bars.slice(-5);
  const usual = bars.slice(-55, -5);
  const total = (list: Bar[]) => list.reduce((sum, b) => sum + b.volume, 0);
  const usualVolume = usual.length === 50 ? total(usual) / 10 : 0;
  return {
    price: last.close,
    asOf: last.time,
    stale: daysBetween(last.time, today) > STALE_DAYS,
    trailing: trailingReturns(bars),
    years: yearReturns(bars.map((b) => ({ time: b.time, value: b.close }))),
    yearHigh: fullYear ? Math.max(...year.bars.map((b) => b.high)) : null,
    yearLow: fullYear ? Math.min(...year.bars.map((b) => b.low)) : null,
    average50: average(50),
    average200: average(200),
    crossover: lastCrossover(bars),
    rsi: rsi(bars.slice(-TRADING_DAYS)),
    volumeRatio: usualVolume > 0 ? total(recent) / usualVolume : null,
    lastVolume: last.volume,
    volatility: fullYear ? volatility(year.bars) : null,
    drawdown1: fullYear ? maxDrawdown(year.bars) : null,
    drawdown5: five.covered && five.bars.length >= 500 ? maxDrawdown(five.bars) : null,
  };
}

export interface Screen {
  id: string;
  name: string;
  rule: string;
  /** Null when the data it needs is not stored. */
  test: (a: Analysis, f: Fundamentals) => boolean | null;
}

const CROSSOVER_SESSIONS = 20;
const crossed = (kind: Crossover["kind"]) => (a: Analysis) =>
  a.average200 === null ? null : a.crossover?.kind === kind && a.crossover.sessionsAgo < CROSSOVER_SESSIONS;

/** Whether a security meets a screen now, or null when that cannot be told. */
export const meets = (screen: Screen, a: Analysis, f: Fundamentals) => (a.stale ? null : screen.test(a, f));

/** Screener's popular screens that prices, volume and the stored profile can answer. */
export const SCREENS: Screen[] = [
  {
    id: "new-high",
    name: "Near 52-week high",
    rule: "Within 5% of the highest price of the last year",
    test: (a) => (a.yearHigh === null ? null : a.price >= a.yearHigh * 0.95),
  },
  {
    id: "darvas",
    name: "Darvas scan",
    rule: "Within 10% of the 52-week high, at least double the 52-week low, volume above 1,00,000 and price above 10",
    test: (a) =>
      a.yearHigh === null || a.yearLow === null || a.volumeRatio === null
        ? null
        : a.price >= a.yearHigh * 0.9 && a.price >= a.yearLow * 2 && a.lastVolume > 100_000 && a.price > 10,
  },
  {
    id: "golden",
    name: "Golden crossover",
    rule: `The 50-day average rose above the 200-day average in the last ${CROSSOVER_SESSIONS} sessions`,
    test: crossed("golden"),
  },
  {
    id: "bearish",
    name: "Bearish crossover",
    rule: `The 50-day average fell below the 200-day average in the last ${CROSSOVER_SESSIONS} sessions`,
    test: crossed("bearish"),
  },
  {
    id: "oversold",
    name: "RSI oversold",
    rule: "14-day relative strength index below 30",
    test: (a) => (a.rsi === null ? null : a.rsi < 30),
  },
  {
    id: "overbought",
    name: "RSI overbought",
    rule: "14-day relative strength index above 70",
    test: (a) => (a.rsi === null ? null : a.rsi > 70),
  },
  {
    id: "volume",
    name: "Price and volume action",
    rule: "Volume of the last 5 sessions more than 5 times the usual, with a price rise over the month",
    test: (a) => (a.volumeRatio === null || a.trailing[0].value === null ? null : a.volumeRatio > 5 && a.trailing[0].value > 0),
  },
  {
    id: "dividend",
    name: "High dividend yield",
    rule: "Dividend yield of 3% or more",
    test: (_, f) => (f.dividendYield === null ? null : f.dividendYield >= 0.03),
  },
];
