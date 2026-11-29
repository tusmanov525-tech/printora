-- 041_page_price_format — PO 29.11.2026 (calculator screenshot): «A4 formatni tanlasa, A5 ga betlar sonini yoza
-- olmaydigan qilish kerak yoki aksi A5 ni tanlasa A4 ga yoza olmasin....»
-- A page price now says which format it is for (A4 / A5 / null = any format). The calculator shows only the page rows
-- of the chosen format. Existing page prices get it from their name («A4 …», «A5 …»); it can be changed in «Narxlar».
-- Covers are not touched: a format already names its cover (028: A4 → A3 cover, A5 → A4 cover).

alter table price_items add column format_code text check (format_code is null or format_code ~ '^A[0-9]$');
update price_items set format_code = substring(btrim(name) from '^(A[0-9])\M') where kind = 'PAGE' and btrim(name) ~ '^A[0-9]\M';
grant update (format_code) on price_items to printora_app;

-- the visitors' calculator (039) gets the format of each page price too
create or replace function public_tariff(p_on date) returns jsonb
  language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(x order by x.page desc, x.kind, x.sort, x.name) from (
        select i.id, i.kind, i.name, i.sort, i.format_code, i.kind = 'PAGE' as page,
               (select p.price_tiyin from price_item_prices p where p.item_id = i.id and p.valid_from <= p_on order by p.valid_from desc limit 1) as price_tiyin
          from price_items i where i.is_active) x where x.price_tiyin is not null), '[]'::jsonb),
    'rules', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'min_copies', r.min_copies, 'discount_percent', r.discount_percent, 'note', r.note) order by r.min_copies)
        from price_rules r where r.is_active), '[]'::jsonb),
    'formats', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'code', f.code, 'cover_item_id', f.cover_item_id, 'is_default', f.is_default) order by f.sort)
        from book_formats f where f.is_active), '[]'::jsonb),
    'papers', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'per_page_tiyin', p.surcharge_per_page_tiyin, 'is_default', p.is_default, 'format_id', p.format_id) order by p.name)
        from paper_types p join book_formats f on f.id = p.format_id where p.is_active and f.is_active), '[]'::jsonb))
$$;
