import { Checkbox, DataGrid, Tooltip, TooltipContent, TooltipProvider, TooltipTrigger, cn, useDataGrid } from "@wealthfolio/ui";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { CASH_TYPES, CREDIT_CARD_TYPES, typeLabel, type Draft, type DraftStatus, type Messages } from "../../lib/drafts.ts";
import { useWizard } from "../state";
import { ActivityTypeBadge } from "./activity-type-badge";

type Columns = Parameters<typeof useDataGrid<Draft>>[0]["columns"];

const DOT: Record<DraftStatus, string> = {
  valid: "",
  error: "bg-destructive",
  warning: "bg-warning",
  duplicate: "bg-info",
  skipped: "bg-muted-foreground",
};
const EDITABLE = ["activityDate", "accountId", "activityType", "amount", "currency", "payee", "description", "comment"] as const;

const linesOf = (messages: Messages): string => Object.values(messages).flat().join("\n");

function statusTitle(draft: Draft): string {
  if (draft.status === "duplicate" && draft.forceImport) return "Will be imported – overrides duplicate detection";
  if (draft.status === "duplicate") return draft.duplicateMessage ?? "Duplicate";
  if (draft.status === "skipped") return "Skipped";
  return linesOf(draft.status === "error" ? draft.errors : draft.warnings);
}

function StatusCell({ draft }: { draft: Draft }) {
  const color = draft.status === "duplicate" && draft.forceImport ? "bg-warning" : DOT[draft.status];
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-muted-foreground shrink-0 text-xs">{draft.rowIndex + 1}</span>
      {color && (
        <TooltipProvider delay={200}>
          <Tooltip>
            <TooltipTrigger
              render={<span className={cn("inline-block h-2 w-2 shrink-0 rounded-full", color)} />}
              aria-label={`${draft.status}: ${statusTitle(draft)}`}
            />
            <TooltipContent side="inline-end" className="max-w-xs text-xs whitespace-pre-wrap">
              {statusTitle(draft)}
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      )}
    </div>
  );
}

/** The app's review grid, with the columns a bank statement has. */
export function ImportReviewGrid({
  drafts,
  selected,
  onSelectionChange,
}: {
  drafts: Draft[];
  selected: number[];
  onSelectionChange: (rows: number[]) => void;
}) {
  const { accounts, account, editRows } = useWizard();

  const columns = useMemo<Columns>(() => {
    const types: readonly string[] = account?.accountType === "CREDIT_CARD" ? CREDIT_CARD_TYPES : CASH_TYPES;
    return [
      {
        id: "select",
        header: ({ table }) => (
          <Checkbox
            checked={table.getIsAllRowsSelected()}
            indeterminate={table.getIsSomeRowsSelected()}
            onCheckedChange={(checked) => table.toggleAllRowsSelected(Boolean(checked))}
            aria-label="Select all rows"
          />
        ),
        cell: ({ row }) => (
          <Checkbox
            checked={row.getIsSelected()}
            onCheckedChange={(checked) => row.toggleSelected(Boolean(checked))}
            aria-label="Select row"
          />
        ),
        size: 40,
        minSize: 40,
        maxSize: 40,
        enableSorting: false,
        enableResizing: false,
        enableHiding: false,
        enablePinning: false,
      },
      {
        id: "status",
        header: () => "#",
        cell: ({ row }) => <StatusCell draft={row.original} />,
        size: 70,
        minSize: 70,
        maxSize: 70,
        enableSorting: false,
        enableResizing: false,
        enableHiding: false,
        enablePinning: false,
      },
      { id: "activityDate", accessorKey: "activityDate", header: "Date", size: 130, meta: { cell: { variant: "date" } } },
      {
        id: "accountId",
        accessorKey: "accountId",
        header: "Account",
        size: 170,
        meta: { cell: { variant: "select", options: accounts.map(({ id, name }) => ({ value: id, label: name })) } },
      },
      {
        id: "activityType",
        accessorKey: "activityType",
        header: "Type",
        size: 140,
        meta: {
          cell: {
            variant: "select",
            options: types.map((type) => ({ value: type, label: typeLabel(type) })),
            valueRenderer: (value: string) => <ActivityTypeBadge type={value} />,
          },
        },
      },
      {
        id: "amount",
        accessorKey: "amount",
        header: "Amount",
        size: 130,
        enableSorting: false,
        meta: { cell: { variant: "number", step: 0.01, valueType: "string" } },
      },
      { id: "currency", accessorKey: "currency", header: "Currency", size: 100, enableSorting: false, meta: { cell: { variant: "currency" } } },
      { id: "payee", accessorKey: "payee", header: "Payee", size: 200, enableSorting: false, meta: { cell: { variant: "short-text" } } },
      { id: "description", accessorKey: "description", header: "Description", size: 340, enableSorting: false, meta: { cell: { variant: "long-text" } } },
      { id: "comment", accessorKey: "comment", header: "Comment", size: 200, enableSorting: false, meta: { cell: { variant: "long-text" } } },
    ];
  }, [accounts, account?.accountType]);

  // The grid may call back with rows from before the last edit.
  const latest = useRef(drafts);
  latest.current = drafts;
  const getCellState = useCallback((rowIndex: number, columnId: string) => {
    const draft = latest.current[rowIndex];
    if (!draft || draft.status === "skipped") return null;
    if (draft.errors[columnId]?.length) return { type: "error" as const, messages: draft.errors[columnId] };
    if (draft.warnings[columnId]?.length) return { type: "warning" as const, messages: draft.warnings[columnId] };
    return null;
  }, []);

  const onDataChange = useCallback(
    (next: Draft[]) => {
      next.forEach((row, i) => {
        const previous = latest.current[i];
        if (!previous || row === previous) return;
        const changed = EDITABLE.filter((field) => row[field] !== previous[field]);
        if (changed.length === 0) return;
        editRows([previous.rowIndex], Object.fromEntries(changed.map((field) => [field, String(row[field] ?? "")])));
      });
    },
    [editRows],
  );

  const grid = useDataGrid<Draft>({
    data: drafts,
    columns,
    getRowId: (row) => String(row.rowIndex),
    enableRowSelection: true,
    enableMultiRowSelection: true,
    enableSorting: false,
    enableColumnFilters: false,
    enableSearch: false,
    enablePaste: true,
    onDataChange,
    meta: { getCellState },
    initialState: { columnPinning: { left: ["select", "status"] } },
  });

  // The toolbar works on the table's selection, and clearing it there clears it here.
  const { table } = grid;
  const { rowSelection } = table.getState();
  const reported = useRef("");
  useEffect(() => {
    const rows = Object.keys(rowSelection).filter((key) => rowSelection[key]);
    if (rows.join() === reported.current) return;
    reported.current = rows.join();
    onSelectionChange(rows.map(Number));
  }, [rowSelection, onSelectionChange]);
  useEffect(() => {
    if (selected.join() === reported.current) return;
    reported.current = selected.join();
    table.setRowSelection(Object.fromEntries(selected.map((row) => [String(row), true])));
  }, [selected, table]);

  return <DataGrid {...grid} stretchColumns height="calc(100dvh - 26rem)" className="text-sm" />;
}
