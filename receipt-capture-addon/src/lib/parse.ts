// Reads the lines of a bill, receipt or payment screenshot. It only proposes:
// every value is shown for review before anything is saved.

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Line {
  text: string;
  height: number;
  box?: Box;
}

export interface Amount {
  value: number;
  line: number;
}

export interface Receipt {
  /** Most likely first. */
  amounts: Amount[];
  /** ISO date. */
  date?: string;
  payee?: string;
  direction: "in" | "out";
  reference?: string;
  last4?: string;
  bank?: string;
  card: boolean;
}

const NUMBER = String.raw`(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)`;
const MARKED = new RegExp(// The English model has no ₹ and often reads it as ¥.
  String.raw`(?:₹|¥|\brs\b\.?|\binr\b)\s*${NUMBER}`, "gi");
/** A number alone on its line, perhaps behind a misread currency sign. */
export const AMOUNT_ONLY = new RegExp(String.raw`^[^\d\s]{0,2}\s?${NUMBER}(?:\s*/-)?$`);
const TOTAL = /grand\s*total|net\s*(?:payable|amount|total)|amount\s*(?:payable|paid|due)|total\s*(?:amount|payable|paid|due)|bill\s*amount|\btotal\b/i;
const NOT_TOTAL = /sub\s*-?\s*total|total\s*(?:items?|qty|quantity|savings?|discount|tax|gst|points)|tax\s*total/i;
const NOT_SPENT = /(?:avl|avail(?:able)?|limit|lmt|bal(?:ance)?|cashback|reward|save[ds]?|savings)[^\d]{0,20}$/i;

export const valueOf = (text: string) => Number(text.replace(/,/g, ""));

/** Without the arrow an app draws after a price. */
export const withoutArrow = (text: string) => text.replace(/\s*[>›»<*]+\s*$/, "");

export function amountsIn(lines: Line[]): Amount[] {
  const found: Array<Amount & { rank: number; size: number }> = [];
  const add = (text: string, line: number, rank: number) => {
    const value = valueOf(text);
    if (value > 0 && value < 1e9) found.push({ value, line, rank, size: lines[line].height });
  };
  let before = "";
  lines.forEach((line, i) => {
    const text = withoutArrow(line.text);
    if (TOTAL.test(text) && !NOT_TOTAL.test(text)) {
      const last = [...text.matchAll(new RegExp(NUMBER, "g"))].at(-1);
      if (last) add(last[1], i, /grand|net|payable|paid/i.test(text) ? 0 : 1);
    }
    for (const match of text.matchAll(MARKED)) {
      // A limit or balance can end one line and its figure start the next.
      if (!NOT_SPENT.test(`${before} ${text.slice(0, match.index)}`)) add(match[1], i, 2);
    }
    const alone = AMOUNT_ONLY.exec(text);
    // Long digit runs with no comma or paise are references and phone numbers.
    if (alone && !/^\D*\d{7,}$/.test(text) && !NOT_SPENT.test(before)) add(alone[1], i, 3);
    else {
      const paise = /(\d[\d,]*\.\d{2})\s*$/.exec(text);
      if (paise && !NOT_SPENT.test(text.slice(0, paise.index))) add(paise[1], i, 4);
    }
    before = text;
  });
  found.sort((a, b) => a.rank - b.rank || (a.rank === 3 ? b.size - a.size : 0) || b.value - a.value);
  return found.filter((amount, i) => found.findIndex((other) => other.value === amount.value) === i).map(({ value, line }) => ({ value, line }));
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = String.raw`(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*`;

function iso(year: number, month: number, day: number): string | undefined {
  const full = year < 100 ? 2000 + year : year;
  const date = new Date(Date.UTC(full, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day || full < 2000) return undefined;
  return date.toISOString().slice(0, 10);
}

/** Indian receipts write the day first. `today` settles a date with no year. */
export function dateIn(text: string, today: string): string | undefined {
  const monthOf = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;
  let m = /\b(20\d\d)-(\d\d)-(\d\d)\b/.exec(text);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d\d)\b/.exec(text);
  if (m && iso(+m[3], +m[2], +m[1])) return iso(+m[3], +m[2], +m[1]);
  m = new RegExp(String.raw`\b(\d{1,2})(?:st|nd|rd|th)?[\s/.-]*${MONTH}[\s,/.'-]*(\d{4}|\d\d)\b(?!:)`, "i").exec(text);
  if (m) return iso(+m[3], monthOf(m[2]), +m[1]);
  m = new RegExp(String.raw`\b${MONTH}\s+(\d{1,2}),?\s+(\d{4})\b`, "i").exec(text);
  if (m) return iso(+m[3], monthOf(m[1]), +m[2]);
  m = new RegExp(String.raw`\b(\d{1,2})(?:st|nd|rd|th)?\s+${MONTH}\b`, "i").exec(text);
  if (!m) return undefined;
  const year = Number(today.slice(0, 4));
  const here = iso(year, monthOf(m[2]), +m[1]);
  return here && here > today ? iso(year - 1, monthOf(m[2]), +m[1]) : here;
}

const BANKS: Array<[string, RegExp]> = [
  ["HDFC", /hdfc/i],
  ["ICICI", /icici/i],
  ["SBI", /\bsbi\b|state bank/i],
  ["Axis", /axis bank|\baxis\b/i],
  ["Kotak", /kotak/i],
  ["IDFC", /idfc/i],
  ["IndusInd", /indusind/i],
  ["Yes Bank", /yes bank/i],
  ["PNB", /\bpnb\b|punjab national/i],
  ["Bank of Baroda", /bank of baroda|\bbob\b/i],
  ["Canara", /canara/i],
  ["Federal", /federal bank/i],
  ["RBL", /\brbl\b/i],
  ["AU", /\bau (?:small|bank)/i],
  ["Union", /union bank/i],
  ["Amex", /american express|\bamex\b/i],
  ["HSBC", /hsbc/i],
  ["Standard Chartered", /standard chartered|\bscb\b/i],
  ["Citi", /\bciti/i],
];

/** UPI handles such as name@okaxis name the payee's bank, not the payer's. */
export function bankIn(text: string): string | undefined {
  const plain = text.replace(/\S+\s?@\S+/g, " ");
  const found = BANKS.flatMap(([name, pattern]) => {
    const at = plain.search(pattern);
    return at < 0 ? [] : [{ name, at }];
  });
  return found.sort((a, b) => a.at - b.at)[0]?.name;
}

export function last4In(text: string): string | undefined {
  const masked = /(?:[x*•]{2,}|\bending(?:\s+(?:in|with))?|\b(?:card|a\/c|acct?|account)\s*(?:no\.?\s*)?[x*]+)[\s-]*(\d{4})\b/i.exec(text);
  if (masked) return masked[1];
  // "HDFC Bank 1234", the way payment apps name the account used.
  return /\bbank\s+(?:a\/c\s+)?(\d{4})(?![\d-])/i.exec(text)?.[1];
}

export function referenceIn(lines: Line[]): string | undefined {
  const text = lines.map((line) => line.text).join("\n");
  const upi = /(?:utr|upi\s*(?:ref(?:erence)?|transaction)\s*(?:no|id)?|rrn)[\s.:#-]*(\d{12})\b/i.exec(text);
  return upi?.[1] ?? /(?<![\d,.])\d{12}(?![\d,.])/.exec(text)?.[0];
}

const NOT_A_NAME = /^(?:tax\s*invoice|invoice|receipt|cash\s*(?:memo|bill)|bill|retail\s*invoice|original|duplicate|welcome|thank|transaction|payment|success|completed|paid|money)\b/i;
const clean = (name: string) =>
  name
    .replace(/\S+\s?@\S+/g, "")
    .replace(/(?:₹|\brs\.?|\binr\b)\s*[\d,.]+/gi, "")
    .replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9)]+$/g, "")
    .trim();
const nameLike = (name: string) => (name.match(/[A-Za-z]/g)?.length ?? 0) >= 3;

export function payeeIn(lines: Line[], direction: "in" | "out"): string | undefined {
  const texts = lines.map((line) => line.text);
  const label = direction === "in" ? /^(?:received\s+from|from)\b\s*:?\s*(.*)$/i : /^(?:paid\s+to|sent\s+to|paying|to)\b\s*:?\s*(.*)$/i;
  for (let i = 0; i < texts.length; i += 1) {
    const match = label.exec(texts[i]);
    if (!match) continue;
    const name = clean(match[1] || texts[i + 1] || "");
    if (nameLike(name)) return name;
  }
  const alert = /(?:\bat\b|\bon\s+\d{1,2}[-/ ][A-Za-z0-9]{2,3}[-/ ]\d{2,4}\s+(?:on|at))\s+([A-Za-z].*?)(?:\.|,|\s+av[a-z]*l\b|$)/i.exec(texts.join(" "));
  if (alert && /\b(?:spent|debited|used)\b/i.test(texts.join(" "))) return clean(alert[1]);
  // A printed bill opens with the shop's name; a screenshot need not.
  if (!TOTAL.test(texts.join("\n"))) return undefined;
  const heading = texts.slice(0, 4).map(clean).find((name) => nameLike(name) && !NOT_A_NAME.test(name));
  return heading;
}

export function parseReceipt(lines: Line[], today: string): Receipt {
  const text = lines.map((line) => line.text).join("\n");
  const incoming = /received from|money received|you received|\bcredited\b|\brefund(?:ed)?\b/i.test(text);
  const direction = incoming && !/\bdebited\b|\bpaid to\b|\bspent\b/i.test(text) ? "in" : "out";
  return {
    amounts: amountsIn(lines),
    date: dateIn(text, today),
    payee: payeeIn(lines, direction)?.slice(0, 100),
    direction,
    reference: referenceIn(lines),
    last4: last4In(text),
    bank: bankIn(text),
    card: /\bcard\b/i.test(text),
  };
}
