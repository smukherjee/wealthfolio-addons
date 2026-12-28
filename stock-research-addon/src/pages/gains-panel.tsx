import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, useDateFormatting, useNumberFormatting } from "@wealthfolio/ui";
import { useMemo, useState } from "react";
import { gainYears, realizedSales, yearLabel } from "../lib/gains";
import { Message, Panel } from "./parts";
import type { Investments } from "./portfolio-data";

type Own = (value: number | null) => string | null;
const tone = (value: number) => (value < 0 ? "sr-num sr-down" : value > 0 ? "sr-num sr-up" : "sr-num");

export function GainsPanel({ data, own }: { data: Investments; own: Own }) {
  const { formatDecimal } = useNumberFormatting();
  const { formatCalendarDate } = useDateFormatting();
  const day = (date: string) => formatCalendarDate(date, { dateStyle: "medium" });
  const { years, otherCurrency } = useMemo(() => {
    const { sales, otherCurrency } = realizedSales(data.activities, data.timeZone, data.base);
    return { years: gainYears(sales), otherCurrency };
  }, [data]);
  const [chosen, setChosen] = useState<number | null>(null);
  const year = years.find((y) => y.year === chosen);
  const unknown = years.reduce((sum, y) => sum + y.unknown, 0);
  const received = years.some((y) => y.sales.some((s) => s.received));

  if (!years.length) return <Panel title="Capital gains by financial year"><Message>These accounts record no sales.</Message></Panel>;
  return (
    <Panel
      title="Capital gains by financial year"
      note={
        <>
          April to March, oldest units first within each account, after sale and purchase charges. A guide, not a tax calculation: it leaves out the January
          2018 price allowance for older shares and funds, exemptions, set-off and separate rules for bonus shares. Tax is per person, so choose one person’s
          accounts at the top. Shares, and funds not named as debt, gold or overseas, count as equity.
          {received ? " For inherited units, tax goes by the first owner’s date and cost, which can differ from those recorded here." : ""}
          {unknown > 0 ? ` Left out because no cost is recorded: ${unknown} ${unknown === 1 ? "sale" : "sales"}.` : ""}
          {otherCurrency > 0 ? ` Left out for being in another currency: ${otherCurrency}.` : ""}
        </>
      }
    >
      <div className="sr-scroll">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Year</TableHead>
              {["Equity, short term", "Equity, long term", "Other, short term", "Other, long term", "Total"].map((name) => (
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
                  <button
                    type="button"
                    className="sr-link"
                    aria-expanded={y.year === chosen}
                    title={`Sales of ${yearLabel(y.year)}`}
                    onClick={() => setChosen(y.year === chosen ? null : y.year)}
                  >
                    {yearLabel(y.year)}
                  </button>
                </TableCell>
                {[y.equityShort, y.equityLong, y.otherShort, y.otherLong, y.total].map((value, i) => (
                  <TableCell key={i} className={tone(value)}>
                    {value === 0 ? "–" : own(value)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {!year ? (
        <p className="sr-hint">Choose a year to see its sales.</p>
      ) : (
        <>
          <h3 className="sr-title">Sales of {yearLabel(year.year)}</h3>
          <div className="sr-scroll sr-tall">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Security</TableHead>
                  <TableHead>Sold</TableHead>
                  <TableHead>Bought</TableHead>
                  {["Units", "Cost", "Proceeds", "Gain"].map((name) => (
                    <TableHead key={name} className="sr-num">
                      {name}
                    </TableHead>
                  ))}
                  <TableHead>Counted as</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {year.sales.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell>{s.name}</TableCell>
                    <TableCell>{day(s.sold)}</TableCell>
                    <TableCell>{s.bought ? day(s.bought) : "Not recorded"}</TableCell>
                    <TableCell className="sr-num">{formatDecimal(s.quantity, { maximumFractionDigits: 3 })}</TableCell>
                    <TableCell className="sr-num">{s.cost === null ? "Not recorded" : own(s.cost)}</TableCell>
                    <TableCell className="sr-num">{own(s.proceeds)}</TableCell>
                    <TableCell className={s.cost === null ? "sr-num" : tone(s.proceeds - s.cost)}>{s.cost === null ? "–" : own(s.proceeds - s.cost)}</TableCell>
                    <TableCell>
                      {s.treatment === "equity" ? "Equity" : "Other"}
                      {s.long === null ? "" : s.long ? ", long term" : ", short term"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </Panel>
  );
}
