
/**
 * Built-in layouts. Each lists candidate header names (normalized lowercase,
 * no punctuation) per target column, in priority order; the detector anchors
 * on names, never positions, so exports that insert, reorder or drop columns
 * keep parsing. All five shapes come from real files.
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
  comment: string[];
  serial?: string[];
  /** A remark-only grid row continues the narration above (ICICI Jasper wrap). */
  fold: boolean;
  /** UPI-tail narration ids (ICICI) vs content keys for dedupe. */
  refFromComment: "upi-tail" | "none";
}


export const BUILTIN_PROFILES: BankProfile[] = [
  {
    id: "icici-op",
    label: "ICICI Op transaction history (CSV or Excel)",
    hint: "Transaction Remarks + Withdrawal/Deposit Amount(INR) + Balance",
    date: ["transactiondate", "valuedate"],
    withdrawal: ["withdrawalamountinr", "withdrawalamount", "withdrawal"],
    deposit: ["depositamountinr", "depositamount", "deposit"],
    balance: ["balanceinr", "balanceamount", "balance"],
    comment: ["transactionremarks", "remarks", "narration", "description"],
    serial: ["sno", "srlno"],
    fold: true,
    refFromComment: "upi-tail",
  },
  {
    id: "txnvalue-nobalance",
    label: "Txn/Value Date + Debit/Credit (no balance)",
    hint: "Txn Date, Cheque No, Description, Branch Code (Axis-style CSV)",
    date: ["txndate"],
    withdrawal: ["debit", "withdrawal"],
    deposit: ["credit", "deposit"],
    comment: ["description", "remarks", "particulars", "narration"],
    fold: false,
    refFromComment: "none",
  },
  {
    id: "srl-drcr-bal",
    label: "Tran Date + DR/CR + BAL",
    hint: "SRL NO, CHQNO, PARTICULARS (Canara-style xls)",
    date: ["trandate", "transactiondate", "txndate"],
    withdrawal: ["dr", "debit"],
    deposit: ["cr", "credit"],
    balance: ["bal", "balance"],
    comment: ["particulars", "remarks", "narration", "description"],
    serial: ["srlno", "srno"],
    fold: false,
    refFromComment: "none",
  },
  {
    id: "txndate-wd-dp-bal",
    label: "Transaction Date + Withdrawal/Deposit/Balance",
    hint: "Cheque Number + Narration columns (SBI-style CSV)",
    date: ["transactiondate", "txndate"],
    withdrawal: ["withdrawal", "debit"],
    deposit: ["deposit", "credit"],
    balance: ["balance"],
    comment: ["narration", "remarks", "description"],
    fold: false,
    refFromComment: "none",
  },
  {
    id: "srno-drcr-bal",
    label: "Sr No + Date + Debit/Credit/Balance",
    hint: "Date d/mm/yy + UPI-style Remarks",
    date: ["date", "txndate", "transactiondate"],
    withdrawal: ["debit", "withdrawalamount", "withdrawal"],
    deposit: ["credit", "depositamount", "deposit"],
    balance: ["balanceamount", "balance"],
    comment: ["remarks", "description", "narration"],
    fold: false,
    refFromComment: "none",
  },
];
