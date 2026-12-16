# Gold Bonds Holdings addon

Imports a gold-bonds (Sovereign Gold Bonds) holdings export into Wealthfolio as
a holdings snapshot — quantity and average cost per bond series into an INR
holdings-tracking securities account — not as activities. Despite a generic
"OrderBookData" export file name, the workbook carries one position per SGB
series (COMP_CD is the series key); each imports as `SGB-<series>` and is
manual-quoted, with the statement's market rate seeded as the asset's first
quote so values are live from day one.

## Usage

1. Start Wealthfolio in addon dev mode plus the addon dev server:

   ```bash
   # In the wealthfolio repo
   VITE_ENABLE_ADDON_DEV_MODE=true pnpm tauri dev

   # In this directory
   pnpm dev:server
   ```

   Dev-mode addon discovery probes port 3001 only, so run one addon dev server
   at a time.

2. Pick the holdings .xlsx from the sidebar page. Gold bonds have no provider
   ticker: each position imports as `SGB-<COMP_CD>` and is manual-quoted, so
   there is no symbol-matching step. The page lists the derived symbols and the
   statement's invested/current totals before you import.

3. Choose or create the target account. The created account is an INR securities
   account with Holdings tracking; after creation the addon checks what the host
   returned and warns if it does not report Holdings tracking — switch that
   account to Holdings tracking on the account page before importing. Pick a
   snapshot date (defaults to today), optionally set a cash balance, and leave
   "Seed quotes from the statement's market rate" checked.

4. Validate, review, import. Re-importing with the same date replaces that
   date's snapshot.

   After a successful import (and only when seeding is checked), the addon
   matches the just-imported holdings to the statement positions by symbol and
   updates each asset's quote once — `open`/`high`/`low`/`close`/`adjclose` all
   the statement's Market Rate, stamped with the snapshot date, so the portfolio
   is valued immediately. Seeding is best-effort: new holdings can take a moment
   to appear, so the match is retried a few times and any symbols still not
   visible are reported as "not yet visible — seed will not include them". A
   failed quote update never fails the import.

## How the mapping works

| File column                  | Maps to                                                                                                  |
| ---------------------------- | -------------------------------------------------------------------------------------------------------- |
| COMP NAME                    | display text only (shown per symbol on the page)                                                         |
| COMP_CD                      | `symbol` as `SGB-<COMP_CD>` (trimmed); duplicate COMP_CD rows are skipped with a warning, the first wins |
| TYPE                         | informational ("Gold Bonds"); not stored                                                                 |
| Quantity                     | `quantity`                                                                                               |
| Avg. Cost                    | `avgCost` (omitted when zero)                                                                            |
| Market Rate                  | shown, and seeded as the asset's first quote when seeding is on                                          |
| Invested Value               | shown in the stats row only                                                                              |
| Current Value                | shown in the stats row only                                                                              |
| Int. Earned / Maturity Value | ignored (not needed for the snapshot)                                                                    |

- Snapshot semantics: a snapshot row stores `quantity`, `avgCost` and
  `currency`; nothing else in the row is stored. The snapshot date replaces any
  existing snapshot for the same date. The optional cash balance imports as the
  account's `INR` cash amount.
- Validate is read-only: it reports which symbols already resolve to assets, any
  host validation errors, and whether the date already has a snapshot.
- Numbers are Indian comma formats in the file; they are normalized to plain
  decimals on import.

## Permissions

- `accounts.getAll` / `accounts.create` — pick or create the INR
  holdings-tracking securities account.
- `snapshots.checkImport` / `snapshots.importSnapshots` — validation and the
  snapshot import itself. Validation is read-only; nothing lands until you
  confirm.
- `quotes.update` — best-effort seeding of the statement's market rate as each
  asset's first quote. Only runs after a successful import and only when the
  seed checkbox is on.

The workbook is read entirely in-page (no `files` permission needed).
