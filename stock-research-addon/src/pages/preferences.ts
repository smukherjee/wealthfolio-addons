import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { AddonContext } from "@wealthfolio/addon-sdk";
import { type Range, RANGES } from "../lib/bars";

export interface Preferences {
  section: "stock" | "portfolio" | "assets";
  asset: string | null;
  range: Range;
  /** Shown moving averages, in days. */
  averages: number[];
  volume: boolean;
  /** Accounts the portfolio section covers; empty for every investment account. */
  accounts: string[];
  /** Indexes and holdings the portfolio is compared with; null until chosen. */
  compare: string[] | null;
}

const KEY = "preferences";
const DEFAULTS: Preferences = { section: "stock", asset: null, range: "1Y", averages: [50, 200], volume: true, accounts: [], compare: null };

/** The last choices, kept in Wealthfolio's addon storage. */
export function usePreferences(ctx: AddonContext) {
  const client = useQueryClient();
  const queryKey = ["stock-research", KEY];
  const { data } = useQuery({
    queryKey,
    staleTime: Infinity,
    queryFn: async (): Promise<Preferences> => {
      try {
        const saved = { ...DEFAULTS, ...JSON.parse((await ctx.api.storage.get(KEY)) ?? "{}") };
        // Until 0.0.6 it was one holding, or empty for none.
        if (typeof saved.compare === "string") saved.compare = saved.compare ? [saved.compare] : [];
        return saved.range in RANGES && Array.isArray(saved.averages) && Array.isArray(saved.accounts) ? saved : DEFAULTS;
      } catch (error) {
        ctx.api.logger.warn(`Could not read preferences: ${String(error)}`);
        return DEFAULTS;
      }
    },
  });

  const update = (change: Partial<Preferences>) => {
    // Not before the saved choices have loaded: that would overwrite them.
    if (!data) return;
    const next = { ...data, ...change };
    client.setQueryData(queryKey, next);
    // The choice still applies to this visit if saving fails.
    ctx.api.storage
      .set(KEY, JSON.stringify(next))
      .catch((error: unknown) => ctx.api.logger.error(`Could not save preferences: ${String(error)}`));
  };

  return { preferences: data, update };
}
