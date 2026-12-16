import type { ActivityImport } from "@wealthfolio/addon-sdk";
import type { CellLine } from "./lines";

/**
 * Parser for the CAMS/KFintech "Consolidated Account Statement" PDF, fed the
 * reconstructed lines of cells (see ./lines). Pure apart from WebCrypto
 * hashing, so the Node probe runs the exact same code.
 *
 * Layout, per scheme block (a folio can hold several):
 * - optional AMC name line;
 * - "Folio No: <n> / <n> | PAN: … | KYC: …" — the folio is only ever hashed;
 * - holder name line (skipped, never read);
 * - scheme header "<CODE>-<Scheme Name> (Non-Demat) - ISIN: <ISIN>(Advisor: …)
 *   | Registrar : CAMS|KFINTECH", wrapped over 1-3 lines; the ISIN itself can
 *   split across a line break;
 * - "Nominee …" lines (noise), "Opening Unit Balance: <n>";
 * - transaction rows: a DD-Mon-YYYY date, a description, then 0-4 numbers in
 *   the order Amount | Units | Price | Unit Balance. Indian number format,
 *   negatives in parentheses. Undated lines continue the previous row's
 *   description (wrap-fold);
 * - "Closing Unit Balance: … NAV on <d>: INR … Total Cost Value: … Market
 *   Value on <d>: INR …" closes the block; the load-structure notes after it
 *   are noise until the next folio line.
 * Page furniture (page numbers, the title, the period line, the table header,
 * the CAMSCASWS version line) is dropped wherever it appears.
 */

export interface CamsPeriod {
  from?: string;
  to?: string;
}

/** Side facts per sourceRecordId, used by cash balancing and dispositions. */
export interface RowMeta {
  isin: string;
  /** Switch / lateral shift / merger leg: cash balancing skips it. */
  internal?: boolean;
  /** DIVIDEND that was reinvested (paired with a BUY): no cash moves. */
  reinvest?: boolean;
}

export interface CamsBlockSummary {
  index: number;
  isin: string;
  isinValid: boolean;
  /** Full scheme display name as written on the statement. */
  displayName: string;
  /** Display name without "(erstwhile …)" notes. */
  symbol: string;
  opening: number | null;
  closing: number | null;
  nav: number | null;
  navDate?: string;
  costValue: number | null;
  marketValue: number | null;
  /** Σ signed units of the block's unit-moving rows. */
  netUnits: number;
  /** Unit-moving rows in the block. */
  txnCount: number;
  /** opening + netUnits == closing (±0.001); null when a side is missing. */
  chainOk: boolean | null;
  /** Rows whose printed Unit Balance disagreed with the running balance. */
  rowChainBreaks: number;
}

export interface SchemeSummary {
  isin: string;
  displayName: string;
  symbol: string;
  blocks: number;
  txnCount: number;
  netUnits: number;
  /** Σ closing units of the scheme's blocks (null when none printed one). */
  closingUnits: number | null;
}

export interface CamsStats {
  feeAttached: number;
  feeStandalone: number;
  taxAttached: number;
  taxStandalone: number;
  segregated: number;
  internal: number;
  reversal: number;
  dividendPayout: number;
  dividendReinvest: number;
  balanceOnlyRows: number;
  /** Rows by count of trailing numeric cells (0-4), for layout diagnostics. */
  numericShapes: Record<string, number>;
}

/** Redemption amount semantics measured on the statement itself. */
export interface RedemptionEvidence {
  /** Redemptions with units, price and an attached STT. */
  samples: number;
  /** Median |(|Amount| − units×price)| / (units×price). */
  medianRelDeltaGross: number | null;
  /** Median |(|Amount| − (units×price − STT))| / (units×price). */
  medianRelDeltaNet: number | null;
  /** Which reading fits better. */
  amountIs: "gross" | "net" | "unknown";
  /** Purchases with units, price and an attached stamp duty. */
  buySamples: number;
  /** Median |(|Amount| − units×price)| / (units×price). */
  buyMedianRelDeltaInvested: number | null;
  /** Median |(|Amount| − (units×price + stamp))| / (units×price). */
  buyMedianRelDeltaWithFee: number | null;
  /** True when the purchase Amount already includes the stamp duty. */
  buyAmountIncludesFee: boolean;
}

export interface CamsParseResult {
  rows: ActivityImport[];
  meta: Record<string, RowMeta>;
  blocks: CamsBlockSummary[];
  schemes: SchemeSummary[];
  period: CamsPeriod;
  warnings: string[];
  noiseRows: number;
  stats: CamsStats;
  redemption: RedemptionEvidence;
  /** Ids that needed a "#n" suffix because an identical row repeated. */
  suffixedIds: number;
}

const MAX_COMMENT = 90;
const MAX_NAME = 140;
const UNITS_TOLERANCE = 0.001;
const ID_JOIN = "\u001f";

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

const DATE_TOKEN = String.raw`\d{1,2}-[A-Za-z]{3}-\d{4}`;
const LEADING_DATE_RE = new RegExp(String.raw`^(${DATE_TOKEN})(?:\s+(.*))?$`);
const PERIOD_RE = new RegExp(String.raw`(${DATE_TOKEN})\s+To\s+(${DATE_TOKEN})`, "i");
const PERIOD_LINE_RE = new RegExp(String.raw`^${DATE_TOKEN}\s+To\s+${DATE_TOKEN}$`, "i");
const NUMBER_CELL_RE = /^\(?-?[\d,]*\.?\d+\)?$/;
const SCHEME_CODE_RE = /^([A-Za-z0-9]{2,15})-(\S.*)$/;
const ISIN_CAPTURE_RE = /ISIN:\s*([A-Z0-9 ]{12,16})/;
const ISIN_VALID_RE = /^[A-Z]{2}[A-Z0-9]{9}\d$/;
const PARENTHETICAL_RE = /\((?:erstwhile|formerly|earlier)[^)]*\)/gi;
const REGISTRAR_CELL_RE = /^(?:Registrar\s*:?\s*(?:CAMS|KFINTECH)?|CAMS|KFINTECH|#)$/i;

const INTERNAL_RE = /switch|lateral shift|merged/i;
const REVERSAL_RE = /reversal|reversed|rejection/i;
const STAMP_RE = /stamp duty/i;
const STT_RE = /\bstt paid\b/i;
const IDCW_REINVEST_RE = /(?:idcw|dividend)\s+reinvest/i;
const IDCW_PAYOUT_RE = /(?:idcw|dividend)\s+(?:payout|paid)/i;
const SEGREGATED_RE = /creation of units.*segregated/i;

function collapse(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function parseDate(text: string): string | null {
  const match = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(text.trim());
  if (!match) return null;
  const month = MONTHS[match[2].toLowerCase()];
  const day = Number(match[1]);
  if (!month || day < 1 || day > 31) return null;
  return `${match[3]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** "1,23,456.78" → 123456.78; "(9,999.99)" → −9999.99. */
export function parseIndianNumber(text: string): number | null {
  const trimmed = text.trim();
  if (!NUMBER_CELL_RE.test(trimmed)) return null;
  const negative = trimmed.startsWith("(") && trimmed.endsWith(")");
  const value = Number(trimmed.replace(/[(),\s]/g, ""));
  if (!Number.isFinite(value)) return null;
  return negative ? -Math.abs(value) : value;
}

function numberAfter(text: string, re: RegExp): number | null {
  const match = re.exec(text);
  return match ? parseIndianNumber(match[1]) : null;
}

const round = (value: number, places: number): number => Number(value.toFixed(places));

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

async function sha256Hex(input: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error("WebCrypto is unavailable; cannot compute stable row ids.");
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Description cleanup for comments and ids: drop the "***" markers and mask
 * any long digit run (other folios' "F.No:", bank references, application
 * numbers) so no account number leaves the statement.
 */
function cleanDescriptor(raw: string): string {
  return collapse(
    raw
      .replace(/\*+/g, " ")
      .replace(/F\.?\s*No\.?\s*:?\s*\d+/gi, "F.No:…")
      .replace(/[A-Za-z]*\d{6,}[A-Za-z0-9]*/g, "…"),
  );
}

function isFurniture(text: string, cells: CellLine): boolean {
  if (/^Page \d+ of \d+$/i.test(text)) return true;
  if (/CAMSCASWS-/.test(text)) return true;
  if (/^Consolidated Account Statement$/i.test(text)) return true;
  if (PERIOD_LINE_RE.test(text)) return true;
  if (cells[0] === "Date" && /Transaction/.test(text)) return true;
  if (cells[0] === "(INR)") return true;
  return false;
}

interface RawRow {
  date: string;
  description: string;
  numbers: number[];
  /** Line index of the row (for ordering only). */
  order: number;
}

interface RawBlock {
  folio: string;
  headerParts: string[];
  opening: number | null;
  closingText: string | null;
  rows: RawRow[];
}

function schemeNames(headerParts: string[]): {
  displayName: string;
  symbol: string;
  isin: string;
  isinValid: boolean;
} {
  const pieces = headerParts.filter((piece) => !REGISTRAR_CELL_RE.test(piece.trim()));
  const startIndex = pieces.findIndex((piece) => SCHEME_CODE_RE.test(piece));
  const joined = collapse(pieces.slice(Math.max(startIndex, 0)).join(" "));
  const codeMatch = SCHEME_CODE_RE.exec(joined);
  const body = codeMatch ? codeMatch[2] : joined;
  const nameEnd = body.search(/\s*\(Non\s*-?\s*Demat\)|\s+-\s+ISIN/i);
  const displayName = collapse(nameEnd >= 0 ? body.slice(0, nameEnd) : body).slice(0, MAX_NAME);
  const symbol =
    collapse(displayName.replace(PARENTHETICAL_RE, " ")).slice(0, MAX_NAME) || displayName;

  let isin = "";
  const isinMatch = ISIN_CAPTURE_RE.exec(joined);
  if (isinMatch) isin = isinMatch[1].replace(/\s+/g, "").slice(0, 12);
  return { displayName, symbol, isin, isinValid: ISIN_VALID_RE.test(isin) };
}

/** Split the statement's lines into blocks; every other line is noise. */
function collectBlocks(lines: CellLine[]): {
  blocks: RawBlock[];
  period: CamsPeriod;
  noiseRows: number;
} {
  const blocks: RawBlock[] = [];
  let period: CamsPeriod = {};
  let noiseRows = 0;
  type State = "outside" | "holder" | "header" | "rows" | "closed";
  let state: State = "outside";
  let current: RawBlock | null = null;
  let lastRow: RawRow | null = null;

  lines.forEach((cells, order) => {
    const text = collapse(cells.join(" "));
    if (!period.from) {
      const match = PERIOD_RE.exec(text);
      if (match) {
        period = { from: parseDate(match[1]) ?? undefined, to: parseDate(match[2]) ?? undefined };
      }
    }
    if (isFurniture(text, cells)) return;

    if (/^Folio No\s*:/i.test(cells[0])) {
      const folio = collapse(cells[0].replace(/^Folio No\s*:/i, "")).replace(/\s*\/\s*/g, "/");
      current = { folio, headerParts: [], opening: null, closingText: null, rows: [] };
      blocks.push(current);
      state = "holder";
      lastRow = null;
      return;
    }
    if (!current) return;

    if (state === "holder") {
      state = "header";
      // The line after the folio line is the holder name — skipped unread —
      // unless the statement went straight to the scheme header.
      if (!SCHEME_CODE_RE.test(cells[0])) return;
    }

    if (state === "header") {
      if (/^Opening Unit Balance/i.test(text)) {
        current.opening = numberAfter(text, /Opening Unit Balance:\s*([\d,().-]+)/i);
        state = "rows";
        return;
      }
      if (/Nominee/i.test(text)) return;
      current.headerParts.push(...cells);
      return;
    }

    if (state === "rows") {
      if (/^Closing Unit Balance/i.test(text)) {
        current.closingText = text;
        state = "closed";
        lastRow = null;
        return;
      }
      if (/^Opening Unit Balance/i.test(text)) {
        current.opening = numberAfter(text, /Opening Unit Balance:\s*([\d,().-]+)/i);
        return;
      }
      const dateMatch = LEADING_DATE_RE.exec(cells[0]);
      const iso = dateMatch ? parseDate(dateMatch[1]) : null;
      if (dateMatch && iso) {
        const rest = [...(dateMatch[2] ? [dateMatch[2]] : []), ...cells.slice(1)];
        // Trailing numeric cells, at most four: Amount | Units | Price | Balance.
        const numbers: number[] = [];
        let cut = rest.length;
        while (cut > 0 && numbers.length < 4) {
          const value = parseIndianNumber(rest[cut - 1]);
          if (value === null) break;
          numbers.unshift(value);
          cut -= 1;
        }
        const row: RawRow = {
          date: iso,
          description: collapse(rest.slice(0, cut).join(" ")),
          numbers,
          order,
        };
        current.rows.push(row);
        lastRow = row;
        return;
      }
      if (/Nominee/i.test(text) || !lastRow) {
        noiseRows += 1;
        return;
      }
      // Undated line inside the table: the previous row's description wraps.
      lastRow.description = collapse(`${lastRow.description} ${text}`);
      return;
    }
    // "closed": load-structure notes and footers until the next folio line.
  });
  return { blocks, period, noiseRows };
}

type RowKind = "BUY" | "SELL" | "DIVIDEND" | "FEE" | "TAX";

interface PendingRow {
  kind: RowKind;
  date: string;
  quantity: number | null;
  unitPrice: number | null;
  amount: number;
  fee: number;
  tax: number;
  descriptor: string;
  internal: boolean;
  reinvest: boolean;
}

export async function parseCamsLines(
  lines: CellLine[],
  currency = "INR",
): Promise<CamsParseResult> {
  const { blocks: rawBlocks, period, noiseRows: structuralNoise } = collectBlocks(lines);
  const warnings: string[] = [];
  let noiseRows = structuralNoise;
  const stats: CamsStats = {
    feeAttached: 0,
    feeStandalone: 0,
    taxAttached: 0,
    taxStandalone: 0,
    segregated: 0,
    internal: 0,
    reversal: 0,
    dividendPayout: 0,
    dividendReinvest: 0,
    balanceOnlyRows: 0,
    numericShapes: { "0": 0, "1": 0, "2": 0, "3": 0, "4": 0 },
  };
  const grossDeltas: number[] = [];
  const netDeltas: number[] = [];
  const buyNetDeltas: number[] = [];
  const buyGrossDeltas: number[] = [];
  const emitQueue: { names: ReturnType<typeof schemeNames>; folioHash: string; pending: PendingRow[] }[] = [];
  const unknownShapes = new Map<string, number>();

  const rows: ActivityImport[] = [];
  const meta: Record<string, RowMeta> = {};
  const blocks: CamsBlockSummary[] = [];
  const idCounts = new Map<string, number>();
  let suffixedIds = 0;

  for (const [blockIndex, raw] of rawBlocks.entries()) {
    const names = schemeNames(raw.headerParts);
    const folioHash = await sha256Hex(raw.folio);
    let running = raw.opening ?? 0;
    let netUnits = 0;
    let txnCount = 0;
    let rowChainBreaks = 0;
    const pending: PendingRow[] = [];

    for (const row of raw.rows) {
      const descriptor = cleanDescriptor(row.description);
      const shape = String(row.numbers.length);
      stats.numericShapes[shape] = (stats.numericShapes[shape] ?? 0) + 1;
      const isStarred = /^\*/.test(row.description);

      let amount: number | null = null;
      let units: number | null = null;
      let price: number | null = null;
      let balance: number | null = null;
      if (row.numbers.length === 4) {
        [amount, units, price, balance] = row.numbers;
      } else if (row.numbers.length === 3) {
        [units, price, balance] = row.numbers;
      } else if (row.numbers.length === 2) {
        [units, balance] = row.numbers;
      } else if (row.numbers.length === 1) {
        const only = row.numbers[0];
        if (isStarred || STAMP_RE.test(descriptor) || STT_RE.test(descriptor)) {
          amount = only;
        } else if (Math.abs(only - running) <= UNITS_TOLERANCE) {
          // A lone Unit Balance that equals the running balance: an
          // informational row (e.g. a consolidation note) that moves nothing.
          stats.balanceOnlyRows += 1;
          noiseRows += 1;
          continue;
        } else {
          unknownShapes.set(
            descriptor.slice(0, 40),
            (unknownShapes.get(descriptor.slice(0, 40)) ?? 0) + 1,
          );
          noiseRows += 1;
          continue;
        }
      }

      if (units !== null && units !== 0) {
        running += units;
        netUnits += units;
        txnCount += 1;
        if (balance !== null) {
          if (Math.abs(running - balance) > UNITS_TOLERANCE) {
            rowChainBreaks += 1;
            running = balance;
          }
        }
        const kind: RowKind = units > 0 ? "BUY" : "SELL";
        const internal = INTERNAL_RE.test(descriptor);
        const reversal = REVERSAL_RE.test(descriptor);
        if (internal) stats.internal += 1;
        if (reversal) stats.reversal += 1;
        const segregated = SEGREGATED_RE.test(descriptor) && amount === null && price === null;
        if (segregated) stats.segregated += 1;
        const quantity = Math.abs(units);
        if (IDCW_REINVEST_RE.test(descriptor) && units > 0 && amount !== null) {
          stats.dividendReinvest += 1;
          pending.push({
            kind: "DIVIDEND",
            date: row.date,
            quantity: null,
            unitPrice: null,
            amount: Math.abs(amount),
            fee: 0,
            tax: 0,
            descriptor,
            internal: false,
            reinvest: true,
          });
        }
        pending.push({
          kind,
          date: row.date,
          quantity,
          unitPrice: segregated ? 0 : price,
          amount: segregated ? 0 : Math.abs(amount ?? quantity * (price ?? 0)),
          fee: 0,
          tax: 0,
          descriptor:
            reversal && !/reversal/i.test(descriptor) ? `${descriptor} (reversal)` : descriptor,
          internal,
          reinvest: false,
        });
        continue;
      }

      if (amount !== null && STAMP_RE.test(descriptor)) {
        const target = findAttachTarget(pending, row.date, "BUY", "fee");
        if (target) {
          target.fee = round(target.fee + Math.abs(amount), 2);
          stats.feeAttached += 1;
        } else {
          stats.feeStandalone += 1;
          pending.push(standalone("FEE", row.date, Math.abs(amount), descriptor));
        }
        continue;
      }
      if (amount !== null && STT_RE.test(descriptor)) {
        const target = findAttachTarget(pending, row.date, "SELL", "tax");
        if (target) {
          target.tax = round(target.tax + Math.abs(amount), 2);
          stats.taxAttached += 1;
        } else {
          stats.taxStandalone += 1;
          pending.push(standalone("TAX", row.date, Math.abs(amount), descriptor));
        }
        continue;
      }
      if (amount !== null && amount !== 0 && IDCW_PAYOUT_RE.test(descriptor)) {
        stats.dividendPayout += 1;
        pending.push(standalone("DIVIDEND", row.date, Math.abs(amount), descriptor));
        continue;
      }
      // Service notes (address/KRA/NCT/mandate/nominee/SIP registered…),
      // zero-unit rows and anything else that moves no units or money.
      noiseRows += 1;
      if (amount !== null && amount !== 0) {
        unknownShapes.set(
          descriptor.slice(0, 40),
          (unknownShapes.get(descriptor.slice(0, 40)) ?? 0) + 1,
        );
      }
    }

    // Amount semantics evidence. Redemptions with STT: is |Amount| the gross
    // units×price or the net paid out (gross − STT)? Purchases with stamp
    // duty: is |Amount| the invested units×price or the paid sum incl. duty?
    for (const entry of pending) {
      if (entry.quantity === null || !entry.unitPrice) continue;
      const value = entry.quantity * entry.unitPrice;
      if (value <= 0) continue;
      if (entry.kind === "SELL" && entry.tax > 0) {
        grossDeltas.push(Math.abs(entry.amount - value) / value);
        netDeltas.push(Math.abs(entry.amount - (value - entry.tax)) / value);
      } else if (entry.kind === "BUY" && entry.fee > 0) {
        buyNetDeltas.push(Math.abs(entry.amount - value) / value);
        buyGrossDeltas.push(Math.abs(entry.amount - (value + entry.fee)) / value);
      }
    }
    emitQueue.push({ names, folioHash, pending });

    const closing = raw.closingText
      ? numberAfter(raw.closingText, /Closing Unit Balance:\s*([\d,().-]+)/i)
      : null;
    const navMatch = raw.closingText
      ? new RegExp(String.raw`NAV on (${DATE_TOKEN}):\s*INR\s*([\d,.]+)`, "i").exec(raw.closingText)
      : null;
    const chainOk =
      closing === null || raw.opening === null
        ? null
        : Math.abs(raw.opening + netUnits - closing) <= UNITS_TOLERANCE;
    blocks.push({
      index: blockIndex,
      isin: names.isin,
      isinValid: names.isinValid,
      displayName: names.displayName,
      symbol: names.symbol,
      opening: raw.opening,
      closing,
      nav: navMatch ? parseIndianNumber(navMatch[2]) : null,
      navDate: navMatch ? (parseDate(navMatch[1]) ?? undefined) : undefined,
      costValue: raw.closingText
        ? numberAfter(raw.closingText, /Total Cost Value:\s*([\d,.]+)/i)
        : null,
      marketValue: raw.closingText
        ? numberAfter(raw.closingText, /Market Value on [^:]+:\s*INR\s*([\d,.]+)/i)
        : null,
      netUnits: round(netUnits, 3),
      txnCount,
      chainOk,
      rowChainBreaks,
    });
  }

  const medianGross = median(grossDeltas);
  const medianNet = median(netDeltas);
  const amountIs: RedemptionEvidence["amountIs"] =
    medianGross === null || medianNet === null || medianGross === medianNet
      ? "unknown"
      : medianGross < medianNet
        ? "gross"
        : "net";
  const buyMedianNet = median(buyNetDeltas);
  const buyMedianGross = median(buyGrossDeltas);
  const buyAmountIncludesFee =
    buyMedianNet !== null && buyMedianGross !== null && buyMedianGross < buyMedianNet;

  for (const { names, folioHash, pending } of emitQueue) {
    for (const entry of pending) {
      // Normalize so SELL amount = gross (tax = STT) and BUY amount = the
      // invested value (fee = stamp duty): cash in = amount − tax, cash out =
      // amount + fee, matching the bank side of the statement.
      if (amountIs === "net" && entry.kind === "SELL" && entry.tax > 0) {
        entry.amount = round(entry.amount + entry.tax, 2);
      }
      if (buyAmountIncludesFee && entry.kind === "BUY" && entry.fee > 0) {
        entry.amount = round(entry.amount - entry.fee, 2);
      }
      const quantity = entry.quantity === null ? "" : entry.quantity.toFixed(3);
      const amount = entry.amount.toFixed(2);
      const fingerprint = [
        names.isin,
        folioHash,
        entry.date,
        entry.kind,
        quantity,
        amount,
        entry.descriptor.toLowerCase(),
      ].join(ID_JOIN);
      const baseId = `cp:${(await sha256Hex(fingerprint)).slice(0, 16)}`;
      const seen = (idCounts.get(baseId) ?? 0) + 1;
      idCounts.set(baseId, seen);
      const id = seen === 1 ? baseId : `${baseId}#${seen}`;
      if (seen > 1) suffixedIds += 1;

      const activity: ActivityImport = {
        accountId: "",
        activityType: entry.kind,
        date: entry.date,
        symbol: names.symbol,
        symbolName: names.displayName,
        amount,
        currency,
        comment: entry.descriptor.slice(0, MAX_COMMENT),
        sourceRecordId: id,
        isValid: true,
        isDraft: false,
      };
      if (entry.quantity !== null) activity.quantity = quantity;
      if (entry.unitPrice !== null) activity.unitPrice = entry.unitPrice.toFixed(4);
      if (entry.fee > 0) activity.fee = entry.fee.toFixed(2);
      if (entry.tax > 0) activity.tax = entry.tax.toFixed(2);
      rows.push(activity);
      meta[id] = {
        isin: names.isin,
        ...(entry.internal ? { internal: true } : {}),
        ...(entry.reinvest ? { reinvest: true } : {}),
      };
    }
  }

  // Warnings: aggregate and identifier-free.
  const invalidIsin = blocks.filter((block) => !block.isinValid);
  if (invalidIsin.length > 0) {
    warnings.push(
      `${invalidIsin.length} scheme block(s) have no valid ISIN: ${invalidIsin.map((b) => b.displayName).join("; ")}.`,
    );
  }
  for (const block of blocks) {
    if (block.chainOk === false) {
      warnings.push(
        `${block.displayName}: opening ${block.opening?.toFixed(3)} + transactions ${block.netUnits.toFixed(3)} ≠ closing ${block.closing?.toFixed(3)} units.`,
      );
    } else if (block.chainOk === null) {
      warnings.push(
        `${block.displayName}: no opening or closing unit balance found; the units chain is unchecked.`,
      );
    }
    if (block.rowChainBreaks > 0) {
      warnings.push(
        `${block.displayName}: ${block.rowChainBreaks} row(s) break the printed Unit Balance chain.`,
      );
    }
  }
  if (stats.segregated > 0) {
    warnings.push(
      `${stats.segregated} segregated-portfolio unit creation row(s) import as BUY at price 0 (the statement prints no cost); Wealthfolio may reject them at validation.`,
    );
  }
  for (const [descriptor, count] of unknownShapes) {
    warnings.push(`Skipped ${count} row(s) "${descriptor}" with an unrecognized number layout.`);
  }
  if (suffixedIds > 0) {
    warnings.push(`${suffixedIds} identical repeated row(s) kept with a #n id suffix.`);
  }

  const byIsin = new Map<string, SchemeSummary>();
  for (const block of blocks) {
    const key = block.isin || block.displayName;
    const existing = byIsin.get(key);
    if (existing) {
      existing.blocks += 1;
      existing.txnCount += block.txnCount;
      existing.netUnits = round(existing.netUnits + block.netUnits, 3);
      if (block.closing !== null) {
        existing.closingUnits = round((existing.closingUnits ?? 0) + block.closing, 3);
      }
    } else {
      byIsin.set(key, {
        isin: block.isin,
        displayName: block.displayName,
        symbol: block.symbol,
        blocks: 1,
        txnCount: block.txnCount,
        netUnits: block.netUnits,
        closingUnits: block.closing,
      });
    }
  }

  return {
    rows,
    meta,
    blocks,
    schemes: [...byIsin.values()],
    period,
    warnings,
    noiseRows,
    stats,
    redemption: {
      samples: grossDeltas.length,
      medianRelDeltaGross: medianGross,
      medianRelDeltaNet: medianNet,
      amountIs,
      buySamples: buyNetDeltas.length,
      buyMedianRelDeltaInvested: buyMedianNet,
      buyMedianRelDeltaWithFee: buyMedianGross,
      buyAmountIncludesFee,
    },
    suffixedIds,
  };
}

function standalone(kind: RowKind, date: string, amount: number, descriptor: string): PendingRow {
  return {
    kind,
    date,
    quantity: null,
    unitPrice: null,
    amount,
    fee: 0,
    tax: 0,
    descriptor,
    internal: false,
    reinvest: false,
  };
}

/** Nearest preceding row of the same block and date, of `kind`, with no fee/tax yet. */
function findAttachTarget(
  pending: PendingRow[],
  date: string,
  kind: "BUY" | "SELL",
  field: "fee" | "tax",
): PendingRow | null {
  for (let index = pending.length - 1; index >= 0; index -= 1) {
    const candidate = pending[index];
    if (candidate.date !== date) continue;
    if (candidate.kind === kind && candidate[field] === 0) return candidate;
  }
  return null;
}
