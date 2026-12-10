import { describe, expect, it } from 'vitest';
import { entryDefaults, entryDraftError, loanDraftError, recurringDraftError } from '../src/lib/inputSemantics.js';
import type { FinanceSettings, Loan, RecurringItem } from '../src/types.js';

const settings: FinanceSettings = {
  excludedFromAvailable: [],
  accountNames: {},
  expenseCategories: ['Έξοδα'],
  incomeCategories: ['Μισθός'],
  customPresets: [],
  pinnedPresets: [],
  defaultExpenseAccount: 'expense-account',
  defaultIncomeAccount: 'income-account',
  defaultLoanAccount: 'expense-account',
};

const part = { id: 'p1', label: 'part', category: 'Έξοδα', amount: 10 };
const secondPart = { id: 'p2', label: 'part 2', category: 'Έξοδα', amount: 5 };

describe('finance input semantics', () => {
  it('uses income-specific account and category defaults', () => {
    expect(entryDefaults('income', settings, 'fallback')).toEqual({ accountId: 'income-account', category: 'Μισθός' });
    expect(entryDefaults('expense', settings, 'fallback')).toEqual({ accountId: 'expense-account', category: 'Έξοδα' });
  });

  it('requires attribution, an explicit reconciliation balance and positive split parts', () => {
    expect(entryDraftError('lending', { amount: '10', person: ' ', actualBalance: '', parts: [part] })).toMatch(/πρόσωπο/i);
    expect(entryDraftError('reconciliation', { amount: '', person: '', actualBalance: '', parts: [part] })).toMatch(/υπόλοιπο/i);
    expect(entryDraftError('split', { amount: '10', person: '', actualBalance: '', parts: [{ ...part, amount: 0 }] })).toMatch(/επιμέρους/i);
    expect(entryDraftError('split', { amount: '', person: '', actualBalance: '', parts: [part, secondPart] })).toBeNull();
  });

  it('refuses exponent, hex and overprecision input before generic or reconciliation finance posting',()=>{
    const draft={amount:'1e3',person:'Someone',actualBalance:'12.00',parts:[part,secondPart]};
    for(const kind of ['expense','income','transfer','refund','lending','repayment','saving_cash_offset'] as const){
      expect(entryDraftError(kind,draft)).toMatch(/ποσό/i);
    }
    expect(entryDraftError('expense',{...draft,amount:'0x10'})).toMatch(/ποσό/i);
    expect(entryDraftError('expense',{...draft,amount:'1.234'})).toMatch(/ποσό/i);
    expect(entryDraftError('expense',{...draft,amount:'0,01'})).toBeNull();
    expect(entryDraftError('reconciliation',{...draft,amount:'',actualBalance:'-12,34'})).toBeNull();
    expect(entryDraftError('reconciliation',{...draft,actualBalance:'-1e3'})).toMatch(/υπόλοιπο/i);
    expect(entryDraftError('reconciliation',{...draft,actualBalance:'0xFF'})).toMatch(/υπόλοιπο/i);
  });

  it('rejects a malformed optional reconciliation statement movement without changing valid signed cents',()=>{
    const draft={amount:'',person:'',actualBalance:'12,34',statementMovement:'1e3',parts:[part,secondPart]};
    expect(entryDraftError('reconciliation',draft)).toMatch(/κίνηση λογαριασμού/i);
    expect(entryDraftError('reconciliation',{...draft,statementMovement:'0x10'})).toMatch(/κίνηση λογαριασμού/i);
    expect(entryDraftError('reconciliation',{...draft,statementMovement:'-0,001'})).toMatch(/κίνηση λογαριασμού/i);
    expect(entryDraftError('reconciliation',{...draft,statementMovement:'-10,05'})).toBeNull();
    expect(entryDraftError('reconciliation',{...draft,statementMovement:''})).toBeNull();
  });

  it('rejects unbookable fractional cents in split parts, loan totals, installments and recurring drafts',()=>{
    const entry={amount:'',person:'',actualBalance:'',parts:[part,secondPart]};
    for(const amount of [0.0001,0.001,0.005,1.005,2.999]){
      expect(entryDraftError('split',{...entry,parts:[{...part,amount},secondPart]})).toMatch(/επιμέρους/);
    }
    expect(entryDraftError('split',{...entry,parts:[{...part,amount:0.01},{...secondPart,amount:0.2}]})).toBeNull();
    const loan:Loan={id:'loan',name:'Loan',total:100,installment:25,installments:4,paidCount:1};
    for(const amount of [0.0001,0.001,1.005,2.999]){
      expect(loanDraftError({...loan,total:amount})).toMatch(/συνολικό ποσό/);
      expect(loanDraftError({...loan,installment:amount})).toMatch(/δόση/);
    }
    expect(loanDraftError({...loan,total:0.01,installment:0.01})).toBeNull();
    const recurring:RecurringItem={id:'rec',name:'Rent',amount:500,day:1,accountId:'expense-account',category:'Έξοδα',active:true};
    for(const amount of [0.0001,0.001,1.005,2.999]){
      expect(recurringDraftError({...recurring,amount})).toMatch(/ποσό/);
    }
    expect(recurringDraftError({...recurring,amount:0.01})).toBeNull();
  });

  it('rejects invalid loan installment counts and paid baselines', () => {
    const valid: Loan = { id: 'loan', name: 'Loan', total: 100, installment: 25, installments: 4, paidCount: 1 };
    expect(loanDraftError(valid)).toBeNull();
    expect(loanDraftError({ ...valid, installments: 0 })).toMatch(/δόσεων/i);
    expect(loanDraftError({ ...valid, installments: 2.5 })).toMatch(/δόσεων/i);
    expect(loanDraftError({ ...valid, paidCount: 5 })).toMatch(/πληρωμένες/i);
  });

  it('rejects non-positive recurring amounts and invalid calendar days', () => {
    const valid: RecurringItem = { id: 'rec', name: 'Rent', amount: 500, day: 1, accountId: 'expense-account', category: 'Έξοδα', active: true };
    expect(recurringDraftError(valid)).toBeNull();
    expect(recurringDraftError({ ...valid, amount: 0 })).toMatch(/ποσό/i);
    expect(recurringDraftError({ ...valid, day: 32 })).toMatch(/ημέρα/i);
    expect(recurringDraftError({ ...valid, day: 1.5 })).toMatch(/ημέρα/i);
  });
});

it('chooses real eligible custom defaults without silently selecting a missing, hidden or synthetic account',()=>{
  expect(entryDefaults('expense',{...settings,defaultExpenseAccount:'custom-real'},'fallback',['fallback','custom-real']).accountId).toBe('custom-real');
  expect(entryDefaults('income',{...settings,defaultIncomeAccount:'hidden'},'fallback',['fallback']).accountId).toBe('fallback');
  expect(entryDefaults('expense',{...settings,defaultExpenseAccount:'credit-card'},'missing',['custom-real']).accountId).toBe('custom-real');
  expect(entryDefaults('expense',settings,'missing',[]).accountId).toBe('');
});
