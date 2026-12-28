// The rows of a report as one flat list: what the grid filters, sorts and pages.
import type { Column, ReportData, Row } from "./model.ts";

export interface GridRow {
  id: string;
  parentId?: string;
  values: Row["cells"];
  link?: Row["link"];
}

export interface Sort {
  id: string;
  desc: boolean;
}

/** Plain values only, so a saved view can hold it. */
export interface GridState {
  search: string;
  /** Chosen values by column key. */
  sets: Record<string, string[]>;
  /** Inclusive yyyy-mm-dd ends on the first date column; either may be open. */
  from?: string;
  to?: string;
  /** On the size of the first money column, whichever way it points. */
  min?: number;
  max?: number;
  sort: Sort[];
  pageSize: number;
}

export const NO_FILTERS = { search: "", sets: {}, from: undefined, to: undefined, min: undefined, max: undefined };
export const NEW_GRID: GridState = { ...NO_FILTERS, sort: [], pageSize: 50 };
export const SECTION = "section";
const MOST_CHOICES = 200;

export function flatten(data: ReportData): { columns: Column[]; rows: GridRow[] } {
  const sectioned = data.sections.some((s) => s.title);
  const [first] = data.columns;
  const rows: GridRow[] = [];
  data.sections.forEach((section, s) => {
    let parent: GridRow | undefined;
    for (const row of section.rows) {
      const values = { ...row.cells };
      // A subcategory or holding names its parent, since sorting separates them.
      if (row.depth && parent) values[first.key] = `${parent.values[first.key]} › ${values[first.key]}`;
      if (sectioned) values[SECTION] = section.title ?? "";
      const flat: GridRow = { id: `${s}:${row.id}`, parentId: row.depth ? parent?.id : undefined, values, link: row.link };
      if (!row.depth) parent = flat;
      rows.push(flat);
    }
  });
  const section: Column = { key: SECTION, label: "Group", kind: "text" };
  return { columns: sectioned ? [section, ...data.columns] : data.columns, rows };
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Text columns worth a list of choices, with the choices. */
export function facets(columns: Column[], rows: GridRow[]): { column: Column; values: string[] }[] {
  return columns
    .filter((c) => c.kind === "text")
    .flatMap((column) => {
      const values = [...new Set(rows.map((r) => String(r.values[column.key] ?? "")))].filter(Boolean);
      return values.length < 2 || values.length > MOST_CHOICES
        ? []
        : [{ column, values: values.sort(collator.compare) }];
    });
}

export const dateColumn = (columns: Column[]) => columns.find((c) => c.kind === "date");
export const amountColumn = (columns: Column[]) => columns.find((c) => c.kind === "money" || c.kind === "gain");

export const isFiltered = (s: GridState) =>
  Boolean(s.search.trim() || s.from || s.to) ||
  s.min !== undefined ||
  s.max !== undefined ||
  Object.values(s.sets).some((v) => v.length > 0);

export function filterRows(columns: Column[], rows: GridRow[], state: GridState): GridRow[] {
  if (!isFiltered(state)) return rows;
  const search = state.search.trim().toLowerCase();
  const date = dateColumn(columns);
  const amount = amountColumn(columns);
  const texts = columns.filter((c) => c.kind === "text" || c.kind === "date");
  return rows.filter(({ values }) => {
    // A filter left from a column this report does not show now is ignored.
    for (const { key } of columns) {
      const chosen = state.sets[key];
      if (chosen?.length && !chosen.includes(String(values[key] ?? ""))) return false;
    }
    if (date && (state.from || state.to)) {
      const day = String(values[date.key] ?? "");
      if (!day || (state.from && day < state.from) || (state.to && day > state.to)) return false;
    }
    if (amount && (state.min !== undefined || state.max !== undefined)) {
      const value = values[amount.key];
      if (typeof value !== "number") return false;
      if (state.min !== undefined && Math.abs(value) < state.min) return false;
      if (state.max !== undefined && Math.abs(value) > state.max) return false;
    }
    return !search || texts.some((c) => String(values[c.key] ?? "").toLowerCase().includes(search));
  });
}

/** Orders every row, so a sort covers all pages. Blank values go last either way. */
export function sortRows(rows: GridRow[], sorting: Sort[]): GridRow[] {
  if (sorting.length === 0) return rows;
  return [...rows].sort((a, b) => {
    for (const { id, desc } of sorting) {
      const left = a.values[id] ?? "";
      const right = b.values[id] ?? "";
      if (left === "" || right === "") {
        if (left !== right) return left === "" ? 1 : -1;
        continue;
      }
      const order =
        typeof left === "number" && typeof right === "number"
          ? left - right
          : collator.compare(String(left), String(right));
      if (order !== 0) return desc ? -order : order;
    }
    return 0;
  });
}

export function pageOf<T>(rows: T[], pageIndex: number, pageSize: number) {
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const index = Math.min(Math.max(pageIndex, 0), pageCount - 1);
  return { rows: rows.slice(index * pageSize, (index + 1) * pageSize), pageIndex: index, pageCount };
}

/**
 * Totals of the filtered rows, only for columns whose report total is the sum of
 * its top rows. Balances, percentages and derived totals are left out.
 */
export function filteredTotals(data: ReportData, all: GridRow[], shown: GridRow[]): { column: Column; value: number }[] {
  const total = data.total;
  if (!total) return [];
  const sum = (rows: GridRow[], key: string) => rows.reduce((t, r) => t + (Number(r.values[key]) || 0), 0);
  const ids = new Set(shown.map((r) => r.id));
  // A child already counted in a shown parent is not counted again.
  const counted = shown.filter((r) => !r.parentId || !ids.has(r.parentId));
  const top = all.filter((r) => !r.parentId);
  return data.columns
    .filter((c) => c.kind === "money" || c.kind === "gain" || c.kind === "number")
    .flatMap((column) => {
      const whole = total.cells[column.key];
      return typeof whole === "number" && Math.abs(sum(top, column.key) - whole) < 0.01
        ? [{ column, value: sum(counted, column.key) }]
        : [];
    });
}
