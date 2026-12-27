// The rows of the Review step: what will be imported, and what is wrong with it.
import type { ActivityImport } from "@wealthfolio/addon-sdk";
import { isoOf } from "./dates.ts";
import type { StatementRow } from "./engine.ts";

export type DraftStatus = "valid" | "warning" | "error" | "duplicate" | "skipped";
export type CashActivityType = (typeof CASH_TYPES)[number];

export const CASH_TYPES = [
  "DEPOSIT",
  "WITHDRAWAL",
  "TRANSFER_IN",
  "TRANSFER_OUT",
  "INTEREST",
  "FEE",
  "TAX",
  "CREDIT",
] as const;
export const CREDIT_CARD_TYPES = ["WITHDRAWAL", "TRANSFER_IN", "TRANSFER_OUT", "CREDIT", "FEE", "INTEREST"] as const;

const TYPE_LABELS: Record<CashActivityType, string> = {
  DEPOSIT: "Deposit",
  WITHDRAWAL: "Withdrawal",
  TRANSFER_IN: "Transfer In",
  TRANSFER_OUT: "Transfer Out",
  INTEREST: "Interest",
  FEE: "Fee",
  TAX: "Tax",
  CREDIT: "Credit",
};

export const typeLabel = (type: string): string => TYPE_LABELS[type as CashActivityType] ?? type;

export interface Messages {
  [column: string]: string[];
}

export interface Draft {
  /** Position in the statement, from 0; the row number shown is one more. */
  rowIndex: number;
  /** ISO date, or empty when the statement's date could not be read. */
  activityDate: string;
  accountId: string;
  activityType: string;
  amount: string;
  currency: string;
  payee: string;
  /** The bank's narration. */
  description: string;
  /** The user's own note. */
  comment: string;
  sourceRecordId: string;
  source: Pick<StatementRow, "dateError" | "amountError" | "warnings">;
  status: DraftStatus;
  errors: Messages;
  warnings: Messages;
  skipReason?: string;
  duplicateOfId?: string;
  duplicateOfLine?: number;
  duplicateMessage?: string;
  forceImport?: boolean;
}

/** Bank statements this addon reads are in rupees. */
export const STATEMENT_CURRENCY = "INR";

const CARD_PAYMENT = /payment|received|autopay|thank you/i;

/** A credit card has no deposits: money in is a payment of the bill, or a refund. */
function typeFor(row: StatementRow, accountType: string | undefined): string {
  if (accountType !== "CREDIT_CARD" || row.activityType === "WITHDRAWAL") return row.activityType;
  return CARD_PAYMENT.test(row.narration) || row.mode ? "TRANSFER_IN" : "CREDIT";
}

export function draftsFrom(
  rows: StatementRow[],
  account: { id: string; accountType?: string },
  excluded: ReadonlySet<number>,
  today: string,
): Draft[] {
  return rows.map((row, rowIndex) => {
    const draft: Draft = {
      rowIndex,
      activityDate: row.date ?? "",
      accountId: account.id,
      activityType: typeFor(row, account.accountType),
      amount: row.amount,
      currency: STATEMENT_CURRENCY,
      payee: row.payee ?? "",
      description: row.narration,
      comment: "",
      sourceRecordId: row.sourceRecordId,
      source: { dateError: row.dateError, amountError: row.amountError, warnings: row.warnings },
      status: "valid",
      errors: {},
      warnings: {},
    };
    return excluded.has(row.line) ? { ...draft, status: "skipped", skipReason: "Manual" } : validateDraft(draft, today);
  });
}

const isDate = (text: string): boolean => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  return !!m && isoOf(Number(m[1]), Number(m[2]), Number(m[3])) !== null;
};

/** Checks one row on its own; the result of an earlier duplicate check is dropped. */
export function validateDraft(draft: Draft, today: string): Draft {
  const errors: Messages = {};
  const warnings: Messages = {};
  if (!isDate(draft.activityDate)) errors.activityDate = [draft.source.dateError ?? "Enter a date."];
  else if (draft.activityDate.slice(0, 10) > today) warnings.activityDate = ["The date is in the future."];
  if (!(Number(draft.amount) > 0)) errors.amount = ["Enter an amount above zero."];
  else if (draft.source.amountError) errors.amount = [draft.source.amountError];
  if (!draft.activityType) errors.activityType = ["Choose a type."];
  if (!draft.accountId) errors.accountId = ["Choose an account."];
  if (draft.source.warnings.length) warnings._statement = draft.source.warnings;
  const status = hasMessages(errors) ? "error" : hasMessages(warnings) ? "warning" : "valid";
  return {
    ...draft,
    errors,
    warnings,
    status,
    skipReason: undefined,
    duplicateOfId: undefined,
    duplicateOfLine: undefined,
    duplicateMessage: undefined,
    forceImport: undefined,
  };
}

export const hasMessages = (messages: Messages): boolean => Object.values(messages).some((list) => list.length > 0);

/** An edit in the grid. Setting the type or amount settles a row that had two amounts. */
export function editDraft(draft: Draft, updates: Partial<Draft>, today: string): Draft {
  const settled = "amount" in updates || "activityType" in updates;
  const next: Draft = {
    ...draft,
    ...updates,
    source: settled ? { ...draft.source, amountError: undefined } : draft.source,
  };
  return draft.status === "skipped" ? next : validateDraft(next, today);
}

export function toImport(draft: Draft): ActivityImport {
  return {
    accountId: draft.accountId,
    activityType: draft.activityType as ActivityImport["activityType"],
    date: draft.activityDate.slice(0, 10),
    amount: draft.amount,
    currency: draft.currency,
    symbol: "",
    description: draft.description || undefined,
    payee: draft.payee.trim().slice(0, 200) || undefined,
    comment: draft.comment.trim() || undefined,
    sourceRecordId: draft.sourceRecordId,
    lineNumber: draft.rowIndex + 1,
    forceImport: draft.forceImport || undefined,
    isValid: true,
    isDraft: false,
  };
}

/** A duplicate goes in only when the user chose "import anyway". */
export const willImport = (draft: Draft): boolean =>
  draft.status === "valid" || draft.status === "warning" || (draft.status === "duplicate" && !!draft.forceImport);

export interface DraftCounts {
  all: number;
  toImport: number;
  valid: number;
  warning: number;
  error: number;
  duplicate: number;
  skipped: number;
  forced: number;
  byType: Array<[string, number]>;
}

export function countDrafts(drafts: Draft[]): DraftCounts {
  const counts = { all: drafts.length, toImport: 0, valid: 0, warning: 0, error: 0, duplicate: 0, skipped: 0, forced: 0 };
  const types = new Map<string, number>();
  for (const draft of drafts) {
    counts[draft.status] += 1;
    if (draft.status === "duplicate" && draft.forceImport) counts.forced += 1;
    if (!willImport(draft)) continue;
    counts.toImport += 1;
    types.set(draft.activityType, (types.get(draft.activityType) ?? 0) + 1);
  }
  return { ...counts, byType: [...types].sort((a, b) => b[1] - a[1]) };
}
