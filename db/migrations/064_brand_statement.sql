-- 064_brand_statement — PO 02.12.2026: «Ha, shuni qil» (proposal: the head of a brand sees the debts and orders of all its
-- branches on one sheet; each branch keeps its own account). A customer user sees the name of a brand only when they are a
-- member of one of its branches; the sheet shows only the branches they are a member of.
create policy brands_member_select on brands for select using (
  app_zone() = 'workspace'
  and exists (select 1 from organizations g join memberships m on m.org_id = g.id where g.brand_id = brands.id and m.user_id = app_user_id()));
