import assert from "node:assert/strict";
import { test } from "node:test";
import { isUpiNarration, parseUpiNarration, payeeOf, referenceOf } from "./upi.ts";

test("recognises UPI narrations and rejects other text", () => {
  assert.equal(isUpiNarration("UPI/BOTTLE LAB/123456789012/Payment"), true);
  assert.equal(isUpiNarration("upi-zepto-marketplace@icici-1"), true);
  assert.equal(isUpiNarration("NEFT CR SALARY ACME"), false);
  assert.equal(isUpiNarration(""), false);
});

test("slash form names the counterparty segment", () => {
  assert.equal(payeeOf("UPI/BOTTLE LAB/123456789012/Payment"), "Bottle Lab");
});

test("dash form names the counterparty before the VPA", () => {
  assert.equal(payeeOf("UPI-RAVI KUMAR-ravi@okaxis-SBIN0001-123456789012"), "Ravi Kumar");
});

test("a merchant VPA maps to its brand", () => {
  assert.equal(payeeOf("UPI/zepto@ybl/123456789012/order"), "Zepto");
  assert.equal(payeeOf("UPI-ZEPTOMARKETPLACE-x-1"), "Zepto");
});

test("masked values, banks, PSPs and purpose words are never payees", () => {
  assert.equal(payeeOf("UPI/XXXXXX1234/123456789012/x"), undefined);
  assert.equal(payeeOf("UPI/ICICI BANK/123456789012/x"), undefined);
  assert.equal(payeeOf("UPI/Refund/123456789012/x"), undefined);
});

test("reference is the 12-digit UTR when present, else the last long segment", () => {
  assert.equal(referenceOf("UPI/BOTTLE LAB/123456789012/Payment"), "123456789012");
  assert.equal(referenceOf("UPI/BOTTLE LAB/ICI2cbc9f1a3/Payment"), "Payment");
  assert.equal(referenceOf("UPI/BOTTLE LAB/ICI2cbc9f1a3"), "ICI2cbc9f1a3");
  assert.equal(referenceOf("UPI/A/B"), undefined);
});

test("parseUpiNarration returns nothing for non-UPI text", () => {
  assert.deepEqual(parseUpiNarration("NEFT CR SALARY"), {});
  assert.deepEqual(parseUpiNarration("UPI/BOTTLE LAB/123456789012/x"), {
    payee: "Bottle Lab",
    reference: "123456789012",
  });
});

test("bank statement formats with phone, handle and marker counterparties", () => {
  const cases: Array<[string, string]> = [
    ["UPI/9000000001/XX0001@ptyes/UPI/BANK OF IN/123456789012/ICI0a1b2c", "9000000001"],
    ["123456789012 UPI-BLUE HERON STORE Ala-*********m82o@pty-YESB0MCHUPI-123456789012-UPI", "Blue Heron Store"],
    ["123456789012 UPI-9000000004ptyes-******0004@ptyes-PUNB0601000-123456789012-UPI", "9000000004"],
    ["123456789012 UPI-asha12345okaxis-*******45-3@okaxis-HDFC0006034-123456789012-Trip", "asha12345"],
    ["UPI/P2M/123456789012/Sample LL/NSDL PAYM/Mandate//P2V/", "Sample LL"],
    ["UPI/P2A/123456789012/ASHA  R/SBIN/Rent/", "Asha R"],
  ];
  for (const [narration, expected] of cases) assert.equal(payeeOf(narration), expected, narration);
});

test("a dash-format narration yields its 12-digit reference", () => {
  assert.equal(referenceOf("123456789012 UPI-RAVI RAO-**11@axl-UCBA0002037-123456789012-UPI"), "123456789012");
});

test("the four narration shapes name the payee by position", () => {
  const cases: Array<[string, string | undefined]> = [
    ["UPI/q123456789@ybl/UPI/YES BANK LIMITE/512345678901/ICI1", "q123456789"],
    ["0000612345678901 UPI-CORNER SWEETS-****0001@PAYTM-YESB0PTMUPI-612345678901-UPI", "Corner Sweets"],
    ["UPI/P2M/612345678901/Corner LL/NSDL PAYM/Mandate", "Corner LL"],
    ["UPI/NPCI BHIM/XXback@hdfcban/BHIMCASHBA/HDFC BANK/100000000009/HDFC1", "BHIM Cashback"],
    ["UPI/412345678901/UPI/cornershop1234/HDFC BANK LTD/ICI1", "cornershop1234"],
    ["412345678901 UPI-asha1234waicici-*******34@waicici-ICIC0000001-412345678901-UPI", "asha1234"],
    ["412345678901 UPI-9000000006apl-******0006@apl-ICIC0000001-412345678901-UPI", "9000000006"],
    ["600000000010 UPI-600000000010-50100000000000-AXI61d4242a24b34335 TXN TIME 02:18:43", undefined],
  ];
  for (const [narration, expected] of cases) assert.equal(payeeOf(narration), expected, narration);
});

test("a wallet is the payee only when nobody else is named", () => {
  assert.equal(payeeOf("UPI/412345678901/UPI/AMZPAY/HDFC BANK/ICI1"), "Amazon Pay");
  assert.equal(payeeOf("UPI/PHONEPE/412345678901/x"), "PhonePe");
  assert.equal(payeeOf("UPI/412345678901/MEERA K/PhonePe/ICIC"), "Meera K");
});

test("a payment mode code is never a payee", () => {
  for (const code of ["NB", "CC", "DC", "CASH", "UPI", "EMI", "NEFTRTGS", "BNPL", "QR", "LR"]) {
    assert.equal(payeeOf(`UPI/${code}/412345678901/x`), undefined, code);
  }
});

test("the field after P2M is the merchant, in either order", () => {
  const cases: Array<[string, string]> = [
    ["UPI/P2M/612345678901/111222333/State Ban/CHANNEL/OTH", "111222333"],
    ["UPI/P2M/512345678901/Indian Clearing Corpo/Mercha/HDFC BANK LTD", "Indian Clearing Corpo"],
    ["UPI/200512345678/P2M/1mgtechnologiesprivatelimite/ Healthcare", "1mg"],
    ["UPI/112512345678/P2M/billdesk.electricity@icici/bi", "Billdesk Electricity"],
    ["UPI/110312345678/P2M/gpay-11100000000@okbizaxis/Al", "gpay-11100000000"],
    ["UPI/214512345678/P2M/vilposdel@paytm/Vodafone Idea", "Vodafone Idea"],
    ["UPI/424212345678/P2M/q400000001@ybl/CORNER STORE", "Corner Store"],
  ];
  for (const [narration, expected] of cases) assert.equal(payeeOf(narration), expected, narration);
});

test("a VPI narration pays the credit card", () => {
  assert.equal(payeeOf("VPI-10000001 CC BILL MAR 2013"), "Credit Card");
  assert.equal(payeeOf("VPI-10000002 SEP 2013 Job Expense:Reimbursed"), "Credit Card");
});
