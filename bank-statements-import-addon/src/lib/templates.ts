// Layouts the user saved for statements no built-in profile knows. A template
// stores header NAMES, never positions, so added or moved columns still match.
import { normalizeHeader, type ColumnMap, type StatementField } from "./engine.ts";
import type { Grid } from "./read.ts";

export interface UserTemplate {
  id: string;
  name: string;
  /** Normalized headers of the row it was saved from. */
  headers: string[];
  /** Header name per field. `comment` is the narration, named so since 0.1.0. */
  columns: Partial<Record<Exclude<StatementField, "narration"> | "comment", string>>;
  /** How rows are read, from the built-in layout it was saved over. */
  layout?: { fold: boolean; upiTailId: boolean };
  createdAt: number;
}

export interface TemplateStorage {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

/** Kept since 0.1.0, so saved templates survive updates. */
const KEY = "bankImportTemplates";

export async function loadTemplates(storage: TemplateStorage): Promise<UserTemplate[]> {
  try {
    const parsed: unknown = JSON.parse((await storage.get(KEY)) ?? "[]");
    return Array.isArray(parsed) ? (parsed as UserTemplate[]) : [];
  } catch {
    return [];
  }
}

export const saveTemplates = (storage: TemplateStorage, templates: UserTemplate[]): Promise<void> =>
  storage.set(KEY, JSON.stringify(templates));

export const headersOf = (grid: Grid, headerRow: number): string[] => (grid[headerRow] ?? []).map(normalizeHeader);

export function templateFrom(id: string, name: string, grid: Grid, headerRow: number, columns: ColumnMap, layout?: UserTemplate["layout"]): UserTemplate {
  const headers = headersOf(grid, headerRow);
  const names: UserTemplate["columns"] = {};
  for (const [field, index] of Object.entries(columns) as Array<[StatementField, number]>) {
    names[field === "narration" ? "comment" : field] = headers[index];
  }
  return { id, name, headers: headers.filter(Boolean), columns: names, layout, createdAt: Date.now() };
}

/** The template's columns in a header row, or null when a needed one is absent. */
export function templateColumns(template: UserTemplate, headers: string[]): ColumnMap | null {
  const map: ColumnMap = {};
  for (const [name, header] of Object.entries(template.columns)) {
    const index = header ? headers.indexOf(normalizeHeader(header)) : -1;
    if (index >= 0) map[name === "comment" ? "narration" : (name as StatementField)] = index;
  }
  return hasRequiredColumns(map) ? map : null;
}

/** A date, and money in either form. */
export const hasRequiredColumns = (map: ColumnMap): boolean =>
  map.date !== undefined &&
  (map.amount !== undefined || map.withdrawal !== undefined || map.deposit !== undefined);
