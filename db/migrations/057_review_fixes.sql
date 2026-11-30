-- 057_review_fixes — review 30.11.2026 (PO: «Ha, tekshir»), checks found after 053–056:
--   * attendance (055): in the database too a staff member writes only their own day; a day of someone else only as a
--     correction that names its maker (the app already did so; now a direct write is refused as well);
--   * customer_advances (054/056): a compensation given on a complaint is not voided through the advance — the complaint
--     keeps its decision.

drop policy attendance_insert on attendance;
create policy attendance_insert on attendance for insert with check (
  current_user = 'printora_migrator'
  or (app_is_internal() and (user_id = app_user_id() or corrected_by = app_user_id())));
drop policy attendance_update on attendance;
create policy attendance_update on attendance for update
  using (app_is_internal() or current_user = 'printora_migrator')
  with check (current_user = 'printora_migrator' or (app_is_internal() and (user_id = app_user_id() or corrected_by = app_user_id())));

create function check_advance_void() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.voided_at is not null and old.voided_at is null and exists (select 1 from complaints c where c.advance_id = new.id) then
    raise exception 'a compensation of a complaint is not voided' using errcode = 'check_violation', constraint = 'customer_advances_complaint_credit';
  end if;
  return new;
end $$;
revoke all on function check_advance_void() from public;
create trigger customer_advances_void_check before update of voided_at on customer_advances for each row execute function check_advance_void();
