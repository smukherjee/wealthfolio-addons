// Finds the header row and the layout by header names, wherever they sit.
import type { ColumnMap, StatementField } from "./engine.ts";
import type { BankProfile } from "./profiles.ts";
import type { Grid } from "./read.ts";
import { headersOf, templateColumns, type UserTemplate } from "./templates.ts";

export interface Detection {
  kind: "profile" | "template";
  id: string;
  headerRow: number;
  columns: ColumnMap;
}

const FIELDS = ["date", "withdrawal", "deposit", "balance", "narration", "serial"] as const;
const HEADER_SEARCH_ROWS = 100;

export function profileColumns(profile: BankProfile, headers: string[]): ColumnMap | null {
  const map: ColumnMap = {};
  for (const field of FIELDS) {
    const name = profile[field]?.find((candidate) => headers.includes(candidate));
    if (name) map[field] = headers.indexOf(name);
  }
  return map.date !== undefined && map.withdrawal !== undefined && map.deposit !== undefined ? map : null;
}

/** The best match in the first rows. A saved template wins over a profile. */
export function detectLayout(grid: Grid, profiles: BankProfile[], templates: UserTemplate[]): Detection | null {
  let best: (Detection & { score: number }) | null = null;
  const offer = (candidate: Detection & { score: number }) => {
    if (!best || candidate.score > best.score) best = candidate;
  };
  for (let row = 0; row < Math.min(grid.length, HEADER_SEARCH_ROWS); row += 1) {
    const headers = headersOf(grid, row);
    if (headers.filter(Boolean).length < 3) continue;
    for (const template of templates) {
      const signature = template.headers.filter(Boolean);
      const present = signature.filter((name) => headers.includes(name)).length;
      const columns = signature.length && present / signature.length >= 0.8 ? templateColumns(template, headers) : null;
      if (columns) offer({ kind: "template", id: template.id, headerRow: row, columns, score: 100 + present / signature.length });
    }
    for (const profile of profiles) {
      // The first name of each is the one that tells the layouts apart.
      const own = [profile.date[0], profile.withdrawal[0], profile.deposit[0]].every((name) => headers.includes(name));
      const columns = own ? profileColumns(profile, headers) : null;
      if (!columns) continue;
      const wanted = FIELDS.filter((field) => profile[field]).length;
      const score = Object.keys(columns).length;
      if (score >= wanted - 1) offer({ kind: "profile", id: profile.id, headerRow: row, columns, score });
    }
  }
  if (!best) return null;
  const { score: _score, ...detection } = best as Detection & { score: number };
  return detection;
}

const GUESSES: Array<[StatementField, RegExp]> = [
  ["date", /^(txn|tran|transaction|posting|post|book)?date$|^date/],
  ["withdrawal", /^(withdrawal|debit|dr$|paidout|moneyout)/],
  ["deposit", /^(deposit|credit|cr$|paidin|moneyin)/],
  ["amount", /^(transaction|txn)?amount/],
  ["direction", /^(drcr|crdr|debitcredit|creditdebit|type|transactiontype)$/],
  ["narration", /narration|remark|description|particular|detail/],
  ["balance", /balance|^bal$/],
];

/** The likeliest header row and columns of a layout nothing recognized. */
export function guessLayout(grid: Grid): { headerRow: number; columns: ColumnMap } {
  let best: { headerRow: number; columns: ColumnMap } = { headerRow: 0, columns: {} };
  for (let row = 0; row < Math.min(grid.length, HEADER_SEARCH_ROWS); row += 1) {
    const headers = headersOf(grid, row);
    const columns: ColumnMap = {};
    for (const [field, pattern] of GUESSES) {
      const index = headers.findIndex((name, i) => pattern.test(name) && !Object.values(columns).includes(i));
      if (index >= 0) columns[field] = index;
    }
    if (columns.withdrawal !== undefined && columns.deposit !== undefined) {
      delete columns.amount;
      delete columns.direction;
    }
    if (Object.keys(columns).length > Object.keys(best.columns).length) best = { headerRow: row, columns };
  }
  return best;
}
