import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AddonContext, AddonEnableFunction } from "@wealthfolio/addon-sdk";
import { NarrationPayeePage } from "./pages";

// The host owns one React root per addon and mounts the route component itself,
// with no access to the addon context. Capture it at enable time for the route
// wrapper. Do NOT call createRoot yourself.
let addonCtx: AddonContext | undefined;

const NarrationPayeeRoute = () => (
  <QueryClientProvider client={addonCtx!.api.query.getClient() as QueryClient}>
    <NarrationPayeePage ctx={addonCtx!} />
  </QueryClientProvider>
);

const enable: AddonEnableFunction = (ctx) => {
  addonCtx = ctx;

  // The route id MUST match contributes.routes[].id in manifest.json.
  ctx.router.add({
    id: "narration-payees-addon",
    path: "/addons/narration-payees-addon",
    component: NarrationPayeeRoute,
  });

  ctx.api.logger.info("Narration Payees addon loaded");

  ctx.onDisable(() => {
    ctx.api.logger.info("Narration Payees addon disabled");
    addonCtx = undefined;
  });
};

export default enable;
