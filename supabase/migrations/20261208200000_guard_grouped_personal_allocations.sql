-- #713 E: reconcile the direct RPC guard with the approved grouped expense split.
-- Forward-only helper replacement; no ledger rows/history/privileges are rewritten.
-- The existing invoker writer calls this guard before any relational mutation.
begin;

-- BEGIN GROUPED PERSONAL ALLOCATIONS ISOLATED LOCAL POSTGRES HELPERS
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
  v_part jsonb;
  v_total_cents numeric;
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
  ) or exists(
    -- A surviving personal posting cannot be independently recategorized,
    -- resized or have its parts replaced while the group root is unchanged.
    -- Match the Node transition's economic fields; absent part.kind is the
    -- canonical expense default. Prior relational payloads omit only legs.
    select 1 from jsonb_array_elements(v_old) o(value)
    join jsonb_array_elements(v_events) n(value) on n.value->>'id'=o.value->>'id'
    join jsonb_array_elements(v_old) previous_root(value)
      on previous_root.value->>'id'=o.value->>'sharedPurchaseGroupId'
    join jsonb_array_elements(v_events) next_root(value)
      on next_root.value->>'id'=o.value->>'sharedPurchaseGroupId'
    where o.value->>'id'<>o.value->>'sharedPurchaseGroupId'
      and next_root.value->>'updatedAt' is not distinct from previous_root.value->>'updatedAt'
      and (
        jsonb_build_array(o.value->'kind',o.value->'amount',o.value->'date',o.value->'accountId',
          o.value->'note',o.value->'category',o.value->'subcategory',o.value->'counterpartyId')
        is distinct from
        jsonb_build_array(n.value->'kind',n.value->'amount',n.value->'date',n.value->'accountId',
          n.value->'note',n.value->'category',n.value->'subcategory',n.value->'counterpartyId')
        or (select jsonb_agg(jsonb_build_array(p.value->'id',p.value->'label',p.value->'category',
             p.value->'subcategory',p.value->'amount',coalesce(p.value->>'kind','expense')) order by p.ordinality)
            from jsonb_array_elements(case when jsonb_typeof(o.value->'parts')='array'
              then o.value->'parts' else '[]'::jsonb end) with ordinality p(value,ordinality))
        is distinct from
           (select jsonb_agg(jsonb_build_array(p.value->'id',p.value->'label',p.value->'category',
             p.value->'subcategory',p.value->'amount',coalesce(p.value->>'kind','expense')) order by p.ordinality)
            from jsonb_array_elements(case when jsonb_typeof(n.value->'parts')='array'
              then n.value->'parts' else '[]'::jsonb end) with ordinality p(value,ordinality))
      )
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
        v_member ? 'funding' or (v_member->>'kind' is distinct from 'split' and v_member ? 'parts') or
        v_member ? 'installmentCount' or v_member ? 'repaymentForEventId' or v_member ? 'recurringCycle' or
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
      if coalesce(v_own->>'kind','') not in ('expense','split') or
        v_own->>'date' is distinct from v_root->>'date' or
        v_own->>'updatedAt' is distinct from v_root->>'updatedAt' or
        v_own->>'accountId' is distinct from v_source or
        (v_own->>'kind'='expense' and nullif(btrim(v_own->>'category'),'') is null) or
        nullif(v_own->>'fromAccountId','') is not null or nullif(v_own->>'toAccountId','') is not null or
        nullif(v_own->>'person','') is not null or nullif(v_own->>'expectedReturnDate','') is not null or
        coalesce((v_own->>'receivableDelta')::numeric,0)<>0 or
        jsonb_array_length(v_own->'legs')<>1 or
        v_own#>>'{legs,0,accountId}' is distinct from v_source or
        (v_own#>>'{legs,0,amount}')::numeric is distinct from -(v_own->>'amount')::numeric or
        (v_amount+(v_own->>'amount')::numeric)*100>9007199254740991
      then raise exception using errcode='22023',message='INVALID_SHARED_PURCHASE'; end if;
      -- A grouped personal split is still one expense-only posting. Its
      -- allocations cannot introduce recurring/refund/income semantics or
      -- change the gross payment or the actual one-account cash leg.
      if v_own->>'kind'='split' then
        if jsonb_typeof(v_own->'parts') is distinct from 'array' then
          raise exception using errcode='22023',message='INVALID_SHARED_PURCHASE_SPLIT';
        end if;
        if jsonb_array_length(v_own->'parts')<2 or exists(
          select 1 from jsonb_array_elements(v_own->'parts') p(value)
          group by p.value->>'id' having count(*)>1
        ) then raise exception using errcode='22023',message='INVALID_SHARED_PURCHASE_SPLIT'; end if;
        v_total_cents:=0;
        for v_part in select value from jsonb_array_elements(v_own->'parts')
        loop
          if jsonb_typeof(v_part) is distinct from 'object' or
             jsonb_typeof(v_part->'id') is distinct from 'string' or nullif(btrim(v_part->>'id'),'') is null or
             jsonb_typeof(v_part->'category') is distinct from 'string' or nullif(btrim(v_part->>'category'),'') is null or
             (v_part ? 'kind' and v_part->>'kind' is distinct from 'expense') or v_part ? 'recurringId' or
             jsonb_typeof(v_part->'amount') is distinct from 'number'
          then raise exception using errcode='22023',message='INVALID_SHARED_PURCHASE_SPLIT'; end if;
          perform private.rheomiq_require_changed_money_cents(v_part->'amount');
          if round((v_part->>'amount')::numeric*100)<=0 then
            raise exception using errcode='22023',message='INVALID_SHARED_PURCHASE_SPLIT';
          end if;
          v_total_cents:=v_total_cents+round((v_part->>'amount')::numeric*100);
        end loop;
        if v_total_cents>9007199254740991 or v_total_cents<>round((v_own->>'amount')::numeric*100) then
          raise exception using errcode='22023',message='INVALID_SHARED_PURCHASE_SPLIT';
        end if;
      end if;
    end if;
  end loop;
end;
$$;
revoke all on function private.rheomiq_guard_shared_purchase_groups(jsonb,jsonb) from public,anon;
grant execute on function private.rheomiq_guard_shared_purchase_groups(jsonb,jsonb) to authenticated,service_role;
-- END GROUPED PERSONAL ALLOCATIONS ISOLATED LOCAL POSTGRES HELPERS

commit;
