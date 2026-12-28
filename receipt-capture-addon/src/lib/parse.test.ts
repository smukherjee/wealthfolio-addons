import assert from "node:assert/strict";
import { test } from "node:test";
import { activityType, matchAccount } from "./accounts.ts";
import { similarEntries } from "./existing.ts";
import { dateIn, parseReceipt, type Line } from "./parse.ts";
import { isRupee, type Shape } from "./rupee.ts";

const lines = (text: string): Line[] => text.trim().split("\n").map((t) => ({ text: t.trim(), height: 30 }));
const TODAY = "2026-12-27";

// The text below is what the recogniser returned for the drawn samples.
test("a UPI payment screenshot", () => {
  const read = parseReceipt(
    lines(`To Ramesh Stores
      1,250
      Completed
      27 Dec 2026, 11:32 am
      HDFC Bank 1234
      UPI transaction ID
      436112345678
      To: RAMESH KUMAR
      rameshstores @okaxis
      From: SAMPLE USER (HDFC Bank)`),
    TODAY,
  );
  assert.equal(read.amounts[0].value, 1250);
  assert.equal(read.date, "2026-12-27");
  assert.equal(read.payee, "Ramesh Stores");
  assert.equal(read.direction, "out");
  assert.equal(read.reference, "436112345678");
  assert.equal(read.last4, "1234");
  assert.equal(read.bank, "HDFC");
});

test("a payee on the line after its label, and a UTR", () => {
  const read = parseReceipt(
    lines(`Transaction Successful
      07:45 PM on 26 Dec 2026
      Paid to
      Sharma Sweets
      460
      Transaction ID
      T2612261945123456789
      Debited from
      XXXXXX9876
      UTR: 536098765432`),
    TODAY,
  );
  assert.deepEqual(
    [read.amounts[0].value, read.date, read.payee, read.last4, read.reference],
    [460, "2026-12-26", "Sharma Sweets", "9876", "536098765432"],
  );
});

test("a printed bill takes the grand total and the shop's name", () => {
  const read = parseReceipt(
    lines(`SPICE GARDEN RESTAURANT
      12 MG Road, Pune 411001
      GSTIN 27ABCDE1234F125
      Bill No: 4471 Date: 25/12/2026
      Paneer Tikka 1 320.00
      Sub Total 840.00
      CGST 2.5% 21.00
      Grand Total 882.00
      Paid by Card **** 4321`),
    TODAY,
  );
  assert.deepEqual(
    [read.amounts[0].value, read.date, read.payee, read.last4, read.card],
    [882, "2026-12-25", "SPICE GARDEN RESTAURANT", "4321", true],
  );
});

test("a card alert leaves out the available limit", () => {
  const read = parseReceipt(
    lines(`VM-ICICIB
      INR 2,499.00 spent using ICICI Bank
      Card XX4321 on 24-Dec-26 on
      AMAZON PAY INDIA. Avil Limit: INR
      1,45,000.00. If not you, call
      18002662.`),
    TODAY,
  );
  assert.deepEqual(read.amounts.map((a) => a.value), [2499]);
  assert.deepEqual([read.date, read.payee, read.last4, read.bank], ["2026-12-24", "AMAZON PAY INDIA", "4321", "ICICI"]);
});

test("money received", () => {
  const read = parseReceipt(lines("Money received\n₹500\nReceived from Anil Rao\n3 Jan"), TODAY);
  assert.deepEqual([read.direction, read.payee, read.amounts[0].value, read.date], ["in", "Anil Rao", 500, "2026-01-03"]);
});

test("dates are day first, and impossible ones are dropped", () => {
  assert.equal(dateIn("03/12/2026", TODAY), "2026-12-03");
  assert.equal(dateIn("Dec 5, 2026", TODAY), "2026-12-05");
  assert.equal(dateIn("31/02/2026", TODAY), undefined);
  assert.equal(dateIn("30 Dec", TODAY), "2025-12-30");
});

const account = (id: string, name: string, accountType: string) => ({ id, name, accountType, isActive: true, isArchived: false });
const accounts = [
  account("s", "HDFC Savings", "CASH"),
  account("c", "ICICI Amazon Card", "CREDIT_CARD"),
  account("i", "ICICI Savings", "CASH"),
  account("x", "HDFC Demat", "SECURITIES"),
];

test("the account: remembered number, then the bank's only account of that kind", () => {
  const hdfc = parseReceipt(lines("Paid to A Shop\nHDFC Bank 1234"), TODAY);
  assert.equal(matchAccount(hdfc, accounts, {})?.accountId, "s");
  assert.equal(matchAccount(hdfc, accounts, { "last4:1234": "i" })?.accountId, "i");
  const card = parseReceipt(lines("spent on ICICI Bank Card XX4321"), TODAY);
  assert.equal(matchAccount(card, accounts, {})?.accountId, "c");
  assert.equal(matchAccount(parseReceipt(lines("Total 20.00"), TODAY), accounts, {}), undefined);
  assert.equal(activityType("in", "CREDIT_CARD"), "CREDIT");
});

test("an entry with the same amount nearby, or the same reference, is shown", () => {
  const entry = (id: string, date: string, comment = "") => ({ id, date, activityType: "WITHDRAWAL", amount: "460", comment });
  const found = similarEntries(
    [entry("near", "2026-12-25"), entry("far", "2026-11-01"), entry("ref", "2026-11-01", "UPI 536098765432")],
    { date: "2026-12-26", amount: 460, direction: "out", reference: "536098765432" },
  );
  assert.deepEqual(found.map((e) => e.id), ["near", "ref"]);
});

test("a shape counts as a rupee sign only when no digit fits as well", () => {
  const shape = (cells: number[]): Shape => ({ cells, aspect: 0.6 });
  assert.equal(isRupee(shape([1, 0, 1, 0]), [shape([1, 0, 1, 0])], [shape([0, 1, 0, 1])]), true);
  assert.equal(isRupee(shape([1, 0, 1, 0]), [shape([1, 0, 1, 0])], [shape([1, 0, 1, 0])]), false);
});
