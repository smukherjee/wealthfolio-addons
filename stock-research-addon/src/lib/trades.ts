// Places your buys and sells on the chart's days.
import type { ActivityDetails } from "@wealthfolio/addon-sdk";
import type { Bar } from "./bars.ts";
import { daysBetween, localDate } from "./dates.ts";

export interface Trade {
  id: string;
  date: string;
  side: "BUY" | "SELL";
  quantity: number;
  price: number | null;
  currency: string;
  account: string;
}

const numberOrNull = (value: string | null) => (value === null || value === "" || !Number.isFinite(+value) ? null : +value);

/** Posted buys and sells of one security, newest first. */
export function tradesOf(assetId: string, activities: ActivityDetails[], timeZone: string): Trade[] {
  return activities
    .filter(
      (a) =>
        a.assetId === assetId &&
        (a.activityType === "BUY" || a.activityType === "SELL") &&
        (!a.status || a.status === "POSTED"),
    )
    .map((a) => ({
      id: a.id,
      date: localDate(String(a.date), timeZone),
      side: a.activityType as Trade["side"],
      quantity: Math.abs(numberOrNull(a.quantity) ?? 0),
      price: numberOrNull(a.unitPrice),
      currency: a.currency,
      account: a.accountName,
    }))
    .sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1));
}

export interface TradeMark {
  time: string;
  side: Trade["side"];
  trades: Trade[];
}

/** A trade on a day without a price goes to the last price before it, up to this many days back. */
const MAX_GAP_DAYS = 7;

/** One mark per day and side, oldest first, and the number of trades with no price near them. */
export function placeTrades(trades: Trade[], bars: Bar[]): { marks: TradeMark[]; unplaced: number } {
  const marks = new Map<string, TradeMark>();
  let unplaced = 0;
  for (const trade of trades) {
    let low = 0;
    let high = bars.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (bars[middle].time <= trade.date) low = middle + 1;
      else high = middle;
    }
    const time = bars[low - 1]?.time;
    if (!time || daysBetween(time, trade.date) > MAX_GAP_DAYS) {
      unplaced += 1;
      continue;
    }
    const key = `${time} ${trade.side}`;
    const mark = marks.get(key);
    if (mark) mark.trades.push(trade);
    else marks.set(key, { time, side: trade.side, trades: [trade] });
  }
  return { marks: [...marks.values()].sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0)), unplaced };
}
