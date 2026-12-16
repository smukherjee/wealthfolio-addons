import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import type { ActivityImport, AddonContext, ImportActivitiesResult } from "@wealthfolio/addon-sdk";
import { parseBankGrid, readStatementGrid, normalizeHeader, type ParsedStatement } from "../lib/engine";
import { detectLayout, resolveProfileColumns, type Detection } from "../lib/detect";
import { BUILTIN_PROFILES } from "../lib/profiles";
import {
  loadTemplates,
  saveTemplates,
  resolveTemplateColumns,
  type UserTemplate,
} from "../lib/templates";

const PRESET_CURRENCY = "INR";

const money = (value: number): string =>
  `₹${value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const styles: Record<string, CSSProperties> = {
  page: { maxWidth: 1080, margin: "0 auto", padding: "24px 16px", color: "inherit" },
  titleRow: { display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 },
  title: { fontSize: 24, fontWeight: 700 },
  hint: { fontSize: 13, opacity: 0.7 },
  cancel: { fontSize: 13, cursor: "pointer", background: "transparent", border: "none", color: "inherit" },
  stepBar: {
    display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
    border: "1px solid rgba(128,128,128,0.22)", borderRadius: 12, padding: "14px 10px", marginBottom: 18,
  },
  stepDot: {
    width: 30, height: 30, borderRadius: 999, display: "flex", alignItems: "center", justifyContent: "center",
    fontSize: 13, fontWeight: 700, border: "1.5px solid rgba(128,128,128,0.45)", color: "rgba(128,128,128,0.9)",
  },
  stepDotActive: { background: "#1a1a19", color: "white", borderColor: "#1a1a19" },
  stepDotDone: { background: "rgba(34,197,94,0.15)", borderColor: "rgba(34,197,94,0.6)" },
  stepLine: { width: 42, height: 1.5, background: "rgba(128,128,128,0.35)" },
  stepLabel: { fontSize: 12, opacity: 0.75, marginLeft: 4 },
  card: {
    border: "1px solid rgba(128,128,128,0.22)", borderRadius: 12, padding: 16,
    background: "rgba(128,128,128,0.05)", marginBottom: 0,
  },
  cardLabel: { fontSize: 13, fontWeight: 600, marginBottom: 10 },
  cardHint: { fontSize: 11, opacity: 0.6 },
  grid2: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 },
  section: {
    border: "1px solid rgba(128,128,128,0.25)", borderRadius: 12, padding: 16, marginBottom: 16,
  },
  sectionTitle: { fontSize: 14, fontWeight: 600, margin: "0 0 10px" },
  subText: { fontSize: 13, opacity: 0.85, margin: "4px 0" },
  accountRow: { display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" },
  select: {
    padding: "8px 12px", borderRadius: 10, border: "1px solid rgba(128,128,128,0.4)",
    background: "transparent", color: "inherit", minWidth: 240, fontSize: 13,
  },
  input: {
    padding: "8px 12px", borderRadius: 10, border: "1px solid rgba(128,128,128,0.4)",
    background: "transparent", color: "inherit", fontSize: 13,
  },
  button: {
    padding: "8px 16px", borderRadius: 10, border: "1px solid rgba(128,128,128,0.4)",
    cursor: "pointer", background: "transparent", color: "inherit", fontWeight: 600, fontSize: 13,
  },
  miniButton: {
    fontSize: 11, padding: "2px 8px", cursor: "pointer",
    border: "1px solid rgba(128,128,128,0.4)", borderRadius: 6, background: "transparent", color: "inherit",
  },
  primaryButton: { padding: "10px 18px", borderRadius: 10, border: "none", cursor: "pointer", fontWeight: 700 },
  disabledButton: { opacity: 0.45, cursor: "default" },
  statsRow: { display: "flex", gap: 24, flexWrap: "wrap", fontSize: 13, marginBottom: 10, opacity: 0.85 },
  table: { width: "100%", borderCollapse: "collapse", fontSize: 13 },
  th: { textAlign: "left", padding: "6px 10px", borderBottom: "1px solid rgba(128,128,128,0.4)", opacity: 0.7, fontWeight: 600 },
  td: { padding: "6px 10px", borderBottom: "1px solid rgba(128,128,128,0.15)", verticalAlign: "top" },
  dayHeader: {
    padding: "6px 10px", fontSize: 12, fontWeight: 700, opacity: 0.85,
    background: "rgba(128,128,128,0.08)",
  },
  banner: { borderRadius: 10, padding: "10px 14px", marginBottom: 12, fontSize: 13, whiteSpace: "pre-wrap" },
  errorBanner: { background: "rgba(220,38,38,0.12)", border: "1px solid rgba(220,38,38,0.4)" },
  warnBanner: { background: "rgba(234,179,8,0.12)", border: "1px solid rgba(234,179,8,0.4)" },
  okBanner: { background: "rgba(22,163,74,0.12)", border: "1px solid rgba(22,163,74,0.4)" },
  chip: { fontSize: 12, padding: "2px 8px", borderRadius: 999, display: "inline-block" },
  chipWithdrawal: { background: "rgba(220,38,38,0.14)", color: "#dc2626" },
  chipDeposit: { background: "rgba(101,146,48,0.18)", color: "#4d7c0f" },
  chipDup: { background: "rgba(234,179,8,0.16)", color: "#b45309" },
  chipOk: { background: "rgba(22,163,74,0.16)", color: "#16a34a" },
  chipBad: { background: "rgba(220,38,38,0.14)", color: "#dc2626" },
  statusCard: {
    flex: 1, minWidth: 200, border: "1px solid rgba(128,128,128,0.3)", borderRadius: 10,
    padding: "10px 14px", display: "flex", gap: 10, alignItems: "center", fontSize: 13,
  },
  statusOk: { background: "rgba(101,146,48,0.10)" },
  statusBad: { background: "rgba(220,38,38,0.08)" },
  fileCard: { border: "1px solid rgba(128,128,128,0.22)", borderRadius: 12, padding: "18px 16px", textAlign: "center" },
  fileIcon: {
    width: 42, height: 42, borderRadius: 999, margin: "0 auto 8px", fontSize: 18,
    display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(234,179,8,0.12)",
  },
  footerRow: { display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 16 },
  fieldRowReq: { fontWeight: 700 },
  miniSelect: {
    padding: "4px 8px", borderRadius: 8, border: "1px solid rgba(128,128,128,0.4)", background: "transparent", color: "inherit", fontSize: 12, maxWidth: 260,
  },
};

/** Mapping targets shown on the Mapping step, host-wizard style: one row each. */
type MappingTargetKey = "date" | "withdrawal" | "deposit" | "balance" | "comment" | "serial";
const MAPPING_FIELDS: Array<{ key: MappingTargetKey; label: string; required: boolean }> = [
  { key: "date", label: "date", required: true },
  { key: "withdrawal", label: "debit", required: true },
  { key: "deposit", label: "credit", required: true },
  { key: "balance", label: "balance", required: false },
  { key: "comment", label: "narration", required: false },
  { key: "serial", label: "ref no", required: false },
];

const dayLabel = (iso: string): string => {
  const parsed = new Date(`${iso}T00:00:00`);
  return Number.isNaN(parsed.getTime())
    ? iso
    : parsed.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short", year: "numeric" });
};

const typePill = (row: ActivityImport): { label: string; style: CSSProperties } => {
  if (row.activityType === "WITHDRAWAL") return { label: "Withdrawal", style: styles.chipWithdrawal };
  if (row.activityType === "DEPOSIT") return { label: "Deposit", style: styles.chipDeposit };
  if (row.duplicateOfId) return { label: "duplicate", style: styles.chipDup };
  if (!row.isValid) return { label: "invalid", style: styles.chipBad };
  return { label: row.activityType, style: styles.chipOk };
};

interface ParsedBundle {
  parsed: ParsedStatement;
  anchorIndex: number;
  targets: Partial<Record<MappingTargetKey, string>>;
}

export function ImportPage({ ctx }: { ctx: AddonContext }) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [grid, setGrid] = useState<unknown[][] | null>(null);
  const [fileName, setFileName] = useState("");
  const [fileSize, setFileSize] = useState(0);
  const [parseError, setParseError] = useState<string | null>(null);
  const [bundle, setBundle] = useState<ParsedBundle | null>(null);
  const [detection, setDetection] = useState<Detection | null>(null);
  const [templates, setTemplates] = useState<UserTemplate[]>([]);
  // Mapping-step state (anchored by header row, columns chosen by NAME).
  const [anchorIndex, setAnchorIndex] = useState<number | null>(null);
  const [targets, setTargets] = useState<Partial<Record<MappingTargetKey, string>>>({});
  const [templateName, setTemplateName] = useState("");
  const [previewMode, setPreviewMode] = useState<"transaction" | "file">("transaction");
  const [step1Preview, setStep1Preview] = useState<"parsed" | "raw">("parsed");
  // Review state.
  const [checked, setChecked] = useState<ActivityImport[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [skipped, setSkipped] = useState<Record<string, boolean>>({});
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportActivitiesResult | null>(null);
  const [resultBanner, setResultBanner] = useState<string | null>(null);
  const [newAccountName, setNewAccountName] = useState("");
  const [selectedId, setSelectedId] = useState("");

  const { data: accounts = [], refetch } = useQuery({
    queryKey: ["bank-accounts"],
    queryFn: () => ctx.api.accounts.getAll(),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    let cancelled = false;
    ctx.api.storage.get("bankLastAccountId").then((stored) => {
      if (!cancelled && stored) setSelectedId(stored);
    });
    return () => {
      cancelled = true;
    };
  }, [ctx]);

  const defaultAccountId = useMemo(() => {
    if (selectedId && accounts.some((a) => a.id === selectedId)) return selectedId;
    const inr = accounts.find(
      (a) =>
        a.currency === PRESET_CURRENCY && a.accountType === "CASH" && a.isActive && !a.isArchived,
    );
    return inr?.id ?? accounts.find((a) => a.currency === PRESET_CURRENCY)?.id ?? "";
  }, [accounts, selectedId]);

  const anchorTexts = useMemo(() => {
    if (!grid || anchorIndex === null) return [];
    return (grid[anchorIndex] ?? []).map((c) => String(c ?? "").trim());
  }, [grid, anchorIndex]);
  /** Turn the current template mapping into an engine parse. */
  const parseFromMapping = (currentGrid: unknown[][], anchor: number, chosen: Partial<Record<MappingTargetKey, string>>, source: string): ParsedStatement | null => {
    const cells = (currentGrid[anchor] ?? []).map((c) => String(c ?? "").trim());
    const indexByName = (name: string | undefined): number => {
      if (!name) return -1;
      const normalized = normalizeHeader(name);
      const exact = cells.findIndex((c) => normalizeHeader(c) === normalized);
      return exact >= 0 ? exact : -1;
    };
    const resolved = {
      date: indexByName(chosen.date),
      withdrawal: indexByName(chosen.withdrawal),
      deposit: indexByName(chosen.deposit),
      balance: chosen.balance ? indexByName(chosen.balance) : null,
      comment: chosen.comment ? indexByName(chosen.comment) : null,
      serial: chosen.serial ? indexByName(chosen.serial) : null,
    };
    if (resolved.date < 0 || (resolved.withdrawal < 0 && resolved.deposit < 0)) return null;
    const profile = BUILTIN_PROFILES.find((p) => detection?.kind === "profile" && p.id === detection.id);
    return parseBankGrid(currentGrid, resolved, {
      sourceLabel: source,
      fold: profile ? profile.fold : false,
      refFromComment: profile ? profile.refFromComment : "none",
      startLine: anchor + 1,
    });
  };

  const onFilePicked = async (file: File | undefined) => {
    if (!file) return;
    setFileName(file.name);
    setFileSize(file.size);
    setParseError(null);
    setBundle(null);
    setDetection(null);
    setChecked(null);
    setImportResult(null);
    setSkipped({});
    try {
      const currentGrid = await readStatementGrid(file);
      setGrid(currentGrid);
      const templateList = await loadTemplates(ctx.api);
      setTemplates(templateList);
      const det = detectLayout(currentGrid, BUILTIN_PROFILES, templateList);
      setDetection(det);
      if (det) {
        const template = det.kind === "template" ? templateList.find((t) => t.id === det.id) : undefined;
        if (det.kind === "template" && template) {
          const resolved = resolveTemplateColumns(template, currentGrid);
          if (resolved) {
            const chosen: Partial<Record<MappingTargetKey, string>> = {
              date: template.columns.date,
              withdrawal: template.columns.withdrawal,
              deposit: template.columns.deposit,
              ...(template.columns.balance ? { balance: template.columns.balance } : {}),
              ...(template.columns.comment ? { comment: template.columns.comment } : {}),
              ...(template.columns.serial ? { serial: template.columns.serial } : {}),
            };
            setAnchorIndex(resolved.headerIndex);
            setTargets(chosen);
            setBundle({
              parsed: parseBankGrid(currentGrid, resolved.columns, {
                sourceLabel: det.label,
                fold: false,
                refFromComment: "none",
                startLine: resolved.headerIndex + 1,
              }),
              anchorIndex: resolved.headerIndex,
              targets: chosen,
            });
            return;
          }
        } else if (det.kind === "profile") {
          const profile = BUILTIN_PROFILES.find((p) => p.id === det.id);
          const columns = profile ? resolveProfileColumns(profile, currentGrid, det.headerIndex) : null;
          if (columns && profile) {
            const nameFor = (idx: number): string | undefined => {
              const text = String((currentGrid[det.headerIndex] ?? [])[idx] ?? "").trim();
              return text || undefined;
            };
            const chosen: Partial<Record<MappingTargetKey, string>> = {
              date: nameFor(columns.date),
              withdrawal: nameFor(columns.withdrawal),
              deposit: nameFor(columns.deposit),
              ...(columns.balance != null && columns.balance >= 0 ? { balance: nameFor(columns.balance) } : {}),
              ...(columns.comment != null && columns.comment >= 0 ? { comment: nameFor(columns.comment) } : {}),
              ...(columns.serial != null && columns.serial >= 0 ? { serial: nameFor(columns.serial) } : {}),
            };
            setAnchorIndex(det.headerIndex);
            setTargets(chosen);
            setBundle({
              parsed: parseBankGrid(currentGrid, columns, {
                sourceLabel: det.label,
                fold: profile.fold,
                refFromComment: profile.refFromComment,
                startLine: det.headerIndex + 1,
              }),
              anchorIndex: det.headerIndex,
              targets: chosen,
            });
            return;
          }
        }
      }
      setParseError(
        "No builtin layout matched. Open the mapping step and anchor the header row to save this layout as a template.",
      );
    } catch (error) {
      setParseError((error as Error).message);
      ctx.api.logger.error(`Parse failed: ${(error as Error).message}`);
    }
  };
  /** Re-parse after the user edits mappings in step 2. */
  const targetsChanged = async (next: Partial<Record<MappingTargetKey, string>>, anchor: number | null) => {
    setTargets(next);
    setChecked(null);
    setImportResult(null);
    if (!grid || anchor === null) return;
    const parsed = parseFromMapping(grid, anchor, next, detection?.label ?? "Custom mapping");
    if (parsed) setBundle({ parsed, anchorIndex: anchor, targets: next });
    else setBundle(null);
  };

  const mappingsComplete = Boolean(
    bundle &&
    anchorIndex !== null &&
    targets.date &&
    (targets.withdrawal || targets.deposit),
  );

  const saveTemplate = async () => {
    if (!grid || anchorIndex === null || !templateName.trim() || !mappingsComplete) return;
    const cells = (grid[anchorIndex] ?? []).map((c) => String(c ?? "").trim());
    const columns = {
      date: targets.date as string,
      withdrawal: targets.withdrawal as string,
      deposit: targets.deposit as string,
      ...(targets.balance ? { balance: targets.balance } : {}),
      ...(targets.comment ? { comment: targets.comment } : {}),
      ...(targets.serial ? { serial: targets.serial } : {}),
    };
    const template: UserTemplate = {
      id: `tpl-${Date.now()}`,
      name: templateName.trim(),
      headers: cells.filter(Boolean).map(normalizeHeader),
      columns,
      createdAt: Date.now(),
    };
    const next = [...templates, template];
    setTemplates(next);
    await saveTemplates(ctx.api, next);
    setTemplateName("");
    setResultBanner(`Saved "${template.name}" — files with this header row map automatically from now on.`);
    void targetsChanged(columns, anchorIndex);
  };

  const deleteTemplate = async (id: string) => {
    const next = templates.filter((t) => t.id !== id);
    setTemplates(next);
    await saveTemplates(ctx.api, next);
  };

  // Step 3 entry: validate on the chosen account; duplicates get flagged by
  // the host (same account+type+date+amount+comment already imported, or the
  // same sourceRecordId), and default to being skipped on import.
  const enterReview = async () => {
    if (!bundle || !defaultAccountId) return;
    setStep(3);
    setChecking(true);
    setResultBanner(null);
    try {
      const withAccount = bundle.parsed.rows.map((row) => ({ ...row, accountId: defaultAccountId }));
      const reviewed = await ctx.api.activities.checkImport(withAccount);
      setChecked(reviewed);
      void ctx.api.storage.set("bankLastAccountId", defaultAccountId);
    } catch (error) {
      setResultBanner(`Validation failed: ${(error as Error).message}`);
      ctx.api.logger.error(`checkImport failed: ${(error as Error).message}`);
    } finally {
      setChecking(false);
    }
  };
  const duplicates = (checked ?? []).filter((r) => r.isValid && r.duplicateOfId);
  const blocked = (checked ?? []).filter((r) => !r.isValid);
  const includeRow = (row: ActivityImport): boolean =>
    skipDuplicates && row.duplicateOfId ? false : !skipped[row.sourceRecordId ?? ""];
  const ready = (checked ?? []).filter((r) => r.isValid && includeRow(r));

  const runImport = async () => {
    if (ready.length === 0 || !bundle) return;
    setImporting(true);
    setResultBanner(null);
    try {
      const result = await ctx.api.activities.import(ready);
      setImportResult(result);
      setStep(4);
      ctx.api.query.invalidateQueries(["activities"]);
      ctx.api.query.invalidateQueries(["holdings"]);
      ctx.api.logger.info(
        `Bank import run ${result.importRunId}: ${result.summary.imported} imported`,
      );
    } catch (error) {
      setResultBanner(`Import failed: ${(error as Error).message}`);
      ctx.api.logger.error(`import failed: ${(error as Error).message}`);
    } finally {
      setImporting(false);
    }
  };

  const createAccount = async () => {
    const name = newAccountName.trim();
    if (!name) return;
    try {
      const account = await ctx.api.accounts.create({
        name,
        accountType: "CASH",
        currency: PRESET_CURRENCY,
        isDefault: false,
        isActive: true,
      });
      setNewAccountName("");
      await refetch();
      setSelectedId(account.id);
    } catch (error) {
      setResultBanner(`Could not create the account: ${(error as Error).message}`);
      ctx.api.logger.error(`Account creation failed: ${(error as Error).message}`);
    }
  };

  const anchorCandidates = useMemo(() => {
    if (!grid) return [];
    const out: number[] = [];
    for (let i = 0; i < Math.min(grid.length, 120); i += 1) {
      const cells = (grid[i] ?? []).filter(
        (c) => c !== null && c !== undefined && String(c).trim() !== "",
      );
      if (cells.length >= 3) out.push(i);
    }
    return out;
  }, [grid]);

  const restart = () => {
    setStep(1);
    setGrid(null);
    setBundle(null);
    setDetection(null);
    setAnchorIndex(null);
    setTargets({});
    setChecked(null);
    setImportResult(null);
    setSkipped({});
    setFileName("");
    setFileSize(0);
    setParseError(null);
    setResultBanner(null);
  };
  return (
    <div style={styles.page}>
      <div style={styles.titleRow}>
        <span style={styles.title}>Import Transactions</span>
        <button style={styles.cancel} type="button" onClick={restart}>
          ✕ Cancel
        </button>
      </div>

      <div style={styles.stepBar}>
        {[
          [1, "Upload"],
          [2, "Mapping"],
          [3, "Review"],
          [4, "Imported"],
        ].map(([num, label], index) => {
          const n = num as number;
          const active = step === n;
          const done = step > n;
          return (
            <span key={n} style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {index > 0 && <span style={styles.stepLine} />}
              <span
                style={{
                  ...styles.stepDot,
                  ...(done ? styles.stepDotDone : {}),
                  ...(active ? styles.stepDotActive : {}),
                }}
                aria-current={active ? "step" : undefined}
              >
                {done ? "✓" : n}
              </span>
              {active && <span style={styles.stepLabel}>{(label as string).toLowerCase()}</span>}
            </span>
          );
        })}
      </div>

      {parseError && <div style={{ ...styles.banner, ...styles.errorBanner }}>{parseError}</div>}
      {resultBanner && <div style={{ ...styles.banner, ...styles.okBanner }}>{resultBanner}</div>}

      {step === 1 && (
        <>
          <div style={styles.grid2}>
            <div style={styles.card}>
              <p style={styles.cardLabel}>01 Select Account</p>
              <select
                style={{ ...styles.select, width: "100%" }}
                value={defaultAccountId}
                onChange={(event) => {
                  setSelectedId(event.target.value);
                  setChecked(null);
                  setImportResult(null);
                }}
              >
                <option value="">Select an account...</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name} ({account.currency}, {account.accountType})
                  </option>
                ))}
              </select>
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <input
                  style={{ ...styles.input, flex: 1 }}
                  placeholder={`Or create a ${PRESET_CURRENCY} cash account named...`}
                  value={newAccountName}
                  onChange={(event) => setNewAccountName(event.target.value)}
                />
                <button
                  style={styles.button}
                  type="button"
                  onClick={() => void createAccount()}
                  disabled={!newAccountName.trim()}
                >
                  Create
                </button>
              </div>
            </div>
            <div style={styles.fileCard}>
              <p style={{ ...styles.cardLabel, textAlign: "center" }}>02 Upload Statement File</p>
              <input
                type="file"
                accept=".csv,.xls,.xlsx,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(event) => void onFilePicked(event.target.files?.[0])}
              />
              {fileName && (
                <div style={{ marginTop: 10, fontSize: 13 }}>
                  {fileName}
                  <div style={styles.cardHint}>
                    {(fileSize / 1024).toFixed(1)} KB
                    {detection ? " · parsed" : ""}
                  </div>
                </div>
              )}
            </div>
          </div>

          {bundle && (
            <div style={styles.section} aria-label="statement preview">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <p style={styles.sectionTitle}>
                  {detection
                    ? `Layout: ${detection.label} — header row at line ${bundle.anchorIndex + 1} (${detection.score}/${detection.maxScore})`
                    : "Preview"}
                  {" "}
                  <span style={styles.cardHint}>{bundle.parsed.transactionCount} data rows</span>
                </p>
                <span style={{ ...styles.chip, ...(step1Preview === "parsed" ? styles.chipOk : styles.chipDup) }}>
                  {step1Preview === "parsed" ? "Parsed" : "Raw File"}
                </span>
              </div>
              <div style={{ display: "flex", gap: 8, margin: "8px 0" }}>
                {(["parsed", "raw"] as const).map((mode) => (
                  <button
                    key={mode}
                    style={{ ...styles.miniButton, ...(step1Preview === mode ? styles.chipOk : {}) }}
                    type="button"
                    onClick={() => setStep1Preview(mode)}
                  >
                    {mode === "parsed" ? "Parsed" : "Raw File"}
                  </button>
                ))}
              </div>
              <table style={styles.table}>
                <thead>
                  <tr>
                    <th style={styles.th}>Date</th>
                    <th style={styles.th}>Type</th>
                    <th style={styles.th}>Comment</th>
                    <th style={styles.th}>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {step1Preview === "parsed"
                    ? (bundle.parsed.rows ?? []).slice(0, 8).map((row, index) => (
                        <tr key={row.sourceRecordId ?? index}>
                          <td style={styles.td}>{typeof row.date === "string" ? row.date : ""}</td>
                          <td style={styles.td}>
                            <span style={{ ...styles.chip, ...typePill(row).style }}>{row.activityType}</span>
                          </td>
                          <td style={styles.td}>{row.comment}</td>
                          <td style={styles.td}>{row.amount} {row.currency}</td>
                        </tr>
                      ))
                    : rawPreview(grid, bundle.anchorIndex).map((cells, index) => (
                        <tr key={index}>
                          {cells.map((cell, cellIndex) => (
                            <td key={cellIndex} style={styles.td}>
                              {String(cell ?? "").trim().slice(0, 24) || "—"}
                            </td>
                          ))}
                        </tr>
                      ))}
                </tbody>
              </table>
              <div style={styles.statsRow} />
              {bundle.parsed.warnings.length > 0 && (
                <div style={{ ...styles.banner, ...styles.warnBanner, marginTop: 8 }}>
                  {bundle.parsed.warnings.slice(0, 4).map((warning) => (
                    <div key={warning}>{warning}</div>
                  ))}
                </div>
              )}
            </div>
          )}
          <div style={styles.footerRow}>
            <button style={styles.button} type="button" onClick={restart}>
              Close
            </button>
            <button
              style={{
                ...styles.primaryButton,
                background: "#1a1a19",
                color: "white",
                ...(!bundle || !defaultAccountId ? styles.disabledButton : {}),
              }}
              type="button"
              onClick={() => setStep(2)}
              disabled={!bundle || !defaultAccountId}
            >
              Configure Mapping →
            </button>
          </div>
        </>
      )}
      {step === 2 && bundle && (
        <div style={styles.section}>
          <div style={styles.accountRow}>
            <input
              style={{ ...styles.input, minWidth: 280 }}
              placeholder="Template Name (e.g. Canara xls statement)"
              value={templateName}
              onChange={(event) => setTemplateName(event.target.value)}
            />
            <button
              style={styles.button}
              type="button"
              onClick={() => void saveTemplate()}
              disabled={!templateName.trim() || !mappingsComplete}
            >
              Save Template
            </button>
            {templates.length > 0 &&
              templates.map((t) => (
                <span key={t.id} style={{ fontSize: 12, opacity: 0.8, marginRight: 8 }}>
                  {t.name}
                  <button
                    style={{ ...styles.miniButton, marginLeft: 4 }}
                    type="button"
                    title="Delete template"
                    onClick={() => void deleteTemplate(t.id)}
                  >
                    ×
                  </button>
                </span>
              ))}
          </div>

          <div style={{ display: "flex", gap: 12, margin: "12px 0", flexWrap: "wrap" }}>
            <div style={{ ...styles.statusCard, ...(mappingsComplete ? styles.statusOk : styles.statusBad) }}>
              <span>Fields</span>
              <span>
                {MAPPING_FIELDS.filter((f) => Boolean(targets[f.key])).length} of{" "}
                {MAPPING_FIELDS.length} mapped
              </span>
              <span style={{ marginLeft: "auto" }}>{mappingsComplete ? "✓" : "!"}</span>
            </div>
            <div style={{ ...styles.statusCard, ...styles.statusOk }}>
              <span>Accounts</span>
              <span>Using selected account for all rows</span>
              <span style={{ marginLeft: "auto" }}>✓</span>
            </div>
          </div>

          <p style={styles.subText}>Anchor row (the table header, wherever it sits in the file)</p>
          <select
            style={{ ...styles.select, marginBottom: 12 }}
            value={anchorIndex ?? ""}
            aria-label="Header row"
            onChange={(event) => {
              const next = event.target.value === "" ? null : Number(event.target.value);
              setAnchorIndex(next);
              setTargets({});
              setChecked(null);
            }}
          >
            <option value="">Header row…</option>
            {anchorCandidates.map((i) => (
              <option key={i} value={i}>
                line {i + 1}: {(grid?.[i] ?? []).filter(Boolean).slice(0, 5).map((c) => String(c).trim().slice(0, 14)).join(" | ")}
              </option>
            ))}
          </select>

          <table style={styles.table} aria-label="field mapping">
            <thead>
              <tr>
                <th style={styles.th}>Field</th>
                <th style={styles.th}>Source column</th>
                <th style={styles.th}>Sample value</th>
              </tr>
            </thead>
            <tbody>
              {MAPPING_FIELDS.map((field) => {
                const sampleCell =
                  targets[field.key] != null && anchorIndex !== null
                    ? (grid?.[Math.min(anchorIndex + 1)] ?? []).find(
                        (_, idx) =>
                          normalizeHeader(String(((grid?.[anchorIndex] ?? [])[idx] ?? ""))) ===
                          normalizeHeader(targets[field.key] as string),
                      )
                    : undefined;
                return (
                  <tr key={field.key}>
                    <td style={{ ...styles.td, ...(field.required ? styles.fieldRowReq : {}) }}>
                      {field.label}
                      {field.required && " *"}
                    </td>
                    <td style={styles.td}>
                      <select
                        style={styles.miniSelect}
                        value={targets[field.key] ?? ""}
                        aria-label={`Source column for ${field.label}`}
                        onChange={(event) =>
                          void targetsChanged(
                            event.target.value === ""
                              ? { ...targets, [field.key]: undefined }
                              : { ...targets, [field.key]: event.target.value },
                            anchorIndex,
                          )
                        }
                      >
                        <option value="">Select column</option>
                        {anchorTexts.filter(Boolean).map((text, idx) => (
                          <option key={idx} value={text}>
                            {text.slice(0, 26)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td style={styles.td}>{String(sampleCell ?? "").trim().slice(0, 30) || "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <div style={{ display: "flex", gap: 8, margin: "12px 0" }}>
            {(["transaction", "file"] as const).map((mode) => (
              <button
                key={mode}
                style={{ ...styles.miniButton, ...(previewMode === mode ? styles.chipOk : {}) }}
                type="button"
                onClick={() => setPreviewMode(mode)}
              >
                {mode === "transaction" ? "Transaction Preview" : "File Preview"}
              </button>
            ))}
          </div>
          <table style={styles.table} aria-label="mapping preview">
            <tbody>
              {previewMode === "transaction"
                ? (bundle.parsed?.rows ?? []).slice(0, 6).map((row, index) => (
                    <tr key={row.sourceRecordId ?? index}>
                      <td style={styles.td}>{typeof row.date === "string" ? row.date : ""}</td>
                      <td style={styles.td}>
                        <span style={{ ...styles.chip, ...typePill(row).style }}>{row.activityType}</span>
                      </td>
                      <td style={styles.td}>{row.comment}</td>
                      <td style={{ ...styles.td, textAlign: "end" }}>{money(Number(row.amount ?? 0))}</td>
                    </tr>
                  ))
                : rawPreview(grid, anchorIndex ?? 0).map((cells, index) => (
                    <tr key={index}>
                      {cells.map((cell, cellIndex) => (
                        <td key={cellIndex} style={styles.td}>
                          {String(cell ?? "").trim().slice(0, 24) || "—"}
                        </td>
                      ))}
                    </tr>
                  ))}
            </tbody>
          </table>

          <div style={styles.footerRow}>
            <button style={styles.button} type="button" onClick={() => setStep(1)}>
              ← Back
            </button>
            <button
              style={{
                ...styles.primaryButton,
                background: mappingsComplete ? "#1a1a19" : "rgba(128,128,128,0.4)",
                color: "white",
                ...(mappingsComplete ? {} : styles.disabledButton),
              }}
              type="button"
              onClick={() => void enterReview()}
              disabled={!mappingsComplete}
            >
              Review Transactions →
            </button>
          </div>
        </div>
      )}
      {step === 3 && (
        <div style={styles.section}>
          <p style={styles.sectionTitle}>3. Review</p>
          {checking && <p style={styles.subText}>Validating with Wealthfolio...</p>}
          {checked && (
            <>
              <div style={styles.statsRow}>
                <span>{ready.length} ready</span>
                <span>{duplicates.length} duplicates (already imported — skipped below)</span>
                <span>{blocked.length} invalid</span>
              </div>
              {duplicates.length > 0 && (
                <div style={{ ...styles.banner, ...styles.warnBanner }}>
                  {`${duplicates.length} row(s) match earlier imports (same account, date, amount) and are skipped by default. Uncheck "skip duplicates" to review them again.`}
                </div>
              )}
              <label style={{ ...styles.subText, display: "inline-flex", gap: 6, alignItems: "center" }}>
                <input
                  type="checkbox"
                  checked={skipDuplicates}
                  onChange={(event) => setSkipDuplicates(event.target.checked)}
                />
                Skip duplicates ({duplicates.length})
              </label>

              <table style={styles.table} aria-label="review rows">
                {(() => {
                  const groups: Array<{ date: string; rows: ActivityImport[] }> = [];
                  for (const row of checked.slice(0, 150)) {
                    const date = typeof row.date === "string" ? row.date : "";
                    const last = groups[groups.length - 1];
                    if (!last || last.date !== date) groups.push({ date, rows: [row] });
                    else last.rows.push(row);
                  }
                  return groups.map((group) => (
                    <tbody key={group.date || "unknown"}>
                      <tr>
                        <td colSpan={5} style={styles.dayHeader}>{group.date ? dayLabel(group.date) : "No date"}</td>
                      </tr>
                      {group.rows.map((row, index) => (
                        <tr key={row.sourceRecordId ?? index}>
                          <td style={styles.td}>
                            <input
                              type="checkbox"
                              aria-label={`Import ${row.comment ?? "row"}`}
                              checked={includeRow(row)}
                              onChange={(event) =>
                                setSkipped((previous) => {
                                  const copy = { ...previous };
                                  if (event.target.checked) delete copy[row.sourceRecordId ?? ""];
                                  else copy[row.sourceRecordId ?? ""] = true;
                                  return copy;
                                })
                              }
                            />
                          </td>
                          <td style={styles.td}>{row.comment}</td>
                          <td style={styles.td}>
                            <span style={{ ...styles.chip, ...typePill(row).style }}>{typePill(row).label}</span>
                          </td>
                          <td style={{ ...styles.td, textAlign: "end" }}>{money(Number(row.amount ?? 0))}</td>
                          <td style={styles.td}>
                            <span style={{ ...styles.chip, ...(row.duplicateOfId ? styles.chipDup : row.isValid ? styles.chipOk : styles.chipBad) }}>
                              {row.duplicateOfId ? "duplicate" : row.isValid ? "ready" : "invalid"}
                            </span>
                            {row.duplicateOfId && (
                              <div style={{ fontSize: 11, opacity: 0.6 }}>{row.duplicateOfId}</div>
                            )}
                            {row.errors &&
                              Object.values(row.errors)
                                .flat()
                                .slice(0, 1)
                                .map((message) => (
                                  <div key={message} style={{ fontSize: 11, color: "#dc2626" }}>
                                    {message}
                                  </div>
                                ))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  ));
                })()}
              </table>
              {(checked ?? []).length > 150 && (
                <p style={styles.subText}>+{(checked ?? []).length - 150} more rows not listed.</p>
              )}
            </>
          )}
          <div style={styles.footerRow}>
            <button style={styles.button} type="button" onClick={() => setStep(2)}>
              ← Back
            </button>
            <button
              style={{
                ...styles.primaryButton,
                background: "#1a1a19",
                color: "white",
                ...(importing || ready.length === 0 ? styles.disabledButton : {}),
              }}
              type="button"
              onClick={() => void runImport()}
              disabled={importing || ready.length === 0}
            >
              {importing ? "Importing..." : `Import ${ready.length} transactions`}
            </button>
          </div>
        </div>
      )}

      {step === 4 && importResult && (
        <div style={styles.section}>
          <p style={styles.sectionTitle}>4. Imported</p>
          <div style={{ ...styles.banner, ...styles.okBanner }}>
            {`Imported ${importResult.summary.imported} of ${importResult.summary.total} rows (skipped ${importResult.summary.skipped}, duplicates ${importResult.summary.duplicates}).`}
          </div>
          <p style={styles.subText}>
            Balance-affecting rows landed in the selected cash account. Re-running the same file is a
            duplicate no-op.
          </p>
          <div style={styles.footerRow}>
            <span />
            <button
              style={{ ...styles.primaryButton, background: "#1a1a19", color: "white" }}
              type="button"
              onClick={restart}
            >
              Import another statement
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** A few first grid rows around the anchor row, for the raw-file preview. */
function rawPreview(grid: unknown[][] | null, anchor: number | null): unknown[][] {
  if (!grid) return [];
  const start = Math.max((anchor ?? 0) - 1, 0);
  return grid.slice(start, start + 8);
}
