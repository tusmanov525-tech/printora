-- 042_order_due_date — PO decision 29.11.2026: «Ha, shuni qil» (proposal: «Qachongacha kerak?» on an order — optional;
-- the production queue puts the nearest first, 2 days left = yellow, late = red; the daily report counts them; the
-- customer sees the promised date).
--   * set when the order is placed (by the customer or by PRINTORA), not earlier than that day;
--   * PRINTORA (orders.manage, checked in the app) may change it later — written to the audit log.

alter table orders add column due_date date;
alter table orders add constraint orders_due_date_not_past check (due_date is null or due_date >= (created_at at time zone 'Asia/Tashkent')::date);
grant update (due_date) on orders to printora_app;
create index orders_due_open_idx on orders(due_date) where due_date is not null and status in ('NEW', 'CONFIRMED', 'PRINTING');
