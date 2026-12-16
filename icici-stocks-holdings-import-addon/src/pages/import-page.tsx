import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type {
  ActivityImport,
  AddonContext,
  SnapshotInfo,
  SymbolSearchResult,
} from "@wealthfolio/addon-sdk";
import { buildTradeActivities, parseEqLedger, type EqLedger } from "../lib/eqportfolio";

const PRESET_CURRENCY = "INR";
const TICKER_SEARCH_DEBOUNCE_MS = 350;
const SYMBOL_MAP_KEY = "stocksHoldingsSymbolMap";
const LAST_ACCOUNT_KEY = "stocksHoldingsLastAccountId";

/** Shared shape of a stored or resolved ticker for one statement symbol. */
type ResolvedMatch = { symbol: string; exchangeMic?: string; quoteCcy?: string };

/** Strict re-validation of stored ticker picks, in the casSymbolMap style. */
const parseStoredPicks = (stored: unknown): Record<string, ResolvedMatch> => {
  if (!stored || typeof stored !== "object") return {};
  const out: Record<string, ResolvedMatch> = {};
  for (const [key, value] of Object.entries(stored as Record<string, unknown>)) {
    const maybe = value as { symbol?: unknown; exchangeMic?: unknown; quoteCcy?: unknown } | null;
    if (!maybe || typeof maybe.symbol !== "string" || !maybe.symbol) continue;
    out[key] = {
      symbol: maybe.symbol,
      exchangeMic: typeof maybe.exchangeMic === "string" ? maybe.exchangeMic : undefined,
      quoteCcy: typeof maybe.quoteCcy === "string" ? maybe.quoteCcy : undefined,
    };
  }
  return out;
};

const baseOfSymbol = (symbol: string): string => symbol.split(".")[0];

function pickBestMatch(results: SymbolSearchResult[], raw: string): ResolvedMatch | null {
  const clean = raw.trim().toUpperCase();
  if (!clean) return null;
  const nse =
    results.find((result) => result.symbol === `${raw}.NS`) ??
    results.find((result) => (result.exchangeMic ?? "") === "XNSE");
  if (nse) return { symbol: nse.symbol, exchangeMic: nse.exchangeMic, quoteCcy: nse.currency };
  const bse =
    results.find((result) => result.symbol === `${raw}.BO`) ??
    results.find((result) => (result.exchangeMic ?? "") === "XBOM");
  if (bse) return { symbol: bse.symbol, exchangeMic: bse.exchangeMic, quoteCcy: bse.currency };
  const sameBase = results.find((result) => baseOfSymbol(result.symbol).toUpperCase() === clean);
  if (sameBase) {
    return {
      symbol: sameBase.symbol,
      exchangeMic: sameBase.exchangeMic,
      quoteCcy: sameBase.currency,
    };
  }
  return null;
}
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
          placeholder="Search a ticker for this symbol..."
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
  const [parsed, setParsed] = useState<EqLedger | null>(null);
  const [fileName, setFileName] = useState("");
  const [parseError, setParseError] = useState<string | null>(null);
  const [picks, setPicks] = useState<Record<string, ResolvedMatch>>({});
  const [matches, setMatches] = useState<Record<string, ResolvedMatch | null>>({});
  const [resolving, setResolving] = useState(false);
  const [pickerSymbol, setPickerSymbol] = useState<string | null>(null);
  const [checked, setChecked] = useState<ActivityImport[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [importing, setImporting] = useState(false);
  const [resultBanner, setResultBanner] = useState<string | null>(null);
  const [trackingHint, setTrackingHint] = useState<string | null>(null);
  // Statement codes left out of the import: their trades are dropped from the
  // activity payload; the content-key dedupe ids keep re-runs safe.
  const [excluded, setExcluded] = useState<Record<string, boolean>>({});
  const [newAccountName, setNewAccountName] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const picksRef = useRef<Record<string, ResolvedMatch>>({});
  // Stored-snapshot management: list what the account holds so a wrong import
  // can be removed outright (snapshots.delete, keyed on account + date).
  const [storedSnapshots, setStoredSnapshots] = useState<SnapshotInfo[]>([]);
  const [snapshotsLoading, setSnapshotsLoading] = useState(false);
  const [confirmingDate, setConfirmingDate] = useState<string | null>(null);
  const [deletingDate, setDeletingDate] = useState<string | null>(null);
  const [snapshotsVersion, setSnapshotsVersion] = useState(0);

  const { data: accounts = [], refetch } = useQuery({
    queryKey: ["stocks-holdings-accounts"],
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
    const inrSecurities = accounts.find(
      (account) =>
        account.currency === PRESET_CURRENCY &&
        account.accountType === "SECURITIES" &&
        account.isActive &&
        !account.isArchived,
    );
    return (
      inrSecurities?.id ??
      accounts.find((account) => account.currency === PRESET_CURRENCY)?.id ??
      ""
    );
  }, [accounts, selectedId]);

  // List this account's stored snapshots (newest first); refreshed after an
  // import or delete via snapshotsVersion.
  useEffect(() => {
    if (!defaultAccountId) {
      setStoredSnapshots([]);
      return;
    }
    let cancelled = false;
    setSnapshotsLoading(true);
    ctx.api.snapshots
      .getAll(defaultAccountId)
      .then((list) => {
        if (cancelled) return;
        setStoredSnapshots([...list].sort((a, b) => b.snapshotDate.localeCompare(a.snapshotDate)));
      })
      .catch(() => {
        if (!cancelled) setStoredSnapshots([]);
      })
      .finally(() => {
        if (!cancelled) setSnapshotsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [defaultAccountId, ctx, snapshotsVersion]);

  const matchFor = (raw: string): ResolvedMatch | undefined =>
    picks[raw] ?? matches[raw] ?? undefined;
  const selectedAccount = accounts.find((account) => account.id === defaultAccountId);

  const canValidate = Boolean(
    parsed &&
    parsed.tradeCount > 0 &&
    defaultAccountId &&
    !resolving &&
    !checking &&
    !importing,
  );

  // Auto-resolve each statement symbol once per parse, sequentially; picks
  // prefilled from addon storage skip the search entirely.
  useEffect(() => {
    if (!parsed) {
      setMatches({});
      setResolving(false);
      return;
    }
    let cancelled = false;
    setResolving(true);
    void (async () => {
      for (const position of parsed.positions) {
        if (cancelled) return;
        const raw = position.symbol;
        if (picksRef.current[raw]) {
          setMatches((previous) => ({ ...previous, [raw]: null }));
          continue;
        }
        try {
          const results = await ctx.api.market.searchTicker(raw);
          if (cancelled) return;
          setMatches((previous) => ({ ...previous, [raw]: pickBestMatch(results, raw) }));
        } catch {
          if (cancelled) return;
          setMatches((previous) => ({ ...previous, [raw]: null }));
        }
      }
      if (!cancelled) setResolving(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [parsed, ctx]);

  const onFilePicked = async (file: File | undefined) => {
    if (!file) return;
    setFileName(file.name);
    setParseError(null);
    setChecked(null);
    setResultBanner(null);
    setTrackingHint(null);
    setPickerSymbol(null);
    try {
      const bundle = parseEqLedger(new Uint8Array(await file.arrayBuffer()));
      setParsed(bundle);
      try {
        const stored = await ctx.api.storage.get(SYMBOL_MAP_KEY);
        const recorded = parseStoredPicks(stored ? JSON.parse(stored) : null);
        const prefill: Record<string, ResolvedMatch> = {};
        for (const position of bundle.positions) {
          const pick = recorded[position.symbol];
          if (pick) prefill[position.symbol] = pick;
        }
        picksRef.current = prefill;
        setPicks(prefill);
      } catch {
        picksRef.current = {};
        setPicks({});
      }
    } catch (error) {
      setParsed(null);
      setParseError((error as Error).message);
      ctx.api.logger.error(`Trade-ledger parse failed: ${(error as Error).message}`);
    }
  };

  const setPick = (raw: string, result: SymbolSearchResult) => {
    const match: ResolvedMatch = {
      symbol: result.symbol,
      exchangeMic: result.exchangeMic,
      quoteCcy: result.currency,
    };
    const next = { ...picks, [raw]: match };
    picksRef.current = next;
    setPicks(next);
    setPickerSymbol(null);
    void ctx.api.storage.set(SYMBOL_MAP_KEY, JSON.stringify(next)).catch(() => undefined);
  };
  const buildActivities = (): ActivityImport[] => {
    if (!parsed || !defaultAccountId) return [];
    return buildTradeActivities(
      parsed.trades.filter((trade) => !excluded[trade.symbol]),
      {
        accountId: defaultAccountId,
        resolve: matchFor,
      },
    );
  };

  const runCheck = async () => {
    const activities = buildActivities();
    if (!activities.length || !defaultAccountId) return;
    setChecking(true);
    setResultBanner(null);
    try {
      const reviewed = await ctx.api.activities.checkImport(activities);
      setChecked(reviewed);
      void ctx.api.storage.set(LAST_ACCOUNT_KEY, defaultAccountId);
    } catch (error) {
      setResultBanner(`Validation failed: ${(error as Error).message}`);
      ctx.api.logger.error(`activities.checkImport failed: ${(error as Error).message}`);
    } finally {
      setChecking(false);
    }
  };

  const runImport = async () => {
    const ready = (checked ?? []).filter((row) => row.isValid && !row.duplicateOfId);
    if (!defaultAccountId) return;
    if (ready.length === 0) {
      setResultBanner("Nothing new to import — every trade is a duplicate or invalid.");
      return;
    }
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
      ctx.api.query.invalidateQueries(["portfolio"]);
      ctx.api.logger.info(
        `Trade import run ${result.importRunId}: ${result.summary.imported} imported`,
      );
      setSnapshotsVersion((version) => version + 1);
    } catch (error) {
      setResultBanner(`Import failed: ${(error as Error).message}`);
      ctx.api.logger.error(`activities.import failed: ${(error as Error).message}`);
    } finally {
      setImporting(false);
    }
  };

  // Removes the stored snapshot for account + date; the positions stored in
  // it leave the holdings with it.
  const deleteSnapshot = async (date: string) => {
    if (!defaultAccountId) return;
    setDeletingDate(date);
    setConfirmingDate(null);
    try {
      await ctx.api.snapshots.delete(defaultAccountId, date);
      setResultBanner(`Deleted the ${date} snapshot.`);
      setSnapshotsVersion((version) => version + 1);
      ctx.api.query.invalidateQueries(["holdings"]);
      ctx.api.query.invalidateQueries(["portfolio"]);
      ctx.api.logger.info(`Holdings snapshot ${date} deleted`);
    } catch (error) {
      setResultBanner(`Delete failed: ${(error as Error).message}`);
      ctx.api.logger.error(`snapshots.delete failed: ${(error as Error).message}`);
    } finally {
      setDeletingDate(null);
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
        trackingMode: "TRANSACTIONS",
        isDefault: false,
        isActive: true,
      });
      setNewAccountName("");
      if (account.trackingMode !== "TRANSACTIONS") {
        setTrackingHint(
          "The created account does not report Transactions tracking. Switch it to Activity on the account page before importing.",
        );
      }
      await refetch();
      setSelectedId(account.id);
    } catch (error) {
      setResultBanner(`Could not create the account: ${(error as Error).message}`);
      ctx.api.logger.error(`Account creation failed: ${(error as Error).message}`);
    }
  };

  return (
    <div style={styles.page}>
      <h1 style={styles.title}>Stocks Import</h1>
      <p style={styles.hintText}>
        Imports the ICICI Direct equity trade history as transactions: every Buy/Sell row of the
        …_PortFolioEqtAll.xls export (Portfolio → Stocks → Download) becomes a Wealthfolio BUY or
        SELL with its own date, price, brokerage fees and STT. Zero-priced rows (bonus, demerger,
        off-market transfer) import as free buys at no cost. The addon matches each ICICI symbol
        code to a ticker; reuse the tickers your earlier holdings import used so the same assets
        keep their history. Wealthfolio prices resolved assets with connected quotes — the older
        Eqportfolio.xls holdings export is no longer imported here (switch the account to Activity
        tracking and re-import its history to move off holdings mode).
      </p>

      {parseError && <div style={{ ...styles.banner, ...styles.errorBanner }}>{parseError}</div>}
      {trackingHint && <div style={{ ...styles.banner, ...styles.warnBanner }}>{trackingHint}</div>}
      {resultBanner && <div style={{ ...styles.banner, ...styles.okBanner }}>{resultBanner}</div>}

      <div style={styles.section}>
        <p style={styles.sectionTitle}>1. Statement file</p>
        <input
          type="file"
          accept=".xls,.xlsx"
          onChange={(event) => void onFilePicked(event.target.files?.[0])}
        />
        {fileName && <span style={{ marginLeft: 10, fontSize: 13, opacity: 0.7 }}>{fileName}</span>}

        {parsed && (
          <>
            <div style={{ ...styles.statsRow, marginTop: 14 }}>
              <span>
                {parsed.tradeCount} trades ({parsed.trades.filter((trade) => trade.action === "buy").length} buy /{" "}
                {parsed.trades.filter((trade) => trade.action === "sell").length} sell)
              </span>
              <span>
                {(() => {
                  const dates = parsed.trades.map((trade) => trade.date).filter(Boolean).sort();
                  return dates.length > 0 ? `${dates[0]} to ${dates[dates.length - 1]}` : ""; 
                })()}
              </span>
              <span>symbols: {parsed.positions.map((position) => position.symbol).join(", ")}</span>
              <span>
                invested{" "}
                {money(parsed.positions.reduce((sum, position) => sum + position.invested, 0))}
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
          <p style={styles.sectionTitle}>2. Symbol matching</p>
          {resolving && <p style={styles.subText}>Resolving tickers...</p>}
          <table style={styles.table}>
            <thead>
              <tr>
                <th style={styles.th}>Include</th>
                <th style={styles.th}>Symbol</th>
                <th style={styles.th}>Qty</th>
                <th style={styles.th}>Avg cost</th>
                <th style={styles.th}>Trades</th>
                <th style={styles.th}>Ticker</th>
              </tr>
            </thead>
            <tbody>
              {parsed.positions.map((position) => {
                const raw = position.symbol;
                const match = matchFor(raw);
                const pickerOpen = pickerSymbol === raw;
                return (
                  <tr key={raw}>
                    <td style={styles.td}>
                      <input
                        type="checkbox"
                        aria-label={`Include ${raw}`}
                        checked={!excluded[raw]}
                        onChange={(event) =>
                          setExcluded((previous) => {
                            const copy = { ...previous };
                            if (event.target.checked) delete copy[raw];
                            else copy[raw] = true;
                            return copy;
                          })
                        }
                      />
                    </td>
                    <td style={styles.td}>{raw}</td>
                    <td style={styles.td}>{units(position.quantity)}</td>
                    <td style={styles.td}>{position.avgCost ? money(position.avgCost) : "—"}</td>
                    <td style={styles.td}>{position.buys} buy / {position.sells} sell</td>
                    <td style={styles.td}>
                      {pickerOpen ? (
                        <SymbolPicker
                          scheme={raw}
                          ctx={ctx}
                          onPick={(result) => setPick(raw, result)}
                          onBack={() => setPickerSymbol(null)}
                        />
                      ) : (
                        <select
                          style={styles.symbolSelect}
                          value=""
                          aria-label={`Ticker for ${raw}`}
                          onChange={(event) => {
                            if (event.target.value === "search") setPickerSymbol(raw);
                          }}
                        >
                          <option value="">
                            {match ? `Auto (${match.symbol})` : "Keep as-is (unmatched)"}
                          </option>
                          <option value="search">Search ticker…</option>
                        </select>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {parsed && (
        <div style={styles.section}>
          <p style={styles.sectionTitle}>3. Import</p>
          <div style={styles.accountRow}>
            <select
              style={styles.select}
              aria-label="Account"
              value={defaultAccountId}
              onChange={(event) => {
                setSelectedId(event.target.value);
                setChecked(null);
              }}
            >
              <option value="">Select an account...</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name} ({account.currency}, {account.accountType}
                  {account.trackingMode ? `, ${account.trackingMode}` : ""})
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
          {selectedAccount &&
            selectedAccount.trackingMode &&
            selectedAccount.trackingMode !== "TRANSACTIONS" && (
              <p style={{ ...styles.subText, color: "#b45309" }}>
                This account tracks a holdings snapshot, not transactions. Switch it to Transactions tracking on the account page before importing — trades only drive an TRANSACTIONS-tracked portfolio.
              </p>
            )}
                    <div style={{ marginTop: 14 }}>
            <div
              style={{ fontSize: 13, opacity: 0.85 }}
            >
              Snapshot date and balance are per-trade here — nothing to set.
            </div>
          </div>
                    <p style={{ ...styles.subText, marginTop: 10 }}>
            Each row imports as an activity: BUY or SELL with quantity, price, brokerage fees and
            STT; zero-priced rows are free buys. Trades drive a portfolio only in an TRANSACTIONS-tracked
            account — switch any Holdings account's tracking mode on its account page.
          </p>
          <div style={{ marginTop: 14 }}>
            <button
              style={{
                ...styles.primaryButton,
                background: "#8b5cf6",
                color: "white",
                ...(checking || !canValidate ? styles.disabledButton : {}),
              }}
              type="button"
              onClick={() => void runCheck()}
              disabled={checking || !canValidate}
            >
              {checking ? "Validating..." : "Validate with Wealthfolio"}
            </button>
            <button
              style={{
                ...styles.primaryButton,
                background: "rgb(37,99,235)",
                color: "white",
                marginLeft: "10px",
                ...(importing || !checked ? styles.disabledButton : {}),
              }}
              type="button"
              onClick={() => void runImport()}
              disabled={importing || !checked}
            >
              {importing ? "Importing..." : "Import transactions"}
            </button>
          </div>
          {checked && (
            <>
              <div style={{ ...styles.statsRow, marginTop: 14 }}>
                <span>{checked.filter((row) => row.isValid && !row.duplicateOfId).length} ready</span>
                <span>{checked.filter((row) => row.duplicateOfId).length} duplicates (already imported)</span>
                <span>{checked.filter((row) => !row.isValid && !row.duplicateOfId).length} invalid</span>
              </div>
              <table style={styles.table}>
                <thead>
                  <tr>
                    <th style={styles.th}>Date</th>
                    <th style={styles.th}>Type</th>
                    <th style={styles.th}>Symbol</th>
                    <th style={styles.th}>Qty</th>
                    <th style={styles.th}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {checked.slice(0, 100).map((row, index) => (
                    <tr
                      key={row.sourceRecordId ?? index}
                      style={row.isValid && !row.duplicateOfId ? undefined : styles.flaggedRow}
                    >
                      <td style={styles.td}>{row.date ? String(row.date).slice(0, 10) : "—"}</td>
                      <td style={styles.td}>{row.activityType}</td>
                      <td style={styles.td}>{row.symbol ?? "—"}</td>
                      <td style={styles.td}>{row.quantity ?? "—"}</td>
                      <td style={styles.td}>
                        {row.duplicateOfId
                          ? "duplicate"
                          : row.isValid
                            ? "ready"
                            : Object.values(row.errors ?? {}).flat()[0] ?? "invalid"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {checked.length > 100 && (
                <p style={styles.subText}>+{checked.length - 100} more rows not listed.</p>
              )}
            </>
          )}
        </div>
      )}
      {defaultAccountId && (
        <div style={styles.section}>
          <p style={styles.sectionTitle}>Stored snapshots</p>
          <p style={styles.subText}>
            A holdings account keeps one snapshot per date; re-importing the same date replaces it,
            deleting removes it outright.
          </p>
          {snapshotsLoading ? (
            <p style={styles.subText}>Loading snapshots...</p>
          ) : storedSnapshots.length === 0 ? (
            <p style={styles.subText}>No snapshots stored for this account.</p>
          ) : (
            <table style={styles.table}>
              <thead>
                <tr>
                  <th style={styles.th}>Date</th>
                  <th style={styles.th}>Positions</th>
                  <th style={styles.th}>Source</th>
                  <th style={styles.th}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {storedSnapshots.map((snapshot) => (
                  <tr key={snapshot.id}>
                    <td style={styles.td}>{snapshot.snapshotDate}</td>
                    <td style={styles.td}>{snapshot.positionCount}</td>
                    <td style={styles.td}>{snapshot.source || "—"}</td>
                    <td style={styles.td}>
                      {confirmingDate === snapshot.snapshotDate ? (
                        <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
                          <span style={{ color: "#b91c1c" }}>
                            Remove all {snapshot.snapshotDate} positions?
                          </span>
                          <button
                            style={{ ...styles.button, color: "#b91c1c", borderColor: "#b91c1c" }}
                            type="button"
                            disabled={deletingDate !== null}
                            onClick={() => void deleteSnapshot(snapshot.snapshotDate)}
                          >
                            {deletingDate === snapshot.snapshotDate ? "Deleting..." : "Confirm delete"}
                          </button>
                          <button
                            style={styles.button}
                            type="button"
                            disabled={deletingDate !== null}
                            onClick={() => setConfirmingDate(null)}
                          >
                            Keep
                          </button>
                        </span>
                      ) : (
                        <button
                          style={styles.button}
                          type="button"
                          disabled={deletingDate !== null}
                          onClick={() => setConfirmingDate(snapshot.snapshotDate)}
                          aria-label={`Delete snapshot ${snapshot.snapshotDate}`}
                        >
                          Delete
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
