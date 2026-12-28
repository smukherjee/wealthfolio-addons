import { useQuery } from "@tanstack/react-query";
import type { Account, AddonContext } from "@wealthfolio/addon-sdk";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, useNumberFormatting } from "@wealthfolio/ui";
import { useMemo } from "react";
import { trailingReturns } from "../lib/analysis";
import { sinceStart } from "../lib/portfolio";
import type { Choice } from "../lib/scope";
import { Message, Panel, Signed } from "./parts";
import { type Investments, loadScorecard } from "./portfolio-data";
import { comparisonQuery } from "./queries";

const lastYear = (points: { time: string; value: number }[]) =>
  trailingReturns(points.map((p) => ({ time: p.time, close: p.value }))).find((r) => r.label === "1 year")?.value ?? null;
const gap = (own: number | null, index: number | null) => (own === null || index === null ? null : own - index);

/** Every investment account side by side, whichever are chosen. */
export function Scorecard({
  ctx,
  accounts,
  data,
  benchmark,
  own,
  onChoose,
}: {
  ctx: AddonContext;
  accounts: Account[];
  data: Investments;
  benchmark: Choice | undefined;
  own: (value: number | null) => string | null;
  onChoose: (id: string) => void;
}) {
  const { formatPercent } = useNumberFormatting();
  const cards = useQuery({
    queryKey: ["stock-research", "scorecard", data.today, accounts.map((a) => a.id).join()],
    queryFn: () => loadScorecard(ctx, accounts, data),
    staleTime: 5 * 60_000,
  });
  const prices = useQuery({ ...comparisonQuery(ctx, benchmark?.id ?? "", data.today), enabled: benchmark !== undefined });
  const rows = useMemo(() => {
    const index = prices.data ?? [];
    const indexYear = lastYear(index);
    return (cards.data ?? [])
      .map((card) => {
        const year = lastYear(card.points);
        const start = sinceStart(card.points, card.points);
        return { ...card, year, yearGap: gap(year, indexYear), start, startGap: gap(start, sinceStart(card.points, index)) };
      })
      .sort((a, b) => (b.xirr ?? -Infinity) - (a.xirr ?? -Infinity) || b.value - a.value);
  }, [cards.data, prices.data]);

  const versus = benchmark ? `vs ${benchmark.name}` : null;
  return (
    <Panel
      title="Account scorecard"
      note={
        <>
          All your investment accounts, best XIRR first. XIRR is on the money you put into securities, with their dividends; the share it covers is shown when
          it is not everything. The returns are time-weighted, without dividends paid into a bank account. {versus ? `“${versus}” is the difference in return over the same days, by price. ` : ""}
          A dash means too little history, or an account that records holdings without trades.
        </>
      }
    >
      {cards.error ? (
        <Message error>Could not read the accounts: {String(cards.error)}</Message>
      ) : !cards.data ? (
        <Message>Reading {accounts.length} accounts…</Message>
      ) : (
        <div className="sr-scroll">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Account</TableHead>
                {["Value", "XIRR", "Income, last year", "1 year", ...(versus ? [versus] : []), "A year since start", ...(versus ? [versus] : []), "Deepest fall"].map((name, i) => (
                  <TableHead key={i} className="sr-num">
                    {name}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <button type="button" className="sr-link" title={`Show only ${r.name}`} onClick={() => onChoose(r.id)}>
                      {r.name}
                    </button>
                  </TableCell>
                  <TableCell className="sr-num">{own(r.value)}</TableCell>
                  <TableCell className="sr-num">
                    <Signed value={r.xirr} />
                    {r.xirr !== null && r.coverage < 0.995 && <small className="sr-sub">covers {formatPercent(r.coverage)}</small>}
                  </TableCell>
                  <TableCell className="sr-num">{r.income ? own(r.income) : "–"}</TableCell>
                  <TableCell className="sr-num">
                    <Signed value={r.year} />
                  </TableCell>
                  {versus && (
                    <TableCell className="sr-num">
                      <Signed value={r.yearGap} />
                    </TableCell>
                  )}
                  <TableCell className="sr-num">
                    <Signed value={r.start} />
                  </TableCell>
                  {versus && (
                    <TableCell className="sr-num">
                      <Signed value={r.startGap} />
                    </TableCell>
                  )}
                  <TableCell className="sr-num">{r.fall === null ? "–" : formatPercent(r.fall)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </Panel>
  );
}
