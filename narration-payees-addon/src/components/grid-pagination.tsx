import {
  Button,
  Icons,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@wealthfolio/ui";
import { useState } from "react";

const PAGE_SIZE_OPTIONS = [25, 50, 100, 200];

interface GridPaginationProps {
  pageIndex: number;
  pageSize: number;
  pageCount: number;
  totalRowCount: number;
  onPageChange: (pageIndex: number) => void;
  onPageSizeChange: (pageSize: number) => void;
}

/** The footer under the core app's data grids, which `@wealthfolio/ui` does not export. */
export function GridPagination({
  pageIndex,
  pageSize,
  pageCount,
  totalRowCount,
  onPageChange,
  onPageSizeChange,
}: GridPaginationProps) {
  const [pageInput, setPageInput] = useState("");
  const startRow = totalRowCount === 0 ? 0 : pageIndex * pageSize + 1;
  const endRow = Math.min((pageIndex + 1) * pageSize, totalRowCount);
  const canPrevious = pageIndex > 0;
  const canNext = pageIndex < pageCount - 1;

  const jump = () => {
    const page = parseInt(pageInput, 10);
    if (page >= 1 && page <= pageCount) onPageChange(page - 1);
    setPageInput("");
  };

  const navButton = (
    label: string,
    icon: React.ReactNode,
    target: number,
    enabled: boolean,
    className = "h-7 w-7",
  ) => (
    <Button
      variant="ghost"
      size="icon"
      className={className}
      onClick={() => onPageChange(target)}
      disabled={!enabled}
      title={label}
      aria-label={label}
    >
      {icon}
    </Button>
  );

  return (
    <div
      className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
      // A mousedown that reaches the document clears the grid's selection.
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="text-muted-foreground text-xs">
        Showing <span className="text-foreground font-medium">{startRow}</span> to{" "}
        <span className="text-foreground font-medium">{endRow}</span> of{" "}
        <span className="text-foreground font-medium">{totalRowCount}</span> transactions
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2 sm:flex-nowrap sm:gap-4">
        <div className="flex items-center gap-2">
          <span className="text-muted-foreground text-xs">Rows per page</span>
          <Select value={`${pageSize}`} onValueChange={(v) => onPageSizeChange(Number(v))}>
            <SelectTrigger className="h-7 w-[4.0625rem] text-xs" aria-label="Rows per page">
              <SelectValue placeholder={pageSize} />
            </SelectTrigger>
            <SelectContent side="top">
              {PAGE_SIZE_OPTIONS.map((size) => (
                <SelectItem key={size} value={`${size}`}>
                  {size}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center gap-1.5">
          <Input
            type="number"
            min={1}
            max={pageCount}
            value={pageInput}
            onChange={(e) => setPageInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") jump();
              else if (e.key === "Escape") setPageInput("");
            }}
            onBlur={() => pageInput && jump()}
            placeholder={`${pageIndex + 1}`}
            className="h-7 w-12.5 text-center text-xs"
            title={`Jump to a page from 1 to ${pageCount}`}
            aria-label="Page"
          />
          <span className="text-muted-foreground text-xs whitespace-nowrap">of {pageCount}</span>
        </div>

        <div className="flex items-center gap-0.5">
          {navButton("First page", <Icons.ChevronsLeft className="h-3.5 w-3.5" />, 0, canPrevious)}
          {navButton(
            "Previous page",
            <Icons.ChevronLeft className="h-3.5 w-3.5" />,
            pageIndex - 1,
            canPrevious,
          )}
          {navButton(
            "Next page",
            <Icons.ChevronRight className="h-3.5 w-3.5" />,
            pageIndex + 1,
            canNext,
          )}
          {navButton(
            "Last page",
            <Icons.ChevronsRight className="h-3.5 w-3.5" />,
            pageCount - 1,
            canNext,
          )}
        </div>
      </div>
    </div>
  );
}
