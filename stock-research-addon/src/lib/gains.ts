// Realized gains by Indian financial year. A guide for a tax return, not a tax calculation.
import type { ActivityDetails } from "@wealthfolio/addon-sdk";
import { localDate, monthsBefore } from "./dates.ts";
import { isReceived } from "./returns.ts";

export type Treatment = "equity" | "other";

export interface Sale {
  id: string;
  assetId: string;
  name: string;
  /** The financial year's first calendar year: 2024 for April 2024 to March 2025. */
  year: number;
  sold: string;
  /** Null when no purchase matches. */
  bought: string | null;
  quantity: number;
  proceeds: number;
  /** Null when the purchase or its price is not recorded. */
  cost: number | null;
  treatment: Treatment;
  long: boolean | null;
  /** Bought by transfer in, such as an inheritance: tax goes by the first owner's date and cost. */
  received: boolean;
}

export interface GainYear {
  year: number;
  equityShort: number;
  equityLong: number;
  otherShort: number;
  otherLong: number;
  total: number;
  /** Sales whose cost is not recorded, left out of the figures. */
  unknown: number;
  sales: Sale[];
}

const FUND = /\b(fund|etf|mf|idcw|growth|gr|bees|direct|dir|regular|reg)\b/i;
const NOT_EQUITY =
  /\b(debt|bond|gilt|g-?sec|liquid|overnight|money market|treasury|floater|floating|income|credit risk|corporate|banking (&|and) psu|conservative|monthly|fixed (term|maturity)|fmp|ultra short|low duration|short (term|duration)|medium (term|duration)|long duration|dynamic term|1d rate|gold|silver|fund of funds?|fof|overseas|global|international|nasdaq|s&p|us equity)\b/i;

/** Equity shares and equity funds against everything else, by the name: Wealthfolio stores no tax class. */
export function treatmentOf(name: string): Treatment {
  if (/\b(sgb|sovereign gold|gold bond)/i.test(name)) return "other";
  return FUND.test(name) && NOT_EQUITY.test(name) ? "other" : "equity";
}

/** Whether a gain is long term under the rule in force on the day of sale. */
export function isLong(bought: string, sold: string, treatment: Treatment): boolean {
  // Debt funds bought since then are short term however long they are held.
  if (treatment === "other" && bought >= "2023-04-01") return false;
  const months = treatment === "equity" || sold < "2014-07-11" ? 12 : sold < "2024-07-23" ? 36 : 24;
  return bought < monthsBefore(sold, months);
}

export const financialYear = (date: string) => +date.slice(0, 4) - (date.slice(5, 7) < "04" ? 1 : 0);

interface Lot {
  date: string;
  quantity: number;
  /** For each unit, charges included. */
  cost: number | null;
  received: boolean;
}

const number = (value: string | null | undefined) => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
};
// On one day a split comes first, and what was bought can be sold.
const ORDER: Record<string, number> = { SPLIT: 0, BUY: 1, TRANSFER_IN: 1, SELL: 2, TRANSFER_OUT: 2 };

/** Every sale matched to the oldest units still held in the same account. */
export function realizedSales(activities: ActivityDetails[], timeZone: string, base: string): { sales: Sale[]; otherCurrency: number } {
  const lots = new Map<string, Lot[]>();
  const sales: Sale[] = [];
  let otherCurrency = 0;
  const dated = activities
    .filter((a) => a.assetId && a.activityType in ORDER && (!a.status || a.status === "POSTED"))
    .map((a) => ({ a, date: localDate(String(a.date), timeZone) }))
    .sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : ORDER[x.a.activityType] - ORDER[y.a.activityType]));
  for (const { a, date } of dated) {
    const key = `${a.accountId} ${a.assetId}`;
    let held = lots.get(key);
    if (!held) lots.set(key, (held = []));
    const quantity = Math.abs(number(a.quantity));
    if (a.activityType === "SPLIT") {
      const ratio = number(a.amount);
      if (ratio > 0) for (const lot of held) Object.assign(lot, { quantity: lot.quantity * ratio, cost: lot.cost === null ? null : lot.cost / ratio });
      continue;
    }
    if (!(quantity > 0)) continue;
    const price = number(a.unitPrice);
    if (a.activityType === "BUY" || a.activityType === "TRANSFER_IN") {
      const received = a.activityType === "TRANSFER_IN";
      // Units entered at no price are a bonus or a split-off whose cost is not recorded.
      const known = price > 0 && a.currency === base && (!received || isReceived(a));
      held.push({ date, quantity, cost: known ? price + number(a.fee) / quantity : null, received });
      continue;
    }
    const selling = a.activityType === "SELL";
    const foreign = selling && a.currency !== base;
    if (foreign) otherCurrency += 1;
    const each = price - number(a.fee) / quantity;
    const name = a.assetName || a.assetSymbol;
    const treatment = treatmentOf(name);
    const record = (units: number, lot: Lot | null) => {
      if (!selling || foreign) return;
      sales.push({
        id: `${a.id}-${sales.length}`,
        assetId: a.assetId,
        name,
        year: financialYear(date),
        sold: date,
        bought: lot?.date ?? null,
        quantity: units,
        proceeds: units * each,
        cost: lot === null || lot.cost === null ? null : units * lot.cost,
        treatment,
        long: lot ? isLong(lot.date, date, treatment) : null,
        received: lot?.received ?? false,
      });
    };
    // A fund's rounding can leave a sliver, which is neither a sale nor a holding.
    const sliver = quantity * 1e-4;
    let left = quantity;
    while (left > sliver && held.length) {
      const lot = held[0];
      const units = Math.min(left, lot.quantity);
      if (units > sliver) record(units, lot);
      left -= units;
      lot.quantity -= units;
      if (lot.quantity <= 1e-6) held.shift();
    }
    if (left > sliver) record(left, null);
  }
  return { sales, otherCurrency };
}

/** Sales added up by financial year, newest first. */
export function gainYears(sales: Sale[]): GainYear[] {
  const years = new Map<number, GainYear>();
  for (const sale of sales) {
    let y = years.get(sale.year);
    if (!y) years.set(sale.year, (y = { year: sale.year, equityShort: 0, equityLong: 0, otherShort: 0, otherLong: 0, total: 0, unknown: 0, sales: [] }));
    y.sales.push(sale);
    if (sale.cost === null || sale.long === null) {
      y.unknown += 1;
      continue;
    }
    const gain = sale.proceeds - sale.cost;
    y[`${sale.treatment}${sale.long ? "Long" : "Short"}`] += gain;
    y.total += gain;
  }
  for (const y of years.values()) y.sales.reverse();
  return [...years.values()].sort((a, b) => b.year - a.year);
}

export const yearLabel = (year: number) => `${year}–${String((year + 1) % 100).padStart(2, "0")}`;
