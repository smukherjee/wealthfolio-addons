import type { ActivityImport } from "@wealthfolio/addon-sdk";
import * as XLSX from "xlsx";

/**
 * Preset: the CAS detailed report workbook and, optionally, the matching
 * capital-gains statement workbook.
 *
 * CAS workbook ("Portfolio Details" + "Transaction Details"):
 * - Statement preamble above each table (name/contact/PAN labels followed by
 *   "From Date" / "To Date" label rows whose values sit in column 1). The
 *   preamble's contact values are never read.
 * - "Portfolio Details": header ≈ row 11 (scanned over 50 rows): Scheme Name |
 *   AMC Name | Category | Folio No. | Invested Value | Current Value | Returns
 *   | Units. One data row per scheme-folio; a multi-folio scheme's later rows
 *   may repeat the name or carry a blank (merged) name cell, which continues
 *   the scheme above; zero-balance folios show 0 invested/0 units.
 * - "Transaction Details": header ≈ row 8: Scheme Name | Transaction
 *   Description | Date | NAV | Units | Amount. Financial rows say
 *   "Purchase Appln : <app-no> - DIRECT", "Purchase", "Additional Purchase" or
 *   "Redemption" (units and amount negative; NAV stays positive). RTA
 *   service-note rows ("NCT Correction of ARS", "Address Updated from KRA
 *   Data", "Registration of Nominee", "CAN Data Updation", …) all move 0 units
 *   and 0 amount and are skipped as noise. Dates are DD-MMM-YYYY text; numbers
 *   arrive as raw numbers or "1,23,456.78" text.
 *
 * Capital-gains workbook ("Summary" is skipped): "Scheme_Level_Summary"
 * carries one row per scheme of realized gains (skip the "Total" row) and
 * "TransactionDetails" carries one row per purchase lot with the sale that
 * consumed it repeated on every row of the group (Section B) — CGS rows never
 * become activities, they only cross-check the CAS. Scheme names there end
 * with an ISIN token, which is stripped before matching against CAS names.
 *
 * Dedupe ids: "Purchase Appln : <no>" rows get `ap:<no>`; everything else a
 * stable `cs:<sha256-16>` content hash. An in-file repeat of one id keeps both
 * rows as `<id>#2`, `#3`, … with a single warning.
 */

export interface SchemeSummary {
  /** Scheme name without "(erstwhile|formerly|earlier …)" parentheticals. */
  symbol: string;
  /** Full scheme name as written on the statement. */
  displayName: string;
  amc?: string;
  category?: string;
  /** ISIN when a capital-gains statement named it; the CAS sheets carry none. */
  isin?: string;
  folios: number;
  /** Units on the portfolio sheet (null when the scheme is not listed there). */
  portfolioUnits: number | null;
  portfolioInvested: number | null;
  portfolioValue: number | null;
  buyCount: number;
  sellCount: number;
  buyUnits: number;
  sellUnits: number;
  buyAmount: number;
  sellAmount: number;
  firstDate?: string;
}

export interface CgsGains {
  schemes: number;
  outflow: number;
  stcg: number;
  ltcgWithIndex: number;
  ltcgWithoutIndex: number;
}

export interface CgsUnmatchedScheme {
  scheme: string;
  displayName: string;
  lots: number;
  units: number;
}

export interface CgsCrossCheck {
  gains: CgsGains;
  lots: number;
  matchedLots: number;
  sales: number;
  matchedSales: number;
  /** Schemes whose purchase lots had no matching CAS purchase row. */
  unmatchedLots: CgsUnmatchedScheme[];
}

export interface CasPeriod {
  from?: string;
  to?: string;
}

export interface CasFileInfo {
  name: string;
  kind: "cas" | "cgs" | "unknown";
  /** Why the file could not be used; absent when it parsed. */
  error?: string;
}

export interface CasBundle {
  rows: ActivityImport[];
  schemes: SchemeSummary[];
  period: CasPeriod;
  warnings: string[];
  fileErrors: string[];
  files: CasFileInfo[];
  noiseRows: number;
  cgs: CgsCrossCheck | null;
}

const MAX_COMMENT = 90;
const MAX_NAME = 140;
const MAX_DESCRIPTOR = 40;
/** Field separator for the content-hash fingerprint (unit separator). */
const ID_JOIN = "\u001f";
const UNITS_TOLERANCE = 0.001;

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

/** "(erstwhile Franklin…)", "(Formerly known as …)", "(earlier X)" … */
const PARENTHETICAL_RE = /\((?:erstwhile|formerly|earlier)[^)]*\)/gi;
/** ISO 6166 ISIN: two letters, nine alphanumerics, a check digit. */
const ISIN_RE = /\b[A-Z]{2}[A-Z0-9]{9}\d\b/g;
const REVERSAL_RE = /\brev\.?\b|reversal|cancel/;
const IDCW_RE = /idcw|dividend|\bdiv\b/;
const BONUS_RE = /bonus/;
const SWITCH_RE = /switch|swp|stp/;
const SELL_RE = /redemption|matured|exit|delink/;
const BUY_RE = /purchase|sip|allot/;
const APPLN_ID_RE = /appln\s*:?\s*([A-Za-z0-9]{6,})/i;

interface MatchableRow {
  schemeKey: string;
  date: string;
  kind: "BUY" | "SELL";
  units: number;
}

interface CasWorkbookParsed {
  rows: ActivityImport[];
  matchRows: MatchableRow[];
  schemes: Map<string, SchemeSummary>;
  period: CasPeriod;
  noiseRows: number;
  warnings: string[];
}

interface CgsWorkbookParsed {
  gains: CgsGains;
  lots: { schemeKey: string; displayName: string; date: string; units: number }[];
  /** Distinct (scheme, folio, date, units, amount) sale tuples. */
  sales: { schemeKey: string; displayName: string; date: string; units: number }[];
  amc: Map<string, string>;
  /** Scheme key → ISIN, taken from the CGS scheme names that end with one. */
  isin: Map<string, string>;
}

function normalizeHeader(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function collapseSpaces(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/** Sheet cells: real dates are not expected, but tolerate them defensively. */
function cellText(cell: unknown): string {
  return cell == null ? "" : cell instanceof Date ? cell.toISOString().slice(0, 10) : String(cell);
}

/** Indian format: comma thousands separators, dot decimals. Tolerates ₹. */
function toNumber(cell: unknown): number | null {
  if (typeof cell === "number") return Number.isFinite(cell) ? cell : null;
  const cleaned = String(cell ?? "").replace(/[,\s₹]/g, "");
  if (!cleaned) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

/** DD-MMM-YYYY text ("02-Jun-2026") to ISO. */
function parseDdMmmYyyy(text: string): string | null {
  const match = /^(\d{1,2})[-/ ]([A-Za-z]{3,})[-/ ](\d{4})$/.exec(text.trim());
  if (!match) return null;
  const month = MONTHS[match[2].toLowerCase().slice(0, 3)];
  const day = Number(match[1]);
  if (month === undefined || day < 1 || day > 31) return null;
  return `${match[3]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Excel date serial (days since 1899-12-30) to ISO; 25569 = 1970-01-01. */
function serialToIso(serial: number): string {
  return new Date(Math.round((serial - 25569) * 86400000)).toISOString().slice(0, 10);
}

/** Date-column value: DD-MMM-YYYY or ISO text, an Excel serial, or a Date. */
function isoDateCell(cell: unknown): string | null {
  if (cell instanceof Date) {
    return Number.isNaN(cell.getTime()) ? null : cell.toISOString().slice(0, 10);
  }
  const text = cellText(cell).trim();
  if (!text) return null;
  const dmy = parseDdMmmYyyy(text);
  if (dmy) return dmy;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (iso) {
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) return text.slice(0, 10);
  }
  const serial = toNumber(text);
  return serial !== null && serial >= 20000 && serial <= 80000 ? serialToIso(serial) : null;
}

function round2(value: number): number {
  return Number(value.toFixed(2));
}

function round3(value: number): number {
  return Number(value.toFixed(3));
}

function round6(value: number): number {
  return Number(value.toFixed(6));
}

function stripIsinAndParentheticals(name: string): string {
  return name.replace(PARENTHETICAL_RE, " ").replace(ISIN_RE, " ");
}

/** Stable scheme identity: CAS, portfolio-sheet and CGS names all agree on it. */
function schemeKeyOf(name: string): string {
  return stripIsinAndParentheticals(name)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function namesOf(rawName: string): { displayName: string; symbol: string } {
  const displayName = collapseSpaces(rawName).slice(0, MAX_NAME);
  let symbol = collapseSpaces(stripIsinAndParentheticals(rawName)).slice(0, MAX_NAME);
  if (!symbol) symbol = displayName;
  return { displayName, symbol };
}

async function sha256Hex16(input: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    const digest = await subtle.digest("SHA-256", new TextEncoder().encode(input));
    const hex = Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    return hex.slice(0, 16);
  }
  // Deterministic FNV-1a fallback pair when WebCrypto is unavailable.
  let first = 0x811c9dc5;
  let second = 0x811c9dc5;
  const bytes = new TextEncoder().encode(input);
  for (const byte of bytes) {
    first = Math.imul(first ^ byte, 0x01000193) >>> 0;
    second = Math.imul(second ^ byte, 0x85ebca6b) >>> 0;
  }
  return `${first.toString(16).padStart(8, "0")}${second.toString(16).padStart(8, "0")}`;
}

/** Counter for repeated skip reasons; one deduped warning per distinct key. */
type SkipCounter = Map<string, { sample: string; count: number }>;

function counterPush(counter: SkipCounter, rawDescription: string): void {
  const key = rawDescription.slice(0, MAX_DESCRIPTOR).toLowerCase();
  const entry = counter.get(key);
  if (entry) entry.count += 1;
  else counter.set(key, { sample: rawDescription.slice(0, MAX_DESCRIPTOR), count: 1 });
}

function counterWarnings(counter: SkipCounter, reason: string, warnings: string[]): void {
  for (const { sample, count } of counter.values()) {
    warnings.push(`Skipped ${count} row(s) with description "${sample}": ${reason}.`);
  }
}

function findHeader(grid: unknown[][], has: (headers: string[]) => boolean): number {
  for (let i = 0; i < Math.min(grid.length, 50); i += 1) {
    if (has((grid[i] ?? []).map((cell) => normalizeHeader(cellText(cell))))) return i;
  }
  return -1;
}

function columnOf(headerRow: unknown[]): (name: string) => number {
  const normalized = headerRow.map((cell) => normalizeHeader(cellText(cell)));
  return (name: string) => normalized.indexOf(name);
}

function allIndices(headerRow: unknown[]): (name: string) => number[] {
  const normalized = headerRow.map((cell) => normalizeHeader(cellText(cell)));
  return (name: string) =>
    normalized.reduce<number[]>((found, header, index) => {
      if (header === name) found.push(index);
      return found;
    }, []);
}

function sheetNamed(workbook: XLSX.WorkBook, wanted: string): string | null {
  for (const name of workbook.SheetNames) {
    if (name.trim().toLowerCase() === wanted) return name;
  }
  return null;
}

function gridOf(workbook: XLSX.WorkBook, wanted: string, label: string): unknown[][] {
  const sheetName = sheetNamed(workbook, wanted);
  if (!sheetName || !workbook.Sheets[sheetName]) {
    throw new Error(`The workbook is missing the "${label}" sheet.`);
  }
  return XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheetName], {
    header: 1,
    raw: true,
    defval: "",
  });
}

function workbookKind(workbook: XLSX.WorkBook): "cas" | "cgs" | "unknown" {
  const names = workbook.SheetNames.map((name) => name.trim().toLowerCase());
  if (names.includes("portfolio details") || names.includes("transaction details")) return "cas";
  if (names.includes("scheme_level_summary") || names.includes("transactiondetails")) return "cgs";
  return "unknown";
}

/** "From Date" / "To Date" label rows in the preamble (value in column 1). */
function scanPeriod(grid: unknown[][], headerIndex: number, period: CasPeriod): void {
  for (let i = 0; i < headerIndex; i += 1) {
    const cells = grid[i] ?? [];
    const label = normalizeHeader(cellText(cells[0]));
    if (label !== "fromdate" && label !== "todate") continue;
    const value = isoDateCell(cells[1]);
    if (!value) continue;
    if (label === "fromdate") period.from = period.from ?? value;
    else period.to = period.to ?? value;
  }
}

function ensureScheme(
  schemes: Map<string, SchemeSummary>,
  rawName: string,
  meta?: { amc?: string; category?: string },
): SchemeSummary | null {
  const key = schemeKeyOf(rawName);
  if (!key) return null;
  let scheme = schemes.get(key);
  if (!scheme) {
    scheme = {
      ...namesOf(rawName),
      amc: meta?.amc,
      category: meta?.category,
      folios: 0,
      portfolioUnits: null,
      portfolioInvested: null,
      portfolioValue: null,
      buyCount: 0,
      sellCount: 0,
      buyUnits: 0,
      sellUnits: 0,
      buyAmount: 0,
      sellAmount: 0,
    };
    schemes.set(key, scheme);
  } else {
    if (!scheme.amc && meta?.amc) scheme.amc = meta.amc;
    if (!scheme.category && meta?.category) scheme.category = meta.category;
  }
  return scheme;
}

/** Portfolio Details sheet: one row per scheme-folio. */
function parsePortfolioSheet(
  grid: unknown[][],
  schemes: Map<string, SchemeSummary>,
  period: CasPeriod,
): void {
  const headerIndex = findHeader(
    grid,
    (headers) =>
      headers.includes("schemename") &&
      headers.includes("investedvalue") &&
      headers.includes("units"),
  );
  if (headerIndex === -1) {
    throw new Error(
      'No "Portfolio Details" header row (Scheme Name / Invested Value / Units) found.',
    );
  }
  scanPeriod(grid, headerIndex, period);
  const column = columnOf(grid[headerIndex]);
  const colScheme = column("schemename");
  const colAmc = column("amcname");
  const colCategory = column("category");
  const colFolio = column("foliono");
  const colInvested = column("investedvalue");
  const colCurrent = column("currentvalue");
  const colUnits = column("units");

  interface FolioTrack {
    folios: Set<string>;
    foliolessRows: number;
    units: number;
    unitsSeen: boolean;
    invested: number;
    investedSeen: boolean;
    value: number;
    valueSeen: boolean;
  }
  const tracked = new Map<string, FolioTrack>();
  const trackOf = (key: string): FolioTrack => {
    let entry = tracked.get(key);
    if (!entry) {
      entry = {
        folios: new Set(),
        foliolessRows: 0,
        units: 0,
        unitsSeen: false,
        invested: 0,
        investedSeen: false,
        value: 0,
        valueSeen: false,
      };
      tracked.set(key, entry);
    }
    return entry;
  };
  const read = (index: number, cells: unknown[]): number | null =>
    index >= 0 ? toNumber(cells[index]) : null;
  const accumulate = (track: FolioTrack, folio: string, cells: unknown[]): void => {
    if (folio) track.folios.add(folio);
    else track.foliolessRows += 1;
    const units = read(colUnits, cells);
    if (units !== null) {
      track.units += units;
      track.unitsSeen = true;
    }
    const invested = read(colInvested, cells);
    if (invested !== null) {
      track.invested += invested;
      track.investedSeen = true;
    }
    const value = read(colCurrent, cells);
    if (value !== null) {
      track.value += value;
      track.valueSeen = true;
    }
  };

  let currentKey = "";
  for (let i = headerIndex + 1; i < grid.length; i += 1) {
    const cells = grid[i] ?? [];
    const nameCell = collapseSpaces(cellText(colScheme >= 0 ? cells[colScheme] : ""));
    const folio = colFolio >= 0 ? collapseSpaces(cellText(cells[colFolio])) : "";
    if (!nameCell) {
      // Merged name cell: a folio row without a name continues the scheme above.
      // An entirely blank row is a spacer; skip it without counting.
      const isSpacer = cells.every((cell) => cellText(cell).trim() === "");
      if (isSpacer) continue;
      if (currentKey) accumulate(trackOf(currentKey), folio, cells);
      continue;
    }
    if (normalizeHeader(nameCell) === "total") continue;
    const key = schemeKeyOf(nameCell);
    if (!key) continue;
    currentKey = key;
    ensureScheme(schemes, nameCell, {
      amc: colAmc >= 0 ? collapseSpaces(cellText(cells[colAmc])) : "",
      category: colCategory >= 0 ? collapseSpaces(cellText(cells[colCategory])) : "",
    });
    accumulate(trackOf(key), folio, cells);
  }

  for (const [key, track] of tracked) {
    const scheme = schemes.get(key);
    if (!scheme) continue;
    scheme.folios = track.folios.size + track.foliolessRows;
    scheme.portfolioUnits = track.unitsSeen ? round6(track.units) : null;
    scheme.portfolioInvested = track.investedSeen ? round2(track.invested) : null;
    scheme.portfolioValue = track.valueSeen ? round2(track.value) : null;
  }
}

/** Transaction Details sheet: financial rows to activities, RTA rows to noise. */
async function parseTransactionSheet(
  grid: unknown[][],
  schemes: Map<string, SchemeSummary>,
  period: CasPeriod,
  currency: string,
): Promise<{
  rows: ActivityImport[];
  matchRows: MatchableRow[];
  noiseRows: number;
  warnings: string[];
}> {
  const headerIndex = findHeader(
    grid,
    (headers) =>
      headers.includes("schemename") &&
      headers.includes("transactiondescription") &&
      headers.includes("nav") &&
      headers.includes("amount"),
  );
  if (headerIndex === -1) {
    throw new Error(
      'No "Transaction Details" header row (Scheme Name / Transaction Description / NAV / Amount) found.',
    );
  }
  scanPeriod(grid, headerIndex, period);
  const column = columnOf(grid[headerIndex]);
  const colScheme = column("schemename");
  const colDesc = column("transactiondescription");
  const colDate = column("date");
  const colNav = column("nav");
  const colUnits = column("units");
  const colAmount = column("amount");

  const rows: ActivityImport[] = [];
  const matchRows: MatchableRow[] = [];
  const warnings: string[] = [];
  const reversalSkips: SkipCounter = new Map();
  const unknownSkips: SkipCounter = new Map();
  const idSeen = new Map<string, number>();
  let noiseRows = 0;
  let noSchemeRows = 0;
  let badDateRows = 0;

  for (let i = headerIndex + 1; i < grid.length; i += 1) {
    const cells = grid[i] ?? [];
    const schemeRaw = collapseSpaces(cellText(colScheme >= 0 ? cells[colScheme] : ""));
    const description = cellText(colDesc >= 0 ? cells[colDesc] : "").trim();
    // Spacer rows: skip silently, not counted.
    if (!schemeRaw && !description) continue;
    if (!schemeKeyOf(schemeRaw)) {
      noSchemeRows += 1;
      continue;
    }
    const units = colUnits >= 0 ? (toNumber(cells[colUnits]) ?? 0) : 0;
    const amount = colAmount >= 0 ? (toNumber(cells[colAmount]) ?? 0) : 0;
    // RTA service notes and other 0/0 rows.
    if (units === 0 && amount === 0) {
      noiseRows += 1;
      continue;
    }
    const lower = description.toLowerCase();
    if (REVERSAL_RE.test(lower)) {
      counterPush(reversalSkips, description);
      continue;
    }
    let kind: "BUY" | "SELL" | "DIVIDEND";
    if (IDCW_RE.test(lower)) kind = units === 0 ? "DIVIDEND" : "BUY";
    else if (BONUS_RE.test(lower)) kind = "BUY";
    else if (SWITCH_RE.test(lower)) kind = units < 0 || amount < 0 ? "SELL" : "BUY";
    else if (SELL_RE.test(lower)) kind = "SELL";
    else if (BUY_RE.test(lower)) kind = "BUY";
    else {
      counterPush(unknownSkips, description);
      continue;
    }

    const date = colDate >= 0 ? isoDateCell(cells[colDate]) : null;
    if (!date) {
      badDateRows += 1;
      continue;
    }

    const scheme = ensureScheme(schemes, schemeRaw);
    if (!scheme) {
      noSchemeRows += 1;
      continue;
    }
    const nav = colNav >= 0 ? (toNumber(cells[colNav]) ?? 0) : 0;
    const quantity = Math.abs(units);
    const gross = Math.abs(amount) > 0 ? Math.abs(amount) : Math.abs(units * nav);
    const unitPrice = nav > 0 ? nav : null;

    // Dedupe id: the purchase application number when present, else a stable
    // content hash. In-file repeats suffix #2, #3, … so both rows import.
    const appln = APPLN_ID_RE.exec(description);
    let baseId: string;
    if (appln) {
      baseId = `ap:${appln[1]}`;
    } else {
      baseId = `cs:${await sha256Hex16(
        [
          schemeKeyOf(schemeRaw),
          date,
          kind,
          quantity.toFixed(3),
          unitPrice !== null ? unitPrice.toFixed(4) : "",
          gross.toFixed(2),
        ].join(ID_JOIN),
      )}`;
    }
    const occurrences = (idSeen.get(baseId) ?? 0) + 1;
    idSeen.set(baseId, occurrences);
    const id = occurrences === 1 ? baseId : `${baseId}#${occurrences}`;
    if (occurrences === 2) {
      warnings.push(
        `Two rows share transaction id "${baseId}" (${scheme.displayName}, ${date}); ` +
          'both import, the repeat gets a "#2" suffix.',
      );
    }

    if (kind === "BUY") {
      scheme.buyCount += 1;
      scheme.buyUnits = round6(scheme.buyUnits + round3(quantity));
      scheme.buyAmount = round2(scheme.buyAmount + round2(gross));
    } else if (kind === "SELL") {
      scheme.sellCount += 1;
      scheme.sellUnits = round6(scheme.sellUnits + round3(quantity));
      scheme.sellAmount = round2(scheme.sellAmount + round2(gross));
    }
    if (!scheme.firstDate || date < scheme.firstDate) scheme.firstDate = date;

    let comment = collapseSpaces(description.replace(APPLN_ID_RE, " "));
    if (BONUS_RE.test(lower) && !/bonus/i.test(comment)) {
      comment = collapseSpaces(`${comment} (bonus)`);
    }
    const row: ActivityImport = {
      accountId: "",
      activityType: kind,
      date,
      currency,
      symbol: scheme.symbol,
      symbolName: scheme.displayName,
      amount: gross.toFixed(2),
      comment: comment.slice(0, MAX_COMMENT),
      sourceRecordId: id,
      isValid: true,
      isDraft: false,
    };
    if (kind !== "DIVIDEND") row.quantity = quantity.toFixed(3);
    if (unitPrice !== null) row.unitPrice = unitPrice.toFixed(4);
    rows.push(row);
    if (kind === "BUY" || kind === "SELL") {
      matchRows.push({ schemeKey: schemeKeyOf(schemeRaw), date, kind, units: round3(quantity) });
    }
  }

  counterWarnings(reversalSkips, "reversal or cancellation, not imported", warnings);
  counterWarnings(unknownSkips, "unrecognized transaction type, not imported", warnings);
  if (noSchemeRows > 0) warnings.push(`Skipped ${noSchemeRows} row(s) without a scheme name.`);
  if (badDateRows > 0) warnings.push(`Skipped ${badDateRows} row(s) whose date could not be read.`);
  return { rows, matchRows, noiseRows, warnings };
}

async function parseCasWorkbook(
  workbook: XLSX.WorkBook,
  currency: string,
): Promise<CasWorkbookParsed> {
  const schemes = new Map<string, SchemeSummary>();
  const period: CasPeriod = {};
  const portfolioGrid = gridOf(workbook, "portfolio details", "Portfolio Details");
  const transactionGrid = gridOf(workbook, "transaction details", "Transaction Details");
  parsePortfolioSheet(portfolioGrid, schemes, period);
  const parsed = await parseTransactionSheet(transactionGrid, schemes, period, currency);
  return { ...parsed, schemes, period };
}

/** Capital-gains workbook: gains per scheme, purchase lots and sale tuples. */
function parseCgsWorkbook(workbook: XLSX.WorkBook): CgsWorkbookParsed {
  const gains: CgsGains = {
    schemes: 0,
    outflow: 0,
    stcg: 0,
    ltcgWithIndex: 0,
    ltcgWithoutIndex: 0,
  };
  const gainsGrid = gridOf(workbook, "scheme_level_summary", "Scheme_Level_Summary");
  const gainsHeader = findHeader(
    gainsGrid,
    (headers) => headers.includes("outflowamount") && headers.includes("shortgain"),
  );
  if (gainsHeader === -1) {
    throw new Error(
      'No "Scheme_Level_Summary" header row (Scheme Name / Outflow Amount / gains) found.',
    );
  }
  const gainsColumn = columnOf(gainsGrid[gainsHeader]);
  const colGainsScheme = gainsColumn("schemename");
  const colOutflow = gainsColumn("outflowamount");
  const colStcg = gainsColumn("shortgain");
  const colLtcgWith = gainsColumn("longgainwithindex");
  const colLtcgWithout = gainsColumn("longgainwithoutindex");
  const addGain = (field: keyof CgsGains, index: number, cells: unknown[]): void => {
    const value = index >= 0 ? (toNumber(cells[index]) ?? 0) : 0;
    gains[field] = round2(gains[field] + value);
  };
  for (let i = gainsHeader + 1; i < gainsGrid.length; i += 1) {
    const cells = gainsGrid[i] ?? [];
    const raw = collapseSpaces(cellText(colGainsScheme >= 0 ? cells[colGainsScheme] : ""));
    if (!raw || normalizeHeader(raw) === "total") continue;
    gains.schemes += 1;
    addGain("outflow", colOutflow, cells);
    addGain("stcg", colStcg, cells);
    addGain("ltcgWithIndex", colLtcgWith, cells);
    addGain("ltcgWithoutIndex", colLtcgWithout, cells);
  }

  const lots: CgsWorkbookParsed["lots"] = [];
  const sales: CgsWorkbookParsed["sales"] = [];
  const amc = new Map<string, string>();
  const isin = new Map<string, string>();
  const detailsGrid = gridOf(workbook, "transactiondetails", "TransactionDetails");
  const detailsHeader = findHeader(
    detailsGrid,
    (headers) =>
      headers.includes("schemename") &&
      headers.includes("fundname") &&
      headers.filter((header) => header === "trxntype").length >= 2,
  );
  if (detailsHeader === -1) {
    throw new Error(
      'No "TransactionDetails" header row (Fund / Scheme Name / two Trxn.Type columns) found.',
    );
  }
  const indices = allIndices(detailsGrid[detailsHeader]);
  const colFundName = indices("fundname")[0] ?? -1;
  const colScheme = indices("schemename")[0] ?? -1;
  if (colScheme === -1) {
    throw new Error('The "TransactionDetails" sheet has no Scheme Name column.');
  }
  // Section A holds the purchase lot; Section B repeats the consuming sale
  // (its Trxn.Type/Date pair is the header's second trxntype/date pair).
  const sectionA = {
    date: indices("date")[0] ?? -1,
    units: indices("currentunits")[0] ?? -1,
  };
  const sectionB = {
    date: indices("date")[1] ?? -1,
    units: indices("units")[0] ?? -1,
    amount: indices("amount")[0] ?? -1,
  };

  for (let i = detailsHeader + 1; i < detailsGrid.length; i += 1) {
    const cells = detailsGrid[i] ?? [];
    const raw = collapseSpaces(cellText(colScheme >= 0 ? cells[colScheme] : ""));
    const key = schemeKeyOf(raw);
    if (!key) continue;
    const fundName = colFundName >= 0 ? collapseSpaces(cellText(cells[colFundName])) : "";
    if (fundName && !amc.has(key)) amc.set(key, fundName);
    const isinMatch = raw.toUpperCase().match(ISIN_RE);
    if (isinMatch && !isin.has(key)) isin.set(key, isinMatch[isinMatch.length - 1]);
    // Section A: the purchase lot.
    const lotDate = sectionA.date >= 0 ? isoDateCell(cells[sectionA.date]) : null;
    const lotUnits = sectionA.units >= 0 ? (toNumber(cells[sectionA.units]) ?? 0) : 0;
    if (lotDate && lotUnits > 0) {
      lots.push({
        schemeKey: key,
        displayName: namesOf(raw).displayName,
        date: lotDate,
        units: round3(lotUnits),
      });
    }
    // Section B carries the per-lot allocation of the consuming sale: each
    // row shows the units (and amount) that row's lot contributed to the
    // lump redemption the CAS lists. Keep every row; the cross-check sums
    // the group and matches the CAS redemption row. (Some CGS variants
    // instead repeat an identical summary row — the cross-check falls back
    // to comparing that first row's value alone.)
    const saleDate = sectionB.date >= 0 ? isoDateCell(cells[sectionB.date]) : null;
    const soldUnits = round3(
      Math.abs(sectionB.units >= 0 ? (toNumber(cells[sectionB.units]) ?? 0) : 0),
    );
    const soldAmount = round2(sectionB.amount >= 0 ? (toNumber(cells[sectionB.amount]) ?? 0) : 0);
    if (!saleDate || (soldUnits === 0 && soldAmount === 0)) continue;
    sales.push({
      schemeKey: key,
      displayName: namesOf(raw).displayName,
      date: saleDate,
      units: soldUnits,
    });
  }
  return { gains, lots, sales, amc, isin };
}

function mergeSchemeInto(schemes: Map<string, SchemeSummary>, source: SchemeSummary): void {
  const key = schemeKeyOf(source.displayName);
  if (!key) return;
  const existing = schemes.get(key);
  if (!existing) {
    schemes.set(key, { ...source });
    return;
  }
  existing.folios = Math.max(existing.folios, source.folios);
  existing.portfolioUnits = existing.portfolioUnits ?? source.portfolioUnits;
  existing.portfolioInvested = existing.portfolioInvested ?? source.portfolioInvested;
  existing.portfolioValue = existing.portfolioValue ?? source.portfolioValue;
  if (!existing.amc && source.amc) existing.amc = source.amc;
  if (!existing.category && source.category) existing.category = source.category;
  existing.buyCount += source.buyCount;
  existing.sellCount += source.sellCount;
  existing.buyUnits = round6(existing.buyUnits + source.buyUnits);
  existing.sellUnits = round6(existing.sellUnits + source.sellUnits);
  existing.buyAmount = round2(existing.buyAmount + source.buyAmount);
  existing.sellAmount = round2(existing.sellAmount + source.sellAmount);
  if (source.firstDate && (!existing.firstDate || source.firstDate < existing.firstDate)) {
    existing.firstDate = source.firstDate;
  }
}

/** Match CGS lots and sales against CAS BUY/SELL rows one-to-one. */
function crossCheckCgs(
  parsed: CgsWorkbookParsed[],
  matchRows: MatchableRow[],
  schemes: Map<string, SchemeSummary>,
  warnings: string[],
  hasCasRows: boolean,
): CgsCrossCheck | null {
  if (parsed.length === 0) return null;
  const gains: CgsGains = {
    schemes: 0,
    outflow: 0,
    stcg: 0,
    ltcgWithIndex: 0,
    ltcgWithoutIndex: 0,
  };
  const lots: CgsWorkbookParsed["lots"] = [];
  const sales: CgsWorkbookParsed["sales"] = [];
  const amc = new Map<string, string>();
  for (const part of parsed) {
    gains.schemes += part.gains.schemes;
    gains.outflow = round2(gains.outflow + part.gains.outflow);
    gains.stcg = round2(gains.stcg + part.gains.stcg);
    gains.ltcgWithIndex = round2(gains.ltcgWithIndex + part.gains.ltcgWithIndex);
    gains.ltcgWithoutIndex = round2(gains.ltcgWithoutIndex + part.gains.ltcgWithoutIndex);
    lots.push(...part.lots);
    sales.push(...part.sales);
    for (const [key, name] of part.amc) {
      if (!amc.has(key)) amc.set(key, name);
    }
    for (const [key, code] of part.isin) {
      const scheme = schemes.get(key);
      if (scheme && !scheme.isin) scheme.isin = code;
    }
  }
  for (const [key, name] of amc) {
    const scheme = schemes.get(key);
    if (scheme && !scheme.amc) scheme.amc = name;
  }

  const buys = matchRows.filter((row) => row.kind === "BUY");
  const sells = matchRows.filter((row) => row.kind === "SELL");
  const buyUsed = buys.map(() => false);
  const sellUsed = sells.map(() => false);
  const firstMatch = (
    pool: MatchableRow[],
    used: boolean[],
    target: { schemeKey: string; date: string; units: number },
  ): boolean => {
    for (let i = 0; i < pool.length; i += 1) {
      const row = pool[i];
      if (used[i] || row.schemeKey !== target.schemeKey || row.date !== target.date) continue;
      if (Math.abs(row.units - target.units) <= UNITS_TOLERANCE) {
        used[i] = true;
        return true;
      }
    }
    return false;
  };

  const unmatched = new Map<string, CgsUnmatchedScheme>();
  let matchedLots = 0;
  for (const lot of lots) {
    if (firstMatch(buys, buyUsed, lot)) {
      matchedLots += 1;
      continue;
    }
    const entry = unmatched.get(lot.schemeKey) ?? {
      scheme: lot.schemeKey,
      displayName: schemes.get(lot.schemeKey)?.displayName ?? lot.displayName,
      lots: 0,
      units: 0,
    };
    entry.lots += 1;
    entry.units = round6(entry.units + lot.units);
    unmatched.set(lot.schemeKey, entry);
  }
  // The CGS prints per-lot FIFO allocations that sum to the one lump
  // redemption row the CAS lists; compare each (scheme, date) group's unit
  // sum against a CAS SELL row instead of individual tuples.
  const saleGroups = new Map<
    string,
    { sale: { schemeKey: string; displayName: string; date: string; units: number }; count: number }
  >();
  for (const sale of sales) {
    const key = `${sale.schemeKey}\u001f${sale.date}`;
    const group = saleGroups.get(key);
    if (group) {
      group.sale.units += sale.units;
      group.count += 1;
    } else {
      saleGroups.set(key, {
        sale: {
          schemeKey: sale.schemeKey,
          displayName: sale.displayName,
          date: sale.date,
          units: sale.units,
        },
        count: 1,
      });
    }
  }
  let matchedSales = 0;
  for (const group of saleGroups.values()) {
    if (firstMatch(sells, sellUsed, group.sale)) matchedSales += 1;
  }

  const unmatchedLots = [...unmatched.values()].sort((a, b) =>
    a.displayName < b.displayName ? -1 : 1,
  );
  const crossCheck: CgsCrossCheck = {
    gains,
    lots: lots.length,
    matchedLots,
    sales: saleGroups.size,
    matchedSales,
    unmatchedLots,
  };
  if (hasCasRows) {
    for (const entry of unmatchedLots) {
      warnings.push(
        `CGS cross-check: ${entry.displayName}: ${entry.lots} purchase lot(s) totalling ` +
          `${entry.units.toFixed(3)} units had no matching purchase row in the CAS transaction ` +
          "sheet; regenerate the CAS from your first purchase date to cover them.",
      );
    }
    const unmatchedSales = saleGroups.size - matchedSales;
    if (unmatchedSales > 0) {
      warnings.push(
        `CGS cross-check: ${unmatchedSales} of ${saleGroups.size} redemption(s) had no matching ` +
          "redemption row in the CAS transaction sheet.",
      );
    }
  }
  return crossCheck;
}

/** Portfolio units vs transaction net: every mismatch above 0.001 warns. */
function reconcileWarnings(schemes: SchemeSummary[], period: CasPeriod, warnings: string[]): void {
  for (const scheme of schemes) {
    if (scheme.portfolioUnits === null) continue;
    const net = round6(scheme.buyUnits - scheme.sellUnits);
    const delta = round6(scheme.portfolioUnits - net);
    if (Math.abs(delta) <= UNITS_TOLERANCE) continue;
    warnings.push(
      `Reconciliation: ${scheme.displayName}: the statement shows ` +
        `${scheme.portfolioUnits.toFixed(3)} units but the transactions net to ${net.toFixed(3)} ` +
        `units (delta ${delta.toFixed(3)}); the folio likely has sales or purchases before the ` +
        `statement period${period.from ? ` (${period.from})` : ""}; regenerate the CAS from your ` +
        "first purchase date.",
    );
  }
}

export async function parseCasBundle(files: File[], presetCurrency: string): Promise<CasBundle> {
  const casFiles: CasWorkbookParsed[] = [];
  const cgsFiles: CgsWorkbookParsed[] = [];
  const fileInfos: CasFileInfo[] = [];
  for (const file of files) {
    const info: CasFileInfo = { name: file.name, kind: "unknown" };
    fileInfos.push(info);
    try {
      const data = new Uint8Array(await file.arrayBuffer());
      const workbook = XLSX.read(data, { type: "array", cellDates: false });
      info.kind = workbookKind(workbook);
      if (info.kind === "cas") {
        casFiles.push(await parseCasWorkbook(workbook, presetCurrency));
      } else if (info.kind === "cgs") {
        cgsFiles.push(parseCgsWorkbook(workbook));
      } else {
        info.error =
          "Unrecognized workbook: expected the CAS detailed report (Portfolio Details + " +
          "Transaction Details) or the capital-gains statement (Scheme_Level_Summary + " +
          "TransactionDetails).";
      }
    } catch (error) {
      info.error = (error as Error).message;
    }
  }

  const schemes = new Map<string, SchemeSummary>();
  const rows: ActivityImport[] = [];
  const matchRows: MatchableRow[] = [];
  const warnings: string[] = [];
  const period: CasPeriod = {};
  let noiseRows = 0;
  for (const parsed of casFiles) {
    for (const scheme of parsed.schemes.values()) mergeSchemeInto(schemes, scheme);
    rows.push(...parsed.rows);
    matchRows.push(...parsed.matchRows);
    warnings.push(...parsed.warnings);
    noiseRows += parsed.noiseRows;
    if (parsed.period.from && (!period.from || parsed.period.from < period.from)) {
      period.from = parsed.period.from;
    }
    if (parsed.period.to && (!period.to || parsed.period.to > period.to)) {
      period.to = parsed.period.to;
    }
  }
  rows.sort((a, b) => {
    const dateA = typeof a.date === "string" ? a.date : "";
    const dateB = typeof b.date === "string" ? b.date : "";
    if (dateA !== dateB) return dateA < dateB ? -1 : 1;
    const symbolA = a.symbol ?? "";
    const symbolB = b.symbol ?? "";
    return symbolA < symbolB ? -1 : symbolA > symbolB ? 1 : 0;
  });

  const schemesList = [...schemes.values()].sort((a, b) =>
    a.displayName < b.displayName ? -1 : 1,
  );
  reconcileWarnings(schemesList, period, warnings);
  const cgs = crossCheckCgs(cgsFiles, matchRows, schemes, warnings, rows.length > 0);

  const dedupedWarnings: string[] = [];
  const seenWarning = new Set<string>();
  for (const warning of warnings) {
    if (seenWarning.has(warning)) continue;
    seenWarning.add(warning);
    dedupedWarnings.push(warning);
  }

  return {
    rows,
    schemes: schemesList,
    period,
    warnings: dedupedWarnings,
    fileErrors: fileInfos
      .filter((info) => info.error !== undefined)
      .map((info) => `${info.name}: ${info.error}`),
    files: fileInfos,
    noiseRows,
    cgs,
  };
}
