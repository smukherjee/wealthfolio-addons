import { useQuery } from "@tanstack/react-query";
import type { AddonContext } from "@wealthfolio/addon-sdk";
import {
  Button,
  buttonVariants,
  Card,
  CardContent,
  Checkbox,
  Icons,
  Input,
  Page,
  PageContent,
  PageHeader,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
  useDateFormatting,
} from "@wealthfolio/ui";
import { useState } from "react";
import { toCsv } from "../lib/csv";
import { hrefFor } from "../lib/links";
import type { Column, ReportData, Row } from "../lib/model";
import { type ComparisonId, comparisonRanges, type DateRange, type PeriodId, periodRange, recentMonths } from "../lib/periods";
import { defaultCategories } from "../lib/spending";
import { NAME_LENGTH, removeView, type SavedView, saveView, type ViewFilters } from "../lib/views";
import { PRESET_PATTERNS, type ReportInfo } from "../reports/catalog";
import { type Environment, last12Months, loadOptions, loadReport } from "../reports/loaders";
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

// Kept while the addon is loaded, so coming back from a row's page restores the filters.
const remembered = new Map<string, ViewFilters>();
export function forgetViews() {
  for (const key of remembered.keys()) if (key.startsWith("view:")) remembered.delete(key);
}

function SaveView({ suggested, onSave }: { suggested: string; onSave: (name: string) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(suggested);
  const submit = () => {
    if (!name.trim()) return;
    onSave(name.trim());
    setOpen(false);
  };
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setName(suggested);
        setOpen(next);
      }}
    >
      <PopoverTrigger className={buttonVariants({ variant: "outline", size: "sm" })}>Save view</PopoverTrigger>
      <PopoverContent align="end">
        {/* Not a form: the addon sandbox does not allow form submission. */}
        <div className="mr-save">
          <Input
            aria-label="View name"
            value={name}
            maxLength={NAME_LENGTH}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") submit();
            }}
          />
          <p className="mr-hint">A view with the same name is replaced.</p>
          <Button size="sm" onClick={submit} disabled={!name.trim()}>
            Save
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
}) {
  return (
    <div className="mr-field">
      <span>{label}</span>
      <Select
        items={options.map(([id, text]) => ({ value: id, label: text }))}
        value={value}
        onValueChange={(v) => onChange(v as T)}
      >
        <SelectTrigger aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false}>
          {options.map(([id, text]) => (
            <SelectItem key={id} value={id}>
              {text}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function ReportTable({ data, format }: { data: ReportData; format: ReturnType<typeof useCellFormat>["format"] }) {
  const cell = (row: Row, column: Column, first: boolean) => {
    const value = row.cells[column.key];
    const tone =
      column.kind === "gain" && typeof value === "number" && value !== 0 ? (value > 0 ? " mr-gain" : " mr-loss") : "";
    return (
      <TableCell key={column.key} className={`${isNumeric(column) ? "mr-num" : column.kind === "date" ? "mr-nowrap" : ""}${tone}`}>
        {first && row.link ? (
          <a href={hrefFor(row.link, data.period)}>{format(value, column.kind)}</a>
        ) : (
          format(value, column.kind)
        )}
      </TableCell>
    );
  };
  const line = (row: Row, className = "") => (
    <TableRow
      key={row.id}
      className={`${className}${row.depth ? " mr-child" : ""}${row.link ? " mr-linked" : ""}`}
      // The first cell holds the real link; a click elsewhere in the row follows it.
      onClick={
        row.link
          ? (event) => {
              const target = event.target as Element;
              if (!target.closest("a")) event.currentTarget.querySelector("a")?.click();
            }
          : undefined
      }
    >
      {data.columns.map((c, i) => cell(row, c, i === 0))}
    </TableRow>
  );
  return (
    <Card className="mr-table">
      <Table>
        <TableHeader>
          <TableRow>
            {data.columns.map((c) => (
              <TableHead key={c.key} scope="col" className={isNumeric(c) ? "mr-num" : ""}>
                {c.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        {data.sections.map((section, i) => (
          <TableBody key={section.title ?? i}>
            {section.title && (
              <TableRow className="mr-section">
                <TableHead colSpan={data.columns.length} scope="colgroup">
                  {section.title}
                </TableHead>
              </TableRow>
            )}
            {section.rows.map((row) => line(row))}
            {section.total && line(section.total, "mr-subtotal")}
          </TableBody>
        ))}
        {data.total && <TableFooter>{line(data.total, "mr-total")}</TableFooter>}
      </Table>
    </Card>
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
  view,
}: {
  ctx: AddonContext;
  env: Environment;
  preferences: Preferences;
  update: (change: Partial<Preferences>) => void;
  report: ReportInfo;
  month: string;
  view?: SavedView;
}) {
  const startMonth = yearStartMonth(preferences, env.base);
  const filterKey = view ? `view:${view.id}` : `${report.id}-${month}`;
  const saved = remembered.get(filterKey) ?? view?.filters ?? {};
  // A view keeps its own categories; otherwise they are the report's.
  const [viewCategories, setViewCategories] = useState(saved.categories);
  const [period, setPeriod] = useState<PeriodId>(saved.period ?? report.period ?? "this-month");
  const [budgetMonth, setBudgetMonth] = useState(saved.budgetMonth ?? env.today.slice(0, 7));
  const [picked, setPicked] = useState(saved.picked ?? "");
  const [custom, setCustom] = useState<DateRange>(
    () => saved.custom ?? periodRange("this-year", env.today, startMonth),
  );
  const [comparison, setComparison] = useState<ComparisonId>(saved.comparison ?? "month-to-date");
  remembered.set(filterKey, { period, custom, comparison, budgetMonth, picked, categories: viewCategories });

  const monthShort = useMonthLabel("short");
  const monthLong = useMonthLabel("long");
  const { formatCalendarDate, formatCalendarDateRange } = useDateFormatting();
  const dayLabel = (date: string) => formatCalendarDate(date, { day: "numeric", month: "short" });
  const span = (r: DateRange) => formatCalendarDateRange(r.start, r.end, { dateStyle: "medium" });

  const compared = comparisonRanges(comparison, env.today, startMonth);
  const range =
    report.filter === "comparison"
      ? compared.current
      : period === "custom"
        ? custom
        : periodRange(period, env.today, startMonth);
  const validRange = Boolean(range.start && range.end) && range.start <= range.end;

  const options = useQuery({
    queryKey: ["ui-reports", "options", report.pick],
    queryFn: () => loadOptions(report.pick!, ctx),
    enabled: Boolean(report.pick),
  });
  const choice = picked || options.data?.[0]?.id || "";
  const chosenMonth = report.filter === "month" ? budgetMonth : month;

  const needsCategories = report.filter === "categories";
  const categoryList = useQuery({
    queryKey: ["ui-reports", "expense-categories"],
    queryFn: () => ctx.api.spending.getCategories("expense"),
    enabled: needsCategories,
  });
  const selected =
    viewCategories ??
    preferences.categories[report.id] ??
    (categoryList.data && needsCategories ? defaultCategories(categoryList.data, PRESET_PATTERNS[report.id]) : []);

  const longTermMonths = preferences.longTermMonths;
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ["ui-reports", "report", report.id, env.today, env.base, range, compared.previous, chosenMonth, selected, longTermMonths, choice],
    queryFn: () =>
      loadReport(report.id, ctx, env, {
        range,
        previous: compared.previous,
        labels: { current: span(compared.current), previous: span(compared.previous) },
        month: chosenMonth,
        choice,
        dayLabel,
        categories: selected,
        longTermMonths,
        monthLabel: monthShort,
      }),
    enabled: validRange && (!needsCategories || Boolean(categoryList.data)) && (!report.pick || Boolean(options.data)),
    staleTime: 60_000,
    retry: false,
    // Keep the last result on screen while a filter change loads.
    placeholderData: (previous: ReportData | undefined) => previous,
  });
  const problem = error ?? categoryList.error ?? options.error;

  const { format, compact } = useCellFormat(data?.currency || env.base);
  const reportTitle = report.id === "monthly" ? `Report for ${monthLong(month)}` : report.title;
  const title = view?.name ?? reportTitle;
  const starred = preferences.favorites.includes(report.id);
  const canStar = report.id !== "monthly";
  const starLabel = starred ? "Remove from My favorites" : "Add to My favorites";
  const chosen = (categoryList.data ?? []).filter((c) => selected.includes(c.categoryId)).map((c) => c.name);

  const save = (name: string) => {
    const filters: ViewFilters = {
      period: report.filter === "period" ? period : undefined,
      custom: report.filter === "period" && period === "custom" ? custom : undefined,
      comparison: report.filter === "comparison" ? comparison : undefined,
      budgetMonth: report.filter === "month" && budgetMonth !== env.today.slice(0, 7) ? budgetMonth : undefined,
      picked: report.pick ? choice : undefined,
      categories: needsCategories ? selected : undefined,
    };
    update({
      views: saveView(preferences.views, {
        id: Date.now().toString(36),
        name,
        report: report.id,
        month: report.id === "monthly" ? month : undefined,
        filters,
      }),
    });
    ctx.api.toast.success(`Saved "${name}" to My reports.`);
  };

  const exportCsv = async () => {
    if (!data) return;
    try {
      const suffix = report.id === "monthly" ? month : report.filter === "period" ? `${range.start}-to-${range.end}` : report.filter === "month" ? budgetMonth : env.today;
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
    <Page className="mr-page">
      <PageHeader
        heading={title}
        text={subtitle}
        actions={
          <>
            {canStar && (
              <Button
                variant="ghost"
                size="icon"
                aria-pressed={starred}
                aria-label={starLabel}
                title={starLabel}
                onClick={() =>
                  update({
                    favorites: starred
                      ? preferences.favorites.filter((id) => id !== report.id)
                      : [...preferences.favorites, report.id],
                  })
                }
              >
                <Icons.Star className="mr-icon" fill={starred ? "currentColor" : "none"} />
              </Button>
            )}
          </>
        }
      />
      <PageContent>
        <div className="mr-filters">
          <a className={buttonVariants({ variant: "ghost", size: "sm" })} href={HOME}>
            <Icons.ArrowLeft className="mr-icon" />
            All reports
          </a>
          {report.pick && options.data && options.data.length > 0 && (
            <Choice
              label={{ account: "Account", security: "Security", allocation: "Split by" }[report.pick]}
              value={choice}
              options={options.data.map((o): [string, string] => [o.id, o.label])}
              onChange={setPicked}
            />
          )}
          {report.filter === "month" && (
            <Choice
              label="Month"
              value={budgetMonth}
              options={recentMonths(env.today, 12).map((m): [string, string] => [m, monthLong(m)])}
              onChange={setBudgetMonth}
            />
          )}
          {report.filter === "period" && (
            <Choice label="Period" value={period} options={PERIODS} onChange={setPeriod} />
          )}
          {report.filter === "period" && period === "custom" && (
            <>
              <label className="mr-field">
                <span>From</span>
                <Input type="date" value={custom.start} onChange={(e) => setCustom({ ...custom, start: e.target.value })} />
              </label>
              <label className="mr-field">
                <span>To</span>
                <Input type="date" value={custom.end} onChange={(e) => setCustom({ ...custom, end: e.target.value })} />
              </label>
            </>
          )}
          {report.filter === "comparison" && (
            <Choice label="Compare" value={comparison} options={COMPARISONS} onChange={setComparison} />
          )}
          {needsCategories && (
            <Popover>
              <PopoverTrigger className={`${buttonVariants({ variant: "outline", size: "sm" })} mr-picker`}>
                <span>Categories: {chosen.join(", ") || "none chosen"}</span>
                <Icons.ChevronDown className="mr-icon" />
              </PopoverTrigger>
              <PopoverContent align="start" className="mr-options">
                {(categoryList.data ?? []).map((c) => (
                  <label key={c.categoryId}>
                    <Checkbox
                      checked={selected.includes(c.categoryId)}
                      onCheckedChange={(checked) => {
                        const next = checked
                          ? [...selected, c.categoryId]
                          : selected.filter((id) => id !== c.categoryId);
                        if (view) setViewCategories(next);
                        else update({ categories: { ...preferences.categories, [report.id]: next } });
                      }}
                    />
                    {c.path}
                  </label>
                ))}
              </PopoverContent>
            </Popover>
          )}
          <div className="mr-actions">
            {view && (
              <Button variant="ghost" size="sm" onClick={() => update({ views: removeView(preferences.views, view.id) })}>
                Delete view
              </Button>
            )}
            <SaveView suggested={view?.name ?? reportTitle} onSave={save} />
            <Button variant="outline" size="sm" onClick={() => void refetch()} disabled={isFetching}>
              Refresh
            </Button>
            <Button size="sm" onClick={() => void exportCsv()} disabled={!data || Boolean(data.empty)}>
              Export CSV
            </Button>
          </div>
        </div>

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
                    <Card key={h.label}>
                      <CardContent className="mr-stat">
                        <dt>{h.label}</dt>
                        <dd>{h.value === null ? "Not available" : format(h.value, h.kind)}</dd>
                      </CardContent>
                    </Card>
                  ))}
                </dl>
                {data.chart && <Chart chart={data.chart} format={(v) => format(v, "money")} compact={compact} />}
                <ReportTable data={data} format={format} />
                <ul className="mr-notes">
                  {data.notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
      </PageContent>
    </Page>
  );
}
