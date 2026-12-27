import type {
  CashActivity,
  SpendCategory,
  SpendingCategoryBreakdownRow,
  SpendingReport,
} from "@wealthfolio/addon-sdk";
import { type ReportData, type Row, share, sum, topBars } from "./model.ts";
import type { Link } from "./links.ts";
import { type DateRange, monthRange, monthsIn } from "./periods.ts";

const UNCATEGORIZED = "__uncategorized__";
const NO_PAYEE = "__none__";
const SEPARATOR = " / ";

export interface Totals {
  id: string;
  label: string;
  /** One amount per period. */
  values: number[];
  children: Totals[];
  link?: Link;
}

const bySize = (a: Totals, b: Totals) =>
  b.values[0] - a.values[0] || sum(b.values) - sum(a.values) || a.label.localeCompare(b.label);

/** Adds subcategories up under their parent, for one or more periods side by side. */
export function categoryTotals(
  periods: SpendingCategoryBreakdownRow[][],
  categories: SpendCategory[],
): Totals[] {
  const paths = new Map(categories.map((c) => [c.categoryId, c.path]));
  const ids = new Map(categories.map((c) => [c.path, c.categoryId]));
  const parentLink = (path: string): Link | undefined => {
    if (path === "Uncategorized") return { to: "spending", uncategorized: true };
    const id = ids.get(path);
    return id ? { to: "spending", categories: [id] } : undefined;
  };
  const parents = new Map<string, Totals>();
  const zero = () => periods.map(() => 0);

  periods.forEach((rows, period) => {
    for (const row of rows) {
      const path =
        row.categoryId === UNCATEGORIZED
          ? "Uncategorized"
          : (paths.get(row.categoryId) ?? "Unknown category");
      const [top, ...rest] = path.split(SEPARATOR);
      let parent = parents.get(top);
      if (!parent) parents.set(top, (parent = { id: top, label: top, values: zero(), children: [], link: parentLink(top) }));
      parent.values[period] += row.amount;

      // Money put on the parent itself gets its own line once it has subcategories.
      const name = rest.length ? rest.join(SEPARATOR) : top;
      let child = parent.children.find((c) => c.label === name);
      if (!child) {
        // Money put on the parent itself has no filter of its own, so it opens the parent.
        const subcategory = rest.length ? ids.get(path) : undefined;
        const link: Link | undefined = subcategory ? { to: "spending", subcategory } : parentLink(top);
        child = { id: `${top}${SEPARATOR}${name}`, label: name, values: zero(), children: [], link };
        parent.children.push(child);
      }
      child.values[period] += row.amount;
    }
  });

  return [...parents.values()].sort(bySize).map((p) => ({
    ...p,
    children:
      p.children.length === 1 && p.children[0].label === p.label
        ? []
        : p.children
            .map((c) => (c.label === p.label ? { ...c, label: `${c.label} (general)` } : c))
            .sort(bySize),
  }));
}

export interface PayeeResult {
  totals: Totals[];
  counts: Map<string, number>;
  /** Transactions left out because no exchange rate was available. */
  unconverted: number;
}

/** A cash activity's spending in the base currency; a refund is negative. */
export function spendingInBase(activity: CashActivity, base: string): number | null {
  const spent = activity.visibleSpendingAmount ?? 0;
  if (spent === 0 || activity.currency === base) return spent;
  if (!activity.netAmount || activity.netAmountBase == null) return null;
  return spent * (activity.netAmountBase / activity.netAmount);
}

export function payeeTotals(periods: CashActivity[][], base: string): PayeeResult {
  const payees = new Map<string, Totals>();
  const counts = new Map<string, number>();
  let unconverted = 0;
  periods.forEach((activities, period) => {
    for (const activity of activities) {
      const amount = spendingInBase(activity, base);
      if (amount === null) unconverted += 1;
      if (!amount) continue;
      const id = activity.payee?.id ?? NO_PAYEE;
      let entry = payees.get(id);
      if (!entry) {
        entry = {
          id,
          label: activity.payee?.name ?? "No payee",
          values: periods.map(() => 0),
          children: [],
          link: { to: "spending", payee: activity.payee?.id ?? null, flows: ["spending"] },
        };
        payees.set(id, entry);
      }
      entry.values[period] += amount;
      if (period === 0) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  });
  return { totals: [...payees.values()].sort(bySize), counts, unconverted };
}

export function fxNote(count: number): string[] {
  return count
    ? [
        `${count} ${count === 1 ? "transaction is" : "transactions are"} left out because no exchange rate was available.`,
      ]
    : [];
}

const SCOPE_NOTE =
  "Covers the accounts turned on for Spending. Refunds are taken off, and transfers and excluded categories are left out.";

export function buildSpendingByCategory(
  report: SpendingReport,
  categories: SpendCategory[],
): ReportData {
  const totals = categoryTotals([report.spendingBreakdown], categories);
  const total = sum(totals.map((t) => t.values[0]));
  const row = (t: Totals, depth: 0 | 1): Row => ({
    id: t.id,
    depth,
    link: t.link,
    cells: { name: t.label, amount: t.values[0], share: share(t.values[0], total) },
  });
  return {
    currency: report.baseCurrency,
    columns: [
      { key: "name", label: "Category", kind: "text" },
      { key: "amount", label: "Amount", kind: "money" },
      { key: "share", label: "% of total", kind: "percent" },
    ],
    sections: [{ rows: totals.flatMap((t) => [row(t, 0), ...t.children.map((c) => row(c, 1))]) }],
    total: { id: "total", cells: { name: "Total spending", amount: total, share: null } },
    headline: [
      { label: "Total spending", value: total, kind: "money" },
      { label: "Categories", value: totals.length, kind: "number" },
    ],
    chart: topBars("Spending by category", ["Spending"], totals),
    notes: [SCOPE_NOTE, ...fxNote(report.current.calculationQuality?.missingFxTransactions ?? 0)],
    empty: totals.length ? undefined : "No spending in this period.",
  };
}

export function buildSpendingByPayee(activities: CashActivity[], base: string): ReportData {
  const { totals, counts, unconverted } = payeeTotals([activities], base);
  const total = sum(totals.map((t) => t.values[0]));
  return {
    currency: base,
    columns: [
      { key: "name", label: "Payee", kind: "text" },
      { key: "count", label: "Transactions", kind: "number" },
      { key: "amount", label: "Amount", kind: "money" },
      { key: "share", label: "% of total", kind: "percent" },
    ],
    sections: [
      {
        rows: totals.map((t) => ({
          id: t.id,
          link: t.link,
          cells: {
            name: t.label,
            count: counts.get(t.id) ?? 0,
            amount: t.values[0],
            share: share(t.values[0], total),
          },
        })),
      },
    ],
    total: {
      id: "total",
      cells: { name: "Total spending", count: sum([...counts.values()]), amount: total, share: null },
    },
    headline: [
      { label: "Total spending", value: total, kind: "money" },
      { label: "Payees", value: totals.filter((t) => t.id !== NO_PAYEE).length, kind: "number" },
    ],
    chart: topBars("Spending by payee", ["Spending"], totals),
    notes: [SCOPE_NOTE, ...fxNote(unconverted)],
    empty: totals.length ? undefined : "No spending in this period.",
  };
}

const change = (current: number, previous: number) => ({
  change: current - previous,
  changePct: previous > 0 ? (current - previous) / previous : null,
});

export function comparisonRow(t: Totals, depth: 0 | 1 = 0): Row {
  const [current, previous] = t.values;
  return { id: t.id, depth, link: t.link, cells: { name: t.label, current, previous, ...change(current, previous) } };
}

export function comparisonColumns(name: string, current: string, previous: string): ReportData["columns"] {
  return [
    { key: "name", label: name, kind: "text" },
    { key: "current", label: current, kind: "money" },
    { key: "previous", label: previous, kind: "money" },
    { key: "change", label: "Change", kind: "money" },
    { key: "changePct", label: "Change %", kind: "percent" },
  ];
}

export function buildComparison(
  what: "Category" | "Payee",
  totals: Totals[],
  base: string,
  labels: { current: string; previous: string },
  unconverted: number,
): ReportData {
  const current = sum(totals.map((t) => t.values[0]));
  const previous = sum(totals.map((t) => t.values[1]));
  return {
    currency: base,
    columns: comparisonColumns(what, labels.current, labels.previous),
    sections: [
      {
        rows: totals.flatMap((t) => [comparisonRow(t), ...t.children.map((c) => comparisonRow(c, 1))]),
      },
    ],
    total: comparisonRow({ id: "total", label: "Total spending", values: [current, previous], children: [] }),
    headline: [
      { label: labels.current, value: current, kind: "money" },
      { label: labels.previous, value: previous, kind: "money" },
      { label: "Change", value: current - previous, kind: "money" },
    ],
    chart: topBars(
      `Spending by ${what.toLowerCase()}`,
      [labels.current, labels.previous],
      totals,
      8,
    ),
    notes: [SCOPE_NOTE, ...fxNote(unconverted)],
    empty: totals.length ? undefined : "No spending in either period.",
  };
}

/** The chosen categories and everything under them. */
export function expandCategories(selected: string[], categories: SpendCategory[]): Set<string> {
  const roots = categories.filter((c) => selected.includes(c.categoryId)).map((c) => c.path);
  return new Set(
    categories
      .filter((c) => roots.some((r) => c.path === r || c.path.startsWith(r + SEPARATOR)))
      .map((c) => c.categoryId),
  );
}

/** Categories whose own name matches, without those already under a matching parent. */
export function defaultCategories(categories: SpendCategory[], pattern: RegExp): string[] {
  const matching = categories.filter((c) => pattern.test(c.name));
  return matching
    .filter((c) => !matching.some((m) => c.path.startsWith(m.path + SEPARATOR)))
    .map((c) => c.categoryId);
}

export function buildCategoryByMonth(
  report: SpendingReport,
  categories: SpendCategory[],
  selected: string[],
  range: DateRange,
  monthLabel: (month: string) => string,
): ReportData {
  const wanted = expandCategories(selected, categories);
  const months = new Map(monthsIn(range).map((m) => [m, { amount: 0, count: 0 }]));
  for (const bucket of report.byDayByCategory) {
    const month = months.get(bucket.date.slice(0, 7));
    if (!month || !wanted.has(bucket.categoryId)) continue;
    month.amount += bucket.amount;
    month.count += bucket.count;
  }
  const entries = [...months];
  const total = sum(entries.map(([, m]) => m.amount));
  const count = sum(entries.map(([, m]) => m.count));
  return {
    currency: report.baseCurrency,
    columns: [
      { key: "name", label: "Month", kind: "text" },
      { key: "count", label: "Transactions", kind: "number" },
      { key: "amount", label: "Amount", kind: "money" },
    ],
    sections: [
      {
        rows: entries
          .map(([month, m]) => ({
            id: month,
            link: {
              to: "spending" as const,
              categories: [...wanted],
              flows: ["spending" as const],
              range: {
                start: monthRange(month).start,
                end: monthRange(month).end < range.end ? monthRange(month).end : range.end,
              },
            },
            cells: { name: monthLabel(month), count: m.count, amount: m.amount },
          }))
          .reverse(),
      },
    ],
    total: { id: "total", cells: { name: "Total", count, amount: total } },
    headline: [
      { label: "Total", value: total, kind: "money" },
      { label: "Monthly average", value: total / Math.max(1, entries.length), kind: "money" },
    ],
    chart: {
      title: "Amount per month",
      layout: "columns",
      series: ["Amount"],
      items: entries.map(([month, m]) => ({ label: monthLabel(month), values: [Math.max(0, m.amount)] })),
    },
    notes: [SCOPE_NOTE, "The latest month is still in progress, which lowers the average."],
    empty: !selected.length
      ? "Choose one or more categories to see this report."
      : count === 0
        ? "No spending in these categories in the last 12 months."
        : undefined,
  };
}

export function buildMonthly(
  current: SpendingReport,
  previous: SpendingReport,
  categories: SpendCategory[],
  payees: PayeeResult,
  labels: { current: string; previous: string },
  inProgress: boolean,
): ReportData {
  const pair = (id: string, label: string, pick: (r: SpendingReport["current"]) => number) =>
    comparisonRow({ id, label, values: [pick(current.current), pick(previous.current)], children: [] });
  const spending = categoryTotals([current.spendingBreakdown, previous.spendingBreakdown], categories);
  const income = categoryTotals([current.incomeBreakdown, previous.incomeBreakdown], categories);
  const c = current.current;
  return {
    currency: current.baseCurrency,
    columns: comparisonColumns("", labels.current, labels.previous),
    sections: [
      {
        title: "Summary",
        rows: [
          pair("income", "Income", (r) => r.income),
          pair("spending", "Spending", (r) => r.outflow),
          pair("saved", "Moved to savings and investments", (r) => r.saved),
          pair("from-savings", "Brought back from savings", (r) => r.fromSavings ?? 0),
          pair("net", "Left over", (r) => r.net),
        ],
      },
      { title: "Income by category", rows: income.map((t) => comparisonRow(t)) },
      { title: "Spending by category", rows: spending.map((t) => comparisonRow(t)) },
      { title: "Top 10 payees", rows: payees.totals.slice(0, 10).map((t) => comparisonRow(t)) },
    ].filter((s) => s.rows.length > 0),
    headline: [
      { label: "Income", value: c.income, kind: "money" },
      { label: "Spending", value: c.outflow, kind: "money" },
      { label: "Left over", value: c.net, kind: "gain" },
    ],
    chart: topBars("Spending by category", [labels.current, labels.previous], spending, 8),
    notes: [
      ...(inProgress
        ? ["This month is still in progress, so it is compared with the same days of the month before."]
        : []),
      SCOPE_NOTE,
      ...fxNote(c.calculationQuality?.missingFxTransactions ?? 0),
    ],
    empty: c.count === 0 && previous.current.count === 0 ? "No income or spending in either month." : undefined,
  };
}
