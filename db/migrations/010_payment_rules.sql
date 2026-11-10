-- 010_payment_rules — ChatGPT review of step 4 (#2): the database requires the same minimum void reason
-- as the API: at least 3 characters after trimming (src/lib/services/payments.ts MIN_VOID_REASON).
-- 009 is already applied, so the rule is tightened here. No existing row is changed: if any voided payment
-- has a shorter reason the migration stops (nothing applied) and the row must be reviewed by a person.

do $$
declare n int;
begin
  select count(*) into n from payments where voided_at is not null and length(btrim(void_reason)) < 3;
  if n > 0 then
    raise exception '010: % voided payment(s) have a reason shorter than 3 characters — review them before applying', n;
  end if;
end $$;

alter table payments drop constraint payments_void_complete;
-- coalesce(): a CHECK evaluating to NULL counts as passed, so NULL must become FALSE explicitly (see 009)
alter table payments add constraint payments_void_complete check (coalesce(
  (voided_at is null and voided_by is null and void_reason is null)
  or (voided_at is not null and voided_by is not null and length(btrim(void_reason)) >= 3 and length(void_reason) <= 500),
  false));
