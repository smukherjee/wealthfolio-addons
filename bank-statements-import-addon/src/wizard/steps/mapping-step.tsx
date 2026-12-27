import {
  Button,
  FacetedFilter,
  Icons,
  Input,
  Label,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useAmountFormatting,
} from "@wealthfolio/ui";
import { useEffect, useMemo, useState } from "react";
import type { StatementRow } from "../../lib/engine.ts";
import { STATEMENT_CURRENCY } from "../../lib/drafts.ts";
import { RawFileViewer } from "../components/file-preview";
import { ImportAlert } from "../components/import-alert";
import { MappingTable, type MappingField } from "../components/mapping-table";
import { TemplatePicker } from "../components/template-picker";
import { messageOf, useWizard } from "../state";
import { useTemplateOptions } from "../use-template-options";

const MAX_ROWS = 100;
const TAB_CLASS =
  "data-active:bg-primary data-active:text-primary data-active:hover:bg-primary/90 h-8 rounded-full px-2 text-sm";

function TemplateBar() {
  const { templateId, userTemplate, chooseTemplate, saveTemplate, deleteTemplate, isMapped, config } = useWizard();
  const [name, setName] = useState(userTemplate?.name ?? "");
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const canSave = !isSaving && isMapped && config.hasHeaderRow && name.trim() !== "";
  useEffect(() => setName(userTemplate?.name ?? ""), [userTemplate]);

  const run = async (action: () => Promise<void>) => {
    setError(null);
    setIsSaving(true);
    try {
      await action();
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="bg-muted/20 mb-4 rounded-lg border p-4">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        <div className="space-y-1.5">
          <Label>Template</Label>
          <TemplatePicker templates={useTemplateOptions()} selectedTemplateId={templateId} onSelect={chooseTemplate} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="import-template-name">Template Name</Label>
          <Input
            id="import-template-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Kotak - Savings"
          />
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Button onClick={() => void run(() => saveTemplate(name, false))} disabled={!canSave}>
            {isSaving ? "Saving..." : userTemplate ? "Update Template" : "Save Template"}
          </Button>
          {userTemplate && (
            <>
              <Button variant="outline" onClick={() => void run(() => saveTemplate(name, true))} disabled={!canSave}>
                Save as New
              </Button>
              <Button variant="ghost" onClick={() => void run(deleteTemplate)} disabled={isSaving}>
                Delete
              </Button>
            </>
          )}
        </div>
      </div>
      {error && <ImportAlert variant="destructive" size="sm" title="Template Error" description={error} className="mt-3 mb-0" />}
    </div>
  );
}

const statusOf = (row: StatementRow, excluded: ReadonlySet<number>): string =>
  excluded.has(row.line) ? "skipped" : row.dateError || row.amountError ? "error" : "included";

export function MappingStep() {
  const { statement, columns, headers, account, excluded, includedCount, isMapped } = useWizard();
  const { formatAmount } = useAmountFormatting();
  const [typeFilter, setTypeFilter] = useState<Set<string>>(new Set());
  const [statusFilter, setStatusFilter] = useState<Set<string>>(new Set());
  const rows = statement?.rows ?? [];

  const signed = columns.amount !== undefined;
  const split = columns.withdrawal !== undefined || columns.deposit !== undefined;
  const fields: MappingField[] = [
    { field: "date", label: "Date", required: true },
    { field: "narration", label: "Narration", required: false },
    ...(signed && !split
      ? []
      : [
          // With one of the two mapped, the other stays marked: its rows would be left out.
          { field: "withdrawal" as const, label: "Withdrawal", required: !signed },
          { field: "deposit" as const, label: "Deposit", required: !signed },
        ]),
    ...(split && !signed
      ? []
      : [
          { field: "amount" as const, label: "Amount", required: false },
          { field: "direction" as const, label: "Dr/Cr", required: false },
        ]),
    { field: "balance", label: "Balance", required: false },
  ];
  const mapped = fields.filter(({ field }) => columns[field] !== undefined);
  const used = new Set(Object.values(columns));
  const unused = headers.filter((_, i) => !used.has(i));
  const oneSided = isMapped && !signed && (columns.withdrawal === undefined || columns.deposit === undefined);

  const matching = useMemo(
    () =>
      rows.filter(
        (row) =>
          (typeFilter.size === 0 || typeFilter.has(row.activityType)) &&
          (statusFilter.size === 0 || statusFilter.has(statusOf(row, excluded))),
      ),
    [rows, typeFilter, statusFilter, excluded],
  );
  const countOf = (values: string[], value: string) => values.filter((v) => v === value).length;
  const types = rows.map((row) => row.activityType as string);
  const statuses = rows.map((row) => statusOf(row, excluded));
  const option = (label: string, value: string, all: string[]) => ({ label, value, count: countOf(all, value) });

  const payments = rows.filter((row) => row.mode);
  const named = payments.filter((row) => row.payee).length;
  const balance = statement?.balance;
  const skipped = rows.length - includedCount;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <TemplateBar />

      <div className="mb-4 grid shrink-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <ImportAlert
          variant={!isMapped ? "destructive" : oneSided ? "warning" : "success"}
          size="sm"
          title="Fields"
          description={
            oneSided
              ? `No ${columns.deposit === undefined ? "deposit" : "withdrawal"} column, so those rows are left out`
              : `${mapped.length} of ${fields.length} mapped`
          }
          icon={Icons.ListChecks}
          className="mb-0"
          rightIcon={isMapped && !oneSided ? Icons.CheckCircle : Icons.AlertCircle}
        />
        <ImportAlert
          variant={payments.length > 0 ? "success" : "info"}
          size="sm"
          title="Payees"
          description={
            payments.length > 0
              ? `Named in ${named} of ${payments.length} UPI, IMPS, NEFT and RTGS rows`
              : "No UPI, IMPS, NEFT or RTGS rows"
          }
          icon={Icons.Users}
          className="mb-0"
          rightIcon={payments.length > 0 ? Icons.CheckCircle : undefined}
        />
        <ImportAlert
          variant={!balance ? "info" : balance.breaks === 0 ? "success" : "warning"}
          size="sm"
          title="Balance"
          description={
            !balance
              ? "No balance column to check against"
              : balance.breaks === 0
                ? `Adds up from ${formatAmount(balance.opening, STATEMENT_CURRENCY)} to ${formatAmount(balance.closing, STATEMENT_CURRENCY)}`
                : `Doesn't add up at ${balance.breaks} ${balance.breaks === 1 ? "row" : "rows"}`
          }
          icon={Icons.Activity}
          className="mb-0"
          rightIcon={!balance ? undefined : balance.breaks === 0 ? Icons.CheckCircle : Icons.AlertTriangle}
        />
        <ImportAlert
          variant={account ? "success" : "destructive"}
          size="sm"
          title="Accounts"
          description={account ? `${account.name}, for all rows` : "Choose an account in Upload"}
          icon={Icons.Wallet}
          className="mb-0"
          rightIcon={account ? Icons.CheckCircle : Icons.AlertCircle}
        />
      </div>

      {statement?.warnings.map((warning) => (
        <ImportAlert key={warning} variant="warning" size="sm" title="Check the dates" description={warning} className="mb-4 shrink-0" />
      ))}
      {rows.length > 0 && includedCount === 0 && (
        <ImportAlert
          variant="destructive"
          size="sm"
          title="Every row is skipped"
          description="Include at least one row to continue."
          className="mb-4 shrink-0"
        />
      )}
      {unused.length > 0 && (
        <ImportAlert
          variant="info"
          size="sm"
          title={`${unused.length} of ${headers.length} columns not imported`}
          description={unused.join(", ")}
          className="mb-4 shrink-0"
        />
      )}

      <div className="flex min-h-80 flex-1 flex-col overflow-hidden">
        <Tabs defaultValue="preview" className="flex min-h-0 flex-1 flex-col">
          <div className="flex items-center justify-between py-2">
            <div className="text-muted-foreground hidden px-3 text-sm md:block">
              {rows.length} total {rows.length === 1 ? "row" : "rows"}
              {skipped > 0 && ` · ${skipped} skipped`}
              {matching.length > MAX_ROWS && ` · showing the first ${MAX_ROWS}`}
            </div>
            <TabsList className="bg-secondary flex space-x-1 rounded-full p-1">
              <TabsTrigger className={TAB_CLASS} value="preview">
                Transaction Preview
              </TabsTrigger>
              <TabsTrigger className={TAB_CLASS} value="raw">
                File Preview
              </TabsTrigger>
            </TabsList>
          </div>
          <TabsContent value="preview" className="m-0 flex min-h-0 flex-1 flex-col border-0 p-0">
            <div className="flex shrink-0 flex-wrap items-center gap-2 pb-2">
              <FacetedFilter
                title="Type"
                options={[option("Deposit", "DEPOSIT", types), option("Withdrawal", "WITHDRAWAL", types)]}
                selectedValues={typeFilter}
                onFilterChange={setTypeFilter}
              />
              <FacetedFilter
                title="Status"
                options={[
                  option("Included", "included", statuses),
                  option("Needs fixing", "error", statuses),
                  option("Skipped", "skipped", statuses),
                ]}
                selectedValues={statusFilter}
                onFilterChange={setStatusFilter}
              />
              {(typeFilter.size > 0 || statusFilter.size > 0) && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-muted-foreground h-7 text-xs"
                  onClick={() => {
                    setTypeFilter(new Set());
                    setStatusFilter(new Set());
                  }}
                >
                  Clear filters
                </Button>
              )}
            </div>
            <MappingTable fields={fields} rows={matching.slice(0, MAX_ROWS)} matching={matching} />
          </TabsContent>
          <TabsContent value="raw" className="m-0 flex min-h-0 flex-1 flex-col border-0 p-0">
            <RawFileViewer className="flex-1" />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
