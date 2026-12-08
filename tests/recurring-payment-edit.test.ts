import { describe, expect, it } from 'vitest';
import {readFileSync} from 'node:fs';
import { createEvent, monthlyFlow, accountBalances } from '../src/lib/domain.js';
import { qaFinanceData } from '../src/qaFixture.js';
import { allRecurringItems, nextRecurringDate, preserveRecurringPaymentLink, recurringPayments } from '../src/lib/recurring.js';

const expense=(note:string)=>createEvent({kind:'expense',date:'2026-10-21',amount:29.99,note,category:'Διάφορα',accountId:'cash'});

describe('owner recurring payments originate in Recurring',()=>{
  it('makes explicit cycle correction available only on linked actual payments',()=>{
    const quick=readFileSync('src/components/QuickAdd.tsx','utf8');
    const contextual=readFileSync('src/components/ContextualQuickAdd.tsx','utf8');
    expect(quick).toContain("setCycleDate(initial?.recurringCycle?.dueDate??'')");
    expect(quick).toContain('if(initial?.recurringCycle&&!cycleDate)throw');
    expect(quick).toContain('recurringTargetError(data,cycleItem,cycleDate,initial)');
    expect(quick).toContain('event.recurringCycle={dueDate:cycleDate,settled:cycleSettled}');
    expect(quick).toContain('cycleWarning&&cycleAcknowledgement!==cycleKey');
    expect(quick).toContain("initial?.id));");
    expect(contextual).toContain("recurringTargetError(data,recurring,recurringDueDate)");
    expect(contextual).toContain("[recurringDueDate,date,amount,recurringSettled,accountId].join('|')");
  });
  it('retains a real explicit recurring payment identity on a transaction edit',()=>{
    const original=expense('Πάγιο internet');original.recurringId='rec-283';
    original.recurringCycle={dueDate:'2026-09-10',settled:false};
    const edit=expense('Διορθωμένο ποσό / σημείωση');
    const saved=preserveRecurringPaymentLink(edit,original);
    expect(saved.recurringId).toBe('rec-283');
    expect(saved.recurringCycle).toEqual({dueDate:'2026-09-10',settled:false});
    expect(saved.recurringCycle).not.toBe(original.recurringCycle);
    expect(original.note).toBe('Πάγιο internet');
  });
  it('does not invent a recurring payment for same-looking ordinary expense',()=>{
    const previous=expense('Πάγιο internet');
    const changed=expense('Πάγιο internet');
    expect(preserveRecurringPaymentLink(changed,previous).recurringId).toBeUndefined();
  });
  it('does not reclassify a same-name or same-amount historical purchase as a recurring payment (#649 I11.06)',()=>{
    const data=structuredClone(qaFinanceData());
    const item={
      id:'legacy-explicit-only',
      name:'Same merchant',
      amount:29.99,
      day:12,
      accountId:'piraeus-payroll',
      category:'Λογαριασμοί',
      active:true,
    };
    data.seed.recurring=[item];
    data.state.recurringCustom=[];
    data.state.recurringOverrides={};
    const originalSeed=structuredClone(data.seed);
    const beforeExpense=monthlyFlow(data,'2026-10').expense;
    const unlinked=createEvent({kind:'expense',date:'2026-10-12',amount:29.99,note:'Same merchant',category:'Λογαριασμοί',accountId:'piraeus-payroll'});
    const linked=createEvent({kind:'expense',date:'2026-10-12',amount:29.99,note:'Same merchant',category:'Λογαριασμοί',accountId:'piraeus-payroll'});
    linked.recurringId=item.id;
    data.state.events=[...(data.state.events??[]),unlinked,linked];
    expect(allRecurringItems(data).map(row=>row.id)).toEqual([item.id]);
    expect(recurringPayments(data,item.id).map(row=>row.id)).toEqual([linked.id]);
    expect(unlinked.recurringId).toBeUndefined();
    // Both purchases remain ordinary booked expenses; neither is a synthetic
    // recurring forecast entry or a silent rewrite of seed financial history.
    expect(monthlyFlow(data,'2026-10').expense).toBeCloseTo(beforeExpense+59.98,2);
    expect(data.seed).toEqual(originalSeed);
  });

  it('projects only explicitly linked historical expense rows and confirmed split parts without booking new money',()=>{
    const data=structuredClone(qaFinanceData());
    const item={id:'legacy-sub',name:'QA plan',amount:10,day:10,accountId:'piraeus-payroll',category:'Άλλο',active:true};
    data.seed.recurring=[item];data.state.recurringCustom=[];data.state.recurringOverrides={};
    const linked={id:'legacy-linked',date:'2026-10-10',type:'expense' as const,amount:10,note:'QA plan',accountId:'piraeus-payroll',category:'Άλλο',recurringId:item.id};
    data.seed.transactions=[linked,{...linked,id:'legacy-unlinked',recurringId:undefined},{...linked,id:'legacy-split',amount:20,recurringId:undefined}];
    data.state.events=[];data.state.overrides={};data.state.deleted=[];
    const baseline=accountBalances(data,'2026-10-31'),before=monthlyFlow(data,'2026-10').expense;
    const parts=[{id:'p1',label:'Plan',category:'Άλλο',amount:10,kind:'expense' as const,recurringId:item.id},{id:'p2',label:'Other',category:'Άλλο',amount:10,kind:'expense' as const}];
    data.state.reviewDecisions={'legacy-split':{status:'snoozed',semanticKind:'split',parts,decidedAt:data.updatedAt}};
    expect(recurringPayments(data,item.id)).toHaveLength(1);
    data.state.reviewDecisions['legacy-split']!.status='confirmed';
    expect(recurringPayments(data,item.id)).toHaveLength(2);
    expect(recurringPayments(data,item.id,'2026-10-09')).toHaveLength(0);
    expect(nextRecurringDate(data,item,'2026-10-11')).toBe('2026-11-10');
    expect(monthlyFlow(data,'2026-10').expense).toBe(before);
    expect(accountBalances(data,'2026-10-31')).toEqual(baseline);
    expect(data.state.events).toEqual([]);
  });

  it('does not attach recurring identity to another economic kind',()=>{
    const previous=expense('Πάγιο internet');previous.recurringId='rec-283';
    const next=createEvent({kind:'income',date:'2026-10-21',amount:29.99,note:'Επιστροφή',category:'Άλλο',accountId:'cash'});
    expect(preserveRecurringPaymentLink(next,previous).recurringId).toBeUndefined();
  });
});
