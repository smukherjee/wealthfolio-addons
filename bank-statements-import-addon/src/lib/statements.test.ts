// Invented rows only: never put a real statement in a test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as XLSX from "xlsx";
import { readDateColumn } from "./dates.ts";
import { detectLayout, guessLayout, profileColumns } from "./detect.ts";
import { directionOf, matchStored, sameNarration } from "./duplicates.ts";
import { parseStatement, toNumber, upiTailOf, type ParseOptions } from "./engine.ts";
import { readNarration } from "./narration.ts";
import { BUILTIN_PROFILES } from "./profiles.ts";
import { readStatementFile, splitDelimited, type Grid } from "./read.ts";
import { loadTemplates, saveTemplates, templateColumns, templateFrom } from "./templates.ts";

const TODAY = "2026-12-26";
const OPTIONS: ParseOptions = { startRow: 1, fold: false, upiTailId: false, dateFormat: "auto", today: TODAY };
const COLUMNS = { date: 0, narration: 1, withdrawal: 2, deposit: 3, balance: 4 };
const HEADER = ["Date", "Narration", "Debit", "Credit", "Balance"];
const parse = (rows: string[][], options: Partial<ParseOptions> = {}) =>
  parseStatement([HEADER, ...rows], COLUMNS, { ...OPTIONS, ...options });
const datesOf = (values: string[], format: "auto" | "DMY" | "MDY" | "YMD" = "auto") =>
  readDateColumn(values, format, TODAY);
const file = (data: BlobPart) => new Blob([data]);

test("a day above 12 settles the order of the whole column", () => {
  assert.deepEqual(datesOf(["11/13/26", "12/01/26"]).dates, ["2026-11-13", "2026-12-01"]);
  assert.deepEqual(datesOf(["11-13-2026", "12-01-2026"]).dates, ["2026-11-13", "2026-12-01"]);
  assert.deepEqual(datesOf(["13/11/26", "01/12/26"]).dates, ["2026-11-13", "2026-12-01"]);
  assert.equal(datesOf(["11/13/26"]).warnings.length, 1);
});

test("future or out-of-order dates settle a column with no day above 12", () => {
  // As DD/MM: 12 Oct, 12 Jan 2027. As MM/DD: 10 Dec and 1 Dec, but only the latter is past.
  const future = datesOf(["12/10/26", "01/02/27", "12/12/26"]);
  assert.equal(future.order, "DMY");
  const swapped = datesOf(["11/05/26", "11/09/26", "12/01/26", "12/03/26"]);
  assert.equal(swapped.order, "MDY");
  assert.deepEqual(swapped.dates, ["2026-11-05", "2026-11-09", "2026-12-01", "2026-12-03"]);
});

test("an undecided column stays DD/MM and says so", () => {
  const column = datesOf(["05/12/2026", "06/12/2026"]);
  assert.deepEqual(column.dates, ["2026-12-05", "2026-12-06"]);
  assert.match(column.warnings[0], /could be DD\/MM or MM\/DD/);
  assert.deepEqual(datesOf(["05/12/2026"], "MDY").dates, ["2026-05-12"]);
});

test("reads month names, times, years first and serials, and rejects impossible days", () => {
  assert.deepEqual(
    datesOf(["1-Dec-26", "02 Dec 2026", "Dec 3, 2026", "2026-12-04", "05/12/2026 10:15:00 AM", "=13/12/2026", "46000"]).dates,
    ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-13", "2025-12-09"],
  );
  assert.deepEqual(datesOf(["31/02/2026", "Total", ""]).dates, [null, null, null]);
});

test("true dates are not reread by the text around them", () => {
  // Real cells for 1 and 14 Dec beside MM/DD text.
  assert.deepEqual(datesOf(["2026-12-01", "2026-12-14", "12/20/2026"]).dates, ["2026-12-01", "2026-12-14", "2026-12-20"]);
});

test("switches back days and months a spreadsheet swapped", () => {
  // 11 and 12 Dec became 12 Nov and 12 Dec; 13 Dec stayed text.
  const column = datesOf(["2026-10-12", "2026-11-12", "13/12/2026", "14/12/2026"]);
  assert.deepEqual(column.dates, ["2026-12-10", "2026-12-11", "2026-12-13", "2026-12-14"]);
  assert.match(column.warnings[0], /swapped day and month in 2 dates/);
});

test("numbers: Indian grouping, rupee sign, brackets and Dr/Cr", () => {
  assert.equal(toNumber("1,23,456.70"), 123456.7);
  assert.equal(toNumber("₹ 500.00 Dr."), 500);
  assert.equal(toNumber("500.00 (Cr)"), 500);
  assert.equal(toNumber("500.00(Dr)"), 500);
  assert.equal(toNumber("(500.00)"), -500);
  assert.equal(toNumber("Rs. 20"), 20);
  for (const text of ["", "-", "abc", "12/01/26"]) assert.equal(toNumber(text), null);
});

test("a text file named .xls keeps its day-first dates", async () => {
  const text = "Txn Date\tDescription\tDebit\tCredit\tBalance\n05/12/2026\tA\t100\t\t900\n13/12/2026\tB\t100\t\t800\n";
  const { kind, grid } = await readStatementFile(file(text));
  assert.equal(kind, "text");
  assert.deepEqual(parseStatement(grid, COLUMNS, OPTIONS).rows.map((r) => r.date), ["2026-12-05", "2026-12-13"]);
});

test("an HTML table named .xls keeps its day-first dates", async () => {
  const html = "<html><table><tr><td>Date</td><td>D</td><td>Dr</td></tr><tr><td>05/12/2026</td><td>A</td><td>1,000.00</td></tr></table></html>";
  const { kind, grid } = await readStatementFile(file(html));
  assert.equal(kind, "html");
  assert.deepEqual(grid[1], ["05/12/2026", "A", "1,000.00"]);
});

test("workbook date cells keep their day in every time zone", async () => {
  // Serials for 1 and 20 Dec 2026, with a date format.
  const sheet = XLSX.utils.aoa_to_sheet([HEADER, [46357, "A", 100, "", 900], [46376, "B", 100, "", 800]]);
  for (const cell of ["A2", "A3"]) sheet[cell].z = "dd/mm/yyyy";
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "s");
  const before = process.env.TZ;
  for (const zone of ["Asia/Kolkata", "UTC", "America/New_York"]) {
    process.env.TZ = zone;
    for (const bookType of ["xlsx", "biff8"] as const) {
      const { grid } = await readStatementFile(file(XLSX.write(book, { type: "array", bookType })));
      assert.deepEqual([grid[1][0], grid[2][0]], ["2026-12-01", "2026-12-20"], `${zone} ${bookType}`);
    }
  }
  process.env.TZ = before;
});

test("delimited text: quoted newlines, other delimiters and stray quotes", () => {
  assert.deepEqual(splitDelimited('a,b,c\n1,"x, ""y""\nz",3\n'), [["a", "b", "c"], ["1", 'x, "y"\nz', "3"]]);
  assert.deepEqual(splitDelimited("a;b;c\r\n1;2,5;3\r\n"), [["a", "b", "c"], ["1", "2,5", "3"]]);
  assert.deepEqual(splitDelimited('a,b,c\n1,"half,3\n4,5,6'), [["a", "b", "c"], ["1", '"half', "3"], ["4", "5", "6"]]);
});

test("refuses PDF and empty files with a reason", async () => {
  await assert.rejects(readStatementFile(file("%PDF-1.7")), /PDF/);
  await assert.rejects(readStatementFile(file("")), /empty/);
});

test("unreadable dates become errors, not dropped rows", () => {
  const { rows } = parse([["13/12/2026", "A", "10", "", "90"], ["99/99/2026", "B", "10", "", "80"], ["", "C", "10", "", "70"]]);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => !!r.dateError), [false, true, true]);
});

test("leaves out rules, totals and the footer", () => {
  const { rows } = parse([
    ["********", "****", "****", "****", "****"],
    ["13/12/2026", "A", "10", "", "90"],
    ["", "Page Total", "10", "", ""],
    ["STATEMENT SUMMARY :-", "", "", "", ""],
    ["100.00", "1", "10.00", "0.00", "90.00"],
  ]);
  assert.deepEqual(rows.map((r) => r.narration), ["A"]);
});

test("stops at a second table, but not at the same header on a new page", () => {
  const { rows } = parse([
    ["13/12/2026", "A", "10", "", "90"],
    HEADER,
    ["14/12/2026", "B", "10", "", "80"],
    ["Period", "Certificate Date", "Amount (Rs)", "Tax", ""],
    ["12-2026", "14-12-2026", "5.00", "1.00", ""],
  ]);
  assert.deepEqual(rows.map((r) => r.narration), ["A", "B"]);
});

test("newest-first statements are put in order and the balances checked", () => {
  const { rows, balance } = parse([["15/12/2026", "B", "", "50", "140"], ["14/12/2026", "A", "10", "", "90"]]);
  assert.deepEqual(rows.map((r) => r.narration), ["A", "B"]);
  assert.deepEqual(balance, { opening: 100, closing: 140, breaks: 0 });
  assert.equal(parse([["14/12/2026", "A", "10", "", "90"], ["15/12/2026", "B", "10", "", "70"]]).balance?.breaks, 1);
});

test("one signed amount column, with or without Dr/Cr", () => {
  const map = { date: 0, narration: 1, amount: 2, direction: 3 };
  const rows = parseStatement(
    [["d", "n", "a", "t"], ["13/12/2026", "A", "10", "DR"], ["13/12/2026", "B", "10", "Cr"], ["13/12/2026", "C", "-10", ""], ["13/12/2026", "D", "10.00 (Dr)", ""]],
    map,
    OPTIONS,
  ).rows;
  assert.deepEqual(rows.map((r) => r.activityType), ["WITHDRAWAL", "DEPOSIT", "WITHDRAWAL", "WITHDRAWAL"]);
});

test("content IDs match those of version 0.1.1, with a suffix for repeats", () => {
  const { rows } = parse([["13/12/2026", "Tea", "10", "", "90"], ["13/12/2026", "Tea", "10", "", "80"]]);
  assert.deepEqual(rows.map((r) => r.sourceRecordId), [
    "bank:WITHDRAWAL|2026-12-13|10.00|Tea",
    "bank:WITHDRAWAL|2026-12-13|10.00|Tea#2",
  ]);
});

test("only a real transaction ID at the end of a UPI narration becomes the ID", () => {
  assert.equal(upiTailOf("UPI/SHOP/x@y/Pay/BANK/ICI00aa11bb22cc33"), "ICI00aa11bb22cc33");
  assert.equal(upiTailOf("BIL/INFT/RENT MONTHLY"), undefined);
  assert.equal(upiTailOf("UPI/SHOP/HDFCBANKLIMITED"), undefined);
});

test("wrapped ICICI narrations join the row above", () => {
  const { rows } = parse([["13/12/2026", "UPI/SHOP/x@y/Pay/BANK/ICI00aa11", "10", "", "90"], ["", "bb22cc33", "", "", ""]], { fold: true, upiTailId: true });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].sourceRecordId, "ICI00aa11bb22cc33");
});

test("names the payee and reference of UPI, IMPS and NEFT narrations", () => {
  assert.deepEqual(readNarration("UPI/P2M/612345678901/ASHA STORES/Pay/BANK"), { mode: "UPI", payee: "Asha Stores", reference: "612345678901" });
  assert.equal(readNarration("MMT/IMPS/612345678901/RAVI K/HDFC").payee, "Ravi K");
  assert.equal(readNarration("ATM CASH 1234").payee, undefined);
});

test("detects each bank's header row under a preamble", () => {
  const cases: Array<[string, string[]]> = [
    ["hdfc-acct", ["Date", "Narration", "Chq./Ref.No.", "Value Dt", "Withdrawal Amt.", "Deposit Amt.", "Closing Balance"]],
    ["icici-op", ["", "S No.", "Value Date", "Transaction Date", "Cheque Number", "Transaction Remarks", "Withdrawal Amount(INR)", "Deposit Amount(INR)", "Balance(INR)"]],
    ["srno-drcr-bal", ["Date", "Details", "Ref No/Cheque No", "Debit", "Credit", "Balance"]],
    ["txnvalue-nobalance", ["Txn Date", "Value Date", "Cheque No.", "Description", "Debit", "Credit"]],
    ["srl-drcr-bal", ["SRL NO", "Tran Date", "CHQNO", "PARTICULARS", "DR", "CR", "BAL"]],
  ];
  for (const [id, header] of cases) {
    const found = detectLayout([["Account statement"], [], header], BUILTIN_PROFILES, []);
    assert.equal(found?.id, id);
    assert.equal(found?.headerRow, 2);
    assert.notEqual(found?.columns.narration, undefined, id);
  }
});

test("saved templates load from the old format and win over profiles", async () => {
  let stored = JSON.stringify([
    { id: "t", name: "Mine", headers: ["date", "comment", "debit", "credit"], columns: { date: "date", withdrawal: "debit", deposit: "credit", comment: "comment" }, createdAt: 1 },
  ]);
  const storage = { get: async () => stored, set: async (_: string, value: string) => void (stored = value) };
  const templates = await loadTemplates(storage);
  const grid: Grid = [["Date", "Extra", "Comment", "Debit", "Credit"]];
  assert.deepEqual(detectLayout(grid, BUILTIN_PROFILES, templates)?.columns, { date: 0, withdrawal: 3, deposit: 4, narration: 2 });
  await saveTemplates(storage, [templateFrom("n", "New", grid, 0, { date: 0, narration: 2, amount: 3 })]);
  const [saved] = await loadTemplates(storage);
  assert.deepEqual(templateColumns(saved, ["comment", "date", "debit"]), { date: 1, narration: 0, amount: 2 });
});

test("guesses columns when nothing matches", () => {
  const { headerRow, columns } = guessLayout([["My Bank"], ["Posting Date", "Particulars", "Paid Out", "Paid In"]]);
  assert.equal(headerRow, 1);
  assert.deepEqual(columns, { date: 0, withdrawal: 2, deposit: 3, narration: 1 });
});

const row = (date: string, amount: number, text: string, direction: "in" | "out" = "out") => ({ date, amount, text, direction });

test("finds rows another importer brought in, once each", () => {
  const stored = [{ id: "s1", ...row("2026-12-13", 10, "UPI-ASHA STORES-612345678901") }];
  const rows = [row("2026-12-13", 10, "upi asha stores 612345678901"), row("2026-12-13", 10, "UPI-ASHA STORES-612345678901")];
  const matches = matchStored(rows, stored);
  assert.deepEqual(matches.map((m) => m?.id), [undefined, "s1"].reverse());
});

test("finds an earlier import with day and month swapped", () => {
  const [match] = matchStored([row("2026-12-01", 10, "NEFT CR ACME")], [{ id: "s", ...row("2026-01-12", 10, "NEFT CR ACME") }]);
  assert.equal(match?.certainty, "duplicate");
  assert.match(match!.message, /2026-01-12, with day and month swapped/);
});

test("the same amount with other words only warns; a reversal is no match", () => {
  const stored = [{ id: "s", ...row("2026-12-13", 500, "Rent") }];
  assert.equal(matchStored([row("2026-12-13", 500, "Groceries")], stored)[0]?.certainty, "possible");
  assert.equal(matchStored([row("2026-12-13", 500, "Rent", "in")], stored)[0], undefined);
  assert.equal(directionOf("TRANSFER_OUT"), "out");
  assert.equal(sameNarration("", ""), false);
});

test("profile columns need a date and both money columns", () => {
  assert.equal(profileColumns(BUILTIN_PROFILES[0], ["date", "narration"]), null);
});

test("a day listed out of order still adds up, and a missing row does not", () => {
  const swapped = [
    ["17/04/2026", "Cash", "10", "", "90"],
    ["18/04/2026", "Branch transfer", "", "90", "90"],
    ["18/04/2026", "Branch transfer", "90", "", "0"],
    ["18/04/2026", "Gift", "", "5", "95"],
  ];
  const good = parse(swapped);
  assert.deepEqual(good.balance, { opening: 100, closing: 95, breaks: 0 });
  assert.deepEqual(good.rows.map((r) => r.narration), ["Cash", "Branch transfer", "Branch transfer", "Gift"]);
  const missing = parse(swapped.filter((_, i) => i !== 2));
  assert.ok(missing.balance!.breaks > 0);
  assert.equal(missing.rows.filter((r) => r.warnings.length > 0).length, missing.balance!.breaks);
});

test("a row stored under a nearby date is a duplicate when the bank reference agrees", () => {
  const row = (date: string, text: string) => ({ date, direction: "out" as const, amount: 10, text });
  const upi = "UPI/612345678901/UPI/shop@bank";
  const near = (date: string, text: string, storedText = text) =>
    matchStored([row(date, text)], [{ id: "s", ...row("2026-03-12", storedText) }])[0]?.certainty;
  assert.equal(near("2026-03-13", upi, `${upi} Food`), "duplicate");
  assert.equal(near("2026-03-16", upi), undefined);
  // Cash on two days running reads the same; it must not be dropped.
  assert.equal(near("2026-03-13", "ATW-400000XXXXXX0000-SAMPLE ROAD"), "possible");
  // The row on the stored date takes the match, so the next day's stays new.
  const both = matchStored([row("2026-03-13", upi), row("2026-03-12", upi)], [{ id: "s", ...row("2026-03-12", upi) }]);
  assert.deepEqual(both.map((m) => m?.certainty), [undefined, "duplicate"]);
});
