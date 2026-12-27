// Word lists copied from the app's `crates/spending/src/payees/upi.rs`.

/** Merchant prefixes that name a payee even when the VPA hides the merchant. */
export const BRANDS: ReadonlyArray<readonly [prefix: string, name: string]> = [
  ["paytmqr", "Paytm"],
  ["paytm-", "Paytm"],
  ["blinkit", "Blinkit"],
  ["zepto", "Zepto"],
  ["zomato", "Zomato"],
  ["swiggy", "Swiggy"],
  ["irctc", "IRCTC"],
  ["amazon", "Amazon"],
  ["bharatpe", "BharatPe"],
  ["thesmartq", "SmartQ"],
  ["smartq", "SmartQ"],
  ["hungerbox", "HungerBox"],
  ["mygate", "MyGate"],
  ["airtel", "Airtel"],
  ["dmrc", "DMRC"],
  ["playstore", "Google Play"],
  ["bhimcash", "BHIM Cashback"],
  ["payzomato", "Zomato"],
  ["1mg", "1mg"],
  ["tata1mg", "1mg"],
  ["vilposdel", "Vodafone Idea"],
  ["viposvf", "Vodafone Idea"],
  ["decathlon", "Decathlon"],
  ["pharmeasy", "PharmEasy"],

  ["zerodha", "Zerodha"],
  ["netflix", "Netflix"],
  ["bigbasket", "BigBasket"],
  ["jio", "Jio"],
  ["hotstar", "Hotstar"],
];

/** Wallet names and bank codes: the payee only when nobody else is named. */
export const WALLETS: ReadonlyArray<readonly [alias: string, name: string]> = [
  ["amazon pay", "Amazon Pay"],
  ["amzpay", "Amazon Pay"],
  ["airtel money", "Airtel Money"],
  ["amon", "Airtel Money"],
  ["itzcash", "ItzCash"],
  ["itzc", "ItzCash"],
  ["payzapp", "PayZapp"],
  ["payzp", "PayZapp"],
  ["mobikwik", "MobiKwik"],
  ["phonepe", "PhonePe"],
  ["advantage club", "Advantage Club"],
  ["advclub", "Advantage Club"],
];

export const MARKERS: readonly string[] = [
  "P2A", "P2M", "P2PM", "P2V", "P2P", "M2P", "B2C", "M2M", "B2B",
];

export const DIRECTIONS: readonly string[] = [
  "CR", "DR", "IN", "OUT",
];

export const NOISE: readonly string[] = [
  "upi", "upi payment", "payment", "payments", "pay to", "payment made to", "payviarazorpay", "collecting from", "pay money", "generating dyna", "sent using", "collect", "collect request", "mandate", "mandate execution", "mandateexecute", "autopay", "refund", "reversal", "na", "n/a", "self", "frame", "account", "transfer", "fund transfer", "test", "gift", "booking", "rent", "food", "shopping", "salary", "interest", "cashback", "reimbursement", "bill", "recharge", "subscription", "deposit", "withdrawal", "upiintent", "upi payment-tes", "nb", "cc", "dc", "cash", "emi", "neftrtgs", "bnpl", "qr", "lr",
];

export const BANKS_PSPS: readonly string[] = [
  "icici", "hdfc", "sbi", "state bank", "state ban", "axis", "pnb", "punjab national", "punjab nationa", "boi", "bank of india", "kotak", "yes bank", "indusind", "canara", "citi", "citibank", "rbl", "bandhan", "idbi", "ubi", "union bank", "federal", "idfc", "au bank", "au small", "dbs", "hsbc", "baroda", "bob", "googlepay", "google pay", "phonepe", "paytm", "bhim", "gpay", "amazon pay", "mobikwik", "freecharge", "razorpay", "payu", "billdesk", "npci", "clearing", "indian clearing", "airtel payments", "fiserv", "goog payme", "googpay", "utib", "yesb", "icic", "sbin", "punb", "kkbk", "aubl",
];

export const PSP_HANDLES: readonly string[] = [
  "shriramhdfcbank", "jupiteraxis", "fincarebank", "centralbank", "okhdfcbank", "freecharge", "barodampay", "timecosmos", "niyoicici", "abcdicici", "freoicici", "sliceaxis", "fifederal", "naviaxis", "yescurie", "jarunity", "kotak811", "slicepay", "superyes", "tapicici", "finobank", "paulpay", "pingpay", "bpunity", "waicici", "yescred", "zoicici", "okicici", "equitas", "abfspay", "yespop", "airtel", "yespay", "fkaxis", "kphdfc", "oneyes", "inhdfc", "pthdfc", "yesfam", "gwaxis", "kbaxis", "mvhdfc", "ptaxis", "okaxis", "kotak", "ptsbi", "ptyes", "seyes", "axisb", "trans", "paytm", "indie", "yestp", "indus", "rmrbl", "ikwik", "oksbi", "icici", "yapl", "cnrb", "mboi", "hsbc", "mahb", "payu", "rapl", "boi", "iob", "axb", "jkb", "axl", "sib", "slc", "dlb", "pnb", "upi", "ibl", "yes", "sbi", "pty", "ybl", "apl", "jio", "fam", "dbs", "pz",
];

export const ACRONYMS: readonly string[] = [
  "irctc", "mtnl", "sbi", "hdfc", "icici", "pnb", "boi", "upi", "npci", "bhim", "lic", "epfo", "ppf", "neft", "imps", "rtgs", "utr", "gst", "tds", "llc", "llp", "ll", "dtdc",
];
