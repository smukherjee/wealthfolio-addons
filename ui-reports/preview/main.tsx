// Runs the addon outside Wealthfolio with invented data: `pnpm preview`.
import { QueryClient } from "@tanstack/react-query";
import type { AddonContext } from "@wealthfolio/addon-sdk";
import { FormattingProvider } from "@wealthfolio/ui";
import { type ComponentType, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import enable from "../src/addon";
import { api } from "./sample-data";

type Route = ComponentType<{ location: { search: string } }>;
let Component: Route | undefined;
const client = new QueryClient();
const mock = {
  api: { ...api, query: { getClient: () => client } },
  router: { add: (route: { component: Route }) => (Component = route.component) },
  onDisable: () => {},
};
enable(mock as unknown as AddonContext);

if (new URLSearchParams(window.location.search).has("dark")) document.documentElement.classList.add("dark");

function Host() {
  const [search, setSearch] = useState(window.location.search);
  useEffect(() => {
    // The app turns link clicks into navigation; do the same here.
    const click = (event: MouseEvent) => {
      const link = (event.target as Element).closest("a[href]");
      if (!link) return;
      event.preventDefault();
      const href = link.getAttribute("href")!;
      if (!href.startsWith("/addons/")) return console.info(`Would open ${href}`);
      const next = new URL((link as HTMLAnchorElement).href).search;
      window.history.pushState({}, "", next || "/");
      setSearch(next);
    };
    const back = () => setSearch(window.location.search);
    document.addEventListener("click", click);
    window.addEventListener("popstate", back);
    return () => {
      document.removeEventListener("click", click);
      window.removeEventListener("popstate", back);
    };
  }, []);
  return Component ? <Component location={{ search }} /> : null;
}

createRoot(document.getElementById("root")!).render(
  <FormattingProvider locale="en-IN" timezone="Asia/Kolkata">
    <Host />
  </FormattingProvider>,
);
