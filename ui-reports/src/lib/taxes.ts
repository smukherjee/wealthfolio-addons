import type { ActivityDetails, CashActivity, SpendCategory } from "@wealthfolio/addon-sdk";
import type { Link } from "./links.ts";
import { type RateFn, type ReportData, type Row, sum, toNumber } from "./model.ts";

type Group = "Dividends" | "Interest" | "Tax paid";
const GROUPS: Group[] = ["Dividends", "Interest", "Tax paid"];

interface Item {
  id: string;
  group: Group;
  date: string;
  account: string;
  name: string;
  amount: number;
  withheld: number;
  link: Link;
}

/** What a security-account activity is for tax, from its type alone. */
export function activityTaxGroup(a: ActivityDetails, isCard: boolean): Group | undefined {
  const subtype = a.subtype ?? "";
  if (a.activityType === "DIVIDEND") return subtype === "RETURN_OF_CAPITAL" ? undefined : "Dividends";
  if (a.activityType === "INTEREST") {
    const isCharge = isCard || subtype === "INTEREST_CHARGE" || subtype.startsWith("LIABILITY_");
    return isCharge ? undefined : "Interest";
  }
  if (a.activityType === "TAX") return "Tax paid";
  if (a.activityType === "CREDIT" && subtype === "TAX_REFUND") return "Tax paid";
  return undefined;
}

/** What a Spending category is for tax, from its name. */
export function categoryTaxGroup(category: SpendCategory): Group | undefined {
  if (category.kind === "income") {
    if (/\bdividends?\b/i.test(category.path)) return "Dividends";
    if (/\binterest\b/i.test(category.path)) return "Interest";
  }
  if (category.kind === "expense" && /\b(tax|taxes|tds)\b/i.test(category.path)) return "Tax paid";
  return undefined;
}

export function buildTaxTransactions(input: {
  activities: ActivityDetails[];
  cash: CashActivity[];
  categories: SpendCategory[];
  cardAccounts: Set<string>;
  accountNames: Map<string, string>;
  base: string;
  rate: RateFn;
  dateOf: (timestamp: string) => string;
}): ReportData {
  const { base, rate, dateOf } = input;
  const items: Item[] = [];
  const seen = new Set<string>();
  let unconverted = 0;

  for (const a of input.activities) {
    if (a.status && a.status !== "POSTED") continue;
    const group = activityTaxGroup(a, input.cardAccounts.has(a.accountId));
    if (!group) continue;
    seen.add(a.id);
    const date = dateOf(a.date);
    const fx = rate(a.currency, date);
    if (fx === null) {
      unconverted += 1;
      continue;
    }
    const net = Math.abs(toNumber(a.amount) ?? (toNumber(a.quantity) ?? 0) * (toNumber(a.unitPrice) ?? 0));
    const tax = Math.abs(toNumber(a.tax) ?? 0);
    const isTax = group === "Tax paid";
    const refund = a.activityType === "CREDIT" || a.subtype === "TAX_REFUND";
    items.push({
      id: a.id,
      group,
      date,
      account: a.accountName,
      link: { to: "activity", account: a.accountId, date, type: a.activityType },
      name: a.assetName || a.assetSymbol || a.description || a.comment || group,
      // The stored amount is what arrived; income is reported before charges.
      amount: (isTax ? (refund ? -net : net || tax) : net + tax + Math.abs(toNumber(a.fee) ?? 0)) * fx,
      withheld: isTax ? 0 : tax * fx,
    });
  }

  const groupOf = new Map(input.categories.map((c) => [c.categoryId, categoryTaxGroup(c)]));
  for (const a of input.cash) {
    if (seen.has(a.id) || a.cashFlowBucket === "neutral") continue;
    const fx = a.currency === base ? 1 : a.netAmount && a.netAmountBase != null ? a.netAmountBase / a.netAmount : null;
    const parts = a.splits.length
      ? a.splits.map((s) => ({ categoryId: s.categoryId, amount: Math.sign(a.netAmount) * Math.abs(Number(s.amount)) }))
      : a.assignments.slice(0, 1).map((s) => ({ categoryId: s.categoryId, amount: a.netAmount }));
    parts.forEach((part, i) => {
      const group = groupOf.get(part.categoryId);
      if (!group) return;
      if (fx === null) {
        unconverted += 1;
        return;
      }
      items.push({
        id: `${a.id}-${i}`,
        group,
        date: dateOf(a.activityDate),
        account: input.accountNames.get(a.accountId) ?? "",
        link: {
          to: "spending",
          accounts: [a.accountId],
          range: { start: dateOf(a.activityDate), end: dateOf(a.activityDate) },
          payee: a.payee?.id,
        },
        name: a.payee?.name ?? a.description ?? a.notes ?? group,
        amount: (group === "Tax paid" ? -part.amount : part.amount) * fx,
        withheld: 0,
      });
    });
  }

  const of = (group: Group) =>
    items.filter((i) => i.group === group).sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  const amount = (group: Group) => sum(of(group).map((i) => i.amount));
  const withheld = sum(items.map((i) => i.withheld));
  const row = (i: Item): Row => ({
    id: i.id,
    link: i.link,
    cells: { date: i.date, account: i.account, name: i.name, amount: i.amount, withheld: i.withheld || null },
  });

  return {
    currency: base,
    columns: [
      { key: "date", label: "Date", kind: "date" },
      { key: "name", label: "Description", kind: "text" },
      { key: "account", label: "Account", kind: "text" },
      { key: "amount", label: "Amount", kind: "money" },
      { key: "withheld", label: "Tax withheld", kind: "money" },
    ],
    sections: GROUPS.map((group) => ({
      title: group,
      rows: of(group).map(row),
      total: {
        id: `${group}-total`,
        cells: {
          date: `Total ${group.toLowerCase()}`,
          amount: amount(group),
          withheld: sum(of(group).map((i) => i.withheld)) || null,
        },
      },
    })).filter((s) => s.rows.length > 0),
    headline: [
      { label: "Dividends", value: amount("Dividends"), kind: "money" },
      { label: "Interest", value: amount("Interest"), kind: "money" },
      { label: "Tax paid and withheld", value: amount("Tax paid") + withheld, kind: "money" },
    ],
    notes: [
      "Lists dividend, interest and tax transactions, plus Spending transactions in categories named for dividends, interest or tax. Sales are in the capital gains report.",
      "Dividends and interest are shown before any tax recorded on the transaction. Taxes on trades are not listed.",
      ...(unconverted ? [`${unconverted} ${unconverted === 1 ? "transaction is" : "transactions are"} left out because no exchange rate was available.`] : []),
    ],
    empty: items.length ? undefined : "No tax-related transactions in this period.",
  };
}
