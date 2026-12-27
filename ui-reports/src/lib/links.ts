// Where a report row leads in Wealthfolio, with filters matching what the row counts.
import type { DateRange } from "./periods.ts";

export type Link =
  | { to: "account"; id: string }
  | { to: "asset"; id: string }
  | {
      to: "spending";
      /** The row's own dates; without them the report's period applies. */
      range?: DateRange;
      accounts?: string[];
      /** Null for transactions with no payee. */
      payee?: string | null;
      categories?: string[];
      subcategory?: string;
      uncategorized?: boolean;
      flows?: ("spending" | "income")[];
    }
  | { to: "activity"; account: string; date: string; type: string; search?: string };

export function hrefFor(link: Link, period?: DateRange): string {
  if (link.to === "account") return `/accounts/${encodeURIComponent(link.id)}`;
  if (link.to === "asset") return `/holdings/${encodeURIComponent(link.id)}`;

  const query = new URLSearchParams();
  if (link.to === "activity") {
    // Wealthfolio picks the Spending or Investments tab from the account.
    query.set("account", link.account);
    query.set("from", link.date);
    query.set("to", link.date);
    query.set("types", link.type);
    if (link.search) query.set("q", link.search);
  } else {
    query.set("tab", "spending");
    const range = link.range ?? period;
    if (range) {
      query.set("from", range.start);
      query.set("to", range.end);
    }
    if (link.accounts?.length) query.set("accounts", link.accounts.join(","));
    if (link.payee) query.set("payees", link.payee);
    if (link.payee === null) query.set("status", "no_payee");
    if (link.categories?.length) query.set("category", link.categories.join(","));
    if (link.subcategory) query.set("subcategory", link.subcategory);
    if (link.uncategorized) query.set("status", "uncategorized");
    if (link.flows?.length) query.set("flows", link.flows.join(","));
  }
  return `/activities?${query}`;
}
