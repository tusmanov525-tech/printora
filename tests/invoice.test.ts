/** Invoice (PO 13.11.2026): amount in Uzbek words. */
import { describe, expect, it } from "vitest";
import { numberToUzWords, somInWords } from "@/lib/numberWords";

describe("amount in words", () => {
  it("writes Uzbek numbers", () => {
    expect(numberToUzWords(0)).toBe("nol");
    expect(numberToUzWords(15)).toBe("o‘n besh");
    expect(numberToUzWords(108000)).toBe("bir yuz sakkiz ming");
    expect(numberToUzWords(1375000)).toBe("bir million uch yuz yetmish besh ming");
    expect(numberToUzWords(2001042)).toBe("ikki million bir ming qirq ikki");
  });
  it("so'm with tiyin", () => {
    expect(somInWords(68750000)).toBe("Olti yuz sakson yetti ming besh yuz so‘m");
    expect(somInWords(150)).toBe("Bir so‘m 50 tiyin");
  });
});
