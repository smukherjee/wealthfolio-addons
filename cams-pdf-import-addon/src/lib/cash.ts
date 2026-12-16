import type { ActivityImport } from "@wealthfolio/addon-sdk";
import type { RowMeta } from "./cams";

/**
 * Optional cash balancing. A mutual-fund folio holds no cash: money arrives
 * from the bank for each purchase and leaves for the bank on each redemption
 * or payout. Without matching cash rows the securities account's cash goes
 * negative by the total invested. This pure function adds, per row:
 * - BUY (not internal)        → DEPOSIT of amount + fee       ("dep:" + id)
 * - SELL (not internal)       → WITHDRAWAL of amount − tax    ("wdl:" + id)
 * - DIVIDEND payout           → WITHDRAWAL of amount          ("wdl:" + id)
 * - standalone FEE / TAX      → DEPOSIT of amount             ("dep:" + id)
 * Switch / lateral-shift / merger legs are internal and skipped; a reinvested
 * dividend is already cash-neutral with its BUY. Zero-value cash rows (the
 * segregated-portfolio creations at price 0) are not emitted.
 */
export function applyCashBalancing(
  rows: ActivityImport[],
  meta: Record<string, RowMeta>,
): ActivityImport[] {
  const out: ActivityImport[] = [];
  for (const row of rows) {
    out.push(row);
    const id = row.sourceRecordId ?? "";
    const facts = meta[id];
    if (!facts) continue;
    const amount = Number(row.amount ?? 0);
    const fee = Number(row.fee ?? 0);
    const tax = Number(row.tax ?? 0);
    let cash: { type: "DEPOSIT" | "WITHDRAWAL"; value: number } | null = null;
    switch (row.activityType) {
      case "BUY":
        if (!facts.internal) cash = { type: "DEPOSIT", value: amount + fee };
        break;
      case "SELL":
        if (!facts.internal) cash = { type: "WITHDRAWAL", value: amount - tax };
        break;
      case "DIVIDEND":
        if (!facts.reinvest) cash = { type: "WITHDRAWAL", value: amount };
        break;
      case "FEE":
      case "TAX":
        cash = { type: "DEPOSIT", value: amount };
        break;
      default:
        break;
    }
    if (!cash || Number(cash.value.toFixed(2)) <= 0) continue;
    out.push({
      accountId: row.accountId,
      activityType: cash.type,
      date: row.date,
      symbol: "",
      amount: cash.value.toFixed(2),
      currency: row.currency,
      comment:
        cash.type === "DEPOSIT"
          ? `Bank → folio for ${row.activityType.toLowerCase()} (cash balancing)`
          : `Folio → bank for ${row.activityType.toLowerCase()} (cash balancing)`,
      sourceRecordId: `${cash.type === "DEPOSIT" ? "dep" : "wdl"}:${id}`,
      isValid: true,
      isDraft: false,
    });
  }
  return out;
}
