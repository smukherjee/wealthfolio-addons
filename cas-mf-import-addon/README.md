# CAS Mutual Fund Import addon

Imports the CAMS/KFintech consolidated account statement (CAS) "Portfolio
Details" + "Transaction Details" xlsx export into Wealthfolio as a securities
account's BUY/SELL/DIVIDEND activities, and reads the capital gains statement
(CGS) as a cross-check — never as rows.

## Usage

1. Start Wealthfolio in addon dev mode plus the addon dev server:

   ```bash
   # In the wealthfolio repo
   VITE_ENABLE_ADDON_DEV_MODE=true pnpm tauri dev

   # In this directory
   pnpm dev:server
   ```

2. On the CAS Import page, pick the CAS statement (.xlsx) — optionally also the
   capital-gains statement from the same download. Choose or create an INR
   securities account, validate, review, import.

   Each traded scheme's ticker is looked up once per scheme after parsing (never
   per transaction), in priority order: ISIN first (known only when the
   capital-gains statement names the scheme), then the scheme's core name — a
   name match must agree on plan (Direct/Regular) and option (Growth/IDCW). A
   scheme with neither match is set to Manual quote and shown in red. Use
   "change" to override any scheme: Auto (look up again), Manual quote, or
   Search ticker. Found tickers and manual choices are remembered per scheme in
   addon storage (`casSymbolMap`); misses are retried next time. Validate stays
   disabled until the lookup finishes.

Note: dev-mode addon discovery probes port 3001 only, so run one addon dev
server at a time (this addon or the CAMS PDF import addon, not both).

## How the mapping works

Cas statements print the scheme name on the first folio row only; the parser
continues blank-name rows, reconciles the units per scheme against the
statement's "Portfolio Details" sheet, and warns when the transactions do not
add up to the statement's units — the folio has activity before the statement's
start date. The statement period comes from the preamble.

| CAS column              | Maps to                                                                                |
| ----------------------- | -------------------------------------------------------------------------------------- |
| Transaction Description | type word (Purchase / Additional Purchase / Redemption); app number → `sourceRecordId` |
| Date                    | `date` (DD-MMM-YYYY → ISO)                                                             |
| NAV                     | `unitPrice`                                                                            |
| Units                   | `quantity` (abs; also the units-chain input)                                           |
| Amount                  | `amount` (abs)                                                                         |
| Scheme Name             | `symbol` (rename notes stripped) + `symbolName` (full name)                            |

- Dedupe: purchases carry their RTA application number (`Purchase Appln : <no>`
  → `ap:<no>`); rows without one get a stable content hash (`cs:<sha>`). One
  activity per account + id — re-importing the same statement flags duplicates
  instead of double-counting.
- Types: purchases (incl. SIP/Additional) → BUY; redemptions → SELL; IDCW payout
  → DIVIDEND; IDCW reinvestment/bonus → BUY at units×NAV; switch/STP rows follow
  the sign of units/amount; reversals and unrecognized rows are skipped with a
  warning; 0/0/0 RTA service notes are noise.
- `#2` suffixes on a repeated reference let both movements of a same-day repeat
  import; the first keeps the bare id.

## Capital-gains statement

The CGS is parsed when picked (it is recognized by its
`Scheme_Level_Summary`/`TransactionDetails` sheets) but never imported as rows:
its lot rows duplicate the CAS statement's own purchases and redemptions, and
its purchase lots carry no purchase NAVs, so they cannot be priced activities.
Instead the addon cross-checks: every CGS lot and redemption is matched against
the CAS rows (scheme + date + units), and any unmatched CGS lots surface as a
warning — the purchase predates the statement's start date, so regenerate the
CAS from an earlier date (or inception) and re-import to complete cost basis.
The CGS's scheme-summary gains (STCG, LTCG with/without indexation) are shown as
a reference for the gains Wealthfolio computes from the imported history.

## Permissions

- `accounts.getAll` / `accounts.create` — pick or create the INR securities
  account.
- `activities.checkImport` / `activities.import` — validation and the import run
  itself. Validation is read-only; nothing lands until you confirm.

The workbook is read entirely in-page (no `files` permission needed).
