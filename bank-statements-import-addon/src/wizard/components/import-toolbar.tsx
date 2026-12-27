import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Icons,
} from "@wealthfolio/ui";
import type { ReactNode } from "react";
import { CASH_TYPES, typeLabel } from "../../lib/drafts.ts";
import { useWizard } from "../state";

const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "SGD"];

function SetMenu({ icon, label, title, children }: { icon: ReactNode; label: string; title: string; children: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" size="sm" title={title} className="h-8" />}>
        {icon}
        {label}
        <Icons.ChevronDown className="ms-1 h-3 w-3" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-72 w-56 overflow-y-auto">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Actions on the selected rows. "Import anyway" shows only for duplicates, as in the app. */
export function ImportToolbar({ selected, canForce, onClear }: { selected: number[]; canForce: boolean; onClear: () => void }) {
  const { accounts, skipRows, unskipRows, forceRows, editRows } = useWizard();
  if (selected.length === 0) return null;
  const thenClear = (action: (rows: number[]) => void) => () => {
    action(selected);
    onClear();
  };

  return (
    <div
      className="bg-muted/50 flex items-center gap-2 overflow-x-auto rounded-md border px-3 py-2"
      // The grid clears its selection on a press outside it.
      onMouseDown={(event) => event.stopPropagation()}
    >
      <div className="text-muted-foreground flex shrink-0 items-center gap-2 text-sm">
        <Icons.CheckSquare className="h-4 w-4" />
        <span className="font-medium">
          {selected.length} {selected.length === 1 ? "row" : "rows"} selected
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <Button variant="outline" size="sm" onClick={thenClear(skipRows)} title="Skip selected rows" className="h-8">
          <Icons.MinusCircle className="me-1.5 h-3.5 w-3.5" />
          Skip
        </Button>
        <Button variant="outline" size="sm" onClick={thenClear(unskipRows)} title="Unskip selected rows" className="h-8">
          <Icons.PlusCircle className="me-1.5 h-3.5 w-3.5" />
          Unskip
        </Button>
        {canForce && (
          <Button
            variant="outline"
            size="sm"
            onClick={thenClear(forceRows)}
            title="Import selected rows even if they match existing activities"
            className="border-warning/50 text-warning-subtle-foreground hover:bg-warning-subtle h-8"
          >
            <Icons.ShieldAlert className="me-1.5 h-3.5 w-3.5" />
            Import anyway
          </Button>
        )}
        <div className="bg-border mx-1 h-5 w-px" />
        <SetMenu icon={<Icons.Tag className="me-1.5 h-3.5 w-3.5" />} label="Type" title="Set type for selected rows">
          {CASH_TYPES.map((activityType) => (
            <DropdownMenuItem key={activityType} onClick={() => editRows(selected, { activityType })}>
              {typeLabel(activityType)}
            </DropdownMenuItem>
          ))}
        </SetMenu>
        <SetMenu icon={<Icons.DollarSign className="me-1.5 h-3.5 w-3.5" />} label="Currency" title="Set currency for selected rows">
          {CURRENCIES.map((currency) => (
            <DropdownMenuItem key={currency} onClick={() => editRows(selected, { currency })}>
              <span className="font-mono">{currency}</span>
            </DropdownMenuItem>
          ))}
        </SetMenu>
        <SetMenu icon={<Icons.Briefcase className="me-1.5 h-3.5 w-3.5" />} label="Account" title="Set account for selected rows">
          {accounts.map((account) => (
            <DropdownMenuItem key={account.id} onClick={() => editRows(selected, { accountId: account.id })}>
              <span className="truncate">{account.name}</span>
              <span className="text-muted-foreground ms-auto text-xs">{account.currency}</span>
            </DropdownMenuItem>
          ))}
        </SetMenu>
        <div className="bg-border mx-1 h-5 w-px" />
        <Button variant="ghost" size="sm" onClick={onClear} aria-label="Clear selection" title="Clear selection" className="h-8 px-2">
          <Icons.X className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
