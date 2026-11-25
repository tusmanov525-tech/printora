-- 031_production_tasks — the head hands out the work (PO decision 25.11.2026: «Yangi buyurtma kelganda rahbar ishlarni
-- xodimlarga bo'lib bera olish kerak va ularning profilida faqat o'zining ishlari ko'rinishi kerak..... Rahbarda esa ularni
-- tahrirlay olish imkoni bo'lishi kerak...» + «Rahbar tasdiqlasin» + plan approved: «Ha, boshla»).
--   * a task = one stage (PRINT / COVER / BIND / CUT) of one book line, given to one PRINTORA staff member;
--   * ASSIGNED → the worker presses «Bajardim» → DONE → the head approves → APPROVED (the pay is written then, as 030);
--   * the head may give it to someone else or take it back while it is not approved (CANCELLED — kept, never deleted);
--   * only the worker of the task may mark it DONE or take that back; test and real data never mix; staff only.

create table production_tasks (
  id            bigint generated always as identity primary key,
  order_item_id uuid not null references order_items(id),
  order_id      uuid not null references orders(id),
  stage         text not null check (stage in ('PRINT', 'COVER', 'BIND', 'CUT')),
  worker_id     uuid not null references users(id),
  status        text not null default 'ASSIGNED' check (status in ('ASSIGNED', 'DONE', 'APPROVED', 'CANCELLED')),
  assigned_by   uuid not null references users(id),
  assigned_at   timestamptz not null default now(),
  done_at       timestamptz,
  approved_by   uuid references users(id),
  approved_at   timestamptz,
  work_id       bigint references production_work(id),
  cancelled_by  uuid references users(id),
  cancelled_at  timestamptz,
  is_test       boolean not null,
  constraint production_tasks_done_time check (status <> 'DONE' or done_at is not null),
  constraint production_tasks_approved check ((status = 'APPROVED') = (approved_by is not null and approved_at is not null and work_id is not null)),
  constraint production_tasks_cancelled check ((status = 'CANCELLED') = (cancelled_by is not null and cancelled_at is not null))
);
create unique index production_tasks_one_active on production_tasks(order_item_id, stage) where status <> 'CANCELLED';
create index production_tasks_worker_idx on production_tasks(worker_id, is_test, status);
create index production_tasks_order_idx on production_tasks(order_id);

-- the worker must be staff; test/real as the order; only the worker moves ASSIGNED ⇄ DONE; an approved or cancelled task stays so
create function check_production_task() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from internal_roles where user_id = new.worker_id) then
    raise exception 'the worker must be PRINTORA staff' using errcode = 'check_violation', constraint = 'production_tasks_staff_only';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'ASSIGNED' then raise exception 'a task starts as ASSIGNED'; end if;
    if (select g.is_test from orders o join organizations g on g.id = o.org_id where o.id = new.order_id) is distinct from new.is_test
       or (select order_id from order_items where id = new.order_item_id) is distinct from new.order_id then
      raise exception 'task does not match its order' using errcode = 'check_violation', constraint = 'production_tasks_order_match';
    end if;
    return new;
  end if;
  if new.order_item_id <> old.order_item_id or new.order_id <> old.order_id or new.stage <> old.stage or new.is_test <> old.is_test
     or new.assigned_by <> old.assigned_by or new.assigned_at <> old.assigned_at then
    raise exception 'a task keeps its line, stage and who gave it';
  end if;
  if old.status in ('APPROVED', 'CANCELLED') and current_user <> 'printora_migrator'
     and not (old.status = 'APPROVED' and new.status = 'ASSIGNED' and new.work_id is null) then -- the pay was undone: back to work
    raise exception 'an approved or cancelled task cannot change' using errcode = 'check_violation', constraint = 'production_tasks_closed';
  end if;
  -- «Bajardim» only by the worker themself (the head may send a DONE task back, or approve it)
  if old.status = 'ASSIGNED' and new.status = 'DONE'
     and current_user <> 'printora_migrator' and app_user_id() is distinct from new.worker_id then
    raise exception 'only the worker marks the task done' using errcode = 'check_violation', constraint = 'production_tasks_own_only';
  end if;
  return new;
end $$;
revoke all on function check_production_task() from public;
create trigger production_tasks_check before insert or update on production_tasks for each row execute function check_production_task();

alter table production_tasks enable row level security;
alter table production_tasks force row level security;
create policy production_tasks_select on production_tasks for select using (app_is_internal() or current_user = 'printora_migrator');
create policy production_tasks_insert on production_tasks for insert with check (current_user = 'printora_migrator' or (app_is_internal() and assigned_by = app_user_id()));
create policy production_tasks_update on production_tasks for update using (app_is_internal() or current_user = 'printora_migrator') with check (app_is_internal() or current_user = 'printora_migrator');
grant select, insert on production_tasks to printora_app;
grant update (worker_id, status, done_at, approved_by, approved_at, work_id, cancelled_by, cancelled_at) on production_tasks to printora_app;
