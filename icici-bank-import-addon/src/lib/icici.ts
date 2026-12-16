import type { ActivityImport } from "@wealthfolio/addon-sdk";
import * as XLSX from "xlsx";

/**
 * Preset: the ICICI "Op transaction history" export (CSV or Excel), a
 * JasperReports report whose transaction table carries these columns
 * (by header name, order-independent):
 *   S No. | Value Date | Transaction Date | Cheque Number |
 *   Transaction Remarks | Withdrawal Amount(INR) | Deposit Amount(INR) | Balance(INR)
 *
 * The Excel variant adds a statement preamble above the table, a legend
 * below it, and pushes long UPI remarks onto their own wrapped grid row —
 * all handled below. Dates are DD/MM/YY(YY). Withdrawal and deposit are
 * separate columns; the running balance verifies that no rows were skipped
 * between entries. The remark is a UPI narration whose last path segment is
 * a unique transaction id — used as `sourceRecordId`, the strongest dedupe
 * key Wealthfolio supports (one row per account+id can ever exist, values
 * may differ).
 */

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
const MAX_COMMENT = 120;

function normalizeHeader(header: string): string {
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

/** DD/MM/YY or DD/MM/YYYY to ISO; the export's two-digit year is 2000+. */
function toIsoDate(value: string): string | null {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(value.trim());
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const yearRaw = Number(match[3]);
  const year = yearRaw < 100 ? 2000 + yearRaw : yearRaw;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Excel date serial (days since 1899-12-30) to ISO; 25569 = 1970-01-01. */
function serialToIso(serial: number): string {
  return new Date(Math.round((serial - 25569) * 86400000)).toISOString().slice(0, 10);
}

/** Date-column value: DD/MM text, a real Excel serial number, or nothing. */
function toIsoDateCell(raw: string): string | null {
  const iso = toIsoDate(raw);
  if (iso) return iso;
  const serial = Number(raw);
  if (Number.isInteger(serial) && serial >= 20000 && serial <= 80000) return serialToIso(serial);
  return null;
}

/** Indian format: comma thousands separator, dot decimals. Tolerates ₹. */
function toNumber(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  const cleaned = String(raw).replace(/[,\s₹]/g, "");
  if (!cleaned) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

/** "UPI/BOTTLE LAB/..." → "BOTTLE LAB"; anything else → the remark itself. */
function counterpartyOf(remark: string): string {
  if (!remark.startsWith("UPI/")) return remark;
  const parts = remark
    .split("/")
    .map((p) => p.trim())
    .filter(Boolean);
  return parts[1] ?? remark;
}

/** The UPI narration's last path segment is the transaction id (e.g. ICI2cbc...). */
function referenceOf(remark: string): string | undefined {
  const index = remark.lastIndexOf("/");
  const tail = index >= 0 ? remark.slice(index + 1).trim() : "";
  return tail.length >= 6 ? tail : undefined;
}

/**
 * Normalize one spreadsheet cell to the text form the CSV path produces.
 * Remarks are left untrimmed so a wrapped remark re-joins exactly where the
 * report split it (mid-word or after a space); consumers trim as needed.
 * Date-only cells arrive as UTC midnights, so their UTC parts are exact.
 */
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

export function parseIciciStatement(text: string, presetCurrency: string): ParsedStatement {
  const grid = text.split(/\r?\n/).map((line) => splitCsvLine(line));
  return parseIciciGrid(grid, presetCurrency);
}

/** Entry point for picked files: spreadsheets through SheetJS, everything else as CSV text. */
export async function parseStatementFile(
  file: File,
  presetCurrency: string,
): Promise<ParsedStatement> {
  if (/\.(xls|xlsx|xlsm)$/i.test(file.name)) {
    const data = new Uint8Array(await file.arrayBuffer());
    const workbook = XLSX.read(data, { type: "array", cellDates: true });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    if (!sheet) throw new Error("The workbook has no sheets to import.");
    const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: "" });
    return parseIciciGrid(grid, presetCurrency);
  }
  return parseIciciStatement(await file.text(), presetCurrency);
}

/**
 * Core parser: a grid of cells (CSV lines or a SheetJS worksheet) turned into
 * activity rows. Folds JasperReports-wrap remarks — a row carrying only a
 * remark and no serial/date continues the transaction above it — before the
 * balance chain is checked, so wrapped narrations keep their transaction id.
 */
export function parseIciciGrid(rawGrid: unknown[][], presetCurrency: string): ParsedStatement {
  const grid = rawGrid.map((row) => (Array.isArray(row) ? row.map(cellToText) : []));

  // Sniff the header row: the one naming all three money columns. Scanned over
  // 50 rows because the Excel export sits under a statement-information preamble.
  let headerIndex = -1;
  for (let i = 0; i < Math.min(grid.length, 50); i += 1) {
    const headers = grid[i].map(normalizeHeader);
    if (
      headers.includes("transactionremarks") &&
      headers.includes("withdrawalamountinr") &&
      headers.includes("depositamountinr")
    ) {
      headerIndex = i;
      break;
    }
  }
  if (headerIndex === -1) {
    throw new Error(
      "This does not look like an Op transaction-history export (" +
        'no "Transaction Remarks" / "Withdrawal Amount(INR)" header row found).',
    );
  }

  const headers = grid[headerIndex].map(normalizeHeader);
  const column = (...names: string[]): number =>
    headers.findIndex((header) => names.includes(header));
  const colDate = column("transactiondate") >= 0 ? column("transactiondate") : column("valuedate");
  const colWithdrawal = column("withdrawalamountinr");
  const colDeposit = column("depositamountinr");
  const colRemarks = column("transactionremarks");
  const colBalance = column("balanceinr");
  const colSerial = column("sno");
  if (colDate === -1 || colWithdrawal === -1 || colDeposit === -1 || colRemarks === -1) {
    throw new Error("Required statement columns (date, withdrawal, deposit, remarks) are missing.");
  }

  // Fold rows into logical transactions, merging wrapped-remark continuations.
  const records: string[][] = [];
  for (let i = headerIndex + 1; i < grid.length; i += 1) {
    const cells = grid[i];
    const dateText = (cells[colDate] ?? "").trim();
    const serial = colSerial >= 0 ? (cells[colSerial] ?? "").trim() : "";
    const remark = (cells[colRemarks] ?? "").trim();
    if (!dateText && !serial && remark && records.length > 0) {
      // Continuation of the previous transaction's narration, mid-word or not:
      // concatenate exactly (an earlier trailing space survives cellToText).
      const previous = records[records.length - 1];
      previous[colRemarks] = (previous[colRemarks] ?? "") + remark;
      continue;
    }
    records.push(cells);
  }

  const rows: ActivityImport[] = [];
  const warnings: string[] = [];
  // UPI references are not unique by themselves: the bank can stamp one id on
  // a debit and its reversal. Differing repeats get a deterministic `#n`
  // suffix so both movements import; the first occurrence keeps the bare id.
  const repeatedRefs = new Map<string, { count: number; lastType: string; lastAmount: string }>();
  let transactionCount = 0;
  let totalWithdrawals = 0;
  let totalDeposits = 0;
  let previousBalance: number | null = null;
  let openingBalance: number | undefined;
  let closingBalance: number | undefined;
  let firstDate: string | undefined;
  let lastDate: string | undefined;

  for (const cells of records) {
    const dateRaw = (cells[colDate] ?? "").trim();
    if (!dateRaw) continue; // the export pads the grid with empty rows

    transactionCount += 1;
    const isoDate = toIsoDateCell(dateRaw);
    if (!isoDate) {
      warnings.push(`Row ${transactionCount}: unrecognized date "${dateRaw}", skipped.`);
      continue;
    }

    const withdrawal = toNumber(cells[colWithdrawal] ?? "") ?? 0;
    const deposit = toNumber(cells[colDeposit] ?? "") ?? 0;
    const balance = colBalance >= 0 ? toNumber(cells[colBalance] ?? "") : null;
    const remark = (cells[colRemarks] ?? "").trim();
    const serial = colSerial >= 0 ? (cells[colSerial] ?? "").trim() : String(transactionCount);

    if (withdrawal === 0 && deposit === 0) continue; // memo rows move no money
    if (withdrawal > 0 && deposit > 0) {
      warnings.push(
        `Row ${serial}: both a withdrawal (${withdrawal}) and deposit (${deposit}); ` +
          "treated as a withdrawal. Check this one after import.",
      );
    }

    if (balance !== null) {
      if (previousBalance !== null) {
        const expected = previousBalance - withdrawal + deposit;
        if (Math.abs(expected - balance) > BALANCE_TOLERANCE) {
          warnings.push(
            `Row ${serial}: balance does not chain (expected ${expected.toFixed(2)}, ` +
              `statement shows ${balance.toFixed(2)}). This export can list same-day rows ` +
              "out of balance order, or a transaction may be missing in between.",
          );
        }
      } else {
        openingBalance = balance + withdrawal - deposit;
      }
      previousBalance = balance;
      closingBalance = balance;
    }

    if (!firstDate || isoDate < firstDate) firstDate = isoDate;
    if (!lastDate || isoDate > lastDate) lastDate = isoDate;
    if (withdrawal > 0) totalWithdrawals += withdrawal;
    if (deposit > 0) totalDeposits += deposit;

    const counterparty = counterpartyOf(remark);
    const reference = referenceOf(remark);
    const activityType = withdrawal > 0 ? "WITHDRAWAL" : "DEPOSIT";
    const amount = (withdrawal > 0 ? withdrawal : deposit).toFixed(2);
    let dedupeId = reference;
    if (dedupeId !== undefined) {
      const seen = repeatedRefs.get(dedupeId);
      const differs =
        seen !== undefined && (seen.lastType !== activityType || seen.lastAmount !== amount);
      const count = (seen?.count ?? 0) + 1;
      repeatedRefs.set(dedupeId, { count, lastType: activityType, lastAmount: amount });
      if (differs) dedupeId = `${dedupeId}#${count}`;
    }
    rows.push({
      accountId: "",
      activityType,
      date: isoDate,
      currency: presetCurrency,
      // Cash-only row: the host's ActivityImport requires this key to exist;
      // empty means no asset (activities_model.rs: `pub symbol: String`).
      symbol: "",
      amount,
      comment: counterparty.slice(0, MAX_COMMENT),
      sourceRecordId: dedupeId,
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
