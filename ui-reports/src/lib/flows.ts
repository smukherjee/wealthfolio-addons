// Income and spending month by month, side by side, and against the budget.
import type { BudgetCategoryRow, BudgetSnapshot, SpendCategory, SpendingReport } from "@wealthfolio/addon-sdk";
import { type Column, type ReportData, type Row, type Section, share, sum } from "./model.ts";
import { monthRange } from "./periods.ts";
import { buildMonthly, categoryTotals, fxNote } from "./spending.ts";

const SCOPE_NOTE =
  "Covers the accounts turned on for Spending. Refunds are taken off, and transfers and excluded categories are left out.";

export interface MonthReport {
  month: string;
  report: SpendingReport;
}

const missingFx = (months: MonthReport[]) =>
  sum(months.map((m) => m.report.current.calculationQuality?.missingFxTransactions ?? 0));

const isEmpty = (months: MonthReport[]) => months.every((m) => m.report.current.count === 0);

/** Each category as a row and each month as a column. */
export function buildIncomeExpenseByMonth(
  months: MonthReport[],
  categories: SpendCategory[],
  monthLabel: (month: string) => string,
): ReportData {
  const columns: Column[] = [
    { key: "name", label: "Category", kind: "text" },
    ...months.map((m): Column => ({ key: m.month, label: monthLabel(m.month), kind: "money" })),
    { key: "total", label: "Total", kind: "money" },
  ];
  const cells = (name: string, values: number[]) => ({
    name,
    ...Object.fromEntries(months.map((m, i) => [m.month, values[i]])),
    total: sum(values),
  });
  const section = (title: string, rows: SpendingReport["spendingBreakdown"][]): Section => {
    const totals = categoryTotals(rows, categories).sort((a, b) => sum(b.values) - sum(a.values));
    const columnTotals = months.map((_, i) => sum(totals.map((t) => t.values[i])));
    return {
      title,
      rows: totals.map((t) => ({ id: `${title}-${t.id}`, link: t.link, cells: cells(t.label, t.values) })),
      total: { id: `${title}-total`, cells: cells(`Total ${title.toLowerCase()}`, columnTotals) },
    };
  };
  const income = section("Income", months.map((m) => m.report.incomeBreakdown));
  const spending = section("Spending", months.map((m) => m.report.spendingBreakdown));
  const incomeTotal = Number(income.total?.cells.total ?? 0);
  const spendingTotal = Number(spending.total?.cells.total ?? 0);
  const difference = months.map((m) => Number(income.total?.cells[m.month]) - Number(spending.total?.cells[m.month]));
  return {
    currency: months[0]?.report.baseCurrency ?? "",
    columns,
    sections: [income, spending].filter((s) => s.rows.length > 0),
    total: { id: "difference", cells: cells("Income less spending", difference) },
    headline: [
      { label: "Income", value: incomeTotal, kind: "money" },
      { label: "Spending", value: spendingTotal, kind: "money" },
      { label: "Income less spending", value: incomeTotal - spendingTotal, kind: "gain" },
    ],
    notes: [SCOPE_NOTE, ...fxNote(missingFx(months))],
    empty: isEmpty(months) ? "No income or spending in this period." : undefined,
  };
}

export function buildIncomeSpendingOverTime(months: MonthReport[], monthLabel: (month: string) => string): ReportData {
  let running = 0;
  const lines = months.map(({ month, report }) => {
    const c = report.current;
    running += c.net;
    return { month, income: c.income, spending: c.outflow, saved: c.saved, net: c.net, running };
  });
  const total = (key: "income" | "spending" | "saved" | "net") => sum(lines.map((l) => l[key]));
  return {
    currency: months[0]?.report.baseCurrency ?? "",
    columns: [
      { key: "name", label: "Month", kind: "text" },
      { key: "income", label: "Income", kind: "money" },
      { key: "spending", label: "Spending", kind: "money" },
      { key: "saved", label: "Moved to savings", kind: "money" },
      { key: "net", label: "Left over", kind: "gain" },
      { key: "running", label: "Left over so far", kind: "gain" },
    ],
    sections: [
      {
        rows: lines.map(({ month, ...l }) => ({
          id: month,
          link: { to: "spending" as const, range: monthRange(month), flows: ["spending" as const, "income" as const] },
          cells: { name: monthLabel(month), ...l },
        })),
      },
    ],
    total: {
      id: "total",
      cells: { name: "Total", income: total("income"), spending: total("spending"), saved: total("saved"), net: total("net"), running: null },
    },
    headline: [
      { label: "Income", value: total("income"), kind: "money" },
      { label: "Spending", value: total("spending"), kind: "money" },
      { label: "Left over", value: total("net"), kind: "gain" },
    ],
    chart: {
      title: "Income and spending",
      layout: "columns",
      series: ["Income", "Spending"],
      items: lines.map((l) => ({ label: monthLabel(l.month), values: [Math.max(0, l.income), Math.max(0, l.spending)] })),
    },
    notes: [SCOPE_NOTE, ...fxNote(missingFx(months))],
    empty: isEmpty(months) ? "No income or spending in this period." : undefined,
  };
}

export function buildIncomeSpendingComparison(
  current: SpendingReport,
  previous: SpendingReport,
  categories: SpendCategory[],
  labels: { current: string; previous: string },
): ReportData {
  const data = buildMonthly(current, previous, categories, { totals: [], counts: new Map(), unconverted: 0 }, labels, false);
  return { ...data, empty: data.empty ? "No income or spending in either period." : undefined };
}

export function buildBudget(snapshot: BudgetSnapshot): ReportData {
  const { computed } = snapshot;
  const cells = (name: string, target: number, actual: number, remaining: number) => ({
    name,
    target,
    actual,
    remaining,
    used: share(actual, target),
  });
  const category = (c: BudgetCategoryRow, depth: 0 | 1): Row => ({
    id: `${c.taxonomyId}-${c.categoryId}`,
    depth,
    link: c.parentId ? { to: "spending", subcategory: c.categoryId } : { to: "spending", categories: [c.categoryId] },
    cells: cells(c.name, c.target, c.actual, c.remaining),
  });
  const shown = (c: BudgetCategoryRow) => c.target !== 0 || c.actual !== 0;
  const sections: Section[] = [
    ...computed.groupRows
      .filter((g) => g.plannedTotal !== 0 || g.actual !== 0)
      .map((g) => ({
        title: g.group.name,
        rows: g.categories.filter(shown).map((c) => category(c, 0)),
        total: { id: g.group.id, cells: cells(`Total ${g.group.name}`, g.plannedTotal, g.actual, g.remaining) },
      })),
    { title: "Not in a group", rows: computed.ungroupedRows.filter(shown).map((c) => category(c, 0)) },
    { title: "Income", rows: computed.incomeRows.filter(shown).map((c) => category(c, 0)) },
  ].filter((s) => s.rows.length > 0 || "total" in s);
  const { spendingPlanned, spendingActual, spendingRemaining } = computed.totals;
  return {
    currency: computed.currency,
    columns: [
      { key: "name", label: "Category", kind: "text" },
      { key: "target", label: "Planned", kind: "money" },
      { key: "actual", label: "Actual", kind: "money" },
      { key: "remaining", label: "Left", kind: "gain" },
      { key: "used", label: "% used", kind: "percent" },
    ],
    sections,
    total: { id: "total", cells: cells("Total spending", spendingPlanned, spendingActual, spendingRemaining) },
    headline: [
      { label: "Planned spending", value: spendingPlanned, kind: "money" },
      { label: "Spent", value: spendingActual, kind: "money" },
      { label: "Left", value: spendingRemaining, kind: "gain" },
    ],
    notes: [
      "These are Wealthfolio’s own budget figures for the month, including rollovers and group buffers.",
      ...fxNote(computed.calculationQuality?.missingFxTransactions ?? 0),
    ],
    empty: sections.length ? undefined : "No budget or spending for this month.",
  };
}
