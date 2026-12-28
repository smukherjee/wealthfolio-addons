// The English model has no ₹ and reads it as a digit (₹460 becomes 3460). So the
// first shape of an amount is compared with drawings of ₹ and of the digits.
import type { Box } from "./parse.ts";

export interface Grey {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

const COLUMNS = 16;
const ROWS = 24;

export interface Shape {
  cells: number[];
  /** Width over height. */
  aspect: number;
}

const inked = (image: Grey, x: number, y: number) => image.data[(y * image.width + x) * 4] < 128;

/** The leftmost run of inked columns in the box, trimmed to its ink. */
export function firstGlyph(image: Grey, box: Box): Box | undefined {
  const top = Math.max(0, box.top);
  const bottom = Math.min(image.height, box.bottom);
  const inColumn = (x: number) => {
    for (let y = top; y < bottom; y += 1) if (inked(image, x, y)) return true;
    return false;
  };
  let left = Math.max(0, box.left);
  const end = Math.min(image.width, box.right);
  while (left < end && !inColumn(left)) left += 1;
  let right = left;
  while (right < end && inColumn(right)) right += 1;
  if (right - left < 2) return undefined;
  const inRow = (y: number) => {
    for (let x = left; x < right; x += 1) if (inked(image, x, y)) return true;
    return false;
  };
  let first = top;
  while (first < bottom && !inRow(first)) first += 1;
  let last = bottom;
  while (last > first && !inRow(last - 1)) last -= 1;
  return { left, right, top: first, bottom: last };
}

export function shapeOf(image: Grey, box: Box): Shape {
  const width = box.right - box.left;
  const height = box.bottom - box.top;
  const cells = new Array<number>(COLUMNS * ROWS).fill(0);
  const counts = new Array<number>(COLUMNS * ROWS).fill(0);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const cell = Math.floor((y * ROWS) / height) * COLUMNS + Math.floor((x * COLUMNS) / width);
      counts[cell] += 1;
      if (inked(image, box.left + x, box.top + y)) cells[cell] += 1;
    }
  }
  return { cells: cells.map((n, i) => (counts[i] ? n / counts[i] : 0)), aspect: width / height };
}

export function likeness(a: Shape, b: Shape): number {
  const mean = (list: number[]) => list.reduce((sum, v) => sum + v, 0) / list.length;
  const [x, y] = [mean(a.cells), mean(b.cells)];
  let top = 0;
  let left = 0;
  let right = 0;
  a.cells.forEach((value, i) => {
    top += (value - x) * (b.cells[i] - y);
    left += (value - x) ** 2;
    right += (b.cells[i] - y) ** 2;
  });
  const match = left && right ? top / Math.sqrt(left * right) : 0;
  return match * Math.sqrt(Math.min(a.aspect, b.aspect) / Math.max(a.aspect, b.aspect));
}

export function isRupee(shape: Shape, rupee: Shape[], digits: Shape[]): boolean {
  const best = (list: Shape[]) => Math.max(...list.map((other) => likeness(shape, other)));
  const score = best(rupee);
  // In small print ₹ matches its drawing only loosely, but no digit comes near it.
  return score > 0.45 && score > best(digits) + 0.15;
}
