import { describe, expect, it } from 'vitest';
import { allAttentionItems } from '../src/lib/attention.js';
import { nextRecurringDate, recurringPaymentOrder, recurringPaymentGroups } from '../src/lib/recurring.js';
import { cashFlowForecast } from '../src/lib/forecast.js';
import { createEvent } from '../src/lib/domain.js';
import { qaFinanceData } from '../src/qaFixture.js';
import type { RecurringItem } from '../src/types.js';

describe('#649 I11.02 recognized overdue and upcoming cycles',()=>{
  it('keeps a missed quarterly cycle actionable while the forecast advances to the next actual cycle',()=>{
    const data=structuredClone(qaFinanceData());
    const item:RecurringItem={
      id:'quarterly-separation',name:'Quarterly service',amount:90,
      day:10,firstExpectedDate:'2026-01-10',
      recurrenceUnit:'month',recurrenceInterval:3,
      accountId:'piraeus-payroll',category:'Τηλεπικοινωνίες',active:true,
    };
    data.seed.recurring=[];
    data.state.recurringCustom=[item];
    const january=createEvent({
      kind:'expense',date:'2026-01-10',amount:90,
      note:'Quarterly service',accountId:'piraeus-payroll',
    });
    data.state.events=[{...january,recurringId:item.id}];

    const dueAt=(asOf:string)=>allAttentionItems(data,asOf).find(row=>row.id===`recurring:${item.id}`);
    expect(dueAt('2026-04-11')).toMatchObject({
      severity:'danger',dueDate:'2026-04-10',
    });
    // Estimate the missed cycle as of today without booking actual spending.
    const missed=cashFlowForecast(data,'2026-04-11',90).movements.filter(row=>row.source==='recurring');
    expect(missed.map(row=>[row.date,row.originalDueDate])).toEqual([['2026-04-11','2026-04-10'],['2026-07-10',undefined]]);
    const second={...item,id:'earlier-next',name:'Earlier upcoming',firstExpectedDate:'2026-05-01'};
    data.state.recurringCustom.push(second);
    expect(recurringPaymentOrder(data,'2026-04-11').map(row=>row.item.id)).toEqual([item.id,second.id]);
    const unknown={...item,id:'undated',name:'Unknown schedule',firstExpectedDate:null,day:null,recurrenceInterval:1};
    data.state.recurringCustom.push(unknown);
    const grouped=recurringPaymentGroups(recurringPaymentOrder(data,'2026-04-11'));
    expect(grouped.map(group=>[group.state,group.rows.map(row=>row.item.id)])).toEqual([
      ['overdue',[item.id]],['upcoming',[second.id]],['undated',[unknown.id]],
    ]);
    expect(grouped[0].rows[0]).toMatchObject({overdueDate:'2026-04-10',nextDate:'2026-07-10'});
    data.state.recurringCustom.pop();data.state.recurringCustom.pop();
    expect(nextRecurringDate(data,item,'2026-04-11')).toBe('2026-07-10');

    const paidApril=createEvent({
      kind:'expense',date:'2026-04-12',amount:90,
      note:'Quarterly service paid',accountId:'piraeus-payroll',
    });
    data.state.events.push({...paidApril,recurringId:item.id});
    expect(dueAt('2026-04-13')).toBeUndefined();
    expect(cashFlowForecast(data,'2026-04-13',90).movements.filter(row=>row.source==='recurring').map(row=>row.date)).toEqual(['2026-07-10']);
    expect(nextRecurringDate(data,item,'2026-04-13')).toBe('2026-07-10');
    expect(recurringPaymentGroups(recurringPaymentOrder(data,'2026-04-13')).map(group=>[group.state,group.rows.map(row=>row.item.id)])).toEqual([['upcoming',[item.id]]]);
  });
});
