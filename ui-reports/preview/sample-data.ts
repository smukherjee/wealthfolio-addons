// Every name and amount here is invented.
const pad = (n: number) => String(n).padStart(2, "0");
const today = new Date().toISOString().slice(0, 10);
const at = (date: string) => `${date}T00:00:00.000Z`;

const accounts = [
  ["salary", "Salary account", "CASH"],
  ["savings", "Savings account", "CASH"],
  ["card", "Rewards card", "CREDIT_CARD"],
  ["travel", "Travel card", "CREDIT_CARD"],
  ["broker", "Share trading", "SECURITIES"],
  ["funds", "Mutual funds", "SECURITIES"],
].map(([id, name, accountType]) => ({ id, name, accountType, currency: "INR", isArchived: false, isActive: true }));

const value = (accountId: string, cash: number, invested = 0, cost = 0) => ({
  accountId, valuationDate: today, cashBalance: cash, cashBalanceBase: cash, investmentMarketValueBase: invested,
  totalValueBase: cash + invested, costBasisBase: cost, investmentMarketValue: invested, totalValue: cash + invested, valueStatus: "complete", basisStatus: "complete",
});
const valuations = [
  value("salary", 184250), value("savings", 612000), value("card", -48320.5), value("travel", -12900),
  value("broker", 22500, 1284000, 962000), value("funds", 0, 2150000, 1610000),
];

/** A month's worth of slow growth for each month before today. */
const monthsAgo = (date: string) => (Date.parse(today) - Date.parse(date)) / (30.4 * 86_400_000);
function history(accountId: string, start: string, end: string) {
  const now = valuations.find((v) => v.accountId === accountId)!;
  const days = Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000);
  return Array.from({ length: days + 1 }, (_, i) => {
    const date = new Date(Date.parse(start) + i * 86_400_000).toISOString().slice(0, 10);
    const factor = 1 - 0.015 * monthsAgo(date) + 0.02 * Math.sin(monthsAgo(date));
    return { ...value(accountId, now.cashBalance * factor, now.investmentMarketValue * factor), valuationDate: date };
  });
}
const prices = (assetId: string, last: number) =>
  Array.from({ length: 400 }, (_, i) => {
    const date = new Date(Date.parse(today) - (399 - i) * 86_400_000).toISOString().slice(0, 10);
    return { assetId, timestamp: at(date), close: Math.round(last * (1 - (399 - i) / 1600 + 0.04 * Math.sin(i / 19))), currency: "INR" };
  });

const categories = [
  ["cat_bills", "Bills & Utilities"], ["cat_power", "Bills & Utilities / Electricity"], ["cat_phone", "Bills & Utilities / Phone"],
  ["cat_food", "Food & Dining"], ["cat_groceries", "Food & Dining / Groceries"], ["cat_eating", "Food & Dining / Restaurants"],
  ["cat_home", "Housing / Rent"], ["cat_travel", "Transport / Taxi"], ["cat_cash", "Cash Withdrawal"], ["cat_tax", "Taxes / Income Tax"],
].map(([categoryId, path]) => ({ kind: "expense", taxonomyId: "spending", categoryId, key: categoryId, name: path.split(" / ").at(-1)!, path }));
const income = [
  ["inc_salary", "Salary"], ["inc_interest", "Interest"],
].map(([categoryId, path]) => ({ kind: "income", taxonomyId: "income", categoryId, key: categoryId, name: path, path }));

interface Entry { id: string; date: string; categoryId: string; payee: string | null; amount: number; bucket: "spending" | "income" }
const entries: Entry[] = [];
const start = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1 - 26, 1));
for (let m = 0; m <= 26; m += 1) {
  const month = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + m, 1));
  const wave = 1 + 0.25 * Math.sin(m * 1.3);
  const add = (day: number, categoryId: string, payee: string | null, amount: number, bucket: Entry["bucket"] = "spending") => {
    const date = `${month.getUTCFullYear()}-${pad(month.getUTCMonth() + 1)}-${pad(day)}`;
    if (date <= today) entries.push({ id: `c${entries.length}`, date, categoryId, payee, amount: Math.round(amount), bucket });
  };
  add(1, "inc_salary", "Example Employer", 185000, "income");
  add(2, "cat_home", "Lakeside Apartments", 42000);
  add(4, "cat_power", "City Power", 3400 * wave);
  add(5, "cat_phone", "Clear Mobile", 899);
  add(6, "cat_groceries", "Green Basket", 9200 * wave);
  add(9, "cat_eating", "Blue Heron Cafe", 3100 / wave);
  add(12, "cat_cash", null, 10000);
  add(15, "cat_travel", "Metro Cabs", 2600 * wave);
  add(18, "cat_groceries", "Green Basket", 6100);
  add(19, "cat_groceries", "Green Basket", -450);
  add(21, "cat_bills", "Fast Fibre", 1180);
  add(22, "__uncategorized__", "Corner Store", 1750 / wave);
  if (month.getUTCMonth() % 3 === 2) {
    add(14, "cat_tax", "Income Tax Department", 25000);
    add(24, "inc_interest", "Savings interest", 5200, "income");
  }
}

const within = (request: { startDate: string; endDate: string }) =>
  entries.filter((e) => at(e.date) >= request.startDate && at(e.date) <= request.endDate);

function spendingReport(request: { startDate: string; endDate: string }) {
  const found = within(request);
  const total = (bucket: string) => found.filter((e) => e.bucket === bucket).reduce((a, e) => a + e.amount, 0);
  const breakdown = (bucket: string) =>
    [...new Set(found.filter((e) => e.bucket === bucket).map((e) => e.categoryId))].map((categoryId) => {
      const own = found.filter((e) => e.categoryId === categoryId);
      return { taxonomyId: bucket, categoryId, amount: own.reduce((a, e) => a + e.amount, 0), count: own.length };
    });
  const saved = total("income") > 0 ? 30000 : 0;
  return {
    baseCurrency: "INR",
    current: { income: total("income"), outflow: total("spending"), saved, net: total("income") - total("spending") - saved, count: found.length },
    prior: { income: 0, outflow: 0, saved: 0, net: 0, count: 0 },
    spendingBreakdown: breakdown("spending"), incomeBreakdown: breakdown("income"), savingsBreakdown: [], byDay: [],
    byDayByCategory: found.filter((e) => e.bucket === "spending").map((e) => ({ date: e.date, taxonomyId: "spending", categoryId: e.categoryId, amount: e.amount, count: 1 })),
  };
}

const holding = (id: string, name: string, type: string | null, marketValue: number, cost: number) => ({
  id, holdingType: "security", localCurrency: "INR", marketValue: { base: marketValue, local: marketValue }, costBasis: { base: cost, local: cost },
  income: { base: marketValue * 0.01 }, realizedGain: { base: id === "ALP" ? 12000 : 0 },
  instrument: {
    id, name, symbol: id,
    classifications: {
      assetType: type ? { name: type } : null,
      assetClasses: [{ topLevelCategory: { name: id === "DBT" ? "Fixed income" : id === "GLD" ? "Commodities" : "Equity" }, weight: 10000 }],
      sectors: id === "ALP" ? [{ topLevelCategory: { name: "Materials" }, weight: 10000 }] : id === "BLU" ? [{ topLevelCategory: { name: "Financials" }, weight: 10000 }] : [],
      regions: [{ topLevelCategory: { name: "Asia" }, weight: id === "IDX" ? 7000 : 10000 }],
      customGroups: [],
    },
  },
});
const holdings = [
  holding("ALP", "Alpine Steel", "Stock", 640000, 420000), holding("BLU", "Bluewater Bank", "Stock", 444000, 402000),
  holding("GLD", "Gold ETF", "ETF", 200000, 140000), holding("IDX", "Broad Index Fund", "Mutual fund", 1450000, 1010000),
  holding("DBT", "Short Term Debt Fund", "Mutual fund", 700000, 600000),
  { id: "cash", holdingType: "cash", localCurrency: "INR", marketValue: { base: 22500, local: 22500 } },
];

const year = +today.slice(5, 7) >= 4 ? +today.slice(0, 4) : +today.slice(0, 4) - 1;
let serial = 0;
const activity = (activityType: string, date: string, asset: string, quantity: number, amount: number, extra = {}) => ({
  id: `a${(serial += 1)}`, activityType, date: at(date), quantity: String(quantity), unitPrice: null, amount: String(amount), fee: "0", tax: "0",
  currency: "INR", accountId: "broker", accountName: "Share trading", assetId: asset, assetSymbol: asset, assetName: asset, createdAt: at(date),
  status: "POSTED", ...extra,
});
const activities = [
  activity("BUY", `${year - 3}-06-10`, "Alpine Steel", 100, 52000), activity("BUY", `${year}-04-12`, "Alpine Steel", 50, 41000),
  activity("SELL", `${year}-04-28`, "Alpine Steel", 120, 104000), activity("BUY", `${year - 1}-12-02`, "Bluewater Bank", 200, 88000),
  activity("SELL", `${year}-04-20`, "Bluewater Bank", 80, 31200), activity("SELL", `${year}-04-22`, "Harbour Foods", 10, 6400),
  activity("DIVIDEND", `${year}-04-15`, "Alpine Steel", 0, 2700, { tax: "300" }), activity("DIVIDEND", `${year}-04-25`, "Bluewater Bank", 0, 1800),
  activity("TAX", `${year}-04-30`, "", 0, 950, { assetName: "", assetSymbol: "", description: "Capital gains tax" }),
];

const stored = new Map<string, string>();
const fine = async <T,>(result: T) => result;

export const api = {
  accounts: { getAll: () => fine(accounts) },
  portfolio: {
    getLatestValuations: (ids: string[]) => fine(valuations.filter((v) => ids.includes(v.accountId))),
    getHoldings: () => fine(holdings),
    getHistoricalValuations: (id: string, start: string, end: string) => fine(history(id, start, end)),
  },
  alternativeAssets: {
    getAll: () =>
      fine([
        { id: "home", kind: "property", name: "Lakeside flat", currency: "INR", marketValue: "9500000" },
        { id: "car", kind: "vehicle", name: "Hatchback", currency: "INR", marketValue: "420000" },
        { id: "loan", kind: "liability", name: "Home loan", currency: "INR", marketValue: "3850000", linkedAssetId: "home" },
      ]),
  },
  activities: { getAll: () => fine(activities) },
  spending: {
    isEnabled: () => fine(true),
    getContext: () => fine({ enabled: true, accountIds: ["salary"], excludedCategoryIds: [] }),
    getBudget: (periodKey: string) => {
      const row = (categoryId: string, name: string, target: number, actual: number) =>
        ({ taxonomyId: "spending", categoryId, name, target, actual, remaining: target - actual });
      const food = [row("cat_groceries", "Groceries", 16000, 14850), row("cat_eating", "Restaurants", 3000, 3400)];
      return fine({
        computed: {
          currency: "INR", periodKey,
          groupRows: [{ group: { id: "needs", name: "Needs" }, plannedTotal: 19000, actual: 18250, remaining: 750, categories: food }],
          ungroupedRows: [row("cat_travel", "Taxi", 3000, 2600)],
          incomeRows: [row("inc_salary", "Salary", 185000, 185000)],
          totals: { spendingPlanned: 22000, spendingActual: 20850, spendingRemaining: 1150 },
        },
      });
    },
    getCategories: (kind?: string) => fine([...categories, ...income].filter((c) => !kind || c.kind === kind)),
    getReport: (request: { startDate: string; endDate: string }) => fine(spendingReport(request)),
    searchCashActivities: async (request: { startDate: string; endDate: string }) => {
      const items = within(request).map((e) => {
        const net = e.bucket === "income" ? e.amount : -e.amount;
        return {
          id: e.id, accountId: "salary", currency: "INR", activityDate: at(e.date), status: "POSTED", cashFlowBucket: e.bucket,
          visibleSpendingAmount: e.bucket === "spending" ? e.amount : 0, netAmount: net, netAmountBase: net, splits: [],
          assignments: [{ categoryId: e.categoryId }], payee: e.payee ? { id: e.payee, name: e.payee } : null,
        };
      });
      return { items, totalCount: items.length, baseCurrency: "INR" };
    },
  },
  performance: {
    calculateSummary: (request: { scope: { accountIds: string[] } }) => {
      const n = request.scope.accountIds.length;
      return fine({
        scope: { currency: "INR" }, attribution: { realizedPnl: 31600 },
        returns: { twr: { period: 0.084 }, moneyWeighted: { period: 0.079 } },
        amounts: { startValue: 1500000 * n, moneyIn: 120000 * n, moneyOut: 0, gain: 136000 * n, endValue: 1756000 * n },
      });
    },
  },
  quotes: {
    getHistory: (id: string) => {
      const owned: Record<string, number> = { home: 9500000, car: 420000, loan: 3850000 };
      return fine(prices(id, owned[id] ?? (id === "ALP" ? 940 : 510)));
    },
  },
  exchangeRates: { getRatesForDates: () => fine([]) },
  settings: { get: () => fine({ baseCurrency: "INR", timezone: "Asia/Kolkata" }) },
  storage: {
    get: async (key: string) => stored.get(key) ?? null,
    set: async (key: string, text: string) => void stored.set(key, text),
  },
  files: {
    openSaveDialog: async (content: string, name: string) => console.info(`Would save ${name}:\n${content}`),
  },
  logger: console,
  toast: { error: (message: string) => console.error(message), success: (message: string) => console.info(message) },
};
