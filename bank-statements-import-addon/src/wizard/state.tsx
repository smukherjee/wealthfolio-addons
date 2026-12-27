// The wizard's state, shared by its steps.
import { useQuery } from "@tanstack/react-query";
import type { Account, AddonContext } from "@wealthfolio/addon-sdk";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { checkDrafts } from "../lib/check.ts";
import type { DateFormat } from "../lib/dates.ts";
import { detectLayout, guessLayout } from "../lib/detect.ts";
import { countDrafts, draftsFrom, editDraft, validateDraft, type Draft } from "../lib/drafts.ts";
import { parseStatement, type ColumnMap, type ParsedStatement, type StatementField } from "../lib/engine.ts";
import { BUILTIN_PROFILES } from "../lib/profiles.ts";
import { readStatementFile, splitDelimited, type Delimiter, type StatementFile } from "../lib/read.ts";
import { hasRequiredColumns, loadTemplates, saveTemplates, templateFrom, type UserTemplate } from "../lib/templates.ts";

export type WizardStepId = "upload" | "mapping" | "review" | "confirm" | "result";

export interface ParseConfig {
  hasHeaderRow: boolean;
  skipTopRows: number;
  skipBottomRows: number;
  delimiter: Delimiter;
  dateFormat: DateFormat;
}

export interface ImportOutcome {
  imported: number;
  duplicates: number;
  skipped: number;
  total: number;
}

const DEFAULT_CONFIG: ParseConfig = {
  hasHeaderRow: true,
  skipTopRows: 0,
  skipBottomRows: 0,
  delimiter: "auto",
  dateFormat: "auto",
};

/** Kept since 0.1.0. */
const LAST_ACCOUNT_KEY = "bankLastAccountId";
const NO_ACCOUNTS: Account[] = [];

export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Today where the user is, as an ISO date. */
function todayIso(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Accounts a statement can go into: open ones that record transactions. */
export const canImportTo = (account: Account): boolean =>
  account.isActive && !account.isArchived && account.trackingMode !== "HOLDINGS";

function useWizardState(ctx: AddonContext) {
  const { api } = ctx;
  const [step, setStep] = useState<WizardStepId>("upload");
  const [today] = useState(todayIso);

  // ── Account ────────────────────────────────────────────────────────────────
  const accountsQuery = useQuery({ queryKey: ["accounts", "bank-import"], queryFn: () => api.accounts.getAll() });
  const accounts = useMemo(() => (accountsQuery.data ?? NO_ACCOUNTS).filter(canImportTo), [accountsQuery.data]);
  const [accountId, setAccountId] = useState("");
  const account = accounts.find((a) => a.id === accountId);
  useEffect(() => {
    let left = false;
    void api.storage.get(LAST_ACCOUNT_KEY).then((stored) => {
      if (!left && stored) setAccountId((current) => current || stored);
    });
    return () => {
      left = true;
    };
  }, [api]);
  const chooseAccount = useCallback(
    (id: string) => {
      setAccountId(id);
      void api.storage.set(LAST_ACCOUNT_KEY, id);
    },
    [api],
  );
  const createAccount = useCallback(
    async (name: string) => {
      const created = await api.accounts.create({ name, accountType: "CASH", currency: "INR", isDefault: false, isActive: true, trackingMode: "TRANSACTIONS" });
      await accountsQuery.refetch();
      chooseAccount(created.id);
    },
    [api, accountsQuery, chooseAccount],
  );

  // ── File, layout and columns ───────────────────────────────────────────────
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState<StatementFile | null>(null);
  const [isReading, setIsReading] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [layoutError, setLayoutError] = useState<string | null>(null);
  const [config, setConfig] = useState(DEFAULT_CONFIG);
  const [columns, setColumns] = useState<ColumnMap>({});
  const [templates, setTemplates] = useState<UserTemplate[]>([]);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [excluded, setExcluded] = useState<ReadonlySet<number>>(new Set());
  const latestRead = useRef(0);
  useEffect(() => void loadTemplates(api.storage).then(setTemplates), [api]);

  const grid = useMemo(() => {
    if (!source) return [];
    if (source.text === undefined || config.delimiter === "auto") return source.grid;
    return splitDelimited(source.text, config.delimiter);
  }, [source, config.delimiter]);

  const headers = useMemo(() => {
    const top = grid.slice(config.skipTopRows, config.skipTopRows + 50);
    const width = Math.max(0, ...top.map((row) => row.length));
    const names = config.hasHeaderRow ? (grid[config.skipTopRows] ?? []) : [];
    return Array.from({ length: width }, (_, i) => names[i]?.trim() || `Column ${i + 1}`);
  }, [grid, config.skipTopRows, config.hasHeaderRow]);
  const dataStart = config.skipTopRows + (config.hasHeaderRow ? 1 : 0);
  const dataEnd = Math.max(dataStart, grid.length - config.skipBottomRows);

  /** Finds the header row and columns: of one template, or of whatever fits. */
  const applyLayout = useCallback((onGrid: string[][], known: UserTemplate[], id: string | null) => {
    const found = detectLayout(
      onGrid,
      BUILTIN_PROFILES.filter((profile) => !id || profile.id === id),
      known.filter((template) => !id || template.id === id),
    );
    const guess = found ?? guessLayout(onGrid);
    setTemplateId(found?.id ?? null);
    setColumns(guess.columns);
    setConfig((current) => ({ ...current, hasHeaderRow: true, skipTopRows: guess.headerRow }));
    setExcluded(new Set());
    setLayoutError(
      found
        ? null
        : id
          ? "This file doesn't have the columns of that format. Choose another, or map the columns in the next step."
          : "No built-in format matches this file. Check the header row below, then map the columns in the next step.",
    );
  }, []);

  const chooseFile = useCallback(
    async (next: File | null) => {
      const ticket = ++latestRead.current;
      // A format picked before the file is tried first.
      const picked = source ? null : templateId;
      setFile(next);
      setSource(null);
      setFileError(null);
      setLayoutError(null);
      setTemplateId(null);
      setColumns({});
      setExcluded(new Set());
      setConfig(DEFAULT_CONFIG);
      setIsReading(!!next);
      if (!next) return;
      try {
        const [read, known] = await Promise.all([readStatementFile(next), loadTemplates(api.storage)]);
        if (ticket !== latestRead.current) return;
        setSource(read);
        setTemplates(known);
        applyLayout(read.grid, known, picked);
      } catch (error) {
        if (ticket !== latestRead.current) return;
        setFileError(messageOf(error));
        api.logger.error("A statement file could not be read");
      } finally {
        if (ticket === latestRead.current) setIsReading(false);
      }
    },
    [api, applyLayout, source, templateId],
  );

  const chooseTemplate = useCallback(
    (id: string | null) => {
      if (grid.length) applyLayout(grid, templates, id);
      else setTemplateId(id);
    },
    [applyLayout, grid, templates],
  );
  const updateConfig = useCallback((updates: Partial<ParseConfig>) => {
    setConfig((current) => ({ ...current, ...updates }));
    if ("skipTopRows" in updates || "delimiter" in updates || "hasHeaderRow" in updates) setExcluded(new Set());
  }, []);
  const mapColumn = useCallback((field: StatementField, index: number | undefined) => {
    setColumns((current) => {
      const next = { ...current };
      if (index === undefined) delete next[field];
      else next[field] = index;
      return next;
    });
  }, []);

  // ── Templates ──────────────────────────────────────────────────────────────
  const userTemplate = templates.find((template) => template.id === templateId);
  const profile = BUILTIN_PROFILES.find((candidate) => candidate.id === templateId);
  const fold = profile?.fold ?? userTemplate?.layout?.fold ?? false;
  const upiTailId = profile?.upiTailId ?? userTemplate?.layout?.upiTailId ?? false;
  const storeTemplates = useCallback(
    async (next: UserTemplate[], selected: string | null) => {
      await saveTemplates(api.storage, next);
      setTemplates(next);
      setTemplateId(selected);
    },
    [api],
  );
  const saveTemplate = useCallback(
    async (name: string, asNew: boolean) => {
      const id = !asNew && userTemplate ? userTemplate.id : `tpl-${Date.now()}`;
      const template = templateFrom(id, name.trim(), grid, config.skipTopRows, columns, { fold, upiTailId });
      await storeTemplates([...templates.filter((t) => t.id !== id), template], id);
    },
    [columns, config.skipTopRows, fold, grid, storeTemplates, templates, upiTailId, userTemplate],
  );
  const deleteTemplate = useCallback(
    () => storeTemplates(templates.filter((t) => t.id !== templateId), null),
    [storeTemplates, templates, templateId],
  );

  // ── Statement ──────────────────────────────────────────────────────────────
  const isMapped = hasRequiredColumns(columns);
  const statement = useMemo((): ParsedStatement | null => {
    if (!isMapped || grid.length === 0) return null;
    return parseStatement(grid, columns, {
      startRow: dataStart,
      endRow: dataEnd,
      fold,
      upiTailId,
      dateFormat: config.dateFormat,
      today,
    });
  }, [isMapped, grid, columns, dataStart, dataEnd, fold, upiTailId, config.dateFormat, today]);
  const includedCount = statement ? statement.rows.filter((row) => !excluded.has(row.line)).length : 0;
  const setIncluded = useCallback((lines: number[], included: boolean) => {
    setExcluded((current) => {
      const next = new Set(current);
      for (const line of lines) {
        if (included) next.delete(line);
        else next.add(line);
      }
      return next;
    });
  }, []);

  // ── Review ─────────────────────────────────────────────────────────────────
  const [drafts, setDrafts] = useState<Draft[]>([]);
  // Edits raise the revision; a check notes the one it saw.
  const [revision, setRevision] = useState(0);
  const [checkedRevision, setCheckedRevision] = useState<number | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<Set<string>>(new Set());
  const reviewed = useRef<{ statement: ParsedStatement; excluded: ReadonlySet<number>; accountId: string } | null>(null);
  const latestCheck = useRef(0);

  /** Checks the rows; answers with them, or null when the check failed or is out of date. */
  const check = useCallback(
    async (rows: Draft[], atRevision: number): Promise<Draft[] | null> => {
      const ticket = ++latestCheck.current;
      setIsChecking(true);
      setCheckError(null);
      try {
        const result = await checkDrafts(api.activities, rows, today);
        if (ticket !== latestCheck.current) return null;
        setDrafts(result);
        setCheckedRevision(atRevision);
        return result;
      } catch (error) {
        if (ticket !== latestCheck.current) return null;
        setCheckError(messageOf(error));
        api.logger.error("The check before a bank statement import failed");
        return null;
      } finally {
        if (ticket === latestCheck.current) setIsChecking(false);
      }
    },
    [api, today],
  );
  const revalidate = useCallback(() => check(drafts, revision), [check, drafts, revision]);

  const openReview = useCallback(() => {
    if (!statement || !account) return;
    setStep("review");
    const last = reviewed.current;
    // Going back without changing anything keeps the edits.
    if (last && last.statement === statement && last.excluded === excluded && last.accountId === accountId) return;
    reviewed.current = { statement, excluded, accountId };
    const rows = draftsFrom(statement.rows, account, excluded, today);
    setDrafts(rows);
    setStatusFilter(new Set());
    setRevision(revision + 1);
    void check(rows, revision + 1);
  }, [account, accountId, check, excluded, revision, statement, today]);

  const changeDrafts = useCallback((rowIndexes: number[], change: (draft: Draft) => Draft, outdates = true) => {
    const chosen = new Set(rowIndexes);
    setDrafts((current) => current.map((draft) => (chosen.has(draft.rowIndex) ? change(draft) : draft)));
    if (outdates) setRevision((current) => current + 1);
  }, []);
  const editRows = useCallback(
    (rowIndexes: number[], updates: Partial<Draft>) => {
      // The payee and the note don't affect the check.
      const outdates = Object.keys(updates).some((key) => key !== "payee" && key !== "comment");
      changeDrafts(rowIndexes, (draft) => (outdates ? editDraft(draft, updates, today) : { ...draft, ...updates }), outdates);
    },
    [changeDrafts, today],
  );
  const skipRows = useCallback(
    (rowIndexes: number[]) =>
      changeDrafts(rowIndexes, (draft) => ({ ...draft, status: "skipped", skipReason: "Manual", forceImport: undefined }), false),
    [changeDrafts],
  );
  const unskipRows = useCallback(
    (rowIndexes: number[]) => {
      const skipped = rowIndexes.filter((i) => drafts.some((draft) => draft.rowIndex === i && draft.status === "skipped"));
      if (skipped.length) changeDrafts(skipped, (draft) => validateDraft(draft, today));
    },
    [changeDrafts, drafts, today],
  );
  const forceRows = useCallback(
    (rowIndexes: number[]) =>
      changeDrafts(rowIndexes, (draft) => (draft.status === "duplicate" ? { ...draft, forceImport: true } : draft), false),
    [changeDrafts],
  );
  const counts = useMemo(() => countDrafts(drafts), [drafts]);

  // ── Import ─────────────────────────────────────────────────────────────────
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);
  const reset = useCallback(() => {
    latestCheck.current += 1;
    reviewed.current = null;
    void chooseFile(null);
    setDrafts([]);
    setCheckedRevision(null);
    setIsChecking(false);
    setCheckError(null);
    setStatusFilter(new Set());
    setOutcome(null);
    setStep("upload");
  }, [chooseFile]);

  return {
    ctx,
    step,
    setStep,
    today,
    accounts,
    accountsLoading: accountsQuery.isLoading,
    accountsError: accountsQuery.error,
    account,
    accountId,
    chooseAccount,
    createAccount,
    file,
    source,
    chooseFile,
    isReading,
    fileError,
    layoutError,
    config,
    updateConfig,
    grid,
    headers,
    dataStart,
    dataEnd,
    columns,
    mapColumn,
    templates,
    templateId,
    userTemplate,
    chooseTemplate,
    saveTemplate,
    deleteTemplate,
    isMapped,
    statement,
    excluded,
    includedCount,
    setIncluded,
    drafts,
    setDrafts,
    counts,
    isStale: checkedRevision !== revision,
    outdateCheck: useCallback(() => setCheckedRevision(null), []),
    isChecking,
    checkError,
    revalidate,
    openReview,
    editRows,
    skipRows,
    unskipRows,
    forceRows,
    statusFilter,
    setStatusFilter,
    outcome,
    setOutcome,
    reset,
  };
}

export type Wizard = ReturnType<typeof useWizardState>;
const WizardContext = createContext<Wizard | null>(null);

export function WizardProvider({ ctx, children }: { ctx: AddonContext; children: ReactNode }) {
  return <WizardContext.Provider value={useWizardState(ctx)}>{children}</WizardContext.Provider>;
}

export function useWizard(): Wizard {
  const wizard = useContext(WizardContext);
  if (!wizard) throw new Error("useWizard needs a WizardProvider");
  return wizard;
}
