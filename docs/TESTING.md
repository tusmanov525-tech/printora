# Testlar

```bash
npm test         # 201 ta test
npm run verify   # mustaqil tekshiruv: test bazasi noldan + test + typecheck + build → docs/LOCAL_VERIFY_<sana>.txt, printora_test bazasida
npm run typecheck
```

| Fayl | Nimani tekshiradi |
|---|---|
| tests/security.test.ts | SEC-01 rol huquqlari; SEC-02/03 RLS va FORCE RLS; SEC-05 kontekstsiz 0 qator va tranzaksiyadan keyin kontekst qolmasligi; SEC-07 markazlar orasida o'qish/yozish/o'zgartirish/o'chirish bloklangan; katalog va mijozlarni faqat PRINTORA o'zgartiradi; audit faqat qo'shiladi |
| tests/auth.test.ts | OTP: kirish, xeshlangan saqlash, ro'yxatda yo'q raqam, bir martalik kod, 5 xato urinish, muddat, 10 daqiqada 3 so'rov; sessiya va rollar |
| tests/review_fixes.test.ts | Tekshiruv №1 topilmalari: K-01 auth kontekstida bitta foydalanuvchi; K-02 ichki rol bazada tekshiriladi; K-03 OTP loglanmaydi; K-04 manba va sutkalik limit; K-05 parallel so'rovlar; K-06 CSRF |
| tests/db_roles.test.ts | K-08: rol atributlari, SET ROLE, egalik, DDL/RLS/TRUNCATE taqiqlari, GRANT ta'sirsizligi, SECURITY DEFINER, ilova roli |
| tests/orders.test.ts | Buyurtma: narx bazadan va snapshot (D-37), summa, validatsiya, tenant izolyatsiyasi, PRINTORA nomidan, yaxlitlik (summa triggeri, composite FK) |
| tests/review3_fixes.test.ts | Tekshiruv №3: K-09 mijoz faqat o'qiydi va yaratadi; K-10 qatorlar o'zgarmas; K-11 bo'sh buyurtma va noto'g'ri summa rad; K-12 narx chegarasi; K-13 narx o'zgarishi va buyurtma qulfi |
| tests/review4_fixes.test.ts | Tekshiruv №4: K-14 muallif va kanal bazada tekshiriladi; K-15 xodim faqat status va updated_at ni o'zgartiradi |
| tests/order_status.test.ts | 3-qadam: holatlar ketma-ketligi, sakrash/orqaga/yakuniy holatdan o'tish rad, bosmadan keyin bekor qilish yo'q, sabab majburiy, faqat PRINTORA xodimi, parallel bosish (bittasi yutadi), tarixni qo'lda yozish/o'zgartirish/o'chirish rad, tarix tenant izolyatsiyasi, mijozga xodim ismi ko'rinmaydi, holat filtri |
| tests/review5_fixes.test.ts | ChatGPT 3-qadam tekshiruvi: K-23 «Yetkazildi» faqat `ALLOW_UNVERIFIED_DELIVERY=1` va production emas (servis, API 422); K-24 `orders.manage` faqat PLATFORM_OWNER va PRINTORA_ADMIN — mijoz OWNER/ADMIN 403, sessiyasiz 401, begona Origin 403, bazada boshqa ichki rol yo'q |
| tests/order_numbers.test.ts | D-66 / Q-50: `TMA-000001` formati; prefiks validatsiyasi va majburiyligi; band prefiks (servis va API 409); bazada format/noyoblik; prefiks o'zgarmaydi; tashkilot bo'yicha alohida ketma-ketlik; parallel buyurtmalar; raqamni tanlab/o'zgartirib bo'lmaydi; rad etilgan buyurtma raqam yemaydi; K-26: muvaffaqiyatli yozilib keyin ROLLBACK qilingan buyurtma raqami hisoblagichga qaytadi (takror va bo'shliq yo'q); hisoblagich ilovaga yopiq; global raqam qaytarilmaydi |
| tests/test_mode.test.ts | Lokal sinov rejimi (`PRINTORA_LOCAL_TEST_MODE`): faqat `1` va production emas; production'da server ishga tushmaydi; sinov/oddiy/production rejimida `is_test`; API orqali `is_test` ni soxtalashtirib bo'lmaydi; sinov va haqiqiy ma'lumot aralashmaydi (servis va baza: `is_test` o'zgarmaydi, a'zolik, buyurtma qatori, buyurtma muallifi) |
| tests/payments.test.ts | 4-qadam (D-41): qarz «Tasdiqlandi» dan; to'lov bitta buyurtmaga; qoldiqdan ortiq — rad (servis, DB, parallel); validatsiya; sabab bilan bekor qilish, tahrirlash/o'chirish yo'q; to'lovli buyurtmani bekor qilib bo'lmaydi; mijoz kabineti; sinov/haqiqiy ajratish; API va ruxsatlar; audit |
| tests/review6_fixes.test.ts | ChatGPT 4-qadam tekshiruvi: faqat haqiqiy kalendar sanasi; bekor qilish sababi API va DB da kamida 3 belgi; to'lov izohi va bekor qilish sababi mijozga uzatilmaydi (PO 09.11.2026) |
| tests/verify_guard.test.ts | K-18/K-20: verify faqat belgilangan test bazasini, barcha jadvallarida faqat test ma'lumotlari bo'lsa o'chiradi; noma'lum jadval va belgisiz baza — rad |
| tests/books.test.ts | Pul va telefon formatlari; katalog filtri; narx tarixi va buyurtma snapshoti (D-37); mijoz ro'yxatdan o'tkazish (D-64) |

**Eslatma:** `npm run verify` ichida `next build` bor — u `.next` papkasini qayta yozadi. `npm run dev` ishlab turgan bo'lsa, verify'dan keyin dev serverni qayta ishga tushiring.

**K-21:** PostgreSQL xatolari xabar matni bo'yicha emas, SQLSTATE va `routine`/cheklov nomi bo'yicha tekshiriladi (`tests/helpers.ts`: `expectPgError`, `PG`). Shuning uchun testlar server tilidan (`lc_messages`) qat'i nazar o'tadi — rus tilidagi server bilan tekshirilgan.

Qo'lda tekshiruv (Playwright bilan bajarilgan): admin kirishi → kitob qo'shish → validatsiya xatolari → narx o'zgartirish → mijoz ro'yxatdan o'tkazish → yangi mijoz mobil telefondan kirishi → katalog va filtr → noto'g'ri kod → chiqish; admin `/workspace` ga, mijoz `/internal` ga kira olmaydi.
