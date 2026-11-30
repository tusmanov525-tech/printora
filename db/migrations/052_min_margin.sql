-- 052_min_margin — PO 30.11.2026: «Ha, shuni qil» (proposal: a «Narxlarni tekshirish» page — each book's price against its
-- cost today (materials at the latest purchase price + production pay), books with a thin margin or a loss, and a suggested
-- price; the evening report warns when books fall below the line). The line (the wanted profit, %) is kept here.
alter table site_settings add column min_margin_pct numeric(5,2) not null default 25 check (min_margin_pct >= 0 and min_margin_pct <= 90);
grant update (min_margin_pct) on site_settings to printora_app;
