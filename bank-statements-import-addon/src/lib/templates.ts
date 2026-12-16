import { normalizeHeader } from "./engine";

/**
 * User-saved layouts ("templates"): a named, anchored column assignment the
 * picker derives from any statement whose header row the builtin profiles do
 * not recognize. Anchoring is by NAME: the template stores the normalized
 * cell texts of the row it was saved from, and at parse time the column for
 * each target is found by looking that name up in the detected anchor row —
 * never by index, so column additions, removals and reorders survive.
 */
export interface UserTemplate {
  id: string;
  name: string;
  /** Normalized header texts of the anchor row, used as the fingerprint. */
  headers: string[];
  /** Target -> normalized header NAME within the anchor row. */
  columns: {
    date: string;
    withdrawal: string;
    deposit: string;
    balance?: string;
    comment?: string;
    serial?: string;
  };
  createdAt: number;
}

const KEY = "bankImportTemplates";

export async function loadTemplates(api: { storage: { get(key: string): Promise<string | null> } }): Promise<UserTemplate[]> {
  const raw = await api.storage.get(KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as UserTemplate[]) : [];
  } catch {
    return [];
  }
}

export async function saveTemplates(
  api: { storage: { set(key: string, value: string): Promise<void> } },
  templates: UserTemplate[],
): Promise<void> {
  await api.storage.set(KEY, JSON.stringify(templates));
}

/** Anchor + column indexes for a template, found by name in the sheet. */
export interface ResolvedTemplate {
  headerIndex: number;
  columns: {
    date: number;
    withdrawal: number;
    deposit: number;
    balance: number | null;
    comment: number | null;
    serial: number | null;
  };
}

export function resolveTemplateColumns(
  template: UserTemplate,
  grid: unknown[][],
): ResolvedTemplate | null {
  const signature = template.headers.filter(Boolean).map(normalizeHeader);
  for (let i = 0; i < Math.min(grid.length, 300); i += 1) {
    const cells = (grid[i] ?? []).map((c) => normalizeHeader(String(c ?? "")));
    if (!cells.filter(Boolean).length) continue;
    const present = (name: string): boolean =>
      cells.includes(name) ||
      (name.length >= 4 && cells.some((cell) => cell.length >= 4 && name.includes(cell)));
    if (!signature.every((name) => !name || present(name))) continue;
    const indexOf = (name: string | undefined): number => {
      if (!name) return -1;
      const wanted = normalizeHeader(name);
      const exact = cells.indexOf(wanted);
      if (exact >= 0) return exact;
      return wanted.length >= 4 ? cells.findIndex((cell) => cell.length >= 4 && wanted.includes(cell)) : -1;
    };
    const date = indexOf(template.columns.date);
    const withdrawal = indexOf(template.columns.withdrawal);
    const deposit = indexOf(template.columns.deposit);
    if (date < 0 || withdrawal < 0 || deposit < 0) continue;
    return {
      headerIndex: i,
      columns: {
        date,
        withdrawal,
        deposit,
        balance: indexOf(template.columns.balance),
        comment: indexOf(template.columns.comment),
        serial: indexOf(template.columns.serial),
      },
    };
  }
  return null;
}
