import {
  Button,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Icons,
  Input,
  Label,
  Popover,
  PopoverContent,
  PopoverTrigger,
  cn,
  type Icon,
} from "@wealthfolio/ui";
import type { Account } from "@wealthfolio/addon-sdk";
import { AnimatePresence, motion } from "motion/react";
import { useState, type FormEvent } from "react";
import { messageOf, useWizard } from "../state";

const TYPES: Array<{ type: string; label: string; icon: Icon }> = [
  { type: "CASH", label: "Cash", icon: Icons.Banknote },
  { type: "CREDIT_CARD", label: "Credit Card", icon: Icons.CreditCard },
  { type: "SECURITIES", label: "Securities", icon: Icons.Wallet },
  { type: "CRYPTOCURRENCY", label: "Cryptocurrency", icon: Icons.Bitcoin },
];
const OTHER = { type: "OTHER", label: "Other", icon: Icons.Wallet };
const kindOf = (account: Account) => TYPES.find(({ type }) => type === account.accountType) ?? OTHER;

const appear = {
  initial: { scale: 0.8, opacity: 0, rotate: -10 },
  animate: { scale: 1, opacity: 1, rotate: 0, transition: { type: "spring", stiffness: 260, damping: 20 } },
  exit: { scale: 0.8, opacity: 0, rotate: 10, transition: { duration: 0.2 } },
} as const;

/** The app's account card, with a way to add the bank account being imported. */
export function AccountSelector() {
  const { accounts, account, accountsError, chooseAccount } = useWizard();
  const [open, setOpen] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const SelectedIcon = account ? kindOf(account).icon : Icons.ChevronsUpDown;

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button
              variant="outline"
              role="combobox"
              aria-expanded={open}
              aria-label="Select account"
              className={cn(
                "group relative flex h-full w-full flex-col items-center justify-center rounded-lg border p-4 transition-colors",
                account
                  ? "border-border bg-background"
                  : "border-border bg-background/50 hover:bg-background/80 hover:border-muted-foreground/50 border-dashed",
              )}
            />
          }
        >
          <div className="flex flex-col items-center justify-center space-y-2">
            <AnimatePresence mode="wait">
              <motion.div
                key={account ? "account" : "select"}
                variants={appear}
                initial="initial"
                animate="animate"
                exit="exit"
                className={cn(
                  "flex h-10 w-10 items-center justify-center rounded-full shadow-sm",
                  account ? "bg-success-subtle" : "bg-muted",
                )}
              >
                <SelectedIcon className={cn("h-5 w-5", account ? "text-success" : "text-muted-foreground")} />
              </motion.div>
            </AnimatePresence>
            <div className="text-center">
              <p className="text-xs font-medium">{account?.name ?? "Click to select an account"}</p>
              <p className="text-muted-foreground text-xs">
                {account ? kindOf(account).label : "Required for import"}
              </p>
            </div>
          </div>
        </PopoverTrigger>
        <PopoverContent className="w-[var(--anchor-width)] p-0" align="start" sideOffset={8}>
          <Command className="w-full">
            <CommandInput placeholder="Search accounts..." />
            <CommandList>
              <CommandEmpty>{accountsError ? messageOf(accountsError) : "No accounts found."}</CommandEmpty>
              {[...TYPES, OTHER].map((kind) => {
                const group = accounts.filter((candidate) => kindOf(candidate) === kind);
                if (group.length === 0) return null;
                return (
                  <CommandGroup key={kind.type} heading={kind.label}>
                    {group.map((candidate) => (
                      <CommandItem
                        key={candidate.id}
                        value={candidate.id}
                        keywords={[candidate.name, candidate.currency]}
                        onSelect={() => {
                          chooseAccount(candidate.id);
                          setOpen(false);
                        }}
                        className="flex items-center py-1.5"
                      >
                        <kind.icon className="me-2 h-4 w-4" />
                        <span>
                          {candidate.name} ({candidate.currency})
                        </span>
                        <Icons.Check
                          className={cn("ms-auto h-4 w-4", candidate.id === account?.id ? "opacity-100" : "opacity-0")}
                        />
                      </CommandItem>
                    ))}
                  </CommandGroup>
                );
              })}
              <CommandSeparator />
              <CommandGroup>
                <CommandItem
                  value="new-account"
                  keywords={["new", "add", "create"]}
                  onSelect={() => {
                    setOpen(false);
                    setIsCreating(true);
                  }}
                >
                  <Icons.Plus className="me-2 h-4 w-4" />
                  New INR cash account
                </CommandItem>
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      <NewAccountDialog open={isCreating} onOpenChange={setIsCreating} />
    </>
  );
}

function NewAccountDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { createAccount } = useWizard();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    setError(null);
    try {
      await createAccount(name.trim());
      setName("");
      onOpenChange(false);
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={(event) => void submit(event)} className="space-y-4">
          <DialogHeader>
            <DialogTitle>New bank account</DialogTitle>
            <DialogDescription>Adds a cash account in INR that tracks transactions.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="new-account-name">Account name</Label>
            <Input
              id="new-account-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. HDFC Savings"
            />
            {error && (
              <p role="alert" className="text-destructive text-xs">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button type="submit" disabled={!name.trim() || isSaving}>
              {isSaving ? "Creating..." : "Create account"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
