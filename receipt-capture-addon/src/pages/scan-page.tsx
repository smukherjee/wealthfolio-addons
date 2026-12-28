import { useQuery } from "@tanstack/react-query";
import type { AddonContext, SpendCategory } from "@wealthfolio/addon-sdk";
import { Button, Card, CardContent, Input } from "@wealthfolio/ui";
import { useRef, useState, type ChangeEvent } from "react";
import { cropOf, Field, messageOf, selectClass } from "../components/common";
import { OrderList, type ScannedOrder } from "../components/order-list";
import { activityType, keysOf, matchAccount, usable, type Remembered } from "../lib/accounts";
import { confirmAmounts } from "../lib/confirm";
import { similarEntries, type Existing } from "../lib/existing";
import { prepareImage, WIDTHS } from "../lib/image";
import { readLines } from "../lib/ocr";
import { newOrders, orderKeys, parseOrders } from "../lib/orders";
import { parseReceipt, type Line, type Receipt } from "../lib/parse";

const REMEMBERED = "accounts";

interface Draft {
  accountId: string;
  direction: "in" | "out";
  amount: string;
  date: string;
  payee: string;
  reference: string;
  note: string;
  categoryId: string;
}

interface Scan {
  receipt: Receipt;
  lines: Line[];
  picture: string;
  image: ImageData;
  why?: string;
  /** No two readings agreed on the amount. */
  unsure: boolean;
}

const now = () => {
  const date = new Date();
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

export function ScanPage({ ctx }: { ctx: AddonContext }) {
  const api = ctx.api;
  const [scan, setScan] = useState<Scan>();
  const [draft, setDraft] = useState<Draft>();
  const [busy, setBusy] = useState<"reading" | "saving">();
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState<string>();
  const [orders, setOrders] = useState<ScannedOrder[]>();
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);

  const accounts = useQuery({ queryKey: ["accounts"], queryFn: () => api.accounts.getAll() });
  const categories = useQuery({ queryKey: ["spend-categories"], queryFn: () => api.spending.getCategories() });
  const entries = useQuery({
    queryKey: ["receipt-entries", draft?.accountId],
    queryFn: () => api.activities.getAll(draft!.accountId),
    enabled: !!draft?.accountId,
  });

  const open = usable(accounts.data ?? []);
  const account = open.find((a) => a.id === draft?.accountId);
  const amount = Number(draft?.amount);
  const similar: Existing[] =
    draft && amount > 0 && draft.date
      ? similarEntries((entries.data ?? []) as Existing[], { ...draft, amount })
      : [];
  const wanted = draft?.direction === "out" ? "expense" : "income";
  const choices: SpendCategory[] = (categories.data ?? []).filter((c) => c.kind === wanted);
  const printed = scan && draft ? cropOf(scan.image, scan.lines[scan.receipt.amounts.find((a) => a.value === amount)?.line ?? -1]) : undefined;

  const change = (updates: Partial<Draft>) => setDraft((current) => current && { ...current, ...updates });

  const reset = () => {
    if (scan) URL.revokeObjectURL(scan.picture);
    setScan(undefined);
    setDraft(undefined);
    setOrders(undefined);
    setError(undefined);
  };

  const pick = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    const file = files[0];
    if (!file) return;
    reset();
    setSaved(undefined);
    setBusy("reading");
    try {
      // Let the "Reading" message paint before the recognition takes the thread.
      await new Promise((done) => setTimeout(done, 50));
      const readAt = async (source: File, width: number) => {
        const image = await prepareImage(source, width);
        const lines = await readLines(image);
        return { image, lines, orders: parseOrders(lines, now()), receipt: parseReceipt(lines, now()) };
      };
      // One order or receipt is compared as "one"; a list, order by order.
      const amountsOf = ({ orders, receipt }: Awaited<ReturnType<typeof readAt>>) => {
        if (orders.length < 2) return new Map(receipt.amounts[0] ? [["one", receipt.amounts[0].value]] : []);
        const keys = orderKeys(orders);
        return new Map(orders.map((order, i) => [keys[i], order.amount] as const));
      };

      const read = [];
      let found: ScannedOrder[] = [];
      let isList = false;
      for (const each of files) {
        const one = await confirmAmounts(WIDTHS, (width) => readAt(each, width), amountsOf);
        read.push(one);
        const { image, lines, orders: here } = one.first;
        const keys = orderKeys(here);
        const listed = here.map((order, i) => {
          const agreed = here.length > 1 ? one.amounts.get(keys[i]) : one.amounts.get("one");
          return {
            ...order,
            amount: agreed?.value ?? order.amount,
            unsure: !agreed?.sure,
            printed: cropOf(image, lines[order.line ?? -1]),
          };
        });
        isList ||= here.length > 1;
        found = [...found, ...newOrders(found, listed)];
      }
      if (isList) {
        setOrders(found);
        return;
      }
      if (files.length > 1) setError("Several images are read together only for order lists. This is the first one.");
      const [{ first, amounts }] = read;
      const { image, lines, receipt } = first;
      const agreed = amounts.get("one");
      if (agreed) {
        const rest = receipt.amounts.filter((a) => a.value !== agreed.value);
        const line = receipt.amounts.find((a) => a.value === agreed.value)?.line ?? receipt.amounts[0].line;
        receipt.amounts = [{ value: agreed.value, line }, ...rest];
      }
      const list = accounts.data ?? (await api.accounts.getAll());
      const remembered = JSON.parse((await api.storage.get(REMEMBERED)) ?? "{}") as Remembered;
      const match = matchAccount(receipt, list, remembered);
      setScan({ receipt, lines, image, picture: URL.createObjectURL(file), why: match?.why, unsure: !!agreed && !agreed.sure });
      setDraft({
        accountId: match?.accountId ?? "",
        direction: receipt.direction,
        amount: receipt.amounts[0] ? String(receipt.amounts[0].value) : "",
        date: receipt.date ?? now(),
        payee: receipt.payee ?? "",
        reference: receipt.reference ?? "",
        note: "",
        categoryId: "",
      });
    } catch (caught) {
      setError(`The image could not be read: ${messageOf(caught)}`);
    } finally {
      setBusy(undefined);
    }
  };

  const save = async () => {
    if (!draft || !scan || !account) return;
    setBusy("saving");
    setError(undefined);
    try {
      // The reference in the description lets a later statement import find this entry.
      const description = [draft.payee.trim(), draft.reference.trim() && `UPI ref ${draft.reference.trim()}`].filter(Boolean).join(" ");
      const activity = await api.activities.create({
        accountId: account.id,
        activityType: activityType(draft.direction, account.accountType),
        activityDate: draft.date,
        amount: draft.amount,
        currency: account.currency,
        payee: draft.payee.trim() || undefined,
        description: description || undefined,
        comment: draft.note.trim() || undefined,
      });
      const problems: string[] = [];
      const category = choices.find((c) => c.categoryId === draft.categoryId);
      if (category) {
        await api.spending
          .assignCategory(activity.id, category.kind, category.categoryId)
          .catch((caught) => problems.push(`its category was not set (${messageOf(caught)})`));
      }
      const remembered = JSON.parse((await api.storage.get(REMEMBERED)) ?? "{}") as Remembered;
      for (const key of keysOf(scan.receipt)) remembered[key] = account.id;
      await api.storage
        .set(REMEMBERED, JSON.stringify(remembered))
        .catch(() => problems.push("the account choice was not remembered"));
      api.query.invalidateQueries(["receipt-entries", account.id]);
      setSaved(`Added ${account.currency} ${draft.amount} to ${account.name}${problems.length ? `, but ${problems.join(" and ")}` : ""}.`);
      reset();
    } catch (caught) {
      setError(`Not saved: ${messageOf(caught)}`);
    } finally {
      setBusy(undefined);
    }
  };

  const ready = !!draft && !!account && amount > 0 && !!draft.date && !busy;

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4 p-4 pb-24">
      <div>
        <h1 className="text-xl font-semibold">Scan Receipt</h1>
        <p className="text-muted-foreground text-sm">Read on this device. The image is not sent anywhere or kept.</p>
      </div>

      <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" onChange={pick} />
      <input ref={library} type="file" accept="image/*" multiple className="hidden" onChange={pick} />
      <div className="grid grid-cols-2 gap-2">
        <Button onClick={() => camera.current?.click()} disabled={!!busy}>
          Take photo
        </Button>
        <Button variant="outline" onClick={() => library.current?.click()} disabled={!!busy}>
          Choose images
        </Button>
      </div>

      {busy === "reading" && <p className="text-sm">Reading the image…</p>}
      {error && <p className="text-destructive text-sm">{error}</p>}
      {saved && <p className="text-sm font-medium">{saved}</p>}

      {orders && (
        <OrderList ctx={ctx} orders={orders} accounts={open} categories={(categories.data ?? []).filter((c) => c.kind === "expense")} onSaved={setSaved} onClose={reset} />
      )}

      {scan && draft && (
        <Card>
          <CardContent className="flex flex-col gap-3 p-4">
            {!scan.receipt.amounts.length && (
              <p className="text-destructive text-sm">No amount could be read. Type it, or take the photo again, flat and in good light.</p>
            )}
            {scan.unsure && (
              <p className="text-destructive text-sm">The amount read differently each time. Check it against your image.</p>
            )}
            <Field label="Amount">
              <Input inputMode="decimal" value={draft.amount} onChange={(e) => change({ amount: e.target.value.replace(/[^\d.]/g, "") })} />
            </Field>
            {printed && (
              <div className="flex items-center gap-2 text-sm">
                <span className="text-muted-foreground">As printed</span>
                <img src={printed} alt="The amount on your image" className="h-9 rounded border bg-white" />
              </div>
            )}
            {scan.receipt.amounts.length > 1 && (
              <div className="flex flex-wrap gap-2">
                {scan.receipt.amounts.slice(0, 5).map((a) => (
                  <Button key={a.value} size="sm" variant="outline" onClick={() => change({ amount: String(a.value) })}>
                    {a.value}
                  </Button>
                ))}
              </div>
            )}
            <Field label="Account">
              <select className={selectClass} value={draft.accountId} onChange={(e) => change({ accountId: e.target.value })}>
                <option value="">Choose an account</option>
                {open.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.currency})
                  </option>
                ))}
              </select>
            </Field>
            {scan.why && <p className="text-muted-foreground -mt-2 text-xs">{scan.why}</p>}
            <Field label="Money">
              <select
                className={selectClass}
                value={draft.direction}
                onChange={(e) => change({ direction: e.target.value as Draft["direction"], categoryId: "" })}
              >
                <option value="out">Paid out</option>
                <option value="in">Received</option>
              </select>
            </Field>
            <Field label={scan.receipt.date ? "Date" : "Date (none read, today filled in)"}>
              <Input type="date" value={draft.date} onChange={(e) => change({ date: e.target.value })} />
            </Field>
            <Field label="Payee">
              <Input value={draft.payee} onChange={(e) => change({ payee: e.target.value })} />
            </Field>
            <Field label="Category">
              <select className={selectClass} value={draft.categoryId} onChange={(e) => change({ categoryId: e.target.value })}>
                <option value="">Leave to your rules</option>
                {choices.map((c) => (
                  <option key={c.categoryId} value={c.categoryId}>
                    {c.path}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="UPI reference">
              <Input value={draft.reference} onChange={(e) => change({ reference: e.target.value })} />
            </Field>
            <Field label="Note">
              <Input value={draft.note} onChange={(e) => change({ note: e.target.value })} />
            </Field>

            {similar.length > 0 && (
              <div className="rounded-md border border-amber-500 p-3 text-sm">
                <p className="font-medium">This account may already have it:</p>
                {similar.slice(0, 3).map((entry) => (
                  <p key={entry.id}>
                    {new Date(entry.date).toISOString().slice(0, 10)} · {String(entry.amount)} · {entry.description || entry.comment}
                  </p>
                ))}
              </div>
            )}

            <details className="text-sm">
              <summary className="text-muted-foreground">Image and text read</summary>
              <img src={scan.picture} alt="Your receipt" className="mt-2 max-h-96 rounded border" />
              <pre className="mt-2 whitespace-pre-wrap">{scan.lines.map((line) => line.text).join("\n")}</pre>
            </details>

            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={reset} disabled={!!busy}>
                Discard
              </Button>
              <Button onClick={save} disabled={!ready}>
                {busy === "saving" ? "Saving…" : similar.length ? "Add anyway" : "Add to account"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
