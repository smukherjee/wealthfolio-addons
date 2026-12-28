const formats = new Map<string, Intl.DateTimeFormat>();

/** The calendar date of a timestamp in a time zone. */
export function localDate(timestamp: string, timeZone: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(timestamp)) return timestamp;
  const instant = Date.parse(timestamp);
  if (Number.isNaN(instant)) return timestamp.slice(0, 10);
  let format = formats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    formats.set(timeZone, format);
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

/** The same day some months earlier, or that month's last day. */
export function monthsBefore(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - months, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 - months, Math.min(d, last))).toISOString().slice(0, 10);
}

export const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;
