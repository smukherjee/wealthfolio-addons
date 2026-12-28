// Saved views: a report with the reader's choices, under their own name.
import type { GridState } from "./grid.ts";
import type { ComparisonId, DateRange, PeriodId } from "./periods.ts";

export interface ViewFilters {
  period?: PeriodId;
  /** Only with the custom period. */
  custom?: DateRange;
  comparison?: ComparisonId;
  /** Only when not the current month, so a budget view moves on with time. */
  budgetMonth?: string;
  /** The account, security or split a report asks for. */
  picked?: string;
  categories?: string[];
  /** Column filters, sort and rows per page. */
  grid?: GridState;
}

export interface SavedView {
  id: string;
  name: string;
  report: string;
  /** For the monthly report, the month it is about. */
  month?: string;
  filters: ViewFilters;
}

export const NAME_LENGTH = 60;

/** Adds a view; one with the same name is replaced and keeps its id and place. */
export function saveView(views: SavedView[], view: SavedView): SavedView[] {
  const same = (v: SavedView) => v.name.toLowerCase() === view.name.toLowerCase();
  return views.some(same) ? views.map((v) => (same(v) ? { ...view, id: v.id } : v)) : [...views, view];
}

export const removeView = (views: SavedView[], id: string) => views.filter((v) => v.id !== id);
