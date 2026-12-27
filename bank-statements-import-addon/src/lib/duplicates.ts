// Which statement rows the account already has. Wealthfolio's own check knows a
// row by the ID this addon gave it, so it misses the same transaction brought in
// by another importer or typed by hand. This one compares what the rows say.
import { swapDayMonth } from "./dates.ts";

export type Direction = "in" | "out";

export interface StoredRow {
  id: string;
  /** ISO date. */
  date: string;
  direction: Direction;
  amount: number;
  text: string;
}

export interface CandidateRow {
  date: string;
  direction: Direction;
  amount: number;
  text: string;
}

export interface StoredMatch {
  id: string;
  /** `duplicate` is left out unless asked for; `possible` only warns. */
  certainty: "duplicate" | "possible";
  message: string;
}

const OUT = new Set(["WITHDRAWAL", "TRANSFER_OUT", "FEE", "TAX", "BUY"]);
const IN = new Set(["DEPOSIT", "TRANSFER_IN", "DIVIDEND", "INTEREST", "CREDIT", "SELL"]);

/** Which way a row moves money; rows are often retyped to transfers or fees. */
export function directionOf(activityType: string): Direction | undefined {
  if (OUT.has(activityType)) return "out";
  return IN.has(activityType) ? "in" : undefined;
}

const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
const cents = (amount: number) => Math.round(amount * 100);
const references = (text: string) => new Set(text.replace(/\s*[\r\n]+/g, "").match(/\d{12,}/g) ?? []);

const DAY = 86_400_000;
/** Importers may store the value date, which is within a few days of the transaction's. */
const NEARBY_DAYS = [-1, 1, -2, 2, -3, 3];

const shiftDays = (date: string, days: number): string | null => {
  const time = Date.parse(`${date}T00:00:00Z`);
  return Number.isNaN(time) ? null : new Date(time + days * DAY).toISOString().slice(0, 10);
};

const shareReference = (a: string, b: string): boolean => {
  const known = references(b);
  return [...references(a)].some((reference) => known.has(reference));
};

/** The same narration, also when one importer cut it short, or a shared bank reference. */
export function sameNarration(a: string, b: string): boolean {
  const [x, y] = [plain(a), plain(b)];
  if (!x || !y) return false;
  if (x === y) return true;
  const [short, long] = x.length < y.length ? [x, y] : [y, x];
  if (short.length >= 12 && long.includes(short)) return true;
  return shareReference(a, b);
}

/** One match per row at most, and each stored row answers for one row only. */
export function matchStored(rows: CandidateRow[], stored: StoredRow[]): Array<StoredMatch | undefined> {
  const matches: Array<StoredMatch | undefined> = rows.map(() => undefined);
  const free = new Map<string, StoredRow[]>();
  const keyOf = (date: string, row: { direction: Direction; amount: number }) =>
    `${date}|${row.direction}|${cents(row.amount)}`;
  for (const row of stored) {
    const key = keyOf(row.date, row);
    free.set(key, [...(free.get(key) ?? []), row]);
  }
  const take = (key: string, test: (row: StoredRow) => boolean): StoredRow | undefined => {
    const bucket = free.get(key);
    const at = bucket?.findIndex(test) ?? -1;
    return at < 0 ? undefined : bucket!.splice(at, 1)[0];
  };
  const pass = (
    dateOf: (row: CandidateRow) => string | null,
    test: (row: CandidateRow, stored: StoredRow) => boolean,
    result: (found: StoredRow) => Omit<StoredMatch, "id">,
  ) => {
    rows.forEach((row, i) => {
      const date = matches[i] ? null : dateOf(row);
      const found = date ? take(keyOf(date, row), (candidate) => test(row, candidate)) : undefined;
      if (found) matches[i] = { id: found.id, ...result(found) };
    });
  };

  pass(
    (row) => row.date,
    (row, candidate) => plain(row.text) === plain(candidate.text) && plain(row.text) !== "",
    () => ({ certainty: "duplicate", message: "This account already has this transaction." }),
  );
  pass(
    (row) => row.date,
    (row, candidate) => sameNarration(row.text, candidate.text),
    () => ({ certainty: "duplicate", message: "This account already has this transaction." }),
  );
  pass(
    (row) => {
      const swapped = swapDayMonth(row.date);
      return swapped === row.date ? null : swapped;
    },
    (row, candidate) => sameNarration(row.text, candidate.text),
    (found) => ({
      certainty: "duplicate",
      message: `Already imported on ${found.date}, with day and month swapped. To correct it, delete that one and import this row.`,
    }),
  );
  for (const days of NEARBY_DAYS) {
    pass(
      (row) => shiftDays(row.date, days),
      (row, candidate) => shareReference(row.text, candidate.text),
      (found) => ({
        certainty: "duplicate",
        message: `This account already has this transaction, dated ${found.date}.`,
      }),
    );
  }
  pass(
    (row) => row.date,
    () => true,
    (found) => ({
      certainty: "possible",
      message: `The account has another transaction of the same amount on this date${found.text ? ", with a different description" : ""}.`,
    }),
  );
  // The same words with no reference can be two payments, such as cash taken out
  // on two days running, so these only warn.
  for (const days of NEARBY_DAYS) {
    pass(
      (row) => shiftDays(row.date, days),
      (row, candidate) => sameNarration(row.text, candidate.text),
      (found) => ({
        certainty: "possible",
        message: `The account has the same amount and description on ${found.date}.`,
      }),
    );
  }
  return matches;
}
