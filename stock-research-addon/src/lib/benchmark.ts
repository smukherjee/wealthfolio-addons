// How a return curve moves against an index, from month-end values.
import { barAt } from "./analysis.ts";
import { daysBetween } from "./dates.ts";

export interface Point {
  time: string;
  value: number;
}
export interface Month {
  /** YYYY-MM */
  month: string;
  own: number;
  index: number;
}

/** An index value this many days before a month's last one still stands for it. */
const MAX_GAP_DAYS = 10;
const LEAST_MONTHS = 12;

const nextMonth = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
};

/** Both values at each finished month's end, oldest first. The month of the last value is left out. */
export function monthEnds(own: Point[], index: Point[]): Month[] {
  const last = own.at(-1)?.time.slice(0, 7);
  const ends = new Map<string, Point>();
  for (const p of own) ends.set(p.time.slice(0, 7), p);
  return [...ends].flatMap(([month, p]) => {
    const other = index[barAt(index, p.time)];
    if (month === last || !other || daysBetween(other.time, p.time) > MAX_GAP_DAYS || !(p.value > 0)) return [];
    return [{ month, own: p.value, index: other.value }];
  });
}

export interface Against {
  months: number;
  /** How far you move for each 1% the index moves. */
  beta: number;
  /** Yearly return beyond what beta and the risk-free rate explain. */
  alpha: number;
  /** Average move in the index's rising months over the index's own; likewise falling. */
  up: number | null;
  down: number | null;
  /** Share of months ahead of the index. */
  ahead: number;
  /** Yearly spread of the monthly differences. */
  trackingError: number;
}

const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
/** Compounded average for a month. */
const typical = (values: number[]) => values.reduce((product, v) => product * (1 + v), 1) ** (1 / values.length) - 1;

/** Figures over the last `count` months, or all of them; null when there are too few. */
export function against(ends: Month[], riskFree: number, count?: number): Against | null {
  const moves = ends.slice(1).flatMap((end, i) =>
    nextMonth(ends[i].month) === end.month ? [{ own: end.own / ends[i].own - 1, index: end.index / ends[i].index - 1 }] : [],
  );
  if (moves.length < (count ?? LEAST_MONTHS)) return null;
  const used = count ? moves.slice(-count) : moves;
  const free = (1 + riskFree) ** (1 / 12) - 1;
  const own = mean(used.map((m) => m.own));
  const index = mean(used.map((m) => m.index));
  const spread = used.reduce((sum, m) => sum + (m.index - index) ** 2, 0);
  if (!(spread > 0)) return null;
  const beta = used.reduce((sum, m) => sum + (m.own - own) * (m.index - index), 0) / spread;
  const captured = (side: typeof used) => (side.length < 3 ? null : typical(side.map((m) => m.own)) / typical(side.map((m) => m.index)));
  const gaps = used.map((m) => m.own - m.index);
  const gap = mean(gaps);
  return {
    months: used.length,
    beta,
    alpha: 12 * (own - free - beta * (index - free)),
    up: captured(used.filter((m) => m.index > 0)),
    down: captured(used.filter((m) => m.index < 0)),
    ahead: gaps.filter((g) => g > 0).length / gaps.length,
    trackingError: Math.sqrt((gaps.reduce((sum, g) => sum + (g - gap) ** 2, 0) / (gaps.length - 1)) * 12),
  };
}

export interface Rolling {
  own: Point[];
  index: Point[];
  average: number;
  worst: number;
  best: number;
  indexAverage: number;
  /** Share of the periods that beat the index. */
  ahead: number;
}

/** The yearly return of every period of so many years, one ending each month. */
export function rolling(ends: Month[], years: number): Rolling | null {
  const at = new Map(ends.map((e) => [e.month, e]));
  const spans = ends.flatMap((end) => {
    const start = at.get(`${+end.month.slice(0, 4) - years}${end.month.slice(4)}`);
    if (!start) return [];
    return [{ time: `${end.month}-01`, own: (end.own / start.own) ** (1 / years) - 1, index: (end.index / start.index) ** (1 / years) - 1 }];
  });
  if (!spans.length) return null;
  const own = spans.map((s) => s.own);
  return {
    own: spans.map((s) => ({ time: s.time, value: s.own })),
    index: spans.map((s) => ({ time: s.time, value: s.index })),
    average: mean(own),
    worst: Math.min(...own),
    best: Math.max(...own),
    indexAverage: mean(spans.map((s) => s.index)),
    ahead: spans.filter((s) => s.own > s.index).length / spans.length,
  };
}
