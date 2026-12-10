import {describe,expect,it} from 'vitest';
import {qaFinanceData} from '../src/qaFixture.js';
import {createEvent} from '../src/lib/domain.js';
import {duplicateContext,transactionDuplicateDraft,transactionIdentityKey} from '../src/lib/transactionDuplicate.js';
describe('safe transaction duplication and source identity',()=>{
  it('distinguishes imported and booked records even with the same id',()=>{
    expect(transactionIdentityKey({source:'legacy',id:'same'})).not.toBe(transactionIdentityKey({source:'event',id:'same'}));
  });
  it('copies only an ordinary verified current category/account and never a scheduled, fee or malformed posting',()=>{
    const data=qaFinanceData();
    const category=duplicateContext(data).expense[0].name;
    const event=createEvent({kind:'expense',date:'2026-08-15',amount:12.34,note:'QA duplicate',category,accountId:'piraeus-payroll'});
    const draft=(eventObj=event)=>transactionDuplicateDraft(data,duplicateContext(data),{source:'event',eventObj});
    expect(draft()).toEqual({kind:'expense',prefill:{note:'QA duplicate',amount:12.34,category,accountId:'piraeus-payroll',subcategory:undefined}});
    expect(draft({...event,category:'Retired category'})).toBeNull();
    expect(draft({...event,accountId:'unknown'})).toBeNull();
    expect(draft({...event,amount:12.345})).toBeNull();
    expect(draft({...event,recurringId:'linked'})).toBeNull();
    expect(draft({...event,sharedPurchaseGroupId:'group'})).toBeNull();
    expect(draft({...event,legs:[{accountId:'piraeus-payroll',amount:12.34}]})).toBeNull();
    data.state.events=[event,{...event,id:'fee',feeForEventId:event.id}];
    expect(draft()).toBeNull();
    data.state.events=[event];
    data.state.scheduled=[{id:'closed',kind:'expense',dueDate:event.date,amount:event.amount,note:'',accountId:event.accountId,status:'completed',completedEventId:event.id,createdAt:event.createdAt,updatedAt:event.updatedAt}];
    expect(draft()).toBeNull();
  });
});
