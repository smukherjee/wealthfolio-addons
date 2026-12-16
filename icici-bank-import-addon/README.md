# ICICI Bank Import addon

Imports "Op transaction history" exports (ICICI / UPI account, INR) into
Wealthfolio with duplicate-safe dedupe. Accepts both the CSV export and the
Excel export (.xls / .xlsx) produced by the same JasperReports report.

## Usage

1. Start Wealthfolio in addon dev mode plus the addon dev server:

   ```bash
   # In the wealthfolio repo
   VITE_ENABLE_ADDON_DEV_MODE=true pnpm tauri dev

   # In this directory
   pnpm dev:server
   ```

2. Pick a CSV or Excel file from the sidebar page, choose the target account
   (create one inline if needed), validate, review, import.

## How the mapping works

| Bank column                 | Maps to                                                         |
| --------------------------- | --------------------------------------------------------------- |
| Transaction Date (DD/MM/YY) | `date` (ISO). Excel date cells and serial numbers also accepted |
| Deposit Amount(INR)         | `DEPOSIT`, `amount` (positive)                                  |
| Withdrawal Amount(INR)      | `WITHDRAWAL`, `amount` (positive)                               |
| Transaction Remarks         | counterparty → `comment`; last path segment → `sourceRecordId`  |
| Balance(INR)                | verified as a continuity chain; mismatches surface as warnings  |

- `sourceRecordId` (the UPI transaction id) is the dedupe key: one activity per
  account + id can ever exist, so re-importing the same statement is a no-op.
  The bank can stamp one UPI reference on a debit and its reversal; when a
  reference repeats with a different type or amount, the later occurrence gets a
  deterministic `#n` suffix so the reversal imports too (re-importing the same
  file still completes the pair exactly once).
- The running-balance chain is verified across all rows; mismatches warn either
  that same-day rows are listed out of balance order, or that the export may
  have filtered out transactions.
- The Excel variant carries a JasperReports statement preamble before the table
  and a legend after it — both skipped; long UPI remarks wrapped onto their own
  grid row are re-joined before parsing, so their dedupe ids stay intact.
- The ~500 empty filler rows the export pads the grid with are skipped.

## Permissions

- `accounts.getAll` / `accounts.create` — pick or create the cash account.
- `activities.checkImport` / `activities.import` — validation and the import run
  itself. Validation is read-only; nothing lands until you confirm.

The file is read entirely in-page (no `files` permission needed).
