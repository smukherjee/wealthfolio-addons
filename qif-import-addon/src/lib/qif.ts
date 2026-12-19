import type { ActivityImport } from "@wealthfolio/addon-sdk";

/**
 * Preset: a bank-export QIF (MS Money / Quicken interchange) — one or more
 * `!Type:Bank` / `!Type:Cash` / `!Type:CCard` sections, each record a block of
 * flag lines ended by `^`:
 *
 *   !Type:Bank
 *   D01/07'2022        date: DD/MM'YYYY (apostrophe = year separator);
 *   T-9,999.99         amount: minus prefix or parentheses → negative
 *   MFull narration    memo
 *   PTruncated payee   payee
 *   LCategory          plain category or L[Account Name] = a transfer
 *   NCheck number      check or reference number
 *   Cx / Ux / X        cleared flag, status — ignored
 *   ^
 *
 * Dates are ambiguous day-first (Indian bank default) or month-first; the
 * order is inferred per run: any first component over 12 means day-first,
 * otherwise any second component over 12 means month-first, otherwise
 * day-first. Two-digit years read as 2000+.
 *
 * Mapping: positive amount → DEPOSIT, negative → WITHDRAWAL, zero → skipped
 * with a counted warning. A payee of exactly "Opening Balance" becomes a
 * DEPOSIT regardless of amount. A category wrapped in brackets maps to an
 * external TRANSFER_OUT / TRANSFER_IN (direction by amount sign) against the
 * named account. Every row carries a deterministic `sourceRecordId` content
 * key (type|date|amount|comment, `#2`… on in-file repeats) stored host-side as
 * `addon:<addon id>:<id>`: genuinely distinct same-day transactions that share
 * an amount and narration (differing check numbers survive via the comment)
 * keep their own rows, and re-importing the same file is a no-op.
 */

export interface ParsedQif {
  rows: ActivityImport[];
  warnings: string[];
  /** Number of `^`-terminated records seen, including skipped ones. */
  transactionCount: number;
  firstDate?: string;
  lastDate?: string;
  totalDeposits: number;
  totalWithdrawals: number;
  /** Records whose category was L[Account Name]. */
  transferCount: number;
  /** Records whose payee was exactly "Opening Balance". */
  openingBalanceRows: number;
  /** Which D-component order the whole run inferred. */
  dateOrder: "day-first" | "month-first";
  /** Records skipped for a missing or unreadable date or amount. */
  recordsWithoutDateOrAmount: number;
  /** First characters seen on lines outside the known QIF flags, chars only. */
  unknownLinePrefixes: string[];
}

const KNOWN_FLAGS = new Set(["D", "T", "P", "M", "L", "N", "C", "U", "X"]);

interface QifRecord {
  date?: string;
  amount?: string;
  payee?: string;
  memo?: string;
  number?: string;
  category?: string;
}

interface DateParts {
  first: number | null;
  second: number | null;
  third: number | null;
}

function splitDateComponents(raw: string): DateParts | null {
  const body = raw.trim();
  if (!body) return null;
  const parts = body.split(/[\/\-']/);
  if (parts.length !== 3) return null;
  const numbers = parts.map((part) => {
    const stripped = part.replace(/^'+|'+$/g, "").trim();
    return /^\d+$/.test(stripped) ? Number(stripped) : null;
  });
  return { first: numbers[0] ?? null, second: numbers[1] ?? null, third: numbers[2] ?? null };
}

/**
 * Day-first unless the data says otherwise: any date whose first component
 * exceeds 12 fixes day-first; else any second component over 12 fixes
 * month-first; otherwise the Indian bank default (day-first) stands.
 */
export function inferDateOrder(dates: string[]): "day-first" | "month-first" {
  let firstOver12 = false;
  let secondOver12 = false;
  for (const raw of dates) {
    const parts = splitDateComponents(raw);
    if (!parts) continue;
    if (parts.first !== null && parts.first > 12) firstOver12 = true;
    if (parts.second !== null && parts.second > 12) secondOver12 = true;
  }
  if (firstOver12) return "day-first";
  if (secondOver12) return "month-first";
  return "day-first";
}

/** QIF date to ISO; a leading/trailing apostrophe is the year separator. */
function parseQifDate(raw: string, order: "day-first" | "month-first"): string | null {
  const parts = splitDateComponents(raw);
  if (!parts) return null;
  const { first, second, third } = parts;
  if (first === null || second === null || third === null) return null;
  let day: number;
  let month: number;
  if (order === "day-first") {
    day = first;
    month = second;
  } else {
    day = second;
    month = first;
  }
  const yearRaw = third;
  const year = yearRaw < 100 ? 2000 + yearRaw : yearRaw;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** QIF amount: "9,999.99" or "T-9,999.99" style; minus prefix or parentheses → negative. */
function parseQifAmount(raw: string): number | null {
  let body = raw.replace(/[,\s₹]/g, "");
  if (!body) return null;
  let negative = false;
  if (body.startsWith("(") && body.endsWith(")")) {
    negative = true;
    body = body.slice(1, -1);
  }
  if (body.startsWith("-")) {
    negative = true;
    body = body.slice(1);
  }
  if (!body || !/^\d*\.?\d+$/.test(body)) return null;
  const value = Number(body);
  if (!Number.isFinite(value)) return null;
  return negative ? -value : value;
}

function collapseComment(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/**
 * The row comment: the record's N, P, M and L text in that order, separated by
 * a space. A check number of "-" (the "no number" placeholder some banks write)
 * is left out, and so is any payee, memo or category already contained in
 * another one, so a payee that is the memo cut short shows once. Nothing is cut
 * and no words are added.
 */
function commentFromFields(fields: { number: string; payee: string; memo: string; category: string }): string {
  const trimmedNumber = fields.number.trim();
  const number = trimmedNumber === "-" ? "" : trimmedNumber;
  const texts = [fields.payee, fields.memo, fields.category].filter(Boolean);
  const kept = texts.filter(
    (value, i) =>
      !texts.some(
        (other, j) =>
          j !== i &&
          (other.length > value.length || (other.length === value.length && j < i)) &&
          other.toLowerCase().includes(value.toLowerCase()),
      ),
  );
  const parts = [number, ...kept].filter((value, i, all) => value && all.indexOf(value) === i);
  return collapseComment(parts.join(" "));
}

export function parseQifText(text: string, presetCurrency: string): ParsedQif {
  const lines = text.split(/\r?\n/);

  const warnings: string[] = [];
  const unsupportedTypes: string[] = [];
  const unknownPrefixes = new Set<string>();
  let acceptedType = false;
  const records: QifRecord[] = [];
  let current: QifRecord | null = null;

  for (const line of lines) {
    const trimmedEnd = line.replace(/\s+$/, "");
    if (!trimmedEnd) continue;
    const flag = trimmedEnd[0];
    const value = trimmedEnd.slice(1);

    if (flag === "^") {
      if (current) {
        records.push(current);
        current = null;
      }
      continue;
    }
    if (flag === "!") {
      // Accept the bank/cash/credit-card sections; other !Type headers still
      // parse (their records map the same way) with a warning naming them.
      if (value.trim().startsWith("Type:")) {
        acceptedType = true;
        const type = value.trim().slice("Type:".length).trim();
        if (
          type !== "Bank" &&
          type !== "Cash" &&
          type !== "CCard" &&
          !unsupportedTypes.includes(type)
        ) {
          unsupportedTypes.push(type);
        }
      }
      continue;
    }
    if (!KNOWN_FLAGS.has(flag)) {
      unknownPrefixes.add(flag);
      continue;
    }
    if (!acceptedType) {
      // Field lines before any !Type header: tolerate them (some exporters
      // trim the header) rather than dropping the data.
      acceptedType = true;
    }
    current ??= {};
    switch (flag) {
      case "D":
        current.date = value;
        break;
      case "T":
        current.amount = value;
        break;
      case "P":
        current.payee = value;
        break;
      case "M":
        current.memo = value;
        break;
      case "L":
        current.category = value;
        break;
      case "N":
        current.number = value;
        break;
      default:
        break; // C cleared flag, U/X status — ignored
    }
  }
  if (current) records.push(current);

  const dateOrder = inferDateOrder(records.flatMap((record) => (record.date ? [record.date] : [])));

  const rows: ActivityImport[] = [];
  let zeroAmountRecords = 0;
  let unreadableRecords = 0;
  let transactionCount = 0;
  let transferCount = 0;
  let openingBalanceRows = 0;
  let totalDeposits = 0;
  let totalWithdrawals = 0;
  let firstDate: string | undefined;
  let lastDate: string | undefined;

  const trackDate = (date: string) => {
    if (!firstDate || date < firstDate) firstDate = date;
    if (!lastDate || date > lastDate) lastDate = date;
  };

  for (const record of records) {
    transactionCount += 1;

    const date = record.date !== undefined ? parseQifDate(record.date, dateOrder) : null;
    const amount = record.amount !== undefined ? parseQifAmount(record.amount) : null;
    if (date === null || amount === null) {
      // Counted only; record values are never reported anywhere.
      unreadableRecords += 1;
      continue;
    }

    const payee = (record.payee ?? "").trim();
    const memo = (record.memo ?? "").trim();
    const category = (record.category ?? "").trim();
    const number = (record.number ?? "").trim();

    const row: Omit<ActivityImport, "activityType" | "comment"> = {
      accountId: "",
      // Cash-only row: the host's ActivityImport requires this key to exist;
      // empty means no asset (activities_model.rs: `pub symbol: String`).
      symbol: "",
      date,
      currency: presetCurrency,
      amount: Math.abs(amount).toFixed(2),
      isValid: true,
      isDraft: false,
    };

    if (payee.toUpperCase() === "OPENING BALANCE") {
      openingBalanceRows += 1;
      rows.push({
        ...row,
        activityType: "DEPOSIT",
        comment: commentFromFields({ number, payee, memo, category }),
      });
      trackDate(date);
      totalDeposits = Math.round((totalDeposits + Math.abs(amount)) * 100) / 100;
      continue;
    }

    if (category.startsWith("[") && category.endsWith("]")) {
      // L[Account Name]: an external transfer against the named account.
      transferCount += 1;
      const direction = amount < 0 ? "TRANSFER_OUT" : "TRANSFER_IN";
      rows.push({
        ...row,
        activityType: direction,
        isExternal: true,
        comment: commentFromFields({ number, payee, memo, category }),
      });
      trackDate(date);
      continue;
    }

    if (amount === 0) {
      zeroAmountRecords += 1;
      continue;
    }
    const direction = amount > 0 ? "DEPOSIT" : "WITHDRAWAL";
    rows.push({
      ...row,
      activityType: direction,
      comment: commentFromFields({ number, payee, memo, category }),
    });
    trackDate(date);
    if (direction === "DEPOSIT") {
      totalDeposits = Math.round((totalDeposits + amount) * 100) / 100;
    } else {
      totalWithdrawals = Math.round((totalWithdrawals + Math.abs(amount)) * 100) / 100;
    }
  }

  // Deterministic content ids: the comment already carries the check number,
  // so genuinely distinct same-day amounts keep their own rows; a true repeat
  // of the same content gets a `#2`… suffix and imports too (the host scopes
  // id matching to (account, id)). Re-imports match by id and no-op.
  const seen = new Map<string, number>();
  for (const row of rows) {
    const base = [row.activityType, row.date, row.amount, row.comment ?? ""].join("|");
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    row.sourceRecordId = count === 1 ? `qif:${base}` : `qif:${base}#${count}`;
  }

  if (unsupportedTypes.length > 0) {
    warnings.push(
      `Parsed an unsupported QIF section header (${unsupportedTypes
        .map((t) => `!Type:${t}`)
        .join(", ")}); its records are included as bank-style transactions.`,
    );
  }
  if (zeroAmountRecords > 0) {
    warnings.push(`Skipped ${zeroAmountRecords} record(s) with a zero amount.`);
  }
  if (unreadableRecords > 0) {
    warnings.push(`Skipped ${unreadableRecords} record(s) missing a readable date or amount line.`);
  }
  if (unknownPrefixes.size > 0) {
    warnings.push(
      `Ignored ${unknownPrefixes.size} unknown record line prefix: ` +
        `${[...unknownPrefixes].sort().join(", ")}.`,
    );
  }

  return {
    rows,
    warnings,
    transactionCount,
    firstDate,
    lastDate,
    totalDeposits,
    totalWithdrawals,
    transferCount,
    openingBalanceRows,
    dateOrder,
    recordsWithoutDateOrAmount: unreadableRecords,
    unknownLinePrefixes: [...unknownPrefixes].sort(),
  };
}
