# Qadam hisoboti №5 — 4-qadam: to'lov kiritish va mijoz qarzi (D-41)

**Sana:** 2026-11-09 · **Muallif:** Claude Code, Product Owner kompyuterida (D-67)

> **Yakuniy holat (oxirgi `npm run verify`, 2026-11-09T13:12Z, ChatGPT tekshiruvi tuzatishlari bilan):** migratsiyalar **001–010**; testlar **201/201** (15 fayl); typecheck — OK; build — OK; **RESULT: ALL PASSED**. Dalil: `docs/LOCAL_VERIFY_2026-11-09_review12.txt` (verify skripti har bosqichning oxirgi 8 qatorini yozadi — shuning uchun faylda 001–002 ko'rinmaydi; toza test bazasida hammasi qo'llanadi). Tuzatishlar: `docs/REVIEW_LOG_06.md`. Kod farqi: `docs/REVIEW_10.diff` (review10 → 4-qadam), `docs/REVIEW_11.diff` (ChatGPT tekshirgan review11 → tuzatishlar).
>
> Tarixiy: 2026-11-09T12:58Z — 001–009, 194/194 (`LOCAL_VERIFY_2026-11-09_step4.txt`, ChatGPT tekshirgan holat).

**Asos:** PO qarori 09.11.2026 (ish tartibi; 4-qadamga ruxsat; maqsad — 11.11.2026 gacha «Kitob buyurtmalari — to'lov va qarz bilan, lokal demo») va 4-qadam bo'yicha PO javoblari (pul masalalari) — so'zma-so'z `docs/IMPLEMENTATION_STATUS.md` da. D-41 (ACCEPTED, v0.1): PRINTORA mijozlari bilan hisob-kitob — markaz o'quvchilari to'lovi emas. D-61: UZS, tiyin. D-65/D-67: faqat lokal; real to'lov qabul qilinmaydi — faqat qayd yoziladi.

## 1. PO qarorlari va ularning bajarilishi
| PO qarori (09.11.2026) | Qanday bajarildi | Kim tekshiradi |
|---|---|---|
| Qarzga «Tasdiqlandi» dan boshlab (Tasdiqlandi, Bosmada, Tayyor, Yetkazildi) kiradi; «Yangi», «Bekor qilindi» — yo'q | `DEBT_STATUSES`; to'lov faqat shu holatdagi buyurtmaga | servis + DB trigger |
| To'lov aniq buyurtmaga bog'lanadi | `payments.order_id` majburiy; to'lov va buyurtma bir tashkilotda (composite FK) | DB |
| Qoldiqdan ortiq to'lov rad etiladi (avans yo'q) | servis tekshiruvi + DB trigger buyurtma qatorini qulflab qayta tekshiradi (parallel to'lovlar ham oshmaydi) | servis + DB |
| Xato to'lov o'chirilmaydi/tahrirlanmaydi — sabab bilan bekor qilinadi | runtime rolda DELETE yo'q, UPDATE faqat 3 ta «bekor qilish» ustuniga; trigger: bekor qilingan to'lov o'zgarmaydi, boshqa maydonlar hech kim tomonidan o'zgarmaydi, bekor qilish joriy xodim nomidan; sabab majburiy (CHECK) | DB |

## 2. Nima qilindi
- **Migratsiya `009_payments.sql`:** `payments` jadvali (summa > 0, usul: Naqd / Bank o'tkazmasi / Karta, to'lov sanasi, izoh, kiritgan xodim, bekor qilish ma'lumotlari); RLS + FORCE RLS — o'qish: PRINTORA xodimi yoki buyurtma egasi tashkilot; yozish: faqat tasdiqlangan xodim o'z nomidan. `check_payment_insert()` (SECURITY DEFINER): holat, qoldiq (qulf bilan), sinov/haqiqiy ajratish. `check_payment_update()`: o'zgarmaslik. **To'lovi bor buyurtmani bekor qilib bo'lmaydi** (`check_order_status_change` yangilandi) — avval to'lovlar sabab bilan bekor qilinadi (texnik qaror: bekor qilingan buyurtmada pul «osilib» qolmasligi uchun).
- **Servis `src/lib/services/payments.ts`:** `recordPayment`, `voidPayment`, `listPayments`, `orderBalance`, `listDebts`; xatolar aniq kodlar bilan (`status_not_payable`, `above_remaining`, `already_voided`, `test_data_mix`, …); har bir to'lov va bekor qilish auditda.
- **API:** `POST /api/v1/internal/orders/{id}/payments`, `POST /api/v1/internal/payments/{id}/void` — ruxsat `payments.manage` (PLATFORM_OWNER, PRINTORA_ADMIN).
- **Ekranlar:**
  - PRINTORA buyurtma sahifasi: «To'lovlar» paneli — buyurtma summasi, to'langan, qoldiq; to'lovlar ro'yxati (kim kiritgan); «To'lov kiritish» formasi (qoldiqdan oshmaydi, sana bugundan keyin emas); «Bekor qilish» — sabab bilan.
  - PRINTORA «Qarzlar» sahifasi (yangi menyu bandi): mijozlar bo'yicha hisoblangan / to'langan / qarz / to'lanmagan buyurtmalar, jami qarz, «faqat qarzdorlar» filtri.
  - Mijoz kabineti: buyurtma sahifasida to'lovlar va qoldiq (xodim ismisiz, faqat o'qish; **PO 09.11.2026: to'lov izohi va bekor qilish sababi mijozga uzatilmaydi** — faqat summa, sana, usul va «bekor qilingan» belgisi); yangi «Hisob-kitob» sahifasi — o'z qarzi va qarzdor buyurtmalari.
  - Buyurtmalar ro'yxatlarida «Qoldiq (qarz)» ustuni.
- **Verify himoyasi:** `payments` jadvali qo'shildi (sinov bo'lmagan to'lov bo'lsa rad).

## 3. Testlar
- `tests/payments.test.ts` (20): PO ning 4 qoidasi; holat bo'yicha qabul; qoldiqdan ortiq — servis va DB; parallel ikki to'lov; validatsiya; composite FK; bekor qilish va qayta kiritish; ikki marta bekor qilish, tahrirlash, o'chirish — rad; boshqa xodim nomidan bekor qilish — rad; to'lovli buyurtmani bekor qilish — rad, to'lov bekor qilingach — mumkin; mijoz kabineti (o'z ma'lumoti, xodim ismisiz, boshqa mijoz ko'rmaydi, mijoz yozolmaydi); sinov/haqiqiy aralashmaydi; API 201/422/409/403/401; audit.
- **Test topgan nuqson:** `payments_void_complete` CHECK sababsiz bekor qilishni o'tkazib yuborardi (NULL sabab → CHECK natijasi NULL → PostgreSQL buni «o'tdi» deb hisoblaydi). `coalesce(…, false)` bilan tuzatildi (asosiy bazaga qo'llashdan oldin).
- **Teskari tekshiruvlar** (test bazasida): to'lov qoidalari triggeri o'chirildi → 3 test yiqildi; o'zgarmaslik triggeri → 3; runtime rolga summa tahrirlash huquqi → 1; bekor qilishdagi to'lov tekshiruvi → 1; qaytarilganda 20/20.
- **Mavjud ma'lumot:** 009 lokal asosiy bazaga qo'llandi; 8 jadval md5 izi oldin va keyin bir xil.
- **Brauzerda:** «Qarzlar» sahifasi — Test markaz A, `TAA-000001` bo'yicha 35 000 so'm; buyurtma sahifasida «To'lovlar» paneli va forma.
- **`npm run verify`:** pastdagi «Verify» qatoriga qarang.

## 4. Texnik tanlovlar (PROPOSED DEFAULT, Claude hal qildi — ish tartibi 3a)
| Masala | v0.1 dagi qiymat |
|---|---|
| To'lov usullari | Naqd, Bank o'tkazmasi, Karta |
| Ruxsat | `payments.manage` — PLATFORM_OWNER, PRINTORA_ADMIN |
| To'lov sanasi | Kiritiladi (bugun yoki oldin); kelajak sana — rad |
| Bekor qilish sababi | 3–500 belgi — API va DB da bir xil (`010_payment_rules.sql`) |
| To'lov sanasi formati | Faqat haqiqiy kalendar sanasi (`isRealDate`) |
| To'lovli buyurtmani bekor qilish | Rad — avval to'lovlar bekor qilinadi |

## 5. Cheklovlar va ochiq masalalar
- Real to'lov (Click, Payme, Uzum — D-13) yo'q; faqat lokal qayd.
- Kredit limiti, muddat, kechikish (Q-44) — yo'q.
- Qaytarish (refund), chegirma — yo'q (ADR §D.14, PROPOSED).
- D-55, D-60, K-23 production DB himoyasi — avvalgidek ochiq.

## Verify
- **Yakuniy** (2026-11-09T13:12Z): migratsiyalar 001–010; Test Files 15 passed, **Tests 201 passed (201)** = 174 + 20 (`payments.test.ts`) + 7 (`review6_fixes.test.ts`); typecheck OK; build OK; **RESULT: ALL PASSED** — `LOCAL_VERIFY_2026-11-09_review12.txt`.
- Tarixiy (2026-11-09T12:58Z): 001–009, 194/194 — `LOCAL_VERIFY_2026-11-09_step4.txt`.
- Avvalgi `LOCAL_VERIFY_*` fayllari o'zgarmagan (hash bilan tekshirildi).

## O'zgargan fayllar (ChatGPT tekshiruvi tuzatishlari, review11 → hozir)
`src/lib/services/payments.ts`, `src/components/PaymentsPanel.tsx`, `src/i18n/messages/uz-Latn.ts`, yangi `db/migrations/010_payment_rules.sql`, `tests/payments.test.ts`, yangi `tests/review6_fixes.test.ts`; hujjatlar: shu hisobot, yangi `docs/REVIEW_LOG_06.md`, `docs/IMPLEMENTATION_STATUS.md`, `docs/TESTING.md`, `CHANGELOG.md`, `docs/LOCAL_VERIFY_2026-11-09_review12.txt`, `docs/REVIEW_11.diff`.
