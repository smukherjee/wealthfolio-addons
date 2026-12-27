import { Badge } from "@wealthfolio/ui";
import { directionOf } from "../../lib/duplicates.ts";
import { typeLabel } from "../../lib/drafts.ts";

/** The app's pale pill for an activity type. */
export function ActivityTypeBadge({ type }: { type: string }) {
  const variant =
    type === "INTEREST"
      ? "info-subtle"
      : type === "CREDIT"
        ? "secondary"
        : directionOf(type) === "in"
          ? "success-subtle"
          : "destructive-subtle";
  return (
    <Badge variant={variant} className="rounded-sm text-xs font-normal">
      {typeLabel(type)}
    </Badge>
  );
}
