import { useQuery } from "@tanstack/react-query";
import type { ActivityDetails, AddonContext } from "@wealthfolio/addon-sdk";
import { Button, Card, CardContent } from "@wealthfolio/ui";
import { useState } from "react";
import { bankPayeeOf, parseUpiNarration, paymentMode, referenceOf, toCsv } from "../lib";
import type { PaymentMode } from "../lib";

const MODES = ["All", "UPI", "IMPS", "NEFT", "RTGS"] as const;

interface NarrationRow {
  id: string;
  mode: PaymentMode;
  date: string;
  account: string;
  amount: string;
  currency: string;
  narration: string;
  payee?: string;
  reference?: string;
}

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
      amount: activity.amount ?? "",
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

  const [filter, setFilter] = useState<(typeof MODES)[number]>("All");
  const all = data ?? [];
  const rows = filter === "All" ? all : all.filter((row) => row.mode === filter);
  const unresolved = rows.filter((row) => !row.payee).length;

  const exportCsv = async () => {
    try {
      const csv = toCsv([
        ["Mode", "Date", "Account", "Amount", "Currency", "Payee", "Reference", "Narration"],
        ...rows.map((row) => [
          row.mode,
          row.date,
          row.account,
          row.amount,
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
            {rows.length} {filter === "All" ? "UPI, IMPS, NEFT and RTGS" : filter} transactions,{" "}
            {unresolved} without a readable payee. Nothing is written to your data.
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

      <div className="flex gap-1">
        {MODES.map((mode) => (
          <Button
            key={mode}
            size="sm"
            variant={filter === mode ? "secondary" : "ghost"}
            onClick={() => setFilter(mode)}
          >
            {mode}
          </Button>
        ))}
      </div>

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

      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b text-xs uppercase text-muted-foreground">
              <tr>
                <th className="py-2 pr-4">Mode</th>
                <th className="py-2 pr-4">Date</th>
                <th className="py-2 pr-4">Account</th>
                <th className="py-2 pr-4 text-right">Amount</th>
                <th className="py-2 pr-4">Payee</th>
                <th className="py-2 pr-4">Reference</th>
                <th className="py-2">Narration</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b align-top">
                  <td className="py-2 pr-4">{row.mode}</td>
                  <td className="py-2 pr-4 whitespace-nowrap">{row.date}</td>
                  <td className="py-2 pr-4">{row.account}</td>
                  <td className="py-2 pr-4 text-right whitespace-nowrap">
                    {row.amount} {row.currency}
                  </td>
                  <td className="py-2 pr-4">{row.payee ?? <span className="text-muted-foreground">—</span>}</td>
                  <td className="py-2 pr-4 font-mono text-xs">{row.reference ?? ""}</td>
                  <td className="py-2 font-mono text-xs break-all">{row.narration}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
