import { useQuery } from "@tanstack/react-query";
import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { ActivityImport, AddonContext, SymbolSearchResult } from "@wealthfolio/addon-sdk";
import { parseCasBundle, type CasBundle } from "../lib/cas";
import { resolveScheme, type ResolutionSource } from "../lib/resolve";

const PRESET_CURRENCY = "INR";
const TICKER_SEARCH_DEBOUNCE_MS = 350;
const CAS_SYMBOL_MAP_KEY = "casSymbolMap";

/**
 * Per-scheme symbol decision made in the scheme reconciliation table: keep the
 * statement's scheme name (auto), import as a manual-quoted asset (no ticker),
 * or resolve to a provider symbol (e.g. a Morningstar ".BO" fund listing that
 * publishes the scheme NAV). Keyed by the full scheme name (`symbolName`, which
 * the reconciliation row's `displayName` equals) so the choice survives symbol
 * changes and statement generations.
 */
type Disposition =
  | { kind: "auto" }
  | { kind: "manual" }
  | { kind: "resolved"; symbol: string; exchangeMic?: string; quoteCcy?: string };

const schemeKeyOf = (row: ActivityImport): string => row.symbolName ?? row.symbol ?? "";

const applyDispositions = (
  rows: ActivityImport[],
  dispositions: Record<string, Disposition>,
): ActivityImport[] =>
  rows.map((row) => {
    const disposition = dispositions[schemeKeyOf(row)];
    if (!disposition || disposition.kind === "auto") return row;
    if (disposition.kind === "manual") return { ...row, quoteMode: "MANUAL" };
    return {
      ...row,
      symbol: disposition.symbol,
      ...(disposition.exchangeMic ? { exchangeMic: disposition.exchangeMic } : {}),
      ...(disposition.quoteCcy ? { quoteCcy: disposition.quoteCcy } : {}),
    };
  });

const parseStoredDispositions = (stored: unknown): Record<string, Disposition> => {
  if (!stored || typeof stored !== "object") return {};
  const out: Record<string, Disposition> = {};
  for (const [key, value] of Object.entries(stored as Record<string, unknown>)) {
    const maybe = value as {
      kind?: string;
      symbol?: unknown;
      exchangeMic?: unknown;
      quoteCcy?: unknown;
    } | null;
    if (!maybe || typeof maybe.kind !== "string") continue;
    if (maybe.kind === "manual") {
      out[key] = { kind: "manual" };
    } else if (maybe.kind === "resolved" && typeof maybe.symbol === "string" && maybe.symbol) {
      out[key] = {
        kind: "resolved",
        symbol: maybe.symbol,
        exchangeMic: typeof maybe.exchangeMic === "string" ? maybe.exchangeMic : undefined,
        quoteCcy: typeof maybe.quoteCcy === "string" ? maybe.quoteCcy : undefined,
      };
    }
  }
  return out;
};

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
  subText: { fontSize: 13, opacity: 0.85, margin: "4px 0" },
  accountRow: { display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" },
  select: {
    padding: "6px 10px",
    borderRadius: 8,
    border: "1px solid rgba(128,128,128,0.4)",
    background: "transparent",
    color: "inherit",
    minWidth: 260,
  },
  symbolSelect: {
    padding: "4px 8px",
    borderRadius: 8,
    border: "1px solid rgba(128,128,128,0.4)",
    background: "transparent",
    color: "inherit",
    fontSize: 12,
    minWidth: 200,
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
  flaggedRow: { background: "rgba(220,38,38,0.08)" },
  deltaBad: { color: "#dc2626", fontWeight: 600 },
  dispositionLabel: { fontSize: 12, opacity: 0.9 },
  statusHint: { fontSize: 11, opacity: 0.75, marginTop: 3 },
};

const statusChip = (row: ActivityImport): { label: string; style: CSSProperties } => {
  if (!row.isValid) return { label: "invalid", style: styles.chipBad };
  if (row.duplicateOfId) return { label: "duplicate", style: styles.chipDup };
  return {
    label: "ready",
    style: styles.chipOk,
  };
};

const money = (value: number): string => `${PRESET_CURRENCY} ${value.toFixed(2)}`;

const units = (value: number): string => value.toFixed(3);

/** Search query seeded from the scheme name, minus "(erstwhile …)" notes. */
const pickerQuerySeed = (scheme: string): string =>
  scheme
    .replace(/\((?:erstwhile|formerly|earlier)[^)]*\)/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);

const pickerNote: CSSProperties = { fontSize: 11, opacity: 0.7, margin: "3px 0 0" };
const miniButton: CSSProperties = {
  fontSize: 11,
  padding: "2px 8px",
  cursor: "pointer",
  border: "1px solid rgba(128,128,128,0.4)",
  borderRadius: 6,
  background: "transparent",
  color: "inherit",
};
const resultButton: CSSProperties = {
  display: "block",
  width: "100%",
  textAlign: "left",
  fontSize: 12,
  padding: "4px 8px",
  margin: "2px 0",
  cursor: "pointer",
  border: "1px solid rgba(128,128,128,0.25)",
  borderRadius: 6,
  background: "transparent",
  color: "inherit",
};

/** Inline per-scheme ticker search: query → debounced provider search → pick. */
const SymbolPicker = ({
  scheme,
  ctx,
  onPick,
  onBack,
}: {
  scheme: string;
  ctx: AddonContext;
  onPick: (result: SymbolSearchResult) => void;
  onBack: () => void;
}) => {
  const [query, setQuery] = useState(() => pickerQuerySeed(scheme));
  const [results, setResults] = useState<SymbolSearchResult[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "done" | "error">("idle");
  const searchSequence = useRef(0);

  // The picker queries as you type, debounced; stale responses are ignored.
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setStatus("idle");
      return;
    }
    setStatus("loading");
    const timer = window.setTimeout(() => {
      const sequence = searchSequence.current + 1;
      searchSequence.current = sequence;
      ctx.api.market
        .searchTicker(trimmed)
        .then((found) => {
          if (searchSequence.current !== sequence) return;
          setResults(found);
          setStatus("done");
        })
        .catch(() => {
          if (searchSequence.current !== sequence) return;
          setResults([]);
          setStatus("error");
        });
    }, TICKER_SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query, ctx]);

  return (
    <div style={{ maxWidth: 520 }}>
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <input
          style={{ ...styles.input, flex: 1 }}
          value={query}
          placeholder="Search a ticker for this scheme..."
          onChange={(event) => setQuery(event.target.value)}
        />
        <button style={miniButton} type="button" onClick={onBack}>
          Back
        </button>
      </div>
      {status === "loading" && <p style={pickerNote}>Searching market data...</p>}
      {status === "error" && (
        <p style={pickerNote}>Ticker search failed (offline?). The scheme stays on auto.</p>
      )}
      {status === "done" && results.length === 0 && (
        <p style={pickerNote}>No matching ticker found.</p>
      )}
      {results.slice(0, 8).map((result) => (
        <button
          key={`${result.symbol}-${result.exchange}`}
          style={resultButton}
          type="button"
          onClick={() => onPick(result)}
        >
          {result.symbol} — {result.shortName}
          {result.exchange ? ` · ${result.exchange}` : ""}
        </button>
      ))}
    </div>
  );
};

export function ImportPage({ ctx }: { ctx: AddonContext }) {
  const [parsed, setParsed] = useState<CasBundle | null>(null);
  const [dispositions, setDispositions] = useState<Record<string, Disposition>>({});
  const [pickerScheme, setPickerScheme] = useState<string | null>(null);
  const [editingSchemes, setEditingSchemes] = useState<Set<string>>(new Set());
  // How each scheme's ticker was found this session (ISIN, name, or not found).
  const [resolutions, setResolutions] = useState<Record<string, ResolutionSource>>({});
  const [resolving, setResolving] = useState<{ done: number; total: number } | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [checked, setChecked] = useState<ActivityImport[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [importing, setImporting] = useState(false);
  const [resultBanner, setResultBanner] = useState<string | null>(null);
  const [newAccountName, setNewAccountName] = useState("");
  const [selectedId, setSelectedId] = useState("");

  const { data: accounts = [], refetch } = useQuery({
    queryKey: ["cas-accounts"],
    queryFn: () => ctx.api.accounts.getAll(),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    let cancelled = false;
    ctx.api.storage.get("casLastAccountId").then((stored) => {
      if (!cancelled && stored) setSelectedId(stored);
    });
    return () => {
      cancelled = true;
    };
  }, [ctx]);

  const defaultAccountId = useMemo(() => {
    if (selectedId && accounts.some((account) => account.id === selectedId)) return selectedId;
    const securities = accounts.find(
      (account) =>
        account.currency === PRESET_CURRENCY &&
        account.accountType === "SECURITIES" &&
        account.isActive &&
        !account.isArchived,
    );
    return (
      securities?.id ?? accounts.find((account) => account.currency === PRESET_CURRENCY)?.id ?? ""
    );
  }, [accounts, selectedId]);

  const ready = (checked ?? []).filter((row) => row.isValid && !row.duplicateOfId);
  const duplicates = (checked ?? []).filter((row) => row.isValid && row.duplicateOfId);
  const blocked = (checked ?? []).filter((row) => !row.isValid);

  const reset = () => {
    setParseError(null);
    setChecked(null);
    setResultBanner(null);
  };

  const onFilesPicked = async (files: File[]) => {
    if (files.length === 0) return;
    reset();
    setParsed(null);
    setPickerScheme(null);
    setEditingSchemes(new Set());
    try {
      const bundle = await parseCasBundle(files, PRESET_CURRENCY);
      setParsed(bundle);
      // Prefill the symbol decisions recorded the last time this addon ran,
      // limited to schemes present in the new bundle.
      try {
        const stored = await ctx.api.storage.get(CAS_SYMBOL_MAP_KEY);
        const recorded = parseStoredDispositions(stored ? JSON.parse(stored) : null);
        const prefill: Record<string, Disposition> = {};
        for (const scheme of bundle.schemes) {
          const decision = recorded[scheme.displayName];
          if (decision) prefill[scheme.displayName] = decision;
        }
        setDispositions(prefill);
        setResolutions({});
        // Schemes with a saved choice keep it; the rest are looked up now.
        void autoResolve(
          bundle.schemes.filter(
            (scheme) => scheme.buyCount + scheme.sellCount > 0 && !prefill[scheme.displayName],
          ),
          prefill,
        );
      } catch {
        setDispositions({});
        setResolutions({});
        void autoResolve(
          bundle.schemes.filter((scheme) => scheme.buyCount + scheme.sellCount > 0),
          {},
        );
      }
    } catch (error) {
      setParseError((error as Error).message);
      ctx.api.logger.error(`CAS parse failed: ${(error as Error).message}`);
    }
  };

  const runCheck = async (dispositionOverride?: Record<string, Disposition>) => {
    if (!parsed || !defaultAccountId) return;
    setChecking(true);
    setResultBanner(null);
    try {
      const rows = applyDispositions(parsed.rows, dispositionOverride ?? dispositions);
      const withAccount = rows.map((row) => ({ ...row, accountId: defaultAccountId }));
      const reviewed = await ctx.api.activities.checkImport(withAccount);
      setChecked(reviewed);
      void ctx.api.storage.set("casLastAccountId", defaultAccountId);
    } catch (error) {
      setResultBanner(`Validation failed: ${(error as Error).message}`);
      ctx.api.logger.error(`checkImport failed: ${(error as Error).message}`);
    } finally {
      setChecking(false);
    }
  };

  const setDisposition = (schemeKey: string, next: Disposition) => {
    const updated: Record<string, Disposition> = { ...dispositions };
    if (next.kind === "auto") delete updated[schemeKey];
    else updated[schemeKey] = next;
    setDispositions(updated);
    setEditingSchemes((previous) => {
      const copy = new Set(previous);
      copy.delete(schemeKey);
      return copy;
    });
    setPickerScheme(null);
    // A choice made by hand replaces the automatic lookup's verdict.
    const remaining = { ...resolutions };
    delete remaining[schemeKey];
    setResolutions(remaining);
    // Stale validation results: the user revalidates explicitly.
    setChecked(null);
    const persisted: Record<string, Disposition> = {};
    for (const [key, decision] of Object.entries(updated)) {
      // Lookup misses stay unsaved so the next statement retries them.
      if (decision.kind !== "auto" && remaining[key] !== "none") persisted[key] = decision;
    }
    void ctx.api.storage.set(CAS_SYMBOL_MAP_KEY, JSON.stringify(persisted)).catch(() => undefined);
  };

  /**
   * Find a ticker for each scheme, one scheme at a time: ISIN first (known
   * only when a capital-gains statement named the scheme), then the scheme
   * name; a scheme with neither becomes manual-quoted and is shown in red.
   * Found tickers are saved; misses are not, so they are retried next time.
   */
  const autoResolve = async (
    schemes: { displayName: string; isin?: string }[],
    base: Record<string, Disposition>,
  ) => {
    if (schemes.length === 0) return;
    setChecked(null);
    setResolving({ done: 0, total: schemes.length });
    const current: Record<string, Disposition> = { ...base };
    const missed = new Set<string>();
    for (const [index, scheme] of schemes.entries()) {
      const outcome = await resolveScheme((query) => ctx.api.market.searchTicker(query), {
        isin: scheme.isin ?? "",
        displayName: scheme.displayName,
      });
      current[scheme.displayName] = outcome.result
        ? {
            kind: "resolved",
            symbol: outcome.result.symbol,
            ...(outcome.result.exchangeMic ? { exchangeMic: outcome.result.exchangeMic } : {}),
            ...(outcome.result.currency ? { quoteCcy: outcome.result.currency } : {}),
          }
        : { kind: "manual" };
      if (!outcome.result) missed.add(scheme.displayName);
      setDispositions({ ...current });
      setResolutions((previous) => ({ ...previous, [scheme.displayName]: outcome.source }));
      setResolving({ done: index + 1, total: schemes.length });
    }
    setResolving(null);
    const persisted: Record<string, Disposition> = {};
    for (const [key, decision] of Object.entries(current)) {
      if (decision.kind !== "auto" && !missed.has(key)) persisted[key] = decision;
    }
    void ctx.api.storage.set(CAS_SYMBOL_MAP_KEY, JSON.stringify(persisted)).catch(() => undefined);
  };

  const pickSymbol = (schemeKey: string, result: SymbolSearchResult) => {
    setDisposition(schemeKey, {
      kind: "resolved",
      symbol: result.symbol,
      ...(result.exchangeMic ? { exchangeMic: result.exchangeMic } : {}),
      ...(result.currency ? { quoteCcy: result.currency } : {}),
    });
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
        `CAS import run ${result.importRunId}: ${result.summary.imported} imported`,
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
        accountType: "SECURITIES",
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
      <h1 style={styles.title}>CAS Mutual Fund Import</h1>
      <p style={styles.hintText}>
        Parses the CAS detailed report's "Portfolio Details" and "Transaction Details" sheets
        (.xlsx/.xls/.xlsm — pick the capital-gains statement alongside to cross-check). Purchases
        import as BUY and redemptions as SELL with the unit price = NAV. Rows keep the purchase
        application number (ap:...) or a stable content id (cs:...), so re-importing the same
        statement flags duplicates instead of double-counting. In the scheme reconciliation table,
        choose Manual quote or search a ticker for each scheme with trades, then validate.
      </p>

      {parseError && <div style={{ ...styles.banner, ...styles.errorBanner }}>{parseError}</div>}
      {resultBanner && <div style={{ ...styles.banner, ...styles.okBanner }}>{resultBanner}</div>}

      <div style={styles.section}>
        <p style={styles.sectionTitle}>1. Statement files</p>
        <input
          type="file"
          multiple
          accept=".xlsx,.xls,.xlsm"
          onChange={(event) => void onFilesPicked(Array.from(event.target.files ?? []))}
        />

        {parsed && (
          <>
            <div style={{ ...styles.statsRow, marginTop: 14 }}>
              <span>{parsed.rows.length} rows parsed</span>
              <span>{parsed.schemes.length} schemes found</span>
              {(parsed.period.from || parsed.period.to) && (
                <span>
                  period {parsed.period.from ?? "?"} → {parsed.period.to ?? "?"}
                </span>
              )}
              <span>{parsed.noiseRows} noise rows skipped</span>
            </div>
            {parsed.fileErrors.length > 0 && (
              <div style={{ ...styles.banner, ...styles.errorBanner }}>
                {parsed.fileErrors.map((error) => (
                  <div key={error}>{error}</div>
                ))}
              </div>
            )}
            {parsed.cgs && (
              <div style={{ marginTop: 12 }}>
                <p style={styles.sectionTitle}>Capital-gains statement cross-check</p>
                <p style={styles.subText}>
                  {parsed.cgs.lots} purchase lots ({parsed.cgs.matchedLots} matched to statement
                  rows), {parsed.cgs.sales} redemptions ({parsed.cgs.matchedSales} matched).
                </p>
                <p style={styles.subText}>
                  Realized gains per the statement: outflow {money(parsed.cgs.gains.outflow)},
                  short-term {money(parsed.cgs.gains.stcg)}, long-term with indexation{" "}
                  {money(parsed.cgs.gains.ltcgWithIndex)}, long-term without indexation{" "}
                  {money(parsed.cgs.gains.ltcgWithoutIndex)}.
                </p>
              </div>
            )}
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
              placeholder={`Or create an ${PRESET_CURRENCY} securities account named...`}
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

          {parsed.schemes.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <p style={styles.sectionTitle}>Scheme reconciliation</p>
              {resolving && (
                <p style={styles.subText}>
                  Finding tickers: {resolving.done} of {resolving.total} schemes (ISIN first, then
                  name)...
                </p>
              )}
              {!resolving && Object.values(resolutions).some((source) => source === "none") && (
                <p style={{ ...styles.subText, ...styles.deltaBad }}>
                  Schemes in red have no ticker by ISIN or name and will import as manual quotes.
                  Use "change" to search for one yourself.
                </p>
              )}
              <table style={styles.table}>
                <thead>
                  <tr>
                    <th style={styles.th}>Scheme</th>
                    <th style={styles.th}>Buys</th>
                    <th style={styles.th}>Sells</th>
                    <th style={styles.th}>Txn net units</th>
                    <th style={styles.th}>Statement units</th>
                    <th style={styles.th}>Δ units</th>
                    <th style={styles.th}>Ticker</th>
                  </tr>
                </thead>
                <tbody>
                  {/* A ticker is a property of the scheme, not of each
                      transaction: one control per scheme row, for schemes with
                      trades only. */}
                  {parsed.schemes.map((scheme) => {
                    const net = scheme.buyUnits - scheme.sellUnits;
                    const delta = (scheme.portfolioUnits ?? 0) - net;
                    const flagged = Math.abs(delta) > 0.001;
                    const hasTransactions = scheme.buyCount + scheme.sellCount > 0;
                    const schemeKey = scheme.displayName;
                    const disposition = dispositions[schemeKey];
                    const pickerOpen = hasTransactions && pickerScheme === schemeKey;
                    const settled =
                      hasTransactions &&
                      disposition !== undefined &&
                      disposition.kind !== "auto" &&
                      !editingSchemes.has(schemeKey);
                    return (
                      <Fragment key={scheme.symbol}>
                        <tr
                          style={
                            flagged || resolutions[schemeKey] === "none"
                              ? styles.flaggedRow
                              : undefined
                          }
                        >
                          <td style={styles.td}>{scheme.displayName}</td>
                          <td style={styles.td}>
                            {scheme.buyCount} · {units(scheme.buyUnits)}
                          </td>
                          <td style={styles.td}>
                            {scheme.sellCount} · {units(scheme.sellUnits)}
                          </td>
                          <td style={styles.td}>{units(net)}</td>
                          <td style={styles.td}>
                            {scheme.portfolioUnits === null ? "—" : units(scheme.portfolioUnits)}
                          </td>
                          <td style={{ ...styles.td, ...(flagged ? styles.deltaBad : {}) }}>
                            {delta >= 0 ? "+" : ""}
                            {units(delta)}
                          </td>
                          <td style={styles.td}>
                            {!hasTransactions ? (
                              "—"
                            ) : pickerOpen ? null : settled ? (
                              <div
                                style={{
                                  display: "flex",
                                  gap: 6,
                                  alignItems: "center",
                                  flexWrap: "wrap",
                                }}
                              >
                                <span
                                  style={
                                    resolutions[schemeKey] === "none"
                                      ? { ...styles.dispositionLabel, ...styles.deltaBad }
                                      : styles.dispositionLabel
                                  }
                                >
                                  {disposition.kind === "manual"
                                    ? resolutions[schemeKey] === "none"
                                      ? "Manual quote (no ticker found)"
                                      : "Manual quote"
                                    : disposition.symbol}
                                </span>
                                {resolutions[schemeKey] === "isin" && (
                                  <span style={pickerNote}>via ISIN</span>
                                )}
                                {resolutions[schemeKey] === "name" && (
                                  <span style={pickerNote}>via name — check</span>
                                )}
                                <button
                                  style={miniButton}
                                  type="button"
                                  disabled={resolving !== null}
                                  onClick={() =>
                                    setEditingSchemes((previous) => {
                                      const copy = new Set(previous);
                                      copy.add(schemeKey);
                                      return copy;
                                    })
                                  }
                                >
                                  change
                                </button>
                              </div>
                            ) : (
                              <select
                                style={styles.symbolSelect}
                                value={disposition?.kind === "manual" ? "manual" : ""}
                                disabled={resolving !== null}
                                onChange={(event) => {
                                  const next = event.target.value;
                                  if (next === "search") {
                                    setPickerScheme(schemeKey);
                                    return;
                                  }
                                  if (next === "manual") {
                                    setDisposition(schemeKey, { kind: "manual" });
                                    return;
                                  }
                                  // "Auto" looks the ticker up again: ISIN, then name.
                                  setDisposition(schemeKey, { kind: "auto" });
                                  const base = { ...dispositions };
                                  delete base[schemeKey];
                                  void autoResolve([scheme], base);
                                }}
                              >
                                <option value="">Auto (ISIN, then name)</option>
                                <option value="manual">Manual quote (no ticker)</option>
                                <option value="search">Search ticker…</option>
                              </select>
                            )}
                          </td>
                        </tr>
                        {pickerOpen && (
                          <tr>
                            <td colSpan={7}>
                              <SymbolPicker
                                scheme={schemeKey}
                                ctx={ctx}
                                onPick={(result) => pickSymbol(schemeKey, result)}
                                onBack={() => setPickerScheme(null)}
                              />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
              <p style={styles.subText}>
                {"A nonzero Δ means the folio has sales or purchases before the statement's "}
                {"start date (rows with |Δ| > 0.001 are highlighted)."}
              </p>
            </div>
          )}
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
            disabled={checking || !defaultAccountId || resolving !== null}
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
                    <th style={styles.th}>Scheme</th>
                    <th style={styles.th}>Qty</th>
                    <th style={styles.th}>NAV</th>
                    <th style={styles.th}>Amount</th>
                    <th style={styles.th}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {checked.map((row, index) => {
                    const chip = statusChip(row);
                    const rowSchemeKey = schemeKeyOf(row);
                    const showHint = !row.isValid && !dispositions[rowSchemeKey];
                    return (
                      <tr key={row.sourceRecordId ?? index}>
                        <td style={styles.td}>{typeof row.date === "string" ? row.date : ""}</td>
                        <td style={styles.td}>{row.activityType}</td>
                        <td style={styles.td}>{rowSchemeKey}</td>
                        <td style={styles.td}>{row.quantity ?? "—"}</td>
                        <td style={styles.td}>{row.unitPrice ?? "—"}</td>
                        <td style={styles.td}>
                          {row.amount} {row.currency}
                        </td>
                        <td style={styles.td}>
                          <span style={{ ...styles.chip, ...chip.style }}>{chip.label}</span>
                          {showHint && (
                            <div style={styles.statusHint}>
                              Choose Manual or a ticker in the scheme table above, then Validate.
                            </div>
                          )}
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
