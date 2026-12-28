// What each asset cost, what it has brought in and what it is worth.
import type { AlternativeAssetHolding, CashActivity, SpendCategory, SpendingEvent } from "@wealthfolio/addon-sdk";
import { localDate } from "./dates.ts";
import { type Flow, xirr } from "./returns.ts";

export interface Entry {
  id: string;
  date: string;
  account: string;
  text: string;
  /** In the base currency: below zero paid, above zero received. */
  amount: number;
  category: string;
}

export interface Asset {
  id: string;
  name: string;
  /** Null for something no longer among your assets, such as a property you sold. */
  holding: AlternativeAssetHolding | null;
  value: number;
  liability: boolean;
  purchased: string | null;
  paid: number;
  received: number;
  /** Worth now plus received less paid; null when what it cost is not recorded. */
  gain: number | null;
  rate: number | null;
  entries: Entry[];
  /** Entries that appear twice with one bank reference, counted once. */
  repeated: number;
}

/** Received money that is not a return: a deposit to be given back, or a loan coming home. */
const NOT_INCOME = new Set(["91536116-f791-43af-8f40-ecc30d909498", "cb06ede0-5f28-4ad5-92f6-d908c76067e1"]);

const words = (name: string) => ` ${name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;

/** An asset's events name it; a sold property's event shares its name with a top-level category. */
export function eventsByAsset(holdings: AlternativeAssetHolding[], events: SpendingEvent[], categories: SpendCategory[]) {
  const top = new Set(categories.filter((c) => !c.path.includes("/")).map((c) => words(c.name)));
  const found = new Map<string, { name: string; holding: AlternativeAssetHolding | null; events: string[] }>();
  for (const holding of holdings) found.set(holding.id, { name: holding.name, holding, events: [] });
  for (const event of events) {
    const owner = holdings.find((h) => words(event.name).includes(words(h.name)));
    if (owner) found.get(owner.id)!.events.push(event.id);
    else if (top.has(words(event.name))) found.set(event.id, { name: event.name, holding: null, events: [event.id] });
  }
  return [...found].map(([id, rest]) => ({ id, ...rest }));
}

/** The same bank reference, account, day and amount twice is one payment imported twice. */
function onceEach(activities: CashActivity[]): CashActivity[] {
  const seen = new Set<string>();
  return activities.filter((a) => {
    const reference = `${a.description ?? ""} ${a.notes ?? ""}`.match(/\d{9,}/)?.[0];
    if (!reference) return true;
    const key = [a.accountId, a.activityDate.slice(0, 10), a.netAmount, reference].join("|");
    return !seen.has(key) && !!seen.add(key);
  });
}

/** An entry's signed amount that counts, leaving out split parts that are not income. */
function counted(a: CashActivity): number {
  const whole = a.netAmountBase ?? a.netAmount;
  const parts = a.splits.filter((s) => s.taxonomyId === "income_sources");
  if (whole > 0 && parts.length) {
    return parts.filter((s) => !NOT_INCOME.has(s.categoryId)).reduce((sum, s) => sum + Number(s.amount), 0);
  }
  return whole > 0 && a.assignments.some((t) => NOT_INCOME.has(t.categoryId)) ? 0 : whole;
}

export function buildAsset(
  group: ReturnType<typeof eventsByAsset>[number],
  activities: CashActivity[],
  categories: SpendCategory[],
  accounts: Map<string, string>,
  timeZone: string,
  today: string,
): Asset {
  const names = new Map(categories.map((c) => [c.categoryId, c.name]));
  const own = activities.filter((a) => a.eventId && group.events.includes(a.eventId));
  const single = onceEach(own);
  const entries = single
    .map((a) => ({
      id: a.id,
      date: localDate(a.activityDate, timeZone),
      account: accounts.get(a.accountId) ?? "",
      text: a.description || a.notes || "",
      amount: counted(a),
      category: names.get(a.splits[0]?.categoryId ?? a.assignments[0]?.categoryId ?? "") ?? "",
    }))
    .filter((e) => e.amount !== 0)
    .sort((a, b) => a.date.localeCompare(b.date));

  const { holding } = group;
  const liability = holding?.kind.toLowerCase() === "liability";
  const value = holding ? Number(holding.marketValue) : 0;
  const price = Number(holding?.purchasePrice ?? 0);
  const bought = holding?.purchaseDate?.slice(0, 10) ?? null;
  const flows: Flow[] = entries.map((e) => ({ date: e.date, amount: e.amount }));
  let paid = -entries.reduce((sum, e) => sum + Math.min(e.amount, 0), 0);
  const received = entries.reduce((sum, e) => sum + Math.max(e.amount, 0), 0);
  // The purchase price counts when no payments are recorded, or when they start over a year
  // after the purchase, so the purchase itself cannot be among them.
  const first = entries.find((e) => e.amount < 0)?.date;
  const yearAfter = bought && `${Number(bought.slice(0, 4)) + 1}${bought.slice(4)}`;
  if (price && (!paid || (yearAfter && first! > yearAfter))) {
    paid += price;
    if (bought) flows.push({ date: bought, amount: -price });
  }
  const known = paid > 0 && !liability;
  if (known && value) flows.push({ date: today, amount: value });
  return {
    id: group.id,
    name: group.name,
    holding,
    value,
    liability,
    purchased: bought ?? entries.find((e) => e.amount < 0)?.date ?? null,
    paid,
    received,
    gain: known ? value + received - paid : null,
    // Undated money cannot be given a yearly rate.
    rate: known && flows.some((f) => f.amount < 0) ? xirr(flows) : null,
    entries,
    repeated: own.length - single.length,
  };
}

/** Paid and received, added up under each category or year. */
export function totals(entries: Entry[], by: (e: Entry) => string) {
  const sums = new Map<string, { paid: number; received: number }>();
  for (const e of entries) {
    const sum = sums.get(by(e)) ?? { paid: 0, received: 0 };
    if (e.amount < 0) sum.paid -= e.amount;
    else sum.received += e.amount;
    sums.set(by(e), sum);
  }
  return [...sums].map(([name, sum]) => ({ name, ...sum }));
}
