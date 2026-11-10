# Qadam hisoboti №1 — Kitob buyurtmalari v0.1

**Tahrir:** 3 (2026-11-08) — tekshiruv №1 va №2 tuzatishlaridan keyingi holat. Tarix: `docs/REVIEW_LOG_01.md`.

**Sana:** 2026-11-07 · **Muallif:** Claude · **Asos:** ADR v1.6 (A-01), D-65 (faqat lokal)

## 1. Holat (K-07: uch guruh)

**Tayyor — ishlaydi va test qilingan**
- Kirish: telefon + OTP (xeshlangan, bir martalik, 5 daqiqa; telefon, manba va sutkalik limitlar; telefon bo'yicha qulf), sessiya, chiqish.
- Zonalar: /internal faqat PRINTORA xodimlari, /workspace faqat mijoz tashkilot a'zolari; server va ma'lumotlar bazasi darajasida.
- /internal: kitoblar (ro'yxat, qo'shish, tahrirlash, narx tarixi), mijozlar (ro'yxat, ro'yxatdan o'tkazish — D-64).
- /workspace: katalog, qidiruv, fan filtri.
- Ma'lumotlar bazasi: 3 rol; RLS + FORCE RLS; ichki xodim roli bazada tekshiriladi; audit faqat qo'shiladi.
- API: faqat /api/v1 (D-25); CSRF — Sec-Fetch-Site + Origin; yagona xato formati.

**Faqat sxema (UI va API yo'q)**
- `orders`, `order_items` (narx snapshoti, D-37) — 2-qadamda ishlatiladi.

**Bajarilmagan**
- Buyurtma berish, buyurtma holatlari, to'lov va qarz (2–4-qadamlar).
- SMS yuborish (Q-06), auth kutubxonasini tanlash (Q-18), joylash va proxy sozlamasi (D-65 bo'yicha ruxsat yo'q).

## 2. Fayllar
- `db/migrations/001_init.sql`
- `db/migrations/002_security_hardening.sql`
- `scripts/db-setup.mjs`
- `scripts/env.mjs`
- `scripts/migrate.mjs`
- `scripts/seed.mjs`
- `src/app/api/v1/auth/logout/route.ts`
- `src/app/api/v1/auth/otp/request/route.ts`
- `src/app/api/v1/auth/otp/verify/route.ts`
- `src/app/api/v1/internal/books/[id]/route.ts`
- `src/app/api/v1/internal/books/route.ts`
- `src/app/api/v1/internal/customers/route.ts`
- `src/app/globals.css`
- `src/app/internal/books/BookForm.tsx`
- `src/app/internal/books/[id]/page.tsx`
- `src/app/internal/books/page.tsx`
- `src/app/internal/customers/CustomerForm.tsx`
- `src/app/internal/customers/page.tsx`
- `src/app/internal/layout.tsx`
- `src/app/internal/page.tsx`
- `src/app/layout.tsx`
- `src/app/login/LoginForm.tsx`
- `src/app/login/page.tsx`
- `src/app/page.tsx`
- `src/app/workspace/catalog/page.tsx`
- `src/app/workspace/layout.tsx`
- `src/app/workspace/page.tsx`
- `src/components/Brand.tsx`
- `src/components/Cover.tsx`
- `src/components/LogoutButton.tsx`
- `src/components/NavLink.tsx`
- `src/components/Shell.tsx`
- `src/components/api.ts`
- `src/i18n/index.ts`
- `src/i18n/messages/en.ts`
- `src/i18n/messages/ru.ts`
- `src/i18n/messages/uz-Cyrl.ts`
- `src/i18n/messages/uz-Latn.ts`
- `src/lib/audit.ts`
- `src/lib/auth/otp.ts`
- `src/lib/auth/permissions.ts`
- `src/lib/auth/server.ts`
- `src/lib/auth/session.ts`
- `src/lib/date.ts`
- `src/lib/db.ts`
- `src/lib/http.ts`
- `src/lib/money.ts`
- `src/lib/phone.ts`
- `src/lib/services/books.ts`
- `src/lib/services/customers.ts`
- `tests/auth.test.ts`
- `tests/books.test.ts`
- `tests/db_roles.test.ts`
- `tests/helpers.ts`
- `tests/review_fixes.test.ts`
- `tests/security.test.ts`

## 3. Testlar (real PostgreSQL 16.15, mock emas)
- `npm test`: **64/64** o'tdi — security 12, auth 10, books 10, review_fixes 15, db_roles 17. To'liq log: `docs/TEST_RUN_2026-11-08.txt` (PostgreSQL versiyasi, runtime rol, qo'llangan migratsiyalar bilan).
- `npm run typecheck`: xatosiz. `next build`: muvaffaqiyatli.
- Brauzerda (Playwright) to'liq oqim tekshiruv №1 tuzatishlaridan keyin qayta o'tkazildi.
- Teskari tekshiruv: K-05 qulfi olib tashlanganda tegishli test yiqildi, qaytarilganda o'tdi.

## 4. PROPOSED DEFAULT texnik tanlovlar
docs/IMPLEMENTATION_STATUS.md jadvalida (OTP parametrlari, auth kutubxonasisiz modul, sessiya muddati, ORM yo'qligi, PRINTORA_ADMIN ruxsatlari). Product Owner qarori emas; almashtirsa bo'ladi.

## 5. ChatGPT tekshiruvi uchun savollar
1. `db/migrations/001_init.sql`: RLS siyosatlarida tenantlar orasida sizish yo'li bormi? (ayniqsa users_select va org_select dagi memberships subquery)
2. `src/lib/auth/otp.ts`: OTP oqimida zaiflik bormi (enumeration, brute force, timing)?
3. `src/lib/http.ts`: Origin tekshiruvi CSRF uchun yetarlimi?
4. Kod A-01 / D-65 chegarasidan chiqqanmi?
Natija — faqat topilmalar ro'yxati: ID, fayl, satr, muammo, tavsiya.

## 6. Hujjatlar
v1.6 to'plami; tekshiruvlardan keyingi o'zgarishlar — `PRINTORA_CHANGE_REPORT_v1.6.md` §6 (R1–R26).

## 7. Product Owner uchun savol
Kod Claude'ning yopiq ishchi muhitida yozildi va sinaldi (internetga ochiq emas, server emas), sizga fayl sifatida beriladi. A-01 dagi «lokal kompyuterda» talabiga shunday talqin mosmi?
