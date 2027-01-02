import { describe, expect, it } from 'vitest';
import { createEvent } from '../src/lib/domain.js';
import { categoryTotals, expenseAllocations } from '../src/lib/financeProjections.js';
import { categoryBudgetSpending, subcategoryBudgetSpending } from '../src/lib/budgets.js';
import { reportingPeriodEndDate } from '../src/lib/reportingPeriod.js';
import { categoryMomentum, creditCardSnapshots, operationalReportSnapshot, primaryAccountSeries, reportExpenseCounterparties, reportFlowSeries, reportInsightModel, subcategoryTotals } from '../src/lib/reports.js';
import type { FinanceData } from '../src/types.js';

function fixture():FinanceData{return {app:'RheomIQ',schemaVersion:3,updatedAt:'2026-08-17T00:00:00.000Z',seed:{accounts:[{id:'piraeus-payroll',name:'Payroll',kind:'bank'},{id:'piraeus-savings',name:'Savings',kind:'savings'},{id:'credit-card',name:'Credit',kind:'credit'}],months:['2026-07','2026-08'],transactions:[{id:'income',date:'2026-08-01',type:'income',accountId:'piraeus-payroll',amount:1000,note:'Salary',category:'Μισθός'},{id:'fuel',date:'2026-08-02',type:'expense',accountId:'piraeus-payroll',amount:40,note:'Fuel',category:'Όχημα',subcategory:'Βενζίνη'}],snapshots:[{date:'2026-07-31',balances:{'piraeus-payroll':200,'piraeus-savings':300,'credit-card':0}},{date:'2026-08-01',balances:{'piraeus-payroll':1200,'piraeus-savings':300,'credit-card':0}}],recurring:[{id:'internet',name:'Internet',amount:30,day:10,accountId:'piraeus-payroll',category:'Πάγια',active:true}],subscriptions:[],loans:[],lending:[{person:'Alex',entries:[],outstanding:25}],stats:{}},state:{customTransactions:[],overrides:{},deleted:[],recurringCustom:[],recurringOverrides:{},loanExtra:{},loanOverrides:{},customLoans:[],lendingCustom:[],events:[],reviewDecisions:{},settings:{excludedFromAvailable:[],accountNames:{},expenseCategories:['Όχημα','Πάγια'],incomeCategories:['Μισθός'],customPresets:[],pinnedPresets:[],defaultExpenseAccount:'piraeus-payroll',defaultIncomeAccount:'piraeus-payroll',defaultLoanAccount:'piraeus-payroll',monthlyBudget:500,creditLimit:500,motion:'full'}}} as FinanceData}

describe('operational reports',()=>{
 it('does not fabricate a previous reporting period before the supported calendar',()=>{
   const data=fixture();
   data.seed.transactions=[];data.seed.snapshots=[];data.seed.lending=[];
   data.state.events=[createEvent({kind:'expense',date:'0001-01-03',amount:12,note:'Synthetic',category:'Όχημα',accountId:'piraeus-payroll'})];
   const before=JSON.stringify(data);
   expect(reportFlowSeries(data,'0001-01').map(row=>row.month)).toEqual(['0001-01']);
   expect(primaryAccountSeries(data,'0001-02').map(row=>row.month)).toEqual(['0001-01','0001-02']);
   expect(operationalReportSnapshot(data,'0001-01').previous).toBeNull();
   expect(reportInsightModel(data,'0001-01')).toMatchObject({incomeChange:null,expenseChange:null,savingChange:null,previousSavingsRate:null,trailingMonthCount:0,sufficientExpenseHistory:false});
   expect(categoryMomentum(data,'0001-01')).toEqual([{name:'Όχημα',value:12,previous:null,change:null}]);
   expect(reportInsightModel(data,'0001-02').trailingMonthCount).toBe(1);
   expect(JSON.stringify(data)).toBe(before);
 });

 it('uses the same signed component allocations, aliases and explicit merchant identity, with separately labeled gross ranking',()=>{
   const data=fixture();
   data.state.settings.categoryIdentities={
     food:{id:'food',kind:'expense',label:'Food',aliases:['Old food']},
     store:{id:'store',kind:'expense',label:'Store',aliases:['Old store'],parentId:'food'}
   };
   data.state.counterparties=[{id:'merchant',kind:'merchant',displayName:'QA merchant',createdAt:'2026-08-01T00:00:00Z',updatedAt:'2026-08-01T00:00:00Z'}];
   const event=createEvent({kind:'expense',date:'2026-08-04',amount:5,note:'',category:'Old food',accountId:'piraeus-payroll'});
   event.subcategory='Old store';event.counterpartyId='merchant';
   const refund=createEvent({kind:'refund',date:'2026-08-05',amount:2,note:'',category:'Food',accountId:'piraeus-payroll'});
   refund.subcategory='Store';refund.counterpartyId='merchant';
   data.state.events=[event,refund];
   expect(categoryTotals(data,'2026-08')).toContainEqual({name:'Food',value:3});
   expect(subcategoryTotals(data,'2026-08')).toContainEqual({name:'Food › Store',value:3});
   expect(categoryBudgetSpending(data,'2026-08').get('Food')).toBe(3);
   expect(reportExpenseCounterparties(data,'2026-08')).toContainEqual(expect.objectContaining({title:'QA merchant',category:'Food › Store',amount:5,count:1,share:5/45}));
   expect(event.category).toBe('Old food');
 });

 it('projects confirmed legacy mixed parts and refunds once across category, report and budget views (#649 M3)',()=>{
   const data=fixture();
   data.seed.transactions.push(
     {id:'mixed',date:'2026-08-03',type:'expense',accountId:'piraeus-payroll',amount:10,note:'',category:'Άλλο'},
     {id:'kept',date:'2026-08-04',type:'expense',accountId:'piraeus-payroll',amount:0.11,note:'',category:'Τρόφιμα',subcategory:'Ιστορική'},
     {id:'later',date:'2026-08-25',type:'expense',accountId:'piraeus-payroll',amount:20,note:'',category:'Τρόφιμα',subcategory:'Ιστορική'}
   );
   const decidedAt='2026-08-10T00:00:00Z';
   data.state.reviewDecisions={
     mixed:{status:'confirmed',semanticKind:'split',decidedAt,parts:[
       {id:'a',label:'Expense',category:'Τρόφιμα',subcategory:'Ιστορική',amount:6.11,kind:'expense'},
       {id:'b',label:'Refund',category:'Τρόφιμα',subcategory:'Ιστορική',amount:0.22,kind:'refund'},
       {id:'c',label:'Transfer',category:'Άλλο',amount:3.67,kind:'transfer'}
     ]},
     kept:{status:'kept',category:'Άλλο',decidedAt}
   };
   const refund=createEvent({kind:'refund',date:'2026-08-05',amount:0.10,note:'',category:'Τρόφιμα',accountId:'piraeus-payroll'});
   refund.subcategory='Ιστορική';
   data.state.events=[refund,createEvent({kind:'transfer',date:'2026-08-06',amount:10,note:'',fromAccountId:'piraeus-payroll',toAccountId:'piraeus-savings'})];
   const before=JSON.stringify(data),month='2026-08',asOf='2026-08-17';
   expect(expenseAllocations(data,month,asOf).reduce((sum,row)=>sum+row.cents,0)).toBe(4590);
   expect(categoryTotals(data,month,asOf)).toContainEqual({name:'Τρόφιμα',value:5.90});
   expect(subcategoryTotals(data,month,asOf)).toContainEqual({name:'Τρόφιμα › Ιστορική',value:5.90});
   expect(categoryBudgetSpending(data,month,asOf).get('Τρόφιμα')).toBe(5.90);
   expect(subcategoryBudgetSpending(data,month,asOf).get('Τρόφιμα › Ιστορική')).toBe(5.90);
   expect(categoryBudgetSpending(data,month,asOf).has('Άλλο')).toBe(false);
   expect(subcategoryTotals(data,month)).toContainEqual({name:'Τρόφιμα › Ιστορική',value:25.90});
   expect(JSON.stringify(data)).toBe(before);
 });

 it('compares periods by the same normalized category path as the monthly totals, preserving historical spelling',()=>{
  const data=fixture();
  data.seed.transactions.push(
    {id:'jul-fuel-legacy-case',date:'2026-07-02',type:'expense',accountId:'piraeus-payroll',amount:20,note:'Fuel',category:'ΟΧΗΜΑ',subcategory:'ΒΕΝΖΙΝΗ'},
    {id:'jul-other-parent',date:'2026-07-03',type:'expense',accountId:'piraeus-payroll',amount:100,note:'Other',category:'Άλλο',subcategory:'Βενζίνη'}
  );
  const before=JSON.stringify(data);
  expect(subcategoryTotals(data,'2026-07')).toContainEqual({name:'ΟΧΗΜΑ › ΒΕΝΖΙΝΗ',value:20});
  expect(categoryMomentum(data,'2026-08')).toEqual([{name:'Όχημα › Βενζίνη',value:40,previous:20,change:1}]);
  expect(reportInsightModel(data,'2026-08').topCategory).toMatchObject({name:'Όχημα › Βενζίνη',value:40,change:1});
  expect(JSON.stringify(data)).toBe(before);
 });

 it('does not create a negative expense category slice from refund-heavy or zero-value data (#649 I14.04)',()=>{
   const data=fixture();
   const refund=createEvent({kind:'refund',date:'2026-08-07',amount:50,note:'Refund fuel',category:'Όχημα',accountId:'piraeus-payroll'});
   refund.subcategory='Βενζίνη';
   const longCategory='ΠολυαναλυτικήΚατηγορίαΕξόδωνΜεΜεγάληΕλληνικήΟνομασία';
   const expense=createEvent({kind:'expense',date:'2026-08-09',amount:0.50,note:'Small transaction',category:longCategory,accountId:'piraeus-payroll'});
   data.state.events=[refund,expense];
   const result=categoryMomentum(data,'2026-08',100,'2026-08-17');
   expect(result).toEqual([expect.objectContaining({name:longCategory,value:0.5,previous:0,change:null})]);
   expect(result.every(row=>row.value>0&&Number.isFinite(row.value))).toBe(true);
   expect(result.some(row=>row.name.includes('Βενζίνη'))).toBe(false);
   expect(categoryMomentum(data,'2026-08',100,'2026-08-01')).toEqual([]);
 });

 it('reports category/subcategory and excludes refunds from headline shape',()=>{const data=fixture();const coffee=createEvent({kind:'expense',date:'2026-08-03',amount:5,note:'Coffee',category:'Φαγητό',accountId:'piraeus-payroll'});coffee.subcategory='Καφές';data.state.events=[coffee];expect(subcategoryTotals(data,'2026-08')).toEqual(expect.arrayContaining([{name:'Όχημα › Βενζίνη',value:40},{name:'Φαγητό › Καφές',value:5}]));const snapshot=operationalReportSnapshot(data,'2026-08');expect(snapshot.flow.expense).toBe(45);expect(snapshot.recurring).toBe(30);expect(snapshot.receivables).toBe(25);expect(snapshot).not.toHaveProperty('refunds')});
 it('returns a stable six-month operational series',()=>{const series=reportFlowSeries(fixture(),'2026-08',6);expect(series).toHaveLength(6);expect(series.at(-1)?.month).toBe('2026-08')});
 it('aggregates independent credit-card limits and debts by card identity',()=>{const data=fixture();data.state.cards=[{id:'credit-a',bankId:'piraeus',nickname:'A',kind:'credit',network:'visa',creditLimit:1000,active:true,createdAt:'2026-01-01T00:00:00.000Z',updatedAt:'2026-01-01T00:00:00.000Z'},{id:'credit-b',bankId:'alpha',nickname:'B',kind:'credit',network:'mastercard',creditLimit:500,active:true,createdAt:'2026-02-01T00:00:00.000Z',updatedAt:'2026-02-01T00:00:00.000Z'}];const a=createEvent({kind:'card_purchase',date:'2026-08-05',amount:200,note:'A purchase'});a.cardId='credit-a';const aPay=createEvent({kind:'card_payment',date:'2026-08-06',amount:50,note:'A payment',fromAccountId:'piraeus-payroll'});aPay.cardId='credit-a';const b=createEvent({kind:'card_purchase',date:'2026-08-07',amount:100,note:'B purchase'});b.cardId='credit-b';data.state.events=[a,aPay,b];const snapshot=operationalReportSnapshot(data,'2026-08');expect(snapshot.creditCards).toBe(2);expect(snapshot.creditDebt).toBe(250);expect(snapshot.creditLimit).toBe(1500);expect(snapshot.creditAvailable).toBe(1250);expect(snapshot.creditUsage).toBeCloseTo(1/6);expect(snapshot.creditCardRows.map(row=>row.id)).toEqual(['credit-a','credit-b']);expect(creditCardSnapshots(data,'2026-08-31')[0]).toMatchObject({id:'credit-a',debt:150,limit:1000})});
 it('keeps archived-card debt and individual over-limit separate from portfolio available credit (#649 I08.01)',()=>{
  const data=fixture(),createdAt='2026-01-01T00:00:00.000Z';
  data.state.cards=[
    {id:'credit-a',bankId:'piraeus',nickname:'A',kind:'credit',network:'visa',creditLimit:100,active:true,createdAt,updatedAt:createdAt},
    {id:'credit-b',bankId:'alpha',nickname:'B',kind:'credit',network:'visa',creditLimit:500,active:true,createdAt:'2026-02-01T00:00:00.000Z',updatedAt:'2026-02-01T00:00:00.000Z'},
  ];
  const charge=(date:string,amount:number,cardId:string)=>{
    const event=createEvent({kind:'card_purchase',date,amount,note:'Purchase'});event.cardId=cardId;return event;
  };
  data.state.events=[charge('2026-08-05',125,'credit-a'),charge('2026-08-07',50,'credit-b'),charge('2026-08-27',20,'credit-b')];
  const asOf='2026-08-17',cards=creditCardSnapshots(data,asOf);
  expect(cards.find(card=>card.id==='credit-a')).toMatchObject({active:true,debt:125,limit:100,available:0,usage:1.25});
  expect(cards.find(card=>card.id==='credit-b')).toMatchObject({active:true,debt:50,limit:500,available:450,usage:0.1});
  const current=operationalReportSnapshot(data,'2026-08',asOf);
  expect(current).toMatchObject({creditCards:2,creditDebt:175,creditLimit:600,creditAvailable:425});
  expect(current.creditUsage).toBeCloseTo(175/600);
  data.state.cards=data.state.cards.map(card=>card.id==='credit-a'?{...card,active:false}:card);
  const archived=operationalReportSnapshot(data,'2026-08',asOf);
  expect(archived).toMatchObject({creditCards:1,creditDebt:175,creditLimit:500,creditAvailable:325});
  expect(archived.creditCardRows.find(card=>card.id==='credit-a')).toMatchObject({active:false,debt:125,limit:0,available:0});
  expect(archived.creditCardRows.find(card=>card.id==='credit-b')).toMatchObject({active:true,debt:50,limit:500,available:450});
  expect(operationalReportSnapshot(data,'2026-08','2026-08-31').creditDebt).toBe(195);
 });
 it('preserves over-limit utilization instead of capping analytics at 100 percent',()=>{const data=fixture();data.state.cards=[{id:'credit-a',bankId:'piraeus',nickname:'A',kind:'credit',network:'visa',creditLimit:100,active:true,createdAt:'2026-01-01T00:00:00.000Z',updatedAt:'2026-01-01T00:00:00.000Z'}];const purchase=createEvent({kind:'card_purchase',date:'2026-08-05',amount:125,note:'Over-limit purchase'});purchase.cardId='credit-a';data.state.events=[purchase];const snapshot=operationalReportSnapshot(data,'2026-08');expect(snapshot.creditDebt).toBe(125);expect(snapshot.creditLimit).toBe(100);expect(snapshot.creditAvailable).toBe(0);expect(snapshot.creditUsage).toBeCloseTo(1.25);expect(creditCardSnapshots(data,'2026-08-31')[0]).toMatchObject({debt:125,limit:100,available:0,usage:1.25})});
 it('applies one current-month as-of cutoff across Reports balances, credit and account series',()=>{
  const data=fixture();
  data.state.cards=[{id:'credit-a',bankId:'piraeus',nickname:'Credit A',kind:'credit',network:'visa',creditLimit:500,active:true,createdAt:'2026-01-01T00:00:00.000Z',updatedAt:'2026-01-01T00:00:00.000Z'}];
  const later=createEvent({kind:'expense',date:'2026-08-27',amount:50,note:'Future expense',accountId:'piraeus-payroll'});
  const charge=createEvent({kind:'card_purchase',date:'2026-08-28',amount:75,note:'Future credit purchase'});
  charge.cardId='credit-a';
  data.state.events=[later,charge];
  const current=operationalReportSnapshot(data,'2026-08','2026-08-17');
  const closed=operationalReportSnapshot(data,'2026-08','2026-09-02');
  const historical=operationalReportSnapshot(data,'2026-08','2026-09-02');
  expect(current.balances['piraeus-payroll']).toBeGreaterThan(closed.balances['piraeus-payroll']);
  expect(current.creditDebt).toBe(0);
  expect(closed.creditDebt).toBe(75);
  expect(current.balances).toEqual(operationalReportSnapshot(data,'2026-08','2026-08-17').balances);
  expect(historical.balances).toEqual(operationalReportSnapshot(data,'2026-08').balances);
  const series=primaryAccountSeries(data,'2026-08',['piraeus-payroll'],2,'2026-08-17');
  expect(series.at(-1)?.['piraeus-payroll']).toBe(current.balances['piraeus-payroll']);
  expect(series[0]?.month).toBe('2026-07');
  expect(reportInsightModel(data,'2026-08','2026-08-17').credit.debt).toBe(0);
  expect(reportInsightModel(data,'2026-08','2026-09-02').credit.debt).toBe(75);
 });
 it('uses one exact historical/current cutoff for bank cash, credit debt, expenses and el-GR month reports (#649 I14.01)',()=>{
  const data=fixture();
  data.state.cards=[{id:'credit-a',bankId:'piraeus',nickname:'Credit A',kind:'credit',network:'visa',creditLimit:300,active:true,createdAt:'2026-01-01T00:00:00.000Z',updatedAt:'2026-01-01T00:00:00.000Z'}];
  const later=createEvent({kind:'expense',date:'2026-08-29',amount:60,note:'Known future expense',category:'Όχημα',accountId:'piraeus-payroll'});
  later.subcategory='Βενζίνη';
  const credit=createEvent({kind:'card_purchase',date:'2026-08-29',amount:25,note:'Future credit-funded purchase',category:'Αγορά'});
  credit.cardId='credit-a';
  data.state.events=[later,credit];
  const input=JSON.stringify(data);
  expect(reportingPeriodEndDate('2026-07','2026-08-17')).toBe('2026-07-31');
  expect(reportingPeriodEndDate('2026-08','2026-08-17')).toBe('2026-08-17');
  expect(reportingPeriodEndDate('2026-08','2026-09-02')).toBe('2026-08-31');
  const july=operationalReportSnapshot(data,'2026-07','2026-08-17');
  const current=operationalReportSnapshot(data,'2026-08','2026-08-17');
  const closed=operationalReportSnapshot(data,'2026-08','2026-09-02');
  expect(july.balances['piraeus-payroll']).toBe(200);
  expect(current.balances['piraeus-payroll']).toBe(1200);
  expect(closed.balances['piraeus-payroll']).toBe(1140);
  expect(current.flow.expense).toBe(40);
  expect(closed.flow.expense).toBe(125);
  expect(current.creditDebt).toBe(0);
  expect(closed.creditDebt).toBe(25);
  expect(reportFlowSeries(data,'2026-08',2,'2026-08-17').at(-1)?.expense).toBe(40);
  expect(reportFlowSeries(data,'2026-08',2,'2026-09-02').at(-1)?.expense).toBe(125);
  expect(primaryAccountSeries(data,'2026-08',['piraeus-payroll'],2,'2026-08-17').map(row=>row['piraeus-payroll'])).toEqual([200,1200]);
  expect(primaryAccountSeries(data,'2026-08',['piraeus-payroll'],2,'2026-09-02').at(-1)?.['piraeus-payroll']).toBe(1140);
  expect(subcategoryTotals(data,'2026-08','2026-08-17')).toContainEqual({name:'Όχημα › Βενζίνη',value:40});
  expect(subcategoryTotals(data,'2026-08','2026-09-02')).toContainEqual({name:'Όχημα › Βενζίνη',value:100});
  expect(reportInsightModel(data,'2026-08','2026-08-17').credit.debt).toBe(0);
  expect(reportInsightModel(data,'2026-08','2026-09-02').credit.debt).toBe(25);
  expect(JSON.stringify(data)).toBe(input);
 });

 it('excludes future current-month realized expenses from Reports while preserving historical totals',()=>{
  const data=fixture(),future=createEvent({kind:'expense',date:'2026-08-27',amount:50,note:'Future expense',category:'Όχημα',accountId:'piraeus-payroll'});
  future.subcategory='Βενζίνη';
  data.state.events=[future];
  expect(operationalReportSnapshot(data,'2026-08','2026-08-17').flow.expense).toBe(40);
  expect(operationalReportSnapshot(data,'2026-08','2026-09-01').flow.expense).toBe(90);
  expect(reportFlowSeries(data,'2026-08',2,'2026-08-17').at(-1)?.expense).toBe(40);
  expect(reportFlowSeries(data,'2026-08',2,'2026-09-01').at(-1)?.expense).toBe(90);
  expect(subcategoryTotals(data,'2026-08','2026-08-17')).toContainEqual({name:'Όχημα › Βενζίνη',value:40});
  expect(subcategoryTotals(data,'2026-08','2026-09-01')).toContainEqual({name:'Όχημα › Βενζίνη',value:90});
 });
 it('uses explicit insufficient-history states instead of inventing a trend',()=>{const model=reportInsightModel(fixture(),'2026-08');expect(model.sufficientExpenseHistory).toBe(false);expect(model.expenseVsTrailingAverage).toBeNull();expect(model.savingsRate).not.toBeNull();expect(model.previousSavingsRate).toBeNull()});
 it('derives trailing comparisons, recurring burden and category momentum from recorded periods',()=>{const data=fixture();data.seed.transactions.push({id:'jul-income',date:'2026-07-01',type:'income',accountId:'piraeus-payroll',amount:800,note:'Salary',category:'Μισθός'},{id:'jul-fuel',date:'2026-07-02',type:'expense',accountId:'piraeus-payroll',amount:20,note:'Fuel',category:'Όχημα',subcategory:'Βενζίνη'});const model=reportInsightModel(data,'2026-08');expect(model.sufficientExpenseHistory).toBe(true);expect(model.trailingExpenseAverage).toBeCloseTo(20/3);expect(model.expenseVsTrailingAverage).toBeCloseTo(5);expect(model.recurringBurden).toBeCloseTo(.03);expect(model.topCategory).toMatchObject({name:'Όχημα › Βενζίνη',value:40,share:1,change:1});expect(categoryMomentum(data,'2026-08')[0]).toMatchObject({name:'Όχημα › Βενζίνη',value:40,previous:20,change:1})});
  it('deducts a refund only once in subcategory totals',()=>{
    const data=fixture();const refund=createEvent({kind:'refund',date:'2026-08-05',amount:10,note:'Fuel refund',category:'Όχημα',accountId:'piraeus-payroll'});
    refund.subcategory='Βενζίνη';data.state.events=[refund];
    expect(subcategoryTotals(data,'2026-08')).toContainEqual({name:'Όχημα › Βενζίνη',value:30});
  });
});
