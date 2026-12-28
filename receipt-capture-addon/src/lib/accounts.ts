// Which account a receipt belongs to: what you chose last time, then the
// account's own number and name.
import type { Receipt } from "./parse.ts";

export interface AccountLike {
  id: string;
  name: string;
  accountType: string;
  accountNumber?: string;
  isActive: boolean;
  isArchived: boolean;
}

/** Remembered choices, from a receipt's key to an account ID. */
export type Remembered = Record<string, string>;

export const usable = <T extends AccountLike>(accounts: T[]): T[] =>
  accounts.filter((a) => a.isActive && !a.isArchived && (a.accountType === "CASH" || a.accountType === "CREDIT_CARD"));

/** What identifies the paying account on this receipt, most exact first. */
export function keysOf(receipt: Receipt): string[] {
  const keys: string[] = [];
  if (receipt.last4) keys.push(`last4:${receipt.last4}`);
  if (receipt.bank) keys.push(`bank:${receipt.bank}:${receipt.card ? "card" : "account"}`);
  return keys;
}

export interface Match {
  accountId: string;
  why: string;
}

export function matchAccount(receipt: Receipt, accounts: AccountLike[], remembered: Remembered): Match | undefined {
  const open = usable(accounts);
  const only = (list: AccountLike[], why: string): Match | undefined =>
    list.length === 1 ? { accountId: list[0].id, why } : undefined;

  const { last4, bank } = receipt;
  if (last4) {
    const id = remembered[`last4:${last4}`];
    if (open.some((a) => a.id === id)) return { accountId: id, why: `Your choice last time for ••${last4}` };
    const numbered = only(
      open.filter((a) => a.accountNumber?.replace(/\s/g, "").endsWith(last4) || new RegExp(`(?<!\\d)${last4}(?!\\d)`).test(a.name)),
      `Its number ends ${last4}`,
    );
    if (numbered) return numbered;
  }
  if (!bank) return undefined;
  const id = remembered[`bank:${bank}:${receipt.card ? "card" : "account"}`];
  // A different card or account number from the same bank is not the one chosen before.
  if (!last4 && open.some((a) => a.id === id)) return { accountId: id, why: `Your choice last time for ${bank}` };
  const named = open.filter((a) => a.name.toLowerCase().includes(bank.toLowerCase()));
  const kind = receipt.card ? "CREDIT_CARD" : "CASH";
  return only(named.filter((a) => a.accountType === kind), `The only ${bank} ${receipt.card ? "card" : "bank account"}`);
}

export function activityType(direction: "in" | "out", accountType: string | undefined): string {
  if (direction === "out") return "WITHDRAWAL";
  return accountType === "CREDIT_CARD" ? "CREDIT" : "DEPOSIT";
}
