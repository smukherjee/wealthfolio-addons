import {
  Badge,
  Button,
  DateRangePanel,
  FacetedFilter,
  FacetedSearchInput,
  Icons,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Separator,
} from "@wealthfolio/ui";
import { useState } from "react";
import { isFiltered, NO_FILTERS } from "../lib/filters";
import type { Filters } from "../lib/filters";

const MODES = ["UPI", "IMPS", "NEFT", "RTGS"];
const NO_PAYEE = "no_payee";

const toDay = (date: Date | undefined) =>
  date
    ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
    : undefined;
const fromDay = (day: string | undefined) => (day ? new Date(`${day}T00:00:00`) : undefined);

const daysAgo = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date;
};

/** The core screens' date presets, each worked out when picked. */
const PRESETS: { label: string; range: () => [Date?, Date?] }[] = [
  { label: "All time", range: () => [] },
  { label: "Last 7 days", range: () => [daysAgo(7), new Date()] },
  {
    label: "This month",
    range: () => [new Date(new Date().getFullYear(), new Date().getMonth(), 1), new Date()],
  },
  {
    label: "Last month",
    range: () => [
      new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1),
      new Date(new Date().getFullYear(), new Date().getMonth(), 0),
    ],
  },
  { label: "Last 3 months", range: () => [daysAgo(90), new Date()] },
  { label: "Year to date", range: () => [new Date(new Date().getFullYear(), 0, 1), new Date()] },
];

/** A filter button with the core app's look, and whatever its popover holds. */
function FilterPopover({
  title,
  summary,
  className,
  children,
}: {
  title: string;
  summary?: string;
  className: string;
  children: (close: () => void) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            size="sm"
            className={`h-8 gap-1.5 rounded-md border-[1.5px] border-none px-3 py-1 text-sm font-medium ${
              summary ? "bg-muted/40" : "shadow-inner-xs bg-muted/90"
            }`}
          />
        }
      >
        <Icons.PlusCircle className="me-2 h-4 w-4" />
        {title}
        {summary && (
          <>
            <Separator orientation="vertical" className="mx-2 h-4" />
            <Badge variant="secondary" className="text-foreground rounded-sm px-1 font-normal">
              {summary}
            </Badge>
          </>
        )}
      </PopoverTrigger>
      <PopoverContent className={className} align="start">
        {children(() => setOpen(false))}
      </PopoverContent>
    </Popover>
  );
}

function DateForm({
  from,
  to,
  onApply,
}: {
  from?: string;
  to?: string;
  onApply: (from?: string, to?: string) => void;
}) {
  const [draft, setDraft] = useState({
    range: { from: fromDay(from), to: fromDay(to) },
    canApply: false,
  });
  const apply = () => onApply(toDay(draft.range?.from), toDay(draft.range?.to));
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1">
        {PRESETS.map((preset) => (
          <Button
            key={preset.label}
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => {
              const [start, end] = preset.range();
              onApply(toDay(start), toDay(end));
            }}
          >
            {preset.label}
          </Button>
        ))}
      </div>
      <Separator />
      <DateRangePanel
        defaultValue={{ from: fromDay(from), to: fromDay(to) }}
        onChange={(next) =>
          setDraft({
            range: { from: next.range?.from, to: next.range?.to },
            canApply: next.canApply,
          })
        }
        onSubmit={apply}
        allowOpenEnded
      />
      <div className="flex justify-end">
        <Button size="sm" onClick={apply} disabled={!draft.canApply}>
          Apply
        </Button>
      </div>
    </div>
  );
}

function AmountForm({
  min,
  max,
  onApply,
}: {
  min?: number;
  max?: number;
  onApply: (min?: number, max?: number) => void;
}) {
  const [minText, setMinText] = useState(min === undefined ? "" : String(min));
  const [maxText, setMaxText] = useState(max === undefined ? "" : String(max));
  const read = (text: string) => (text.trim() === "" ? undefined : Number(text));
  const apply = () => onApply(read(minText), read(maxText));
  const field = (label: string, value: string, onChange: (next: string) => void) => (
    <label className="text-muted-foreground space-y-1 text-xs">
      {label}
      <Input
        type="number"
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && apply()}
        className="h-8"
      />
    </label>
  );
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        {field("Min", minText, setMinText)}
        {field("Max", maxText, setMaxText)}
      </div>
      <div className="flex items-center justify-between gap-2 pt-1">
        <Button
          variant="ghost"
          size="sm"
          className="text-destructive"
          onClick={() => onApply()}
          disabled={min === undefined && max === undefined}
        >
          Clear
        </Button>
        <Button size="sm" onClick={apply}>
          Apply
        </Button>
      </div>
    </div>
  );
}

interface FilterBarProps {
  filters: Filters;
  onChange: (next: Filters) => void;
  accounts: string[];
  payees: string[];
  visibleCount: number;
  totalCount: number;
}

/** The filter row of the core app's transaction screens. */
export function FilterBar({
  filters,
  onChange,
  accounts,
  payees,
  visibleCount,
  totalCount,
}: FilterBarProps) {
  const set = (patch: Partial<Filters>) => onChange({ ...filters, ...patch });
  const options = (values: string[]) => values.map((value) => ({ value, label: value }));
  const { from, to, min, max } = filters;

  const dateSummary =
    from && to ? `${from} – ${to}` : from ? `From ${from}` : to ? `Until ${to}` : undefined;
  const amountSummary =
    min !== undefined && max !== undefined
      ? `${min} – ${max}`
      : min !== undefined
        ? `≥ ${min}`
        : max !== undefined
          ? `≤ ${max}`
          : undefined;

  return (
    <div className="flex flex-wrap items-center gap-2 pb-1">
      <FacetedSearchInput
        value={filters.search}
        placeholder="Search..."
        onChange={(search) => set({ search })}
        className="w-40 lg:w-60"
      />
      <FacetedFilter
        title="Status"
        options={[{ value: NO_PAYEE, label: "No payee" }]}
        selectedValues={new Set(filters.noPayee ? [NO_PAYEE] : [])}
        onFilterChange={(values) => set({ noPayee: values.has(NO_PAYEE) })}
      />
      <FilterPopover title="Date" summary={dateSummary} className="w-72 p-3">
        {(close) => (
          <DateForm
            from={from}
            to={to}
            onApply={(nextFrom, nextTo) => {
              set({ from: nextFrom, to: nextTo });
              close();
            }}
          />
        )}
      </FilterPopover>
      <FacetedFilter
        title="Account"
        options={options(accounts)}
        selectedValues={filters.accounts}
        onFilterChange={(next) => set({ accounts: next })}
      />
      <FacetedFilter
        title="Mode"
        options={options(MODES)}
        selectedValues={filters.modes}
        onFilterChange={(next) => set({ modes: next })}
      />
      <FilterPopover title="Amount" summary={amountSummary} className="w-64 p-3">
        {(close) => (
          <AmountForm
            min={min}
            max={max}
            onApply={(nextMin, nextMax) => {
              set({ min: nextMin, max: nextMax });
              close();
            }}
          />
        )}
      </FilterPopover>
      <FacetedFilter
        title="Payee"
        options={options(payees)}
        selectedValues={filters.payees}
        onFilterChange={(next) => set({ payees: next })}
      />
      {isFiltered(filters) && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onChange(NO_FILTERS)}
          className="text-muted-foreground hover:text-foreground h-8 shrink-0 px-2 text-xs"
        >
          Clear all
        </Button>
      )}
      <span className="text-muted-foreground ms-auto text-xs whitespace-nowrap tabular-nums">
        {visibleCount} of {totalCount}
      </span>
    </div>
  );
}
