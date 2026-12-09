import { applyExpenseAnalysisEdit, expenseAnalysis } from '../src/lib/expenseAnalysis.js';
import { migrateProductData } from '../src/lib/productMigration.js';
import { describe, expect, it } from 'vitest';
import { accountBalances, createEvent, flowImpactEvent, monthlyFlow } from '../src/lib/domain.js';
import { assertExplicitLoanMetadataChange, evidencedLoanPrincipal, loanPaidCount, loanOutstanding, withExplicitLoanPayment } from '../src/lib/loans.js';
import { expenseAllocations } from '../src/lib/financeProjections.js';
import type { FinanceData, FinanceEvent } from '../src/types.js';
import { validateCompleteFinanceData } from '../server/financeDataValidation.js';
import { validateChangedFinanceDraftCents, validateChangedFinanceEventCents, validateCompleteFinanceSemantics, validateFinanceStateSemantics, validateImportedReviewAllocations } from '../server/financeSemanticValidation.js';

function baseData():FinanceData{
  return {
    app:'RheomIQ',
    schemaVersion:3,
    updatedAt:'2026-10-01T00:00:00.000Z',
    seed:{
      accounts:[
        {id:'bank',name:'Bank',kind:'bank'},
        {id:'savings',name:'Savings',kind:'savings'},
        {id:'cash',name:'Cash',kind:'cash'},
      ],
      months:[],
      transactions:[],
      snapshots:[],
      recurring:[],
      subscriptions:[],
      loans:[],
      lending:[],
      stats:{},
    },
    state:{
      customTransactions:[],
      overrides:{},
      deleted:[],
      recurringCustom:[],
      recurringOverrides:{},
      loanExtra:{},
      loanOverrides:{},
      customLoans:[],
      lendingCustom:[],
      settings:{
        excludedFromAvailable:['savings'],
        accountNames:{},
        expenseCategories:['Άλλο'],
        incomeCategories:['Μισθός'],
        customPresets:[],
        pinnedPresets:[],
        defaultExpenseAccount:'bank',
        defaultIncomeAccount:'bank',
        defaultLoanAccount:'bank',
      },
      events:[],
      reviewDecisions:{},
      scheduled:[],
      attentionDecisions:{},
      budgets:[],
      savingsGoals:[],
      transactionRules:[],
    },
  };
}

function canonicalEvents():FinanceEvent[]{
  return [
    createEvent({kind:'expense',date:'2026-10-01',amount:10,note:'Expense',accountId:'bank'}),
    createEvent({kind:'income',date:'2026-10-01',amount:20,note:'Income',accountId:'bank'}),
    createEvent({kind:'transfer',date:'2026-10-01',amount:30,note:'Transfer',fromAccountId:'bank',toAccountId:'savings'}),
    createEvent({kind:'withdrawal',date:'2026-10-01',amount:40,note:'Withdrawal',fromAccountId:'bank',toAccountId:'cash'}),
    createEvent({kind:'saving_cash_offset',date:'2026-10-01',amount:50,note:'Saving',fromAccountId:'bank',toAccountId:'savings'}),
    createEvent({kind:'refund',date:'2026-10-01',amount:6,note:'Refund',accountId:'bank'}),
    createEvent({kind:'lending',date:'2026-10-01',amount:7,note:'Lend',accountId:'bank',person:'Alex'}),
    createEvent({kind:'repayment',date:'2026-10-01',amount:4,note:'Repay',accountId:'bank',person:'Alex'}),
    createEvent({kind:'card_purchase',date:'2026-10-01',amount:60,note:'Card'}),
    createEvent({kind:'card_payment',date:'2026-10-01',amount:25,note:'Card payment',fromAccountId:'bank'}),
    createEvent({kind:'reconciliation',date:'2026-10-01',amount:100,note:'Correction',accountId:'bank',actualBalance:900,currentBalance:1000}),
    createEvent({
      kind:'split',date:'2026-10-01',amount:15,note:'Split',accountId:'bank',
      parts:[
        {id:'p1',label:'A',category:'Άλλο',amount:5,kind:'expense'},
        {id:'p2',label:'B',category:'Άλλο',amount:10,kind:'expense'},
      ],
    }),
  ];
}

describe('finance persistence semantic invariants',()=>{
  it('rejects invalid new import allocations without breaking stored-document read compatibility (#649 M5b)',()=>{
    const data=baseData();
    data.seed.transactions=[{id:'legacy',date:'2026-10-01',type:'expense',accountId:'bank',amount:10,note:'',category:'Άλλο'}];
    const parts=[{id:'a',label:'Own',category:'Άλλο',amount:6.25,kind:'expense' as const},{id:'b',label:'Transfer',category:'Άλλο',amount:3.75,kind:'transfer' as const}];
    const decision={status:'confirmed' as const,semanticKind:'split' as const,decidedAt:data.updatedAt,parts};
    data.state.reviewDecisions={legacy:decision};
    expect(()=>validateImportedReviewAllocations(data)).not.toThrow();
    data.state.reviewDecisions={legacy:{...decision,parts:[{...parts[0]!,amount:6.251},parts[1]!]}};
    expect(()=>validateCompleteFinanceData(data)).not.toThrow();
    expect(()=>validateImportedReviewAllocations(data)).toThrow(/Sub-cent confirmed import split part/);
    data.state.reviewDecisions={legacy:{...decision,parts:[{...parts[0]!,amount:7},parts[1]!]}};
    expect(()=>validateImportedReviewAllocations(data)).toThrow(/Split parts do not balance/);
    data.state.reviewDecisions={legacy:{...decision,parts:[parts[0]!,{...parts[1]!,id:'a'}]}};
    expect(()=>validateImportedReviewAllocations(data)).toThrow(/Duplicate split part id/);
    data.state.reviewDecisions={missing:decision};
    expect(()=>validateImportedReviewAllocations(data)).toThrow(/no matching historical transaction/);
    data.state.reviewDecisions={legacy:{...decision,status:'kept'}};
    expect(()=>validateImportedReviewAllocations(data)).not.toThrow();
  });
  it('accepts the canonical domain event shapes',()=>{
    const data=baseData();
    data.state.events=canonicalEvents();
    expect(()=>validateFinanceStateSemantics(data.state)).not.toThrow();
    expect(()=>validateCompleteFinanceSemantics(data)).not.toThrow();
    expect(()=>validateCompleteFinanceData(data)).not.toThrow();
  });


  it('rejects newly added or changed sub-cent events before the revision-locked persistence RPC',()=>{
    const previous=baseData();
    const event=createEvent({kind:'expense',date:'2026-10-01',amount:10,note:'Valid',accountId:'bank'});
    previous.state.events=[event];
    const tampered={...event,amount:10.001,legs:[{accountId:'bank',amount:-10.001}]};
    const candidate:FinanceData={...previous,state:{...previous.state,events:[tampered]}};
    // Existing range/leg semantic validation rounds both values; the mutable
    // write gate must reject the actual unrounded values before RPC.
    expect(()=>validateFinanceStateSemantics(candidate.state)).not.toThrow();
    expect(()=>validateChangedFinanceEventCents(candidate,previous)).toThrow(/Sub-cent mutable event field.*amount/);
    const newEvent={...tampered,id:'new-unsafe-event'};
    expect(()=>validateChangedFinanceEventCents(
      {...previous,state:{...previous.state,events:[event,newEvent]}},previous
    )).toThrow(/Sub-cent mutable event field/);
    const amountOkLegBad={...event,legs:[{accountId:'bank',amount:-10.001}]};
    expect(()=>validateChangedFinanceEventCents(
      {...previous,state:{...previous.state,events:[amountOkLegBad]}},previous
    )).toThrow(/Sub-cent mutable event field.*leg/);
    expect(()=>validateChangedFinanceEventCents(previous,previous)).not.toThrow();
  });

  it('permits unrelated edits to grandfathered monetary fields but rejects monetary changes and split/funding tampering',()=>{
    const previous=baseData();
    const old=createEvent({kind:'expense',date:'2026-10-01',amount:10,note:'Old',accountId:'bank'});
    const historical={...old,amount:10.001,legs:[{accountId:'bank',amount:-10.001}]};
    previous.state.events=[historical];
    const noteOnly:FinanceData={...previous,state:{...previous.state,events:[{...historical,note:'Corrected note'}]}};
    expect(()=>validateChangedFinanceEventCents(noteOnly,previous)).not.toThrow();
    const changed={...historical,amount:10.002,legs:[{accountId:'bank',amount:-10.002}]};
    expect(()=>validateChangedFinanceEventCents(
      {...previous,state:{...previous.state,events:[changed]}},previous
    )).toThrow(/Sub-cent mutable event field/);

    const split=createEvent({kind:'split',date:'2026-10-01',amount:10,note:'Split',accountId:'bank',parts:[
      {id:'p1',label:'A',category:'Άλλο',amount:4},
      {id:'p2',label:'B',category:'Άλλο',amount:6},
    ]});
    const splitData={...previous,state:{...previous.state,events:[split]}};
    const tamperedSplit={...split,parts:[{...split.parts![0]!,amount:4.001},split.parts![1]!]};
    expect(()=>validateChangedFinanceEventCents(
      {...splitData,state:{...splitData.state,events:[tamperedSplit]}},splitData
    )).toThrow(/Sub-cent mutable event field.*part/);

    const funded={...old,funding:[{kind:'account' as const,sourceId:'bank',amount:4},{kind:'account' as const,sourceId:'cash',amount:6}],legs:[{accountId:'bank',amount:-4},{accountId:'cash',amount:-6}]};
    const fundData={...previous,state:{...previous.state,events:[funded]}};
    expect(()=>validateChangedFinanceEventCents(
      {...fundData,state:{...fundData.state,events:[{...funded,funding:[{...funded.funding[0]!,amount:4.001},funded.funding[1]!]}]}},fundData
    )).toThrow(/Sub-cent mutable event field.*funding/);
  });


  it('rejects direct mutable fractional-cent obligations and budgets while leaving unchanged historical amounts untouched',()=>{
    const old=baseData();
    const next:FinanceData={...old,state:{...old.state,
      recurringCustom:[{id:'bill',name:'Bill',amount:10.001,accountId:'bank',category:'Άλλο',active:true}],
    }};
    expect(()=>validateChangedFinanceDraftCents(next,old)).toThrow(/Sub-cent mutable recurring.*amount/);
    const recurring={...next.state.recurringCustom![0]!,amount:10.01};
    next.state.recurringCustom=[recurring];
    expect(()=>validateChangedFinanceDraftCents(next,old)).not.toThrow();
    next.state.recurringCustom=[{...recurring,estimateMin:1.001,estimateMax:20}];
    expect(()=>validateChangedFinanceDraftCents(next,old)).toThrow(/Sub-cent mutable recurring.*estimateMin/);
    next.state.recurringCustom=[recurring];
    next.state.customLoans=[{id:'loan',name:'Loan',total:100,installment:0.001,installments:10}];
    expect(()=>validateChangedFinanceDraftCents(next,old)).toThrow(/Sub-cent mutable loan.*installment/);
    next.state.customLoans=[{id:'loan',name:'Loan',total:100,installment:10,installments:10}];
    next.state.scheduled=[{id:'scheduled',kind:'expense',dueDate:'2026-10-01',amount:5.001,note:'Due',accountId:'bank',status:'pending',createdAt:old.updatedAt,updatedAt:old.updatedAt}];
    expect(()=>validateChangedFinanceDraftCents(next,old)).toThrow(/Sub-cent mutable scheduled.*amount/);
    next.state.scheduled=[];
    next.state.budgets=[{id:'budget',month:'2026-10',scope:'overall',amount:20.001,createdAt:old.updatedAt,updatedAt:old.updatedAt}];
    expect(()=>validateChangedFinanceDraftCents(next,old)).toThrow(/Sub-cent mutable budget.*amount/);
    next.state.budgets=[];
    next.state.savingsGoals=[{id:'goal',name:'Goal',targetAmount:30.001,createdAt:old.updatedAt,updatedAt:old.updatedAt}];
    expect(()=>validateChangedFinanceDraftCents(next,old)).toThrow(/Sub-cent mutable saving-goal.*targetAmount/);
    next.state.savingsGoals=[{...next.state.savingsGoals[0]!,targetAmount:30.01}];
    expect(()=>validateChangedFinanceDraftCents(next,old)).not.toThrow();
  });

  it('allows note-only edits to pre-existing sub-cent loan, recurring and budget values, not newly changed money',()=>{
    const previous=baseData();
    const oldRecurring={id:'bill',name:'Old bill',amount:10.001,accountId:'bank',category:'Άλλο',active:true};
    const oldLoan={id:'loan',name:'Old loan',total:100.001,installment:10.001,installments:10};
    const oldBudget={id:'budget',month:'2026-10',scope:'overall' as const,amount:20.001,createdAt:previous.updatedAt,updatedAt:previous.updatedAt};
    previous.state.recurringCustom=[oldRecurring];
    previous.state.customLoans=[oldLoan];
    previous.state.budgets=[oldBudget];
    const edited:FinanceData={...previous,state:{...previous.state,
      recurringCustom:[{...oldRecurring,name:'Updated bill'}],
      customLoans:[{...oldLoan,name:'Updated loan'}],
      budgets:[{...oldBudget,updatedAt:'2026-10-02T00:00:00.000Z'}],
    }};
    expect(()=>validateChangedFinanceDraftCents(edited,previous)).not.toThrow();
    edited.state.customLoans=[{...oldLoan,installment:10.002}];
    expect(()=>validateChangedFinanceDraftCents(edited,previous)).toThrow(/Sub-cent mutable loan.*installment/);
  });


  it('protects new/edited credit limits, global budget and owner-confirmed lending plans while preserving unchanged legacy values',()=>{
    const previous=baseData();
    const card={id:'card',bankId:'bank',nickname:'Credit',kind:'credit' as const,network:'visa' as const,active:true,createdAt:previous.updatedAt,updatedAt:previous.updatedAt};
    const plan={id:'settlement',person:'Alex',asOf:'2026-10-01',firstDueDate:'2026-11-01',total:30,installments:3,everyMonths:1,confirmedAt:previous.updatedAt};
    const next:FinanceData={...previous,state:{...previous.state,
      cards:[{...card,creditLimit:100.001}],
    }};
    expect(()=>validateChangedFinanceDraftCents(next,previous)).toThrow(/Sub-cent mutable credit-card.*creditLimit/);
    next.state.cards=[{...card,creditLimit:100}];
    next.state.lendingPlans=[{...plan,total:30.001}];
    expect(()=>validateChangedFinanceDraftCents(next,previous)).toThrow(/Sub-cent mutable lending-settlement.*total/);
    next.state.lendingPlans=[plan];
    next.state.settings={...previous.state.settings,monthlyBudget:120.001};
    expect(()=>validateChangedFinanceDraftCents(next,previous)).toThrow(/Sub-cent mutable settings.*monthlyBudget/);
    next.state.settings={...previous.state.settings,creditLimit:500.001};
    expect(()=>validateChangedFinanceDraftCents(next,previous)).toThrow(/Sub-cent mutable settings.*creditLimit/);
    next.state.settings={...previous.state.settings,monthlyBudget:120.01,creditLimit:500.01};
    expect(()=>validateChangedFinanceDraftCents(next,previous)).not.toThrow();
    const historical:FinanceData={...previous,state:{...previous.state,
      cards:[{...card,creditLimit:100.001}],lendingPlans:[{...plan,total:30.001}],
      settings:{...previous.state.settings,monthlyBudget:120.001},
    }};
    const noteOnly:FinanceData={...historical,state:{...historical.state,
      cards:[{...historical.state.cards![0]!,nickname:'Renamed'}],
      lendingPlans:[{...historical.state.lendingPlans![0]!,confirmedAt:'2026-10-02T00:00:00.000Z'}],
      settings:{...historical.state.settings,defaultExpenseAccount:'cash'},
    }};
    expect(()=>validateChangedFinanceDraftCents(noteOnly,historical)).not.toThrow();
    noteOnly.state.cards=[{...noteOnly.state.cards![0]!,creditLimit:100.002}];
    expect(()=>validateChangedFinanceDraftCents(noteOnly,historical)).toThrow(/Sub-cent mutable credit-card/);
  });


  it('rejects changed mutable legacy transaction amounts and review split parts while grandfathering original imported values',()=>{
    const prior=baseData();
    const imported={id:'imported',date:'2026-10-01',type:'expense' as const,accountId:'bank',amount:10.001,note:'Historical import',category:'Άλλο'};
    prior.seed.transactions=[imported];
    const newManual={...imported,id:'manual',amount:10.001,note:'Manual entered'};
    const next:FinanceData={...prior,state:{...prior.state,customTransactions:[newManual]}};
    expect(()=>validateChangedFinanceDraftCents(next,prior)).toThrow(/Sub-cent mutable legacy-transaction.*amount/);
    next.state.customTransactions=[];
    next.state.overrides={imported:{...imported,note:'Corrected historical note'}};
    expect(()=>validateChangedFinanceDraftCents(next,prior)).not.toThrow();
    next.state.overrides={imported:{...imported,amount:10.002}};
    expect(()=>validateChangedFinanceDraftCents(next,prior)).toThrow(/Sub-cent mutable legacy-transaction.*amount/);
    next.state.overrides={};
    next.state.reviewDecisions={imported:{status:'confirmed',semanticKind:'split_required',decidedAt:prior.updatedAt,parts:[
      {id:'food',label:'Food',category:'Άλλο',amount:4.001},
      {id:'other',label:'Other',category:'Άλλο',amount:6},
    ]}};
    expect(()=>validateChangedFinanceDraftCents(next,prior)).toThrow(/Sub-cent mutable review-split.*amount/);
    const saved={...prior,state:{...prior.state,reviewDecisions:next.state.reviewDecisions}};
    const kept:FinanceData={...saved,state:{...saved.state,reviewDecisions:{imported:{
      ...saved.state.reviewDecisions!.imported!,decidedAt:'2026-10-02T00:00:00.000Z',
    }}}};
    expect(()=>validateChangedFinanceDraftCents(kept,saved)).not.toThrow();
    kept.state.reviewDecisions={imported:{...kept.state.reviewDecisions!.imported!,parts:[
      {...kept.state.reviewDecisions!.imported!.parts![0]!,amount:4.002},
      kept.state.reviewDecisions!.imported!.parts![1]!,
    ]}};
    expect(()=>validateChangedFinanceDraftCents(kept,saved)).toThrow(/Sub-cent mutable review-split.*amount/);
  });

  it('rejects tampered transfer legs in mutable-state validation',()=>{
    const data=baseData();
    const event=createEvent({kind:'transfer',date:'2026-10-01',amount:30,note:'Transfer',fromAccountId:'bank',toAccountId:'savings'});
    event.legs=[{accountId:'bank',amount:-20},{accountId:'savings',amount:20}];
    data.state.events=[event];
    expect(()=>validateFinanceStateSemantics(data.state)).toThrowError(/ledger legs/i);
  });

  it('rejects duplicate ledger accounts instead of allowing offsetting duplicate legs',()=>{
    const data=baseData();
    const event=createEvent({kind:'expense',date:'2026-10-01',amount:10,note:'Expense',accountId:'bank'});
    event.legs=[{accountId:'bank',amount:-5},{accountId:'bank',amount:-5}];
    data.state.events=[event];
    expect(()=>validateFinanceStateSemantics(data.state)).toThrowError(/ledger legs|duplicate ledger/i);
  });

  it('rejects split events that no longer have at least two balanced positive parts',()=>{
    const data=baseData();
    const event=createEvent({
      kind:'split',date:'2026-10-01',amount:10,note:'Split',accountId:'bank',
      parts:[
        {id:'p1',label:'A',category:'Άλλο',amount:4,kind:'expense'},
        {id:'p2',label:'B',category:'Άλλο',amount:6,kind:'expense'},
      ],
    });
    event.parts=[{id:'only',label:'Only',category:'Άλλο',amount:10,kind:'expense'}];
    data.state.events=[event];
    expect(()=>validateFinanceStateSemantics(data.state)).toThrowError(/split parts/i);
  });

  it('rejects semantic delta tampering for savings, receivables and credit',()=>{
    for(const event of [
      createEvent({kind:'saving_cash_offset',date:'2026-10-01',amount:20,note:'Save',fromAccountId:'bank',toAccountId:'savings'}),
      createEvent({kind:'lending',date:'2026-10-01',amount:20,note:'Lend',accountId:'bank',person:'Alex'}),
      createEvent({kind:'card_purchase',date:'2026-10-01',amount:20,note:'Card'}),
    ]){
      const data=baseData();
      if(event.kind==='saving_cash_offset')event.savingAmount=19;
      if(event.kind==='lending')event.receivableDelta=19;
      if(event.kind==='card_purchase')event.creditDelta=-19;
      data.state.events=[event];
      expect(()=>validateFinanceStateSemantics(data.state)).toThrow();
    }
  });

  it('keeps reference checks at the full-document boundary',()=>{
    const data=baseData();
    const event=createEvent({kind:'expense',date:'2026-10-01',amount:10,note:'Unknown account',accountId:'missing'});
    data.state.events=[event];
    expect(()=>validateFinanceStateSemantics(data.state)).not.toThrow();
    expect(()=>validateCompleteFinanceSemantics(data)).toThrowError(/account reference/i);
  });

  it.each([
    ['scheduled', (data:FinanceData)=>{data.state.scheduled=[{id:'s1',dueDate:'2026-10-02',kind:'expense',amount:10,note:'Due',accountId:'missing',status:'pending',createdAt:data.updatedAt,updatedAt:data.updatedAt}]}],
    ['recurring', (data:FinanceData)=>{data.state.recurringCustom=[{id:'r1',name:'Recurring',amount:10,day:2,accountId:'missing',category:'Άλλο',active:true}]}],
    ['loan', (data:FinanceData)=>{data.state.customLoans=[{id:'l1',name:'Loan',total:100,installment:10,installments:10,defaultAccountId:'missing'}]}],
    ['rule', (data:FinanceData)=>{data.state.transactionRules=[{id:'rule1',name:'Rule',enabled:true,priority:1,scopes:['manual'],match:{accountId:'missing'},action:{category:'Άλλο'},createdAt:data.updatedAt,updatedAt:data.updatedAt}]}],
  ])('rejects dangling %s account references on full documents',(_label,mutate)=>{
    const data=baseData();
    mutate(data);
    expect(()=>validateCompleteFinanceSemantics(data)).toThrowError(/account reference/i);
  });

  it('accepts the synthetic credit-card ledger account only inside ledger legs',()=>{
    const data=baseData();
    data.state.events=[createEvent({kind:'card_purchase',date:'2026-10-01',amount:10,note:'Card'})];
    expect(()=>validateCompleteFinanceSemantics(data)).not.toThrow();
    data.state.settings.defaultExpenseAccount='credit-card';
    expect(()=>validateCompleteFinanceSemantics(data)).toThrowError(/account reference/i);
  });
});

describe('changed confirmed legacy allocations',()=>{
  it('rejects a newly confirmed unbalanced split but preserves unchanged imported anomalies on unrelated writes',()=>{
    const before=baseData();
    before.seed.transactions=[{id:'review-a',date:'2026-10-01',type:'expense',accountId:'bank',amount:10,note:'',category:'Άλλο'}];
    const changed:FinanceData={...before,state:{...before.state,reviewDecisions:{'review-a':{status:'confirmed',semanticKind:'split',decidedAt:before.updatedAt,parts:[{id:'p1',label:'',category:'Άλλο',amount:4},{id:'p2',label:'',category:'Άλλο',amount:5}]}}}};
    expect(()=>validateImportedReviewAllocations(changed,before)).toThrow(/balance/);
    expect(()=>validateImportedReviewAllocations(changed,changed)).not.toThrow();
    const balanced=structuredClone(changed);
    balanced.state.reviewDecisions!['review-a']!.parts![1]!.amount=6;
    expect(()=>validateImportedReviewAllocations(balanced,before)).not.toThrow();
    const duplicate=structuredClone(balanced);duplicate.state.customTransactions=[{...duplicate.seed.transactions[0]!}];
    expect(()=>validateImportedReviewAllocations(duplicate,balanced)).toThrow(/Ambiguous historical transaction identity/);
    expect(()=>validateImportedReviewAllocations(duplicate)).toThrow(/Ambiguous historical transaction identity/);
    const altered=structuredClone(balanced);altered.state.overrides={'review-a':{...altered.seed.transactions[0]!,amount:11}};
    expect(()=>validateImportedReviewAllocations(altered,balanced)).toThrow(/balance/);
    const wrongAccount=structuredClone(balanced);wrongAccount.state.overrides={'review-a':{...wrongAccount.seed.transactions[0]!,accountId:'missing'}};
    expect(()=>validateImportedReviewAllocations(wrongAccount,balanced)).toThrow(/account reference/);
    expect(()=>validateImportedReviewAllocations(wrongAccount,wrongAccount)).not.toThrow();
  });
});

describe('generic liability safety',()=>{
  it('rejects new ambiguous loan-as-card writes without rewriting old imported records',()=>{
    const before=baseData(),next=structuredClone(before);
    const payment=createEvent({kind:'card_payment',date:'2026-10-01',amount:10,note:'QA legacy liability',fromAccountId:'bank'});
    payment.loanId='legacy-loan';next.state.events=[payment];
    expect(()=>validateChangedFinanceEventCents(next,before)).toThrow(/principal and interest/);
    expect(()=>validateCompleteFinanceSemantics(next)).not.toThrow();
    expect(()=>validateChangedFinanceEventCents(next,next)).not.toThrow();
    const changed=structuredClone(next);changed.state.events![0]!.note='Edited';
    expect(()=>validateChangedFinanceEventCents(changed,next)).toThrow(/principal and interest/);
    expect(()=>validateChangedFinanceEventCents(before,next)).not.toThrow();
  });
});


describe('explicit non-card loan liability payments (#649 M4b)',()=>{
  const fixture=()=>{
    const data=baseData();
    data.state.customLoans=[{id:'external-loan',name:'External loan',total:120,installment:30,installments:4,accountingMode:'liability-repayment',principalBaseline:{date:'2026-11-30',principal:100}}];
    const event=createEvent({kind:'loan_payment',loanId:'external-loan',accountId:'bank',date:'2026-12-01',amount:25.37,category:'Άλλο',note:'',
      loanAllocation:{principal:20.1,interest:4.27,fee:1},installmentCount:0});
    return {data,event,loan:data.state.customLoans[0]};
  };
  it('uses a single cash outflow, exact interest/fee spending, and a distinct principal balance',()=>{
    const {data,event,loan}=fixture();data.state.events=[event];
    expect(()=>validateCompleteFinanceData(data)).not.toThrow();
    expect(event.legs).toEqual([{accountId:'bank',amount:-25.37}]);
    expect(accountBalances(data,'2026-12-01').bank).toBe(-25.37);
    expect(accountBalances(data,'2026-12-01')['credit-card']).toBe(0);
    expect(flowImpactEvent(event).expense).toBe(5.27);
    expect(monthlyFlow(data,'2026-12').expense).toBe(5.27);
    expect(expenseAllocations(data,'2026-12').map(row=>row.cents)).toEqual([527]);
    expect(loanPaidCount(data,loan)).toBe(0);
    expect(loanOutstanding(data,loan)).toBeCloseTo(94.63);
    expect(evidencedLoanPrincipal(data,loan,'2026-12-01')).toEqual({status:'known',principal:79.9});
    expect(evidencedLoanPrincipal(data,loan,'2026-11-30')).toEqual({status:'known',principal:100});
  });
  it('rejects wrong domain, missing allocation, duplicate cash legs, and excess principal',()=>{
    const {data,event,loan}=fixture();
    for(const bad of [
      {...event,loanId:'missing'},
      {...event,loanAllocation:undefined},
      {...event,loanAllocation:{principal:25.38,interest:0,fee:0}},
      {...event,cardId:'card'},
      {...event,creditDelta:0.000000001},
      {...event,legs:[...event.legs,{accountId:'credit-card',amount:event.amount}]},
      {...event,kind:'expense' as const},
      {...event,installmentCount:-1},
      {...event,installmentCount:5},
      {...event,installmentCount:undefined},
    ]){
      data.state.events=[bad];
      expect(()=>validateCompleteFinanceData(data)).toThrow();
    }
    data.state.events=[event];data.state.loanExtra={[loan.id]:-1};expect(()=>validateCompleteFinanceData(data)).toThrow();data.state.loanExtra={};
    data.state.events=[event];data.state.customLoans=[{...loan,principalBaseline:{date:'2026-11-30',principal:20}}];
    expect(()=>validateCompleteFinanceData(data)).toThrow();
    data.state.customLoans=[{...loan,kind:'self-loan'}];expect(()=>validateCompleteFinanceData(data)).toThrow();
    data.state.customLoans=[{...loan,accountingMode:'expense-per-installment'}];expect(()=>validateCompleteFinanceData(data)).toThrow();
  });
  it('accepts evidenced actual cash above the gross schedule without rewriting the preset or inventing principal',()=>{
    const {data,event,loan}=fixture();
    data.state.customLoans=[{...loan,total:20}];
    const next=withExplicitLoanPayment(data,event);
    expect(()=>validateCompleteFinanceData(next)).not.toThrow();
    expect(next.state.customLoans).toEqual(data.state.customLoans);
    expect(loanOutstanding(next,next.state.customLoans![0])).toBe(0);
    expect(evidencedLoanPrincipal(next,next.state.customLoans![0],'2026-12-01')).toEqual({status:'known',principal:79.9});
    const additional=createEvent({kind:'loan_payment',loanId:loan.id,accountId:'bank',date:'2026-12-02',amount:2,note:'',category:'Άλλο',loanAllocation:{principal:0,interest:1,fee:1},installmentCount:0});
    const paid=withExplicitLoanPayment(next,additional);
    expect(()=>validateCompleteFinanceData(paid)).not.toThrow();
    expect(accountBalances(paid,'2026-12-02').bank).toBe(-27.37);
    expect(monthlyFlow(paid,'2026-12').expense).toBe(7.27);
    expect(paid.state.customLoans).toEqual(data.state.customLoans);
    expect(loanPaidCount(paid,loan)).toBe(0);
  });
  it('does not let a shadowed custom real account bypass the canonical credit-account boundary',()=>{
    const {data,event}=fixture();
    data.seed.accounts[0]={...data.seed.accounts[0],kind:'credit'};
    data.state.settings.customAccounts=[{id:'bank',name:'Ignored duplicate',kind:'bank'}];
    data.state.events=[event];
    expect(()=>validateCompleteFinanceData(data)).toThrow();
  });
  it('creates and edits one durable event without duplicated cash or fabricated completed installments',()=>{
    const {data,event,loan}=fixture();
    const added=withExplicitLoanPayment(data,event);
    expect(data.state.events).toEqual([]);
    const revised={...event,amount:20,loanAllocation:{principal:18,interest:1,fee:1},legs:[{accountId:'bank',amount:-20}],updatedAt:'2026-12-01T10:00:00Z'};
    const edited=withExplicitLoanPayment(added,revised,event.updatedAt);
    expect(edited.state.events).toEqual([revised]);
    expect(accountBalances(edited,'2026-12-01').bank).toBe(-20);
    expect(evidencedLoanPrincipal(edited,loan,'2026-12-01')).toEqual({status:'known',principal:82});
    expect(()=>withExplicitLoanPayment(edited,revised,event.updatedAt)).toThrow();
    expect(()=>withExplicitLoanPayment(edited,revised)).toThrow();
    expect(()=>withExplicitLoanPayment(data,{...event,installmentCount:5})).toThrow();
  });
  it('requires an unchanged metadata snapshot and never strips a verified baseline',()=>{
    const {data,loan,event}=fixture();
    data.state.events=[event];
    const next=structuredClone(data);
    next.state.customLoans=[{...loan,name:'New display name'}];
    expect(()=>assertExplicitLoanMetadataChange(data,next,loan.id,loan)).not.toThrow();
    expect(()=>assertExplicitLoanMetadataChange(data,next,loan.id,{...loan,name:'Stale'})).toThrow();
    next.state.customLoans=[{...loan,principalBaseline:undefined}];
    expect(()=>assertExplicitLoanMetadataChange(data,next,loan.id,loan)).toThrow();
  });
  it('reverifies principal in a separate revision, preserving the exact prior anchor and reason',()=>{
    const {data,event,loan}=fixture();data.state.events=[event];
    const next=structuredClone(data);
    const revised={...loan,principalBaseline:{date:'2026-12-01',principal:81},principalEvidenceHistory:[{...loan.principalBaseline!,reason:'Lender statement'}]};
    next.state.customLoans=[revised];
    expect(()=>validateCompleteFinanceData(next)).not.toThrow();
    expect(()=>validateChangedFinanceEventCents(next,data)).not.toThrow();
    expect(()=>assertExplicitLoanMetadataChange(data,next,loan.id,loan)).not.toThrow();
    expect(evidencedLoanPrincipal(next,revised,'2026-12-01')).toEqual({status:'known',principal:81});
    expect(evidencedLoanPrincipal(next,revised,'2026-11-30')).toEqual({status:'unknown',reason:'before-baseline'});
    expect(next.state.events).toEqual(data.state.events);
    for(const bad of [
      {...revised,principalEvidenceHistory:undefined},
      {...revised,principalEvidenceHistory:[{...loan.principalBaseline!,principal:99,reason:'Wrong prior anchor'}]},
      {...revised,principalEvidenceHistory:[{...loan.principalBaseline!,reason:'   '}]},
    ]){
      const changed={...next,state:{...next.state,customLoans:[bad]}};
      expect(()=>validateChangedFinanceEventCents(changed,data)).toThrow();
    }
    const mixed={...next,state:{...next.state,events:[]}};
    expect(()=>validateChangedFinanceEventCents(mixed,data)).toThrow();
    const tampered={...next,state:{...next.state,customLoans:[{...revised,principalEvidenceHistory:[{...revised.principalEvidenceHistory[0],reason:'Changed'}]}]}};
    expect(()=>validateChangedFinanceEventCents(tampered,next)).toThrow();
    const second={...revised,principalBaseline:{date:'2026-12-01',principal:82},principalEvidenceHistory:[...revised.principalEvidenceHistory,{...revised.principalBaseline,reason:'Corrected statement'}]};
    expect(()=>validateChangedFinanceEventCents({...next,state:{...next.state,customLoans:[second]}},next)).not.toThrow();
  });
  it('retains unknown historical allocations instead of fabricating principal',()=>{
    const {data,event,loan}=fixture();
    const historical=createEvent({kind:'expense',date:'2026-12-02',amount:5,note:'Historical',accountId:'bank',loanId:loan.id});
    const before={...data,state:{...data.state,events:[event]}};
    data.state.events=[event,historical];
    expect(()=>validateCompleteFinanceData(data)).not.toThrow();
    expect(()=>validateChangedFinanceEventCents(data,before)).toThrow();
    expect(()=>validateChangedFinanceEventCents(data,data)).not.toThrow();
    expect(evidencedLoanPrincipal(data,loan,'2026-12-02')).toEqual({status:'unknown',reason:'unallocated-payment'});
  });
  it('blocks allocation stripping, anchor stripping and edits affecting verified closing-day evidence',()=>{
    const {data,event,loan}=fixture();
    data.state.events=[event];
    const changed=structuredClone(data);
    changed.state.events=[{...event,kind:'expense',loanAllocation:undefined}];
    expect(()=>validateChangedFinanceEventCents(changed,data)).toThrow();
    changed.state.events=[event];changed.state.customLoans=[{...loan,principalBaseline:undefined}];
    expect(()=>validateChangedFinanceEventCents(changed,data)).toThrow();
    changed.state.customLoans=[loan];changed.state.events=[{...event,date:loan.principalBaseline!.date}];
    expect(()=>validateChangedFinanceEventCents(changed,data)).toThrow();
    changed.state.events=[{...event,note:'Explicit note correction'}];
    expect(()=>validateChangedFinanceEventCents(changed,data)).not.toThrow();
    changed.state.events=[];
    expect(()=>validateChangedFinanceEventCents(changed,data)).not.toThrow();
  });
});

describe('owner-authored expense analysis (E9)',()=>{
  const day='2026-10-01',month='2026-10';
  function fixture(){
    const data=baseData();
    data.state.settings.categoryIdentities={
      food:{id:'food',kind:'expense',label:'Food',aliases:['Old food']},
      leisure:{id:'leisure',kind:'expense',label:'Leisure',aliases:[]},
      coffee:{id:'coffee',kind:'expense',label:'Coffee',aliases:['Old coffee'],parentId:'leisure',parentAliases:['food']},
    };
    data.state.settings.expenseAnalysis={categoryDefaults:{food:'needs',leisure:'wants',coffee:'wants'},overrides:[]};
    return data;
  }
  const event=(id:string,args:Parameters<typeof createEvent>[0])=>({...createEvent(args),id});
  const expense=(id:string,amount:number,category:string)=>event(id,{kind:'expense',date:day,amount,category,note:'QA',accountId:'bank'});
  const totals=(data:FinanceData,asOf=day)=>expenseAnalysis(data,month,asOf).rows.map(row=>row.amount);
  it('uses actual income, separate canonical savings and exact-cent personal spending, not transfers or principal',()=>{
    const data=fixture();
    data.state.events=[
      event('income',{kind:'income',date:day,amount:1000,note:'QA',accountId:'bank'}),
      expense('food',600,'Old food'),expense('leisure',250,'Leisure'),
      event('saving',{kind:'saving_cash_offset',date:day,amount:150,note:'QA',fromAccountId:'bank',toAccountId:'savings'}),
      event('transfer',{kind:'transfer',date:day,amount:10,note:'QA',fromAccountId:'bank',toAccountId:'cash'}),
      event('advance',{kind:'lending',date:day,amount:5,note:'QA',accountId:'bank',person:'QA'}),
      event('cardpay',{kind:'card_payment',date:day,amount:50,note:'QA',fromAccountId:'bank'}),
      event('principal',{kind:'loan_payment',loanId:'qa-loan',date:day,amount:100,note:'QA',accountId:'bank',loanAllocation:{principal:100,interest:0,fee:0},installmentCount:0}),
      {...expense('future',99,'Food'),date:'2026-10-02'},
    ];
    const before=JSON.stringify(data);
    const model=expenseAnalysis(data,month,day);
    expect(model.rows.map(row=>[row.amount,row.incomeRatio])).toEqual([[600,.6],[250,.25],[0,0]]);
    expect(model).toMatchObject({income:1000,saving:150,savingRatio:.15,netExpense:850});
    expect(JSON.stringify(data)).toBe(before);
    expect(totals(data,'2026-10-02')).toEqual([699,250,0]);
    expect(expenseAnalysis(data,'2026-11',day)).toMatchObject({income:0,saving:0,savingRatio:null,netExpense:0});
  });
  it('uses component overrides, moved historical child defaults and explicit refund evidence only',()=>{
    const data=fixture();
    const split=event('split',{kind:'split',date:day,amount:20,note:'QA',accountId:'bank',parts:[
      {id:'p1',label:'Food',category:'Old food',amount:12},
      {id:'p2',label:'Coffee',category:'Old food',subcategory:'Old coffee',amount:3},
      {id:'p3',label:'Other',category:'Unmapped',amount:5},
    ]});
    const refund=event('refund',{kind:'refund',date:day,amount:2.01,note:'QA',category:'Food',accountId:'bank'});
    data.state.events=[split,refund];
    expect(totals(data)).toEqual([12,3,2.99]);
    const edit=(current:FinanceData,id:string,partId:string|undefined,classification:'needs'|'wants'|'unclassified'|undefined)=>{
      const row=expenseAnalysis(current,month,day).allocations.find(row=>row.sourceId==='event:'+id&&row.partId===partId)!;
      return applyExpenseAnalysisEdit(current,{kind:'allocation',month,asOf:day,sourceId:row.sourceId,partId,expected:row.explicit,fingerprint:row.fingerprint,classification});
    };
    const next=edit(edit(data,'split','p1','unclassified'),'refund',undefined,'needs');
    expect(totals(next)).toEqual([-2.01,3,17]);
    expect(next.state.events).toEqual(data.state.events);
    expect(monthlyFlow(next,month,day)).toEqual(monthlyFlow(data,month,day));
    expect(totals(edit(next,'split','p1',undefined))).toEqual([9.99,3,5]);
    expect(totals(JSON.parse(JSON.stringify(next)))).toEqual(totals(next));
    expect(expenseAnalysis(next,month,day).rows.every(row=>row.incomeRatio===null)).toBe(true);
    // An override to an expense does not silently become refund evidence after a kind correction.
    const expenseOnly=fixture();expenseOnly.state.events=[expense('x',10,'Food')];
    const classified=edit(expenseOnly,'x',undefined,'wants');
    classified.state.events=[{...refund,id:'x'}];
    expect(totals(classified)).toEqual([0,0,-2.01]);
  });
  it('reuses effective legacy mixed allocations and excludes nonconsumption components',()=>{
    const data=fixture();
    data.seed.transactions=[{id:'legacy',date:day,type:'expense',amount:20,note:'QA',accountId:'bank',category:'Food'}];
    data.state.reviewDecisions={legacy:{status:'confirmed',semanticKind:'split',decidedAt:'2026-10-01T00:00:00Z',parts:[
      {id:'a',label:'QA',category:'Food',amount:10,kind:'expense'},
      {id:'b',label:'QA',category:'Food',amount:2,kind:'refund'},
      {id:'c',label:'QA',category:'Food',amount:8,kind:'transfer'},
    ]}};
    expect(totals(data)).toEqual([10,0,-2]);
    expect(expenseAnalysis(data,month,day).netExpense).toBe(8);
    data.state.deleted=['legacy'];
    expect(totals(data)).toEqual([0,0,0]);
  });
  it('does not create an income ratio for negative historical income or infer a refund class from a default',()=>{
    const data=fixture();
    data.seed.transactions=[{id:'negative-income',date:day,type:'income',amount:-100,note:'QA negative income correction',accountId:'bank'}];
    data.state.events=[event('refund',{kind:'refund',date:day,amount:2.01,note:'QA',category:'Food',accountId:'bank'})];
    expect(expenseAnalysis(data,month,day)).toMatchObject({income:-100,netExpense:-2.01,savingRatio:null});
    expect(totals(data)).toEqual([0,0,-2.01]);
    expect(expenseAnalysis(data,month,day).rows.every(row=>row.incomeRatio===null)).toBe(true);
  });
  it('preserves preferences across product migration and rejects old-client omission and stale edits',()=>{
    const data=fixture();
    data.state.events=[expense('x',10,'Food')];
    const row=expenseAnalysis(data,month,day).allocations[0];
    const edit={kind:'allocation' as const,month,asOf:day,sourceId:row.sourceId,partId:row.partId,expected:row.explicit,fingerprint:row.fingerprint,classification:'wants' as const};
    const next=applyExpenseAnalysisEdit(data,edit);
    expect(totals(next)).toEqual([0,10,0]);
    expect(migrateProductData(next).state.settings.expenseAnalysis).toEqual(next.state.settings.expenseAnalysis);
    expect(()=>applyExpenseAnalysisEdit(next,edit)).toThrow();
    const changed=structuredClone(data);changed.state.events=[expense('x',11,'Food')];
    expect(()=>applyExpenseAnalysisEdit(changed,edit)).toThrow();
    const oldClient=structuredClone(next);delete oldClient.state.settings.expenseAnalysis;
    expect(()=>validateChangedFinanceDraftCents(oldClient,next)).toThrow('Existing expense analysis preferences must be preserved.');
    const cleared=structuredClone(next);cleared.state.settings.expenseAnalysis={categoryDefaults:{},overrides:[]};
    expect(()=>validateChangedFinanceDraftCents(cleared,next)).not.toThrow();
    const newDefault=applyExpenseAnalysisEdit(data,{kind:'category',identityId:'food',expected:'needs',classification:'unclassified'});
    expect(totals(newDefault)).toEqual([0,0,10]);
    expect(()=>applyExpenseAnalysisEdit(newDefault,{kind:'category',identityId:'food',expected:'needs',classification:'wants'})).toThrow();
  });
});
