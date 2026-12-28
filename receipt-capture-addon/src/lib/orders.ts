// A screenshot of an app's order history: one entry for each order on it.
import { dateIn, valueOf, withoutArrow, type Line } from "./parse.ts";

export interface Order {
  date?: string;
  payee: string;
  amount?: number;
  /** The line the amount was read from. */
  line?: number;
  /** The app says the money was not taken, or went back. */
  cancelled: boolean;
}

const PLACED = /\border(?:ed)?\s*(?:placed)?\s+on\b/i;
const MENU = /view\s*menu/i;
const NUMBER = String.raw`(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)`;
// Surest first: a currency sign, paise, or the figure beside the order's status.
const AMOUNTS = [
  new RegExp(String.raw`(?:₹|¥|\brs\b\.?|\binr\b)\s*${NUMBER}`, "i"),
  /(?<![\d.])(\d[\d,]*\.\d{2})(?![\d.])/,
  new RegExp(String.raw`^\W*(?:delivered|paid|total)\b\D{0,4}${NUMBER}$`, "i"),
];

/** Without the specks an icon or thumbnail leaves before a name. */
const nameOf = (text: string) =>
  text
    .replace(/^(?:(?:\S*[^A-Za-z0-9\s&'().-]\S*|[a-z]{1,3}\.?|\S)\s+)+/, "")
    .replace(/[^A-Za-z0-9).]+[A-Za-z]?$/, "")
    .replace(/\s*\.{2,}$/, "…")
    .trim();

/** The shop's name, two lines above "View menu", or else just above the order's items. */
function shopAbove(lines: Line[], from: number, placed: number): string {
  let menu = placed - 1;
  while (menu >= from && !MENU.test(lines[menu].text)) menu -= 1;
  if (menu < from) return "";
  const headings = lines.slice(from, menu).filter(
    (line) => (line.text.match(/[A-Za-z]/g)?.length ?? 0) >= 6 && !/view your|you rated|reorder|delivered/i.test(line.text),
  );
  return nameOf(headings.at(-2)?.text ?? headings.at(-1)?.text ?? "");
}

/** Tells orders apart between two readings of one image. */
export function orderKeys(orders: Order[]): string[] {
  return orders.map((order, i) => `${order.date}#${orders.slice(0, i).filter((o) => o.date === order.date).length}`);
}

/** The recogniser can return a column of its own out of turn, so go by position. */
function downThePage(lines: Line[]): Array<Line & { index: number }> {
  const middle = (line: Line) => (line.box ? line.box.top + line.box.bottom : 0);
  return lines.map((line, index) => ({ ...line, index })).sort((a, b) => middle(a) - middle(b));
}

export function parseOrders(read: Line[], today: string): Order[] {
  const lines = downThePage(read);
  const placed = lines.flatMap((line, i) => (PLACED.test(line.text) ? [i] : []));
  return placed.map((at, n) => {
    const below = lines.slice(at, placed[n + 1] ?? lines.length);
    // A menu link below means the next order has begun.
    const end = below.findIndex((line) => MENU.test(line.text));
    const own = end < 0 ? below : below.slice(0, end);
    const order: Order = {
      date: dateIn(lines[at].text, today),
      payee: shopAbove(lines, n ? placed[n - 1] + 1 : 0, at),
      cancelled: own.some((line) => /\b(?:cancelled|refunded|payment failed)\b/i.test(line.text)),
    };
    for (const pattern of AMOUNTS) {
      const i = own.findIndex((line) => pattern.test(withoutArrow(line.text)));
      if (i < 0) continue;
      order.amount = valueOf(pattern.exec(withoutArrow(own[i].text))![1]);
      order.line = own[i].index;
      break;
    }
    return order;
  });
}

/** Screenshots of one list overlap; an order seen on two of them counts once. */
export function newOrders<T extends Order>(seen: T[], next: T[]): T[] {
  const keyOf = (order: Order) => `${order.date}|${order.amount}|${order.payee.slice(0, 8).toLowerCase()}`;
  const known = new Set(seen.map(keyOf));
  return next.filter((order) => order.amount === undefined || !known.has(keyOf(order)));
}
