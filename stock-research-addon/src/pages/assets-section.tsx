import { useQuery } from "@tanstack/react-query";
import type { AddonContext, CashActivity } from "@wealthfolio/addon-sdk";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, useAmountFormatting, useBalancePrivacy, useDateFormatting } from "@wealthfolio/ui";
import { useState } from "react";
import { type Asset, buildAsset, eventsByAsset, totals } from "../lib/assets";
import { localDate, resolveTimeZone } from "../lib/dates";
import { Figures, Message, Panel, Signed } from "./parts";

async function load(ctx: AddonContext) {
  const [settings, holdings, events, categories, accounts] = await Promise.all([
    ctx.api.settings.get(),
    ctx.api.alternativeAssets.getAll(),
    ctx.api.spending.getEvents(),
    ctx.api.spending.getCategories(),
    ctx.api.accounts.getAll(),
  ]);
  const groups = eventsByAsset(holdings, events, categories);
  const eventIds = groups.flatMap((g) => g.events);
  const activities: CashActivity[] = [];
  // An empty list of events would ask for every transaction.
  if (eventIds.length) {
    for (;;) {
      const page = await ctx.api.spending.searchCashActivities({ eventIds, offset: activities.length, limit: 500 });
      activities.push(...page.items);
      if (!page.items.length || activities.length >= page.totalCount) break;
    }
  }
  const timeZone = resolveTimeZone(settings.timezone);
  const today = localDate(new Date().toISOString(), timeZone);
  const names = new Map(accounts.map((a) => [a.id, a.name]));
  const assets = groups.map((g) => buildAsset(g, activities, categories, names, timeZone, today));
  return { base: settings.baseCurrency, assets: assets.sort((a, b) => b.value - a.value || b.paid - a.paid) };
}

type Money = (value: number | null, currency?: string) => string;

export function AssetsSection({ ctx }: { ctx: AddonContext }) {
  const { formatAmount } = useAmountFormatting();
  const { isBalanceHidden } = useBalancePrivacy();
  const [chosen, setChosen] = useState<string | null>(null);
  const query = useQuery({ queryKey: ["stock-research", "assets"], queryFn: () => load(ctx), staleTime: 60_000 });
  if (query.error) return <Message error>Could not read your assets: {String(query.error)}</Message>;
  if (!query.data) return <Message>Loading…</Message>;
  const { assets, base } = query.data;
  if (!assets.length) return <Message>You have no assets yet. Properties, vehicles and other assets you add in Wealthfolio appear here.</Message>;

  const money: Money = (value, currency = base) => (value === null ? "–" : isBalanceHidden ? "••••" : formatAmount(value, currency));
  const sum = (of: (a: Asset) => number) => assets.reduce((total, a) => total + of(a), 0);
  const worth = (a: Asset) => (a.liability ? -a.value : a.value);
  const selected = assets.find((a) => a.id === chosen) ?? assets[0];

  return (
    <>
      <Panel title="All assets" note="Paid and received come from the transactions tagged to each asset’s event. Paid also includes the purchase price when no payments are tagged, or they start over a year after the purchase. Name an event after its asset to link the two.">
        <Figures
          items={[
            { label: "Worth now", value: money(sum(worth)), note: "Loans taken off" },
            { label: "Paid", value: money(sum((a) => a.paid)) },
            { label: "Received", value: money(sum((a) => a.received)), note: "Rent, sale and refunds" },
          ]}
        />
        <div className="sr-scroll">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Asset</TableHead>
                <TableHead>Type</TableHead>
                {["Worth now", "Paid", "Received", "Gain", "XIRR"].map((name) => (
                  <TableHead key={name} className="sr-num">
                    {name}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {assets.map((a) => (
                <TableRow key={a.id}>
                  <TableCell>
                    <button type="button" className="sr-link" aria-pressed={a === selected} onClick={() => setChosen(a.id)}>
                      {a.name}
                    </button>
                  </TableCell>
                  <TableCell>{a.holding ? a.holding.symbol : "No longer held"}</TableCell>
                  <TableCell className="sr-num">{a.holding ? money(a.value, a.holding.currency) : "–"}</TableCell>
                  <TableCell className="sr-num">{a.paid ? money(a.paid) : "Not recorded"}</TableCell>
                  <TableCell className="sr-num">{a.received ? money(a.received) : "–"}</TableCell>
                  <TableCell className="sr-num">{money(a.gain)}</TableCell>
                  <TableCell className="sr-num">
                    <Signed value={a.rate} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Panel>
      <Details key={selected.id} asset={selected} money={money} />
    </>
  );
}

const label = (key: string) => key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

function Details({ asset, money }: { asset: Asset; money: Money }) {
  const { formatCalendarDate } = useDateFormatting();
  const day = (date: string) => formatCalendarDate(date.slice(0, 10), { dateStyle: "medium" });
  const { holding, entries } = asset;
  const extra = Object.entries(holding?.metadata ?? {}).filter(
    ([key, value]) => !["purchase_date", "purchase_price"].includes(key) && value !== null && typeof value !== "object",
  );
  const years = totals(entries, (e) => e.date.slice(0, 4));
  const categories = totals(entries, (e) => e.category || "No category").sort((a, b) => b.paid + b.received - (a.paid + a.received));

  return (
    <Panel
      title={asset.name}
      note={
        asset.repeated
          ? `${asset.repeated} ${asset.repeated === 1 ? "transaction appears" : "transactions appear"} twice with the same bank reference and ${asset.repeated === 1 ? "is" : "are"} counted once. Check your imports.`
          : undefined
      }
    >
      <Figures
        items={[
          { label: "Worth now", value: holding ? money(asset.value, holding.currency) : "No longer held", note: holding && `As of ${day(holding.valuationDate)}` },
          { label: "Bought", value: asset.purchased && day(asset.purchased) },
          ...(holding?.purchasePrice ? [{ label: "Purchase price", value: money(Number(holding.purchasePrice), holding.currency) }] : []),
          ...extra.map(([key, value]) => ({ label: label(key), value: String(value) })),
        ]}
      />
      {holding?.notes && <p>{holding.notes}</p>}
      {!entries.length ? (
        <Message>No transactions are tagged to this asset yet.</Message>
      ) : (
        <>
          <Sums title="By category" rows={categories} money={money} />
          <Sums title="By year" rows={years} money={money} />
          <h3 className="sr-title">Transactions ({entries.length})</h3>
          <div className="sr-scroll sr-tall">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Account</TableHead>
                  <TableHead>Bank text</TableHead>
                  <TableHead className="sr-num">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...entries].reverse().map((e) => (
                  <TableRow key={e.id}>
                    <TableCell>{day(e.date)}</TableCell>
                    <TableCell>{e.category}</TableCell>
                    <TableCell>{e.account}</TableCell>
                    <TableCell>{e.text}</TableCell>
                    <TableCell className={e.amount > 0 ? "sr-num sr-up" : "sr-num"}>{money(e.amount)}</TableCell>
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

function Sums({ title, rows, money }: { title: string; rows: ReturnType<typeof totals>; money: Money }) {
  return (
    <>
      <h3 className="sr-title">{title}</h3>
      <div className="sr-scroll sr-tall">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{title.slice(3).replace(/^./, (c) => c.toUpperCase())}</TableHead>
              <TableHead className="sr-num">Paid</TableHead>
              <TableHead className="sr-num">Received</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.name}>
                <TableCell>{r.name}</TableCell>
                <TableCell className="sr-num">{r.paid ? money(r.paid) : "–"}</TableCell>
                <TableCell className="sr-num">{r.received ? money(r.received) : "–"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
