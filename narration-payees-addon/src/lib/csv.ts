// CSV for the export button. Every cell is quoted, and quotes are doubled, so
// commas and newlines in a narration cannot shift columns.

export function toCsv(rows: ReadonlyArray<ReadonlyArray<string | number | null | undefined>>): string {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const value = String(cell ?? "");
          const safe = typeof cell === "string" && /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
          return `"${safe.replace(/"/g, '""')}"`;
        })
        .join(","),
    )
    .join("\r\n");
}
