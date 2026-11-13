/**
 * PRINTORA requisites printed on invoices. Fill in from the company documents (PO).
 * Empty values are printed as a blank line to fill in by hand.
 */
export const COMPANY = {
  name: "PRINTORA",
  legalName: "",       // masalan: «PRINTORA» MChJ
  inn: "",             // STIR (INN)
  address: "",
  phone: "",
  bankAccount: "",     // hisob raqami (20 xonali)
  bankName: "",
  mfo: "",
  director: "",
  vatPayer: false,     // QQS to'lovchisimi
} as const;
