import {
  Button,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  Icons,
  Popover,
  PopoverContent,
  PopoverTrigger,
  cn,
} from "@wealthfolio/ui";
import { Fragment, useState } from "react";

export interface TemplateOption {
  id: string;
  name: string;
  /** Which columns it expects, shown under the name. */
  hint?: string;
  scope: "SYSTEM" | "USER";
}

interface TemplatePickerProps {
  templates: TemplateOption[];
  selectedTemplateId: string | null;
  onSelect: (templateId: string) => void;
  /** Show an inline clear (X) button when a template is selected. */
  onClear?: () => void;
  placeholder?: string;
}

export function TemplatePicker({
  templates,
  selectedTemplateId,
  onSelect,
  onClear,
  placeholder,
}: TemplatePickerProps) {
  const resolvedPlaceholder = placeholder ?? "Select format…";
  const [open, setOpen] = useState(false);
  const systemTemplates = templates.filter((t) => t.scope === "SYSTEM");
  const userTemplates = templates.filter((t) => t.scope === "USER");
  const selected = templates.find((t) => t.id === selectedTemplateId);

  const scopeIcon = (template: TemplateOption, className: string) =>
    template.scope === "SYSTEM" ? (
      <Icons.Building className={cn("text-muted-foreground shrink-0", className)} />
    ) : (
      <Icons.User className={cn("text-muted-foreground shrink-0", className)} />
    );

  const renderList = (iconClassName: string) => (
    <>
      <CommandEmpty>
        <div className="text-muted-foreground py-2 text-center text-sm">
          No matching formats.
        </div>
      </CommandEmpty>
      {[
        { heading: "Custom", list: userTemplates },
        { heading: "Built-in", list: systemTemplates },
      ]
        .filter((group) => group.list.length > 0)
        .map((group, index) => (
          <Fragment key={group.heading}>
            {index > 0 && <CommandSeparator />}
            <CommandGroup heading={group.heading}>
              {group.list.map((template) => (
                <CommandItem
                  key={template.id}
                  value={template.id}
                  keywords={[template.name, template.hint ?? ""]}
                  onSelect={() => {
                    onSelect(template.id);
                    setOpen(false);
                  }}
                  className="flex items-center gap-2"
                >
                  {scopeIcon(template, iconClassName)}
                  <span className="flex-1">
                    <bdi>{template.name}</bdi>
                    {template.hint && (
                      <span className="text-muted-foreground block text-xs">{template.hint}</span>
                    )}
                  </span>
                  <Icons.Check
                    data-slot="command-item-check"
                    className={cn(
                      "h-4 w-4 shrink-0",
                      selectedTemplateId === template.id ? "opacity-100" : "opacity-0",
                    )}
                  />
                </CommandItem>
              ))}
            </CommandGroup>
          </Fragment>
        ))}
    </>
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="field"
            role="combobox"
            aria-expanded={open}
            aria-label="Template"
            className="w-full justify-between rounded-lg font-normal"
          />
        }
      >
        {selected ? (
          <span className="flex items-center gap-2 truncate">
            {scopeIcon(selected, "h-3.5 w-3.5")}
            {selected.name}
          </span>
        ) : (
          <span className="text-muted-foreground">{resolvedPlaceholder}</span>
        )}
        <div className="flex shrink-0 items-center gap-1">
          {selectedTemplateId && onClear && (
            <span
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation();
                onClear();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.stopPropagation();
                  onClear();
                }
              }}
              className="text-muted-foreground hover:text-foreground rounded-sm p-0.5 transition-colors"
              aria-label="Clear format"
            >
              <Icons.X className="h-3.5 w-3.5" />
            </span>
          )}
          <Icons.ChevronDown className="text-muted-foreground h-4 w-4" />
        </div>
      </PopoverTrigger>
      <PopoverContent className="w-[var(--anchor-width)] p-0" align="start">
        <Command>
          <CommandInput placeholder="Search formats…" className="h-9" />
          {renderList("h-3.5 w-3.5")}
        </Command>
      </PopoverContent>
    </Popover>
  );
}
