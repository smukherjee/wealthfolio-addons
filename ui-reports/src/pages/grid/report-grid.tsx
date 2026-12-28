// A report's rows in the core app's data grid: filtered, sorted and paged.
import { DataGrid, useDataGrid } from "@wealthfolio/ui";
import { useMemo, useState } from "react";
import { filteredTotals, filterRows, type GridRow, type GridState, isFiltered, pageOf, sortRows } from "../../lib/grid";
import { hrefFor } from "../../lib/links";
import type { Column, ReportData } from "../../lib/model";
import type { DateRange } from "../../lib/periods";
import type { useCellFormat } from "../format";
import { FilterBar } from "./filter-bar";
import { GridPagination } from "./pagination";

type Columns = Parameters<typeof useDataGrid<GridRow>>[0]["columns"];
type Format = ReturnType<typeof useCellFormat>["format"];

const SIZES: Record<Column["kind"], number> = { text: 220, date: 120, money: 150, gain: 150, number: 110, percent: 110 };

function columnsOf(columns: Column[], format: Format, period?: DateRange): Columns {
  return columns.map((column, i) => ({
    id: column.key,
    accessorFn: (row) => row.values[column.key] ?? "",
    header: column.label,
    size: SIZES[column.kind],
    meta: { cell: { variant: "custom" } },
    cell: ({ row }) => {
      const value = row.original.values[column.key];
      const text = format(value ?? null, column.kind);
      const numeric = column.kind !== "text" && column.kind !== "date";
      const tone =
        column.kind === "gain" && typeof value === "number" && value !== 0 ? (value > 0 ? " mr-gain" : " mr-loss") : "";
      // The link is on the first of the report's own columns, not on the section.
      const linked = row.original.link && i === (columns[0].key === "section" ? 1 : 0);
      return (
        <div className={`mr-cell${numeric ? " mr-num" : ""}${tone}`}>
          {linked ? <a href={hrefFor(row.original.link!, period)}>{text}</a> : text}
        </div>
      );
    },
  }));
}

export function ReportGrid({
  data,
  columns,
  rows,
  state,
  onChange,
  format,
}: {
  data: ReportData;
  columns: Column[];
  rows: GridRow[];
  state: GridState;
  onChange: (patch: Partial<GridState>) => void;
  format: Format;
}) {
  const [pageIndex, setPageIndex] = useState(0);
  const change = (patch: Partial<GridState>) => {
    setPageIndex(0);
    onChange(patch);
  };
  const shown = filterRows(columns, rows, state);
  const page = pageOf(sortRows(shown, state.sort), pageIndex, state.pageSize);
  // The grid needs the same arrays until what they hold changes.
  const key = JSON.stringify(page.rows.map((r) => r.id));
  const pageRows = useMemo(() => page.rows, [rows, key]);
  const defs = useMemo(() => columnsOf(columns, format, data.period), [data]);

  const grid = useDataGrid<GridRow>({
    data: pageRows,
    columns: defs,
    getRowId: (row) => row.id,
    readOnly: true,
    enableSorting: true,
    enableSearch: true,
    manualSorting: true,
    onSortingChange: (updater) =>
      change({ sort: typeof updater === "function" ? updater(state.sort) : updater }),
    initialState: { sorting: state.sort },
  });
  const totals = isFiltered(state) ? filteredTotals(data, rows, shown) : [];

  return (
    <div className="space-y-3">
      <FilterBar columns={columns} rows={rows} state={state} onChange={change} shownCount={shown.length} />
      {/* Tall enough for the page's rows, up to most of the window. */}
      <DataGrid {...grid} stretchColumns height={`min(${44 + Math.max(pageRows.length, 2) * 36}px, 70vh)`} />
      <GridPagination
        pageIndex={page.pageIndex}
        pageSize={state.pageSize}
        pageCount={page.pageCount}
        totalRowCount={shown.length}
        onPageChange={setPageIndex}
        onPageSizeChange={(pageSize) => change({ pageSize })}
      />
      {totals.length > 0 && (
        <p className="mr-filtered">
          Filtered total —{" "}
          {totals.map((t) => `${t.column.label}: ${format(t.value, t.column.kind)}`).join(" · ")}
        </p>
      )}
    </div>
  );
}
