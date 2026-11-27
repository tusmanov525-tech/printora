-- 036_delete_rights — PO decision 27.11.2026: «Xodimlar bo'limining lavozim bo'linmasida huquqlar mavjud. Shuni ham
-- o'zgartirish kerak. Ya'ni faqat ko'rish, tahrirlash, o'chira olish huquqlari bo'lishi kerak.» + plan: «Ha, shunday qil».
-- Rights become a table: a row per section, columns Ko'rish / Tahrirlash / O'chirish. «O'chirish» means cancelling or
-- voiding with a reason (records are never deleted). Until now cancelling went with the edit right; now it is its own:
--   orders.delete       — cancel an order
--   payments.delete     — void a customer payment
--   finance.delete      — void a «Moliya» entry
--   warehouse.delete    — void a warehouse move or a supplier payment
--   payroll.delete      — void a salary payment or a monthly salary
--   production.unassign — take work back from a worker, undo a stage marked done
-- Nobody loses anything: every position that can do it today gets the new right.

alter table staff_positions drop constraint staff_positions_permissions_check;
alter table staff_positions add constraint staff_positions_permissions_check check (permissions <@ array[
  'dashboard.view', 'orders.view', 'orders.manage', 'orders.delete', 'production.view', 'production.manage', 'production.assign', 'production.unassign',
  'books.view', 'books.manage', 'customers.view', 'customers.register', 'payments.manage', 'payments.delete', 'debts.view', 'reports.view',
  'prices.view', 'prices.manage', 'messages.manage', 'finance.view', 'finance.manage', 'finance.delete',
  'warehouse.view', 'warehouse.manage', 'warehouse.delete', 'payroll.view', 'payroll.manage', 'payroll.delete']);

update staff_positions set permissions = (
    select array_agg(distinct p order by p) from unnest(permissions || array_remove(array[
      case when 'orders.manage' = any(permissions) then 'orders.delete' end,
      case when 'payments.manage' = any(permissions) then 'payments.delete' end,
      case when 'finance.manage' = any(permissions) then 'finance.delete' end,
      case when 'warehouse.manage' = any(permissions) then 'warehouse.delete' end,
      case when 'payroll.manage' = any(permissions) then 'payroll.delete' end,
      case when 'production.assign' = any(permissions) then 'production.unassign' end], null)) p),
  updated_at = now()
 where not is_owner;
