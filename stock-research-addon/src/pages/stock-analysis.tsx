import { useAmountFormatting, useBalancePrivacy, useDateFormatting, useNumberFormatting } from "@wealthfolio/ui";
import { type Analysis, type Fundamentals, meets, SCREENS } from "../lib/analysis";
import type { Position } from "../lib/portfolio";
import { Figures, Panel, Signed, useSigned } from "./parts";

export function StockAnalysis({
  analysis: a,
  facts,
  position,
  xirr,
  currency,
  base,
}: {
  analysis: Analysis;
  facts: Fundamentals;
  position: Position | undefined;
  /** Null when held under a year or the trades do not add up to the holding. */
  xirr: number | null;
  currency: string;
  base: string;
}) {
  const { formatAmount, currencyLocale } = useAmountFormatting();
  const { formatDecimal, formatPercent } = useNumberFormatting();
  const { formatCalendarDate } = useDateFormatting();
  const { isBalanceHidden } = useBalancePrivacy();
  const signed = useSigned();

  const day = (date: string) => formatCalendarDate(date, { dateStyle: "medium" });
  const money = (value: number | null) => (value === null ? null : formatAmount(value, currency));
  const own = (value: number) => (isBalanceHidden ? "••••" : formatAmount(value, base));
  const compact = (value: number) =>
    new Intl.NumberFormat(currencyLocale(currency), {
      style: "currency",
      currency,
      notation: "compact",
      maximumSignificantDigits: 3,
    }).format(value);
  /** Where the price stands against a level. */
  const against = (level: number | null) =>
    level === null ? undefined : `Price is ${formatPercent(Math.abs(a.price / level - 1))} ${a.price < level ? "below" : "above"}`;
  const fall = (d: Analysis["drawdown1"]) => (d && d.depth < 0 ? `${day(d.peak)} to ${day(d.trough)}` : undefined);

  const gain = position && position.cost !== null ? position.value - position.cost : null;
  const range = a.yearHigh !== null && a.yearLow !== null && a.yearHigh > a.yearLow ? { low: a.yearLow, high: a.yearHigh } : null;
  const known = facts.peRatio !== null || facts.marketCap !== null || facts.dividendYield !== null;

  return (
    <div className="sr-panels">
      {position && (
        <Panel title="Your position">
          <Figures
            items={[
              { label: "Value", value: own(position.value) },
              { label: "Cost", value: position.cost === null ? null : own(position.cost) },
              {
                label: "Unrealized gain",
                value: gain === null ? null : own(gain),
                note: gain !== null && position.cost ? signed(gain / position.cost) : undefined,
                tone: gain,
              },
              ...(xirr === null ? [] : [{ label: "XIRR", value: signed(xirr), note: "a year, on your trades", tone: xirr }]),
            ]}
          />
        </Panel>
      )}

      {known && (
        <Panel title="Company" note="As last reported to Wealthfolio by its price provider, so these can be older than the price.">
          <Figures
            items={[
              { label: "Price to earnings", value: facts.peRatio === null ? null : formatDecimal(facts.peRatio, { maximumFractionDigits: 1 }) },
              { label: "Market cap", value: facts.marketCap === null ? null : compact(facts.marketCap) },
              { label: "Dividend yield", value: facts.dividendYield === null ? null : formatPercent(facts.dividendYield) },
              ...(facts.industry ? [{ label: "Industry", value: facts.industry }] : []),
            ]}
          />
        </Panel>
      )}

      <Panel title="Price returns" note={`Up to ${day(a.asOf)}, without dividends. Periods over a year are yearly rates.`}>
        <Figures items={a.trailing.map((r) => ({ label: r.label, value: signed(r.value), note: r.yearly && r.value !== null ? "a year" : undefined, tone: r.value }))} />
      </Panel>

      {a.years.length > 0 && (
        <Panel title="Calendar years" note={a.years.some((y) => y.partial) ? "* Part of the year only." : undefined}>
          <Figures items={a.years.map((y) => ({ label: `${y.year}${y.partial ? " *" : ""}`, value: <Signed value={y.value} /> }))} />
        </Panel>
      )}

      <Panel title="Trend" note={a.stale ? `Prices stop on ${day(a.asOf)}, so this describes that day, and the screens are left out.` : undefined}>
        {range && (
          <div className="sr-range">
            <span>
              52-week low <b>{money(range.low)}</b>
            </span>
            <span>
              52-week high <b>{money(range.high)}</b>
            </span>
            <div>
              <i style={{ insetInlineStart: `${Math.min(Math.max((a.price - range.low) / (range.high - range.low), 0), 1) * 100}%` }} />
            </div>
          </div>
        )}
        <Figures
          items={[
            { label: "From 52-week high", value: a.yearHigh === null ? null : signed(a.price / a.yearHigh - 1) },
            { label: "50-day average", value: money(a.average50), note: against(a.average50) },
            { label: "200-day average", value: money(a.average200), note: against(a.average200) },
            {
              label: "Last crossover",
              value: a.crossover ? (a.crossover.kind === "golden" ? "Golden" : "Bearish") : null,
              note: a.crossover ? day(a.crossover.date) : undefined,
            },
            {
              label: "RSI, 14 days",
              value: a.rsi === null ? null : formatDecimal(a.rsi, { maximumFractionDigits: 0 }),
              note: a.rsi === null ? undefined : a.rsi < 30 ? "Oversold" : a.rsi > 70 ? "Overbought" : "Between 30 and 70",
            },
            {
              label: "Volume, last 5 sessions",
              value: a.volumeRatio === null ? null : `${formatDecimal(a.volumeRatio, { maximumFractionDigits: 1 })}×`,
              note: a.volumeRatio === null ? undefined : "of the 10 weeks before",
            },
          ]}
        />
      </Panel>

      <Panel title="Risk">
        <Figures
          items={[
            { label: "Volatility, 1 year", value: a.volatility === null ? null : formatPercent(a.volatility), note: a.volatility === null ? undefined : "a year" },
            { label: "Deepest fall, 1 year", value: signed(a.drawdown1?.depth), note: fall(a.drawdown1) },
            { label: "Deepest fall, 5 years", value: signed(a.drawdown5?.depth), note: fall(a.drawdown5) },
          ]}
        />
      </Panel>

      <Panel title="Screens" wide>
        <ul className="sr-screens">
          {SCREENS.map((s) => {
            const met = meets(s, a, facts);
            return (
              <li key={s.id}>
                <span>
                  {s.name}
                  <small>{s.rule}</small>
                </span>
                <b className={met ? undefined : "sr-none"}>{met === null ? "No data" : met ? "Yes" : "No"}</b>
              </li>
            );
          })}
        </ul>
      </Panel>
    </div>
  );
}
