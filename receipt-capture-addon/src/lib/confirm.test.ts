import assert from "node:assert/strict";
import { test } from "node:test";
import { confirmAmounts } from "./confirm.ts";

const readings = (table: Record<number, Array<[string, number]>>) => {
  const widths: number[] = [];
  return { widths, read: async (width: number) => (widths.push(width), new Map(table[width])) };
};
const same = (reading: Map<string, number>) => reading;

test("two readings that agree are enough", async () => {
  const { widths, read } = readings({ 800: [["a", 904.94]], 1000: [["a", 904.94]] });
  const { amounts } = await confirmAmounts([800, 1000, 1400], read, same);
  assert.deepEqual(amounts.get("a"), { value: 904.94, sure: true });
  assert.deepEqual(widths, [800, 1000]);
});

test("a third reading settles a disagreement, or leaves the amount in doubt", async () => {
  const { read } = readings({
    800: [["a", 304.94], ["b", 82.09]],
    1000: [["a", 904.94]],
    1400: [["a", 904.94], ["b", 887.09]],
  });
  const { amounts } = await confirmAmounts([800, 1000, 1400], read, same);
  assert.deepEqual(amounts.get("a"), { value: 904.94, sure: true });
  assert.deepEqual(amounts.get("b"), { value: 82.09, sure: false });
});

test("an amount the first reading missed is still looked for", async () => {
  const table: Record<number, Array<[string, number | undefined]>> = {
    800: [["a", undefined]],
    1000: [["a", 845.19]],
    1400: [["a", 845.19]],
  };
  const { amounts } = await confirmAmounts([800, 1000, 1400], async (width) => new Map(table[width]), (r) => r);
  assert.deepEqual(amounts.get("a"), { value: 845.19, sure: true });
});
