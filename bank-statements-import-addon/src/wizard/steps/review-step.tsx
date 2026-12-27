import { Badge, Button, FacetedFilter, ProgressIndicator } from "@wealthfolio/ui";
import { useEffect, useMemo, useState } from "react";
import { typeLabel } from "../../lib/drafts.ts";
import { ImportAlert } from "../components/import-alert";
import { ImportReviewGrid } from "../components/import-review-grid";
import { ImportToolbar } from "../components/import-toolbar";
import { useWizard } from "../state";

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

function Summary() {
  const { counts, checkError, isStale, revalidate, setStatusFilter } = useWizard();
  if (checkError) {
    return (
      <ImportAlert variant="destructive" title="Validation failed" description={checkError} className="mb-0">
        <Button variant="outline" size="sm" className="mt-2" onClick={() => void revalidate()}>
          Revalidate
        </Button>
      </ImportAlert>
    );
  }
  if (isStale) {
    return (
      <ImportAlert
        variant="warning"
        title="Review validation is out of date"
        description="You changed one or more transactions after the last validation. Revalidate before continuing to import."
        className="mb-0"
      >
        <Button variant="outline" size="sm" className="mt-2" onClick={() => void revalidate()}>
          Revalidate
        </Button>
      </ImportAlert>
    );
  }
  const badge = (status: string, count: number, word: string, className: string) =>
    count > 0 && (
      <Badge
        variant="outline"
        className={`${className} cursor-pointer`}
        render={<button type="button" />}
        onClick={() => setStatusFilter(new Set([status]))}
      >
        {plural(count, word)}
      </Badge>
    );
  const warned = "border-warning/50 text-warning-subtle-foreground hover:bg-warning-subtle";
  if (counts.error + counts.warning + counts.duplicate > 0) {
    const dropped = counts.duplicate - counts.forced;
    return (
      <ImportAlert
        variant={counts.error > 0 ? "destructive" : "warning"}
        title={
          counts.error > 0
            ? `${plural(counts.error, "row")} ${counts.error === 1 ? "needs" : "need"} fixing`
            : `${plural(counts.warning + counts.duplicate, "row")} to review`
        }
        description={
          counts.error > 0
            ? `${counts.toImport} of ${counts.all} rows are ready to import. Fix errors below, or skip them to continue.`
            : `${counts.toImport} of ${counts.all} transactions will be imported.${
                dropped > 0 ? ` ${plural(dropped, "duplicate")} will be left out.` : ""
              }`
        }
        className="mb-0"
      >
        <div className="mt-2 flex flex-wrap gap-2">
          {badge("error", counts.error, "error", "border-destructive/50 text-destructive hover:bg-destructive-subtle")}
          {badge("warning", counts.warning, "warning", warned)}
          {badge("duplicate", counts.duplicate, "duplicate", warned)}
        </div>
      </ImportAlert>
    );
  }
  return counts.skipped > 0 ? (
    <ImportAlert
      variant="success"
      title={`${counts.toImport} of ${counts.all} transactions will be imported`}
      description={`${plural(counts.skipped, "transaction")} ${counts.skipped === 1 ? "is" : "are"} excluded. Your data is ready for import.`}
      className="mb-0"
    />
  ) : (
    <ImportAlert
      variant="success"
      title={`All ${counts.all} transactions are valid`}
      description="Your data is ready for import. You can still review and make adjustments if needed."
      className="mb-0"
    />
  );
}

export function ReviewStep() {
  const { drafts, counts, accounts, isChecking, statusFilter, setStatusFilter } = useWizard();
  const [typeFilter, setTypeFilter] = useState<Set<string>>(new Set());
  const [accountFilter, setAccountFilter] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<number[]>([]);

  const shown = useMemo(
    () =>
      drafts.filter(
        (draft) =>
          (typeFilter.size === 0 || typeFilter.has(draft.activityType)) &&
          (accountFilter.size === 0 || accountFilter.has(draft.accountId)) &&
          (statusFilter.size === 0 || statusFilter.has(draft.status)),
      ),
    [drafts, typeFilter, accountFilter, statusFilter],
  );
  // Hidden rows leave the selection, so an action only touches rows in view.
  useEffect(() => setSelected([]), [typeFilter, accountFilter, statusFilter]);
  // Fixing the last error would otherwise leave an empty table under the filter.
  const filterIsEmpty = statusFilter.size > 0 && !drafts.some((draft) => statusFilter.has(draft.status));
  useEffect(() => {
    if (filterIsEmpty) setStatusFilter(new Set());
  }, [filterIsEmpty, setStatusFilter]);

  if (isChecking) {
    return (
      <div className="flex flex-col items-center justify-center py-12">
        <ProgressIndicator message="Validating transactions..." className="border-none shadow-none" />
      </div>
    );
  }

  const optionsOf = (values: string[], label: (value: string) => string) =>
    [...new Set(values)]
      .map((value) => ({ label: label(value), value, count: values.filter((v) => v === value).length }))
      .sort((a, b) => a.label.localeCompare(b.label));
  const statuses = [
    { label: "Errors", value: "error", count: counts.error },
    { label: "Warnings", value: "warning", count: counts.warning },
    { label: "Duplicates", value: "duplicate", count: counts.duplicate },
    { label: "Skipped", value: "skipped", count: counts.skipped },
    { label: "Valid", value: "valid", count: counts.valid },
  ].filter((option) => option.count > 0);
  const hasFilters = typeFilter.size + accountFilter.size + statusFilter.size > 0;

  return (
    <div className="flex flex-col gap-4">
      <Summary />
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground me-1 text-sm">{plural(counts.all, "transaction")}</span>
          <FacetedFilter
            title="Type"
            options={optionsOf(drafts.map((draft) => draft.activityType), typeLabel)}
            selectedValues={typeFilter}
            onFilterChange={setTypeFilter}
          />
          <FacetedFilter
            title="Account"
            options={optionsOf(drafts.map((draft) => draft.accountId), (id) => accounts.find((a) => a.id === id)?.name ?? id)}
            selectedValues={accountFilter}
            onFilterChange={setAccountFilter}
          />
          <FacetedFilter title="Status" options={statuses} selectedValues={statusFilter} onFilterChange={setStatusFilter} />
          {hasFilters && (
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground h-7 text-xs"
              onClick={() => {
                setTypeFilter(new Set());
                setAccountFilter(new Set());
                setStatusFilter(new Set());
              }}
            >
              Clear filters
            </Button>
          )}
        </div>
        <ImportToolbar
          selected={selected}
          canForce={statusFilter.size === 1 && statusFilter.has("duplicate")}
          onClear={() => setSelected([])}
        />
        <ImportReviewGrid drafts={shown} selected={selected} onSelectionChange={setSelected} />
      </div>
    </div>
  );
}
