# Changelog

All notable changes to the Narration Payees addon (formerly UPI Payees) are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.0.10]

### Added
- The core app's filter row: search, status, date, account, mode, amount and payee, with Clear all. Export CSV saves the filtered rows.

### Changed
- The mode buttons are now the Mode filter.

## [0.0.9]

### Changed
- The table is the data grid the Wealthfolio app uses, with pages of 25, 50, 100 or 200 rows and sorting across all of them.

## [0.0.8]

### Added
- IMPS, NEFT and RTGS narrations, a Mode column and a filter by mode.

### Changed
- Renamed to Narration Payees (id `narration-payees-addon`). Uninstall UPI Payees before installing it.
- CSV cells that start like a formula are kept as text.

## [0.0.7]

### Added
- `VPI-` narrations (Visa bill payments) have the payee "Credit Card".

## [0.0.6]

### Fixed
- The field after `P2M` is the payee in both `P2M/<UTR>/…` and `<UTR>/P2M/…`, including bank-like names and bare codes. 1mg is recognised.

## [0.0.5]

### Changed
- Payment mode codes (NB, CC, DC, CASH, UPI, EMI, NEFTRTGS, BNPL, QR, LR) are never a payee.

## [0.0.4]

### Added
- Wallet names and codes (Amazon Pay, Airtel Money, ItzCash, PayZapp, MobiKwik, PhonePe, Advantage Club). A wallet is the payee only when the narration names nobody else.

## [0.0.3]

### Changed
- Recognises the standard UPI handles (83 from PayU's list, plus `paytm` and `pty`), so a handle written without its `@` is trimmed to the payee.

## [0.0.2]

### Changed
- The payee is read by position in `UPI/<payee>`, `UPI-<payee>`, `UPI/P2M/<payee>` and `UPI/NPCI BHIM/<payee>` narrations. A handle with no readable name is now the payee.
- A phone number is a payee where it is the counterparty, not inside a VPA in reference-first narrations.
- The parser now follows the app's, including its capitalisation.

## [0.0.1]

### Added
- UPI Payees page: lists activities whose statement text is a UPI narration, with the counterparty payee and transaction reference parsed from it.
- CSV export of the table, through the save dialog (`files.openSaveDialog`).
- Pure parser in `src/lib/upi.ts` with unit tests (`pnpm test`).

### Permissions
- `activities.getAll` (read activities).
- `files.openSaveDialog` (export CSV).

### Compatibility
- SDK 3.14.1; requires Wealthfolio 3.14.0 or newer.
