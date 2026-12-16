import type { SymbolSearchResult } from "@wealthfolio/addon-sdk";

/**
 * Per-scheme ticker resolution, run once per scheme (never per transaction):
 * 1) search the ISIN, 2) search the scheme name, 3) give up (the caller marks
 * the scheme manual-quoted). A name hit must match the scheme's plan (Direct vs
 * Regular) and option (Growth vs IDCW): the provider lists one fund under
 * several plan/option variants, and the wrong one values units at another NAV.
 */

export type ResolutionSource = "isin" | "name" | "none";

export interface SchemeResolution {
  source: ResolutionSource;
  result?: SymbolSearchResult;
}

type Search = (query: string) => Promise<SymbolSearchResult[]>;

type Plan = "direct" | "regular";
type Option = "growth" | "idcw";

const DIRECT_RE = /\b(direct|dir|dp)\b/i;
const IDCW_RE = /\b(idcw|dividend|div|payout|reinvest(ment)?|bonus)\b/i;

const planOf = (text: string): Plan => (DIRECT_RE.test(text) ? "direct" : "regular");
const optionOf = (text: string): Option => (IDCW_RE.test(text) ? "idcw" : "growth");

/** "Parag Parikh Flexi Cap Fund - Direct Plan Growth" → "Parag Parikh Flexi Cap Fund". */
export function nameQuery(displayName: string): string {
  return displayName
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b(direct|regular|plan|growth|option|idcw|dividend|payout|reinvest)\b/gi, " ")
    .replace(/[-–,]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const candidateText = (result: SymbolSearchResult): string =>
  `${result.shortName ?? ""} ${result.longName ?? ""}`;

const matchesVariant = (result: SymbolSearchResult, displayName: string): boolean => {
  const text = candidateText(result);
  return planOf(text) === planOf(displayName) && optionOf(text) === optionOf(displayName);
};

const safeSearch = async (search: Search, query: string): Promise<SymbolSearchResult[]> => {
  try {
    return await search(query);
  } catch {
    return [];
  }
};

export async function resolveScheme(
  search: Search,
  scheme: { isin: string; displayName: string },
): Promise<SchemeResolution> {
  if (scheme.isin) {
    const byIsin = await safeSearch(search, scheme.isin);
    // An ISIN identifies one plan/option, so its hits are that listing: prefer
    // one whose name agrees on the variant, else trust the first.
    const hit = byIsin.find((result) => matchesVariant(result, scheme.displayName)) ?? byIsin[0];
    if (hit) return { source: "isin", result: hit };
  }
  const query = nameQuery(scheme.displayName);
  if (query) {
    const byName = await safeSearch(search, query);
    const hit = byName.find((result) => matchesVariant(result, scheme.displayName));
    if (hit) return { source: "name", result: hit };
  }
  return { source: "none" };
}
