/**
 * PRINTORA requisites printed on invoices and contracts (PO 13.11.2026: name, address, phone; PO 04.12.2026: legal name, STIR, bank).
 * Empty values are printed as a blank line to fill in by hand.
 */
export const COMPANY = {
  name: "Printora",
  legalName: "«PRINTORA»",   // PO 04.12.2026: «Korxona nomi PRINTORA deb qo'yaylik» (registered as «EDUTY» NTM)
  inn: "311317437",          // STIR
  address: "Namangan shahar, I.Karimov ko‘chasi, 3-o‘tish yo‘li, 1-uy",
  phone: "+998 95 165 00 05",
  bankAccount: "20208000507071958001",
  bankName: "«ANOR BANK» AJ Bosh ofisi",
  mfo: "01183",
  director: "Odina Nozmatova",
  vatPayer: false,     // QQS to'lovchisimi
} as const;
