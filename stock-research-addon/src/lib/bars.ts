// Turns Wealthfolio's stored quotes into chart bars.
import type { Quote } from "@wealthfolio/addon-sdk";
import { monthsBefore } from "./dates.ts";

export interface Bar {
  /** YYYY-MM-DD */
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

const positive = (value: unknown): number | undefined => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

/** One bar a day, oldest first. A quote without a usable close is left out. */
export function toBars(quotes: Quote[]): Bar[] {
  const days = new Map<string, Bar>();
  for (const quote of quotes) {
    const close = positive(quote.close);
    const time = String(quote.timestamp).slice(0, 10);
    if (close === undefined || !/^\d{4}-\d{2}-\d{2}$/.test(time)) continue;
    const open = positive(quote.open) ?? close;
    const bar = {
      time,
      open,
      close,
      high: Math.max(open, close, positive(quote.high) ?? close),
      low: Math.min(open, close, positive(quote.low) ?? close),
      volume: positive(quote.volume) ?? 0,
    };
    // Two sources can hold the same day; the one with a day's range says more.
    const known = days.get(time);
    if (!known || bar.high > bar.low || known.high === known.low) days.set(time, bar);
  }
  return [...days.values()].sort((a, b) => (a.time < b.time ? -1 : 1));
}

/** Funds and hand-entered prices have only a close, which candles would draw as dashes. */
export const hasCandles = (bars: Bar[]) =>
  bars.length > 0 && bars.filter((b) => b.high > b.low).length >= bars.length / 2;

/** Simple moving average of the close, from the first day with enough history. */
export function movingAverage(bars: Bar[], length: number): { time: string; value: number }[] {
  const points: { time: string; value: number }[] = [];
  let sum = 0;
  bars.forEach((bar, i) => {
    sum += bar.close;
    if (i >= length) sum -= bars[i - length].close;
    if (i >= length - 1) points.push({ time: bar.time, value: sum / length });
  });
  return points;
}

export const RANGES = { "3M": 3, "6M": 6, "1Y": 12, "3Y": 36, "5Y": 60, All: null } as const;
export type Range = keyof typeof RANGES;

/** Where a range starts, counted back from the last price: an index into `bars`. */
export function rangeStart(bars: Bar[], range: Range): number {
  const months = RANGES[range];
  if (months === null || !bars.length) return 0;
  const from = monthsBefore(bars[bars.length - 1].time, months);
  return bars.findIndex((b) => b.time >= from);
}
