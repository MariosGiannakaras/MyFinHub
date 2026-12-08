-- Synthetic shared purchase direct guard: no hosted database access.
set role authenticated;
do $$
declare
  v_base jsonb:='{"events":[{"id":"root","sharedPurchaseGroupId":"root","kind":"transfer","date":"2026-10-10","updatedAt":"2026-10-10T00:00:00Z","amount":2.5,"fromAccountId":"cash","toAccountId":"bank","receivableDelta":0,"legs":[{"accountId":"cash","amount":-2.5},{"accountId":"bank","amount":2.5}]},{"id":"own","sharedPurchaseGroupId":"root","kind":"expense","date":"2026-10-10","updatedAt":"2026-10-10T00:00:00Z","amount":2.5,"category":"Food","accountId":"cash","legs":[{"accountId":"cash","amount":-2.5}]}]}'::jsonb;
  v_same jsonb;
  v_split jsonb;
  v_bad jsonb;
  v_advance jsonb;
  v_repayment jsonb;
begin
  perform private.rheomiq_guard_shared_purchase_groups('{}',v_base);
  v_same:=jsonb_set(jsonb_set(v_base,'{events,0,toAccountId}','"cash"'),'{events,0,legs,1,accountId}','"cash"');
  perform private.rheomiq_guard_shared_purchase_groups('{}',v_same);
  perform private.rheomiq_guard_shared_purchase_groups(v_base,'{"events":[]}');
  perform private.rheomiq_guard_shared_purchase_groups(v_base,jsonb_set(v_base #- '{events,1}','{events,0,updatedAt}','"2026-10-10T00:00:01Z"'));
  begin
    perform private.rheomiq_guard_shared_purchase_groups(v_base,v_base #- '{events,1}');
    raise exception 'partial deletion accepted';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform private.rheomiq_guard_shared_purchase_groups('{}',v_base #- '{events,0}');
    raise exception 'orphan accepted';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform private.rheomiq_guard_shared_purchase_groups(v_base,(v_base #- '{events,0,sharedPurchaseGroupId}') #- '{events,1,sharedPurchaseGroupId}');
    raise exception 'stripped membership accepted';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform private.rheomiq_guard_shared_purchase_groups('{}',jsonb_set(v_base,'{events,0,legs,0,amount}','-2.501'));
    raise exception 'fractional cent accepted';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform private.rheomiq_guard_shared_purchase_groups('{}',jsonb_set(v_base,'{events,1,updatedAt}','"2026-10-10T00:00:01Z"'));
    raise exception 'partial edit accepted';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform private.rheomiq_guard_shared_purchase_groups('{}',jsonb_set(v_base,'{events,0,receivableDelta}','2.5'));
    raise exception 'immediate settlement receivable accepted';
  exception when sqlstate '22023' then null;
  end;
  -- The current migration must accept expense-only allocations and reject
  -- malformed ones at the same direct boundary, including old-client shape.
  v_split:=jsonb_set(v_base,'{events,1}',((v_base#>'{events,1}')-'category')||'{"kind":"split","parts":[{"id":"food","label":"Food","category":"Food","kind":"expense","amount":1.25},{"id":"coffee","label":"Coffee","category":"Coffee","amount":1.25}]}'::jsonb);
  perform private.rheomiq_guard_shared_purchase_groups('{}',v_split);
  perform private.rheomiq_guard_shared_purchase_groups(v_split,v_split);
  perform private.rheomiq_guard_shared_purchase_groups(v_split,v_split #- '{events,1,parts,0,kind}');
  begin
    perform private.rheomiq_guard_shared_purchase_groups(v_split,jsonb_set(v_split,'{events,1,parts,0,category}','"Other"'));
    raise exception 'independently recategorized personal split accepted';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform private.rheomiq_guard_shared_purchase_groups(v_split,v_base);
    raise exception 'independently converted personal split accepted';
  exception when sqlstate '22023' then null;
  end;
  perform private.rheomiq_guard_shared_purchase_groups(v_split,jsonb_set(jsonb_set(v_base,'{events,0,updatedAt}','"2026-10-10T00:00:01Z"'),'{events,1,updatedAt}','"2026-10-10T00:00:01Z"'));
  for v_bad in select value from jsonb_array_elements(jsonb_build_array(
    v_split #- '{events,1,parts}',
    jsonb_set(v_split,'{events,1,parts}','null'),
    jsonb_set(v_split,'{events,1,parts}',jsonb_build_array(v_split#>'{events,1,parts,0}')),
    jsonb_set(v_split,'{events,1,parts,0,amount}','1.24'),
    jsonb_set(v_split,'{events,1,parts,0,amount}','0'),
    jsonb_set(v_split,'{events,1,parts,0,amount}','1.251'),
    jsonb_set(v_split,'{events,1,parts,0,id}','"coffee"'),
    jsonb_set(v_split,'{events,1,parts,0,category}','""'),
    jsonb_set(v_split,'{events,1,parts,0,kind}','"refund"'),
    jsonb_set(v_split,'{events,1,parts,0,recurringId}','"forged"'),
    jsonb_set(v_split,'{events,1,kind}','"expense"')
  ))
  loop
    begin
      perform private.rheomiq_guard_shared_purchase_groups('{}',v_bad);
      raise exception 'invalid grouped personal split accepted';
    exception when sqlstate '22023' then null;
    end;
  end loop;
  v_advance:='{"events":[{"id":"advance","sharedPurchaseGroupId":"advance","kind":"lending","date":"2026-10-10","updatedAt":"2026-10-10T00:00:00Z","amount":20,"person":"QA","accountId":"cash","receivableDelta":20,"legs":[{"accountId":"cash","amount":-20}]}]}'::jsonb;
  v_repayment:='{"id":"repay","repaymentForEventId":"advance","kind":"repayment","date":"2026-10-12","amount":8,"person":"QA","accountId":"bank","receivableDelta":-8,"legs":[{"accountId":"bank","amount":8}]}'::jsonb;
  v_advance:=jsonb_set(v_advance,'{events}',v_advance->'events'||jsonb_build_array(v_repayment));
  perform private.rheomiq_guard_shared_purchase_groups('{}',v_advance);
  begin
    perform private.rheomiq_guard_shared_purchase_groups(v_advance,v_advance #- '{events,0}');
    raise exception 'orphan repayment accepted';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform private.rheomiq_guard_shared_purchase_groups('{}',jsonb_set(v_advance,'{events,1,date}','"2026-10-09"'));
    raise exception 'predated repayment accepted';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform private.rheomiq_guard_shared_purchase_groups('{}',jsonb_set(v_advance,'{events}',v_advance->'events'||jsonb_build_array(v_repayment||'{"id":"repay2"}',v_repayment||'{"id":"repay3"}')));
    raise exception 'excess linked repayment accepted';
  exception when sqlstate '22023' then null;
  end;
end $$;
reset role;
