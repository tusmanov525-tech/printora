# Implementation status — Kitob buyurtmalari v0.1

Asos: ADR v1.8 (2-qadam ADR v1.6 asosida yozilgan), Product Owner tasdig'i A-01 (2026-11-07). Ruxsat: D-65 (faqat lokal), D-67 (faqat PO kompyuterida).

**Yangilanish (2026-11-09, ADR v1.8):** D-67 — kod faqat PO kompyuterida. Q-51 — variant (a): 1–2-qadamlar kodi PO kompyuteriga (`D:\TOLIBJON\Printora\printora`) ko'chirildi va shu yerda davom ettiriladi. K-16 — YOPILDI: `npm run verify` PO kompyuterida 111/111 (`docs/LOCAL_VERIFY_2026-11-08.txt`). 3-qadam — PO ko'rsatmasigacha to'xtatilgan.

**Hujjatlar to'plami v1.8 — ChatGPT qayta tekshiruvi (2026-11-09):** «Yangi topilma yo'q. H-12 va H-13 yopilgan. So'ralgan tekshiruv doirasida v1.8 hujjatlar to'plamida yuqori yoki o'rta jiddiylikdagi yangi muammo aniqlanmadi.» Tekshirilgan paket: `PRINTORA_DOCS_v1.8.zip`, SHA-256 `96DF12FE00EE553D5F94B1934A4B739C8082A7D0ADB97CE38B75325601AA5AFD` (taqqoslash uchun `PRINTORA_DOCS_v1.7.zip` bilan). Natija paketni o'zgartirmaslik uchun shu yerda qayd etildi. Ochiq: v1.8 baseline PO tasdig'i, Q-50, K-21.

**Baseline tasdig'i — Product Owner, 2026-11-09 (so'zma-so'z):**

> PRINTORA v1.8 hujjatlar to'plamini (PRINTORA_DOCS_v1.8.zip, ChatGPT tekshiruvidan o'tgan holatda) loyiha baseline'i sifatida tasdiqlayman. 2026-11-09, Product Owner.

- Manba: Product Owner xabari, Claude desktop ilovasi (Code) sessiyasi, PO kompyuteri, 2026-11-09 (Asia/Tashkent). Tasdiqlovchi: Product Owner (TOLIB).
- Tasdiqlangan paket: `PRINTORA_DOCS_v1.8.zip`, SHA-256 `96DF12FE00EE553D5F94B1934A4B739C8082A7D0ADB97CE38B75325601AA5AFD` (paket o'zgartirilmagan).
- PO ko'rsatmasi: ADR ga keyingi versiyada (v1.9) kiritiladi. Shu paytgacha bu yozuv yagona qayd.
- Bu tasdiq o'z-o'zidan D-63 hold'ini bekor qilmaydi (Project Instructions v3.5 §15: baseline tasdig'i **va** D-63 ning aniq bekor qilinishi kerak) va 3-qadamni boshlashga ruxsat bermaydi. Q-50 va K-21 ochiq.

Yuqoridagi «Ochiq: v1.8 baseline PO tasdig'i» bandi shu tasdiq bilan yopildi.

**Product Owner qarorlari — 2026-11-09 (so'zma-so'z; ADR ga v1.9 da kiritiladi):**

> Mening qarorlarim (2026-11-09, Product Owner) — zip'ni o'zgartirmasdan IMPLEMENTATION_STATUS.md ga so'zma-so'z yoz, ADR'ga keyingi versiyada (v1.9) kiritiladi:
> 1. ChatGPT qayta tekshiruvi natijasini yozib qo'y.
> 2. PRINTORA v1.8 hujjatlar to'plamini (ChatGPT tekshiruvidan o'tgan holatda) loyiha baseline'i sifatida tasdiqlayman.
> 3. Dastur ranglarini yangi logoga moslashga roziman (brand/ papkasidagi PRINTORA_logo_fayllari.zip, README.md dagi ranglar).
> 4. K-21 ni tuzatishga ruxsat beraman: testlar xato kodini (SQLSTATE) tekshirsin.
> 5. 3-qadamni (buyurtma holatlari) boshlashga ruxsat beraman — K-21 dan keyin.
> Q-50 (buyurtma prefiksi) bo'yicha qarorimni alohida beraman.

- Manba: Product Owner xabari, Claude desktop ilovasi (Code) sessiyasi, PO kompyuteri, 2026-11-09 (Asia/Tashkent). Tasdiqlovchi: Product Owner (TOLIB).
- 1 va 2-bandlar yuqorida qayd etilgan (ChatGPT natijasi; baseline tasdig'i).
- 3–5-bandlar D-65/D-67 doirasidagi («Kitob buyurtmalari v0.1», faqat PO kompyuterida lokal) ishlar uchun ruxsat. 5-band 3-qadam to'xtatilishini K-21 tuzatilgandan keyin bekor qiladi. Server, hosting, haqiqiy ma'lumot va real to'lovlar uchun ruxsat emas (D-65).
- Q-50 — ochiq, PO qarori alohida beriladi. → Quyida qaror berildi (2026-11-09).

**Q-50 bo'yicha Product Owner qarori — 2026-11-09 (so'zma-so'z; ADR ga v1.9 da kiritiladi):**

> Q-50 bo'yicha qarorim (2026-11-09, Product Owner): buyurtma raqami prefiksini mijoz tashkilotni ro'yxatdan o'tkazayotganda PRINTORA xodimi beradi — 2–4 ta katta lotin harfi, har bir tashkilotda boshqasidan farqli. Prefiks berilgandan keyin o'zgartirilmaydi. Buni IMPLEMENTATION_STATUS.md ga so'zma-so'z yoz, ADR v1.9 ga kiritiladi.

- Manba: Product Owner xabari, Claude desktop ilovasi (Code) sessiyasi, PO kompyuteri, 2026-11-09 (Asia/Tashkent). Tasdiqlovchi: Product Owner (TOLIB).
- Ta'siri: Q-50 yopiladi (prefiks: ro'yxatdan o'tkazishda xodim beradi; 2–4 katta lotin harfi; noyob; o'zgarmaydi). D-66 (tashkilot bo'yicha alohida ketma-ket raqam) endi amalga oshirilishi mumkin.
- Hali hal qilinmagan: mavjud test buyurtmalarini qayta raqamlash (Q-50 matnidagi band) va prefikssiz ro'yxatdan o'tgan mavjud tashkilotlarga prefiks berish tartibi. D-66 ni amalga oshirish alohida qadam sifatida PO ko'rsatmasini kutadi.

**Product Owner qarorlari — 2026-11-09, 3-qadam ochiq savollari bo'yicha (so'zma-so'z; ADR ga v1.9 da kiritiladi):**

> Qarorlarim (2026-11-09, Product Owner), IMPLEMENTATION_STATUS.md ga so'zma-so'z yoz, ADR v1.9 ga kiritiladi:
>
> 1. D-55: «Yetkazildi» lokal sinovda dalilsiz qolsin. Haqiqiy ishga chiqishdan oldin D-55 (QR va imzo) amalga oshirilishi shart — hisobotda cheklov sifatida yoz.
> 2. Mijoz buyurtmani o'zi bekor qila olmaydi; bekor qilishni faqat PRINTORA xodimi qiladi.
> 3. Telegram xabarlari (D-60) keyinroq, alohida qadamda qo'shiladi.
> 4. D-66 ni ChatGPT tekshiruvidan keyin boshlashga ruxsat beraman. Mavjud sinov buyurtmalarini qayta raqamlash mumkin. Har bir tashkilotga ro'yxatdan o'tkazishda prefiks berish majburiy.
> 5. `#0679B3` tugma rangini qabul qilaman.

- Manba: Product Owner xabari, Claude desktop ilovasi (Code) sessiyasi, PO kompyuteri, 2026-11-09 (Asia/Tashkent). Tasdiqlovchi: Product Owner (TOLIB).
- Ta'siri: `STEP_REPORT_03.md` §4 dagi 1–4-savollar yopildi; 2-band hozirgi kodga mos (o'zgartirish kerak emas); 5-band — `globals.css` dagi `--primary: #0679b3` endi PO tasdiqlagan qiymat.
- **Cheklov (1-band):** «Yetkazildi» faqat lokal sinovda dalilsiz belgilanadi. Haqiqiy ishga chiqishdan (production) oldin D-55 — QR skaneri va mijozning elektron imzosi — amalga oshirilishi shart.
- D-66 — ChatGPT `STEP_REPORT_03.md` / `REVIEW_05.diff` tekshiruvidan keyin boshlanadi; hozircha boshlanmagan.

**Product Owner qarori — 2026-11-09, ChatGPT 3-qadam tekshiruvi (K-22, K-23, K-24) bo'yicha (so'zma-so'z; ADR ga v1.9 da kiritiladi):**

> K-24: v0.1 da buyurtma holatini o'zgartirish (`orders.manage`) — faqat PLATFORM_OWNER va PRINTORA_ADMIN rollarida. Boshqa rollar uchun rad etilishi testlar bilan tasdiqlansin.

- PO ko'rsatgan tuzatishlar (so'zma-so'z):
  > K-22: STEP_REPORT_03.md §4, 4-bandni shunday yoz: «PO ruxsati (2026-11-09, so'zma-so'z — IMPLEMENTATION_STATUS.md); shart: ChatGPT tekshiruvidan keyin. ChatGPT xulosasi — faqat texnik tavsiya.»
  > K-23: «Yetkazildi» ga o'tish faqat lokal sinov sozlamasi yoqilganda ishlasin (masalan `ALLOW_UNVERIFIED_DELIVERY=1` va `NODE_ENV` production emas). Aks holda server rad etsin. Test va hisobotga qo'sh.
  > K-24: rad etish testlarini qo'sh.
- Manba: Product Owner xabari, Claude desktop ilovasi (Code) sessiyasi, PO kompyuteri, 2026-11-09 (Asia/Tashkent). Tasdiqlovchi: Product Owner (TOLIB).
- Natija: `docs/REVIEW_LOG_04.md`. D-66 hali boshlanmaydi (PO ko'rsatmasi).

**Product Owner qarori — 2026-11-09, ChatGPT yakuniy xulosasidan keyin (so'zma-so'z; ADR ga v1.9 da kiritiladi):**

> Qabul, D-66 boshla

- Kontekst: Claude savoli «3-qadamni qabul qilib, D-66 ni boshlaymanmi?»; PO tanlagan javob — yuqoridagi matn.
- Manba: Product Owner javobi, Claude desktop ilovasi (Code) sessiyasi, PO kompyuteri, 2026-11-09 (Asia/Tashkent). Tasdiqlovchi: Product Owner (TOLIB).
- Ta'siri: **3-qadam «Kitob buyurtmalari v0.1» doirasida lokal ishlab chiqish bosqichi sifatida qabul qilindi** (production, hosting, haqiqiy mijoz va real to'lovlarga ruxsat emas; D-55 siz haqiqiy yetkazib berish yo'q). **D-66 boshlandi** — Q-50 qarori (prefiks: ro'yxatdan o'tkazishda xodim beradi, 2–4 katta lotin harfi, noyob, o'zgarmaydi) va 2026-11-09 dagi 4-band (sinov buyurtmalarini qayta raqamlash mumkin; prefiks majburiy) asosida.

### Tayyor (ishlaydi va test qilingan)
- Kirish: telefon + OTP, sessiya, chiqish; zonalar (/internal, /workspace) himoyasi.
- /internal: kitoblar ro'yxati, qo'shish, tahrirlash, narx tarixi; mijoz tashkilot ro'yxatdan o'tkazish (D-64).
- /workspace: katalog, qidiruv, fan filtri.
- Xavfsizlik: RLS + FORCE RLS, ichki rolni bazada tekshirish, OTP limitlari va qulf, CSRF (tekshiruv №1 tuzatishlari bilan).

- **2-qadam (2026-11-08):** buyurtma berish — markaz savati va buyurtmasi; PRINTORA mijoz nomidan buyurtma; ro'yxat va tafsilot; narx snapshoti (D-37).
- **3-qadam (2026-11-09, PO kompyuterida):** buyurtma holatlari — Yangi → Tasdiqlandi → Bosmada → Tayyor → Yetkazildi, bekor qilish (sabab bilan, bosmagacha); holat tarixi; holat bo'yicha filtr. Batafsil: `docs/STEP_REPORT_03.md`.
- **K-21 (2026-11-09):** testlar SQLSTATE bo'yicha — server tiliga bog'liq emas. **Logo ranglari** (PO 3-band) — qo'llandi.

### Hali bajarilmagan
| Qadam | Holat |
|---|---|
| D-66 / Q-50: tashkilot bo'yicha buyurtma raqami va prefiks | **Bajarildi (2026-11-09):** `007_order_numbers.sql`, prefiks majburiy, kod `TMA-000001`; `npm run verify` ALL PASSED 157/157 (`docs/LOCAL_VERIFY_2026-11-09_d66.txt`). Hisobot: `docs/STEP_REPORT_04.md`. **ChatGPT tekshiruvi va PO qabuli kutilmoqda.** Asosiy bazadagi sinov tashkilotlari TAA/TAB, yangi seed — TMA/TMB |
| 4. To'lov kiritish va mijoz qarzi (D-41) | ChatGPT tekshiruvi (3 masala) va **PO javoblari 09.11.2026: to'lov izohi — faqat PRINTORA (mijozga uzatilmaydi); bekor qilish sababi — mijozga faqat «bekor qilingan» belgisi, sabab ko'rsatilmaydi.** Tuzatishlar: `docs/REVIEW_LOG_06.md`. **Bajarildi (09.11.2026):** `009_payments.sql` + `010_payment_rules.sql`, verify ALL PASSED **201/201** (`docs/LOCAL_VERIFY_2026-11-09_review12.txt`), `docs/STEP_REPORT_05.md`. **ChatGPT qayta tekshirdi — 3 masala tuzatilgan, texnik qabulga tavsiya: HA** (`REVIEW_LOG_06.md`). **PO qabul qildi (10.11.2026, javob «Ha, demoga tayyorla»): 4-qadam qabul qilindi; keyingi ish — 11.11 demosiga tayyorgarlik (demo ma'lumotlari va ssenariy).** Demo tayyor (10.11.2026): `npm run db:demo` (lokal asosiy bazaga qo'llandi — mavjud yozuvlar o'zgarmadi), `docs/DEMO_SSENARIY.md`, ssenariy sahifalari 12/12 tekshirildi. Eslatma: mijozlar uchun yangi API paydo bo'lsa — ichki ustunlarni DB darajasida ham yopish |
| D-55: topshirishda QR + elektron imzo | Production'dan oldin majburiy (PO, 2026-11-09); hozir cheklov |
| D-60: holat o'zgarishi haqida Telegram xabari | Keyinroq, alohida qadamda (PO, 2026-11-09) |

## Ishlatilgan ACCEPTED qarorlar
D-01, D-05, D-07, D-08, D-09 (uz-Latn), D-15, D-17, D-20, D-22, D-24, D-25, D-37, D-41 (sxema), D-61 (UZS, tiyin), D-64, D-65.

## Ishlatilgan PROPOSED DEFAULT texnik tanlovlar (almashtirsa bo'ladi)
| Tanlov | Qiymat | Bog'liq |
|---|---|---|
| OTP parametrlari | 6 raqam, 5 daqiqa, 5 urinish; telefonga 10 daqiqada 3 kod; manbaga 10 daqiqada 10 kod; telefonga sutkasiga 15 xato; HMAC-SHA256 | v0.4 S4, Q-06, tekshiruv K-04 |
| Auth kutubxonasi | Yo'q — minimal o'z moduli | Q-18, D-26 |
| Sessiya | 7 kun, httpOnly cookie, bazada SHA-256 xesh | — |
| ORM / migratsiya | ORM yo'q; `pg` + SQL migratsiyalar | — |
| Validatsiya | zod | — |
| Tashkilot turi | Sxemada CENTER/SCHOOL/TUTOR, UI'da faqat markaz | D-29, D-31 |
| PRINTORA_ADMIN ruxsatlari | customers.register, books.manage, orders.manage. `orders.manage` faqat PLATFORM_OWNER va PRINTORA_ADMIN da — **PO qarori K-24 (2026-11-09)** | M-06, K-24 |
| Muqova | Matnli muqova (rasm yuklash keyingi qadamda) | — |

## Ochiq
- **Savollar (OPEN_QUESTIONS v1.8):** Q-04, Q-06, Q-18, Q-31, Q-32, Q-43, Q-44, Q-47. Q-50 — PO qarori berildi (2026-11-09), D-66 bilan amalga oshiriladi; Q-51 yopilgan.
- **ChatGPT 3-qadam tekshiruvi:** K-22, K-23, K-24 — Claude tuzatdi, **ChatGPT tasdiqladi (2026-11-09)**; ChatGPT tavsiyasi: 3-qadamni v0.1 lokal ishlab chiqish bosqichi sifatida qabul qilish mumkin (production, hosting, haqiqiy mijoz va to'lovlarga ruxsat emas; D-55 siz haqiqiy yetkazib berish yo'q). Matn — `docs/REVIEW_LOG_04.md`. **3-qadamni qabul qilish — PO qarori kutilmoqda.**
- **ChatGPT D-66 + lokal sinov rejimi tekshiruvi (2026-11-09):** qabul qilishga texnik tavsiya — HA; K-25 (hisobotdagi eski raqamlar) va K-26 (ROLLBACK testi) — Claude tuzatdi, `npm run verify` ALL PASSED 174/174 (`docs/LOCAL_VERIFY_2026-11-09_review9.txt`), **ChatGPT qayta tekshirib YOPDI (2026-11-09), yangi topilma yo'q; yakuniy texnik tavsiya — HA.**
- **PO qarori 09.11.2026 (ish tartibi va maqsad; ADR v1.9 ga):** (1) D-66 va lokal sinov rejimi **qabul qilindi**. (2) Maqsad: **11.11.2026** gacha prezentatsiya/pilot uchun «Kitob buyurtmalari — to'lov va qarz bilan, lokal demo». (3) Ish tartibi: a) texnik masalalarni Claude o'zi hal qiladi va hisobotda yozadi; PO dan faqat biznes, xavfsizlik, pul, shaxsiy ma'lumot va ishga tushirish masalalarida so'raladi; b) har qadamga bitta ruxsat, Claude qadamni oxirigacha bajaradi; c) ChatGPT har qadam oxirida bir marta tekshiradi — o'rta/yuqori topilmalar shu qadamda, past topilmalar keyingi qadamda; d) qarorlar shu faylga qisqa yoziladi, ADR haftada bir marta yangilanadi. (4) **4-qadam (to'lov kiritish va mijoz qarzi, D-41) — ruxsat berildi.** (5) Cheklovlar o'zgarmaydi: faqat lokal; production, hosting, haqiqiy mijozlar va real to'lovlar yo'q; D-55 production'dan oldin majburiy. Manba: PO xabari, Claude desktop (Code) sessiyasi, PO kompyuteri, 09.11.2026.
- **4-qadam bo'yicha PO javoblari (09.11.2026, pul masalalari):** qarzga «Tasdiqlandi» dan boshlab (Tasdiqlandi, Bosmada, Tayyor, Yetkazildi) buyurtmalar kiradi — «Yangi» va «Bekor qilindi» kirmaydi; to'lov **aniq buyurtmaga** bog'lanadi; buyurtma qoldig'idan ortiq to'lov **rad etiladi** (avans yo'q); xato to'lov o'chirilmaydi/tahrirlanmaydi — **sabab bilan bekor qilinadi**.
- ~~**Keyingi sessiya shu yerdan boshlanadi (2026-11-09 holati):**~~ (1)–(3) yuqoridagi qaror bilan hal qilindi; (4) ochiq qoladi. (1) D-66 va lokal sinov rejimini qabul qilish — PO qarori; (2) 2026-11-09 dagi PO qarorlarini ADR v1.9 ga kiritish; (3) keyingi qadamni tanlash — 4-qadam (to'lov va qarz, D-41), D-55 (QR + imzo) yoki D-60 (Telegram); (4) eslatma: K-23 ning production darajasidagi DB himoyasi alohida hal qilinadi. `docs/REVIEW_LOG_05.md`. **D-66 va lokal sinov rejimini qabul qilish — PO qarori kutilmoqda.**
- **Prezentatsiya (10.11.2026):** 16 slaydli taqdimot tayyorlandi (claude.ai Artifact, shaxsiy havola) — loyihaning to'liq ko'rinishi, mijoz mobil versiyasi, PRINTORA kompyuter va mobil versiyasi (kitob savdosi). Rasmlar lokal demo ma'lumotlaridan (`npm run db:demo`), «LOKAL SINOV REJIMI» belgisi bilan; haqiqiy ma'lumotlar o'zgartirilmadi. Yo'l xaritasi bosqichlari — taklif (Q-47 ochiq).
- **Presentation Demo v0.1 (10.11.2026, PO topshirig‘i):** admin panel (dashboard, buyurtmalar, kitoblar, mijozlar + profil, hisobotlar) va mijozning mobil do‘koni (bosh sahifa, katalog, kitob sahifasi, savat, rasmiylashtirish, buyurtmalarim); `npm run demo`. **Migratsiyasiz.** Demo ma’lumotlar: 15 kitob, 6 demo mijoz, 16 demo buyurtma (`is_test`). `npm run verify` ALL PASSED 211/211 (`docs/LOCAL_VERIFY_2026-11-10_demo.txt`). Cheklovlar va fayllar — `docs/DEMO_v01_HISOBOT.md`. **PO qarori 10.11.2026:** yetkazish maydonlari (ism, telefon, manzil) uchun migratsiya — **taqdimotdan keyin** (hozircha buyurtma izohida); boshlashdan oldin reja PO ga ko‘rsatiladi. **Ochiq:** ChatGPT tekshiruvi.
- **PO qarori 13.11.2026 (yetkazish manzili):** «Bu savolga B javob» — buyurtma berilgandan keyin yetkazish ma’lumotlarini **faqat PRINTORA xodimi, sabab yozib** o‘zgartiradi, tarixi saqlanadi; mijoz o‘zgartira olmaydi. Bajarildi: migratsiya **011_order_delivery** (alohida ustunlar: qabul qiluvchi, telefon, manzil — uchalasi birga yoki hech biri; o‘zgarish sababi ≥3 belgi va tarix bazada; «Yetkazildi»/«Bekor qilindi» dan keyin o‘zgarmaydi; tarix va sabab faqat ichki). Eski buyurtmalar o‘zgarmadi (ularning izohi qoladi). `npm run verify` ALL PASSED 217/217 (`docs/LOCAL_VERIFY_2026-11-13_delivery011.txt`); asosiy lokal bazaga qo‘llandi. Ochiq: ChatGPT tekshiruvi.
- **Hodisa 14.11.2026 (DEMO-sayt, bot ~15 daqiqa ishlamadi):** `scripts/neon-setup.mjs` har ishga tushganda `.env.neon` faylini qayta yozib, undagi bot webhook kalitini (va yangi CRON_SECRET’ni) o‘chirib yuborgan; `vercel-deploy.ps1` bo‘sh qiymatni Vercel’ga yozgan → webhook 404 (Telegram orqali kirish, ulash, PDF qabul qilish to‘xtadi). Aniqlandi: yuklashdan keyingi tekshiruvda (cron manzili 404). Tuzatildi: neon-setup endi fayldagi boshqa kalitlarni saqlaydi; deploy skripti bo‘sh qiymat bo‘lsa to‘xtaydi; yangi webhook kaliti Telegram’ga va Vercel’ga o‘rnatildi. Tekshirildi: webhook kalitsiz 401 / kalit bilan 200; cron kalitsiz 401 / kalit bilan 200; Telegram getWebhookInfo — xato yo‘q. Ma’lumot yo‘qolmadi. **PO haqiqiy Telegram’da tekshirdi (14.11.2026): «Yes, it answers».**
- **Mijozlarga Telegram xabarlari (14.11.2026, PO):** «Mijozlarga eslatma uchun... Telegram bot orqali xababarlar berib turish kerak. 1. Bayramlarda o'zimiz dastur orqali yozamiz. 2. Har Juma kuni Juma ayyomi bilan tabriklab yuborsin. Uni ham o'chirib qo'yish yoki yoqib qo'yish mumkin bo'lsin. 3. Haftada 1 marta Printorani borligini eslatib turuvchi qandaydir xabar bersin. 4. Haftada 2 marotaba qarzdorligi bo'lsa, qarzini eslatib tursin. 5. Bularni barchasini ADMIN boshqara oladigan bo'lsin.» Bajarildi — migratsiya **017_telegram_messages**: admin panelda «Xabarlar» bo‘limi: (1) matn yozib hammaga yuborish (tasdiqlash bilan); (2) Juma tabrigi (har juma); (3) Haftalik eslatma (kun tanlanadi, boshida chorshanba); (4) Qarz eslatmasi (faqat qarzi borlarga, summa bilan; boshida dushanba va payshanba); har birida yoqish/o‘chirish, matn, kunlar; yuborilganlar tarixi. **Avtomatik xabarlar o‘chiq holda yaratildi** — admin matnni o‘qib yoqadi (Claude qarori: mijozlarga PO ko‘rmagan xabar ketmasligi uchun). Kuniga bir marta, ~09:00 Toshkent (Vercel Cron `0 4 * * *` → `/api/v1/cron/telegram`, CRON_SECRET bilan; bir kunda ikki marta yuborilmaydi). Sinov va haqiqiy mijozlar aralashmaydi. verify ALL PASSED 283/283 (`docs/LOCAL_VERIFY_2026-11-14_messages017.txt`). Brauzerda sahifa ko‘rildi; haqiqiy yuborish faqat testlarda (soxta Telegram bilan).
- **Hisobotlarda interval (14.11.2026, PO: «Hisobotlarda interval. 1. Hisobot olishda yil, oy, kun tanlay olish. 2. Yiilar bo'yicha alohida ola olsin. 3. Oylar boyicha alohida ola olsin.»):** Hisobotlar sahifasi: «Qaysi sanadan / Qaysi sanagacha» + ko‘rinish (kunlar / oylar / yillar bo‘yicha); tez tugmalar — «Barcha yillar», har bir yil (oylar bo‘yicha), tanlangan yilning har bir oyi (kunlar bo‘yicha). Davr uchun: sotuv, shu davrda to‘langan, buyurtmalar, nusxa; grafik, jadval, eng ko‘p sotilgan kitoblar, holatlar. Excel shu davr va ko‘rinish bilan yuklanadi (varaqlar: Savdo, Kitoblar, Umumiy). Buyurtma berilgan kuni bo‘yicha (Toshkent vaqti). Migratsiyasiz. verify ALL PASSED 274/274 (`docs/LOCAL_VERIFY_2026-11-14_report-interval.txt`). Brauzerda lokal tekshirildi.
- **Excel’ga yuklash (14.11.2026, PO: «shuni qilaylik: Excel’ga yuklash — buyurtmalar, qarzlar, hisobotlar»):** Buyurtmalar (joriy filtr bilan, 5000 tagacha), Qarzlar va Hisobotlar (4 varaq: kunlik 92 kun, oylik 12 oy, kitoblar, umumiy) sahifalarida «Excel’ga yuklash» → haqiqiy `.xlsx` (kutubxonasiz, `src/lib/xlsx.ts`); summalar so‘mda, son sifatida. Faqat PRINTORA xodimi (mijoz sessiyasi — 403); har yuklash audit jurnaliga yoziladi. Migratsiyasiz. verify ALL PASSED 268/268 (`docs/LOCAL_VERIFY_2026-11-14_excel.txt`). Lokal ilovadan yuklangan 3 fayl Microsoft Excel’da ochib tekshirildi (xatosiz, sonlar son sifatida).
- **Qayta buyurtma (14.11.2026, PO: «Shuni qilaylik: Qayta buyurtma», «Soni o'zgartira olsin»):** mijoz buyurtma sahifasida «Qayta buyurtma» → o‘sha kitoblar xuddi shu sonda **savatga** tushadi (buyurtma darhol yaratilmaydi) → savatda sonini o‘zgartiradi, rasmiylashtiradi; narx bugungi narx. Hozir katalogda yo‘q (yashirilgan) kitoblar qo‘shilmaydi va bu haqda yoziladi. Migratsiyasiz. verify ALL PASSED 264/264 (`docs/LOCAL_VERIFY_2026-11-14_reorder.txt`; birinchi urinishda 1 eski test yangi maydon sababli yiqilgan — `_reorder-1failed.txt`). Brauzerda lokal tekshirildi (ILM-000001 → savat: 40 + 30 dona).
- **Ishlab chiqarish navbati (14.11.2026, PO: «Shuni qilaylik: Ishlab chiqarish navbati»):** admin panelda «Ishlab chiqarish» bo‘limi (`/internal/production`): «Bosmada» va «Navbatda (tasdiqlangan)» buyurtmalar, eng eskisi birinchi, necha kundan beri kutayotgani (3 kundan oshsa qizil); har biri uchun kitoblar va nusxa soni; kitoblar bo‘yicha jami nusxa; «Bosmaga berish» / «Tayyor deb belgilash» tugmalari (mavjud holat API’si orqali); «Ro‘yxatni chop etish». Migratsiyasiz. PO kalkulyatorni tekshirdi: «Zo'r ishladi». verify ALL PASSED 261/261 (`docs/LOCAL_VERIFY_2026-11-14_production.txt`).
- **PO qarori 14.11.2026 (Kitob narxi kalkulyatori):** «..."KITOB NARXI KALKULYATORI" degan [bo'lim]. Unda barcha kataklar ochiq bo'ladi. Admin uni o'z qo'li bilan kiritadi. Summa kiritsa, avvalgi narxlar o'zgarib ketmasligi kerak. Balki Summa kiritgan sanadan boshlab, yangi narxda hisoblashi kerak... 1 martada 100 tadan ko‘p: Namangan viloyati bo'yicha dostavka bepul. 1 martada 500 tadan ko‘p: 5 %. Umuman olganda, ADMIN xohlagan xizmatni yana qo'sha olsin yoki chiqarib tashlay olsin.» Bajarildi — migratsiya **016_price_calculator**: xizmatlar (bet narxi / muqova / qo‘shimcha), sanali narxlar (yangi narx o‘z sanasidan; o‘tgan narxni o‘zgartirish va o‘chirishni baza rad etadi; o‘tgan sanaga narx kiritib bo‘lmaydi), nusxa soni qoidalari (chegirma % va/yoki imtiyoz matni). PO sanagan 7 xizmat **narxsiz** yaratildi (narxni admin kiritadi), 2 qoida: 100 → bepul yetkazish (Namangan viloyati), 500 → 5%. Admin: «Narx kalkulyatori» bo‘limi (hisoblash + narxlar + xizmat qo‘shish/olib tashlash + qoidalar); mijoz: «Narxni hisoblash» (faqat narxi bor xizmatlar, taxminiy). Qoida «N tadan boshlab» (N ham kiradi) — PO «100 tadan ko‘p» degan; kerak bo‘lsa admin sonni o‘zgartiradi. verify ALL PASSED 258/258 (`docs/LOCAL_VERIFY_2026-11-14_calc016.txt`). Brauzerda: sahifa ochilishi tekshirildi; narx saqlash faqat testlarda (lokal bazaga soxta narx kiritilmadi).
- **PO qarori 13.11.2026 (katta PDF’lar saytga kelmasin):** «Kuniga 10 ta va navbatda 20 ta degan sonlar menga mos. Lekin mijoz bot'dan PDF yuborsa, bizning saytimizga kitob nomi kelsin xolos. Fayli esa masalan, Printora kitoblar uchun bot'ga kelsin... ayrim kitoblar 300-400 mb bo'lishi mumkin.» Bajarildi — migratsiya **015_book_request_files**: bot faylni PRINTORA’ning maxfiy «Printora kitoblar» Telegram guruhiga nusxalaydi (copyMessage, hajm cheklovi yo‘q); saytda faqat nom, hajm, izoh va guruhdagi xabarga havola. Cheklov: mijozga kuniga 10 ta, kutayotgan 20 ta. Guruh xodim tomonidan `/printora_fayllar` buyrug‘i bilan ulanadi (faqat Telegram’i PRINTORA admin sifatida ulangan xodimdan). verify ALL PASSED 248/248 (`docs/LOCAL_VERIFY_2026-11-13_files015.txt`). **PO guruhni ulab tekshirdi (13.11.2026): «ishladi»** (supergroup, havolalar ishlaydi). **PO PDF yuborib oxirigacha sinadi (14.11.2026): «Ishladi».**
- **PO qarori 13.11.2026 (mijoz manbalari maxfiyligi):** «Barcha o'quv markazlar o'z manbalarini biroovga ko'rinishini xohlashmaydi... 1. Printora tomonidan qo'yilgan manbalar hamma uchun ko'rinib turaversin. 2. Mijozlarning o'ziga tegishli manbalari faqat o'ziga ko'rinishi kerak. 3. Mijozlar yangi kitob xohlayotgan bo'lsa lekin u ro'yhatda bo'lmasa, uning PDFini bot orqali yubora olsin.» Bajarildi — migratsiya **014_private_books**: `books.org_id` (bo‘sh = PRINTORA katalogi, to‘ldirilgan = shu mijozning shaxsiy kitobi); ko‘rish va buyurtma bazada cheklangan (RLS + `order_items_book_owner`). Admin: kitob formasida «Kimga tegishli»; «So‘rovlar» bo‘limi — PDF yuklab olish, «Qabul qilish» (shaxsiy kitob yaratiladi) yoki sabab bilan «Rad etish»; mijozga Telegram xabar. PDF fayl Telegram’da qoladi (faqat file_id saqlanadi, xodim yuklaganda Telegram’dan olinadi; 20 MB gacha). verify ALL PASSED 246/246 (`docs/LOCAL_VERIFY_2026-11-13_private014.txt`).
- **Hisob / invoice (13.11.2026, PO: «Mijozga berib yuborish uchun INVOICE qismi qayerda?»):** buyurtma sahifasida (admin va mijoz) «Hisob (invoice)» → `/invoice/<id>`: yetkazib beruvchi va xaridor, kitoblar, jami, to‘langan, to‘lanishi kerak, summa so‘z bilan, imzo/muhr joyi; «Chop etish / PDF». Mijoz faqat o‘z buyurtmasini ochadi. Bu to‘lov uchun hisob, rasmiy e-faktura emas. **Ochiq (PO):** PRINTORA rekvizitlari (yuridik nom, STIR, manzil, telefon, hisob raqami, bank, MFO, rahbar, QQS) — `src/config/company.ts`; hozir bo‘sh joy chiziq bilan chiqadi. Shu ishda topildi va tuzatildi: bugungi DEMO-sayt o‘zgarishidan keyin lokal `npm run demo`/dev rejimi ishga tushmay qolgan edi (instrumentation edge build) — tuzatildi. verify ALL PASSED 239/239 (`docs/LOCAL_VERIFY_2026-11-13_invoice.txt`; birinchi urinishda 1 test yiqilgan — `_invoice-1failed.txt`).
- **PO qarori 13.11.2026 (SMS o‘rniga Telegram, Q-06):** «Bo'ldi, unda telegramga orqali qilaylik». Bajarildi: kirish sahifasida «Telegram orqali kod olish» → bot «📱 Raqamni yuborish» → Telegram tasdiqlagan **o‘z** raqami bo‘lsa (contact.user_id = yuboruvchi) kod Telegram’ga keladi; begona kontakt, ro‘yxatda yo‘q raqam — kod yo‘q; SMS kodlari bilan bir xil cheklovlar. SMS provayder hozircha kerak emas (Telegram’i yo‘q mijozlar uchun keyin zaxira sifatida). verify ALL PASSED 237/237 (`docs/LOCAL_VERIFY_2026-11-13_tglogin.txt`). **PO o‘z raqami bilan DEMO-saytda tekshirdi (13.11.2026): «Hammasi yaxshi».**
- **Telegram bot (D-60, 13.11.2026, PO: «telegramni bot qilamizmi?» → bot @printora_uz_bot ochildi):** migratsiya **013_telegram**. Mijoz/xodim «Telegramga ulash» → bir martalik kod (15 daqiqa) → botda Start → ulanadi. Xabarlar: mijozga — holat o‘zgarishi va to‘lov; PRINTORA xodimiga — yangi buyurtma va mijoz qabul qilgani. Webhook faqat maxfiy sarlavha bilan; kod bilan ulash va xabar oluvchilar bazadagi SECURITY DEFINER funksiyalar orqali (faqat buyurtmani ko‘rishga haqli chaqiruvchi uchun). Telegram xatosi buyurtma/to‘lovni to‘xtatmaydi. Bot DEMO-saytga ulangan (webhook); lokal dasturda tugma ko‘rinmaydi. **PO haqiqiy Telegramda tekshirdi (13.11.2026): «Yes, it wrote».** verify ALL PASSED 233/233 (`docs/LOCAL_VERIFY_2026-11-13_telegram013.txt`).
- **PO qarori 13.11.2026 (kitoblar yetib borganini tasdiqlash; D-55 / K-23 o‘rniga):** «"b" bo'la qolsin. chunki ko'pincha taksidan berib yuboriladi. U paytda kuryer degan odam bo'lmaydi. Doimiy mijozlarimiz o'zi tasdiqlasin va ikkinchi variant sifatida admin yetib borganini bilgandan keyin tasdiqlasa ham bo'ladi. Shunda 2 hil usulda qilish mumkin bo'ladi.» Bajarildi — migratsiya **012_order_receipt**: «Yetkazildi» faqat (1) mijoz o‘z kabinetida «Kitoblarni oldim» (kim qabul qildi + izoh) yoki (2) PRINTORA xodimi «qanday bilindi» izohi (≥3 belgi) bilan; yozuv baza tomonidan saqlanadi va o‘zgarmaydi; xodim izohi va ismi mijozga ko‘rinmaydi. Lokal `ALLOW_UNVERIFIED_DELIVERY` (K-23) endi ishlatilmaydi. QR-kod va e-imzo qilinmadi (PO kuryersiz usulni tanladi). verify ALL PASSED 226/226 (`docs/LOCAL_VERIFY_2026-11-13_receipt012.txt`); lokal va Neon DEMO bazaga qo‘llandi.
- **DEMO-sayt (13.11.2026, PO: «Davom et, Vercel'ga chiqar»):** https://printora-delta.vercel.app — Vercel (fra1) + Neon (`aged-wave-12265459`, Frankfurt, baza `printora_demo`). **Faqat DEMO ma’lumotlar.** Yangi `PRINTORA_PUBLIC_DEMO=1` rejimi faqat `PRINTORA_DEMO_DATABASE` belgisi bor bazada yoqiladi (aks holda server ishga tushmaydi): kirish kodi ekranda, yangi yozuvlar sinov, «Yetkazildi» dalilsiz. Haqiqiy bazada ishlamaydi. Sozlash: `node scripts/neon-setup.mjs` (parollar `.env.neon`, git'ga kirmaydi). verify ALL PASSED 221/221 (`docs/LOCAL_VERIFY_2026-11-13_demosite.txt`). **Hodisa:** birinchi deploy'ga lokal `.env` fayli tushib qolgan (Vercel CLI uni yuklagan; saqlov himoyasi ishlab, server ishga tushmagan). Tuzatildi: `.vercelignore`, qayta deploy. Tavsiya: o‘sha birinchi deploy'ni o‘chirish va Neon egasi parolini almashtirish (PO qarori kerak).
- **GitHub (10.11.2026, PO):** kod yopiq repozitoriyga yuklandi — https://github.com/tusmanov525-tech/printora (private, `main`). `.env`, `node_modules`, `.next` yuklanmaydi; yuklashdan oldin maxfiy qiymatlar tekshirildi (topilmadi). Server: hozirgi shared hosting (PHP) PRINTORA uchun mos emas — beta uchun VPS kerak (Ubuntu, 2 vCPU, 2–4 GB RAM, 40 GB SSD); domen printora.uz bor. **Ochiq (PO):** VPS tanlash, beta rejasi.
- **K-23 cheklovi (production uchun):** «Yetkazildi» taqiqi server darajasida; ma'lumotlar bazasi darajasida emas.
- **K-21 texnik eslatmalari** (OPEN_QUESTIONS v1.8 §15, 2–4): verify'dan oldin `db:setup`; `.env.example` porti; npm `esbuild` ogohlantirishi.
- **Cheklovlar:** D-55 (QR + imzo) — production'dan oldin majburiy; D-60 (Telegram) — alohida qadam.
- **Kutilmoqda:** D-66 — ChatGPT tekshiruvi (`STEP_REPORT_04.md`, `REVIEW_07.diff`) va PO qabuli; PO qarorlarini (2026-11-09) ADR v1.9 ga kiritish.
- ~~Taklif: forma orqali ro'yxatdan o'tkazilgan tashkilot `is_test = false`~~ — PO qarori berildi (pastda), bajarilmoqda.

**Product Owner qarori — 2026-11-09, lokal sinov rejimi va sinov/haqiqiy ma'lumot ajratilishi (ADR ga v1.9 da kiritiladi):**
- PO ko'rsatmasi (qisqa mazmun; to'liq matn — shu sessiya xabari): forma ga «Sinov» checkbox qo'shilmasin; rejim server tomonda `PRINTORA_LOCAL_TEST_MODE=1` bilan, faqat `NODE_ENV !== production` bo'lganda; sinov rejimida forma orqali yaratilgan tashkilot `is_test = true`, oddiy rejim va production'da `false`; API orqali `is_test` ni o'zgartirib bo'lmasin; production'da sozlama yoqilgan bo'lsa server ishga tushishni rad etsin yoki sozlamani qat'iy rad qilsin; interfeysda aniq ogohlantirish; testlar bilan isbot; faqat lokal; mavjud haqiqiy ma'lumotga tegilmasin; migratsiya rejasi avval ko'rsatilsin.
- Claude savollariga PO javoblari: 008 migratsiya — «Tasdiqlayman (Recommended)»; buyurtmadagi kitoblar — «Ha, qat'iy ajratilsin (Recommended)».
- PO tasdig'i (so'zma-so'z):
  > Tasdiqlayman. 008 migratsiya va server o'zgarishlarini bajar.
  > Shartlar:
  > 1. Faqat lokal test muhitida bajar.
  > 2. Production bazasiga ulanma va migratsiyani qo'llama.
  > 3. Mavjud tashkilotlar va buyurtmalar ma'lumotlarini o'zgartirma yoki o'chirma.
  > 4. Migratsiyadan oldin mavjud ma'lumotlarning sinov/haqiqiy ajratilishini tekshir.
  > 5. Sinov va haqiqiy tashkilotlar a'zoligi hamda buyurtmalari aralashmasligini DB darajasida kafolatla.
  > 6. Migratsiya va testlar muvaffaqiyatli tugagach, o'zgargan fayllar va `npm run verify` natijasini taqdim et.
- Manba: Product Owner xabarlari, Claude desktop ilovasi (Code) sessiyasi, PO kompyuteri, 2026-11-09. Tasdiqlovchi: Product Owner (TOLIB).
- **Bajarildi (2026-11-09):** `008_test_data_separation.sql` lokal test va lokal asosiy bazaga qo'llandi (production yo'q); mavjud ma'lumotlar o'zgarmadi (8 jadval md5 izi bir xil). Batafsil: `docs/STEP_REPORT_04.md` §4a.
- Migratsiyadan oldingi tekshiruv (asosiy lokal baza, faqat o'qish): 2 tashkilot, 4 foydalanuvchi, 6 kitob, 2 buyurtma — hammasi `is_test = true`; aralash a'zolik, buyurtma qatori yoki buyurtma muallifi — 0.
