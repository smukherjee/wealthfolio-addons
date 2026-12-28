import { useQueries, useQuery } from "@tanstack/react-query";
import type { Account, AddonContext } from "@wealthfolio/addon-sdk";
import {
  AnimatedToggleGroup,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useAmountFormatting,
  useBalancePrivacy,
  useDateFormatting,
  useNumberFormatting,
} from "@wealthfolio/ui";
import { useMemo, useState } from "react";
import { meets, SCREENS, trailingReturns, yearReturns } from "../lib/analysis";
import { type Range, RANGES } from "../lib/bars";
import { monthsBefore } from "../lib/dates";
import {
  allocation,
  alongside,
  averages,
  buildPortfolio,
  byType,
  concentration,
  correlation,
  growthOf10000,
  type Position,
  rebase,
  sinceStart,
  sizeBox,
  SIZES,
  VALUATIONS,
} from "../lib/portfolio";
import { buildIncome, buildLedgers, type Contributor, contributors, portfolioXirr } from "../lib/returns";
import { accountsInScope, type Choice, comparisons } from "../lib/scope";
import { BenchmarkPanel } from "./benchmark-panel";
import { GainsPanel } from "./gains-panel";
import { COMPARE_COLOURS, GrowthChart } from "./growth-chart";
import { Figures, Message, Panel, RANGE_ITEMS, Shares, Signed, useSigned } from "./parts";
import { AccountPicker, ComparePicker } from "./pickers";
import { type Investments, loadInvestments, type Studied, studyHoldings } from "./portfolio-data";
import type { Preferences } from "./preferences";
import { comparisonQuery, performanceQuery } from "./queries";
import { Scorecard } from "./scorecard";

type Open = (id: string) => void;
const TOP = 10;
const CORRELATED = 8;

interface Shared {
  ctx: AddonContext;
  preferences: Preferences;
  update: (change: Partial<Preferences>) => void;
}

export function PortfolioSection({ onOpen, ...shared }: Shared & { onOpen: Open }) {
  const { ctx, preferences, update } = shared;
  const accounts = useQuery({
    queryKey: ["stock-research", "accounts"],
    queryFn: () => ctx.api.accounts.getAll(),
    staleTime: 60_000,
  });
  if (accounts.error) return <Message error>Could not read your accounts: {String(accounts.error)}</Message>;
  if (!accounts.data) return <Message>Loading your accounts…</Message>;
  const investing = accountsInScope(accounts.data, []);
  return (
    <>
      {investing.length > 1 && (
        <div className="sr-controls sr-scope">
          <AccountPicker accounts={investing} chosen={preferences.accounts} onChange={(ids) => update({ accounts: ids })} />
        </div>
      )}
      <Scoped {...shared} accounts={accounts.data} onOpen={onOpen} />
    </>
  );
}

function Scoped({ accounts, onOpen, ...shared }: Shared & { accounts: Account[]; onOpen: Open }) {
  const { ctx, preferences } = shared;
  const ids = accountsInScope(accounts, preferences.accounts).map((a) => a.id);
  const investments = useQuery({
    queryKey: ["stock-research", "investments", ids.join()],
    queryFn: () => loadInvestments(ctx, accounts, ids),
    staleTime: 60_000,
  });
  if (investments.error) return <Message error>Could not read your portfolio: {String(investments.error)}</Message>;
  if (!investments.data) return <Message>Loading your portfolio…</Message>;
  return <Report key={ids.join()} {...shared} accounts={accountsInScope(accounts, [])} data={investments.data} onOpen={onOpen} />;
}

function Report({ accounts, data, onOpen, ...shared }: Shared & { accounts: Account[]; data: Investments; onOpen: Open }) {
  const { ctx, preferences, update } = shared;
  const { formatAmount } = useAmountFormatting();
  const { formatDecimal, formatPercent } = useNumberFormatting();
  const { isBalanceHidden } = useBalancePrivacy();
  const [progress, setProgress] = useState(0);

  const portfolio = useMemo(() => buildPortfolio(data.holdings), [data]);
  const { positions } = portfolio;
  const ids = positions.map((p) => p.id).join();
  const study = useQuery({
    queryKey: ["stock-research", "study", data.today, ids],
    queryFn: () => studyHoldings(ctx, positions, data.today, setProgress),
    staleTime: 5 * 60_000,
    enabled: positions.length > 0,
  });
  const choices = useMemo(
    () => [...positions].sort((a, b) => Number(followsIndex(b)) - Number(followsIndex(a)) || a.name.localeCompare(b.name)),
    [positions],
  );
  const compared = comparisons(preferences.compare, data.base, choices);

  if (!positions.length) return <Message>{data.some ? "The chosen accounts" : "Your investment accounts"} hold no priced securities.</Message>;

  const own = (value: number | null) => (value === null ? null : isBalanceHidden ? "••••" : formatAmount(value, data.base));
  const cost = positions.some((p) => p.cost === null) ? null : positions.reduce((sum, p) => sum + p.cost!, 0);
  const invested = portfolio.total - portfolio.cash;
  const gain = cost === null ? null : invested - cost;
  const spread = concentration(portfolio)!;

  return (
    <div className="sr-body">
      <Panel
        title="Overview"
        note={
          portfolio.unpriced.length > 0
            ? `Left out because Wealthfolio has no price: ${portfolio.unpriced.join(", ")}.`
            : undefined
        }
      >
        <Figures
          items={[
            { label: "Portfolio value", value: own(portfolio.total) },
            { label: "Cash", value: own(portfolio.cash) },
            { label: "Unrealized gain", value: own(gain), note: gain !== null && cost ? <Signed value={gain / cost} /> : undefined, tone: gain },
            { label: "Holdings", value: positions.length },
          ]}
        />
      </Panel>

      <Performance {...shared} data={data} choices={choices} compared={compared} />
      {compared.length > 0 && <BenchmarkPanel ctx={ctx} data={data} benchmark={compared[0]} />}
      {accounts.length > 1 && (
        <Scorecard ctx={ctx} accounts={accounts} data={data} benchmark={compared[0]} own={own} onChoose={(id) => update({ accounts: [id] })} />
      )}

      <div className="sr-panels">
        <Xirr data={data} portfolio={portfolio} />
        <Contributors positions={positions} onOpen={onOpen} own={own} />
      </div>
      <IncomePanel data={data} positions={positions} study={study.data} own={own} />
      <GainsPanel data={data} own={own} />

      <div className="sr-panels">
        <Panel title="Asset class">
          <Shares slices={allocation(data.holdings, "assetClasses")} />
        </Panel>
        <Panel title="Investment type">
          <Shares slices={byType(portfolio)} />
        </Panel>
        <Panel title="Sector" note="Without cash. A fund counts under the sectors set for it in Wealthfolio.">
          <Shares slices={allocation(data.holdings, "sectors")} />
        </Panel>
        <Panel title="Region" note="Without cash.">
          <Shares slices={allocation(data.holdings, "regions")} />
        </Panel>
        <Panel title="Concentration" note="Of the invested part, without cash. Shares held inside funds are not counted.">
          <Figures
            items={[
              { label: "Largest holding", value: formatPercent(spread.largest) },
              { label: "Top 5", value: formatPercent(spread.top5) },
              { label: "Top 10", value: formatPercent(spread.top10) },
              {
                label: "Effective holdings",
                value: formatDecimal(spread.effective, { maximumFractionDigits: 1 }),
                note: "equal holdings with the same spread",
              },
            ]}
          />
        </Panel>
        {study.data && <Valuation study={study.data} portfolio={portfolio} />}
      </div>

      {study.error ? (
        <Message error>Could not study your holdings: {String(study.error)}</Message>
      ) : !study.data ? (
        <Message>
          Reading prices of your holdings: {progress} of {positions.length}…
        </Message>
      ) : (
        <Studies positions={positions} study={study.data} onOpen={onOpen} own={own} />
      )}
    </div>
  );
}

/** Funds that follow an index make a fair comparison, so they are listed first. */
const followsIndex = (p: Position) => /\b(nifty|sensex|index|bees)\b/i.test(p.name);

function Performance({ ctx, data, choices, compared, update }: Shared & { data: Investments; choices: Position[]; compared: Choice[] }) {
  const { currencyLocale } = useAmountFormatting();
  const { formatDecimal, formatPercent } = useNumberFormatting();
  const performance = useQuery(performanceQuery(ctx, data));
  const twr = performance.data?.history?.returns.twr;
  const all = useMemo(() => growthOf10000(twr?.series ?? []), [twr]);
  const years = useMemo(() => yearReturns(all), [all]);
  const [range, setRange] = useState<Range>("All");
  const loaded = useQueries({
    queries: compared.map(({ id }) => comparisonQuery(ctx, id, data.today)),
    combine: (results) => results.map(({ data, error, isPending }) => ({ data, error, isPending })),
  });
  const points = useMemo(() => {
    const months = RANGES[range];
    const last = all.at(-1);
    return last ? rebase(all, months === null ? "" : monthsBefore(last.time, months)) : [];
  }, [all, range]);
  const others = useMemo(() => loaded.map((c) => alongside(points, c.data ?? [])), [points, loaded]);
  const columns = useMemo(
    () =>
      loaded.map(({ data: prices = [] }) => ({
        periods: new Map<string, number | null>([
          ...trailingReturns(prices.map((p) => ({ time: p.time, close: p.value }))).map((r) => [r.label, r.value] as const),
          ["All", sinceStart(all, prices)] as const,
        ]),
        // Cut to your own history, so a part year is the same part for both.
        years: new Map(yearReturns(alongside(all, prices)).map((y) => [y.year, y])),
      })),
    [all, loaded],
  );
  const { formatCalendarDate } = useDateFormatting();
  const day = (date: string) => formatCalendarDate(date, { dateStyle: "medium" });

  if (performance.error) return <Message error>Could not read performance: {String(performance.error)}</Message>;
  if (!performance.data) return <Message>Loading performance…</Message>;
  const { periods } = performance.data;
  const riskFree = periods.find((p) => p.result?.risk.riskFreeRate != null)?.result?.risk.riskFreeRate;
  const percent = (v: number | null | undefined) => (v == null ? "–" : formatPercent(v));
  const ratio = (v: number | null | undefined) => (v == null ? "–" : formatDecimal(v, { maximumFractionDigits: 2 }));

  return (
    <>
      <Panel
        title="Growth of 10,000"
        note={
          <>
            Time-weighted, so deposits and withdrawals do not move it.
            {compared.map(({ id, name }, i) => {
              const { error, isPending } = loaded[i];
              const first = others[i][0]?.time;
              if (error) return ` Could not read the prices of ${name}.`;
              if (isPending) return ` Reading the prices of ${name}…`;
              if (!points.length) return null;
              if (!first) return ` ${name} has no prices in this period.`;
              return first > monthsBefore(points[0].time, -1)
                ? <span key={id}>{` ${name} has prices from ${day(first)}, so its line starts level with yours on that day.`}</span>
                : null;
            })}
            {compared.length > 0 && " Comparisons are by price, without dividends."}
          </>
        }
      >
        <div className="sr-controls">
          <AnimatedToggleGroup aria-label="Period" size="sm" items={RANGE_ITEMS} value={range} onValueChange={setRange} />
          <ComparePicker compared={compared} holdings={choices} onChange={(compare) => update({ compare })} />
          {points.length > 1 && compared.length > 0 && (
            <ul className="sr-keys">
              <li>
                <i style={{ background: "var(--gain, #2e9e5b)" }} /> Yours
              </li>
              {compared.map((c, i) => (
                <li key={c.id}>
                  <i style={{ background: COMPARE_COLOURS[i] }} /> {c.name}
                </li>
              ))}
            </ul>
          )}
        </div>
        {points.length > 1 ? (
          <GrowthChart
            points={points}
            others={others}
            label={`Growth of 10,000 since ${points[0].time}. The returns are in the table below.`}
            locale={currencyLocale(data.base)}
            format={(v) => formatDecimal(v, { maximumFractionDigits: 0 })}
          />
        ) : (
          <Message>
            Wealthfolio cannot work out a time-weighted return for these accounts.
            {twr?.unavailableReason ? ` ${twr.unavailableReason}` : ""}
            {data.holdingsOnly.length > 0 && data.holdingsOnly.length < data.accountIds.length
              ? ` ${data.holdingsOnly.join(" and ")} ${data.holdingsOnly.length === 1 ? "records" : "record"} holdings without trades: leave ${data.holdingsOnly.length === 1 ? "it" : "them"} out under accounts, at the top, to see one.`
              : ""}
          </Message>
        )}
      </Panel>
      <Panel
        title="Returns and risk"
        note={
          <>
            Wealthfolio’s own figures, without dividends paid into a bank account. Periods over a year are yearly rates. A dash means it cannot work the figure out, or
            your history is shorter.{" "}
            {compared.length > 0 ? `Set ${compared.map((c) => c.name).join(", ")} against Time-weighted. ` : ""}
            {riskFree != null
              ? `Sharpe and Sortino use your risk-free rate of ${formatPercent(riskFree)}.`
              : "Sharpe and Sortino use no risk-free rate, because none is set in Wealthfolio."}
          </>
        }
      >
        <div className="sr-scroll">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Period</TableHead>
                {["Time-weighted", ...compared.map((c) => c.name), "Money-weighted", "Volatility", "Deepest fall", "Sharpe", "Sortino"].map((name) => (
                  <TableHead key={name} className="sr-num">
                    {name}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {periods.map(({ label, yearly, result }) => {
                const { twr, moneyWeighted } = result?.returns ?? {};
                const pick = (view: typeof twr) => (yearly ? view?.annualized : view?.period);
                return (
                  <TableRow key={label}>
                    <TableCell>{label}</TableCell>
                    <TableCell className="sr-num">
                      <Signed value={pick(twr)} />
                    </TableCell>
                    {compared.map((c, i) => (
                      <TableCell key={c.id} className="sr-num">
                        <Signed value={columns[i].periods.get(label)} />
                      </TableCell>
                    ))}
                    <TableCell className="sr-num">
                      <Signed value={pick(moneyWeighted)} />
                    </TableCell>
                    <TableCell className="sr-num">{percent(result?.risk.volatility)}</TableCell>
                    <TableCell className="sr-num">{percent(result?.risk.maxDrawdown)}</TableCell>
                    <TableCell className="sr-num">{ratio(result?.risk.sharpeRatio)}</TableCell>
                    <TableCell className="sr-num">{ratio(result?.risk.sortinoRatio)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </Panel>
      {years.length > 0 && (
        <Panel title="Calendar years" note={years.some((y) => y.partial) ? "Time-weighted. * Part of the year only." : "Time-weighted."}>
          <div className="sr-scroll">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Year</TableHead>
                  {["Yours", ...compared.map((c) => c.name)].map((name) => (
                    <TableHead key={name} className="sr-num">
                      {name}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {years.map((y) => (
                  <TableRow key={y.year}>
                    <TableCell>
                      {y.year}
                      {y.partial ? " *" : ""}
                    </TableCell>
                    <TableCell className="sr-num">
                      <Signed value={y.value} />
                    </TableCell>
                    {compared.map((c, i) => {
                      const other = columns[i].years.get(y.year);
                      return (
                        <TableCell key={c.id} className="sr-num">
                          <Signed value={other?.partial === y.partial ? other.value : null} />
                        </TableCell>
                      );
                    })}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Panel>
      )}
    </>
  );
}

function Xirr({ data, portfolio }: { data: Investments; portfolio: ReturnType<typeof buildPortfolio> }) {
  const { formatPercent } = useNumberFormatting();
  const { current, all } = useMemo(() => {
    const ledgers = buildLedgers(data.activities, data.timeZone, data.base);
    const rate = (withSold: boolean) => portfolioXirr(ledgers, portfolio.positions, data.today, withSold, portfolio.unpricedIds);
    return { current: rate(false), all: rate(true) };
  }, [data, portfolio]);
  const signed = useSigned();
  return (
    <Panel
      title="XIRR"
      note={`The yearly return on the money you put into securities and took out, dated by your trades. Shares received from outside, such as an inheritance, count as money put in at their recorded value. Covers ${formatPercent(current.coverage)} of your investments by value: the rest have transfers or gaps in their trades. Dividends count only if recorded in Wealthfolio.`}
    >
      <Figures
        items={[
          { label: "Current holdings", value: signed(current.rate), tone: current.rate, note: "a year" },
          {
            label: "With those sold",
            value: signed(all.rate),
            tone: all.rate,
            note: `a year, adding ${all.sold} sold ${all.sold === 1 ? "security" : "securities"}`,
          },
        ]}
      />
    </Panel>
  );
}

function Contributors({ positions, onOpen, own }: { positions: Position[]; onOpen: Open; own: (value: number | null) => string | null }) {
  const { up, down } = useMemo(() => contributors(positions), [positions]);
  const list = (title: string, items: Contributor[], none: string) => (
    <div>
      <h3>{title}</h3>
      {items.length === 0 && <p className="sr-hint">{none}</p>}
      <ul>
        {items.map(({ position, gain, rate }) => (
          <li key={position.id}>
            <button type="button" className="sr-link" title={position.name} onClick={() => onOpen(position.id)}>
              {position.name}
            </button>
            <span>{own(gain)}</span>
            <Signed value={rate} />
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <Panel title="Contributors to returns" note="Unrealized gain on what you hold now, since you bought it.">
      <div className="sr-contributors">
        {list("Top performers", up, "Nothing is above its cost.")}
        {list("Top decliners", down, "Nothing is below its cost.")}
      </div>
    </Panel>
  );
}

function IncomePanel({
  data,
  positions,
  study,
  own,
}: {
  data: Investments;
  positions: Position[];
  study: Studied | undefined;
  own: (value: number | null) => string | null;
}) {
  const { formatCalendarDate } = useDateFormatting();
  const day = (date: string) => formatCalendarDate(date, { dateStyle: "medium" });
  const income = useMemo(() => buildIncome(data.activities, data.timeZone, data.base, data.today), [data]);
  const paying = positions.filter((p) => study?.facts.get(p.id)?.dividendYield != null);
  const expected = paying.reduce((sum, p) => sum + p.value * study!.facts.get(p.id)!.dividendYield!, 0);
  const most = Math.max(...income.quarters.map((q) => q.dividend + q.interest));
  const bar = (value: number) => ({ height: `${(Math.max(value, 0) / most) * 100}%` });
  return (
    <Panel
      title="Dividends and interest"
      note={
        <>
          What your securities paid over the last year, after any tax deducted, into any account. A bank deposit counts once it
          is recorded as a dividend of its security.{data.some ? " One paid into a bank counts here if these accounts hold or traded the security, even when another account does too." : ""} Expected income applies each share’s last reported yield to its value.
          {income.otherCurrency > 0 ? ` Left out for being in another currency: ${income.otherCurrency}.` : ""}
        </>
      }
    >
      <Figures
        items={[
          { label: "Received, last year", value: own(income.total) },
          { label: "Payments", value: income.payments.length },
          { label: "Expected a year", value: paying.length ? own(expected) : null, note: paying.length ? `from ${paying.length} shares` : undefined },
        ]}
      />
      {income.payments.length === 0 ? (
        <Message>
          No dividends or interest are recorded for the last year.
          {income.latest ? ` The latest is from ${day(income.latest)}.` : ""}
        </Message>
      ) : (
        <>
          <p className="sr-legend">
            <i style={{ background: "var(--chart-1)" }} /> Dividend <i style={{ background: "var(--chart-3)" }} /> Interest
          </p>
          <ul className="sr-quarters">
            {income.quarters.map((q) => (
              <li key={q.label}>
                <b>{own(q.dividend + q.interest)}</b>
                <div>
                  <i style={{ ...bar(q.interest), background: "var(--chart-3)" }} />
                  <i style={{ ...bar(q.dividend), background: "var(--chart-1)" }} />
                </div>
                <span>{q.label}</span>
              </li>
            ))}
          </ul>
          <details>
            <summary>All {income.payments.length} payments</summary>
            <div className="sr-scroll">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>From</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead className="sr-num">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {income.payments.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell>{day(p.date)}</TableCell>
                      <TableCell>{p.name}</TableCell>
                      <TableCell>{p.kind}</TableCell>
                      <TableCell className="sr-num">{own(p.amount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </details>
        </>
      )}
    </Panel>
  );
}

function Valuation({ study, portfolio }: { study: Studied; portfolio: ReturnType<typeof buildPortfolio> }) {
  const { formatDecimal, formatPercent } = useNumberFormatting();
  const average = averages(portfolio, study.facts);
  const box = sizeBox(portfolio, study.facts);
  const covers = (share: number) => `covers ${formatPercent(share)} of investments`;
  return (
    <>
      <Panel title="Valuation" note="From the figures Wealthfolio’s price provider last reported, which can be older than prices.">
        <Figures
          items={[
            {
              label: "Price to earnings",
              value: average.peRatio === null ? null : formatDecimal(average.peRatio, { maximumFractionDigits: 1 }),
              note: average.peRatio === null ? undefined : covers(average.peCoverage),
            },
            {
              label: "Dividend yield",
              value: average.dividendYield === null ? null : formatPercent(average.dividendYield),
              note: average.dividendYield === null ? undefined : covers(average.yieldCoverage),
            },
          ]}
        />
      </Panel>
      {box && (
        <Panel
          title="Company size and valuation"
          note={`Shares with both figures: ${formatPercent(box.coverage)} of investments. Large is a market cap of ₹1,00,000 crore or more and mid ₹33,000 crore or more. This is not Morningstar’s Style Box, which needs company accounts.`}
        >
          <table className="sr-box">
            <thead>
              <tr>
                <td />
                {VALUATIONS.map(([name]) => (
                  <th key={name} scope="col">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {SIZES.map(([name], row) => (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  {box.cells[row].map((share, column) => (
                    <td key={VALUATIONS[column][0]} style={{ "--share": `${Math.round(share * 100)}%` } as React.CSSProperties}>
                      {formatPercent(share)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
    </>
  );
}

function Studies({
  positions,
  study,
  onOpen,
  own,
}: {
  positions: Position[];
  study: Studied;
  onOpen: Open;
  own: (value: number | null) => string | null;
}) {
  const { formatDecimal, formatPercent } = useNumberFormatting();
  /** Two decimals, without a minus sign on zero. */
  const two = (value: number) =>
    formatDecimal(Math.round(value * 100) / 100 || 0, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const link = (p: Position) => (
    <button type="button" className="sr-link" onClick={() => onOpen(p.id)}>
      {p.name}
    </button>
  );
  const screens = SCREENS.map((screen) => {
    const results = positions.map((p) => {
      const analysis = study.analyses.get(p.id);
      const facts = study.facts.get(p.id);
      return analysis && facts ? meets(screen, analysis, facts) : null;
    });
    return { ...screen, matches: positions.filter((_, i) => results[i]), checked: results.filter((r) => r !== null).length };
  });
  const top = positions.slice(0, CORRELATED);

  return (
    <>
      <Panel title={`Largest ${Math.min(TOP, positions.length)} holdings`} note="One-year return is the price change, without dividends.">
        <div className="sr-scroll">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Holding</TableHead>
                {["Value", "Share", "Gain", "1 year", "Volatility", "P/E", "Yield"].map((name) => (
                  <TableHead key={name} className="sr-num">
                    {name}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {positions.slice(0, TOP).map((p) => {
                const analysis = study.analyses.get(p.id);
                const facts = study.facts.get(p.id);
                return (
                  <TableRow key={p.id}>
                    <TableCell>{link(p)}</TableCell>
                    <TableCell className="sr-num">{own(p.value)}</TableCell>
                    <TableCell className="sr-num">{formatPercent(p.weight)}</TableCell>
                    <TableCell className="sr-num">
                      <Signed value={p.cost ? p.value / p.cost - 1 : null} />
                    </TableCell>
                    <TableCell className="sr-num">
                      <Signed value={analysis?.trailing.find((r) => r.label === "1 year")?.value} />
                    </TableCell>
                    <TableCell className="sr-num">{analysis?.volatility == null ? "–" : formatPercent(analysis.volatility)}</TableCell>
                    <TableCell className="sr-num">{facts?.peRatio == null ? "–" : formatDecimal(facts.peRatio, { maximumFractionDigits: 1 })}</TableCell>
                    <TableCell className="sr-num">{facts?.dividendYield == null ? "–" : formatPercent(facts.dividendYield)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </Panel>

      <Panel
        title="Screens across your holdings"
        note={study.failed.length > 0 ? `Could not be read in full: ${study.failed.join(", ")}.` : "Choose a name to open its chart. Holdings without the data, or whose prices stopped over a month ago, are not counted. A match describes past prices; it is not a recommendation."}
      >
        <ul className="sr-screens">
          {screens.map((s) => (
            <li key={s.id}>
              <span>
                {s.name}
                <small>{s.rule}</small>
                {s.matches.length > 0 && (
                  <span className="sr-matches">
                    {s.matches.map((p) => (
                      <span key={p.id}>{link(p)}</span>
                    ))}
                  </span>
                )}
              </span>
              <b className={s.matches.length ? undefined : "sr-none"}>
                {s.matches.length} of {s.checked}
              </b>
            </li>
          ))}
        </ul>
      </Panel>

      {top.length > 1 && (
        <Panel
          title={`Correlation of the largest ${top.length}`}
          note="Of weekly price moves over the last year. Near 1, two holdings move together; near 0, independently; below 0, in opposite directions."
        >
          <div className="sr-scroll">
            <table className="sr-box sr-correlation">
              <thead>
                <tr>
                  <td />
                  {top.map((p, i) => (
                    <th key={p.id} scope="col" title={p.name} aria-label={p.name}>
                      {i + 1}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {top.map((p, row) => (
                  <tr key={p.id}>
                    <th scope="row">
                      {row + 1}. {p.name}
                    </th>
                    {top.map((q, column) => {
                      if (column >= row) return <td key={q.id} />;
                      const value = correlation(study.weekly.get(p.id) ?? new Map(), study.weekly.get(q.id) ?? new Map());
                      return (
                        <td key={q.id} style={{ "--share": `${Math.round(Math.max(value ?? 0, 0) * 70)}%` } as React.CSSProperties}>
                          {value === null ? "–" : two(value)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </>
  );
}
