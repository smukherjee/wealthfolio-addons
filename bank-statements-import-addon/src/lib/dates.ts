// Statement dates. A column is read as a whole: `05/12/2026` alone does not say
// whether the day or the month comes first, but its neighbours usually do.

export type DateFormat = "auto" | "DMY" | "MDY" | "YMD";

export const DATE_FORMAT_OPTIONS: ReadonlyArray<{ value: DateFormat; label: string }> = [
  { value: "auto", label: "Auto-detect" },
  { value: "DMY", label: "DD/MM/YYYY — 01/05/2026" },
  { value: "MDY", label: "MM/DD/YYYY — 05/01/2026" },
  { value: "YMD", label: "YYYY-MM-DD — 2026-05-01" },
];

export interface DateColumn {
  /** ISO date per input value; null where the text is not a date. */
  dates: Array<string | null>;
  order: "DMY" | "MDY";
  warnings: string[];
}

type Token =
  | { kind: "fixed"; iso: string | null; real: boolean }
  | { kind: "numeric"; a: number; b: number; year: number };

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const TIME = String.raw`(?:[\sT,]+\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?\s*(?:[ap]m)?(?:Z|[+-]\d{2}:?\d{2})?)?$`;
const NUMERIC = new RegExp(String.raw`^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})${TIME}`, "i");
const YEAR_FIRST = new RegExp(String.raw`^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})${TIME}`, "i");
const DAY_NAME = new RegExp(String.raw`^(\d{1,2})[-/. ]*([a-z]{3,9})[-/., ]*(\d{4}|\d{2})${TIME}`, "i");
const NAME_DAY = new RegExp(String.raw`^([a-z]{3,9})[-/. ]*(\d{1,2})[-/., ]+(\d{4}|\d{2})${TIME}`, "i");

const fullYear = (text: string): number => (text.length === 2 ? 2000 + Number(text) : Number(text));

/** ISO date, or null when the calendar has no such day. */
export function isoOf(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (year < 1900 || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

/** An Excel serial number: days since 30 Dec 1899, or 1 Jan 1904 in old Mac files. */
export const isoOfSerial = (serial: number, date1904 = false): string =>
  new Date((Math.floor(serial) - 25569 + (date1904 ? 1462 : 0)) * 86_400_000).toISOString().slice(0, 10);

const monthOf = (name: string): number =>
  MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;

function tokenOf(raw: string): Token | null {
  // Some exports put `=` first to stop spreadsheets reading a formula.
  const text = raw.trim().replace(/^[='"]+|["']+$/g, "").trim();
  let m = NUMERIC.exec(text);
  if (m) return { kind: "numeric", a: Number(m[1]), b: Number(m[2]), year: fullYear(m[3]) };
  m = YEAR_FIRST.exec(text);
  if (m) return { kind: "fixed", iso: isoOf(Number(m[1]), Number(m[2]), Number(m[3])), real: true };
  m = DAY_NAME.exec(text);
  if (m && monthOf(m[2])) {
    return { kind: "fixed", iso: isoOf(fullYear(m[3]), monthOf(m[2]), Number(m[1])), real: false };
  }
  m = NAME_DAY.exec(text);
  if (m && monthOf(m[1])) {
    return { kind: "fixed", iso: isoOf(fullYear(m[3]), monthOf(m[1]), Number(m[2])), real: false };
  }
  // A date cell that lost its format is left as its Excel serial number.
  const serial = Number(text);
  if (/^\d{5}$/.test(text) && serial >= 20000 && serial <= 80000) {
    return { kind: "fixed", iso: isoOfSerial(serial), real: true };
  }
  return null;
}

/** Whether the text reads as a date in some order. */
export const looksLikeDate = (raw: string): boolean => {
  const token = tokenOf(raw);
  if (!token) return false;
  if (token.kind === "fixed") return token.iso !== null;
  return !!(isoOf(token.year, token.b, token.a) ?? isoOf(token.year, token.a, token.b));
};

const isoIn = (token: Token | null, order: "DMY" | "MDY"): string | null => {
  if (!token) return null;
  if (token.kind === "fixed") return token.iso;
  return order === "MDY" ? isoOf(token.year, token.a, token.b) : isoOf(token.year, token.b, token.a);
};

/** Steps against the direction the statement runs in: 0 for a sorted column. */
function orderBreaks(dates: Array<string | null>): number {
  let up = 0;
  let down = 0;
  let previous: string | null = null;
  for (const date of dates) {
    if (!date) continue;
    if (previous && date > previous) up += 1;
    if (previous && date < previous) down += 1;
    previous = date;
  }
  return Math.min(up, down);
}

/** Days between the first and last date. */
function spanOf(dates: Array<string | null>): number {
  const times = dates.flatMap((date) => (date ? [Date.parse(date)] : []));
  return (Math.max(...times) - Math.min(...times)) / 86_400_000;
}

export const swapDayMonth = (iso: string): string | null =>
  isoOf(Number(iso.slice(0, 4)), Number(iso.slice(8, 10)), Number(iso.slice(5, 7)));

/** Reads a statement's date column. `today` is an ISO date. */
export function readDateColumn(values: string[], format: DateFormat, today: string): DateColumn {
  const tokens = values.map(tokenOf);
  if (format === "DMY" || format === "MDY") {
    return { dates: tokens.map((t) => isoIn(t, format)), order: format, warnings: [] };
  }
  if (format === "YMD") {
    const dates = tokens.map((t) => (t?.kind === "fixed" ? t.iso : null));
    return { dates, order: "DMY", warnings: [] };
  }

  const numeric = tokens.filter((t) => t?.kind === "numeric");
  if (numeric.length === 0) return { dates: tokens.map((t) => isoIn(t, "DMY")), order: "DMY", warnings: [] };
  const real = tokens.flatMap((t) => (t?.kind === "fixed" && t.real && t.iso ? [t.iso] : []));
  const firstOver = numeric.filter((t) => t.a > 12).length;
  const secondOver = numeric.filter((t) => t.b > 12).length;

  // Excel turns the dates it can read in its own order into real dates and
  // leaves the rest as text, so every text date has a day above 12, every real
  // one a "day" of 12 or less, and the real ones have day and month swapped.
  const order: "DMY" | "MDY" = secondOver > 0 && firstOver === 0 ? "MDY" : "DMY";
  const allOver = order === "MDY" ? secondOver === numeric.length : firstOver === numeric.length;
  const realAllLow = real.every((iso) => Number(iso.slice(8, 10)) <= 12);
  if (real.length > 0 && allOver && realAllLow) {
    const plain = tokens.map((t) => isoIn(t, order));
    const swapped = tokens.map((t) =>
      t?.kind === "fixed" && t.real && t.iso ? swapDayMonth(t.iso) : isoIn(t, order),
    );
    const gained = orderBreaks(plain) - orderBreaks(swapped);
    if (gained > 0 || (gained === 0 && spanOf(swapped) < spanOf(plain))) {
      return {
        dates: swapped,
        order,
        warnings: [
          `This file was opened in a spreadsheet that swapped day and month in ${real.length} ${real.length === 1 ? "date" : "dates"}. They are switched back here; check them, or import the bank's original file.`,
        ],
      };
    }
  }

  if (firstOver > 0 && secondOver > 0) {
    return {
      dates: tokens.map((t) => isoIn(t, "DMY")),
      order: "DMY",
      warnings: ["The date column mixes DD/MM and MM/DD. Rows that don't read as DD/MM are marked as errors."],
    };
  }
  if (order === "MDY") {
    return {
      dates: tokens.map((t) => isoIn(t, "MDY")),
      order,
      warnings: ["Dates are read as MM/DD, because some have a second number above 12."],
    };
  }
  const dmy = tokens.map((t) => isoIn(t, "DMY"));
  if (firstOver > 0) return { dates: dmy, order: "DMY", warnings: [] };

  // Every number is 12 or less. Dates in the future or out of order rule a
  // reading out; with neither, the usual Indian order stands, with a warning.
  const mdy = tokens.map((t) => isoIn(t, "MDY"));
  if (dmy.every((date, i) => date === mdy[i])) return { dates: dmy, order: "DMY", warnings: [] };
  const faults = (dates: Array<string | null>) =>
    dates.filter((d) => d && d > today).length + orderBreaks(dates);
  const [dmyFaults, mdyFaults] = [faults(dmy), faults(mdy)];
  if (mdyFaults < dmyFaults) {
    return {
      dates: mdy,
      order: "MDY",
      warnings: ["Dates are read as MM/DD: as DD/MM they would be out of order or in the future."],
    };
  }
  if (dmyFaults < mdyFaults) return { dates: dmy, order: "DMY", warnings: [] };
  return {
    dates: dmy,
    order: "DMY",
    warnings: ["These dates could be DD/MM or MM/DD. They are read as DD/MM; if that is wrong, choose the date format under Parse Settings."],
  };
}
