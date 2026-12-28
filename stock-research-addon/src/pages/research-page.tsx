import { useQuery } from "@tanstack/react-query";
import type { AddonContext, Holding } from "@wealthfolio/addon-sdk";
import {
  AnimatedToggleGroup,
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  Page,
  PageContent,
  PageHeader,
} from "@wealthfolio/ui";
import { buildPortfolio } from "../lib/portfolio";
import { CHART_LIBRARY_URL } from "../lib/research-links";
import { AssetsSection } from "./assets-section";
import { Message } from "./parts";
import { PortfolioSection } from "./portfolio-section";
import { type Preferences, usePreferences } from "./preferences";
import { type Security, StockSection } from "./stock-section";

/** Each security once, though several accounts may hold it. */
function toSecurities(holdings: Holding[]): Security[] {
  const found = new Map<string, Security>();
  for (const { holdingType, instrument } of holdings) {
    if (holdingType !== "security" || !instrument) continue;
    const { id, name, symbol, currency } = instrument;
    found.set(id, { value: id, label: name || symbol, symbol, currency });
  }
  return [...found.values()].sort((a, b) => a.label.localeCompare(b.label));
}

const SECTIONS: { value: Preferences["section"]; label: string }[] = [
  { value: "stock", label: "Stock" },
  { value: "portfolio", label: "Portfolio" },
  { value: "assets", label: "Assets" },
];

export function ResearchPage({ ctx }: { ctx: AddonContext }) {
  const { preferences, update } = usePreferences(ctx);

  const open = (url: string) =>
    void ctx.api.navigation.openExternal(url).catch((error: unknown) => {
      // Also rejects when the person declines, which is not a fault.
      ctx.api.logger.info(`Page not opened: ${String(error)}`);
      ctx.api.toast.info("The page was not opened.");
    });
  const openStock = (asset: string) => {
    update({ section: "stock", asset });
    window.scrollTo({ top: 0 });
  };

  return (
    <Page className="sr-page">
      <PageHeader
        heading="Stock Research"
        actions={
          preferences && (
            <AnimatedToggleGroup
              aria-label="Section"
              size="sm"
              items={SECTIONS}
              value={preferences.section}
              onValueChange={(section) => update({ section })}
            />
          )
        }
      />
      <PageContent>
        {!preferences ? (
          <Message>Loading…</Message>
        ) : preferences.section === "assets" ? (
          <AssetsSection ctx={ctx} />
        ) : preferences.section === "portfolio" ? (
          <PortfolioSection ctx={ctx} preferences={preferences} update={update} onOpen={openStock} />
        ) : (
          <StockPage ctx={ctx} preferences={preferences} update={update} open={open} />
        )}
        <p className="sr-credit">
          Charts by TradingView Lightweight Charts™, Copyright © 2025 TradingView, Inc.{" "}
          <button type="button" onClick={() => open(CHART_LIBRARY_URL)}>
            {CHART_LIBRARY_URL}
          </button>
        </p>
      </PageContent>
    </Page>
  );
}

function StockPage({
  ctx,
  preferences,
  update,
  open,
}: {
  ctx: AddonContext;
  preferences: Preferences;
  update: (change: Partial<Preferences>) => void;
  open: (url: string) => void;
}) {
  const holdings = useQuery({
    queryKey: ["stock-research", "holdings"],
    queryFn: async () => {
      const list = await ctx.api.portfolio.getHoldings({ type: "all" });
      const positions = new Map(buildPortfolio(list).positions.map((p) => [p.id, p]));
      return { securities: toSecurities(list), positions, base: list[0]?.baseCurrency ?? "INR" };
    },
    staleTime: 60_000,
  });
  if (holdings.error) return <Message error>Could not read your holdings: {String(holdings.error)}</Message>;
  if (!holdings.data) return <Message>Loading…</Message>;
  const { securities, positions, base } = holdings.data;
  const security = securities.find((s) => s.value === preferences.asset) ?? securities[0];
  if (!security) return <Message>You hold no securities yet. Once you do, their charts appear here.</Message>;

  return (
    <>
      <Combobox
        items={securities}
        value={security}
        onValueChange={(next: Security | null) => next && update({ asset: next.value })}
        isItemEqualToValue={(a: Security, b: Security) => a.value === b.value}
        filter={(s: Security, query: string) => `${s.label} ${s.symbol}`.toLowerCase().includes(query.trim().toLowerCase())}
      >
        <ComboboxInput className="sr-picker" aria-label="Security" placeholder="Find a holding" />
        <ComboboxContent>
          <ComboboxEmpty>No holding matches.</ComboboxEmpty>
          <ComboboxList>
            {(s: Security) => (
              <ComboboxItem key={s.value} value={s}>
                <span className="sr-option">
                  {s.label}
                  {s.symbol !== s.label && <small>{s.symbol}</small>}
                </span>
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      <StockSection
        key={security.value}
        ctx={ctx}
        security={security}
        position={positions.get(security.value)}
        base={base}
        preferences={preferences}
        update={update}
        open={open}
      />
    </>
  );
}
