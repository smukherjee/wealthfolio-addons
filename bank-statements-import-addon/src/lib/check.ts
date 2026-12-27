// Checks the rows against the account and with Wealthfolio, before an import.
import type { ActivityDetails, ActivityImport } from "@wealthfolio/addon-sdk";
import { toImport, validateDraft, hasMessages, type Draft, type Messages } from "./drafts.ts";
import { directionOf, matchStored, type StoredRow } from "./duplicates.ts";

export interface CheckApi {
  getAll(accountId?: string): Promise<ActivityDetails[]>;
  checkImport(activities: ActivityImport[]): Promise<ActivityImport[]>;
}

/** Wealthfolio's field names, as the grid's columns. */
const COLUMN_OF: Record<string, string> = { date: "activityDate", activityDate: "activityDate" };
/** A reference is shared by a payment and its reversal, rarely by more rows. */
const MAX_ID_ROUNDS = 5;

export function storedRow(activity: ActivityDetails): StoredRow | undefined {
  const direction = directionOf(activity.activityType);
  if (!direction || activity.status === "VOID") return undefined;
  const text = activity.description || activity.comment || "";
  // Earlier versions wrote "Row 12" for a row whose narration column was not mapped.
  return {
    id: activity.id,
    date: String(activity.date).slice(0, 10),
    direction,
    amount: Math.abs(Number(activity.amount ?? 0)),
    text: /^Row \d+$/.test(text) ? "" : text,
  };
}

const asColumns = (messages: Record<string, string[]> | undefined): Messages =>
  Object.fromEntries(Object.entries(messages ?? {}).map(([field, list]) => [COLUMN_OF[field] ?? field, list]));

const mergeMessages = (a: Messages, b: Messages): Messages => {
  const merged: Messages = { ...a };
  for (const [column, list] of Object.entries(b)) merged[column] = [...(merged[column] ?? []), ...list];
  return merged;
};

/** Validates every row that is not skipped and marks those the account already has. */
export async function checkDrafts(api: CheckApi, input: Draft[], today: string): Promise<Draft[]> {
  const drafts = input.map((draft) => {
    if (draft.status === "skipped") return draft;
    return { ...validateDraft(draft, today), forceImport: draft.forceImport };
  });
  const checked = drafts.filter((draft) => draft.status !== "skipped" && draft.status !== "error");
  if (checked.length === 0) return drafts;

  const storedById = new Map<string, StoredRow>();
  const matched = new Map<number, ReturnType<typeof matchStored>[number]>();
  for (const accountId of new Set(checked.map((draft) => draft.accountId))) {
    const stored = (await api.getAll(accountId)).flatMap((activity) => storedRow(activity) ?? []);
    for (const row of stored) storedById.set(row.id, row);
    const rows = checked.filter((draft) => draft.accountId === accountId);
    const matches = matchStored(rows.map(asCandidate), stored);
    rows.forEach((draft, i) => matched.set(draft.rowIndex, matches[i]));
  }

  // Wealthfolio goes by the ID alone, and a payment and its reversal can share a
  // bank reference. When the row it found is not this one, a new ID keeps both.
  const results = new Map<number, ActivityImport>();
  const usedIds = new Set(drafts.map((draft) => draft.sourceRecordId));
  let pending = checked;
  for (let round = 0; pending.length > 0; round += 1) {
    const answers = await api.checkImport(pending.map((draft) => ({ ...toImport(draft), forceImport: undefined })));
    const again: Draft[] = [];
    pending.forEach((draft, i) => {
      const answer = answers.find((a) => a.lineNumber === draft.rowIndex + 1) ?? answers[i];
      results.set(draft.rowIndex, answer);
      const found = answer?.duplicateOfId ? storedById.get(answer.duplicateOfId) : undefined;
      if (!found || matched.get(draft.rowIndex)?.certainty === "duplicate" || round >= MAX_ID_ROUNDS) return;
      const { direction, amount } = asCandidate(draft);
      if (found.direction === direction && Math.abs(found.amount - amount) < 0.005) return;
      const base = draft.sourceRecordId.replace(/#\d+$/, "");
      let n = 2;
      while (usedIds.has(`${base}#${n}`)) n += 1;
      draft.sourceRecordId = `${base}#${n}`;
      usedIds.add(draft.sourceRecordId);
      again.push(draft);
    });
    pending = again;
  }

  return drafts.map((draft) => {
    const answer = results.get(draft.rowIndex);
    if (draft.status === "skipped" || draft.status === "error" || !answer) return draft;
    const match = matched.get(draft.rowIndex);
    const errors = mergeMessages(draft.errors, asColumns(answer.errors));
    const { _duplicate: _, ...hostWarnings } = asColumns(answer.warnings);
    let warnings = mergeMessages(draft.warnings, hostWarnings);
    if (!answer.isValid && !hasMessages(errors)) errors._import = ["Wealthfolio can't import this row."];
    if (hasMessages(errors)) return { ...draft, errors, warnings, status: "error", forceImport: undefined };

    const byLine = answer.duplicateOfLineNumber;
    if (match?.certainty === "duplicate" || answer.duplicateOfId || typeof byLine === "number") {
      return {
        ...draft,
        warnings,
        status: "duplicate",
        duplicateOfId: match?.certainty === "duplicate" ? match.id : answer.duplicateOfId,
        duplicateOfLine: byLine,
        duplicateMessage:
          match?.certainty === "duplicate"
            ? match.message
            : typeof byLine === "number"
              ? `Duplicate of line ${byLine} in this import batch`
              : "Duplicate of an existing activity in your portfolio",
      };
    }
    if (match) warnings = mergeMessages(warnings, { _duplicate: [match.message] });
    return { ...draft, warnings, status: hasMessages(warnings) ? "warning" : "valid", forceImport: undefined };
  });
}

function asCandidate(draft: Draft) {
  return {
    date: draft.activityDate.slice(0, 10),
    direction: directionOf(draft.activityType) ?? "out",
    amount: Number(draft.amount),
    text: draft.description,
  } as const;
}
