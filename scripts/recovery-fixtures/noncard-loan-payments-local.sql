-- Synthetic M4b helper boundary; no production data.
set role authenticated;
do $$
declare
  v_seed jsonb:='{"accounts":[{"id":"bank","kind":"bank"}],"loans":[]}';
  v_base jsonb:='{"customLoans":[{"id":"loan","name":"Bank loan","total":120,"installment":30,"installments":4,"accountingMode":"liability-repayment","principalBaseline":{"date":"2026-11-30","principal":100}}],"events":[]}';
  v_payment jsonb:='{"id":"pay","kind":"loan_payment","date":"2026-12-01","loanId":"loan","accountId":"bank","amount":25.37,"loanAllocation":{"principal":20.1,"interest":4.27,"fee":1},"installmentCount":0,"category":"Fees","legs":[{"accountId":"bank","amount":-25.37}]}';
  v_state jsonb; v_bad jsonb; v_reverified jsonb; v_case record;
begin
  v_state:=jsonb_set(v_base,'{events}',jsonb_build_array(v_payment));
  perform private.rheomiq_guard_loan_liability(v_seed,v_base,v_state);
  perform private.rheomiq_guard_loan_liability(v_seed,null,v_state);
  perform private.rheomiq_guard_loan_liability(v_seed,v_state,v_base);
  perform private.rheomiq_guard_loan_liability(v_seed,v_state,jsonb_set(v_state,'{events,0,note}','"corrected"'));
  -- A nominal schedule is not an authoritative maximum for actual cash.
  perform private.rheomiq_guard_loan_liability(v_seed,null,jsonb_set(v_state,'{customLoans,0,total}','20'));
  begin
    perform private.rheomiq_guard_loan_liability(jsonb_set(v_seed,'{accounts,0,kind}','"credit"'),null,
      v_state||'{"settings":{"customAccounts":[{"id":"bank","kind":"bank"}]}}'::jsonb);
    raise exception 'M4b shadowed custom account bypassed canonical credit boundary';
  exception when sqlstate '22023' then null;
  end;
  v_reverified:=jsonb_set(jsonb_set(v_state,'{customLoans,0,principalBaseline}','{"date":"2026-12-01","principal":81}'),'{customLoans,0,principalEvidenceHistory}','[{"date":"2026-11-30","principal":100,"reason":"Lender statement"}]');
  perform private.rheomiq_guard_loan_liability(v_seed,v_state,v_reverified);
  perform private.rheomiq_guard_loan_liability(v_seed,null,v_reverified);
  perform private.rheomiq_guard_loan_liability(v_seed,v_reverified,v_reverified);
  for v_case in select * from (values
    ('no prior evidence',v_state,v_reverified #- '{customLoans,0,principalEvidenceHistory}'),
    ('wrong prior amount',v_state,jsonb_set(v_reverified,'{customLoans,0,principalEvidenceHistory,0,principal}','99')),
    ('missing reason',v_state,jsonb_set(v_reverified,'{customLoans,0,principalEvidenceHistory,0,reason}','"   "')),
    ('same-revision deletion',v_state,jsonb_set(v_reverified,'{events}','[]')),
    ('tampered prior reason',v_reverified,jsonb_set(v_reverified,'{customLoans,0,principalEvidenceHistory,0,reason}','"Edited"')),
    ('removed prior history',v_reverified,v_reverified #- '{customLoans,0,principalEvidenceHistory}')
  ) cases(label,prior,body) loop
    if v_case.body is null or v_case.body is not distinct from v_case.prior then
      raise exception 'M4b invalid re-verification fixture: %',v_case.label;
    end if;
    begin
      perform private.rheomiq_guard_loan_liability(v_seed,v_case.prior,v_case.body);
      raise exception 'M4b invalid re-verification accepted: %',v_case.label;
    exception when sqlstate '22023' then null;
    end;
  end loop;
  -- Check that the deliberately malformed array exists before invoking the
  -- guard: JSON operators share precedence with concatenation in PostgreSQL.
  v_bad:=jsonb_set(v_state,'{events,0,legs}',(v_payment->'legs')||(v_payment->'legs'));
  if jsonb_array_length(v_bad#>'{events,0,legs}') is distinct from 2 then
    raise exception 'M4b extra-leg fixture failed to construct two legs';
  end if;
  for v_case in select * from (values
    ('missing allocation',v_state #- '{events,0,loanAllocation}'),
    ('wrong kind',jsonb_set(v_state,'{events,0,kind}','"expense"')),
    ('incorrect amount',jsonb_set(v_state,'{events,0,loanAllocation,fee}','2')),
    ('fractional cent',jsonb_set(v_state,'{events,0,loanAllocation,fee}','1.001')),
    ('unknown loan',jsonb_set(v_state,'{events,0,loanId}','"missing"')),
    ('self loan',jsonb_set(v_state,'{customLoans,0,kind}','"self-loan"')),
    ('wrong mode',jsonb_set(v_state,'{customLoans,0,accountingMode}','"expense-per-installment"')),
    ('wrong cash account',jsonb_set(jsonb_set(v_state,'{events,0,accountId}','"missing"'),'{events,0,legs,0,accountId}','"missing"')),
    ('extra cash leg',v_bad),
    ('synthetic credit delta',jsonb_set(v_state,'{events,0,creditDelta}','25.37')),
    ('null credit delta',jsonb_set(v_state,'{events,0,creditDelta}','null')),
    ('sub-cent credit delta',jsonb_set(v_state,'{events,0,creditDelta}','0.000000001')),
    ('invalid date',jsonb_set(v_state,'{events,0,date}','"2026-12-32"')),
    ('excess principal',jsonb_set(v_state,'{customLoans,0,principalBaseline,principal}','20')),
    ('negative completed installments',jsonb_set(v_state,'{events,0,installmentCount}','-1')),
    ('excess completed installments',jsonb_set(v_state,'{events,0,installmentCount}','5')),
    ('negative legacy count',v_state||'{"loanExtra":{"loan":-1}}'::jsonb)
  ) cases(label,body) loop
    if v_case.body is null or v_case.body is not distinct from v_state then
      raise exception 'M4b malformed fixture did not construct a distinct document: %',v_case.label;
    end if;
    begin
      perform private.rheomiq_guard_loan_liability(v_seed,null,v_case.body);
      raise exception 'M4b malformed state accepted: %',v_case.label;
    exception when sqlstate '22023' then null;
    end;
  end loop;
  -- Unlike malformed mutation fixtures, these intentionally pass null or
  -- non-object documents to verify the helper's explicit input boundary.
  for v_case in select * from (values
    ('SQL null',null::jsonb),
    ('JSON null','null'::jsonb),
    ('array','[]'::jsonb),
    ('null events','{"events":null}'::jsonb),
    ('object events','{"events":{}}'::jsonb)
  ) cases(label,body) loop
    begin
      perform private.rheomiq_guard_loan_liability(v_seed,null,v_case.body);
      raise exception 'M4b invalid document accepted: %',v_case.label;
    exception when sqlstate '22023' then null;
    end;
  end loop;
  for v_case in select * from (values
    ('stripped baseline',v_state #- '{customLoans,0,principalBaseline}'),
    ('converted event',(jsonb_set(v_state,'{events,0,kind}','"expense"')) #- '{events,0,loanAllocation}'),
    ('backdated payment',jsonb_set(v_state,'{events,0,date}','"2026-11-30"')),
    ('new unallocated expense',jsonb_set(v_state,'{events}',(v_state->'events')||jsonb_build_array((v_payment||'{"id":"unallocated","kind":"expense"}')-'loanAllocation')))
  ) cases(label,body) loop
    if v_case.body is null or v_case.body is not distinct from v_state then
      raise exception 'M4b transition fixture did not construct a distinct document: %',v_case.label;
    end if;
    begin
      perform private.rheomiq_guard_loan_liability(v_seed,v_state,v_case.body);
      raise exception 'M4b invalid transition accepted: %',v_case.label;
    exception when sqlstate '22023' then null;
    end;
  end loop;
end $$;
reset role;
