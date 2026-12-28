import assert from "node:assert/strict";
import { test } from "node:test";
import type { Holding } from "@wealthfolio/addon-sdk";
import { analyse as analyseAt, fundamentalsOf, lastCrossover, maxDrawdown, meets, rsi, SCREENS, trailingReturns, yearReturns } from "./analysis.ts";
import type { Bar } from "./bars.ts";
import { allocation, averages, buildPortfolio, concentration, correlation, growthOf10000, sizeBox, weeklyCloses } from "./portfolio.ts";

const near = (actual: number | null | undefined, expected: number, by = 1e-9) =>
  assert.ok(actual != null && Math.abs(actual - expected) < by, `${actual} is not near ${expected}`);
const day = (i: number, start = "2024-01-01") => new Date(Date.parse(start) + i * 86_400_000).toISOString().slice(0, 10);
const series = (closes: number[], start?: string, volume = 0): Bar[] =>
  closes.map((close, i) => ({ time: day(i, start), open: close, high: close, low: close, close, volume }));
const flat = (n: number, value = 100) => Array<number>(n).fill(value);
const analyse = (bars: Bar[]) => analyseAt(bars, bars[bars.length - 1]?.time ?? "2026-01-01");
const noFacts = fundamentalsOf({});
const screen = (id: string, bars: Bar[], facts = noFacts) => SCREENS.find((s) => s.id === id)!.test(analyse(bars)!, facts);

test("trailing returns are yearly beyond a year and blank without an early price", () => {
  const bars: Bar[] = [...series([100], "2023-03-01"), ...series([150], "2025-03-01"), ...series([200], "2026-03-01")];
  const by = Object.fromEntries(trailingReturns(bars).map((r) => [r.label, r.value]));
  near(by["1 year"], 1 / 3);
  near(by["3 years"], 2 ** (1 / 3) - 1);
  assert.equal(by["1 month"], null);
  assert.equal(by["5 years"], null);
});

test("calendar years run from the last value of the year before", () => {
  const points = [["2024-06-03", 80], ["2024-12-31", 100], ["2025-12-31", 150], ["2026-02-02", 120]].map(([time, value]) => ({ time: String(time), value: Number(value) }));
  const years = yearReturns(points);
  assert.deepEqual(years.map((y) => [y.year, y.partial]), [["2026", true], ["2025", false], ["2024", true]]);
  near(years[0].value, -0.2);
  near(years[1].value, 0.5);
  near(years[2].value, 0.25);
});

test("a year after a gap starts from its own first price", () => {
  const points = [{ time: "2022-12-30", value: 10 }, { time: "2025-01-02", value: 40 }, { time: "2025-12-31", value: 50 }];
  const [year] = yearReturns(points);
  near(year.value, 0.25);
  assert.equal(year.partial, true);
});

test("RSI is 100 for only gains, 0 for only losses, 50 when they match", () => {
  assert.equal(rsi(series(Array.from({ length: 30 }, (_, i) => 100 + i))), 100);
  assert.equal(rsi(series(Array.from({ length: 30 }, (_, i) => 100 - i))), 0);
  near(rsi(series(Array.from({ length: 15 }, (_, i) => 100 + (i % 2)))), 50);
  assert.equal(rsi(series(flat(30))), null);
  assert.equal(rsi(series(flat(10))), null);
});

test("the deepest fall is measured from the peak before it", () => {
  const worst = maxDrawdown(series([100, 120, 90, 130, 117]))!;
  near(worst.depth, -0.25);
  assert.deepEqual([worst.peak, worst.trough], [day(1), day(2)]);
});

test("crossovers are found, dated and go stale", () => {
  const rising = series([...flat(260), ...flat(10, 90), ...flat(10, 200)]);
  const cross = lastCrossover(rising)!;
  assert.equal(cross.kind, "golden");
  assert.equal(screen("golden", rising), true);
  assert.equal(screen("bearish", rising), false);
  assert.equal(screen("golden", series([...flat(260), ...flat(10, 90), ...flat(40, 200)])), false);
  assert.equal(screen("golden", series(flat(100))), null);
});

test("yearly figures need a year of prices", () => {
  assert.equal(analyse(series(flat(200)))!.yearHigh, null);
  assert.equal(screen("new-high", series(flat(200))), null);
  assert.equal(screen("new-high", series(flat(400))), true);
  assert.equal(screen("new-high", series([...flat(399), 94])), false);
  assert.equal(analyse([]), null);
});

test("prices that stopped long ago answer no screen", () => {
  const bars = series(flat(400));
  const high = SCREENS.find((s) => s.id === "new-high")!;
  assert.equal(meets(high, analyseAt(bars, day(420))!, noFacts), true);
  assert.equal(meets(high, analyseAt(bars, day(460))!, noFacts), null);
});

test("volume screens stay unknown for funds and compare with the usual week", () => {
  assert.equal(screen("volume", series(flat(400))), null);
  const bars = series([...flat(399), 101], undefined, 1000).map((b, i) => (i >= 395 ? { ...b, volume: 6000 } : b));
  near(analyse(bars)!.volumeRatio, 6);
  assert.equal(screen("volume", bars), true);
});

test("stored facts ignore missing and impossible figures", () => {
  const facts = fundamentalsOf({ metadata: { profile: { peRatio: -4, marketCap: 5, dividendYield: 0, industry: "" } } });
  assert.deepEqual(facts, { peRatio: null, marketCap: 5, dividendYield: 0, industry: null });
  assert.equal(screen("dividend", series(flat(5)), { ...facts, dividendYield: 0.04 }), true);
  assert.equal(screen("dividend", series(flat(5))), null);
});

const category = (name: string, weight: number) => ({ weight, topLevelCategory: { id: name, name } });
const holding = (id: string, value: number | null, sectors: object[] = [], cost: number | null = 50) =>
  ({
    holdingType: "security", marketValue: { base: value }, costBasis: cost === null ? null : { base: cost },
    instrument: { id, name: id, symbol: id, currency: "INR", classifications: { assetClasses: [], regions: [], sectors, assetType: { name: "Stock" } } },
  }) as unknown as Holding;
const cash = { holdingType: "cash", marketValue: { base: 100 } } as Holding;
const holdings = [holding("a", 200, [category("Banks", 10_000)]), holding("a", 100, [category("Banks", 10_000)]), holding("b", 100, [category("Energy", 5000)], null), holding("c", null), cash];

test("a portfolio adds up accounts, keeps cash apart and names what has no price", () => {
  const p = buildPortfolio(holdings);
  assert.deepEqual(p.positions.map((x) => [x.id, x.value, x.cost, x.weight]), [["a", 300, 100, 0.6], ["b", 100, null, 0.2]]);
  assert.deepEqual([p.cash, p.total, p.unpriced], [100, 500, ["c"]]);
  const c = concentration(p)!;
  near(c.largest, 0.75);
  near(c.effective, 1.6);
  assert.equal(concentration(buildPortfolio([cash])), null);
});

test("sector shares leave out cash and show the unclassified part", () => {
  assert.deepEqual(allocation(holdings, "sectors"), [{ name: "Banks", share: 0.75 }, { name: "Energy", share: 0.125 }, { name: "Not classified", share: 0.125 }]);
  assert.equal(allocation(holdings, "assetClasses").find((s) => s.name === "Cash")?.share, 0.2);
});

test("average P/E is harmonic, and coverage is reported", () => {
  const p = buildPortfolio([holding("a", 100), holding("b", 100), holding("d", 200)]);
  const facts = new Map([
    ["a", { ...noFacts, peRatio: 10, marketCap: 2e12, dividendYield: 0.02 }],
    ["b", { ...noFacts, peRatio: 40, marketCap: 1e11 }],
  ]);
  const a = averages(p, facts);
  near(a.peRatio, 16);
  near(a.peCoverage, 0.5);
  near(a.dividendYield, 0.02);
  const box = sizeBox(p, facts)!;
  assert.deepEqual(box.cells, [[0.5, 0, 0], [0, 0, 0], [0, 0, 0.5]]);
  near(box.coverage, 0.5);
});

test("correlation compares the same weeks and needs half a year", () => {
  const wave = Array.from({ length: 400 }, (_, i) => 100 + 10 * Math.sin(i / 9));
  const today = day(399);
  const a = weeklyCloses(series(wave), today);
  near(correlation(a, weeklyCloses(series(wave.map((v) => v * 3)), today)), 1);
  assert.ok(correlation(a, weeklyCloses(series(wave.map((v) => 200 - v)), today))! < -0.95);
  assert.equal(correlation(a, weeklyCloses(series(wave.slice(0, 60), day(340)), today)), null);
});

test("growth starts at 10,000", () => {
  assert.deepEqual(growthOf10000([{ date: "2025-01-01", value: 0.1 }, { date: "2025-01-02", value: 0.21 }]).map((p) => Math.round(p.value)), [10000, 11000]);
  assert.deepEqual(growthOf10000([]), []);
});
