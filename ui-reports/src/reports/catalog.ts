import type { PeriodId } from "../lib/periods.ts";

export type Filter = "period" | "comparison" | "categories" | "month" | "none";
/** A second choice a report needs beside its dates. */
export type Pick = "account" | "security" | "allocation";

export interface ReportInfo {
  id: string;
  title: string;
  filter: Filter;
  about: string;
  pick?: Pick;
  /** The period a report opens with. */
  period?: PeriodId;
}

export interface Category {
  id: string;
  title: string;
  reports: ReportInfo[];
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
      { id: "net-worth-over-time", title: "Net worth over time", filter: "period", period: "last-12-months", about: "What you were worth at each month end." },
      { id: "account-balances", title: "Account balances", filter: "none", about: "The latest balance of every account." },
      { id: "balance-history", title: "Account balance history", filter: "period", period: "last-12-months", pick: "account", about: "How one account’s balance has moved." },
    ],
  },
  {
    id: "taxes",
    title: "Taxes",
    reports: [
      { id: "tax-transactions", title: "Tax-related transactions", filter: "period", period: "this-year", about: "Dividends, interest and tax, with the tax withheld." },
      { id: "capital-gains", title: "Capital gains", filter: "period", period: "this-year", about: "Each sale matched to what you paid." },
    ],
  },
];

export const RIGHT: Category[] = [
  {
    id: "income-expenses",
    title: "Income and expenses",
    reports: [
      { id: "spending-by-category", title: "Spending by category", filter: "period", about: "Where your money went." },
      { id: "spending-by-payee", title: "Spending by payee", filter: "period", about: "Who you paid." },
      { id: "monthly-income-expenses", title: "Monthly income and expenses", filter: "period", period: "last-12-months", about: "Each category, month by month." },
      { id: "income-spending-time", title: "Income and spending over time", filter: "period", period: "last-12-months", about: "What came in, went out and was left over." },
      { id: "transactions-by-category", title: "Transactions by category", filter: "period", about: "Every transaction, grouped by category." },
      { id: "transactions-by-payee", title: "Transactions by payee", filter: "period", about: "Every transaction, grouped by payee." },
      { id: "account-transactions", title: "Account transactions", filter: "period", pick: "account", about: "Everything that happened in one account." },
      { id: "budget", title: "Budget", filter: "month", about: "Planned against actual, for a month." },
    ],
  },
  {
    id: "investment",
    title: "Investment",
    reports: [
      { id: "portfolio-by-type", title: "Portfolio value by investment type", filter: "none", about: "Your investments grouped by type." },
      { id: "portfolio-by-account", title: "Portfolio value by investment account", filter: "none", about: "Value, cash and gain in each investment account." },
      { id: "performance-by-account", title: "Performance by investment account", filter: "period", period: "this-year", about: "Gain and return of each investment account." },
      { id: "performance-by-type", title: "Performance by investment type", filter: "none", about: "Gain on what you hold, by type." },
      { id: "price-history", title: "Price history", filter: "period", period: "last-12-months", pick: "security", about: "The price of one security." },
      { id: "investment-transactions", title: "Investment transactions", filter: "period", period: "this-year", about: "Buys, sells and dividends." },
      { id: "asset-allocation", title: "Asset allocation", filter: "none", pick: "allocation", about: "How your investments are spread." },
    ],
  },
  {
    id: "comparison",
    title: "Comparison reports",
    reports: [
      { id: "compare-categories", title: "Spending by category comparison", filter: "comparison", about: "Two periods side by side, by category." },
      { id: "compare-payees", title: "Spending by payee comparison", filter: "comparison", about: "Two periods side by side, by payee." },
      { id: "compare-income", title: "Income and spending comparison", filter: "comparison", about: "Two periods of income and spending side by side." },
    ],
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
