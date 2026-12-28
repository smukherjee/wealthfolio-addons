import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { ActivityDetails, Quote } from "@wealthfolio/addon-sdk";
import { hasCandles, movingAverage, rangeStart, toBars } from "./bars.ts";
import { localDate, monthsBefore } from "./dates.ts";
import { CHART_LIBRARY_URL, researchLinks } from "./research-links.ts";
import { placeTrades, tradesOf } from "./trades.ts";

const quote = (day: string, close: number, rest: Partial<Quote> = {}) =>
  ({ timestamp: `${day}T03:45:00Z`, open: close, high: close, low: close, close, volume: 0, ...rest }) as Quote;
const activity = (id: string, date: string, activityType: string, rest = {}) =>
  ({ id, date, activityType, assetId: "a", quantity: "10", unitPrice: "5", currency: "INR", accountName: "Broker", status: "POSTED", ...rest }) as ActivityDetails;

test("bars are sorted, one a day, and never have a range that misses the close", () => {
  const bars = toBars([
    quote("2026-01-06", 12, { open: 10, high: 11, low: 9, volume: 500 }),
    quote("2026-01-05", 10, { high: 11, low: 9 }),
    quote("2026-01-05", 10),
    quote("2026-01-07", 0),
  ]);
  assert.deepEqual(bars.map((b) => [b.time, b.high, b.low]), [["2026-01-05", 11, 9], ["2026-01-06", 12, 9]]);
  assert.equal(bars[1].volume, 500);
});

test("missing open, high and low fall back to the close", () => {
  const [bar] = toBars([quote("2026-01-05", 7, { open: null, high: null, low: null } as unknown as Partial<Quote>)]);
  assert.deepEqual([bar.open, bar.high, bar.low], [7, 7, 7]);
});

test("close-only prices are not drawn as candles", () => {
  assert.equal(hasCandles(toBars([quote("2026-01-05", 7), quote("2026-01-06", 8)])), false);
  assert.equal(hasCandles(toBars([quote("2026-01-05", 7, { high: 8 }), quote("2026-01-06", 8)])), true);
  assert.equal(hasCandles([]), false);
});

test("moving average starts once it has enough days", () => {
  const bars = toBars([quote("2026-01-05", 1), quote("2026-01-06", 2), quote("2026-01-07", 6)]);
  assert.deepEqual(movingAverage(bars, 2), [{ time: "2026-01-06", value: 1.5 }, { time: "2026-01-07", value: 4 }]);
  assert.deepEqual(movingAverage(bars, 5), []);
});

test("ranges count back from the last price", () => {
  const bars = toBars(["2025-01-01", "2025-11-30", "2026-02-28"].map((d) => quote(d, 5)));
  assert.equal(rangeStart(bars, "3M"), 1);
  assert.equal(rangeStart(bars, "All"), 0);
  assert.equal(monthsBefore("2026-05-31", 3), "2026-02-28");
  assert.equal(monthsBefore("2026-01-15", 3), "2025-10-15");
});

test("trades use the local day and skip drafts, other types and other securities", () => {
  const trades = tradesOf("a", [
    activity("1", "2026-01-04T18:30:00+00:00", "BUY"),
    activity("2", "2026-01-06T00:00:00+00:00", "SELL", { quantity: "-4" }),
    activity("3", "2026-01-06T00:00:00+00:00", "DIVIDEND"),
    activity("4", "2026-01-06T00:00:00+00:00", "BUY", { status: "DRAFT" }),
    activity("5", "2026-01-06T00:00:00+00:00", "BUY", { assetId: "b" }),
  ], "Asia/Kolkata");
  assert.deepEqual(trades.map((t) => [t.id, t.date, t.quantity]), [["2", "2026-01-06", 4], ["1", "2026-01-05", 10]]);
  assert.equal(localDate("2026-01-04T18:30:00Z", "UTC"), "2026-01-04");
});

test("trades group by day and side, move back over a weekend, and count those without a price", () => {
  const bars = toBars([quote("2026-01-09", 5), quote("2026-01-12", 6)]);
  const trades = tradesOf("a", [
    activity("early", "2025-06-01", "BUY"),
    activity("friday", "2026-01-09", "BUY"),
    activity("saturday", "2026-01-10", "BUY"),
    activity("monday", "2026-01-12", "SELL"),
    activity("late", "2026-03-01", "SELL"),
  ], "UTC");
  const { marks, unplaced } = placeTrades(trades, bars);
  assert.equal(unplaced, 2);
  assert.deepEqual(marks.map((m) => [m.time, m.side, m.trades.length]), [["2026-01-09", "BUY", 2], ["2026-01-12", "SELL", 1]]);
});

const asset = (instrumentSymbol: string, instrumentExchangeMic: string, instrumentType = "EQUITY") =>
  ({ instrumentSymbol, instrumentExchangeMic, instrumentType });

test("links encode symbols the way each site expects", () => {
  assert.deepEqual(researchLinks(asset("M&M", "XNSE")).map((l) => l.url), [
    "https://www.screener.in/company/M%26M/",
    "https://www.tradingview.com/chart/?symbol=NSE%3AM_M",
    "https://zerodha.com/markets/stocks/NSE/M%26M/",
  ]);
  assert.deepEqual(researchLinks(asset("AAPL", "XNAS")).map((l) => l.site), ["TradingView"]);
  assert.deepEqual(researchLinks(asset("SGBJUN28", "XNSE")).map((l) => l.site), ["TradingView"]);
  assert.deepEqual(researchLinks(asset("0P0000XW77", "XBOM")), []);
  assert.deepEqual(researchLinks(asset("BTC", "", "CRYPTO")), []);
});

test("every link's host is one the manifest asks for", () => {
  const manifest = JSON.parse(readFileSync(new URL("../../manifest.json", import.meta.url), "utf8"));
  const urls = [CHART_LIBRARY_URL, ...researchLinks(asset("TCS", "XNSE")).map((l) => l.url)];
  assert.deepEqual([...new Set(urls.map((u) => new URL(u).host))].sort(), [...manifest.network.allowedHosts].sort());
});
