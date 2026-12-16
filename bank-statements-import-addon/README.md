# Bank Statements Import addon

Imports Indian bank statements into an INR cash account, one addon for many
banks. Handles the tabular debit/credit layout family: CSV, Excel (.xls,
.xlsx), unsigned Withdrawal/Debit and Deposit/Credit column pairs, optional
running-balance columns (including `Cr.`/`Dr.` suffixed balances), day-first
dates (with time tails and an optional leading `=` from CSV-injection-escaped
exports), and statement preambles of any length.

## Layout detection anchors on header names

Builtin profiles and saved templates both anchor on the normalized header
names of the row that names them — never on positions — so exports that
insert, reorder or drop columns keep parsing. Scoring covers the first 100
non-empty rows and reports the matched header line and score in the UI:

- `ICICI Op transaction history` — Transaction Remarks + Withdrawal/Deposit
  Amount(INR) + Balance; UPI-tail narration ids; wrapped-remark continuation
  rows are folded.
- `Txn/Value Date + Debit/Credit (no balance)` — Axis-style CSV.
- `Tran Date + DR/CR + BAL` — Canara-style xls.
- `Transaction Date + Withdrawal/Deposit/Balance` — SBI-style CSV.
- `Sr No + Date + Debit/Credit/Balance`.

A file no profile recognizes opens an inline matcher: pick the anchor row,
assign columns by name, save it as a named template (stored in addon
storage) — later files matching that header signature detect automatically.
Balances chain in whichever order the statement actually runs: newest-first
exports are detected and parsed chronologically, with the balance chain doing
the verification either way.

## Dedupe

Every row carries a deterministic `sourceRecordId` (UPI tail for ICICI,
content key otherwise — type|date|amount|comment with `#n` for genuine
repeats), so re-importing a file is a no-op and same-day same-amount twins
with different narrations survive.

## The import wizard

Mirrors the built-in Import Transactions wizard so a future host merge is
mechanical: step 1 pairs account selection with a file card and a parsed/raw
preview; step 2 is a field-to-column mapping table anchored on the header row
(each target picks its column by name, with a sample value beside it) and a
template name with Save; step 3 reviews in the activities-table style — rows
grouped under day headers with Withdrawal/Deposit pills — running the host
validation automatically; step 4 reports the import summary.

Duplicates are flagged on the review step: a row that matches an earlier
import (same account, date, amount and narration) or one already imported
under its id is checked off and skipped by default, with a per-row toggle and
a skip-all switch before the import button.

## Usage

1. `VITE_ENABLE_ADDON_DEV_MODE=true pnpm tauri dev` (wealthfolio repo) and
   `pnpm dev:server` here.
2. Pick a statement; confirm the detected layout banner (or map + save a
   template); pick or create the cash account; Validate; Import.

## Not supported

- Password-protected workbooks (SheetJS cannot decrypt in-page).
- PDF statements (per-source layouts; a separate addon concern).
- Multi-section sheets import their first section only.

## Permissions

- `accounts.getAll` / `accounts.create` — pick or create the INR cash
  account.
- `activities.checkImport` / `activities.import` — validation and the import.
