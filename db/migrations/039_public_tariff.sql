-- 039_public_tariff — PO 27.11.2026: «Ha, shuni qil» (proposal: a price calculator on the landing page, without signing
-- in — pages, copies, format, paper → the price, the same as the customers' calculator).
-- Visitors get exactly what a signed-in customer's calculator shows: active services with today's price, active
-- discount rules, active formats and paper types (names and per-page surcharges only — no stock, no costs).

create function public_tariff(p_on date) returns jsonb
  language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(x order by x.page desc, x.kind, x.sort, x.name) from (
        select i.id, i.kind, i.name, i.sort, i.kind = 'PAGE' as page,
               (select p.price_tiyin from price_item_prices p where p.item_id = i.id and p.valid_from <= p_on order by p.valid_from desc limit 1) as price_tiyin
          from price_items i where i.is_active) x where x.price_tiyin is not null), '[]'::jsonb),
    'rules', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'min_copies', r.min_copies, 'discount_percent', r.discount_percent, 'note', r.note) order by r.min_copies)
        from price_rules r where r.is_active), '[]'::jsonb),
    'formats', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'code', f.code, 'cover_item_id', f.cover_item_id, 'is_default', f.is_default) order by f.sort)
        from book_formats f where f.is_active), '[]'::jsonb),
    'papers', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'per_page_tiyin', p.surcharge_per_page_tiyin, 'is_default', p.is_default, 'format_id', p.format_id) order by p.name)
        from paper_types p join book_formats f on f.id = p.format_id where p.is_active and f.is_active), '[]'::jsonb))
$$;
revoke all on function public_tariff(date) from public;
grant execute on function public_tariff(date) to printora_app;
