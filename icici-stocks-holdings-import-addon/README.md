# ICICI Stocks Import addon

Imports the ICICI Direct equity trade history into Wealthfolio as
transactions — every Buy/Sell row of the `*_PortFolioEqtAll.xls` export
(Portfolio → Stocks → Download) becomes a BUY or SELL activity with its own
date, quantity, price, fees (brokerage + transaction charges + stamp duty as
`fee`, STT as `tax`) — into an INR securities account. Zero-priced rows (bonus,
demerger, off-market transfer) import as free buys at no cost, which is how the
host models free allotments. Re-running the same file cannot duplicate trades:
each row carries a deterministic `sourceRecordId` content key with `#2`…
suffixes for genuine in-file repeats.

The holdings-snapshot flow is gone from this addon (the old Eqportfolio.xls
export is rejected with a pointer to re-export). To rebuild history from
trades, the target account must track Transactions — switch a previous
holdings-tracked account on its account page, or create a fresh account here.
The Stored snapshots section at the bottom of the page still lists and deletes
holdings snapshots the old flow left behind in the selected account.

## Usage

1. Start Wealthfolio in addon dev mode plus the addon dev server:

```bash
VITE_ENABLE_ADDON_DEV_MODE=true pnpm tauri dev   # in the wealthfolio repo
pnpm dev:server                                   # in this directory
```

2. Pick the trade-history .xls. Each statement symbol is looked up once
   (NSE first, then BSE, then base-ticker equality); unmatched ICICI codes
   (HDFBAN, KWAWAL…) stay "Keep as-is (unmatched)" until you use "Search
   ticker…". Picks persist per code in addon storage, so the next file skips
   already-matched symbols. Prefer the same tickers a previous holdings import
   used, so existing assets stay continuous.

3. Choose or create the target account. The addon creates INR securities
   accounts in **Transactions** tracking mode and warns when the selected
   account tracks a holdings snapshot instead — trades drive the portfolio only
   in Transactions mode.

4. Validate, review, import. Validate shows, per trade row, whether it is
   ready, a duplicate of something already imported (matching
   `sourceRecordId`), or invalid with the host's error. Import posts the ready
   rows as activities and invalidates holdings/portfolio queries.

## How the mapping works

| File column          | Maps to                                                        |
| -------------------- | -------------------------------------------------------------- |
| Stock Symbol         | `symbol` (resolved through the ticker match)                    |
| Action / Quantity    | `activityType` BUY or SELL / `quantity`                          |
| Transaction Price    | `unitPrice` (0 → free buy, must be fee-free)                     |
| Brokerage + Charges + StampDuty | `fee`                                                |
| STT Paid/Not Paid    | `tax`                                                            |
| Transaction Date     | `date` (dd/mm/yyyy text, Excel serials and Date cells supported) |
| Exchange             | `exchangeMic` hint (NSE → XNSE, BSE → XBOM)                      |
| Remarks              | `comment`                                                        |
| ISIN / Segment       | ignored                                                          |

- Symbol matching prefers NSE over BSE over a bare-ticker match and runs one
  sequential search per statement symbol after parsing; manual picks win.
- Total rows and rows with unreadable quantity/action are skipped with
  warnings; the review table's per-symbol aggregates (net qty, moving-average
  cost, buy/sell counts) are display-only — the import carries every row.
- The workbook is read entirely in-page (no `files` permission needed).

## Permissions

- `accounts.getAll` / `accounts.create` — pick or create the INR
  transactions-tracked securities account.
- `activities.checkImport` / `activities.import` — validation and the import
  itself. Validation is read-only; nothing lands until you confirm.
- `snapshots.getAll` / `snapshots.delete` — the Stored snapshots cleanup
  section (held over from the holdings flow).
- `market-data.searchTicker` — the per-symbol ticker lookup.
