// Calendar dates are "YYYY-MM-DD" strings; ranges include both ends.

export interface DateRange {
  start: string;
  end: string;
}

export type PeriodId =
  | "this-month"
  | "last-month"
  | "last-3-months"
  | "last-12-months"
  | "this-year"
  | "last-year"
  | "custom";

export type ComparisonId = "month-to-date" | "last-month" | "year-to-date" | "last-year";

const pad = (n: number) => String(n).padStart(2, "0");
const parts = (date: string) => date.split("-").map(Number) as [number, number, number];
const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

export function addDays(date: string, days: number): string {
  const [y, m, d] = parts(date);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Same day `months` later, or the month's last day when it has no such day. */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = parts(date);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${year}-${pad(month)}-${pad(Math.min(d, daysInMonth(year, month)))}`;
}

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

export function monthRange(month: string): DateRange {
  const [y, m] = month.split("-").map(Number);
  return { start: `${month}-01`, end: `${month}-${pad(daysInMonth(y, m))}` };
}

/** The first day of the financial year that `date` falls in. */
export function yearStart(date: string, startMonth: number): string {
  const [y, m] = parts(date);
  return `${m >= startMonth ? y : y - 1}-${pad(startMonth)}-01`;
}

export function periodRange(
  id: Exclude<PeriodId, "custom">,
  today: string,
  startMonth: number,
): DateRange {
  const firstOfMonth = `${today.slice(0, 7)}-01`;
  switch (id) {
    case "this-month":
      return { start: firstOfMonth, end: today };
    case "last-month":
      return { start: addMonths(firstOfMonth, -1), end: addDays(firstOfMonth, -1) };
    case "last-3-months":
      return { start: addMonths(firstOfMonth, -2), end: today };
    case "last-12-months":
      return { start: addMonths(firstOfMonth, -11), end: today };
    case "this-year":
      return { start: yearStart(today, startMonth), end: today };
    case "last-year": {
      const start = yearStart(today, startMonth);
      return { start: addMonths(start, -12), end: addDays(start, -1) };
    }
  }
}

/** Two like-for-like ranges: a part period is compared with the same part of the one before. */
export function comparisonRanges(
  id: ComparisonId,
  today: string,
  startMonth: number,
): { current: DateRange; previous: DateRange } {
  const back = (r: DateRange, months: number) => ({
    start: addMonths(r.start, -months),
    end: addMonths(r.end, -months),
  });
  switch (id) {
    case "month-to-date": {
      const current = periodRange("this-month", today, startMonth);
      return { current, previous: back(current, 1) };
    }
    case "last-month": {
      const current = periodRange("last-month", today, startMonth);
      return { current, previous: monthRange(addMonths(current.start, -1).slice(0, 7)) };
    }
    case "year-to-date": {
      const current = periodRange("this-year", today, startMonth);
      return { current, previous: back(current, 12) };
    }
    case "last-year": {
      const current = periodRange("last-year", today, startMonth);
      return { current, previous: { start: addMonths(current.start, -12), end: addDays(current.start, -1) } };
    }
  }
}

/** A month and the one before it; the current month is compared up to the same day. */
export function monthComparison(month: string, today: string) {
  const inProgress = month === today.slice(0, 7);
  if (inProgress) return { inProgress, ...comparisonRanges("month-to-date", today, 1) };
  const current = monthRange(month);
  return { inProgress, current, previous: monthRange(addMonths(current.start, -1).slice(0, 7)) };
}

/** "YYYY-MM" for each month in the range, in order. */
export function monthsIn(range: DateRange): string[] {
  const months: string[] = [];
  for (let m = `${range.start.slice(0, 7)}-01`; m <= range.end; m = addMonths(m, 1)) {
    months.push(m.slice(0, 7));
  }
  return months;
}

export function recentMonths(today: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) =>
    addMonths(`${today.slice(0, 7)}-01`, -i).slice(0, 7),
  );
}

function offsetMs(instant: number, timeZone: string): number {
  const fields: Record<string, string> = {};
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  for (const p of format.formatToParts(instant)) fields[p.type] = p.value;
  const wall = Date.UTC(
    +fields.year,
    +fields.month - 1,
    +fields.day,
    +fields.hour,
    +fields.minute,
    +fields.second,
  );
  return wall - Math.floor(instant / 1000) * 1000;
}

function startOfDay(date: string, timeZone: string): number {
  const wall = Date.parse(`${date}T00:00:00Z`);
  const guess = wall - offsetMs(wall, timeZone);
  return wall - offsetMs(guess, timeZone);
}

/** The range as the inclusive RFC 3339 timestamps the Spending API takes. */
export function toInstants(range: DateRange, timeZone: string) {
  return {
    startDate: new Date(startOfDay(range.start, timeZone)).toISOString(),
    endDate: new Date(startOfDay(addDays(range.end, 1), timeZone) - 1).toISOString(),
  };
}

const dayFormats = new Map<string, Intl.DateTimeFormat>();

/** The calendar date of a timestamp in a time zone. */
export function localDate(timestamp: string, timeZone: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(timestamp)) return timestamp;
  const instant = Date.parse(timestamp);
  if (Number.isNaN(instant)) return timestamp.slice(0, 10);
  let format = dayFormats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    dayFormats.set(timeZone, format);
  }
  return format.format(instant);
}

export function resolveTimeZone(setting: string | undefined): string {
  try {
    if (setting) {
      new Intl.DateTimeFormat("en-US", { timeZone: setting });
      return setting;
    }
  } catch {
    // Fall through to the device's own zone.
  }
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}
