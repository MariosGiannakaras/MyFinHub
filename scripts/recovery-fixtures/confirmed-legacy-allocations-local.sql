-- Synthetic direct-RPC guard proof; disposable local database only.
set role authenticated;
do $$
declare
  seed jsonb:='{"accounts":[{"id":"bank"}],"transactions":[{"id":"legacy","type":"expense","amount":10,"accountId":"bank"}],"recurring":[{"id":"plan"}]}'::jsonb;
  valid jsonb:='{"reviewDecisions":{"legacy":{"status":"confirmed","semanticKind":"split","parts":[{"id":"one","amount":4,"kind":"expense","recurringId":"plan"},{"id":"two","amount":6,"kind":"transfer"}]}}}'::jsonb;
  bad jsonb;
begin
  perform private.rheomiq_guard_legacy_allocations(seed,null,valid);
  begin
    perform private.rheomiq_guard_legacy_allocations(seed,valid,valid||jsonb_build_object('customTransactions',seed->'transactions'));
    raise exception 'ambiguous transaction identity accepted';
  exception when sqlstate '22023' then null;
  end;
  bad:=jsonb_set(valid,'{reviewDecisions,legacy,parts,1,amount}','5');
  begin
    perform private.rheomiq_guard_legacy_allocations(seed,null,bad);
    raise exception 'unbalanced split accepted';
  exception when sqlstate '22023' then null;
  end;
  -- An unchanged old anomaly without a new attribution remains readable.
  bad:=bad #- '{reviewDecisions,legacy,parts,0,recurringId}';
  perform private.rheomiq_guard_legacy_allocations(seed,bad,bad);
  begin
    perform private.rheomiq_guard_legacy_allocations(seed,'{}',jsonb_set(valid,'{reviewDecisions,legacy,parts,0,recurringId}','"missing"'));
    raise exception 'unknown recurring identity accepted';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform private.rheomiq_guard_legacy_allocations(seed,'{}',jsonb_set(valid,'{reviewDecisions,legacy,parts,1,amount}','6.001'));
    raise exception 'sub-cent part accepted';
  exception when sqlstate '22023' then null;
  end;
  bad:='{"events":[{"id":"old","kind":"card_payment","loanId":"loan","amount":10}]}'::jsonb;
  perform private.rheomiq_guard_legacy_allocations(seed,bad,bad);
  begin
    perform private.rheomiq_guard_legacy_allocations(seed,'{}',bad);
    raise exception 'generic loan settlement accepted';
  exception when sqlstate '22023' then null;
  end;
end $$;
reset role;
