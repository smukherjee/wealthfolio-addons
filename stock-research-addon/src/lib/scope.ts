// Which accounts the portfolio section covers, and what it is compared with.
import type { Account } from "@wealthfolio/addon-sdk";
import { isInvestmentAccount } from "./portfolio.ts";

export interface Choice {
  id: string;
  name: string;
}

/** Indexes Wealthfolio's price provider has years of prices for, by its symbols. */
export const INDEXES: Choice[] = [
  { id: "^NSEI", name: "NIFTY 50" },
  { id: "^BSESN", name: "BSE Sensex" },
  { id: "^NSMIDCP", name: "NIFTY Next 50" },
  { id: "^CRSLDX", name: "NIFTY 500" },
  { id: "^NSEBANK", name: "NIFTY Bank" },
  { id: "^CNXIT", name: "NIFTY IT" },
  { id: "^GSPC", name: "S&P 500 (US dollars)" },
  { id: "^NDX", name: "Nasdaq 100 (US dollars)" },
];
export const isIndex = (id: string) => INDEXES.some((i) => i.id === id);

/** Lines beyond this many are hard to tell apart. */
export const MOST_COMPARED = 3;

/** The chosen accounts that still exist, or every investment account when none is chosen. */
export function accountsInScope(accounts: Account[], chosen: string[]): Account[] {
  const investing = accounts.filter(isInvestmentAccount);
  const kept = investing.filter((a) => chosen.includes(a.id));
  return kept.length ? kept : investing;
}

/** Adds or takes out one choice. */
export const toggled = (ids: string[], id: string) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);

/** What to compare with: the saved choice, or for a rupee portfolio the NIFTY 50. */
export function comparisons(saved: string[] | null, base: string, holdings: Choice[]): Choice[] {
  const known = [...INDEXES, ...holdings];
  return (saved ?? (base === "INR" ? ["^NSEI"] : [])).flatMap((id) => known.find((c) => c.id === id) ?? []).slice(0, MOST_COMPARED);
}
