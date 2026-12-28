# Changelog

## [0.0.9]

### Changed
- Reports show their rows in the app's data grid, with search, column, date and
  amount filters, sorting and pages. Saved views keep these, and Export CSV writes
  the filtered rows.

## [0.0.8]

### Added
- Saved views: name a report with its period and choices, reopen it from My
  reports on the home page, replace it by saving under the same name, or delete it.

## [0.0.7]

### Added
- A Data health link on the home page that opens Wealthfolio's Health page.

## [0.0.6]

### Added
- Spending, transaction, account and security rows open the matching page in
  Wealthfolio, with its filters set.
- A report keeps its filters when you come back to it.

## [0.0.5]

### Added
- Income and expenses: monthly income and expenses, income and spending over
  time, transactions by category and by payee, account transactions, budget.
- Assets and liabilities: net worth over time, account balances, account balance
  history.
- Investment: performance by account and by type, price history, investment
  transactions, asset allocation.
- Comparison: income and spending.
- New permissions: past account values, past prices, the budget and which
  categories Spending excludes.

## [0.0.4]

### Changed
- The pages use the app's look: its fonts, theme colours and `@wealthfolio/ui`
  page header, cards, selects, buttons and tables. The blue title bars, square
  bullets, corner pictures and the addon's own colours are gone.
- Report settings are a card beside the report lists instead of a left rail.

## [0.0.3]

### Fixed
- Chart labels keep three digits, so 1,76,905 reads ₹1.77L and no longer ₹2L.
- Dates in tables stay on one line.

## [0.0.2]

### Changed
- Renamed the addon and its ID from `money-reports-addon` to `ui-reports`.

## [0.0.1]

### Added
- Reports page with seven categories, favorites, and settings for the start of the
  financial year and the long-term holding period.
- The first two reports in each category, with filters, charts and CSV export.
- Browser preview with invented data.
