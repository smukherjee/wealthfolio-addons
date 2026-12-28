import { useQuery } from "@tanstack/react-query";
import type { AddonContext } from "@wealthfolio/addon-sdk";
import {
  AnimatedToggleGroup,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useAmountFormatting,
  useNumberFormatting,
} from "@wealthfolio/ui";
import { type ReactNode, useMemo, useState } from "react";
import { type Against, against, monthEnds, rolling } from "../lib/benchmark";
import { growthOf10000 } from "../lib/portfolio";
import type { Choice } from "../lib/scope";
import { GrowthChart } from "./growth-chart";
import { Message, Panel, Signed } from "./parts";
import type { Investments } from "./portfolio-data";
import { comparisonQuery, performanceQuery } from "./queries";

const WINDOWS = [
  { label: "Last 3 years", months: 36 },
  { label: "Last 5 years", months: 60 },
  { label: "All", months: undefined },
];
const SPANS = [1, 3, 5].map((years) => ({ value: String(years), label: `${years}Y` }));

export function BenchmarkPanel({ ctx, data, benchmark }: { ctx: AddonContext; data: Investments; benchmark: Choice }) {
  const { currencyLocale } = useAmountFormatting();
  const { formatDecimal, formatPercent } = useNumberFormatting();
  const [span, setSpan] = useState("1");
  const performance = useQuery(performanceQuery(ctx, data));
  const prices = useQuery(comparisonQuery(ctx, benchmark.id, data.today));
  const riskFree = performance.data?.periods.find((p) => p.result?.risk.riskFreeRate != null)?.result?.risk.riskFreeRate ?? null;
  const ends = useMemo(
    () => monthEnds(growthOf10000(performance.data?.history?.returns.twr.series ?? []), prices.data ?? []),
    [performance.data, prices.data],
  );
  const windows = useMemo(
    () => WINDOWS.flatMap((w) => ({ ...w, result: against(ends, riskFree ?? 0, w.months) })).filter((w) => w.result !== null),
    [ends, riskFree],
  );
  const spans = useMemo(() => SPANS.map(({ value }) => ({ years: +value, result: rolling(ends, +value) })), [ends]);
  const shown = spans.find((s) => String(s.years) === span)?.result;

  const title = `Against ${benchmark.name}`;
  // The panel above says why either is missing.
  if (performance.error || prices.error) return null;
  if (!performance.data || !prices.data) return <Panel title={title}><Message>Comparing the months…</Message></Panel>;
  if (!windows.length) return <Panel title={title}><Message>This needs a time-weighted return and a year of whole months beside the index.</Message></Panel>;

  const percent = (v: number | null) => (v === null ? "–" : formatPercent(v));
  const rows: { label: string; hint: string; cell: (a: Against) => ReactNode }[] = [
    { label: "Beta", hint: "your move for each 1% the index moves", cell: (a) => formatDecimal(a.beta, { maximumFractionDigits: 2 }) },
    { label: "Alpha, a year", hint: "return beyond what beta explains", cell: (a) => <Signed value={a.alpha} /> },
    { label: "Share of its rises", hint: "above 100% is better", cell: (a) => percent(a.up) },
    { label: "Share of its falls", hint: "below 100% is better", cell: (a) => percent(a.down) },
    { label: "Months ahead of it", hint: "share of months", cell: (a) => percent(a.ahead) },
    { label: "Tracking error", hint: "how far you stray from it in a year", cell: (a) => percent(a.trackingError) },
    { label: "Months counted", hint: "", cell: (a) => a.months },
  ];
  return (
    <Panel
      title={title}
      note={
        <>
          From whole months of your time-weighted return and the price of {benchmark.name}, the first in your comparison. Neither counts
          dividends in full, so read small gaps with care.{" "}
          {riskFree === null ? "Alpha uses no risk-free rate, because none is set in Wealthfolio." : `Alpha uses your risk-free rate of ${formatPercent(riskFree)}.`}
        </>
      }
    >
      <div className="sr-scroll">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Figure</TableHead>
              {windows.map((w) => (
                <TableHead key={w.label} className="sr-num">
                  {w.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.label}>
                <TableCell>
                  {row.label}
                  {row.hint && <small className="sr-sub">{row.hint}</small>}
                </TableCell>
                {windows.map((w) => (
                  <TableCell key={w.label} className="sr-num">
                    {row.cell(w.result!)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <h3 className="sr-title">Rolling returns</h3>
      <p className="sr-hint">The yearly return of every period of that length, one ending each month: a steadier test than one start and end date.</p>
      <div className="sr-scroll">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Length</TableHead>
              {["Average", benchmark.name, "Worst", "Best", "Periods ahead", "Periods"].map((name) => (
                <TableHead key={name} className="sr-num">
                  {name}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {spans.map(({ years, result }) => (
              <TableRow key={years}>
                <TableCell>{years === 1 ? "1 year" : `${years} years`}</TableCell>
                {[result?.average, result?.indexAverage, result?.worst, result?.best].map((value, i) => (
                  <TableCell key={i} className="sr-num">
                    <Signed value={value} />
                  </TableCell>
                ))}
                <TableCell className="sr-num">{percent(result?.ahead ?? null)}</TableCell>
                <TableCell className="sr-num">{result?.own.length ?? 0}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="sr-controls">
        <AnimatedToggleGroup aria-label="Rolling length" size="sm" items={SPANS} value={span} onValueChange={setSpan} />
      </div>
      {shown && shown.own.length > 1 ? (
        <GrowthChart
          points={shown.own}
          others={[shown.index]}
          label={`Rolling ${span}-year returns beside ${benchmark.name}. The averages are in the table above.`}
          locale={currencyLocale(data.base)}
          format={(v) => formatPercent(v)}
        />
      ) : (
        <Message>Your history is too short for periods of this length.</Message>
      )}
    </Panel>
  );
}
