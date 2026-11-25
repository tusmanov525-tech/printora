-- 032_production_assign — PO decision 25.11.2026: «Ha, qolsin (A)». Question was: should the «Ishchi xodim» keep the
-- «Bosmaga berish» / «Tayyor» buttons (production.manage)? Yes — and giving out work, marking stages done and approving
-- (which writes pay, 030/031) becomes its own right «production.assign» («Ish taqsimlash»).
--   * should «Rahbar» hand out work too? PO first «Yo'q, faqat boshliq», then corrected: «Rahbar boshqalarga ish bo'lib
--     beradigan bo'lsin. Yuqorida men adashib ketdim....» → «Rahbar» and «Ishlab chiqarish bo‘limi boshlig‘i» get it,
--     «Ishchi xodim» does not; the Owner has every right anyway. Anyone (Rahbar too) may be given work and get a share (030);
--   * the Owner can switch it on or off for any position in «Lavozimlar».

alter table staff_positions drop constraint staff_positions_permissions_check;
alter table staff_positions add constraint staff_positions_permissions_check check (permissions <@ array[
  'dashboard.view', 'orders.view', 'orders.manage', 'production.view', 'production.manage', 'production.assign', 'books.view', 'books.manage',
  'customers.view', 'customers.register', 'payments.manage', 'debts.view', 'reports.view', 'prices.view', 'prices.manage',
  'messages.manage', 'finance.view', 'finance.manage', 'warehouse.view', 'warehouse.manage', 'payroll.view', 'payroll.manage']);

update staff_positions
   set permissions = array_append(permissions, 'production.assign'), updated_at = now()
 where not is_owner and (code = 'MANAGER' or (code is null and name = 'Ishlab chiqarish bo‘limi boshlig‘i'))
   and not 'production.assign' = any(permissions);
