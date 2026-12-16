import * as XLSX from "xlsx";
import type { ActivityImport } from "@wealthfolio/addon-sdk";

/**
 * Preset: the ICICI Direct equity trade history ("PortFolioEqtAll", downloaded
 * via Portfolio → Stocks → Download) — a contract-note ledger with the header
 * row Stock Symbol | Company Name | ISIN Code | Action | Quantity | Transaction
 * Price | Brokerage | Transaction Charges | StampDuty | Segment | STT Paid/Not
 * Paid | Remarks | Transaction Date | Exchange, one row per transaction.
 *
 * Everything imports as activities: every Buy/Sell row becomes a Wealthfolio
 * BUY/SELL (quantity, unit price, fee = brokerage + charges + stamp duty,
 * tax = STT) with its own date; zero-priced rows (bonus, demerger, off-market
 * transfer) import as free buys at price 0 with no charges, which is how the
 * host models free allotments. Dedupe ids are content keys
 * (code|date|action|qty|price|remarks) with `#2`… suffixes for in-file
 * repeats, stored host-side as `addon:<addon id>:<id>`, so re-running the
 * same file cannot duplicate trades. The per-symbol aggregates (net
 * quantity, moving-average cost, buy/sell counts) feed the review table only.
 */

export interface EqTrade {
  /** Stable dedupe key: code|date|action|qty|price|remarks (+ suffix on repeat). */
  key: string;
  /** yyyy-mm-dd, or "" when the row's date is unreadable. */
  date: string;
  action: "buy" | "sell";
  /** ICICI's statement code, e.g. HDFBAN. */
  symbol: string;
  companyName: string;
  quantity: number;
  price: number;
  /** Brokerage + transaction charges + stamp duty. */
  fee: number;
  /** STT. */
  tax: number;
  exchangeMic?: string;
  remark: string;
}

export interface EqPosition {
  symbol: string;
  /** Net quantity across the ledger (0 when bought-and-sold-out). */
  quantity: number;
  /** Moving-average cost of the remaining quantity; 0 for zero-cost stock. */
  avgCost: number;
  invested: number;
  buys: number;
  sells: number;
}

export interface EqLedger {
  trades: EqTrade[];
  positions: EqPosition[];
  warnings: string[];
  tradeCount: number;
}

export interface EqTradeMatch {
  /** Ticker to import the statement code as. */
  symbol: string;
  exchangeMic?: string;
  quoteCcy?: string;
}

const QUANTITY_EPSILON = 1e-6;
const COST_EPSILON = 0.005;

function normalizeHeader(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Indian format: comma thousands separators, dot decimals. Tolerates ₹. */
function toNumber(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  const cleaned = String(raw ?? "").replace(/[,\s₹]/g, "");
  if (!cleaned) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

/** Trade dates arrive as Date objects (cellDates), Excel serials, or dd/mm/yyyy text. */
function toTimestamp(raw: unknown): number | null {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) return raw.getTime();
  if (typeof raw === "number" && Number.isFinite(raw)) {
    // Excel serial: days since 1899-12-30.
    return Math.round((raw - 25569) * 86_400_000);
  }
  const text = String(raw ?? "").trim();
  if (!text) return null;
  const dayFirst = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(text);
  if (dayFirst) {
    let year = Number(dayFirst[3]);
    if (year < 100) year += year < 70 ? 2000 : 1900;
    const parsed = new Date(year, Number(dayFirst[2]) - 1, Number(dayFirst[1]));
    return Number.isNaN(parsed.getTime()) ? null : parsed.getTime();
  }
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed.getTime();
}

const isoDay = (ts: number): string => new Date(ts).toISOString().slice(0, 10);

/** NSE/BSE exchange names to ISO MICs. */
const EXCHANGE_MIC: Record<string, string> = { NSE: "XNSE", BSE: "XBOM" };

/** Moving-average walk for one symbol's review-table aggregate. */
function aggregate(trades: EqTrade[]): EqPosition {
  let quantity = 0;
  let cost = 0;
  let buys = 0;
  let sells = 0;
  for (const trade of trades) {
    if (trade.action === "buy") {
      buys += 1;
      quantity += trade.quantity;
      cost += trade.quantity * trade.price;
    } else {
      sells += 1;
      const average = quantity > 0 ? cost / quantity : 0;
      const release = Math.min(trade.quantity, Math.max(quantity, 0));
      cost -= release * average;
      quantity -= trade.quantity;
    }
  }
  if (Math.abs(quantity) < QUANTITY_EPSILON) quantity = 0;
  if (Math.abs(cost) < COST_EPSILON) cost = 0;
  const avgCost = quantity > 0 ? cost / quantity : 0;
  return { symbol: trades[0].symbol, quantity, avgCost, invested: avgCost * quantity, buys, sells };
}

export function parseEqLedger(data: Uint8Array): EqLedger {
  const workbook = XLSX.read(data, { type: "array", cellDates: true });
  const sheetName = workbook.SheetNames[0];
  const sheet = sheetName ? workbook.Sheets[sheetName] : undefined;
  if (!sheet) throw new Error("The workbook has no sheets to import.");
  const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: "" });

  // Sniff the header row over 20 rows. The trade history carries "Stock
  // Symbol" + "Action"; the old per-holding Eqportfolio header means the
  // addon no longer imports holdings here.
  let headerIndex = -1;
  let sawLegacyHeader = false;
  for (let i = 0; i < Math.min(grid.length, 20); i += 1) {
    const headers = (grid[i] ?? []).map((cell) => normalizeHeader(String(cell ?? "")));
    if (headers.includes("stocksymbol") && headers.includes("action")) {
      headerIndex = i;
      break;
    }
    if (headers.includes("symbol") && (headers.includes("qty") || headers.includes("quantity"))) {
      sawLegacyHeader = true;
    }
  }
  if (headerIndex === -1) {
    if (sawLegacyHeader) {
      throw new Error(
        "This is the older per-holding Eqportfolio export. This addon now imports transactions only — re-export from ICICI Direct via Portfolio → Stocks → Download.",
      );
    }
    throw new Error('No trade-history header row ("Stock Symbol" / "Action") found.');
  }

  const headerRow = grid[headerIndex] ?? [];
  const column = (...names: string[]): number =>
    headerRow.findIndex((cell) => names.includes(normalizeHeader(String(cell ?? ""))));
  const colSymbol = column("stocksymbol", "symbol");
  const colCompany = column("companyname");
  const colAction = column("action");
  const colQty = column("quantity", "qty");
  const colPrice = column("transactionprice", "price", "rate");
  const colDate = column("transactiondate", "date");
  const colExchange = column("exchange");
  const colRemarks = column("remarks", "remark");
  const colBrokerage = column("brokerage");
  const colCharges = column("transactioncharges", "charges");
  const colStamp = column("stampduty");
  const colStt = column("sttpaidnotpaid", "stt");
  if (colSymbol === -1 || colAction === -1 || colQty === -1) {
    throw new Error("Required trade columns (Stock Symbol, Action, Quantity) are missing.");
  }

  const warnings: string[] = [];
  const trades: EqTrade[] = [];
  let skippedTotals = 0;
  let unreadable = 0;
  let unknownActions = 0;
  let zeroPrice = 0;
  let zeroPriceWithFees = 0;
  let badDates = 0;

  for (let i = headerIndex + 1; i < grid.length; i += 1) {
    const cells = grid[i] ?? [];
    const symbol = String(cells[colSymbol] ?? "").trim();
    if (!symbol) continue; // blank spacer row
    if (/^(grand\s+)?total$/i.test(symbol)) {
      skippedTotals += 1;
      continue;
    }
    const quantity = toNumber(cells[colQty]);
    if (quantity === null || quantity <= 0) {
      unreadable += 1;
      continue;
    }
    const action = String(cells[colAction] ?? "").trim().toLowerCase();
    if (action !== "buy" && action !== "sell") {
      unknownActions += 1;
      continue;
    }
    const price = toNumber(cells[colPrice]) ?? 0;
    const remark = String(cells[colRemarks] ?? "").trim();
    const fee =
      (toNumber(cells[colBrokerage]) ?? 0) +
      (toNumber(cells[colCharges]) ?? 0) +
      (toNumber(cells[colStamp]) ?? 0);
    const tax = toNumber(cells[colStt]) ?? 0;
    if (price === 0) {
      zeroPrice += 1;
      if (fee > 0 || tax > 0) zeroPriceWithFees += 1;
    }
    const ts = toTimestamp(cells[colDate]);
    if (ts === null) badDates += 1;
    trades.push({
      key: "",
      date: ts === null ? "" : isoDay(ts),
      action,
      symbol,
      companyName: String(cells[colCompany] ?? "").trim(),
      quantity,
      price,
      fee,
      tax,
      exchangeMic: EXCHANGE_MIC[String(cells[colExchange] ?? "").trim().toUpperCase()] ?? undefined,
      remark,
    });
  }

  // In-file dedupe keys: identical (code|date|action|qty|price|remarks) rows
  // get `#2`, `#3`… suffixes so a genuine repeat is not collapsed.
  const seen = new Map<string, number>();
  for (const trade of trades) {
    const base = [
      trade.symbol,
      trade.date,
      trade.action,
      String(trade.quantity),
      trade.price.toFixed(2),
      trade.remark,
    ].join("|");
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    trade.key = count === 1 ? base : `${base}#${count}`;
  }

  // Review-table aggregates per symbol, in date order within the walk.
  const bySymbol = new Map<string, EqTrade[]>();
  const ordered = trades
    .slice()
    .sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? -1 : 1));
  for (const trade of ordered) {
    const list = bySymbol.get(trade.symbol) ?? [];
    list.push(trade);
    bySymbol.set(trade.symbol, list);
  }
  const positions: EqPosition[] = [...bySymbol.keys()].sort().map((symbol) =>
    aggregate(bySymbol.get(symbol) ?? []),
  );

  if (skippedTotals > 0) warnings.push(`Skipped ${skippedTotals} total row(s).`);
  if (unreadable > 0)
    warnings.push(`Skipped ${unreadable} row(s) with an unreadable or zero quantity.`);
  if (unknownActions > 0)
    warnings.push(`Skipped ${unknownActions} row(s) whose action is neither Buy nor Sell.`);
  if (badDates > 0)
    warnings.push(`${badDates} row(s) have an unreadable date and import without one.`);
  if (zeroPrice > 0)
    warnings.push(
      `${zeroPrice} row(s) priced at zero (bonus, demerger or off-market transfer) import as free buys at no cost.`,
    );
  if (zeroPriceWithFees > 0)
    warnings.push(
      `${zeroPriceWithFees} zero-priced row(s) carry brokerage/charges; a free buy should be fee-free and these may fail validation.`,
    );
  const zeroNet = positions.filter((p) => p.quantity === 0).length;
  if (zeroNet > 0)
    warnings.push(
      `${zeroNet} stock(s) net to zero (bought and fully sold within the ledger); their trades still import.`,
    );

  return { trades, positions, warnings, tradeCount: trades.length };
}

export function buildTradeActivities(
  trades: EqTrade[],
  options: { accountId: string; resolve?: (code: string) => EqTradeMatch | undefined },
): ActivityImport[] {
  return trades.map((trade) => {
    const resolved = options.resolve?.(trade.symbol);
    const row: ActivityImport = {
      accountId: options.accountId,
      activityType: trade.action === "sell" ? "SELL" : "BUY",
      date: trade.date,
      currency: "INR",
      symbol: resolved?.symbol ?? trade.symbol,
      symbolName: trade.companyName || undefined,
      quantity: trade.quantity.toFixed(3),
      unitPrice: trade.price.toFixed(4),
      fee: trade.fee > 0 ? trade.fee.toFixed(2) : undefined,
      tax: trade.tax > 0 ? trade.tax.toFixed(2) : undefined,
      exchangeMic: resolved?.exchangeMic ?? trade.exchangeMic,
      quoteCcy: resolved?.quoteCcy,
      instrumentType: "EQUITY",
      comment: trade.remark || undefined,
      sourceRecordId: `eq:${trade.key}`,
      isValid: true,
      isDraft: false,
    };
    return row;
  });
}
