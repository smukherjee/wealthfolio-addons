// Any statement file to a grid of text cells. The content decides how a file is
// read, not its extension: many banks name a tab-separated or HTML file `.xls`.
import * as XLSX from "xlsx";
import { isoOfSerial } from "./dates.ts";

export type Grid = string[][];
export type Delimiter = "auto" | "," | ";" | "\t" | "|";

export interface StatementFile {
  kind: "workbook" | "html" | "text";
  grid: Grid;
  /** The decoded text, so another delimiter can be tried without the file. */
  text?: string;
}

const startsWith = (data: Uint8Array, bytes: number[]): boolean => bytes.every((b, i) => data[i] === b);

function decode(data: Uint8Array): string {
  if (startsWith(data, [0xff, 0xfe])) return new TextDecoder("utf-16le").decode(data);
  if (startsWith(data, [0xfe, 0xff])) return new TextDecoder("utf-16be").decode(data);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    return new TextDecoder("windows-1252").decode(data);
  }
}

function splitWith(text: string, delimiter: string, quotes: boolean): { rows: Grid; open: boolean } {
  const rows: Grid = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endCell = () => {
    row.push(cell.trim());
    cell = "";
  };
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
    } else if (quotes && c === '"' && /^\s*=?\s*$/.test(cell)) {
      quoted = true;
      cell = "";
    } else if (c === delimiter) endCell();
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i += 1;
      endCell();
      rows.push(row);
      row = [];
    } else cell += c;
  }
  if (cell || row.length) {
    endCell();
    rows.push(row);
  }
  return { rows, open: quoted };
}

/** The delimiter that gives the most lines the same number of columns. */
export function detectDelimiter(text: string): "," | ";" | "\t" | "|" {
  const sample = text.slice(0, 20_000);
  let best: "," | ";" | "\t" | "|" = ",";
  let bestScore = 0;
  for (const delimiter of [",", "\t", ";", "|"] as const) {
    const widths = new Map<number, number>();
    for (const row of splitWith(sample, delimiter, true).rows) {
      if (row.length > 2) widths.set(row.length, (widths.get(row.length) ?? 0) + 1);
    }
    const score = Math.max(0, ...widths.values());
    if (score > bestScore) [best, bestScore] = [delimiter, score];
  }
  return best;
}

export function splitDelimited(text: string, delimiter: Delimiter = "auto"): Grid {
  const by = delimiter === "auto" ? detectDelimiter(text) : delimiter;
  const { rows, open } = splitWith(text, by, true);
  // A quote that never closes is part of a narration, not CSV quoting.
  return open ? splitWith(text, by, false).rows : rows;
}

/** Whether a number format shows a day or a year, outside quotes and brackets. */
const isDateFormat = (format: string): boolean =>
  /[dy]/i.test(format.replace(/"[^"]*"|\[[^\]]*\]|\\./g, ""));

function sheetGrid(workbook: XLSX.WorkBook): Grid {
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) throw new Error("The workbook has no sheets to import.");
  const date1904 = workbook.Workbook?.WBProps?.date1904 ?? false;
  for (const key of Object.keys(sheet)) {
    const cell = sheet[key] as XLSX.CellObject;
    if (key.startsWith("!") || cell.t !== "n" || !isDateFormat(String(cell.z ?? ""))) continue;
    // From the serial number, never through a Date: time zones move the day.
    sheet[key] = { t: "s", v: isoOfSerial(cell.v as number, date1904) };
  }
  return XLSX.utils
    .sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: "", blankrows: true })
    .map((row) => Array.from(row, (cell) => (cell == null ? "" : String(cell).trim())));
}

export async function readStatementFile(file: Blob): Promise<StatementFile> {
  const data = new Uint8Array(await file.arrayBuffer());
  if (data.length === 0) throw new Error("The file is empty.");
  if (startsWith(data, [0x25, 0x50, 0x44, 0x46])) {
    throw new Error("PDF statements can't be read. Download the statement as CSV or Excel from your bank.");
  }
  if (startsWith(data, [0x50, 0x4b]) || startsWith(data, [0xd0, 0xcf, 0x11, 0xe0])) {
    try {
      return { kind: "workbook", grid: sheetGrid(XLSX.read(data, { type: "array", cellNF: true, cellDates: false })) };
    } catch (error) {
      if (/password|encrypt/i.test(String(error))) {
        throw new Error("This workbook has a password. Open it, save a copy without the password, and import the copy.");
      }
      throw error;
    }
  }
  const text = decode(data).replace(/^\uFEFF/, "");
  if (/<table[\s>]/i.test(text.slice(0, 50_000)) || /<Workbook[\s>]/.test(text.slice(0, 5_000))) {
    return { kind: "html", grid: sheetGrid(XLSX.read(text, { type: "string", raw: true, cellNF: true })) };
  }
  return { kind: "text", text, grid: splitDelimited(text) };
}
