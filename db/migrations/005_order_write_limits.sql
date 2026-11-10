-- 005_order_write_limits — review №4 findings K-14, K-15 (ChatGPT, 2026-11-08).

-- K-14: who created the order and through which channel are fixed by the database:
--   customer (workspace): created_by = the current user, placed_via = 'WORKSPACE', own org only;
--   PRINTORA staff (verified internal role): created_by = the current user, placed_via = 'PRINTORA'.
-- The owner role (migrations / test seed only) is allowed explicitly.
drop policy orders_insert on orders;
create policy orders_insert on orders for insert with check (
  current_user = 'printora_migrator'
  or (
    created_by = app_user_id()
    and (
      (app_zone() = 'workspace' and org_id = app_org_id() and placed_via = 'WORKSPACE')
      or (app_is_internal() and placed_via = 'PRINTORA')
    )
  )
);

-- K-15: staff may change only the order status (step 3) and its timestamp — not the
-- organisation, author, channel, total or note. Column-level privilege.
revoke update on orders from printora_app;
grant update (status, updated_at) on orders to printora_app;
