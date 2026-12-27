// Payees in IMPS, NEFT and RTGS narrations, ported from the app's `bank.rs`,
// with HDFC's masked-account layout added.
// Banks share no template, so each layout is matched by its own shape, in
// order. A line that only carries a remark, a charge or account numbers names
// nobody.

import { isUpiNarration, titleCase } from "./upi.ts";

export type PaymentMode = "UPI" | "IMPS" | "NEFT" | "RTGS";

const IMPS_WORD = /(?:^|[^a-z]|sent)imps(?:mb)?(?:[^a-z]|$)/i;
const RTGS_WORD = /(?:^|[^a-z])rtgs(?:in|inw|out)?(?:[^a-z]|$)/i;
const NEFT_WORD = /(?:^|[^a-z])neft(?:in|inw|out|chgs?)?(?:[^a-z]|$)/i;
const BANK_FIELD =
  /^(.{0,2}|[A-Z]{4}0[A-Z0-9]*|(HDFC|ICICI|SBI|STATE|AXIS|KOTAK|KKBK|YES|IDFC|INDUSIND|PNB|CANARA|UNION|FEDERAL|CITI|HSBC|RBL|IDBI|PUNJAB|BANK OF|STANDARD|ICIC|UTIB|SBIN)\b.*|.*\bBANK\b.*|HDFCBANK.*)$/i;
const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}/i;
const NOT_A_NAME = /^(X{3,}|MOBLT|MOB$)/i;

const IMPS_P2P = /\.IMPS P2P/i;
const IMPS_REMARK = /IMPS-\d+\s+(?:IB|MB)\s+.*?\s+REF\b|IMPS-P2A-\d{12}-/i;
const IMPS_MMT = /MMT\/IMPS\/\d+\/(.*)/i;
const IMPS_FIELDS = [
  /(?:MOB|INET)-IMPS-CR\/([^/]*)/i,
  /SENTIMPS\s*\d{12}([^/]*)\//i,
  /(?:RECD:\s*IMPS|IMPS\/P\dA?)\/\d+\/([^/]*)/i,
  /IMPS\/RRN:\s*\d+\/([^/]*)/i,
  /IMPS-IN\/\d+\/\d+\/([^/]*)/i,
];
const IMPS_REF_NAME = /IMPS-\d{12}-(.*?)(?:\s+TXN TIME.*)?$/i;
// HDFC: the name, the other bank's code, its masked account, then the remark.
const IMPS_MASKED = /IMPS-\d{12}-(.+?)-[A-Z]{4}-X{2,}\d*(?:-|\s|$)/i;
const IMPS_BANK_TAIL = /\s+(HDFC|ICICI|SBI|AXIS)\b.*$/i;

const TXN_TIME = /\s+TXN TIME.*$/;
// The statement's category, or the user's remark, after the narration.
const TRAILING =
  /\s+(Xfer|Investment( Income)?:|Credit Card Payments|Wages & Salary|Bank Charges)\b.*$/i;
const CHARGE = /\bCHA?R?GE?S?\b|\bCHGS?\b|\bGST\b/i;
const NET_BANKING = /INB (NEFT|RTGS)/i;
const STAR = /TRANSFER-(?:NEFT|RTGS)\*(.*)/i;
const BIL = /BIL\/(?:NEFT|RTGS)\/(.*)/i;
const NEFT_NAMED = [
  /\bUTR\s+\S+\s+FROM\s+(.*?)(?:\s+\S*\d{6,}\S*|\s+ATTN\b|$)/i,
  /NEFTINW-\d+\s+NEFT\s+\S*\d{6,}\S*\s+(.*?)(?:\s+[A-Z]{4}0\w+.*)?$/i,
  /NEFT_IN:.*\/In\/\d+\/([^/]*)/i,
  /(?:NEFT|RTGS)\s+(?:FRM\W+|to\s+|from\s+)(.*)$/i,
  /NEFT\([A-Z]*\d+\)(.*)$/i,
  /NEFT\s+ICMS\w+\s+(.*)$/i,
];
const NEFT_SPLIT: ReadonlyArray<readonly [RegExp, string]> = [
  [/(?:NEFT|RTGS)\s?(?:CR|DR)-(.*)/i, "-"],
  [/(?:NEFTIn|NEFT|RTGS)\/(.*)/i, "/"],
  [/(?:NEFT|RTGS)-(.*)/i, "-"],
];
const NEFT_TAIL = [
  /^(?:NEFT|RTGS)\s+\w*\d{6,}\w*\s+(.*?)(?:\s+[A-Z]{4}0\w+|$)/i,
  /^NEFT\d{1,3}\s*([A-Z].*)$/i,
  /^NEFT\s+([A-Z]{3,}(?: [A-Z]+)*)$/i,
];

/** The payment rail a narration was sent over, when it names one. */
export function paymentMode(text: string): PaymentMode | undefined {
  if (isUpiNarration(text)) return "UPI";
  if (IMPS_WORD.test(text)) return "IMPS";
  if (RTGS_WORD.test(text)) return "RTGS";
  return NEFT_WORD.test(text) ? "NEFT" : undefined;
}

/** The payee an IMPS, NEFT or RTGS narration names. */
export function bankPayeeOf(narration: string): string | undefined {
  const text = narration.replace(/[\r\n]/g, "").trim();
  const mode = paymentMode(text);
  if (!mode || mode === "UPI") return undefined;
  const name = mode === "IMPS" ? impsName(text) : neftName(text);
  return name ? titleCase(name) : undefined;
}

const firstMatch = (patterns: ReadonlyArray<RegExp>, text: string): string | undefined => {
  for (const pattern of patterns) {
    const found = pattern.exec(text)?.[1];
    if (found !== undefined) return found;
  }
  return undefined;
};

function clean(value: string): string | undefined {
  const trimmed = value.replace(/^[ \-./]+|[ \-./]+$/g, "");
  const letters = trimmed.match(/\p{L}/gu)?.length ?? 0;
  return letters >= 2 && !NOT_A_NAME.test(trimmed) ? trimmed.replace(/\s+/g, " ") : undefined;
}

/** The last field before the bank's: a note comes before the name. */
function lastBeforeBank(rest: string): string | undefined {
  const fields = rest
    .split("/")
    .map((field) => field.trim())
    .filter(Boolean);
  const last = fields.at(-1);
  if (fields.length > 1 && last && (BANK_FIELD.test(last) || IFSC.test(last))) fields.pop();
  const name = fields.at(-1);
  return name ? clean(name) : undefined;
}

/** The first field that is not a reference, a bank code or a marker. */
function firstName(fields: string[]): string | undefined {
  const name = fields
    .map((field) => field.replace(/^[ .]+|[ .]+$/g, ""))
    .find(
      (field) =>
        field &&
        !IFSC.test(field) &&
        (field.match(/\d/g)?.length ?? 0) < 6 &&
        (field.match(/\p{L}/gu)?.length ?? 0) >= 3 &&
        !["URGENT", "INWARD"].includes(field.toUpperCase()),
    );
  return name ? clean(name) : undefined;
}

function impsName(text: string): string | undefined {
  if (IMPS_P2P.test(text) || text.toUpperCase().includes("INB IMPS") || IMPS_REMARK.test(text)) {
    return undefined;
  }
  const mmt = IMPS_MMT.exec(text)?.[1];
  if (mmt !== undefined) return lastBeforeBank(mmt);
  const field = firstMatch(IMPS_FIELDS, text);
  if (field !== undefined) {
    const name = clean(field);
    return name === "NA" ? undefined : name;
  }
  const masked = IMPS_MASKED.exec(text)?.[1];
  if (masked !== undefined) return clean(masked);
  const body = IMPS_REF_NAME.exec(text)?.[1]?.replace(/[\s-]+$/, "");
  if (body === undefined) return undefined;
  // The part after the last dash is the bank, often cut short.
  const dash = body.lastIndexOf("-");
  return clean((dash < 0 ? body : body.slice(0, dash)).replace(IMPS_BANK_TAIL, ""));
}

function neftName(text: string): string | undefined {
  const body = (text.replace(TXN_TIME, "").split("--")[0] ?? "").replace(TRAILING, "");
  if (CHARGE.test(body) || NET_BANKING.test(body)) return undefined;
  const star = STAR.exec(body)?.[1];
  if (star !== undefined) return firstName(star.split("*"));
  const bil = BIL.exec(body)?.[1];
  if (bil !== undefined) return lastBeforeBank(bil);
  const named = firstMatch(NEFT_NAMED, body);
  if (named !== undefined) return clean(named);
  for (const [pattern, separator] of NEFT_SPLIT) {
    const rest = pattern.exec(body)?.[1];
    if (rest !== undefined) return firstName(rest.split(separator));
  }
  const tail = firstMatch(NEFT_TAIL, body);
  return tail === undefined ? undefined : clean(tail);
}
