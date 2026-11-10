# Qadam hisoboti №4 — D-66: tashkilot bo'yicha buyurtma raqamlari (Q-50 prefiks)

**Sana:** 2026-11-09 · **Muallif:** Claude Code, Product Owner kompyuterida (D-67)

> **Yakuniy holat (oxirgi `npm run verify`, 2026-11-09T06:05Z; K-25):** migratsiyalar **001–008**; testlar **174/174** (13 fayl); typecheck — OK; build — OK; **RESULT: ALL PASSED**. Dalil: `docs/LOCAL_VERIFY_2026-11-09_review9.txt`. Qamrov: D-66 (§1–§3), lokal sinov rejimi va sinov/haqiqiy ajratish (§4a), ChatGPT tekshiruvi K-25/K-26 tuzatishlari (`docs/REVIEW_LOG_05.md`). Hujjatdagi boshqa raqamlar — sanasi ko'rsatilgan oraliq natijalar (§3.1).
**Asos (so'zma-so'z — `docs/IMPLEMENTATION_STATUS.md`):** D-66 (ACCEPTED—DETAILS OPEN); Q-50 PO qarori (2026-11-09): prefiksni ro'yxatdan o'tkazishda PRINTORA xodimi beradi, 2–4 katta lotin harfi, har tashkilotda boshqacha, keyin o'zgarmaydi; PO qarori 2026-11-09, 4-band: sinov buyurtmalarini qayta raqamlash mumkin, prefiks majburiy; PO javobi «Qabul, D-66 boshla» (3-qadam qabul qilindi, D-66 boshlandi). D-65/D-67 — faqat lokal, PO kompyuterida.
**Kod farqi:** `docs/REVIEW_08.diff` (review6 → D-66 + lokal sinov rejimi; ChatGPT tekshirgan paket bilan bir xil holat); K-26 testi undan keyin qo'shildi (`docs/REVIEW_LOG_05.md`). Tarixiy: `docs/REVIEW_07.diff` (review6 → faqat D-66).

## 1. Nima qilindi

### 1.1. Migratsiya `007_order_numbers.sql`
- `organizations.order_prefix`: majburiy (`NOT NULL`), format `^[A-Z]{2,4}$` (CHECK), noyob (UNIQUE), **o'zgarmaydi** — `organizations_prefix_immutable` triggeri har qanday o'zgartirishni rad etadi (egasi rol uchun ham).
- Mavjud qatorlar: v0.1 da faqat sinov ma'lumotlari (D-65). Sinov tashkilotlariga yaratilish tartibida `TAA`, `TAB`, … berildi. Sinov bo'lmagan tashkilot topilsa migratsiya to'xtaydi (uning prefiksini xodim berishi kerak).
- `orders.org_number`: tashkilot ichidagi tartib raqami; `(org_id, org_number)` noyob. Mavjud sinov buyurtmalari har tashkilot bo'yicha yaratilish tartibida 1, 2, 3… qilib qayta raqamlandi (PO 4-band).
- `order_number_counters`: tashkilot hisoblagichi; RLS + FORCE RLS, runtime rolda **hech qanday huquq yo'q**. Raqamni `assign_order_number()` (SECURITY DEFINER, `search_path` qotirilgan) BEFORE INSERT triggeri beradi: `ON CONFLICT … DO UPDATE` tashkilot qatorini qulflaydi — parallel buyurtmalar ketma-ket, takrorlanmas raqam oladi; buyurtma rad etilsa yoki bekor qilinsa (rollback) raqam ham qaytariladi; chaqiruvchi yuborgan raqam e'tiborga olinmaydi.
- Eski global `orders.number` ichki ustun sifatida qoldi, lekin endi ko'rsatilmaydi va qaytarilmaydi (u barcha mijozlar buyurtmalari sonini oshkor qilardi). K-15 bo'yicha ikkala ustunni ham ilova o'zgartira olmaydi.

### 1.2. Kod va ekranlar
- `src/lib/orderNumber.ts`: `orderCode(prefix, n)` → `TMA-000001` (6 xona, uzun raqam qisqartirilmaydi); `ORDER_PREFIX_RE`.
- Mijoz ro'yxatdan o'tkazish: «Buyurtma raqami prefiksi» maydoni (katta harfga avtomatik o'tkaziladi, 4 belgigacha, izoh: keyin o'zgarmaydi); band prefiks → `PrefixTakenError`, API 409 `prefix_taken` (maydon bo'yicha xato); audit `order_prefix` bilan. Mijozlar ro'yxatida «Prefiks» ustuni.
- Buyurtmalar: `placeOrder()` → `{ id, code, orgNumber, totalTiyin }`; ro'yxat, tafsilot, sarlavha (`Buyurtma TMA-000001`), audit (`code`) — hammasi yangi raqam bilan. Global `number` hech qayerda qaytarilmaydi.
- Seed: sinov tashkilotlari `TMA`, `TMB` (yangi o'rnatishda). Verify himoyasi: `order_number_counters` jadvali qo'shildi.

## 2. PROPOSED DEFAULT / texnik tanlovlar (PO tasdig'i kerak bo'lsa)
| Masala | v0.1 dagi qiymat |
|---|---|
| Raqam uzunligi | 6 xona, nol bilan to'ldiriladi (PO namunasi A-000001 bo'yicha); 999 999 dan keyin qisqartirilmaydi |
| Kiritish | Kichik harf yozilsa katta harfga o'tkaziladi; bo'sh joylar kesiladi |
| Mavjud sinov tashkilotlari prefiksi | `TAA`, `TAB`, … (avtomatik, faqat `is_test` qatorlar) — yangi seed `TMA`, `TMB` |
| Global `orders.number` | Ichki ustun sifatida qoldi, ko'rsatilmaydi |

## 3. Testlar
**Yakuniy: 174/174 (13 fayl), migratsiyalar 001–008, typecheck va build — OK** (`docs/LOCAL_VERIFY_2026-11-09_review9.txt`). Tarkibi: 3-qadam yakunidagi 144 + `order_numbers.test.ts` (13, shu jumladan K-26) + `test_mode.test.ts` (16) + verify himoyasi (1).

### 3.1. Oraliq natijalar (tarixiy, sana bilan)
| Sana (UTC) | Holat | Migratsiyalar | Testlar | Dalil |
|---|---|---|---|---|
| 2026-11-09 04:44 | D-66 (§1–§3) | 001–007 | 157/157 | `LOCAL_VERIFY_2026-11-09_d66.txt` |
| 2026-11-09 05:19 | + lokal sinov rejimi (§4a) | 001–008 | 173/173 | `LOCAL_VERIFY_2026-11-09_testmode.txt` — ChatGPT tekshirgan paket |
| 2026-11-09 06:05 | + K-26 testi (yakuniy) | 001–008 | 174/174 | `LOCAL_VERIFY_2026-11-09_review9.txt` |

### 3.2. D-66 testlari
- D-66 bosqichidagi o'zgarishlar (2026-11-09 04:44 holati): oldingi 144 + `tests/order_numbers.test.ts` (12) + verify himoyasi (1). Moslashtirilgan: `books.test.ts` (prefiks bilan ro'yxatdan o'tkazish), `review4_fixes.test.ts` (`OB-000002`), `verify_guard.test.ts`, `helpers.ts` (fikstura prefikslari `OA`, `OB`). Typecheck — muvaffaqiyatli.
- `order_numbers.test.ts`: kod formati; validatsiya (2–4 harf, raqam/kirill/belgi/bo'sh rad, majburiy); ro'yxatdan o'tkazish va band prefiks (servis va API 409, yarim yaratilgan yozuv qolmaydi); bazada majburiy/format/noyoblik; prefiksni xodim ham, egasi rol ham o'zgartira olmaydi; tashkilotlar alohida sanaydi (OA-000001 va OB-000002 bir vaqtda); PRINTORA mijoz nomidan buyurtmasi mijoz ketma-ketligida; 10 ta parallel buyurtma → 1…10; chaqiruvchi raqam tanlay olmaydi, o'zgartira olmaydi; rad etilgan buyurtma raqam yemaydi; **K-26:** muvaffaqiyatli yozilgan (sarlavha + qator) buyurtma tranzaksiyasi ataylab ROLLBACK qilinsa, hisoblagich avvalgi qiymatiga qaytadi (hisoblagichi bor tashkilot ham, birinchi buyurtmasi bekor qilingan tashkilot ham), keyingi buyurtma o'sha raqamni oladi — takror ham, bo'shliq ham yo'q; hisoblagich jadvali ilovaga yopiq; global raqam qaytarilmaydi.
- **Teskari tekshiruvlar** (test bazasida): raqam triggeri o'chirildi → 12 test yiqildi; prefiks o'zgarmaslik triggeri o'chirildi → 1; hisoblagichga runtime rolga SELECT berildi → 1; prefiks noyobligi olib tashlandi → 1; qaytarilganda 12/12. K-26: raqam triggeri o'chirildi → K-26 testi yiqildi; hisoblagich +2 qadam bilan (bo'shliq) qilindi → yiqildi; qaytarilganda 13/13.
- **Brauzerda:** PRINTORA ro'yxatida `TAA-000001`, `TAA-000002`; mijoz formasida «Buyurtma raqami prefiksi» maydoni; sinov rejimi banneri (§4a). Muvaffaqiyatli ro'yxatdan o'tkazish brauzerda sinalmadi (2026-11-09 04:44 da forma `is_test` ni belgilamas edi — §4a da hal qilindi); avtomatik testlar bilan tasdiqlangan.

## 4. Ochiq savollar / eslatmalar
1. ~~Forma orqali ro'yxatdan o'tkazilgan tashkilot `is_test = false` bo'ladi~~ — **hal qilindi**, §4a.
2. K-23 cheklovi (production): «Yetkazildi» taqiqi server darajasida.
3. D-55, D-60 — PO qarorlari bo'yicha keyingi qadamlarda.

## 4a. Qo'shimcha: lokal sinov rejimi va sinov/haqiqiy ajratish (PO qarori 2026-11-09)
§4.1 dagi masala PO qarori bilan hal qilindi (so'zma-so'z — `IMPLEMENTATION_STATUS.md`).
- **Server:** `src/lib/testMode.ts` — `PRINTORA_LOCAL_TEST_MODE` faqat aynan `1` va `NODE_ENV !== production` bo'lsa yoqiladi. `src/instrumentation.ts` — production'da sozlama (`""`/`"0"` dan boshqa har qanday qiymat) bo'lsa server **ishga tushmaydi**; shunda ham `localTestMode()` production'da `false`. Formada «Sinov» checkbox yo'q.
- **is_test faqat server belgilaydi:** sinov rejimida forma orqali yaratilgan tashkilot, uning yangi mas'uli va kitob `is_test = true`; oddiy rejim va production'da `false`. `customerInput` da bunday maydon yo'q, so'rovdagi `is_test`/`isTest` e'tiborga olinmaydi. Boshqa turdagi akkaunt telefoni bilan ro'yxatdan o'tkazish — 409 `test_data_mix`.
- **Migratsiya `008_test_data_separation.sql`** (PO tasdiqlagan): avval mavjud ma'lumot ajratilganini tekshiradi (aks holda hech narsa qo'llanmaydi); `organizations`/`users`/`books` ning `is_test` i hech kim tomonidan o'zgartirilmaydi; a'zolik (foydalanuvchi ↔ tashkilot), buyurtma qatori (kitob ↔ tashkilot) va buyurtma muallifi (foydalanuvchi ↔ tashkilot) — bir xil `is_test` (SECURITY DEFINER trigger; RLS yashirgan qatorlarni ham ko'radi). Mavjud satrlar o'zgartirilmadi — lokal asosiy bazada 8 jadval md5 izi migratsiyadan oldin va keyin bir xil.
- **Buyurtma servisi:** sinov tashkiloti faqat sinov kitoblarini, haqiqiy faqat haqiqiylarini ko'radi (`book_unavailable`); sinov akkaunti haqiqiy tashkilot uchun buyurtma bera olmaydi (`test_data_mix`).
- **Interfeys:** sinov rejimida har sahifa tepasida sariq «LOKAL SINOV REJIMI YOQILGAN …» banneri; mijozlar formasi ustida rejim haqida aniq xabar (oddiy rejimda — «yangi mijoz HAQIQIY deb saqlanadi»).
- **Testlar:** `tests/test_mode.test.ts` (16) — kalit, production'da ishga tushmaslik (`register()`), sinov/oddiy/production rejimida `is_test`, API orqali soxtalashtirib bo'lmasligi, servis va baza darajasida aralashmaslik. Moslashtirildi: `verify_guard.test.ts` (haqiqiy ma'lumot endi alohida izchil yozuvlar bilan taqlid qilinadi), `books.test.ts`, `order_numbers.test.ts` (rejim aniq belgilanadi — dasturchining `.env` iga bog'liq emas). Teskari tekshiruvlar: a'zolik → 1, buyurtma qatori → 2, muallif → 1, `is_test` o'zgarmasligi → 1, production sharti olib tashlansa → 2 test yiqildi; qaytarilganda 16/16.
- **Cheklov:** oddiy lokal rejimda yaratilgan haqiqiy tashkilot hozircha buyurtma bera olmaydi (katalogdagi barcha kitoblar sinov) — PO tanlovi bo'yicha qat'iy ajratishning kutilgan natijasi.

## 5. O'zgarmagan hujjatlar
`PRINTORA_DOCS_v1.8.zip` (baseline) o'zgartirilmadi. `STEP_REPORT_01…03.md`, `REVIEW_LOG_01…04.md`, `REVIEW_01…08.diff`, avvalgi `LOCAL_VERIFY_*` fayllari — o'zgarmagan.
