// What a statement line says about the payment: who it was with, over which
// rail, and the bank's reference for it.
import { bankPayeeOf, paymentMode, type PaymentMode } from "./bank.ts";
import { parseUpiNarration } from "./upi.ts";

export interface Narration {
  mode?: PaymentMode;
  payee?: string;
  reference?: string;
}

/** Wealthfolio stores payee names up to this length. */
const MAX_PAYEE = 200;

/** Banks wrap long narrations mid-word, so the pieces join without a space. */
export const joinWrapped = (text: string): string => text.replace(/\s*[\r\n]+/g, "").trim();

export function readNarration(text: string): Narration {
  const narration = joinWrapped(text);
  const mode = paymentMode(narration);
  if (!mode) return {};
  const upi = parseUpiNarration(narration);
  const payee = mode === "UPI" ? upi.payee : bankPayeeOf(narration);
  return {
    mode,
    payee: payee?.slice(0, MAX_PAYEE) || undefined,
    reference: upi.reference || /(?<!\d)\d{12}(?!\d)/.exec(narration)?.[0],
  };
}
