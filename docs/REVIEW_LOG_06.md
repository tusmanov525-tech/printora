# Tekshiruv jurnali №6 — ChatGPT: 4-qadam (to'lov va qarz), 2026-11-09

**Tekshiruvchi:** ChatGPT (mustaqil kod tekshiruvi). **Tuzatuvchi:** Claude Code, Product Owner kompyuterida (D-67). Oldingi jurnallar o'zgartirilmadi.
**Tekshirilgan paket:** `PRINTORA_v0.1_step4_review11_ChatGPT.zip` (SHA-256 `831A753A9331C22DCBE67C435A14FFDFC18264A701A2D6C6FB48EB6178A22013`).
**Topilmalar PO orqali olindi** (ID berilmagan — tartib raqami bilan). Shartlar: faqat lokal; production'ga ulanmaslik; mavjud ma'lumotni o'zgartirmaslik; yangi testlar; yangi funksiya qo'shmaslik.

| # | Topilma | Xulosam | Nima qilindi | Dalil | Holat |
|---|---|---|---|---|---|
| 1 | `payments.ts`: `paidOn` — `2026-02-31`, `2026-04-31` kabi mavjud bo'lmagan sanalar rad etilsin | To'g'ri — `Date.parse` bunday sanani keyingi oyga «o'tkazib» qabul qilardi (DB `date` turi baribir rad etardi, lekin 500 xato bilan) | `isRealDate()`: sana qismlaridan qayta tuziladi va aynan o'sha yil/oy/kun chiqishi shart; xabar «Bunday sana yo'q» | `src/lib/services/payments.ts`; `tests/review6_fixes.test.ts` «fix 1» (3 test: 11 ta noto'g'ri sana, kabisa yili 29-fevral, DB 22008) | TUZATILDI |
| 2 | `009_payments.sql`: bekor qilish sababining DB dagi minimal uzunligi API bilan bir xil (3 belgi) bo'lsin | To'g'ri — API 3 belgi talab qilardi, DB esa 1 belgi | 009 lokal asosiy bazaga qo'llangan, shuning uchun yangi `010_payment_rules.sql`: avval mavjud bekor qilingan to'lovlarni tekshiradi (qisqa sabab bo'lsa — to'xtaydi, hech narsa o'zgarmaydi), keyin `length(btrim(void_reason)) >= 3`; `MIN_VOID_REASON = 3` servisda | `db/migrations/010_payment_rules.sql`; testlar «fix 2» (API, DB — app va egasi rol, API 422) | TUZATILDI |
| 3 | `note` mijozga ko'rinishi biznes talabi bo'yicha aniqlashtirilsin; ichki bo'lsa uzatilmasin | Biznes masalasi — PO dan so'raldi | **PO javoblari (09.11.2026):** izoh — faqat PRINTORA; bekor qilish sababi — mijozga faqat «bekor qilingan» belgisi. `listPayments()` mijoz zonasi uchun `note` va `void_reason` ni SQL da umuman tanlamaydi (ma'lumot bazadan chiqmaydi); formada «Ichki izoh … mijozga ko'rinmaydi», «Bekor qilish sababi (ichki …)» yozuvlari | `src/lib/services/payments.ts`, `src/components/PaymentsPanel.tsx`, `uz-Latn.ts`; testlar «fix 3» va `payments.test.ts` (mijoz kabineti testi yangi qoidaga moslandi) | TUZATILDI |

## Teskari tekshiruvlar
Har bir tuzatish vaqtincha eski holatga qaytarildi: 1) eski `Date.parse` → 2 test yiqildi; 2) DB da eski qoida (>0 belgi) → 1 test yiqildi; 3) izoh va sabab mijozga yuborilsa → 1 test yiqildi. Qaytarilganda 7/7.

## Mavjud ma'lumot
010 lokal asosiy bazaga qo'llandi. 9 ta jadvalning (shu jumladan `payments` — PO demo paytida kiritgan 1 ta to'lov) yozuvlar soni va md5 izi migratsiyadan oldin va keyin bir xil. Production'ga ulanilmadi.

## Eslatma (cheklov)
Izoh va sababni yashirish servis qatlamida (bir xil DB roli ikkala zona uchun ishlatiladi, ustun darajasida RLS yo'q). Mijozga to'lovlarni beradigan boshqa API yo'q; yagona yo'l — `listPayments()`.

## Yangi funksiya
Qo'shilmadi (shart bo'yicha).

## Tekshiruv
`npm run verify` natijasi — `docs/STEP_REPORT_05.md` «Verify» bo'limida.

## ChatGPT qayta tekshiruvi (paket `PRINTORA_v0.1_step4_review12_ChatGPT.zip`, SHA-256 `9E9D33B1D79E7EA1E95A4C9E6F944B6C6478BF73617664BD8DEAF0848DCCF8E0`)
- 1, 2, 3 — **Tuzatilgan (ChatGPT tasdiqladi).**
- Qo'shimcha ko'rib chiqilgan: to'lovni faqat PRINTORA xodimi kiritadi; to'lov aniq buyurtmaga bog'lanadi; qoldiqdan ortiq to'lov rad etiladi; parallel to'lovlarda ortiqcha hisob yo'q; bekor qilingan to'lov tarixda saqlanadi; mijozlar bir-birining moliyaviy ma'lumotini ko'rmaydi; ichki izoh mijoz kabinetiga uzatilmaydi; 010 mavjud ma'lumotni saqlaydi.
- **Eslatma (tavsiya, kelajak uchun):** ichki izohni yashirish hozircha servis darajasida; mijozlar uchun yangi API yaratilsa, DB darajasida ham ustunlarga kirishni cheklash tavsiya etiladi. → Ochiq texnik eslatma (yangi mijoz API qo'shilganda bajariladi).
- ChatGPT testlarni o'zi qayta ishga tushirmagan (ZIP da `node_modules` yo'q) — natija `LOCAL_VERIFY_2026-11-09_review12.txt` asosida: 201/201, ALL PASSED.
- **Yakuniy texnik tavsiya:** «Texnik qabul qilishga tavsiya: HA. PRINTORA v0.1 loyihasining 4-qadami — to'lov kiritish va mijoz qarzdorligini hisoblash — ko'rib chiqilgan talablar doirasida texnik jihatdan qabul qilishga tayyor. … Muhim: bu xulosa lokal demo uchun. Real to'lovlar va production tizimi uchun hali ruxsat emas.»
- 4-qadamni qabul qilish — **PO qarori** (K-22: ChatGPT xulosasi — texnik tavsiya).
