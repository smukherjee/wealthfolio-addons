// Every price, quantity and account here is invented; only the tickers are real, to try the links.
const DAY = 86_400_000;
const today = Date.parse(new Date().toISOString().slice(0, 10));
const iso = (daysAgo: number) => new Date(today - daysAgo * DAY).toISOString();

const row = (id: string, name: string, symbol: string, mic: string, base: number, sector: string, quantity: number, profile: object | null) =>
  ({ id, name, symbol, mic, base, sector, quantity, profile });
const assets = [
  row("tcs", "Example Software", "TCS", "XNSE", 3200, "Information Technology", 40, { peRatio: 24.1, marketCap: 1.1e13, dividendYield: 0.034, industry: "Software Services" }),
  row("mm", "Example Motors", "M&M", "XNSE", 1400, "Consumer Discretionary", 60, { peRatio: 31, marketCap: 3.6e12, dividendYield: 0.008, industry: "Auto Manufacturers" }),
  row("bank", "Example Bank", "SBIN", "XNSE", 620, "Financials", 150, { peRatio: 11.2, marketCap: 7.1e12, dividendYield: 0.019, industry: "Banks" }),
  row("chem", "Example Chemicals", "DEEPAKNTR", "XNSE", 2100, "Materials", 12, { peRatio: 44, marketCap: 2.4e11, dividendYield: 0.004, industry: "Chemicals" }),
  row("power", "Example Power", "TDPOWERSYS", "XNSE", 380, "Industrials", 90, { peRatio: 55, marketCap: 5e11, dividendYield: 0.002, industry: "Electrical Equipment" }),
  row("fund", "Example Flexi Cap Fund", "0P0000XXXX", "XBOM", 85, "Financials", 2500, { peRatio: 23 }),
  row("index", "Example Nifty Index Fund", "0P0000YYYY", "XBOM", 120, "Financials", 300, { peRatio: 22 }),
  row("empty", "Example Unlisted", "UNLISTED", "", 0, "", 10, null),
];
const lastPrice = (id: string) => quotes(id).at(-1)?.close ?? null;
const category = (name: string) => [{ weight: 10_000, topLevelCategory: { id: name, name } }];
const FUNDS = ["fund", "index"];
const holdings = (accountIds?: string[]) => [
  ...assets.filter((a) => !accountIds || accountIds.includes(FUNDS.includes(a.id) ? "funds" : "broker")).map((a) => {
    const price = lastPrice(a.id);
    return {
      holdingType: "security", baseCurrency: "INR", quantity: a.quantity,
      marketValue: { base: price === null ? null : price * a.quantity }, costBasis: { base: a.base * 0.7 * a.quantity },
      instrument: {
        id: a.id, name: a.name, symbol: a.symbol, currency: "INR",
        classifications: {
          assetType: { name: a.mic === "XBOM" ? "Mutual Fund" : "Stock" }, assetClasses: category("Equity"),
          sectors: a.sector ? category(a.sector) : [], regions: a.mic === "XBOM" ? [] : category("Asia"),
        },
      },
    };
  }),
  { holdingType: "cash", baseCurrency: "INR", marketValue: { base: 42000 } },
];

/** Three and a half invented years of a time-weighted curve. */
const curve = Array.from({ length: 1280 }, (_, i) => ({ date: iso(1279 - i).slice(0, 10), value: i / 2600 + 0.06 * Math.sin(i / 70) }));
const result = (startDate?: string) => {
  const from = curve.find((p) => !startDate || p.date >= startDate)!;
  const period = (1 + curve.at(-1)!.value) / (1 + from.value) - 1;
  const years = (today - Date.parse(from.date)) / DAY / 365;
  const view = { period, annualized: years >= 1 ? (1 + period) ** (1 / years) - 1 : null };
  return {
    period: { startDate: from.date }, returns: { twr: { ...view, series: curve }, moneyWeighted: view, returnOnCost: {} },
    risk: { volatility: 0.14, maxDrawdown: -0.11, sharpeRatio: years >= 1 ? 0.71 : null, sortinoRatio: years >= 1 ? 1.02 : null, riskFreeRate: 0.065 },
  };
};

function quotes(id: string) {
  const asset = assets.find((a) => a.id === id)!;
  if (!asset.base) return [];
  let seed = asset.base;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let close = asset.base * 0.5;
  const list = [];
  for (let ago = id === "index" ? 800 : 2200; ago > 0; ago -= 1) {
    if ([0, 6].includes(new Date(today - ago * DAY).getUTCDay())) continue;
    const open = close * (1 + (random() - 0.5) * 0.01);
    close = open * (1 + (random() - 0.485) * 0.03);
    const fund = asset.mic === "XBOM";
    list.push({
      assetId: id, timestamp: iso(ago), currency: "INR", close,
      open: fund ? close : open,
      high: fund ? close : Math.max(open, close) * (1 + random() * 0.01),
      low: fund ? close : Math.min(open, close) * (1 - random() * 0.01),
      volume: fund ? 0 : Math.round(1e6 * (0.5 + random())),
    });
  }
  return list;
}

const trade = (id: string, assetId: string, activityType: string, ago: number, quantity: number, unitPrice: number) => ({
  id, assetId, assetName: assets.find((a) => a.id === assetId)?.name ?? "Example Sold", activityType, date: iso(ago), quantity: String(quantity), unitPrice: String(unitPrice),
  currency: "INR", accountId: "broker", accountName: "Share trading", status: "POSTED",
});
const mixed = (scope: unknown) => { const ids = (scope as { accountIds: string[] }).accountIds; return ids.includes("bonds") && ids.length > 1; };
const store = new Map<string, string>();

export const api = {
  portfolio: {
    getHoldings: async (scope: { accountIds?: string[] }) => holdings(scope.accountIds),
  },
  accounts: { getAll: async () => [
    { id: "broker", name: "Share trading", accountType: "SECURITIES", isArchived: false, trackingMode: "TRANSACTIONS" },
    { id: "funds", name: "Mutual funds", accountType: "SECURITIES", isArchived: false, trackingMode: "TRANSACTIONS" },
    { id: "bonds", name: "Savings bonds", accountType: "SECURITIES", isArchived: false, trackingMode: "HOLDINGS" },
    { id: "bank", name: "Bank", accountType: "CASH", isArchived: false, trackingMode: "TRANSACTIONS" },
  ] },
  performance: {
    calculateHistory: async (type: string, scope: string | { accountIds: string[] }) => {
      if (type === "symbol") {
        if (scope === "^NDX") throw new Error("invented failure");
        const days = scope === "^GSPC" ? 500 : 2000;
        return { returns: { twr: { series: Array.from({ length: days }, (_, i) => ({ date: iso(days - 1 - i).slice(0, 10), value: i / 3000 + 0.05 * Math.sin(i / 50 + String(scope).length) })) } } };
      }
      return mixed(scope) ? { ...result(), returns: { twr: { period: null, series: [], unavailableReason: "Accounts that record trades and accounts that record holdings have no shared return." }, moneyWeighted: {} } } : result();
    },
    calculateSummary: async ({ startDate }: { startDate?: string }) => result(startDate),
  },
  quotes: { getHistory: async (id: string) => quotes(id) },
  activities: {
    getAll: async () => [
      trade("1", "tcs", "BUY", 3000, 5, 900), trade("2", "tcs", "BUY", 700, 10, 1850), trade("3", "tcs", "BUY", 300, 15, 2100),
      trade("4", "tcs", "SELL", 90, 8, 2400), { ...trade("5", "fund", "BUY", 900, 2500, 60), accountId: "funds" },
      trade("6", "bank", "BUY", 1500, 150, 310), trade("7", "mm", "BUY", 1200, 60, 700),
      trade("8", "sold", "BUY", 1600, 10, 400), trade("9", "sold", "SELL", 700, 10, 520),
      ...[20, 110, 200, 290].map((ago, i) => ({ ...trade(`d${i}`, "bank", "DIVIDEND", ago, 0, 0), accountId: "bank", assetName: "Example Bank", amount: String(900 + 450 * i) })),
      { ...trade("i1", "", "INTEREST", 200, 0, 0), assetName: "", amount: "640" },
    ],
  },
  assets: {
    getProfile: async (id: string) => {
      const a = assets.find((x) => x.id === id)!;
      return { id, instrumentType: "EQUITY", instrumentSymbol: a.symbol, instrumentExchangeMic: a.mic, metadata: a.profile ? { profile: a.profile } : {} };
    },
  },
  alternativeAssets: {
    getAll: async () => [
      { id: "flat", kind: "property", name: "Lake View", symbol: "Property", currency: "INR", marketValue: "9000000", valuationDate: iso(3), metadata: { sub_type: "residence" } },
      { id: "car", kind: "vehicle", name: "Car", symbol: "Vehicle", currency: "INR", marketValue: "400000", valuationDate: iso(30), purchasePrice: "900000", purchaseDate: iso(1800) },
    ],
  },
  spending: {
    getEvents: async () => [{ id: "e1", name: "Lake View flat" }],
    getCategories: async () => [{ categoryId: "builder", name: "Builder payment", path: "Lake View / Builder payment" }, { categoryId: "rent", name: "Rental Income", path: "Rental Income" }],
    searchCashActivities: async () => {
      const entry = (id: string, ago: number, netAmount: number, categoryId: string) => ({
        id, eventId: "e1", accountId: "bank", activityDate: iso(ago), netAmount, notes: netAmount < 0 ? "To builder" : "Rent", assignments: [{ categoryId }], splits: [],
      });
      const items = [entry("p", 1500, -6000000, "builder"), ...Array.from({ length: 30 }, (_, i) => entry(`r${i}`, 30 * i + 5, 25000, "rent"))];
      return { items, totalCount: items.length };
    },
  },
  settings: { get: async () => ({ baseCurrency: "INR", timezone: "Asia/Kolkata" }) },
  storage: {
    get: async (key: string) => store.get(key) ?? null,
    set: async (key: string, value: string) => void store.set(key, value),
  },
  navigation: { openExternal: async (url: string) => console.info(`Would open ${url}`) },
  toast: { info: console.info, error: console.error },
  logger: { info: console.info, warn: console.warn, error: console.error },
};
