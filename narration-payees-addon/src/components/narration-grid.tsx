import { DataGrid, useDataGrid } from "@wealthfolio/ui";
import { useMemo, useState } from "react";
import { pageOf, sortRows } from "../lib/paging";
import type { Sort } from "../lib/paging";
import type { NarrationRow } from "../types";
import { GridPagination } from "./grid-pagination";

type Columns = Parameters<typeof useDataGrid<NarrationRow>>[0]["columns"];

const text = (id: keyof NarrationRow, header: string, size: number): Columns[number] => ({
  id,
  accessorFn: (row) => row[id] ?? "",
  header,
  size,
  meta: { cell: { variant: "short-text" } },
});

const COLUMNS: Columns = [
  text("mode", "Mode", 90),
  text("date", "Date", 120),
  text("account", "Account", 180),
  {
    id: "amount",
    accessorFn: (row) => row.amount,
    header: "Amount",
    size: 130,
    meta: { cell: { variant: "number" } },
  },
  text("currency", "Currency", 100),
  text("payee", "Payee", 220),
  text("reference", "Reference", 170),
  text("narration", "Narration", 420),
];

/** The rows in the core app's data grid, read-only, one page at a time. */
export function NarrationGrid({ rows, filter }: { rows: NarrationRow[]; filter: string }) {
  const [sorting, setSorting] = useState<Sort[]>([{ id: "date", desc: true }]);
  const [pageIndex, setPageIndex] = useState(0);
  const [pageSize, setPageSize] = useState(50);
  // Another filter starts at its first page and keeps the sort and page size.
  const [shownFilter, setShownFilter] = useState(filter);
  if (shownFilter !== filter) {
    setShownFilter(filter);
    setPageIndex(0);
  }
  // The grid needs the same array until its rows change.
  const sorted = useMemo(() => sortRows(rows, sorting), [rows, sorting]);
  const page = useMemo(() => pageOf(sorted, pageIndex, pageSize), [sorted, pageIndex, pageSize]);

  const dataGrid = useDataGrid<NarrationRow>({
    data: page.rows,
    columns: COLUMNS,
    getRowId: (row) => row.id,
    readOnly: true,
    enableSorting: true,
    enableSearch: true,
    manualSorting: true,
    onSortingChange: (updater) => {
      setSorting((current) => (typeof updater === "function" ? updater(current) : updater));
      setPageIndex(0);
    },
    initialState: { sorting },
  });

  return (
    <div className="space-y-3">
      <DataGrid {...dataGrid} stretchColumns height="calc(100vh - 260px)" />
      <GridPagination
        pageIndex={page.pageIndex}
        pageSize={pageSize}
        pageCount={page.pageCount}
        totalRowCount={rows.length}
        onPageChange={setPageIndex}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setPageIndex(0);
        }}
      />
    </div>
  );
}
