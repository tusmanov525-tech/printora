-- 060_order_eta — PO 1.12.2026: «Ha, shuni qil» (proposal: tell when an order will be ready — from how fast orders were made
-- lately, how much is in the queue and how big the order is; show it to the customer (cart, order, Telegram); a report of the
-- production speed; orders past their estimate in «Bugungi ishlar»).
--   * orders.eta_date: the estimate written when the order is confirmed (so lateness is measured against what was promised);
--   * production_eta_inputs(): the few numbers the estimate needs — the copies waiting in the queue, the copies made ready in
--     the last 30 days, and the usual hours from placing to confirming. Customers get them too (only these totals, never
--     other customers' orders), for their own kind of data (test / real).

alter table orders add column eta_date date;
grant update (eta_date) on orders to printora_app;

create function production_eta_inputs(p_is_test boolean)
  returns table(queue_copies bigint, ready_copies_30d bigint, confirm_hours numeric)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare t boolean;
begin
  if app_zone() = 'workspace' then
    select is_test into t from organizations where id = app_org_id();
  elsif app_is_internal() then
    t := p_is_test;
  else
    return;
  end if;
  return query
    select
      (select coalesce(sum(i.quantity), 0) from orders o join organizations g on g.id = o.org_id join order_items i on i.order_id = o.id
        where g.is_test = t and o.status in ('CONFIRMED', 'PRINTING'))::bigint,
      (select coalesce(sum(i.quantity), 0) from orders o join organizations g on g.id = o.org_id join order_items i on i.order_id = o.id
        where g.is_test = t and exists (select 1 from order_status_events e where e.order_id = o.id and e.to_status = 'READY' and e.changed_at > now() - interval '30 days'))::bigint,
      (select percentile_cont(0.5) within group (order by extract(epoch from (e.changed_at - o.created_at)) / 3600)
         from orders o join organizations g on g.id = o.org_id join order_status_events e on e.order_id = o.id and e.to_status = 'CONFIRMED'
        where g.is_test = t and e.changed_at > now() - interval '90 days')::numeric;
end $$;
revoke all on function production_eta_inputs(boolean) from public;
grant execute on function production_eta_inputs(boolean) to printora_app;
