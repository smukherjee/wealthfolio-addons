import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AddonContext, AddonEnableFunction } from "@wealthfolio/addon-sdk";
import { ImportPage } from "./pages/import-page";

// The host owns a single React root per addon and mounts the route `component`
// itself (with no ctx), so capture the context at enable time for the route
// wrapper to hand down. Do NOT call createRoot yourself.
let addonCtx: AddonContext | undefined;

const StocksHoldingsRoute = () => (
  <QueryClientProvider client={addonCtx!.api.query.getClient() as QueryClient}>
    <ImportPage ctx={addonCtx!} />
  </QueryClientProvider>
);

const enable: AddonEnableFunction = (ctx) => {
  addonCtx = ctx;

  // The route `id` MUST match `contributes.routes[].id` in manifest.json.
  ctx.router.add({
    id: "icici-stocks-holdings",
    path: "/addons/icici-stocks-holdings-import-addon",
    component: StocksHoldingsRoute,
  });

  ctx.api.logger.info("ICICI Stocks Holdings addon loaded");

  ctx.onDisable(() => {
    addonCtx = undefined;
  });
};

export default enable;
