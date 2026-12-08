import {describe,expect,it} from 'vitest';
import {createEvent} from '../src/lib/domain.js';
import {cashFlowForecast} from '../src/lib/forecast.js';
import {recurringExpectedAmount,recurringVariableAmountError,recurringActualPayments,recurringPriceAt,recordRecurringPrice} from '../src/lib/recurringVariable.js';
import {recurringCycleRemaining,recurringMonthlyTotal} from '../src/lib/recurring.js';
import {budgetProjectedCommitments} from '../src/lib/budgets.js';
import {validateChangedFinanceDraftCents} from '../server/financeSemanticValidation.js';
import {validateCompleteFinanceData} from '../server/financeDataValidation.js';
import type {FinanceData,RecurringItem} from '../src/types.js';
const item:RecurringItem={id:'power',name:'Power',amount:80,amountMode:'variable',
 estimateMin:60,estimateMax:100,accountId:'bank',category:'Πάγια',active:true,
 recurrenceUnit:'month',recurrenceInterval:1,firstExpectedDate:'2026-09-10'};
const data=():FinanceData=>({
 app:'RheomIQ',schemaVersion:3,updatedAt:'2026-10-01T00:00:00.000Z',
 seed:{accounts:[{id:'bank',name:'Bank',kind:'bank'}],months:[],transactions:[],snapshots:[{date:'2026-10-01',balances:{bank:1000}}],recurring:[],subscriptions:[],loans:[],lending:[],stats:{}},
 state:{customTransactions:[],overrides:{},deleted:[],recurringCustom:[item],recurringOverrides:{},
 loanExtra:{},loanOverrides:{},customLoans:[],lendingCustom:[],events:[],
 settings:{excludedFromAvailable:[],accountNames:{},expenseCategories:['Πάγια'],incomeCategories:['Μισθός'],customPresets:[],pinnedPresets:[],defaultExpenseAccount:'bank',defaultIncomeAccount:'bank',defaultLoanAccount:'bank'},reviewDecisions:{}}
} as FinanceData);
describe('variable recurring estimates vs booked actual expenses (#588 #8)',()=>{
 it('labels an owner-entered range without generating any finance event',()=>{
  const d=data();expect(recurringExpectedAmount(item)).toMatchObject({amount:80,confidence:'estimated',min:60,max:100});
  expect(d.state.events).toEqual([]);
  expect(()=>validateCompleteFinanceData(d)).not.toThrow();
 });
 it('distinguishes each actual linked payment from estimated or unrelated expenses',()=>{
  const d=data();d.state.events=[
   {...createEvent({kind:'expense',date:'2026-09-05',amount:62.25,note:'Real',accountId:'bank'}),recurringId:item.id},
   {...createEvent({kind:'expense',date:'2026-10-08',amount:95.03,note:'Real',accountId:'bank'}),recurringId:item.id},
   createEvent({kind:'expense',date:'2026-10-02',amount:100,note:'Other',accountId:'bank'})
  ];
  expect(recurringActualPayments(d,item.id,'2026-09-01','2026-09-30').amount).toBe(62.25);
  expect(recurringActualPayments(d,item.id,'2026-10-01','2026-10-31').amount).toBe(95.03);
  expect(recurringActualPayments(d,item.id,'2026-11-01','2026-11-30')).toEqual({events:[],amount:0});
  expect(recurringExpectedAmount(item).amount).toBe(80);
 });
 it('rejects invalid/incomplete estimate ranges and sub-cent amounts',()=>{
  for(const changed of [
   {...item,estimateMin:90},{...item,estimateMax:70},
   {...item,estimateMin:undefined},{...item,estimateMin:20.001},
   {...item,amount:80.001},{...item,amountMode:'fixed' as const}
  ]){expect(recurringVariableAmountError(changed)).not.toBeNull();
     const d=data();d.state.recurringCustom=[changed];
     expect(()=>validateCompleteFinanceData(d)).toThrow();
  }
 });
 it('labels projected variable bills as estimates while keeping cash unbooked',()=>{
   const d=data();
   d.seed.recurring=[item];d.state.recurringCustom=[];
   const forecast=cashFlowForecast(d,'2026-10-01',30);
   const assumed=forecast.movements.filter(event=>event.source==='recurring');
   expect(assumed).toHaveLength(2);
   expect(assumed[0]).toMatchObject({originalDueDate:'2026-09-10',portfolioDelta:-80});
   expect(assumed[1]).toMatchObject({label:'Εκτίμηση: Power',portfolioDelta:-80});
   expect(d.state.events).toHaveLength(0);
   expect(cashFlowForecast({...d,seed:{...d.seed,recurring:[{...item,amountMode:undefined,estimateMin:undefined,estimateMax:undefined}]}},'2026-10-01',30).movements.find(event=>event.source==='recurring'&&!event.originalDueDate)?.label).toBe('Power');
 });
 it('applies dated expected price to the due cycle, not actual payment date, without rewriting booked money',()=>{
  const d=data();
  const old:RecurringItem={...item,amount:9.99,amountMode:'fixed',estimateMin:undefined,estimateMax:undefined,firstExpectedDate:'2026-10-10'};
  const changed=recordRecurringPrice({...old,amount:11.99},old,'2026-11-10','2026-10-01');
  expect(changed.priceHistory?.map(p=>[p.effectiveDate,p.amount])).toEqual([['2026-10-01',9.99],['2026-11-10',11.99]]);
  expect(recurringPriceAt(changed,'2026-09-30')).toBeNull();
  expect(recurringPriceAt(changed,'2026-11-09')?.amount).toBe(9.99);
  expect(recurringPriceAt(changed,'2026-11-10')?.amount).toBe(11.99);
  d.state.recurringCustom=[changed];
  const paid=createEvent({kind:'expense',date:'2026-10-10',amount:9.99,note:'QA',accountId:'bank',recurringId:changed.id,recurringCycle:{dueDate:'2026-10-10',settled:true}});
  d.state.events=[paid];
  const original=JSON.stringify(d);
  expect(recurringMonthlyTotal(d,'2026-10-01')).toBeCloseTo(9.99,2);
  expect(recurringCycleRemaining(d,changed,'2026-10-10','2026-10-11')).toBe(0);
  expect(recurringCycleRemaining(d,changed,'2026-11-10','2026-10-11')).toBe(11.99);
  expect(cashFlowForecast(d,'2026-10-11',30).movements.filter(row=>row.source==='recurring').map(row=>[row.date,row.portfolioDelta])).toEqual([['2026-11-10',-11.99]]);
  expect(budgetProjectedCommitments(d,'2026-11','2026-10-11').map(row=>row.amount)).toEqual([11.99]);
  expect(recurringActualPayments(d,changed.id,'2026-10-01','2026-10-31').amount).toBe(9.99);
  expect(()=>validateCompleteFinanceData(JSON.parse(original))).not.toThrow();
  expect(JSON.stringify(d)).toBe(original);
  const correctedPast=recordRecurringPrice({...changed,amount:11.99},changed,'2026-10-01','2026-10-01');
  expect(correctedPast.priceHistory?.map(p=>p.amount)).toEqual([11.99,11.99]);
  const unchanged=recordRecurringPrice({...changed,name:'QA renamed'},changed,'2026-11-10','2026-10-02');
  expect(unchanged.priceHistory).toEqual(changed.priceHistory);
  expect(unchanged.name).toBe('QA renamed');
  const corrected=recordRecurringPrice({...changed,amount:12.99},changed,'2026-11-10','2026-10-11');
  expect(corrected.priceHistory?.map(p=>p.amount)).toEqual([9.99,12.99]);
  const next=structuredClone(d);next.state.recurringCustom=[corrected];
  expect(()=>validateChangedFinanceDraftCents(next,d)).not.toThrow();
  next.state.recurringCustom=[{...corrected,priceHistory:undefined}];
  expect(()=>validateChangedFinanceDraftCents(next,d)).toThrow();
 });
 it('does not turn a partial payment or missing historical price into a fully settled obligation',()=>{
  const d=data();
  const changed=recordRecurringPrice({...item,amount:90},item,'2026-10-01','2026-10-01');
  d.state.recurringCustom=[changed];
  expect(recurringCycleRemaining(d,changed,'2026-09-10','2026-10-01')).toBeNull();
  expect(cashFlowForecast(d,'2026-10-01',30).omitted.some(message=>message.includes('2026-09-10'))).toBe(true);
  d.state.events=[createEvent({kind:'expense',date:'2026-10-02',amount:90,note:'QA',accountId:'bank',recurringId:changed.id,recurringCycle:{dueDate:'2026-10-10',settled:false}})];
  expect(recurringCycleRemaining(d,changed,'2026-10-10','2026-10-02')).toBeNull();
  expect(cashFlowForecast(d,'2026-10-03',30).omitted.some(message=>message.includes('2026-10-10'))).toBe(true);
  for(const history of [[],[{effectiveDate:'2026-02-30',amount:90,amountMode:'variable',estimateMin:60,estimateMax:100}],
    [{effectiveDate:'2026-10-01',amount:90.001,amountMode:'fixed'}],
    [{effectiveDate:'2026-10-01',amount:90,amountMode:'variable',estimateMin:60,estimateMax:100},{effectiveDate:'2026-10-01',amount:90,amountMode:'variable',estimateMin:60,estimateMax:100}]]){
    const malformed=structuredClone(d);malformed.state.recurringCustom=[{...changed,priceHistory:history as RecurringItem['priceHistory']}];
    expect(()=>validateCompleteFinanceData(malformed)).toThrow();
  }
 });
 it('uses the applicable dated price for annual and multimonth cycles and keeps stopped services out of projections',()=>{
  for(const [unit,interval,next] of [['year',1,'2027-02-28'],['month',2,'2026-12-31']] as const){
    const original:RecurringItem={...item,id:'cadenced-price',amount:9.99,amountMode:'fixed',estimateMin:undefined,estimateMax:undefined,firstExpectedDate:unit==='year'?'2026-02-28':'2026-10-31',recurrenceUnit:unit,recurrenceInterval:interval};
    const updated=recordRecurringPrice({...original,amount:11.99},original,next,'2026-10-01');
    const d=data();d.state.recurringCustom=[updated];
    expect(recurringPriceAt(updated,'2026-10-01')?.amount).toBe(9.99);
    expect(recurringCycleRemaining(d,updated,next,'2026-10-01')).toBe(11.99);
    expect(budgetProjectedCommitments(d,next.slice(0,7),'2026-10-01').map(row=>row.amount)).toEqual([11.99]);
    d.state.recurringCustom=[{...updated,active:false,status:'stopped'}];
    expect(budgetProjectedCommitments(d,next.slice(0,7),'2026-10-01')).toEqual([]);
    expect(cashFlowForecast(d,'2026-10-01',90).movements.filter(row=>row.source==='recurring')).toEqual([]);
    expect(()=>validateCompleteFinanceData(JSON.parse(JSON.stringify(d)))).not.toThrow();
  }
 });
 it('keeps historical fixed items and multimonth/yearly schedule metadata',()=>{
  const original={...item,amountMode:undefined,estimateMin:undefined,estimateMax:undefined};
  expect(recurringExpectedAmount(original)).toMatchObject({confidence:'fixed',amount:80});
  const d=data();d.state.recurringCustom=[
   {...item,id:'annual',recurrenceUnit:'year',firstExpectedDate:'2026-12-15'},
   {...item,id:'two-month',recurrenceInterval:2,firstExpectedDate:'2026-11-15'}
  ];expect(()=>validateCompleteFinanceData(d)).not.toThrow();
 });
});
