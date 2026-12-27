import { Card, CardContent, CardHeader, CardTitle, Tabs, TabsContent, TabsList, TabsTrigger } from "@wealthfolio/ui";
import type { ReactNode } from "react";
import { AccountSelector } from "../components/account-selector";
import { FileDropzone } from "../components/file-dropzone";
import { ParsedTable, RawFileViewer } from "../components/file-preview";
import { HelpTooltip } from "../components/help-tooltip";
import { ImportAlert } from "../components/import-alert";
import { FormatSettings } from "../components/parse-settings";
import { useWizard } from "../state";

const ACCEPT = ".csv,.txt,.tsv,.xls,.xlsx,.xlsm,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function Heading({ number, title, children }: { number: string; title: string; children?: ReactNode }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-muted-foreground text-2xs font-mono tabular-nums">{number}</span>
      <h2 className="text-sm font-semibold">{title}</h2>
      {children}
    </div>
  );
}

export function UploadStep() {
  const { file, chooseFile, isReading, fileError, layoutError, source, headers, dataStart, dataEnd, statement } = useWizard();
  const noRows = !!statement && statement.rows.length === 0;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Heading number="01" title="Select Account">
            <HelpTooltip content="The bank account or credit card this statement belongs to. Rows it already has are found in Review." />
          </Heading>
          <div className="h-29">
            <AccountSelector />
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <Heading number="02" title="Upload File">
            <HelpTooltip content="The bank's layout, header row and date format are detected. After uploading, check them in Parse Settings below." />
          </Heading>
          <div className="h-29">
            <FileDropzone
              file={file}
              onFileChange={(next) => void chooseFile(next)}
              isLoading={isReading}
              accept={ACCEPT}
              formatHint="CSV or Excel (.xlsx, .xls)"
              isValid={!fileError}
              error={fileError}
            />
          </div>
        </div>
      </div>

      {fileError && (
        <ImportAlert variant="destructive" size="sm" title="Failed to read the file" description={fileError} className="mb-0" />
      )}

      <div className="flex flex-col gap-2">
        <Heading number="03" title="Select Format">
          <span className="text-muted-foreground text-2xs rounded border px-1.5 py-px leading-none">optional</span>
        </Heading>
        <FormatSettings needsAttention={!!layoutError || noRows} />
        {layoutError && <ImportAlert variant="warning" size="sm" title="Format not recognized" description={layoutError} className="mb-0" />}
        {noRows && (
          <ImportAlert
            variant="warning"
            size="sm"
            title="No transactions found"
            description="No row under the header has an amount. Check the rows to skip."
            className="mb-0"
          />
        )}
        {statement?.warnings.map((warning) => (
          <ImportAlert key={warning} variant="warning" size="sm" title="Check the dates" description={warning} className="mb-0" />
        ))}
      </div>

      {source && headers.length > 0 && (
        <Tabs defaultValue="parsed">
          <Card>
            <CardHeader className="px-4 py-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CardTitle className="text-sm font-medium">File Preview</CardTitle>
                  <span className="text-muted-foreground text-xs">
                    {statement ? `${statement.rows.length} transactions` : `${dataEnd - dataStart} rows`}
                  </span>
                </div>
                <TabsList className="bg-secondary flex space-x-1 rounded-full p-1">
                  <TabsTrigger className="h-8 rounded-full px-2 text-sm" value="parsed">
                    Parsed
                  </TabsTrigger>
                  <TabsTrigger className="h-8 rounded-full px-2 text-sm" value="raw">
                    Raw File
                  </TabsTrigger>
                </TabsList>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <TabsContent value="parsed" className="m-0 border-0 p-0">
                <div className="isolate max-h-75 overflow-auto border-t">
                  <ParsedTable />
                </div>
              </TabsContent>
              <TabsContent value="raw" className="m-0 border-0 p-3">
                <RawFileViewer />
              </TabsContent>
            </CardContent>
          </Card>
        </Tabs>
      )}
    </div>
  );
}
