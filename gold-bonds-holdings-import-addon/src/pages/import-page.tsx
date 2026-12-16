import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type {
  AddonContext,
  CheckSnapshotImportResult,
  Holding,
  Quote,
  SnapshotInput,
  SnapshotPositionInput,
} from "@wealthfolio/addon-sdk";
import { parseGoldPositions, type GoldPosition, type GoldPositions } from "../lib/goldpositions";

const PRESET_CURRENCY = "INR";
const GOLD_LAST_ACCOUNT_KEY = "goldHoldingsLastAccountId";

const todayIso = (): string => new Date().toISOString().slice(0, 10);

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A holding matches a position when its instrument symbol (or the holding id,
 * which the app treats as the asset key) equals the SGB-<series> symbol or
 * ends with it, case-insensitively — the host creates the asset from the
 * snapshot's symbol and may qualify or key it.
 */
const goldHoldingsMatch = (holding: Holding, symbol: string): boolean => {
  const instrumentSymbol = holding.instrument?.symbol ?? "";
  const candidates = [instrumentSymbol, holding.id];
  const key = symbol.toUpperCase();
  return candidates.some((candidate) => {
    const upper = candidate.toUpperCase();
    return upper === key || upper.endsWith(key);
  });
};

/** The statement's market rate becomes the asset's first (manual) quote. */
const buildQuote = (position: GoldPosition, assetId: string, date: string): Quote => ({
  id: `manual-${position.symbol}-${date}`,
  createdAt: new Date().toISOString(),
  dataSource: "MANUAL",
  timestamp: `${date}T00:00:00`,
  assetId,
  open: position.marketRate,
  high: position.marketRate,
  low: position.marketRate,
  close: position.marketRate,
  adjclose: position.marketRate,
  volume: 0,
  currency: PRESET_CURRENCY,
});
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
export function ImportPage({ ctx }: { ctx: AddonContext }) {
  const [parsed, setParsed] = useState<GoldPositions | null>(null);
  const [fileName, setFileName] = useState("");
  const [parseError, setParseError] = useState<string | null>(null);
  const [checked, setChecked] = useState<CheckSnapshotImportResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [importing, setImporting] = useState(false);
  const [resultBanner, setResultBanner] = useState<string | null>(null);
  const [trackingHint, setTrackingHint] = useState<string | null>(null);
  const [snapshotDate, setSnapshotDate] = useState<string>(todayIso());
  const [cashBalance, setCashBalance] = useState("0");
  const [seedQuotes, setSeedQuotes] = useState(true);
  const [seedNote, setSeedNote] = useState<string | null>(null);
  const [newAccountName, setNewAccountName] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const seedRunningRef = useRef(false);
  const [seedRunning, setSeedRunning] = useState(false);

  const { data: accounts = [], refetch } = useQuery({
    queryKey: ["gold-holdings-accounts"],
    queryFn: () => ctx.api.accounts.getAll(),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    let cancelled = false;
    ctx.api.storage.get(GOLD_LAST_ACCOUNT_KEY).then((stored) => {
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

  const selectedAccount = accounts.find((account) => account.id === defaultAccountId);

  const canValidate = Boolean(
    parsed &&
    parsed.positions.length > 0 &&
    defaultAccountId &&
    !checking &&
    !importing &&
    !seedRunning,
  );
  const onFilePicked = async (file: File | undefined) => {
    if (!file) return;
    setFileName(file.name);
    setParseError(null);
    setChecked(null);
    setResultBanner(null);
    setSeedNote(null);
    setTrackingHint(null);
    setSnapshotDate(todayIso());
    setCashBalance("0");
    try {
      const bundle = parseGoldPositions(new Uint8Array(await file.arrayBuffer()));
      setParsed(bundle);
    } catch (error) {
      setParsed(null);
      setParseError((error as Error).message);
      ctx.api.logger.error(`Gold-bonds parse failed: ${(error as Error).message}`);
    }
  };

  const buildSnapshot = (): SnapshotInput | null => {
    if (!parsed || !defaultAccountId) return null;
    // SGBs have no market-data provider: import them as MANUAL-priced so the
    // host stores the position at its average cost and, when no quote exists
    // yet, adds an avg-cost first price; the statement's market rate then
    // replaces it (same manual-quote id, same date) and stays user-editable.
    const positions: (SnapshotPositionInput & { quoteMode?: string })[] = parsed.positions.map(
      (position) => ({
        symbol: position.symbol,
        quantity: String(position.quantity),
        avgCost: position.avgCost ? String(position.avgCost) : undefined,
        currency: PRESET_CURRENCY,
        quoteMode: "MANUAL",
      }),
    );
    return {
      date: snapshotDate,
      positions,
      cashBalances: { [PRESET_CURRENCY]: cashBalance.trim() || "0" },
    };
  };

  const runCheck = async () => {
    const snapshot = buildSnapshot();
    if (!snapshot || !defaultAccountId) return;
    setChecking(true);
    setResultBanner(null);
    try {
      const reviewed = await ctx.api.snapshots.checkImport(defaultAccountId, [snapshot]);
      setChecked(reviewed);
      void ctx.api.storage.set(GOLD_LAST_ACCOUNT_KEY, defaultAccountId);
    } catch (error) {
      setResultBanner(`Validation failed: ${(error as Error).message}`);
      ctx.api.logger.error(`snapshots.checkImport failed: ${(error as Error).message}`);
    } finally {
      setChecking(false);
    }
  };

  /** Best-effort quote seeding after import; never blocks or fails the import. */
  const runQuoteSeeding = async (accountId: string, positions: GoldPosition[]) => {
    let matched: { holding: Holding; position: GoldPosition }[] = [];
    let unmatched: string[] = [];
    const failed: string[] = [];
    let readable = true;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        const holdings = await ctx.api.portfolio.getHoldings(accountId);
        matched = [];
        unmatched = [];
        for (const position of positions) {
          const holding = holdings.find((candidate) =>
            goldHoldingsMatch(candidate, position.symbol),
          );
          if (holding) matched.push({ holding, position });
          else unmatched.push(position.symbol);
        }
      } catch {
        readable = false;
        matched = [];
        unmatched = positions.map((position) => position.symbol);
      }
      if (unmatched.length === 0 || attempt === 3) break;
      await sleep(1500);
    }
    let seeded = 0;
    for (const { holding, position } of matched) {
      try {
        // The snapshot creates the assets market-quoted; nothing serves them,
        // and quote sync reports a failure for each. Manual quoting first.
        await ctx.api.assets.updateQuoteMode(holding.id, "MANUAL");
        await ctx.api.quotes.update(holding.id, buildQuote(position, holding.id, snapshotDate));
        seeded += 1;
      } catch (error) {
        failed.push(`${position.symbol}: ${(error as Error).message}`);
      }
    }
    return { seeded, unmatched, failed, readable };
  };
  const runImport = async () => {
    const snapshot = buildSnapshot();
    if (!snapshot || !defaultAccountId || !parsed) return;
    setImporting(true);
    setResultBanner(null);
    setSeedNote(null);
    try {
      const result = await ctx.api.snapshots.importSnapshots(defaultAccountId, [snapshot]);
      const parts = [`Imported ${result.snapshotsImported} snapshot(s)`];
      if (result.snapshotsFailed > 0) {
        parts.push(`failed ${result.snapshotsFailed}`);
        parts.push(...result.errors);
      }
      setResultBanner(parts.join(" — "));
      setChecked(null);
      ctx.api.query.invalidateQueries(["holdings"]);
      ctx.api.query.invalidateQueries(["portfolio"]);
      if (seedQuotes && result.snapshotsImported > 0 && result.snapshotsFailed === 0) {
        if (seedRunningRef.current) return;
        seedRunningRef.current = true;
        setSeedRunning(true);
        void (async () => {
          try {
            const outcome = await runQuoteSeeding(defaultAccountId, parsed.positions);
            const lines: string[] = [];
            if (outcome.seeded > 0) {
              lines.push(`Seeded ${outcome.seeded} quote(s) from the statement's market rate.`);
            } else if (!outcome.readable) {
              lines.push("Quote seeding skipped: holdings were not readable after import.");
            } else {
              lines.push("No quotes seeded.");
            }
            if (outcome.unmatched.length > 0) {
              lines.push(
                `${outcome.unmatched.join(", ")} not yet visible — seed will not include them.`,
              );
            }
            if (outcome.failed.length > 0) {
              lines.push(`Quote updates failed: ${outcome.failed.join("; ")}`);
            }
            setSeedNote(lines.join(" "));
            ctx.api.query.invalidateQueries(["holdings"]);
            ctx.api.query.invalidateQueries(["portfolio"]);
          } finally {
            seedRunningRef.current = false;
            setSeedRunning(false);
          }
        })();
      }
    } catch (error) {
      setResultBanner(`Import failed: ${(error as Error).message}`);
      ctx.api.logger.error(`snapshots.importSnapshots failed: ${(error as Error).message}`);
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
        trackingMode: "HOLDINGS",
        isDefault: false,
        isActive: true,
      });
      setNewAccountName("");
      if (account.trackingMode !== "HOLDINGS") {
        setTrackingHint(
          "The created account does not report Holdings tracking. Switch it to Holdings on the account page before importing.",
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
      <h1 style={styles.title}>Gold Bonds Import</h1>
      <p style={styles.hintText}>
        Imports the gold-bonds holdings export as a Holdings snapshot: one snapshot per date, one
        position per bond series (SGB-&lt;series&gt;, quantity + average cost), and the statement's
        market rate seeded as each asset's first quote. Wealthfolio keeps pricing it after that.
      </p>

      {parseError && <div style={{ ...styles.banner, ...styles.errorBanner }}>{parseError}</div>}
      {trackingHint && <div style={{ ...styles.banner, ...styles.warnBanner }}>{trackingHint}</div>}
      {resultBanner && <div style={{ ...styles.banner, ...styles.okBanner }}>{resultBanner}</div>}
      {seedNote && <div style={{ ...styles.banner, ...styles.okBanner }}>{seedNote}</div>}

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
              <span>{parsed.positionCount} positions</span>
              <span>symbols: {parsed.positions.map((position) => position.symbol).join(", ")}</span>
              <span>
                invested{" "}
                {money(parsed.positions.reduce((sum, position) => sum + position.invested, 0))}
              </span>
              <span>
                current{" "}
                {money(parsed.positions.reduce((sum, position) => sum + position.currentValue, 0))}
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
            <p style={{ ...styles.subText, marginTop: 10 }}>
              Gold bonds have no provider ticker; each position imports as SGB-&lt;series&gt; and is
              manual-quoted. The statement's market rate seeds the first quote so values are live
              from day one.
            </p>
          </>
        )}
      </div>

      {parsed && (
        <div style={styles.section}>
          <p style={styles.sectionTitle}>2. Snapshot</p>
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
              placeholder={`Or create an ${PRESET_CURRENCY} holdings account named...`}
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
            selectedAccount.trackingMode !== "HOLDINGS" && (
              <p style={{ ...styles.subText, color: "#b45309" }}>
                This account tracks transactions, not holdings. Switch it to Holdings tracking on
                the account page before importing.
              </p>
            )}
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginTop: 14 }}>
            <div>
              <label className="text-sm font-medium">Snapshot date</label>
              <div>
                <input
                  style={styles.input}
                  type="date"
                  aria-label="Snapshot date"
                  value={snapshotDate}
                  onChange={(event) => {
                    setSnapshotDate(event.target.value);
                    setChecked(null);
                  }}
                />
              </div>
            </div>
            <div>
              <label className="text-sm font-medium">Cash balance ({PRESET_CURRENCY})</label>
              <div>
                <input
                  style={styles.input}
                  type="text"
                  aria-label="Cash balance"
                  value={cashBalance}
                  onChange={(event) => {
                    setCashBalance(event.target.value);
                    setChecked(null);
                  }}
                  placeholder="0"
                />
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center" }}>
              <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={seedQuotes}
                  onChange={(event) => setSeedQuotes(event.target.checked)}
                />
                Seed quotes from the statement's market rate
              </label>
            </div>
          </div>
          <p style={{ ...styles.subText, marginTop: 10 }}>
            The snapshot stores quantity and average cost; Wealthfolio prices it with quotes — the
            seeded market rate makes values live from day one, then updates come from you or a
            connected source.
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
              {importing ? "Importing..." : "Import snapshot"}
            </button>
            <button
              style={{
                ...styles.button,
                marginLeft: "10px",
                ...(seedRunning || !parsed || !defaultAccountId ? styles.disabledButton : {}),
              }}
              type="button"
              onClick={() => {
                if (!parsed || !defaultAccountId) return;
                if (seedRunningRef.current) return;
                seedRunningRef.current = true;
                setSeedRunning(true);
                setSeedNote(null);
                void (async () => {
                  try {
                    const outcome = await runQuoteSeeding(defaultAccountId, parsed.positions);
                    const lines: string[] = [];
                    if (outcome.seeded > 0) {
                      lines.push(
                        `Seeded ${outcome.seeded} quote(s) from the statement's market rate.`,
                      );
                    } else if (!outcome.readable) {
                      lines.push("Quote seeding skipped: holdings were not readable.");
                    } else {
                      lines.push("No quotes seeded.");
                    }
                    if (outcome.unmatched.length > 0) {
                      lines.push(
                        `${outcome.unmatched.join(", ")} not yet visible — seed will not include them.`,
                      );
                    }
                    if (outcome.failed.length > 0) {
                      lines.push(`Quote updates failed: ${outcome.failed.join("; ")}`);
                    }
                    setSeedNote(lines.join(" "));
                  } finally {
                    seedRunningRef.current = false;
                    setSeedRunning(false);
                    ctx.api.query.invalidateQueries(["holdings"]);
                    ctx.api.query.invalidateQueries(["portfolio"]);
                  }
                })();
              }}
              disabled={seedRunning || !parsed || !defaultAccountId}
            >
              {seedRunning ? "Seeding..." : "Seed quotes now"}
            </button>
          </div>

          {checked && (
            <>
              <div style={{ ...styles.statsRow, marginTop: 14 }}>
                <span>
                  {checked.symbols.filter((symbol) => symbol.found).length} of{" "}
                  {checked.symbols.length} symbols matched to assets
                </span>
              </div>
              {checked.existingDates.length > 0 && (
                <div style={{ ...styles.banner, ...styles.warnBanner }}>
                  This snapshot replaces the existing one for {checked.existingDates.join(", ")}.
                </div>
              )}
              <table style={styles.table}>
                <thead>
                  <tr>
                    <th style={styles.th}>Symbol</th>
                    <th style={styles.th}>Asset</th>
                    <th style={styles.th}>Match</th>
                  </tr>
                </thead>
                <tbody>
                  {checked.symbols.map((symbol) => (
                    <tr key={symbol.symbol}>
                      <td style={styles.td}>{symbol.symbol}</td>
                      <td style={styles.td}>{symbol.assetName ?? "—"}</td>
                      <td style={styles.td}>{symbol.found ? "found" : "new"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {checked.validationErrors.length > 0 && (
                <div style={{ ...styles.banner, ...styles.errorBanner }}>
                  {checked.validationErrors.map((error) => (
                    <div key={error}>{error}</div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
