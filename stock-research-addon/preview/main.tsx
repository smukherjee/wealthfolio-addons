// Runs the addon outside Wealthfolio with invented data: `pnpm preview`.
// Add ?dark for the dark theme.
import { QueryClient } from "@tanstack/react-query";
import type { AddonContext } from "@wealthfolio/addon-sdk";
import { FormattingProvider } from "@wealthfolio/ui";
import type { ComponentType } from "react";
import { createRoot } from "react-dom/client";
import enable from "../src/addon";
import { api } from "./sample-data";

let Component: ComponentType | undefined;
const client = new QueryClient();
enable({
  api: { ...api, query: { getClient: () => client } },
  router: { add: (route: { component: ComponentType }) => (Component = route.component) },
  onDisable: () => {},
} as unknown as AddonContext);

if (new URLSearchParams(window.location.search).has("dark")) document.documentElement.classList.add("dark");

createRoot(document.getElementById("root")!).render(
  <FormattingProvider locale="en-IN" timezone="Asia/Kolkata">
    {Component && <Component />}
  </FormattingProvider>,
);
