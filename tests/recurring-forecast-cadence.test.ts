import { describe, expect, it } from 'vitest';
import { cashFlowForecast } from '../src/lib/forecast.js';
import { createEvent, monthlyFlow } from '../src/lib/domain.js';
import { recurringDue } from '../src/lib/attention.js';
import { activeRecurringItems, nextRecurringDate, recurringPayments, recurringOverdueDates, recurringPaymentHistory, recurringPaymentOrder, recurringCycleRemaining } from '../src/lib/recurring.js';
import { recurringPaymentWarning, recurringTargetError } from '../src/lib/recurringCycleEdit.js';
import { validateCompleteFinanceData } from '../server/financeDataValidation.js';
import type { FinanceData, RecurringItem } from '../src/types.js';

type CadencedRecurring = RecurringItem & { recurrenceUnit?: 'month' | 'year'; recurrenceInterval?: number };

function dataWith(item: CadencedRecurring): FinanceData {
  return {
    app: 'RheomIQ', schemaVersion: 3, updatedAt: '2026-08-25T00:00:00.000Z',
    seed: {
      accounts: [{ id: 'bank', name: 'Bank', kind: 'bank' }], months: [], transactions: [], snapshots: [{ date: '2026-08-25', balances: { bank: 1000 } }],
      recurring: [item], subscriptions: [], loans: [], lending: [], stats: {},
    },
    state: {
      customTransactions: [], overrides: {}, deleted: [], recurringCustom: [], recurringOverrides: {}, loanExtra: {}, loanOverrides: {}, customLoans: [], lendingCustom: [], events: [], scheduled: [],
      settings: { excludedFromAvailable: [], accountNames: {}, expenseCategories: ['Συνδρομές'], incomeCategories: ['Μισθός'], customPresets: [], pinnedPresets: [], defaultExpenseAccount: 'bank', defaultIncomeAccount: 'bank', defaultLoanAccount: 'bank' },
    },
  } as FinanceData;
}

describe('recurring cadence forecast', () => {
  it('settles an explicitly linked early nonmonthly renewal once without inventing a charge or using a future booking',()=>{
    for(const [unit,interval,next] of [['year',1,'2027-09-20'],['month',3,'2026-12-20']] as const){
      const item:CadencedRecurring={id:'explicit-renewal',name:'QA plan',amount:120,firstExpectedDate:'2026-09-20',day:20,accountId:'bank',category:'Συνδρομές',active:true,recurrenceUnit:unit,recurrenceInterval:interval};
      const data=dataWith(item);
      const booked={...createEvent({kind:'expense',date:'2026-09-10',amount:120,note:'QA',accountId:'bank'}),recurringId:item.id};
      const unlinked=createEvent({kind:'expense',date:'2026-09-05',amount:120,note:'QA',accountId:'bank'});
      data.state.events=[booked,unlinked];
      expect(nextRecurringDate(data,item,'2026-09-09')).toBe('2026-09-20');
      expect(nextRecurringDate(data,item,'2026-09-15')).toBe(next);
      expect(recurringDue(data,item,'2026-09-15')).toBeNull();
      expect(recurringDue(data,item,'2026-09-21')).toBeNull();
      expect(nextRecurringDate(data,item,'2026-09-20')).toBe(next);
      expect(cashFlowForecast(data,'2026-09-15',30).movements.filter(row=>row.source==='recurring')).toEqual([]);
      expect(monthlyFlow(data,'2026-09').expense).toBe(240);
      expect(data.state.events).toEqual([booked,unlinked]);
    }
  });

  it('does not repeat an annual renewal every month', () => {
    const item: CadencedRecurring = { id: 'annual', name: 'Annual plan', amount: 120, firstExpectedDate: '2023-09-03', day: 3, accountId: 'bank', category: 'Συνδρομές', active: true, status: 'active', recurrenceUnit: 'year', recurrenceInterval: 1 };
    const data=dataWith(item);
    const forecast = cashFlowForecast(data, '2026-08-25', 90);
    const recurring = forecast.movements.filter((movement) => movement.source === 'recurring');
    expect(recurring).toHaveLength(2);
    expect(recurring[0]).toMatchObject({date:'2026-08-25',originalDueDate:'2025-09-03',portfolioDelta:-120});
    expect(recurring[1]).toMatchObject({ date: '2026-09-03', label: 'Annual plan', portfolioDelta: -120 });
    data.state.events=[{...createEvent({kind:'expense',date:'2025-09-03',amount:120,note:'QA',accountId:'bank'}),recurringId:item.id}];
    expect(cashFlowForecast(data,'2026-08-25',90).movements.filter(row=>row.source==='recurring').map(row=>row.date)).toEqual(['2026-09-03']);
  });

  it('does not forecast a duplicate monthly service charge after an early linked payment',()=>{
    const item:CadencedRecurring={id:'monthly-early',name:'Monthly plan',amount:25,day:28,firstExpectedDate:'2026-06-28',accountId:'bank',category:'Συνδρομές',active:true,recurrenceUnit:'month',recurrenceInterval:1};
    const data=dataWith(item);
    const payments=['2026-06-28','2026-07-28','2026-08-10'].map(date=>({
      ...createEvent({kind:'expense',date,amount:25,note:'Service',accountId:'bank'}),recurringId:item.id,
    }));
    data.state.events=payments;
    expect(nextRecurringDate(data,item,'2026-08-11')).toBe('2026-09-22');
    const charges=cashFlowForecast(data,'2026-08-11',60).movements.filter(m=>m.source==='recurring');
    expect(charges[0]?.date).toBe('2026-09-22');
    expect(charges.some(m=>m.date.startsWith('2026-08'))).toBe(false);
  });

  it('settles an early first monthly cycle once across Attention and forecast, preserving real partial bookings (#649 I11.03)',()=>{
    const item:CadencedRecurring={id:'first-paid-early',name:'New monthly plan',amount:25,day:28,firstExpectedDate:'2026-02-28',accountId:'bank',category:'Συνδρομές',active:true,status:'active',recurrenceUnit:'month',recurrenceInterval:1};
    const data=dataWith(item);
    const partial=(date:string,amount:number)=>({...createEvent({kind:'expense',date,amount,note:'New monthly plan',accountId:'bank'}),recurringId:item.id});
    data.state.events=[
      partial('2026-02-20',10),
      partial('2026-02-21',15),
      createEvent({kind:'expense',date:'2026-02-21',amount:25,note:'New monthly plan',accountId:'bank'}),
    ];
    expect(recurringPayments(data,item.id)).toHaveLength(2);
    expect(monthlyFlow(data,'2026-02').expense).toBe(50);
    expect(recurringDue(data,item,'2026-02-23')).toBeNull();
    expect(nextRecurringDate(data,item,'2026-02-23')).toBe('2026-03-21');
    const forecast=cashFlowForecast(data,'2026-02-23',60).movements.filter(row=>row.source==='recurring');
    expect(forecast.some(row=>row.date.startsWith('2026-02'))).toBe(false);
    expect(forecast[0]?.date).toBe('2026-03-21');
    expect(data.state.events).toHaveLength(3);
    // A payment in February must not silently pull a future first billing
    // date from April into February or March.
    expect(nextRecurringDate(data,{...item,firstExpectedDate:'2026-04-28'},'2026-02-23')).toBe('2026-04-28');
    for(const status of ['paused','stopped'] as const){
      data.seed.recurring=[{...item,active:false,status}];
      expect(activeRecurringItems(data)).toHaveLength(0);
      expect(cashFlowForecast(data,'2026-02-23',60).movements.filter(row=>row.source==='recurring')).toEqual([]);
    }
    data.seed.recurring=[item];
    expect(activeRecurringItems(data).map(row=>row.id)).toEqual([item.id]);
    expect(nextRecurringDate(data,item,'2026-02-23')).toBe('2026-03-21');
  });

  it('does not forecast a second loan installment in a month already paid early',()=>{
    const service:CadencedRecurring={id:'inactive',name:'Inactive',amount:10,day:28,accountId:'bank',category:'Συνδρομές',active:false};
    const data=dataWith(service);data.seed.recurring=[];
    data.state.customLoans=[{id:'loan-early',name:'Loan',total:1200,installment:100,installments:12,day:'28',firstExpectedDate:'2026-06-28',defaultAccountId:'bank',kind:'loan'}];
    data.state.events=['2026-06-28','2026-07-28','2026-08-10'].map(date=>({
      ...createEvent({kind:'expense',date,amount:100,note:'Loan payment',accountId:'bank'}),loanId:'loan-early',
    }));
    const movements=cashFlowForecast(data,'2026-08-11',60).movements.filter(m=>m.source==='loan');
    expect(movements[0]?.date).toBe('2026-09-22');
    expect(movements.some(m=>m.date.startsWith('2026-08'))).toBe(false);
  });

  it('keeps the forecasted installment date after a partial loan payment that completes no installment',()=>{
    const service:CadencedRecurring={id:'inactive',name:'Inactive',amount:10,day:28,accountId:'bank',category:'Συνδρομές',active:false};
    const data=dataWith(service);data.seed.recurring=[];
    data.state.customLoans=[{id:'partial-loan',name:'Loan',total:120,installment:30,installments:4,day:'28',firstExpectedDate:'2026-08-28',defaultAccountId:'bank',accountingMode:'liability-repayment'}];
    data.state.events=[createEvent({kind:'loan_payment',loanId:'partial-loan',accountId:'bank',date:'2026-08-10',amount:10,note:'',loanAllocation:{principal:10,interest:0,fee:0},installmentCount:0})];
    expect(cashFlowForecast(data,'2026-08-11',60).movements.filter(m=>m.source==='loan')[0]?.date).toBe('2026-08-28');
  });

  it('caps unbooked external liability estimates without repeating future dated payments or changing the preset',()=>{
    const service:CadencedRecurring={id:'inactive',name:'Inactive',amount:10,day:28,accountId:'bank',category:'Συνδρομές',active:false};
    const data=dataWith(service);data.seed.recurring=[];
    const loan={id:'partial-loan',name:'Loan',total:120,installment:30,installments:4,day:'28',firstExpectedDate:'2026-08-28',defaultAccountId:'bank',accountingMode:'liability-repayment' as const};
    data.state.customLoans=[loan];
    const payment=(date:string,amount:number,installmentCount:number)=>createEvent({kind:'loan_payment',loanId:loan.id,accountId:'bank',date,amount,note:'',loanAllocation:{principal:amount,interest:0,fee:0},installmentCount});
    data.state.events=[payment('2026-08-10',35,0),payment('2026-09-10',30,1)];
    const original=JSON.stringify(data);
    const forecast=cashFlowForecast(data,'2026-08-11',90);
    const estimated=forecast.movements.filter(m=>m.source==='loan');
    expect(estimated.map(m=>[m.date,m.legs[0].amount])).toEqual([['2026-08-28',-30],['2026-10-28',-25]]);
    expect(forecast.movements.filter(m=>m.source==='dated_event').map(m=>m.legs[0].amount)).toEqual([-30]);
    expect(forecast.omitted.some(message=>message.includes(loan.name))).toBe(true);
    expect(JSON.stringify(data)).toBe(original);
    data.state.events=[payment('2026-08-10',120,0)];
    const exhausted=cashFlowForecast(data,'2026-08-11',90);
    expect(exhausted.movements.filter(m=>m.source==='loan')).toEqual([]);
    expect(exhausted.omitted.some(message=>message.includes(loan.name))).toBe(true);
  });

  it('includes the recognized missed cycle once in liquidity alongside the future forecast across established cadences',()=>{
    const asOf='2026-08-11';
    for(const [unit,interval,expected] of [['month',1,'2026-09-10'],['month',2,'2026-10-10'],['year',1,'2027-08-10'],['year',2,'2028-08-10']] as const){
      const item:CadencedRecurring={id:'overdue',name:'Missed renewal',amount:25,day:10,firstExpectedDate:'2024-08-10',accountId:'bank',category:'Συνδρομές',active:true,status:'active',recurrenceUnit:unit,recurrenceInterval:interval};
      const data=dataWith(item),before=JSON.stringify(data);
      expect(recurringDue(data,item,asOf)).toMatchObject({date:'2026-08-10',overdue:true});
      expect(nextRecurringDate(data,item,asOf)).toBe(expected);
      const forecast=cashFlowForecast(data,asOf,90);
      const movements=forecast.movements.filter(row=>row.source==='recurring');
      expect(movements.every(row=>row.date>=asOf&&row.date<=forecast.endDate)).toBe(true);
      expect(new Set(movements.map(row=>row.id)).size).toBe(movements.length);
      expect(movements[0]).toMatchObject({date:asOf,originalDueDate:'2026-08-10',portfolioDelta:-25});
      expect(movements[1]?.date).toBe(expected<=forecast.endDate?expected:undefined);
      expect(JSON.stringify(data)).toBe(before);
    }
  });

  it('carries the missed November cycle alongside December and preserves actual linked payment history',()=>{
    const item:RecurringItem={id:'monthly-carry',name:'QA plan',amount:35,day:25,firstExpectedDate:'2026-11-25',accountId:'bank',category:'Συνδρομές',active:true};
    const data=dataWith(item);
    const linked=(date:string,amount=35)=>({...createEvent({kind:'expense',date,amount,note:'QA',accountId:'bank'}),recurringId:item.id});
    const projected=(asOf:string)=>cashFlowForecast(data,asOf,30).movements.filter(row=>row.source==='recurring');
    expect(recurringOverdueDates(data,item,'2026-12-08')).toEqual(['2026-11-25']);
    expect(projected('2026-12-08').map(row=>[row.date,row.originalDueDate])).toEqual([['2026-12-08','2026-11-25'],['2026-12-25',undefined]]);
    expect(recurringDue(data,item,'2026-12-08')).toMatchObject({date:'2026-11-25',overdue:true});
    expect(recurringOverdueDates(data,item,'2026-12-26')).toEqual(['2026-11-25','2026-12-25']);
    data.state.events=[linked('2026-12-05',34.99),createEvent({kind:'expense',date:'2026-11-25',amount:35,note:'QA',accountId:'bank'})];
    expect(recurringOverdueDates(data,item,'2026-12-08')).toEqual(['2026-11-25']);
    expect(recurringPaymentOrder(data,'2026-12-08')[0]).toMatchObject({overdueDate:'2026-11-25',nextDate:'2027-01-05'});
    expect(recurringPaymentHistory(data,'2026-12-08').map(row=>[row.payment.date,row.payment.amount])).toEqual([['2026-12-05',34.99]]);
    data.state.events.push(linked('2026-11-25'));
    expect(recurringOverdueDates(data,item,'2026-12-08')).toEqual([]);
    expect(recurringPaymentHistory(data,'2026-12-08').map(row=>row.payment.date)).toEqual(['2026-11-25','2026-12-05']);
    data.state.events=[];
    expect(recurringDue(data,item,'2026-11-25')).toMatchObject({date:'2026-11-25',overdue:false});
    expect(projected('2026-11-25').filter(row=>row.date==='2026-11-25')).toHaveLength(1);
    data.state.events=[linked('2026-12-25')];
    const movements=cashFlowForecast(data,'2026-12-08',30).movements;
    expect(movements.filter(row=>row.source==='recurring').map(row=>row.originalDueDate)).toEqual(['2026-11-25']);
    expect(movements.filter(row=>row.source==='dated_event'&&row.date==='2026-12-25')).toHaveLength(1);
  });

  it('keeps the actual December posting distinct from the explicitly targeted November cycle, with partial payment and receipt history',()=>{
    const item:RecurringItem={id:'cycle-target',name:'QA plan',amount:35,day:25,firstExpectedDate:'2026-11-25',accountId:'bank',category:'Συνδρομές',active:true};
    const data=dataWith(item),asOf='2026-12-08';
    const payment=(amount:number,settled:boolean,dueDate='2026-11-25')=>createEvent({kind:'expense',date:'2026-12-05',amount,note:'QA',accountId:'bank',recurringId:item.id,recurringCycle:{dueDate,settled}});
    const partial=payment(10,false);
    data.state.events=[partial];
    expect(recurringOverdueDates(data,item,asOf)).toEqual(['2026-11-25']);
    expect(nextRecurringDate(data,item,asOf)).toBe('2026-12-25');
    expect(recurringCycleRemaining(data,item,'2026-11-25',asOf)).toBe(25);
    expect(recurringCycleRemaining(data,item,'2026-12-25',asOf)).toBe(35);
    expect(cashFlowForecast(data,asOf,30).movements.filter(row=>row.source==='recurring').map(row=>[row.originalDueDate??row.date,row.portfolioDelta])).toEqual([['2026-11-25',-25],['2026-12-25',-35]]);
    const final=payment(25,true);
    data.state.events=[partial,final];
    expect(recurringOverdueDates(data,item,asOf)).toEqual([]);
    expect(nextRecurringDate(data,item,asOf)).toBe('2026-12-25');
    expect(monthlyFlow(data,'2026-11').expense).toBe(0);
    expect(monthlyFlow(data,'2026-12').expense).toBe(35);
    expect(cashFlowForecast(data,asOf,30).movements.filter(row=>row.source==='recurring').map(row=>row.date)).toEqual(['2026-12-25']);
    expect(()=>validateCompleteFinanceData(JSON.parse(JSON.stringify(data)))).not.toThrow();
    const before=JSON.stringify(data);
    expect(recurringPaymentHistory(data,asOf).every(row=>row.payment.recurringCycle?.dueDate==='2026-11-25')).toBe(true);
    expect(JSON.stringify(data)).toBe(before);
    data.state.events=[partial];
    expect(recurringCycleRemaining(data,item,'2026-11-25',asOf)).toBe(25);
    data.state.events=[partial,final];
    expect(recurringCycleRemaining(data,item,'2026-11-25',asOf)).toBe(0);
    for(const invalid of [{...final,recurringId:undefined},{...final,recurringCycle:{dueDate:'2026-02-30',settled:true}},{...final,recurringCycle:{dueDate:'2026-11-25',settled:'true'}},{...final,recurringId:'unknown'}]){
      const malformed=structuredClone(data);malformed.state.events=[invalid] as typeof data.state.events;
      expect(()=>validateCompleteFinanceData(malformed)).toThrow();
    }
  });

  it('does not reforecast an explicitly prepaid future first monthly cycle',()=>{
    const item:RecurringItem={id:'prepaid-first',name:'QA plan',amount:35,day:25,firstExpectedDate:'2027-01-25',accountId:'bank',category:'Συνδρομές',active:true};
    const data=dataWith(item);
    const payment=createEvent({kind:'expense',date:'2026-12-05',amount:35,note:'QA',accountId:'bank',recurringId:item.id,recurringCycle:{dueDate:'2027-01-25',settled:true}});
    data.state.events=[payment];
    expect(nextRecurringDate(data,item,'2026-12-08')).toBe('2027-02-25');
    expect(recurringOverdueDates(data,item,'2026-12-08')).toEqual([]);
    expect(cashFlowForecast(data,'2026-12-08',60).movements.filter(row=>row.source==='recurring')).toEqual([]);
    expect(monthlyFlow(data,'2026-12').expense).toBe(35);
    expect(monthlyFlow(data,'2027-01').expense).toBe(0);
  });

  it('retains explicit partial obligations past a month rollover without inventing every ancient unpaid cycle',()=>{
    const item:RecurringItem={id:'old-partial',name:'QA plan',amount:35,day:25,firstExpectedDate:'2026-01-25',accountId:'bank',category:'Συνδρομές',active:true};
    const data=dataWith(item);
    const part=createEvent({kind:'expense',date:'2026-04-25',amount:10,note:'QA',accountId:'bank',recurringId:item.id,recurringCycle:{dueDate:'2026-04-25',settled:false}});
    const recent=createEvent({kind:'expense',date:'2026-11-25',amount:35,note:'QA',accountId:'bank',recurringId:item.id,recurringCycle:{dueDate:'2026-11-25',settled:true}});
    data.state.events=[part,recent];
    expect(recurringOverdueDates(data,item,'2026-12-08')).toEqual(['2026-04-25']);
    expect(recurringCycleRemaining(data,item,'2026-04-25','2026-12-08')).toBe(25);
    expect(cashFlowForecast(data,'2026-12-08',30).movements.filter(row=>row.source==='recurring').map(row=>[row.originalDueDate??row.date,row.portfolioDelta])).toEqual([['2026-04-25',-25],['2026-12-25',-35]]);
    const settled=createEvent({kind:'expense',date:'2026-12-09',amount:25,note:'QA',accountId:'bank',recurringId:item.id,recurringCycle:{dueDate:'2026-04-25',settled:true}});
    data.state.events.push(settled);
    expect(recurringOverdueDates(data,item,'2026-12-10')).toEqual([]);
    expect(nextRecurringDate(data,item,'2026-12-10')).toBe('2026-12-25');
  });

  it('keeps explicit corrections on the same payment and warns only about other real linked payments',()=>{
    const item:RecurringItem={id:'annual-correction',name:'QA plan',amount:35,day:25,firstExpectedDate:'2026-11-25',accountId:'bank',category:'Συνδρομές',active:true,recurrenceUnit:'year'};
    const data=dataWith(item);
    const paid=createEvent({kind:'expense',date:'2026-12-05',amount:35,note:'QA',accountId:'bank',recurringId:item.id,recurringCycle:{dueDate:'2026-11-25',settled:true}});
    data.state.events=[paid,createEvent({kind:'expense',date:'2026-12-05',amount:35,note:'QA',accountId:'bank'})];
    expect(recurringTargetError(data,item,'2026-12-25')).not.toBeNull();
    expect(recurringTargetError(data,item,'2027-11-25')).toBeNull();
    expect(recurringTargetError(data,{...item,firstExpectedDate:'2027-11-25'},'2026-11-25',paid)).toBeNull();
    expect(recurringPaymentWarning(data,item.id,'2026-11-25','2026-12-05',35)).toBe(true);
    expect(recurringPaymentWarning(data,item.id,'2026-11-25','2026-12-05',35,paid.id)).toBe(false);
    expect(recurringPaymentWarning(data,item.id,'2027-11-25','2027-11-25',35)).toBe(false);
    const corrected={...paid,recurringCycle:{dueDate:'2026-11-25',settled:false}};
    data.state.events=[corrected];
    expect(recurringCycleRemaining(data,item,'2026-11-25','2026-12-08')).toBeNull();
    expect(recurringOverdueDates(data,item,'2026-12-08')).toEqual(['2026-11-25']);
    data.state.events=[paid];
    expect(recurringCycleRemaining(data,item,'2026-11-25','2026-12-08')).toBe(0);
  });

  it('assigns a linked late legacy charge to only one quarterly cycle and suppresses a booked future duplicate',()=>{
    const item:RecurringItem={id:'quarterly-late',name:'QA plan',amount:35,day:25,firstExpectedDate:'2026-01-25',accountId:'bank',category:'Συνδρομές',active:true,recurrenceInterval:3};
    const data=dataWith(item);
    const paid=(date:string)=>createEvent({kind:'expense',date,amount:35,note:'QA',accountId:'bank',recurringId:item.id});
    data.state.events=[paid('2026-02-05')];
    expect(recurringCycleRemaining(data,item,'2026-01-25','2026-04-26')).toBe(0);
    expect(recurringCycleRemaining(data,item,'2026-04-25','2026-04-26')).toBe(35);
    expect(recurringOverdueDates(data,item,'2026-04-26')).toEqual(['2026-04-25']);
    data.state.events.push(paid('2026-05-05'));
    const forecast=cashFlowForecast(data,'2026-04-26',90);
    expect(forecast.movements.filter(row=>row.source==='recurring').map(row=>row.date)).toEqual(['2026-07-25']);
    expect(forecast.movements.filter(row=>row.source==='dated_event'&&row.date==='2026-05-05')).toHaveLength(1);
    expect(recurringOverdueDates(data,item,'2026-05-06')).toEqual([]);
    expect(recurringPaymentWarning(data,item.id,'2026-04-25','2026-05-06',35)).toBe(true);
    expect(recurringPaymentWarning(data,item.id,'2026-07-25','2026-07-25',35)).toBe(false);
  });
  it('does not show the same partially paid cycle both overdue and upcoming when its documented due day differs',()=>{
    const item:RecurringItem={id:'early-partial',name:'QA plan',amount:35,day:25,firstExpectedDate:'2026-06-25',accountId:'bank',category:'Συνδρομές',active:true};
    const data=dataWith(item);
    const previous=createEvent({kind:'expense',date:'2026-10-25',amount:35,note:'QA',accountId:'bank',recurringId:item.id,recurringCycle:{dueDate:'2026-10-25',settled:true}});
    const partial=createEvent({kind:'expense',date:'2026-11-02',amount:10,note:'QA',accountId:'bank',recurringId:item.id,recurringCycle:{dueDate:'2026-11-01',settled:false}});
    data.state.events=[previous,partial];
    expect(recurringOverdueDates(data,item,'2026-11-08')).toEqual(['2026-11-01']);
    expect(nextRecurringDate(data,item,'2026-11-08')).toBe('2026-12-13');
    const forecast=cashFlowForecast(data,'2026-11-08',30);
    expect(forecast.movements.filter(row=>row.source==='recurring').map(row=>[row.originalDueDate??row.date,row.portfolioDelta])).toEqual([['2026-11-01',-25]]);
    data.state.events.push({...partial,id:'qa-conflicting-date',recurringCycle:{dueDate:'2026-11-05',settled:false}});
    expect(recurringCycleRemaining(data,item,'2026-11-01','2026-11-08')).toBeNull();
  });
  it('projects month-end obligations without drifting to a short-month day',()=>{
    const item:RecurringItem={id:'month-end',name:'QA plan',amount:35,day:31,firstExpectedDate:'2026-01-31',accountId:'bank',category:'Συνδρομές',active:true};
    const data=dataWith(item);
    const forecast=cashFlowForecast(data,'2026-02-01',90);
    expect(forecast.movements.filter(row=>row.source==='recurring'&&!row.originalDueDate).map(row=>row.date)).toEqual(['2026-02-28','2026-03-31','2026-04-30']);
  });

  it('keeps an unavailable-account recurring obligation out of liquidity movements without erasing its cycle evidence',()=>{
    const item:RecurringItem={id:'missing-account',name:'QA plan',amount:35,day:25,firstExpectedDate:'2026-11-25',accountId:'removed',category:'Συνδρομές',active:true};
    const data=dataWith(item);
    const forecast=cashFlowForecast(data,'2026-12-08',30);
    expect(recurringOverdueDates(data,item,'2026-12-08')).toEqual(['2026-11-25']);
    expect(forecast.movements.filter(row=>row.source==='recurring')).toEqual([]);
    expect(forecast.omitted.some(message=>message.includes(item.name))).toBe(true);
    expect(data.state.events).toEqual([]);
  });

  it('does not project a stopped workbook subscription', () => {
    const item: CadencedRecurring = { id: 'stopped', name: 'Stopped plan', amount: 40, firstExpectedDate: '2026-09-03', day: 3, accountId: 'bank', category: 'Συνδρομές', active: false, status: 'stopped', recurrenceUnit: 'month', recurrenceInterval: 1 };
    const forecast = cashFlowForecast(dataWith(item), '2026-08-25', 90);
    expect(forecast.movements.filter((movement) => movement.source === 'recurring')).toEqual([]);
  });
});
