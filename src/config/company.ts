/**
 * PRINTORA requisites printed on invoices (PO 13.11.2026: name, address, phone). The rest: from the company documents (PO).
 * Empty values are printed as a blank line to fill in by hand.
 */
export const COMPANY = {
  name: "Printora",
  legalName: "",       // masalan: «PRINTORA» MChJ
  inn: "",             // STIR (INN)
  address: "Namangan shahar, Furqat MFY, I.Karimov ko‘chasi 3-o‘tish yo‘li, 1-uy",
  phone: "+998 95 165 00 05",
  bankAccount: "",     // hisob raqami (20 xonali)
  bankName: "",
  mfo: "",
  director: "Odina Nozmatova",
  vatPayer: false,     // QQS to'lovchisimi
} as const;
