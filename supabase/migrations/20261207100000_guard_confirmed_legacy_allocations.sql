-- #649 M4/M5: validate explicit legacy allocations at the same RPC trust
-- boundary as the API. No historical data rewrite, privilege expansion,
-- trigger on reads, or change to trusted history navigation.
begin;
-- BEGIN M5 ISOLATED LOCAL POSTGRES HELPERS
create or replace function private.rheomiq_guard_legacy_allocations(
  p_seed jsonb,p_previous jsonb,p_next jsonb
) returns void language plpgsql security invoker set search_path='' as $$
declare
  v_rows jsonb;
  v_old_rows jsonb;
  v_accounts text[];
  v_recurring text[];
  v_id text;
  v_row jsonb;
  v_review jsonb;
  v_part jsonb;
  v_parts jsonb;
  v_parent numeric;
  v_sum numeric;
  v_link text;
  v_active boolean;
  v_confirmed boolean;
  v_split boolean;
  v_semantic text;
  v_validate boolean;
begin
  -- Same precedence as the application's explicit seed/override/custom
  -- projection. Tombstoned seed records retain their historical decisions.
  select coalesce(jsonb_object_agg(id,payload order by priority),'{}'::jsonb) into v_rows
  from (
    select item->>'id' id,coalesce(p_next#>array['overrides',item->>'id'],item) payload,0 priority
    from jsonb_array_elements(coalesce(p_seed->'transactions','[]'::jsonb)) item
    union all
    select item->>'id',item,1 from jsonb_array_elements(coalesce(p_next->'customTransactions','[]'::jsonb)) item
  ) t where id is not null;
  select coalesce(jsonb_object_agg(id,payload order by priority),'{}'::jsonb) into v_old_rows
  from (
    select item->>'id' id,coalesce(p_previous#>array['overrides',item->>'id'],item) payload,0 priority
    from jsonb_array_elements(coalesce(p_seed->'transactions','[]'::jsonb)) item
    union all
    select item->>'id',item,1 from jsonb_array_elements(coalesce(p_previous->'customTransactions','[]'::jsonb)) item
  ) t where id is not null;
  select array(select distinct id from (
    select item->>'id' id from jsonb_array_elements(coalesce(p_seed->'accounts','[]'::jsonb)) item
    union all select item->>'id' from jsonb_array_elements(coalesce(p_next#>'{settings,customAccounts}','[]'::jsonb)) item
    union all select value->>'id' from jsonb_each(coalesce(p_next#>'{settings,accountOverrides}','{}'::jsonb))
    union all select 'credit-card'
  ) x where id is not null) into v_accounts;
  select array(select distinct id from (
    select item->>'id' id from jsonb_array_elements(coalesce(p_seed->'recurring','[]'::jsonb)) item
    union all select item->>'id' from jsonb_array_elements(coalesce(p_next->'recurringCustom','[]'::jsonb)) item
  ) x where id is not null) into v_recurring;

  for v_id in
    select key from jsonb_object_keys(v_rows) key
    union select key from jsonb_object_keys(coalesce(p_next->'reviewDecisions','{}'::jsonb)) key
  loop
    v_row:=v_rows->v_id;
    v_review:=p_next#>array['reviewDecisions',v_id];
    v_confirmed:=coalesce(v_review->>'status'='confirmed',false);
    v_split:=v_confirmed and coalesce(v_review->>'semanticKind'='split',false);
    v_validate:=v_split and (p_previous is null or v_review is distinct from p_previous#>array['reviewDecisions',v_id] or v_row is distinct from v_old_rows->v_id);
    v_active:=v_row is not null and (
      exists(select 1 from jsonb_array_elements(coalesce(p_next->'customTransactions','[]'::jsonb)) t where t->>'id'=v_id)
      or not (case jsonb_typeof(p_next->'deleted')
        when 'array' then coalesce((p_next->'deleted') ? v_id,false)
        when 'object' then coalesce(p_next#>array['deleted',v_id]='true'::jsonb,false)
        else false end)
    );
    v_parts:=case when v_split then v_review->'parts' else '[]'::jsonb end;
    if v_split and exists(select 1 from jsonb_array_elements(coalesce(p_seed->'transactions','[]'::jsonb)) t where t->>'id'=v_id)
      and exists(select 1 from jsonb_array_elements(coalesce(p_next->'customTransactions','[]'::jsonb)) t where t->>'id'=v_id)
      and (v_validate or not exists(select 1 from jsonb_array_elements(coalesce(p_previous->'customTransactions','[]'::jsonb)) t where t->>'id'=v_id))
    then raise exception using errcode='22023',message='AMBIGUOUS_HISTORICAL_TRANSACTION_ID'; end if;
    if v_split and (v_validate or (v_active and exists(
      select 1 from jsonb_array_elements(case when jsonb_typeof(v_parts)='array' then v_parts else '[]'::jsonb end) p where p ? 'recurringId'
    ))) then
      if v_row is null or v_row->>'id' is distinct from v_id or
        jsonb_typeof(v_parts) is distinct from 'array' or jsonb_array_length(v_parts)<2
      then raise exception using errcode='22023',message='INVALID_CONFIRMED_LEGACY_SPLIT'; end if;
      perform private.rheomiq_require_changed_money_cents(v_row->'amount');
      v_parent:=abs((v_row->>'amount')::numeric);
      if v_parent<=0 or exists(
        select 1 from unnest(array[v_row->>'accountId',v_row->>'fromAccountId',v_row->>'toAccountId']) a(id)
        where nullif(a.id,'') is not null and not (a.id=any(v_accounts))
      ) or exists(
        select 1 from jsonb_array_elements(v_parts) p group by p->>'id' having count(*)>1
      ) then raise exception using errcode='22023',message='INVALID_CONFIRMED_LEGACY_SPLIT'; end if;
      v_sum:=0;
      for v_part in select value from jsonb_array_elements(v_parts)
      loop
        if nullif(btrim(v_part->>'id'),'') is null or
          (v_part ? 'kind' and coalesce(v_part->>'kind','') not in ('expense','income','refund','saving','transfer','reconciliation'))
        then raise exception using errcode='22023',message='INVALID_CONFIRMED_LEGACY_SPLIT'; end if;
        perform private.rheomiq_require_changed_money_cents(v_part->'amount');
        if (v_part->>'amount')::numeric<=0 then raise exception using errcode='22023',message='INVALID_CONFIRMED_LEGACY_SPLIT'; end if;
        v_sum:=v_sum+round((v_part->>'amount')::numeric*100);
        if v_active and v_part ? 'recurringId' and (
          v_row->>'type' is distinct from 'expense' or v_parent<>(v_row->>'amount')::numeric or
          nullif(v_row->>'recurringId','') is not null or nullif(v_row->>'accountId','') is null or
          v_row->>'accountId'='credit-card' or not (v_row->>'accountId'=any(v_accounts)) or
          coalesce(v_part->>'kind','expense')<>'expense' or
          jsonb_typeof(v_part->'recurringId') is distinct from 'string' or not coalesce(v_part->>'recurringId'=any(v_recurring),false)
        ) then raise exception using errcode='22023',message='INVALID_HISTORICAL_RECURRING_LINK'; end if;
      end loop;
      if v_sum<>round(v_parent*100) or v_sum>9007199254740991
      then raise exception using errcode='22023',message='UNBALANCED_CONFIRMED_LEGACY_SPLIT'; end if;
    end if;
    if v_active and nullif(v_row->>'recurringId','') is not null then
      v_link:=v_row->>'recurringId';
      v_semantic:=v_row->>'type';
      if v_confirmed and v_review->>'semanticKind' in ('saving_cash_offset','withdrawal','transfer','card_payment','reconciliation','refund','split') then
        v_semantic:=v_review->>'semanticKind';
      elsif (v_review is null or v_review->>'status'='snoozed') and concat_ws(' ',v_row->>'note',v_row->>'category') ~* '\mpay\s*&?\s*save\M' then
        v_semantic:='saving_cash_offset';
      end if;
      if v_row->>'type' is distinct from 'expense' or v_semantic is distinct from 'expense' or
        nullif(v_row->>'accountId','') is null or v_row->>'accountId'='credit-card' or
        not (v_row->>'accountId'=any(v_accounts)) or not(v_link=any(v_recurring))
      then raise exception using errcode='22023',message='INVALID_HISTORICAL_RECURRING_LINK'; end if;
      perform private.rheomiq_require_changed_money_cents(v_row->'amount');
      if (v_row->>'amount')::numeric<=0 then raise exception using errcode='22023',message='INVALID_HISTORICAL_RECURRING_LINK'; end if;
    end if;
  end loop;

  if exists(
    select 1 from jsonb_array_elements(coalesce(p_next->'events','[]'::jsonb)) e
    cross join lateral jsonb_array_elements(case when jsonb_typeof(e->'parts')='array' then e->'parts' else '[]'::jsonb end) p where p ? 'recurringId'
  ) then raise exception using errcode='22023',message='INVALID_HISTORICAL_RECURRING_LINK'; end if;
  -- Mutable writes, unlike historical replacement/restore, cannot introduce
  -- or edit an unsupported generic loan settlement on the card ledger.
  if p_previous is not null and exists(
    select 1 from jsonb_array_elements(coalesce(p_next->'events','[]'::jsonb)) e
    where e->>'kind'='card_payment' and nullif(e->>'loanId','') is not null and nullif(e->>'cardId','') is null
      and not exists(select 1 from jsonb_array_elements(coalesce(p_previous->'events','[]'::jsonb)) o where o=e)
  ) then raise exception using errcode='22023',message='UNSUPPORTED_GENERIC_LOAN_SETTLEMENT'; end if;
end;
$$;
revoke all on function private.rheomiq_guard_legacy_allocations(jsonb,jsonb,jsonb) from public,anon;
grant execute on function private.rheomiq_guard_legacy_allocations(jsonb,jsonb,jsonb) to authenticated,service_role;
-- END M5 ISOLATED LOCAL POSTGRES HELPERS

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

commit;
