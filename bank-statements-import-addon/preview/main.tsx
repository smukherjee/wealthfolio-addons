// Runs the addon outside Wealthfolio with invented data: `pnpm preview`.
// `?dark` for dark mode. Drop in any statement, or use one of the buttons.
import { QueryClient } from "@tanstack/react-query";
import type { ActivityDetails, ActivityImport, AddonContext } from "@wealthfolio/addon-sdk";
import { FormattingProvider } from "@wealthfolio/ui";
import type { ComponentType } from "react";
import { createRoot } from "react-dom/client";
import enable from "../src/addon";
import { SAMPLES } from "./samples";

const accounts = [
  { id: "hdfc", name: "Sample Savings", accountType: "CASH", currency: "INR" },
  { id: "card", name: "Sample Card", accountType: "CREDIT_CARD", currency: "INR" },
  { id: "old", name: "Closed account", accountType: "CASH", currency: "INR", isActive: false },
].map((account) => ({ isActive: true, isArchived: false, isDefault: false, trackingMode: "TRANSACTIONS", ...account }));

// One row from "another importer", so the sample has a duplicate.
const activities: Partial<ActivityDetails>[] = [
  { id: "a1", accountId: "hdfc", status: "POSTED", date: "2026-11-03T00:00:00+00:00", activityType: "WITHDRAWAL", amount: "450.00", comment: "UPI-ASHA STORES-asha@okbank-612300000001-Groceries" },
] as unknown as Partial<ActivityDetails>[];
const stored = new Map<string, string>();
const wait = () => new Promise((done) => setTimeout(done, 300));
const idOf = (row: ActivityImport) =>
  activities.find((a) => a.accountId === row.accountId && a.sourceRecordId && a.sourceRecordId === row.sourceRecordId)?.id;

const api = {
  accounts: {
    getAll: async () => [...accounts],
    create: async (account: object) => {
      const created = { isArchived: false, ...account, id: `new-${accounts.length}` } as (typeof accounts)[number];
      accounts.push(created);
      return created;
    },
  },
  activities: {
    getAll: async (accountId?: string) => activities.filter((a) => a.accountId === accountId),
    checkImport: async (rows: ActivityImport[]) => {
      await wait();
      return rows.map((row) => ({ ...row, isValid: true, duplicateOfId: idOf(row) }));
    },
    import: async (rows: ActivityImport[]) => {
      await wait();
      console.info("Imported", rows);
      const fresh = rows.filter((row) => row.forceImport || !idOf(row));
      for (const row of fresh) activities.push({ ...row, id: `a${activities.length + 1}`, status: "POSTED" } as Partial<ActivityDetails>);
      const duplicates = rows.length - fresh.length;
      return {
        activities: rows,
        importRunId: "run",
        summary: { total: rows.length, imported: fresh.length, skipped: duplicates, duplicates, assetsCreated: 0, success: true },
      };
    },
  },
  storage: {
    get: async (key: string) => stored.get(key) ?? null,
    set: async (key: string, value: string) => void stored.set(key, value),
    delete: async (key: string) => void stored.delete(key),
  },
  navigation: { navigate: async (route: string) => console.info(`Would open ${route}`) },
  toast: Object.fromEntries(["success", "error", "warning", "info"].map((kind) => [kind, (text: string) => console.info(`Toast ${kind}: ${text}`)])),
  logger: { info: console.info, warn: console.warn, error: console.error, debug: console.debug, trace: console.debug },
};

let Route: ComponentType | undefined;
const client = new QueryClient();
enable({
  api: { ...api, query: { getClient: () => client } },
  router: { add: (route: { component: ComponentType }) => (Route = route.component) },
  onDisable: () => {},
} as unknown as AddonContext);

if (new URLSearchParams(window.location.search).has("dark")) document.documentElement.classList.add("dark");

/** Puts a sample in the addon's own file input, as a pick would. */
function pick(name: string) {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) return;
  const files = new DataTransfer();
  files.items.add(new File([SAMPLES[name]], name));
  input.files = files.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

createRoot(document.getElementById("root")!).render(
  <FormattingProvider locale="en-IN" timezone="Asia/Kolkata">
    {Route && <Route />}
    <p style={{ position: "fixed", bottom: 0, insetInlineEnd: 0, display: "flex", gap: "1rem", padding: "0.25rem", fontSize: "0.75rem" }}>
      {Object.keys(SAMPLES).map((name) => (
        <button key={name} type="button" onClick={() => pick(name)}>
          {name}
        </button>
      ))}
    </p>
  </FormattingProvider>,
);
