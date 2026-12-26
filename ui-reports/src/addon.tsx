import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AddonContext, AddonEnableFunction } from "@wealthfolio/addon-sdk";
import { ReportsApp, type RouteLocation } from "./pages/app";
import "./styles.css";

// The host mounts the route component without the addon context, so it is kept
// here for the wrapper. The host owns the React root: do not call createRoot.
let addonCtx: AddonContext | undefined;

const ReportsRoute = ({ location }: { location?: RouteLocation }) => (
  <QueryClientProvider client={addonCtx!.api.query.getClient() as QueryClient}>
    <ReportsApp ctx={addonCtx!} location={location} />
  </QueryClientProvider>
);

const enable: AddonEnableFunction = (ctx) => {
  addonCtx = ctx;
  // The id must match contributes.routes[].id in manifest.json.
  ctx.router.add({
    id: "ui-reports",
    path: "/addons/ui-reports",
    component: ReportsRoute,
  });
  ctx.onDisable(() => {
    addonCtx = undefined;
  });
};

export default enable;
