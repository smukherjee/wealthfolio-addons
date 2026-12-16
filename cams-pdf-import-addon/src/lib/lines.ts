/**
 * Pure text-layout reconstruction: positioned PDF text runs → lines of cells.
 * No pdfjs import here, so the Node probe and the page share the exact code.
 */

export interface PositionedText {
  str: string;
  /** transform[4] */
  x: number;
  /** transform[5] (PDF space: larger y is higher on the page) */
  y: number;
  width: number;
  height: number;
}

/** One reconstructed line: its cells left to right. */
export type CellLine = string[];

/** Items whose baselines differ by at most this many points share a line. */
const LINE_Y_TOLERANCE = 2;
/** A horizontal gap wider than this many font heights starts a new cell. */
const CELL_GAP_FONT_HEIGHTS = 1.5;
const MIN_FONT_HEIGHT = 4;

/**
 * Groups one page's text runs into lines by baseline (±2pt), orders each line
 * by x, and splits it into cells where the gap between runs exceeds ~1.5× the
 * font height. Lines come back top to bottom.
 */
export function reconstructLines(items: PositionedText[]): CellLine[] {
  const runs = items.filter((item) => item.str.trim() !== "");
  // Top to bottom, then left to right, so clustering by y is a single pass.
  const sorted = [...runs].sort((a, b) => b.y - a.y || a.x - b.x);
  const groups: { y: number; items: PositionedText[] }[] = [];
  for (const item of sorted) {
    const current = groups[groups.length - 1];
    if (current && Math.abs(current.y - item.y) <= LINE_Y_TOLERANCE) {
      current.items.push(item);
    } else {
      groups.push({ y: item.y, items: [item] });
    }
  }

  const lines: CellLine[] = [];
  for (const group of groups) {
    const ordered = group.items.sort((a, b) => a.x - b.x);
    const cells: string[] = [];
    let cell = "";
    let previousEnd: number | null = null;
    for (const item of ordered) {
      const fontHeight = Math.max(item.height, MIN_FONT_HEIGHT);
      const gap = previousEnd === null ? 0 : item.x - previousEnd;
      if (previousEnd !== null && gap > CELL_GAP_FONT_HEIGHTS * fontHeight) {
        if (cell.trim()) cells.push(cell.trim());
        cell = item.str;
      } else if (previousEnd !== null && gap > fontHeight * 0.15 && !cell.endsWith(" ")) {
        cell += ` ${item.str}`;
      } else {
        cell += item.str;
      }
      previousEnd = Math.max(previousEnd ?? -Infinity, item.x + item.width);
    }
    if (cell.trim()) cells.push(cell.replace(/\s+/g, " ").trim());
    const normalized = cells.map((text) => text.replace(/\s+/g, " ").trim()).filter(Boolean);
    if (normalized.length > 0) lines.push(normalized);
  }
  return lines;
}
