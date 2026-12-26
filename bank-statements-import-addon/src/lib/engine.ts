import type { ActivityImport } from "@wealthfolio/addon-sdk";
import * as XLSX from "xlsx";

/**
 * Shared statement engine: a cell grid (CSV lines or a SheetJS worksheet)
 * turned into activity rows, driven by a resolved column map (target field ->
 * grid column index). Profiles and user templates both resolve to the same
 * map, so the runtime is format-blind and id-blind to the source bank.
 */
export type MoneyEncoding = "split" | "signed";

/** Resolved column indexes for one layout ("signed" mode uses amount+direction). */
export interface ResolvedColumns {
  date: number;
  deposit?: number;
  withdrawal?: number;
  amount?: number;
  direction?: number;
  balance?: number | null;
  comment?: number | null;
  serial?: number | null;
}

export interface ParseOptions {
  /** First grid line to parse; everything above is statement preamble. */
  startLine: number;
  sourceLabel: string;
  /** ICICI-style: a remark-only grid row continues the narration above it. */
  fold: boolean;
  /** UPI-tail reference ids (ICICI) vs content keys (everything else). */
  refFromComment: "upi-tail" | "none";
}

export interface ParsedStatement {
  rows: ActivityImport[];
  warnings: string[];
  transactionCount: number;
  firstDate?: string;
  lastDate?: string;
  openingBalance?: number;
  closingBalance?: number;
  totalWithdrawals: number;
  totalDeposits: number;
}

const BALANCE_TOLERANCE = 0.005;
const MAX_COMMENT = 500;

export function normalizeHeader(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** RFC 4180-ish line splitter: quoted cells, doubled quotes, no newlines in cells. */
export function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (quoted) {
      if (c === '"') {
        if (line[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ",") {
      cells.push(cell);
      cell = "";
    } else {
      cell += c;
    }
  }
  cells.push(cell);
  return cells.map((c) => c.trim());
}

/**
 * Indian date cell to ISO: day-first / or / . separators, an optional leading
 * = (CSV formula-injection escape), an optional hh:mm(:ss) tail, a 4-digit
 * year when it leads (yyyy-m-d) and 2000+ expansion for 2-digit years.
 */
function toIsoDate(value: string, monthFirst = false): string | null {
  const cleaned = value.trim().replace(/^=/, "");
  const match = /^(\d{1,4})[-/\.](\d{1,2})[-/\.](\d{2,4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/.exec(
    cleaned,
  );
  if (!match) return null;
  const first = match[1];
  const a = Number(first);
  const b = Number(match[2]);
  const c = Number(match[3]);
  let day: number;
  let month: number;
  let yearRaw: number;
  if (a > 31 || first.length === 4) {
    yearRaw = a;
    month = b;
    day = c;
  } else if (monthFirst) {
    month = a;
    day = b;
    yearRaw = c;
  } else {
    day = a;
    month = b;
    yearRaw = c;
  }
  const year = yearRaw < 100 ? 2000 + yearRaw : yearRaw;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}



/** Excel date serial (days since 1899-12-30) to ISO; 25569 = 1970-01-01. */
function serialToIso(serial: number): string {
  return new Date(Math.round((serial - 25569) * 86400000)).toISOString().slice(0, 10);
}

/**
 * True when a column's slash/dot dates are MM/DD: some value has a second part
 * above 12 and none has a first part above 12. Ambiguous columns stay DD/MM.
 */
export function detectMonthFirst(values: string[]): boolean {
  let dayFirst = false;
  let monthFirst = false;
  for (const v of values) {
    const m = /^=?(\d{1,2})[/.](\d{1,2})[/.]\d{2,4}/.exec(v.trim());
    if (!m) continue;
    if (Number(m[1]) > 12) dayFirst = true;
    if (Number(m[2]) > 12) monthFirst = true;
  }
  return monthFirst && !dayFirst;
}

/** Date-column value: DD/MM text (with time tail), a real Excel serial, or nothing. */
export function toIsoDateCell(raw: string, monthFirst = false): string | null {
  const iso = toIsoDate(raw, monthFirst);
  if (iso) return iso;
  const serial = Number(raw);
  if (Number.isInteger(serial) && serial >= 20000 && serial <= 80000) return serialToIso(serial);
  return null;
}

/** Indian format: comma thousands separator, dot decimals. Tolerates ₹. */
export function toNumber(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  const cleaned = String(raw)
    .replace(/^=/, "")
    .replace(/[\s ]*[CD]r\.?$/i, "")
    .replace(/[,\s₹]/g, "");
  if (!cleaned) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

/** Normalize one spreadsheet cell to the text form the CSV path produces. */
function cellToText(cell: unknown): string {
  if (cell instanceof Date) {
    const isUtcMidnight =
      cell.getUTCHours() === 0 && cell.getUTCMinutes() === 0 && cell.getUTCSeconds() === 0;
    const year = isUtcMidnight ? cell.getUTCFullYear() : cell.getFullYear();
    const month = isUtcMidnight ? cell.getUTCMonth() : cell.getMonth();
    const day = isUtcMidnight ? cell.getUTCDate() : cell.getDate();
    return `${day}/${month + 1}/${year}`;
  }
  return cell == null ? "" : String(cell);
}

/** "UPI/BOTTLE LAB/..." → "BOTTLE LAB"; anything else stays whole. */
export function counterpartyOf(remark: string): string {
  if (!remark.startsWith("UPI/")) return remark;
  const parts = remark.split("/").map((p) => p.trim()).filter(Boolean);
  return parts[1] ?? remark;
}

/** The UPI narration's last path segment is the transaction id (e.g. ICI2cbc...). */
export function referenceOf(remark: string): string | undefined {
  const index = remark.lastIndexOf("/");
  const tail = index >= 0 ? remark.slice(index + 1).trim() : "";
  return tail.length >= 6 ? tail : undefined;
}

/** Read any statement file to a raw grid: SheetJS for Excel, CSV lines otherwise. */
export async function readStatementGrid(file: File): Promise<unknown[][]> {
  if (/\.(xls|xlsx|xlsm)$/i.test(file.name)) {
    const data = new Uint8Array(await file.arrayBuffer());
    const workbook = XLSX.read(data, { type: "array", cellDates: true });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    if (!sheet) throw new Error("The workbook has no sheets to import.");
    return XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: "" });
  }
  const text = await file.text();
  return text.split(/\r?\n/).map((line) => splitCsvLine(line));
}

/**
 * Core parser. Every profile and every user template resolves to a
 * ResolvedColumns map plus these parse options, so this one loop serves every
 * bank. Balance chaining and deterministic dedupe ids carry the invariants.
 */
export function parseBankGrid(
  rawGrid: unknown[][],
  columns: ResolvedColumns,
  options: ParseOptions,
): ParsedStatement {
  const grid = rawGrid.map((row) => (Array.isArray(row) ? row.map(cellToText) : []));

  // Fold remark-only continuation rows into the transaction above them when
  // the layout wraps narrations.
  const records: string[][] = [];
  for (let i = options.startLine; i < grid.length; i += 1) {
    const cells = grid[i];
    const dateText = (cells[columns.date] ?? "").trim();
    const serial = columns.serial != null ? (cells[columns.serial] ?? "").trim() : "";
    const moneyEmpty = [columns.deposit, columns.withdrawal, columns.amount]
      .filter((idx) => idx != null)
      .every((idx) => !(cells[idx] ?? "").trim());
    const remark =
      columns.comment != null && columns.comment >= 0
        ? (cells[columns.comment] ?? "").trim()
        : "";
    if (
      options.fold &&
      !dateText &&
      !serial &&
      remark &&
      moneyEmpty &&
      records.length > 0 &&
      i >= 0
    ) {
      records[records.length - 1][columns.comment ?? 0] =
        (records[records.length - 1][columns.comment ?? 0] ?? "") + remark;
      continue;
    }
    records.push(cells);
  }

  const rows: ActivityImport[] = [];
  const warnings: string[] = [];
  // Direction probe: web CSV exports commonly run newest-first, which fails a
  // forward balance chain. When a balance column exists, try both orders and
  // parse chronologically in the one that verifies.
  if (columns.balance != null && columns.balance >= 0) {
    const balColumn = columns.balance as number;
    const chainMismatches = (seq: string[][]): number => {
      let previous: number | null = null;
      let mismatches = 0;
      let checked = 0;
      for (const cells of seq) {
        const balText = String(cells[balColumn] ?? "").trim();
        const balText2 = balText;
        const balValue = toNumber(balText2);
        if (balValue === null) continue;
        checked += 1;
        const wd = columns.withdrawal != null ? (toNumber(cells[columns.withdrawal] ?? "") ?? 0) : 0;
        const dp = columns.deposit != null ? (toNumber(cells[columns.deposit] ?? "") ?? 0) : 0;
        const balIsDr = /Dr\.?$/i.test(balText2);
        const value = balIsDr ? -balValue : balValue;
        if (previous !== null && Math.abs(previous - wd + dp - value) > BALANCE_TOLERANCE) {
          mismatches += 1;
        }
        previous = value;
      }
      return checked > 1 && mismatches >= checked - 1 && checked >= 4 ? mismatches + 1000 : mismatches;
    };
    let forward = chainMismatches(records);
    if (forward > 0) {
      const reversedCount = chainMismatches([...records].slice().reverse());
      if (reversedCount < forward) {
        records.reverse();
        forward = reversedCount;
        warnings.push(
          "Rows ran newest-first; parsed chronologically so the balance chain verifies.",
        );
      }
    }
  }


  // UPI references are not unique by themselves: a debit and its reversal can
  // share one id. Differing repeats get a deterministic `#n` suffix; identical
  // repeats stay distinct in dedupe terms only via the suffix as well, which
  // the QIF work showed is correct: the statement books both.
  const repeatedRefs = new Map<string, { count: number; lastType: string; lastAmount: string }>();
  const seenContent = new Map<string, number>();
  let transactionCount = 0;
  let totalWithdrawals = 0;
  let totalDeposits = 0;
  let previousBalance: number | null = null;
  let openingBalance: number | undefined;
  let closingBalance: number | undefined;
  let firstDate: string | undefined;
  let lastDate: string | undefined;
  const monthFirst = detectMonthFirst(records.map((cells) => cells[columns.date] ?? ""));
  if (monthFirst) warnings.push("Dates read as MM/DD/YY (inferred from the column).");
  for (const cells of records) {
    const dateRaw = (cells[columns.date] ?? "").trim();
    if (!dateRaw) continue; // padding rows
    transactionCount += 1;
    const isoDate = toIsoDateCell(dateRaw, monthFirst);
    if (!isoDate) {
      warnings.push(`Row ${transactionCount}: unrecognized date, skipped.`);
      continue;
    }

    let deposit = columns.deposit != null ? (toNumber(cells[columns.deposit] ?? "") ?? 0) : 0;
    let withdrawal = columns.withdrawal != null ? (toNumber(cells[columns.withdrawal] ?? "") ?? 0) : 0;
    if (columns.amount != null) {
      const value = toNumber(cells[columns.amount] ?? "") ?? 0;
      let negative = value < 0;
      if (columns.direction != null) {
        const mark = (cells[columns.direction] ?? "").trim().toUpperCase();
        if (/^(DR|D|DEBIT)$/.test(mark)) negative = true;
        else if (/^(CR|C|CREDIT)$/.test(mark) || mark === "") negative = false;
      }
      if (negative) withdrawal = Math.abs(value);
      else deposit = Math.abs(value);
    }

    const balanceText =
      columns.balance != null && columns.balance >= 0
        ? String(cells[columns.balance] ?? "").trim()
        : "";
    // A passbook balance suffix carries the sign: Dr. is overdrawn, Cr. normal.
    const balanceIsDr = /[CD]r\.?$/i.test(balanceText) && /Dr\.?$/i.test(balanceText);
    const balance = balanceText ? toNumber(balanceText) : null;
    const signedBalance = balance === null ? null : balanceIsDr ? -balance : balance;
    const remark =
      columns.comment != null && columns.comment >= 0
        ? (cells[columns.comment] ?? "").trim()
        : "";
    const serial =
      columns.serial != null && columns.serial >= 0
        ? (cells[columns.serial] ?? "").trim()
        : String(transactionCount);

    if (withdrawal === 0 && deposit === 0) continue; // memo rows move no money
    if (withdrawal > 0 && deposit > 0) {
      warnings.push(
        `Row ${serial}: both a withdrawal and a deposit; treated as a withdrawal. Check this one after import.`,
      );
    }

    if (signedBalance !== null) {
      if (previousBalance !== null) {
        const expected = previousBalance - withdrawal + deposit;
        if (Math.abs(expected - signedBalance) > BALANCE_TOLERANCE) {
          warnings.push(
            `Row ${serial}: balance does not chain (expected ${expected.toFixed(2)}). A transaction may be missing or rows may be out of order.`,
          );
        }
      } else {
        openingBalance = signedBalance + withdrawal - deposit;
      }
      previousBalance = signedBalance;
      closingBalance = signedBalance;
    }

    if (!firstDate || isoDate < firstDate) firstDate = isoDate;
    if (!lastDate || isoDate > lastDate) lastDate = isoDate;
    if (withdrawal > 0) totalWithdrawals = Math.round((totalWithdrawals + withdrawal) * 100) / 100;
    if (deposit > 0) totalDeposits = Math.round((totalDeposits + deposit) * 100) / 100;

    const commentSource = remark || `Row ${serial}`;
    const activityType = withdrawal > 0 ? "WITHDRAWAL" : "DEPOSIT";
    const amount = (withdrawal > 0 ? withdrawal : deposit).toFixed(2);
    let sourceId: string | undefined;
    if (options.refFromComment === "upi-tail" && remark) {
      const reference = referenceOf(remark);
      if (reference) {
        const seen = repeatedRefs.get(reference);
        const differs =
          seen !== undefined && (seen.lastType !== activityType || seen.lastAmount !== amount);
        const count = (seen?.count ?? 0) + 1;
        repeatedRefs.set(reference, { count, lastType: activityType, lastAmount: amount });
        if (seen === undefined || differs) sourceId = differs ? `${reference}#${count}` : reference;
      }
    }
    if (!sourceId) {
      // Content key: type|date|amount|comment, `#n` for exact repeats.
      const base = [activityType, isoDate, amount, commentSource].join("|");
      const count = (seenContent.get(base) ?? 0) + 1;
      seenContent.set(base, count);
      sourceId = `bank:${base}${count === 1 ? "" : `#${count}`}`;
    }
    rows.push({
      accountId: "",
      activityType,
      date: isoDate,
      currency: "INR",
      symbol: "",
      amount,
      comment: commentSource.slice(0, MAX_COMMENT),
      sourceRecordId: sourceId,
      isValid: true,
      isDraft: false,
    });
  }

  return {
    rows,
    warnings,
    transactionCount,
    firstDate,
    lastDate,
    openingBalance,
    closingBalance,
    totalWithdrawals,
    totalDeposits,
  };
}
