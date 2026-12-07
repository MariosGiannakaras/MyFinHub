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
  -- Match effectiveLegacySemantics: note-only suggestions are advisory,
  -- while an explicitly stored Pay & Save mechanism category is classified.
  bad:='{"customTransactions":[{"id":"note-only","type":"expense","amount":3,"accountId":"bank","category":"Food","note":"Pay&Save","recurringId":"plan"}]}'::jsonb;
  perform private.rheomiq_guard_legacy_allocations(seed,'{}',bad);
  perform private.rheomiq_guard_legacy_allocations(seed,'{}',bad||'{"reviewDecisions":{"note-only":{"status":"snoozed","semanticKind":"saving_cash_offset"}}}'::jsonb);
  begin
    perform private.rheomiq_guard_legacy_allocations(seed,'{}',jsonb_set(bad,'{customTransactions,0,category}','"Pay & Save"'));
    raise exception 'classified savings accepted as recurring expense';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform private.rheomiq_guard_legacy_allocations(seed,'{}',bad||'{"reviewDecisions":{"note-only":{"status":"confirmed","semanticKind":"saving_cash_offset"}}}'::jsonb);
    raise exception 'confirmed savings accepted as recurring expense';
  exception when sqlstate '22023' then null;
  end;
  -- The optional ampersand owns its following whitespace; keep the same
  -- accepted category language as the non-overlapping application pattern.
  perform private.rheomiq_guard_legacy_allocations(seed,'{}',jsonb_set(bad,'{customTransactions,0,category}',to_jsonb('Pay'||repeat(' ',1000)||'not-save')));
  begin
    perform private.rheomiq_guard_legacy_allocations(seed,'{}',jsonb_set(bad,'{customTransactions,0,category}',to_jsonb('Pay'||repeat(' ',1000)||'Save')));
    raise exception 'classified savings without ampersand accepted as recurring expense';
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
