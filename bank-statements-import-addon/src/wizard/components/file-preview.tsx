import { Badge, Button, Card, Icons, Input, cn } from "@wealthfolio/ui";
import { useMemo, useState } from "react";
import { useWizard } from "../state";

const PAGE_SIZE = 50;

/** The file's rows under the chosen header row, as the app's parsed preview. */
export function ParsedTable({ maxRows = PAGE_SIZE }: { maxRows?: number }) {
  const { headers, grid, dataStart, dataEnd } = useWizard();
  const total = dataEnd - dataStart;
  const rows = grid.slice(dataStart, Math.min(dataEnd, dataStart + maxRows));
  return (
    <>
      {/* `allow-select` keeps the text selectable under the desktop app's lockdown */}
      <table className="allow-select w-full">
        <thead className="bg-muted sticky top-0">
          <tr>
            <th className="text-muted-foreground bg-muted w-12 border-e px-2 py-1.5 text-end font-mono text-xs">#</th>
            {headers.map((header, i) => (
              <th key={i} className="border-e px-2 py-1.5 text-start font-mono text-xs font-semibold last:border-e-0">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="font-mono text-xs">
          {rows.map((row, i) => (
            <tr
              key={i}
              className={cn("hover:bg-muted/50 border-t transition-colors", i % 2 === 0 ? "bg-background" : "bg-muted/30")}
            >
              <td className="text-muted-foreground bg-muted/20 w-12 border-e px-2 py-1 text-end">{dataStart + i + 1}</td>
              {headers.map((_, column) => (
                <td key={column} className="max-w-50 truncate border-e px-2 py-1 last:border-e-0" title={row[column]}>
                  {row[column] || <span className="text-muted-foreground italic">-</span>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {total > maxRows && (
        <div className="text-muted-foreground border-t px-3 py-2 text-center text-xs">
          Showing first {maxRows} of {total} rows
        </div>
      )}
    </>
  );
}

/** Every line of the file as it is, with the header row marked. */
export function RawFileViewer({ className }: { className?: string }) {
  const { grid, source, config } = useWizard();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const lines = useMemo(() => {
    const all = grid.map((row, i) => ({ number: i + 1, content: row.filter(Boolean).join("  |  ") }));
    const wanted = search.trim().toLowerCase();
    return all.filter(({ content }) => content && (!wanted || content.toLowerCase().includes(wanted)));
  }, [grid, search]);
  const pages = Math.max(1, Math.ceil(lines.length / PAGE_SIZE));
  const at = Math.min(page, pages - 1);
  const headerLine = config.hasHeaderRow ? config.skipTopRows + 1 : undefined;

  return (
    <div className={cn("flex min-h-0 flex-col gap-2", className)}>
      <Input
        value={search}
        onChange={(event) => {
          setSearch(event.target.value);
          setPage(0);
        }}
        placeholder="Search..."
        aria-label="Search the file"
        className="h-8 w-full sm:w-64"
      />
      <Card className="flex min-h-20 flex-1 flex-col overflow-clip">
        <div className="border-border bg-muted flex shrink-0 items-center justify-between border-b px-3 py-2">
          <span className="text-muted-foreground text-xs">{source?.kind === "workbook" ? "First sheet" : "File"}</span>
          <span className="text-muted-foreground text-xs">{lines.length} lines</span>
        </div>
        <div className="max-h-[50vh] min-h-0 flex-1 overflow-auto">
          {lines.length === 0 && <p className="text-muted-foreground py-8 text-center text-sm">No content found</p>}
          {lines.slice(at * PAGE_SIZE, (at + 1) * PAGE_SIZE).map(({ number, content }) => (
            <div
              key={number}
              className={cn("hover:bg-muted/40 flex items-center gap-3 px-3 py-1.5", number === headerLine && "bg-primary/5 font-semibold")}
            >
              <span className="text-muted-foreground w-10 shrink-0 text-end font-mono text-xs">{number}</span>
              <span className="allow-select font-mono text-xs whitespace-nowrap">{content}</span>
              {number === headerLine && <Badge variant="secondary">Header</Badge>}
            </div>
          ))}
        </div>
      </Card>
      {pages > 1 && (
        <div className="text-muted-foreground flex items-center justify-end gap-2 text-xs">
          Page {at + 1} of {pages}
          <Button variant="outline" size="icon" className="h-8 w-8" disabled={at === 0} onClick={() => setPage(at - 1)} aria-label="Previous page">
            <Icons.ChevronLeft className="h-4 w-4 rtl:rotate-180" />
          </Button>
          <Button variant="outline" size="icon" className="h-8 w-8" disabled={at === pages - 1} onClick={() => setPage(at + 1)} aria-label="Next page">
            <Icons.ChevronRight className="h-4 w-4 rtl:rotate-180" />
          </Button>
        </div>
      )}
    </div>
  );
}
