import {describe,expect,it} from 'vitest';
import {qaFinanceData} from '../src/qaFixture.js';
import {createEvent} from '../src/lib/domain.js';
import {buildLinkedTransferFee} from '../src/lib/linkedFees.js';
import {reviewEventDeletion} from '../src/lib/eventDeletionImpact.js';
import {withoutReviewedEvent} from '../src/lib/reviewedEventDeletion.js';
import {replaceSharedPurchase} from '../src/lib/sharedPurchases.js';

describe('reviewed individual event deletion',()=>{
  const fixture=()=>{const data=structuredClone(qaFinanceData());data.state.events=[];data.state.scheduled=[];return data};
  it('removes only the reviewed principal and fee, preserving unrelated same-looking rows',()=>{
    const data=fixture();
    const principal=createEvent({kind:'transfer',date:'2026-08-12',amount:20,note:'QA transfer',fromAccountId:'piraeus-payroll',toAccountId:'cash'});
    const fee=buildLinkedTransferFee(data,principal,{amount:1,category:data.state.settings.expenseCategories[0]})!;
    const unrelated={...principal,id:'unrelated'};
    data.state.events=[principal,fee,unrelated];
    const review=reviewEventDeletion(data,principal.id)!;
    expect(review.impact).toContain('προμήθεια');
    const before=JSON.stringify(data);
    expect(withoutReviewedEvent(data,principal.id,review).state.events).toEqual([unrelated]);
    expect(JSON.stringify(data)).toBe(before);
    const feeReview=reviewEventDeletion(data,fee.id)!;
    expect(feeReview.impact).toContain('μόνο η προμήθεια');
    expect(withoutReviewedEvent(data,fee.id,feeReview).state.events).toEqual([principal,unrelated]);
    const changed={...data,state:{...data.state,events:[principal,{...fee,note:'Newly corrected fee'},unrelated]}};
    expect(()=>withoutReviewedEvent(changed,principal.id,review)).toThrow();
    expect(()=>withoutReviewedEvent(data,fee.id,review)).toThrow();
    expect(()=>withoutReviewedEvent({...data,state:{...data.state,events:[unrelated]}},principal.id,review)).toThrow();
  });
  it('removes a whole reviewed shared operation and refuses a changed personal member or linked repayment',()=>{
    const initial=fixture();
    const data=replaceSharedPurchase(initial,{mode:'advance',date:'2026-08-12',grossAmount:30,thirdPartyAmount:20,paymentAccountId:'piraeus-payroll',person:'QA isolated shared claim',category:initial.state.settings.expenseCategories[0],note:'QA shared purchase'});
    const root=data.state.events!.find(row=>row.kind==='lending')!;
    const personal=data.state.events!.find(row=>row.kind==='expense')!;
    const review=reviewEventDeletion(data,personal.id)!;
    expect(withoutReviewedEvent(data,personal.id,review).state.events).toEqual([]);
    const changed={...data,state:{...data.state,events:[root,{...personal,note:'Corrected personal expense'}]}};
    expect(()=>withoutReviewedEvent(changed,personal.id,review)).toThrow();
    const repayment={...createEvent({kind:'repayment',date:'2026-08-13',amount:5,note:'QA repayment',person:root.person,accountId:'piraeus-payroll'}),repaymentForEventId:root.id};
    data.state.events!.push(repayment);
    expect(()=>withoutReviewedEvent(data,personal.id,review)).toThrow();
    expect(()=>withoutReviewedEvent(data,root.id,reviewEventDeletion(data,root.id)!)).toThrow();
  });
});
