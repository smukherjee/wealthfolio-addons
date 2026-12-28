import { queryOptions } from "@tanstack/react-query";
import type { AddonContext } from "@wealthfolio/addon-sdk";
import { type Investments, loadComparison, loadPerformance } from "./portfolio-data";

// Shared by several panels, so each is read once.
export const performanceQuery = (ctx: AddonContext, data: Investments) =>
  queryOptions({
    queryKey: ["stock-research", "performance", data.today, data.accountIds.join()],
    queryFn: () => loadPerformance(ctx, data),
    staleTime: 5 * 60_000,
  });

export const comparisonQuery = (ctx: AddonContext, id: string, today: string) =>
  queryOptions({
    queryKey: ["stock-research", "comparison", id, today],
    queryFn: () => loadComparison(ctx, id, today),
    staleTime: 5 * 60_000,
    retry: 1,
  });
