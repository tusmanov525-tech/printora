# Tekshiruv jurnali №1 — ChatGPT topilmalari (2026-11-07)

**Tekshiruvchi:** ChatGPT (statik tekshiruv). **Javob beruvchi va tuzatuvchi:** Claude.
**Qoida (Instructions §13):** topilma faqat fayl haqiqatan o'zgargan va dalil (fayl, eski → yangi yoki test) berilgan bo'lsa YOPILADI.

Kod o'zgarishlarining to'liq farqi: `docs/REVIEW_01.diff` (12 fayl). Hujjat o'zgarishlari: `PRINTORA_CHANGE_REPORT_v1.6.md` §6 (R1…R24).
Testlar: 32 → **47**, hammasi o'tdi. Yangi testlar `tests/review_fixes.test.ts` da; har biri topilma ID'si bilan nomlangan.

## Kod topilmalari

| ID | Jiddiylik (ChatGPT) | Xulosam | Nima qilindi | Dalil | Holat |
|---|---|---|---|---|---|
| K-01 | yuqori | **To'g'ri.** `users_select` dagi `app_zone() = 'auth'` sharti auth kontekstida barcha foydalanuvchilarni ochib qo'yardi | Auth kontekstida endi faqat autentifikatsiya qilinayotgan bitta telefon (`app.auth_phone`) yoki aniqlangan foydalanuvchi ko'rinadi. Sessiyani yuklash ikki bosqichga bo'lindi: token → user_id, keyin faqat shu foydalanuvchi | `002_security_hardening.sql`: `users_select`; `src/lib/db.ts` (`authPhone`); `src/lib/auth/session.ts`. Testlar: «K-01: auth context without a phone sees no users», «…sees exactly that user», «…cannot list PRINTORA staff roles» | YOPILDI |
| K-02 | yuqori | **To'g'ri.** RLS «internal» zonaga ilova bergan qiymat bo'yicha ishonardi | `app_is_internal()` endi `app.user_id` haqiqatan `internal_roles` da borligini bazaning o'zida tekshiradi (SECURITY DEFINER `app_has_internal_role()`). Runtime rol ichki rollarni yoza olmaydi; birinchi xodimni faqat `printora_migrator` yaratadi (seed). **Cheklov:** RLS foydalanuvchini o'zi autentifikatsiya qila olmaydi — `app.user_id` ni hamon server qo'yadi. Tuzatish xatoning ta'sirini toraytiradi: noto'g'ri yoki mijoz user_id bilan «internal» kontekst endi hech narsa bermaydi | `002_security_hardening.sql`: `app_has_internal_role`, `app_is_internal`, `internal_roles_*`, `revoke`; `scripts/seed.mjs`; `tests/helpers.ts`. Testlar: «K-02: …without a user sees nothing», «…with a customer user id cannot…», «…real PRINTORA admin still has internal access», «…cannot grant internal roles» | YOPILDI |
| K-03 | yuqori | **To'g'ri.** `console.info` shartsiz edi | Kod faqat `DEV_OTP_ECHO=1` va `NODE_ENV` production bo'lmaganda loglanadi va ekranda ko'rsatiladi; aks holda hech qayerga yozilmaydi | `src/lib/auth/otp.ts`: `devEchoEnabled()`. Test: «K-03: no log line and no devCode when DEV_OTP_ECHO is off» | YOPILDI |
| K-04 | yuqori | **Qisman to'g'ri.** Hisob: 10 daqiqada 3 kod × 5 urinish = sutkasiga ~2 160 taxmin (1 mln ichidan, ~0,2%). Real xavf, lekin «yuqori» emas, «o'rta» | Qo'shildi: (1) telefon bo'yicha sutkalik xato kodlar limiti — 15 (barcha challenge'lar bo'yicha); (2) manba (IP) bo'yicha limit — 10 daqiqada 10 kod. IP faqat `TRUST_PROXY=1` bo'lsa `X-Forwarded-For` dan olinadi (aks holda soxtalashtirish mumkin); proxy sozlamasi — joylash bosqichi masalasi | `src/lib/auth/otp.ts`: `OTP_MAX_FAILED_PER_DAY`, `OTP_MAX_SENDS_PER_SOURCE`; `src/lib/http.ts`: `requestSource()`; `002`: `otp_challenges.source`. Testlar: «K-04: per source…», «K-04: per phone per day…» | YOPILDI (limit qiymatlari — PROPOSED DEFAULT) |
| K-05 | o'rta | **To'g'ri.** Parallel so'rovlar limitni chetlab o'tardi | Har bir telefon bo'yicha OTP amallari `pg_advisory_xact_lock` bilan ketma-ket bajariladi | `src/lib/auth/otp.ts`: `lockPhone()`. Test: «K-05: 8 simultaneous requests create at most 3 codes». **Teskari tekshiruv:** qulf olib tashlanganda shu test yiqildi, qaytarilganda o'tdi | YOPILDI |
| K-06 | o'rta | **Qisman to'g'ri.** Origin = Host tekshiruvi + SameSite=Lax + httpOnly — OWASP tan olgan yetarli himoya. Qo'shimcha qatlam arzon | `Sec-Fetch-Site` brauzer yuborsa, `same-origin` bo'lishi shart; Origin bo'lmasa — rad. Proxy/ishonchli host sozlamasi — joylash bosqichida (hozir D-65 bo'yicha joylash yo'q) | `src/lib/http.ts`: `sameOrigin()`. Testlar: «K-06: …» (4 ta) | YOPILDI (proxy qismi — joylash bosqichiga) |
| K-07 | past | **To'g'ri** (hisobot aniqligi) | `docs/IMPLEMENTATION_STATUS.md` endi uch guruhga bo'lingan: tayyor / faqat sxema / bajarilmagan | `docs/IMPLEMENTATION_STATUS.md` | YOPILDI |

## Hujjat topilmalari

| ID | Xulosam | Nima qilindi | Dalil | Holat |
|---|---|---|---|---|
| H-01 | Topilma yo'q (ChatGPT tasdiqladi) | — | — | — |
| H-02 | **To'g'ri** | Change Report §5 «topshiriq» deb belgilandi; natijalar uchun §6 qo'shildi | CHANGE_REPORT_v1.6 §5 sarlavha (R24), §6 | YOPILDI |
| H-03 | **To'g'ri** — bu Product Owner qarori | Hech narsa o'zgartirilmadi; savol sizda | — | OCHIQ — PO javobi kutilmoqda |
| H-04 | **To'g'ri, va kengroq.** ChatGPT faqat PRODUCT_BOUNDARY §4A ni ko'rsatgan. Qidiruvda yana Instructions §2, §3 va arxitekturada 14 ta eskirgan joy topildi, jumladan arxitektura §4.2 da D-24 va §5 da D-05 hali «PROPOSED» deb turgan edi (A-01 dan keyin ACCEPTED) | Barcha joriy havolalar v1.6 ga; D-05, D-24 belgilari ACCEPTED ga; §5 «Operations — yo'nalish qabul» → PROPOSED DEFAULT (D-62). Tarixiy sarlavhalar («v1.4 — …») tarix sifatida qoldirildi | CHANGE_REPORT_v1.6 §6, R1–R23 | YOPILDI |
| H-05 | H-04 bilan bir xil | H-04 bilan birga | R1–R23 | YOPILDI |

## Product Owner uchun

H-03 — oldingi savolim: kod Claude'ning yopiq ishchi muhitida yozilib, sizga fayl sifatida berilishi A-01 dagi «lokal kompyuterda» shartiga mosmi? Variantlar:
1. Ha, mos — shunday davom etamiz.
2. Yo'q — kodni faqat mening kompyuterimda yozing (buning uchun suhbat Claude desktop ilovasi orqali kompyuteringizga ulanadi).

---

## Tekshiruv №2 (ChatGPT, 2026-11-08)

ChatGPT xulosasi: K-01…K-06 tuzatishlari kodda ko'rinadi; yopish kerak: K-07, K-08, H-05; RLS/OTP testlarini real PostgreSQL'da bajarish; H-03 ochiq.
Eslatma: K-08 ning to'liq matni Claude'ga berilmadi; «DB rol konfiguratsiyasini amaliy tekshirish» deb talqin qilindi.

| ID | Xulosam | Nima qilindi | Dalil | Holat |
|---|---|---|---|---|
| K-07 | **To'g'ri** — `STEP_REPORT_01.md` eski holatda qolgan edi (32 test, 002 yo'q) | Hisobot qayta yozildi: tayyor / faqat sxema / bajarilmagan; fayllar, testlar, log | `docs/STEP_REPORT_01.md` tahrir 3, §1–§3 | YOPILDI |
| K-08 | **To'g'ri** — rol sozlamalari faqat qisman (SEC-01) test qilingan edi | 17 ta jonli test: rol atributlari; boshqa rolga a'zolik yo'qligi va `SET ROLE` taqiqi; hech narsaga egalik yo'qligi; jadval, vaqtinchalik jadval, funksiya yaratish, RLS'ni o'chirish, siyosatni o'chirish, TRUNCATE, ichki rol yozish, migratsiya jadvalini o'qish — taqiqlangan; `row_security=off` ishlamaydi; `GRANT` ta'sirsiz; SECURITY DEFINER funksiyasi xavfsiz; ilova haqiqatan `printora_app` sifatida ulanadi. **Topilgan nuance:** egasi bo'lmagan rolning `GRANT` buyrug'i PostgreSQL'da xato bermaydi (faqat ogohlantirish) — test natijani (huquq qo'shilmaganini) tekshiradi. **Ochiq qayd:** `printora_migrator` (egasi) dizayn bo'yicha RLS'dan o'tadi; u faqat migratsiya va test seed uchun, ilova ishlatmaydi | `tests/db_roles.test.ts` | YOPILDI |
| Real PostgreSQL | **Talab to'g'ri, lekin allaqachon bajarilgan edi** — testlar boshidan real PostgreSQL 16'da ishlagan (mock yo'q). ChatGPT statik tekshirgani uchun buni ko'rmagan | Dalil fayli qo'shildi | `docs/TEST_RUN_2026-11-08.txt`: PostgreSQL 16.15, `printora_test as printora_app`, migratsiyalar 001, 002; 64/64 | YOPILDI |
| H-05 | **To'g'ri** — Instructions va Arxitektura Ilova F dagi «canonical» ro'yxatlar bir-biridan farq qilardi (biri 8, biri 6 fayl) | Ikkalasi bir xil 10 fayllik ro'yxatga keltirildi | CHANGE_REPORT_v1.6 §6, R25–R26 | YOPILDI |
| H-03 | Product Owner qarori | — | — | OCHIQ — PO javobi kutilmoqda |
