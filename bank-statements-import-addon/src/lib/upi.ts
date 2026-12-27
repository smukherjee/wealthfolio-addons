// UPI narration parsing: pure functions, no SDK or React imports, so they can
// be unit-tested with `node --test`.
//
// A port of the app's `crates/spending/src/payees/upi.rs`; change both together.
// The payee is read by its position in these shapes: `UPI/<payee>/…`,
// `UPI-<payee>-…`, `UPI/P2M/<UTR>/<payee>/…` and `UPI/NPCI BHIM/<payee>/…`.

import {
  ACRONYMS,
  BANKS_PSPS,
  BRANDS,
  DIRECTIONS,
  MARKERS,
  NOISE,
  PSP_HANDLES,
  WALLETS,
} from "./upi-words.ts";

export interface UpiParse {
  /** Counterparty: a readable name, or the handle the bank gives. */
  payee?: string;
  /** Transaction reference: the 12-digit UTR when present, else the last segment. */
  reference?: string;
}

/** Whether the text has the shape of a UPI narration. */
export function isUpiNarration(text: string): boolean {
  const upper = text.trimStart().toUpperCase();
  return (
    ["UPI/", "UPI-", "UPI REM", "UPIRET", "BUPI/", "VPI-"].some((p) => upper.startsWith(p)) ||
    upper.includes(" UPI-") ||
    upper.includes("TRANSFER-UPI/")
  );
}

/** The transaction id: the UTR, else the last segment when long enough to be an id. */
export function referenceOf(narration: string): string | undefined {
  const utr = narration.match(/(?<![A-Za-z0-9])\d{12}(?![A-Za-z0-9])/)?.[0];
  if (utr) return utr;
  const last = segmentsOf(narration.replace(/[\r\n]/g, "")).at(-1);
  return last && last.length >= 6 ? last : undefined;
}

const segmentsOf = (text: string) =>
  text
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean);

const isDigits = (text: string) => /^\d*$/.test(text);
const isUtr = (token: string) => /^\d{12}$/.test(token);
const isPhone = (token: string) => /^[6-9]\d{9}$/.test(token.replace(/[\s-]/g, ""));
const isMarker = (token: string) => MARKERS.includes(token.toUpperCase());
const isDirection = (token: string) => DIRECTIONS.includes(token.toUpperCase());
const localOf = (token: string) => token.split("@")[0];

function isMasked(token: string): boolean {
  const compact = token.replace(/[^A-Za-z0-9*]/g, "").toLowerCase();
  return compact.startsWith("xx") || compact.startsWith("**") || compact.includes("xxxx");
}

function isNoise(token: string): boolean {
  const text = token.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (
    !text ||
    ["upi ", "payment ", "sent "].some((p) => text.startsWith(p)) ||
    NOISE.includes(text) ||
    isDirection(token) ||
    isMarker(token) ||
    isUtr(token) ||
    isPhone(token) ||
    isMasked(token)
  ) {
    return true;
  }
  return BANKS_PSPS.some(
    (word) => text === word || text.startsWith(`${word} `) || text.endsWith(` ${word}`),
  );
}

/** A bank's or app's own ID for the payment: it switches between letters and digits. */
function isTransactionId(token: string): boolean {
  const word = token.trim().split(/\s+/)[0] ?? "";
  if (word.length < 10 || !/^[A-Za-z0-9]+$/.test(word)) return false;
  let switches = 0;
  for (let i = 1; i < word.length; i++) {
    if (isDigits(word[i - 1]) !== isDigits(word[i])) switches++;
  }
  return switches >= 3;
}

function brandOf(token: string): string | undefined {
  const text = localOf(token).trim().toLowerCase().replace(/^cf\./, "");
  return text ? BRANDS.find(([prefix]) => text.startsWith(prefix))?.[1] : undefined;
}

export function titleCase(value: string): string {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      const lower = word.toLowerCase();
      if (ACRONYMS.includes(lower)) return lower.toUpperCase();
      // Written with its own capitals, as `OpenAI` is.
      if (/\p{Lu}/u.test(word.slice(1)) && /\p{Ll}/u.test(word)) return word;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

/** A readable name from one segment, or undefined for a note, an ID or an opaque handle. */
function nameFromToken(token: string): string | undefined {
  const value = token.trim();
  if (!value || isNoise(value) || isTransactionId(value)) return undefined;
  if (value.includes("@")) return humanName(localOf(value));
  if ((value.match(/\p{L}/gu)?.length ?? 0) < 3) return undefined;
  return humanName(value);
}

function humanName(raw: string): string | undefined {
  const value = raw.trim();
  if (!value || isPhone(value) || isMasked(value)) return undefined;
  const separated = /[._\- ]/.test(value);
  const parts = value
    .split(/[._\- ]/)
    .map((part) => part.replace(/\d+$/, "").trim())
    .filter((part) => /\p{L}/u.test(part) && part.length >= (separated ? 1 : 2));
  if (!parts.length) return undefined;
  // A single word without a trailing number is a username, not a name.
  if (parts.length === 1 && (!/\d$/.test(value) || parts[0].length < 3)) return undefined;
  const name = parts.map(titleCase).join(" ");
  return name.length >= 4 ? name : undefined;
}

/** A counterparty written as a name rather than as a handle or an ID. */
function writtenName(token: string): string | undefined {
  const written = token.includes(" ") || /^\p{Lu}/u.test(token);
  const handle = /[@._\d]/.test(token);
  const letters = token.match(/\p{L}/gu)?.length ?? 0;
  return written && !handle && letters >= 3 && !isNoise(token) ? titleCase(token) : undefined;
}

/** The part of a VPA before `@`, or a handle cut short before it. */
function handleName(raw: string): string | undefined {
  const token = raw.replace(/^RVSL/, "");
  const local = localOf(token);
  // `9000000000-3` is the phone number with the app's own suffix.
  const number = local.slice(0, 10);
  if (isPhone(number) && (local.length === 10 || local[10] === "-")) return number;
  const usable =
    local.length >= 3 &&
    !local.includes(" ") &&
    (token.includes("@") || /[A-Za-z]/.test(local)) &&
    // A code such as `paytm.s1abc2` is one merchant, not the payment service.
    (!isNoise(local) || (local.includes(".") && /\d/.test(local))) &&
    !isTransactionId(local);
  return usable ? local : undefined;
}

/** The payee written where the bank puts it. A single word is kept as written. */
function positionName(token: string): string | undefined {
  const handle = handleName(token);
  const singleWord = !/[._\- ]/.test(localOf(token));
  return writtenName(token) ?? (singleWord ? handle : undefined) ?? nameFromToken(token) ?? handle;
}

const isCarrier = (token: string) => ["npci bhim", "bhim app", "npci"].includes(token.toLowerCase());

/** A QR code or card terminal handle, which says nothing about the shop. */
const isTerminal = (token: string) => /^(pinelabs\.|q\d+$)/i.test(localOf(token));

/** The merchant field of a P2M payment, never rejected as a bank or payment service. */
function merchantName(token: string): string | undefined {
  const name = positionName(token);
  if (name) return name;
  const local = localOf(token).trim();
  if (local.length < 3 || isMasked(local)) return undefined;
  if (local.includes(" ")) return titleCase(local);
  return /\d/.test(local) ? local : (humanName(local) ?? local);
}

/** Banks cut names at twenty characters and may run the next field into them. */
function withoutCutOffWord(name: string): string {
  const space = name.lastIndexOf(" ");
  if (space < 0 || name.length < 20) return name;
  const head = name.slice(0, space);
  const cut = !/\p{Ll}/u.test(head) && /\p{Ll}/u.test(name.slice(space + 1));
  return cut ? head.trimEnd() : name;
}

/** The name in `NAME-VPA-IFSC-UTR-note`, the text after `UPI-`. */
function dashName(after: string): string | undefined {
  const rest = after.split(" TXN TIME")[0];
  const segments = rest.split("-").map((part) => part.trim());
  let name = segments.shift() ?? "";
  if (name.toUpperCase() === "AUTOPAY") name = segments.shift() ?? "";
  if (!isPhone(name) && isDigits(name)) {
    name = segments.shift() ?? "";
    if (isDigits(name) || isTransactionId(name)) return undefined;
  }
  if (isPhone(name)) return name;
  // Some banks give only the VPA without its `@`: the masked VPA that follows
  // ends with the same PSP handle, possibly cut short.
  const lower = name.toLowerCase();
  const ends = rest
    .toLowerCase()
    .split("@")
    .slice(1)
    .map((tail) => tail.split(/[- ]/)[0]);
  const psp = PSP_HANDLES.find(
    (p) =>
      lower.endsWith(p) && lower.length > p.length && ends.some((e) => e === p || (e.length >= 3 && p.startsWith(e))),
  );
  if (psp) {
    const local = name.slice(0, -psp.length);
    return local.length >= 4 ? local : undefined;
  }
  name = withoutCutOffWord(name);
  return brandOf(name) ?? nameFromToken(name) ?? (isNoise(name) ? undefined : titleCase(name));
}

/** The counterparty a UPI narration names, or undefined when it names none. */
export function payeeOf(narration: string): string | undefined {
  const found = namedPayee(narration);
  // A bare code such as `AMZPAY` reads like a name: spell the wallet out.
  return found ? (walletName(found) ?? found) : walletOf(narration);
}

const walletName = (field: string): string | undefined =>
  WALLETS.find(([alias]) => alias === field.trim().toLowerCase())?.[1];

/** The wallet that is a whole field of a UPI narration. */
function walletOf(narration: string): string | undefined {
  if (!isUpiNarration(narration)) return undefined;
  for (const field of narration.split(/[/-]/)) {
    const name = walletName(localOf(field));
    if (name) return name;
  }
  return undefined;
}

function namedPayee(narration: string): string | undefined {
  const text = narration.replace(/[\r\n]/g, "").trim().replace(/-+$/, "").trim();
  if (!isUpiNarration(text)) return undefined;

  // `VPI-<number> …` is a Visa bill payment: it pays the holder's credit card.
  if (/^VPI-\d/.test(text)) return "Credit Card";

  // `UPI-NAME-VPA-…`, alone or led by the bank's number for the payment.
  const at = text.indexOf("UPI-");
  if (at >= 0 && isDigits(text.slice(0, at).trim()) && !text.slice(at + 4).includes("/")) {
    return dashName(text.slice(at + 4));
  }

  const tokens = segmentsOf(text);
  if (tokens.length < 2) return undefined;
  const find = (test: (token: string) => boolean) => tokens.findIndex(test);
  const marker = find(isMarker);
  const utr = find(isUtr);
  const vpa = find((token) => token.includes("@"));

  const prefix = tokens[0].toUpperCase();
  const counterpartyFirst =
    (prefix === "UPI" || prefix.endsWith(" UPI")) &&
    !isUtr(tokens[1]) &&
    !isMarker(tokens[1]) &&
    !isDirection(tokens[1]);
  if (counterpartyFirst && isPhone(tokens[1])) return tokens[1];

  // A brand in any segment is the strongest name, but never a payments bank.
  for (const token of tokens) {
    if (/^(airtel pay|paytm payments)/i.test(token)) continue;
    const brand = brandOf(token);
    if (brand) return brand;
  }

  // A merchant payment names the merchant in the fourth field, after the marker
  // and the UTR in either order, even when it is only a code.
  const p2m = tokens[marker]?.toUpperCase() === "P2M";
  if (p2m && ((marker === 1 && utr === 2) || (marker === 2 && utr === 1))) {
    const token = tokens[3];
    if (token && !isCarrier(token)) {
      // Behind a QR or card terminal code, the name that follows is the shop's.
      const shop = isTerminal(token) && tokens[4]?.length >= 4 ? writtenName(tokens[4]) : undefined;
      const name = shop ?? merchantName(token);
      if (name) return name;
    }
  }

  let slot = marker === 1 && utr === 2 ? tokens[3] : counterpartyFirst ? tokens[1] : undefined;
  // NPCI and BHIM only carry the payment: the payee follows them.
  if (slot && isCarrier(slot)) {
    slot = tokens[tokens.indexOf(slot) + 1];
  }
  if (slot) {
    const name = positionName(slot);
    if (name) {
      // A phone VPA followed by the holder's name is named by the latter.
      const next = tokens[tokens.indexOf(slot) + 1];
      const holder = slot.includes("@") && isPhone(name) && next ? writtenName(next) : undefined;
      return holder ?? name;
    }
  }

  // Older `UPI/<UTR>/<note>/<payee>/<bank>/…`: the fourth field is the VPA.
  if (utr === 1 && marker < 0) {
    const note = tokens[2];
    const noteIsName = !!note && note.includes(" ") && !/\p{Ll}/u.test(note) && !isNoise(note);
    const token = tokens[3];
    if (token && !noteIsName && (tokens.length >= 5 || token.includes("@"))) {
      const name = positionName(token);
      // A phone number here comes from a VPA, so it names nobody.
      if (name && !isPhone(name)) return name;
    }
  }

  // With the counterparty first, the bank and transaction IDs name nobody.
  const readable = counterpartyFirst && utr >= 3 ? tokens.slice(0, utr - 1) : tokens;
  const candidates = [
    ...(marker >= 0 ? tokens.slice(marker + 1) : []),
    ...(vpa > 0 ? [tokens[vpa - 1]] : []),
    ...(utr >= 0 ? readable.slice(utr + 1) : []),
    ...readable,
  ];
  for (const token of candidates) {
    const name = nameFromToken(token);
    if (name) return name;
  }
  const fallback = vpa >= 0 ? handleName(tokens[vpa]) : undefined;
  return fallback && !isPhone(fallback) ? fallback : undefined;
}

/** Parses one narration into its payee and reference. Non-UPI text gives an empty result. */
export function parseUpiNarration(narration: string): UpiParse {
  if (!isUpiNarration(narration)) return {};
  return { payee: payeeOf(narration), reference: referenceOf(narration) };
}
