# Reports

A Wealthfolio addon with a reports page: a card for each category, listing its
reports, in the app's own look. Rows in a report open the matching
activities, account or security.
Save view keeps a report and its choices under your own name. It is read-only and never changes your data.

| Category | Reports |
| --- | --- |
| My favorites | Any report you star. Starts with bills per month and cash withdrawals per month |
| Income and expenses | Spending by category and by payee, monthly income and expenses, income and spending over time, transactions by category and by payee, account transactions, budget |
| Assets and liabilities | Net worth, net worth over time, credit card debt, account balances, account balance history |
| Investment | Portfolio value by type and by account, performance by account and by type, price history, investment transactions, asset allocation |
| Taxes | Tax-related transactions, capital gains |
| Comparison reports | Spending by category, spending by payee, income and spending |
| Monthly reports | Each of the last 12 months against the month before |

Reports listed in grey are planned. [PLAN.md](PLAN.md) has the design, the data
behind each report and what comes next.

## Good to know

- Spending reports cover the accounts turned on for Spending in Wealthfolio.
- Capital gains match sales first in, first out, and list sales without a known
  purchase separately. It is not a tax calculation.
- An amount without an exchange rate is left out of totals, and the report says so.

## Development

```bash
pnpm install
pnpm test          # calculations
pnpm type-check
pnpm preview       # in a browser, with invented data; styled from ../../wealthfolio/dist if built
pnpm dev:server    # live inside Wealthfolio's addon dev mode
pnpm bundle        # release ZIP in dist/
```

Do not add real account names, payees or amounts to the tests or the preview.

## License

MIT
