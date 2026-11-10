# PRINTORA — demo ssenariysi (11.11.2026)

> **Yangilandi 10.11.2026 (Presentation Demo v0.1):** ishga tushirish endi `npm run demo`; admin panel (dashboard, hisobotlar, mijoz profili) va mijozning mobil do‘koni qo‘shildi. Manzillar, kirish va cheklovlar — `docs/DEMO_v01_HISOBOT.md`. Quyidagi matn avvalgi holatda saqlangan.

**Nima ko'rsatiladi:** «Kitob buyurtmalari v0.1» — lokal demo (PO kompyuterida). Taxminiy davomiyligi: **10–12 daqiqa**.
**Muhim:** bu **lokal sinov versiyasi** — barcha ma'lumotlar SINOV (DEMO) ma'lumotlari; haqiqiy mijozlar, real pul va SMS yo'q (D-65). Buni demo boshida aytib qo'yish tavsiya etiladi.

---

## 0. Tayyorgarlik (demo boshlanishidan 10 daqiqa oldin)

1. PostgreSQL ishlab turganini tekshiring (Windows xizmati `postgresql-x64-16` — odatda avtomatik ishga tushadi).
2. Dasturni ishga tushiring — terminalda:
   ```bash
   cd D:\TOLIBJON\Printora\printora
   npm run dev
   ```
   «Ready» chiqqach brauzerda oching: **http://localhost:3000**
3. Sahifa tepasida sariq yozuv chiqadi: «LOKAL SINOV REJIMI YOQILGAN» — bu to'g'ri (sinov rejimi).
4. Ikkita brauzer oynasi tayyorlab qo'ying (yoki oddiy + «Incognito» oyna): biri **PRINTORA xodimi**, biri **mijoz** uchun — ikkalasini yonma-yon ko'rsatish ta'sirli.

> Demo ma'lumotlari allaqachon kiritilgan (`npm run db:demo`, 10.11.2026). Qayta ishga tushirish shart emas — u ikkinchi marta hech narsa qilmaydi.

## 1. Kirish ma'lumotlari

Kirish — telefon raqami + SMS kod. Lokal rejimda SMS yuborilmaydi: **kod kirish sahifasining o'zida ko'rsatiladi** («Sinov rejimi: SMS yuborilmaydi. Kod: …»).

| Kim | Telefon (raqam maydoniga) | Nima ko'radi |
|---|---|---|
| PRINTORA administratori | **90 000 00 02** | Buyurtmalar, Qarzlar, Kitoblar, Mijozlar |
| Mijoz: Ilm Nuri o'quv markazi (DEMO) | **90 000 00 31** | Katalog, Buyurtmalarim, Hisob-kitob |
| Mijoz: Bilim Plus maktabi (DEMO) | **90 000 00 32** | — |
| Mijoz: Lingua til markazi (DEMO) | **90 000 00 33** | — |

## 2. Demo ma'lumotlari (nima bor)

| Buyurtma | Mijoz | Holat | Summa | To'langan | Qarz |
|---|---|---|---|---|---|
| ILM-000001 | Ilm Nuri | Yetkazildi | 2 540 000 | 2 540 000 | 0 (to'liq to'langan) |
| ILM-000002 | Ilm Nuri | Tayyor | 1 375 000 | 687 500 (avans 50%) | 687 500 |
| ILM-000003 | Ilm Nuri | Yangi | 600 000 | — | qarzga kirmaydi |
| BLP-000001 | Bilim Plus | Bosmada | 3 240 000 | 0 | 3 240 000 |
| BLP-000002 | Bilim Plus | Bekor qilindi (sabab bilan) | 420 000 | — | qarzga kirmaydi |
| BLP-000003 | Bilim Plus | Tasdiqlandi | 980 000 | 49 000 (+1 bekor qilingan xato to'lov) | 931 000 |
| LNG-000001 | Lingua | Tasdiqlandi | 1 344 000 | 0 | 1 344 000 |
| LNG-000002 | Lingua | Yangi | 350 000 | — | qarzga kirmaydi |

Shuningdek oldingi sinov yozuvlari bor: `TAA-…` (Test markaz A) va siz o'zingiz kiritgan `ABCD-000001`.

---

## 3. Ssenariy (10–12 daqiqa)

### 3.1. Kirish va brend (1 daqiqa) — PRINTORA administratori
1. http://localhost:3000 → telefon **90 000 00 02** → «Kod olish» → ekrandagi kodni kiriting → «Kirish».
2. **Aytish:** «Kirish faqat telefon raqami va bir martalik kod bilan. Akkauntni PRINTORA ochadi — begona odam o'zi ro'yxatdan o'ta olmaydi.»
3. Yangi logo va ranglarni ko'rsating.

### 3.2. Buyurtmalar va holatlar (3 daqiqa)
1. «Buyurtmalar» — barcha mijozlar buyurtmalari, raqamlari **ILM-000001, BLP-000003** ko'rinishida.
   **Aytish:** «Har bir mijozning raqamlari alohida — mijoz boshqalar nechta buyurtma berganini bilmaydi.»
2. Holat filtrlarini bosing: «Bosmada», «Tayyor» …
3. **LNG-000001** (Tasdiqlandi) ni oching → **«Bosmaga berish»** bosing → holat o'zgaradi, «Holat tarixi»da kim va qachon o'zgartirgani paydo bo'ladi.
   **Aytish:** «Holatni faqat PRINTORA xodimi o'zgartiradi, faqat tartib bilan — sakrab yoki orqaga o'tib bo'lmaydi. Har bir o'zgarish tarixda qoladi.»

### 3.3. To'lov va qarz (4 daqiqa) — eng muhim qism
1. **ILM-000002** (Tayyor, 50% to'langan) ni oching → «To'lovlar» paneli: summa 1 375 000, to'langan 687 500, qoldiq 687 500.
2. **«To'lov kiritish»**: summa **687 500**, usul «Bank o'tkazmasi» → «To'lovni saqlash» → qoldiq **0**, «To'liq to'langan» belgisi.
   - (Ixtiyoriy) qoldiqdan ko'p summa yozib ko'ring → tizim rad etadi: «Summa buyurtma qoldig'idan ko'p».
3. **BLP-000003** ni oching → bitta **bekor qilingan** to'lov ko'rinadi (sababi bilan).
   **Aytish:** «Xato kiritilgan to'lov o'chirilmaydi — sabab bilan bekor qilinadi va tarixda qoladi. Pul bo'yicha hech narsa iz qoldirmasdan yo'qolmaydi.»
4. Menyuda **«Qarzlar»** → har bir mijozning hisoblangan / to'langan / qarz summasi va **jami qarz**.
   Demo boshida jami qarz **6 247 500 so'm**; 2-banddagi to'lovdan keyin — **5 560 000 so'm** (Ilm Nuri qarzi 0 bo'ladi va «Faqat qarzdorlar» ro'yxatidan chiqadi).
   **Aytish:** «Qarzga faqat tasdiqlangan buyurtmalar kiradi — yangi yoki bekor qilinganlar kirmaydi.»

### 3.4. Mijoz ko'rinishi (2–3 daqiqa) — ikkinchi oyna
1. Ikkinchi oynada **90 000 00 31** (Ilm Nuri) bilan kiring.
2. «Katalog» → kitob tanlab «Savatga» → «Savat» → «Buyurtma berish» → yangi raqam **ILM-000004**.
3. «Hisob-kitob» → o'z qarzi (hozirgina to'langan ILM-000002 — endi qarz yo'q).
4. ILM-000002 ni oching → to'lovlar ko'rinadi, lekin **ichki izohlar va xodim ismlari ko'rinmaydi**.
   **Aytish:** «Har bir mijoz faqat o'z ma'lumotini ko'radi — boshqa markazlar buyurtmalari va qarzlari unga ko'rinmaydi. Bu ma'lumotlar bazasining o'zida himoyalangan.»
5. Birinchi oynaga (PRINTORA) qayting → «Buyurtmalar» → yangi **ILM-000004** «Yangi» holatda darhol ko'rinadi.

### 3.5. Yakun (1 daqiqa) — asosiy xabarlar
- «Birinchi modul — Kitob buyurtmalari — lokal versiyada ishlaydi: kirish, katalog, buyurtma, holatlar, raqamlash, to'lov va qarz.»
- «Sifat: **201 ta avtomatik test**, har bir bosqich mustaqil texnik tekshiruvdan o'tgan; xavfsizlik — har bir mijoz ma'lumoti bazaning o'zida ajratilgan.»
- «Keyingi qadamlar: hosting va haqiqiy SMS, topshirishda QR va elektron imzo, Telegram xabarlari; keyin — LMS va raqamli kontent.»

---

## 4. Nimani va'da qilmaslik kerak
- **Hali ishga tushirilmagan:** server/hosting, haqiqiy SMS, real to'lov (Click/Payme/Uzum), haqiqiy mijozlar.
- **Yetkazib berish:** QR va mijoz imzosi (D-55) hali yo'q — «Yetkazildi» faqat sinov rejimida.
- **Xabarlar:** Telegram (D-60) hali yo'q.
- Butun platforma (LMS, raqamli kontent, ichki biznes) — keyingi bosqichlar.

## 5. Agar nimadir ishlamasa
| Holat | Nima qilish kerak |
|---|---|
| Sahifa ochilmaydi | Terminalda `npm run dev` ishlab turganini tekshiring; to'xtagan bo'lsa qayta ishga tushiring |
| «Kod noto'g'ri» | «Raqamni o'zgartirish» → qayta «Kod olish» — yangi kod ekranda chiqadi (5 daqiqa amal qiladi) |
| «Juda ko'p urinish» | Boshqa demo raqam bilan kiring (masalan 90 000 00 32) yoki 10 daqiqa kuting |
| Ma'lumotlar bazasi xatosi | Windows xizmatlarida `postgresql-x64-16` ishlayotganini tekshiring |
| Uslub (dizayn) buzilgan ko'rinadi | Sahifani yangilang (F5); yordam bermasa `npm run dev` ni qayta ishga tushiring |

> Demo paytida kiritilgan buyurtma va to'lovlar ham SINOV ma'lumotlari — bazada qoladi, zarari yo'q. Ssenariyni ikkinchi marta ko'rsatsangiz, raqamlar o'zgargan bo'ladi (masalan ILM-000002 to'liq to'langan, keyingi buyurtma ILM-000005).

## 6. Tekshirildi (10.11.2026)
Ssenariyning barcha ko'rsatiladigan sahifalari lokal serverda avtomatik o'qib tekshirildi (ma'lumot o'zgartirilmadi): raqamlar, sinov banneri, «Bosmaga berish» tugmasi, ILM-000002 to'lov paneli (687 500 / 687 500), BLP-000003 bekor qilingan to'lov, «Qarzlar» (687 500 / 4 171 000 / 1 344 000; jami 6 247 500), mijoz faqat o'z buyurtmalarini ko'radi, ichki izoh va xodim ismi mijozga ko'rinmaydi, «Hisob-kitob» 687 500, boshqa markaz buyurtmasi — 404. Natija: **12/12 OK**. O'zgartiruvchi qadamlar (holat, to'lov, yangi buyurtma) demo uchun saqlab qo'yildi — ular avtomatik testlarda (201/201) tekshirilgan.
