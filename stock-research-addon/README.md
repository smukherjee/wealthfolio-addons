# Stock Research

A Wealthfolio addon for looking into what you hold. It works only from data
Wealthfolio already stores, fetches nothing from other sites and never changes
your data.

| Section | What it shows |
| --- | --- |
| Stock | Price chart with your trades, your position, P/E, market cap and dividend yield, price returns, calendar years, trend, risk and screens |
| Portfolio | Any mix of your investment accounts: growth of 10,000 against up to three indexes or holdings, returns, XIRR, top contributors, dividends and interest, returns and risk by period, calendar years, beta, alpha and rolling returns against the index, a scorecard of your accounts, capital gains by financial year, allocation, concentration, valuation, company size, largest holdings, screens across all holdings, correlation |
| Assets | Property, vehicles and other assets: worth now, paid, received, gain and XIRR, and for each one its details, totals by category and year, and transactions |

## Screens

These follow screens on Screener's Explore page that prices and stored figures
can answer: near 52-week high, Darvas, golden and bearish crossover, RSI
oversold and overbought, price and volume action, high dividend yield. The page
states each rule; thresholds can differ from Screener's.

Screens on company accounts or shareholding (Piotroski, Magic Formula, Coffee
Can, quarterly growth, debt reduction, free cash flow, FII buying) need data
Wealthfolio does not store.

## Assets

Payments and receipts come from the transactions tagged to a spending event whose
name contains the asset's name. A property you have sold stays listed if its event
has the same name as a top-level spending category. Spending must be on for the
accounts concerned. Security deposits and loans coming back are not counted as
received, and a transaction imported twice with one bank reference counts once.
The purchase price is added to what you paid when no payments are tagged, or when
they start over a year after the purchase date.

## Good to know

- Shares with daily open, high and low prices get candles. Mutual funds and
  hand-entered prices have only a close, so they get a line.
- Screener, TradingView and Zerodha open in your browser after a confirmation.
  They do not allow, or Wealthfolio's addon sandbox blocks, showing them inside the page.
- The Zerodha link opens its public page for the share, not the Kite chart. Kite's
  chart addresses need an internal number that Wealthfolio does not have.
- Links are built from the symbol and exchange, so a renamed or delisted share may
  lead to a missing page. Mutual funds have no links.
- Prices from a provider are usually adjusted for splits and bonuses. The table
  shows your trade prices as recorded, so an old one can differ from the chart.

- P/E, market cap and dividend yield are what the price provider last reported to
  Wealthfolio, which can be older than the price.
- Price returns leave out dividends. The portfolio's returns and risk are
  Wealthfolio's own figures.
- Portfolio covers investment accounts that are not archived, or the ones you choose. An
  addon cannot list the portfolios saved in Wealthfolio, so choose the same accounts.
- Shares transferred in from outside, such as an inheritance, count in XIRR at their
  recorded value on that day.
- XIRR is shown only where the recorded trades add up to what is held, and for a year
  or more. The page says how much of the portfolio that covers.
- Dividends appear only if recorded in Wealthfolio as a dividend of the security, in any
  account. Its own return figures leave out those paid into a bank account.
- Choosing an index makes Wealthfolio fetch its prices from its price provider, as its own
  Performance page does. For a rupee portfolio, NIFTY 50 is chosen to begin with. Index
  prices leave out dividends, and US indexes are in dollars.
- Beta, alpha and rolling returns compare whole months with the first index or holding in
  your comparison.
- Capital gains run April to March and use India's holding periods in force on the day of
  sale, oldest units first within each account. They are a guide, not a tax calculation:
  the 31 January 2018 price allowance, exemptions, set-off and the separate treatment of
  bonus shares are left out. Funds are told apart as equity or other by name.
- There is no fund overlap or Morningstar Style Box: Wealthfolio stores
  no fund contents or company accounts. Company research such as
  Tijori's in Zerodha Console is missing for the same reason.

## Development

```bash
pnpm install
pnpm test          # calculations
pnpm type-check
pnpm preview       # in a browser, with invented data; styled from ../../wealthfolio/dist if built
pnpm dev:server    # live inside Wealthfolio's addon dev mode
pnpm bundle        # release ZIP in dist/
```

Do not add real account names, quantities or amounts to the tests or the preview.

## License

MIT. Charts use TradingView Lightweight Charts™ (Apache 2.0), Copyright © 2025
TradingView, Inc. <https://www.tradingview.com/>. Keep the credit on the page.
