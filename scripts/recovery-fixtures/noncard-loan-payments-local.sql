-- Synthetic M4b helper boundary; no production data.
set role authenticated;
do $$
declare
  v_seed jsonb:='{"accounts":[{"id":"bank","kind":"bank"}],"loans":[]}';
  v_base jsonb:='{"customLoans":[{"id":"loan","name":"Bank loan","total":120,"installment":30,"installments":4,"accountingMode":"liability-repayment","principalBaseline":{"date":"2026-11-30","principal":100}}],"events":[]}';
  v_payment jsonb:='{"id":"pay","kind":"loan_payment","date":"2026-12-01","loanId":"loan","accountId":"bank","amount":25.37,"loanAllocation":{"principal":20.1,"interest":4.27,"fee":1},"installmentCount":0,"category":"Fees","legs":[{"accountId":"bank","amount":-25.37}]}';
  v_state jsonb; v_bad jsonb; v_case record;
begin
  v_state:=jsonb_set(v_base,'{events}',jsonb_build_array(v_payment));
  perform private.rheomiq_guard_loan_liability(v_seed,v_base,v_state);
  perform private.rheomiq_guard_loan_liability(v_seed,null,v_state);
  perform private.rheomiq_guard_loan_liability(v_seed,v_state,v_base);
  perform private.rheomiq_guard_loan_liability(v_seed,v_state,jsonb_set(v_state,'{events,0,note}','"corrected"'));
  for v_case in select * from (values
    ('missing allocation',v_state #- '{events,0,loanAllocation}'),
    ('wrong kind',jsonb_set(v_state,'{events,0,kind}','"expense"')),
    ('incorrect amount',jsonb_set(v_state,'{events,0,loanAllocation,fee}','2')),
    ('fractional cent',jsonb_set(v_state,'{events,0,loanAllocation,fee}','1.001')),
    ('unknown loan',jsonb_set(v_state,'{events,0,loanId}','"missing"')),
    ('self loan',jsonb_set(v_state,'{customLoans,0,kind}','"self-loan"')),
    ('wrong mode',jsonb_set(v_state,'{customLoans,0,accountingMode}','"expense-per-installment"')),
    ('wrong cash account',jsonb_set(jsonb_set(v_state,'{events,0,accountId}','"missing"'),'{events,0,legs,0,accountId}','"missing"')),
    ('extra cash leg',jsonb_set(v_state,'{events,0,legs}',v_payment->'legs'||v_payment->'legs')),
    ('synthetic credit delta',jsonb_set(v_state,'{events,0,creditDelta}','25.37')),
    ('null credit delta',jsonb_set(v_state,'{events,0,creditDelta}','null')),
    ('sub-cent credit delta',jsonb_set(v_state,'{events,0,creditDelta}','0.000000001')),
    ('invalid date',jsonb_set(v_state,'{events,0,date}','"2026-12-32"')),
    ('excess principal',jsonb_set(v_state,'{customLoans,0,principalBaseline,principal}','20')),
    ('negative completed installments',jsonb_set(v_state,'{events,0,installmentCount}','-1')),
    ('excess completed installments',jsonb_set(v_state,'{events,0,installmentCount}','5')),
    ('excess gross payment',jsonb_set(v_state,'{customLoans,0,total}','20'))
  ) cases(label,body) loop
    begin
      perform private.rheomiq_guard_loan_liability(v_seed,null,v_case.body);
      raise exception 'M4b malformed state accepted: %',v_case.label;
    exception when sqlstate '22023' then null;
    end;
  end loop;
  for v_case in select * from (values
    ('stripped baseline',v_state #- '{customLoans,0,principalBaseline}'),
    ('converted event',(jsonb_set(v_state,'{events,0,kind}','"expense"')) #- '{events,0,loanAllocation}'),
    ('backdated payment',jsonb_set(v_state,'{events,0,date}','"2026-11-30"')),
    ('new unallocated expense',jsonb_set(v_state,'{events}',v_state->'events'||jsonb_build_array((v_payment||'{"id":"unallocated","kind":"expense"}')-'loanAllocation')))
  ) cases(label,body) loop
    begin
      perform private.rheomiq_guard_loan_liability(v_seed,v_state,v_case.body);
      raise exception 'M4b invalid transition accepted: %',v_case.label;
    exception when sqlstate '22023' then null;
    end;
  end loop;
end $$;
reset role;
