-- 028_format_cover — the cover is added to the book's price by format (PO decision 19.11.2026: «A4 ni tanlasa A3 muqovaning
-- narxini qo'shib hisoblasin. Agar A5 tanlasa A4 muqovaning narxini qo'shib hisoblasin.»).
--   * each format points to a cover service of the price calculator (016): A4 → «A3 muqova», A5 → «A4 muqova";
--   * its price is today's calculator price (price history of 016), added to every copy;
--   * an order line remembers the cover and its price at order time — the unit price already includes it.

alter table book_formats add column cover_item_id uuid references price_items(id);
grant update (cover_item_id) on book_formats to printora_app;
update book_formats f set cover_item_id = (select i.id from price_items i where i.kind = 'COVER' and i.name = 'A3 muqova' limit 1) where f.code = 'A4';
update book_formats f set cover_item_id = (select i.id from price_items i where i.kind = 'COVER' and i.name = 'A4 muqova' limit 1) where f.code = 'A5';

-- the item of a format's cover must be a cover service
create function check_format_cover() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.cover_item_id is not null and (select kind from price_items where id = new.cover_item_id) is distinct from 'COVER' then
    raise exception 'a format cover must be a cover service' using errcode = 'check_violation', constraint = 'book_formats_cover_kind';
  end if;
  return new;
end $$;
revoke all on function check_format_cover() from public;
create trigger book_formats_cover_check before insert or update on book_formats for each row execute function check_format_cover();

alter table order_items add column cover_name text check (cover_name is null or length(cover_name) <= 120);
alter table order_items add column cover_tiyin bigint not null default 0 check (cover_tiyin >= 0);
alter table order_items drop constraint order_items_paper_within_price;
alter table order_items add constraint order_items_extras_within_price check (paper_surcharge_tiyin + cover_tiyin <= unit_price_tiyin);

-- the owner role may write formats too (like every other configuration table; used by setup and tests)
create policy book_formats_migrator on book_formats for all using (current_user = 'printora_migrator') with check (current_user = 'printora_migrator');
