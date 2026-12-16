# QIF Import addon

Imports bank-export QIF (MS Money / Quicken interchange) statements (INR) into
Wealthfolio with duplicate-safe dedupe. Accepts `.qif` text files with
`!Type:Bank`, `!Type:Cash` or `!Type:CCard` sections.

## Usage

1. Start Wealthfolio in addon dev mode plus the addon dev server (one dev server
   at a time — the dev server binds port 3001, so run a single addon's
   `dev:server` per session):

   ```bash
   # In the wealthfolio repo
   VITE_ENABLE_ADDON_DEV_MODE=true pnpm tauri dev

   # In this directory
   pnpm dev:server
   ```

2. Pick a `.qif` file from the sidebar page (imported into the CASH account you
   select or create inline), validate, review, import.

## How the mapping works

| QIF line                               | Maps to                                                                                  |
| -------------------------------------- | ---------------------------------------------------------------------------------------- |
| `D` date (`DD/MM'YYYY`)                | `date` (ISO). The apostrophe is the year separator; `/` and `-` splits are also accepted |
| `T` amount (`9,999.99` / `T-9,999.99`) | positive → `DEPOSIT`, negative → `WITHDRAWAL`, `amount` (positive)                       |
| `M` memo                               | `comment` (full narration; whitespace-collapsed, ≤120 chars)                             |
| `P` payee                              | fallback for `comment` only when the memo is absent                                      |
| `L` category                           | ignored (informational only)                                                             |
| `L[Account Name]`                      | external `TRANSFER_OUT` (amount < 0) or `TRANSFER_IN` against that account               |
| `P` exactly `Opening Balance`          | `DEPOSIT`, comment `Opening Balance` (its embedded `L[...]` is ignored)                  |
| `N` (check number)                     | comment suffix `(No. …)` and part of the dedupe id                                       |
| `C` / `U` / `X`                        | ignored (cleared flag, status)                                                           |

- Zero-amount records are skipped with a counted warning; records missing a
  readable date or amount line are skipped with a counted warning too. Any other
  `!Type` header still parses (bank-style) with a warning naming it.
- Dedupe is id-based: every row carries a deterministic `sourceRecordId` content
  key (type|date|amount|comment, which includes the check number, with `#2`…
  suffixes for genuine in-file repeats). Truly distinct transactions that share
  a day, an amount and a narration keep their own rows instead of being
  collapsed, and importing the same file twice is a no-op — all rows match by
  id. Re-importing into an account first imported by the older no-id build
  re-imports rows whose comment gained a check number: use a fresh account (or
  clear its activities) when switching builds.
- `L[Account Name]` records map to external transfers (`isExternal`); the
  comment reads "Transfer to/from <account>" with the memo appended. The host
  validates these like any other transfer row.
- The `Opening Balance` record imports as a regular deposit, so an account
  started fresh from this file begins at the statement's starting balance. If
  you import into an account that already holds history, delete that one review
  row before importing, or the old money double-counts.
- The day/month order of `D` lines is inferred per run and shown in the stats
  row: any date whose first component exceeds 12 fixes day-first, otherwise any
  date whose second component exceeds 12 fixes month-first, otherwise the Indian
  bank default (day-first) stands. Two-digit years read as 2000+.

## Permissions

- `accounts.getAll` / `accounts.create` — pick or create the cash account.
- `activities.checkImport` / `activities.import` — validation and the import run
  itself. Validation is read-only; nothing lands until you confirm.

The file is read entirely in-page (no `files` permission needed).
