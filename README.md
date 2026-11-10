# PRINTORA — Kitob buyurtmalari v0.1

**Holat:** 1-qadam — kirish (telefon + SMS kod) va kitoblar katalogi. Faqat lokal ishlab chiqish va sinov uchun (ADR D-65).
Serverga joylash, haqiqiy mijoz ma'lumotlari va real to'lovlar **ruxsat etilmagan**.

## Nima ishlaydi
| Kim | Imkoniyat |
|---|---|
| PRINTORA (Platform Owner, PRINTORA Admin) | Telefon + kod bilan kirish; kitob qo'shish va tahrirlash; narx tarixi; mijoz tashkilotni ro'yxatdan o'tkazish (D-64) |
| Mijoz tashkilot (markaz egasi) | Telefon + kod bilan kirish; kitoblar katalogi, qidiruv va fan bo'yicha filtr |

Keyingi qadamlar: buyurtma berish → buyurtmalar ro'yxati va holatlar → to'lov va qarz (D-41).

## Test akkauntlar (faqat lokal)
| Telefon | Kim |
|---|---|
| 90 000 00 01 | Test Platform Owner |
| 90 000 00 02 | Test PRINTORA Admin |
| 90 000 00 11 | Test markaz A egasi |
| 90 000 00 12 | Test markaz B egasi |

SMS provayderi tanlanmagan (Q-06). Lokal rejimda kod kirish sahifasida sariq qutida va server logida ko'rsatiladi.

O'rnatish: `docs/SETUP.md`. Testlar: `docs/TESTING.md`. Holat: `docs/IMPLEMENTATION_STATUS.md`.
