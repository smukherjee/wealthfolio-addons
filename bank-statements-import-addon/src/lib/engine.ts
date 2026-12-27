// A statement grid and its column map to transactions. Bank profiles and saved
// templates both resolve to the same map, so one loop serves every bank.
import { readDateColumn, type DateFormat } from "./dates.ts";
import { joinWrapped, readNarration } from "./narration.ts";
import type { PaymentMode } from "./bank.ts";
import type { Grid } from "./read.ts";

/** Statement fields a column can hold. */
export type StatementField =
  | "date"
  | "withdrawal"
  | "deposit"
  | "amount"
  | "direction"
  | "narration"
  | "balance"
  | "serial";

/** The grid column of each mapped field. */
export type ColumnMap = Partial<Record<StatementField, number>>;

export interface ParseOptions {
  /** First grid row to parse; everything above is preamble. */
  startRow: number;
  /** One past the last grid row to parse. */
  endRow?: number;
  /** A row with only a narration continues the row above it (ICICI). */
  fold: boolean;
  /** Take the record ID from the end of a UPI narration (ICICI). */
  upiTailId: boolean;
  dateFormat: DateFormat;
  /** ISO date; statement dates are not in the future. */
  today: string;
}

export type CashType = "WITHDRAWAL" | "DEPOSIT";

export interface StatementRow {
  /** Row number in the file, from 1. */
  line: number;
  /** The row as the file has it. */
  cells: string[];
  dateText: string;
  date: string | null;
  activityType: CashType;
  /** Positive, with two decimals. */
  amount: string;
  narration: string;
  payee?: string;
  mode?: PaymentMode;
  reference?: string;
  balance?: number;
  sourceRecordId: string;
  /** What the file itself has wrong: an unreadable date, or two amounts. */
  dateError?: string;
  amountError?: string;
  warnings: string[];
}

export interface BalanceCheck {
  opening: number;
  closing: number;
  /** Rows whose balance does not follow from the row before. */
  breaks: number;
}

export interface ParsedStatement {
  rows: StatementRow[];
  warnings: string[];
  dateOrder: "DMY" | "MDY";
  balance?: BalanceCheck;
}

const BALANCE_TOLERANCE = 0.005;
/** Part of the content ID, so it must not change. */
const MAX_NARRATION = 500;
const FOOTER = /\b(statement summary|end of statement|generated (on|by)|legends?|computer generated|disclaimer|grand total)\b/i;

const SUMMARY = /\b(total|balance|brought forward|carried forward|b\/f|c\/f)\b/i;

export function normalizeHeader(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Reads `1,23,456.78`, `₹500`, `(500.00)`, `500.00 Dr` and `500 (Cr)`. */
export function toNumber(raw: string | undefined): number | null {
  let text = (raw ?? "")
    .replace(/^=/, "")
    .replace(/[\s\u00a0]*\(?[CD]r\.?\)?$/i, "")
    .replace(/^(INR|Rs\.?)/i, "")
    .replace(/[,\s\u00a0₹"]/g, "");
  const bracketed = /^\((.+)\)$/.exec(text);
  if (bracketed) text = `-${bracketed[1]}`;
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(text)) return null;
  return Number(text);
}

/** A running balance: `Dr` means overdrawn. */
function toBalance(raw: string | undefined): number | null {
  const value = toNumber(raw);
  return value !== null && /Dr\.?\)?$/i.test((raw ?? "").trim()) ? -value : value;
}

/** The bank's transaction ID at the end of an ICICI UPI narration. */
export function upiTailOf(narration: string): string | undefined {
  const at = narration.lastIndexOf("/");
  const tail = at < 0 ? "" : narration.slice(at + 1).trim();
  // Remarks also end up last ("…/RENT MONTHLY"); they repeat every month.
  return /^[A-Za-z0-9]{12,}$/.test(tail) && (tail.match(/\d/g)?.length ?? 0) >= 8 ? tail : undefined;
}

interface RawRow {
  line: number;
  cells: string[];
}

interface Money {
  withdrawal: number;
  deposit: number;
}

function moneyOf(cells: string[], columns: ColumnMap): Money {
  const read = (index: number | undefined) => (index === undefined ? 0 : (toNumber(cells[index]) ?? 0));
  if (columns.amount === undefined) {
    return { withdrawal: Math.abs(read(columns.withdrawal)), deposit: Math.abs(read(columns.deposit)) };
  }
  const value = read(columns.amount);
  const mark = columns.direction === undefined ? "" : (cells[columns.direction] ?? "").trim();
  const suffix = /\(?([CD])r\.?\)?$/i.exec((cells[columns.amount] ?? "").trim())?.[1] ?? "";
  const side = mark || suffix;
  const out = side ? /^(d|w)/i.test(side) : value < 0;
  return out ? { withdrawal: Math.abs(value), deposit: 0 } : { withdrawal: 0, deposit: Math.abs(value) };
}

interface BalanceStep {
  /** Rows of one day may be listed in any order. */
  day: string;
  change: number;
  balance: number;
}

/**
 * Positions whose balance doesn't follow from the one before. Banks sometimes list
 * a day's rows out of order (ICICI puts both sides of a branch transfer the wrong
 * way round), so within a day any row that continues the chain may come next.
 */
export function chainBreaks(steps: BalanceStep[]): { breaks: number[]; closing: number | undefined } {
  const breaks: number[] = [];
  let previous: number | undefined;
  for (let start = 0; start < steps.length; ) {
    let end = start + 1;
    while (end < steps.length && steps[end].day === steps[start].day) end += 1;
    const left = Array.from({ length: end - start }, (_, i) => start + i);
    while (left.length > 0) {
      const before = previous;
      const follows = (i: number) =>
        before === undefined || Math.abs(before + steps[i].change - steps[i].balance) <= BALANCE_TOLERANCE;
      const at = left.findIndex(follows);
      const [next] = left.splice(Math.max(at, 0), 1);
      if (at < 0) breaks.push(next);
      previous = steps[next].balance;
    }
    start = end;
  }
  return { breaks, closing: previous };
}

function balanceBreaks(rows: RawRow[], columns: ColumnMap): number {
  let previous: number | null = null;
  let breaks = 0;
  for (const { cells } of rows) {
    const balance = toBalance(cells[columns.balance!]);
    if (balance === null) continue;
    const { withdrawal, deposit } = moneyOf(cells, columns);
    if (previous !== null && Math.abs(previous - withdrawal + deposit - balance) > BALANCE_TOLERANCE) breaks += 1;
    previous = balance;
  }
  return breaks;
}

/** The table's rows: wrapped narrations joined, preamble and footer left out. */
function tableRows(grid: Grid, columns: ColumnMap, options: ParseOptions): RawRow[] {
  const rows: RawRow[] = [];
  const header = (grid[options.startRow - 1] ?? []).map(normalizeHeader).join("|");
  const end = Math.min(options.endRow ?? grid.length, grid.length);
  for (let i = options.startRow; i < end; i += 1) {
    const cells = [...(grid[i] ?? [])];
    if (!cells.some((cell) => cell.trim())) continue;
    const at = (index: number | undefined) => (index === undefined ? "" : (cells[index] ?? "").trim());
    const date = at(columns.date);
    if (!/\d/.test(date) && FOOTER.test(cells.join(" "))) break;
    // Another table's header under this one, such as a list of tax deducted. The
    // same header again is only a page break.
    const names = cells.map(normalizeHeader);
    const isHeader = names.filter(Boolean).length >= 3 && normalizeHeader(date) && !/\d/.test(cells.join(""));
    if (isHeader && names.join("|") !== header) break;
    const { withdrawal, deposit } = moneyOf(cells, columns);
    const last = rows.at(-1);
    if (options.fold && !date && !at(columns.serial) && at(columns.narration) && !withdrawal && !deposit && last) {
      last.cells[columns.narration!] = (last.cells[columns.narration!] ?? "") + at(columns.narration);
      continue;
    }
    // Rules such as `*****`, repeated headers and lines that move no money.
    if (!withdrawal && !deposit) continue;
    // Totals under or between pages. Any other undated money is an error to fix.
    if (!/\d/.test(date) && (!at(columns.narration) || SUMMARY.test(cells.join(" ")))) continue;
    rows.push({ line: i + 1, cells });
  }
  return rows;
}

export function parseStatement(grid: Grid, columns: ColumnMap, options: ParseOptions): ParsedStatement {
  const warnings: string[] = [];
  const raw = tableRows(grid, columns, options);

  // Many banks list the newest row first; the balances show which way it runs.
  if (columns.balance !== undefined) {
    const forward = balanceBreaks(raw, columns);
    if (forward > 0 && balanceBreaks([...raw].reverse(), columns) < forward) raw.reverse();
  }

  const column = readDateColumn(
    raw.map(({ cells }) => cells[columns.date ?? -1] ?? ""),
    options.dateFormat,
    options.today,
  );
  warnings.push(...column.warnings);

  const usedIds = new Map<string, number>();
  const takeId = (base: string): string => {
    const count = (usedIds.get(base) ?? 0) + 1;
    usedIds.set(base, count);
    return count === 1 ? base : `${base}#${count}`;
  };

  const steps: Array<BalanceStep & { index: number }> = [];
  const rows = raw.map(({ line, cells }, index): StatementRow => {
    const dateText = (cells[columns.date ?? -1] ?? "").trim();
    const date = column.dates[index];
    const { withdrawal, deposit } = moneyOf(cells, columns);
    const activityType: CashType = withdrawal > 0 ? "WITHDRAWAL" : "DEPOSIT";
    const amount = (withdrawal || deposit).toFixed(2);
    const text = columns.narration === undefined ? "" : (cells[columns.narration] ?? "").trim();
    const serial = columns.serial === undefined ? "" : (cells[columns.serial] ?? "").trim();
    const rowBalance = columns.balance === undefined ? null : toBalance(cells[columns.balance]);
    if (rowBalance !== null) {
      steps.push({ index, day: date ?? dateText, change: deposit - withdrawal, balance: rowBalance });
    }

    const narration = text.slice(0, MAX_NARRATION);
    const tail = options.upiTailId ? upiTailOf(text) : undefined;
    // The ID uses the narration exactly as earlier versions stored it.
    const content = `bank:${activityType}|${date ?? dateText}|${amount}|${text || `Row ${serial || index + 1}`}`;
    const read = readNarration(text);
    return {
      line,
      cells,
      dateText,
      date,
      activityType,
      amount,
      narration: joinWrapped(narration),
      payee: read.payee,
      mode: read.mode,
      reference: read.reference ?? tail,
      balance: rowBalance ?? undefined,
      sourceRecordId: takeId(tail ?? content),
      dateError: date ? undefined : dateText ? `"${dateText}" is not a date.` : "The date is missing.",
      amountError:
        withdrawal > 0 && deposit > 0
          ? "The row has both a withdrawal and a deposit. Set the type and amount."
          : undefined,
      warnings: [],
    };
  });

  const chain = chainBreaks(steps);
  for (const at of chain.breaks) {
    rows[steps[at].index].warnings.push("The balance doesn't follow from the row before. A row may be missing.");
  }
  const balance =
    chain.closing === undefined
      ? undefined
      : { opening: steps[0].balance - steps[0].change, closing: chain.closing, breaks: chain.breaks.length };

  return { rows, warnings, dateOrder: column.order, balance };
}
