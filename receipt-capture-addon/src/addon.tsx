import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AddonContext, AddonEnableFunction } from "@wealthfolio/addon-sdk";
import { ScanPage } from "./pages/scan-page";

// The host owns the React root and mounts the route component without the
// context, so it is kept here from enable time.
let addonCtx: AddonContext | undefined;

const ScanRoute = () => (
  <QueryClientProvider client={addonCtx!.api.query.getClient() as QueryClient}>
    <ScanPage ctx={addonCtx!} />
  </QueryClientProvider>
);

const enable: AddonEnableFunction = (ctx) => {
  addonCtx = ctx;
  ctx.router.add({ id: "receipt-capture", path: "/addons/receipt-capture-addon", component: ScanRoute });
  ctx.onDisable(() => {
    addonCtx = undefined;
  });
};

export default enable;
