# Qadam hisoboti №2 — Buyurtma berish

**Tahrir:** 4 (2026-11-08 19:55) — kod holati: migratsiyalar 001–005, testlar **111/111**. Tekshiruv tarixi: `docs/REVIEW_LOG_02.md` (K-09…K-13), `docs/REVIEW_LOG_03.md` (K-14…K-20).
**Muallif:** Claude · **Asos:** ADR v1.6 (A-01: D-24, D-37, D-41), D-64, D-65 (faqat lokal)

## 1. Holat

**Tayyor — ishlaydi va test qilingan**
- Markaz: katalogdan «Savatga», sonini o'zgartirish, savat (taxminiy summa, izoh), «Buyurtma berish»; «Buyurtmalarim» ro'yxati va tafsiloti.
- PRINTORA: barcha buyurtmalar ro'yxati (mijoz, kim kiritgani bilan); mijoz nomidan yangi buyurtma; buyurtma tafsiloti. PRINTORA kirgach birinchi «Buyurtmalar» sahifasi ochiladi.
- Narx: faqat serverda, bazadan; buyurtma commit bo'lgan paytda amaldagi narx qatorga muzlatiladi (D-37). Narx o'zgarishi va buyurtma kitob bo'yicha qulf bilan ketma-ket bajariladi (K-13). Kitob narxi ≤ 100 000 000 so'm (K-12).
- Bazada yaxlitlik: summa = qatorlar yig'indisi va kamida 1 qator (commit paytida, K-11); qator boshqa tashkilot buyurtmasiga ulanmaydi (composite FK); qatorlar o'zgarmas (K-10); buyurtmalarni hech kim o'chira olmaydi (K-09).
- Bazada huquqlar: mijoz faqat o'z buyurtmalarini o'qiydi va yaratadi (K-09); muallif = joriy foydalanuvchi, kanal kontekstga mos (K-14); xodim faqat `status` va `updated_at` ni o'zgartira oladi (K-15).
- Mustaqil tekshiruv: `npm run verify` — faqat belgilangan test bazasini, barcha jadvallari test ma'lumoti bo'lsagina qayta yaratadi (K-16, K-18, K-20).

**Faqat sxema** — `orders.status` qiymatlari (holatni o'zgartirish ekrani — 3-qadam).

**Bajarilmagan** — 3-qadam: holatlar (Tasdiqlandi → Bosmada → Tayyor → Yetkazildi / Bekor qilindi); 4-qadam: to'lov va qarz (D-41).

## 2. Fayllar (2-qadam va tekshiruvlar davomida)

| Guruh | Fayllar |
|---|---|
| Migratsiyalar | `db/migrations/003_orders.sql`, `004_order_hardening.sql` (K-09…K-13), `005_order_write_limits.sql` (K-14, K-15) |
| Servis va API | `src/lib/services/orders.ts`; `src/app/api/v1/workspace/orders/route.ts`; `src/app/api/v1/internal/orders/route.ts`; o'zgargan: `src/lib/http.ts`, `src/lib/money.ts`, `src/lib/services/books.ts`, `src/lib/auth/session.ts` |
| Ekranlar | `src/components/{cart.ts, AddToCart.tsx, CartBar.tsx, StatusBadge.tsx, OrdersTable.tsx, OrderDetail.tsx}`; `src/app/workspace/{cart, orders}/*`; `src/app/internal/orders/*`; o'zgargan: `src/app/workspace/layout.tsx`, `src/app/workspace/catalog/page.tsx`, `src/app/internal/layout.tsx`, `src/app/globals.css`, `src/i18n/messages/uz-Latn.ts` |
| Skriptlar | `scripts/verify.mjs`, `scripts/verify-guard.mjs`; o'zgargan: `scripts/db-setup.mjs` (test bazasi belgisi), `package.json` |
| Testlar | `tests/orders.test.ts`, `tests/db_roles.test.ts`, `tests/review3_fixes.test.ts`, `tests/review4_fixes.test.ts`, `tests/verify_guard.test.ts`; moslangan: `tests/security.test.ts` |
| Hujjatlar | shu hisobot; `docs/REVIEW_LOG_02.md`, `docs/REVIEW_LOG_03.md`; `docs/REVIEW_02.diff`, `docs/REVIEW_03.diff`; `docs/TEST_RUN_2026-11-08.txt`; `docs/LOCAL_VERIFY_2026-11-08.txt`; `docs/TESTING.md`; `CHANGELOG.md` |

## 3. Testlar (real PostgreSQL 16.15, Claude muhiti)

- **111/111** (9 fayl). Typecheck va build — muvaffaqiyatli. `npm run verify` — ALL PASSED.
- Dalil: `docs/TEST_RUN_2026-11-08.txt` (har bir test nomi bilan), `docs/LOCAL_VERIFY_2026-11-08.txt`.
- Teskari tekshiruvlar (tuzatish olib tashlansa test yiqiladimi): K-05 qulf, K-13 narx qulfi, K-20 buyurtma jadvali tekshiruvi — uchalasida test yiqildi, qaytarilganda o'tdi.
- Brauzer (Playwright), tuzatishlardan keyin qayta: markaz telefonda savat → buyurtma (1 445 000 so'm); PRINTORA mijoz B nomidan (3 720 000 so'm); A B buyurtmasini ochganda 404; konsolda xato yo'q.
- **Ochiq:** Product Owner kompyuterida mustaqil bajarish (K-16, H-03).
- **Yangilanish (2026-11-09, ADR v1.8):** PO kompyuterida `npm run verify` — ALL PASSED, 111/111 (2026-11-08; Windows, Node v24.22.1, PostgreSQL 16.15). Dalil: `docs/LOCAL_VERIFY_2026-11-08.txt`; Claude muhitidagi oldingi natija — `docs/LOCAL_VERIFY_2026-11-08_cloud.txt`. Muhit sharti: `printora_migrator` va `printora_app` uchun `lc_messages = 'C'` (PO roziligi bilan). K-16 — CLOSED (A-05). Q-51 — CLOSED, variant (a) (A-04).

## 4. PROPOSED DEFAULT / cheklovlar

| Masala | Hozirgi holat |
|---|---|
| Buyurtma raqami | Barcha mijozlar uchun umumiy ketma-ketlik — mijoz umumiy sonni taxmin qilishi mumkin. **PO qarori kutilmoqda** |
| Savat | Brauzerda saqlanadi (qurilmaga xos); buyurtma emas |
| Cheklovlar | 50 xil kitob, har biridan 10 000 donagacha; kitob narxi ≤ 100 000 000 so'm |
| Mijoz buyurtmani bekor qilishi | Yo'q — 3-qadamda (D-57 PROPOSED) |

## 5. Tekshiruv holati (ChatGPT tasdiqlagan / Claude javobi)

| ID | Holat |
|---|---|
| K-09…K-15 | ChatGPT: yopilgan |
| K-16 | YOPILDI — PO kompyuterida 111/111 (2026-11-08); PO qarori A-05 (2026-11-09) |
| K-17, K-18, K-19, K-20 | Claude tuzatdi (`REVIEW_LOG_03.md`), ChatGPT tasdig'i kutilmoqda |
| H-03 / H-06 | YOPILDI — PO qarori A-02 («Yo'q»), ADR D-67 (2026-11-08) |
| Q-51 | YOPILDI — PO qarori A-04: variant (a), kod PO kompyuterida tekshirilib davom ettiriladi |
