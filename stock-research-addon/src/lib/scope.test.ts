import assert from "node:assert/strict";
import { test } from "node:test";
import type { Account, ActivityDetails } from "@wealthfolio/addon-sdk";
import { sinceStart } from "./portfolio.ts";
import { investmentActivities } from "./returns.ts";
import { accountsInScope, comparisons, toggled } from "./scope.ts";

const account = (id: string, accountType = "SECURITIES", isArchived = false) => ({ id, name: id, accountType, isArchived }) as Account;
const all = [account("a"), account("b"), account("bank", "CASH"), account("old", "SECURITIES", true)];
const ids = (list: { id: string }[]) => list.map((x) => x.id).join();

test("no choice, or only accounts that are gone, covers every investment account", () => {
  assert.equal(ids(accountsInScope(all, [])), "a,b");
  assert.equal(ids(accountsInScope(all, ["b", "gone"])), "b");
  assert.equal(ids(accountsInScope(all, ["gone", "bank"])), "a,b");
  assert.deepEqual(toggled(["a", "b"], "a"), ["b"]);
});

test("bank-paid dividends follow the securities of the chosen accounts", () => {
  const row = (id: string, accountId: string, assetId: string, activityType: string) => ({ id, accountId, assetId, activityType }) as ActivityDetails;
  const rows = [
    row("1", "a", "x", "BUY"), row("2", "b", "y", "BUY"), row("3", "bank", "x", "DIVIDEND"), row("4", "bank", "y", "DIVIDEND"),
    row("5", "b", "x", "DIVIDEND"), row("6", "bank", "z", "DIVIDEND"), row("7", "bank", "", "INTEREST"),
  ];
  const both = new Set(["a", "b"]);
  assert.equal(ids(investmentActivities(rows, both)), "1,2,3,4,5,6");
  assert.equal(ids(investmentActivities(rows, both, new Set(["a"]))), "1,3");
  assert.equal(ids(investmentActivities(rows, both, new Set(["a"]), ["z"])), "1,3,6");
});

test("comparisons default to the NIFTY 50 for rupees, skip what is gone and stop at three", () => {
  const held = [{ id: "fund", name: "Fund" }];
  assert.equal(ids(comparisons(null, "INR", held)), "^NSEI");
  assert.equal(ids(comparisons(null, "USD", held)), "");
  assert.equal(ids(comparisons([], "INR", held)), "");
  assert.equal(ids(comparisons(["fund", "sold", "^NSEI", "^GSPC", "^NDX"], "INR", held)), "fund,^NSEI,^GSPC");
});

test("a comparison's return since the start needs the same start and a year", () => {
  const mine = [{ time: "2022-01-01", value: 10_000 }, { time: "2024-01-01", value: 12_000 }];
  const at = (from: string, to: string) => sinceStart(mine, [{ time: from, value: 100 }, { time: to, value: 121 }]);
  assert.ok(Math.abs(at("2022-01-01", "2024-01-01")! - 0.1) < 1e-9);
  assert.equal(at("2022-06-01", "2024-01-01"), null);
  assert.equal(at("2022-01-01", "2022-09-01"), null);
});
