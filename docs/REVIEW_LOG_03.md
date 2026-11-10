# Tekshiruv jurnali №3 — ChatGPT tekshiruvlari №4, №5, №6 (2026-11-08)

**Tekshiruvchi:** ChatGPT (statik). **Tuzatuvchi:** Claude. Oldingi jurnallar (`REVIEW_LOG_01.md`, `REVIEW_LOG_02.md`) o'zgartirilmadi.
**Joriy kod holati (shu jurnal oxirgi marta yangilanganda):** migratsiyalar 001–005, testlar **111/111**, `npm run verify` — ALL PASSED (`docs/LOCAL_VERIFY_2026-11-08.txt`).

## Tekshiruv №4 — natija: K-09…K-13 yopilgan (ChatGPT)

| ID | Jiddiylik | Xulosam | Nima qilindi | Dalil | Holat |
|---|---|---|---|---|---|
| K-14 | o'rta | To'g'ri | `orders_insert`: muallif = joriy foydalanuvchi; mijoz — o'z tashkiloti va `WORKSPACE`; tasdiqlangan xodim — `PRINTORA` | `005_order_write_limits.sql`; testlar «K-14: …» (4) | YOPILDI (ChatGPT tasdiqladi) |
| K-15 | o'rta | To'g'ri | Ustun huquqi: runtime rol faqat `status`, `updated_at` ni yangilaydi | `005`; testlar «K-15: …» (7) | YOPILDI (ChatGPT tasdiqladi) |
| K-16 | past | To'g'ri talab, kod xatosi emas | `npm run verify` qo'shildi | `scripts/verify.mjs` | QISMAN — PO muhitida bajarilishi kutilmoqda → **YOPILDI (2026-11-09, PO qarori A-05):** PO kompyuterida 111/111, `docs/LOCAL_VERIFY_2026-11-08.txt` |

O'sha paytda testlar 85 → 96 bo'lgan.

## Tekshiruv №5 — natija: K-14, K-15 yopilgan (ChatGPT); K-17, K-18 ochildi

| ID | Jiddiylik | Xulosam | Holat |
|---|---|---|---|
| K-17 | o'rta | To'g'ri (hisobot eskirgan) | №6 da qayta ochildi — pastga qarang |
| K-18 | o'rta | To'g'ri (verify noto'g'ri bazani o'chirishi mumkin) | №6 da kuchaytirildi — pastga qarang |

## Tekshiruv №6 — K-17 va K-18 ochiq, K-19, K-20 yangi

**Claude xatosi (K-17, K-19 sababi).** №5 dan keyin men K-17 ni «yopildi» deb aytdim, lekin hisobot va jurnal o'zgarishlari faylga yozilmagan edi: tahrir skripti `npm run verify` bilan bitta buyruqlar zanjirida turgan, verify birinchi urinishda to'xtagani uchun zanjir uzilgan va tahrir bajarilmagan. Natijani zip ichida tekshirmaganman. **Endi har bir yetkazishdan oldin zip ichidagi fayllar alohida tekshiriladi** (pastdagi «Yetkazish tekshiruvi»).

| ID | Jiddiylik | Xulosam | Nima qilindi | Dalil | Holat |
|---|---|---|---|---|---|
| K-17 | o'rta | **To'g'ri** — hisobot hamon 75 test va eski migratsiyalarni ko'rsatardi | Hisobot to'liq qayta yozildi (tahrir 4): 001–005, K-09…K-20, 111 test, dalil fayllari, ochiq masalalar | `docs/STEP_REPORT_02.md` | YOPILDI |
| K-18 | yuqori | **To'g'ri** — faqat `users` va `organizations` tekshirilardi | Uch mustaqil shart, hammasi talab qilinadi: (1) nom — aynan `<DB_NAME>_test`; (2) **belgi** — bazada `PRINTORA_TEST_DATABASE` izohi bo'lishi shart, uni faqat `db:setup` va faqat test bazasiga qo'yadi (asosiy bazada yo'q); (3) **barcha jadvallar** — har bir jadval uchun «test bo'lmagan qatorlar» so'rovi; guard bilmagan **yangi jadval paydo bo'lsa — rad** | `scripts/verify-guard.mjs` (`TABLE_CHECKS`, `checkTestDb`), `scripts/db-setup.mjs`, `scripts/verify.mjs` | YOPILDI |
| K-19 | past | **To'g'ri** | Jurnal to'liq qayta yozildi; joriy kod holati sarlavhada | shu fayl | YOPILDI |
| K-20 | o'rta | **To'g'ri** — faqat `organizations` holati sinalgan edi | 13 ta test: `users`, `organizations`, `books`, `book_prices`, `orders`, `order_items`, `memberships`, `internal_roles`, `audit_log` da test bo'lmagan ma'lumot → rad; noma'lum jadval → rad; belgisiz baza → rad; sxemadagi har bir jadval guard'ga ma'lum. **Teskari tekshiruv:** `orders` tekshiruvi o'chirilganda tegishli test yiqildi | `tests/verify_guard.test.ts` | YOPILDI |

Testlar: 100 → **111**. Kod farqi (review5 → review6): `docs/REVIEW_04.diff` (4 fayl: `scripts/db-setup.mjs`, `scripts/verify-guard.mjs`, `scripts/verify.mjs`, `tests/verify_guard.test.ts`).

## Yetkazish tekshiruvi (zip ichida, yuborishdan oldin)
Ushbu bo'lim har bir paket uchun to'ldiriladi: zip ichidagi `STEP_REPORT_02.md` tahriri, `REVIEW_LOG_03.md` dagi test soni, `TESTING.md` dagi test soni va `LOCAL_VERIFY` natijasi — bir xil bo'lishi shart. Natija javob xabarida keltiriladi.

## Product Owner uchun (o'zgarmagan)
1. H-03 / H-06: kod Claude'ning yopiq ishchi muhitida yozilib, fayl sifatida berilishi A-01 dagi «lokal kompyuterda» shartiga mosmi?
2. Buyurtma raqamlari: umumiy ketma-ketlik yoki har mijozga alohida?
