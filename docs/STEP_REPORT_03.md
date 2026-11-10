# Qadam hisoboti №3 — Buyurtma holatlari (+ K-21, logo ranglari)

**Sana:** 2026-11-09 · **Muallif:** Claude Code, Product Owner kompyuterida (D-67) · **Kod holati:** migratsiyalar 001–006, testlar **144/144** (ChatGPT tekshiruvi K-22…K-24 tuzatishlari bilan — `docs/REVIEW_LOG_04.md`; quyidagi §3 dastlabki 131/131 natijani ham saqlaydi).
**Asos:** PO qarorlari 2026-11-09 (so'zma-so'z — `docs/IMPLEMENTATION_STATUS.md`): 3-band (ranglar), 4-band (K-21), 5-band (3-qadam, K-21 dan keyin). D-15, D-24, D-37, D-64, D-65, D-67. Baseline: PRINTORA_DOCS_v1.8.zip (PO tasdig'i 2026-11-09).
**Kod farqi:** `docs/REVIEW_05.diff` (review6 paketi → hozirgi holat).

## 1. Nima qilindi

### 1.1. K-21 — testlar xato kodini tekshiradi (PO 4-band)
- `tests/helpers.ts`: `expectPgError()` va `PG` — PostgreSQL xatosi **SQLSTATE** va uni chiqargan server funksiyasi (`routine`) yoki cheklov nomi bo'yicha tekshiriladi; xabar matni tekshirilmaydi. Masalan: huquq yo'q — `42501` + `aclcheck_error`; RLS — `42501` + `ExecWithCheckOptions`; CHECK — `23514` + cheklov nomi; FK — `23503` + cheklov nomi; o'z triggerlarimiz — `P0001` (matni bizniki, tarjima qilinmaydi).
- 28 ta tekshiruv 6 ta fayl bo'yicha almashtirildi (`db_roles`, `security`, `review_fixes`, `review3_fixes`, `review4_fixes`, `orders`). Qolgan 2 ta `toThrow(/…/)` — bizning JavaScript xatolarimiz (PostgreSQL emas).
- `routine` qiymatlari PO kompyuterida haqiqiy PostgreSQL 16.15 dan o'lchab olindi.
- **Tekshirildi:** `lc_messages` sozlamasi olib tashlandi (server: `Russian_Russia.1251`) — 111/111, keyin 3-qadam bilan 131/131. `printora_migrator`/`printora_app` rollarida endi `lc_messages` sozlamasi yo'q (K-21 sharti kerak emas). Qaytarish: kerak bo'lsa `ALTER ROLE … SET lc_messages = 'C'`.

### 1.2. Logo ranglari (PO 3-band)
- `brand/` (loyiha ildizida) — `PRINTORA_logo_fayllari.zip` ochildi (24 fayl; SVG lar tekshirildi: script, tashqi havola, hodisa atributlari yo'q). Dasturga kerakli 8 tasi `public/brand/` ga nusxalandi.
- Sarlavha va kirish sahifasida «P» belgisi o'rniga rangli logo (`printora-logo-color.svg`, 121×40 px — README dagi 120 px minimal kenglikdan katta). Telefonda sarlavhada faqat logo.
- Favicon va telefon belgisi: `favicon.ico`, `printora-favicon.svg`, `favicon-180.png`; `theme-color` #111926.
- `globals.css` ranglari logo palitrasiga o'tkazildi: matn #111926, asosiy rang zangori. **Muhim:** logodagi zangori #0592D7 oq matn bilan 3.4:1 — WCAG AA (4.5:1) dan past, shuning uchun tugma va havolalarda shu rangning to'qroq varianti #0679B3 (4.8:1) ishlatildi; aynan logo rangi `--brand-cyan` sifatida saqlandi. Sariq — test banneri chizig'i, pushti — «Bosmada» belgisi. Binafsha #6B32B7 hamma joydan olib tashlandi (muqova palitrasida ham).

### 1.3. 3-qadam — buyurtma holatlari (PO 5-band)
- **Migratsiya `006_order_status.sql`:**
  - `order_status_allowed()` — ruxsat etilgan o'tishlar; `orders_status_transition` triggeri boshqa har qanday o'tishni rad etadi (kim bajarsa ham).
  - `order_status_events` — holat tarixi: kim, qachon, qaysi holatdan qaysiga, sabab. RLS + FORCE RLS; o'qish — PRINTORA xodimi yoki buyurtma egasi tashkilot. Runtime rolda faqat SELECT: tarixni qo'lda yozib, o'zgartirib yoki o'chirib bo'lmaydi. Yozuvni faqat `record_order_status_change()` (SECURITY DEFINER, `search_path` qotirilgan) trigger yozadi — holat servisdan tashqarida o'zgarsa ham tarix yoziladi.
  - Bekor qilishda sabab majburiy (bazada CHECK); tarix qatori buyurtma bilan bir tashkilotda (composite FK).
- **Servis** `changeOrderStatus()`: faqat `internal` zona va `orders.manage`; foydalanuvchi ko'rgan holat (`from`) bilan solishtiriladi — boshqa xodim o'zgartirib ulgurgan bo'lsa `status_conflict` (hech narsa yozilmaydi); audit `order.status`.
- **API:** `POST /api/v1/internal/orders/{id}/status` `{from, to, note?}` — 404 / 409 / 422.
- **Ekranlar:** PRINTORA buyurtma sahifasida «Holatni o'zgartirish» (keyingi qadam tugmasi; «Bekor qilish» — sabab bilan); «Holat tarixi» — PRINTORA va mijoz sahifalarida (mijozga xodim ismi ko'rsatilmaydi); PRINTORA ro'yxatida holat bo'yicha filtr.
- **Verify himoyasi:** `scripts/verify-guard.mjs` ga yangi jadval qo'shildi (aks holda verify rad etadi — K-20).

## 2. PROPOSED DEFAULT (almashtirsa bo'ladi, PO tasdig'i kerak)

| Masala | v0.1 dagi qiymat | Bog'liq |
|---|---|---|
| Holatlar tartibi | Yangi → Tasdiqlandi → Bosmada → Tayyor → Yetkazildi; faqat bir qadam oldinga; orqaga yo'q | 3-qadam |
| Bekor qilish | Faqat «Yangi» va «Tasdiqlandi» dan, sabab majburiy (≤ 500 belgi). «Faqat PRINTORA xodimi» — PO qarori (2026-11-09), endi PROPOSED DEFAULT emas | D-57 (PROPOSED DEFAULT) |
| ~~Holatni kim o'zgartiradi~~ | `orders.manage` — faqat PLATFORM_OWNER, PRINTORA_ADMIN — **PO qarori K-24 (2026-11-09)**, endi PROPOSED DEFAULT emas; boshqa rollar rad etilishi testlangan | K-24, M-06 |
| Mijozga ko'rinadigan tarix | holat, vaqt, bekor qilish sababi; xodim ismi yo'q | — |
| ~~Interfeys asosiy rangi~~ | #0679B3 — **PO qabul qildi (2026-11-09, 5-band)**, endi PROPOSED DEFAULT emas | PO 3- va 5-band |

## 3. Testlar
- **131/131** (10 fayl): 111 oldingi + 19 `tests/order_status.test.ts` + 1 verify himoyasi (yangi jadval). Typecheck, build — muvaffaqiyatli. Dalil: `docs/LOCAL_VERIFY_2026-11-08_step3.txt` (UTC sanasi 2026-11-08; K-16 dalili `LOCAL_VERIFY_2026-11-08.txt` o'zgartirilmasdan saqlandi).
- Server xabarlari rus tilida (`lc_messages` sozlamasisiz) — K-21 tasdig'i.
- **Teskari tekshiruvlar** (himoya o'chirilsa test yiqiladimi), test bazasida: o'tish triggeri o'chirildi → 4 test yiqildi; tarix triggeri o'chirildi → 7 test yiqildi; runtime rolga tarixga INSERT berildi → 1 test yiqildi; qaytarilganda 19/19.
- **Brauzerda (PO kompyuteri, dev server):** admin kirishi → yangi logo; yangi buyurtma → Tasdiqlash → Bosmaga berish (bekor qilish tugmasi yo'qoladi, izoh chiqadi); ikkinchi buyurtma → Bekor qilish (sababsiz tugma faol emas) → tarixda sabab; ro'yxatda «Bosmada» filtri; telefon o'lchamida (375 px) ro'yxat; mijoz (Test markaz A) — tarix va sabab ko'rinadi, xodim ismi va holat tugmalari yo'q.

## 4. Savollar va PO qarorlari (2026-11-09; so'zma-so'z matn — `IMPLEMENTATION_STATUS.md`)
1. **D-55 va «Yetkazildi» — HAL QILINDI (cheklov).** «Yetkazildi» lokal sinovda dalilsiz qoladi. **CHEKLOV: haqiqiy ishga chiqishdan (production) oldin D-55 — QR skaneri va mijozning elektron imzosi — amalga oshirilishi shart.** Hozirgi kod dalil yig'maydi. **K-23 (2026-11-09):** «Yetkazildi» ga o'tish faqat `ALLOW_UNVERIFIED_DELIVERY=1` va `NODE_ENV` production bo'lmaganda ishlaydi; aks holda server `delivery_evidence_required` (API 422) bilan rad etadi — testlar `tests/review5_fixes.test.ts`, batafsil `docs/REVIEW_LOG_04.md`.
2. **Mijoz o'zi bekor qila oladimi — HAL QILINDI: yo'q.** Bekor qilishni faqat PRINTORA xodimi qiladi. Kod shunga mos (mijozda tugma yo'q; servis, RLS va testlar buni ta'minlaydi). Bekor qilish faqat bosmagacha bo'lishi esa PROPOSED DEFAULT bo'lib qoladi (§2, D-57).
3. **Telegram xabarlari (D-60) — HAL QILINDI:** keyinroq, alohida qadamda.
4. **D-66 / Q-50:** PO ruxsati (2026-11-09, so'zma-so'z — IMPLEMENTATION_STATUS.md); shart: ChatGPT tekshiruvidan keyin. ChatGPT xulosasi — faqat texnik tavsiya. *(K-22, 2026-11-09)*
5. **Tugma rangi #0679B3 — PO qabul qildi** (§2 jadvalidagi «Interfeys asosiy rangi» endi PROPOSED DEFAULT emas).
6. **Ochiq — K-21 dan qolgan texnik eslatmalar** (OPEN_QUESTIONS v1.8 §15, 2–4): verify toza kompyuterda `db:setup` siz rad etadi; `.env.example` porti 5433 (Windows standarti 5432); npm `esbuild` ogohlantirishi.

## 5. O'zgarmagan hujjatlar
v1.8 hujjatlar to'plami (`PRINTORA_DOCS_v1.8.zip`, tasdiqlangan baseline) — o'zgartirilmadi. PO qarorlari (2026-11-09) ADR v1.9 ga kiritilishi kerak. `docs/STEP_REPORT_01.md`, `STEP_REPORT_02.md` (tarixiy), `REVIEW_LOG_01…03.md`, `REVIEW_01…04.diff`, `TEST_RUN_2026-11-08.txt`, `LOCAL_VERIFY_2026-11-08.txt`, `LOCAL_VERIFY_2026-11-08_cloud.txt` — o'zgarmagan.
