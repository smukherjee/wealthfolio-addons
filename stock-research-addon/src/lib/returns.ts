// Yearly return on dated money in and out (XIRR), top contributors, and income received.
import type { ActivityDetails } from "@wealthfolio/addon-sdk";
import { daysBetween, localDate, monthsBefore } from "./dates.ts";
import type { Position } from "./portfolio.ts";

export interface Flow {
  date: string;
  /** Below zero is money put in, above zero money got back. */
  amount: number;
}

/** The yearly rate that makes the flows balance, or null when none does or they span under a year. */
export function xirr(flows: Flow[]): number | null {
  if (!flows.some((f) => f.amount < 0) || !flows.some((f) => f.amount > 0)) return null;
  const start = flows.reduce((least, f) => (f.date < least ? f.date : least), flows[0].date);
  const dated = flows.map((f) => ({ years: daysBetween(start, f.date) / 365, amount: f.amount }));
  // A few weeks' gain stretched over a year says nothing.
  if (Math.max(...dated.map((f) => f.years)) < 1) return null;
  const worth = (rate: number) => dated.reduce((sum, f) => sum + f.amount / (1 + rate) ** f.years, 0);
  let low = -0.9999;
  let high = 100;
  const sign = Math.sign(worth(low));
  if (sign === 0 || sign === Math.sign(worth(high))) return null;
  for (let i = 0; i < 200 && high - low > 1e-10; i += 1) {
    const middle = (low + high) / 2;
    if (Math.sign(worth(middle)) === sign) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

export interface Ledger {
  flows: Flow[];
  /** What the trades leave you holding. */
  quantity: number;
  bought: number;
  /** False when something other than cash trades in the base currency moved it. */
  complete: boolean;
}

const amount = (value: string | null | undefined) => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
};

const isIncome = (a: ActivityDetails) => a.activityType === "DIVIDEND" || a.activityType === "INTEREST";

/**
 * Everything in the investment accounts, and income a security paid into any other account, such as a bank.
 * With only some of them `chosen`, that income counts for the securities they trade or hold.
 */
export function investmentActivities(
  activities: ActivityDetails[],
  investing: Set<string>,
  chosen: Set<string> = investing,
  held: Iterable<string> = [],
): ActivityDetails[] {
  const own = new Set(held);
  for (const a of activities) if (a.assetId && chosen.has(a.accountId)) own.add(a.assetId);
  const every = chosen.size === investing.size;
  return activities.filter(
    (a) => chosen.has(a.accountId) || (!investing.has(a.accountId) && Boolean(a.assetId) && isIncome(a) && (every || own.has(a.assetId))),
  );
}

/** Shares that came from outside at a recorded value, such as an inheritance, not from another account here. */
export function isReceived(a: ActivityDetails): boolean {
  if (a.activityType !== "TRANSFER_IN" || !(amount(a.unitPrice) > 0)) return false;
  const flow = a.metadata?.flow as { is_external?: unknown } | undefined;
  return flow?.is_external === true;
}

/** Each security's money in and out from its posted trades, dividends and splits. */
export function buildLedgers(activities: ActivityDetails[], timeZone: string, base: string): Map<string, Ledger> {
  const ledgers = new Map<string, Ledger>();
  const dated = activities
    .filter((a) => a.assetId && (!a.status || a.status === "POSTED"))
    .map((a) => ({ a, date: localDate(String(a.date), timeZone) }))
    .sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));
  for (const { a, date } of dated) {
    let ledger = ledgers.get(a.assetId);
    if (!ledger) ledgers.set(a.assetId, (ledger = { flows: [], quantity: 0, bought: 0, complete: true }));
    const quantity = Math.abs(amount(a.quantity));
    const gross = quantity * amount(a.unitPrice);
    const charges = amount(a.fee) + amount(a.tax);
    if (a.currency !== base) ledger.complete = false;
    if (a.activityType === "BUY" || isReceived(a)) {
      ledger.quantity += quantity;
      ledger.bought += quantity;
      ledger.flows.push({ date, amount: -(gross + charges) });
    } else if (a.activityType === "SELL") {
      ledger.quantity -= quantity;
      ledger.flows.push({ date, amount: gross - charges });
    } else if (isIncome(a)) {
      // The stored amount is the cash received, tax and fees already taken off.
      ledger.flows.push({ date, amount: amount(a.amount) });
    } else if (a.activityType === "SPLIT" && amount(a.amount) > 0) {
      ledger.quantity *= amount(a.amount);
      ledger.bought *= amount(a.amount);
    } else {
      ledger.complete = false;
    }
  }
  return ledgers;
}

/** Whether the trades account for the holding, give or take a fund's rounding. */
export const explains = (ledger: Ledger, held: number) =>
  ledger.complete && ledger.bought > 0 && Math.abs(ledger.quantity - held) <= ledger.bought * 0.001;

export function positionXirr(ledger: Ledger | undefined, position: Position, today: string): number | null {
  if (!ledger || !explains(ledger, position.quantity)) return null;
  return xirr([...ledger.flows, { date: today, amount: position.value }]);
}

export interface PortfolioXirr {
  rate: number | null;
  /** Share of invested value whose trades account for it. */
  coverage: number;
  /** Securities sold in full that count. */
  sold: number;
}

/** One rate over every security whose trades add up; `withSold` adds those no longer held. */
export function portfolioXirr(
  ledgers: Map<string, Ledger>,
  positions: Position[],
  today: string,
  withSold: boolean,
  unpriced: Set<string> = new Set(),
): PortfolioXirr {
  const flows: Flow[] = [];
  let covered = 0;
  let sold = 0;
  const held = new Set(positions.map((p) => p.id));
  for (const p of positions) {
    const ledger = ledgers.get(p.id);
    if (!ledger || !explains(ledger, p.quantity)) continue;
    flows.push(...ledger.flows);
    covered += p.value;
  }
  if (withSold) {
    for (const [id, ledger] of ledgers) {
      if (held.has(id) || unpriced.has(id) || !explains(ledger, 0)) continue;
      flows.push(...ledger.flows);
      sold += 1;
    }
  }
  const total = positions.reduce((sum, p) => sum + p.value, 0);
  if (covered > 0) flows.push({ date: today, amount: covered });
  return { rate: xirr(flows), coverage: total > 0 ? covered / total : 0, sold };
}

export interface Contributor {
  position: Position;
  gain: number;
  /** Gain over cost. */
  rate: number | null;
}

/** The holdings that added and lost the most money since they were bought. */
export function contributors(positions: Position[], count = 5): { up: Contributor[]; down: Contributor[] } {
  const all = positions
    .flatMap((position) => {
      if (position.cost === null) return [];
      const gain = position.value - position.cost;
      return [{ position, gain, rate: position.cost > 0 ? gain / position.cost : null }];
    })
    .sort((a, b) => b.gain - a.gain);
  return {
    up: all.filter((c) => c.gain > 0).slice(0, count),
    down: all.filter((c) => c.gain < 0).reverse().slice(0, count),
  };
}

export interface Payment {
  id: string;
  date: string;
  kind: "Dividend" | "Interest";
  name: string;
  amount: number;
}

export interface Income {
  /** The last year's payments, newest first. */
  payments: Payment[];
  quarters: { label: string; dividend: number; interest: number }[];
  total: number;
  /** The last payment ever recorded. */
  latest: string | null;
  /** Payments in another currency, which the total leaves out. */
  otherCurrency: number;
}

const quarterOf = (date: string) => ({ year: date.slice(0, 4), quarter: Math.ceil(+date.slice(5, 7) / 3) });
const QUARTERS = ["Jan – Mar", "Apr – Jun", "Jul – Sep", "Oct – Dec"];

/** Dividends and interest recorded in the last year, by calendar quarter. */
export function buildIncome(activities: ActivityDetails[], timeZone: string, base: string, today: string): Income {
  const from = monthsBefore(today, 12);
  const payments: Payment[] = [];
  let latest: string | null = null;
  let otherCurrency = 0;
  for (const a of activities) {
    if (!isIncome(a) || (a.status && a.status !== "POSTED")) continue;
    const date = localDate(String(a.date), timeZone);
    if (date > today) continue;
    if (!latest || date > latest) latest = date;
    if (date <= from) continue;
    if (a.currency !== base) {
      otherCurrency += 1;
      continue;
    }
    payments.push({
      id: a.id,
      date,
      kind: a.activityType === "DIVIDEND" ? "Dividend" : "Interest",
      name: a.assetName || a.assetSymbol || a.accountName,
      amount: amount(a.amount),
    });
  }
  payments.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  // Every quarter the year touches, so an empty one shows as empty.
  const quarters = new Map<string, Income["quarters"][number]>();
  let { year, quarter } = quarterOf(from);
  const end = quarterOf(today);
  while (+year < +end.year || (year === end.year && quarter <= end.quarter)) {
    quarters.set(`${year}-${quarter}`, { label: `${QUARTERS[quarter - 1]} ${year}`, dividend: 0, interest: 0 });
    if (quarter === 4) year = String(+year + 1);
    quarter = (quarter % 4) + 1;
  }
  for (const p of payments) {
    const q = quarterOf(p.date);
    quarters.get(`${q.year}-${q.quarter}`)![p.kind === "Dividend" ? "dividend" : "interest"] += p.amount;
  }
  return { payments, quarters: [...quarters.values()], total: payments.reduce((sum, p) => sum + p.amount, 0), latest, otherCurrency };
}
