-- 037_public_catalog — PO 27.11.2026: «2. Saytga bitta landing page qilishimiz kerak.» + a design sample (Dribbble ebook
-- landing). The landing page shows the catalog to visitors who are not signed in, so it needs a narrow public view:
--   * only active PRINTORA catalog books (never a customer's own private book, org_id is null);
--   * only what a shop window shows: title, subject, level, pages, the current price per copy;
--   * test and real books never mix (the app passes its mode).

create function public_catalog(p_is_test boolean, p_limit int default 60)
  returns table(id uuid, title text, subject text, level text, pages int, price_tiyin bigint)
  language sql stable security definer set search_path = public, pg_temp as $$
  select b.id, regexp_replace(b.title, '\s*\(TEST\)$', ''), b.subject, b.level, b.pages, b.price_tiyin
    from books b
   where b.is_active and b.org_id is null and b.is_test = p_is_test
   order by b.created_at desc, b.title
   limit least(greatest(coalesce(p_limit, 60), 1), 200)
$$;
revoke all on function public_catalog(boolean, int) from public;
grant execute on function public_catalog(boolean, int) to printora_app;
