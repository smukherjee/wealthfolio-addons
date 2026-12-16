import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import type { ActivityImport, AddonContext } from "@wealthfolio/addon-sdk";
import { parseQifText, type ParsedQif } from "../lib/qif";

const PRESET_CURRENCY = "INR";

const styles: Record<string, CSSProperties> = {
  page: { maxWidth: 860, margin: "0 auto", padding: "24px 16px", color: "inherit" },
  title: { fontSize: 22, fontWeight: 600, marginBottom: 4 },
  hintText: { fontSize: 13, opacity: 0.7, marginBottom: 20 },
  section: {
    border: "1px solid rgba(128,128,128,0.35)",
    borderRadius: 10,
    padding: 16,
    marginBottom: 16,
  },
  sectionTitle: { fontSize: 14, fontWeight: 600, margin: "0 0 10px" },
  accountRow: { display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" },
  select: {
    padding: "6px 10px",
    borderRadius: 8,
    border: "1px solid rgba(128,128,128,0.4)",
    background: "transparent",
    color: "inherit",
    minWidth: 260,
  },
  input: {
    padding: "6px 10px",
    borderRadius: 8,
    border: "1px solid rgba(128,128,128,0.4)",
    background: "transparent",
    color: "inherit",
  },
  button: {
    padding: "8px 16px",
    borderRadius: 8,
    border: "1px solid rgba(128,128,128,0.4)",
    cursor: "pointer",
    background: "transparent",
    color: "inherit",
    fontWeight: 600,
  },
  primaryButton: {
    padding: "10px 18px",
    borderRadius: 10,
    border: "none",
    cursor: "pointer",
    fontWeight: 700,
  },
  disabledButton: { opacity: 0.45, cursor: "default" },
  statsRow: {
    display: "flex",
    gap: 24,
    flexWrap: "wrap",
    fontSize: 13,
    marginBottom: 10,
    opacity: 0.85,
  },
  table: { width: "100%", borderCollapse: "collapse", fontSize: 13 },
  th: {
    textAlign: "left",
    padding: "6px 10px",
    borderBottom: "1px solid rgba(128,128,128,0.4)",
    opacity: 0.7,
  },
  td: {
    padding: "6px 10px",
    borderBottom: "1px solid rgba(128,128,128,0.15)",
    verticalAlign: "top",
  },
  banner: {
    borderRadius: 10,
    padding: "10px 14px",
    marginBottom: 12,
    fontSize: 13,
    whiteSpace: "pre-wrap",
  },
  errorBanner: { background: "rgba(220,38,38,0.12)", border: "1px solid rgba(220,38,38,0.4)" },
  warnBanner: { background: "rgba(234,179,8,0.12)", border: "1px solid rgba(234,179,8,0.4)" },
  okBanner: { background: "rgba(22,163,74,0.12)", border: "1px solid rgba(22,163,74,0.4)" },
  chip: { fontSize: 12, padding: "2px 8px", borderRadius: 999 },
  chipOk: { background: "rgba(22,163,74,0.16)", color: "#16a34a" },
  chipDup: { background: "rgba(234,179,8,0.16)", color: "#b45309" },
  chipBad: { background: "rgba(220,38,38,0.14)", color: "#dc2626" },
};

const statusChip = (row: ActivityImport): { label: string; style: CSSProperties } => {
  if (!row.isValid) return { label: "invalid", style: styles.chipBad };
  if (row.duplicateOfId) return { label: "duplicate", style: styles.chipDup };
  return { label: "ready", style: styles.chipOk };
};

export function ImportPage({ ctx }: { ctx: AddonContext }) {
  const [parsed, setParsed] = useState<ParsedQif | null>(null);
  const [fileName, setFileName] = useState("");
  const [parseError, setParseError] = useState<string | null>(null);
  const [checked, setChecked] = useState<ActivityImport[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [importing, setImporting] = useState(false);
  const [resultBanner, setResultBanner] = useState<string | null>(null);
  const [newAccountName, setNewAccountName] = useState("");
  const [selectedId, setSelectedId] = useState("");

  const { data: accounts = [], refetch } = useQuery({
    queryKey: ["qif-accounts"],
    queryFn: () => ctx.api.accounts.getAll(),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    let cancelled = false;
    ctx.api.storage.get("qifLastAccountId").then((stored) => {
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

  const ready = (checked ?? []).filter((r) => r.isValid && !r.duplicateOfId);
  const duplicates = (checked ?? []).filter((r) => r.isValid && r.duplicateOfId);
  const blocked = (checked ?? []).filter((r) => !r.isValid);

  const reset = () => {
    setParsed(null);
    setFileName("");
    setParseError(null);
    setChecked(null);
    setResultBanner(null);
  };

  const onFilePicked = async (file: File | undefined) => {
    if (!file) return;
    reset();
    setFileName(file.name);
    try {
      setParsed(parseQifText(await file.text(), PRESET_CURRENCY));
    } catch (error) {
      setParseError((error as Error).message);
      ctx.api.logger.error(`Parse failed: ${(error as Error).message}`);
    }
  };

  const runCheck = async () => {
    if (!parsed || !defaultAccountId) return;
    setChecking(true);
    setResultBanner(null);
    try {
      const withAccount = parsed.rows.map((row) => ({ ...row, accountId: defaultAccountId }));
      const reviewed = await ctx.api.activities.checkImport(withAccount);
      setChecked(reviewed);
      void ctx.api.storage.set("qifLastAccountId", defaultAccountId);
    } catch (error) {
      setResultBanner(`Validation failed: ${(error as Error).message}`);
      ctx.api.logger.error(`checkImport failed: ${(error as Error).message}`);
    } finally {
      setChecking(false);
    }
  };

  const runImport = async () => {
    if (ready.length === 0) return;
    setImporting(true);
    setResultBanner(null);
    try {
      const result = await ctx.api.activities.import(ready);
      setResultBanner(
        `Imported ${result.summary.imported} of ${result.summary.total} rows ` +
          `(skipped ${result.summary.skipped}, duplicates ${result.summary.duplicates}).`,
      );
      setChecked(null);
      ctx.api.query.invalidateQueries(["activities"]);
      ctx.api.query.invalidateQueries(["holdings"]);
      ctx.api.logger.info(
        `QIF import run ${result.importRunId}: ${result.summary.imported} imported`,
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

  return (
    <div style={styles.page}>
      <h1 style={styles.title}>QIF Import</h1>
      <p style={styles.hintText}>
        Parses the QIF (MS Money) bank export — !Type:Bank, !Type:Cash and !Type:CCard sections.
        Positive amounts map to DEPOSIT and negative to WITHDRAWAL, and an L[Account] category maps
        to an external transfer. Check numbers join the narration, and every row carries a
        content-key id, so same-day same-amount twins with different cheque numbers import as
        separate rows and re-importing the same file is a no-op. The date order (day-first or
        month-first) is inferred per run.
      </p>

      {parseError && <div style={{ ...styles.banner, ...styles.errorBanner }}>{parseError}</div>}
      {resultBanner && <div style={{ ...styles.banner, ...styles.okBanner }}>{resultBanner}</div>}

      <div style={styles.section}>
        <p style={styles.sectionTitle}>1. Statement file</p>
        <input
          type="file"
          accept=".qif"
          onChange={(event) => void onFilePicked(event.target.files?.[0])}
        />
        {fileName && <span style={{ marginLeft: 10, fontSize: 13, opacity: 0.7 }}>{fileName}</span>}

        {parsed && (
          <>
            <div style={{ ...styles.statsRow, marginTop: 14 }}>
              <span>{parsed.transactionCount} records found</span>
              <span>
                {parsed.firstDate ?? "?"} to {parsed.lastDate ?? "?"}
              </span>
              <span>
                deposits {parsed.totalDeposits.toFixed(2)} {PRESET_CURRENCY}
              </span>
              <span>
                withdrawals {parsed.totalWithdrawals.toFixed(2)} {PRESET_CURRENCY}
              </span>
              <span>{parsed.transferCount} transfers</span>
              <span>{parsed.openingBalanceRows} opening balance</span>
              <span>dates {parsed.dateOrder === "day-first" ? "day-first" : "month-first"}</span>
            </div>
            {parsed.warnings.length > 0 && (
              <div style={{ ...styles.banner, ...styles.warnBanner }}>
                {parsed.warnings.slice(0, 6).map((warning) => (
                  <div key={warning}>{warning}</div>
                ))}
                {parsed.warnings.length > 6 && <div>+{parsed.warnings.length - 6} more...</div>}
              </div>
            )}
          </>
        )}
      </div>

      {parsed && (
        <div style={styles.section}>
          <p style={styles.sectionTitle}>2. Target account</p>
          <div style={styles.accountRow}>
            <select
              style={styles.select}
              value={defaultAccountId}
              onChange={(event) => {
                setSelectedId(event.target.value);
                setChecked(null);
              }}
            >
              <option value="">Select an account...</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name} ({account.currency}, {account.accountType})
                </option>
              ))}
            </select>
            <input
              style={styles.input}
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
      )}

      {parsed && (
        <div style={styles.section}>
          <p style={styles.sectionTitle}>3. Validate and import</p>
          <button
            style={{
              ...styles.primaryButton,
              background: "#8b5cf6",
              color: "white",
              ...(checking ? styles.disabledButton : {}),
            }}
            type="button"
            onClick={() => void runCheck()}
            disabled={checking || !defaultAccountId}
          >
            {checking ? "Validating..." : "Validate with Wealthfolio"}
          </button>

          {checked && (
            <>
              <div style={{ ...styles.statsRow, marginTop: 14 }}>
                <span>{ready.length} ready</span>
                <span>{duplicates.length} duplicates (already imported)</span>
                <span>{blocked.length} invalid</span>
              </div>
              <table style={styles.table}>
                <thead>
                  <tr>
                    <th style={styles.th}>Date</th>
                    <th style={styles.th}>Type</th>
                    <th style={styles.th}>Comment</th>
                    <th style={styles.th}>Amount</th>
                    <th style={styles.th}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {checked.map((row, index) => {
                    const chip = statusChip(row);
                    return (
                      <tr key={row.sourceRecordId ?? index}>
                        <td style={styles.td}>{typeof row.date === "string" ? row.date : ""}</td>
                        <td style={styles.td}>{row.activityType}</td>
                        <td style={styles.td}>{row.comment}</td>
                        <td style={styles.td}>
                          {row.amount} {row.currency}
                        </td>
                        <td style={styles.td}>
                          <span style={{ ...styles.chip, ...chip.style }}>{chip.label}</span>
                          {row.duplicateOfId && typeof row.duplicateOfId === "string" && (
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
                    );
                  })}
                </tbody>
              </table>

              <div style={{ marginTop: 14 }}>
                <button
                  type="button"
                  onClick={() => void runImport()}
                  disabled={importing || ready.length === 0}
                  style={{
                    ...styles.primaryButton,
                    background: "rgb(37,99,235)",
                    color: "white",
                    ...(importing || ready.length === 0 ? styles.disabledButton : {}),
                  }}
                >
                  {importing ? "Importing..." : `Import ${ready.length} transactions`}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
