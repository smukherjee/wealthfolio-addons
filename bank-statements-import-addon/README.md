# Bank Statements Import addon

Imports CSV and Excel statements from Indian banks into a Wealthfolio account. It
follows the same steps as the app's own import: **Upload → Mapping → Review
Transactions → Import**.

## Steps

1. **Upload.** Choose the account (or add an INR cash account) and the statement:
   `.csv`, `.txt`, `.tsv`, `.xls` or `.xlsx`. The bank's layout, the header row and
   the date format are detected; Parse Settings changes them.
2. **Mapping.** Check which column is which. Summaries show the mapped fields, how
   many UPI, IMPS, NEFT and RTGS rows name a payee, and whether the running balance
   adds up. For a bank that isn't built in, map the columns and save a template: the
   next file with those headers uses it by itself.
3. **Review Transactions.** Edit, skip or fix rows. A changed row has to be
   validated again before the import.
4. **Import.** Confirm, then see what was imported, skipped and left out.

## Built-in formats

HDFC, ICICI, Axis, Canara and SBI. They are found by the names in the header row, not
by column position, so extra or reordered columns still work.

## Payees

The narration goes in the description, unchanged. The payee it names goes in the
payee field, where rules and reports can use it. A narration that names nobody leaves
the payee empty.

## Dates

A column is read as DD/MM unless its dates only fit MM/DD; the wizard says so when it
picks MM/DD. ICICI exports use both. If every day in the file is 12 or lower the order
can't be told from the dates alone, so check the preview, or set the date format.

## Duplicates

A row is marked as a duplicate and left out when the account already has:

- the same row from an earlier import by this addon;
- a row from anywhere else (QIF, another importer, typed in) with the same date,
  amount and direction, and the same narration or bank reference;
- the same row with its day and month swapped;
- a row up to three days away with the same amount, direction and bank reference, as
  other imports may use the value date.

The same amount on the same day with other text only gets a warning. **Import anyway**
brings in a duplicate you want. A payment and its reversal can share a bank reference;
both are kept.

Importing a file again never changes or removes rows that are already in the account.
To correct rows, delete them first, then import.

## Not supported

- PDF statements.
- Workbooks with a password: save a copy without one.
- Sheets after the first, and tables after the first in a sheet.

## Permissions

- `accounts.getAll`, `accounts.create`: list accounts; add one when you ask for it.
- `activities.getAll`: find rows the account already has.
- `activities.checkImport`, `activities.import`: check the rows and import them.

## Development

```bash
pnpm install
pnpm test
pnpm preview   # the wizard in a browser, with invented data, on port 4320
pnpm bundle    # rebuilds the ZIP
```

`pnpm preview` uses the app's stylesheet from a built Wealthfolio checkout next to
this repository, or from `WEALTHFOLIO_DIST`. Never commit a real statement.

## License

AGPL-3.0. The wizard is adapted from the import screens of
[Wealthfolio](https://github.com/afadil/wealthfolio), which has that license.
