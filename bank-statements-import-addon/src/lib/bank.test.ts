import assert from "node:assert/strict";
import { test } from "node:test";
import { bankPayeeOf, paymentMode } from "./bank.ts";

test("reads the IMPS layouts", () => {
  for (const [text, payee] of [
    ["MMT/IMPS/300000000001/Gift/ASHA RAO/HDFC Bank", "Asha Rao"],
    ["MMT/IMPS/400000000002/ASHA RAO/HDFC0000088", "Asha Rao"],
    ["IMPS/P2A/300000000003/ASHARAO/HDFCBANK/Gift/91", "Asharao"],
    ["1 IMPS-700000000008-GOLDEN CREEPER TXN TIME 19:56:06", "Golden Creeper"],
    ["IMPS-2000000 SentIMPS200000000001Asha Rao/ICICX2821/Gift", "Asha Rao"],
    ["IMPS-900000000009-ASHA RAO-HDFC-XXXXXXXX1111-RENT", "Asha Rao"],
    ["1 IMPS-900000000010-ASHA RAO-HDFC BANK- TXN TIME 19:56:06", "Asha Rao"],
    ["MOB-IMPS-CR/ASHA RAO/HDFCBANKLT/0027/Pension", "Asha Rao"],
  ] as const) {
    assert.equal(bankPayeeOf(text), payee, text);
  }
  assert.equal(bankPayeeOf("MIR1 .IMPS P2P 800000000006#11/01/201"), undefined);
  assert.equal(bankPayeeOf("IMPS-6000000 IB FOR WITHDRAWAL REF 600000000007"), undefined);
});

test("reads the NEFT and RTGS layouts", () => {
  for (const [text, payee] of [
    ["P1 NEFT Cr-SYNB0008893-ASHA RAO TXN TIME 02:08:22", "Asha Rao"],
    ["NEFT-000011112222-ACME TECHNOLOGIES-/URGENT/-5195", "Acme Technologies"],
    ["NEFT/YESB30000000004/ZERODHA B/YES BANK/YESB0000", "Zerodha B"],
    ["TRANSFER-NEFT*KKBK0000958*KKBKH10000000011*ASHA RAO--", "Asha Rao"],
    ["RTGS-HDFCR52000000000000005-ASHA", "Asha"],
  ] as const) {
    assert.equal(bankPayeeOf(text), payee, text);
  }
  assert.equal(bankPayeeOf("NEFT CHGS INCL ST & CESS 200509"), undefined);
});

test("finds the mode as a word", () => {
  assert.equal(paymentMode("GLIMPSE CAFE"), undefined);
  assert.equal(paymentMode("NEFTINW-0376 NEFT CITIN1"), "NEFT");
  assert.equal(paymentMode("UPI/P2M/412345678901/SHOP"), "UPI");
});
