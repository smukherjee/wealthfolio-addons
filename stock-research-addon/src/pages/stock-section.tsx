import { useQuery } from "@tanstack/react-query";
import type { AddonContext } from "@wealthfolio/addon-sdk";
import {
  AnimatedToggleGroup,
  Button,
  Card,
  CardContent,
  Checkbox,
  Icons,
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
import { analyse, fundamentalsOf } from "../lib/analysis";
import { type Bar, hasCandles, rangeStart, toBars } from "../lib/bars";
import { localDate, resolveTimeZone } from "../lib/dates";
import type { Position } from "../lib/portfolio";
import { researchLinks } from "../lib/research-links";
import { buildLedgers, positionXirr } from "../lib/returns";
import { placeTrades, type Trade, tradesOf } from "../lib/trades";
import { Message, RANGE_ITEMS } from "./parts";
import type { Preferences } from "./preferences";
import { AVERAGE_COLOURS, PriceChart } from "./price-chart";
import { StockAnalysis } from "./stock-analysis";

export interface Security {
  value: string;
  label: string;
  symbol: string;
  currency: string;
}

export function StockSection({
  ctx,
  security,
  position,
  base,
  preferences,
  update,
  open,
}: {
  ctx: AddonContext;
  security: Security;
  /** What you hold of it in all accounts, or nothing when it has no price. */
  position: Position | undefined;
  base: string;
  preferences: Preferences;
  update: (change: Partial<Preferences>) => void;
  open: (url: string) => void;
}) {
  const id = security.value;
  const quotes = useQuery({
    queryKey: ["stock-research", "quotes", id],
    queryFn: () => ctx.api.quotes.getHistory(id),
    staleTime: 60_000,
  });
  const trading = useQuery({
    queryKey: ["stock-research", "activities"],
    queryFn: async () => {
      const [activities, settings] = await Promise.all([ctx.api.activities.getAll(), ctx.api.settings.get()]);
      return { activities, timeZone: resolveTimeZone(settings.timezone) };
    },
    staleTime: 60_000,
  });
  const profile = useQuery({
    queryKey: ["stock-research", "asset", id],
    queryFn: () => ctx.api.assets.getProfile(id),
    staleTime: 60_000,
  });

  const { formatAmount, currencyLocale } = useAmountFormatting();
  const { formatDecimal, formatPercent } = useNumberFormatting();
  const { formatCalendarDate } = useDateFormatting();
  const { isBalanceHidden } = useBalancePrivacy();
  const [hovered, setHovered] = useState<string | null>(null);

  const bars = useMemo(() => toBars(quotes.data ?? []), [quotes.data]);
  const candles = useMemo(() => hasCandles(bars), [bars]);
  const trades = useMemo(
    () => (trading.data ? tradesOf(id, trading.data.activities, trading.data.timeZone) : []),
    [id, trading.data],
  );
  const rate = useMemo(() => {
    if (!trading.data || !position) return null;
    const { activities, timeZone } = trading.data;
    const own = activities.filter((a) => a.assetId === id);
    return positionXirr(buildLedgers(own, timeZone, base).get(id), position, localDate(new Date().toISOString(), timeZone));
  }, [trading.data, position, id, base]);
  const { marks, unplaced } = useMemo(() => placeTrades(trades, bars), [trades, bars]);
  const byDay = useMemo(() => new Map(bars.map((b, i) => [b.time, i])), [bars]);
  const from = useMemo(() => rangeStart(bars, preferences.range), [bars, preferences.range]);
  const hasVolume = useMemo(() => bars.some((b) => b.volume > 0), [bars]);
  const analysis = useMemo(() => analyse(bars, new Date().toISOString().slice(0, 10)), [bars]);
  const facts = useMemo(() => fundamentalsOf(profile.data ?? {}), [profile.data]);
  const links = profile.data ? researchLinks(profile.data) : [];

  const currency = quotes.data?.[0]?.currency || security.currency;
  const money = (value: number, unit = currency) => formatAmount(value, unit);
  const day = (date: string) => formatCalendarDate(date, { dateStyle: "medium" });
  const quantity = (t: Trade) => (isBalanceHidden ? "••••" : formatDecimal(t.quantity, { maximumFractionDigits: 4 }));

  const index = (hovered !== null ? byDay.get(hovered) : undefined) ?? bars.length - 1;
  const bar: Bar | undefined = bars[index];
  const before: Bar | undefined = bars[index - 1];
  const change = bar && before ? bar.close / before.close - 1 : null;
  const dayMarks = bar ? marks.filter((m) => m.time === bar.time) : [];
  const available = [50, 200].filter((length) => bars.length >= length);
  const toggle = (length: number, on: boolean) =>
    update({ averages: [50, 200].filter((l) => (l === length ? on : preferences.averages.includes(l))) });

  return (
    <div className="sr-body">
      {links.length > 0 && (
        <div className="sr-links" role="group" aria-label="Research this security">
          {links.map((link) => (
            <Button key={link.site} variant="outline" size="sm" onClick={() => open(link.url)}>
              {link.site}
              <Icons.ExternalLink className="sr-icon" aria-label="opens in your browser" />
            </Button>
          ))}
        </div>
      )}

      <Card>
        <CardContent className="sr-card">
          {quotes.error ? (
            <Message error>Could not read prices: {String(quotes.error)}</Message>
          ) : quotes.isPending ? (
            <Message>Loading prices…</Message>
          ) : !bar ? (
            <Message>Wealthfolio has no prices stored for this security.</Message>
          ) : (
            <>
              <div className="sr-controls">
                <AnimatedToggleGroup
                  aria-label="Period"
                  size="sm"
                  items={RANGE_ITEMS}
                  value={preferences.range}
                  onValueChange={(range) => update({ range })}
                />
                {available.map((length) => (
                  <label key={length}>
                    <Checkbox
                      checked={preferences.averages.includes(length)}
                      onCheckedChange={(on) => toggle(length, on === true)}
                    />
                    <i style={{ background: AVERAGE_COLOURS[length] }} />
                    {length}-day average
                  </label>
                ))}
                {hasVolume && (
                  <label>
                    <Checkbox
                      checked={preferences.volume}
                      onCheckedChange={(on) => update({ volume: on === true })}
                    />
                    Volume
                  </label>
                )}
              </div>
              <div className="sr-readout">
                <strong>{money(bar.close)}</strong>
                {change !== null && (
                  <span className={change < 0 ? "sr-down" : "sr-up"}>
                    {change > 0 ? "+" : ""}
                    {formatPercent(change)}
                  </span>
                )}
                <span>{day(bar.time)}</span>
                {candles && (
                  <span>
                    Open {money(bar.open)} · High {money(bar.high)} · Low {money(bar.low)}
                  </span>
                )}
                {hasVolume && <span>Volume {formatDecimal(bar.volume, { maximumFractionDigits: 0 })}</span>}
                {dayMarks.flatMap((m) =>
                  m.trades.map((t) => (
                    <span key={t.id} className="sr-trade">
                      {t.side === "BUY" ? "Bought" : "Sold"} {quantity(t)}
                      {t.price !== null && ` at ${money(t.price, t.currency)}`}
                    </span>
                  )),
                )}
              </div>
              <PriceChart
                bars={bars}
                candles={candles}
                volume={preferences.volume && hasVolume}
                averages={available.filter((l) => preferences.averages.includes(l))}
                marks={marks}
                from={from}
                label={`Price chart of ${security.label}, ${day(bars[0].time)} to ${day(bars[bars.length - 1].time)}. Your trades are in the table below.`}
                locale={currencyLocale(currency)}
                formatPrice={(value) => formatDecimal(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                onHover={setHovered}
              />
              {!candles && <p className="sr-hint">Only closing prices are stored for this security, so it is drawn as a line.</p>}
              {unplaced > 0 && (
                <p className="sr-hint">
                  {unplaced} {unplaced === 1 ? "trade is" : "trades are"} not marked: no price is stored near{" "}
                  {unplaced === 1 ? "its date" : "their dates"}.
                </p>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {analysis && (
        <StockAnalysis analysis={analysis} facts={facts} position={position} xirr={rate} currency={currency} base={base} />
      )}

      {trading.error ? (
        <Message error>Could not read your trades: {String(trading.error)}</Message>
      ) : trades.length > 0 ? (
        <Card className="sr-table">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Trade</TableHead>
                <TableHead className="sr-num">Quantity</TableHead>
                <TableHead className="sr-num">Price</TableHead>
                <TableHead>Account</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {trades.map((t) => (
                <TableRow key={t.id}>
                  <TableCell>{day(t.date)}</TableCell>
                  <TableCell>{t.side === "BUY" ? "Buy" : "Sell"}</TableCell>
                  <TableCell className="sr-num">{quantity(t)}</TableCell>
                  <TableCell className="sr-num">{t.price === null ? "" : money(t.price, t.currency)}</TableCell>
                  <TableCell>{t.account}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      ) : null}
    </div>
  );
}
