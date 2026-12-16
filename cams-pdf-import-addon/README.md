# CAMS PDF Import addon

Imports the password-protected CAMS/KFintech "Consolidated Account Statement"
(CAS) PDF into a Wealthfolio securities account as BUY/SELL/DIVIDEND/FEE/TAX
activities, checks every scheme's units against the statement's closing balance,
and can add matching cash rows so the account's cash stays at 0.

## Usage

1. Start Wealthfolio in addon dev mode plus the addon dev server:

   ```bash
   # In the wealthfolio repo
   VITE_ENABLE_ADDON_DEV_MODE=true pnpm tauri dev

   # In this directory
   pnpm install
   pnpm dev:server
   ```

2. On the CAMS Import page, pick the statement PDF, type its password and press
   "Decrypt & read". Review the stats, warnings and the units check.
3. Choose or create an INR securities account and decide on cash balancing.
4. After the PDF is read, each scheme's ticker is looked up once per scheme
   (never per transaction): first by ISIN, then by scheme name. A name match
   must agree on plan (Direct/Regular) and option (Growth/IDCW). A scheme with
   neither match is set to Manual quote and shown in red. Use "change" to
   override any scheme: Auto (look up again), Manual quote, or Search ticker.
   Found tickers and manual choices are remembered per ISIN in addon storage
   (`camsSymbolMap`), so the next statement skips the lookup; misses are
   retried. Validate stays disabled until the lookup finishes.
5. Validate with Wealthfolio, review, import.

Dev-mode addon discovery probes port 3001 only, so run one addon dev server at a
time (this addon, the CAS xlsx addon or the ICICI addon, not several).

## Password handling

The PDF is decrypted in the page with pdfjs-dist (legacy build, main-thread
worker, `isEvalSupported: false`). The password lives in React state only until
the PDF opens, then it is cleared. It is never stored, logged, sent anywhere or
included in an error message ("This PDF needs its password." / "Incorrect
password."). The decrypted text stays in memory; nothing is written to disk.
Folio numbers are only hashed into row ids; names, PAN, address and contact
details are never read into rows or shown.

## How the mapping works

Each scheme block ("Folio No" line, scheme header with ISIN, "Opening Unit
Balance", dated rows, "Closing Unit Balance") is parsed from text lines rebuilt
from the PDF's positioned text (same-baseline runs, split into cells at wide
gaps). Page furniture, nominee lines, service notes and load-structure text are
skipped. Undated lines inside the table continue the previous row's description.

| Statement row                              | Maps to                                                       |
| ------------------------------------------ | ------------------------------------------------------------- |
| Any row with Units > 0                     | BUY, quantity = units, unitPrice = Price, amount = \|Amount\| |
| Any row with Units < 0                     | SELL (reversals and rejections included, comment says so)     |
| `*** Stamp Duty ***`                       | `fee` on the same-day BUY of the block; else a FEE row        |
| `*** STT Paid ***`                         | `tax` on the same-day SELL of the block; else a TAX row       |
| IDCW Reinvested                            | DIVIDEND (amount) plus BUY (units at price)                   |
| `***IDCW Payout/Paid***` with an amount    | DIVIDEND                                                      |
| Creation of units - Segregated Portfolio   | BUY at price 0, amount 0 (see below)                          |
| Switch / Lateral Shift / Merged legs       | SELL/BUY by sign, marked internal (no cash rows)              |
| Service notes (`***...***` without amount) | skipped                                                       |
| Scheme header                              | `symbol` (rename notes stripped), `symbolName` (full name)    |

- Redemption amounts on the statement are net of STT; the parser measures this
  on the file (median of |Amount| against units×price and units×price−STT) and
  normalizes SELL `amount` to the gross value with `tax` = STT, so cash in is
  amount − tax. Purchase amounts exclude stamp duty, so BUY cash out is amount +
  fee.
- Ids: `cp:` + 16 hex of SHA-256 over ISIN, SHA-256(folio), date, type,
  quantity, amount and the normalized description. Identical repeats get `#2`,
  `#3`, … in statement order. Ids do not depend on the statement period, so a
  later statement covering an overlapping period flags the same rows as
  duplicates.

## Checks

- Per block: opening + Σ units = closing (±0.001), and every row's printed Unit
  Balance against the running balance. Mismatches surface as warnings.
- Every block must have a valid ISIN; the period comes from the preamble.

## Cash balancing

A folio holds no cash, so without cash rows the securities account shows a large
negative cash balance. With the checkbox on (default), validation adds: a
DEPOSIT of amount + fee for each non-internal BUY (`dep:<id>`), a WITHDRAWAL of
amount − tax for each non-internal SELL and each paid-out DIVIDEND (`wdl:<id>`),
and a DEPOSIT for each standalone FEE/TAX. Switch and lateral shift legs are
skipped. Toggling it does not re-read the PDF.

## Segregated portfolios

The statement prints no cost or price for "Creation of units - Segregated
Portfolio". These rows import as BUY with price 0 and amount 0 so the units
chain stays exact. If Wealthfolio rejects zero-priced buys at validation they
show as invalid and are left out of the import; the scheme's later
extinguishment SELLs still import.

## Permissions

- `accounts.getAll` / `accounts.create`: pick or create the INR securities
  account.
- `activities.checkImport` / `activities.import`: validation and the import
  itself. Validation is read-only; nothing lands until you confirm.
- `market-data.searchTicker`: the per-scheme ticker search.

The PDF is read entirely in-page (no `files` permission needed).
