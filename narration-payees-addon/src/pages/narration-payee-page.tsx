import { useQuery } from "@tanstack/react-query";
import type { ActivityDetails, AddonContext } from "@wealthfolio/addon-sdk";
import { Button, Card, CardContent } from "@wealthfolio/ui";
import { useMemo, useState } from "react";
import { FilterBar } from "../components/filter-bar";
import { NarrationGrid } from "../components/narration-grid";
import { filterKey, filterRows, NO_FILTERS } from "../lib/filters";
import { bankPayeeOf, parseUpiNarration, paymentMode, referenceOf, toCsv } from "../lib";
import type { PaymentMode } from "../lib";
import type { NarrationRow } from "../types";

/**
 * The narration is the statement text in `description`, or an import may have
 * put it in `comment`: the first of the two that names a payment mode.
 */
function narrationOf(activity: ActivityDetails): { narration: string; mode: PaymentMode } | undefined {
  for (const text of [activity.description, activity.comment]) {
    const narration = text?.trim();
    const mode = narration ? paymentMode(narration) : undefined;
    if (narration && mode) return { narration, mode };
  }
  return undefined;
}

function toRows(activities: ActivityDetails[]): NarrationRow[] {
  const rows: NarrationRow[] = [];
  for (const activity of activities) {
    const found = narrationOf(activity);
    if (!found) continue;
    const { narration, mode } = found;
    const parsed =
      mode === "UPI"
        ? parseUpiNarration(narration)
        : { payee: bankPayeeOf(narration), reference: referenceOf(narration) };
    rows.push({
      id: activity.id,
      mode,
      date: activity.date.slice(0, 10),
      account: activity.accountName,
      amount: activity.amount ? Number(activity.amount) : undefined,
      currency: activity.currency,
      narration,
      payee: parsed.payee,
      reference: parsed.reference,
    });
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}

export function NarrationPayeePage({ ctx }: { ctx: AddonContext }) {
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ["narration-payees", "activities"],
    queryFn: async () => toRows(await ctx.api.activities.getAll()),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const [filters, setFilters] = useState(NO_FILTERS);
  const all = useMemo(() => data ?? [], [data]);
  const rows = useMemo(() => filterRows(all, filters), [all, filters]);
  const distinct = (values: (string | undefined)[]) =>
    [...new Set(values.filter((value): value is string => !!value))].sort((a, b) =>
      a.localeCompare(b),
    );
  const accounts = useMemo(() => distinct(all.map((row) => row.account)), [all]);
  const payees = useMemo(() => distinct(all.map((row) => row.payee)), [all]);
  const unresolved = rows.filter((row) => !row.payee).length;

  const exportCsv = async () => {
    try {
      const csv = toCsv([
        ["Mode", "Date", "Account", "Amount", "Currency", "Payee", "Reference", "Narration"],
        ...rows.map((row) => [
          row.mode,
          row.date,
          row.account,
          row.amount === undefined ? "" : String(row.amount),
          row.currency,
          row.payee ?? "",
          row.reference ?? "",
          row.narration,
        ]),
      ]);
      await ctx.api.files.openSaveDialog(csv, "narration-payees.csv");
    } catch (err) {
      ctx.api.logger.error(`Payee export failed: ${String(err)}`);
      ctx.api.toast.error("Could not save the payee export.");
    }
  };

  return (
    <div className="space-y-4 p-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Narration payees</h1>
          <p className="text-muted-foreground text-sm">
            {rows.length} UPI, IMPS, NEFT and RTGS transactions, {unresolved} without a readable
            payee. Nothing is written to your data.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => void refetch()} disabled={isFetching}>
            Refresh
          </Button>
          <Button onClick={() => void exportCsv()} disabled={rows.length === 0}>
            Export CSV
          </Button>
        </div>
      </div>

      <FilterBar
        filters={filters}
        onChange={setFilters}
        accounts={accounts}
        payees={payees}
        visibleCount={rows.length}
        totalCount={all.length}
      />

      {isLoading && <p className="text-muted-foreground">Loading activities…</p>}
      {error && (
        <Card>
          <CardContent className="p-4 text-sm">
            Could not load activities: {String(error)}
          </CardContent>
        </Card>
      )}

      {!isLoading && !error && rows.length === 0 && (
        <Card>
          <CardContent className="text-muted-foreground p-4 text-sm">
            No matching activities were found.
          </CardContent>
        </Card>
      )}

      {rows.length > 0 && <NarrationGrid rows={rows} filter={filterKey(filters)} />}
    </div>
  );
}
