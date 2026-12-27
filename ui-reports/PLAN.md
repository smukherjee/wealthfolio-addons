# Plan: a reports page grouped by category

The goal is one **Reports** entry in the Wealthfolio sidebar. It opens a page of
cards, one per category, each listing its reports as links. Everything is read-only.

## 1. Page layout

```
┌─────────────────────┬─────────────────────┬─────────────────────┐
│ My favorites        │ Investment          │ Monthly reports     │
├─────────────────────┼─────────────────────┼─────────────────────┤
│ Income and expenses │ Taxes               │ Report settings     │
├─────────────────────┼─────────────────────┤ (year start,        │
│ Assets and          │ Comparison reports  │  long-term)         │
│ liabilities         │                     │                     │
└─────────────────────┴─────────────────────┴─────────────────────┘
```

- The look is the app's own: its page header, cards, tables, selects and buttons
  from `@wealthfolio/ui`, and its theme tokens and fonts. The addon's CSS only
  does layout.
- Light, dark and the chosen app font follow the app.
- On a narrow screen the cards stack in one column.

A report opens on the same route with a query string, for example
`/addons/ui-reports?report=net-worth`, so Back works and a report can be
bookmarked. Each has a title, a star, its filters, headline numbers, a chart where
one helps, a table, notes on what is left out, and **Export CSV**.

## 2. Reports and where the data comes from

All the reports below are built. The first two in each category came in the
first version; the rest in 0.0.5.

| Category | Report | SDK calls and method |
|---|---|---|
| My favorites | Bills per month, cash withdrawals per month | `spending.getReport`: 12 months of daily category totals, for the chosen categories |
| Income and expenses | Spending by category, by payee | `getReport`; `searchCashActivities` summed by payee |
| | Monthly income and expenses, income and spending over time | `getReport` once per month (12 months across, up to 36 down) |
| | Transactions by category, by payee | `searchCashActivities`, less the categories `getContext` excludes |
| | Account transactions | `activities.getAll`, with cash direction taken from the type |
| | Budget | `spending.getBudget`, as Wealthfolio works it out |
| Assets and liabilities | Net worth, credit card debt, account balances | latest valuations; alternative assets |
| | Net worth over time, balance history | `getHistoricalValuations` per account; `quotes.getHistory` for other assets |
| Investment | Portfolio value by type, by account | holdings and latest valuations |
| | Performance by account | `performance.calculateSummary`, Wealthfolio's own figures |
| | Performance by type | holdings: gain since bought, realized gain and income |
| | Price history, investment transactions, asset allocation | `quotes.getHistory`; `activities.getAll`; holding classifications |
| Taxes | Tax-related transactions, capital gains | activities and first-in, first-out lots |
| Comparison reports | Categories, payees, income and spending | two periods side by side |
| Monthly reports | Any of the last 12 months | against the month before |

Still possible: **custom favorites**, to save any report with its filters under a
name.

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
then add it to the catalogue.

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
6. Build the remaining reports. ✔ Checked with invented data; still to be compared
   with real data inside Wealthfolio.

## 6. Risks

- **Capital gains** depend on complete purchase history. Transfers between accounts
  are matched by security, quantity and date, since the SDK does not expose links.
  Accounts not set to first-in, first-out will differ from the app.
- **Spending reports** cover only accounts turned on for Spending.
- **Investment type** depends on securities being classified in Wealthfolio.
- **Category names** drive the bills, cash and tax matching. Bills and cash
  categories can be changed in the report.
