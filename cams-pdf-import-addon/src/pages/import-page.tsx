import { useQuery } from "@tanstack/react-query";
import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { ActivityImport, AddonContext, SymbolSearchResult } from "@wealthfolio/addon-sdk";
import { parseCamsLines, type CamsParseResult, type RowMeta } from "../lib/cams";
import { applyCashBalancing } from "../lib/cash";
import { readPdfLines } from "../lib/pdf";
import { resolveScheme, type ResolutionSource } from "../lib/resolve";

const PRESET_CURRENCY = "INR";
const TICKER_SEARCH_DEBOUNCE_MS = 350;
const CAMS_SYMBOL_MAP_KEY = "camsSymbolMap";
const LAST_ACCOUNT_KEY = "camsLastAccountId";

/**
 * Per-scheme symbol decision, keyed by ISIN: keep the statement's scheme name
 * (auto), import as a manual-quoted asset, or resolve to a provider symbol.
 */
type Disposition =
  | { kind: "auto" }
  | { kind: "manual" }
  | { kind: "resolved"; symbol: string; exchangeMic?: string; quoteCcy?: string };

const applyDispositions = (
  rows: ActivityImport[],
  meta: Record<string, RowMeta>,
  dispositions: Record<string, Disposition>,
): ActivityImport[] =>
  rows.map((row) => {
    const isin = meta[row.sourceRecordId ?? ""]?.isin;
    const disposition = isin ? dispositions[isin] : undefined;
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
  page: { maxWidth: 920, margin: "0 auto", padding: "24px 16px", color: "inherit" },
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
  row: { display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" },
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
    textAlign: "start",
    padding: "6px 10px",
    borderBottom: "1px solid rgba(128,128,128,0.4)",
    opacity: 0.7,
  },
  td: {
    padding: "6px 10px",
    borderBottom: "1px solid rgba(128,128,128,0.15)",
    verticalAlign: "top",
  },
  mono: { fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 12 },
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
  return { label: "ready", style: styles.chipOk };
};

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
  textAlign: "start",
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
  isin,
  ctx,
  onPick,
  onBack,
}: {
  scheme: string;
  isin: string;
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
    <div style={{ maxWidth: 560 }}>
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <input
          style={{ ...styles.input, flex: 1 }}
          value={query}
          placeholder="Search a ticker for this scheme..."
          onChange={(event) => setQuery(event.target.value)}
        />
        {isin && (
          <button style={miniButton} type="button" onClick={() => setQuery(isin)}>
            search ISIN
          </button>
        )}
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
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const [reading, setReading] = useState(false);
  const [parsed, setParsed] = useState<CamsParseResult | null>(null);
  const [dispositions, setDispositions] = useState<Record<string, Disposition>>({});
  const [pickerIsin, setPickerIsin] = useState<string | null>(null);
  const [editingIsins, setEditingIsins] = useState<Set<string>>(new Set());
  // How each scheme's ticker was found this session (ISIN, name, or not found).
  const [resolutions, setResolutions] = useState<Record<string, ResolutionSource>>({});
  const [resolving, setResolving] = useState<{ done: number; total: number } | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [cashBalancing, setCashBalancing] = useState(true);
  const [checked, setChecked] = useState<ActivityImport[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [importing, setImporting] = useState(false);
  const [resultBanner, setResultBanner] = useState<string | null>(null);
  const [newAccountName, setNewAccountName] = useState("");
  const [selectedId, setSelectedId] = useState("");
  // Every recorded decision, including schemes absent from this statement.
  const storedDispositions = useRef<Record<string, Disposition>>({});

  const { data: accounts = [], refetch } = useQuery({
    queryKey: ["cams-accounts"],
    queryFn: () => ctx.api.accounts.getAll(),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    let cancelled = false;
    ctx.api.storage.get(LAST_ACCOUNT_KEY).then((stored) => {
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

  const chainOk = parsed?.blocks.filter((block) => block.chainOk === true).length ?? 0;
  const chainBad = parsed?.blocks.filter((block) => block.chainOk === false).length ?? 0;
  const chainUnchecked = parsed?.blocks.filter((block) => block.chainOk === null).length ?? 0;
  const schemesWithTxns = (parsed?.schemes ?? []).filter((scheme) => scheme.txnCount > 0);

  const readStatement = async () => {
    if (!file) return;
    setReading(true);
    setParseError(null);
    setChecked(null);
    setResultBanner(null);
    setParsed(null);
    setPickerIsin(null);
    setEditingIsins(new Set());
    try {
      const data = new Uint8Array(await file.arrayBuffer());
      const lines = await readPdfLines(data, password);
      const result = await parseCamsLines(lines, PRESET_CURRENCY);
      setParsed(result);
      // The password is only needed to decrypt; drop it once the PDF opened.
      setPassword("");
      try {
        const stored = await ctx.api.storage.get(CAMS_SYMBOL_MAP_KEY);
        const recorded = parseStoredDispositions(stored ? JSON.parse(stored) : null);
        storedDispositions.current = recorded;
        const prefill: Record<string, Disposition> = {};
        for (const scheme of result.schemes) {
          const decision = recorded[scheme.isin];
          if (decision) prefill[scheme.isin] = decision;
        }
        setDispositions(prefill);
      } catch {
        setDispositions({});
      }
      setResolutions({});
      // Schemes with a saved choice keep it; the rest are looked up now.
      const pending = result.schemes.filter(
        (scheme) => scheme.txnCount > 0 && scheme.isin && !storedDispositions.current[scheme.isin],
      );
      void autoResolve(pending);
    } catch (error) {
      // Error messages never contain the password or statement contents.
      setParseError((error as Error).message);
      ctx.api.logger.error(`CAMS PDF read failed: ${(error as Error).message}`);
    } finally {
      setReading(false);
    }
  };

  const runCheck = async () => {
    if (!parsed || !defaultAccountId) return;
    setChecking(true);
    setResultBanner(null);
    try {
      const resolved = applyDispositions(parsed.rows, parsed.meta, dispositions);
      const withCash = cashBalancing ? applyCashBalancing(resolved, parsed.meta) : resolved;
      const withAccount = withCash.map((row) => ({ ...row, accountId: defaultAccountId }));
      const reviewed = await ctx.api.activities.checkImport(withAccount);
      setChecked(reviewed);
      void ctx.api.storage.set(LAST_ACCOUNT_KEY, defaultAccountId);
    } catch (error) {
      setResultBanner(`Validation failed: ${(error as Error).message}`);
      ctx.api.logger.error(`checkImport failed: ${(error as Error).message}`);
    } finally {
      setChecking(false);
    }
  };

  const setDisposition = (isin: string, next: Disposition) => {
    const updated: Record<string, Disposition> = { ...dispositions };
    if (next.kind === "auto") delete updated[isin];
    else updated[isin] = next;
    setDispositions(updated);
    setEditingIsins((previous) => {
      const copy = new Set(previous);
      copy.delete(isin);
      return copy;
    });
    setPickerIsin(null);
    // A choice made by hand replaces the automatic lookup's verdict.
    setResolutions((previous) => {
      const copy = { ...previous };
      delete copy[isin];
      return copy;
    });
    // Stale validation results: the user revalidates explicitly.
    setChecked(null);
    const persisted: Record<string, Disposition> = { ...storedDispositions.current };
    if (next.kind === "auto") delete persisted[isin];
    else persisted[isin] = next;
    storedDispositions.current = persisted;
    void ctx.api.storage.set(CAMS_SYMBOL_MAP_KEY, JSON.stringify(persisted)).catch(() => undefined);
  };

  /**
   * Find a ticker for each scheme, one scheme at a time: ISIN first, then the
   * scheme name; a scheme with neither becomes manual-quoted and is shown in
   * red. Found tickers are saved, so the next statement skips the search; a
   * miss is not saved, so it is retried next time.
   */
  const autoResolve = async (schemes: { isin: string; displayName: string }[]) => {
    if (schemes.length === 0) return;
    setChecked(null);
    setResolving({ done: 0, total: schemes.length });
    const found: Record<string, Disposition> = {};
    for (const [index, scheme] of schemes.entries()) {
      const outcome = await resolveScheme((query) => ctx.api.market.searchTicker(query), scheme);
      const next: Disposition = outcome.result
        ? {
            kind: "resolved",
            symbol: outcome.result.symbol,
            ...(outcome.result.exchangeMic ? { exchangeMic: outcome.result.exchangeMic } : {}),
            ...(outcome.result.currency ? { quoteCcy: outcome.result.currency } : {}),
          }
        : { kind: "manual" };
      if (outcome.result) found[scheme.isin] = next;
      setDispositions((previous) => ({ ...previous, [scheme.isin]: next }));
      setResolutions((previous) => ({ ...previous, [scheme.isin]: outcome.source }));
      setResolving({ done: index + 1, total: schemes.length });
    }
    setResolving(null);
    if (Object.keys(found).length > 0) {
      const persisted = { ...storedDispositions.current, ...found };
      storedDispositions.current = persisted;
      void ctx.api.storage
        .set(CAMS_SYMBOL_MAP_KEY, JSON.stringify(persisted))
        .catch(() => undefined);
    }
  };

  const pickSymbol = (isin: string, result: SymbolSearchResult) => {
    setDisposition(isin, {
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
        `CAMS import run ${result.importRunId}: ${result.summary.imported} imported`,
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
      <h1 style={styles.title}>CAMS PDF Import</h1>
      <p style={styles.hintText}>
        Reads the password-protected CAMS/KFintech Consolidated Account Statement PDF in this page
        (nothing is uploaded or stored; the password stays in memory only until the PDF opens).
        Purchases import as BUY with stamp duty as the fee, redemptions as SELL with STT as the tax,
        IDCW payouts as DIVIDEND. Every scheme's opening balance plus its transactions is checked
        against the statement's closing unit balance. Rows carry stable ids, so re-importing a
        statement flags duplicates instead of double-counting.
      </p>

      {parseError && <div style={{ ...styles.banner, ...styles.errorBanner }}>{parseError}</div>}
      {resultBanner && <div style={{ ...styles.banner, ...styles.okBanner }}>{resultBanner}</div>}

      <div style={styles.section}>
        <p style={styles.sectionTitle}>1. Statement PDF</p>
        <div style={styles.row}>
          <input
            type="file"
            accept=".pdf,application/pdf"
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              setParsed(null);
              setChecked(null);
              setParseError(null);
            }}
          />
          <input
            style={styles.input}
            type="password"
            autoComplete="off"
            placeholder="PDF password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void readStatement();
            }}
          />
          <button
            style={{ ...styles.button, ...(!file || reading ? styles.disabledButton : {}) }}
            type="button"
            onClick={() => void readStatement()}
            disabled={!file || reading}
          >
            {reading ? "Reading..." : "Decrypt & read"}
          </button>
        </div>

        {parsed && (
          <>
            <div style={{ ...styles.statsRow, marginTop: 14 }}>
              {(parsed.period.from || parsed.period.to) && (
                <span>
                  period {parsed.period.from ?? "?"} → {parsed.period.to ?? "?"}
                </span>
              )}
              <span>{parsed.blocks.length} scheme blocks</span>
              <span>{parsed.rows.length} rows</span>
              <span>{parsed.noiseRows} noise rows skipped</span>
              <span>
                stamp duty attached {parsed.stats.feeAttached}
                {parsed.stats.feeStandalone > 0
                  ? ` (+${parsed.stats.feeStandalone} standalone)`
                  : ""}
              </span>
              <span>
                STT attached {parsed.stats.taxAttached}
                {parsed.stats.taxStandalone > 0
                  ? ` (+${parsed.stats.taxStandalone} standalone)`
                  : ""}
              </span>
              <span>
                units chain: {chainOk} OK, {chainBad} mismatched
                {chainUnchecked > 0 ? `, ${chainUnchecked} unchecked` : ""}
              </span>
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
          <div style={styles.row}>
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
          <label style={{ ...styles.row, marginTop: 12, fontSize: 13 }}>
            <input
              type="checkbox"
              checked={cashBalancing}
              onChange={(event) => {
                setCashBalancing(event.target.checked);
                setChecked(null);
              }}
            />
            <span>
              Cash balancing: add a deposit for each purchase and a withdrawal for each redemption
              or payout, so the account's cash stays at 0 (a folio holds no cash).
            </span>
          </label>
        </div>
      )}

      {parsed && schemesWithTxns.length > 0 && (
        <div style={styles.section}>
          <p style={styles.sectionTitle}>3. Schemes</p>
          {resolving && (
            <p style={styles.subText}>
              Finding tickers: {resolving.done} of {resolving.total} schemes (ISIN first, then
              name)...
            </p>
          )}
          {!resolving && Object.values(resolutions).some((source) => source === "none") && (
            <p style={{ ...styles.subText, ...styles.deltaBad }}>
              Schemes in red have no ticker by ISIN or name and will import as manual quotes. Use
              "change" to search for one yourself.
            </p>
          )}
          <table style={styles.table}>
            <thead>
              <tr>
                <th style={styles.th}>Scheme</th>
                <th style={styles.th}>ISIN</th>
                <th style={styles.th}>Txns</th>
                <th style={styles.th}>Net units (txn)</th>
                <th style={styles.th}>Closing units</th>
                <th style={styles.th}>Δ</th>
                <th style={styles.th}>Ticker</th>
              </tr>
            </thead>
            <tbody>
              {schemesWithTxns.map((scheme) => {
                const delta = (scheme.closingUnits ?? 0) - scheme.netUnits;
                const flagged = Math.abs(delta) > 0.001;
                const key = scheme.isin;
                const disposition = dispositions[key];
                const pickerOpen = pickerIsin === key;
                const settled =
                  disposition !== undefined &&
                  disposition.kind !== "auto" &&
                  !editingIsins.has(key);
                return (
                  <Fragment key={key || scheme.displayName}>
                    <tr
                      style={flagged || resolutions[key] === "none" ? styles.flaggedRow : undefined}
                    >
                      <td style={styles.td}>{scheme.displayName}</td>
                      <td style={{ ...styles.td, ...styles.mono }}>{scheme.isin || "—"}</td>
                      <td style={styles.td}>{scheme.txnCount}</td>
                      <td style={styles.td}>{units(scheme.netUnits)}</td>
                      <td style={styles.td}>
                        {scheme.closingUnits === null ? "—" : units(scheme.closingUnits)}
                      </td>
                      <td style={{ ...styles.td, ...(flagged ? styles.deltaBad : {}) }}>
                        {delta >= 0 ? "+" : ""}
                        {units(delta)}
                      </td>
                      <td style={styles.td}>
                        {!key ? (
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
                                resolutions[key] === "none"
                                  ? { ...styles.dispositionLabel, ...styles.deltaBad }
                                  : styles.dispositionLabel
                              }
                            >
                              {disposition.kind === "manual"
                                ? resolutions[key] === "none"
                                  ? "Manual quote (no ticker found)"
                                  : "Manual quote"
                                : disposition.symbol}
                            </span>
                            {resolutions[key] === "isin" && (
                              <span style={pickerNote}>via ISIN</span>
                            )}
                            {resolutions[key] === "name" && (
                              <span style={pickerNote}>via name — check</span>
                            )}
                            <button
                              style={miniButton}
                              type="button"
                              onClick={() =>
                                setEditingIsins((previous) => {
                                  const copy = new Set(previous);
                                  copy.add(key);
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
                            onChange={(event) => {
                              const next = event.target.value;
                              if (next === "search") {
                                setPickerIsin(key);
                                return;
                              }
                              if (next === "manual") {
                                setDisposition(key, { kind: "manual" });
                                return;
                              }
                              // "Auto" looks the ticker up again: ISIN, then name.
                              setDisposition(key, { kind: "auto" });
                              void autoResolve([scheme]);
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
                            scheme={scheme.displayName}
                            isin={scheme.isin}
                            ctx={ctx}
                            onPick={(result) => pickSymbol(key, result)}
                            onBack={() => setPickerIsin(null)}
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
            {"Δ = closing units − the statement's transactions. A nonzero Δ means units held "}
            {"before the statement's start date (rows with |Δ| > 0.001 are highlighted)."}
          </p>
        </div>
      )}

      {parsed && (
        <div style={styles.section}>
          <p style={styles.sectionTitle}>4. Validate and import</p>
          <button
            style={{
              ...styles.primaryButton,
              background: "#8b5cf6",
              color: "white",
              ...(checking || !defaultAccountId ? styles.disabledButton : {}),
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
                    <th style={styles.th}>Price</th>
                    <th style={styles.th}>Amount</th>
                    <th style={styles.th}>Fee/Tax</th>
                    <th style={styles.th}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {checked.map((row, index) => {
                    const chip = statusChip(row);
                    const isin = parsed.meta[row.sourceRecordId ?? ""]?.isin;
                    const showHint = !row.isValid && isin !== undefined && !dispositions[isin];
                    const fee = Number(row.fee ?? 0);
                    const tax = Number(row.tax ?? 0);
                    return (
                      <tr key={row.sourceRecordId ?? index}>
                        <td style={styles.td}>{typeof row.date === "string" ? row.date : ""}</td>
                        <td style={styles.td}>{row.activityType}</td>
                        <td style={styles.td}>{row.symbolName ?? (row.symbol || "Cash")}</td>
                        <td style={styles.td}>{row.quantity ?? "—"}</td>
                        <td style={styles.td}>{row.unitPrice ?? "—"}</td>
                        <td style={styles.td}>
                          {row.amount} {row.currency}
                        </td>
                        <td style={styles.td}>
                          {fee > 0 ? `fee ${fee.toFixed(2)}` : ""}
                          {fee > 0 && tax > 0 ? " · " : ""}
                          {tax > 0 ? `tax ${tax.toFixed(2)}` : ""}
                          {fee <= 0 && tax <= 0 ? "—" : ""}
                        </td>
                        <td style={styles.td}>
                          <span style={{ ...styles.chip, ...chip.style }}>{chip.label}</span>
                          {showHint && (
                            <div style={styles.statusHint}>
                              Choose Manual or a ticker in the scheme table above, then Validate.
                            </div>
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
                  {importing ? "Importing..." : `Import ${ready.length} rows`}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
