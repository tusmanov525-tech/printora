-- 059_supplier_telegram — PO 30.11.2026: «Xarid xabarnomasini yozsa, biraloq ta'minotchiga telegram orqali yuborsa bo'ladimi?
-- Bunda bir necha ta'minotchining telegram raqamini kiritib qo'yilgan bo'ladi.....» → «Ha, qil».
-- A bot cannot write first to a phone number, so a supplier opens a one-time link once; after that an order goes to it
-- with one button and the order keeps when it was sent and by whom.

alter table wh_suppliers
  add column tg_link_code text unique check (tg_link_code is null or tg_link_code ~ '^s_[A-Za-z0-9_-]{16,40}$'),
  add column tg_chat_id   bigint,
  add column tg_linked_at timestamptz;
grant update (tg_link_code) on wh_suppliers to printora_app;

alter table purchase_orders add column sent_at timestamptz, add column sent_by uuid references users(id);
grant update (sent_at, sent_by) on purchase_orders to printora_app;

-- the bot: «/start s_…» from the supplier's own chat links it (the bot runs without a signed-in user)
create function telegram_link_supplier(p_code text, p_chat bigint) returns text
  language plpgsql security definer set search_path = public, pg_temp as $$
declare s record;
begin
  select id, name into s from wh_suppliers where tg_link_code = p_code for update;
  if not found then return null; end if;
  update wh_suppliers set tg_chat_id = p_chat, tg_linked_at = now(), tg_link_code = null where id = s.id;
  insert into audit_log(actor_user_id, org_id, zone, action, entity, entity_id, details)
    values (null, null, 'auth', 'supplier.telegram_link', 'wh_suppliers', s.id::text, '{}'::jsonb);
  return s.name;
end $$;
revoke all on function telegram_link_supplier(text, bigint) from public;
grant execute on function telegram_link_supplier(text, bigint) to printora_app;
