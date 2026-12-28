import { useQuery } from "@tanstack/react-query";
import type { Account, AddonContext, SpendCategory } from "@wealthfolio/addon-sdk";
import { Button, Card, CardContent, Input } from "@wealthfolio/ui";
import { useState } from "react";
import { activityType } from "../lib/accounts";
import { similarEntries, type Existing } from "../lib/existing";
import type { Order } from "../lib/orders";
import { Field, messageOf, selectClass } from "./common";

export interface ScannedOrder extends Order {
  /** The amount as it appears on the screenshot. */
  printed?: string;
  /** No two readings agreed on the amount. */
  unsure?: boolean;
}

interface Row {
  id: number;
  date: string;
  payee: string;
  amount: string;
  printed?: string;
  cancelled: boolean;
  unsure?: boolean;
  /** Unset until the user ticks or unticks it. */
  include?: boolean;
  error?: string;
}

interface Props {
  ctx: AddonContext;
  orders: ScannedOrder[];
  accounts: Account[];
  categories: SpendCategory[];
  onSaved: (message: string) => void;
  onClose: () => void;
}

export function OrderList({ ctx, orders, accounts, categories, onSaved, onClose }: Props) {
  const api = ctx.api;
  const [rows, setRows] = useState<Row[]>(() =>
    orders.map((order, id) => ({
      id,
      date: order.date ?? "",
      payee: order.payee,
      amount: order.amount ? String(order.amount) : "",
      printed: order.printed,
      cancelled: order.cancelled,
      unsure: order.unsure,
    })),
  );
  const [accountId, setAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [saving, setSaving] = useState(false);

  const account = accounts.find((a) => a.id === accountId);
  const entries = useQuery({
    queryKey: ["receipt-entries", accountId],
    queryFn: () => api.activities.getAll(accountId),
    enabled: !!accountId,
  });

  const shown = rows.map((row) => {
    const amount = Number(row.amount);
    const complete = amount > 0 && !!row.date;
    const similar = complete
      ? similarEntries((entries.data ?? []) as Existing[], { date: row.date, amount, direction: "out" })
      : [];
    return { row, similar, complete, included: complete && (row.include ?? (!row.cancelled && !row.unsure && !similar.length)) };
  });
  const chosen = shown.filter((item) => item.included);
  const total = chosen.reduce((sum, item) => sum + Number(item.row.amount), 0);

  const change = (id: number, updates: Partial<Row>) =>
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...updates } : row)));

  const save = async () => {
    if (!account) return;
    setSaving(true);
    const category = categories.find((c) => c.categoryId === categoryId);
    const added = new Set<number>();
    const failed = new Map<number, string>();
    let uncategorised = 0;
    for (const { row } of chosen) {
      try {
        const activity = await api.activities.create({
          accountId: account.id,
          activityType: activityType("out", account.accountType),
          activityDate: row.date,
          amount: row.amount,
          currency: account.currency,
          payee: row.payee.trim() || undefined,
          description: row.payee.trim() || undefined,
        });
        added.add(row.id);
        if (category) {
          await api.spending
            .assignCategory(activity.id, category.kind, category.categoryId)
            .catch(() => (uncategorised += 1));
        }
      } catch (caught) {
        failed.set(row.id, messageOf(caught));
      }
    }
    api.query.invalidateQueries(["receipt-entries", account.id]);
    const left = rows
      .filter((row) => !added.has(row.id))
      // What was added must not be offered again, and the rest keeps the choice it had.
      .map((row) => ({ ...row, include: failed.has(row.id) ? true : false, error: failed.get(row.id) }));
    setRows(left);
    setSaving(false);
    onSaved(
      `Added ${added.size} of ${chosen.length} to ${account.name}.` +
        (uncategorised ? ` The category was not set on ${uncategorised}.` : "") +
        (failed.size ? " The ones that failed are still listed." : ""),
    );
    if (!failed.size) onClose();
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm">
        {rows.length} orders read. Check each date and amount. An order cut off at the edge of a screenshot may be missing.
      </p>
      <Field label="Paid from">
        <select className={selectClass} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
          <option value="">Choose an account</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} ({a.currency})
            </option>
          ))}
        </select>
      </Field>
      <Field label="Category for all">
        <select className={selectClass} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
          <option value="">Leave to your rules</option>
          {categories.map((c) => (
            <option key={c.categoryId} value={c.categoryId}>
              {c.path}
            </option>
          ))}
        </select>
      </Field>

      {shown.map(({ row, similar, complete, included }) => (
        <Card key={row.id}>
          <CardContent className="flex flex-col gap-2 p-3">
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                className="h-5 w-5"
                checked={included}
                disabled={!complete || saving}
                onChange={(e) => change(row.id, { include: e.target.checked })}
              />
              Add this order
            </label>
            <Input aria-label="Payee" placeholder="Payee" value={row.payee} onChange={(e) => change(row.id, { payee: e.target.value })} />
            <div className="grid grid-cols-2 gap-2">
              <Input aria-label="Date" type="date" value={row.date} onChange={(e) => change(row.id, { date: e.target.value })} />
              <Input
                aria-label="Amount"
                placeholder="Amount"
                inputMode="decimal"
                value={row.amount}
                onChange={(e) => change(row.id, { amount: e.target.value.replace(/[^\d.]/g, "") })}
              />
            </div>
            {row.printed && <img src={row.printed} alt="The amount on your screenshot" className="max-h-8 self-start rounded border bg-white" />}
            {!complete && <p className="text-destructive text-xs">Fill in the date and amount to add it.</p>}
            {row.unsure && complete && (
              <p className="text-destructive text-xs">The amount read differently each time. Check it, then tick to add.</p>
            )}
            {row.cancelled && <p className="text-destructive text-xs">Shown as cancelled or refunded.</p>}
            {similar.length > 0 && (
              <p className="text-xs">
                This account may already have it: {new Date(similar[0].date).toISOString().slice(0, 10)}{" "}
                {similar[0].description || similar[0].comment}
              </p>
            )}
            {row.error && <p className="text-destructive text-xs">Not saved: {row.error}</p>}
          </CardContent>
        </Card>
      ))}

      <p className="text-sm font-medium">
        {chosen.length} selected, {account?.currency ?? ""} {total.toFixed(2)}
      </p>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" onClick={onClose} disabled={saving}>
          Discard
        </Button>
        <Button onClick={save} disabled={saving || !account || !entries.data || !chosen.length}>
          {saving ? "Saving…" : `Add ${chosen.length}`}
        </Button>
      </div>
    </div>
  );
}
