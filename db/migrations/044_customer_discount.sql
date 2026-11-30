-- 044_customer_discount — PO decision 30.11.2026: «Ha, shuni qil» (proposal: a customer's own discount, e.g. 7% for a
-- long-standing school; set by those who manage prices; applied by itself to the customer's orders; shown to them).
--   * organizations.discount_pct: 0 … 50 %;
--   * an order keeps the discount it was placed with (orders.discount_pct) and each line its list price
--     (order_items.list_unit_tiyin) — the line's own price is already the discounted one, so totals, debts, payments
--     and profit stay as they are; a later change of the customer's discount never touches placed orders.

alter table organizations add column discount_pct numeric(5,2) not null default 0 check (discount_pct >= 0 and discount_pct <= 50);
alter table orders add column discount_pct numeric(5,2) not null default 0 check (discount_pct >= 0 and discount_pct <= 50);
alter table order_items add column list_unit_tiyin bigint check (list_unit_tiyin is null or list_unit_tiyin >= unit_price_tiyin);
grant update (discount_pct) on organizations to printora_app;
