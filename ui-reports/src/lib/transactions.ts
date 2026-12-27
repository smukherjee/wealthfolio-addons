// Transaction listings: by category, by payee, by account and investment trades.
import type { Account, ActivityDetails, CashActivity, SpendCategory } from "@wealthfolio/addon-sdk";
import { type RateFn, type ReportData, type Row, type Section, sum, toNumber } from "./model.ts";
import { fxNote, spendingInBase } from "./spending.ts";

const SEPARATOR = " / ";

interface Line {
  id: string;
  date: string;
  kind: "Spending" | "Income";
  category: string;
  payee: string;
  account: string;
  accountId: string;
  payeeId: string | null;
  categoryId?: string;
  amount: number;
}

interface CashInput {
  activities: CashActivity[];
  categories: SpendCategory[];
  excluded: string[];
  accountNames: Map<string, string>;
  base: string;
  dateOf: (timestamp: string) => string;
}

/** Each spending or income transaction, one line per category it is split over. */
export function cashLines(input: CashInput): { lines: Line[]; unconverted: number } {
  const paths = new Map(input.categories.map((c) => [c.categoryId, c.path]));
  const excludedPaths = input.excluded.flatMap((id) => paths.get(id) ?? []);
  const isExcluded = (categoryId: string) => {
    const path = paths.get(categoryId);
    return path !== undefined && excludedPaths.some((e) => path === e || path.startsWith(e + SEPARATOR));
  };
  const lines: Line[] = [];
  let unconverted = 0;

  for (const a of input.activities) {
    if (a.cashFlowBucket !== "spending" && a.cashFlowBucket !== "income") continue;
    const spending = a.cashFlowBucket === "spending";
    const amount = spending
      ? spendingInBase(a, input.base)
      : a.currency === input.base
        ? a.netAmount
        : (a.netAmountBase ?? null);
    if (amount === null) {
      unconverted += 1;
      continue;
    }
    if (amount === 0) continue;
    const all = a.splits.length
      ? a.splits.map((s) => ({ categoryId: s.categoryId, weight: Math.abs(Number(s.amount)) }))
      : [{ categoryId: a.assignments[0]?.categoryId, weight: 1 }];
    const parts = all.filter((p) => !p.categoryId || !isExcluded(p.categoryId));
    const weight = sum(parts.map((p) => p.weight));
    parts.forEach((part, i) => {
      if (!weight) return;
      lines.push({
        id: `${a.id}-${i}`,
        date: input.dateOf(a.activityDate),
        kind: spending ? "Spending" : "Income",
        category: part.categoryId ? (paths.get(part.categoryId) ?? "Unknown category") : "Uncategorized",
        payee: a.payee?.name ?? "No payee",
        account: input.accountNames.get(a.accountId) ?? "",
        accountId: a.accountId,
        payeeId: a.payee?.id ?? null,
        categoryId: part.categoryId,
        amount: (amount * part.weight) / weight,
      });
    });
  }
  lines.sort((a, b) => a.date.localeCompare(b.date) || a.payee.localeCompare(b.payee));
  return { lines, unconverted };
}

export function buildTransactions(by: "category" | "payee", input: CashInput): ReportData {
  const { lines, unconverted } = cashLines(input);
  const groups = new Map<string, Line[]>();
  for (const line of lines) {
    const top = line.category.split(SEPARATOR)[0];
    const title = by === "category" ? `${line.kind}: ${top}` : line.kind === "Income" ? `Income: ${line.payee}` : line.payee;
    groups.set(title, [...(groups.get(title) ?? []), line]);
  }
  const amountOf = (list: Line[]) => sum(list.map((l) => l.amount));
  const ordered = [...groups].sort(
    ([, a], [, b]) => a[0].kind.localeCompare(b[0].kind) * -1 || amountOf(b) - amountOf(a),
  );
  const row = (l: Line): Row => ({
    id: l.id,
    link: {
      to: "spending",
      accounts: [l.accountId],
      range: { start: l.date, end: l.date },
      payee: l.payeeId,
      // Without a payee, the category narrows the day's list further.
      ...(l.payeeId || !l.categoryId ? {} : { categories: [l.categoryId] }),
      flows: [l.kind === "Income" ? "income" : "spending"],
    },
    cells: {
      date: l.date,
      payee: l.payee,
      category: l.category,
      account: l.account,
      amount: l.amount,
    },
  });
  const spent = amountOf(lines.filter((l) => l.kind === "Spending"));
  const earned = amountOf(lines.filter((l) => l.kind === "Income"));
  return {
    currency: input.base,
    columns: [
      { key: "date", label: "Date", kind: "date" },
      by === "category"
        ? { key: "payee", label: "Payee", kind: "text" }
        : { key: "category", label: "Category", kind: "text" },
      ...(by === "category" ? [{ key: "category", label: "Category", kind: "text" } as const] : []),
      { key: "account", label: "Account", kind: "text" },
      { key: "amount", label: "Amount", kind: "money" },
    ],
    sections: ordered.map(([title, list]): Section => ({
      title,
      rows: list.map(row),
      total: { id: `${title}-total`, cells: { date: "Total", amount: amountOf(list) } },
    })),
    headline: [
      { label: "Spending", value: spent, kind: "money" },
      { label: "Income", value: earned, kind: "money" },
      { label: "Transactions", value: lines.length, kind: "number" },
    ],
    notes: [
      "Covers the accounts turned on for Spending. Refunds show as negative amounts; transfers, savings and excluded categories are left out.",
      ...fxNote(unconverted),
    ],
    empty: lines.length ? undefined : "No spending or income in this period.",
  };
}

const TYPE_NAMES: Record<string, string> = {
  BUY: "Buy",
  SELL: "Sell",
  DIVIDEND: "Dividend",
  INTEREST: "Interest",
  DEPOSIT: "Deposit",
  WITHDRAWAL: "Withdrawal",
  TRANSFER_IN: "Transfer in",
  TRANSFER_OUT: "Transfer out",
  FEE: "Fee",
  TAX: "Tax",
  SPLIT: "Split",
  CREDIT: "Credit",
  ADJUSTMENT: "Adjustment",
};
const typeName = (type: string) => TYPE_NAMES[type] ?? type;

const isPosted = (a: ActivityDetails) => !a.status || a.status === "POSTED";
const isSecurity = (a: ActivityDetails) => Boolean(a.assetSymbol) && !a.assetSymbol.startsWith("$CASH");

const size = (a: ActivityDetails) =>
  Math.abs(toNumber(a.amount) ?? (toNumber(a.quantity) ?? 0) * (toNumber(a.unitPrice) ?? 0));

/** Money into (positive) or out of the account, in the transaction's own currency. */
export function cashEffect(a: ActivityDetails, isCard: boolean): number {
  const subtype = a.subtype ?? "";
  const amount = size(a);
  switch (a.activityType) {
    case "DEPOSIT":
    case "CREDIT":
    case "SELL":
      return amount;
    case "WITHDRAWAL":
    case "BUY":
      return -amount;
    case "FEE":
      return -(amount || Math.abs(toNumber(a.fee) ?? 0));
    case "TAX":
      return -(amount || Math.abs(toNumber(a.tax) ?? 0));
    case "DIVIDEND":
      return subtype === "DRIP" || subtype === "DIVIDEND_IN_KIND" ? 0 : amount;
    case "INTEREST":
      if (subtype === "STAKING_REWARD") return 0;
      return isCard || subtype === "INTEREST_CHARGE" || subtype.startsWith("LIABILITY_") ? -amount : amount;
    case "TRANSFER_IN":
    case "TRANSFER_OUT":
      // A transfer of shares moves no money.
      if (isSecurity(a) && toNumber(a.quantity)) return 0;
      return a.activityType === "TRANSFER_IN" ? amount : -amount;
    default:
      return 0;
  }
}

export function buildAccountTransactions(
  account: Account,
  activities: ActivityDetails[],
  dateOf: (timestamp: string) => string,
): ReportData {
  const isCard = account.accountType === "CREDIT_CARD";
  const list = activities
    .filter((a) => a.accountId === account.id && isPosted(a))
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  const other = list.some((a) => a.currency !== account.currency);
  let moneyIn = 0;
  let moneyOut = 0;
  const rows = list.map((a): Row => {
    const effect = cashEffect(a, isCard);
    const own = a.currency === account.currency;
    if (own && effect > 0) moneyIn += effect;
    if (own && effect < 0) moneyOut -= effect;
    return {
      id: a.id,
      link: { to: "activity", account: a.accountId, date: dateOf(a.date), type: a.activityType },
      cells: {
        date: dateOf(a.date),
        type: typeName(a.activityType),
        name: (isSecurity(a) ? a.assetName || a.assetSymbol : "") || a.description || a.comment || "",
        currency: a.currency,
        // Another currency is shown as a bare number beside its code.
        in: effect > 0 && own ? effect : null,
        out: effect < 0 && own ? -effect : null,
        other: own || !effect ? null : effect,
      },
    };
  });
  return {
    currency: account.currency,
    columns: [
      { key: "date", label: "Date", kind: "date" },
      { key: "type", label: "Type", kind: "text" },
      { key: "name", label: "Description", kind: "text" },
      { key: "in", label: "Money in", kind: "money" },
      { key: "out", label: "Money out", kind: "money" },
      ...(other
        ? ([
            { key: "currency", label: "Currency", kind: "text" },
            { key: "other", label: "Other currency", kind: "number" },
          ] as const)
        : []),
    ],
    sections: [{ rows }],
    total: { id: "total", cells: { date: "Total", in: moneyIn, out: moneyOut } },
    headline: [
      { label: "Money in", value: moneyIn, kind: "money" },
      { label: "Money out", value: moneyOut, kind: "money" },
      { label: "Net", value: moneyIn - moneyOut, kind: "gain" },
    ],
    notes: [
      "Cash moved by each posted transaction. A transfer of shares shows no money.",
      ...(other ? [`Totals cover ${account.currency} only; other currencies are listed but not added.`] : []),
    ],
    empty: rows.length ? undefined : "No transactions in this account in this period.",
  };
}

const TRADE_TYPES = new Set(["BUY", "SELL", "DIVIDEND", "INTEREST", "SPLIT", "TRANSFER_IN", "TRANSFER_OUT", "ADJUSTMENT"]);

export function buildInvestmentTransactions(input: {
  activities: ActivityDetails[];
  accounts: Set<string>;
  base: string;
  rate: RateFn;
  dateOf: (timestamp: string) => string;
}): ReportData {
  const list = input.activities
    .filter((a) => input.accounts.has(a.accountId) && isPosted(a) && TRADE_TYPES.has(a.activityType) && isSecurity(a))
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  const totals: Record<string, number> = { BUY: 0, SELL: 0, DIVIDEND: 0 };
  let unconverted = 0;
  const rows = list.map((a): Row => {
    const date = input.dateOf(a.date);
    const traded = a.activityType === "BUY" || a.activityType === "SELL" || a.activityType === "DIVIDEND" || a.activityType === "INTEREST";
    const fx = input.rate(a.currency, date);
    const amount = traded && fx !== null ? size(a) * fx : null;
    if (traded && fx === null) unconverted += 1;
    if (amount !== null && a.activityType in totals) totals[a.activityType] += amount;
    return {
      id: a.id,
      link: { to: "activity", account: a.accountId, date, type: a.activityType, search: a.assetSymbol },
      cells: {
        date,
        type: typeName(a.activityType),
        name: a.assetName || a.assetSymbol,
        account: a.accountName,
        quantity: toNumber(a.quantity) || null,
        price: toNumber(a.unitPrice) || null,
        currency: a.currency,
        amount,
      },
    };
  });
  return {
    currency: input.base,
    columns: [
      { key: "date", label: "Date", kind: "date" },
      { key: "type", label: "Type", kind: "text" },
      { key: "name", label: "Security", kind: "text" },
      { key: "account", label: "Account", kind: "text" },
      { key: "quantity", label: "Quantity", kind: "number" },
      { key: "price", label: "Price", kind: "number" },
      { key: "currency", label: "Currency", kind: "text" },
      { key: "amount", label: `Amount (${input.base})`, kind: "money" },
    ],
    sections: [{ rows }],
    headline: [
      { label: "Bought", value: totals.BUY, kind: "money" },
      { label: "Sold", value: totals.SELL, kind: "money" },
      { label: "Dividends", value: totals.DIVIDEND, kind: "money" },
    ],
    notes: ["Securities in investment accounts. Price is in the transaction’s own currency.", ...fxNote(unconverted)],
    empty: rows.length ? undefined : "No investment transactions in this period.",
  };
}
