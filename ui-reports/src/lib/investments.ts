// Performance by account and by type, and asset allocation.
import type { Account, CategoryWithWeight, Holding, PerformanceResult } from "@wealthfolio/addon-sdk";
import { type ReportData, type Row, share, sum, topBars } from "./model.ts";

export function buildPerformanceByAccount(
  lines: { account: Account; result: PerformanceResult | null }[],
  overall: PerformanceResult | null,
  base: string,
): ReportData {
  const cells = (name: string, result: PerformanceResult | null) => ({
    name,
    start: result?.amounts?.startValue ?? null,
    in: result?.amounts?.moneyIn ?? null,
    out: result?.amounts?.moneyOut ?? null,
    gain: result?.amounts?.gain ?? result?.summary?.amount ?? null,
    end: result?.amounts?.endValue ?? null,
    twr: result?.returns.twr.period ?? null,
    mwr: result?.returns.moneyWeighted.period ?? null,
  });
  const rows = lines.map((l): Row => ({ id: l.account.id, link: { to: "account", id: l.account.id }, cells: cells(l.account.name, l.result) }));
  rows.sort((a, b) => Number(b.cells.end ?? 0) - Number(a.cells.end ?? 0));
  const total = cells("All investment accounts", overall);
  const failed = lines.filter((l) => !l.result).length;
  const noReturn = lines.filter((l) => l.result && l.result.returns.twr.period == null).length;
  return {
    currency: overall?.scope.currency || base,
    columns: [
      { key: "name", label: "Account", kind: "text" },
      { key: "start", label: "Start value", kind: "money" },
      { key: "in", label: "Money in", kind: "money" },
      { key: "out", label: "Money out", kind: "money" },
      { key: "gain", label: "Gain", kind: "gain" },
      { key: "end", label: "End value", kind: "money" },
      { key: "twr", label: "Time-weighted", kind: "percent" },
      { key: "mwr", label: "Money-weighted", kind: "percent" },
    ],
    sections: [{ rows }],
    total: overall ? { id: "total", cells: total } : undefined,
    headline: [
      { label: "Gain", value: total.gain, kind: "gain" },
      { label: "Time-weighted return", value: total.twr, kind: "percent" },
      { label: "Money-weighted return", value: total.mwr, kind: "percent" },
    ],
    chart: topBars("Gain by account", ["Gain"], rows.map((r) => ({ label: String(r.cells.name), values: [Number(r.cells.gain ?? 0)] }))),
    notes: [
      "These are Wealthfolio’s own performance figures for the period.",
      ...(noReturn ? [`A blank return means Wealthfolio cannot calculate it for that account (${noReturn}).`] : []),
      ...(failed ? [`Accounts whose performance could not be read: ${failed}.`] : []),
    ],
    empty: lines.length ? undefined : "You have no investment accounts.",
  };
}

/** Adds values, or null when any is unknown. */
const sumKnown = (values: (number | null | undefined)[]) =>
  values.some((v) => v == null) ? null : sum(values as number[]);

export function buildPerformanceByType(holdings: Holding[], base: string): ReportData {
  const groups = new Map<string, Holding[]>();
  for (const h of holdings) {
    if (h.holdingType === "cash") continue;
    const type = h.instrument?.classifications?.assetType?.name ?? "Not classified";
    groups.set(type, [...(groups.get(type) ?? []), h]);
  }
  const figures = (name: string, list: Holding[]) => {
    const value = sumKnown(list.map((h) => h.marketValue.base));
    const cost = sumKnown(list.map((h) => h.costBasis?.base));
    const unrealized = value === null || cost === null ? null : value - cost;
    const realized = sum(list.map((h) => h.realizedGain?.base ?? 0));
    const income = sum(list.map((h) => h.income?.base ?? 0));
    const totalReturn = unrealized === null ? null : unrealized + realized + income;
    return {
      name,
      value,
      cost,
      unrealized,
      pct: unrealized !== null && cost ? unrealized / cost : null,
      realized,
      income,
      total: totalReturn,
    };
  };
  const rows = [...groups].map(([type, list]): Row => ({ id: type, cells: figures(type, list) }));
  rows.sort((a, b) => Number(b.cells.value ?? 0) - Number(a.cells.value ?? 0));
  const all = figures("All investments", [...groups.values()].flat());
  return {
    currency: base,
    columns: [
      { key: "name", label: "Investment type", kind: "text" },
      { key: "value", label: "Market value", kind: "money" },
      { key: "cost", label: "Cost", kind: "money" },
      { key: "unrealized", label: "Unrealized gain", kind: "gain" },
      { key: "pct", label: "Unrealized %", kind: "percent" },
      { key: "realized", label: "Realized gain", kind: "gain" },
      { key: "income", label: "Income", kind: "money" },
      { key: "total", label: "Total return", kind: "gain" },
    ],
    sections: [{ rows }],
    total: { id: "total", cells: all },
    headline: [
      { label: "Unrealized gain", value: all.unrealized, kind: "gain" },
      { label: "Realized gain", value: all.realized, kind: "gain" },
      { label: "Income", value: all.income, kind: "money" },
    ],
    chart: topBars("Total return by type", ["Total return"], rows.map((r) => ({ label: String(r.cells.name), values: [Number(r.cells.total ?? 0)] }))),
    notes: [
      "Since each holding was bought, for what you still hold. Positions sold in full are not included.",
      ...(all.total === null ? ["A blank figure means the value or cost of at least one holding is unknown."] : []),
    ],
    empty: rows.length ? undefined : "No investments to show.",
  };
}

export const ALLOCATIONS = {
  assetClasses: "Asset class",
  sectors: "Sector",
  regions: "Region",
  customGroups: "Custom group",
} as const;
export type AllocationId = keyof typeof ALLOCATIONS;

/** Weights are in hundredths of a percent: 10000 is the whole holding. */
const WHOLE = 10_000;

export function buildAllocation(holdings: Holding[], by: AllocationId, base: string): ReportData {
  const values = new Map<string, number>();
  const add = (name: string, value: number) => values.set(name, (values.get(name) ?? 0) + value);
  let unpriced = 0;
  for (const h of holdings) {
    const value = h.marketValue.base;
    if (value === null) {
      unpriced += 1;
      continue;
    }
    if (h.holdingType === "cash") {
      add("Cash", value);
      continue;
    }
    const weights: CategoryWithWeight[] = h.instrument?.classifications?.[by] ?? [];
    let assigned = 0;
    for (const w of weights) {
      add(w.topLevelCategory.name, (value * w.weight) / WHOLE);
      assigned += w.weight;
    }
    if (assigned < WHOLE) add("Not classified", (value * (WHOLE - assigned)) / WHOLE);
  }
  const total = sum([...values.values()]);
  const entries = [...values].sort((a, b) => b[1] - a[1]);
  const label = ALLOCATIONS[by];
  return {
    currency: base,
    columns: [
      { key: "name", label, kind: "text" },
      { key: "value", label: "Market value", kind: "money" },
      { key: "share", label: "% of portfolio", kind: "percent" },
    ],
    sections: [{ rows: entries.map(([name, value]) => ({ id: name, cells: { name, value, share: share(value, total) } })) }],
    total: { id: "total", cells: { name: "Total portfolio", value: total, share: null } },
    headline: [
      { label: "Portfolio value", value: total, kind: "money" },
      { label: "Not classified", value: share(values.get("Not classified") ?? 0, total), kind: "percent" },
    ],
    chart: topBars(`Value by ${label.toLowerCase()}`, ["Value"], entries.map(([name, value]) => ({ label: name, values: [value] }))),
    notes: [
      "Covers investment accounts, using the classifications set on each security in Wealthfolio.",
      ...(unpriced ? [`Holdings with no price and left out: ${unpriced}.`] : []),
    ],
    empty: entries.length ? undefined : "No investments to show.",
  };
}
