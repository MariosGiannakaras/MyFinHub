import { describe, expect, it } from 'vitest';
import { accountBalances, createEvent, effectiveLegacySemantics, isLegacyPayAndSave, flowImpactLegacy, migrateData, monthlyFlow, netWorth } from '../src/lib/domain.js';
import { reviewSuggestions, suggestSplitParts } from '../src/lib/financeProjections.js';
import type { FinanceData, LegacyTransaction } from '../src/types.js';

const minimal = (): FinanceData => migrateData({
  app:'MBAI Finance',schemaVersion:2,updatedAt:'2026-08-17T00:00:00Z',
  seed:{accounts:[{id:'cash',name:'Μετρητά',kind:'cash'},{id:'piraeus-payroll',name:'Μισθοδοσίας',kind:'bank'},{id:'piraeus-savings',name:'Ταμιευτηρίου',kind:'savings',excludeFromAvailable:true}],months:['2026-08'],transactions:[],snapshots:[{date:'2026-08-17',balances:{cash:100,'piraeus-payroll':1000,'piraeus-savings':500}}],recurring:[],subscriptions:[],loans:[],lending:[],stats:{}},
  state:{customTransactions:[],overrides:{},deleted:[],recurringCustom:[],recurringOverrides:{},loanExtra:{},loanOverrides:{},customLoans:[],lendingCustom:[],settings:{excludedFromAvailable:['piraeus-savings'],accountNames:{},expenseCategories:['Άλλο','Φαγητό'],incomeCategories:['Μισθός'],customPresets:[],pinnedPresets:[],defaultExpenseAccount:'piraeus-payroll',defaultIncomeAccount:'piraeus-payroll',defaultLoanAccount:'piraeus-payroll'}}
} as FinanceData);

describe('RheomIQ ledger invariants',()=>{
  it('uses the same confirmed legacy kind and parts for ledger display and economic impact (#649 M2b)',()=>{
    const d=minimal(),tx:LegacyTransaction={id:'legacy',date:'2026-08-17',type:'expense',accountId:'cash',amount:10,note:'',category:'Φαγητό',subcategory:'Καφές'};
    d.seed.transactions=[tx];
    const decidedAt='2026-08-17T00:00:00Z';
    d.state.reviewDecisions={legacy:{status:'snoozed',semanticKind:'refund',category:'Άλλο',decidedAt}};
    expect(effectiveLegacySemantics(d,tx)).toMatchObject({kind:'expense',category:'Φαγητό',subcategory:'Καφές',parts:[]});
    expect(flowImpactLegacy(d,tx).expense).toBe(10);
    d.state.reviewDecisions={legacy:{status:'confirmed',semanticKind:'transfer',decidedAt}};
    expect(effectiveLegacySemantics(d,tx).kind).toBe('transfer');
    expect(flowImpactLegacy(d,tx)).toEqual({income:0,expense:0,saving:0,refund:0});
    d.state.reviewDecisions={legacy:{status:'confirmed',semanticKind:'split',decidedAt,parts:[
      {id:'a',label:'Food',category:'Φαγητό',amount:6,kind:'expense'},
      {id:'b',label:'Refund',category:'Φαγητό',amount:1,kind:'refund'},
      {id:'c',label:'Transfer',category:'Άλλο',amount:3,kind:'transfer'},
    ]}};
    expect(effectiveLegacySemantics(d,tx)).toMatchObject({kind:'split',parts:d.state.reviewDecisions.legacy.parts});
    expect(flowImpactLegacy(d,tx)).toEqual({income:0,expense:5,saving:0,refund:1});
    d.state.reviewDecisions={legacy:{status:'confirmed',semanticKind:'refund',category:'Άλλο',decidedAt}};
    expect(effectiveLegacySemantics(d,tx)).toMatchObject({kind:'refund',category:'Άλλο',subcategory:undefined});
    expect(flowImpactLegacy(d,tx).expense).toBe(-10);
    d.state.reviewDecisions={legacy:{status:'confirmed',semanticKind:'lending',decidedAt}};
    expect(effectiveLegacySemantics(d,tx).kind).toBe('expense');
    expect(flowImpactLegacy(d,tx).expense).toBe(10);
  });
  it('migrates schema v2 without inventing browser storage state',()=>{const d=minimal();expect(d.schemaVersion).toBe(3);expect(d.app).toBe('RheomIQ');expect(d.state.events).toEqual([]);expect(d.state.reviewDecisions).toEqual({})});
  it('derives migration defaults from account metadata without assuming a specific bank id',()=>{
    const migrated=migrateData({
      app:'MyFinHub',schemaVersion:2,updatedAt:'2026-08-17T00:00:00Z',
      seed:{accounts:[
        {id:'wallet',name:'Μετρητά',kind:'cash',cashRole:'daily'},
        {id:'alpha-current',name:'Κύριος',kind:'bank',providerId:'alpha',bankAccountCategory:'current'},
        {id:'reserve',name:'Reserve',kind:'savings',excludeFromAvailable:true,showInQuickChoices:false},
      ],months:[],transactions:[],snapshots:[],recurring:[],subscriptions:[],loans:[],lending:[],stats:{}},
      state:{customTransactions:[],overrides:{},deleted:[],recurringCustom:[],recurringOverrides:{},loanExtra:{},loanOverrides:{},customLoans:[],lendingCustom:[],settings:{accountNames:{},expenseCategories:[],incomeCategories:[],customPresets:[],pinnedPresets:[]},savingsGoals:[{id:'goal-1',name:'Goal',targetAmount:100,createdAt:'2026-08-17T00:00:00Z',updatedAt:'2026-08-17T00:00:00Z'}]}
    } as unknown as FinanceData);
    expect(migrated.state.settings.defaultExpenseAccount).toBe('alpha-current');
    expect(migrated.state.settings.defaultIncomeAccount).toBe('alpha-current');
    expect(migrated.state.settings.defaultLoanAccount).toBe('alpha-current');
    expect(migrated.state.settings.excludedFromAvailable).toEqual(['reserve']);
    expect(migrated.state.savingsGoals?.[0]?.id).toBe('goal-1');
  });

  it('cash-offset saving never touches cash and preserves net worth',()=>{const d=minimal();const before=netWorth(d,'2026-08-17');const e=createEvent({kind:'saving_cash_offset',date:'2026-08-17',amount:80,note:'saving',fromAccountId:'piraeus-payroll',toAccountId:'piraeus-savings'});d.state.events=[e];const b=accountBalances(d,'2026-08-17');expect(b.cash).toBe(100);expect(b['piraeus-payroll']).toBe(920);expect(b['piraeus-savings']).toBe(580);expect(netWorth(d,'2026-08-17')).toBe(before)});
  it('withdrawal is a zero-sum transfer',()=>{const e=createEvent({kind:'withdrawal',date:'2026-08-17',amount:50,note:'cash',fromAccountId:'piraeus-payroll',toAccountId:'cash'});expect(e.legs.reduce((s,l)=>s+l.amount,0)).toBe(0)});
  it('credit purchase counts expense once while payment has zero cashflow impact',()=>{const d=minimal();const purchase=createEvent({kind:'card_purchase',date:'2026-08-17',amount:40,note:'card',category:'Άλλο'});const payment=createEvent({kind:'card_payment',date:'2026-08-17',amount:40,note:'pay',fromAccountId:'piraeus-payroll'});d.state.events=[purchase,payment];expect(monthlyFlow(d,'2026-08').expense).toBe(40);expect(accountBalances(d,'2026-08-17')['credit-card']).toBe(0)});
  it('lending preserves net worth through receivable asset',()=>{const d=minimal();const before=netWorth(d,'2026-08-17');d.state.events=[createEvent({kind:'lending',date:'2026-08-17',amount:100,note:'lend',accountId:'piraeus-payroll',person:'Χρήστος'})];expect(netWorth(d,'2026-08-17')).toBe(before)});
  it('rejects unbalanced split',()=>{expect(()=>createEvent({kind:'split',date:'2026-08-17',amount:10,note:'bad',accountId:'cash',parts:[{id:'1',label:'x',category:'Άλλο',amount:9}]})).toThrow(/δεν ισούνται/)});
  it('review suggestions do not alter legacy reporting before confirmation',()=>{const d=minimal();const tx:LegacyTransaction={id:'x',date:'2026-08-17',type:'income',accountId:'piraeus-savings',amount:20,note:'Pay&Save',category:'Έσοδα'};d.seed.transactions=[tx];expect(flowImpactLegacy(d,tx).income).toBe(20);d.state.reviewDecisions={x:{status:'confirmed',semanticKind:'saving_cash_offset',decidedAt:new Date().toISOString()}};const f=flowImpactLegacy(d,tx);expect(f.income).toBe(0);expect(f.saving).toBe(20)});
  it('requires an explicit owner choice before reclassifying Pay&Save and never creates a new event (#649 I13.04)',()=>{
    const d=minimal(),tx:LegacyTransaction={id:'qa-reviewed',date:'2026-08-17',type:'income',accountId:'piraeus-payroll',amount:30,note:'Pay&Save',category:'Μισθός'};
    d.state.customTransactions=[tx];
    const originalSeed=JSON.stringify(d.seed),originalEvents=JSON.stringify(d.state.events);
    const opening=accountBalances(d,'2026-08-17');
    const undecided=monthlyFlow(d,'2026-08');
    expect(reviewSuggestions(d).some(item=>item.transaction.id===tx.id&&item.semanticKind==='saving_cash_offset')).toBe(true);
    expect(undecided).toMatchObject({income:30,saving:0});
    const snoozed={...d,state:{...d.state,reviewDecisions:{...d.state.reviewDecisions,[tx.id]:{status:'snoozed' as const,semanticKind:'saving_cash_offset' as const,decidedAt:'2026-08-17T12:00:00Z'}}}};
    expect(monthlyFlow(snoozed,'2026-08')).toMatchObject({income:30,saving:0});
    expect(flowImpactLegacy(d,{...tx,type:'expense',category:'Άλλο'})).toMatchObject({expense:30,saving:0});
    const kept={...d,state:{...d.state,reviewDecisions:{...d.state.reviewDecisions,[tx.id]:{status:'kept' as const,decidedAt:'2026-08-17T12:00:00Z'}}}};
    expect(reviewSuggestions(kept).some(item=>item.transaction.id===tx.id)).toBe(false);
    expect(monthlyFlow(kept,'2026-08')).toMatchObject({income:30,saving:0});
    const confirmed={...d,state:{...d.state,reviewDecisions:{...d.state.reviewDecisions,[tx.id]:{status:'confirmed' as const,semanticKind:'saving_cash_offset' as const,decidedAt:'2026-08-17T12:00:00Z'}}}};
    expect(monthlyFlow(confirmed,'2026-08')).toMatchObject({income:0,saving:30});
    for(const next of [kept,confirmed]){
      expect(accountBalances(next,'2026-08-17')).toEqual(opening);
      expect(JSON.stringify(next.state.events)).toBe(originalEvents);
      expect(JSON.stringify(next.seed)).toBe(originalSeed);
    }
  });
  it('matches Pay & Save without overlapping whitespace repetition and preserves advisory note semantics',()=>{
    const d=minimal(),tx:LegacyTransaction={id:'pay-save',date:'2026-08-17',type:'expense',accountId:'cash',amount:3,note:'',category:'Άλλο'};
    for(const category of ['Pay&Save','pay save','PAYSAVE','  PAY  &  SAVE  ','Pay\tSave','Pay\n&\nSave']){
      expect(effectiveLegacySemantics(d,{...tx,category}).kind).toBe('saving_cash_offset');
      expect(isLegacyPayAndSave({...tx,note:'prefix '+category+' suffix'})).toBe(true);
      expect(effectiveLegacySemantics(d,{...tx,note:category}).kind).toBe('expense');
    }
    for(const category of ['prefix Pay&Save','Pay&Save suffix','Pay&&Save','Pay'+' '.repeat(40000)+'not-save','prePaySave','PaySaveExtra']){
      expect(effectiveLegacySemantics(d,{...tx,category}).kind).toBe('expense');
    }
    expect(isLegacyPayAndSave({...tx,note:'Pay'+' '.repeat(40000)+'not-save'})).toBe(false);
    expect(isLegacyPayAndSave({...tx,note:'Pay'+' '.repeat(40000)+'Save'})).toBe(true);
  });
  it('kept review decision preserves original transaction meaning',()=>{const d=minimal();const tx:LegacyTransaction={id:'x',date:'2026-08-17',type:'income',accountId:'cash',amount:30,note:'IRIS',category:'Έσοδα'};d.state.reviewDecisions={x:{status:'kept',decidedAt:new Date().toISOString()}};expect(flowImpactLegacy(d,tx).income).toBe(30)});
  it('parses mixed comments into editable review parts',()=>{const parts=suggestSplitParts('ΕΠΙΔΟΜΑ ΑΔΕΙΑΣ: 450,02€\nΕπιστροφή: 100€');expect(parts).toHaveLength(2);expect(parts[0].kind).toBe('income');expect(parts[1].kind).toBe('refund');expect(parts.reduce((s,p)=>s+p.amount,0)).toBeCloseTo(550.02)});
});
