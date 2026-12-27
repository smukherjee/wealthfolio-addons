/**
 * Built-in layouts. Each lists candidate header names (normalized lowercase,
 * no punctuation) per target column, in priority order; the detector anchors
 * on names, never positions, so exports that insert, reorder or drop columns
 * keep parsing. The shapes come from real files.
 */
export interface BankProfile {
  id: string;
  label: string;
  hint: string;
  /** Candidate header names; the first present one wins. */
  date: string[];
  withdrawal: string[];
  deposit: string[];
  balance?: string[];
  narration: string[];
  serial?: string[];
  /** A remark-only grid row continues the narration above (ICICI Jasper wrap). */
  fold: boolean;
  /** Record IDs come from the end of UPI narrations (ICICI), else from the row's content. */
  upiTailId: boolean;
}

export const BUILTIN_PROFILES: BankProfile[] = [
  {
    id: "hdfc-acct",
    label: "HDFC account statement",
    hint: "Date, Narration, Chq./Ref.No., Withdrawal Amt., Deposit Amt., Closing Balance",
    date: ["date"],
    withdrawal: ["withdrawalamt"],
    deposit: ["depositamt"],
    balance: ["closingbalance"],
    narration: ["narration"],
    fold: false,
    upiTailId: false,
  },
  {
    id: "icici-op",
    label: "ICICI transaction history",
    hint: "Transaction Date, Transaction Remarks, Withdrawal and Deposit Amount (INR), Balance",
    date: ["transactiondate", "valuedate"],
    withdrawal: ["withdrawalamountinr", "withdrawalamount", "withdrawal"],
    deposit: ["depositamountinr", "depositamount", "deposit"],
    balance: ["balanceinr", "balanceamount", "balance"],
    narration: ["transactionremarks", "remarks", "narration", "description"],
    serial: ["sno", "srlno"],
    fold: true,
    upiTailId: true,
  },
  {
    id: "txnvalue-nobalance",
    label: "Axis account statement",
    hint: "Txn Date, Description, Debit, Credit, with no balance",
    date: ["txndate"],
    withdrawal: ["debit", "withdrawal"],
    deposit: ["credit", "deposit"],
    narration: ["description", "remarks", "particulars", "narration"],
    fold: false,
    upiTailId: false,
  },
  {
    id: "srl-drcr-bal",
    label: "Canara account statement",
    hint: "Tran Date, Particulars, DR, CR, BAL",
    date: ["trandate", "transactiondate", "txndate"],
    withdrawal: ["dr", "debit"],
    deposit: ["cr", "credit"],
    balance: ["bal", "balance"],
    narration: ["particulars", "remarks", "narration", "description"],
    serial: ["srlno", "srno"],
    fold: false,
    upiTailId: false,
  },
  {
    id: "txndate-wd-dp-bal",
    label: "SBI statement (CSV)",
    hint: "Transaction Date, Narration, Withdrawal, Deposit, Balance",
    date: ["transactiondate", "txndate"],
    withdrawal: ["withdrawal", "debit"],
    deposit: ["deposit", "credit"],
    balance: ["balance"],
    narration: ["narration", "remarks", "description"],
    fold: false,
    upiTailId: false,
  },
  {
    id: "srno-drcr-bal",
    label: "SBI statement (Excel)",
    hint: "Date, Details or Remarks, Debit, Credit, Balance",
    date: ["date", "txndate", "transactiondate"],
    withdrawal: ["debit", "withdrawalamount", "withdrawal"],
    deposit: ["credit", "depositamount", "deposit"],
    balance: ["balanceamount", "balance"],
    narration: ["remarks", "description", "narration", "details", "particulars", "transactiondetails"],
    fold: false,
    upiTailId: false,
  },
];
