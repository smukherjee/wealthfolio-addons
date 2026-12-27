import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { AddonContext } from "@wealthfolio/addon-sdk";
import type { SavedView } from "../lib/views";
import { DEFAULT_FAVORITES } from "../reports/catalog";

export interface Preferences {
  favorites: string[];
  /** 1 to 12, or null to follow the base currency. */
  yearStartMonth: number | null;
  longTermMonths: number;
  /** Chosen category ids by preset report. */
  categories: Record<string, string[]>;
  views: SavedView[];
}

const KEY = "preferences";
const DEFAULTS: Preferences = {
  favorites: DEFAULT_FAVORITES,
  yearStartMonth: null,
  longTermMonths: 12,
  categories: {},
  views: [],
};

/** The addon's own choices, kept in Wealthfolio's addon storage. */
export function usePreferences(ctx: AddonContext) {
  const client = useQueryClient();
  const queryKey = ["ui-reports", KEY];
  const { data } = useQuery({
    queryKey,
    staleTime: Infinity,
    queryFn: async (): Promise<Preferences> => {
      try {
        return { ...DEFAULTS, ...JSON.parse((await ctx.api.storage.get(KEY)) ?? "{}") };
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
    ctx.api.storage.set(KEY, JSON.stringify(next)).catch((error: unknown) => {
      client.setQueryData(queryKey, data);
      ctx.api.logger.error(`Could not save preferences: ${String(error)}`);
      ctx.api.toast.error("Could not save your choice.");
    });
  };

  return { preferences: data, update };
}
