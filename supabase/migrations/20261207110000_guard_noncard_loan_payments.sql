-- #649 M4b candidate. Add explicit non-card loan payment identity and guards.
-- No data rewrite, new privilege or authorization bypass. Do not apply to
-- production before native compatibility and hosted recovery acceptance.
begin;

alter table private.rheomiq_transactions
  drop constraint if exists rheomiq_transactions_event_kind_check;
alter table private.rheomiq_transactions
  add constraint rheomiq_transactions_event_kind_check
  check (event_kind in (
    'expense','income','transfer','saving_cash_offset','withdrawal','refund',
    'lending','repayment','lending_writeoff','card_purchase','card_payment','loan_payment','reconciliation','split'
  ));

-- BEGIN M4B ISOLATED LOCAL POSTGRES HELPERS
-- Reuse the canonical cent primitive; no monetary rounding into new bookings.
create or replace function private.rheomiq_loan_cents(p_value jsonb)
returns numeric language plpgsql security invoker set search_path='' as $$
begin
  perform private.rheomiq_require_changed_money_cents(p_value);
  return round((p_value::text)::numeric*100);
end;
$$;

create or replace function private.rheomiq_loan_date(p_value jsonb)
returns date language plpgsql security invoker set search_path='' as $$
declare v_text text; v_date date;
begin
  if jsonb_typeof(p_value) is distinct from 'string' then
    raise exception using errcode='22023',message='INVALID_LOAN_DATE';
  end if;
  v_text:=p_value#>>'{}';
  if v_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or left(v_text,4)='0000' then
    raise exception using errcode='22023',message='INVALID_LOAN_DATE';
  end if;
  begin
    v_date:=v_text::date;
  exception when invalid_datetime_format or datetime_field_overflow then
    raise exception using errcode='22023',message='INVALID_LOAN_DATE';
  end;
  return v_date;
end;
$$;

create or replace function private.rheomiq_effective_liability_loans(p_seed jsonb,p_state jsonb)
returns setof jsonb language sql stable security invoker set search_path='' as $$
  select coalesce((p_state->'loanOverrides')->(seed.value->>'id'),seed.value)
  from jsonb_array_elements(coalesce(p_seed->'loans','[]'::jsonb)) seed(value)
  union all
  select value from jsonb_array_elements(coalesce(p_state->'customLoans','[]'::jsonb));
$$;

create or replace function private.rheomiq_is_external_loan(p_loan jsonb)
returns boolean language sql immutable security invoker set search_path='' as $$
  select coalesce(p_loan->>'accountingMode'='liability-repayment'
    and coalesce(p_loan->>'kind','')<>'self-loan'
    and coalesce(p_loan->>'source','')<>'self-loan'
    and concat_ws(' ',p_loan->>'name',p_loan->>'provider') !~* '(^|[^A-Za-z0-9_])HELP($|[^A-Za-z0-9_])|ΒΟΗΘΕΙΑ',false);
$$;

-- Event-only defense at the relational writer. The authorized public entry
-- points also check the effective loan/account references and dated evidence.
create or replace function private.rheomiq_guard_loan_event_shape(p_state jsonb)
returns void language plpgsql security invoker set search_path='' as $$
declare
  v_event jsonb; v_allocation jsonb; v_leg jsonb;
  v_gross numeric; v_principal numeric; v_interest numeric; v_fee numeric;
  v_count numeric; v_name text;
begin
  if jsonb_typeof(p_state) is distinct from 'object'
     or (p_state ? 'events' and jsonb_typeof(p_state->'events') is distinct from 'array') then
    raise exception using errcode='22023',message='INVALID_LOAN_PAYMENT_STATE';
  end if;
  for v_event in
    select value from jsonb_array_elements(coalesce(p_state->'events','[]'::jsonb))
    where value->>'kind'='loan_payment' or value ? 'loanAllocation'
  loop
    if v_event->>'kind' is distinct from 'loan_payment' then
      raise exception using errcode='22023',message='LOAN_ALLOCATION_WRONG_KIND';
    end if;
    v_allocation:=v_event->'loanAllocation';
    if jsonb_typeof(v_allocation) is distinct from 'object' then
      raise exception using errcode='22023',message='INVALID_LOAN_ALLOCATION';
    end if;
    if (select count(*) from jsonb_object_keys(v_allocation))<>3
       or not (v_allocation ?& array['principal','interest','fee']) then
      raise exception using errcode='22023',message='INVALID_LOAN_ALLOCATION';
    end if;
    v_gross:=private.rheomiq_loan_cents(v_event->'amount');
    v_principal:=private.rheomiq_loan_cents(v_allocation->'principal');
    v_interest:=private.rheomiq_loan_cents(v_allocation->'interest');
    v_fee:=private.rheomiq_loan_cents(v_allocation->'fee');
    perform private.rheomiq_loan_date(v_event->'date');
    if v_gross<=0 or v_principal<0 or v_interest<0 or v_fee<0
       or v_gross<>v_principal+v_interest+v_fee
       or jsonb_typeof(v_event->'id') is distinct from 'string'
       or nullif(btrim(v_event->>'id'),'') is null
       or jsonb_typeof(v_event->'loanId') is distinct from 'string'
       or nullif(btrim(v_event->>'loanId'),'') is null
       or jsonb_typeof(v_event->'accountId') is distinct from 'string'
       or nullif(btrim(v_event->>'accountId'),'') is null
       or v_event->>'accountId'='credit-card'
       or (v_interest+v_fee>0 and (jsonb_typeof(v_event->'category') is distinct from 'string' or nullif(btrim(v_event->>'category'),'') is null))
       or jsonb_typeof(v_event->'installmentCount') is distinct from 'number'
       or v_event ?| array['fromAccountId','toAccountId','cardId','statementId','recurringId','person','counterpartyId','expectedReturnDate','funding','parts','feeForEventId','sharedPurchaseGroupId','repaymentForEventId','savingSource'] then
      raise exception using errcode='22023',message='INVALID_LOAN_PAYMENT';
    end if;
    v_count:=(v_event->>'installmentCount')::numeric;
    if v_count<0 or v_count>100000 or v_count<>trunc(v_count) then
      raise exception using errcode='22023',message='INVALID_LOAN_INSTALLMENT_COUNT';
    end if;
    foreach v_name in array array['savingAmount','receivableDelta','creditDelta'] loop
      if v_event ? v_name then
        if private.rheomiq_loan_cents(v_event->v_name)<>0 or (v_event->>v_name)::numeric<>0 then
          raise exception using errcode='22023',message='INVALID_LOAN_PAYMENT_DELTA';
        end if;
      end if;
    end loop;
    if jsonb_typeof(v_event->'legs') is distinct from 'array' then
      raise exception using errcode='22023',message='INVALID_LOAN_PAYMENT_LEGS';
    end if;
    if jsonb_array_length(v_event->'legs')<>1 then
      raise exception using errcode='22023',message='INVALID_LOAN_PAYMENT_LEGS';
    end if;
    v_leg:=v_event#>'{legs,0}';
    if v_leg->'accountId' is distinct from v_event->'accountId'
       or private.rheomiq_loan_cents(v_leg->'amount')<>-v_gross then
      raise exception using errcode='22023',message='INVALID_LOAN_PAYMENT_LEGS';
    end if;
  end loop;
end;
$$;

create or replace function private.rheomiq_loan_anchored_evidence(p_event jsonb)
returns jsonb language sql immutable security invoker set search_path='' as $$
  select jsonb_build_array(p_event->'kind',p_event->'loanId',p_event->'date',
    p_event->'amount',p_event->'accountId',p_event->'fromAccountId',p_event->'toAccountId',p_event->'legs',
    p_event#>'{loanAllocation,principal}',p_event#>'{loanAllocation,interest}',p_event#>'{loanAllocation,fee}',p_event->'installmentCount');
$$;

-- p_previous is supplied only by ordinary revisioned saves. Import and trusted
-- undo/redo validate the target snapshot but are not ordinary in-place edits.
create or replace function private.rheomiq_guard_loan_liability(p_seed jsonb,p_previous jsonb,p_next jsonb)
returns void language plpgsql security invoker set search_path='' as $$
declare
  v_event jsonb; v_old jsonb; v_loan jsonb; v_anchor jsonb;
  v_count bigint; v_principal numeric; v_total numeric; v_date date; v_row record;
  v_history jsonb; v_next_history jsonb; v_entry jsonb; v_new_loan jsonb; v_reverified text[]:='{}';
  v_installments numeric; v_baseline_count numeric; v_baseline_amount numeric; v_completed numeric; v_gross numeric;
begin
  perform private.rheomiq_guard_loan_event_shape(p_next);
  for v_event in
    select value from jsonb_array_elements(coalesce(p_next->'events','[]'::jsonb))
    where value->>'kind'='loan_payment'
  loop
    select count(*) into v_count from private.rheomiq_effective_liability_loans(p_seed,p_next) loan(value)
      where loan.value->>'id'=v_event->>'loanId' and private.rheomiq_is_external_loan(loan.value);
    if v_count<>1 or (select count(*) from private.rheomiq_effective_liability_loans(p_seed,p_next) loan(value)
       where loan.value->>'id'=v_event->>'loanId')<>1 then
      raise exception using errcode='22023',message='INVALID_LOAN_PAYMENT_REFERENCE';
    end if;
    if not exists(
      select 1 from (
        select (seed.value||coalesce((p_next#>'{settings,accountOverrides}')->(seed.value->>'id'),'{}'::jsonb))
          ||jsonb_build_object('id',seed.value->'id') item
        from jsonb_array_elements(coalesce(p_seed->'accounts','[]'::jsonb)) seed(value)
        union all select custom.value from jsonb_array_elements(coalesce(p_next#>'{settings,customAccounts}','[]'::jsonb)) custom(value)
          where not exists(select 1 from jsonb_array_elements(coalesce(p_seed->'accounts','[]'::jsonb)) seed(value)
            where seed.value->>'id'=custom.value->>'id')
      ) accounts where item->>'id'=v_event->>'accountId' and coalesce(item->>'kind','')<>'credit'
    ) then
      raise exception using errcode='22023',message='INVALID_LOAN_PAYMENT_ACCOUNT';
    end if;
  end loop;
  -- The existing gross schedule and confirmed completed-count are independent
  -- of principal evidence. Completed counts cannot exceed the confirmed count;
  -- actual gross cash may exceed the preset without rewriting its terms.
  -- Unchanged legacy-only loans do not acquire a new historical precision gate.
  for v_loan in select value from private.rheomiq_effective_liability_loans(p_seed,p_next) loan(value)
    where exists(select 1 from jsonb_array_elements(coalesce(p_next->'events','[]'::jsonb)) e(value)
      where e.value->>'kind'='loan_payment' and e.value->>'loanId'=loan.value->>'id')
  loop
    if jsonb_typeof(v_loan->'installments') is distinct from 'number'
       or jsonb_typeof(v_loan->'installment') is distinct from 'number'
       or jsonb_typeof(v_loan->'total') is distinct from 'number' then
      raise exception using errcode='22023',message='INVALID_LOAN_PRESET';
    end if;
    v_installments:=(v_loan->>'installments')::numeric;
    if v_installments<1 or v_installments>100000 or v_installments<>trunc(v_installments)
       or (v_loan->>'installment')::numeric<=0 or (v_loan->>'total')::numeric<=0 then
      raise exception using errcode='22023',message='INVALID_LOAN_PRESET';
    end if;
    v_baseline_count:=least(v_installments,coalesce((v_loan->>'paidCount')::numeric,0)
      +coalesce((p_next->'loanExtra'->>(v_loan->>'id'))::numeric,0));
    v_baseline_amount:=coalesce((v_loan->>'legacyPaidAmount')::numeric,
      round(v_baseline_count*(v_loan->>'installment')::numeric*100)/100);
    select v_baseline_count+coalesce(sum(case when value->>'kind'='loan_payment'
        then (value->>'installmentCount')::numeric
        when jsonb_typeof(value->'installmentCount')='number' then
          case when (value->>'installmentCount')::numeric>0
            and (value->>'installmentCount')::numeric=trunc((value->>'installmentCount')::numeric)
            then (value->>'installmentCount')::numeric else 1 end
        else 1 end),0),
      round((v_baseline_amount+coalesce(sum(greatest(0,(value->>'amount')::numeric)),0))*100)
    into v_completed,v_gross
    from jsonb_array_elements(coalesce(p_next->'events','[]'::jsonb))
    where value->>'loanId'=v_loan->>'id';
    if v_completed<0 or v_completed<>trunc(v_completed) or v_completed>v_installments
       or abs(v_gross)>9007199254740991 then
      raise exception using errcode='22023',message='LOAN_PRESET_EXCEEDED';
    end if;
  end loop;
  for v_loan in select value from private.rheomiq_effective_liability_loans(p_seed,p_next) loan(value)
    where value ? 'principalBaseline' or value ? 'principalEvidenceHistory'
  loop
    v_anchor:=v_loan->'principalBaseline';
    if v_loan ? 'principalEvidenceHistory' then
      v_history:=v_loan->'principalEvidenceHistory';
      if jsonb_typeof(v_history) is distinct from 'array' then
        raise exception using errcode='22023',message='INVALID_LOAN_PRINCIPAL_HISTORY';
      end if;
      if jsonb_array_length(v_history)>1000 then
        raise exception using errcode='22023',message='INVALID_LOAN_PRINCIPAL_HISTORY';
      end if;
      for v_entry in select value from jsonb_array_elements(v_history) loop
        if jsonb_typeof(v_entry) is distinct from 'object' then
          raise exception using errcode='22023',message='INVALID_LOAN_PRINCIPAL_HISTORY';
        end if;
        if (select count(*) from jsonb_object_keys(v_entry))<>3
           or not (v_entry ?& array['date','principal','reason'])
           or jsonb_typeof(v_entry->'reason') is distinct from 'string'
           or (v_entry->>'reason') !~ '[^[:space:]]'
           or char_length(v_entry->>'reason')>500
           or private.rheomiq_loan_cents(v_entry->'principal')<0 then
          raise exception using errcode='22023',message='INVALID_LOAN_PRINCIPAL_HISTORY';
        end if;
        perform private.rheomiq_loan_date(v_entry->'date');
      end loop;
    end if;
    if not private.rheomiq_is_external_loan(v_loan)
       or jsonb_typeof(v_anchor) is distinct from 'object'
       or nullif(btrim(v_loan->>'id'),'') is null
       or (select count(*) from private.rheomiq_effective_liability_loans(p_seed,p_next) loan(value)
           where loan.value->>'id'=v_loan->>'id')<>1 then
      raise exception using errcode='22023',message='INVALID_LOAN_PRINCIPAL_BASELINE';
    end if;
    if (select count(*) from jsonb_object_keys(v_anchor))<>2 then
      raise exception using errcode='22023',message='INVALID_LOAN_PRINCIPAL_BASELINE';
    end if;
    v_date:=private.rheomiq_loan_date(v_anchor->'date');
    v_principal:=private.rheomiq_loan_cents(v_anchor->'principal');
    select coalesce(sum(private.rheomiq_loan_cents(value#>'{loanAllocation,principal}')),0) into v_total
    from jsonb_array_elements(coalesce(p_next->'events','[]'::jsonb))
    where value->>'kind'='loan_payment' and value->>'loanId'=v_loan->>'id'
      and value->>'date'>v_anchor->>'date';
    if v_principal<0 or v_total>v_principal then
      raise exception using errcode='22023',message='LOAN_PRINCIPAL_EXCEEDED';
    end if;
  end loop;
  if p_previous is null then return; end if;
  if exists(
    select 1 from private.rheomiq_effective_liability_loans(p_seed,p_previous) old_loan(value)
    join private.rheomiq_effective_liability_loans(p_seed,p_next) new_loan(value)
      on old_loan.value->>'id'=new_loan.value->>'id'
    where private.rheomiq_is_external_loan(old_loan.value) is distinct from private.rheomiq_is_external_loan(new_loan.value)
      and exists(select 1 from jsonb_array_elements(coalesce(p_previous->'events','[]'::jsonb)) e(value)
        where e.value->>'loanId'=old_loan.value->>'id')
  ) then raise exception using errcode='22023',message='LOAN_PAYMENT_MODE_CHANGE'; end if;
  if exists(select 1 from private.rheomiq_effective_liability_loans(p_seed,p_next) loan(value)
    where jsonb_array_length(coalesce(loan.value->'principalEvidenceHistory','[]'::jsonb))>0
      and not exists(select 1 from private.rheomiq_effective_liability_loans(p_seed,p_previous) old(value)
        where old.value->>'id'=loan.value->>'id' and old.value ? 'principalBaseline')) then
    raise exception using errcode='22023',message='LOAN_PRINCIPAL_REVERIFICATION_REQUIRED';
  end if;
  for v_loan in select value from private.rheomiq_effective_liability_loans(p_seed,p_previous) loan(value)
    where value ? 'principalBaseline'
  loop
    select value into v_new_loan from private.rheomiq_effective_liability_loans(p_seed,p_next) loan(value)
      where loan.value->>'id'=v_loan->>'id';
    v_history:=coalesce(v_loan->'principalEvidenceHistory','[]'::jsonb);
    v_next_history:=coalesce(v_new_loan->'principalEvidenceHistory','[]'::jsonb);
    if v_new_loan is null or not (v_new_loan ? 'principalBaseline') then
      raise exception using errcode='22023',message='LOAN_PRINCIPAL_REVERIFICATION_REQUIRED';
    end if;
    if v_new_loan->'principalBaseline'=v_loan->'principalBaseline' then
      if v_history is distinct from v_next_history then
        raise exception using errcode='22023',message='LOAN_PRINCIPAL_REVERIFICATION_REQUIRED';
      end if;
    else
      if jsonb_array_length(v_next_history)<>jsonb_array_length(v_history)+1
        or (v_next_history - (jsonb_array_length(v_next_history)-1)) is distinct from v_history
        or ((v_next_history->(-1))-'reason') is distinct from (v_loan->'principalBaseline') then
        raise exception using errcode='22023',message='LOAN_PRINCIPAL_REVERIFICATION_REQUIRED';
      end if;
      v_reverified:=array_append(v_reverified,v_loan->>'id');
    end if;
  end loop;
  for v_row in
    select old.value previous_event,new.value next_event
    from jsonb_array_elements(coalesce(p_previous->'events','[]'::jsonb)) old(value)
    full join jsonb_array_elements(coalesce(p_next->'events','[]'::jsonb)) new(value)
      on old.value->>'id'=new.value->>'id'
    where old.value ? 'loanId' or new.value ? 'loanId'
       or old.value->>'kind'='loan_payment' or new.value->>'kind'='loan_payment'
  loop
    v_old:=v_row.previous_event;
    v_event:=v_row.next_event;
    if ((v_old->>'loanId')=any(v_reverified) or (v_event->>'loanId')=any(v_reverified))
      and (v_old is null or v_event is null or
        private.rheomiq_loan_anchored_evidence(v_old) is distinct from private.rheomiq_loan_anchored_evidence(v_event)) then
      raise exception using errcode='22023',message='LOAN_PRINCIPAL_REVERIFICATION_SEPARATE_PAYMENT';
    end if;
    if v_old is not null and v_event is not null
       and (v_old->>'kind'='loan_payment' or v_event->>'kind'='loan_payment')
       and (v_old->'kind' is distinct from v_event->'kind' or v_old->'loanId' is distinct from v_event->'loanId') then
      raise exception using errcode='22023',message='LOAN_PAYMENT_IDENTITY_CHANGE';
    end if;
    if v_old is not null and v_event is not null and v_old->'loanId' is distinct from v_event->'loanId'
       and (exists(select 1 from private.rheomiq_effective_liability_loans(p_seed,p_previous) loan(value)
         where loan.value->>'id'=v_old->>'loanId' and private.rheomiq_is_external_loan(loan.value))
       or exists(select 1 from private.rheomiq_effective_liability_loans(p_seed,p_next) loan(value)
         where loan.value->>'id'=v_event->>'loanId' and private.rheomiq_is_external_loan(loan.value))) then
      raise exception using errcode='22023',message='LOAN_PAYMENT_IDENTITY_CHANGE';
    end if;
    if v_event is not null and v_event->>'kind'<>'loan_payment'
       and exists(select 1 from private.rheomiq_effective_liability_loans(p_seed,p_next) loan(value)
         where loan.value->>'id'=v_event->>'loanId' and private.rheomiq_is_external_loan(loan.value))
       and (v_old is null or private.rheomiq_loan_anchored_evidence(v_old) is distinct from private.rheomiq_loan_anchored_evidence(v_event)) then
      raise exception using errcode='22023',message='EXPLICIT_LOAN_ALLOCATION_REQUIRED';
    end if;
    if v_event->>'kind'='card_payment' and nullif(v_event->>'loanId','') is not null
       and nullif(v_event->>'cardId','') is null and v_old is distinct from v_event then
      raise exception using errcode='22023',message='GENERIC_LOAN_CARD_PAYMENT_FORBIDDEN';
    end if;
    if exists(select 1 from private.rheomiq_effective_liability_loans(p_seed,p_previous) loan(value)
      where loan.value ? 'principalBaseline'
        and ((loan.value->>'id'=v_old->>'loanId' and v_old->>'date'<=loan.value#>>'{principalBaseline,date}')
          or (loan.value->>'id'=v_event->>'loanId' and v_event->>'date'<=loan.value#>>'{principalBaseline,date}')))
       and (v_old is null or v_event is null or
         private.rheomiq_loan_anchored_evidence(v_old) is distinct from private.rheomiq_loan_anchored_evidence(v_event)) then
      raise exception using errcode='22023',message='LOAN_PRINCIPAL_REVERIFICATION_REQUIRED';
    end if;
  end loop;
end;
$$;

revoke all on function private.rheomiq_loan_cents(jsonb) from public,anon;
revoke all on function private.rheomiq_loan_date(jsonb) from public,anon;
revoke all on function private.rheomiq_effective_liability_loans(jsonb,jsonb) from public,anon;
revoke all on function private.rheomiq_is_external_loan(jsonb) from public,anon;
revoke all on function private.rheomiq_guard_loan_event_shape(jsonb) from public,anon;
revoke all on function private.rheomiq_loan_anchored_evidence(jsonb) from public,anon;
revoke all on function private.rheomiq_guard_loan_liability(jsonb,jsonb,jsonb) from public,anon;
grant execute on function private.rheomiq_loan_cents(jsonb) to authenticated,service_role;
grant execute on function private.rheomiq_loan_date(jsonb) to authenticated,service_role;
grant execute on function private.rheomiq_effective_liability_loans(jsonb,jsonb) to authenticated,service_role;
grant execute on function private.rheomiq_is_external_loan(jsonb) to authenticated,service_role;
grant execute on function private.rheomiq_guard_loan_event_shape(jsonb) to authenticated,service_role;
grant execute on function private.rheomiq_loan_anchored_evidence(jsonb) to authenticated,service_role;
grant execute on function private.rheomiq_guard_loan_liability(jsonb,jsonb,jsonb) to authenticated,service_role;
-- END M4B ISOLATED LOCAL POSTGRES HELPERS


create or replace function private.rheomiq_ledger_apply_state(p_owner uuid, p_state jsonb)
returns void
language plpgsql
security invoker
set search_path = private, public
as $$
declare
  v_roundtrip jsonb;
begin
  if p_owner is null or p_state is null or jsonb_typeof(p_state) <> 'object' then
    raise exception using errcode='22023', message='INVALID_DATA';
  end if;

  -- All existing revision-locked save, import and history restore callers
  -- pass this same relational writer before any ledger mutation.
  perform private.rheomiq_guard_shared_purchase_groups(
    (select jsonb_build_object('events',coalesce(jsonb_agg(t.payload),'[]'::jsonb))
     from private.rheomiq_transactions t where t.owner_user_id=p_owner),
    p_state
  );

  perform private.rheomiq_guard_loan_event_shape(p_state);

  delete from private.rheomiq_transaction_legs where owner_user_id=p_owner;
  delete from private.rheomiq_transactions where owner_user_id=p_owner;
  delete from private.rheomiq_credit_statements where owner_user_id=p_owner;
  delete from private.rheomiq_budgets where owner_user_id=p_owner;
  delete from private.rheomiq_recurring where owner_user_id=p_owner;
  delete from private.rheomiq_scheduled where owner_user_id=p_owner;
  delete from private.rheomiq_cards where owner_user_id=p_owner;
  delete from private.rheomiq_accounts where owner_user_id=p_owner;

  with account_ids as (
    select k.account_id
    from jsonb_object_keys(coalesce(p_state#>'{settings,accountNames}','{}'::jsonb)) as k(account_id)
    union
    select nullif(l.value->>'accountId','')
    from jsonb_array_elements(coalesce(p_state->'events','[]'::jsonb)) e(value)
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(e.value->'legs')='array' then e.value->'legs' else '[]'::jsonb end
    ) l(value)
    union
    select nullif(r.value->>'accountId','')
    from jsonb_array_elements(coalesce(p_state->'recurringCustom','[]'::jsonb)) r(value)
    union
    select nullif(s.value->>'accountId','')
    from jsonb_array_elements(coalesce(p_state->'scheduled','[]'::jsonb)) s(value)
    union
    select nullif(s.value->>'fromAccountId','')
    from jsonb_array_elements(coalesce(p_state->'scheduled','[]'::jsonb)) s(value)
    union
    select nullif(s.value->>'toAccountId','')
    from jsonb_array_elements(coalesce(p_state->'scheduled','[]'::jsonb)) s(value)
    union
    select nullif(p_state#>>'{settings,defaultExpenseAccount}','')
    union
    select nullif(p_state#>>'{settings,defaultIncomeAccount}','')
    union
    select nullif(p_state#>>'{settings,defaultLoanAccount}','')
  ),
  clean as (
    select distinct account_id
    from account_ids
    where account_id is not null
      and account_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$'
  ),
  ranked as (
    select account_id, row_number() over(order by account_id)::integer - 1 as sort_index
    from clean
  ),
  detailed as (
    select
      r.account_id,
      r.sort_index,
      coalesce(
        p_state#>>array['settings','accountNames',r.account_id],
        r.account_id
      ) as display_name,
      coalesce(
        ((p_state#>'{settings,accountOverrides}')->r.account_id)->>'kind',
        case
          when r.account_id='credit-card' then 'credit'
          when r.account_id='cash' then 'cash'
          when r.account_id ilike '%saving%' then 'savings'
          else 'bank'
        end
      ) as account_kind,
      coalesce(
        ((p_state#>'{settings,accountOverrides}')->r.account_id)->>'providerId',
        ((p_state#>'{settings,accountOverrides}')->r.account_id)->>'provider'
      ) as provider_id,
      coalesce((p_state#>'{settings,accountOverrides}')->r.account_id,
        jsonb_build_object(
          'id', r.account_id,
          'name', coalesce(p_state#>>array['settings','accountNames',r.account_id], r.account_id),
          'kind', case
            when r.account_id='credit-card' then 'credit'
            when r.account_id='cash' then 'cash'
            when r.account_id ilike '%saving%' then 'savings'
            else 'bank'
          end
        )
      ) as payload
    from ranked r
  )
  insert into private.rheomiq_accounts(
    owner_user_id,account_id,sort_index,display_name,account_kind,provider_id,excluded_from_available,payload
  )
  select
    p_owner,
    d.account_id,
    d.sort_index,
    d.display_name,
    d.account_kind,
    d.provider_id,
    coalesce(p_state#>'{settings,excludedFromAvailable}','[]'::jsonb) ? d.account_id,
    d.payload
  from detailed d;

  insert into private.rheomiq_cards(
    owner_user_id,card_id,sort_index,is_deleted,card_kind,bank_id,active,payload
  )
  select
    p_owner,
    c.value->>'id',
    c.ordinality::integer-1,
    false,
    c.value->>'kind',
    nullif(c.value->>'bankId',''),
    case when c.value ? 'active' then (c.value->>'active')::boolean else true end,
    c.value
  from jsonb_array_elements(coalesce(p_state->'cards','[]'::jsonb)) with ordinality c(value,ordinality);

  insert into private.rheomiq_cards(
    owner_user_id,card_id,sort_index,is_deleted,card_kind,bank_id,active,payload
  )
  select
    p_owner,
    c.value->>'id',
    c.ordinality::integer-1,
    true,
    c.value->>'kind',
    null,
    false,
    c.value
  from jsonb_array_elements(coalesce(p_state->'deletedCards','[]'::jsonb)) with ordinality c(value,ordinality);

  insert into private.rheomiq_credit_statements(
    owner_user_id,statement_id,sort_index,card_id,open_date,close_date,due_date,payload
  )
  select
    p_owner,
    s.value->>'id',
    s.ordinality::integer-1,
    s.value->>'cardId',
    (s.value->>'openDate')::date,
    (s.value->>'closeDate')::date,
    (s.value->>'dueDate')::date,
    s.value
  from jsonb_array_elements(coalesce(p_state->'creditStatements','[]'::jsonb)) with ordinality s(value,ordinality);

  insert into private.rheomiq_transactions(
    owner_user_id,event_id,sort_index,event_date,event_kind,amount,card_id,statement_id,recurring_id,category,subcategory,payload
  )
  select
    p_owner,
    e.value->>'id',
    e.ordinality::integer-1,
    (e.value->>'date')::date,
    e.value->>'kind',
    (e.value->>'amount')::numeric,
    nullif(e.value->>'cardId',''),
    nullif(e.value->>'statementId',''),
    nullif(e.value->>'recurringId',''),
    nullif(e.value->>'category',''),
    nullif(e.value->>'subcategory',''),
    e.value - 'legs'
  from jsonb_array_elements(coalesce(p_state->'events','[]'::jsonb)) with ordinality e(value,ordinality);

  insert into private.rheomiq_transaction_legs(owner_user_id,event_id,leg_index,account_id,amount)
  select
    p_owner,
    e.value->>'id',
    l.ordinality::integer-1,
    l.value->>'accountId',
    (l.value->>'amount')::numeric
  from jsonb_array_elements(coalesce(p_state->'events','[]'::jsonb)) e(value)
  cross join lateral jsonb_array_elements(e.value->'legs') with ordinality l(value,ordinality);

  insert into private.rheomiq_budgets(
    owner_user_id,budget_id,sort_index,month_key,scope,category,amount,alert_threshold,payload
  )
  select
    p_owner,
    b.value->>'id',
    b.ordinality::integer-1,
    b.value->>'month',
    b.value->>'scope',
    nullif(b.value->>'category',''),
    (b.value->>'amount')::numeric,
    case when b.value ? 'alertThreshold' then (b.value->>'alertThreshold')::numeric else null end,
    b.value
  from jsonb_array_elements(coalesce(p_state->'budgets','[]'::jsonb)) with ordinality b(value,ordinality);

  insert into private.rheomiq_recurring(
    owner_user_id,recurring_id,sort_index,account_id,amount,category,active,status,recurrence_unit,recurrence_interval,payload
  )
  select
    p_owner,
    r.value->>'id',
    r.ordinality::integer-1,
    r.value->>'accountId',
    (r.value->>'amount')::numeric,
    r.value->>'category',
    (r.value->>'active')::boolean,
    nullif(r.value->>'status',''),
    nullif(r.value->>'recurrenceUnit',''),
    case when r.value ? 'recurrenceInterval' then (r.value->>'recurrenceInterval')::integer else null end,
    r.value
  from jsonb_array_elements(coalesce(p_state->'recurringCustom','[]'::jsonb)) with ordinality r(value,ordinality);

  insert into private.rheomiq_scheduled(
    owner_user_id,scheduled_id,sort_index,due_date,scheduled_kind,status,amount,account_id,from_account_id,to_account_id,payload
  )
  select
    p_owner,
    s.value->>'id',
    s.ordinality::integer-1,
    (s.value->>'dueDate')::date,
    s.value->>'kind',
    s.value->>'status',
    (s.value->>'amount')::numeric,
    nullif(s.value->>'accountId',''),
    nullif(s.value->>'fromAccountId',''),
    nullif(s.value->>'toAccountId',''),
    s.value
  from jsonb_array_elements(coalesce(p_state->'scheduled','[]'::jsonb)) with ordinality s(value,ordinality);

  v_roundtrip := private.rheomiq_ledger_compose_state(
    p_owner,
    private.rheomiq_ledger_strip_state(p_state)
  );

  if coalesce(v_roundtrip->'events','[]'::jsonb) is distinct from coalesce(p_state->'events','[]'::jsonb)
     or coalesce(v_roundtrip->'cards','[]'::jsonb) is distinct from coalesce(p_state->'cards','[]'::jsonb)
     or coalesce(v_roundtrip->'deletedCards','[]'::jsonb) is distinct from coalesce(p_state->'deletedCards','[]'::jsonb)
     or coalesce(v_roundtrip->'creditStatements','[]'::jsonb) is distinct from coalesce(p_state->'creditStatements','[]'::jsonb)
     or coalesce(v_roundtrip->'budgets','[]'::jsonb) is distinct from coalesce(p_state->'budgets','[]'::jsonb)
     or coalesce(v_roundtrip->'recurringCustom','[]'::jsonb) is distinct from coalesce(p_state->'recurringCustom','[]'::jsonb)
     or coalesce(v_roundtrip->'scheduled','[]'::jsonb) is distinct from coalesce(p_state->'scheduled','[]'::jsonb) then
    raise exception using errcode='22023', message='LEDGER_ROUNDTRIP_MISMATCH';
  end if;
end;
$$;

create or replace function public.rheomiq_save_mutable_state_history(
  p_state jsonb,
  p_expected_revision bigint,
  p_expected_history_generation bigint,
  p_updated_at text,
  p_history_label text
)
returns table(revision bigint, updated_at timestamptz, history jsonb)
language plpgsql
security invoker
set search_path = public, auth, private
as $$
declare
  v_owner uuid;
  v_current public.rheomiq_app_state%rowtype;
  v_cursor public.rheomiq_history_cursor%rowtype;
  v_result_revision bigint;
  v_next_data jsonb;
  v_new_point bigint;
  v_parent_point bigint;
  v_current_expired boolean;
  v_label text;
  v_current_full_state jsonb;
begin
  v_owner := public.rheomiq_history_assert_access();
  if p_state is null or jsonb_typeof(p_state)<>'object' then raise exception using errcode='22023',message='INVALID_DATA'; end if;
  if p_expected_revision is null or p_expected_revision<0 then raise exception using errcode='22023',message='EXPECTED_REVISION_REQUIRED'; end if;
  if p_expected_history_generation is null or p_expected_history_generation<0 then raise exception using errcode='22023',message='EXPECTED_HISTORY_GENERATION_REQUIRED'; end if;
  if p_updated_at is null or length(p_updated_at)<1 or length(p_updated_at)>64 then raise exception using errcode='22023',message='INVALID_DATA'; end if;
  v_label := coalesce(nullif(btrim(p_history_label),''),'Οικονομική αλλαγή');
  if char_length(v_label)>180 then raise exception using errcode='22023',message='INVALID_HISTORY_LABEL'; end if;

  select * into v_current from public.rheomiq_app_state where id='primary' for update;
  if not found then raise exception using errcode='P0002',message='NO_STATE'; end if;
  if p_expected_revision<>v_current.revision then raise exception using errcode='40001',message='REVISION_CONFLICT'; end if;

  perform public.rheomiq_history_ensure_cursor();
  select * into v_cursor from public.rheomiq_history_cursor where owner_user_id=v_owner for update;
  if p_expected_history_generation<>v_cursor.generation or v_cursor.finance_revision<>v_current.revision then
    raise exception using errcode='40001',message='HISTORY_CURSOR_CONFLICT';
  end if;

  with recursive descendants as (
    select p.id from public.rheomiq_history_points p
    where p.owner_user_id=v_owner and p.parent_point_id=v_cursor.current_point_id
    union all
    select p.id from public.rheomiq_history_points p
    join descendants d on p.parent_point_id=d.id
    where p.owner_user_id=v_owner
  )
  delete from public.rheomiq_history_points p
  using descendants d
  where p.owner_user_id=v_owner and p.id=d.id;

  v_current_full_state := private.rheomiq_ledger_compose_state(v_owner,v_current.data->'state');
  -- I22.05: same locked owner revision, before backups, history, and ledger writes.
  perform private.rheomiq_guard_mutable_receivable_chronology(v_current.data->'seed',v_current_full_state,p_state);
  -- Same owner/AAL2, revision and history-generation lock: forbid only newly
  -- submitted unrepresentable event money, never rewrite imported history.
  perform private.rheomiq_guard_changed_event_cents(v_current_full_state,p_state);
  perform private.rheomiq_guard_legacy_allocations(v_current.data->'seed',v_current_full_state,p_state);
  perform private.rheomiq_guard_loan_liability(v_current.data->'seed',v_current_full_state,p_state);
  perform private.rheomiq_guard_changed_draft_cents(
    v_current.data->'seed',v_current_full_state,p_state
  );

  select expires_at<=now() into v_current_expired
  from public.rheomiq_history_points
  where owner_user_id=v_owner and id=v_cursor.current_point_id;

  v_parent_point := v_cursor.current_point_id;
  if coalesce(v_current_expired,false) then
    insert into public.rheomiq_history_points(owner_user_id,parent_point_id,state,label,is_baseline,finance_revision)
    values(v_owner,null,v_current_full_state,'Αρχική κατάσταση ιστορικού',true,v_current.revision)
    returning id into v_parent_point;
  end if;

  if not exists(
    select 1 from public.rheomiq_backups
    where reason='automatic' and created_at>=now()-interval '6 hours'
  ) then
    insert into public.rheomiq_backups(data,schema_version,revision,reason)
    values(
      private.rheomiq_effective_data(v_owner,v_current.data),
      v_current.schema_version,
      v_current.revision,
      'automatic'
    );
  end if;

  perform private.rheomiq_ledger_apply_state(v_owner,p_state);

  v_result_revision := v_current.revision+1;
  v_next_data := jsonb_set(v_current.data,'{state}',private.rheomiq_ledger_strip_state(p_state),true);
  v_next_data := jsonb_set(v_next_data,'{updatedAt}',to_jsonb(p_updated_at),true);

  insert into public.rheomiq_history_points(owner_user_id,parent_point_id,state,label,finance_revision)
  values(v_owner,v_parent_point,p_state,v_label,v_result_revision)
  returning id into v_new_point;

  update public.rheomiq_app_state
  set data=v_next_data,finance_storage_mode='relational_v1',revision=v_result_revision,updated_at=now()
  where id='primary';

  update public.rheomiq_history_cursor
  set current_point_id=v_new_point,generation=generation+1,finance_revision=v_result_revision,updated_at=now()
  where owner_user_id=v_owner;

  insert into public.rheomiq_audit_log(actor_user_id,action,revision)
  values(auth.uid(),'save',v_result_revision);

  perform public.rheomiq_prune_backups();
  perform public.rheomiq_prune_history(v_owner);

  return query
  select s.revision,s.updated_at,public.rheomiq_history_payload(v_owner)
  from public.rheomiq_app_state s where s.id='primary';
end;
$$;

create or replace function public.rheomiq_import_state(p_data jsonb)
returns table(data jsonb, revision bigint, updated_at timestamptz)
language plpgsql
security invoker
set search_path = public, auth, private
as $$
declare
  v_owner uuid;
  v_current public.rheomiq_app_state%rowtype;
  v_cursor public.rheomiq_history_cursor%rowtype;
  v_schema_version integer;
  v_next_revision bigint;
  v_parent_point bigint;
  v_bridge_point bigint;
  v_import_point bigint;
  v_current_expired boolean;
  v_current_full_state jsonb;
  v_next_data jsonb;
begin
  v_owner := public.rheomiq_history_assert_access();
  if p_data is null or jsonb_typeof(p_data)<>'object' or jsonb_typeof(p_data->'state')<>'object' then
    raise exception using errcode='22023',message='INVALID_DATA';
  end if;
  perform private.rheomiq_guard_legacy_allocations(p_data->'seed',null,p_data->'state');
  perform private.rheomiq_guard_loan_liability(p_data->'seed',null,p_data->'state');
  v_schema_version := coalesce(nullif(p_data->>'schemaVersion','')::integer,3);
  if v_schema_version<1 or v_schema_version>100 then raise exception using errcode='22023',message='INVALID_SCHEMA_VERSION'; end if;

  select * into v_current from public.rheomiq_app_state where id='primary' for update;

  if not found then
    perform private.rheomiq_ledger_apply_state(v_owner,p_data->'state');
    v_next_data := jsonb_set(p_data,'{state}',private.rheomiq_ledger_strip_state(p_data->'state'),true);

    insert into public.rheomiq_app_state(id,data,schema_version,revision,updated_at,finance_storage_mode)
    values('primary',v_next_data,v_schema_version,1,now(),'relational_v1');

    perform public.rheomiq_history_ensure_cursor();

    insert into public.rheomiq_audit_log(actor_user_id,action,revision)
    values(auth.uid(),'import',1);

    return query
    select private.rheomiq_effective_data(v_owner,s.data),s.revision,s.updated_at
    from public.rheomiq_app_state s where s.id='primary';
    return;
  end if;

  perform public.rheomiq_history_ensure_cursor();
  select * into v_cursor from public.rheomiq_history_cursor where owner_user_id=v_owner for update;
  v_current_full_state := private.rheomiq_ledger_compose_state(v_owner,v_current.data->'state');

  with recursive descendants as (
    select p.id from public.rheomiq_history_points p
    where p.owner_user_id=v_owner and p.parent_point_id=v_cursor.current_point_id
    union all
    select p.id from public.rheomiq_history_points p
    join descendants d on p.parent_point_id=d.id
    where p.owner_user_id=v_owner
  )
  delete from public.rheomiq_history_points p
  using descendants d
  where p.owner_user_id=v_owner and p.id=d.id;

  select expires_at<=now() into v_current_expired
  from public.rheomiq_history_points
  where owner_user_id=v_owner and id=v_cursor.current_point_id;

  v_parent_point := v_cursor.current_point_id;
  if coalesce(v_current_expired,false) or v_cursor.finance_revision<>v_current.revision then
    insert into public.rheomiq_history_points(owner_user_id,parent_point_id,state,label,is_baseline,finance_revision)
    values(
      v_owner,
      case when coalesce(v_current_expired,false) then null else v_cursor.current_point_id end,
      v_current_full_state,
      'Προ-εισαγωγής κατάσταση',
      coalesce(v_current_expired,false),
      v_current.revision
    )
    returning id into v_bridge_point;
    v_parent_point := v_bridge_point;
  end if;

  insert into public.rheomiq_backups(data,schema_version,revision,reason)
  values(private.rheomiq_effective_data(v_owner,v_current.data),v_current.schema_version,v_current.revision,'pre-import');

  perform private.rheomiq_ledger_apply_state(v_owner,p_data->'state');

  v_next_revision := v_current.revision+1;
  v_next_data := jsonb_set(p_data,'{state}',private.rheomiq_ledger_strip_state(p_data->'state'),true);

  update public.rheomiq_app_state
  set data=v_next_data,schema_version=v_schema_version,revision=v_next_revision,updated_at=now(),finance_storage_mode='relational_v1'
  where id='primary';

  insert into public.rheomiq_history_points(owner_user_id,parent_point_id,state,label,is_baseline,finance_revision)
  values(v_owner,v_parent_point,p_data->'state','Εισαγωγή δεδομένων',false,v_next_revision)
  returning id into v_import_point;

  update public.rheomiq_history_cursor
  set current_point_id=v_import_point,generation=generation+1,finance_revision=v_next_revision,updated_at=now()
  where owner_user_id=v_owner;

  insert into public.rheomiq_audit_log(actor_user_id,action,revision)
  values(auth.uid(),'import',v_next_revision);

  perform public.rheomiq_prune_backups();
  perform public.rheomiq_prune_history(v_owner);

  return query
  select private.rheomiq_effective_data(v_owner,s.data),s.revision,s.updated_at
  from public.rheomiq_app_state s where s.id='primary';
end;
$$;

create or replace function public.rheomiq_save_state(p_data jsonb,p_expected_revision bigint)
returns table(data jsonb, revision bigint, updated_at timestamptz)
language plpgsql
security invoker
set search_path = public, auth, private
as $$
declare
  v_owner uuid;
  v_current public.rheomiq_app_state%rowtype;
  v_schema_version integer;
  v_generation bigint;
  v_updated_at text;
  v_next_data jsonb;
begin
  v_owner := public.rheomiq_history_assert_access();
  if p_data is null or jsonb_typeof(p_data)<>'object' or jsonb_typeof(p_data->'state')<>'object' then
    raise exception using errcode='22023',message='INVALID_DATA';
  end if;
  if p_expected_revision is null or p_expected_revision<0 then raise exception using errcode='22023',message='EXPECTED_REVISION_REQUIRED'; end if;

  v_schema_version := coalesce(nullif(p_data->>'schemaVersion','')::integer,3);
  if v_schema_version<1 or v_schema_version>100 then raise exception using errcode='22023',message='INVALID_SCHEMA_VERSION'; end if;
  v_updated_at := coalesce(nullif(p_data->>'updatedAt',''),now()::text);
  if length(v_updated_at)>64 then raise exception using errcode='22023',message='INVALID_DATA'; end if;

  select * into v_current from public.rheomiq_app_state where id='primary' for update;

  if not found then
    if p_expected_revision<>0 then raise exception using errcode='40001',message='REVISION_CONFLICT'; end if;
    perform private.rheomiq_guard_legacy_allocations(p_data->'seed',null,p_data->'state');
    perform private.rheomiq_guard_loan_liability(p_data->'seed',null,p_data->'state');
    perform private.rheomiq_ledger_apply_state(v_owner,p_data->'state');
    v_next_data := jsonb_set(p_data,'{state}',private.rheomiq_ledger_strip_state(p_data->'state'),true);

    insert into public.rheomiq_app_state(id,data,schema_version,revision,updated_at,finance_storage_mode)
    values('primary',v_next_data,v_schema_version,1,now(),'relational_v1');

    perform public.rheomiq_history_ensure_cursor();

    insert into public.rheomiq_audit_log(actor_user_id,action,revision)
    values(auth.uid(),'save',1);

    return query
    select private.rheomiq_effective_data(v_owner,s.data),s.revision,s.updated_at
    from public.rheomiq_app_state s where s.id='primary';
    return;
  end if;

  if p_expected_revision<>v_current.revision then raise exception using errcode='40001',message='REVISION_CONFLICT'; end if;

  if v_schema_version<>v_current.schema_version
     or (p_data-array['state','updatedAt']) is distinct from (v_current.data-array['state','updatedAt']) then
    raise exception using errcode='22023',message='FULL_STATE_SAVE_REQUIRES_IMPORT';
  end if;

  perform public.rheomiq_history_ensure_cursor();
  select generation into v_generation
  from public.rheomiq_history_cursor
  where owner_user_id=v_owner
  for update;

  perform 1
  from public.rheomiq_save_mutable_state_history(
    p_data->'state',
    p_expected_revision,
    v_generation,
    v_updated_at,
    'Οικονομική αλλαγή'
  );

  return query
  select private.rheomiq_effective_data(v_owner,s.data),s.revision,s.updated_at
  from public.rheomiq_app_state s where s.id='primary';
end;
$$;

create or replace function public.rheomiq_move_history(
  p_direction text,
  p_expected_revision bigint,
  p_expected_history_generation bigint,
  p_updated_at text
)
returns table(data jsonb, revision bigint, updated_at timestamptz, history jsonb)
language plpgsql
security invoker
set search_path = public, auth, private
as $$
declare
  v_owner uuid;
  v_current public.rheomiq_app_state%rowtype;
  v_cursor public.rheomiq_history_cursor%rowtype;
  v_target public.rheomiq_history_points%rowtype;
  v_result_revision bigint;
  v_next_data jsonb;
begin
  v_owner := public.rheomiq_history_assert_access();
  if p_direction not in ('undo','redo') then raise exception using errcode='22023',message='INVALID_HISTORY_DIRECTION'; end if;
  if p_expected_revision is null or p_expected_revision<0 then raise exception using errcode='22023',message='EXPECTED_REVISION_REQUIRED'; end if;
  if p_expected_history_generation is null or p_expected_history_generation<0 then raise exception using errcode='22023',message='EXPECTED_HISTORY_GENERATION_REQUIRED'; end if;
  if p_updated_at is null or length(p_updated_at)<1 or length(p_updated_at)>64 then raise exception using errcode='22023',message='INVALID_DATA'; end if;

  select * into v_current from public.rheomiq_app_state where id='primary' for update;
  if not found then raise exception using errcode='P0002',message='NO_STATE'; end if;
  if p_expected_revision<>v_current.revision then raise exception using errcode='40001',message='REVISION_CONFLICT'; end if;

  perform public.rheomiq_history_ensure_cursor();
  select * into v_cursor from public.rheomiq_history_cursor where owner_user_id=v_owner for update;
  if p_expected_history_generation<>v_cursor.generation or v_cursor.finance_revision<>v_current.revision then
    raise exception using errcode='40001',message='HISTORY_CURSOR_CONFLICT';
  end if;

  perform public.rheomiq_prune_history(v_owner);

  if p_direction='undo' then
    select target.* into v_target
    from public.rheomiq_history_points current_point
    join public.rheomiq_history_points target
      on target.owner_user_id=current_point.owner_user_id and target.id=current_point.parent_point_id
    where current_point.owner_user_id=v_owner
      and current_point.id=v_cursor.current_point_id
      and target.expires_at>now();
  else
    select * into v_target
    from public.rheomiq_history_points
    where owner_user_id=v_owner
      and parent_point_id=v_cursor.current_point_id
      and expires_at>now()
    order by id asc
    limit 1;
  end if;

  if v_target.id is null then raise exception using errcode='22023',message='HISTORY_UNAVAILABLE'; end if;

  -- Trusted snapshot cursor cannot cross an import boundary or revive a card
  -- whose vault ciphertext was permanently destroyed.
  if private.rheomiq_history_move_blocked(v_owner,v_cursor.current_point_id,v_target.id,p_direction) then
    raise exception using errcode='P0001',message='HISTORY_IRREVERSIBLE_BOUNDARY';
  end if;

  perform private.rheomiq_guard_loan_liability(v_current.data->'seed',null,v_target.state);
  perform private.rheomiq_ledger_apply_state(v_owner,v_target.state);

  v_result_revision := v_current.revision+1;
  v_next_data := jsonb_set(v_current.data,'{state}',private.rheomiq_ledger_strip_state(v_target.state),true);
  v_next_data := jsonb_set(v_next_data,'{updatedAt}',to_jsonb(p_updated_at),true);

  update public.rheomiq_app_state
  set data=v_next_data,finance_storage_mode='relational_v1',revision=v_result_revision,updated_at=now()
  where id='primary';

  update public.rheomiq_history_cursor
  set current_point_id=v_target.id,generation=generation+1,finance_revision=v_result_revision,updated_at=now()
  where owner_user_id=v_owner;

  insert into public.rheomiq_audit_log(actor_user_id,action,revision)
  values(auth.uid(),p_direction,v_result_revision);

  perform public.rheomiq_prune_history(v_owner);

  return query
  select private.rheomiq_effective_data(v_owner,s.data),s.revision,s.updated_at,public.rheomiq_history_payload(v_owner)
  from public.rheomiq_app_state s where s.id='primary';
end;
$$;

-- Client-facing Undo/Redo availability must stop at exactly the same barrier.

commit;
