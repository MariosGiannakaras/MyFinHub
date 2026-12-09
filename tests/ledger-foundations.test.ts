import { describe, expect, it } from 'vitest';
import { accountBalances, createEvent, migrateData, monthlyFlow, netWorth } from '../src/lib/domain.js';
import { categoryTotals } from '../src/lib/financeProjections.js';
import {
  cashExchangeAccountChoices,
  cashExchangeDraftError,
  createExpenseSplitEvent,
  createTransferEvent,
  defaultTransferPair,
  defaultSavingContributionPair,
  savingContributionDraftError,
  singleAccountDraftError,
  splitAllocation,
  splitDraftError,
  transferDraftError,
  withdrawalAccountChoices,
  withdrawalDraftError,
} from '../src/lib/ledgerFoundations.js';
import type { FinanceData, SplitPart } from '../src/types.js';
import { creditDebtForCard } from '../src/lib/cards.js';
import { lendingOutstandingFor } from '../src/lib/lending.js';
import { loanPaidAmount, loanPaymentEvents } from '../src/lib/loans.js';
import { recurringPayments } from '../src/lib/recurring.js';
import { validateCompleteFinanceData } from '../server/financeDataValidation.js';

const minimal = (): FinanceData => migrateData({
  app:'MyFinHub',schemaVersion:3,updatedAt:'2026-08-21T00:00:00Z',
  seed:{
    accounts:[
      {id:'cash',name:'Μετρητά',kind:'cash'},
      {id:'bank',name:'Κύριος',kind:'bank'},
      {id:'savings',name:'Ταμιευτήριο',kind:'savings',excludeFromAvailable:true},
    ],
    months:['2026-08'],transactions:[],snapshots:[{date:'2026-08-01',balances:{cash:100,bank:1000,savings:500}}],
    recurring:[],subscriptions:[],loans:[],lending:[],stats:{},
  },
  state:{
    customTransactions:[],overrides:{},deleted:[],recurringCustom:[],recurringOverrides:{},loanExtra:{},loanOverrides:{},customLoans:[],lendingCustom:[],
    settings:{excludedFromAvailable:['savings'],accountNames:{},expenseCategories:['Σπίτι','Φαγητό','Άλλο'],incomeCategories:['Μισθός'],customPresets:[],pinnedPresets:[],defaultExpenseAccount:'bank',defaultIncomeAccount:'bank',defaultLoanAccount:'bank'},
    events:[],reviewDecisions:{},
  },
} as FinanceData);

const splitParts = (): SplitPart[] => [
  {id:'a',label:'Σούπερ μάρκετ',category:'Φαγητό',amount:70},
  {id:'b',label:'Καθαριστικά',category:'Σπίτι',amount:30},
];

describe('ledger foundations', () => {
  it('keeps explicitly selected cash exchanges neutral in both directions and rejects incorrect roles',()=>{
    const data=minimal();
    const date='2026-08-21',before=netWorth(data,date),flowBefore=monthlyFlow(data,'2026-08');
    for(const direction of ['bank-to-cash','cash-to-bank'] as const){
      const pair=cashExchangeAccountChoices(data,direction);
      const draft={fromAccountId:pair.from,toAccountId:pair.to,amount:5,date,note:'QA cash exchange'};
      expect([pair.from,pair.to]).toEqual(direction==='bank-to-cash'?['bank','cash']:['cash','bank']);
      expect(cashExchangeDraftError(data,direction,draft)).toBeNull();
      expect(cashExchangeDraftError(data,direction,{...draft,fromAccountId:pair.to,toAccountId:pair.from})).not.toBeNull();
      expect(cashExchangeDraftError(data,direction,{...draft,amount:5.001})).not.toBeNull();
      const event=createTransferEvent(data,draft);
      expect(event).toMatchObject({kind:'transfer',receivableDelta:0,savingAmount:0,creditDelta:0,legs:[{accountId:pair.from,amount:-5},{accountId:pair.to,amount:5}]});
      data.state.events=[...(data.state.events??[]),event];
      expect(monthlyFlow(data,'2026-08')).toEqual(flowBefore);
      expect(netWorth(data,date)).toBe(before);
      expect(accountBalances(data,date)).toMatchObject(direction==='bank-to-cash'?{bank:995,cash:105}:{bank:1000,cash:100});
    }
    data.seed.accounts=data.seed.accounts.filter(account=>account.kind!=='cash');
    expect(cashExchangeAccountChoices(data,'bank-to-cash').to).toBe('');
    expect(cashExchangeAccountChoices(data,'cash-to-bank').from).toBe('');
    expect(cashExchangeDraftError(data,'cash-to-bank',{fromAccountId:'',toAccountId:'bank',amount:5})).not.toBeNull();
  });

  it('rejects missing/virtual account references and invalid withdrawal pairs before posting',()=>{
    const data=minimal();
    expect(singleAccountDraftError(data,'bank')).toBeNull();
    expect(singleAccountDraftError(data,'cash')).toBeNull();
    expect(singleAccountDraftError(data,'savings')).toBeNull();
    data.seed.accounts[0]!.showInQuickChoices=false;
    expect(singleAccountDraftError(data,'cash')).toBeNull(); // Existing hidden account remains editable.
    expect(singleAccountDraftError(data,'missing')).toMatch(/υπαρκτό λογαριασμό/);
    expect(singleAccountDraftError(data,'credit-card')).toMatch(/υπαρκτό λογαριασμό/);
    expect(singleAccountDraftError(data,'')).toMatch(/υπαρκτό λογαριασμό/);
    expect(transferDraftError(data,{fromAccountId:'bank',toAccountId:'bank',amount:5})).toMatch(/διαφορετικοί/);
    expect(transferDraftError(data,{fromAccountId:'missing',toAccountId:'cash',amount:5})).toMatch(/προέλευσης/);
    expect(transferDraftError(data,{fromAccountId:'bank',toAccountId:'missing',amount:5})).toMatch(/προορισμού/);
  });

  it('defaults withdrawals to a real bank and cash even when the expense preference is cash',()=>{
    const data=minimal();
    data.state.settings.defaultExpenseAccount='cash';
    expect(withdrawalAccountChoices(data)).toMatchObject({from:'bank',to:'cash',sources:[{id:'bank'}],targets:[{id:'cash'}]});
    expect(withdrawalDraftError(data,{fromAccountId:'bank',toAccountId:'cash',amount:6.2})).toBeNull();
    expect(withdrawalDraftError(data,{fromAccountId:'cash',toAccountId:'bank',amount:6.2})).toMatch(/τραπεζικό/);
    expect(withdrawalDraftError(data,{fromAccountId:'bank',toAccountId:'savings',amount:6.2})).toMatch(/μετρητών/);
    expect(transferDraftError(data,{fromAccountId:'bank',toAccountId:'savings',amount:6.2})).toBeNull();
    data.seed.accounts=data.seed.accounts.filter(account=>account.kind!=='cash');
    expect(withdrawalAccountChoices(data).to).toBe('');
    expect(withdrawalDraftError(data,{fromAccountId:'bank',toAccountId:'',amount:6.2})).toMatch(/προορισμού/);
  });

  it('retains an unchanged historical withdrawal pair but rejects a newly changed wrong-kind pair',()=>{
    const data=minimal();
    const initial=createEvent({kind:'withdrawal',date:'2026-08-21',note:'Imported historical pair',fromAccountId:'cash',toAccountId:'bank',amount:6.2});
    const pair={fromAccountId:'cash',toAccountId:'bank',amount:6.2};
    expect(withdrawalDraftError(data,pair,initial)).toBeNull();
    expect(withdrawalDraftError(data,{...pair,toAccountId:'savings'},initial)).toMatch(/τραπεζικό/);
    expect(withdrawalDraftError(data,{...pair,amount:0.001},initial)).toMatch(/λεπτό/);
    expect(withdrawalDraftError(data,{fromAccountId:'bank',toAccountId:'cash',amount:6.2},initial)).toBeNull();
    expect(initial.legs).toEqual([{accountId:'cash',amount:-6.2},{accountId:'bank',amount:6.2}]);
  });

  it('rejects fractional-cent or zero-cent transfers and savings at the canonical draft boundary',()=>{
    const data=minimal();
    const pair={fromAccountId:'bank',toAccountId:'cash'};
    for(const amount of [0.0001,0.001,0.005,1.005,2.999]){
      expect(transferDraftError(data,{...pair,amount})).toMatch(/λεπτό.*δύο δεκαδικά/);
      expect(()=>createTransferEvent(data,{date:'2026-08-21',...pair,amount})).toThrow(/λεπτό.*δύο δεκαδικά/);
    }
    expect(transferDraftError(data,{...pair,amount:0.01})).toBeNull();
    expect(createTransferEvent(data,{date:'2026-08-21',...pair,amount:0.01}).amount).toBe(0.01);
    expect(savingContributionDraftError(data,{fromAccountId:'bank',toAccountId:'savings',amount:0.001})).toMatch(/λεπτό.*δύο δεκαδικά/);
    expect(transferDraftError(data,{...pair,amount:100_000_000_000_000})).toMatch(/εκτός επιτρεπτού εύρους/);
  });

  it('chooses a valid transfer pair from current accounts', () => {
    const data = minimal();
    expect(defaultTransferPair(data)).toEqual({ from: 'bank', to: 'savings' });
  });

  it('prefers bank-categorized savings over a cash fallback for a transfer destination',()=>{
    const data=minimal();
    data.seed.accounts=data.seed.accounts.map(account=>account.id==='savings'
      ?{...account,kind:'bank',bankAccountCategory:'savings'}
      :account);
    expect(defaultTransferPair(data)).toEqual({from:'bank',to:'savings'});
  });

  it('separates savings contributions from ordinary transfers for bank-classified savings accounts',()=>{
    const data=minimal();
    data.seed.accounts=data.seed.accounts.map(account=>account.id==='savings'
      ?{...account,kind:'bank',bankAccountCategory:'savings'}
      :account);
    data.state.settings.defaultExpenseAccount='savings'; // stale preference must not become a Savings source
    expect(defaultSavingContributionPair(data)).toEqual({from:'bank',to:'savings'});
    expect(savingContributionDraftError(data,{fromAccountId:'bank',toAccountId:'savings',amount:100})).toBeNull();
    expect(savingContributionDraftError(data,{fromAccountId:'savings',toAccountId:'bank',amount:100})).toMatch(/τραπεζικό/);
    expect(savingContributionDraftError(data,{fromAccountId:'cash',toAccountId:'savings',amount:100})).toMatch(/τραπεζικό/);
    expect(savingContributionDraftError(data,{fromAccountId:'bank',toAccountId:'cash',amount:100})).toMatch(/αποταμιευτικό/);
    expect(savingContributionDraftError(data,{fromAccountId:'bank',toAccountId:'bank',amount:100})).toMatch(/διαφορετικοί/);
    // Ordinary transfer remains available even between savings-classified accounts.
    expect(transferDraftError(data,{fromAccountId:'savings',toAccountId:'bank',amount:100})).toBeNull();
  });

  it('uses only current/payroll banks as new Savings sources without removing ordinary cash transfers',()=>{
    const data=minimal();
    data.seed.accounts.push({id:'term-bank',name:'Term account',kind:'bank',bankAccountCategory:'term'});
    data.seed.accounts.push({id:'payment-bank',name:'Payment only',kind:'bank',bankAccountCategory:'payment'});
    data.seed.accounts.push({id:'current-bank',name:'Current',kind:'bank',bankAccountCategory:'current'});
    data.seed.accounts.push({id:'payroll-bank',name:'Payroll',kind:'bank',bankAccountCategory:'payroll'});
    for(const fromAccountId of ['cash','term-bank','payment-bank','savings']){
      // A savings source must use a distinct destination so the source-type
      // guard, rather than the earlier same-account guard, is exercised.
      const toAccountId=fromAccountId==='savings'?'bank':'savings';
      expect(savingContributionDraftError(data,{fromAccountId,toAccountId,amount:10})).toMatch(/τραπεζικό/);
      expect(transferDraftError(data,{fromAccountId,toAccountId:'bank',amount:10})).toBeNull();
    }
    for(const fromAccountId of ['bank','current-bank','payroll-bank']){
      expect(savingContributionDraftError(data,{fromAccountId,toAccountId:'savings',amount:10})).toBeNull();
    }
    data.state.settings.defaultExpenseAccount='cash';
    data.state.settings.defaultIncomeAccount='term-bank';
    expect(defaultSavingContributionPair(data)).toEqual({from:'bank',to:'savings'});
    data.state.settings.defaultIncomeAccount='payroll-bank';
    expect(defaultSavingContributionPair(data)).toEqual({from:'payroll-bank',to:'savings'});
    data.seed.accounts=data.seed.accounts.filter(account=>account.kind!=='bank'||account.bankAccountCategory==='term');
    expect(defaultSavingContributionPair(data).from).toBe('');
  });

  it('rejects same, stale and credit transfer endpoints', () => {
    const data = minimal();
    expect(transferDraftError(data,{fromAccountId:'bank',toAccountId:'bank',amount:10})).toMatch(/διαφορετικοί/);
    expect(transferDraftError(data,{fromAccountId:'missing',toAccountId:'savings',amount:10})).toMatch(/υπαρκτό λογαριασμό προέλευσης/);
    expect(transferDraftError(data,{fromAccountId:'bank',toAccountId:'credit-card',amount:10})).toMatch(/υπαρκτό λογαριασμό προορισμού/);
  });

  it('creates one atomic zero-sum transfer without changing cash-flow or net worth', () => {
    const data = minimal();
    const beforeWorth = netWorth(data,'2026-08-21');
    const event = createTransferEvent(data,{date:'2026-08-21',amount:125.55,note:'Μεταφορά',fromAccountId:'bank',toAccountId:'savings'});
    expect(event.kind).toBe('transfer');
    expect(event.legs).toEqual([{accountId:'bank',amount:-125.55},{accountId:'savings',amount:125.55}]);
    data.state.events=[event];
    expect(monthlyFlow(data,'2026-08')).toMatchObject({income:0,expense:0,net:0});
    expect(accountBalances(data,'2026-08-21')).toMatchObject({bank:874.45,savings:625.55});
    expect(netWorth(data,'2026-08-21')).toBeCloseTo(beforeWorth,2);
  });

  it('books a credit purchase once while repayment only moves cash against the liability (#649 I08.05)',()=>{
    const data=minimal(),before=netWorth(data,'2026-08-21');
    const purchase=createEvent({kind:'card_purchase',date:'2026-08-21',amount:120,note:'Credit purchase',cardId:'card-contract'});
    const payment=createEvent({kind:'card_payment',date:'2026-08-21',amount:60,note:'Card settlement',fromAccountId:'bank',cardId:'card-contract'});
    data.state.events=[purchase];
    expect(purchase.legs).toEqual([{accountId:'credit-card',amount:-120}]);
    expect(monthlyFlow(data,'2026-08')).toMatchObject({income:0,expense:120,net:-120});
    expect(netWorth(data,'2026-08-21')).toBeCloseTo(before-120,2);
    data.state.events.push(payment);
    expect(payment.legs).toEqual([{accountId:'bank',amount:-60},{accountId:'credit-card',amount:60}]);
    expect(accountBalances(data,'2026-08-21')).toMatchObject({bank:940,'credit-card':-60});
    expect(monthlyFlow(data,'2026-08')).toMatchObject({income:0,expense:120,net:-120});
    expect(netWorth(data,'2026-08-21')).toBeCloseTo(before-120,2);
    expect(data.state.events).toHaveLength(2);
  });

  it('posts exactly one linked event per actual recurring, loan, lending and card action (#649 I19.02)',()=>{
    const data=minimal();
    const stamp='2026-08-01T00:00:00.000Z';
    data.state.cards=[{id:'card-contract',bankId:'piraeus',nickname:'Test credit',kind:'credit',network:'visa',creditLimit:500,active:true,createdAt:stamp,updatedAt:stamp}];
    data.state.recurringCustom=[{id:'rec-contract',name:'Internet',amount:29.99,day:21,accountId:'bank',category:'Σπίτι',active:true}];
    const loan={id:'loan-contract',name:'Installment',total:200,installment:40,installments:5,paidCount:0,defaultAccountId:'bank'};
    data.state.customLoans=[loan];
    const beforeSeed=JSON.stringify(data.seed);
    const booked=[
      createEvent({kind:'expense',date:'2026-08-21',amount:29.99,note:'Recurring real payment',accountId:'bank',recurringId:'rec-contract',category:'Σπίτι'}),
      createEvent({kind:'expense',date:'2026-08-21',amount:40,note:'Real loan installment',accountId:'bank',loanId:loan.id,category:'Άλλο'}),
      createEvent({kind:'lending',date:'2026-08-21',amount:50,note:'Money lent',accountId:'bank',person:'Alex'}),
      createEvent({kind:'repayment',date:'2026-08-21',amount:20,note:'Money repaid',accountId:'bank',person:'Alex'}),
      createEvent({kind:'card_purchase',date:'2026-08-21',amount:90,note:'Credit purchase',cardId:'card-contract',category:'Άλλο'}),
      createEvent({kind:'card_payment',date:'2026-08-21',amount:30,note:'Credit settlement',fromAccountId:'bank',cardId:'card-contract'}),
    ];
    expect(new Set(booked.map(event=>event.id)).size).toBe(booked.length);
    expect(booked.map(event=>event.legs)).toEqual([
      [{accountId:'bank',amount:-29.99}],
      [{accountId:'bank',amount:-40}],
      [{accountId:'bank',amount:-50}],
      [{accountId:'bank',amount:20}],
      [{accountId:'credit-card',amount:-90}],
      [{accountId:'bank',amount:-30},{accountId:'credit-card',amount:30}],
    ]);
    expect(booked[2].receivableDelta).toBe(50);
    expect(booked[3].receivableDelta).toBe(-20);
    expect(booked[4].creditDelta).toBe(-90);
    expect(booked[5].creditDelta).toBe(30);
    data.state.events=booked;
    expect(data.state.events).toHaveLength(6);
    expect(recurringPayments(data,'rec-contract').map(event=>event.id)).toEqual([booked[0].id]);
    expect(loanPaymentEvents(data,loan).map(event=>event.id)).toEqual([booked[1].id]);
    expect(loanPaidAmount(data,loan)).toBe(40);
    expect(creditDebtForCard(data,'card-contract','2026-08-21')).toBe(60);
    expect(lendingOutstandingFor(data,'Alex','2026-08-21')).toBe(30);
    expect(monthlyFlow(data,'2026-08')).toMatchObject({income:0,expense:159.99,net:-159.99});
    expect(accountBalances(data,'2026-08-21')).toMatchObject({bank:870.01,cash:100,savings:500,'credit-card':-60});
    expect(JSON.stringify(data.seed)).toBe(beforeSeed);
  });

  it('reconciles imported snapshot, same-day ledger legs, refunds, savings and receivable cash signs (#649 I22.01)',()=>{
    const data=minimal();
    // The seed receipt is already represented by the August 1 snapshot:
    // income history must not credit the account a second time.
    data.seed.transactions.push({
      id:'imported-legacy-income',date:'2026-07-31',type:'income',accountId:'bank',
      amount:300,note:'Included in imported snapshot',category:'Μισθός',source:'legacy',
    });
    const frozenSeed=JSON.stringify(data.seed);
    const entries=[
      createEvent({kind:'expense',date:'2026-08-20',amount:20,note:'Booked groceries',accountId:'bank',category:'Φαγητό'}),
      createEvent({kind:'saving_cash_offset',date:'2026-08-20',amount:0.01,note:'One-cent savings',fromAccountId:'bank',toAccountId:'savings'}),
      createEvent({kind:'income',date:'2026-08-21',amount:11.11,note:'Booked income',accountId:'bank'}),
      createEvent({kind:'refund',date:'2026-08-21',amount:5,note:'Refund for groceries',accountId:'bank',category:'Φαγητό'}),
      createEvent({kind:'lending',date:'2026-08-22',amount:30,note:'Money lent',person:'Alex',accountId:'bank'}),
      createEvent({kind:'repayment',date:'2026-08-22',amount:10,note:'Cash repaid',person:'Alex',accountId:'bank'}),
      createEvent({kind:'saving_cash_offset',date:'2026-08-22',amount:25,note:'Transfer to savings',fromAccountId:'bank',toAccountId:'savings'}),
      createEvent({kind:'expense',date:'2026-08-23',amount:4,note:'Future booked charge',accountId:'bank'}),
    ];
    data.state.events=entries;
    expect(()=>validateCompleteFinanceData(data)).not.toThrow();
    expect(new Set(entries.map(event=>event.id)).size).toBe(entries.length);
    for(const event of entries){
      const movement=event.legs.reduce((sum,leg)=>sum+leg.amount,0);
      if(event.kind==='saving_cash_offset')expect(movement).toBeCloseTo(0,2);
      if(event.kind==='lending'||event.kind==='repayment'){
        expect(event.receivableDelta).toBeTypeOf('number');
        expect(movement).toBeCloseTo(-(event.receivableDelta??Number.NaN),2);
      }
    }
    const checkpoints=[
      {date:'2026-08-20',bank:979.99,savings:500.01,worth:1580},
      {date:'2026-08-21',bank:996.1,savings:500.01,worth:1596.11},
      {date:'2026-08-22',bank:951.1,savings:525.01,worth:1596.11},
      {date:'2026-08-23',bank:947.1,savings:525.01,worth:1592.11},
    ];
    for(const item of checkpoints){
      const balances=accountBalances(data,item.date);
      expect(balances.bank).toBeCloseTo(item.bank,2);
      expect(balances.savings).toBeCloseTo(item.savings,2);
      expect(balances.cash).toBe(100);
      expect(netWorth(data,item.date)).toBeCloseTo(item.worth,2);
    }
    const current=monthlyFlow(data,'2026-08','2026-08-22');
    expect(current.income).toBeCloseTo(11.11,2);
    expect(current.expense).toBeCloseTo(15,2);
    expect(current.refunds).toBe(5);
    expect(current.saving).toBeCloseTo(25.01,2);
    expect(current.net).toBeCloseTo(-3.89,2);
    expect(categoryTotals(data,'2026-08','2026-08-22').find(row=>row.name==='Φαγητό')?.value).toBeCloseTo(15,2);
    expect(lendingOutstandingFor(data,'Alex','2026-08-21')).toBe(0);
    expect(lendingOutstandingFor(data,'Alex','2026-08-22')).toBe(20);
    // Same-date sums must not depend on arbitrary insertion order.
    const asOfBefore=accountBalances(data,'2026-08-22');
    data.state.events=[...entries].reverse();
    expect(accountBalances(data,'2026-08-22').bank).toBeCloseTo(asOfBefore.bank,2);
    expect(monthlyFlow(data,'2026-08','2026-08-22').net).toBeCloseTo(current.net,2);
    // The full-document guard must reject unknown ledger account references.
    data.state.events=[...entries,createEvent({
      kind:'expense',date:'2026-08-22',amount:1,note:'Orphan source',accountId:'deleted-account',
    })];
    expect(()=>validateCompleteFinanceData(data)).toThrowError(/account reference/i);
    expect(JSON.stringify(data.seed)).toBe(frozenSeed);
  });

  it('derives split totals in cents without floating-point drift', () => {
    const allocation=splitAllocation([
      {id:'a',label:'A',category:'Άλλο',amount:0.1},
      {id:'b',label:'B',category:'Άλλο',amount:0.2},
    ]);
    expect(allocation.totalCents).toBe(30);
    expect(allocation.total).toBe(0.3);
  });

  it('creates one split parent whose amount and analytics come only from its parts', () => {
    const data=minimal();
    const event=createExpenseSplitEvent(data,{date:'2026-08-21',note:'Μικτή αγορά',accountId:'bank',parts:splitParts()});
    data.state.events=[event];
    expect(event.amount).toBe(100);
    expect(event.category).toBeUndefined();
    expect(event.subcategory).toBeUndefined();
    expect(event.legs).toEqual([{accountId:'bank',amount:-100}]);
    expect(event.parts?.every(part=>part.kind==='expense')).toBe(true);
    expect(monthlyFlow(data,'2026-08').expense).toBe(100);
    expect(categoryTotals(data,'2026-08')).toEqual([
      {name:'Φαγητό',value:70},
      {name:'Σπίτι',value:30},
    ]);
    expect(accountBalances(data,'2026-08-21').bank).toBe(900);
  });

  it('rejects sub-cent split writes and unsafe aggregate cents instead of silently rounding the booked purchase',()=>{
    const data=minimal();
    const subcent=[{...splitParts()[0],amount:0.001},splitParts()[1]];
    expect(splitDraftError(data,{accountId:'bank',parts:subcent})).toMatch(/μέρος 1.*δύο δεκαδικά/);
    expect(()=>createExpenseSplitEvent(data,{date:'2026-08-21',accountId:'bank',parts:subcent})).toThrow(/μέρος 1.*δύο δεκαδικά/);
    // Each source is individually safe in cents; their sum is not.
    const huge=[{...splitParts()[0],amount:50_000_000_000_000},{...splitParts()[1],amount:50_000_000_000_000}];
    expect(splitDraftError(data,{accountId:'bank',parts:huge})).toMatch(/συνολικό ποσό.*ασφαλές όριο/);
    expect(()=>createExpenseSplitEvent(data,{date:'2026-08-21',accountId:'bank',parts:huge})).toThrow(/συνολικό ποσό/);
    expect(splitDraftError(data,{accountId:'bank',parts:[{...splitParts()[0],amount:.1},{...splitParts()[1],amount:.2}]})).toBeNull();
  });

  it('requires at least two positive split parts and a current account', () => {
    const data=minimal();
    expect(splitDraftError(data,{accountId:'bank',parts:[{id:'a',label:'A',category:'Άλλο',amount:10}]})).toMatch(/τουλάχιστον δύο/);
    expect(splitDraftError(data,{accountId:'bank',parts:[splitParts()[0],{...splitParts()[1],amount:0}]})).toMatch(/μέρος 2.*θετικό/);
    expect(splitDraftError(data,{accountId:'missing',parts:splitParts()})).toMatch(/υπαρκτό λογαριασμό πληρωμής/);
  });
});