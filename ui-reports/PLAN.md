# Plan: a reports page grouped by category

The goal is one **Reports** entry in the Wealthfolio sidebar. It opens a page of
titled boxes, one per category, each listing its reports as links, in the manner
of the classic desktop money managers. Everything is read-only.

## 1. Page layout

```
┌───────────┬─────────────────────┬─────────────────────┐
│ Date      │ My favorites        │ Income and expenses │
│           ├─────────────────────┼─────────────────────┤
│ Settings  │ Assets and          │ Investment          │
│ (year     │ liabilities         ├─────────────────────┤
│  start,   ├─────────────────────┤ Comparison reports  │
│  long-    │ Taxes               │                     │
│  term)    ├─────────────────────┤                     │
│           │ Monthly reports     │                     │
└───────────┴─────────────────────┴─────────────────────┘
```

- A blue title bar per box, small square bullets, dense link lists.
- Colours come from CSS variables, so the page also works in dark mode.
- On a narrow screen the boxes stack in one column.
- Reports not built yet are listed in grey, without a link.

A report opens on the same route with a query string, for example
`/addons/ui-reports?report=net-worth`, so Back works and a report can be
bookmarked. Each has a title, a star, its filters, headline numbers, a chart where
one helps, a table, notes on what is left out, and **Export CSV**.

## 2. Reports and where the data comes from

Built now: the first two in each category.

| Category | Report | SDK calls | Method |
|---|---|---|---|
| My favorites | Bills per month | `spending.getReport` | 12 months of daily category totals, summed by month for the chosen categories |
| | Cash withdrawals per month | same | Same report with another category choice |
| Income and expenses | Spending by category | `spending.getReport`, `getCategories` | Subcategories added up under their parent |
| | Spending by payee | `spending.searchCashActivities` | `visibleSpendingAmount` summed by payee, so refunds and excluded categories match Spending |
| Assets and liabilities | Net worth | `accounts.getAll`, `portfolio.getLatestValuations`, `alternative-assets.getAll` | Assets less liabilities; negative cash and card balances count as liabilities, as in the app |
| | Credit card debt | first two of the above | Card accounts with cash below zero |
| Investment | Portfolio value by investment type | `portfolio.getHoldings` | Holdings grouped by asset type; investment accounts only |
| | Portfolio value by investment account | `portfolio.getLatestValuations` | Market value, cash, cost and gain per account |
| Taxes | Tax-related transactions | `activities.getAll`, `searchCashActivities` | Dividends, interest and tax, by activity type or category name |
| | Capital gains | `activities.getAll`, `performance.calculateSummary` | First-in, first-out lots per account; the app's own figure is shown as a check |
| Comparison reports | Spending by category comparison | `spending.getReport` twice | Same periods side by side, with the change |
| | Spending by payee comparison | `searchCashActivities` twice | Same |
| Monthly reports | Current month (in progress) | `getReport`, `searchCashActivities` | Income, spending, saving, categories and payees against the month before |
| | Previous month | same | One component takes any month, so all twelve links work |

Later, in this order of value for effort:

1. **Income and expenses:** monthly income and expenses, transactions by category,
   transactions by payee, account transactions, income and spending over time.
   Same data as above. Budgets use `spending.getBudget`.
2. **Assets and liabilities:** net worth over time, account balances, balance
   history. Uses `portfolio.getHistoricalValuations`. Its history does not include
   alternative assets, so they need `quotes.getHistory`.
3. **Investment:** performance by account and by type (`performance`), price
   history (`quotes.getHistory`), investment transactions, asset allocation.
4. **Comparison:** income and spending comparison.
5. **Custom favorites:** save any report with its filters under a name.

Not planned, because the SDK has no data for them: frequent flyer miles, scheduled
and upcoming bills, bond summary and performance, tax software export.

## 3. Code structure

```
src/addon.tsx            registers the route
src/lib/                 pure calculations, no React or SDK calls, unit-tested
src/reports/catalog.ts   categories, titles, filters: add a report here
src/reports/loaders.ts   one loader per report: fetch, then call src/lib
src/pages/               the home page and the one page that draws any report
preview/                 runs the addon in a browser with invented data
```

Every loader returns the same `ReportData` shape (columns, sections, totals, chart,
notes). One page draws them all, and CSV export works for each without extra code.

**To add a report:** write the calculation in `src/lib` with a test, add a loader,
then move its title from `planned` to `reports` in the catalogue.

## 4. Decisions

- **Year start:** April when the base currency is INR, otherwise January. It can be
  changed on the page.
- **Dates** use the time zone in Wealthfolio's settings, as Spending does.
- **Missing exchange rates:** the row is left out of totals and a note says so. It
  is never counted at 1:1.
- **Unknown cost:** a sale with no matching purchase is listed, but left out of the
  gain total.
- **Long-term threshold:** 12, 24 or 36 months, chosen by the user. The report does
  not apply tax rules or rates.

## 5. Steps

1. Scaffold with the official generator; manifest with least permissions. ✔
2. Home page, favorites and settings in addon storage. ✔
3. Calculations with tests. ✔
4. The first two reports in each category. ✔
5. Check inside Wealthfolio against real data: compare net worth, a month's
   spending and realized gains with the app's own pages. ✔ All totals matched. CSV
   saving and a credit card account are still to be tried there.
6. Fix what that finds, then build the later reports in the order above.

## 6. Risks

- **Capital gains** depend on complete purchase history. Transfers between accounts
  are matched by security, quantity and date, since the SDK does not expose links.
  Accounts not set to first-in, first-out will differ from the app.
- **Spending reports** cover only accounts turned on for Spending.
- **Investment type** depends on securities being classified in Wealthfolio.
- **Category names** drive the bills, cash and tax matching. Bills and cash
  categories can be changed in the report.
