# Lokal o'rnatish

Talablar: Node.js 20+ (tavsiya 22), PostgreSQL 16.

```bash
npm ci
cp .env.example .env          # parollarni o'zgartiring; DB_ADMIN_URL — lokal superuser
npm run db:setup              # printora_migrator va printora_app rollari, printora va printora_test bazalari
npm run db:migrate            # asosiy baza
npm run db:migrate -- --test  # test bazasi
npm run db:seed               # faqat TEST ma'lumotlar
npm run dev                   # http://localhost:3000
```

## Ma'lumotlar bazasi rollari (D-24, SEC-01, SEC-08)
| Rol | Vazifa |
|---|---|
| `postgres` (superuser) | Faqat `db:setup` — rollar va bazalarni yaratish |
| `printora_migrator` | Jadvallar egasi; faqat migratsiya. Dastur ishlaganda ishlatilmaydi |
| `printora_app` | Dastur ishlaydigan rol: superuser emas, jadval egasi emas, BYPASSRLS yo'q |

Ichki (`printora_internal`) alohida DB roli v0.1 da yo'q, chunki o'quv jadvallari hali yo'q (SEC-08 LMS bosqichida qo'llanadi).
