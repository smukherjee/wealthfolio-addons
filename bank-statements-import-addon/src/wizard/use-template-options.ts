import { useMemo } from "react";
import { BUILTIN_PROFILES } from "../lib/profiles.ts";
import type { TemplateOption } from "./components/template-picker";
import { useWizard } from "./state";

/** Saved and built-in formats, for the template picker. */
export function useTemplateOptions(): TemplateOption[] {
  const { templates } = useWizard();
  return useMemo(
    () => [
      ...templates.map(({ id, name }) => ({ id, name, scope: "USER" as const })),
      ...BUILTIN_PROFILES.map(({ id, label, hint }) => ({ id, name: label, hint, scope: "SYSTEM" as const })),
    ],
    [templates],
  );
}
