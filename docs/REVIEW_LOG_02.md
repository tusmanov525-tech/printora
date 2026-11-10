# Tekshiruv jurnali №2 — 2-qadam (buyurtma berish), ChatGPT tekshiruvi №3 (2026-11-08)

**Tekshiruvchi:** ChatGPT (statik). **Tuzatuvchi:** Claude. Jurnal №1 (`REVIEW_LOG_01.md`) o'zgartirilmadi (H-07).
**Qoida (Instructions §13):** topilma faqat fayl o'zgargan va dalil berilgan bo'lsa YOPILADI.

Kod farqi: `docs/REVIEW_02.diff` (7 fayl). Testlar: 75 → **85**, hammasi o'tdi (real PostgreSQL 16.15, log: `docs/TEST_RUN_2026-11-08.txt`). Yangi testlar: `tests/review3_fixes.test.ts`.

| ID | Jiddiylik (ChatGPT) | Xulosam | Nima qilindi | Dalil | Holat |
|---|---|---|---|---|---|
| K-09 | yuqori | **To'g'ri.** `FOR ALL` siyosatlar mijozga o'z buyurtmasini SQL darajasida o'zgartirish va o'chirishga ruxsat berardi (API'da bunday yo'l yo'q edi, lekin baza himoyasi ortiqcha keng edi) | Siyosatlar ajratildi: mijoz — faqat `SELECT` va `INSERT`; `UPDATE` — faqat tasdiqlangan PRINTORA xodimi. `DELETE` buyurtma va qatorlarda hech kimga yo'q (moliyaviy yozuv; bekor qilish 3-qadamda holat sifatida). Qatorlarda `UPDATE` ham yo'q | `004_order_hardening.sql` §K-09. Testlar: «K-09: UPDATE … affects 0 rows», «DELETE … not permitted», «PRINTORA staff can update … cannot delete»; `security.test.ts` SEC-07 qattiqroq holatga moslandi | YOPILDI |
| K-10 | yuqori | **To'g'ri** (nazariy, chunki faqat xodim va egasi qatorni o'zgartira olardi) | (1) Qatorlar o'zgarmas: runtime rolda `UPDATE/DELETE` huquqi yo'q, jadval egasi uchun ham siyosat yo'q (FORCE RLS → 0 qator). (2) Qo'shimcha himoya: tekshiruv funksiyasi endi eski va yangi buyurtmani tekshiradi. **Ochiq qayd:** (2)-qism hozir hech kim qatorni ko'chira olmagani uchun alohida test bilan ishga tushirib bo'lmaydi | `004` `check_order_total()`, `revoke`. Testlar: «K-10: the app role has no UPDATE right on lines», «even the table owner changes 0 lines» | YOPILDI |
| K-11 | o'rta | **To'g'ri** | Commit paytida: buyurtmada kamida 1 qator bo'lishi shart; summa qatorlar yig'indisiga teng bo'lishi shart (insert va update'da) | `004` `orders_total_check after insert or update`. Testlar: «empty order … refused» (mijoz va xodim), «staff cannot change an order total» | YOPILDI |
| K-12 | o'rta | **Qisman to'g'ri.** Amalda chegaraga yetish uchun 90 trillion so'mlik buyurtma kerak edi, lekin narxda yuqori chegara yo'qligi haqiqat | Kitob narxi ≤ 100 000 000 so'm (validatsiya va baza). Eng katta buyurtma 5·10¹⁵ tiyin < 2⁵³. Summalarga baza chegarasi qo'yildi | `004` §K-12; `src/lib/money.ts` `MAX_PRICE_TIYIN`; `books.ts`. Testlar: «K-12: prices above …», «largest possible order …». **Narx chegarasi — PROPOSED DEFAULT** | YOPILDI |
| K-13 | o'rta | **To'g'ri.** Narx o'qish va buyurtma yozish orasida narx o'zgarishi mumkin edi | Har bir kitobga qulf: narx o'zgarishi — eksklyuziv, buyurtma — umumiy (`pg_advisory_xact_lock`; `FOR SHARE` RLS ostida yozish huquqini talab qilgani uchun ishlatilmadi). Buyurtmadagi narx — buyurtma commit bo'lgan paytda amaldagi narx | `orders.ts` (shared lock), `books.ts` (exclusive lock). Test: «K-13: an order placed while a price change is in progress gets the new price». **Teskari tekshiruv:** qulf o'chirilganda test yiqildi, qaytarilganda o'tdi | YOPILDI |
| H-06 | o'rta | H-03 bilan bir xil — Product Owner qarori | — | — | OCHIQ — PO javobi |
| H-07 | past | **To'g'ri** | 3-tekshiruv natijalari shu alohida jurnalga yozildi; eski jurnal o'zgartirilmadi | `docs/REVIEW_LOG_02.md` | YOPILDI |

## ChatGPT savollari bo'yicha
| Savol | Hozirgi holat |
|---|---|
| Mijoz narxni o'zgartira oladimi? | Yo'q (API narx qabul qilmaydi; mijozda UPDATE yo'q) |
| Summa va qatorlar yaxlitligi to'liqmi? | Ha: summa = qatorlar, kamida 1 qator, qatorlar o'zgarmas, boshqa tashkilot buyurtmasiga ulanmaydi |
| Tenant izolyatsiyasi | Ha; ortiqcha UPDATE/DELETE olib tashlandi |
| Narx snapshoti | Buyurtma commit bo'lgan paytdagi narx (K-13) |

## Product Owner uchun (o'zgarmagan)
1. H-03 / H-06: kod Claude'ning yopiq ishchi muhitida yozilib, fayl sifatida berilishi A-01 dagi «lokal kompyuterda» shartiga mosmi?
2. Buyurtma raqamlari: umumiy ketma-ketlik yoki har mijozga alohida?
