import { useAmountFormatting, useBalancePrivacy, useDateFormatting, useNumberFormatting } from "@wealthfolio/ui";
import { useCallback } from "react";
import type { Cell, CellKind } from "../lib/model";
import type { Preferences } from "./preferences";

export const yearStartMonth = (p: Preferences, base: string) => p.yearStartMonth ?? (base === "INR" ? 4 : 1);

export function useMonthLabel(style: "short" | "long") {
  const { formatCalendarDate } = useDateFormatting();
  return useCallback(
    (month: string) => formatCalendarDate(`${month}-01`, { month: style, year: "numeric" }),
    [formatCalendarDate, style],
  );
}

/** Formats one value as Wealthfolio does, and hides amounts when balances are hidden. */
export function useCellFormat(currency: string) {
  const { formatAmount, currencyLocale } = useAmountFormatting();
  const { formatPercent, formatDecimal } = useNumberFormatting();
  const { formatCalendarDate } = useDateFormatting();
  const { isBalanceHidden } = useBalancePrivacy();
  const hidden = "••••";

  const format = (value: Cell | undefined, kind: CellKind): string => {
    if (value === null || value === undefined) return "";
    if (typeof value === "string") {
      return kind === "date" && /^\d{4}-\d{2}-\d{2}$/.test(value)
        ? formatCalendarDate(value, { dateStyle: "medium" })
        : value;
    }
    switch (kind) {
      case "money":
      case "gain":
        return isBalanceHidden ? hidden : formatAmount(value, currency);
      case "percent":
        return formatPercent(value);
      case "number":
        return isBalanceHidden && !Number.isInteger(value)
          ? hidden
          : formatDecimal(value, { maximumFractionDigits: 4 });
      default:
        return String(value);
    }
  };
  // Wealthfolio's own compact format rounds 1,76,905 to "₹2L", which is too coarse for a chart label.
  const compactFormat = new Intl.NumberFormat(currencyLocale(currency), {
    style: "currency",
    currency,
    notation: "compact",
    maximumSignificantDigits: 3,
  });
  const compact = (value: number) => (isBalanceHidden ? hidden : compactFormat.format(value));
  return { format, compact };
}
