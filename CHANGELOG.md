# Changelog

## 0.1.0-demo — 2026-11-10
- 11.11 demosi uchun: `npm run db:demo` (`scripts/demo-seed.mjs`) — 3 ta DEMO tashkilot va 8 ta buyurtma (turli holat va to'lovlar); faqat qo'shadi, faqat sinov ma'lumoti, bir marta ishlaydi. Ssenariy: `docs/DEMO_SSENARIY.md`. Ilova kodi o'zgarmagan.

## 0.1.0-step4-review12 — 2026-11-09
- ChatGPT 4-qadam tekshiruvi (3 masala): faqat haqiqiy kalendar sanasi; bekor qilish sababi API va DB da kamida 3 belgi (`010_payment_rules.sql`); PO qarori — to'lov izohi va bekor qilish sababi mijozga uzatilmaydi. Batafsil: `docs/REVIEW_LOG_06.md`. Testlar: 194 → 201.

## 0.1.0-step4 — 2026-11-09 (Product Owner kompyuterida, D-67)
- 4-qadam (D-41): to'lov kiritish va mijoz qarzi — `009_payments.sql` (qoldiqdan ortiq to'lov yo'q, faqat «Tasdiqlandi» dan, sabab bilan bekor qilish, to'lovli buyurtmani bekor qilib bo'lmaydi), `payments.ts`, 2 ta API, to'lovlar paneli, «Qarzlar» (PRINTORA) va «Hisob-kitob» (mijoz) sahifalari, ro'yxatlarda qoldiq. Batafsil: `docs/STEP_REPORT_05.md`. Testlar: 174 → 194.

## 0.1.0-d66-review9 — 2026-11-09
- ChatGPT tekshiruvi (D-66 + lokal sinov rejimi, qabulga tavsiya — HA): K-25 — `STEP_REPORT_04.md` yakuniy holatga moslandi (001–008, 174/174), oraliq natijalar sana bilan ajratildi; K-26 — ROLLBACK da raqam qaytishi testi. Batafsil: `docs/REVIEW_LOG_05.md`. Testlar: 173 → 174.

## 0.1.0-d66-testmode — 2026-11-09
- PO qarori: lokal sinov rejimi `PRINTORA_LOCAL_TEST_MODE=1` (server tomonda, production'da ishga tushish rad etiladi); forma orqali yaratilgan tashkilot/mas'ul/kitob `is_test` ini faqat server belgilaydi. `008_test_data_separation.sql`: `is_test` o'zgarmaydi, a'zolik, buyurtma qatori va muallifida sinov/haqiqiy aralashmaydi (mavjud ma'lumot o'zgarmagan). Sariq ogohlantirish banneri. Batafsil: `docs/STEP_REPORT_04.md` §4a. Testlar: 157 → 173.

## 0.1.0-d66 — 2026-11-09 (Product Owner kompyuterida, D-67)
- D-66 / Q-50: tashkilot bo'yicha buyurtma raqami `TMA-000001` — `007_order_numbers.sql` (prefiks majburiy, 2–4 katta lotin harfi, noyob, o'zgarmaydi; hisoblagich faqat trigger orqali; sinov buyurtmalari qayta raqamlandi). Ro'yxatdan o'tkazish formasida prefiks; global raqam endi ko'rsatilmaydi. Batafsil: `docs/STEP_REPORT_04.md`, `docs/REVIEW_07.diff`. Testlar: 144 → 157.

## 0.1.0-step3-review7 — 2026-11-09
- ChatGPT 3-qadam tekshiruvi K-22…K-24: hisobot matni (K-22); «Yetkazildi» faqat `ALLOW_UNVERIFIED_DELIVERY=1` va production bo'lmaganda (K-23); `orders.manage` faqat PLATFORM_OWNER/PRINTORA_ADMIN — PO qarori, rad etish testlari, `hasPermission()` noma'lum rolda `false` (K-24). Batafsil: `docs/REVIEW_LOG_04.md`. Testlar: 131 → 144.

## 0.1.0-step3 — 2026-11-09 (Product Owner kompyuterida, D-67)
- 3-qadam: buyurtma holatlari — `006_order_status.sql` (o'tish qoidasi bazada, holat tarixi faqat trigger orqali, bekor qilishda sabab majburiy), `changeOrderStatus()`, `POST /api/v1/internal/orders/{id}/status`, holat paneli, tarix, ro'yxat filtri. Batafsil: `docs/STEP_REPORT_03.md`, `docs/REVIEW_05.diff`.
- K-21: testlar PostgreSQL xatosini SQLSTATE bo'yicha tekshiradi — server tiliga bog'liq emas; `lc_messages` sharti olib tashlandi.
- Interfeys ranglari va logo yangi brendga moslandi (`public/brand/`, favicon).
- Testlar: 111 → 131.

## 0.1.0-step2-review6 — 2026-11-08
- K-18/K-20: verify himoyasi — test bazasi belgisi, barcha jadvallar tekshiruvi, noma'lum jadval rad. K-17/K-19: hisobot va jurnal to'liq qayta yozildi. Testlar: 100 → 111.

## 0.1.0-step2-review4 — 2026-11-08
- Tekshiruv №4: K-14, K-15 (`005_order_write_limits.sql`), K-16 (`npm run verify`). Batafsil: `docs/REVIEW_LOG_03.md`. Testlar: 85 → 96.

## 0.1.0-step2-review3 — 2026-11-08
- Tekshiruv №3 tuzatishlari K-09…K-13: `004_order_hardening.sql` (RLS ajratildi, qatorlar o'zgarmas, bo'sh buyurtma rad, narx chegarasi), narx qulfi. Batafsil: `docs/REVIEW_LOG_02.md`, `docs/REVIEW_02.diff`. Testlar: 75 → 85.

## 0.1.0-step2 — 2026-11-08
- Buyurtma berish: markaz savati, PRINTORA mijoz nomidan buyurtma, ro'yxat va tafsilot (`003_orders.sql`, `orders.ts`).
- Tekshiruv №2: K-07, K-08 (`tests/db_roles.test.ts`), H-05 yopildi; real PostgreSQL test logi.
- Mobil sarlavha tuzatildi. Testlar: 47 → 75.

## 0.1.0-step1-review1 — 2026-11-07
- Tekshiruv №1 (ChatGPT) tuzatishlari K-01…K-07: `db/migrations/002_security_hardening.sql`, OTP limitlari va qulf, OTP loglash faqat lokal, Sec-Fetch-Site. Batafsil: `docs/REVIEW_LOG_01.md`, `docs/REVIEW_01.diff`.
- Testlar: 32 → 47.

## 0.1.0-step1 — 2026-11-07
- Loyiha poydevori: Next.js 15, TypeScript, PostgreSQL 16, RLS + FORCE RLS, `withContext()`.
- Telefon + OTP orqali kirish (lokal rejimda kod ekranda), sessiyalar, chiqish.
- /internal: kitoblar ro'yxati, qo'shish, tahrirlash, narx tarixi; mijoz tashkilot ro'yxatdan o'tkazish.
- /workspace: kitoblar katalogi, qidiruv, fan bo'yicha filtr.
- Barcha API'lar /api/v1 ostida; Origin tekshiruvi; audit jurnali.
- 32 ta avtomatik test.
