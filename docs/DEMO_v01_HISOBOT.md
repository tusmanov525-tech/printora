# PRINTORA — Presentation Demo v0.1: hisobot (10.11.2026)

Vazifa: kitob savdosi modulini taqdimotga tayyorlash — **PRINTORA ADMIN** (kompyuter) va **mijozning mobil do‘koni**. Ikkalasi bitta bazada, bitta demo ma’lumotlar bilan ishlaydi.

## Ishga tushirish — bitta buyruq

```bash
cd D:\TOLIBJON\Printora\printora
npm run demo
```

Buyruq: (1) faqat lokal bazaga ruxsat beradi, production’da ishlamaydi; (2) demo ma’lumotlar yo‘q bo‘lsa qo‘shadi (`npm run db:demo`, faqat qo‘shadi); (3) serverni lokal sinov rejimida ishga tushiradi (SMS yo‘q — kod kirish sahifasida ko‘rinadi; real to‘lov yo‘q). To‘xtatish: `Ctrl+C`.

## Manzillar va kirish

| Sahifa | URL |
|---|---|
| ADMIN dashboard | http://localhost:3000/internal |
| ADMIN buyurtmalar | http://localhost:3000/internal/orders |
| ADMIN kitoblar | http://localhost:3000/internal/books |
| ADMIN mijozlar / hisobotlar | /internal/customers · /internal/reports |
| CUSTOMER do‘kon (bosh sahifa) | http://localhost:3000/workspace |
| CUSTOMER katalog / savat / buyurtmalar | /workspace/catalog · /workspace/cart · /workspace/orders |

| Kim | Telefon | Kod |
|---|---|---|
| PRINTORA Admin (TEST) | 90 000 00 02 | kirish sahifasida ko‘rinadi |
| Mijoz: Ilm Nuri o‘quv markazi (DEMO) | 90 000 00 31 | — |
| Boshqa demo mijozlar | 90 000 00 32 … 36 | — |

Mobil ko‘rinish: brauzerda F12 → «Toggle device toolbar» (Ctrl+Shift+M) → iPhone 12/13 (390×844) yoki 375×812. Kompyuter va telefon bir Wi-Fi’da bo‘lsa, telefonda `http://<kompyuter IP>:3000` ham ochiladi (server ishga tushganda «Network» qatorida ko‘rinadi).

> Bitta brauzerda bir vaqtda faqat bitta foydalanuvchi bo‘ladi. Admin va mijozni yonma-yon ko‘rsatish uchun: oddiy oyna + Incognito oyna (yoki ikki xil brauzer).

## Nima qilindi

**Admin (desktop):** chap sidebar + yuqori header; Dashboard (jami/bugungi/yangi/tasdiqlangan/tayyor/yetkazilgan buyurtmalar, jami sotuv, to‘langan, qarz, 14 kunlik savdo grafigi, holatlar diagrammasi, oxirgi buyurtmalar, eng ko‘p sotilgan kitoblar); Buyurtmalar (qidiruv, holat filtri, telefon, sana, kitoblar soni, summa, to‘lov holati, holat); buyurtma sahifasi (mijoz ma’lumotlari, yetkazish manzili va izoh, kitoblar, holat tarixi, holatni o‘zgartirish, to‘lovlar); Kitoblar (muqova, fan, sinf, narx, mavjudligi, faolligi, qidiruv va fan filtri, qo‘shish/tahrirlash); Mijozlar (telefon, buyurtmalar soni, jami xarid, oxirgi buyurtma) va mijoz profili; Hisobotlar (kunlik, oylik, eng ko‘p sotilgan, buyurtmalar soni, holatlar).

**Mijoz (mobil):** bosh sahifa (logo, qidiruv, fanlar, tavsiya etilgan, yangi kitoblar, pastki navigatsiya); katalog (qidiruv, fan filtri, 2 ustunli kartalar); kitob sahifasi (katta muqova, tavsif, fan va sinf, narx, mavjudligi, miqdor, savatga qo‘shish); savat (miqdor, o‘chirish, jami); rasmiylashtirish (ism, telefon, manzil, izoh, umumiy hisob → tasdiqlash); muvaffaqiyat sahifasi (buyurtma raqami, tarkibi, holati); «Buyurtmalarim» (raqam, sana, holat, qarz).

**Barcha ko‘rsatkichlar bazadan hisoblanadi.** Sotuv = «Tasdiqlandi» va undan keyingi holatdagi buyurtmalar (qarz qoidasi bilan bir xil).

## Tekshiruv

- `npm run verify` — **ALL PASSED, 211/211 test** (16 fayl; avvalgi 201 + yangi 10), typecheck, build. Dalil: `docs/LOCAL_VERIFY_2026-11-10_demo.txt`.
- Brauzerda: admin sahifalari 1440 px; mijoz sahifalari 390×844 va 375×812 — gorizontal siljish yo‘q, konsolda xato yo‘q.
- Mijoz telefonda buyurtma berdi → **ILM-000004** (Fizika 8-sinf × 3, 108 000 so‘m) → admin panelda mijoz ma’lumotlari va yetkazish manzili bilan ko‘rindi. Holati «Yangi» qoldirildi — taqdimotda jonli tasdiqlash uchun.
- Ma’lumotlar ajratilgan: barcha demo tashkilot, foydalanuvchi va kitoblar `is_test = true`; dashboard sinov rejimida faqat sinov ma’lumotlarini, oddiy rejimda faqat haqiqiy ma’lumotlarni hisoblaydi (testi bor).

## Demo ma’lumotlar (lokal baza, `scripts/demo-seed.mjs`)

15 ta kitob (8 ta fan), 6 ta demo mijoz (o‘quv markazi, maktab, repetitor), 16 ta demo buyurtma (+ ILM-000004) — barcha holatlar, to‘liq / qisman / to‘lanmagan to‘lovlar, bekor qilingan to‘lov. Skript faqat qo‘shadi; mavjud yozuvlar (jumladan ABCD-000001) o‘zgarmadi.

## O‘zgargan va yangi fayllar

- Yangi: `src/components/AdminShell.tsx`, `StoreTabs.tsx`, `BookCard.tsx`, `Charts.tsx`, `Icon.tsx`; `src/lib/services/stats.ts`; `src/app/internal/reports/page.tsx`, `src/app/internal/customers/[id]/page.tsx`, `src/app/workspace/catalog/[id]/page.tsx` + `BuyBox.tsx`; `scripts/demo.mjs`; `tests/demo_v01.test.ts`.
- O‘zgargan: `src/app/internal/layout.tsx`, `page.tsx` (dashboard), `orders/page.tsx`, `books/page.tsx`, `customers/page.tsx`; `src/app/workspace/layout.tsx`, `page.tsx`, `catalog/page.tsx`, `cart/page.tsx`, `cart/CartView.tsx`, `orders/page.tsx`; `src/components/OrdersTable.tsx`, `OrderDetail.tsx`, `Cover.tsx`, `NavLink.tsx`; `src/lib/services/orders.ts`, `books.ts`, `customers.ts`; `src/lib/auth/session.ts` (kirgandan keyin: admin → dashboard, mijoz → do‘kon); `src/i18n/messages/uz-Latn.ts`; `src/app/globals.css`; `scripts/demo-seed.mjs` (2-qism); `package.json` (`npm run demo`).
- Yangi API yo‘q. Mavjud `POST /api/v1/workspace/orders` ixtiyoriy `delivery` (ism, telefon, manzil) maydonini qabul qiladi.
- **Migratsiya yo‘q.** Mavjud migratsiyalar, RLS, D-66 raqamlash, D-55 cheklovi, sinov/haqiqiy ajratish o‘zgarmadi. Yangi kirish yoki autentifikatsiyani chetlab o‘tish mexanizmi yo‘q — oddiy SMS-kod kirishi, kod faqat lokal sinov rejimida ekranda.

## Cheklovlar (ataylab, migratsiyasiz)

1. **Yetkazish manzili, qabul qiluvchi va telefon** alohida ustunlarda emas — server ularni buyurtma izohiga belgilangan shaklda yozadi. To‘g‘ri yechim — yangi migratsiya (buyurtmaga yetkazish maydonlari); reja PO tasdig‘idan keyin.
2. **Kitob muqovasi** — rasm emas, rangli tipografik muqova (fayl saqlash hali yo‘q).
3. **Bosma format va ombor qoldig‘i** — tizimda yo‘q; «Mavjudligi: buyurtma asosida chop etiladi» deb ko‘rsatiladi.
4. **Chegirmalar** — tizimda yo‘q, shuning uchun «Chegirmadagi kitoblar» bo‘limi qo‘yilmadi (ishlamaydigan tugma yo‘q).
5. **«Yetkazildi»** — faqat lokal sinov rejimida dalilsiz (K-23); D-55 (QR + imzo) production’dan oldin majburiy.
6. **Onlayn to‘lov** yo‘q — to‘lovni PRINTORA xodimi qo‘lda kiritadi.
7. **Buyurtmalar qidiruvi** — oxirgi 200 ta buyurtma ichida.
