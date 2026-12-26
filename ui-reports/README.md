# Reports

A Wealthfolio addon with a classic reports page: titled boxes for each category,
each listing its reports. It is read-only and never changes your data.

| Category | Reports |
| --- | --- |
| My favorites | Any report you star. Starts with bills per month and cash withdrawals per month |
| Income and expenses | Spending by category, spending by payee |
| Assets and liabilities | Net worth, credit card debt |
| Investment | Portfolio value by investment type, by investment account |
| Taxes | Tax-related transactions, capital gains |
| Comparison reports | Spending by category, spending by payee |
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
pnpm preview       # the addon in a browser, with invented data
pnpm dev:server    # live inside Wealthfolio's addon dev mode
pnpm bundle        # release ZIP in dist/
```

Do not add real account names, payees or amounts to the tests or the preview.

## License

MIT
