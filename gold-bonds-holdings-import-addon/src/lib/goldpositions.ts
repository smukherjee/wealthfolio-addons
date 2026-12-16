import * as XLSX from "xlsx";

/**
 * Preset: the broker's gold-bonds holdings export — despite a generic
 * "OrderBookData" file name it is a holdings workbook with one sheet whose
 * header row reads COMP NAME | COMP_CD | TYPE | Quantity | Avg. Cost |
 * Market Rate | Invested Value | Current Value | Int. Earned | Maturity Value.
 *
 * Every row is one Sovereign Gold Bond series (the display names repeat; the
 * COMP_CD is the series key), TYPE is "Gold Bonds", and the numbers are Indian
 * comma formats. A separate series per COMP_CD: rows with the same COMP_CD are
 * duplicates — the first wins with a warning. Each snapshot position imports
 * as `SGB-<COMP_CD>` (no provider ticker exists; the row is manual-quoted and
 * its market rate seeds the first quote). Int. Earned / Maturity Value are not
 * needed for the snapshot and are ignored.
 */

export interface GoldPosition {
  /** "SGB-" + the trimmed COMP_CD value. */
  symbol: string;
  /** Collapsed COMP NAME display text (may repeat across series). */
  displayName: string;
  /** The statement's TYPE cell, e.g. "Gold Bonds". */
  type: string;
  quantity: number;
  avgCost: number;
  marketRate: number;
  invested: number;
  currentValue: number;
}

export interface GoldPositions {
  positions: GoldPosition[];
  warnings: string[];
  positionCount: number;
}

function normalizeHeader(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Indian format: comma thousands separators, dot decimals. Tolerates ₹. */
function toNumber(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  const cleaned = String(raw ?? "").replace(/[,\s₹]/g, "");
  if (!cleaned) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

function collapseText(value: string): string {
  return value.replace(/\s+/g, " ").trim().slice(0, 140);
}

export function parseGoldPositions(data: Uint8Array): GoldPositions {
  const workbook = XLSX.read(data, { type: "array", cellDates: true });
  const sheetName = workbook.SheetNames[0];
  const sheet = sheetName ? workbook.Sheets[sheetName] : undefined;
  if (!sheet) throw new Error("The workbook has no sheets to import.");
  const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: "" });

  // Sniff the header row over 20 rows; it carries "COMP_CD" and "Quantity".
  let headerIndex = -1;
  for (let i = 0; i < Math.min(grid.length, 20); i += 1) {
    const headers = (grid[i] ?? []).map((cell) => normalizeHeader(String(cell ?? "")));
    if (headers.includes("compcd") && headers.includes("quantity")) {
      headerIndex = i;
      break;
    }
  }
  if (headerIndex === -1) {
    throw new Error('No holdings header row ("COMP_CD" / "Quantity") found.');
  }
  const headerRow = grid[headerIndex] ?? [];
  const column = (...names: string[]): number =>
    headerRow.findIndex((cell) => names.includes(normalizeHeader(String(cell ?? ""))));
  const colCompName = column("compname", "companyname");
  const colCompCd = column("compcd", "companycd");
  const colType = column("type");
  const colQty = column("quantity", "qty");
  const colAvg = column("avgcost", "averagecost");
  const colRate = column("marketrate");
  const colInvested = column("investedvalue");
  const colCurrent = column("currentvalue");
  if (colCompCd === -1 || colQty === -1) {
    throw new Error("Required holdings columns (COMP_CD, Quantity) are missing.");
  }
  const warnings: string[] = [];
  const missing: string[] = [];
  if (colType === -1) missing.push("type");
  if (colRate === -1) missing.push("Market Rate");
  if (colInvested === -1) missing.push("Invested Value");
  if (colCurrent === -1) missing.push("Current Value");
  if (missing.length > 0) {
    warnings.push(
      `The statement has no ${missing.join("/")} column(s); related values read as zero.`,
    );
  }

  const positions: GoldPosition[] = [];
  const seenCd = new Set<string>();
  let duplicates = 0;
  let noSeries = 0;

  for (let i = headerIndex + 1; i < grid.length; i += 1) {
    const cells = grid[i] ?? [];
    const displayName = colCompName === -1 ? "" : collapseText(String(cells[colCompName] ?? ""));
    const cdText = colCompCd >= 0 ? String(cells[colCompCd] ?? "").trim() : "";
    if (!displayName && !cdText) continue; // blank spacer row
    if (!cdText) {
      noSeries += 1;
      continue;
    }
    const series = cdText.replace(/\s+/g, "");
    if (seenCd.has(series)) {
      duplicates += 1;
      continue; // keep the first occurrence
    }
    seenCd.add(series);
    positions.push({
      symbol: `SGB-${series}`,
      displayName: displayName || `SGB-${series}`,
      type: colType === -1 ? "" : collapseText(String(cells[colType] ?? "")),
      quantity: colQty === -1 ? 0 : (toNumber(cells[colQty]) ?? 0),
      avgCost: colAvg === -1 ? 0 : (toNumber(cells[colAvg]) ?? 0),
      marketRate: colRate === -1 ? 0 : (toNumber(cells[colRate]) ?? 0),
      invested: colInvested === -1 ? 0 : (toNumber(cells[colInvested]) ?? 0),
      currentValue: colCurrent === -1 ? 0 : (toNumber(cells[colCurrent]) ?? 0),
    });
  }

  if (duplicates > 0) {
    warnings.push(`Skipped ${duplicates} duplicate COMP_CD row(s); the first occurrence wins.`);
  }
  if (noSeries > 0) {
    warnings.push(`Skipped ${noSeries} row(s) without a COMP_CD value.`);
  }

  return { positions, warnings, positionCount: positions.length };
}
