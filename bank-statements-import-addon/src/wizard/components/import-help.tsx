import { Button, Icons, Popover, PopoverContent, PopoverTrigger } from "@wealthfolio/ui";
import { BUILTIN_PROFILES } from "../../lib/profiles.ts";

const STEPS = [
  ["Upload", "Select the account, then the statement you downloaded from the bank. Its layout and date format are detected."],
  ["Mapping", "Check which column is which, and save the columns as a template for a bank that isn't built in."],
  ["Review Transactions", "Validate, edit or skip rows. Those the account already has are marked as duplicates and left out."],
  ["Import", "Confirm and import."],
];

export function ImportHelp() {
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="ghost" size="sm" />}>
        <Icons.HelpCircle className="me-2 h-4 w-4" />
        How to Import Files?
      </PopoverTrigger>
      <PopoverContent className="w-100 space-y-4 p-4" align="end">
        <div>
          <h4 className="text-lg font-semibold">Importing Bank Statements</h4>
          <p className="text-muted-foreground mt-2 text-sm">
            Import CSV or Excel statements from Indian banks. UPI, IMPS, NEFT and RTGS narrations are read for the payee.
          </p>
        </div>
        <div>
          <p className="text-sm font-semibold">Steps:</p>
          <ol className="mt-2 list-inside list-decimal space-y-1 text-sm">
            {STEPS.map(([title, text]) => (
              <li key={title}>
                <strong>{title}</strong> — {text}
              </li>
            ))}
          </ol>
        </div>
        <div>
          <p className="text-sm font-semibold">Built-in formats:</p>
          <p className="text-muted-foreground mt-1 text-xs">{BUILTIN_PROFILES.map((profile) => profile.label).join(", ")}</p>
        </div>
      </PopoverContent>
    </Popover>
  );
}
