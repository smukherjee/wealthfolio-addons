import { normalizeHeader } from "./engine";
import type { UserTemplate } from "./templates";

/**
 * Detection anchors on header NAMES wherever they sit in the sheet: every
 * non-empty row of the first 100 is scored against each builtin profile's
 * candidate names and each saved template's stored header signature, and the
 * earliest best match wins. Position is derived at runtime, never stored.
 */
export interface Detection {
  kind: "profile" | "template";
  id: string;
  label: string;
  hint: string;
  headerIndex: number;
  /** Matched header names over the profile's total vocabulary. */
  score: number;
  maxScore: number;
}

interface ProfileVocab {
  id: string;
  label: string;
  hint: string;
  date: string[];
  withdrawal: string[];
  deposit: string[];
  balance?: string[];
  comment: string[];
  serial?: string[];
}

const MANDATORY = (profile: ProfileVocab): string[] => [
  ...profile.date.slice(0, 1),
  ...profile.withdrawal.slice(0, 1),
  ...profile.deposit.slice(0, 1),
];

const normalizeRow = (row: unknown[]): string[] =>
  (row ?? []).map((cell) => normalizeHeader(String(cell ?? "")));

/** A builtin profile score for one row: how many of its vocabulary names appear. */
function profileScoreRow(profile: ProfileVocab, cells: string[]): { score: number; max: number } {
  const targets: string[][] = [
    profile.date,
    profile.withdrawal,
    profile.deposit,
    ...(profile.balance ? [profile.balance] : []),
    profile.comment,
    ...(profile.serial ? [profile.serial] : []),
  ];
  let score = 0;
  let max = 0;
  for (const candidates of targets) {
    max += 1;
    if (candidates.some((name) => cells.includes(name))) score += 1;
  }
  return { score, max };
}

function templateScoreRow(template: UserTemplate, cells: string[]): number {
  const signature = template.headers.filter(Boolean);
  if (!signature.length) return 0;
  let hits = 0;
  for (const name of signature) {
    if (cells.includes(name)) hits += 1;
  }
  // Fraction of the anchor signature present in this row.
  return hits / signature.length;
}

export function detectLayout(
  grid: unknown[][],
  profiles: ProfileVocab[],
  templates: UserTemplate[],
): Detection | null {
  let best: Detection | null = null;
  for (let i = 0; i < Math.min(grid.length, 100); i += 1) {
    const cells = normalizeRow(grid[i] ?? []);
    if (!cells.filter(Boolean).length) continue;
    for (const profile of profiles) {
      const { score, max } = profileScoreRow(profile, cells);
      const mandatory = MANDATORY(profile).every((name) => cells.includes(name));
      if (!mandatory || score < max - 1) continue;
      const candidate: Detection = {
        kind: "profile",
        id: profile.id,
        label: profile.label,
        hint: profile.hint,
        headerIndex: i,
        score,
        maxScore: max,
      };
      if (!best || candidate.score > best.score || (candidate.score === best.score && best.kind === "template")) {
        best = candidate;
      }
    }
    for (const template of templates) {
      const ratio = templateScoreRow(template, cells);
      if (ratio < 0.8) continue;
      const mandatoryNamed = [template.columns.date, template.columns.withdrawal, template.columns.deposit]
        .every((name) => cells.includes(normalizeHeader(name)));
      if (!mandatoryNamed) continue;
      const candidate: Detection = {
        kind: "template",
        id: template.id,
        label: template.name,
        hint: "Saved layout",
        headerIndex: i,
        score: Math.round(ratio * 100),
        maxScore: 100,
      };
      if (!best || candidate.score >= best.score * 0.9) best = candidate;
      continue;
    }
  }
  return best;
}

/** Column indexes for the detected profile, resolved from the anchor row's names. */
export function resolveProfileColumns(
  profile: ProfileVocab,
  grid: unknown[][],
  headerIndex: number,
): {
  date: number;
  withdrawal: number;
  deposit: number;
  balance: number | null;
  comment: number | null;
  serial: number | null;
} | null {
  const cells = normalizeRow(grid[headerIndex] ?? []);
  const idx = (names: string[]): number => {
    for (const name of names) {
      const i = cells.indexOf(name);
      if (i >= 0) return i;
    }
    return -1;
  };
  const date = idx(profile.date);
  const withdrawal = idx(profile.withdrawal);
  const deposit = idx(profile.deposit);
  if (date < 0 || withdrawal < 0 || deposit < 0) return null;
  return {
    date,
    withdrawal,
    deposit,
    balance: profile.balance ? idx(profile.balance) : null,
    comment: idx(profile.comment),
    serial: profile.serial ? idx(profile.serial) : null,
  };
}
