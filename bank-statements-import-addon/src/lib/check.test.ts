// A stand-in for Wealthfolio's import: it knows a row by its ID alone.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ActivityDetails, ActivityImport } from "@wealthfolio/addon-sdk";
import { checkDrafts } from "./check.ts";
import { countDrafts, draftsFrom, editDraft, toImport, willImport, type Draft } from "./drafts.ts";
import { parseStatement } from "./engine.ts";

const TODAY = "2026-12-26";
const ACCOUNT = { id: "acc", accountType: "CASH" };

function host() {
  const stored: ActivityDetails[] = [];
  const idOf = (row: ActivityImport) => stored.find((s) => s.sourceRecordId === row.sourceRecordId)?.id;
  const api = {
    getAll: async (accountId?: string) => stored.filter((s) => s.accountId === accountId),
    checkImport: async (rows: ActivityImport[]) => rows.map((row) => ({ ...row, duplicateOfId: idOf(row) })),
  };
  const add = (row: Partial<ActivityDetails>) =>
    stored.push({ id: `s${stored.length}`, accountId: "acc", status: "POSTED", ...row } as ActivityDetails);
  const save = (drafts: Draft[]) => {
    for (const row of drafts.filter(willImport).map(toImport)) {
      if (!row.forceImport && idOf(row)) continue;
      add({ ...row, date: `${row.date}T00:00:00+00:00`, amount: String(row.amount) } as Partial<ActivityDetails>);
    }
  };
  return { api, stored, add, save };
}

const draftsOf = (rows: string[][], upiTailId = false, dateFormat: "auto" | "DMY" | "MDY" = "auto") =>
  draftsFrom(
    parseStatement([["Date", "Narration", "Debit", "Credit"], ...rows], { date: 0, narration: 1, withdrawal: 2, deposit: 3 }, { startRow: 1, fold: false, upiTailId, dateFormat, today: TODAY }).rows,
    ACCOUNT,
    new Set(),
    TODAY,
  );
const statuses = (drafts: Draft[]) => drafts.map((d) => d.status);

test("importing the same file twice adds nothing", async () => {
  const { api, save, stored } = host();
  const rows = [["13/12/2026", "Tea", "10", ""], ["13/12/2026", "Tea", "10", ""], ["14/12/2026", "Pay", "", "500"]];
  save(await checkDrafts(api, draftsOf(rows), TODAY));
  assert.equal(stored.length, 3);
  const again = await checkDrafts(api, draftsOf(rows), TODAY);
  assert.deepEqual(statuses(again), ["duplicate", "duplicate", "duplicate"]);
  save(again);
  assert.equal(stored.length, 3);
});

test("rows from another importer are duplicates, though Wealthfolio's check misses them", async () => {
  const { api, add } = host();
  add({ date: "2026-12-13T00:00:00+00:00", activityType: "TRANSFER_OUT", amount: "10", comment: "UPI/Asha Stores/ 612345678901", sourceRecordId: "qif-1" });
  const drafts = await checkDrafts(api, draftsOf([["13/12/2026", "UPI/ASHA STORES/612345678901", "10", ""]]), TODAY);
  assert.deepEqual(statuses(drafts), ["duplicate"]);
  assert.equal(countDrafts(drafts).toImport, 0);
});

test("an import made with day and month swapped is found when the file is read right", async () => {
  const { api, save } = host();
  save(await checkDrafts(api, draftsOf([["12/01/26", "NEFT CR ACME", "", "900"]], false, "DMY"), TODAY));
  const [draft] = await checkDrafts(api, draftsOf([["12/01/26", "NEFT CR ACME", "", "900"]], false, "MDY"), TODAY);
  assert.equal(draft.activityDate, "2026-12-01");
  assert.equal(draft.status, "duplicate");
  assert.match(draft.duplicateMessage!, /2026-01-12/);
});

test("a reversal in a later file is kept beside its payment", async () => {
  const { api, save, stored } = host();
  const narration = "UPI/SHOP/x@y/Pay/BANK/ICI00aa11bb22cc33";
  save(await checkDrafts(api, draftsOf([["30/11/2026", narration, "500", ""]], true), TODAY));
  const reversal = [["13/12/2026", narration, "", "500"]];
  const drafts = await checkDrafts(api, draftsOf(reversal, true), TODAY);
  assert.deepEqual(statuses(drafts), ["valid"]);
  assert.equal(drafts[0].sourceRecordId, "ICI00aa11bb22cc33#2");
  save(drafts);
  assert.equal(stored.length, 2);
  assert.deepEqual(statuses(await checkDrafts(api, draftsOf(reversal, true), TODAY)), ["duplicate"]);
});

test("the same amount on the same day only warns", async () => {
  const { api, add } = host();
  add({ date: "2026-12-13T00:00:00+00:00", activityType: "WITHDRAWAL", amount: "10", comment: "Rent" });
  const [draft] = await checkDrafts(api, draftsOf([["13/12/2026", "Tea", "10", ""]]), TODAY);
  assert.equal(draft.status, "warning");
  assert.equal(willImport(draft), true);
});

test("an unreadable date blocks the row until it is fixed", async () => {
  const { api } = host();
  const [draft] = await checkDrafts(api, draftsOf([["99/99/2026", "Tea", "10", ""]]), TODAY);
  assert.equal(draft.status, "error");
  assert.match(draft.errors.activityDate[0], /99\/99\/2026/);
  const fixed = editDraft(draft, { activityDate: "2026-12-13" }, TODAY);
  assert.deepEqual(statuses(await checkDrafts(api, [fixed], TODAY)), ["valid"]);
});

test("import anyway survives a second check and is sent", async () => {
  const { api, save, stored } = host();
  save(await checkDrafts(api, draftsOf([["13/12/2026", "Tea", "10", ""]]), TODAY));
  const [draft] = await checkDrafts(api, draftsOf([["13/12/2026", "Tea", "10", ""]]), TODAY);
  const [forced] = await checkDrafts(api, [{ ...draft, forceImport: true }], TODAY);
  assert.equal(toImport(forced).forceImport, true);
  save([forced]);
  assert.equal(stored.length, 2);
});

test("sends the narration as the description and the payee it names", () => {
  const [draft] = draftsOf([["13/12/2026", "UPI/P2M/612345678901/ASHA STORES/Pay/BANK", "10", ""]]);
  const row = toImport(draft);
  assert.equal(row.payee, "Asha Stores");
  assert.equal(row.description, "UPI/P2M/612345678901/ASHA STORES/Pay/BANK");
  assert.equal(row.comment, undefined);
});
