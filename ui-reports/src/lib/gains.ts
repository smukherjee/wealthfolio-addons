import type { ActivityDetails } from "@wealthfolio/addon-sdk";
import { type RateFn, type ReportData, type Row, sum, toNumber } from "./model.ts";
import { addMonths, type DateRange, daysBetween } from "./periods.ts";

const EPSILON = 1e-6;
/** A transfer's two sides can be booked some days apart. */
const TRANSFER_DAYS = 7;

interface Lot {
  quantity: number;
  /** Cost of the whole lot in `currency`, or null when unknown. */
  cost: number | null;
  currency: string;
  date: string;
  /** The date and cost come from a transfer in, not from a purchase. */
  fromTransfer: boolean;
}

export interface Disposal {
  id: string;
  security: string;
  account: string;
  accountId: string;
  symbol: string;
  sold: string;
  quantity: number;
  proceeds: number;
  proceedsCurrency: string;
  /** Null when nothing bought earlier matches the sale. */
  lot: { date: string; cost: number | null; currency: string; fromTransfer: boolean } | null;
}

const ORDER: Record<string, number> = {
  SPLIT: 0,
  BUY: 1,
  DIVIDEND: 1,
  INTEREST: 1,
  TRANSFER_OUT: 2,
  TRANSFER_IN: 3,
  SELL: 4,
};

const isPosted = (a: ActivityDetails) => !a.status || a.status === "POSTED";

/** Final cash: Wealthfolio stores it after charges. Rebuilt from the price when absent. */
function finalCash(a: ActivityDetails, side: "buy" | "sell"): number | null {
  const amount = toNumber(a.amount);
  if (amount) return Math.abs(amount);
  const quantity = toNumber(a.quantity);
  const price = toNumber(a.unitPrice);
  if (quantity === null || price === null) return null;
  const charges = (toNumber(a.fee) ?? 0) + (toNumber(a.tax) ?? 0);
  return Math.abs(quantity) * price + (side === "buy" ? charges : -charges);
}

/** Takes `quantity` from the oldest lots, splitting the last one. */
function take(lots: Lot[], quantity: number): { taken: Lot[]; short: number } {
  const taken: Lot[] = [];
  let left = quantity;
  while (left > EPSILON && lots.length) {
    const lot = lots[0];
    if (lot.quantity <= left + EPSILON) {
      taken.push(lot);
      left -= lot.quantity;
      lots.shift();
    } else {
      const part = left / lot.quantity;
      taken.push({ ...lot, quantity: left, cost: lot.cost === null ? null : lot.cost * part });
      lot.cost = lot.cost === null ? null : lot.cost * (1 - part);
      lot.quantity -= left;
      left = 0;
    }
  }
  return { taken, short: left > EPSILON ? left : 0 };
}

/** Matches every sale to the oldest shares held in the same account. */
export function matchSales(activities: ActivityDetails[], dateOf: (a: ActivityDetails) => string): Disposal[] {
  const rows = activities
    .filter((a) => isPosted(a) && a.assetId && a.activityType in ORDER)
    .map((a) => ({ a, date: dateOf(a) }))
    .sort(
      (x, y) =>
        x.date.localeCompare(y.date) ||
        ORDER[x.a.activityType] - ORDER[y.a.activityType] ||
        x.a.createdAt.localeCompare(y.a.createdAt),
    );

  const held = new Map<string, Lot[]>();
  const inTransit: { asset: string; quantity: number; date: string; lots: Lot[] }[] = [];
  const disposals: Disposal[] = [];

  for (const { a, date } of rows) {
    const key = `${a.accountId}|${a.assetId}`;
    let lots = held.get(key);
    if (!lots) held.set(key, (lots = []));
    const quantity = Math.abs(toNumber(a.quantity) ?? 0);

    if (a.activityType === "SPLIT") {
      const amount = toNumber(a.amount);
      const ratio = amount && amount > 0 ? amount : quantity;
      if (ratio > 0) for (const lot of lots) lot.quantity *= ratio;
      continue;
    }
    if (quantity <= EPSILON) continue;

    switch (a.activityType) {
      case "BUY":
        lots.push({ quantity, cost: finalCash(a, "buy"), currency: a.currency, date, fromTransfer: false });
        break;
      case "DIVIDEND":
      case "INTEREST": {
        // Only income paid in shares adds to a holding, valued at its price that day.
        const price = toNumber(a.unitPrice);
        const inShares = ["DRIP", "DIVIDEND_IN_KIND", "STAKING_REWARD"].includes(a.subtype ?? "");
        if (inShares && price) {
          lots.push({ quantity, cost: quantity * price, currency: a.currency, date, fromTransfer: false });
        }
        break;
      }
      case "TRANSFER_OUT":
        inTransit.push({ asset: a.assetId, quantity, date, lots: take(lots, quantity).taken });
        break;
      case "TRANSFER_IN": {
        const i = inTransit.findIndex(
          (t) =>
            t.asset === a.assetId &&
            Math.abs(t.quantity - quantity) <= EPSILON &&
            daysBetween(t.date, date) <= TRANSFER_DAYS,
        );
        const moved = i >= 0 ? inTransit.splice(i, 1)[0].lots : [];
        lots.push(...moved);
        const rest = quantity - sum(moved.map((l) => l.quantity));
        if (rest > EPSILON) {
          const cash = finalCash(a, "buy");
          lots.push({
            quantity: rest,
            cost: cash === null ? null : (cash * rest) / quantity,
            currency: a.currency,
            date,
            fromTransfer: true,
          });
        }
        lots.sort((x, y) => x.date.localeCompare(y.date));
        break;
      }
      case "SELL": {
        const cash = finalCash(a, "sell") ?? 0;
        const { taken, short } = take(lots, quantity);
        const base = {
          security: a.assetName || a.assetSymbol,
          account: a.accountName,
          accountId: a.accountId,
          symbol: a.assetSymbol,
          sold: date,
          proceedsCurrency: a.currency,
        };
        taken.forEach((lot, i) =>
          disposals.push({
            ...base,
            id: `${a.id}-${i}`,
            quantity: lot.quantity,
            proceeds: (cash * lot.quantity) / quantity,
            lot: { date: lot.date, cost: lot.cost, currency: lot.currency, fromTransfer: lot.fromTransfer },
          }),
        );
        if (short) {
          disposals.push({ ...base, id: `${a.id}-short`, quantity: short, proceeds: (cash * short) / quantity, lot: null });
        }
      }
    }
  }
  return disposals;
}

/** Currency and date pairs the report needs rates for. */
export function gainRateRequests(disposals: Disposal[]): { currency: string; date: string }[] {
  return disposals.flatMap((d) => [
    { currency: d.proceedsCurrency, date: d.sold },
    ...(d.lot ? [{ currency: d.lot.currency, date: d.lot.date }] : []),
  ]);
}

export function buildCapitalGains(
  disposals: Disposal[],
  range: DateRange,
  base: string,
  rate: RateFn,
  longTermMonths: number,
  appRealized: number | null,
): ReportData {
  const groups: Record<"short" | "long" | "unknown", Row[]> = { short: [], long: [], unknown: [] };
  let unconverted = 0;
  let transferred = 0;

  const inRange = disposals
    .filter((d) => d.sold >= range.start && d.sold <= range.end)
    .sort((a, b) => a.sold.localeCompare(b.sold) || a.security.localeCompare(b.security));

  for (const d of inRange) {
    const saleRate = rate(d.proceedsCurrency, d.sold);
    const costRate = d.lot ? rate(d.lot.currency, d.lot.date) : 1;
    if (saleRate === null || costRate === null) {
      unconverted += 1;
      continue;
    }
    const proceeds = d.proceeds * saleRate;
    const cost = d.lot?.cost == null ? null : d.lot.cost * costRate;
    const term =
      !d.lot || cost === null ? "unknown" : d.sold > addMonths(d.lot.date, longTermMonths) ? "long" : "short";
    if (d.lot?.fromTransfer) transferred += 1;
    groups[term].push({
      id: d.id,
      link: { to: "activity", account: d.accountId, date: d.sold, type: "SELL", search: d.symbol },
      cells: {
        security: d.security,
        account: d.account,
        quantity: d.quantity,
        bought: d.lot?.date ?? null,
        sold: d.sold,
        days: d.lot ? daysBetween(d.lot.date, d.sold) : null,
        proceeds,
        cost,
        gain: cost === null ? null : proceeds - cost,
      },
    });
  }

  const totalRow = (id: string, label: string, rows: Row[], known = true): Row => ({
    id,
    cells: {
      security: label,
      proceeds: sum(rows.map((r) => Number(r.cells.proceeds))),
      cost: known ? sum(rows.map((r) => Number(r.cells.cost))) : null,
      gain: known ? sum(rows.map((r) => Number(r.cells.gain))) : null,
    },
  });
  const short = totalRow("short-total", "Total short-term", groups.short);
  const long = totalRow("long-total", "Total long-term", groups.long);
  const known = [...groups.short, ...groups.long];

  return {
    currency: base,
    columns: [
      { key: "security", label: "Security", kind: "text" },
      { key: "account", label: "Account", kind: "text" },
      { key: "quantity", label: "Quantity", kind: "number" },
      { key: "bought", label: "Bought", kind: "date" },
      { key: "sold", label: "Sold", kind: "date" },
      { key: "days", label: "Days held", kind: "number" },
      { key: "proceeds", label: "Proceeds", kind: "money" },
      { key: "cost", label: "Cost", kind: "money" },
      { key: "gain", label: "Gain", kind: "gain" },
    ],
    sections: [
      { title: `Short-term (held ${longTermMonths} months or less)`, rows: groups.short, total: short },
      { title: `Long-term (held more than ${longTermMonths} months)`, rows: groups.long, total: long },
      {
        title: "Purchase not found",
        rows: groups.unknown,
        total: totalRow("unknown-total", "Total without a cost", groups.unknown, false),
      },
    ].filter((s) => s.rows.length > 0),
    total: known.length ? totalRow("total", "Total with a known cost", known) : undefined,
    headline: [
      { label: "Short-term gain", value: Number(short.cells.gain), kind: "gain" },
      { label: "Long-term gain", value: Number(long.cells.gain), kind: "gain" },
      { label: "Wealthfolio’s realized gain", value: appRealized, kind: "gain" },
    ],
    notes: [
      "Sales are matched to the oldest shares in the same account (first in, first out). Proceeds and cost are after fees and transaction taxes, and convert at the rate on each date.",
      "Wealthfolio’s own figure is shown as a check. It can differ if an account uses another cost method, or if a purchase is missing.",
      "This is a list of gains, not a tax calculation: no exemptions, indexation or special rules are applied.",
      ...(groups.unknown.length
        ? ["Sales under “Purchase not found” are left out of the gains. Add the missing purchases to include them."]
        : []),
      ...(transferred
        ? [`${transferred} ${transferred === 1 ? "line uses" : "lines use"} a transfer’s date and value, because the original purchase was not found.`]
        : []),
      ...(unconverted ? [`${unconverted} ${unconverted === 1 ? "line is" : "lines are"} left out because no exchange rate was available.`] : []),
    ],
    empty: inRange.length ? undefined : "No sales in this period.",
  };
}
