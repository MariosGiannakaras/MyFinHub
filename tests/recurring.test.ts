import { describe, expect, it } from 'vitest';
import { createEvent } from '../src/lib/domain.js';
import { activeLongTermLoanObligations, setLoanPaymentInstallmentCount } from '../src/lib/loans.js';
import { activeRecurringItems, inactiveRecurringItems, nextRecurringDate, recurringAccountChoice, recurringAccountError, recurringMonthlyTotal, recurringPayments, recurringUpcoming, typicalPaymentDay } from '../src/lib/recurring.js';
import type { FinanceData, RecurringItem } from '../src/types.js';

function fixture():FinanceData{return {app:'RheomIQ',schemaVersion:3,updatedAt:'2026-08-17T00:00:00.000Z',seed:{accounts:[{id:'cash',name:'Cash',kind:'cash'}],months:[],transactions:[],snapshots:[],recurring:[{id:'rec-active',name:'Internet',amount:30,day:10,accountId:'cash',category:'Πάγια',active:true},{id:'rec-old',name:'Old plan',amount:12,day:5,accountId:'cash',category:'Συνδρομές',active:false,status:'stopped'}],subscriptions:[],loans:[],lending:[],stats:{}},state:{customTransactions:[],overrides:{},deleted:[],recurringCustom:[{id:'rec-paused',name:'Paused',amount:8,day:20,accountId:'cash',category:'Συνδρομές',active:false,status:'paused'}],recurringOverrides:{},loanExtra:{},loanOverrides:{},customLoans:[{id:'loan-long',name:'Long loan',total:1200,installment:100,installments:12,paidCount:1,kind:'loan',longTermRecurring:true,firstExpectedDate:'2026-08-15',defaultAccountId:'cash'}],lendingCustom:[],events:[],reviewDecisions:{},settings:{excludedFromAvailable:[],accountNames:{},expenseCategories:['Πάγια'],incomeCategories:['Μισθός'],customPresets:[],pinnedPresets:[],defaultExpenseAccount:'cash',defaultIncomeAccount:'cash',defaultLoanAccount:'cash',motion:'full'}}} as FinanceData}

describe('recurring workspace semantics',()=>{
  it('never derives an earlier forecast or last payment from a future linked booking (#649 M4)',()=>{
    const data=fixture(),item=data.seed.recurring[0]!;
    const payment=(date:string)=>({...createEvent({kind:'expense',date,amount:30,note:'Service',accountId:'cash'}),recurringId:item.id});
    const old=payment('2026-07-10'),future=payment('2026-08-30');
    data.state.events=[future,old];
    expect(recurringPayments(data,item.id)).toHaveLength(2);
    expect(recurringPayments(data,item.id,'2026-08-05')).toEqual([old]);
    expect(typicalPaymentDay(data,item,'2026-08-05')).toBe(10);
    expect(nextRecurringDate(data,item,'2026-08-05')).toBe('2026-08-10');
    expect(recurringUpcoming(data,'2026-08-05')[0]).toMatchObject({typicalDay:10,lastPayment:old,nextDate:'2026-08-10'});
    expect(nextRecurringDate(data,{...item,recurrenceInterval:3},'2026-08-05')).toBe('2026-10-10');
    expect(data.state.events).toEqual([future,old]);
  });
  it('keeps inactive history while totals include active recurring items only',()=>{const data=fixture();expect(activeRecurringItems(data).map(i=>i.id)).toEqual(['rec-active']);expect(inactiveRecurringItems(data).map(i=>i.id).sort()).toEqual(['rec-old','rec-paused']);expect(recurringMonthlyTotal(data)).toBe(30)});
  it('derives typical payment day from actual linked recurring payments',()=>{const data=fixture();for(const [date,amount] of [['2026-06-12',30],['2026-07-14',31]] as const){const e=createEvent({kind:'expense',date,amount,note:'Internet',category:'Πάγια',accountId:'cash'});e.recurringId='rec-active';data.state.events!.push(e)}const item=data.seed.recurring[0] as RecurringItem;expect(recurringPayments(data,item.id)).toHaveLength(2);expect(typicalPaymentDay(data,item)).toBe(13);expect(nextRecurringDate(data,item,'2026-08-17')).toBe('2026-09-13')});
  it('does not anticipate a new monthly subscription before its first expected date',()=>{
    const data=fixture();
    const item:RecurringItem={id:'monthly-future',name:'Future service',amount:20,day:20,firstExpectedDate:'2026-12-20',recurrenceUnit:'month',recurrenceInterval:1,accountId:'cash',category:'Πάγια',active:true};
    expect(nextRecurringDate(data,item,'2026-10-10')).toBe('2026-12-20');
    expect(nextRecurringDate(data,item,'2026-12-15')).toBe('2026-12-20');
    expect(nextRecurringDate(data,item,'2026-12-21')).toBe('2027-01-20');
  });
  it('falls back from stale recurring accounts to the first actually available account',()=>{expect(recurringAccountChoice(['cash','savings'],'removed','cash')).toBe('cash');expect(recurringAccountChoice(['cash','savings'],'removed','also-removed')).toBe('cash');expect(recurringAccountChoice([],'removed')).toBe('')});
  it('rejects stale or missing recurring accounts with actionable copy',()=>{expect(recurringAccountError(['cash'],'cash')).toBeNull();expect(recurringAccountError(['cash'],'removed')).toContain('δεν είναι πλέον διαθέσιμος');expect(recurringAccountError([],'')).toContain('Δεν υπάρχει διαθέσιμος λογαριασμός')});
  it('surfaces a long-term loan as a linked obligation without cloning a RecurringItem',()=>{const data=fixture();const beforeSeed=data.seed.recurring.map(item=>item.id);const beforeCustom=data.state.recurringCustom.map(item=>item.id);const rows=activeLongTermLoanObligations(data);expect(rows).toHaveLength(1);expect(rows[0]).toMatchObject({remainingInstallments:11,nextAmount:100,typicalDay:15});expect(rows[0].loan.id).toBe('loan-long');expect(data.seed.recurring.map(item=>item.id)).toEqual(beforeSeed);expect(data.state.recurringCustom.map(item=>item.id)).toEqual(beforeCustom);expect(activeRecurringItems(data).map(item=>item.id)).toEqual(['rec-active'])});
  it('uses explicit multi-installment coverage and removes completed loans from active obligations',()=>{const data=fixture();const payment=createEvent({kind:'expense',date:'2026-08-18',amount:200,note:'Two installments',category:'Πάγια',accountId:'cash'});payment.loanId='loan-long';setLoanPaymentInstallmentCount(payment,2);data.state.events!.push(payment);const active=activeLongTermLoanObligations(data);expect(active[0]).toMatchObject({remainingInstallments:9,nextAmount:100,lastPayment:payment});const finalPayment=createEvent({kind:'expense',date:'2026-08-19',amount:900,note:'Remaining installments',category:'Πάγια',accountId:'cash'});finalPayment.loanId='loan-long';setLoanPaymentInstallmentCount(finalPayment,9);data.state.events!.push(finalPayment);expect(activeLongTermLoanObligations(data)).toEqual([]);expect(activeRecurringItems(data).map(item=>item.id)).toEqual(['rec-active'])});
});