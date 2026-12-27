import {
  Badge,
  Button,
  Card,
  Checkbox,
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
} from "@wealthfolio/ui";
import { Fragment, useState } from "react";
import type { StatementField, StatementRow } from "../../lib/engine.ts";
import { useWizard } from "../state";
import { ActivityTypeBadge } from "./activity-type-badge";

export interface MappingField {
  field: StatementField;
  label: string;
  required: boolean;
}

const IGNORE = "__ignore__";
const HEAD_CLASS = "border-border border-e border-b p-2 whitespace-nowrap last:border-e-0";
const CELL_CLASS = "border-border group-hover:bg-muted/50 border-e p-2 text-xs transition-colors last:border-e-0";
const NUMBER_FIELDS = new Set<StatementField>(["withdrawal", "deposit", "amount", "balance"]);

function FieldHeader({ field, label, required, fields }: MappingField & { fields: MappingField[] }) {
  const { headers, columns, mapColumn } = useWizard();
  const [isEditing, setIsEditing] = useState(false);
  const column = columns[field];

  if (column !== undefined && !isEditing) {
    return (
      <>
        <div className="pt-2 font-bold">{label}</div>
        <Button
          type="button"
          variant="ghost"
          className="text-muted-foreground h-8 rounded-md py-0 ps-0 font-normal"
          onClick={() => setIsEditing(true)}
          aria-label={`Change the column for ${label}`}
        >
          {headers[column] ?? `Column ${column + 1}`}
        </Button>
      </>
    );
  }
  return (
    <>
      <div className="pt-2 font-bold">
        {label}
        {required && column === undefined && <span className="text-warning ms-1">*</span>}
      </div>
      <Select
        value={column === undefined ? (required ? null : IGNORE) : String(column)}
        items={{ [IGNORE]: "Ignore", ...Object.fromEntries(headers.map((header, i) => [String(i), header])) }}
        onValueChange={(value) => {
          if (value === null) return;
          mapColumn(field, value === IGNORE ? undefined : Number(value));
          setIsEditing(false);
        }}
        onOpenChange={(open) => !open && setIsEditing(false)}
      >
        <SelectTrigger aria-label={label} className="text-muted-foreground !h-8 w-full min-w-32 rounded-md py-1 text-xs font-normal">
          <SelectValue placeholder="Select column" />
        </SelectTrigger>
        <SelectContent className="max-h-[min(18.75rem,var(--available-height))] overflow-y-auto">
          <SelectItem value={IGNORE}>Ignore</SelectItem>
          <SelectSeparator />
          {headers.map((header, i) => {
            const user = fields.find((other) => other.field !== field && columns[other.field] === i);
            return (
              <SelectItem key={i} value={String(i)} label={header}>
                {header}
                {user && <span className="text-muted-foreground text-xs"> (used by {user.label})</span>}
              </SelectItem>
            );
          })}
        </SelectContent>
      </Select>
    </>
  );
}

/** A column the addon fills in itself, so there is nothing to map. */
function ReadHeader({ label, from }: { label: string; from: string }) {
  return (
    <TableHead className={HEAD_CLASS}>
      <div className="pt-2 font-bold">{label}</div>
      <div className="text-muted-foreground flex h-8 items-center font-normal">{from}</div>
    </TableHead>
  );
}

/** The app's mapping table: each field with its column, over the rows it gives. */
export function MappingTable({ fields, rows, matching }: { fields: MappingField[]; rows: StatementRow[]; matching: StatementRow[] }) {
  const { columns, isMapped, excluded, setIncluded } = useWizard();
  const included = matching.filter((row) => !excluded.has(row.line)).length;

  return (
    <Card className="isolate h-full min-h-0 w-full flex-1 scroll-pt-21 overflow-auto">
      <div className="min-w-fit">
        <Table containerClassName="overflow-visible" className="border-separate border-spacing-0">
          <TableHeader className="bg-card sticky top-0 z-30 [&_th]:shadow-[0_-1px_0_var(--card)]">
            <TableRow>
              <TableHead className="border-border bg-card sticky start-0 z-30 w-12 min-w-12 border-e border-b">
                <div className="flex items-center gap-2">
                  <Checkbox
                    disabled={matching.length === 0}
                    checked={matching.length > 0 && included === matching.length}
                    indeterminate={included > 0 && included < matching.length}
                    onCheckedChange={(checked) => setIncluded(matching.map((row) => row.line), checked === true)}
                    aria-label="Include all rows"
                  />
                  <span className="bg-muted/50 text-muted-foreground rounded-sm p-1 text-xs font-semibold">#</span>
                </div>
              </TableHead>
              {fields.map((field) => (
                <Fragment key={field.field}>
                  <TableHead className={cn(HEAD_CLASS, field.required && columns[field.field] === undefined && "bg-warning-subtle")}>
                    <FieldHeader {...field} fields={fields} />
                  </TableHead>
                  {field.field === "narration" && <ReadHeader label="Payee" from="From the narration" />}
                </Fragment>
              ))}
              <ReadHeader label="Type" from="From the amount" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, index) => {
              const isIncluded = !excluded.has(row.line);
              return (
                <TableRow
                  key={row.line}
                  className={cn("hover:bg-muted/50 group transition-colors", index % 2 === 0 ? "bg-background" : "bg-muted/20")}
                >
                  <TableCell className="border-border text-muted-foreground sticky start-0 z-20 w-12 border-e bg-[color-mix(in_srgb,var(--muted)_30%,var(--card))] font-mono text-xs font-medium">
                    <div className="flex items-center gap-2">
                      <Checkbox
                        checked={isIncluded}
                        onCheckedChange={(checked) => setIncluded([row.line], checked === true)}
                        aria-label={`Include row ${row.line}`}
                      />
                      {row.line}
                    </div>
                  </TableCell>
                  {fields.map(({ field }) => {
                    const column = columns[field];
                    const text = column === undefined ? "" : (row.cells[column] ?? "");
                    return (
                      <Fragment key={field}>
                        <TableCell className={cn(CELL_CLASS, !isIncluded && "opacity-50", NUMBER_FIELDS.has(field) && "text-end tabular-nums")}>
                          {field === "date" ? (
                            <span className={cn("whitespace-nowrap", row.dateError && "text-destructive")} title={row.dateError}>
                              {row.date ?? (text || "Missing")}
                              {row.date && text !== row.date && <span className="text-muted-foreground ms-2">{text}</span>}
                            </span>
                          ) : (
                            <span className="block max-w-80 truncate" title={text}>
                              {text}
                            </span>
                          )}
                        </TableCell>
                        {field === "narration" && (
                          <TableCell className={cn(CELL_CLASS, !isIncluded && "opacity-50")}>
                            <span className="flex items-center gap-2 whitespace-nowrap">
                              {row.payee}
                              {row.mode && (
                                <Badge variant="outline" className="text-2xs font-normal">
                                  {row.mode}
                                </Badge>
                              )}
                            </span>
                          </TableCell>
                        )}
                      </Fragment>
                    );
                  })}
                  <TableCell className={cn(CELL_CLASS, !isIncluded && "opacity-50")}>
                    <ActivityTypeBadge type={row.activityType} />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        {rows.length === 0 && (
          <p className="text-muted-foreground py-8 text-center text-sm">
            {isMapped ? "No rows to show." : "Map the date and an amount to see the rows."}
          </p>
        )}
      </div>
    </Card>
  );
}
