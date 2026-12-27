import type {
  Account,
  AccountValuation,
  AlternativeAssetHolding,
  Holding,
} from "@wealthfolio/addon-sdk";
import type { Link } from "./links.ts";
import { type RateFn, type ReportData, type Row, type Section, share, sum, toNumber, topBars } from "./model.ts";

interface Entry {
  id: string;
  name: string;
  value: number;
  link?: Link;
}

const byValue = (a: Entry, b: Entry) => b.value - a.value || a.name.localeCompare(b.name);

const KINDS: Record<string, string> = {
  property: "Property",
  vehicle: "Vehicles",
  collectible: "Collectibles",
  precious: "Precious metals",
  precious_metal: "Precious metals",
  private_equity: "Private equity",
};

/** The oldest valuation used, so a stale balance is visible. */
function asOfNote(valuations: AccountValuation[]): string[] {
  const oldest = valuations.map((v) => v.valuationDate.slice(0, 10)).sort()[0];
  return oldest ? [`Balances are the latest Wealthfolio has calculated; the oldest is from ${oldest}.`] : [];
}

function missingNote(count: number): string[] {
  return count
    ? [`${count} ${count === 1 ? "account has" : "accounts have"} no calculated balance yet and ${count === 1 ? "is" : "are"} left out.`]
    : [];
}

function partialNote(valuations: AccountValuation[]): string[] {
  const count = valuations.filter((v) => v.valueStatus !== "complete").length;
  return count
    ? [`${count} ${count === 1 ? "account holds" : "accounts hold"} investments without a price, so the value shown is too low.`]
    : [];
}

export function buildNetWorth(
  accounts: Account[],
  valuations: AccountValuation[],
  alternatives: AlternativeAssetHolding[],
  base: string,
  rate: RateFn,
  today: string,
): ReportData {
  const byAccount = new Map(valuations.map((v) => [v.accountId, v]));
  const open = accounts.filter((a) => !a.isArchived);
  const assets = new Map<string, Entry[]>();
  const cards: Entry[] = [];
  const loans: Entry[] = [];
  const add = (group: string, entry: Entry) => {
    if (entry.value !== 0) assets.set(group, [...(assets.get(group) ?? []), entry]);
  };

  let missing = 0;
  for (const account of open) {
    const v = byAccount.get(account.id);
    if (!v) {
      missing += 1;
      continue;
    }
    const isCard = account.accountType === "CREDIT_CARD";
    const link: Link = { to: "account", id: account.id };
    // Cash below zero is money owed, whatever kind of account it is in.
    if (v.cashBalanceBase < 0) {
      (isCard ? cards : loans).push({ id: account.id, name: account.name, value: -v.cashBalanceBase, link });
    } else {
      add("Bank accounts and cash", { id: account.id, name: account.name, value: v.cashBalanceBase, link });
    }
    if (!isCard) {
      add("Investments", { id: account.id, name: account.name, value: v.investmentMarketValueBase, link });
    }
  }

  let unconverted = 0;
  for (const asset of alternatives) {
    const amount = toNumber(asset.marketValue);
    const fx = rate(asset.currency, today);
    if (amount === null || fx === null) {
      unconverted += 1;
      continue;
    }
    const entry: Entry = { id: asset.id, name: asset.name, value: amount * fx, link: { to: "asset", id: asset.id } };
    if (asset.kind.toLowerCase() === "liability") {
      if (entry.value !== 0) loans.push({ ...entry, value: Math.abs(entry.value) });
    } else {
      add(KINDS[asset.kind.toLowerCase()] ?? "Other assets", entry);
    }
  }

  const section = (title: string, entries: Entry[]): Section => ({
    title,
    rows: [...entries].sort(byValue).map((e) => ({ id: e.id, link: e.link, cells: { name: e.name, amount: e.value } })),
    total: { id: `${title}-total`, cells: { name: `Total ${title.toLowerCase()}`, amount: sum(entries.map((e) => e.value)) } },
  });
  const assetSections = [...assets].map(([title, entries]) => section(title, entries));
  const liabilitySections = [
    ...(cards.length ? [section("Credit cards", cards)] : []),
    ...(loans.length ? [section("Loans and overdrafts", loans)] : []),
  ];
  const totalOf = (sections: Section[]) => sum(sections.map((s) => Number(s.total?.cells.amount ?? 0)));
  const assetTotal = totalOf(assetSections);
  const liabilityTotal = totalOf(liabilitySections);

  return {
    currency: base,
    columns: [
      { key: "name", label: "Account or asset", kind: "text" },
      { key: "amount", label: "Value", kind: "money" },
    ],
    sections: [...assetSections, ...liabilitySections],
    total: { id: "total", cells: { name: "Net worth", amount: assetTotal - liabilityTotal } },
    headline: [
      { label: "Assets", value: assetTotal, kind: "money" },
      { label: "Liabilities", value: liabilityTotal, kind: "money" },
      { label: "Net worth", value: assetTotal - liabilityTotal, kind: "money" },
    ],
    chart: topBars(
      "What you own",
      ["Value"],
      assetSections
        .map((s) => ({ label: s.title ?? "", values: [Number(s.total?.cells.amount ?? 0)] }))
        .sort((a, b) => b.values[0] - a.values[0]),
    ),
    notes: [
      ...asOfNote(valuations),
      ...missingNote(missing),
      ...partialNote(valuations),
      ...(unconverted
        ? [`${unconverted} other ${unconverted === 1 ? "asset is" : "assets are"} left out because no value or exchange rate was available.`]
        : []),
    ],
    empty: assetSections.length + liabilitySections.length ? undefined : "No balances to show yet.",
  };
}

export function buildCreditCardDebt(accounts: Account[], valuations: AccountValuation[], base: string): ReportData {
  const byAccount = new Map(valuations.map((v) => [v.accountId, v]));
  const cards = accounts.filter((a) => a.accountType === "CREDIT_CARD" && !a.isArchived);
  const known = cards.flatMap((account) => {
    const v = byAccount.get(account.id);
    return v ? [{ account, owedBase: Math.max(0, -v.cashBalanceBase), balance: v.cashBalance, v }] : [];
  });
  known.sort((a, b) => b.owedBase - a.owedBase || a.account.name.localeCompare(b.account.name));
  const total = sum(known.map((k) => k.owedBase));
  const inCredit = known.filter((k) => k.v.cashBalanceBase > 0).length;
  return {
    currency: base,
    columns: [
      { key: "name", label: "Card", kind: "text" },
      { key: "currency", label: "Currency", kind: "text" },
      { key: "own", label: "Owed in card currency", kind: "number" },
      { key: "amount", label: "Owed", kind: "money" },
      { key: "share", label: "% of total", kind: "percent" },
    ],
    sections: [
      {
        rows: known.map((k) => ({
          id: k.account.id,
          link: { to: "account" as const, id: k.account.id },
          cells: {
            name: k.account.name,
            currency: k.account.currency,
            own: Math.max(0, -k.balance),
            amount: k.owedBase,
            share: share(k.owedBase, total),
          },
        })),
      },
    ],
    total: { id: "total", cells: { name: "Total owed", amount: total } },
    headline: [
      { label: "Total owed", value: total, kind: "money" },
      { label: "Cards with a balance", value: known.filter((k) => k.owedBase > 0).length, kind: "number" },
    ],
    chart: topBars("Owed by card", ["Owed"], known.map((k) => ({ label: k.account.name, values: [k.owedBase] }))),
    notes: [
      ...asOfNote(known.map((k) => k.v)),
      ...missingNote(cards.length - known.length),
      ...(inCredit ? [`${inCredit} ${inCredit === 1 ? "card is" : "cards are"} in credit and shown as owing nothing.`] : []),
    ],
    empty: cards.length ? undefined : "You have no credit card accounts.",
  };
}

export const isInvestmentAccount = (a: Account) =>
  !a.isArchived && (a.accountType === "SECURITIES" || a.accountType === "CRYPTOCURRENCY");

const INVESTMENT_COLUMNS = (name: string): ReportData["columns"] => [
  { key: "name", label: name, kind: "text" },
  { key: "value", label: "Market value", kind: "money" },
  { key: "cost", label: "Cost", kind: "money" },
  { key: "gain", label: "Gain", kind: "gain" },
  { key: "gainPct", label: "Gain %", kind: "percent" },
  { key: "share", label: "% of portfolio", kind: "percent" },
];

function investmentCells(name: string, value: number, cost: number | null, total: number): Row["cells"] {
  const gain = cost === null ? null : value - cost;
  return {
    name,
    value,
    cost,
    gain,
    gainPct: gain !== null && cost ? gain / cost : null,
    share: share(value, total),
  };
}

/** Adds costs, or null as soon as one is unknown: a part cost would overstate the gain. */
const sumCosts = (costs: (number | null)[]) =>
  costs.some((c) => c === null) ? null : sum(costs as number[]);

export function buildPortfolioByType(holdings: Holding[], base: string): ReportData {
  interface Line { id: string; name: string; value: number; cost: number | null; link?: Link }
  const groups = new Map<string, Map<string, Line>>();
  let unpriced = 0;
  for (const h of holdings) {
    const value = h.marketValue.base;
    if (value === null) {
      unpriced += 1;
      continue;
    }
    const isCash = h.holdingType === "cash";
    const type = isCash ? "Cash" : (h.instrument?.classifications?.assetType?.name ?? "Not classified");
    // Cash has no gain of its own: its cost is its value.
    const cost = isCash ? value : (h.costBasis?.base ?? null);
    const name = isCash ? `Cash (${h.localCurrency})` : (h.instrument?.name ?? h.instrument?.symbol ?? "Unknown");
    const key = isCash ? name : (h.instrument?.id ?? h.id);
    const lines = groups.get(type) ?? new Map<string, Line>();
    const line = lines.get(key);
    lines.set(key, {
      id: key,
      name,
      link: !isCash && h.instrument ? { to: "asset", id: h.instrument.id } : undefined,
      value: (line?.value ?? 0) + value,
      cost: line ? sumCosts([line.cost, cost]) : cost,
    });
    groups.set(type, lines);
  }
  const types = [...groups]
    .map(([type, lines]) => {
      const list = [...lines.values()].sort(byValue);
      return { type, list, value: sum(list.map((l) => l.value)), cost: sumCosts(list.map((l) => l.cost)) };
    })
    .sort((a, b) => b.value - a.value);
  const total = sum(types.map((t) => t.value));
  const cost = sumCosts(types.map((t) => t.cost));
  return {
    currency: base,
    columns: INVESTMENT_COLUMNS("Investment type"),
    sections: [
      {
        rows: types.flatMap((t) => [
          { id: t.type, depth: 0 as const, cells: investmentCells(t.type, t.value, t.cost, total) },
          ...t.list.map((l) => ({
            id: `${t.type}-${l.id}`,
            depth: 1 as const,
            link: l.link,
            cells: investmentCells(l.name, l.value, l.cost, total),
          })),
        ]),
      },
    ],
    total: { id: "total", cells: { ...investmentCells("Total portfolio", total, cost, total), share: null } },
    headline: [
      { label: "Portfolio value", value: total, kind: "money" },
      { label: "Gain on what you hold", value: cost === null ? null : total - cost, kind: "gain" },
    ],
    chart: topBars("Value by investment type", ["Value"], types.map((t) => ({ label: t.type, values: [t.value] }))),
    notes: [
      "Covers investment accounts, including their cash. Bank accounts are in the net worth report.",
      ...(groups.has("Not classified")
        ? ["Set the type of a “Not classified” security on its page in Wealthfolio."]
        : []),
      ...(unpriced ? [`${unpriced} ${unpriced === 1 ? "holding has" : "holdings have"} no price and ${unpriced === 1 ? "is" : "are"} left out.`] : []),
      ...(cost === null ? ["A blank cost or gain means the cost of at least one holding is unknown."] : []),
    ],
    empty: types.length ? undefined : "No investments to show.",
  };
}

export function buildPortfolioByAccount(accounts: Account[], valuations: AccountValuation[], base: string): ReportData {
  const byAccount = new Map(valuations.map((v) => [v.accountId, v]));
  const investing = accounts.filter(isInvestmentAccount);
  const lines = investing
    .flatMap((a) => {
      const v = byAccount.get(a.id);
      if (!v) return [];
      const costKnown = v.basisStatus === "complete" || v.basisStatus === "notApplicable";
      return [{
        id: a.id,
        name: a.name,
        investments: v.investmentMarketValueBase,
        cash: v.cashBalanceBase,
        value: v.totalValueBase,
        cost: costKnown ? v.costBasisBase : null,
      }];
    })
    .sort(byValue);
  const total = sum(lines.map((l) => l.value));
  const investments = sum(lines.map((l) => l.investments));
  const cost = sumCosts(lines.map((l) => l.cost));
  const cells = (l: Omit<(typeof lines)[number], "id">): Row["cells"] => {
    const gain = l.cost === null ? null : l.investments - l.cost;
    return {
      name: l.name,
      investments: l.investments,
      cash: l.cash,
      value: l.value,
      cost: l.cost,
      gain,
      gainPct: gain !== null && l.cost ? gain / l.cost : null,
      share: share(l.value, total),
    };
  };
  return {
    currency: base,
    columns: [
      { key: "name", label: "Account", kind: "text" },
      { key: "investments", label: "Investments", kind: "money" },
      { key: "cash", label: "Cash", kind: "money" },
      { key: "value", label: "Total value", kind: "money" },
      { key: "cost", label: "Cost", kind: "money" },
      { key: "gain", label: "Gain", kind: "gain" },
      { key: "gainPct", label: "Gain %", kind: "percent" },
      { key: "share", label: "% of portfolio", kind: "percent" },
    ],
    sections: [{ rows: lines.map((l) => ({ id: l.id, link: { to: "account" as const, id: l.id }, cells: cells(l) })) }],
    total: {
      id: "total",
      cells: {
        ...cells({ name: "Total portfolio", investments, cash: sum(lines.map((l) => l.cash)), value: total, cost }),
        share: null,
      },
    },
    headline: [
      { label: "Portfolio value", value: total, kind: "money" },
      { label: "Gain on what you hold", value: cost === null ? null : investments - cost, kind: "gain" },
    ],
    chart: topBars("Value by account", ["Value"], lines.map((l) => ({ label: l.name, values: [l.value] }))),
    notes: [
      ...asOfNote(lines.flatMap((l) => byAccount.get(l.id) ?? [])),
      ...missingNote(investing.length - lines.length),
      ...partialNote(lines.flatMap((l) => byAccount.get(l.id) ?? [])),
      ...(cost === null ? ["A blank cost or gain means the cost of at least one holding is unknown."] : []),
    ],
    empty: lines.length ? undefined : "You have no investment accounts with a balance.",
  };
}
