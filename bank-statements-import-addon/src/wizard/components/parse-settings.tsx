import {
  Checkbox,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Icons,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  badgeVariants,
  cn,
} from "@wealthfolio/ui";
import { useEffect, useState } from "react";
import { DATE_FORMAT_OPTIONS, type DateFormat } from "../../lib/dates.ts";
import type { Delimiter } from "../../lib/read.ts";
import { useWizard, type ParseConfig } from "../state";
import { useTemplateOptions } from "../use-template-options";
import { TemplatePicker } from "./template-picker";

const DELIMITERS: Array<{ value: Delimiter; label: string; short: string }> = [
  { value: "auto", label: "Auto-detect", short: "Auto" },
  { value: ",", label: "Comma (,)", short: "Comma" },
  { value: ";", label: "Semicolon (;)", short: "Semicolon" },
  { value: "\t", label: "Tab", short: "Tab" },
  { value: "|", label: "Pipe (|)", short: "Pipe" },
];

function summaryOf(config: ParseConfig): string {
  const parts: string[] = [];
  if (config.delimiter !== "auto") {
    parts.push(`Delimiter: ${DELIMITERS.find((option) => option.value === config.delimiter)?.short}`);
  }
  if (config.dateFormat !== "auto") {
    parts.push(`Date: ${DATE_FORMAT_OPTIONS.find((option) => option.value === config.dateFormat)?.label.split(" — ")[0]}`);
  }
  if (config.skipTopRows > 0) parts.push(`Skip top: ${config.skipTopRows}`);
  if (config.skipBottomRows > 0) parts.push(`Skip bottom: ${config.skipBottomRows}`);
  if (!config.hasHeaderRow) parts.push("No header");
  return parts.length > 0 ? parts.join(" · ") : "Auto-detect";
}

function NumberField({ id, label, value, onChange }: { id: string; label: string; value: number; onChange: (value: number) => void }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-muted-foreground text-xs">
        {label}
      </Label>
      <Input
        id={id}
        type="number"
        min={0}
        value={value}
        onChange={(event) => onChange(Math.max(0, parseInt(event.target.value) || 0))}
        className="h-8 text-sm"
      />
    </div>
  );
}

function ChoiceField<T extends string>({
  id,
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  disabled?: boolean;
  onChange: (value: T) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-muted-foreground text-xs">
        {label}
      </Label>
      <Select
        value={value}
        items={Object.fromEntries(options.map((option) => [option.value, option.label]))}
        onValueChange={(next) => next !== null && onChange(next as T)}
        disabled={disabled}
      >
        <SelectTrigger id={id} className="h-8 text-sm">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** The format picker over the collapsible parse settings, as in the app. */
export function FormatSettings({ needsAttention }: { needsAttention: boolean }) {
  const { config, updateConfig, templateId, chooseTemplate, source } = useWizard();
  const [open, setOpen] = useState(needsAttention);
  useEffect(() => {
    if (needsAttention) setOpen(true);
  }, [needsAttention]);

  return (
    <div className="bg-muted/20 rounded-lg border">
      <div className="p-3">
        <TemplatePicker
          templates={useTemplateOptions()}
          selectedTemplateId={templateId}
          onSelect={chooseTemplate}
          onClear={source ? undefined : () => chooseTemplate(null)}
          placeholder="Detected from the file, or select a format…"
        />
      </div>
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger
          nativeButton={false}
          render={
            <div className="hover:bg-muted/40 flex cursor-pointer items-center justify-between border-t px-3 py-2 transition-colors" />
          }
        >
          <div className="flex items-center gap-2">
            <Icons.Settings2 className="text-muted-foreground h-3.5 w-3.5" />
            <span className="text-muted-foreground text-xs font-medium">Parse Settings</span>
            {needsAttention && (
              <span className={cn(badgeVariants({ variant: "destructive-subtle" }), "text-2xs py-px font-normal")}>
                Check these settings
              </span>
            )}
            {!open && !needsAttention && <span className="text-muted-foreground text-2xs">{summaryOf(config)}</span>}
          </div>
          <Icons.ChevronDown
            className={cn("text-muted-foreground h-3.5 w-3.5 transition-transform duration-200", open && "rotate-180")}
          />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-t px-3 pt-3 pb-4 sm:grid-cols-4">
            <div className="col-span-full flex items-center gap-2">
              <Checkbox
                id="hasHeaderRow"
                checked={config.hasHeaderRow}
                onCheckedChange={(checked) => updateConfig({ hasHeaderRow: checked === true })}
              />
              <Label htmlFor="hasHeaderRow" className="cursor-pointer text-sm">
                First row is header
              </Label>
            </div>
            <NumberField
              id="skipTopRows"
              label="Skip top rows"
              value={config.skipTopRows}
              onChange={(skipTopRows) => updateConfig({ skipTopRows })}
            />
            <NumberField
              id="skipBottomRows"
              label="Skip bottom rows"
              value={config.skipBottomRows}
              onChange={(skipBottomRows) => updateConfig({ skipBottomRows })}
            />
            <ChoiceField
              id="delimiter"
              label="Delimiter"
              value={config.delimiter}
              options={DELIMITERS}
              disabled={!!source && source.kind !== "text"}
              onChange={(delimiter) => updateConfig({ delimiter })}
            />
            <ChoiceField<DateFormat>
              id="dateFormat"
              label="Date format"
              value={config.dateFormat}
              options={DATE_FORMAT_OPTIONS}
              onChange={(dateFormat) => updateConfig({ dateFormat })}
            />
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
