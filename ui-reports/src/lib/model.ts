// The one shape every report returns, so one page can draw and export them all.
import type { Link } from "./links.ts";
import type { DateRange } from "./periods.ts";

export type CellKind = "text" | "money" | "gain" | "percent" | "number" | "date";
export type Cell = string | number | null;

export interface Column {
  key: string;
  label: string;
  kind: CellKind;
}

export interface Row {
  id: string;
  cells: Record<string, Cell>;
  /** 1 for a row that is already counted in the row above it. */
  depth?: 0 | 1;
  /** The page in Wealthfolio that lists what this row is made of. */
  link?: Link;
}

export interface Section {
  title?: string;
  rows: Row[];
  total?: Row;
}

export interface Chart {
  title: string;
  /** "bars" for names, "columns" for months in order. */
  layout: "bars" | "columns";
  series: string[];
  items: { label: string; values: number[] }[];
}

export interface ReportData {
  currency: string;
  columns: Column[];
  sections: Section[];
  total?: Row;
  headline: { label: string; value: number | null; kind: CellKind }[];
  chart?: Chart;
  notes: string[];
  /** The dates the report covers, used by row links that carry none. */
  period?: DateRange;
  /** Why there is nothing to show. */
  empty?: string;
}

/** Units of `to base` per unit of `currency` on a date, or null when unknown. */
export type RateFn = (currency: string, date: string) => number | null;

export const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

export function toNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export const share = (part: number, whole: number) => (whole > 0 ? part / whole : null);

/** The largest `limit` rows as single-series bars, with the rest added up as "Other". */
export function topBars(
  title: string,
  series: string[],
  entries: { label: string; values: number[] }[],
  limit = 10,
): Chart | undefined {
  const items = entries.filter((e) => e.values.some((v) => v > 0));
  if (items.length < 2) return undefined;
  const head = items.slice(0, limit);
  const rest = items.slice(limit);
  if (rest.length) {
    head.push({
      label: `Other (${rest.length})`,
      values: series.map((_, i) => sum(rest.map((r) => r.values[i]))),
    });
  }
  return {
    title,
    layout: "bars",
    series,
    // A bar has no length below zero; the table keeps the real figure.
    items: head.map((e) => ({ label: e.label, values: e.values.map((v) => Math.max(0, v)) })),
  };
}
