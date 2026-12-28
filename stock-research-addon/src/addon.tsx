import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AddonContext, AddonEnableFunction } from "@wealthfolio/addon-sdk";
import { ResearchPage } from "./pages/research-page";
import "./styles.css";

// The host mounts the route component without the addon context, so it is kept
// here for the wrapper. The host owns the React root: do not call createRoot.
let addonCtx: AddonContext | undefined;

const ResearchRoute = () => (
  <QueryClientProvider client={addonCtx!.api.query.getClient() as QueryClient}>
    <ResearchPage ctx={addonCtx!} />
  </QueryClientProvider>
);

const enable: AddonEnableFunction = (ctx) => {
  addonCtx = ctx;
  // The id must match contributes.routes[].id in manifest.json.
  ctx.router.add({ id: "stock-research", path: "/addons/stock-research", component: ResearchRoute });
  ctx.onDisable(() => {
    addonCtx = undefined;
  });
};

export default enable;
