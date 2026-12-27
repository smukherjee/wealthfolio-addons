// Balances now and at the end of each month, and security prices.
import type { Account, AccountValuation, AlternativeAssetHolding, Quote } from "@wealthfolio/addon-sdk";
import { type RateFn, type ReportData, type Row, sum, toNumber, topBars } from "./model.ts";
import { addDays, type DateRange, monthRange, monthsIn } from "./periods.ts";

/** The last day of each month in the range, the last one cut off at the range's end. */
export const monthEnds = (range: DateRange) =>
  monthsIn(range).map((month) => {
    const end = monthRange(month).end;
    return { month, date: end < range.end ? end : range.end };
  });

/** The latest item dated on or before `date`; `items` are in date order. */
function latest<T>(items: T[], dateOf: (item: T) => string, date: string): T | undefined {
  let found: T | undefined;
  for (const item of items) {
    if (dateOf(item).slice(0, 10) > date) break;
    found = item;
  }
  return found;
}

const inOrder = <T>(items: T[], dateOf: (item: T) => string) =>
  [...items].sort((a, b) => dateOf(a).localeCompare(dateOf(b)));

const valuationDate = (v: AccountValuation) => v.valuationDate;
const quoteDate = (q: Quote) => q.timestamp;

export function buildNetWorthOverTime(input: {
  accounts: Account[];
  histories: AccountValuation[][];
  alternatives: { asset: AlternativeAssetHolding; quotes: Quote[] }[];
  base: string;
  rate: RateFn;
  range: DateRange;
  monthLabel: (month: string) => string;
}): ReportData {
  const histories = input.histories.map((h) => inOrder(h, valuationDate));
  const alternatives = input.alternatives.map((a) => ({ ...a, quotes: inOrder(a.quotes, quoteDate) }));
  let unvalued = 0;
  const lines = monthEnds(input.range).map(({ month, date }) => {
    let accounts = 0;
    let other = 0;
    let liabilities = 0;
    let known = false;
    histories.forEach((history, i) => {
      const v = latest(history, valuationDate, date);
      if (!v) return;
      known = true;
      if (v.cashBalanceBase < 0) liabilities -= v.cashBalanceBase;
      else accounts += v.cashBalanceBase;
      if (input.accounts[i].accountType !== "CREDIT_CARD") accounts += v.investmentMarketValueBase;
    });
    for (const { asset, quotes } of alternatives) {
      const quote = latest(quotes, quoteDate, date);
      const fx = quote ? input.rate(quote.currency, date) : null;
      if (!quote || fx === null) {
        unvalued += 1;
        continue;
      }
      known = true;
      if (asset.kind.toLowerCase() === "liability") liabilities += Math.abs(quote.close) * fx;
      else other += quote.close * fx;
    }
    return { month, known, accounts, other, liabilities, net: accounts + other - liabilities };
  });
  const shown = lines.filter((l) => l.known);
  const rows = shown.map((l, i): Row => ({
    id: l.month,
    cells: {
      name: input.monthLabel(l.month),
      accounts: l.accounts,
      other: l.other,
      liabilities: l.liabilities,
      net: l.net,
      change: i ? l.net - shown[i - 1].net : null,
    },
  }));
  const first = shown[0];
  const last = shown.at(-1);
  return {
    currency: input.base,
    columns: [
      { key: "name", label: "Month end", kind: "text" },
      { key: "accounts", label: "Accounts", kind: "money" },
      { key: "other", label: "Other assets", kind: "money" },
      { key: "liabilities", label: "Liabilities", kind: "money" },
      { key: "net", label: "Net worth", kind: "money" },
      { key: "change", label: "Change", kind: "gain" },
    ],
    sections: [{ rows }],
    headline: [
      { label: "Net worth", value: last?.net ?? 0, kind: "money" },
      { label: "Change over the period", value: last && first ? last.net - first.net : 0, kind: "gain" },
    ],
    chart: {
      title: "Net worth at each month end",
      layout: "columns",
      series: ["Net worth"],
      items: shown.slice(-13).map((l) => ({ label: input.monthLabel(l.month), values: [Math.max(0, l.net)] })),
    },
    notes: [
      "Balances are those on the last day of each month, or today for the current month.",
      ...(unvalued ? ["An asset or loan is counted only from its first recorded value."] : []),
    ],
    empty: rows.length ? undefined : "No balances in this period.",
  };
}

const ACCOUNT_TYPES: Record<string, string> = {
  CASH: "Bank or cash",
  CREDIT_CARD: "Credit card",
  SECURITIES: "Investment",
  CRYPTOCURRENCY: "Crypto",
};

export function buildAccountBalances(accounts: Account[], valuations: AccountValuation[], base: string): ReportData {
  const byAccount = new Map(valuations.map((v) => [v.accountId, v]));
  const known = accounts.flatMap((account) => {
    const v = byAccount.get(account.id);
    return v ? [{ account, v }] : [];
  });
  known.sort((a, b) => b.v.totalValueBase - a.v.totalValueBase || a.account.name.localeCompare(b.account.name));
  const total = (pick: (v: AccountValuation) => number) => sum(known.map((k) => pick(k.v)));
  const oldest = valuations.map((v) => v.valuationDate.slice(0, 10)).sort()[0];
  const missing = accounts.length - known.length;
  return {
    currency: base,
    columns: [
      { key: "name", label: "Account", kind: "text" },
      { key: "type", label: "Type", kind: "text" },
      { key: "currency", label: "Currency", kind: "text" },
      { key: "own", label: "In account currency", kind: "number" },
      { key: "cash", label: "Cash", kind: "money" },
      { key: "investments", label: "Investments", kind: "money" },
      { key: "value", label: "Balance", kind: "money" },
    ],
    sections: [
      {
        rows: known.map(({ account, v }) => ({
          id: account.id,
          link: { to: "account" as const, id: account.id },
          cells: {
            name: account.name,
            type: ACCOUNT_TYPES[account.accountType] ?? account.accountType,
            currency: account.currency,
            own: v.totalValue,
            cash: v.cashBalanceBase,
            investments: v.investmentMarketValueBase,
            value: v.totalValueBase,
          },
        })),
      },
    ],
    total: {
      id: "total",
      cells: {
        name: "Total",
        cash: total((v) => v.cashBalanceBase),
        investments: total((v) => v.investmentMarketValueBase),
        value: total((v) => v.totalValueBase),
      },
    },
    headline: [
      { label: "Total balance", value: total((v) => v.totalValueBase), kind: "money" },
      { label: "Accounts", value: known.length, kind: "number" },
    ],
    chart: topBars("Balance by account", ["Balance"], known.map((k) => ({ label: k.account.name, values: [k.v.totalValueBase] }))),
    notes: [
      ...(oldest ? [`Balances are the latest Wealthfolio has calculated; the oldest is from ${oldest}.`] : []),
      ...(missing ? [`Accounts with no calculated balance yet and left out: ${missing}.`] : []),
    ],
    empty: known.length ? undefined : "No balances to show yet.",
  };
}

export function buildBalanceHistory(
  account: Account,
  history: AccountValuation[],
  range: DateRange,
  monthLabel: (month: string) => string,
  dayLabel: (date: string) => string,
): ReportData {
  const ordered = inOrder(history, valuationDate);
  // A short period is shown day by day, a longer one at each month end.
  const daily = range.end <= addDays(range.start, 62);
  const points = daily
    ? ordered
        .filter((v) => v.valuationDate.slice(0, 10) >= range.start && v.valuationDate.slice(0, 10) <= range.end)
        .map((v) => ({ id: v.valuationDate, label: dayLabel(v.valuationDate.slice(0, 10)), v }))
    : monthEnds(range).flatMap(({ month, date }) => {
        const v = latest(ordered, valuationDate, date);
        return v ? [{ id: month, label: monthLabel(month), v }] : [];
      });
  const rows = points.map((p, i): Row => ({
    id: p.id,
    cells: {
      name: p.label,
      cash: p.v.cashBalance,
      investments: p.v.investmentMarketValue,
      value: p.v.totalValue,
      change: i ? p.v.totalValue - points[i - 1].v.totalValue : null,
    },
  }));
  const first = points[0]?.v.totalValue ?? 0;
  const last = points.at(-1)?.v.totalValue ?? 0;
  return {
    currency: account.currency,
    columns: [
      { key: "name", label: daily ? "Date" : "Month end", kind: "text" },
      { key: "cash", label: "Cash", kind: "money" },
      { key: "investments", label: "Investments", kind: "money" },
      { key: "value", label: "Balance", kind: "money" },
      { key: "change", label: "Change", kind: "gain" },
    ],
    sections: [{ rows }],
    headline: [
      { label: "Latest balance", value: last, kind: "money" },
      { label: "Change over the period", value: last - first, kind: "gain" },
    ],
    chart: daily
      ? undefined
      : {
          title: "Balance at each month end",
          layout: "columns",
          series: ["Balance"],
          items: points.slice(-13).map((p) => ({ label: p.label, values: [Math.max(0, p.v.totalValue)] })),
        },
    notes: [`Amounts are in ${account.currency}, the account’s currency.`],
    empty: rows.length ? undefined : "No balances for this account in this period.",
  };
}

export function buildPriceHistory(
  name: string,
  quotes: Quote[],
  range: DateRange,
  dayLabel: (date: string) => string,
): ReportData {
  const inRange = inOrder(quotes, quoteDate).filter(
    (q) => q.timestamp.slice(0, 10) >= range.start && q.timestamp.slice(0, 10) <= range.end,
  );
  // Longer than a quarter: the last price of each month.
  const monthly = range.end > addDays(range.start, 92);
  const points = monthly
    ? [...new Map(inRange.map((q) => [q.timestamp.slice(0, 7), q])).values()]
    : inRange;
  const rows = points.map((q, i): Row => ({
    id: q.timestamp,
    cells: {
      date: q.timestamp.slice(0, 10),
      close: q.close,
      change: i ? q.close - points[i - 1].close : null,
      changePct: i && points[i - 1].close ? q.close / points[i - 1].close - 1 : null,
    },
  }));
  const first = inRange[0]?.close ?? 0;
  const last = inRange.at(-1)?.close ?? 0;
  return {
    currency: inRange.at(-1)?.currency ?? "",
    columns: [
      { key: "date", label: "Date", kind: "date" },
      { key: "close", label: "Price", kind: "money" },
      { key: "change", label: "Change", kind: "gain" },
      { key: "changePct", label: "Change %", kind: "percent" },
    ],
    sections: [{ rows }],
    headline: [
      { label: "Latest price", value: last, kind: "money" },
      { label: "Highest", value: inRange.length ? Math.max(...inRange.map((q) => q.close)) : 0, kind: "money" },
      { label: "Lowest", value: inRange.length ? Math.min(...inRange.map((q) => q.close)) : 0, kind: "money" },
      { label: "Price change", value: first ? last / first - 1 : null, kind: "percent" },
    ],
    chart: points.length > 1
      ? {
          title: `${name} price`,
          layout: "columns",
          series: ["Price"],
          items: points.slice(-13).map((q) => ({ label: dayLabel(q.timestamp.slice(0, 10)), values: [q.close] })),
        }
      : undefined,
    notes: [monthly ? "Shows the last recorded price of each month." : "Shows each recorded price."],
    empty: rows.length ? undefined : "No prices recorded for this security in this period.",
  };
}
