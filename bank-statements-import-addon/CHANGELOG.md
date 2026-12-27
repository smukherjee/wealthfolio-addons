# Changelog

## [0.1.3]

### Fixed
- A transaction the account has under a date up to three days away is found as a duplicate when its bank reference, amount and direction agree. Other imports may have used the value date. Without a reference it only gets a warning.
- The balance check no longer reports a problem when a bank lists one day's rows out of order, as ICICI does with branch transfers. Missing rows are still reported.

## [0.1.2]

Asks for one new permission, `activities.getAll`, to find rows the account already has. Wealthfolio asks you to approve it when you update.

### Changed
- The import follows the same steps and layout as Wealthfolio's own: Upload, Mapping, Review Transactions, Import and a result page. Rows can be edited, filtered, skipped and changed in bulk before the import.
- The bank's narration goes in the description instead of the comment.
- Needs Wealthfolio 3.14 or later.
- Licensed under AGPL-3.0, as the wizard is adapted from Wealthfolio.

### Added
- The payee is read from UPI, IMPS, NEFT and RTGS narrations.
- Duplicates are found by content as well as by ID, so rows from a QIF or another importer, and rows imported with day and month swapped, are left out. "Import anyway" overrides it.
- HDFC statements are built in, and SBI's "Details" column is read as the narration.
- The date format, delimiter and rows to skip can be set by hand.

### Fixed
- Tab-separated text saved as `.xls` was read with US dates.
- Excel date cells came out a day early in India's time zone, or with day and month swapped next to MM/DD text.
- Rows with month names in the date were dropped.
- A reversal in a later statement was lost because it shares its payment's bank reference.
- A second table below the transactions, such as Canara's TDS table, was read as transactions.

## [0.1.1]

### Fixed
- Statements with MM/DD/YY dates are detected from the date column and read correctly. Ambiguous columns stay DD/MM, and the import shows a warning when MM/DD is inferred.
