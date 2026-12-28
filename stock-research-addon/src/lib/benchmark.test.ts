import assert from "node:assert/strict";
import { test } from "node:test";
import { against, monthEnds, rolling } from "./benchmark.ts";

const near = (a: number | null | undefined, b: number, by = 1e-6) => assert.ok(a != null && Math.abs(a - b) < by, `${a} is not near ${b}`);
const months = (n: number) => Array.from({ length: n }, (_, i) => new Date(Date.UTC(2020, i + 1, 0)).toISOString().slice(0, 10));
const curve = (moves: number[]) => {
  let value = 100;
  return months(moves.length + 1).map((time, i) => ({ time, value: i ? (value *= 1 + moves[i - 1]) : value }));
};
const index = Array.from({ length: 40 }, (_, i) => (i % 3 === 0 ? -0.03 : 0.02 + (i % 5) / 500));

test("moving twice as far as the index is a beta of two with no alpha", () => {
  const result = against(monthEnds(curve(index.map((r) => 2 * r)), curve(index)), 0)!;
  assert.equal(result.months, 39);
  near(result.beta, 2);
  near(result.alpha, 0);
  near(result.up, 2, 0.01);
  near(result.down, 2, 0.01);
});

test("a steady lead shows as alpha, and the risk-free rate counts", () => {
  const ends = monthEnds(curve(index.map((r) => r + 0.01)), curve(index));
  const result = against(ends, 0.06)!;
  near(result.beta, 1);
  near(result.alpha, 0.12);
  near(result.trackingError, 0);
  assert.equal(result.ahead, 1);
  assert.equal(against(ends, 0, 36)!.months, 36);
  assert.equal(against(ends, 0, 60), null);
  assert.equal(against(ends.slice(0, 10), 0), null);
});

test("month ends leave out the running month and a stale index", () => {
  const own = [{ time: "2024-01-31", value: 1 }, { time: "2024-02-29", value: 2 }, { time: "2024-03-10", value: 3 }];
  assert.deepEqual(monthEnds(own, [{ time: "2024-01-30", value: 5 }]), [{ month: "2024-01", own: 1, index: 5 }]);
});

test("rolling returns are yearly and count the periods ahead", () => {
  const ends = monthEnds(curve(Array(37).fill(0.01)), curve(Array(37).fill(0.005)));
  const three = rolling(ends, 3)!;
  assert.equal(three.own.length, 1);
  near(three.average, 1.01 ** 12 - 1);
  near(three.indexAverage, 1.005 ** 12 - 1);
  assert.equal(three.ahead, 1);
  assert.equal(rolling(ends, 5), null);
});
