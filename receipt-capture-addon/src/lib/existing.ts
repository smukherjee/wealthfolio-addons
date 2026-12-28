// Entries the account already has that this receipt may repeat.
export interface Existing {
  id: string;
  date: string | Date;
  activityType: string;
  amount?: string | number | null;
  status?: string;
  comment?: string | null;
  description?: string | null;
}

const OUT = new Set(["WITHDRAWAL", "TRANSFER_OUT", "FEE", "TAX", "BUY"]);
const DAY = 86_400_000;
const dayOf = (date: string | Date) => Date.parse(`${new Date(date).toISOString().slice(0, 10)}T00:00:00Z`);

export function similarEntries(
  entries: Existing[],
  draft: { date: string; amount: number; direction: "in" | "out"; reference?: string },
): Existing[] {
  return entries.filter((entry) => {
    if (entry.status === "VOID") return false;
    if (Math.round(Math.abs(Number(entry.amount ?? 0)) * 100) !== Math.round(draft.amount * 100)) return false;
    if (OUT.has(entry.activityType) !== (draft.direction === "out")) return false;
    const text = `${entry.description ?? ""} ${entry.comment ?? ""}`;
    if (draft.reference && text.includes(draft.reference)) return true;
    return Math.abs(dayOf(entry.date) - dayOf(`${draft.date}T00:00:00Z`)) <= 3 * DAY;
  });
}
