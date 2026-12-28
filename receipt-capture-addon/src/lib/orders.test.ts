import assert from "node:assert/strict";
import { test } from "node:test";
import { newOrders, parseOrders } from "./orders.ts";
import { amountsIn, type Line } from "./parse.ts";

const lines = (text: string): Line[] => text.trim().split("\n").map((t) => ({ text: t.trim(), height: 30 }));
const TODAY = "2026-12-27";

// Invented orders, with the kinds of noise the recogniser adds to such a list.
const list = lines(`
  Your Orders
  y Sample Pizza Co - Artisa...
  Nod Some Colony (SC2), New Town
  - View menu»
  B 1 x Pepper Pizza
  Order placed on 18 Dec, 9:41PM
  Delivered ¥1179.72 >
  View your feedback »
  B=
  ki corner Cafe
  Bp Some Colony (SC2), New Town H
  2 s
  View menu»
  8 1x Vada
  Order placed on 14 Dec, 9:11AM
  Delivered
  You rated 5
  689.44 >
  NEO - Next Example Outing
  Some Colony (SC2), New Town
  View menu»
  Order placed on 01 Dec, 2:02PM
  Delivered 460 >
  i“@N\\ Cut Off Kitchen
  Another Colony, New Town
`);

test("each order has its date, shop and amount", () => {
  assert.deepEqual(
    parseOrders(list, TODAY).map((o) => [o.date, o.payee, o.amount]),
    [
      ["2026-12-18", "Sample Pizza Co - Artisa…", 1179.72],
      ["2026-12-14", "corner Cafe", 689.44],
      ["2026-12-01", "NEO - Next Example Outing", 460],
    ],
  );
});

test("an order on two screenshots counts once", () => {
  const orders = parseOrders(list, TODAY);
  assert.deepEqual(newOrders(orders.slice(0, 2), orders), orders.slice(2));
});

test("specks from a thumbnail are dropped from a name", () => {
  const noisy = lines("i“@N\\ Sample Grill - Since 1992\nSome Colony, New Town\nView menu»\nOrder placed on 14 Dec\n₹904.94");
  assert.equal(parseOrders(noisy, TODAY)[0].payee, "Sample Grill - Since 1992");
});

test("a cancelled order is marked", () => {
  assert.equal(parseOrders(lines("Order placed on 2 Dec\nCancelled\n₹300"), TODAY)[0].cancelled, true);
});

test("an arrow after a price, or ₹ read as ¥, still gives the amount", () => {
  assert.deepEqual(amountsIn(lines("Delivered ¥904.94 >")).map((a) => a.value), [904.94]);
  assert.deepEqual(amountsIn(lines("Delivered 705.98 >")).map((a) => a.value), [705.98]);
});

test("an amount returned out of turn goes to the order it sits beside", () => {
  const at = (text: string, top: number): Line => ({ text, height: 20, box: { left: 0, right: 100, top, bottom: top + 20 } });
  const read = [
    at("Order placed on 18 Dec", 100),
    at("Delivered", 140),
    at("Order placed on 14 Dec", 300),
    at("₹1179.72 >", 120),
    at("₹904.94 >", 320),
  ];
  assert.deepEqual(parseOrders(read, TODAY).map((o) => [o.amount, o.line]), [[1179.72, 3], [904.94, 4]]);
});
