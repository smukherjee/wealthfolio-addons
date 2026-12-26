export type Filter = "period" | "comparison" | "categories" | "none";

export interface ReportInfo {
  id: string;
  title: string;
  filter: Filter;
  about: string;
}

export interface Category {
  id: string;
  title: string;
  reports: ReportInfo[];
  /** Listed in grey until they are built. */
  planned: string[];
}

export const PRESETS: ReportInfo[] = [
  {
    id: "bills-per-month",
    title: "Bills per month",
    filter: "categories",
    about: "Spending on your bills over the last 12 months.",
  },
  {
    id: "cash-per-month",
    title: "Cash withdrawals per month",
    filter: "categories",
    about: "Cash taken out over the last 12 months.",
  },
];

/** Categories chosen the first time a preset is opened, by category name. */
export const PRESET_PATTERNS: Record<string, RegExp> = {
  "bills-per-month": /\b(bills?|utilit(y|ies))\b/i,
  "cash-per-month": /\b(cash|atm)\b/i,
};

export const DEFAULT_FAVORITES = PRESETS.map((p) => p.id);

export const LEFT: Category[] = [
  {
    id: "assets",
    title: "Assets and liabilities",
    reports: [
      { id: "net-worth", title: "Net worth", filter: "none", about: "Everything you own, less everything you owe." },
      { id: "credit-card-debt", title: "Credit card debt", filter: "none", about: "What you owe on each card." },
    ],
    planned: ["Net worth over time", "Account balances", "Account balance history"],
  },
  {
    id: "taxes",
    title: "Taxes",
    reports: [
      { id: "tax-transactions", title: "Tax-related transactions", filter: "period", about: "Dividends, interest and tax, with the tax withheld." },
      { id: "capital-gains", title: "Capital gains", filter: "period", about: "Each sale matched to what you paid." },
    ],
    planned: [],
  },
];

export const RIGHT: Category[] = [
  {
    id: "income-expenses",
    title: "Income and expenses",
    reports: [
      { id: "spending-by-category", title: "Spending by category", filter: "period", about: "Where your money went." },
      { id: "spending-by-payee", title: "Spending by payee", filter: "period", about: "Who you paid." },
    ],
    planned: [
      "Monthly income and expenses",
      "Transactions by category",
      "Transactions by payee",
      "Account transactions",
      "Income and spending over time",
      "Budget",
    ],
  },
  {
    id: "investment",
    title: "Investment",
    reports: [
      { id: "portfolio-by-type", title: "Portfolio value by investment type", filter: "none", about: "Your investments grouped by type." },
      { id: "portfolio-by-account", title: "Portfolio value by investment account", filter: "none", about: "Value, cash and gain in each investment account." },
    ],
    planned: [
      "Performance by investment account",
      "Performance by investment type",
      "Price history",
      "Investment transactions",
      "Asset allocation",
    ],
  },
  {
    id: "comparison",
    title: "Comparison reports",
    reports: [
      { id: "compare-categories", title: "Spending by category comparison", filter: "comparison", about: "Two periods side by side, by category." },
      { id: "compare-payees", title: "Spending by payee comparison", filter: "comparison", about: "Two periods side by side, by payee." },
    ],
    planned: ["Income and spending comparison"],
  },
];

export const MONTHLY: ReportInfo = {
  id: "monthly",
  title: "Monthly report",
  filter: "none",
  about: "Income, spending and savings, against the month before.",
};

const ALL = [...PRESETS, ...[...LEFT, ...RIGHT].flatMap((c) => c.reports), MONTHLY];
export const findReport = (id: string | null) => ALL.find((r) => r.id === id);
