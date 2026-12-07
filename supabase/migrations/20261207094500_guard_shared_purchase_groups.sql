-- #649 M1: Preserve explicit shared-payment groups at the direct RPC boundary.
-- Existing event kinds and storage tables are retained; no rows are rewritten.
begin;

-- BEGIN M1 ISOLATED LOCAL POSTGRES HELPERS
create or replace function private.rheomiq_guard_shared_purchase_groups(
  p_previous jsonb,p_next jsonb
) returns void language plpgsql security invoker set search_path='' as $$
declare
  v_events jsonb:=coalesce(p_next->'events','[]'::jsonb);
  v_old jsonb:=coalesce(p_previous->'events','[]'::jsonb);
  v_group record;
  v_member jsonb;
  v_leg jsonb;
  v_root jsonb;
  v_own jsonb;
  v_source text;
  v_target text;
  v_amount numeric;
  v_repayment jsonb;
begin
  if exists(
    select 1 from jsonb_array_elements(v_events) e(value)
    where e.value ? 'sharedPurchaseGroupId' and
      (jsonb_typeof(e.value->'sharedPurchaseGroupId') is distinct from 'string' or
       nullif(btrim(e.value->>'sharedPurchaseGroupId'),'') is null or
       char_length(e.value->>'sharedPurchaseGroupId')>200)
  ) or exists(
    select 1 from jsonb_array_elements(v_events) e(value)
    group by e.value->>'id'
    having count(*)>1 and bool_or(e.value ? 'sharedPurchaseGroupId')
  ) then raise exception using errcode='22023',message='INVALID_SHARED_PURCHASE'; end if;

  -- Unrelated native saves may preserve the original JSON. Rebuilding an
  -- individual surviving event must not strip its explicit group identity.
  if exists(
    select 1 from jsonb_array_elements(v_old) o(value)
    join jsonb_array_elements(v_events) n(value) on n.value->>'id'=o.value->>'id'
    where o.value->'sharedPurchaseGroupId' is distinct from n.value->'sharedPurchaseGroupId'
       or o.value->'repaymentForEventId' is distinct from n.value->'repaymentForEventId'
  ) or exists(
    select 1 from jsonb_array_elements(v_old) o(value)
    join jsonb_array_elements(v_old) previous_root(value)
      on previous_root.value->>'id'=o.value->>'sharedPurchaseGroupId'
    join jsonb_array_elements(v_events) next_root(value)
      on next_root.value->>'id'=o.value->>'sharedPurchaseGroupId'
    where o.value->>'id'<>o.value->>'sharedPurchaseGroupId'
      and next_root.value->>'updatedAt' is not distinct from previous_root.value->>'updatedAt'
      and not exists(select 1 from jsonb_array_elements(v_events) n(value) where n.value->>'id'=o.value->>'id')
  ) then raise exception using errcode='22023',message='INVALID_SHARED_PURCHASE_TRANSITION'; end if;

  -- Explicit repayment attribution is independent of the grouped purchase
  -- itself, but may never exceed or predate its real advance.
  for v_repayment in select value from jsonb_array_elements(v_events) where value ? 'repaymentForEventId'
  loop
    select value into v_root from jsonb_array_elements(v_events) where value->>'id'=v_repayment->>'repaymentForEventId';
    if jsonb_typeof(v_repayment->'repaymentForEventId') is distinct from 'string' or v_root is null or
       v_root->>'kind' is distinct from 'lending' or v_root->>'sharedPurchaseGroupId' is distinct from v_root->>'id' or
       v_repayment->>'kind' is distinct from 'repayment' or v_repayment ? 'sharedPurchaseGroupId' or
       btrim(v_repayment->>'person') is distinct from btrim(v_root->>'person') or
       nullif(v_repayment->>'date','') is null or (v_repayment->>'date')::date<(v_root->>'date')::date or
       nullif(btrim(v_repayment->>'accountId'),'') is null or v_repayment->>'accountId'='credit-card' or
       nullif(v_repayment->>'fromAccountId','') is not null or nullif(v_repayment->>'toAccountId','') is not null or
       nullif(v_repayment->>'cardId','') is not null or nullif(v_repayment->>'statementId','') is not null or
       nullif(v_repayment->>'loanId','') is not null or nullif(v_repayment->>'recurringId','') is not null or
       nullif(v_repayment->>'feeForEventId','') is not null or nullif(v_repayment->>'expectedReturnDate','') is not null or
       nullif(v_repayment->>'savingSource','') is not null or v_repayment ? 'funding' or v_repayment ? 'parts' or v_repayment ? 'installmentCount' or
       coalesce((v_repayment->>'savingAmount')::numeric,0)<>0 or coalesce((v_repayment->>'creditDelta')::numeric,0)<>0 or
       jsonb_typeof(v_repayment->'legs') is distinct from 'array' or jsonb_array_length(v_repayment->'legs')<>1 or
       v_repayment#>>'{legs,0,accountId}' is distinct from v_repayment->>'accountId' or
       (v_repayment#>>'{legs,0,amount}')::numeric is distinct from (v_repayment->>'amount')::numeric or
       (v_repayment->>'receivableDelta')::numeric is distinct from -(v_repayment->>'amount')::numeric
    then raise exception using errcode='22023',message='INVALID_SHARED_ADVANCE_REPAYMENT'; end if;
    perform private.rheomiq_require_changed_money_cents(v_repayment->'amount');
    if (v_repayment->>'amount')::numeric<=0 then raise exception using errcode='22023',message='INVALID_SHARED_ADVANCE_REPAYMENT'; end if;
  end loop;
  if exists(
    select 1 from jsonb_array_elements(v_events) r(value)
    join jsonb_array_elements(v_events) a(value) on a.value->>'id'=r.value->>'repaymentForEventId'
    group by a.value->>'id',a.value->>'amount'
    having sum((r.value->>'amount')::numeric)>(a.value->>'amount')::numeric
  ) then raise exception using errcode='22023',message='INVALID_SHARED_ADVANCE_REPAYMENT_TOTAL'; end if;

  for v_group in
    select e.value->>'sharedPurchaseGroupId' id,jsonb_agg(e.value) members
    from jsonb_array_elements(v_events) e(value)
    where e.value ? 'sharedPurchaseGroupId'
    group by e.value->>'sharedPurchaseGroupId'
  loop
    select value into v_root from jsonb_array_elements(v_group.members) where value->>'id'=v_group.id;
    select value into v_own from jsonb_array_elements(v_group.members) where value->>'id' is distinct from v_group.id;
    if v_root is null or jsonb_array_length(v_group.members)>2 or
      coalesce(v_root->>'kind','') not in ('transfer','lending') or
      nullif(btrim(v_root->>'counterpartyId'),'') is not null or
      exists(select 1 from jsonb_array_elements(v_events) e(value) where e.value->>'feeForEventId'=v_group.id)
    then raise exception using errcode='22023',message='INVALID_SHARED_PURCHASE'; end if;

    for v_member in select value from jsonb_array_elements(v_group.members)
    loop
      if nullif(btrim(v_member->>'id'),'') is null or
        nullif(btrim(v_member->>'date'),'') is null or
        nullif(btrim(v_member->>'updatedAt'),'') is null or
        jsonb_typeof(v_member->'amount') is distinct from 'number' or
        jsonb_typeof(v_member->'legs') is distinct from 'array' or
        v_member ? 'funding' or v_member ? 'parts' or v_member ? 'installmentCount' or v_member ? 'repaymentForEventId' or
        nullif(v_member->>'feeForEventId','') is not null or
        nullif(v_member->>'cardId','') is not null or nullif(v_member->>'statementId','') is not null or
        nullif(v_member->>'loanId','') is not null or nullif(v_member->>'recurringId','') is not null or
        nullif(v_member->>'savingSource','') is not null or
        coalesce((v_member->>'savingAmount')::numeric,0)<>0 or
        coalesce((v_member->>'creditDelta')::numeric,0)<>0
      then raise exception using errcode='22023',message='INVALID_SHARED_PURCHASE'; end if;
      perform private.rheomiq_require_changed_money_cents(v_member->'amount');
      if (v_member->>'amount')::numeric<=0
      then raise exception using errcode='22023',message='INVALID_SHARED_PURCHASE'; end if;
      for v_leg in select value from jsonb_array_elements(v_member->'legs')
      loop
        perform private.rheomiq_require_changed_money_cents(v_leg->'amount');
      end loop;
    end loop;

    v_amount:=(v_root->>'amount')::numeric;
    v_source:=case when v_root->>'kind'='transfer' then v_root->>'fromAccountId' else v_root->>'accountId' end;
    if nullif(btrim(v_source),'') is null or v_source='credit-card'
    then raise exception using errcode='22023',message='INVALID_SHARED_PURCHASE'; end if;
    if v_root->>'kind'='transfer' then
      v_target:=v_root->>'toAccountId';
      if nullif(btrim(v_target),'') is null or v_target='credit-card' or
        nullif(v_root->>'accountId','') is not null or nullif(v_root->>'expectedReturnDate','') is not null or
        coalesce((v_root->>'receivableDelta')::numeric,0)<>0 or
        jsonb_array_length(v_root->'legs')<>2 or
        v_root#>>'{legs,0,accountId}' is distinct from v_source or
        v_root#>>'{legs,1,accountId}' is distinct from v_target or
        (v_root#>>'{legs,0,amount}')::numeric is distinct from -v_amount or
        (v_root#>>'{legs,1,amount}')::numeric is distinct from v_amount
      then raise exception using errcode='22023',message='INVALID_SHARED_PURCHASE'; end if;
    else
      if nullif(btrim(v_root->>'person'),'') is null or
        nullif(v_root->>'fromAccountId','') is not null or nullif(v_root->>'toAccountId','') is not null or
        (v_root->>'receivableDelta')::numeric is distinct from v_amount or
        (nullif(v_root->>'expectedReturnDate','') is not null and (v_root->>'expectedReturnDate')::date<(v_root->>'date')::date) or
        jsonb_array_length(v_root->'legs')<>1 or
        v_root#>>'{legs,0,accountId}' is distinct from v_source or
        (v_root#>>'{legs,0,amount}')::numeric is distinct from -v_amount
      then raise exception using errcode='22023',message='INVALID_SHARED_PURCHASE'; end if;
    end if;
    if v_own is not null then
      if v_own->>'kind' is distinct from 'expense' or
        v_own->>'date' is distinct from v_root->>'date' or
        v_own->>'updatedAt' is distinct from v_root->>'updatedAt' or
        v_own->>'accountId' is distinct from v_source or nullif(btrim(v_own->>'category'),'') is null or
        nullif(v_own->>'fromAccountId','') is not null or nullif(v_own->>'toAccountId','') is not null or
        nullif(v_own->>'person','') is not null or nullif(v_own->>'expectedReturnDate','') is not null or
        coalesce((v_own->>'receivableDelta')::numeric,0)<>0 or
        jsonb_array_length(v_own->'legs')<>1 or
        v_own#>>'{legs,0,accountId}' is distinct from v_source or
        (v_own#>>'{legs,0,amount}')::numeric is distinct from -(v_own->>'amount')::numeric or
        (v_amount+(v_own->>'amount')::numeric)*100>9007199254740991
      then raise exception using errcode='22023',message='INVALID_SHARED_PURCHASE'; end if;
    end if;
  end loop;
end;
$$;
revoke all on function private.rheomiq_guard_shared_purchase_groups(jsonb,jsonb) from public,anon;
grant execute on function private.rheomiq_guard_shared_purchase_groups(jsonb,jsonb) to authenticated,service_role;
-- END M1 ISOLATED LOCAL POSTGRES HELPERS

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

commit;
