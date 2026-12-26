import { useQuery } from "@tanstack/react-query";
import type { AddonContext } from "@wealthfolio/addon-sdk";
import { Button, useDateFormatting } from "@wealthfolio/ui";
import { useState } from "react";
import { toCsv } from "../lib/csv";
import type { Column, ReportData, Row } from "../lib/model";
import { type ComparisonId, comparisonRanges, type DateRange, type PeriodId, periodRange } from "../lib/periods";
import { defaultCategories } from "../lib/spending";
import { PRESET_PATTERNS, type ReportInfo } from "../reports/catalog";
import { type Environment, last12Months, loadReport } from "../reports/loaders";
import { HOME } from "./app";
import { Chart } from "./chart";
import { useCellFormat, useMonthLabel, yearStartMonth } from "./format";
import type { Preferences } from "./preferences";

const PERIODS: [PeriodId, string][] = [
  ["this-month", "This month"],
  ["last-month", "Last month"],
  ["last-3-months", "Last 3 months"],
  ["last-12-months", "Last 12 months"],
  ["this-year", "This financial year"],
  ["last-year", "Last financial year"],
  ["custom", "Custom dates"],
];
const COMPARISONS: [ComparisonId, string][] = [
  ["month-to-date", "This month so far and last month"],
  ["last-month", "Last month and the month before"],
  ["year-to-date", "This financial year so far and last year"],
  ["last-year", "Last financial year and the year before"],
];

const isNumeric = (c: Column) => c.kind !== "text" && c.kind !== "date";

function Table({ data, format }: { data: ReportData; format: ReturnType<typeof useCellFormat>["format"] }) {
  const cell = (row: Row, column: Column) => {
    const value = row.cells[column.key];
    const tone =
      column.kind === "gain" && typeof value === "number" && value !== 0 ? (value > 0 ? " mr-gain" : " mr-loss") : "";
    return (
      <td key={column.key} className={`${isNumeric(column) ? "mr-num" : column.kind === "date" ? "mr-nowrap" : ""}${tone}`}>
        {format(value, column.kind)}
      </td>
    );
  };
  const line = (row: Row, className = "") => (
    <tr key={row.id} className={`${className}${row.depth ? " mr-child" : ""}`}>
      {data.columns.map((c) => cell(row, c))}
    </tr>
  );
  return (
    <div className="mr-table">
      <table>
        <thead>
          <tr>
            {data.columns.map((c) => (
              <th key={c.key} scope="col" className={isNumeric(c) ? "mr-num" : ""}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        {data.sections.map((section, i) => (
          <tbody key={section.title ?? i}>
            {section.title && (
              <tr className="mr-section">
                <th colSpan={data.columns.length} scope="colgroup">
                  {section.title}
                </th>
              </tr>
            )}
            {section.rows.map((row) => line(row))}
            {section.total && line(section.total, "mr-subtotal")}
          </tbody>
        ))}
        {data.total && <tfoot>{line(data.total, "mr-total")}</tfoot>}
      </table>
    </div>
  );
}

function csvOf(data: ReportData): string {
  const sectioned = data.sections.some((s) => s.title);
  const values = (row: Row) =>
    data.columns.map((c) => {
      const value = row.cells[c.key] ?? "";
      if (typeof value !== "number" || c.kind === "number") return value;
      return Number(value.toFixed(c.kind === "percent" ? 6 : 2));
    });
  return toCsv([
    [...(sectioned ? ["Section"] : []), ...data.columns.map((c) => (c.kind === "money" || c.kind === "gain" ? `${c.label} (${data.currency})` : c.label))],
    ...data.sections.flatMap((s) =>
      [...s.rows, ...(s.total ? [s.total] : [])].map((row) => [...(sectioned ? [s.title ?? ""] : []), ...values(row)]),
    ),
    ...(data.total ? [[...(sectioned ? [""] : []), ...values(data.total)]] : []),
  ]);
}

export function ReportPage({
  ctx,
  env,
  preferences,
  update,
  report,
  month,
}: {
  ctx: AddonContext;
  env: Environment;
  preferences: Preferences;
  update: (change: Partial<Preferences>) => void;
  report: ReportInfo;
  month: string;
}) {
  const startMonth = yearStartMonth(preferences, env.base);
  const isTax = report.id === "tax-transactions" || report.id === "capital-gains";
  const [period, setPeriod] = useState<PeriodId>(isTax ? "this-year" : "this-month");
  const [custom, setCustom] = useState<DateRange>(() => periodRange("this-year", env.today, startMonth));
  const [comparison, setComparison] = useState<ComparisonId>("month-to-date");

  const monthShort = useMonthLabel("short");
  const monthLong = useMonthLabel("long");
  const { formatCalendarDateRange } = useDateFormatting();
  const span = (r: DateRange) => formatCalendarDateRange(r.start, r.end, { dateStyle: "medium" });

  const compared = comparisonRanges(comparison, env.today, startMonth);
  const range =
    report.filter === "comparison"
      ? compared.current
      : period === "custom"
        ? custom
        : periodRange(period, env.today, startMonth);
  const validRange = Boolean(range.start && range.end) && range.start <= range.end;

  const needsCategories = report.filter === "categories";
  const categoryList = useQuery({
    queryKey: ["ui-reports", "expense-categories"],
    queryFn: () => ctx.api.spending.getCategories("expense"),
    enabled: needsCategories,
  });
  const selected =
    preferences.categories[report.id] ??
    (categoryList.data && needsCategories ? defaultCategories(categoryList.data, PRESET_PATTERNS[report.id]) : []);

  const longTermMonths = preferences.longTermMonths;
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ["ui-reports", "report", report.id, env.today, env.base, range, compared.previous, month, selected, longTermMonths],
    queryFn: () =>
      loadReport(report.id, ctx, env, {
        range,
        previous: compared.previous,
        labels: { current: span(compared.current), previous: span(compared.previous) },
        month,
        categories: selected,
        longTermMonths,
        monthLabel: monthShort,
      }),
    enabled: validRange && (!needsCategories || Boolean(categoryList.data)),
    staleTime: 60_000,
    retry: false,
    // Keep the last result on screen while a filter change loads.
    placeholderData: (previous: ReportData | undefined) => previous,
  });
  const problem = error ?? categoryList.error;

  const { format, compact } = useCellFormat(data?.currency ?? env.base);
  const title = report.id === "monthly" ? `Report for ${monthLong(month)}` : report.title;
  const starred = preferences.favorites.includes(report.id);
  const canStar = report.id !== "monthly";

  const exportCsv = async () => {
    if (!data) return;
    try {
      const suffix = report.id === "monthly" ? month : report.filter === "period" ? `${range.start}-to-${range.end}` : env.today;
      await ctx.api.files.openSaveDialog(csvOf(data), `${report.id}-${suffix}.csv`);
    } catch (err) {
      ctx.api.logger.error(`Report export failed: ${String(err)}`);
      ctx.api.toast.error("Could not save the report.");
    }
  };

  const subtitle =
    report.filter === "period" && validRange
      ? span(range)
      : needsCategories
        ? span(last12Months(env.today))
        : report.about;

  return (
    <div className="mr-page mr-report">
      <a className="mr-back" href={HOME}>
        ‹ All reports
      </a>
      <header>
        <div>
          <h1>
            {title}
            {canStar && (
              <button
                type="button"
                className="mr-star"
                aria-pressed={starred}
                aria-label={starred ? "Remove from My favorites" : "Add to My favorites"}
                title={starred ? "Remove from My favorites" : "Add to My favorites"}
                onClick={() =>
                  update({
                    favorites: starred
                      ? preferences.favorites.filter((id) => id !== report.id)
                      : [...preferences.favorites, report.id],
                  })
                }
              >
                {starred ? "★" : "☆"}
              </button>
            )}
          </h1>
          <p className="mr-hint">{subtitle}</p>
        </div>
        <div className="mr-actions">
          <Button variant="outline" size="sm" onClick={() => void refetch()} disabled={isFetching}>
            Refresh
          </Button>
          <Button size="sm" onClick={() => void exportCsv()} disabled={!data || Boolean(data.empty)}>
            Export CSV
          </Button>
        </div>
      </header>

      {report.filter !== "none" && (
        <div className="mr-filters">
          {report.filter === "period" && (
            <label>
              Period
              <select value={period} onChange={(e) => setPeriod(e.target.value as PeriodId)}>
                {PERIODS.map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {report.filter === "period" && period === "custom" && (
            <>
              <label>
                From
                <input type="date" value={custom.start} onChange={(e) => setCustom({ ...custom, start: e.target.value })} />
              </label>
              <label>
                To
                <input type="date" value={custom.end} onChange={(e) => setCustom({ ...custom, end: e.target.value })} />
              </label>
            </>
          )}
          {report.filter === "comparison" && (
            <label>
              Compare
              <select value={comparison} onChange={(e) => setComparison(e.target.value as ComparisonId)}>
                {COMPARISONS.map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {report.filter === "categories" && (
            <details className="mr-picker">
              <summary>
                Categories: {(categoryList.data ?? []).filter((c) => selected.includes(c.categoryId)).map((c) => c.name).join(", ") || "none chosen"}
              </summary>
              <div>
                {(categoryList.data ?? []).map((c) => (
                  <label key={c.categoryId}>
                    <input
                      type="checkbox"
                      checked={selected.includes(c.categoryId)}
                      onChange={(e) =>
                        update({
                          categories: {
                            ...preferences.categories,
                            [report.id]: e.target.checked
                              ? [...selected, c.categoryId]
                              : selected.filter((id) => id !== c.categoryId),
                          },
                        })
                      }
                    />
                    {c.path}
                  </label>
                ))}
              </div>
            </details>
          )}
        </div>
      )}

      {!validRange && <p className="mr-message">Choose a start date that is not after the end date.</p>}
      {problem && (
        <p className="mr-message" role="alert">
          Could not load this report: {problem instanceof Error ? problem.message : String(problem)}
        </p>
      )}
      {!data && !problem && validRange && <p className="mr-message">Loading…</p>}

      {data && !problem && validRange && (
        <div className="mr-body" aria-busy={isFetching}>
          {data.empty ? (
            <p className="mr-message">{data.empty}</p>
          ) : (
            <>
              <dl className="mr-headline">
                {data.headline.map((h) => (
                  <div key={h.label}>
                    <dt>{h.label}</dt>
                    <dd>{h.value === null ? "Not available" : format(h.value, h.kind)}</dd>
                  </div>
                ))}
              </dl>
              {data.chart && <Chart chart={data.chart} format={(v) => format(v, "money")} compact={compact} />}
              <Table data={data} format={format} />
            </>
          )}
          {!data.empty && (
            <ul className="mr-notes">
              {data.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
