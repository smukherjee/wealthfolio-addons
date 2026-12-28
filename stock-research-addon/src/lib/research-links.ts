// Pages about a security on other sites. Every host here must be in the
// manifest's network.allowedHosts, or Wealthfolio refuses to open it.
import type { Asset } from "@wealthfolio/addon-sdk";

export interface ResearchLink {
  site: string;
  url: string;
}

export const CHART_LIBRARY_URL = "https://www.tradingview.com/";

/** Exchanges by ISO 10383 code, as the sites name them. */
const INDIAN: Record<string, "NSE" | "BSE"> = { XNSE: "NSE", XBOM: "BSE" };
const TRADINGVIEW: Record<string, string> = {
  ...INDIAN,
  XNAS: "NASDAQ",
  XNYS: "NYSE",
  ARCX: "AMEX",
  XASE: "AMEX",
  XLON: "LSE",
  XTSE: "TSX",
  XETR: "XETR",
};

export function researchLinks(
  asset: Pick<Asset, "instrumentType" | "instrumentSymbol" | "instrumentExchangeMic">,
): ResearchLink[] {
  const mic = asset.instrumentExchangeMic ?? "";
  const symbol = (asset.instrumentSymbol ?? "").trim().toUpperCase().replace(/\.(NS|BO)$/, "");
  // Yahoo's 0P… codes are mutual funds, which these sites do not know by that code.
  if (!symbol || asset.instrumentType !== "EQUITY" || /^0P[0-9A-Z]{8}$/.test(symbol)) return [];

  const links: ResearchLink[] = [];
  const indian = INDIAN[mic];
  // Sovereign gold bonds have no company page.
  if (indian && !symbol.startsWith("SGB")) {
    links.push({ site: "Screener", url: `https://www.screener.in/company/${encodeURIComponent(symbol)}/` });
  }
  const exchange = TRADINGVIEW[mic];
  if (exchange) {
    // TradingView writes M&M as M_M and BAJAJ-AUTO as BAJAJ_AUTO.
    const ticker = indian ? symbol.replace(/[&-]/g, "_") : symbol;
    links.push({
      site: "TradingView",
      url: `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(`${exchange}:${ticker}`)}`,
    });
  }
  // Kite's own chart address needs an internal number for each stock, so this is Zerodha's public page.
  if (indian === "NSE" && !symbol.startsWith("SGB")) {
    links.push({ site: "Zerodha", url: `https://zerodha.com/markets/stocks/NSE/${encodeURIComponent(symbol)}/` });
  }
  return links;
}
