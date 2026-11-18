-- 027_book_formats — A4 or A5 (PO decision 19.11.2026: «A5 tanlasa ham bo'ladigan qilaylik uni ham 2 hil qog'ozda tanlasa
-- bo'lsin.» → «A variant bo'lsin, faqat nechi foiziligini men belgilayman. Shu joyi ham bo'lsin.»).
--   * formats: A4 (the book's own price, 100%) and A5 (a percentage of the A4 price that PRINTORA sets);
--     A5 starts switched off — it is offered to customers only after PRINTORA sets its percentage and switches it on;
--   * every paper type belongs to one format (existing ones → A4); each format has its own default paper;
--   * sheet_share: how much of an A4 sheet one page of the format takes (A5 = 0.5) — for the cost price only;
--   * an order line remembers the format and its percentage at order time; its unit price already includes them.

create table book_formats (
  id           uuid primary key default gen_random_uuid(),
  code         text not null unique check (code in ('A4', 'A5')),
  price_pct    int not null check (price_pct between 10 and 300),
  sheet_share  numeric(4,3) not null check (sheet_share > 0 and sheet_share <= 1),
  is_default   boolean not null default false,
  is_active    boolean not null default true,
  sort         int not null,
  updated_at   timestamptz not null default now(),
  constraint book_formats_default_fixed check (not is_default or (is_active and price_pct = 100))
);
create unique index book_formats_one_default on book_formats(is_default) where is_default;
insert into book_formats(code, price_pct, sheet_share, is_default, is_active, sort) values
  ('A4', 100, 1, true, true, 1),
  ('A5', 100, 0.5, false, false, 2);

alter table book_formats enable row level security;
alter table book_formats force row level security;
create policy book_formats_select on book_formats for select using (app_is_internal() or (app_zone() = 'workspace' and is_active) or current_user = 'printora_migrator');
create policy book_formats_write on book_formats for update using (app_is_internal()) with check (app_is_internal());
grant select on book_formats to printora_app;
grant update (price_pct, is_active, updated_at) on book_formats to printora_app;

alter table paper_types add column format_id uuid references book_formats(id);
update paper_types set format_id = (select id from book_formats where code = 'A4');
alter table paper_types alter column format_id set not null;
alter table paper_types alter column format_id set default null;
drop index paper_types_one_default;
create unique index paper_types_one_default on paper_types(format_id) where is_default;
grant update (format_id) on paper_types to printora_app;

alter table order_items add column format_code text check (format_code in ('A4', 'A5'));
alter table order_items add column format_pct int check (format_pct between 10 and 300);
alter table order_items add constraint order_items_format_complete check ((format_code is null) = (format_pct is null));
