import { describe, expect, it } from 'vitest';
import { createEvent } from '../src/lib/domain.js';
import { assertLinkedLoanEdit, loanInstallmentPaymentPlan, loanOutstanding, loanPaidAmount, loanPaidCount, loanUndatedPaidBaseline, loanPaymentEvents, loanRemainingInstallments, loanPaymentInstallmentCount, loanVisualInstallmentProgress, preserveLoanPaymentLink, setLoanPaymentInstallmentCount } from '../src/lib/loans.js';
import { preserveLoanLegacyBaseline } from '../src/lib/loanLegacyBaseline.js';
import type { FinanceData, FinanceEvent, Loan } from '../src/types.js';

const loan: Loan = {
  id: 'loan-1',
  name: 'Test loan',
  total: 150,
  installment: 25,
  installments: 6,
  paidCount: 2,
};

const financeState = () => ({
  state: {
    loanExtra: { 'loan-1': 1 },
    events: [],
  },
}) as unknown as FinanceData;

describe('loan payment linkage', () => {
  it('does not mark a future linked installment as already paid at an earlier as-of date',()=>{
    const data=financeState();
    const future=createEvent({kind:'expense',date:'2026-09-10',amount:25,note:'Later installment',accountId:'cash'});
    future.loanId=loan.id;data.state.events=[future];
    expect(loanPaymentEvents(data,loan,'2026-08-17')).toHaveLength(0);
    expect(loanPaidCount(data,loan,'2026-08-17')).toBe(3);
    expect(loanUndatedPaidBaseline(data,loan)).toEqual({count:3,amount:75});
    expect(loanPaidAmount(data,loan,'2026-08-17')).toBe(75);
    expect(loanRemainingInstallments(data,loan,'2026-08-17')).toBe(3);
    expect(loanOutstanding(data,loan,'2026-08-17')).toBe(75);
    expect(loanInstallmentPaymentPlan(data,loan,1,'2026-08-17')).toMatchObject({firstInstallment:4,lastInstallment:4,amount:25});
    expect(loanPaymentEvents(data,loan,'2026-09-11')).toHaveLength(1);
    expect(loanPaidCount(data,loan,'2026-09-11')).toBe(4);
    expect(loanPaidAmount(data,loan,'2026-09-11')).toBe(100);
    expect(loanOutstanding(data,loan,'2026-09-11')).toBe(50);
    expect(loanRemainingInstallments(data,loan,'2026-09-11')).toBe(2);
    expect(loanPaidCount(data,loan)).toBe(4);
  });
  it('combines baseline, legacy extra and linked payment events, then reverses on deletion', () => {
    const data = financeState();
    const payment = createEvent({ kind: 'expense', date: '2026-08-17', amount: 25, note: 'installment', accountId: 'cash' });
    payment.loanId = loan.id;
    data.state.events = [payment];

    expect(loanPaidCount(data, loan)).toBe(4);

    data.state.events = [];
    expect(loanPaidCount(data, loan)).toBe(3);
  });

  it('preserves the loan association when a linked payment is edited and replaced', () => {
    const data = financeState();
    const original = createEvent({ kind: 'expense', date: '2026-08-17', amount: 25, note: 'installment', accountId: 'cash' });
    original.loanId = loan.id;
    setLoanPaymentInstallmentCount(original,2);
    data.state.events = [original];

    const edited = createEvent({ kind: 'expense', date: '2026-08-17', amount: 50, note: 'edited installment', accountId: 'cash' });
    edited.id = original.id;
    edited.createdAt = original.createdAt;
    preserveLoanPaymentLink(edited, original);
    data.state.events = (data.state.events ?? []).map((event) => event.id === edited.id ? edited : event);

    expect(edited.loanId).toBe(loan.id);
    expect(data.state.events).toHaveLength(1);
    expect(loanPaidCount(data, loan)).toBe(5);
  });

  it('persists explicit installment coverage and keeps legacy events backward compatible',()=>{
    const payment=createEvent({kind:'expense',date:'2026-08-17',amount:50,note:'2 installments',accountId:'cash'});
    setLoanPaymentInstallmentCount(payment,2);
    const restored=JSON.parse(JSON.stringify(payment)) as FinanceEvent;
    expect(restored.installmentCount).toBe(2);
    expect(loanPaymentInstallmentCount(restored)).toBe(2);
    const legacy={...restored};
    delete legacy.installmentCount;
    expect(loanPaymentInstallmentCount(legacy)).toBe(1);
  });

  it('caps derived progress at the configured installment count', () => {
    const data = financeState();
    data.state.loanExtra = { 'loan-1': 20 };
    expect(loanPaidCount(data, loan)).toBe(loan.installments);
  });

  it('counts one real payment as multiple covered installments when explicitly recorded',()=>{
    const data=financeState();
    const payment=createEvent({kind:'expense',date:'2026-08-17',amount:75,note:'3 installments',accountId:'cash'});
    payment.loanId=loan.id;
    setLoanPaymentInstallmentCount(payment,3);
    data.state.events=[payment];

    expect(loanPaidCount(data,loan)).toBe(6);
    expect(loanPaidAmount(data,loan)).toBe(150);
  });

  it('builds a consecutive multi-installment plan from the next unpaid installment',()=>{
    const data=financeState();
    expect(loanInstallmentPaymentPlan(data,loan,2)).toEqual({count:2,firstInstallment:4,lastInstallment:5,amount:50});
  });

  it('uses exact remaining outstanding for the final multi-installment payment instead of overpaying',()=>{
    const data=financeState();
    data.state.loanExtra={'loan-1':2};
    const roundedLoan={...loan,total:145};
    expect(loanInstallmentPaymentPlan(data,roundedLoan,3)).toEqual({count:2,firstInstallment:5,lastInstallment:6,amount:45});
  });

  it('settles the final forgiven balance exactly, blocks a second payment plan and leaves other loans independent (#649 I09.03)',()=>{
    const data=financeState(),forgiven={...loan,forgivenAmount:25};
    const seedEvents=structuredClone(data.state.events);
    expect(loanOutstanding(data,forgiven)).toBe(50);
    expect(loanInstallmentPaymentPlan(data,forgiven,3)).toEqual({count:3,firstInstallment:4,lastInstallment:6,amount:50});
    const closing=createEvent({kind:'expense',date:'2026-08-17',amount:50,note:'Final agreed settlement',accountId:'cash'});
    closing.loanId=forgiven.id;
    setLoanPaymentInstallmentCount(closing,3);
    data.state.events=[closing];
    expect(loanPaidCount(data,forgiven)).toBe(6);
    expect(loanOutstanding(data,forgiven)).toBe(0);
    expect(loanRemainingInstallments(data,forgiven)).toBe(0);
    expect(loanInstallmentPaymentPlan(data,forgiven,1)).toBeNull();
    expect(loanPaymentEvents(data,{...forgiven,id:'independent-loan'})).toEqual([]);
    data.state.events=seedEvents;
    expect(loanOutstanding(data,forgiven)).toBe(50);
    expect(loanInstallmentPaymentPlan(data,forgiven,1)).toMatchObject({firstInstallment:4,amount:25});
  });

  it('maps capped visual progress proportionally without showing completion early',()=>{
    expect(loanVisualInstallmentProgress(60,30)).toEqual({segments:60,paidSegments:30});
    expect(loanVisualInstallmentProgress(120,60)).toEqual({segments:60,paidSegments:30});
    expect(loanVisualInstallmentProgress(61,60)).toEqual({segments:60,paidSegments:59});
    expect(loanVisualInstallmentProgress(120,119)).toEqual({segments:60,paidSegments:59});
    expect(loanVisualInstallmentProgress(120,120)).toEqual({segments:60,paidSegments:60});
  });
  it('freezes legacy paid cents on preset changes while linked payments remain exact',()=>{
    const data=financeState();data.seed={loans:[loan]} as FinanceData['seed'];
    const updated=preserveLoanLegacyBaseline(data,{...loan,installment:31.45});
    expect(updated.legacyPaidAmount).toBe(75);
    expect(loanPaidAmount(data,updated)).toBe(75);
    const payment=createEvent({kind:'expense',date:'2026-08-17',amount:31.47,note:'Actual payment',accountId:'cash'});payment.loanId=loan.id;
    data.state.events=[payment];expect(loanPaidAmount(data,updated)).toBe(106.47);
    expect(loanPaidAmount(data,{...updated,installment:40.25})).toBe(106.47);
    expect(loanPaidCount(data,updated)).toBe(4);
  });
});

it('rejects reclassification of a reviewed linked installment or reversal of self-loan direction',()=>{
  const ordinary=createEvent({kind:'expense',date:'2026-08-12',amount:25,note:'Installment',accountId:'cash',loanId:'loan-1'});
  const transfer=createEvent({kind:'transfer',date:ordinary.date,amount:25,note:'Transfer',fromAccountId:'cash',toAccountId:'savings',loanId:'loan-1'});
  expect(()=>preserveLoanPaymentLink(transfer,ordinary)).toThrow();
  const data={seed:{accounts:[{id:'cash',kind:'cash',name:'Cash'},{id:'savings',kind:'savings',name:'Savings'}],loans:[]},state:{settings:{},customLoans:[{...loan,id:'self',kind:'self-loan'}],events:[]}} as unknown as FinanceData;
  const previous={...transfer,loanId:'self'};
  data.state.events=[previous];
  expect(()=>assertLinkedLoanEdit(data,{...previous,note:'Corrected note'},previous)).not.toThrow();
  expect(()=>assertLinkedLoanEdit(data,{...previous,fromAccountId:'savings',toAccountId:'cash'},previous)).toThrow();
  expect(()=>assertLinkedLoanEdit(data,{...previous,loanId:undefined},previous)).toThrow();
});
