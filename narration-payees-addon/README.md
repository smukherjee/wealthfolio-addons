# Narration Payees

A Wealthfolio addon that reads UPI, IMPS, NEFT and RTGS narrations from your
activities and shows the payee and transaction reference each one names. Filter
by payment mode; the CSV has a Mode column. It is read-only: it does not
change any activity, payee or setting.

## What it reads

For IMPS, NEFT and RTGS, each bank layout is matched by its own shape
(`src/lib/bank.ts`). Charges, typed remarks and lines with only account numbers
have no payee. Names are often cut short by the bank.

### UPI

For each activity whose statement text (`description`, falling back to
`comment`) starts with a UPI marker (`UPI/`, `UPI-`, `BUPI/`, `VPI-`,
`TRANSFER-UPI/`), it shows:

| Column    | Source                                                                                                                                                 |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Payee     | The counterparty segment, e.g. `UPI/BOTTLE LAB/...` gives `BOTTLE LAB`. A brand inside a merchant VPA gives the brand, e.g. `zepto@ybl` gives `Zepto`. |
| Reference | The 12-digit UTR when present, else the last long segment of the narration.                                                                           |

It reads the payee by its position in the narration, and keeps a handle such as
`asha1234` when there is no readable name. Masked values, banks, payment services
and purpose words are never a payee. A phone number is one only where it is the
counterparty. A wallet such as PhonePe or Amazon Pay is one only when nobody else is
named.

## Permissions

- `activities.getAll`: read activities to find the narration rows.
- `files.openSaveDialog`: save the table to CSV when you click Export CSV.

## Development

See [DEVELOPMENT_GUIDELINES.md](DEVELOPMENT_GUIDELINES.md) for the rules this
addon follows.

```bash
pnpm install          # then approve esbuild's build script if pnpm asks
pnpm test             # parser unit tests (node --test)
pnpm type-check       # tsc --noEmit
pnpm build            # dist/addon.js
pnpm dev:server       # live reload inside Wealthfolio's addon dev mode
pnpm bundle           # release ZIP
```

To try it live, start Wealthfolio in addon dev mode from the Wealthfolio repo
(`VITE_ENABLE_ADDON_DEV_MODE=true pnpm tauri dev`), then run `pnpm dev:server`
here. Open **Narration Payees** in the sidebar.

## Parser tests

`src/lib/bank.test.ts` covers the IMPS, NEFT and RTGS layouts, and `src/lib/upi.test.ts` covers the slash and dash forms, merchant VPAs, the
rejection cases, and reference extraction. The test fixtures are invented
values; do not add real statements or account numbers to the repo.

## License

MIT
